import * as THREE from 'three';
import { fbm, ridged, smoothstep, lerp } from '../core/noise.js';
import { ZONES } from './trackData.js';
import { makeGroundNoise, makeWaterNormal } from '../render/textures.js';

// Heightfield terrain shaped around the road: natural landforms (mountain
// massif, coastline, bay, rolling inland hills), the city plateau, and road
// cut/fill so the road always sits naturally in the landscape.
export const TERRAIN = { x0: -1500, z0: -1300, size: 3600, res: 360 };

function naturalHeight(x, z) {
  let h = 3 + fbm(x * 0.0022, z * 0.0022, 4) * 14;
  // Mountain massif behind the bay
  const mdx = (x + 230) / 520, mdz = (z - 760) / 420;
  const md = mdx * mdx + mdz * mdz;
  const mmask = Math.exp(-md * 1.6);
  h += mmask * (150 + ridged(x * 0.004, z * 0.004, 5) * 70);
  // Far northern hills framing the horizon
  const north = smoothstep(-450, -900, z);
  h += north * (40 + ridged(x * 0.003 + 5, z * 0.003, 4) * 90);
  // Western hills
  const west = smoothstep(-750, -1150, x);
  h += west * (30 + fbm(x * 0.004, z * 0.004, 4) * 60);
  // City plateau
  const cityMask = smoothstep(-820, -700, x) * (1 - smoothstep(330, 420, x)) * smoothstep(-380, -300, z) * (1 - smoothstep(170, 260, z));
  h = lerp(h, 2, cityMask);
  // Coast and bay
  const coast = smoothstep(1300, 1380, x);
  const bay = smoothstep(820, 890, z) * smoothstep(520, 600, x) * (1 - smoothstep(1200, 1280, x));
  const ocean = smoothstep(1250, 1600, z);
  const water = Math.max(coast, bay, ocean * smoothstep(300, 500, x));
  // beaches: flatten to ~1m just before water
  const beach = smoothstep(1240, 1310, x) * (1 - coast);
  h = lerp(h, 1.2, beach * 0.85);
  h = lerp(h, -14, water);
  return h;
}

export class Terrain {
  constructor(track) {
    this.track = track;
    const { x0, z0, size, res } = TERRAIN;
    this.res = res;
    const n = res + 1;
    this.heights = new Float32Array(n * n);
    const cellSize = size / res;
    this.cellSize = cellSize;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = x0 + i * cellSize, z = z0 + j * cellSize;
        this.heights[j * n + i] = this._shapedHeight(x, z);
      }
    }
    this.mesh = this._buildMesh();
    this.water = this._buildWater();
  }

  _shapedHeight(x, z) {
    let h = naturalHeight(x, z);
    const tr = this.track;
    const near = tr.nearestIndex(x, z, 3);
    if (near.index < 0) return h;
    const i = near.index;
    const d = near.dist;
    const roadY = tr.py[i];
    const halfW = tr.width[i] * 0.5;
    const zone = tr.zone[i];
    if (zone === ZONES.bridge.id) {
      // never poke through the deck; keep water underneath
      if (d < halfW + 12) h = Math.min(h, roadY - 4);
      return h;
    }
    if (zone === ZONES.tunnel.id) {
      // mountain must cover the tunnel
      const cover = roadY + 14;
      if (d < halfW + 40) h = Math.max(h, lerp(cover, h, smoothstep(halfW + 10, halfW + 40, d)));
      return h;
    }
    const inner = halfW + 7;
    const outer = halfW + 7 + (zone === ZONES.city.id ? 30 : 55);
    const target = roadY - 0.35;
    if (d < inner) return target;
    const t = smoothstep(inner, outer, d);
    return lerp(target, h, t);
  }

  setPortals(list) {
    list.slice(0, 4).forEach((p, k) => {
      this.portalU.uP.value[k].set(p.x, p.y, p.z, p.hw);
      this.portalU.uD.value[k].set(p.dx, p.dz, p.grade, 1);
    });
  }

  heightAt(x, z) {
    const { x0, z0 } = TERRAIN;
    const n = this.res + 1;
    const fx = (x - x0) / this.cellSize, fz = (z - z0) / this.cellSize;
    const i = Math.max(0, Math.min(this.res - 1, Math.floor(fx)));
    const j = Math.max(0, Math.min(this.res - 1, Math.floor(fz)));
    const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j));
    const h00 = this.heights[j * n + i], h10 = this.heights[j * n + i + 1];
    const h01 = this.heights[(j + 1) * n + i], h11 = this.heights[(j + 1) * n + i + 1];
    // match triangle split used by PlaneGeometry-style indexing
    return lerp(lerp(h00, h10, u), lerp(h01, h11, u), v);
  }

  slopeAt(x, z) {
    const e = 2;
    const hx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const hz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return Math.hypot(hx, hz) / (2 * e);
  }

  _buildMesh() {
    const { x0, z0 } = TERRAIN;
    const res = this.res, n = res + 1;
    const pos = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const uv = new Float32Array(n * n * 2);
    const c = new THREE.Color();
    const grass = new THREE.Color('#5b7a35'), grass2 = new THREE.Color('#7b8a3e'), dry = new THREE.Color('#9a8a55');
    const rock = new THREE.Color('#6b655c'), sand = new THREE.Color('#d8c89a'), wetSand = new THREE.Color('#8f7f5a');
    const snow = new THREE.Color('#e9edf2'), city = new THREE.Color('#5d6150');
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = x0 + i * this.cellSize, z = z0 + j * this.cellSize;
      const h = this.heights[k];
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 24; uv[k * 2 + 1] = z / 24;
      // slope from neighbours
      const hl = this.heights[j * n + Math.max(0, i - 1)], hr = this.heights[j * n + Math.min(res, i + 1)];
      const hd = this.heights[Math.max(0, j - 1) * n + i], hu = this.heights[Math.min(res, j + 1) * n + i];
      const slope = Math.hypot(hr - hl, hu - hd) / (2 * this.cellSize);
      const nv = fbm(x * 0.01, z * 0.01, 3) * 0.5 + 0.5;
      c.copy(grass).lerp(grass2, nv);
      c.lerp(dry, smoothstep(0.55, 0.9, fbm(x * 0.003 + 9, z * 0.003, 3) * 0.5 + 0.5) * 0.6);
      if (h < 2.2) c.lerp(sand, smoothstep(2.2, 1.0, h));
      if (h < 0.2) c.lerp(wetSand, smoothstep(0.2, -1.5, h));
      c.lerp(rock, smoothstep(0.45, 0.85, slope));
      if (h > 150) c.lerp(snow, smoothstep(150, 200, h) * (1 - smoothstep(0.6, 1.0, slope)));
      const cm = smoothstep(-760, -680, x) * (1 - smoothstep(300, 380, x)) * smoothstep(-330, -280, z) * (1 - smoothstep(150, 210, z));
      c.lerp(city, cm * 0.6);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    const idx = new Uint32Array(res * res * 6);
    let p = 0;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const a = j * n + i, b = a + 1, d = a + n, e = d + 1;
      idx[p++] = a; idx[p++] = d; idx[p++] = b;
      idx[p++] = b; idx[p++] = d; idx[p++] = e;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const noise = makeGroundNoise();
    const bump = noise.clone(); bump.repeat.set(5, 5); bump.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      bumpMap: bump, bumpScale: 1.4,
      roughness: 0.95,
      metalness: 0,
    });
    this.noiseTex = noise;
    // cut the hillside out of the tunnel mouths (the heightfield is too coarse to do it)
    this.portalU = { uP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -1e5, 0, 0)) }, uD: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 1, 0, 0)) } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.portalU);
      sh.uniforms.uNoise = { value: this.noiseTex };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
      // ground shading: multi-scale variation (kills tiling), dry & lush grass patches,
      // dirt, and triplanar stratified rock on steep slopes
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 n3 = texture2D(uNoise, vWP.xz / 9.0).rgb;
    vec3 n2 = texture2D(uNoise, vWP.xz / 61.0).rgb;
    vec3 n1 = texture2D(uNoise, vWP.xz / 397.0).rgb;
    vec3 wn = normalize(vWN);
    float slope = 1.0 - clamp(wn.y, 0.0, 1.0);
    vec3 c = diffuseColor.rgb;
    float green = clamp((c.g - c.r) * 7.0, 0.0, 1.0);
    c *= 0.8 + 0.4 * n1.b;
    c = mix(c, c * vec3(1.25, 1.08, 0.62), green * smoothstep(0.52, 0.78, n2.g) * 0.85);
    c = mix(c, c * vec3(0.78, 0.96, 0.72), green * smoothstep(0.46, 0.22, n2.g) * 0.75);
    c *= 0.84 + 0.32 * n3.r;
    float dirt = smoothstep(0.66, 0.8, n2.r * 0.6 + n1.g * 0.5) * green * (1.0 - smoothstep(0.1, 0.3, slope));
    c = mix(c, vec3(0.085, 0.062, 0.04) * (0.75 + 0.5 * n3.g), dirt * 0.8);
    float rk = smoothstep(0.3, 0.58, slope);
    vec3 an = abs(wn) + 0.001;
    float rx = texture2D(uNoise, vWP.zy * vec2(0.06, 0.3)).r;
    float rz = texture2D(uNoise, vWP.xy * vec2(0.06, 0.3)).r;
    float ry = texture2D(uNoise, vWP.xz * 0.11).g;
    float rdet = (rx * an.x + rz * an.z + ry * an.y) / (an.x + an.y + an.z);
    vec3 rockC = vec3(0.15, 0.14, 0.125) * (0.55 + 0.9 * rdet) * (0.85 + 0.3 * n1.b);
    c = mix(c, rockC, rk);
    diffuseColor.rgb = c;
  }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP;
uniform vec4 uP[4];
uniform vec4 uD[4];
uniform sampler2D uNoise;
varying vec3 vWN;`).replace('void main() {', `void main() {
  for (int k = 0; k < 4; k++) {
    vec2 rel = vWP.xz - uP[k].xz;
    float along = dot(rel, uD[k].xy);           // + = into the tunnel
    float lat = abs(rel.x * uD[k].y - rel.y * uD[k].x);
    float ry = uP[k].y + along * uD[k].z;
    if (along > -14.0 && along < 40.0 && lat < uP[k].w + 0.4 && vWP.y > ry + 0.05 && vWP.y < ry + 8.2) discard;
  }`);
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }

  _buildWater() {
    const geo = new THREE.PlaneGeometry(12000, 12000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const normal = makeWaterNormal();
    normal.repeat.set(220, 220);
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#0e4a63',
      roughness: 0.08,
      metalness: 0.0,
      normalMap: normal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      envMapIntensity: 1.2,
      transparent: true,
      opacity: 0.93,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(400, -0.6, 400);
    m.name = 'water';
    m.userData.normal = normal;
    return m;
  }

  update(dt) {
    const n = this.water.userData.normal;
    n.offset.x += dt * 0.004;
    n.offset.y += dt * 0.0025;
  }
}

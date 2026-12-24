import * as THREE from 'three';
import { fbm, smoothstep, lerp } from '../core/noise.js';
import { ZONES, MAP } from './trackData.js';
import { makeGroundNoise, makeWaterNormal } from '../render/textures.js';

// Heightfield terrain shaped around the road: the active map's natural
// landforms plus road cut/fill so the road always sits naturally in the
// landscape.
export let TERRAIN = MAP.terrain;
const _nn = {};
// the swell: [direction x, direction z, wavenumber (2 pi / wavelength), height m, choppiness]
const WAVES = [
  [1, 0.35, 2 * Math.PI / 64, 0.34, 0.55],
  [0.75, 0.66, 2 * Math.PI / 37, 0.2, 0.6],
  [-0.25, 1, 2 * Math.PI / 21, 0.11, 0.7],
  [0.95, -0.3, 2 * Math.PI / 11, 0.05, 0.8],
  [0.3, 0.95, 2 * Math.PI / 6.5, 0.025, 0.8],
];

export class Terrain {
  constructor(track) {
    this.track = track;
    TERRAIN = MAP.terrain;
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
    let h = MAP.height(x, z);
    if (h > 1.5) h = Math.round(h / 1.5) * 1.5; // stepped, terraced hills
    if (MAP.city) return h; // a flat city plain; every street sits just above it
    const tr = this.track;
    if (tr.net) {
      const n = tr.net.nearest(x, z, 1, 0, _nn);
      if (n) {
        const inner = n.road.width[n.i] * 0.5 + 7, outer = inner + 30;
        if (n.dist < outer) h = lerp(n.y - 0.35, h, smoothstep(inner, outer, n.dist));
      }
    }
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
    const snow = new THREE.Color('#e9edf2'), city = new THREE.Color(MAP.cityColor || '#5d6150');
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
      c.lerp(city, MAP.cityMask(x, z) * (MAP.cityColor ? 0.85 : 0.6));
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
    // split into tiles that share the vertex buffers, so the camera only draws the ones in view
    const mesh = new THREE.Group();
    mesh.name = 'terrain';
    const T = 14, per = Math.ceil(res / T);
    for (let tj = 0; tj < T; tj++) for (let ti = 0; ti < T; ti++) {
      const i0 = ti * per, i1 = Math.min(res, i0 + per), j0 = tj * per, j1 = Math.min(res, j0 + per);
      if (i0 >= res || j0 >= res) continue;
      const ti_ = new Uint32Array((i1 - i0) * (j1 - j0) * 6);
      let q = 0;
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const k = (j * res + i) * 6;
        for (let m = 0; m < 6; m++) ti_[q++] = idx[k + m];
      }
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'color', 'uv', 'normal']) g.setAttribute(name, geo.getAttribute(name));
      g.setIndex(new THREE.BufferAttribute(ti_, 1));
      g.computeBoundingSphere();
      const t = new THREE.Mesh(g, mat);
      t.receiveShadow = true;
      t.name = 'terrain';
      mesh.add(t);
    }
    return mesh;
  }

  _buildWater() {
    if (MAP.edge) return this._buildSea();
    const geo = new THREE.PlaneGeometry(12000, 12000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const normal = makeWaterNormal();
    normal.repeat.set(220, 220);
    const mat = new THREE.MeshPhysicalMaterial({
      color: MAP.waterColor || '#0e4a63',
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

  // The open sea round the metro: rolling Gerstner swell (moving crests, not
  // just a scrolling texture), turquoise shallows and deep blue offshore, surf
  // where it meets the beach and foam on the crests. A disc of rings that gets
  // finer towards the camera and travels with it.
  _buildSea() {
    // rings: fine close in, coarse far out
    const ANG = 128, radii = [0];
    for (let r = 1.2; r < 12000; r = r * 1.075 + 0.5) radii.push(r);
    radii.push(12000);
    const nV = 1 + (radii.length - 1) * ANG;
    const pos = new Float32Array(nV * 3), idx = [];
    for (let k = 1; k < radii.length; k++) for (let a = 0; a < ANG; a++) {
      const t = a / ANG * Math.PI * 2, v = 1 + (k - 1) * ANG + a;
      pos[v * 3] = Math.cos(t) * radii[k]; pos[v * 3 + 2] = Math.sin(t) * radii[k];
    }
    for (let a = 0; a < ANG; a++) idx.push(0, 1 + (a + 1) % ANG, 1 + a);
    for (let k = 1; k < radii.length - 1; k++) for (let a = 0; a < ANG; a++) {
      const i0 = 1 + (k - 1) * ANG, i1 = i0 + ANG, b = (a + 1) % ANG;
      idx.push(i0 + a, i0 + b, i1 + a, i0 + b, i1 + b, i1 + a);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nV * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nV * 2), 2));
    geo.setIndex(idx);

    // water depth (R) and open-water-ness (G: sea and lakes, not rivers) from the terrain
    const n = this.res + 1, dd = new Uint8Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, x = TERRAIN.x0 + i * this.cellSize, z = TERRAIN.z0 + j * this.cellSize;
      dd[k * 4] = Math.round(Math.max(0, Math.min(1, (-0.6 - this.heights[k]) / 15)) * 255);
      dd[k * 4 + 1] = Math.round(smoothstep(-3, -80, MAP.edge.shore(x, z)) * 255);
      dd[k * 4 + 3] = 255;
    }
    const depthTex = new THREE.DataTexture(dd, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
    depthTex.magFilter = depthTex.minFilter = THREE.LinearFilter;
    depthTex.needsUpdate = true;
    this._depth = { d: dd, n };

    const normal = makeWaterNormal();
    const U = {
      uTime: { value: 0 }, uDepth: { value: depthTex },
      uDX: { value: new THREE.Vector3(TERRAIN.x0, TERRAIN.z0, TERRAIN.size) },
      uOff: { value: new THREE.Vector2() },
    };
    this.seaU = U;
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#0b3f52', roughness: 0.06, metalness: 0,
      normalMap: normal, normalScale: new THREE.Vector2(0.28, 0.28),
      envMapIntensity: 0.85, transparent: true, opacity: 0.95,
      clearcoat: 0.6, clearcoatRoughness: 0.08,
    });
    const W = WAVES.map((w) => `    gw(${w[0].toFixed(3)}, ${w[1].toFixed(3)}, ${w[2].toFixed(4)}, ${w[3].toFixed(3)}, ${w[4].toFixed(3)}, p, amp, disp, nrm);`).join('\n');
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
uniform float uTime; uniform sampler2D uDepth; uniform vec3 uDX; uniform vec2 uOff;
varying vec2 vDUv; varying float vCrest; varying vec2 vWXZ;
// one Gerstner wave: direction, wavenumber k, height a, choppiness q
void gw(float dx, float dz, float k, float a, float q, vec2 p, float amp, inout vec3 disp, inout vec3 nrm) {
  vec2 d = normalize(vec2(dx, dz));
  float c = sqrt(9.8 / k), f = k * (dot(d, p) - c * uTime);
  // the rings get coarser with distance: drop each wave before the mesh is too coarse to draw it
  float L = 6.2832 / k, far = distance(p, cameraPosition.xz);
  float A = a * amp * (1.0 - smoothstep(3.0 * L, 6.0 * L, far)), s = sin(f), co = cos(f);
  disp += vec3(d.x * q * A * co, A * s, d.y * q * A * co);
  nrm -= vec3(d.x * k * A * co, q * k * A * s, d.y * k * A * co);
}`)
        .replace('#include <beginnormal_vertex>', `
  vec3 wp0 = (modelMatrix * vec4(position, 1.0)).xyz;
  vec2 p = wp0.xz;
  vWXZ = p;
  vDUv = (p - uDX.xy) / uDX.z;
  vec4 dg = texture2D(uDepth, vDUv);
  float depth = dg.r * 15.0;
  // calm in rivers and the shallows; no swell far off where the mesh is coarse
  float amp = smoothstep(0.2, 3.5, depth) * mix(0.12, 1.0, dg.g);
  vec3 disp = vec3(0.0), nrm = vec3(0.0, 1.0, 0.0);
${W}
  disp.y = floor(disp.y / 0.4 + 0.5) * 0.4; disp.xz *= 0.0; nrm = vec3(0.0, 1.0, 0.0); // blocky swell
  vCrest = disp.y;
  vec3 objectNormal = normalize(nrm);
  #ifdef USE_NORMALMAP
    vNormalMapUv = p / 30.0 + uOff;
  #endif`)
        .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + disp;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D uDepth; uniform float uTime; uniform vec2 uOff;
varying vec2 vDUv; varying float vCrest; varying vec2 vWXZ;
float hsh(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hsh(i), hsh(i + vec2(1, 0)), f.x), mix(hsh(i + vec2(0, 1)), hsh(i + vec2(1, 1)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  vec4 dg = texture2D(uDepth, vDUv);
  float dep = dg.r * 15.0;
  vec3 shallowC = vec3(0.09, 0.34, 0.33), deepC = vec3(0.012, 0.09, 0.13);
  diffuseColor.rgb = mix(shallowC, deepC, smoothstep(0.4, 9.0, dep));
  // surf along the beach (breaking in and out) and foam on the crests
  float fn = vn(vWXZ * 0.35 + uTime * 0.25) * 0.6 + vn(vWXZ * 1.3 - uTime * 0.4) * 0.4;
  float surfBand = 1.0 - smoothstep(0.0, 0.7 + 0.35 * sin(uTime * 0.9 + vWXZ.x * 0.05 + vWXZ.y * 0.04), dep);
  float foam = clamp(surfBand * smoothstep(0.35, 0.8, fn) * 1.1 + smoothstep(0.45, 0.85, vCrest) * smoothstep(0.5, 0.8, fn), 0.0, 1.0) * dg.g;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.94, 0.95), foam * 0.85);
  diffuseColor.a = mix(0.55, 0.96, smoothstep(0.1, 2.5, dep)) + foam * 0.3;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.85, foam);`)
        .replace('#include <normal_fragment_maps>', `
  vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
  vec3 mapN2 = texture2D(normalMap, vNormalMapUv * 0.31 + vec2(-uOff.y, uOff.x) * 1.7).xyz * 2.0 - 1.0;
  mapN = normalize(vec3(mapN.xy + mapN2.xy, mapN.z * mapN2.z));
  // ripples fade out with distance (they only alias into dark streaks at the horizon)
  mapN.xy *= normalScale * (1.0 - 0.85 * smoothstep(120.0, 1400.0, length(vViewPosition)));
  normal = normalize(tbn * mapN);`);
    };
    const m = new THREE.Mesh(geo, mat);
    m.position.set(0, -0.6, 0);
    m.frustumCulled = false;
    m.name = 'water';
    m.userData.normal = normal;
    m.userData.sea = true;
    return m;
  }

  // height of the sea surface at (x, z) right now (the swell in the shader)
  waterY(x, z) {
    const y0 = -0.6;
    if (!this._depth || !this.seaU) return y0;
    const { d, n } = this._depth;
    const fx = (x - TERRAIN.x0) / this.cellSize, fz = (z - TERRAIN.z0) / this.cellSize;
    const i = Math.max(0, Math.min(n - 1, Math.round(fx))), j = Math.max(0, Math.min(n - 1, Math.round(fz)));
    const depth = d[(j * n + i) * 4] / 255 * 15, open = d[(j * n + i) * 4 + 1] / 255;
    const amp = smoothstep(0.2, 3.5, depth) * lerp(0.12, 1, open);
    if (amp <= 0) return y0;
    const t = this.seaU.uTime.value;
    let y = 0;
    for (const [dx, dz, k, a] of WAVES) {
      const l = Math.hypot(dx, dz), c = Math.sqrt(9.8 / k);
      y += a * amp * Math.sin(k * ((dx * x + dz * z) / l - c * t));
    }
    return y0 + y;
  }

  update(dt, camPos) {
    const W = this.water, n = W.userData.normal;
    if (W.userData.sea) {
      this.seaU.uTime.value += dt;
      this.seaU.uOff.value.x += dt * 0.012; this.seaU.uOff.value.y += dt * 0.007;
      if (camPos) { W.position.x = camPos.x; W.position.z = camPos.z; }
      return;
    }
    n.offset.x += dt * 0.004;
    n.offset.y += dt * 0.0025;
  }
}

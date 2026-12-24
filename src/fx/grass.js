import * as THREE from 'three';
import { TERRAIN } from '../world/terrain.js';
import { isWaterAt, MAP } from '../world/trackData.js';

// GPU grass: a fixed set of tufts tiled around the camera (positions wrap,
// so nothing moves while you drive). Height, colour and slope come from the
// terrain via textures; a painted mask keeps grass off roads, water,
// buildings and lots. Blades sway in the wind.
const R = 42; // visible radius (m)
const TILE = R * 2;
const BASE = 30000; // tufts at density 1

function tuftGeometry() {
  const pos = [], col = [], idx = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let b = 0; b < 6; b++) {
    const h = 0.3 + rnd() * 0.42, w = 0.07 + rnd() * 0.04;
    const a = rnd() * Math.PI * 2, rr = rnd() * 0.3;
    const ox = Math.cos(a) * rr, oz = Math.sin(a) * rr;
    const yaw = rnd() * Math.PI * 2, c = Math.cos(yaw), s = Math.sin(yaw);
    const lean = (rnd() - 0.5) * 0.25;
    const base = pos.length / 3;
    const P = (lx, y, lz) => pos.push(ox + lx * c + lz * s, y, oz - lx * s + lz * c);
    P(-w / 2, 0, 0); P(w / 2, 0, 0);
    P(-w * 0.32, h * 0.55, lean * h * 0.4); P(w * 0.32, h * 0.55, lean * h * 0.4);
    P(0, h, lean * h);
    for (const v of [0.55, 0.55, 0.85, 0.85, 1.15]) col.push(v, v, v);
    idx.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

function maskTexture(world) {
  const S = 2048, { x0, z0, size } = TERRAIN;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d');
  const k = S / size;
  const X = (x) => (x - x0) * k, Z = (z) => (z - z0) * k;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, S, S);
  if (MAP.city) {
    // a real city: grass in its parks and along the river banks only
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#fff';
    for (const pk of MAP.data.parks) {
      ctx.beginPath();
      for (let i = 0; i < pk.p.length; i += 2) (i ? ctx.lineTo(X(pk.p[i]), Z(pk.p[i + 1])) : ctx.moveTo(X(pk.p[i]), Z(pk.p[i + 1])));
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#fff'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const r of MAP.water.rivers) {
      ctx.lineWidth = (r.hw + 20) * 2 * k;
      ctx.beginPath(); r.pts.forEach(([x, z], j) => (j ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.stroke();
    }
  } else if (MAP.parks) {
    // a city: grass only in parks, along the riverbanks and out in the hills
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#fff';
    for (const [x, z, r] of MAP.parks) { ctx.beginPath(); ctx.arc(X(x), Z(z), r * k, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = '#fff'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const r of MAP.water.rivers) {
      ctx.lineWidth = (r.hw + 28) * 2 * k;
      ctx.beginPath(); r.pts.forEach(([x, z], j) => (j ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.stroke();
    }
    ctx.fillRect(X(1400), 0, S, S);
    ctx.fillRect(0, 0, S, Z(-800));
  }
  ctx.fillStyle = '#000';
  // water
  ctx.strokeStyle = '#000'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [x, z, w, h] of MAP.water.rects) ctx.fillRect(X(x), Z(z), w * k, h * k);
  for (const r of MAP.water.rivers) {
    ctx.lineWidth = r.hw * 2 * k;
    ctx.beginPath(); r.pts.forEach(([x, z], j) => (j ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.stroke();
  }
  // roads (with shoulders / sidewalks)
  const tr = world.track;
  ctx.strokeStyle = '#000'; ctx.lineCap = 'round';
  for (let i = 0; i < (MAP.city ? 0 : tr.N); i++) {
    const j = (i + 1) % tr.N;
    if (tr.zone[i] === 5) continue; // grass may grow on the hill over the tunnel
    ctx.lineWidth = (tr.width[i] + (tr.zone[i] === 0 ? 14 : 7)) * k;
    ctx.beginPath(); ctx.moveTo(X(tr.px[i]), Z(tr.pz[i])); ctx.lineTo(X(tr.px[j]), Z(tr.pz[j])); ctx.stroke();
  }
  for (const r of world.net ? (MAP.city ? world.net.roads : world.net.roads.slice(1)) : []) {
    ctx.lineWidth = (r.width[0] + 14) * k;
    ctx.beginPath(); for (let i = 0; i < r.N; i++) if (i === 0 || i === r.N - 1 || !r.keep || r.keep[i]) (i ? ctx.lineTo(X(r.px[i]), Z(r.pz[i])) : ctx.moveTo(X(r.px[i]), Z(r.pz[i]))); ctx.stroke();
  }
  // buildings, big landmarks
  for (const o of MAP.city ? [] : world.obstacles) {
    if (o.r) { if (o.r > 1.4) { ctx.beginPath(); ctx.arc(X(o.x), Z(o.z), (o.r + 0.5) * k, 0, Math.PI * 2); ctx.fill(); } continue; }
    ctx.save(); ctx.translate(X(o.x), Z(o.z)); ctx.rotate(-o.yaw);
    // local x -> world (cos, -sin): in canvas (x right, z down) that's a rotation of -yaw
    ctx.fillRect(-(o.w / 2 + 1.5) * k, -(o.d / 2 + 1.5) * k, (o.w + 3) * k, (o.d + 3) * k);
    ctx.restore();
  }
  for (const l of world.lots || []) { ctx.beginPath(); ctx.arc(X(l[0]), Z(l[1]), (l[2] + 2) * k, 0, Math.PI * 2); ctx.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}

export class Grass {
  constructor(scene, world) {
    const terr = world.terrain;
    const n = terr.res + 1;
    // height field (half float: linear filtering works everywhere on WebGL2)
    const hd = new Uint16Array(n * n);
    for (let i = 0; i < n * n; i++) hd[i] = THREE.DataUtils.toHalfFloat(terr.heights[i]);
    const hTex = new THREE.DataTexture(hd, n, n, THREE.RedFormat, THREE.HalfFloatType);
    hTex.magFilter = hTex.minFilter = THREE.LinearFilter; hTex.needsUpdate = true;
    // ground colour per terrain vertex
    const ca = terr.mesh.children[0].geometry.attributes.color;
    const cd = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) { cd[i * 4] = Math.min(255, ca.getX(i) * 255); cd[i * 4 + 1] = Math.min(255, ca.getY(i) * 255); cd[i * 4 + 2] = Math.min(255, ca.getZ(i) * 255); cd[i * 4 + 3] = 255; }
    const cTex = new THREE.DataTexture(cd, n, n, THREE.RGBAFormat);
    cTex.magFilter = cTex.minFilter = THREE.LinearFilter; cTex.needsUpdate = true;
    const mTex = maskTexture(world);

    const tuft = tuftGeometry();
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = tuft.index;
    for (const k of ['position', 'color', 'normal']) geo.setAttribute(k, tuft.attributes[k]);
    this.max = Math.round(BASE * 1.4);
    const off = new Float32Array(this.max * 4);
    let seed = 99;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < this.max; i++) { off[i * 4] = rnd() * TILE; off[i * 4 + 1] = rnd() * TILE; off[i * 4 + 2] = rnd() * 6.283; off[i * 4 + 3] = rnd(); }
    geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
    geo.instanceCount = BASE;
    this.geo = geo;

    const u = this.u = {
      uH: { value: hTex }, uCol: { value: cTex }, uMask: { value: mTex },
      uTerr: { value: new THREE.Vector4(TERRAIN.x0, TERRAIN.z0, TERRAIN.size, n) },
      uCell: { value: terr.cellSize }, uCam: { value: new THREE.Vector3() },
      uTime: { value: 0 }, uR: { value: R }, uTile: { value: TILE },
    };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 aOff;
uniform sampler2D uH; uniform sampler2D uCol; uniform sampler2D uMask;
uniform vec4 uTerr; uniform float uCell; uniform vec3 uCam; uniform float uTime; uniform float uR; uniform float uTile;`)
        .replace('void main() {', `void main() {
  vec2 wp = aOff.xy + uTile * floor((uCam.xz - aOff.xy) / uTile + 0.5);
  float hn = uTerr.w;
  vec2 huv = ((wp - uTerr.xy) / uCell + 0.5) / hn;
  float gh = texture2D(uH, huv).r;
  float e = 1.0 / hn;
  float slope = length(vec2(texture2D(uH, huv + vec2(e, 0.0)).r - texture2D(uH, huv - vec2(e, 0.0)).r,
                            texture2D(uH, huv + vec2(0.0, e)).r - texture2D(uH, huv - vec2(0.0, e)).r)) / (2.0 * uCell);
  vec3 tint = texture2D(uCol, huv).rgb;
  float green = clamp((tint.g - tint.r) * 14.0 + 0.15, 0.0, 1.0);
  float m = texture2D(uMask, (wp - uTerr.xy) / uTerr.z).r * green * (1.0 - smoothstep(0.35, 0.6, slope))
          * step(1.8, gh) * (1.0 - step(140.0, gh));
  float dist = length(wp - uCam.xz);
  // large patches: lusher/taller vs dry/short, so meadows aren't a uniform carpet
  float patchN = 0.5 + 0.3 * sin(wp.x * 0.047 + 1.3) * sin(wp.y * 0.039 + 0.4) + 0.2 * sin(wp.x * 0.13 + wp.y * 0.11);
  float dryN = smoothstep(0.45, 0.85, patchN + (fract(aOff.w * 5.31) - 0.5) * 0.35);
  float gs = step(aOff.w, m * 1.15) * (1.0 - smoothstep(uR * 0.62, uR, dist)) * (0.55 + 0.6 * fract(aOff.w * 7.13)) * (1.25 - 0.55 * dryN);`)
        .replace('#include <color_vertex>', `#include <color_vertex>
  vec3 gcol = tint * vec3(1.12, 1.22, 0.98) * (0.78 + 0.4 * fract(aOff.w * 3.7));
  vec3 straw = vec3(0.36, 0.32, 0.19) * (0.8 + 0.4 * fract(aOff.w * 9.1));
  gcol = mix(gcol, straw, dryN * 0.75);
  vColor.rgb *= gcol;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      // both faces lit like the ground (no back-face normal flip)
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '').replace('normal = normal * faceDirection;', ''));
      sh.vertexShader = sh.vertexShader
        .replace('#include <begin_vertex>', `
  vec3 transformed = position * gs;
  float cs = cos(aOff.z), sn = sin(aOff.z);
  transformed.xz = mat2(cs, -sn, sn, cs) * transformed.xz;
  float hgt = position.y / 0.7;
  float wv = sin(uTime * 1.9 + wp.x * 0.21 + wp.y * 0.17) * 0.5 + sin(uTime * 3.3 + wp.x * 0.5 + wp.y * 0.3) * 0.2;
  transformed.x += wv * 0.16 * hgt * hgt * gs;
  transformed.z += wv * 0.07 * hgt * hgt * gs;
  transformed += vec3(wp.x, gh - 0.06, wp.y);`);
    };
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 0;
    scene.add(this.mesh);
  }

  setDensity(d) {
    this.geo.instanceCount = Math.min(this.max, Math.round(BASE * d));
    this.mesh.visible = d > 0;
  }

  update(dt, camPos) {
    this.u.uTime.value += dt;
    this.u.uCam.value.copy(camPos);
  }
}

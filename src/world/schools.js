import * as THREE from 'three';
import { Character } from '../onfoot/character.js';
import { campusesNear, inPoly } from './schoolsData.js';
import { kitReady, KitMesh, kitGeometry, kitMaterial, place } from './kit.js';
import { campusFor, mainGate, planCampus, buildCampus } from './campus.js';
import { planGrounds, buildGrounds, lampMats } from './grounds.js';

// The five schools (six campuses), rebuilt from their real map data
// (campus.js, campusData.js): outline, building footprints, gates, pitches and
// pools are real. This file adds the wall, main gate, walk-in classroom wings
// (corridors, classrooms, stairs), a canteen, the flagpole and trees. The
// guards are the only people. You can also climb over the wall.
//
// Each school is planned once (the plan is kept), built when within ~1 km
// (one per frame) and thrown away beyond ~1.2 km. Furniture, ceiling fans
// and people only for the nearest school you're at.

const FH = 3.4, WALLH = FH - 0.2, RW = 8, RD = 7, COR = 2.5, WD = RD + COR, ST = 4.4;
const FEND = WD - 1.9; // where the flights meet the landing
const BUILD_R = 1000, DROP_R = 1250, DETAIL_R = 140;
const KIT_R = 58, KIT_MAX = 150; // how far, and how many of a kind, the detail pieces are shown
const UNIFORM_PRICE = 450, MERIENDA = 50;
const PAL = [
  ['#efe6cf', '#2f7d4a', '#3f7d53'], ['#f3efe6', '#2a5aa0', '#2f5f9e'], ['#f1dcc0', '#8a2d2d', '#9a3a2c'],
  ['#ece9df', '#b5811c', '#4f6d7a'], ['#e3ebdc', '#5a4a9a', '#5d4f9a'], ['#f4ead8', '#1f6f78', '#2a7a83'],
];
const WOOD = '#8a5c34', STEEL = '#3b3f45', CONC = '#8f8b83', TILE = '#b9b2a4', GROUND = '#6f6c66';

// ---------------------------------------------------------------- helpers
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const lin = new Map();
const col = (hex) => { let c = lin.get(hex); if (!c) { const k = new THREE.Color(hex); lin.set(hex, (c = [k.r, k.g, k.b])); } return c; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l, 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
function edgeDist(pts, x, z) {
  let d = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) d = Math.min(d, segDist(x, z, pts[j][0], pts[j][1], pts[i][0], pts[i][1]));
  return d;
}
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// Triangles with vertex colours, in a school's own frame (x = u, z = v)
export class Mesher {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  _face(v, hex, n) {
    const c = col(hex), b = this.p.length / 3;
    let nx = n[0], ny = n[1], nz = n[2];
    for (const q of v) { this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz); this.c.push(c[0], c[1], c[2]); }
    for (let k = 1; k < v.length - 1; k++) this.i.push(b, b + k, b + k + 1);
  }
  // a polygon facing `want` (its winding is fixed to match)
  face(v, hex, want) {
    const [a, b, c] = v;
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (want && nx * want[0] + ny * want[1] + nz * want[2] < 0) { v = v.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
    this._face(v, hex, [nx, ny, nz]);
  }
  // box: centre (x, z), from y up h; w along its own x, d along its own z, turned r
  box(x, y, z, w, h, d, r, hex, bottom = false) {
    const cs = Math.cos(r), sn = Math.sin(r), hw = w / 2, hd = d / 2;
    const P = (lx, ly, lz) => [x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs];
    const N = (lx, ly, lz) => [lx * cs + lz * sn, ly, -lx * sn + lz * cs];
    const F = (a, b, c, d, n) => this._wind([P(...a), P(...b), P(...c), P(...d)], hex, N(...n));
    F([hw, 0, -hd], [hw, 0, hd], [hw, h, hd], [hw, h, -hd], [1, 0, 0]);
    F([-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd], [-hw, h, -hd], [-1, 0, 0]);
    F([-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [-hw, h, hd], [0, 0, 1]);
    F([-hw, 0, -hd], [hw, 0, -hd], [hw, h, -hd], [-hw, h, -hd], [0, 0, -1]);
    F([-hw, h, -hd], [hw, h, -hd], [hw, h, hd], [-hw, h, hd], [0, 1, 0]);
    if (bottom) F([-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd], [0, -1, 0]);
  }
  _wind(v, hex, n) {
    const [a, b, c] = v;
    const cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    const cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    const cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) v.reverse();
    this._face(v, hex, n);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------- shared materials & textures
let SH = null;
function shared() {
  if (SH) return SH;
  const canvasTex = (w, h, draw) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  };
  const court = canvasTex(1024, 512, (c, w, h) => {
    c.clearRect(0, 0, w, h); c.strokeStyle = '#f4f1e8'; c.lineWidth = 6;
    const m = 14; c.strokeRect(m, m, w - 2 * m, h - 2 * m);
    c.beginPath(); c.moveTo(w / 2, m); c.lineTo(w / 2, h - m); c.stroke();
    c.beginPath(); c.arc(w / 2, h / 2, 60, 0, Math.PI * 2); c.stroke();
    for (const s of [1, -1]) {
      const x = s > 0 ? m : w - m;
      c.strokeRect(s > 0 ? m : w - m - 190, h / 2 - 90, 190, 180);
      c.beginPath(); c.arc(x + s * 190, h / 2, 60, -Math.PI / 2, Math.PI / 2, s < 0); c.stroke();
      c.beginPath(); c.moveTo(x, h / 2 - 220); c.lineTo(x + s * 90, h / 2 - 220);
      c.arc(x + s * 52, h / 2, 225, -Math.PI / 2 * 0.98, Math.PI / 2 * 0.98, s < 0); c.lineTo(x, h / 2 + 220); c.stroke();
    }
  });
  const flag = canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = '#0038a8'; c.fillRect(0, 0, w, h / 2);
    c.fillStyle = '#ce1126'; c.fillRect(0, h / 2, w, h / 2);
    c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(0, 0); c.lineTo(h * 0.866, h / 2); c.lineTo(0, h); c.closePath(); c.fill();
    c.fillStyle = '#fcd116';
    const sx = h * 0.31, sy = h / 2;
    c.beginPath(); c.arc(sx, sy, h * 0.1, 0, Math.PI * 2); c.fill();
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; c.save(); c.translate(sx, sy); c.rotate(a); c.fillRect(h * 0.12, -2, h * 0.08, 4); c.restore(); }
    for (const [x, y] of [[h * 0.09, h * 0.12], [h * 0.09, h * 0.88], [h * 0.72, h / 2]]) {
      c.beginPath();
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 2.5 : 6.5; c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      c.fill();
    }
  });
  const stallSign = canvasTex(512, 128, (c, w, h) => {
    c.fillStyle = '#1d5fa8'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff'; c.font = 'bold 44px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('SCHOOL UNIFORMS', w / 2, h * 0.38);
    c.font = '600 28px system-ui, sans-serif'; c.fillStyle = '#ffd23a'; c.fillText('& SCHOOL SUPPLIES · ₱' + UNIFORM_PRICE, w / 2, h * 0.76);
  });
  const canteen = canvasTex(512, 96, (c, w, h) => {
    c.fillStyle = '#f2c230'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#7a1f1f'; c.font = 'bold 56px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('CANTEEN', w / 2, h / 2 + 2);
  });
  SH = {
    v: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: '#6f8c9c', roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.38, depthWrite: false }),
    light: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#eaf4ff', emissiveIntensity: 1.6, roughness: 0.4 }),
    court: new THREE.MeshStandardMaterial({ map: court, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }),
    flag: new THREE.MeshStandardMaterial({ map: flag, side: THREE.DoubleSide, roughness: 0.8 }),
    stallSign: new THREE.MeshStandardMaterial({ map: stallSign, roughness: 0.7 }),
    canteenSign: new THREE.MeshStandardMaterial({ map: canteen, roughness: 0.7 }),
    canvasTex,
  };
  // armchair (facing -x) and ceiling fan, for instancing
  const ch = new Mesher();
  ch.box(0, 0.42, 0, 0.42, 0.04, 0.42, 0, WOOD);
  ch.box(0.2, 0.46, 0, 0.04, 0.42, 0.4, 0, WOOD);
  for (const [x, z] of [[-0.18, -0.18], [-0.18, 0.18], [0.18, -0.18], [0.18, 0.18]]) ch.box(x, 0, z, 0.03, 0.42, 0.03, 0, STEEL);
  ch.box(-0.08, 0.68, -0.16, 0.5, 0.03, 0.26, 0, WOOD);
  ch.box(0.1, 0.42, -0.24, 0.03, 0.27, 0.03, 0, STEEL);
  SH.chair = ch.geo();
  const fan = new Mesher();
  fan.box(0, 0.08, 0, 0.03, 0.35, 0.03, 0, '#e8e8e8');
  fan.box(0, 0, 0, 0.2, 0.09, 0.2, 0, '#e8e8e8', true);
  for (let k = 0; k < 3; k++) fan.box(Math.cos(k * 2.094) * 0.4, 0.03, Math.sin(k * 2.094) * 0.4, 0.62, 0.015, 0.12, -k * 2.094, '#d9d9d6', true);
  SH.fan = fan.geo();
  return SH;
}

// ---------------------------------------------------------------- the plan (layout), once per school
export function makePlan(s, net, terrain) {
  const R = rng(s.id * 7919 + 13);
  // the campus's own frame: the smallest box round its outline
  const H = hull(s.poly);
  let best = null;
  for (let i = 0; i < H.length; i++) {
    const [ax, az] = H[i], [bx, bz] = H[(i + 1) % H.length];
    const a = Math.atan2(bz - az, bx - ax), ux = Math.cos(a), uz = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of H) { const u = x * ux + z * uz, v = -x * uz + z * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, ux, uz, u0, u1, v0, v1 };
  }
  const { ux, uz } = best, vx = -uz, vz = ux;
  const cu = (best.u0 + best.u1) / 2, cv = (best.v0 + best.v1) / 2;
  const Ox = cu * ux + cv * vx, Oz = cu * uz + cv * vz;
  const hu = (best.u1 - best.u0) / 2, hv = (best.v1 - best.v0) / 2;
  const P = { s, ox: Ox, oz: Oz, ux, uz, vx, vz, yaw: Math.atan2(-uz, ux), hu, hv };
  const toW = (u, v) => [Ox + u * ux + v * vx, Oz + u * uz + v * vz];
  const toL = (x, z) => [(x - Ox) * ux + (z - Oz) * uz, (x - Ox) * vx + (z - Oz) * vz];
  P.toW = toW; P.toL = toL;
  const lp = s.poly.map(([x, z]) => toL(x, z));
  P.lp = lp;
  let yb = -1e9;
  for (const [x, z] of s.poly) yb = Math.max(yb, terrain.heightAt(x, z));
  yb = Math.max(yb, terrain.heightAt(s.cx, s.cz)) + 0.12;
  P.yb = yb;
  P.pal = PAL[Math.floor(R() * PAL.length)];

  // ---- the gate: on the outline, where the nearest street is closest
  let gate = null, gd = Infinity;
  for (let k = 0; k < lp.length; k++) {
    const a = lp[k], b = lp[(k + 1) % lp.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 12) continue;
    const T = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let N = [-T[1], T[0]];
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!inPoly(lp, m[0] + N[0] * 1.5, m[1] + N[1] * 1.5)) N = [-N[0], -N[1]];
    for (let t = 6; t <= len - 6; t += 2) {
      const q = [a[0] + T[0] * t, a[1] + T[1] * t];
      const [x, z] = toW(q[0] - N[0] * 3, q[1] - N[1] * 3);
      const n = net && net.nearest(x, z, 2, -1, {}, true);
      const d = n ? n.dist - (n.road.cls <= 3 ? 2 : 0) : 40 - len * 0.1;
      if (d < gd) { gd = d; gate = { u: q[0], v: q[1], T, N, edge: k, at: t, len }; }
    }
  }
  if (!gate) { // no edge long enough: the middle of the longest
    let k0 = 0, L0 = 0;
    for (let k = 0; k < lp.length; k++) { const a = lp[k], b = lp[(k + 1) % lp.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > L0) { L0 = l; k0 = k; } }
    const a = lp[k0], b = lp[(k0 + 1) % lp.length], T = [(b[0] - a[0]) / L0, (b[1] - a[1]) / L0];
    let N = [-T[1], T[0]];
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!inPoly(lp, m[0] + N[0] * 1.5, m[1] + N[1] * 1.5)) N = [-N[0], -N[1]];
    gate = { u: m[0], v: m[1], T, N, edge: k0, at: L0 / 2, len: L0 };
  }
  const real = campusFor(s.name);
  gate = (real && mainGate(P, real, inPoly)) || gate;
  P.gate = gate;
  const G = (a, b) => [gate.u + gate.T[0] * a + gate.N[0] * b, gate.v + gate.T[1] * a + gate.N[1] * b];
  P.G = G;

  // ---- free ground, 1 m cells, 2.2 m in from the wall and off any street
  const NI = Math.max(1, Math.ceil(hu * 2)), NJ = Math.max(1, Math.ceil(hv * 2));
  const free = new Uint8Array(NI * NJ);
  const cu0 = (i) => -hu + i + 0.5, cv0 = (j) => -hv + j + 0.5;
  // inside the outline, `inset` m in from the wall, off the streets
  const fill = (inset) => {
    free.fill(0);
    for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) if (inPoly(lp, cu0(i), cv0(j))) free[j * NI + i] = 1;
    for (let k = 0; k < lp.length; k++) {
      const a = lp[k], b = lp[(k + 1) % lp.length];
      const i0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - inset + hu)), i1 = Math.min(NI - 1, Math.ceil(Math.max(a[0], b[0]) + inset + hu));
      const j0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - inset + hv)), j1 = Math.min(NJ - 1, Math.ceil(Math.max(a[1], b[1]) + inset + hv));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (free[j * NI + i] && segDist(cu0(i), cv0(j), a[0], a[1], b[0], b[1]) < inset) free[j * NI + i] = 0;
    }
    if (net) for (let j = 0; j < NJ; j += 2) for (let i = 0; i < NI; i += 2) {
      if (!free[j * NI + i]) continue;
      const [x, z] = toW(cu0(i) + 0.5, cv0(j) + 0.5);
      if (net.roadNear(x, z, 2.5, -1, true)) for (let b = -1; b <= 2; b++) for (let a = -1; a <= 2; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NI && jj < NJ) free[jj * NI + ii] = 0; }
    }
  };
  fill(2.2);
  const clear = (u0, v0, u1, v1, m = 0) => {
    for (let j = Math.max(0, Math.floor(v0 - m + hv)); j < Math.min(NJ, Math.ceil(v1 + m + hv)); j++)
      for (let i = Math.max(0, Math.floor(u0 - m + hu)); i < Math.min(NI, Math.ceil(u1 + m + hu)); i++) free[j * NI + i] = 0;
  };
  const inside = free.slice();
  // the yard just inside the gate stays open
  { const [gu, gv] = G(0, 4); clear(gu - 6, gv - 6, gu + 6, gv + 6); }
  const S = new Int32Array((NI + 1) * (NJ + 1));
  const sat = () => {
    for (let j = 0; j < NJ; j++) { let row = 0; for (let i = 0; i < NI; i++) { row += free[j * NI + i]; S[(j + 1) * (NI + 1) + i + 1] = S[j * (NI + 1) + i + 1] + row; } }
  };
  sat();
  const fits = (i0, j0, wi, wj) => {
    if (i0 < 0 || j0 < 0 || i0 + wi > NI || j0 + wj > NJ) return false;
    const W = NI + 1;
    return S[(j0 + wj) * W + i0 + wi] - S[j0 * W + i0 + wi] - S[(j0 + wj) * W + i0] + S[j0 * W + i0] === wi * wj;
  };
  // the best place for a wu x wv box (score of its centre), or null
  const find = (wu, wv, score) => {
    const wi = Math.ceil(wu), wj = Math.ceil(wv);
    let bb = null, bs = -Infinity;
    for (let j0 = 0; j0 + wj <= NJ; j0++) for (let i0 = 0; i0 + wi <= NI; i0++) {
      if (!fits(i0, j0, wi, wj)) continue;
      const u = -hu + i0 + wu / 2, v = -hv + j0 + wv / 2, sc = score(u, v);
      if (sc > bs) { bs = sc; bb = [u, v]; }
    }
    return bb;
  };
  const take = (u, v, wu, wv, m) => { clear(u - wu / 2, v - wv / 2, u + wu / 2, v + wv / 2, m); sat(); };
  const [gu, gv] = G(0, 0);
  const far = (u, v) => Math.hypot(u - gu, v - gv);

  P.gates = []; P.blocks = []; P.wings = []; P.court = null;
  if (real) {
    planCampus(P, real, inPoly);
    // no trees or canteen in the buildings, pitches and pools
    for (const b of [...P.blocks, ...P.fields, ...P.pools]) {
      const m = 2.5, hl = b.L / 2 + m, hw = b.W / 2 + m, rr = Math.hypot(hl, hw);
      for (let j = Math.max(0, Math.floor(b.c[1] - rr + hv)); j < Math.min(NJ, b.c[1] + rr + hv); j++) for (let i = Math.max(0, Math.floor(b.c[0] - rr + hu)); i < Math.min(NI, b.c[0] + rr + hu); i++) {
        const du = cu0(i) - b.c[0], dv = cv0(j) - b.c[1];
        if (Math.abs(du * b.A[0] + dv * b.A[1]) < hl && Math.abs(du * b.B[0] + dv * b.B[1]) < hw) free[j * NI + i] = 0;
      }
    }
    sat();
  }
  P.canteen = null;
  for (const rot of [0, 1]) {
    const wu = rot ? 8 : 12, wv = rot ? 12 : 8;
    const c = find(wu, wv, (u, v) => -Math.hypot(u - (P.wings[0]?.c[0] || 0), v - (P.wings[0]?.c[1] || 0)) + R());
    if (c) { P.canteen = { c, wu, wv, rot }; take(c[0], c[1], wu, wv, 2); break; }
  }
  // ---- flagpole: in the yard between the gate and the main wing
  {
    const w = P.wings[0];
    const tu = w ? (gu + w.c[0]) / 2 : gu + gate.N[0] * 10, tv = w ? (gv + w.c[1]) / 2 : gv + gate.N[1] * 10;
    const c = find(3, 3, (u, v) => -Math.hypot(u - tu, v - tv));
    P.flag = c || G(5, 9);
    if (c) take(c[0], c[1], 3, 3, 1);
  }
  // ---- trees, along the edges where there's room
  if (real) planGrounds(P, { free, inside, NI, NJ, hu, hv, find, take }, R);
  P.trees = [];
  for (let k = 0; k < 900 && P.trees.length < 110; k++) {
    const i = Math.floor(R() * NI), j = Math.floor(R() * NJ);
    if (!free[j * NI + i]) continue;
    const u = cu0(i), v = cv0(j);
    if (k < 400 && edgeDist(lp, u, v) > 14) continue; // along the walls first, then the lawns
    if (P.trees.some((t) => Math.hypot(t[0] - u, t[1] - v) < 6)) continue;
    P.trees.push([u, v, 0.8 + R() * 0.5]);
  }
  // ---- open yard spots people walk between (not inside buildings)
  P.spots = [];
  for (let k = 0; k < 300 && P.spots.length < 14; k++) {
    const i = Math.floor(R() * NI), j = Math.floor(R() * NJ);
    if (!free[j * NI + i]) continue;
    P.spots.push([cu0(i), cv0(j)]);
  }
  for (const w of P.wings) for (let s2 = 2; s2 < w.L - ST; s2 += RW) P.spots.push(wingPt(w, s2, 1.2)); // along the corridors
  if (P.court) P.spots.push([P.court.c[0], P.court.c[1]]);
  // the stall outside the gate (on the pavement, not in the street)
  P.stall = null;
  for (const b of [-2.2, -1.7, -0.8]) { // the last one flush with the wall, where the pavement is narrow
    for (const a of [-7, 8, -9, 10, -11, 12, -15, 16, -20, 21, -26, 27]) {
      const [u, v] = G(a, b), [x, z] = toW(u, v), [x2, z2] = toW(...G(a, b - 1.1));
      if (net && (b < -1 ? net.roadNear(x, z, 0.5, -1, true) || net.roadNear(x2, z2, -0.3, -1, true) : net.roadNear(x, z, 0, -1, true))) continue;
      if (!inPoly(lp, u, v)) { P.stall = { u, v, a, b }; break; }
    }
    if (P.stall) break;
  }
  return P;
}

const wingPt = (w, s, t) => [w.o[0] + s * w.A[0] + t * w.B[0], w.o[1] + s * w.A[1] + t * w.B[1]];

// ---------------------------------------------------------------- building a school
function buildSchool(P, sh) {
  const M = new Mesher(), MT = new Mesher(), GL = new Mesher(), LT = new Mesher(), KM = new KitMesh(P.pal);
  const kit = []; // detail pieces shown near you: [name, matrix, u, y, v]
  const obs = [], floors = [], chairs = [], fans = [], walls = [];
  const [wallC, trimC, roofC] = P.pal;
  const yb = P.yb;
  // an obstacle in the school frame (u, v, w along r's x, d), from y0 up to h
  const ob = (u, v, w, d, r, y0, h) => obs.push({ u, v, w, d, r, y0, h });
  const rect = (u0, v0, u1, v1, y, extra = {}) => floors.push({ u0: Math.min(u0, u1), u1: Math.max(u0, u1), v0: Math.min(v0, v1), v1: Math.max(v0, v1), y, ...extra });

  // ---- ground
  P.extraLamps = [];
  if (P.grounds) { buildGrounds(P, M, MT, ob, sh); floors.push({ ground: true, y: yb }); } else {
    const contour = P.lp.map(([u, v]) => new THREE.Vector2(u, v));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const t of tris) M.face(t.map((k) => [P.lp[k][0], yb, P.lp[k][1]]), GROUND, [0, 1, 0]);
    floors.push({ ground: true, y: yb });
  }
  // ---- perimeter wall (gaps where a street runs, and at the gate)
  const g = P.gate;
  const inside = (u, v) => P.blocks.some((b) => b.k !== 'roof' && b.k !== 'passage' && Math.abs((u - b.c[0]) * b.A[0] + (v - b.c[1]) * b.A[1]) < b.L / 2 - 0.3 && Math.abs((u - b.c[0]) * b.B[0] + (v - b.c[1]) * b.B[1]) < b.W / 2 - 0.3);
  const wallPiece = (p0, p1, N) => {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy);
    if (l < 0.05) return;
    const du = dx / l, dv = dy / l, u = (p0[0] + p1[0]) / 2, v = (p0[1] + p1[1]) / 2, r = Math.atan2(-dv, du);
    // a building that fills this stretch is the wall
    if (inside(u, v) && inside(p0[0], p0[1]) && inside(p1[0], p1[1])) return;
    M.box(u, yb - 1.4, v, l + 0.06, 3.6, 0.2, r, wallC);
    M.box(u, yb + 2.2, v, l + 0.08, 0.12, 0.3, r, trimC);
    M.box(p1[0], yb - 1.4, p1[1], 0.36, 3.75, 0.36, r, trimC);
    ob(u, v, l + 0.1, 0.24, r, yb - 1.4, yb + 2.2);
    walls.push({ u, v, du, dv, l, N, top: yb + 2.3 });
  };
  for (let k = 0; k < P.lp.length; k++) {
    const a = P.lp[k], b = P.lp[(k + 1) % P.lp.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.5) continue;
    const du = (b[0] - a[0]) / len, dv = (b[1] - a[1]) / len, r = Math.atan2(-dv, du);
    let N = [-dv, du];
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!inPoly(P.lp, m[0] + N[0], m[1] + N[1])) N = [-N[0], -N[1]];
    // the gate's edge is cut exactly round the gate
    const cuts = P.gates.filter((q) => q.edge === k).map((q) => [q.at - 3, q.at + 3]);
    if (k === g.edge) cuts.push([g.at - 3.9, g.at + 4.9]);
    cuts.sort((x, y) => x[0] - y[0]);
    const spans = []; let from = 0;
    for (const [x, y] of cuts) { spans.push([from, x]); from = Math.max(from, y); }
    spans.push([from, len]);
    for (const [ta, tb] of spans) {
      if (tb - ta < 0.05) continue;
      // points along the edge; where a street covers one it moves in until it is clear of the street
      const n = Math.max(1, Math.ceil(tb - ta)), pts = [];
      for (let q = 0; q <= n; q++) {
        const t = ta + (tb - ta) * q / n;
        let u = a[0] + du * t, v = a[1] + dv * t, d = 0;
        while (P.roadAt && d < 16 && P.roadAt(u + N[0] * d, v + N[1] * d)) d += 0.5;
        pts.push(d < 16 ? [u + N[0] * d, v + N[1] * d, d] : null);
      }
      // straight stretches become one piece, up to 4 m long
      for (let q = 0; q < n;) {
        const p0 = pts[q];
        if (!p0 || !pts[q + 1]) { q++; continue; }
        let e = q + 1;
        while (e < n && e - q < 4 && pts[e + 1] && Math.abs(pts[e][2] - p0[2]) < 0.01 && Math.abs(pts[e + 1][2] - p0[2]) < 0.01) e++;
        wallPiece(p0, pts[e], N);
        q = e;
      }
    }
  }
  // ---- the gate: pillars, the closed vehicle gate, an arch with the school's name, the booth
  {
    const r = Math.atan2(-g.T[1], g.T[0]);
    const B = (a, b, y, w, h, d, hex, m = M) => { const [u, v] = P.G(a, b); m.box(u, y, v, w, h, d, r, hex); };
    if (P.style) {
      KM.add(P.style + '_main', g.u, g.v, yb, g.T, g.N);
      for (const a of [-3.6, 4.6]) { const [u, v] = P.G(a, 1.35); ob(u, v, 0.2, 2.1, r, yb - 1, yb + 3.2); }
    }
    for (const a of [-3.6, -1.1, 4.6]) { if (!P.style) B(a, 0, yb - 0.2, 0.55, 3.6, 0.55, trimC); const [u, v] = P.G(a, 0); ob(u, v, 0.6, 0.6, r, yb - 1, yb + 3.4); }
    B(0.5, 0, yb + 3.4, 8.8, 0.7, 0.4, trimC);
    // vehicle gate: steel bars, closed
    if (!P.style) { B(1.75, 0, yb + 0.05, 5.1, 0.08, 0.08, STEEL, MT); B(1.75, 0, yb + 1.9, 5.1, 0.08, 0.08, STEEL, MT);
    for (let a = -0.75; a <= 4.25; a += 0.16) B(a, 0, yb + 0.05, 0.035, 1.9, 0.035, STEEL, MT); }
    { const [u, v] = P.G(1.75, 0); ob(u, v, 5.1, 0.3, r, yb - 1, yb + 2.1); }
    // booth just inside, by the people's door
    B(-5.2, 1.9, yb, 2.4, 1.0, 2.4, wallC); B(-5.2, 1.9, yb + 2.1, 2.4, 0.45, 2.4, wallC);
    B(-5.2, 1.9, yb + 2.55, 2.9, 0.15, 2.9, roofC);
    for (const [a, b, w, d] of [[-5.2, 0.7, 2.4, 0.06], [-5.2, 3.1, 2.4, 0.06], [-6.4, 1.9, 0.06, 2.4], [-4.0, 1.9, 0.06, 2.4]]) B(a, b, yb + 1.0, w, 1.1, d, '#fff', GL);
    { const [u, v] = P.G(-5.2, 1.9); ob(u, v, 2.5, 2.5, r, yb - 1, yb + 2.7); }
    P.doorA = -2.35; // the people's door: a from -3.3 to -1.4
  }
  if (P.blocks.length) buildCampus(P, M, MT, GL, LT, KM, ob, floors, sh);
  // ---- classroom wings
  for (const w of P.wings) buildWing(P, w, M, MT, GL, LT, ob, rect, floors, chairs, fans, kit, KM);
  // ---- canteen
  if (P.canteen) {
    const { c, rot } = P.canteen;
    const r = rot ? -Math.PI / 2 : 0;
    const C = (x, z) => rot ? [c[0] - z, c[1] + x] : [c[0] + x, c[1] + z];
    const B = (x, z, y, w, h, d, hex, m = M, solid = 0) => { const [u, v] = C(x, z); m.box(u, y, v, w, h, d, r, hex); if (solid) ob(u, v, w + 0.05, d + 0.05, r, yb - 1, y + h); };
    B(0, 0, yb - 0.3, 12, 0.45, 8, TILE);
    rect(...C(-6, -4), ...C(6, 4), yb + 0.15);
    // low walls with a way in at the front (z = -4: towards the yard)
    B(0, 3.9, yb + 0.15, 12, 1.0, 0.2, wallC, M, 1);
    B(-5.9, 0, yb + 0.15, 0.2, 1.0, 8, wallC, M, 1); B(5.9, 0, yb + 0.15, 0.2, 1.0, 8, wallC, M, 1);
    B(-3.6, -3.9, yb + 0.15, 4.8, 1.0, 0.2, wallC, M, 1); B(3.6, -3.9, yb + 0.15, 4.8, 1.0, 0.2, wallC, M, 1);
    for (const [x, z] of [[-5.9, -3.9], [5.9, -3.9], [-5.9, 3.9], [5.9, 3.9], [0, -3.9], [0, 3.9]]) B(x, z, yb + 0.15, 0.25, 3.1, 0.25, trimC);
    B(0, 0, yb + 3.25, 13, 0.2, 9, roofC);
    { const [u, v] = C(0, -4.55); const sg = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.8), sh.canteenSign); sg.position.set(u, yb + 2.75, v); sg.rotation.y = r + Math.PI; P.extra.push(sg); }
    // counter along the back, food in a glass case
    B(0, 3.0, yb + 0.15, 7, 0.95, 0.7, '#8a5a32', M, 1);
    B(0, 3.0, yb + 1.1, 6.6, 0.45, 0.6, '#fff', GL);
    for (let k = -3; k <= 3; k++) B(k * 0.9, 3.0, yb + 1.12, 0.6, 0.12, 0.4, ['#e8c06a', '#c8642a', '#f2e6c8', '#a6532c'][(k + 3) % 4]);
    // tables and benches
    for (const x of [-3.5, 0, 3.5]) {
      B(x, -0.6, yb + 0.15, 2.4, 0.75, 0.9, WOOD, M, 1);
      for (const z of [-1.4, 0.2]) B(x, z, yb + 0.15, 2.4, 0.45, 0.35, WOOD);
    }
    P.counter = C(0, 2.0); P.cook = C(0, 3.6);
  }
  // ---- flagpole
  {
    const [u, v] = P.flag;
    M.box(u, yb, v, 2.6, 0.25, 2.6, P.yaw, CONC); M.box(u, yb + 0.25, v, 1.8, 0.25, 1.8, P.yaw, CONC);
    MT.box(u, yb + 0.5, v, 0.09, 9.5, 0.09, 0, '#d8d8d8');
    rect(u - 1.3, v - 1.3, u + 1.3, v + 1.3, yb + 0.25); rect(u - 0.9, v - 0.9, u + 0.9, v + 0.9, yb + 0.5);
    ob(u, v, 0.25, 0.25, 0, yb, yb + 10);
  }
  // ---- trees
  for (const [u, v, k] of P.trees) {
    M.box(u, yb, v, 0.32 * k, 2.6 * k, 0.32 * k, 0.4, '#5a4330');
    for (let q = 0; q < 3; q++) M.box(u + (q - 1) * 0.6 * k, yb + (2.2 + q * 0.5) * k, v + ((q * 7) % 3 - 1) * 0.5 * k, 2.6 * k, 1.5 * k, 2.4 * k, q * 0.7, ['#3f6b35', '#4b7a3c', '#365e2e'][q], true);
    ob(u, v, 0.4, 0.4, 0, yb, yb + 3);
  }
  // ---- the uniform stall outside
  if (P.stall) {
    const { u, v } = P.stall, r = Math.atan2(-g.T[1], g.T[0]);
    M.box(u, yb - 0.3, v, 2.2, 1.15, 0.9, r, '#2b2b2b');
    for (let k = 0; k < 5; k++) M.box(u - 0.8 + k * 0.4, yb + 0.85, v, 0.32, 0.06 + (k % 2) * 0.03, 0.45, r, k % 2 ? '#1f2a44' : '#f2f2ee');
    const [pu, pv] = P.G(P.stall.a + 1.3, P.stall.b + 0.6);
    MT.box(pu, yb - 0.3, pv, 0.05, 2.9, 0.05, 0, STEEL);
    const um = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.5, 8, 1, true), new THREE.MeshStandardMaterial({ color: '#1d5fa8', side: THREE.DoubleSide, roughness: 0.8 }));
    um.position.set(pu, yb + 2.6, pv); P.extra.push(um);
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.5), sh.stallSign);
    const [su, sv] = [u - g.N[0] * 0.46, v - g.N[1] * 0.46];
    sg.position.set(su, yb + 0.5, sv); sg.rotation.y = Math.atan2(-g.N[0], -g.N[1]); P.extra.push(sg);
    ob(u, v, 2.2, 0.9, r, yb - 1, yb + 0.9);
  }
  return { M, MT, GL, LT, KM, kit, obs, floors, chairs, fans, walls };
}

function buildWing(P, w, M, MT, GL, LT, ob, rect, floors, chairs, fans, kit = [], KM = null) {
  const { L, n, F } = w, yb = P.yb;
  const WD = w.D, FEND = WD - 1.9, RW = (L - ST) / n;
  const [wallC, trimC, roofC] = P.pal;
  const r = Math.atan2(-w.A[1], w.A[0]);
  const at = (s, t) => wingPt(w, s, t);
  // a box over s0..s1, t0..t1, y0..y1 (optionally an obstacle)
  const bx = (m, s0, s1, t0, t1, y0, y1, hex, solid = false) => {
    const [u, v] = at((s0 + s1) / 2, (t0 + t1) / 2);
    m.box(u, y0, v, s1 - s0, y1 - y0, t1 - t0, r, hex, y0 > yb + 0.5);
    if (solid) ob(u, v, s1 - s0, t1 - t0, r, y0 <= yb ? yb - 1 : y0, y1);
  };
  const flat = (s0, s1, t0, t1, y, extra) => floors.push({ o: w.o, A: w.A, B: w.B, s0, s1, t0: Math.min(t0, t1), t1: Math.max(t0, t1), y, ...extra });
  const ramp = (s0, s1, t0, t1, y0, y1) => flat(s0, s1, t0, t1, y0, { ax: 't', c0: t0, c1: t1, y1 });
  const SB = L - ST; // where the stairs start
  // the Blender-made details for this school's style
  const nb = [-w.B[0], -w.B[1]], na = [-w.A[0], -w.A[1]];
  const put = (name, s, t, y, along, into, sx = 1) => { if (!P.style) return; const [u, v] = at(s, t); kit.push([/^(acu|pipe)$/.test(name) ? name : P.style + '_' + name, place(u, y, v, along, into, sx), u, y, v]); };
  const flip = -w.A[1] * w.B[0] + w.A[0] * w.B[1] < 0; // which end of a bay its column is on
  bx(M, -0.3, L + 0.3, -0.3, WD + 0.3, yb - 1.4, yb + 0.02, CONC);
  for (let f = 0; f < F; f++) {
    const y = yb + f * FH, top = y + WALLH;
    // floor slabs (upper floors leave the stairwell open)
    if (f > 0) {
      bx(M, 0, SB, 0, WD, y - 0.2, y, TILE);
      bx(M, SB, L, 0, COR, y - 0.2, y, TILE);
      bx(M, 0, L, -0.06, 0.04, y - 0.32, y + 0.02, trimC); // edge band
    }
    flat(0, SB, 0, WD, y); flat(SB, L, 0, COR, y);
    if (f === 0) flat(SB, L, COR, WD, y);
    // corridor: columns, and a railing upstairs
    const nc = Math.max(2, Math.round(L / 4));
    const lob = f === 0 && w.lobby !== undefined ? (w.lobby + 0.5) * RW : -99; // nothing stands in front of a lobby's doors
    for (let k = 0; k <= nc; k++) { const s = clamp(L * k / nc, 0.2, L - 0.2); if (Math.abs(s - lob) > 2.7) bx(M, s - 0.18, s + 0.18, 0.02, 0.38, y, top, trimC); }
    for (let k = 0; k < nc; k++) { const s = L * (k + 0.5) / nc; if (Math.abs(s - lob) > 2.7 + L / nc / 2) put('bay', s, 0, y, w.A, w.B, L / nc / 4); if (f > 0) put('rail', s, 0, y, w.A, w.B, L / nc / 4); }
    put('post', flip ? 0.2 : L - 0.2, 0, y, w.A, w.B);
    if (w.D > 9 && !w.hidden) { bx(GL, -0.1, -0.08, COR + (WD - COR) / 2 - 1.4, COR + (WD - COR) / 2 + 1.4, y + 0.9, y + 2.4, '#fff'); put('win', -0.08, COR + (WD - COR) / 2, y, w.B, w.A); }
    if (f > 0) {
      bx(M, 0, L, 0.02, 0.14, y, y + 0.95, wallC, true);
      bx(MT, 0, L, 0, 0.16, y + 0.95, y + 1.02, STEEL);
    }
    // classrooms
    for (let k = 0; k < n; k++) {
      const s0 = k * RW, s1 = s0 + RW, t0 = COR, t1 = WD;
      if (f === 0 && k === w.lobby) { // the way through from a gate: open front and back, a desk, no lessons
        const sm = (s0 + s1) / 2;
        for (const [t, out] of [[t0, 1], [t1 - 0.15, -1]]) {
          bx(M, s0, sm - 2.8, t, t + 0.15, y, top, wallC, true); bx(M, sm + 2.8, s1, t, t + 0.15, y, top, wallC, true); bx(M, sm - 2.8, sm + 2.8, t, t + 0.15, y + 2.7, top, wallC);
          if (!(out < 0 && w.hidden)) { const [u, v] = at(sm, out > 0 ? t : t + 0.15); KM.add('portal', u, v, y, w.A, out > 0 ? w.B : nb); }
        }
        bx(M, s0 - 0.075, s0 + 0.075, t0, t1, y, top, wallC, true);
        bx(M, s0 + 0.08, s0 + 0.12, t0 + 0.8, t1 - 0.8, y + 0.9, y + 2.3, trimC); bx(M, s0 + 0.12, s0 + 0.14, t0 + 0.95, t1 - 0.95, y + 1.0, y + 2.2, '#c9a56a');
        for (let q = 0; q < 7; q++) bx(M, s0 + 0.14, s0 + 0.15, t0 + 1.2 + q * 0.75, t0 + 1.65 + q * 0.75, y + 1.2 + (q % 3) * 0.2, y + 1.75 + (q % 2) * 0.2, ['#f4f1e8', '#e9d36b', '#8fb7d6', '#f0b7a8'][q % 4]);
        { const [u, v] = at(s1 - 0.75, (t0 + t1) / 2); KM.add('desk', u, v, y, w.B, na); ob(u, v, 0.8, 2.8, r, yb - 1, y + 1.1); }
        for (const t of [t0 + 0.7, t1 - 0.7]) { const [u, v] = at(s1 - 0.5, t); KM.add('pot', u, v, y, w.A, w.B); }
        for (const q of [-1.6, 1.6]) { const [u, v] = at(sm + q, (t0 + t1) / 2); LT.box(u, top - 0.06, v, 1.25, 0.05, 0.1, r, '#fff'); }
        bx(M, sm - 2.8, sm + 2.8, 0.2, t1 + 0.1, y + 0.02, y + 0.03, trimC); bx(M, sm - 2.5, sm + 2.5, 0.2, t1 + 0.1, y + 0.025, y + 0.036, '#a89f8d');
        continue;
      }
      // corridor wall: a door, then a window
      bx(M, s0, s0 + 0.7, t0, t0 + 0.15, y, top, wallC, true);
      bx(M, s0 + 0.7, s0 + 1.7, t0, t0 + 0.15, y + 2.2, top, wallC);
      bx(M, s0 + 1.7, s0 + 2.4, t0, t0 + 0.15, y, top, wallC);
      bx(M, s0 + 2.4, s1 - 0.5, t0, t0 + 0.15, y, y + 1.0, wallC);
      bx(M, s0 + 2.4, s1 - 0.5, t0, t0 + 0.15, y + 2.3, top, wallC);
      bx(M, s1 - 0.5, s1, t0, t0 + 0.15, y, top, wallC);
      bx(GL, s0 + 2.4, s1 - 0.5, t0 + 0.05, t0 + 0.1, y + 1.0, y + 2.3, '#fff');
      { const [u, v] = at((s0 + 1.7 + s1) / 2, t0 + 0.075); ob(u, v, s1 - s0 - 1.7, 0.2, r, f ? y : yb - 1, top); }
      bx(M, s0 + 1.66, s0 + 1.72, t0 + 0.15, t0 + 1.1, y, y + 2.15, WOOD); // the door, open
      // back wall: two windows
      bx(M, s0, s0 + 0.8, t1 - 0.15, t1, y, top, wallC);
      bx(M, s0 + 3.6, s0 + 4.4, t1 - 0.15, t1, y, top, wallC);
      bx(M, s1 - 0.8, s1, t1 - 0.15, t1, y, top, wallC);
      for (const [a, b] of [[s0 + 0.8, s0 + 3.6], [s0 + 4.4, s1 - 0.8]]) {
        bx(M, a, b, t1 - 0.15, t1, y, y + 0.9, wallC); bx(M, a, b, t1 - 0.15, t1, y + 2.4, top, wallC);
        bx(GL, a, b, t1 - 0.1, t1 - 0.05, y + 0.9, y + 2.4, '#fff');
        if (P.style && !w.hidden) { put('win', (a + b) / 2, t1, y, w.A, nb, (b - a) / 2.8); if (f && (k * 3 + f * 5 + (a > s0 + 2 ? 1 : 0)) % 4 === 0) put('acu', (a + b) / 2 + 0.6, t1, y + 0.02, w.A, nb); }
        else for (let q = a + 0.35; q < b; q += 0.35) bx(MT, q - 0.012, q + 0.012, t1 + 0.0, t1 + 0.03, y + 0.9, y + 2.4, STEEL);
      }
      { const [u, v] = at((s0 + s1) / 2, t1 - 0.075); ob(u, v, RW, 0.2, r, f ? y : yb - 1, top); }
      if (P.style && !w.hidden && k % 2 === 0) put('pipe', s0 + 0.25, t1, y, w.A, nb);
      // the wall between this room and the one before (or the end of the wing)
      bx(M, s0 - 0.075, s0 + 0.075, t0, t1, y, top, wallC, true);
      // blackboard, teacher's table, armchairs, lights, fans
      bx(M, s0 + 0.08, s0 + 0.13, t0 + 1.4, t1 - 1.4, y + 0.85, y + 2.15, '#6b4a2c');
      bx(M, s0 + 0.12, s0 + 0.16, t0 + 1.5, t1 - 1.5, y + 0.95, y + 2.05, '#2a4a37');
      bx(M, s0 + 1.0, s0 + 1.75, t0 + 1.6, t0 + 3.0, y, y + 0.76, WOOD, true);
      for (let s = s0 + 2.7; s < s1 - 0.5; s += 1.05) for (let t = t0 + 0.9; t < t1 - 0.6; t += 0.95) { const [u, v] = at(s, t); chairs.push([u, y, v, r]); }
      for (const s of [s0 + 2.8, s0 + 5.6]) {
        const [u, v] = at(s, (t0 + t1) / 2);
        LT.box(u, top - 0.06, v, 1.25, 0.05, 0.1, r, '#fff');
        const [fu, fv] = at(s - 1.0, (t0 + t1) / 2); fans.push([fu, top - 0.5, fv]);
      }
    }
    bx(M, SB - 0.075, SB + 0.075, COR, WD, y, top, wallC, true);
    // the stairwell: end wall (with a window) and back wall
    bx(M, L - 0.15, L, COR, WD, y, y + 0.9, wallC); bx(M, L - 0.15, L, COR, WD, y + 2.4, top, wallC);
    bx(M, L - 0.15, L, COR, COR + 1.5, y + 0.9, y + 2.4, wallC); bx(M, L - 0.15, L, WD - 1.5, WD, y + 0.9, y + 2.4, wallC);
    bx(GL, L - 0.1, L - 0.05, COR + 1.5, WD - 1.5, y + 0.9, y + 2.4, '#fff');
    { const [u, v] = at(L - 0.075, (COR + WD) / 2); ob(u, v, 0.2, WD - COR, r, f ? y : yb - 1, top); }
    bx(M, SB, L, WD - 0.15, WD, y, top, wallC, true);
    // the corridor's end
    bx(M, L - 0.15, L, 0, COR, y + 1.0, top, wallC);
    if (f < F - 1) {
      // two flights and a landing up to the next floor
      const tr = (FEND - COR) / 10;
      for (let q = 0; q < 10; q++) {
        const ta = COR + q * tr, ya = y + (q + 1) * 0.17;
        bx(M, SB + 0.15, SB + 2.1, ta, ta + tr, f === 0 ? y : ya - 0.35, ya, CONC);
        const tb = FEND - (q + 1) * tr, ybb = y + 1.7 + (q + 1) * 0.17;
        bx(M, SB + 2.3, L - 0.15, tb, tb + tr, ybb - 0.35, ybb, CONC);
      }
      bx(M, SB + 0.15, L - 0.15, FEND, WD - 0.15, y + 1.5, y + 1.7, CONC);
      ramp(SB + 0.15, SB + 2.1, COR, FEND, y, y + 1.7);
      flat(SB + 0.15, L - 0.15, FEND, WD - 0.15, y + 1.7);
      ramp(SB + 2.3, L - 0.15, FEND, COR, y + 1.7, y + 3.4);
      bx(M, SB + 2.1, SB + 2.3, COR + 0.3, FEND - 0.05, y, y + FH, wallC, true);
    } else {
      // top floor: a railing where the stairs come up
      bx(M, SB + 0.15, SB + 2.15, COR - 0.05, COR + 0.07, y, y + 1.0, wallC, true);
    }
  }
  // roof: a slab, then a pitched metal roof over the whole wing
  const yt = yb + F * FH;
  bx(M, 0, L, 0, WD, yt - 0.2, yt, CONC);
  bx(M, 0, L, -0.06, 0.04, yt - 0.32, yt + 0.02, trimC);
  if (w.flat) {
    { const nc = Math.max(1, Math.round(L / 4)); for (let k = 0; k < nc; k++) { const s = L * (k + 0.5) / nc; put('cornice', s, -0.1, yt, w.A, w.B, L / nc / 4); if (!w.hidden) put('cornice', s, WD + 0.1, yt, w.A, nb, L / nc / 4); } }
    bx(M, -0.1, L + 0.1, -0.1, 0.15, yt, yt + 0.9, wallC); bx(M, -0.1, L + 0.1, WD - 0.15, WD + 0.1, yt, yt + 0.9, wallC);
    bx(M, -0.1, 0.15, 0, WD, yt, yt + 0.9, wallC); bx(M, L - 0.15, L + 0.1, 0, WD, yt, yt + 0.9, wallC);
    bx(M, -0.18, L + 0.18, -0.18, 0.2, yt + 0.9, yt + 1, trimC); bx(M, -0.18, L + 0.18, WD - 0.2, WD + 0.18, yt + 0.9, yt + 1, trimC);
    return;
  }
  const eave = yt + 0.15, ridge = yt + 2.1;
  const R = (s, t, y) => { const [u, v] = at(s, t); return [u, y, v]; };
  M.face([R(-0.7, -0.8, eave), R(L + 0.7, -0.8, eave), R(L + 0.7, WD / 2, ridge), R(-0.7, WD / 2, ridge)], roofC, [0, 1, 0]);
  M.face([R(-0.7, WD + 0.8, eave), R(L + 0.7, WD + 0.8, eave), R(L + 0.7, WD / 2, ridge), R(-0.7, WD / 2, ridge)], roofC, [0, 1, 0]);
  M.face([R(-0.7, -0.8, eave - 0.02), R(L + 0.7, -0.8, eave - 0.02), R(L + 0.7, WD / 2, ridge - 0.02), R(-0.7, WD / 2, ridge - 0.02)], '#7d7a73', [0, -1, 0]);
  M.face([R(-0.7, WD + 0.8, eave - 0.02), R(L + 0.7, WD + 0.8, eave - 0.02), R(L + 0.7, WD / 2, ridge - 0.02), R(-0.7, WD / 2, ridge - 0.02)], '#7d7a73', [0, -1, 0]);
  for (const s of [0, L]) M.face([R(s, 0, yt), R(s, WD, yt), R(s, WD / 2, ridge - 0.05)], wallC, [s ? w.A[0] : -w.A[0], 0, s ? w.A[1] : -w.A[1]]);
}

// ---------------------------------------------------------------- the school system
export class Schools {
  constructor(game) {
    this.game = game;
    this.world = game.world;
    this.enabled = !!(this.world.city && this.world.cityStream);
    this.plans = new Map(); // school -> plan
    this.built = new Map(); // school -> { group, obstacles, floors, walls }
    this.cur = null; // the school with furniture and people
    this.t = 0;
    this._scan = 0;
    this._want = [];
    this.world.schools = this;
    this._applyOutfit();
  }

  dispose() {
    for (const s of [...this.built.keys()]) this._drop(s);
    this._undetail();
    if (this.people) for (const p of this.people) this.game.scene.remove(p.char.root);
    if (this.world.schools === this) this.world.schools = null;
  }

  _plan(s) {
    let P = this.plans.get(s);
    if (!P) {
      const net = this.world.net;
      P = makePlan(s, net, this.world.terrain);
      P.roadAt = (u, v) => { const [x, z] = P.toW(u, v); return !!(net && net.roadNear(x, z, 0.3, -1, true)); };
      this.plans.set(s, P);
    }
    return P;
  }

  _build(s) {
    const sh = shared();
    const P = this._plan(s);
    P.extra = [];
    const B = buildSchool(P, sh);
    const group = new THREE.Group();
    group.position.set(P.ox, 0, P.oz);
    group.rotation.y = P.yaw;
    group.name = 'school';
    const add = (m, mat, shadow = true) => {
      if (!m.i.length) return;
      const mesh = new THREE.Mesh(m.geo(), mat);
      mesh.castShadow = shadow; mesh.receiveShadow = true;
      group.add(mesh);
    };
    add(B.M, sh.v); add(B.MT, sh.metal); add(B.GL, sh.glass, false); add(B.LT, sh.light, false); add(B.KM, kitMaterial());
    for (const e of P.extra) group.add(e);
    for (const { c, Lc, Wc, r } of P.courts || []) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(Lc, Wc), sh.court);
      m.rotation.order = 'YXZ'; m.rotation.set(-Math.PI / 2, r, 0);
      m.position.set(c[0], P.yb + 0.135, c[1]); group.add(m);
    }
    // the school's name over the gate, both sides
    {
      const name = s.name;
      const tex = sh.canvasTex(1024, 96, (c, w, h) => {
        c.fillStyle = P.pal[1]; c.fillRect(0, 0, w, h);
        c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
        let fs = 54; c.font = `bold ${fs}px system-ui, sans-serif`;
        while (c.measureText(name.toUpperCase()).width > w - 40 && fs > 20) { fs -= 2; c.font = `bold ${fs}px system-ui, sans-serif`; }
        c.fillText(name.toUpperCase(), w / 2, h / 2 + 2);
      });
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 });
      const g = P.gate;
      for (const sd of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(P.style === 'jc' ? 7.3 : 8.4, 0.62), mat);
        const [u, v] = P.G(0.5, sd * 0.215);
        m.position.set(u, P.yb + 3.75, v);
        m.rotation.y = Math.atan2(g.N[0] * sd, g.N[1] * sd);
        group.add(m);
      }
      P.signMat = mat;
    }
    // the flag
    {
      const geo = new THREE.PlaneGeometry(1.8, 0.9, 12, 4);
      geo.translate(0.9, 0, 0);
      const m = new THREE.Mesh(geo, sh.flag);
      m.position.set(P.flag[0] + 0.05, P.yb + 9.4, P.flag[1]);
      m.castShadow = true;
      group.add(m);
      P.flagMesh = m; P.flagBase = geo.attributes.position.array.slice();
    }
    this.game.scene.add(group);
    // obstacles and floors in world coordinates
    const obstacles = B.obs.map((o) => {
      const [x, z] = P.toW(o.u, o.v);
      return { x, z, w: o.w, d: o.d, yaw: P.yaw + o.r, y0: o.y0, h: o.h, school: true };
    });
    for (const o of obstacles) this.world.addObstacle(o);
    this.built.set(s, { group, obstacles, floors: B.floors, walls: B.walls, chairs: B.chairs, fans: B.fans, kit: B.kit, P });
  }

  _drop(s) {
    const b = this.built.get(s);
    if (!b) return;
    if (this.cur === s) this._undetail();
    this.built.delete(s);
    this.world.removeObstacles(b.obstacles);
    this.game.scene.remove(b.group);
    b.group.traverse((m) => { if (m.geometry) m.geometry.dispose(); });
    b.P.signMat?.map?.dispose(); b.P.signMat?.dispose();
    for (const e of b.P.extra) if (e.userData.shared) e.dispose(); else if (e.material && e.material !== SH.stallSign && e.material !== SH.canteenSign) { e.material.map?.dispose(); e.material.dispose(); };
  }

  // where you stand inside a school: the highest floor not more than a step above refY
  floorAt(x, z, refY) {
    if (!this.built.size) return -Infinity;
    let best = -Infinity;
    for (const s of campusesNear(x, z, 0)) {
      const b = this.built.get(s);
      if (!b) continue;
      const box = s.box;
      if (x < box[0] - 1 || x > box[2] + 1 || z < box[1] - 1 || z > box[3] + 1) continue;
      const P = b.P, [u, v] = P.toL(x, z);
      const ref = refY < -1e8 ? P.yb + 0.1 : refY;
      for (const f of b.floors) {
        let y;
        if (f.ground) { if (!inPoly(P.lp, u, v)) continue; y = f.y; if (y > ref + 1.6) continue; } else {
          if (f.y > ref + 0.65 || (f.y1 ?? f.y) <= best) continue;
          let s2 = 0, t = 0;
          if (f.A) {
            const du = u - f.o[0], dv = v - f.o[1]; s2 = du * f.A[0] + dv * f.A[1]; t = du * f.B[0] + dv * f.B[1];
            if (s2 < f.s0 || s2 > f.s1 || t < f.t0 || t > f.t1) continue;
          } else if (u < f.u0 || u > f.u1 || v < f.v0 || v > f.v1) continue;
          y = f.y;
          if (f.ax) { const c = f.ax === 't' ? t : s2; y = f.y + (f.y1 - f.y) * clamp((c - f.c0) / (f.c1 - f.c0), 0, 1); }
          if (y > ref + 0.65) continue;
        }
        if (y > best) best = y;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- outfit
  _applyOutfit() {
    const ch = this.game.onFoot?.char, d = this.game.save.data;
    if (!ch || !ch.outfit) return;
    if (d.uniformOn) ch.outfit('#f4f4ef', '#1f2a44'); else ch.outfit(null, null);
  }

  // ---------------------------------------------------------------- what INTERACT does here
  // { kind: 'school', pri: 'high' | 'low', label, btn, act }
  target(f) {
    const b = this.cur && this.built.get(this.cur);
    if (!b || !f.active) return null;
    const P = b.P, [u, v] = P.toL(f.x, f.z), d = this.game.save.data;
    if (P.stall && Math.abs(f.y - P.yb) < 1.5) {
      const [su, sv] = [P.stall.u - P.gate.N[0] * 1.0, P.stall.v - P.gate.N[1] * 1.0];
      if (Math.hypot(u - su, v - sv) < 1.7) {
        if (d.uniformOn) return { kind: 'school', pri: 'high', label: 'Change back into your own clothes', btn: 'CHANGE', act: () => this._wear(false) };
        if (d.uniformOwned) return { kind: 'school', pri: 'high', label: 'Put on your school uniform', btn: 'UNIFORM', act: () => this._wear(true) };
        return { kind: 'school', pri: 'high', label: `Buy a school uniform ₱${UNIFORM_PRICE}`, btn: 'BUY UNIFORM', act: () => this._buyUniform() };
      }
    }
    if (P.counter && Math.abs(f.y - P.yb) < 1.5 && Math.hypot(u - P.counter[0], v - P.counter[1]) < 1.5 && !(f.eatT > 0)) {
      return { kind: 'school', pri: 'high', label: `Buy merienda ₱${MERIENDA}`, btn: 'BUY FOOD', act: () => this._eat() };
    }
    // climb the wall (not at the gate)
    for (const w of b.walls) {
      const a = (u - w.u) * w.du + (v - w.v) * w.dv, n = (u - w.u) * w.N[0] + (v - w.v) * w.N[1];
      if (Math.abs(a) < w.l / 2 && Math.abs(n) < 0.95 && f.y < w.top - 1) {
        return { kind: 'school', pri: 'low', label: n < 0 ? 'Climb over the wall' : 'Climb back out over the wall', btn: 'CLIMB', act: () => this._climb(w, n) };
      }
    }
    return null;
  }

  _wear(on) {
    const d = this.game.save.data;
    d.uniformOn = on; this.game.save.save();
    this._applyOutfit();
    this.game.hud.hint(on ? 'Wearing a school uniform: the guards will let you in' : 'Back in your own clothes', 2.2);
  }

  _buyUniform() {
    const g = this.game;
    if (!g.save.spend(UNIFORM_PRICE)) { g.hud.hint(`Not enough cash for a uniform (₱${UNIFORM_PRICE})`, 2); return; }
    g.save.data.uniformOwned = true;
    g.audio.reward?.();
    this._wear(true);
    g.hud.hint(`School uniform ₱${UNIFORM_PRICE} · the guards will let you in. Change back here any time`, 3.2);
  }

  _eat() {
    const g = this.game;
    if (!g.save.spend(MERIENDA)) { g.hud.hint(`Not enough cash (₱${MERIENDA})`, 2); return; }
    g.audio.reward?.();
    g.onFoot.eat(4);
    const nd = g.save.data.needs;
    if (nd) { nd.hunger = Math.min(1, nd.hunger + 0.25); nd.energy = Math.min(1, nd.energy + 0.1); }
    g.hud.hint(`Pancit canton and a soft drink from the canteen · ₱${MERIENDA}`, 2.6);
  }

  _climb(w, n) {
    const f = this.game.onFoot, P = this.built.get(this.cur).P;
    const side = n < 0 ? 1 : -1; // to the other side, at the same place along the wall
    const [u, v] = P.toL(f.x, f.z), a = (u - w.u) * w.du + (v - w.v) * w.dv;
    const [x, z] = P.toW(w.u + w.du * a + w.N[0] * side * 1.0, w.v + w.dv * a + w.N[1] * side * 1.0);
    f.heading = Math.atan2(x - f.x, z - f.z);
    f.x = x; f.z = z; f._px = x; f._pz = z;
    f.y = w.top + 0.1; f.vy = 1.5; f.air = true; f.vx = f.vz = 0;
    this.game.audio.footstep?.(true);
    this.game.hud.hint(side > 0 ? 'Over the wall' : 'Back out over the wall', 2);
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    if (!this.enabled) return;
    const g = this.game, s = g.session;
    if (!s || !s.player) return;
    const foot = g.onFoot.active;
    const fx = foot ? g.onFoot.x : s.player.x, fz = foot ? g.onFoot.z : s.player.z;
    this.t += dt;
    { const k = clamp((g.env.darkness - 0.3) / 0.5, 0, 1), L = lampMats(); L.head.emissiveIntensity = k * 6; L.pool.opacity = k * 0.9; } // campus lamps at night
    if ((this._scan -= dt) <= 0) {
      this._scan = 0.6;
      const want = [];
      for (const sc of campusesNear(fx, fz, DROP_R)) {
        const d = Math.hypot(sc.cx - fx, sc.cz - fz);
        if (d < BUILD_R) want.push([d, sc]);
      }
      want.sort((a, b) => a[0] - b[0]);
      this._want = want.map((w) => w[1]);
      for (const sc of [...this.built.keys()]) if (Math.hypot(sc.cx - fx, sc.cz - fz) > DROP_R) this._drop(sc);
    }
    // one new school a frame (nearest first)
    if (kitReady()) for (const sc of this._want) if (!this.built.has(sc)) { if (this.plans.has(sc)) this._build(sc); else this._plan(sc); break; } // planned one frame, built the next
    // furniture and people for the school you're at
    let near = null, nd = DETAIL_R;
    for (const sc of this.built.keys()) {
      const b = sc.box, dx = Math.max(b[0] - fx, 0, fx - b[2]), dz = Math.max(b[1] - fz, 0, fz - b[3]), d = Math.hypot(dx, dz);
      if (d < nd) { nd = d; near = sc; }
    }
    if (near !== this.cur) { this._undetail(); if (near) this._detail(near); }
    if (this.cur) this._animate(dt, foot);
  }

  _detail(s) {
    const b = this.built.get(s), sh = shared();
    this.cur = s;
    const P = b.P;
    // furniture only in the rooms round you (a campus has thousands of chairs)
    const chairs = new THREE.InstancedMesh(sh.chair, sh.v, 420), fans = new THREE.InstancedMesh(sh.fan, sh.v, 60);
    chairs.count = fans.count = 0;
    chairs.castShadow = false; chairs.receiveShadow = true; chairs.frustumCulled = fans.frustumCulled = false;
    b.group.add(chairs, fans);
    // the Blender-made details, one instanced mesh a kind, filled with what is near you
    const kit = new Map();
    for (const e of b.kit) { let k = kit.get(e[0]); if (!k) kit.set(e[0], (k = { list: [], mesh: null })); k.list.push(e); }
    for (const [name, k] of kit) {
      const m = (k.mesh = new THREE.InstancedMesh(kitGeometry(name, P.pal), kitMaterial(), Math.min(k.list.length, KIT_MAX)));
      m.count = 0; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = false; b.group.add(m);
    }
    this._det = { chairs, fans, kit, b, near: [], t: 0 };
    // the guards, the only people about: one at the main gate, one at the side gate nearest you, one walking the grounds
    if (!this.people) {
      const mk = (role) => { const c = new Character({ real: true, guard: true, jacket: '#dbe6f2', pants: '#1d2433', shoes: '#15161a' }); c.root.visible = false; this.game.scene.add(c.root); return { char: c, role, x: 0, z: 0, y: 0, h: 0, sp: 0 }; };
      this.people = [mk('gate'), mk('gate'), mk('patrol')];
    }
    const R = rng(s.id + 99);
    const W = (u, v) => P.toW(u, v);
    for (const p of this.people) {
      let u, v, show = true;
      if (p.role === 'gate') {
        p.gate = p === this.people[0] ? P.gate : this._nearGate(P);
        if (!p.gate) { p.show = p.char.root.visible = false; continue; }
        [u, v] = this._post(P, p.gate);
      } else { const G0 = P.G(0, 14), sp = P.spots.slice().sort((a, c) => Math.hypot(a[0] - G0[0], a[1] - G0[1]) - Math.hypot(c[0] - G0[0], c[1] - G0[1]))[Math.floor(R() * Math.min(4, P.spots.length))] || G0; [u, v] = sp; }
      const [x, z] = W(u, v);
      Object.assign(p, { x, z, y: P.yb, h: 0, sp: 0, tgt: null, wait: R() * 3, state: 'idle', phone: 6 + R() * 8, phoneT: 0, chase: 0 });
      p.prev = null; p.block = 0;
      if (p.role === 'gate') p.h = this._outward(P, p.gate);
      p.char.root.visible = show; p.show = show;
    }
  }

  // where a gate's guard stands (beside the way in), the way in along the wall, and the way the guard faces
  _post(P, q) { const [a, b] = q === P.gate ? [-0.55, 1.25] : [-0.1, 1.15]; return [q.u + q.T[0] * a + q.N[0] * b, q.v + q.T[1] * a + q.N[1] * b]; }
  _door(P, q) { return q === P.gate ? P.doorA : 1.68; }
  _outward(P, q) { return Math.atan2(-(q.N[0] * P.ux + q.N[1] * P.vx), -(q.N[0] * P.uz + q.N[1] * P.vz)); }
  _nearGate(P) {
    const f = this.game.onFoot, w = f.active ? f : this.game.session.player, [u, v] = P.toL(w.x, w.z);
    return P.gates.slice().sort((a, b) => Math.hypot(a.u - u, a.v - v) - Math.hypot(b.u - u, b.v - v))[0] || null;
  }

  _undetail() {
    if (this._det) {
      const { chairs, fans, kit, b } = this._det;
      for (const k of kit.values()) { b.group.remove(k.mesh); k.mesh.geometry.dispose(); k.mesh.dispose(); }
      b.group.remove(chairs, fans); chairs.dispose(); fans.dispose();
      this._det = null;
    }
    if (this.people) for (const p of this.people) { p.char.root.visible = false; p.show = false; }
    this.cur = null;
  }

  // world heading facing from (x, z) to (x2, z2)
  static head(x, z, x2, z2) { return Math.atan2(x2 - x, z2 - z); }

  _animate(dt, foot) {
    const b = this.built.get(this.cur);
    if (!b) return;
    const P = b.P, g = this.game, f = g.onFoot, d = g.save.data;
    // furniture near you, turning fans, and the flag
    if (this._det) {
      const D = this._det, q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), m = new THREE.Matrix4(), pos = new THREE.Vector3();
      if ((D.t -= dt) <= 0) {
        D.t = 0.5;
        const w = foot ? f : g.session.player, [pu, pv] = P.toL(w.x, w.z);
        const pick = (list, max, uv) => list.map((c) => [Math.hypot(c[0] - pu, c[uv] - pv), c]).filter(([d2, c]) => d2 < 24 && Math.abs(c[1] - w.y) < 4.5).sort((x, y) => x[0] - y[0]).slice(0, max).map((x) => x[1]);
        const ch = pick(b.chairs, 420, 2);
        ch.forEach(([u, y, v, r], k) => { q.setFromAxisAngle(up, r); m.compose(pos.set(u, y, v), q, one); D.chairs.setMatrixAt(k, m); });
        D.chairs.count = ch.length; D.chairs.instanceMatrix.needsUpdate = true;
        D.near = pick(b.fans, 60, 2);
        const cam = g.renderer.camera.position, [cu, cv] = P.toL(cam.x, cam.z), cy = cam.y;
        for (const k of D.kit.values()) {
          let near = [];
          for (const e of k.list) { const d2 = (e[2] - cu) ** 2 + (e[4] - cv) ** 2 + (e[3] - cy) ** 2; if (d2 < KIT_R * KIT_R) near.push([d2, e[1]]); }
          if (near.length > KIT_MAX) near = near.sort((x, y) => x[0] - y[0]).slice(0, KIT_MAX);
          near.forEach((x, q) => k.mesh.setMatrixAt(q, x[1])); k.mesh.count = near.length; k.mesh.instanceMatrix.needsUpdate = true;
        }
      }
      D.near.forEach(([u, y, v], k) => { q.setFromAxisAngle(up, this.t * 9 + k); m.compose(pos.set(u, y, v), q, one); D.fans.setMatrixAt(k, m); });
      D.fans.count = D.near.length; D.fans.instanceMatrix.needsUpdate = true;
    }
    if (P.flagMesh) {
      const a = P.flagMesh.geometry.attributes.position, base = P.flagBase;
      for (let i = 0; i < a.count; i++) {
        const x = base[i * 3], y = base[i * 3 + 1];
        a.array[i * 3 + 2] = Math.sin(x * 3.2 - this.t * 6 + y) * 0.09 * (x / 1.8);
        a.array[i * 3 + 1] = y - (x / 1.8) * 0.06;
      }
      a.needsUpdate = true; P.flagMesh.geometry.computeVertexNormals();
    }
    // you, in the school's frame
    const inUniform = !!d.uniformOn;
    let you = null;
    if (foot && f.active) { const [u, v] = P.toL(f.x, f.z); you = { u, v, inside: inPoly(P.lp, u, v), y: f.y }; }
    const w = foot && f.active ? f : g.session.player;
    // the second guard minds whichever side gate you are nearest to, and changes post out of your sight
    const side = this.people[1];
    if (side && side.gate && side.state === 'idle') {
      const q = this._nearGate(P);
      if (q !== side.gate) {
        const [x, z] = P.toW(...this._post(P, q));
        if (Math.hypot(x - w.x, z - w.z) > 30 && Math.hypot(side.x - w.x, side.z - w.z) > 30) { side.gate = q; side.x = x; side.z = z; side.h = this._outward(P, q); side.prev = null; }
      }
    }
    this._blockHint = (this._blockHint || 0) - dt; this._cool = (this._cool || 0) - dt;
    for (const p of this.people) {
      if (p.role !== 'gate' || !p.gate || !p.show) continue;
      // now and then a gate guard looks at the phone, and not at the door
      p.phone -= dt;
      if (p.phone <= 0 && p.state !== 'chase') {
        if (p.phoneT > 0) { p.phoneT = 0; p.phone = 9 + Math.random() * 9; } else { p.phoneT = 3.5 + Math.random() * 2.5; p.phone = p.phoneT; }
      }
      p.onPhone = p.phoneT > 0 && p.state !== 'chase';
      if (!you) { p.prev = null; continue; }
      const q = p.gate, ga = (you.u - q.u) * q.T[0] + (you.v - q.v) * q.T[1], gb = (you.u - q.u) * q.N[0] + (you.v - q.v) * q.N[1], door = this._door(P, q), was = p.prev;
      p.prev = gb;
      if (Math.abs(ga - door) > 1.5 || Math.abs(you.y - P.yb) > 1.5) continue;
      if (!inUniform && p.state === 'idle' && !p.onPhone && was !== null && was <= -0.45 && gb > -0.45 && gb < 2.5) { // stopped at the door
        const [x, z] = P.toW(q.u + q.T[0] * ga - q.N[0] * 0.5, q.v + q.T[1] * ga - q.N[1] * 0.5);
        f.x = x; f.z = z; f._px = x; f._pz = z; f.vx = f.vz = 0;
        p.prev = -0.5; you.inside = false; p.block = 1.5;
        if (!(this._blockHint > 0)) { this._blockHint = 4; g.hud.hint(`Guard: “Bawal pumasok! Naka-uniform lang ang pwede.” · ${P.stall ? 'Buy a uniform at the stall by the main gate, or slip' : 'Slip'} in while the guard is on the phone`, 4); }
      } else if (inUniform && you.inside && !this._welcomed && gb < 3) { this._welcomed = true; g.hud.hint('Guard: “Good morning! Pasok.”', 1.8); }
    }
    if (you && !you.inside) this._welcomed = false;
    for (const p of this.people) {
      if (!p.show) continue;
      const r = p.char.root, far = Math.hypot(p.x - w.x, p.z - w.z) > 90;
      this._guard(p, dt, P, you, inUniform, p.onPhone);
      r.visible = !far;
      if (far) continue;
      p.y = this.floorAt(p.x, p.z, P.yb + 0.3);
      if (!(p.y > -1e8)) p.y = P.yb;
      r.position.set(p.x, p.y, p.z); r.rotation.y = p.h;
      p.char.animate(dt, p.sp, false, this.t + (p === side ? 2.6 : 0));
      if (p.role === 'gate' && p.onPhone && p.sp === 0) { // right hand up, looking down
        p.char.armR.up.rotation.set(-0.9, -0.3, -0.1); p.char.armR.lo.rotation.set(-1.7, 0, 0);
        p.char.head.rotation.x = 0.45;
      }
    }
  }

  // walk between open spots in the yard
  _wander(p, dt, P, speed) {
    if (!p.tgt) {
      p.wait -= dt; p.sp = 0;
      if (p.wait > 0) return;
      const near = P.spots.filter((q) => { const [x, z] = P.toW(q[0], q[1]), d = Math.hypot(x - p.x, z - p.z); return d > 4 && d < 45; });
      const sp = near[Math.floor(Math.random() * near.length)] || P.spots[0];
      if (!sp) return;
      p.tgt = P.toW(sp[0], sp[1]);
    }
    const dx = p.tgt[0] - p.x, dz = p.tgt[1] - p.z, dd = Math.hypot(dx, dz);
    if (dd < 0.4) { p.tgt = null; p.wait = 2 + Math.random() * 6; p.sp = 0; return; }
    const step = Math.min(dd, speed * dt);
    const nx = p.x + dx / dd * step, nz = p.z + dz / dd * step;
    if (this._solidAt(nx, nz, P.yb)) { p.tgt = null; p.wait = 0.5; p.sp = 0; return; }
    p.x = nx; p.z = nz; p.sp = speed;
    let dh = Math.atan2(dx, dz) - p.h; while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
    p.h += dh * Math.min(1, dt * 8);
  }

  _solidAt(x, z, y) {
    for (const o of this.world.obstaclesNear(x, z)) {
      if (!o.school || o.h < y + 0.3 || o.y0 > y + 1.6) continue;
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw), dx = x - o.x, dz = z - o.z;
      if (Math.abs(dx * c - dz * s) < o.w / 2 + 0.3 && Math.abs(dx * s + dz * c) < o.d / 2 + 0.3) return true;
    }
    return false;
  }

  // can a guard at p see you (in front, close, same floor, nothing solid between)?
  _sees(p, x, z, y) {
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    if (d > 14 || Math.abs(y - p.y) > 2) return false;
    let a = Math.atan2(dx, dz) - p.h; while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2;
    if (Math.abs(a) > 1.1 && d > 2.5) return false;
    for (let k = 1; k < 8; k++) { const t = k / 8; if (this._solidAt(p.x + dx * t, p.z + dz * t, p.y)) return false; }
    return true;
  }

  _guard(p, dt, P, you, inUniform, onPhone) {
    const g = this.game, f = g.onFoot;
    const intruder = you && you.inside && !inUniform;
    if (p.state === 'chase') {
      if (!intruder) { p.state = 'return'; p.chase = 0; }
      else {
        const dx = f.x - p.x, dz = f.z - p.z, dd = Math.hypot(dx, dz);
        p.lost = this._sees(p, f.x, f.z, f.y) || dd < 3 ? 0 : (p.lost || 0) + dt;
        if (p.lost > 4 || dd > 30) { p.state = 'return'; g.hud.hint('You lost the guard', 1.6); }
        else if (dd < 1.0 && Math.abs(f.y - p.y) < 1.2) { this._caught(P); p.state = 'return'; }
        else {
          const sp = 5.0, step = Math.min(dd, sp * dt);
          const nx = p.x + dx / dd * step, nz = p.z + dz / dd * step;
          if (!this._solidAt(nx, nz, p.y)) { p.x = nx; p.z = nz; p.sp = sp; } else p.sp = 0;
          p.h = Math.atan2(dx, dz);
          return;
        }
      }
    }
    // spot an intruder
    if (intruder && !(this._cool > 0) && !(p.role === 'gate' && onPhone) && this._sees(p, f.x, f.z, f.y)) {
      p.state = 'chase'; p.lost = 0;
      g.hud.hint(p.role === 'gate' ? 'Guard: “Hoy! Saan ka pupunta?!” · Run!' : 'Guard: “Hoy! Bawal ka dito!” · Run!', 2.4);
      g.audio.tone?.(1800, 0.25, 0.08, 'square');
      return;
    }
    if (p.role === 'gate') {
      const [hu, hv] = this._post(P, p.gate), [x, z] = P.toW(hu, hv);
      const dx = x - p.x, dz = z - p.z, dd = Math.hypot(dx, dz);
      if (dd > 0.3) { const step = Math.min(dd, 2.5 * dt); p.x += dx / dd * step; p.z += dz / dd * step; p.sp = 2.5; p.h = Math.atan2(dx, dz); return; }
      p.sp = 0;
      // facing the street, or aside with the phone, or at you when you've just been stopped
      let want = this._outward(P, p.gate);
      if (onPhone) want += 1.5;
      if (p.block > 0 && you) { p.block -= dt; const [x2, z2] = P.toW(you.u, you.v); want = Math.atan2(x2 - p.x, z2 - p.z); }
      let dh = want - p.h; while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
      p.h += dh * Math.min(1, dt * 5);
      if (p.state === 'return') p.state = 'idle';
      return;
    }
    if (p.state === 'return') p.state = 'idle';
    this._wander(p, dt, P, 1.3);
  }

  _caught(P) {
    const g = this.game, f = g.onFoot;
    const [x, z] = P.toW(...P.G(P.doorA, -2.6));
    const [x2, z2] = P.toW(...P.G(P.doorA, -4));
    f.x = x; f.z = z; f._px = x; f._pz = z; f.vx = f.vz = 0; f.vy = 0;
    f.y = g.world.groundAt(x, z, {}, P.yb + 0.5);
    f.heading = Math.atan2(x2 - x, z2 - z);
    this._cool = 3; for (const p of this.people) p.prev = null;
    g.hud.hint('Caught! The guard walked you out of the school. Get a uniform, or don\'t get seen', 3.5);
  }
}

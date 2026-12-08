import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Character } from '../onfoot/character.js';
import { Mesher } from './schools.js';
import { inPoly } from './schoolsData.js';
import { airport } from './airportData.js';

// Manila's airport at full size, from OpenStreetMap (airport.json): the two
// runways with their markings and lights, every taxiway and apron, a
// perimeter fence (open where public roads cross it, plus a vehicle gate
// whose barrier lifts for you), and the real terminal footprints as glass
// halls you can walk into. Inside each terminal: check-in islands where you
// can buy a boarding pass, a security checkpoint across the building
// (x-ray machines, walk-through detectors and a guard), gate lounges with
// seats and gate signs, and a coffee kiosk airside. Jet bridges reach out
// to airliners parked at the contact stands; more airliners stand on the
// remote stands.
//
// Security: without a boarding pass the guard turns you back, but now and
// then he's busy with a bag at the x-ray and you can slip through. An
// airport police officer walks the airside; if he sees you there without a
// pass he chases you and walks you back out to the check-in hall.
//
// The whole airport is built (a piece a frame) once you're within ~4 km
// and thrown away beyond ~5 km. People only in the terminal you're in.

const BUILD_R = 4000, DROP_R = 5000, DETAIL_R = 70;
const PASS_PRICE = 2500, COFFEE = 180;
const FENCE_H = 2.9;
const LIVERY = [
  { name: 'Philippine Airlynes', tail: '#1b3f94', stripe: '#d4202c', eng: '#e9ebef' },
  { name: 'Sebu Pacifik', tail: '#f2c200', stripe: '#0a5ba8', eng: '#f2c200' },
  { name: 'AirAsya', tail: '#d6182a', stripe: '#d6182a', eng: '#d6182a' },
  { name: 'Sunrise Air', tail: '#0e7a5e', stripe: '#f5b31a', eng: '#e9ebef' },
];
const DEST = ['CEBU', 'DAVAO', 'ILOILO', 'BACOLOD', 'PUERTO PRINCESA', 'TAGBILARAN', 'CAGAYAN DE ORO', 'KALIBO', 'LAOAG', 'GENERAL SANTOS',
  'SINGAPORE', 'HONG KONG', 'TOKYO NARITA', 'SEOUL INCHEON', 'TAIPEI', 'BANGKOK', 'DUBAI', 'DOHA', 'SYDNEY', 'LOS ANGELES', 'SAN FRANCISCO', 'KUALA LUMPUR'];

const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
  return [Math.hypot(px - ax - dx * t, pz - az - dz * t), ax + dx * t, az + dz * t, t];
}
// nearest point on a closed outline: [dist, x, z, edge index]
function nearestOnPoly(p, x, z) {
  let best = [Infinity, 0, 0, 0];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const r = segDist(x, z, a[0], a[1], b[0], b[1]);
    if (r[0] < best[0]) best = [r[0], r[1], r[2], i];
  }
  return best;
}
function polyArea(p) {
  let A = 0;
  for (let i = 0, k = p.length - 1; i < p.length; k = i++) A += p[k][0] * p[i][1] - p[i][0] * p[k][1];
  return A / 2;
}
function centroid(p) {
  let cx = 0, cz = 0, A = 0;
  for (let i = 0, k = p.length - 1; i < p.length; k = i++) {
    const f = p[k][0] * p[i][1] - p[i][0] * p[k][1];
    cx += (p[k][0] + p[i][0]) * f; cz += (p[k][1] + p[i][1]) * f; A += f;
  }
  return A ? [cx / (3 * A), cz / (3 * A)] : p[0];
}

// a flat polygon (world x, z) at height y, facing up
function flatPoly(M, pts, y, hex) {
  const v2 = pts.map(([x, z]) => new THREE.Vector2(x, z));
  if (THREE.ShapeUtils.isClockWise(v2)) v2.reverse();
  const tris = THREE.ShapeUtils.triangulateShape(v2, []);
  for (const [a, b, c] of tris) M.face([[v2[a].x, y, v2[a].y], [v2[b].x, y, v2[b].y], [v2[c].x, y, v2[c].y]], hex, [0, 1, 0]);
}
// a flat strip along a polyline, w wide, at height y
function strip(M, pts, w, y, hex, caps = true) {
  const h = w / 2;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
    if (l < 0.05) continue;
    const nx = -dz / l * h, nz = dx / l * h;
    M.face([[ax + nx, y, az + nz], [bx + nx, y, bz + nz], [bx - nx, y, bz - nz], [ax - nx, y, az - nz]], hex, [0, 1, 0]);
  }
  // round joints
  if (caps) for (let i = caps === 'inner' ? 1 : 0; i < pts.length - (caps === 'inner' ? 1 : 0); i++) {
    const [cx, cz] = pts[i], v = [];
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; v.push([cx + Math.cos(a) * h, y, cz + Math.sin(a) * h]); }
    M.face(v, hex, [0, 1, 0]);
  }
}
// a flat rectangle centred (x, z), l along (tx, tz), w across
function rectXZ(M, x, z, tx, tz, l, w, y, hex) {
  const nx = -tz, nz = tx, a = l / 2, b = w / 2;
  M.face([[x - tx * a - nx * b, y, z - tz * a - nz * b], [x + tx * a - nx * b, y, z + tz * a - nz * b], [x + tx * a + nx * b, y, z + tz * a + nz * b], [x - tx * a + nx * b, y, z - tz * a + nz * b]], hex, [0, 1, 0]);
}
// a wall-like box from (ax, az) to (bx, bz), y0..y1 high, t thick
function wallBox(M, ax, az, bx, bz, y0, y1, t, hex) {
  const l = Math.hypot(bx - ax, bz - az);
  if (l < 0.05) return;
  M.box((ax + bx) / 2, y0, (az + bz) / 2, l, y1 - y0, t, Math.atan2(-(bz - az), bx - ax), hex);
}

// ---------------------------------------------------------------- shared materials, textures, aircraft
let SH = null;
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function shared() {
  if (SH) return SH;
  const chain = canvasTex(64, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h); c.strokeStyle = 'rgba(205,210,214,0.95)'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke();
    c.beginPath(); c.moveTo(-w / 2, h / 2); c.lineTo(w / 2, -h / 2); c.moveTo(w / 2, h * 1.5); c.lineTo(w * 1.5, h / 2); c.stroke();
  });
  chain.wrapS = chain.wrapT = THREE.RepeatWrapping; chain.colorSpace = THREE.NoColorSpace;
  SH = {
    v: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }),
    ground: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: '#5d7f93', roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }),
    frost: new THREE.MeshStandardMaterial({ color: '#cfe0e8', roughness: 0.3, metalness: 0.1, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
    light: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#f4f8ff', emissiveIntensity: 1.4, roughness: 0.4 }),
    ceiling: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: '#8a8984', emissiveIntensity: 0.6 }),
    fence: new THREE.MeshStandardMaterial({ map: chain, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.6, color: '#c9ced3' }),
    lamp: {
      white: new THREE.MeshStandardMaterial({ color: '#fffbe8', emissive: '#fff4d0', emissiveIntensity: 2.2 }),
      blue: new THREE.MeshStandardMaterial({ color: '#4d7dff', emissive: '#3a6bff', emissiveIntensity: 2.4 }),
      green: new THREE.MeshStandardMaterial({ color: '#3cff7a', emissive: '#22ff66', emissiveIntensity: 2.4 }),
      red: new THREE.MeshStandardMaterial({ color: '#ff3b3b', emissive: '#ff2020', emissiveIntensity: 2.4 }),
    },
    lampGeo: new THREE.BoxGeometry(0.35, 0.3, 0.35).translate(0, 0.15, 0),
  };
  // seats (a row of 4 joined chairs facing -z), for instancing
  const st = new Mesher();
  st.box(0, 0, 0, 2.4, 0.08, 0.5, 0, '#2a2e35');
  for (let k = 0; k < 4; k++) { st.box(-0.9 + k * 0.6, 0.42, 0, 0.52, 0.06, 0.5, 0, '#28509a'); st.box(-0.9 + k * 0.6, 0.48, 0.23, 0.52, 0.5, 0.06, 0, '#28509a'); }
  st.box(-1.15, 0, 0, 0.06, 0.45, 0.06, 0, '#8d939b'); st.box(1.15, 0, 0, 0.06, 0.45, 0.06, 0, '#8d939b');
  st.box(0, 0.38, 0, 2.4, 0.05, 0.08, 0, '#8d939b');
  SH.seat = st.geo();
  SH.planes = LIVERY.map((l) => planeGeo(l));
  return SH;
}

// an airliner, nose along +z, origin at the nose wheel on the ground; about 38 m long, 34 m span
function planeGeo(L) {
  const parts = [];
  const colour = (g, fn) => {
    g = g.index ? g.toNonIndexed() : g;
    const p = g.attributes.position, c = new Float32Array(p.count * 3), k = new THREE.Color();
    for (let i = 0; i < p.count; i++) { k.set(fn(p.getX(i), p.getY(i), p.getZ(i))); c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    if (g.attributes.uv) g.deleteAttribute('uv');
    return g;
  };
  const R = 1.98, AY = 3.25; // fuselage radius, axis height
  // fuselage: a lathe along y, turned to lie along z
  const prof = [];
  const zs = [-34, -33, -31, -28, -24, -6, 0, 2, 3.2, 4.0, 4.5];
  const rs = [0.25, 0.55, 1.05, 1.6, R, R, R, 1.75, 1.35, 0.8, 0.05];
  for (let i = 0; i < zs.length; i++) prof.push(new THREE.Vector2(rs[i], zs[i]));
  const fus = new THREE.LatheGeometry(prof, 20);
  fus.rotateX(Math.PI / 2); // lathe axis y -> z
  // lift the tail cone (upswept)
  const fp = fus.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const z = fp.getZ(i);
    if (z < -24) fp.setY(i, fp.getY(i) + (-24 - z) * 0.09);
  }
  fus.translate(0, AY, 0);
  fus.computeVertexNormals();
  const stripe = new THREE.Color(L.stripe).getStyle();
  parts.push(colour(fus, (x, y, z) => {
    const ry = y - AY;
    if (ry < -R * 0.55) return '#c9ccd1';
    if (ry > -R * 0.2 && ry < R * 0.05 && z > -27) return stripe;
    if (z > 2.6 && ry > R * 0.25) return '#1d2430'; // cockpit
    return '#f4f5f7';
  }));
  const M = new Mesher();
  // cabin windows, both sides
  for (const s of [-1, 1]) M.box(s * (R - 0.02), AY + 0.35, -11, 0.06, 0.32, 26, 0, '#1b2230');
  // wings: root at x=±1.8 (z -10.5..-17.5), tip at ±17 (z -20.8..-23), a little dihedral
  const wy = AY - 1.15;
  for (const s of [-1, 1]) {
    const r0 = [s * 1.6, wy, -10.5], r1 = [s * 1.6, wy, -17.8], t0 = [s * 17, wy + 1.3, -20.8], t1 = [s * 17, wy + 1.3, -23.1];
    const up = (p, d) => [p[0], p[1] + d, p[2]];
    const top = [up(r0, 0.35), up(t0, 0.12), up(t1, 0.12), up(r1, 0.35)], bot = [up(r0, -0.1), up(t0, 0), up(t1, 0), up(r1, -0.1)];
    M.face(top, '#e2e4e8', [0, 1, 0]); M.face(bot, '#c9ccd1', [0, -1, 0]);
    M.face([top[0], top[1], bot[1], bot[0]], '#d4d7dc', [0, 0, 1]);
    M.face([top[3], top[2], bot[2], bot[3]], '#d4d7dc', [0, 0, -1]);
    M.face([top[1], top[2], bot[2], bot[1]], '#d4d7dc', [s, 0, 0]);
    // winglet
    M.face([[s * 16.9, wy + 1.42, -21.2], [s * 17.6, wy + 3.4, -22.6], [s * 17.6, wy + 3.4, -23.4], [s * 16.9, wy + 1.42, -23.1]], L.tail, [s, 0, 0]);
    M.face([[s * 16.9, wy + 1.42, -21.2], [s * 17.6, wy + 3.4, -22.6], [s * 17.6, wy + 3.4, -23.4], [s * 16.9, wy + 1.42, -23.1]], L.tail, [-s, 0, 0]);
    // pylon
    M.box(s * 5.7, wy - 0.6, -12.6, 0.35, 0.8, 3.4, 0, '#c9ccd1');
    // main gear
    M.box(s * 3.8, 0.55, -14.2, 0.25, wy - 0.55, 0.25, 0, '#9aa0a8');
    M.box(s * 3.8, 0, -14.2, 0.9, 1.1, 1.15, 0, '#16181b');
  }
  // tail plane
  for (const s of [-1, 1]) {
    const y = AY + 0.9;
    M.face([[s * 0.8, y + 0.15, -29.2], [s * 6.3, y + 0.6, -32.6], [s * 6.3, y + 0.6, -33.9], [s * 0.8, y + 0.15, -33.6]], '#e2e4e8', [0, 1, 0]);
    M.face([[s * 0.8, y, -29.2], [s * 6.3, y + 0.5, -32.6], [s * 6.3, y + 0.5, -33.9], [s * 0.8, y, -33.6]], '#c9ccd1', [0, -1, 0]);
  }
  // fin
  const fin = [[0, AY + 1.4, -25.8], [0, AY + 7.4, -31.4], [0, AY + 7.4, -33.9], [0, AY + 2.4, -33.9]];
  for (const s of [-1, 1]) M.face(fin.map(([x, y, z]) => [x + s * 0.18, y, z]), L.tail, [s, 0, 0]);
  M.face([[0.18, AY + 1.4, -25.8], [0.18, AY + 7.4, -31.4], [-0.18, AY + 7.4, -31.4], [-0.18, AY + 1.4, -25.8]], L.tail, [0, 0.5, 1]);
  // nose gear
  M.box(0, 0.5, 0, 0.2, AY - R - 0.4, 0.2, 0, '#9aa0a8');
  M.box(0, 0, 0, 0.55, 0.75, 0.75, 0, '#16181b');
  parts.push(M.geo().toNonIndexed());
  // engines
  for (const s of [-1, 1]) {
    const e = new THREE.CylinderGeometry(1.0, 0.85, 4.3, 16, 1, false);
    e.rotateX(Math.PI / 2); e.translate(s * 5.7, wy - 1.35, -11.6);
    parts.push(colour(e, (x, y, z) => (z > -9.55 ? '#2a2d33' : L.eng)));
  }
  for (const g of parts) { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); }
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- the plan, once
function makePlan(ap, net, gy) {
  const P = { gy, runways: [], gate: null };
  // runways: OSM splits each into pieces; one straight strip per designation
  const byRef = new Map();
  for (const r of ap.runways) { const k = r.ref || 'rw'; if (!byRef.has(k)) byRef.set(k, { w: r.w, pts: [] }); byRef.get(k).pts.push(...r.p); }
  for (const [ref, { w, pts }] of byRef) {
    const a = pts[0];
    let far = a, fd = 0;
    for (const p of pts) { const d = Math.hypot(p[0] - a[0], p[1] - a[1]); if (d > fd) { fd = d; far = p; } }
    let A = far; fd = 0;
    for (const p of pts) { const d = Math.hypot(p[0] - far[0], p[1] - far[1]); if (d > fd) { fd = d; A = p; } }
    const B = far, L = Math.hypot(B[0] - A[0], B[1] - A[1]), tx = (B[0] - A[0]) / L, tz = (B[1] - A[1]) / L;
    const brg = ((Math.atan2(tx, -tz) * 180 / Math.PI) + 360) % 360; // compass bearing A -> B
    const ends = ref.split('/');
    let la = ends[0] || '', lb = ends[1] || '';
    const n0 = parseInt(la, 10) * 10;
    if (Number.isFinite(n0) && Math.abs(wrap((n0 - brg) * Math.PI / 180)) > Math.PI / 2) [la, lb] = [lb, la];
    P.runways.push({ ref, A, B, L, tx, tz, w, la, lb });
  }
  // terminals: airside is towards their gates
  P.terms = ap.terminals.filter((t) => t.area > 2500).map((t, id) => {
    const c = centroid(t.p);
    let ax = 0, az = 0, n = 0;
    for (const g of ap.gates) if (nearestOnPoly(t.p, g[0], g[1])[0] < 90 || inPoly(t.p, g[0], g[1])) { ax += g[0] - c[0]; az += g[1] - c[1]; n++; }
    if (!n) for (const s of ap.stands) if (nearestOnPoly(t.p, s[0], s[1])[0] < 90) { ax += s[0] - c[0]; az += s[1] - c[1]; n++; }
    let l = Math.hypot(ax, az);
    if (l < 1e-3) { ax = 1; az = 0; l = 1; }
    return { id, t, name: t.name, p: t.p, box: t.box, c, A: [ax / l, az / l], H: 12 + Math.min(6, t.area / 15000) };
  });
  return P;
}

// where a line crosses a polygon: the inside stretches [q0, q1] along D (through point o)
function clipLine(p, o, D) {
  const N = [-D[1], D[0]], qs = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const da = (a[0] - o[0]) * N[0] + (a[1] - o[1]) * N[1], db = (b[0] - o[0]) * N[0] + (b[1] - o[1]) * N[1];
    if ((da > 0) === (db > 0)) continue;
    const t = da / (da - db), x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
    qs.push((x - o[0]) * D[0] + (z - o[1]) * D[1]);
  }
  qs.sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < qs.length; i += 2) out.push([qs[i], qs[i + 1]]);
  return out;
}

// ---------------------------------------------------------------- the airport
export class Airport {
  constructor(game) {
    this.game = game;
    this.world = game.world;
    this.ap = airport();
    this.enabled = !!(this.ap && this.world.city && this.world.cityStream);
    this.built = null; // { group, obstacles, ... }
    this.job = null;
    this.cur = null; // the terminal with people
    this.t = 0;
    this.pass = false;
    this.world.airport = this;
  }

  dispose() {
    this._drop();
    if (this.people) for (const p of this.people) this.game.scene.remove(p.char.root);
    if (this.world.airport === this) this.world.airport = null;
  }

  // ---------------------------------------------------------------- building, a step a frame
  *_steps() {
    const ap = this.ap, sh = shared(), w = this.world, net = w.net;
    const gy = w.terrain.heightAt(ap.cx, ap.cz);
    const P = (this.P = this.P || makePlan(ap, net, gy));
    const B = (this.built = { group: new THREE.Group(), obstacles: [], P, terms: [], planes: [], seats: [], gates: [] });
    B.group.name = 'airport';
    this.game.scene.add(B.group);
    const add = (M, mat, shadow = false, recv = true) => {
      if (!M.i.length) return null;
      const m = new THREE.Mesh(M.geo(), mat); m.castShadow = shadow; m.receiveShadow = recv; B.group.add(m); return m;
    };
    const obs = (x, z, wd, d, yaw, y0, h) => { const o = { x, z, w: wd, d, yaw, y0, h, airport: true }; B.obstacles.push(o); w.addObstacle(o); return o; };
    const segObs = (ax, az, bx, bz, t, y0, h) => {
      const l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(l / 30));
      for (let k = 0; k < n; k++) {
        const x0 = ax + (bx - ax) * k / n, z0 = az + (bz - az) * k / n, x1 = ax + (bx - ax) * (k + 1) / n, z1 = az + (bz - az) * (k + 1) / n;
        obs((x0 + x1) / 2, (z0 + z1) / 2, l / n, t, Math.atan2(-(z1 - z0), x1 - x0), y0, h);
      }
    };

    // --- paved surfaces: aprons, shoulders, taxiways, runways
    {
      let M = new Mesher();
      for (const a of ap.aprons) flatPoly(M, a, gy + 0.02, '#8c8b86');
      add(M, sh.ground, false, true);
      yield;
      M = new Mesher();
      for (const t of ap.taxiways) strip(M, t.p, t.w + 6, gy + 0.03, '#5d5f62');
      for (const t of ap.taxiways) strip(M, t.p, t.w, gy + 0.04, '#424447');
      add(M, sh.ground, false, true);
      yield;
      M = new Mesher();
      for (const r of P.runways) {
        const ext = [[r.A[0] - r.tx * 60, r.A[1] - r.tz * 60], [r.B[0] + r.tx * 60, r.B[1] + r.tz * 60]];
        strip(M, ext, r.w + 16, gy + 0.05, '#5a5c5f', false);
        strip(M, [r.A, r.B], r.w, gy + 0.06, '#2f3134', false);
      }
      add(M, sh.ground, false, true);
    }
    yield;
    // --- markings: runway (white), taxiway centrelines (yellow)
    {
      const M = new Mesher(), y = gy + 0.08, W = '#eceae4', Y = '#e2b21c';
      for (const r of P.runways) {
        const { A, tx, tz, L, w } = r, nx = -tz, nz = tx;
        const at = (s, o) => [A[0] + tx * s + nx * o, A[1] + tz * s + nz * o];
        // side stripes
        for (const o of [-(w / 2 - 1.2), w / 2 - 1.2]) { const [x, z] = at(L / 2, o); rectXZ(M, x, z, tx, tz, L, 0.9, y, W); }
        // centreline dashes
        for (let s = 190; s + 30 < L - 190; s += 60) { const [x, z] = at(s + 15, 0); rectXZ(M, x, z, tx, tz, 30, 0.9, y, W); }
        for (const end of [0, 1]) {
          const S = (d) => (end ? L - d : d);
          // threshold piano keys
          const nk = w >= 55 ? 16 : 12, sp = (w - 6) / nk;
          for (let k = 0; k < nk; k++) {
            const o = -w / 2 + 3 + sp * (k + 0.5);
            if (Math.abs(o) < sp * 0.9) continue;
            const [x, z] = at(S(25), o); rectXZ(M, x, z, tx, tz, 30, 1.8, y, W);
          }
          // aiming point and touchdown zone bars
          for (const o of [-w / 4, w / 4]) {
            { const [x, z] = at(S(400), o); rectXZ(M, x, z, tx, tz, 45, 8, y, W); }
            for (const d of [150, 300, 550, 700]) for (const oo of [-1.3, 1.3]) { const [x, z] = at(S(d), o + oo * 1.6); rectXZ(M, x, z, tx, tz, 22, 1.8, y, W); }
          }
        }
      }
      for (const t of ap.taxiways) strip(M, t.p, 0.3, gy + 0.075, Y, 'inner');
      // stand lead-in lines
      add(M, sh.paint);
      // runway designations
      for (const r of P.runways) {
        for (const [lab, end] of [[r.la, 0], [r.lb, 1]]) {
          if (!lab) continue;
          const tex = canvasTex(256, 384, (c, W2, H2) => {
            c.clearRect(0, 0, W2, H2); c.fillStyle = '#eceae4'; c.textAlign = 'center'; c.textBaseline = 'middle';
            const m = lab.match(/^(\d+)([LRC]?)$/) || [lab, lab, ''];
            c.font = 'bold 230px Arial, sans-serif'; c.save(); c.scale(0.62, 1); c.fillText(m[1], W2 / 2 / 0.62, m[2] ? H2 * 0.36 : H2 / 2); c.restore();
            if (m[2]) { c.font = 'bold 150px Arial, sans-serif'; c.fillText(m[2], W2 / 2, H2 * 0.8); }
          });
          const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, depthWrite: false });
          const m = new THREE.Mesh(new THREE.PlaneGeometry(12, 18), mat);
          const s = end ? r.L - 95 : 95, dir = end ? -1 : 1;
          m.position.set(r.A[0] + r.tx * s, gy + 0.09, r.A[1] + r.tz * s);
          // the bottom of the number faces the approaching aircraft
          m.rotation.order = 'YXZ';
          m.rotation.set(-Math.PI / 2, Math.atan2(-r.tx * dir, -r.tz * dir), 0);
          B.group.add(m);
        }
      }
    }
    yield;
    // --- lights: runway edges (white), ends (green / red), taxiway edges (blue)
    {
      const L = { white: [], green: [], red: [], blue: [] };
      for (const r of P.runways) {
        const nx = -r.tz, nz = r.tx;
        for (let s = 0; s <= r.L; s += 60) for (const o of [-1, 1]) L.white.push([r.A[0] + r.tx * s + nx * o * (r.w / 2 + 2), r.A[1] + r.tz * s + nz * o * (r.w / 2 + 2)]);
        for (let o = -r.w / 2; o <= r.w / 2; o += 4) {
          L.green.push([r.A[0] - r.tx * 3 + nx * o, r.A[1] - r.tz * 3 + nz * o]);
          L.red.push([r.B[0] + r.tx * 3 + nx * o, r.B[1] + r.tz * 3 + nz * o]);
        }
      }
      for (const t of ap.taxiways) {
        let acc = 20;
        for (let i = 0; i + 1 < t.p.length; i++) {
          const [ax, az] = t.p[i], [bx, bz] = t.p[i + 1], l = Math.hypot(bx - ax, bz - az);
          if (l < 0.1) continue;
          const nx = -(bz - az) / l, nz = (bx - ax) / l;
          for (; acc < l; acc += 45) for (const o of [-1, 1]) {
            const x = ax + (bx - ax) * acc / l + nx * o * (t.w / 2 + 1.5), z = az + (bz - az) * acc / l + nz * o * (t.w / 2 + 1.5);
            L.blue.push([x, z]);
          }
          acc -= l;
        }
      }
      const m = new THREE.Matrix4();
      for (const k of Object.keys(L)) {
        const im = new THREE.InstancedMesh(sh.lampGeo, sh.lamp[k], Math.max(1, L[k].length));
        L[k].forEach(([x, z], i) => { m.makeTranslation(x, gy, z); im.setMatrixAt(i, m); });
        im.count = L[k].length;
        B.group.add(im);
      }
    }
    yield;
    // --- the fence, open where public roads cross it, by the terminals, and at the vehicle gate
    {
      const f = ap.fence, M = new Mesher(), pos = [], uv = [], idx = [];
      const nearTerm = (x, z) => P.terms.some((T) => nearestOnPoly(T.p, x, z)[0] < 30 || inPoly(T.p, x, z));
      const nearRoad = (x, z) => !!(net && net.roadNear(x, z, 5, -1, true));
      // the vehicle gate: on the fence near a big road, nearest the biggest terminal
      const big = P.terms.slice().sort((a, b) => b.t.area - a.t.area)[0];
      let gate = null, gd = Infinity;
      const pieces = [];
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / 6));
        for (let k = 0; k < n; k++) {
          const x0 = a[0] + (b[0] - a[0]) * k / n, z0 = a[1] + (b[1] - a[1]) * k / n, x1 = a[0] + (b[0] - a[0]) * (k + 1) / n, z1 = a[1] + (b[1] - a[1]) * (k + 1) / n;
          const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
          const pc = { x0, z0, x1, z1, mx, mz, open: nearTerm(mx, mz) || nearRoad(mx, mz) };
          pieces.push(pc);
          if (!pc.open && big && net) {
            const nn = net.nearest(mx, mz, 3, -1, {}, true);
            if (nn && nn.dist > 12 && nn.dist < 45 && nn.road.cls <= 3) {
              const d = Math.hypot(mx - big.c[0], mz - big.c[1]);
              if (d < gd) { gd = d; gate = pc; }
            }
          }
        }
      }
      // the gate: 3 pieces wide (~12-18 m)
      if (gate) {
        const gi = pieces.indexOf(gate);
        for (const k of [gi - 1, gi, gi + 1]) { const q = pieces[(k + pieces.length) % pieces.length]; q.open = true; q.gate = true; }
        const a = pieces[(gi - 1 + pieces.length) % pieces.length], b = pieces[(gi + 1) % pieces.length];
        const tx = b.x1 - a.x0, tz = b.z1 - a.z0, l = Math.hypot(tx, tz);
        const c = centroid(f);
        let nx = -tz / l, nz = tx / l;
        if ((gate.mx - c[0]) * nx + (gate.mz - c[1]) * nz < 0) { nx = -nx; nz = -nz; } // outwards
        P.gate = { x: gate.mx, z: gate.mz, tx: tx / l, tz: tz / l, nx, nz, l, a: [a.x0, a.z0], b: [b.x1, b.z1] };
      }
      let u = 0;
      for (const pc of pieces) {
        const l = Math.hypot(pc.x1 - pc.x0, pc.z1 - pc.z0);
        if (pc.open) { u += l; continue; }
        // mesh panel with chain link texture
        const b0 = pos.length / 3;
        pos.push(pc.x0, gy, pc.z0, pc.x1, gy, pc.z1, pc.x1, gy + FENCE_H, pc.z1, pc.x0, gy + FENCE_H, pc.z0);
        uv.push(u / 0.5, 0, (u + l) / 0.5, 0, (u + l) / 0.5, FENCE_H / 0.5, u / 0.5, FENCE_H / 0.5);
        idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
        u += l;
        // post, top rail and barbed wire
        M.box(pc.x0, gy, pc.z0, 0.09, FENCE_H + 0.5, 0.09, 0, '#9aa1a8');
        wallBox(M, pc.x0, pc.z0, pc.x1, pc.z1, gy + FENCE_H - 0.05, gy + FENCE_H + 0.02, 0.06, '#9aa1a8');
        wallBox(M, pc.x0, pc.z0, pc.x1, pc.z1, gy + FENCE_H + 0.42, gy + FENCE_H + 0.46, 0.04, '#6b7075');
        wallBox(M, pc.x0, pc.z0, pc.x1, pc.z1, gy + FENCE_H + 0.22, gy + FENCE_H + 0.26, 0.04, '#6b7075');
        segObs(pc.x0, pc.z0, pc.x1, pc.z1, 0.25, gy - 1, gy + FENCE_H + 0.5);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
      const fm = new THREE.Mesh(g, sh.fence); B.group.add(fm);
      // the gate: guard booth, boom barrier and a sign
      if (P.gate) {
        const G = P.gate, ang = Math.atan2(-G.tz, G.tx);
        const bx = G.a[0] + G.tx * 1.2 + G.nx * 3, bz = G.a[1] + G.tz * 1.2 + G.nz * 3;
        M.box(bx, gy, bz, 2.6, 2.7, 2.6, ang, '#e7e3da');
        M.box(bx, gy + 2.7, bz, 3.2, 0.25, 3.2, ang, '#1f4f8f');
        obs(bx, bz, 2.6, 2.6, ang, gy - 1, gy + 2.9);
        // posts either side
        for (const e of [G.a, G.b]) { M.box(e[0], gy, e[1], 0.6, 3.2, 0.6, ang, '#d9d4c7'); obs(e[0], e[1], 0.6, 0.6, ang, gy - 1, gy + 3.2); }
        // the barrier arm pivots at the booth end
        const arm = new Mesher();
        for (let k = 0; k < 8; k++) arm.box(k * (G.l - 1.6) / 8 + (G.l - 1.6) / 16, 0, 0, (G.l - 1.6) / 8, 0.14, 0.14, 0, k % 2 ? '#d22' : '#f4f4f4');
        const am = new THREE.Mesh(arm.geo(), sh.v);
        const pivot = new THREE.Group();
        pivot.position.set(G.a[0] + G.tx * 0.8, gy + 1.0, G.a[1] + G.tz * 0.8);
        pivot.rotation.order = 'YZX'; pivot.rotation.y = ang;
        pivot.add(am); B.group.add(pivot);
        B.boom = pivot; B.boomUp = 0;
        const sign = canvasTex(512, 128, (c, W2, H2) => {
          c.fillStyle = '#1f4f8f'; c.fillRect(0, 0, W2, H2); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
          c.font = 'bold 50px system-ui, sans-serif'; c.fillText('AIRSIDE GATE 3', W2 / 2, H2 * 0.4);
          c.font = '600 26px system-ui, sans-serif'; c.fillStyle = '#ffd23a'; c.fillText('AUTHORIZED VEHICLES ONLY', W2 / 2, H2 * 0.78);
        });
        const sm = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshStandardMaterial({ map: sign, side: THREE.DoubleSide }));
        sm.position.set(bx + G.nx * 1.4, gy + 3.6, bz + G.nz * 1.4); sm.rotation.y = Math.atan2(G.nx, G.nz);
        B.group.add(sm); B.gateSign = sm;
      }
      add(M, sh.metal, true);
    }
    yield;
    // --- terminals, one a frame
    for (const T of P.terms) { this._terminal(T, B, sh, add, obs, segObs); yield; }
    // --- airliners on the stands (contact stands get a jet bridge)
    this._planes(B, sh, obs);
    this.job = null;
  }

  _terminal(T, B, sh, add, obs, segObs) {
    const gy = B.P.gy, p = T.p, H = T.H, ap = this.ap;
    const M = new Mesher(), MT = new Mesher(), GL = new Mesher(), FR = new Mesher(), LT = new Mesher(), CE = new Mesher();
    const R = rng(T.id * 977 + 13);
    const IN = new THREE.Group(); IN.visible = false; B.group.add(IN); T.inner = IN; // signs and boards, shown while you're inside
    const [Ax, Az] = T.A, D = [-Az, Ax];
    const P = (s, q) => [T.c[0] + Ax * s + D[0] * q, T.c[1] + Az * s + D[1] * q];
    let pmin = Infinity, pmax = -Infinity;
    for (const [x, z] of p) { const s = (x - T.c[0]) * Ax + (z - T.c[1]) * Az; pmin = Math.min(pmin, s); pmax = Math.max(pmax, s); }
    const split = pmin + (pmax - pmin) * 0.42;
    T.split = split; T.side = (x, z) => (x - T.c[0]) * Ax + (z - T.c[1]) * Az - split; // < 0 landside
    const inside = (x, z, m = 0) => inPoly(p, x, z) && (m <= 0 || nearestOnPoly(p, x, z)[0] > m);
    // floor, ceiling and roof
    flatPoly(M, p, gy + 0.04, '#d8d4cb');
    {
      const v2 = p.map(([x, z]) => new THREE.Vector2(x, z));
      if (THREE.ShapeUtils.isClockWise(v2)) v2.reverse();
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v2, [])) {
        CE.face([[v2[a].x, gy + H - 0.6, v2[a].y], [v2[b].x, gy + H - 0.6, v2[b].y], [v2[c].x, gy + H - 0.6, v2[c].y]], '#e9e8e4', [0, -1, 0]);
        MT.face([[v2[a].x, gy + H + 0.5, v2[a].y], [v2[b].x, gy + H + 0.5, v2[b].y], [v2[c].x, gy + H + 0.5, v2[c].y]], '#b9bec4', [0, 1, 0]);
      }
    }
    // ceiling lights on a grid
    for (let s = pmin + 6; s < pmax - 4; s += 14) for (let q = -600; q < 600; q += 14) {
      const [x, z] = P(s, q);
      if (!inside(x, z, 4)) continue;
      LT.box(x, gy + H - 0.75, z, 6, 0.15, 1.2, Math.atan2(-Az, Ax) + Math.PI / 2, '#fff');
    }
    // outer walls: glass with mullions, a solid band at the top; doors on the landside
    T.doors = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      const ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez);
      if (l < 0.3) continue;
      const tx = ex / l, tz = ez / l;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      let nx = tz, nz = -tx; // outward
      if (inPoly(p, mx + nx * 0.5, mz + nz * 0.5)) { nx = -nx; nz = -nz; }
      const landside = nx * Ax + nz * Az < -0.35 && T.side(mx, mz) < 0;
      const doors = [];
      if (landside && l > 14) for (let s = Math.min(l / 2, 25); s < l - 6; s += 50) doors.push(s);
      // solid kerb and fascia, full length
      wallBox(MT, a[0], a[1], b[0], b[1], gy + H - 2.2, gy + H + 0.5, 0.5, '#e6e4df');
      wallBox(M, a[0], a[1], b[0], b[1], gy, gy + 0.35, 0.5, '#7d8086');
      // glass between door gaps
      let s0 = 0;
      const span = (s1, door) => {
        if (s1 - s0 > 0.05) {
          const x0 = a[0] + tx * s0, z0 = a[1] + tz * s0, x1 = a[0] + tx * s1, z1 = a[1] + tz * s1;
          GL.face([[x0, gy + 0.35, z0], [x1, gy + 0.35, z1], [x1, gy + H - 2.2, z1], [x0, gy + H - 2.2, z0]], '#fff', [nx, 0, nz]);
          segObs(x0, z0, x1, z1, 0.6, gy - 1, gy + H + 0.6);
        }
        if (door) {
          const x0 = a[0] + tx * s1, z0 = a[1] + tz * s1, x1 = a[0] + tx * (s1 + 5), z1 = a[1] + tz * (s1 + 5);
          // door header and frame; sliding doors drawn open
          wallBox(MT, x0, z0, x1, z1, gy + 3.1, gy + H - 2.2, 0.3, '#dcdad5');
          GL.face([[x0, gy + 3.1, z0], [x1, gy + 3.1, z1], [x1, gy + H - 2.2, z1], [x0, gy + H - 2.2, z0]], '#fff', [nx, 0, nz]);
          MT.box(x0, gy, z0, 0.25, 3.1, 0.5, Math.atan2(-tz, tx), '#4d5258'); MT.box(x1, gy, z1, 0.25, 3.1, 0.5, Math.atan2(-tz, tx), '#4d5258');
          // canopy over the door
          MT.box((x0 + x1) / 2 + nx * 2.5, gy + 3.6, (z0 + z1) / 2 + nz * 2.5, 7, 0.2, 5, Math.atan2(-tz, tx), '#c7ccd2');
          obs(x0, z0, 0.3, 0.6, 0, gy - 1, gy + H + 0.6); obs(x1, z1, 0.3, 0.6, 0, gy - 1, gy + H + 0.6);
          T.doors.push([(x0 + x1) / 2, (z0 + z1) / 2, nx, nz]);
          s0 = s1 + 5;
        }
      };
      for (const d of doors) span(d - 2.5, true);
      span(l, false);
      // mullions
      for (let s = 0; s <= l; s += 3) {
        const x = a[0] + tx * s, z = a[1] + tz * s;
        if (doors.some((d) => s > d - 2.6 && s < d + 2.6)) continue;
        MT.box(x, gy + 0.35, z, 0.12, H - 2.55, 0.2, Math.atan2(-tz, tx), '#5a6068');
      }
    }
    // a name over the landside
    {
      const name = /terminal\s*\d/i.test(T.name) ? T.name.replace(/^NAIA\s*/i, 'NAIA ').replace(/Centennial\s*/i, '') : T.name;
      const tex = canvasTex(1024, 128, (c, W2, H2) => {
        c.clearRect(0, 0, W2, H2); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = 'bold 80px system-ui, sans-serif'; c.fillText(name.toUpperCase(), W2 / 2, H2 / 2);
      });
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.5 });
      if (T.doors.length) {
        const [x, z, nx, nz] = T.doors[Math.floor(T.doors.length / 2)];
        const m = new THREE.Mesh(new THREE.PlaneGeometry(26, 3.25), mat);
        m.position.set(x + nx * 0.4, gy + H - 1.1, z + nz * 0.4); m.rotation.y = Math.atan2(nx, nz);
        B.group.add(m);
      }
      B.mats = (B.mats || []).concat([mat]);
    }
    // --- security: a glass partition across the building, with checkpoints in the long stretches
    T.lanes = []; T.checks = [];
    const o = P(split, 0);
    for (const [q0, q1] of clipLine(p, o, D)) {
      const len = q1 - q0;
      const at = (q) => [o[0] + D[0] * q, o[1] + D[1] * q];
      const wall = (qa, qb) => {
        if (qb - qa < 0.05) return;
        const [x0, z0] = at(qa), [x1, z1] = at(qb);
        FR.face([[x0, gy, z0], [x1, gy, z1], [x1, gy + 3.2, z1], [x0, gy + 3.2, z0]], '#fff', [Ax, 0, Az]);
        wallBox(MT, x0, z0, x1, z1, gy + 3.2, gy + 3.35, 0.12, '#7c838b');
        wallBox(MT, x0, z0, x1, z1, gy, gy + 0.12, 0.12, '#7c838b');
        segObs(x0, z0, x1, z1, 0.3, gy - 1, gy + 3.3);
      };
      if (len < 16) { wall(q0, q1); continue; }
      const m = (q0 + q1) / 2;
      // [wall][lane][x-ray][lane][wall]
      wall(q0, m - 2.6);
      wall(m + 2.6, q1);
      const ang = Math.atan2(-D[1], D[0]); // box x along D
      const xr = at(m);
      MT.box(xr[0], gy, xr[1], 1.4, 1.25, 4.4, ang, '#d9dbde'); // x-ray machine, along A
      MT.box(xr[0] - Ax * 3.4, gy, xr[1] - Az * 3.4, 1.0, 0.8, 2.6, ang, '#3a3d42'); // roller table in
      MT.box(xr[0] + Ax * 3.4, gy, xr[1] + Az * 3.4, 1.0, 0.8, 2.6, ang, '#3a3d42'); // and out
      M.box(xr[0] + Ax * 1.0, gy + 1.25, xr[1] + Az * 1.0, 0.5, 0.5, 0.06, ang, '#11151a'); // the screen
      obs(xr[0], xr[1], 1.4, 11.2, ang, gy - 1, gy + 1.3);
      for (const s of [-1, 1]) {
        const lq = m + s * 1.6, [lx, lz] = at(lq);
        // walk-through detector: two posts and a top
        for (const e of [-0.55, 0.55]) { const [px, pz] = at(lq + e); MT.box(px, gy, pz, 0.18, 2.25, 0.7, ang, '#c9ccd1'); obs(px, pz, 0.18, 0.7, ang, gy - 1, gy + 2.3); }
        MT.box(lx, gy + 2.25, lz, 1.3, 0.22, 0.7, ang, '#c9ccd1');
        LT.box(lx, gy + 2.47, lz, 0.6, 0.03, 0.2, ang, '#fff');
        T.lanes.push({ q: lq, x: lx, z: lz });
        // queue barriers on the landside
        for (let k = 1; k <= 4; k++) { const [qx, qz] = at(lq + s * 0.9); M.box(qx - Ax * k * 2.5, gy, qz - Az * k * 2.5, 0.08, 1.0, 0.08, 0, '#b8bdc3'); }
      }
      // the guard stands just airside of the x-ray, facing the queue
      const gp = [xr[0] + Ax * 2.0 + D[0] * 2.9, xr[1] + Az * 2.0 + D[1] * 2.9];
      T.checks.push({ m, x: xr[0], z: xr[1], guard: gp });
      // overhead sign
      {
        const tex = canvasTex(512, 96, (c, W2, H2) => { c.fillStyle = '#ffd400'; c.fillRect(0, 0, W2, H2); c.fillStyle = '#111'; c.font = 'bold 48px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SECURITY CHECK  ✈  GATES', W2 / 2, H2 / 2 + 2); });
        const mat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.35 });
        const sg = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.1), mat);
        sg.position.set(xr[0] - Ax * 0.5, gy + 4.4, xr[1] - Az * 0.5); sg.rotation.y = Math.atan2(-Ax, -Az);
        IN.add(sg); B.mats.push(mat);
      }
    }
    // a check-in partition-free strip: check-in islands across the landside
    T.counters = [];
    {
      const signs = LIVERY.map((L) => canvasTex(512, 128, (c, W2, H2) => {
        c.fillStyle = L.tail; c.fillRect(0, 0, W2, H2); c.fillStyle = L.tail === '#f2c200' ? '#0a3d7a' : '#fff';
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 54px system-ui, sans-serif'; c.fillText(L.name.toUpperCase(), W2 / 2, H2 * 0.42);
        c.font = '600 26px system-ui, sans-serif'; c.fillText('CHECK-IN  ·  BAG DROP', W2 / 2, H2 * 0.8);
      }));
      const smats = signs.map((t) => new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.3 }));
      B.mats.push(...smats);
      const s = split - 16;
      if (s - pmin > 14) {
        const o2 = P(s, 0);
        let li = 0;
        for (const [q0, q1] of clipLine(p, o2, D)) {
          for (let q = q0 + 8; q + 22 < q1 - 6; q += 30) {
            const ang = Math.atan2(-D[1], D[0]);
            const [cx, cz] = [o2[0] + D[0] * (q + 11), o2[1] + D[1] * (q + 11)];
            if (!inside(cx, cz, 6)) continue;
            // desks facing the landside, a belt behind, a back wall with the airline's sign
            M.box(cx, gy, cz, 22, 1.05, 1.0, ang, '#e4e1da');
            M.box(cx + Ax * 1.3, gy, cz + Az * 1.3, 22, 0.45, 0.8, ang, '#2b2e33');
            M.box(cx + Ax * 3.2, gy, cz + Az * 3.2, 22, 3.6, 0.4, ang, '#3d4f6a');
            obs(cx + Ax * 1.6, cz + Az * 1.6, 22.4, 4.4, ang, gy - 1, gy + 3.6);
            const sg = new THREE.Mesh(new THREE.PlaneGeometry(8, 2), smats[li % smats.length]);
            sg.position.set(cx + Ax * 2.98, gy + 2.6, cz + Az * 2.98); sg.rotation.y = Math.atan2(-Ax, -Az);
            IN.add(sg);
            for (let k = -3; k <= 3; k += 2) {
              const [dx, dz] = [cx + D[0] * k * 3, cz + D[1] * k * 3];
              M.box(dx - Ax * 0.1, gy + 1.05, dz - Az * 0.1, 0.5, 0.35, 0.05, ang, '#15191f'); // screen
              T.counters.push({ x: dx - Ax * 1.0, z: dz - Az * 1.0, agent: [dx + Ax * 0.8, dz + Az * 0.8], liv: li % LIVERY.length });
            }
            li++;
          }
        }
      }
    }
    // --- airside: gate lounges with seats and gate signs, departure boards, a coffee kiosk
    T.gateSpots = [];
    for (const g of ap.gates) {
      const [d, wx, wz] = nearestOnPoly(p, g[0], g[1]);
      if (d > 60) continue;
      // inward normal at the wall point
      let ix = T.c[0] - wx, iz = T.c[1] - wz;
      const e = nearestOnPoly(p, g[0], g[1])[3], a = p[e], b = p[(e + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
      if (inside(wx + nx * 2, wz + nz * 2)) { /* nx points in */ } else { nx = -nx; nz = -nz; }
      ix = nx; iz = nz;
      if (T.side(wx + ix * 8, wz + iz * 8) < 3) continue;
      if (T.gateSpots.some((q) => Math.hypot(q.x - wx, q.z - wz) < 18)) continue;
      T.gateSpots.push({ x: wx, z: wz, ix, iz, ref: g[2] || '', ox: g[0], oz: g[1] });
    }
    T.gateSpots.forEach((G, k) => {
      if (!G.ref) G.ref = String(k + 1);
      const tx = -G.iz, tz = G.ix, ang = Math.atan2(-tz, tx);
      // seats: rows parallel to the wall, facing the window
      for (let r = 0; r < 3; r++) for (let c = -2; c <= 2; c++) {
        const x = G.x + G.ix * (7 + r * 2.4) + tx * c * 2.8, z = G.z + G.iz * (7 + r * 2.4) + tz * c * 2.8;
        if (!inside(x, z, 2) || T.side(x, z) < 2) continue;
        B.seats.push([x, gy + 0.04, z, Math.atan2(-G.ix, -G.iz) + Math.PI]);
      }
      // gate sign hanging inside
      const tex = canvasTex(256, 128, (c, W2, H2) => {
        c.fillStyle = '#10243f'; c.fillRect(0, 0, W2, H2); c.fillStyle = '#ffd400'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = 'bold 30px system-ui, sans-serif'; c.fillText('GATE', W2 / 2, H2 * 0.27);
        c.font = 'bold 66px system-ui, sans-serif'; c.fillStyle = '#fff'; c.fillText(G.ref, W2 / 2, H2 * 0.68);
      });
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.4 });
      for (const sd of [1, -1]) { // readable from both sides
        const sg = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), mat);
        sg.position.set(G.x + G.ix * (4 + sd * 0.03), gy + 3.6, G.z + G.iz * (4 + sd * 0.03)); sg.rotation.y = ang + (sd > 0 ? Math.PI : 0);
        IN.add(sg);
      }
      MT.box(G.x + G.ix * 4, gy + 4.2, G.z + G.iz * 4, 0.06, H - 4.8, 0.06, 0, '#5a6068');
      B.mats.push(mat);
      void tx;
      // gate desk
      const dx = G.x + G.ix * 4.5 + tx * 7, dz = G.z + G.iz * 4.5 + tz * 7;
      if (inside(dx, dz, 1.5)) { M.box(dx, gy, dz, 2.6, 1.05, 0.9, ang, '#e4e1da'); obs(dx, dz, 2.6, 0.9, ang, gy - 1, gy + 1.1); }
    });
    // departure boards (just airside of each checkpoint) and a coffee kiosk
    T.kiosk = null;
    for (const ck of T.checks) {
      const tex = canvasTex(512, 384, (c, W2, H2) => {
        c.fillStyle = '#071322'; c.fillRect(0, 0, W2, H2);
        c.fillStyle = '#ffd400'; c.font = 'bold 30px monospace'; c.textBaseline = 'top'; c.fillText('DEPARTURES', 16, 12);
        c.font = '22px monospace';
        for (let k = 0; k < 9; k++) {
          const L = LIVERY[Math.floor(R() * LIVERY.length)], hh = 6 + k + Math.floor(R() * 2), mm = Math.floor(R() * 12) * 5;
          const code = ['PR', '5J', 'Z2', 'SR'][LIVERY.indexOf(L)] + ' ' + (100 + Math.floor(R() * 800));
          c.fillStyle = '#fff'; c.fillText(`${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}  ${code.padEnd(7)} ${DEST[Math.floor(R() * DEST.length)].slice(0, 14).padEnd(15)}`, 16, 58 + k * 34);
          c.fillStyle = k < 2 ? '#3cff7a' : '#9fb3c8'; c.fillText(k < 2 ? 'BOARDING' : 'ON TIME', 400, 58 + k * 34);
        }
      });
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.8 });
      const bd = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.4), mat);
      const bx = ck.x + Ax * 7 + D[0] * 5, bz = ck.z + Az * 7 + D[1] * 5;
      if (inside(bx, bz, 1)) {
        bd.position.set(bx, gy + 3.0, bz); bd.rotation.y = Math.atan2(-Ax, -Az);
        const back = bd.clone(); back.rotation.y += Math.PI; back.position.set(bx + Ax * 0.06, gy + 3.0, bz + Az * 0.06);
        MT.box(bx + Ax * 0.03, gy + 1.7, bz + Az * 0.03, 3.4, 2.6, 0.1, Math.atan2(-D[1], D[0]), '#22262b');
        MT.box(bx + Ax * 0.03, gy, bz + Az * 0.03, 0.2, 1.7, 0.2, 0, '#5a6068');
        IN.add(bd, back); B.mats.push(mat);
      }
      // the kiosk, once per terminal
      if (!T.kiosk) {
        for (const [ss, qq] of [[14, -9], [14, 9], [20, 0], [10, -14], [10, 14]]) {
          const kx = ck.x + Ax * ss + D[0] * qq, kz = ck.z + Az * ss + D[1] * qq;
          if (!inside(kx, kz, 4)) continue;
          M.box(kx, gy, kz, 3.4, 1.1, 2.2, Math.atan2(-D[1], D[0]), '#6b3e22');
          M.box(kx, gy + 1.1, kz, 3.5, 0.06, 2.3, Math.atan2(-D[1], D[0]), '#e9e4d8');
          MT.box(kx, gy + 3.0, kz, 3.8, 0.5, 2.6, Math.atan2(-D[1], D[0]), '#2d6b46');
          for (const e of [-1, 1]) MT.box(kx + D[0] * e * 1.7, gy + 1.1, kz + D[1] * e * 1.7, 0.1, 1.9, 0.1, 0, '#2d6b46');
          obs(kx, kz, 3.4, 2.2, Math.atan2(-D[1], D[0]), gy - 1, gy + 1.15);
          T.kiosk = { x: kx - Ax * 1.8, z: kz - Az * 1.8, staff: [kx + Ax * 0.4, kz + Az * 0.4] };
          break;
        }
      }
    }
    // spots to walk to, landside and airside
    T.spots = { land: [], air: [] };
    for (let k = 0; k < 400 && (T.spots.land.length < 24 || T.spots.air.length < 24); k++) {
      const s = pmin + R() * (pmax - pmin), q = (R() - 0.5) * 2 * Math.max(60, (pmax - pmin) * 1.5);
      const [x, z] = P(s, q);
      if (!inside(x, z, 3) || Math.abs(T.side(x, z)) < 3) continue;
      (T.side(x, z) < 0 ? T.spots.land : T.spots.air).push([x, z]);
    }
    const g1 = add(M, sh.v, false, true); void g1;
    add(MT, sh.metal, true);
    add(GL, sh.glass, false, false);
    add(FR, sh.frost, false, false);
    add(LT, sh.light, false, false);
    add(CE, sh.ceiling, false, false);
    B.terms.push(T);
  }

  _planes(B, sh, obs) {
    const ap = this.ap, gy = B.P.gy, R = rng(4242);
    const placed = [];
    const free = (x, z, r) => placed.every((q) => Math.hypot(q[0] - x, q[1] - z) > r + q[2]);
    const nearTaxi = (x, z) => {
      let best = [Infinity, 0, 0];
      for (const t of ap.taxiways) for (let i = 0; i + 1 < t.p.length; i++) {
        const r = segDist(x, z, t.p[i][0], t.p[i][1], t.p[i + 1][0], t.p[i + 1][1]);
        if (r[0] < best[0]) best = [r[0], r[1], r[2]];
      }
      return best;
    };
    const list = [], bridges = new Mesher(), bridgeGlass = new Mesher();
    const plane = (x, z, h, s, liv) => {
      list.push({ x, z, h, s, liv });
      placed.push([x - Math.sin(h) * 15 * s, z - Math.cos(h) * 15 * s, 19 * s]);
      // fuselage, engines, wings
      const fx = Math.sin(h), fz = Math.cos(h);
      obs(x - fx * 15 * s, z - fz * 15 * s, 37 * s, 4.2 * s, Math.atan2(-fz, fx), gy - 1, gy + 6.5 * s);
      for (const e of [-1, 1]) obs(x - fx * 11.6 * s + fz * e * 5.7 * s, z - fz * 11.6 * s - fx * e * 5.7 * s, 4.4 * s, 2.1 * s, Math.atan2(-fz, fx), gy - 1, gy + 2.9 * s);
      obs(x - fx * 18 * s, z - fz * 18 * s, 34 * s, 5 * s, Math.atan2(fx, fz), gy + 1.9 * s, gy + 3.4 * s);
    };
    // contact stands: a plane nosed in at the gate, a jet bridge to its front door
    for (const T of B.terms) for (const G of T.gateSpots) {
      let st = null, sd = 80;
      for (const s of ap.stands) {
        const dx = s[0] - G.x, dz = s[1] - G.z, d = Math.hypot(dx, dz), out = -(dx * G.ix + dz * G.iz);
        if (out > 12 && d < sd) { sd = d; st = s; }
      }
      const ox = -G.ix, oz = -G.iz; // outwards
      let len = 14, ex, ez, bh = 0;
      if (st && R() < 0.8) {
        const wide = R() < 0.25, s = wide ? 1.5 : 1;
        // nose towards the wall
        const h = Math.atan2(G.x - st[0], G.z - st[1]);
        if (free(st[0], st[1], 0)) {
          plane(st[0], st[1], h, s, Math.floor(R() * LIVERY.length));
          // front left door: 7 m behind the nose, on the left of the plane (x = -R)
          const fx = Math.sin(h), fz = Math.cos(h), lx = fz, lz = -fx; // left of heading
          const dx = st[0] + fx * (4 * s - 7 * s + 3) + lx * (2.0 * s + 1.4), dz = st[1] + fz * (4 * s - 7 * s + 3) + lz * (2.0 * s + 1.4);
          ex = dx; ez = dz; bh = 3.4 * s - 0.2;
          len = Math.hypot(ex - G.x, ez - G.z);
        }
      }
      if (ex === undefined) { ex = G.x + ox * len; ez = G.z + oz * len; bh = 3.6; }
      if (len > 60) { len = 14; ex = G.x + ox * len; ez = G.z + oz * len; bh = 3.6; }
      // the bridge: a box tunnel from the wall to the door, sloping, on a wheeled leg
      const y0 = gy + 4.2, y1 = gy + bh;
      const dx = ex - G.x, dz = ez - G.z, l = Math.hypot(dx, dz), tx = dx / l, tz = dz / l, nx = -tz, nz = tx;
      const W = 1.6, Hh = 2.7;
      const pt = (t, side, up) => [G.x + dx * t + nx * side * W, (y0 + (y1 - y0) * t) + up, G.z + dz * t + nz * side * W];
      const quad = (a, b, c, d, hex, n) => bridges.face([a, b, c, d], hex, n);
      quad(pt(0, -1, 0), pt(1, -1, 0), pt(1, 1, 0), pt(0, 1, 0), '#7a7f86', [0, -1, 0]);
      quad(pt(0, -1, Hh), pt(1, -1, Hh), pt(1, 1, Hh), pt(0, 1, Hh), '#d9dcdf', [0, 1, 0]);
      for (const s of [-1, 1]) {
        quad(pt(0, s, 0), pt(1, s, 0), pt(1, s, 0.9), pt(0, s, 0.9), '#c8ccd0', [nx * s, 0, nz * s]);
        quad(pt(0, s, 2.2), pt(1, s, 2.2), pt(1, s, Hh), pt(0, s, Hh), '#c8ccd0', [nx * s, 0, nz * s]);
        bridgeGlass.face([pt(0, s, 0.9), pt(1, s, 0.9), pt(1, s, 2.2), pt(0, s, 2.2)], '#fff', [nx * s, 0, nz * s]);
      }
      // the cab at the door end and the drive leg
      const cx = ex + tx * 1.2, cz = ez + tz * 1.2;
      bridges.box(cx, y1 - 0.1, cz, 3.6, Hh + 0.2, 3.6, Math.atan2(-tz, tx), '#b9bec4');
      const lx = G.x + dx * 0.72, lz = G.z + dz * 0.72, ly = y0 + (y1 - y0) * 0.72;
      for (const s of [-1, 1]) bridges.box(lx + nx * s * 1.0, gy + 0.6, lz + nz * s * 1.0, 0.3, ly - gy - 0.6, 0.3, 0, '#5a6068');
      bridges.box(lx, gy, lz, 2.8, 0.7, 1.2, Math.atan2(-nz, nx), '#2b2e33');
      obs(lx, lz, 2.8, 1.4, Math.atan2(-nz, nx), gy - 1, gy + 0.8);
      // rotunda at the wall
      bridges.box(G.x + ox * 1.8, y0 - 0.2, G.z + oz * 1.8, 4, Hh + 0.4, 4, Math.atan2(-oz, ox), '#c8ccd0');
      bridges.box(G.x + ox * 1.8, gy, G.z + oz * 1.8, 0.9, y0 - gy - 0.2, 0.9, 0, '#5a6068');
      obs(G.x + ox * 1.8, G.z + oz * 1.8, 1.0, 1.0, 0, gy - 1, y0);
    }
    // remote stands: about half taken, nose away from the taxiway
    for (const s of ap.stands) {
      if (R() > 0.5) continue;
      if (!free(s[0], s[1], 20)) continue;
      if (B.terms.some((T) => inPoly(T.p, s[0], s[1]) || nearestOnPoly(T.p, s[0], s[1])[0] < 25)) continue;
      const [d, tx, tz] = nearTaxi(s[0], s[1]);
      if (d < 18) continue;
      const h = Math.atan2(s[0] - tx, s[1] - tz);
      const sz = R() < 0.2 ? 1.5 : R() < 0.3 ? 0.8 : 1;
      // keep clear of other planes (tail sweeps back 34 m)
      const bx = s[0] - Math.sin(h) * 15 * sz, bz = s[1] - Math.cos(h) * 15 * sz;
      if (!free(bx, bz, 19 * sz)) continue;
      plane(s[0], s[1], h, sz, Math.floor(R() * LIVERY.length));
    }
    // instanced airliners per livery
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let li = 0; li < LIVERY.length; li++) {
      const mine = list.filter((p) => p.liv === li);
      if (!mine.length) continue;
      const im = new THREE.InstancedMesh(sh.planes[li], sh.v, mine.length);
      mine.forEach((p, k) => { q.setFromAxisAngle(up, p.h); m.compose(new THREE.Vector3(p.x, gy, p.z), q, new THREE.Vector3(p.s, p.s, p.s)); im.setMatrixAt(k, m); });
      im.castShadow = true; im.receiveShadow = true;
      B.group.add(im);
    }
    B.planes = list;
    const bm = new THREE.Mesh(bridges.geo(), sh.metal); bm.castShadow = true; bm.receiveShadow = true; B.group.add(bm);
    if (bridgeGlass.i.length) B.group.add(new THREE.Mesh(bridgeGlass.geo(), sh.glass));
    // seats in all gate lounges
    if (B.seats.length) {
      const im = new THREE.InstancedMesh(sh.seat, sh.v, B.seats.length);
      B.seats.forEach(([x, y, z, r], k) => { q.setFromAxisAngle(up, r); m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(k, m); });
      im.receiveShadow = true;
      B.group.add(im);
      for (const [x, , z, r] of B.seats) obs(x, z, 2.4, 0.6, r, gy - 1, gy + 0.5);
    }
  }

  _drop() {
    const B = this.built;
    this.job = null;
    if (!B) return;
    this._undetail();
    this.world.removeObstacles(B.obstacles);
    this.game.scene.remove(B.group);
    const shared = new Set([...(SH ? [SH.seat, SH.lampGeo, ...SH.planes] : [])]);
    B.group.traverse((m) => {
      if (m.geometry && !shared.has(m.geometry)) m.geometry.dispose();
      if (m.material && !Object.values(SH || {}).includes(m.material) && !Object.values(SH?.lamp || {}).includes(m.material)) { m.material.map?.dispose(); m.material.dispose(); }
    });
    this.built = null;
  }

  // ---------------------------------------------------------------- what INTERACT does here
  target(f) {
    const T = this.cur;
    if (!T || !f.active) return null;
    const gy = this.built.P.gy;
    if (Math.abs(f.y - gy) > 1.5) return null;
    for (const c of T.counters) if (Math.hypot(f.x - c.x, f.z - c.z) < 1.6) {
      if (this.pass) return { kind: 'school', pri: 'high', label: 'Boarding pass in hand · security is that way', btn: 'OK', act: () => this.game.hud.hint('Head through security to the gates', 1.8) };
      return { kind: 'school', pri: 'high', label: `Buy a boarding pass ₱${PASS_PRICE.toLocaleString()}`, btn: 'BUY TICKET', act: () => this._buyPass(c) };
    }
    if (T.kiosk && Math.hypot(f.x - T.kiosk.x, f.z - T.kiosk.z) < 1.8 && !(f.eatT > 0)) {
      return { kind: 'school', pri: 'high', label: `Buy coffee and an ensaymada ₱${COFFEE}`, btn: 'BUY FOOD', act: () => this._coffee() };
    }
    return null;
  }

  _buyPass(c) {
    const g = this.game;
    if (!g.save.spend(PASS_PRICE)) { g.hud.hint(`Not enough cash for a ticket (₱${PASS_PRICE.toLocaleString()})`, 2); return; }
    this.pass = true;
    g.audio.reward?.();
    const L = LIVERY[c.liv];
    g.hud.hint(`${L.name}: “Here's your boarding pass. Proceed to security, Gate ${1 + Math.floor(Math.random() * 12)}.”`, 3.2);
  }

  _coffee() {
    const g = this.game;
    if (!g.save.spend(COFFEE)) { g.hud.hint(`Not enough cash (₱${COFFEE})`, 2); return; }
    g.audio.reward?.();
    g.onFoot.eat(4);
    const nd = g.save.data.needs;
    if (nd) { nd.hunger = Math.min(1, nd.hunger + 0.2); nd.energy = Math.min(1, nd.energy + 0.3); }
    g.hud.hint(`Coffee and an ensaymada · ₱${COFFEE}`, 2.4);
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    if (!this.enabled) return;
    const g = this.game, s = g.session;
    if (!s || !s.player) return;
    const foot = g.onFoot.active;
    const fx = foot ? g.onFoot.x : s.player.x, fz = foot ? g.onFoot.z : s.player.z;
    this.t += dt;
    const b = this.ap.box, d = Math.hypot(Math.max(b[0] - fx, 0, fx - b[2]), Math.max(b[1] - fz, 0, fz - b[3]));
    if (!this.built && !this.job && d < BUILD_R) this.job = this._steps();
    if (this.job) { this.job.next(); return; }
    if (this.built && d > DROP_R) { this._drop(); this.pass = false; return; }
    if (!this.built) return;
    const B = this.built;
    // the vehicle gate's barrier lifts for you
    if (B.boom) {
      const G = B.P.gate, px = s.player.x, pz = s.player.z;
      const near = Math.hypot(px - G.x, pz - G.z) < 26 || (foot && Math.hypot(fx - G.x, fz - G.z) < 6);
      B.boomUp = clamp(B.boomUp + (near ? dt : -dt) * 0.8, 0, 1);
      B.boom.rotation.z = B.boomUp * 1.45;
    }
    // the terminal you're in or at
    let near = null;
    if (foot) for (const T of B.terms) {
      const bx = T.box, dd = Math.hypot(Math.max(bx[0] - fx, 0, fx - bx[2]), Math.max(bx[1] - fz, 0, fz - bx[3]));
      if (dd < DETAIL_R) { near = T; break; }
    }
    if (near !== this.cur) { this._undetail(); if (near) this._detail(near); }
    if (this.cur) this._animate(dt);
  }

  _detail(T) {
    this.cur = T;
    T.inner.visible = true;
    const gy = this.built.P.gy;
    if (!this.people) {
      const mk = (jacket, pants, role, extra = {}) => { const c = new Character({ jacket, pants, shoes: '#1a1a1a', ...extra }); c.root.visible = false; this.game.scene.add(c.root); return { char: c, role, x: 0, z: 0, y: 0, h: 0, sp: 0 }; };
      this.people = [mk('#1f2b3d', '#161b24', 'guard'), mk('#1f2b3d', '#161b24', 'guard'), mk('#1d2a44', '#141820', 'police'),
        mk('#1b3f94', '#20242c', 'agent'), mk('#f2c200', '#20242c', 'agent'), mk('#2d6b46', '#3a3a3a', 'barista'),
        mk('#7a4a8c', '#3b4252', 'pax'), mk('#c0703a', '#2b3a55', 'pax'), mk('#e8e4da', '#5a4a3a', 'pax'), mk('#3a6f9e', '#2d2d2d', 'pax'),
        mk('#a33', '#333a44', 'pax'), mk('#5d7a3a', '#2b2b2b', 'pax'), mk('#ddd', '#556', 'pax'), mk('#d98bb0', '#3a3a3a', 'pax')];
    }
    const R = rng(T.id + 7);
    let gi = 0, ai = 0, pi = 0;
    for (const p of this.people) {
      let x = null, z = 0, h = 0;
      if (p.role === 'guard') { const ck = T.checks[gi++]; if (ck) { [x, z] = ck.guard; h = Math.atan2(-T.A[0], -T.A[1]); p.post = ck.guard; } }
      else if (p.role === 'police') { const sp = T.spots.air[0]; if (sp) [x, z] = sp; }
      else if (p.role === 'agent') { const c = T.counters[(ai++) * 4 + 1]; if (c) { [x, z] = c.agent; h = Math.atan2(-T.A[0], -T.A[1]); } }
      else if (p.role === 'barista') { if (T.kiosk) { [x, z] = T.kiosk.staff; h = Math.atan2(-T.A[0], -T.A[1]); } }
      else { const list = (pi++ % 2 ? T.spots.air : T.spots.land); const sp = list[Math.floor(R() * list.length)]; if (sp) [x, z] = sp; p.air = list === T.spots.air; }
      p.show = x !== null;
      p.char.root.visible = p.show;
      Object.assign(p, { x: x ?? 0, z, y: gy, h, sp: 0, tgt: null, wait: R() * 3, state: 'idle', busy: 4 + R() * 8, busyT: 0, lost: 0 });
    }
    this._prev = null;
  }

  _undetail() {
    if (this.cur) this.cur.inner.visible = false;
    if (this.people) for (const p of this.people) { p.char.root.visible = false; p.show = false; }
    this.cur = null;
  }

  _animate(dt) {
    const T = this.cur, g = this.game, f = g.onFoot, gy = this.built.P.gy;
    const you = f.active ? { x: f.x, z: f.z, side: T.side(f.x, f.z), inside: inPoly(T.p, f.x, f.z), y: f.y } : null;
    // the checkpoint guards now and then look down at the x-ray screen
    for (const p of this.people) if (p.role === 'guard' && p.show) {
      p.busy -= dt;
      if (p.busy <= 0 && p.state !== 'chase') {
        if (p.busyT > 0) { p.busyT = 0; p.busy = 8 + Math.random() * 10; } else { p.busyT = 3 + Math.random() * 3; p.busy = p.busyT; }
      }
    }
    // crossing the checkpoint line
    if (you && you.inside && this._prev && this._prev.side < -0.3 && you.side >= -0.3 && Math.abs(you.y - gy) < 1.5) {
      // which lane, and is its guard looking?
      const D = [-T.A[1], T.A[0]];
      let lane = null;
      for (const L of T.lanes) if (Math.abs((f.x - L.x) * D[0] + (f.z - L.z) * D[1]) < 1.2) lane = L;
      const guard = lane && this.people.filter((p) => p.role === 'guard' && p.show).sort((a, b) => Math.hypot(a.x - lane.x, a.z - lane.z) - Math.hypot(b.x - lane.x, b.z - lane.z))[0];
      const busy = guard && guard.busyT > 0;
      if (lane && this.pass) { if (!(this._okHint > 0)) { this._okHint = 6; g.hud.hint('Security: “Boarding pass… thank you. Enjoy your flight!”', 2); } }
      else if (lane && !busy) {
        const back = 0.6 + (you.side + 0.3);
        f.x -= T.A[0] * back; f.z -= T.A[1] * back; f._px = f.x; f._pz = f.z; f.vx = f.vz = 0;
        you.side = T.side(f.x, f.z);
        if (guard) guard.block = 1.5;
        if (!(this._blockHint > 0)) { this._blockHint = 4; g.hud.hint(`Security: “Boarding pass, please.” · Buy a ticket at the check-in counters (₱${PASS_PRICE.toLocaleString()}), or slip past when the guard is busy at the x-ray`, 4); }
      } else if (lane && busy && !(this._sneakHint > 0)) { this._sneakHint = 8; g.hud.hint('You slipped past security. Watch out for airport police', 2.2); }
    }
    this._okHint = (this._okHint || 0) - dt; this._blockHint = (this._blockHint || 0) - dt; this._sneakHint = (this._sneakHint || 0) - dt;
    this._prev = you;
    const intruder = you && you.inside && you.side > 0.5 && !this.pass;
    for (const p of this.people) {
      if (!p.show) continue;
      if (p.role === 'police') this._police(p, dt, T, you, intruder);
      else if (p.role === 'guard') this._guardStand(p, dt, T, you, intruder);
      else if (p.role === 'pax') this._wander(p, dt, p.air ? T.spots.air : T.spots.land, 1.2);
      else this._face(p, dt, you);
      p.y = gy + 0.04;
      const r = p.char.root;
      r.position.set(p.x, p.y, p.z); r.rotation.y = p.h;
      p.char.animate(dt, p.sp, false, this.t);
      if (p.role === 'guard' && p.busyT > 0 && p.state !== 'chase') p.char.head.rotation.x = 0.5;
      else if (p.role === 'guard') p.char.head.rotation.x = 0;
    }
  }

  _face(p, dt, you) {
    p.sp = 0;
    if (!you) return;
    if (Math.hypot(you.x - p.x, you.z - p.z) < 5) p.h += wrap(Math.atan2(you.x - p.x, you.z - p.z) - p.h) * Math.min(1, dt * 4);
  }

  _guardStand(p, dt, T, you, intruder) {
    p.sp = 0;
    if (intruder && p.state !== 'chase' && !(p.busyT > 0) && !(this._cool > 0) && this._sees(p, you)) {
      // he saw you sneak through: the police take it from here
      const pol = this.people.find((q) => q.role === 'police');
      if (pol && pol.state !== 'chase') { pol.state = 'chase'; pol.lost = 0; this.game.hud.hint('Guard: “Hoy! Sir, wala kang boarding pass!” · Airport police are coming. Run!', 2.4); this.game.audio.tone?.(1800, 0.25, 0.08, 'square'); }
    }
    if (p.block > 0 && you) { p.block -= dt; p.h += wrap(Math.atan2(you.x - p.x, you.z - p.z) - p.h) * Math.min(1, dt * 6); return; }
    const want = Math.atan2(-T.A[0], -T.A[1]) + (p.busyT > 0 ? 1.4 : 0);
    p.h += wrap(want - p.h) * Math.min(1, dt * 4);
  }

  _police(p, dt, T, you, intruder) {
    const g = this.game, f = g.onFoot;
    if (p.state === 'chase') {
      if (!intruder) { p.state = 'idle'; }
      else {
        const dx = f.x - p.x, dz = f.z - p.z, dd = Math.hypot(dx, dz);
        p.lost = this._sees(p, you) || dd < 3 ? 0 : p.lost + dt;
        if (p.lost > 5 || dd > 40) { p.state = 'idle'; g.hud.hint('You lost the airport police', 1.6); }
        else if (dd < 1.0) { this._caught(T); p.state = 'idle'; }
        else {
          const sp = 5.2, step = Math.min(dd, sp * dt), nx = p.x + dx / dd * step, nz = p.z + dz / dd * step;
          if (!this._solidAt(nx, nz)) { p.x = nx; p.z = nz; p.sp = sp; } else {
            // slide round whatever is in the way
            const sx = p.x + (-dz / dd) * step, sz = p.z + (dx / dd) * step;
            if (!this._solidAt(sx, sz)) { p.x = sx; p.z = sz; p.sp = sp; } else p.sp = 0;
          }
          p.h = Math.atan2(dx, dz);
          return;
        }
      }
    }
    if (intruder && !(this._cool > 0) && this._sees(p, you)) {
      p.state = 'chase'; p.lost = 0;
      g.hud.hint('Airport police: “Sir! Your boarding pass!” · Run!', 2.4);
      g.audio.tone?.(1800, 0.25, 0.08, 'square');
      return;
    }
    this._cool = (this._cool || 0) - dt;
    this._wander(p, dt, T.spots.air, 1.3);
  }

  _sees(p, you) {
    if (!you) return false;
    const dx = you.x - p.x, dz = you.z - p.z, d = Math.hypot(dx, dz);
    if (d > 18 || Math.abs(you.y - p.y) > 2) return false;
    if (Math.abs(wrap(Math.atan2(dx, dz) - p.h)) > 1.1 && d > 2.5) return false;
    for (let k = 1; k < 8; k++) { const t = k / 8; if (this._solidAt(p.x + dx * t, p.z + dz * t, 1.4)) return false; }
    return true;
  }

  _solidAt(x, z, top = 0.3) {
    const gy = this.built.P.gy;
    for (const o of this.world.obstaclesNear(x, z)) {
      if (!o.airport || o.h < gy + top || o.y0 > gy + 1.6) continue;
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw), dx = x - o.x, dz = z - o.z;
      if (Math.abs(dx * c - dz * s) < o.w / 2 + 0.3 && Math.abs(dx * s + dz * c) < o.d / 2 + 0.3) return true;
    }
    return false;
  }

  _wander(p, dt, spots, speed) {
    if (!p.tgt) {
      p.wait -= dt; p.sp = 0;
      if (p.wait > 0 || !spots.length) return;
      p.tgt = spots[Math.floor(Math.random() * spots.length)];
    }
    const dx = p.tgt[0] - p.x, dz = p.tgt[1] - p.z, dd = Math.hypot(dx, dz);
    if (dd < 0.5) { p.tgt = null; p.wait = 2 + Math.random() * 7; p.sp = 0; return; }
    const step = Math.min(dd, speed * dt), nx = p.x + dx / dd * step, nz = p.z + dz / dd * step;
    if (this._solidAt(nx, nz) || !inPoly(this.cur.p, nx, nz)) { p.tgt = null; p.wait = 0.5; p.sp = 0; return; }
    p.x = nx; p.z = nz; p.sp = speed;
    p.h += wrap(Math.atan2(dx, dz) - p.h) * Math.min(1, dt * 8);
  }

  _caught(T) {
    const g = this.game, f = g.onFoot, ck = T.checks[0];
    const bx = ck ? ck.x : T.c[0], bz = ck ? ck.z : T.c[1];
    const x = bx - T.A[0] * 9 + (ck ? -T.A[1] * 4 : 0), z = bz - T.A[1] * 9 + (ck ? T.A[0] * 4 : 0);
    f.x = x; f.z = z; f._px = x; f._pz = z; f.vx = f.vz = f.vy = 0;
    f.y = g.world.groundAt(x, z, {}, this.built.P.gy + 0.5);
    f.heading = Math.atan2(-T.A[0], -T.A[1]);
    this._cool = 4; this._prev = null;
    g.hud.hint('Caught! Airport police walked you back to the check-in hall. Buy a boarding pass, or don\'t get seen', 3.5);
  }
}

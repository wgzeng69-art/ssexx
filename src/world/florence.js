import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GeoBuilder } from './geomUtil.js';
import { buildInterior, FlorenceInside } from './florenceInterior.js';

// The Florence (McKinley Hill): three cream S-curved condo towers fanned
// around a central entrance, built to the developer's site plan and street
// photos. Tower 2 is the broad central block with the slate podium wall,
// THE FLORENCE sign and white-pier lobby; Towers 1 and 3 stand either side,
// leaning outward. In front: a guardhouse, barrier arm, open iron gate, black
// bar fence behind a hedge, and the drive in to the lobby. Everything is built
// once in the site's own frame (x along the street to the right, z toward the
// street, y up) and the group is turned onto the map.

// anchor: the centre of the OSM footprint of the middle tower; the front of
// the site faces the Florence Way loop (west-south-west)
export const FLORENCE = { x: 370, z: 4050, rx: 0.424, rz: 0.906 };
const YAW = Math.atan2(-FLORENCE.rz, FLORENCE.rx);
const CY = Math.cos(YAW), SY = Math.sin(YAW);

export const florenceToWorld = (lx, lz) => [FLORENCE.x + lx * CY + lz * SY, FLORENCE.z - lx * SY + lz * CY];
const toLocal = (x, z) => [(x - FLORENCE.x) * CY - (z - FLORENCE.z) * SY, (x - FLORENCE.x) * SY + (z - FLORENCE.z) * CY];
// the ground the old mapped buildings stood on: they give way to this landmark
export function florenceAt(x, z) {
  const [lx, lz] = toLocal(x, z);
  return Math.abs(lx) < 56 && lz > -30 && lz < 24;
}

const FL = 3.1, BAY = 3.4;      // floor height, bay width
const TILE_W = BAY * 4, TILE_H = FL * 4;

// ----------------------------------------------------------------- textures
function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

// 4 bays x 4 floors of facade: cream plaster, dark floor-to-ceiling glass in
// the balcony bays, framed windows between them. The emissive twin carries
// lit windows for night.
function facadeTextures() {
  const S = 1024, cell = S / 4;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cm = mk(), ce = mk(), x = cm.getContext('2d'), e = ce.getContext('2d');
  const r = rng(77);
  x.fillStyle = '#eadfc6'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '120,110,90' : '255,252,240'},${0.03 + r() * 0.05})`; x.fillRect(r() * S, r() * S, 2 + r() * 14, 1 + r() * 5); }
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const x0 = col * cell, y0 = (3 - row) * cell;
    const balc = col % 2 === 0;
    // glass rectangle inside the cell (canvas y grows downward)
    const gx = x0 + cell * (balc ? 0.07 : 0.16), gw = cell * (balc ? 0.86 : 0.68);
    const gy = y0 + cell * (balc ? 0.05 : 0.17), gh = cell * (balc ? 0.82 : 0.55);
    const g = x.createLinearGradient(0, gy, 0, gy + gh);
    const tint = r();
    g.addColorStop(0, tint < 0.5 ? '#3d566b' : '#334a5e'); g.addColorStop(0.55, '#1f2f3e'); g.addColorStop(1, '#16222e');
    x.fillStyle = g; x.fillRect(gx, gy, gw, gh);
    // sky reflection streak
    x.fillStyle = 'rgba(190,215,235,0.16)';
    x.beginPath(); x.moveTo(gx + gw * 0.15, gy); x.lineTo(gx + gw * 0.5, gy); x.lineTo(gx + gw * 0.2, gy + gh); x.lineTo(gx - gw * 0.1, gy + gh); x.closePath(); x.save(); x.clip(); x.fill(); x.restore();
    // mullions
    x.fillStyle = '#d9d3c2';
    const mc = balc ? 3 : 2;
    for (let m = 1; m < mc; m++) x.fillRect(gx + gw * m / mc - 2, gy, 4, gh);
    x.fillRect(gx, gy + gh * 0.28, gw, 3);
    // curtains in some windows
    if (!balc && r() < 0.22) { x.fillStyle = 'rgba(210,190,150,0.8)'; x.fillRect(gx + 4, gy + 3, gw - 8, gh * (0.5 + r() * 0.4)); }
    // sill
    x.fillStyle = '#f4f0e4'; x.fillRect(gx - 6, gy + gh, gw + 12, 8);
    x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(gx - 6, gy + gh + 8, gw + 12, 3);
    // floor line shadow and a groove at each balcony bay
    x.fillStyle = 'rgba(90,78,56,0.22)'; x.fillRect(x0, y0 + cell - 3, cell, 3);
    if (balc) { x.fillStyle = 'rgba(90,78,56,0.2)'; x.fillRect(x0, y0, 3, cell); x.fillStyle = 'rgba(255,252,240,0.35)'; x.fillRect(x0 + 3, y0, 2, cell); }
    // lit at night
    if (r() < 0.34) { e.fillStyle = r() < 0.5 ? '#ffd9a0' : '#fff0cf'; e.globalAlpha = 0.55 + r() * 0.4; e.fillRect(gx + 4, gy + 4, gw - 8, gh - 8); e.globalAlpha = 1; }
  }
  const ta = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: ta(cm, true), emissive: ta(ce, true) };
}

function signTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#f5f2ea'; x.font = '600 84px "Segoe UI", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  if ('letterSpacing' in x) x.letterSpacing = '14px';
  x.fillText('THE FLORENCE', 512 + 7, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// the facade sign, in two lines so it fits the slot between the wings
function signTexture2() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 440;
  const x = c.getContext('2d');
  x.fillStyle = '#f5f2ea'; x.textAlign = 'center'; x.textBaseline = 'middle';
  if ('letterSpacing' in x) x.letterSpacing = '30px';
  x.font = '500 110px "Segoe UI", Arial, sans-serif'; x.fillText('THE', 512 + 15, 110);
  if ('letterSpacing' in x) x.letterSpacing = '16px';
  x.font = '700 168px "Segoe UI", Arial, sans-serif'; x.fillText('FLORENCE', 512 + 8, 290);
  x.fillRect(180, 392, 664, 5);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function mosaicTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 32;
  const x = c.getContext('2d'), r = rng(5);
  for (let i = 0; i < 64; i++) for (let j = 0; j < 8; j++) {
    const k = r();
    x.fillStyle = k < 0.4 ? '#2f6db5' : k < 0.7 ? '#4b8bd0' : k < 0.9 ? '#2457a0' : '#7fb0e0';
    x.fillRect(i * 4, j * 4, 4, 4);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function barTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#15171a';
  for (let i = 0; i < 16; i++) x.fillRect(i * 16 + 6, 6, 4, 52);
  x.fillRect(0, 4, 256, 4); x.fillRect(0, 54, 256, 4);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ geometry
// a vertical wall along a polyline; uvs run in facade tiles
function wallStrip(gb, pts, y0, y1, flip, uvk = 1, u0 = 0) {
  const n = pts.length;
  let u = u0;
  const base = gb.count;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const nx = -tz * (flip ? -1 : 1), nz = tx * (flip ? -1 : 1);
    if (i) u += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    gb.vert(pts[i][0], y0, pts[i][1], u * uvk / TILE_W, y0 / TILE_H, nx, 0, nz);
    gb.vert(pts[i][0], y1, pts[i][1], u * uvk / TILE_W, y1 / TILE_H, nx, 0, nz);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2, b = base + i * 2 + 2;
    if (!flip) gb.quad(a, b, b + 1, a + 1); else gb.quad(a, a + 1, b + 1, b);
  }
}
function topStrip(gb, front, back, y, uv = [0.02, 0.02]) {
  const base = gb.count, n = front.length;
  for (let i = 0; i < n; i++) {
    gb.vert(front[i][0], y, front[i][1], uv[0], uv[1], 0, 1, 0);
    gb.vert(back[i][0], y, back[i][1], uv[0], uv[1], 0, 1, 0);
  }
  for (let i = 0; i < n - 1; i++) { const a = base + i * 2, b = a + 2; gb.quad(a, b, b + 1, a + 1); }
}
function endCap(gb, f, b, y0, y1, left) {
  const base = gb.count, nx = left ? -1 : 1, w = Math.hypot(f[0] - b[0], f[1] - b[1]) / TILE_W;
  gb.vert(f[0], y0, f[1], 0, y0 / TILE_H, nx, 0, 0); gb.vert(f[0], y1, f[1], 0, y1 / TILE_H, nx, 0, 0);
  gb.vert(b[0], y1, b[1], w, y1 / TILE_H, nx, 0, 0); gb.vert(b[0], y0, b[1], w, y0 / TILE_H, nx, 0, 0);
  if (left) gb.quad(base, base + 1, base + 2, base + 3); else gb.quad(base + 3, base + 2, base + 1, base);
}

const N_SEG = 40;
// plan of a tower: the centre line wanders in z like an S (cos wave), D thick
function plan(L, D, A, off = 0) {
  const front = [], back = [], mid = [];
  for (let i = 0; i <= N_SEG; i++) {
    const s = -L / 2 + (L * i) / N_SEG, cz = A * Math.cos((2 * Math.PI * s) / L);
    front.push([s, cz + D / 2 + off]); back.push([s, cz - D / 2]); mid.push([s, cz]);
  }
  return { front, back };
}
const slopeAt = (L, A, s) => -A * (2 * Math.PI / L) * Math.sin((2 * Math.PI * s) / L);

export function buildFlorence(track, terrain, group, mats, obstacles) {
  const tex = facadeTextures();
  const facade = new THREE.MeshStandardMaterial({
    map: tex.map, emissiveMap: tex.emissive, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.62, metalness: 0.05,
  });
  (mats.townGlow ||= []).push([facade, 0.0, 1.5]);
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
  const M = {
    white: std('#f1eee6', { roughness: 0.7 }),
    cream: std('#ece2cc', { roughness: 0.75 }),
    slate: std('#575c63', { roughness: 0.9 }),
    hedge: std('#2f6a37', { roughness: 1 }),
    iron: std('#17191c', { roughness: 0.5, metalness: 0.4 }),
    glass: std('#16222c', { roughness: 0.15, metalness: 0.5, envMapIntensity: 1.3 }),
    rail: std('#a9cde0', { roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.4, depthWrite: false }),
    asphalt: std('#464649', { roughness: 0.95 }),
    brick: std('#8d7a6b', { roughness: 0.95 }),
    walk: std('#a8a59d', { roughness: 0.95 }),
    guard: std('#e6e0d2', { roughness: 0.8 }),
    orange: std('#e0701d', { roughness: 0.6 }),
    stripe: std('#d6342a', { roughness: 0.6 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#ffe3a8', emissive: '#ffd58a', emissiveIntensity: 0.2, roughness: 0.4 }),
    bark: std('#6b4f3a', { roughness: 1 }),
    leaf: std('#4f8a3e', { roughness: 1 }),
    mosaic: new THREE.MeshStandardMaterial({ map: mosaicTexture(), roughness: 0.4 }),
    brick2: std('#a98467', { roughness: 0.95 }),
    grass: std('#4c7d3a', { roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: '#2aa3dc', emissive: '#0c4d78', emissiveIntensity: 0.35, roughness: 0.05, metalness: 0.25 }),
    cascade: new THREE.MeshStandardMaterial({ color: '#bfe6f5', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.7 }),
    ac: std('#bcc0c4', { roughness: 0.6 }),
    red: new THREE.MeshStandardMaterial({ color: '#ff3b2f', emissive: '#ff1a10', emissiveIntensity: 0.9, roughness: 0.4 }),
    steel: std('#8b9097', { roughness: 0.4, metalness: 0.6 }),
    deep: std('#0e1419', { roughness: 0.3, metalness: 0.4 }),
  };
  (mats.townGlow ||= []).push([M.lamp, 0.2, 2.2]);

  const site = new THREE.Group();
  site.name = 'florence';
  const [wx0, wz0] = [FLORENCE.x, FLORENCE.z];
  // lay the pad on the ground the site stands on
  let gh = 0, gn = 0, gmin = Infinity;
  for (const [lx, lz] of [[0, 0], [-37, -2], [37, -2], [0, 16], [-20, 12], [20, 12]]) {
    const [x, z] = florenceToWorld(lx, lz); const h = terrain.heightAt(x, z); gh += h; gn++; gmin = Math.min(gmin, h);
  }
  const y0 = Math.min(gh / gn, gmin + 0.4);
  site.position.set(wx0, y0, wz0);
  site.rotation.y = YAW;
  group.add(site);

  const mesh = (geo, mat, parent = site, shadow = true) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
  };

  // ---------------------------------------------------------------- towers
  const balcSlab = new THREE.BoxGeometry(3.0, 0.26, 1.55); balcSlab.translate(0, 0, 0.78);
  const balcRail = new THREE.BoxGeometry(3.0, 0.95, 0.05); balcRail.translate(0, 0.52, 1.52);
  const acBox = new THREE.BoxGeometry(0.7, 0.62, 0.36);
  const m4 = new THREE.Matrix4(), m5 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const world = (lx, lz) => florenceToWorld(lx, lz);
  const rect = (lx, lz, w, d, yaw, h, yb) => { const [x, z] = world(lx, lz); obstacles.push({ x, z, w, d, yaw: YAW + yaw, h: y0 + h, ...(yb !== undefined ? { y0: y0 + yb } : {}) }); };
  const tr = rng(9);

  // one tower: wall prism on a gently curved plan, parapet roof, plant room,
  // balcony slabs with glass rails and air-con boxes, white end cores
  function tower({ L, D, A, floors, x = 0, z = 0, rot = 0, balc = true, cores = [], crown = false, cuts = [] }) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; site.add(g);
    const H = floors * FL, { front, back } = plan(L, D, A);
    const gb = new GeoBuilder();
    // ground-floor openings: runs of wall inside a cut area start higher up (a lintel), so the lobby is continuous
    const toSite = (pt) => [x + pt[0] * Math.cos(rot) + pt[1] * Math.sin(rot), z - pt[0] * Math.sin(rot) + pt[1] * Math.cos(rot)];
    const cutStrip = (pts, flip, face) => {
      const lens = [0]; for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const cutOf = (i) => { const m = toSite([(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]); for (const c of cuts) if (c.test(m[0], m[1], face)) return c; return null; };
      const emit = (a, b, c) => {                                   // segments a..b share the same cut (or none)
        const sl = pts.slice(a, b + 1);
        if (!c) { wallStrip(gb, sl, 0, H, flip, 1, lens[a]); return; }
        let lo = 0;
        for (const [ya, yb] of c.ranges) { if (ya > lo) wallStrip(gb, sl, lo, ya, flip, 1, lens[a]); lo = Math.max(lo, yb); }
        if (lo < H) wallStrip(gb, sl, lo, H, flip, 1, lens[a]);
      };
      let a = 0, cur = cutOf(0);
      for (let i = 1; i < pts.length - 1; i++) { const c = cutOf(i); if (c !== cur) { emit(a, i, cur); a = i; cur = c; } }
      emit(a, pts.length - 1, cur);
    };
    if (cuts.length) { cutStrip(front, false, 'f'); cutStrip(back, true, 'b'); } else { wallStrip(gb, front, 0, H, false); wallStrip(gb, back, 0, H, true); }
    endCap(gb, front[0], back[0], 0, H, true); endCap(gb, front[N_SEG], back[N_SEG], 0, H, false);
    topStrip(gb, front, back, H);
    mesh(gb.build(), facade, g);
    // parapet and roof furniture
    const roofG = new GeoBuilder(), rb = [], rf = [];
    for (let i = 0; i <= N_SEG; i++) { rf.push([front[i][0], front[i][1] + 0.18]); rb.push([back[i][0], back[i][1] - 0.18]); }
    wallStrip(roofG, rf, H, H + 1.1, false, 0.0001); wallStrip(roofG, rb, H, H + 1.1, true, 0.0001);
    topStrip(roofG, rf, rb, H + 1.1);
    endCap(roofG, rf[0], rb[0], H, H + 1.1, true); endCap(roofG, rf[N_SEG], rb[N_SEG], H, H + 1.1, false);
    roofG.box(0, H + 2.4, 0, L * 0.34, 2.6, D * 0.5, 0, [4, 4]);
    roofG.box(L * 0.22, H + 1.9, D * 0.1, 3, 1.6, 3, 0, [4, 4]);
    mesh(roofG.build(), M.white, g, false);
    const roofKit = [];
    roofKit.push([steel(), 0.09, 7.5, -L * 0.1, H + 7.8, 0]);               // antenna mast
    for (const [ox, oz] of [[-L * 0.3, 0.2], [L * 0.32, -0.3]]) roofKit.push([steel(), 0.5, 1.4, ox, H + 1.8, oz]); // tanks
    function steel() { return M.steel; }
    for (const [m, r, h, ox, oy, oz] of roofKit) { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 8), m); c.position.set(ox, oy, oz); g.add(c); }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), M.red); beacon.position.set(-L * 0.1, H + 11.7, 0); g.add(beacon);
    (mats.townGlow ||= []);
    if (crown) {                                                  // the open square frame on top of Tower 3
      const cg = new GeoBuilder(), cx = -L * 0.3, h0 = H + 1.1;
      cg.box(cx, h0 + 1.2, -2.4, 6, 2.4, 0.4, 0, [4, 4]); cg.box(cx, h0 + 1.2, 2.4, 6, 2.4, 0.4, 0, [4, 4]);
      cg.box(cx - 2.8, h0 + 1.2, 0, 0.4, 2.4, 5, 0, [4, 4]); cg.box(cx + 2.8, h0 + 1.2, 0, 0.4, 2.4, 5, 0, [4, 4]);
      mesh(cg.build(), M.white, g, false);
    }
    // white end cores, a little taller than the glass body, with a dark slit
    const cg = new GeoBuilder(), sl = new GeoBuilder();
    for (const e of cores) {
      const ex = e * (L / 2 - 1.9), ez = A * Math.cos((2 * Math.PI * ex) / L);
      cg.box(ex, (H + 2 * FL) / 2, ez, 3.8, H + 2 * FL, D + 0.7, 0, [4, 4]);
      sl.box(e * (L / 2 + 0.03), (H + 1.4 * FL) / 2, A * Math.cos((2 * Math.PI * e * L / 2) / L), 0.1, H, 0.5, 0, [4, 4]);
      for (let k = 1; k < floors + 2; k += 1) cg.box(ex, k * FL, ez, 4.0, 0.07, D + 0.8, 0, [4, 4]);
    }
    if (cores.length) { mesh(cg.build(), M.cream, g); mesh(sl.build(), M.glass, g, false); }
    if (!balc) return { g, H };
    // balconies: alternate bays, every floor, both faces, angled like a sawtooth
    const nB = Math.floor(L / BAY), spots = [];
    for (let k = 0; k < nB; k++) {
      if (k % 2) continue;
      const s = -L / 2 + (k + 0.5) * BAY * (L / (nB * BAY));
      const cz = A * Math.cos((2 * Math.PI * s) / L), ang = Math.atan(slopeAt(L, A, s));
      for (const side of [1, -1]) {
        const zf = side > 0 ? cz + D / 2 : cz - D / 2, tilt = (k % 4 === 0 ? 1 : -1) * 0.2;
        spots.push({ s, zf, yaw: (side > 0 ? -ang : Math.PI - ang) + tilt * side });
      }
    }
    const cnt = spots.length * (floors - 1);
    const slabs = new THREE.InstancedMesh(balcSlab, M.white, cnt), rails = new THREE.InstancedMesh(balcRail, M.rail, cnt);
    const acs = []; let n = 0;
    const inLob = (b) => { const sx = x + b.s * Math.cos(rot) + b.zf * Math.sin(rot), sz = z - b.s * Math.sin(rot) + b.zf * Math.cos(rot); return sx > -12.5 && sx < 12.5 && sz > -16.5 && sz < -8.8; };
    for (const b of spots) for (let f = 1; f < (inLob(b) ? 1 : floors); f++) {
      p.set(b.s, f * FL, b.zf); q.setFromAxisAngle(up, b.yaw); m4.compose(p, q, sc);
      slabs.setMatrixAt(n, m4); rails.setMatrixAt(n++, m4);
      if (tr() < 0.16) { m5.makeTranslation(0.95 * (tr() < 0.5 ? 1 : -1), 0.46, 1.15); acs.push(m4.clone().multiply(m5)); }
    }
    slabs.castShadow = false; slabs.receiveShadow = true; rails.castShadow = false; rails.renderOrder = 2;
    g.add(slabs, rails);
    if (acs.length) { const am = new THREE.InstancedMesh(acBox, M.ac, acs.length); acs.forEach((m, i) => am.setMatrixAt(i, m)); g.add(am); }
    return { g, H };
  }

  // Tower 2: two wings splayed from a joined back core around the pool court;
  // Towers 1 and 3 either side, leaning out (the developer's site plan)
  const inBox = (b) => (sx, sz) => sx > b[0] && sx < b[1] && sz > -15.45 && sz < -9.45;
  const LOBBY_CUTS = [{ test: inBox([-11.45, 11.45]), ranges: [[0, 4.5]] }];
  const LOBBY_CUTS_L = [{ test: inBox([-11.45, -0.55]), ranges: [[0, 4.5], [21 * FL, 22 * FL + 0.05]] }, { test: inBox([-0.55, 11.45]), ranges: [[0, 4.5]] }];
  const WING = { L: 34, D: 10.5, A: 0.8 }, FL1 = { L: 30, D: 10, A: 1.0 };
  const WA = 0.339, FA = 0.28;
  tower({ ...WING, floors: 28, x: -13.7, z: 1.5, rot: -Math.PI / 2 - WA, cores: [1], cuts: LOBBY_CUTS_L });
  tower({ ...WING, floors: 28, x: 13.7, z: 1.5, rot: -Math.PI / 2 + WA, cores: [1], cuts: LOBBY_CUTS });
  tower({ L: 24, D: 7, A: 0, floors: 28, x: 0, z: -12.5, balc: false, cuts: [{ test: (sx, sz, face) => face === 'f' && Math.abs(sx) < 1.8, ranges: [[0, 3.9]] }] });
  tower({ ...FL1, floors: 27, x: -37, z: 0, rot: -Math.PI / 2 - FA, cores: [1, -1] });
  tower({ ...FL1, floors: 24, x: 37, z: 0, rot: -Math.PI / 2 + FA, cores: [-1], crown: true });
  rect(-13.7, 1.5, WING.L, WING.D + 2, -Math.PI / 2 - WA, 90);
  rect(13.7, 1.5, WING.L, WING.D + 2, -Math.PI / 2 + WA, 90);
  rect(-37, 0, FL1.L, FL1.D + 2, -Math.PI / 2 - FA, 80);
  rect(37, 0, FL1.L, FL1.D + 2, -Math.PI / 2 + FA, 75);

  // small props are baked into one mesh per material
  const bake = {};
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3();
  const put = (key, geo, x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const g = geo.clone();
    tmpE.set(rx, ry, rz); tmpQ.setFromEuler(tmpE); tmpP.set(x, y, z); tmpS.set(sx, sy, sz);
    g.applyMatrix4(tmpM.compose(tmpP, tmpQ, tmpS));
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    (bake[key] ||= []).push(g.index ? g.toNonIndexed() : g);
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const flat = (key, w, d, x, z, y, ry = 0) => put(key, new THREE.PlaneGeometry(w, d), x, y, z, ry, -Math.PI / 2);

  // ---------------------------------------------------------------- the central spine: glass slit and the arch at the foot of the V
  {
    const zc = -12.5 + 3.5 + 0.05;                              // front face of the back core
    put('deep', B(2.6, 28 * FL - 4.6, 0.5), 0, 4.6 + (28 * FL - 4.6) / 2, zc + 0.15);      // the glass slit starts above the doorway
    for (const sx of [-1, 1]) put('iron', B(0.12, 4.0, 0.2), sx * 1.86, 2.0, zc + 0.3);     // door frame
    put('iron', B(3.84, 0.14, 0.2), 0, 3.97, zc + 0.3);
    // THE FLORENCE across the facade above the arch, around the third floor
    put('deep', B(7.8, 3.5, 0.14), 0, 11.5, zc + 1.2);
    { const sm = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 3.1), new THREE.MeshBasicMaterial({ map: signTexture2(), transparent: true, depthWrite: false })); sm.position.set(0, 11.5, zc + 1.29); sm.renderOrder = 3; site.add(sm); }
    for (let k = 2; k < 28; k++) put('white', B(2.7, 0.08, 0.55), 0, k * FL, zc + 0.16);
    const R = 4.3, hS = 3.8, T = 0.9;
    const outer = new THREE.Shape(); outer.moveTo(-R - 0.9, 0); outer.lineTo(-R - 0.9, hS); outer.absarc(0, hS, R + 0.9, Math.PI, 0, true); outer.lineTo(R + 0.9, 0); outer.lineTo(-R - 0.9, 0);
    const hole = new THREE.Path(); hole.moveTo(-R, 0); hole.lineTo(-R, hS); hole.absarc(0, hS, R, Math.PI, 0, true); hole.lineTo(R, 0); hole.lineTo(-R, 0);
    outer.holes.push(hole);
    put('white', new THREE.ExtrudeGeometry(outer, { depth: T, bevelEnabled: false }), 0, 0, zc + 0.2);
    const fill = new THREE.Shape(); fill.moveTo(-R, 0); fill.lineTo(-R, hS); fill.absarc(0, hS, R, Math.PI, 0, true); fill.lineTo(R, 0); fill.lineTo(-R, 0);
    const dh = new THREE.Path(); dh.moveTo(-1.8, 0); dh.lineTo(1.8, 0); dh.lineTo(1.8, 3.9); dh.lineTo(-1.8, 3.9); dh.lineTo(-1.8, 0); fill.holes.push(dh);
    put('glass', new THREE.ShapeGeometry(fill), 0, 0, zc + 0.35);
    for (let k = -3; k <= 3; k++) if (Math.abs(k * 1.1) > 2) put('iron', B(0.06, 7.6, 0.08), k * 1.1, 3.8, zc + 0.4);
  }

  // ---------------------------------------------------------------- pool court between the wings
  const wall = (x) => 12.4 - 2.4 * Math.pow(x / 13, 2);          // the front arc wall bulges to the street
  {
    flat('brick', 26, 20, 0, 3.4, 0.02);
    flat('brick2', 12, 12, 0, 4.6, 0.03);
    put('white', B(9.6, 0.25, 9.0), 0, 0.13, 4.6);               // coping
    flat('water', 8.6, 8.4, 0, 4.6, 0.28);
    for (const sx of [-1, 1]) {                                   // pool-in lounges either side: dark glass, white roof
      put('glass', B(3.0, 2.6, 4.2), sx * 6.9, 1.3, 4.4); put('white', B(3.6, 0.25, 4.8), sx * 6.9, 2.75, 4.4);
      for (let k = -1; k <= 1; k++) put('iron', B(0.05, 2.6, 0.06), sx * 6.9 - sx * 1.52, 1.3, 4.4 + k * 1.4);
    }
    // cascading water feature along the front edge
    for (const sx of [-1, 1]) { put('white', B(3.8, 1.0, 0.8), sx * 3.1, 0.5, 9.2); put('cascade', new THREE.PlaneGeometry(3.6, 1.0), sx * 3.1, 0.55, 9.62); }
    for (let k = 0; k < 6; k++) if (k !== 2 && k !== 3) put('white', B(1.6, 0.14, 1.2), -4 + k * 1.6, 0.12 + (k % 2) * 0.08, 3.2 + k * 0.4);
    // loungers and little planters round the pool
    for (let k = 0; k < 6; k++) if (k !== 2 && k !== 3) put('white', B(0.7, 0.22, 1.9), -4.2 + k * 1.7, 0.35, -0.2);
    // the causeway: a stone path from the gate across the pool to the lobby door
    put('white', B(2.4, 0.3, 9.6), 0, 0.15, 4.6); flat('walk', 2.4, 3.2, 0, 11.7, 0.04); flat('walk', 2.4, 9.4, 0, -4.4, 0.04);
    for (const sx of [-1, 1]) put('slate', B(0.1, 0.05, 9.6), sx * 1.25, 0.32, 4.6);
    rect(-3, 4.6, 3.6, 9.0, 0, 1.0); rect(3, 4.6, 3.6, 9.0, 0, 1.0); rect(-3.1, 9.2, 3.8, 0.8, 0, 1.0); rect(3.1, 9.2, 3.8, 0.8, 0, 1.0);
    for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) put('hedge', new THREE.SphereGeometry(0.55, 8, 6), sx * 5.4, 0.45, 0.6 + k * 1.8);
  }

  // ---------------------------------------------------------------- the curved slate wall, mosaic band, hedge and sign
  const PH = 4.6;
  {
    const front = [], back = [];
    for (let i = 0; i <= N_SEG; i++) { const x = -13 + (26 * i) / N_SEG; front.push([x, wall(x)]); back.push([x, wall(x) - 1.3]); }
    const slate = new GeoBuilder(), band = new GeoBuilder(), hed = new GeoBuilder();
    const GA = 17, GB = 23;                                         // the opening: x -1.95 .. 1.95, the pedestrian way in to the pool court
    for (const [i0, i1] of [[0, GA], [GB, N_SEG]]) {
      const f = front.slice(i0, i1 + 1), b = back.slice(i0, i1 + 1);
      wallStrip(slate, f, 0, PH, false, 0.0001); wallStrip(slate, b, 0, PH, true, 0.0001); topStrip(slate, f, b, PH);
      endCap(slate, f[0], b[0], 0, PH, true); endCap(slate, f[f.length - 1], b[b.length - 1], 0, PH, false);
      wallStrip(band, f.map(([x, z]) => [x, z + 0.03]), 3.4, 4.2, false, 0.0001);
      const hf = f.map(([x, z]) => [x, z - 0.1]), hb = f.map(([x, z]) => [x, z - 1.2]);
      wallStrip(hed, hf, PH, PH + 0.95, false, 0.0001); wallStrip(hed, hb, PH, PH + 0.95, true, 0.0001); topStrip(hed, hf, hb, PH + 0.95);
      endCap(hed, hf[0], hb[0], PH, PH + 0.95, true); endCap(hed, hf[hf.length - 1], hb[hb.length - 1], PH, PH + 0.95, false);
    }
    mesh(slate.build(), M.slate); mesh(band.build(), M.mosaic, site, false); mesh(hed.build(), M.hedge, site, false);
    rect(-7.475, 10.6, 11.05, 2.4, 0, PH); rect(7.475, 10.6, 11.05, 2.4, 0, PH);
    for (const sx of [-1, 1]) { put('white', new THREE.CylinderGeometry(0.2, 0.2, 0.9, 12), sx * 1.15, 0.45, 12.2); put('lamp', new THREE.SphereGeometry(0.13, 8, 6), sx * 1.15, 0.95, 12.2); const [bx, bz] = world(sx * 1.15, 12.2); obstacles.push({ x: bx, z: bz, r: 0.3, h: y0 + 0.9 }); }
  }

  // ---------------------------------------------------------------- tip lobbies: grooved white piers, dark glazing, a glass-railed terrace
  {
    for (const sx of [-1, 1]) {
      const lg = new THREE.Group(); lg.position.set(sx * 19.6, 0, 15.6); lg.rotation.y = sx * WA; site.add(lg);
      const lp = (key, geo, x, y, z) => { const m = new THREE.Mesh(geo, M[key]); m.position.set(x, y, z); m.castShadow = key !== 'glass' && key !== 'rail'; m.receiveShadow = true; if (key === 'rail') m.renderOrder = 2; lg.add(m); return m; };
      lp('glass', B(9.6, 4.6, 0.2), 0, 2.5, 0.4);
      lp('lamp', B(9.2, 0.14, 0.12), 0, 4.8, 0.55);
      for (const x of [-4.2, 0, 4.2]) {
        lp('white', B(1.5, 9.2, 1.5), x, 4.6, 1.6);
        for (let k = 1; k < 8; k++) lp('slate', B(1.54, 0.05, 1.54), x, k * 1.1, 1.6);
      }
      lp('white', B(11, 0.8, 3.0), 0, 9.5, 1.4);
      if (sx > 0) { lp('rail', B(11, 1.1, 0.05), 0, 10.45, 2.85); lp('rail', B(0.05, 1.1, 2.85), -5.5, 10.45, 1.45); lp('rail', B(0.05, 1.1, 2.85), 5.5, 10.45, 1.45); }
      lp('white', B(9.4, 0.5, 0.7), 0, 0.25, 2.7); lp('hedge', B(9, 0.5, 0.5), 0, 0.72, 2.7);
      for (const x of [-4.2, 0, 4.2]) { const [wx, wz] = world(sx * 19.6 + Math.cos(sx * WA) * x + Math.sin(sx * WA) * 1.6, 15.6 - Math.sin(sx * WA) * x + Math.cos(sx * WA) * 1.6); obstacles.push({ x: wx, z: wz, w: 1.7, d: 1.7, yaw: YAW, h: y0 + 10 }); }
    }
  }

  // ---------------------------------------------------------------- the forecourt and the drive in (8 m deep, two lanes round the guard island)
  const ZG = 21.2;                                                // the fence and gate line
  {
    flat('brick', 19.4, 8.6, 0, 16.9, 0.025);                     // forecourt between the tips
    flat('brick2', 9.6, 7.2, 0.4, 16.9, 0.032);                   // the two lanes, laid in a darker brick
    for (let k = 0; k < 7; k++) flat('brick', 0.12, 7.0, -4.0 + k * 1.4 + 0.5, 16.9, 0.036);   // brick-course lines
    put('white', B(0.18, 0.05, 7.0), 0.5, 0.05, 16.9);           // centre line between entry and exit
    // pedestrian way: from the canopy at the gate, down and along the wall to the opening
    flat('walk', 1.8, 3.8, 8.4, 15.0, 0.04); flat('walk', 9.2, 1.8, 4.1, 13.3, 0.04);
    for (let k = 0; k < 6; k++) put('white', B(0.4, 0.04, 1.6), 0.7 + k * 0.9, 0.05, 13.3 - 1.7);
    // brick under the tip lobbies and a curb cut to each drop-off court
    for (const sx of [-1, 1]) {
      flat('brick', 14, 6.2, sx * 19.8, 18.4, 0.026);
      flat('brick', 9, 12.2, sx * 29.5, 16.2, 0.026);
      put('brick2', new THREE.CircleGeometry(5.4, 32), sx * 29.5, 0.03, 10.4, 0, -Math.PI / 2);
      put('brick', new THREE.CircleGeometry(4.2, 32), sx * 29.5, 0.04, 10.4, 0, -Math.PI / 2);
      put('hedge', new THREE.CylinderGeometry(1.7, 1.7, 0.45, 20), sx * 29.5, 0.27, 10.4);
      for (let k = 0; k < 7; k++) { const a = k * 0.9; put('hedge', new THREE.SphereGeometry(0.5, 8, 6), sx * 29.5 + Math.cos(a) * 1.5, 0.75, 10.4 + Math.sin(a) * 1.5); }
      // lawns, and low shrubs along them
      flat('grass', 6, 4.6, sx * 12.6, 18.7, 0.012);
      flat('grass', 20, 9, sx * 44, 14.4, 0.012); flat('grass', 28, 14, sx * 40, -22, 0.012);
      flat('grass', 8, 40, sx * 50, 0, 0.012); flat('grass', 36, 14, sx * 20, -22, 0.012);
      for (let k = 0; k < 4; k++) put('hedge', new THREE.SphereGeometry(0.75, 8, 6), sx * (38 + k * 4.4), 0.6, 18.9);
    }
    flat('grass', 4, 6, 0, -19, 0.012);
    // the guardhouse island on the left: a dark lattice window, a white roof, string lights
    const gx = -6.9, gz = 17.2;
    put('brick2', B(3.8, 0.12, 4.8), gx, 0.06, gz);                // island kerb
    put('guard', B(2.8, 3.4, 3.0), gx, 1.7, gz);
    put('glass', B(2.2, 2.2, 0.06), gx, 1.8, gz + 1.52);
    put('glass', B(0.06, 2.2, 2.2), gx + 1.42, 1.8, gz);
    for (let k = 1; k < 4; k++) put('iron', B(2.2, 0.05, 0.08), gx, 0.8 + k * 0.5, gz + 1.56);
    for (let k = -1; k <= 1; k++) put('iron', B(0.05, 2.2, 0.08), gx + k * 0.7, 1.8, gz + 1.56);
    put('white', B(4.0, 0.26, 4.2), gx, 3.6, gz);
    for (let i = 0; i < 6; i++) put('lamp', new THREE.SphereGeometry(0.07, 6, 4), gx - 1.8 + i * 0.72, 3.38, gz + 2.1);
    rect(gx, gz, 3.8, 4.4, 0, 4);
    // barrier arms on orange posts: the entry arm up, the exit arm across
    put('orange', B(0.4, 1.1, 0.4), -4.3, 0.55, ZG - 1.0);
    put('stripe', B(0.14, 4.0, 0.14), -4.3, 2.9, ZG - 1.0, 0, 0, 0.22);
    put('orange', B(0.4, 1.1, 0.4), 5.3, 0.55, ZG - 1.0);
    put('stripe', B(4.4, 0.12, 0.12), 3.1, 1.05, ZG - 1.0);
    // the pedestrian canopy and the retracted iron gate on the right
    put('guard', B(1.6, 3.0, 2.4), 8.4, 1.5, 18.6); put('white', B(3.2, 0.24, 3.6), 8.4, 3.1, 18.6);
    for (const [ox, oz] of [[-1.4, -1.5], [1.4, -1.5], [-1.4, 1.5], [1.4, 1.5]]) put('iron', B(0.1, 3.0, 0.1), 8.4 + ox, 1.5, 18.6 + oz);
    rect(8.4, 18.6, 3.2, 3.6, 0, 3.2);
    for (const x of [-4.6, 5.5]) { put('white', B(0.6, 2.5, 0.6), x, 1.25, ZG); put('lamp', new THREE.SphereGeometry(0.15, 8, 6), x, 2.62, ZG); }
    const bt = barTexture();
    const plane = (x0, x1, h, y, dz = 0) => {
      const w = x1 - x0, t = bt.clone(); t.needsUpdate = true; t.repeat.set(w / 2.0, 1);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.3 }));
      m.position.set((x0 + x1) / 2, y, ZG + dz); site.add(m);
    };
    plane(5.8, 9.4, 2.2, 1.2, 0.25);                              // the gate leaf, slid aside
    for (const [x0, x1] of [[-24.5, -9.6], [9.6, 24.5], [-54, -34.5], [34.5, 54]]) {
      plane(x0, x1, 1.6, 0.9);
      put('hedge', B(x1 - x0, 1.35, 1.1), (x0 + x1) / 2, 0.68, ZG - 1.1);
      for (let x = x0; x <= x1 + 0.1; x += 3) put('iron', B(0.16, 1.8, 0.16), x, 0.9, ZG);
      put('white', B(0.4, 1.9, 0.4), x0, 0.95, ZG); put('white', B(0.4, 1.9, 0.4), x1, 0.95, ZG);
      rect((x0 + x1) / 2, ZG, x1 - x0, 0.5, 0, 1.8);
    }
    // sidewalk strip along the fence and street lamps
    flat('walk', 70, 1.3, 0, ZG + 0.9, 0.03);
    // the loop road (Florence Way round the east and back, Naples Drive on the west) runs just outside: a sidewalk along each side
    flat('walk', 1.4, 46, -55.3, -1.0, 0.03); flat('walk', 1.4, 46, 55.3, -1.0, 0.03); flat('walk', 111, 1.4, 0, -25.8, 0.03);
    for (const x of [-32, -15, 16, 32, -46, 46]) {
      put('iron', new THREE.CylinderGeometry(0.07, 0.1, 5.6, 8), x, 2.8, ZG + 0.2);
      put('iron', B(1.3, 0.12, 0.2), x + 0.6, 5.6, ZG + 0.2); put('lamp', B(0.7, 0.1, 0.3), x + 1.0, 5.5, ZG + 0.2);
    }
    // slim sparse trees along the fence, round trees round the back and sides
    const slim = (x, z, h) => {
      put('bark', new THREE.CylinderGeometry(0.1, 0.17, h * 0.85, 7), x, h * 0.42, z);
      for (let i = 0; i < 4; i++) put('leaf', new THREE.IcosahedronGeometry(h * (0.15 + tr() * 0.05), 1), x + (tr() - 0.5) * 2.4, h * (0.62 + tr() * 0.32), z + (tr() - 0.5) * 2.4, 0, 0, 0, 1, 0.8, 1);
    };
    for (const [x, z, h] of [[-20, 19.4, 8.5], [-13, 19.6, 8], [14, 19.4, 9], [21, 19.2, 8], [-38, 19.3, 8.6], [38, 19.3, 8.6]]) slim(x, z, h);
    const round = (x, z, h, r) => {
      put('bark', new THREE.CylinderGeometry(0.2, 0.3, h * 0.6, 8), x, h * 0.3, z);
      for (let i = 0; i < 5; i++) put('leaf', new THREE.IcosahedronGeometry(r * (0.6 + tr() * 0.3), 1), x + (tr() - 0.5) * r, h * 0.62 + (tr() - 0.3) * r * 0.8, z + (tr() - 0.5) * r, 0, 0, 0, 1, 0.85, 1);
    };
    for (let k = -5; k <= 5; k++) round(k * 11 + (k % 2) * 3, -25.5 - (k % 3) * 1.5, 9 + (k % 2) * 2, 3.6);
    for (const sx of [-1, 1]) for (let k = 0; k < 6; k++) round(sx * (54.6 + (k % 2) * 1.2), -18 + k * 8, 8.5 + (k % 3), 3.4);
  }
  for (const [k, list] of Object.entries(bake)) {
    const m = new THREE.Mesh(mergeGeometries(list, false), M[k]);
    m.castShadow = !['asphalt', 'brick', 'brick2', 'glass', 'rail', 'water', 'grass', 'walk', 'cascade', 'deep'].includes(k); m.receiveShadow = k !== 'lamp';
    if (k === 'rail' || k === 'cascade') m.renderOrder = 2;
    site.add(m);
  }

  // a plinth under everything, so a slope never shows daylight
  {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(112, 3, 48), M.walk);
    plinth.position.set(0, -1.53, -1); plinth.receiveShadow = true; site.add(plinth);
  }
  {
    const inn = buildInterior(site, 0, rect);
    FlorenceInside.set({ x: FLORENCE.x, z: FLORENCE.z, cy: CY, sy: SY, y0, yU: inn.yU });
  }
  console.info('florence: V wings, pool court, lobbies, gate and grounds built');
  return site;
}

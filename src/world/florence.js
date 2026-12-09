import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GeoBuilder } from './geomUtil.js';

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
  return Math.abs(lx) < 60 && lz > -36 && lz < 24;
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
function wallStrip(gb, pts, y0, y1, flip, uvk = 1) {
  const n = pts.length;
  let u = 0;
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
  const balcSide = new THREE.BoxGeometry(0.05, 0.95, 1.5); balcSide.translate(1.5, 0.52, 0.78);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);

  // one tower: wall prism on an S plan, roof, balcony slabs with glass rails
  function tower({ L, D, A, floors, x = 0, z = 0, rot = 0, cut = 0 }) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; site.add(g);
    const H = floors * FL, { front, back } = plan(L, D, A);
    const gb = new GeoBuilder();
    wallStrip(gb, front, 0, H, false); wallStrip(gb, back, 0, H, true);
    endCap(gb, front[0], back[0], 0, H, true); endCap(gb, front[N_SEG], back[N_SEG], 0, H, false);
    // parapet and roof
    topStrip(gb, front, back, H);
    mesh(gb.build(), facade, g);
    const roofG = new GeoBuilder();
    const rb = [], rf = [];
    for (let i = 0; i <= N_SEG; i++) { rf.push([front[i][0], front[i][1] + 0.18]); rb.push([back[i][0], back[i][1] - 0.18]); }
    wallStrip(roofG, rf, H, H + 1.1, false, 0.0001); wallStrip(roofG, rb, H, H + 1.1, true, 0.0001);
    topStrip(roofG, rf, rb, H + 1.1);
    endCap(roofG, rf[0], rb[0], H, H + 1.1, true); endCap(roofG, rf[N_SEG], rb[N_SEG], H, H + 1.1, false);
    // plant room on top
    const pr = new GeoBuilder(); pr.box(0, H + 2.6, 0, L * 0.4, 3, D * 0.55, 0, [4, 4]);
    mesh(roofG.build(), M.white, g, false); mesh(pr.build(), M.white, g, false);
    // balconies: alternate bays, every floor, both faces, angled like a sawtooth
    const nB = Math.floor(L / BAY), spots = [];
    for (let k = 0; k < nB; k++) {
      if (k % 2) continue;
      const s = -L / 2 + (k + 0.5) * BAY * (L / (nB * BAY));
      const cz = A * Math.cos((2 * Math.PI * s) / L), sl = slopeAt(L, A, s);
      const ang = Math.atan(sl);
      for (const side of [1, -1]) {
        const zf = side > 0 ? cz + D / 2 : cz - D / 2;
        const tilt = (k % 4 === 0 ? 1 : -1) * 0.2;
        // facing +z for the front, -z for the back: yaw = ang (+ pi for the back)
        spots.push({ s, zf, yaw: (side > 0 ? -ang : Math.PI - ang) + tilt * side });
      }
    }
    const cnt = spots.length * (floors - 1);
    const slabs = new THREE.InstancedMesh(balcSlab, M.white, cnt), rails = new THREE.InstancedMesh(balcRail, M.rail, cnt), sides = new THREE.InstancedMesh(balcSide, M.rail, cnt);
    let n = 0;
    for (const b of spots) for (let f = 1; f < floors; f++) {
      p.set(b.s, f * FL, b.zf);
      q.setFromAxisAngle(up, b.yaw); m4.compose(p, q, sc);
      slabs.setMatrixAt(n, m4); rails.setMatrixAt(n, m4); sides.setMatrixAt(n, m4); n++;
    }
    slabs.castShadow = false; slabs.receiveShadow = true; rails.castShadow = false; rails.renderOrder = 2; sides.renderOrder = 2;
    g.add(slabs, rails, sides);
    return { g, H };
  }

  // Tower 2, the big central block; Towers 1 and 3 on either side leaning out
  const L2 = 46, D2 = 11, A2 = 3.0;
  tower({ L: L2, D: D2, A: A2, floors: 28 });
  const FLANK = { L: 32, D: 10.5, A: 1.4 };
  tower({ ...FLANK, floors: 27, x: -37.5, z: -2, rot: -Math.PI / 2 - 0.16 });
  tower({ ...FLANK, floors: 28, x: 37.5, z: -2, rot: -Math.PI / 2 + 0.16 });

  // collision: the three tower bodies
  const world = (lx, lz) => florenceToWorld(lx, lz);
  const rect = (lx, lz, w, d, yaw, h) => { const [x, z] = world(lx, lz); obstacles.push({ x, z, w, d, yaw: YAW + yaw, h: y0 + h }); };
  rect(0, 0, L2, D2 + 2 * A2, 0, 90);
  rect(-37.5, -2, FLANK.L, FLANK.D + 2, -Math.PI / 2 - 0.16, 90);
  rect(37.5, -2, FLANK.L, FLANK.D + 2, -Math.PI / 2 + 0.16, 90);

  // ---------------------------------------------------------------- podium
  const POD = 4.4, PH = 5.2;
  {
    const { front, back } = plan(L2 + 8, D2, A2, POD);
    // widen the podium past the tower ends
    const slate = new GeoBuilder(), frontL = front, pb = back;
    // the podium plan uses the tower's S, stretched over the longer span
    wallStrip(slate, frontL, 0, PH, false, 0.0001); topStrip(slate, frontL, pb, PH);
    endCap(slate, frontL[0], pb[0], 0, PH, true); endCap(slate, frontL[N_SEG], pb[N_SEG], 0, PH, false);
    mesh(slate.build(), M.slate);
    // blue mosaic band and the planter hedge along the top
    const band = new GeoBuilder();
    wallStrip(band, frontL.map(([s, z]) => [s, z + 0.03]), 3.6, 4.5, false, 0.0001);
    mesh(band.build(), M.mosaic, site, false);
    const hf = frontL.map(([s, z]) => [s, z - 0.1]), hb = frontL.map(([s, z]) => [s, z - 1.4]);
    const hed = new GeoBuilder();
    wallStrip(hed, hf, PH, PH + 1.0, false, 0.0001); wallStrip(hed, hb, PH, PH + 1.0, true, 0.0001); topStrip(hed, hf, hb, PH + 1.0);
    endCap(hed, hf[0], hb[0], PH, PH + 1.0, true); endCap(hed, hf[N_SEG], hb[N_SEG], PH, PH + 1.0, false);
    mesh(hed.build(), M.hedge, site, false);
    // collision: the wall either side of the lobby
    for (const sx of [-1, 1]) rect(sx * 14.5, 10.5, 17, 4, 0, PH);
    // the sign: white letters on the slate, left of the lobby, bent to follow the wall
    {
      const sg = new GeoBuilder(), S0 = -26, S1 = -9.5, n = 16, LP = L2 + 8;
      for (let i = 0; i <= n; i++) {
        const sx = S0 + ((S1 - S0) * i) / n, zf = A2 * Math.cos((2 * Math.PI * sx) / LP) + D2 / 2 + POD + 0.07, sl = slopeAt(LP, A2, sx), nl = Math.hypot(sl, 1);
        sg.vert(sx, 1.7, zf, i / n, 0, -sl / nl, 0, 1 / nl); sg.vert(sx, 3.7, zf, i / n, 1, -sl / nl, 0, 1 / nl);
      }
      for (let i = 0; i < n; i++) sg.quad(i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1);
      const sm = new THREE.Mesh(sg.build(), new THREE.MeshBasicMaterial({ map: signTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      sm.renderOrder = 3; site.add(sm);
    }
  }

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

  // ---------------------------------------------------------------- lobby
  {
    // white grooved piers, a cantilever slab with a glass-railed terrace, dark glazing behind
    const zw = A2 + D2 / 2 + POD;                             // podium face at the lobby
    put('glass', B(14, 4.6, 0.2), 0, 2.5, zw + 0.15);
    put('lamp', B(13.6, 0.14, 0.12), 0, 4.8, zw + 0.3);
    for (const x of [-7.4, -2.5, 2.5, 7.4]) {
      put('white', B(1.7, 9.2, 1.7), x, 4.6, zw + 2.3);
      for (let k = 1; k < 8; k++) put('slate', B(1.74, 0.05, 1.74), x, k * 1.1, zw + 2.3);
    }
    put('white', B(18, 0.8, 4.4), 0, 9.5, zw + 1.9);
    put('rail', B(18, 1.1, 0.05), 0, 10.45, zw + 4.0);
    put('white', B(15, 0.6, 0.9), 0, 0.3, zw + 5.6);
    put('hedge', B(14.5, 0.5, 0.6), 0, 0.85, zw + 5.6);
    for (const x of [-7.4, -2.5, 2.5, 7.4]) rect(x, zw + 2.3, 1.8, 1.8, 0, 10);
  }

  // ---------------------------------------------------------------- the drive in
  {
    const ZG = 19.4;                                          // the fence and gate line
    put('asphalt', new THREE.PlaneGeometry(8, 15), 0.5, 0.045, ZG - 1.5, 0, -Math.PI / 2);
    put('brick', new THREE.PlaneGeometry(44, 10.5), 0, 0.02, 13.3, 0, -Math.PI / 2);
    // round drop-off courts between the towers
    for (const sx of [-1, 1]) {
      put('brick', new THREE.CircleGeometry(4.6, 28), sx * 27.5, 0.03, 9, 0, -Math.PI / 2);
      put('hedge', new THREE.CylinderGeometry(1.8, 1.8, 0.5, 20), sx * 27.5, 0.28, 9);
    }
    // guardhouse with a dark lattice window and string lights
    const gx = -7.2, gz = 16.2;
    put('guard', B(5, 3.6, 3.6), gx, 1.8, gz);
    put('glass', B(3.8, 2.3, 0.06), gx, 1.9, gz + 1.82);
    for (let k = 1; k < 4; k++) put('iron', B(3.8, 0.05, 0.08), gx, 0.9 + k * 0.5, gz + 1.86);
    for (let k = -2; k <= 2; k++) put('iron', B(0.05, 2.3, 0.08), gx + k * 0.75, 1.9, gz + 1.86);
    put('white', B(6.4, 0.28, 4.8), gx, 3.75, gz);
    for (let i = 0; i < 7; i++) put('lamp', new THREE.SphereGeometry(0.07, 6, 4), gx - 3 + i, 3.5, gz + 2.5);
    rect(gx, gz, 6.2, 4.6, 0, 4);
    // barrier arm raised on an orange post
    put('orange', B(0.45, 1.1, 0.45), -3.6, 0.55, ZG - 1.2);
    put('stripe', B(0.14, 4.4, 0.14), -3.6, 3.2, ZG - 1.2, 0, 0, 0.2);
    // gate posts and the retracted iron gate
    for (const x of [-4.6, 4.8]) put('white', B(0.6, 2.5, 0.6), x, 1.25, ZG);
    const bt = barTexture();
    const plane = (x0, x1, h, y) => {
      const w = x1 - x0, t = bt.clone(); t.needsUpdate = true; t.repeat.set(w / 2.0, 1);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.3 }));
      m.position.set((x0 + x1) / 2, y, ZG); site.add(m);
    };
    plane(5.1, 10, 2.2, 1.2);                                   // the gate, slid aside
    for (const [x0, x1] of [[-26, -8.8], [10, 27]]) {          // the fence with its hedge behind
      plane(x0, x1, 1.6, 0.9);
      put('hedge', B(x1 - x0, 1.35, 1.1), (x0 + x1) / 2, 0.68, ZG - 1.1);
      for (let x = x0; x <= x1 + 0.1; x += 3) put('iron', B(0.16, 1.8, 0.16), x, 0.9, ZG);
      rect((x0 + x1) / 2, ZG, x1 - x0, 0.5, 0, 1.8);
    }
    // slim, sparse trees along the fence
    const tr = rng(9);
    for (const [x, z, h] of [[-19, 17.6, 8.5], [14, 17.8, 9], [21, 17.4, 8], [-12.5, 18.4, 8], [25, 17.8, 8.6]]) {
      put('bark', new THREE.CylinderGeometry(0.1, 0.17, h * 0.85, 7), x, h * 0.42, z);
      for (let i = 0; i < 4; i++) put('leaf', new THREE.IcosahedronGeometry(h * (0.15 + tr() * 0.05), 1), x + (tr() - 0.5) * 2.4, h * (0.62 + tr() * 0.32), z + (tr() - 0.5) * 2.4, 0, 0, 0, 1, 0.8, 1);
    }
  }
  for (const [k, list] of Object.entries(bake)) {
    const m = new THREE.Mesh(mergeGeometries(list, false), M[k]);
    m.castShadow = !['asphalt', 'brick', 'glass', 'rail'].includes(k); m.receiveShadow = true;
    if (k === 'rail') m.renderOrder = 2;
    site.add(m);
  }

  // ---------------------------------------------------------------- a plinth under everything, so a slope never shows daylight
  {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(124, 3, 56), M.walk);
    plinth.position.set(0, -1.53, 3); plinth.receiveShadow = true; site.add(plinth);
  }
  console.info('florence: three towers, podium, lobby and gate built');
  return site;
}

import * as THREE from 'three';
import { GeoBuilder } from './geomUtil.js';
import { ZONES, isWaterAt, MAP } from './trackData.js';
import { makeFacadeTextures } from '../render/textures.js';

// Roadside life: shop fronts on the downtown blocks, and lots along every
// other road with shops, hotels, gas stations, diners, motels and houses.
// Everything is merged into a handful of meshes (one per material).

const SIGNS = [
  // text, background, text colour
  ['HOTEL AURORA', '#14161c', '#ffd27a'], ['GRAND PALMS HOTEL', '#0d2a2a', '#7fffd9'], ['SEAVIEW HOTEL', '#0b2340', '#ffffff'], ['RIDGE INN', '#2b1a12', '#ffb36b'],
  ['CAFÉ LUNA', '#3a2418', '#ffe2b8'], ['BAKERY', '#f3e3c3', '#7a3b12'], ['PHARMACY', '#ffffff', '#11883c'], ['MARKET', '#1f5f2a', '#ffffff'],
  ['BOOKS', '#22303f', '#f4d58d'], ['PIZZA', '#b8251b', '#ffffff'], ['NOODLE BAR', '#111111', '#ff4d6d'], ['FLOWERS', '#f7d6e0', '#a0244e'],
  ['BARBER', '#1a2a6c', '#ffffff'], ['DINER', '#c4161c', '#ffffff'], ['MOTEL', '#0c3b5e', '#ff5ea8'], ['FUEL', '#d81e1e', '#ffffff'],
  ['SURF SHOP', '#0077b6', '#ffe66d'], ['ICE CREAM', '#ffd6e8', '#c2185b'], ['BURGERS', '#ffb703', '#5a1a00'], ['MART', '#ffffff', '#d81e1e'],
];
const SLOT = { hotel: [0, 1, 2], inn: [3], shop: [4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 17, 18], diner: [13], motel: [14], fuel: [15], mart: [19] };
const ROWS = 10, COLS = 2;

const PAINT = ['#e8dcc4', '#d9b99b', '#f2efe8', '#c7d3d8', '#e6c7a8', '#b9c8b0', '#f0d9a8', '#d6a48a', '#c9b6d6', '#9fb7c9'];
const AWN = ['#c0392b', '#1e6f5c', '#2d5d9f', '#e2a62a', '#6c3483', '#d35400', '#117a65'];
const ROOF = ['#6e3b2e', '#4a4f57', '#7b4a2b', '#3d4b5c', '#8a5a44'];

function signAtlas() {
  const W = 1024, H = 1024, sh = 96, sw = W / COLS;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  SIGNS.forEach(([txt, bg, fg], k) => {
    const x = (k % COLS) * sw, y = Math.floor(k / COLS) * sh;
    ctx.fillStyle = bg; ctx.fillRect(x + 2, y + 2, sw - 4, sh - 4);
    ctx.strokeStyle = fg; ctx.lineWidth = 4; ctx.strokeRect(x + 9, y + 9, sw - 18, sh - 18);
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let size = 62;
    ctx.font = `800 ${size}px "Chakra Petch", "Segoe UI", Arial, sans-serif`;
    const tw = ctx.measureText(txt).width;
    if (tw > sw - 50) { size = Math.floor(size * (sw - 50) / tw); ctx.font = `800 ${size}px "Chakra Petch", "Segoe UI", Arial, sans-serif`; }
    ctx.fillText(txt, x + sw / 2, y + sh / 2 + 3);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function slotUV(k) {
  const u0 = (k % COLS) / COLS, u1 = u0 + 1 / COLS;
  const r = Math.floor(k / COLS);
  const v1 = 1 - (r * 96 + 6) / 1024, v0 = 1 - ((r + 1) * 96 - 6) / 1024;
  return [u0 + 0.004, u1 - 0.004, v0, v1];
}

// builder that also records a colour per vertex
class CB extends GeoBuilder {
  constructor() { super(); this.col = []; }
  cbox(cx, cy, cz, w, h, d, yaw, color) {
    const n0 = this.count;
    this.box(cx, cy, cz, w, h, d, yaw);
    const c = new THREE.Color(color);
    for (let k = n0; k < this.count; k++) this.col.push(c.r, c.g, c.b);
  }
  // triangular prism roof: ridge along local z (length L), span along local x (width W)
  gable(cx, y0, cz, W, L, rise, yaw, color) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (x, y, z) => [cx + x * c + z * s, y0 + y, cz - x * s + z * c];
    const hw = W / 2 + 0.4, hl = L / 2 + 0.4;
    const col = new THREE.Color(color);
    const push = (pts, n) => {
      const b = this.count;
      const nn = [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
      for (const p of pts) { const q = P(...p); this.vert(q[0], q[1], q[2], 0, 0, nn[0], nn[1], nn[2]); this.col.push(col.r, col.g, col.b); }
      if (pts.length === 4) this.quad(b, b + 1, b + 2, b + 3); else this.tri(b, b + 1, b + 2);
    };
    const sl = Math.hypot(hw, rise);
    push([[hw, 0, hl], [hw, 0, -hl], [0, rise, -hl], [0, rise, hl]], [rise / sl, hw / sl, 0]);
    push([[-hw, 0, -hl], [-hw, 0, hl], [0, rise, hl], [0, rise, -hl]], [-rise / sl, hw / sl, 0]);
    const wc = new THREE.Color(color).multiplyScalar(0.8);
    const b0 = this.count;
    for (const p of [[-hw + 0.4, 0, hl - 0.4], [hw - 0.4, 0, hl - 0.4], [0, rise - 0.3, hl - 0.4]]) { const q = P(...p); this.vert(q[0], q[1], q[2], 0, 0, s, 0, c); this.col.push(wc.r, wc.g, wc.b); }
    this.tri(b0, b0 + 1, b0 + 2);
    const b1 = this.count;
    for (const p of [[hw - 0.4, 0, -hl + 0.4], [-hw + 0.4, 0, -hl + 0.4], [0, rise - 0.3, -hl + 0.4]]) { const q = P(...p); this.vert(q[0], q[1], q[2], 0, 0, -s, 0, -c); this.col.push(wc.r, wc.g, wc.b); }
    this.tri(b1, b1 + 1, b1 + 2);
  }
}

export function buildTown(track, terrain, group, mats, r, obstacles, frontRow) {
  const N = track.N;
  const wall = new CB(), trim = new CB(), roof = new CB();
  const glass = new GeoBuilder(), signs = new GeoBuilder(), lit = new GeoBuilder();
  const hotelFacades = [
    { wall: '#efe6d6', wallNoise: ['#e4dac8', '#f7efe2'], glassA: '#2a3b4a', glassB: '#7d9db5', cols: 6, rows: 12, mx: 0.14, my: 0.2, tile: [18, 36], bands: '#d8cdb8' },
    { wall: '#2f4858', wallNoise: ['#294150', '#365262'], glassA: '#1a2833', glassB: '#88b8d8', cols: 7, rows: 14, mx: 0.07, my: 0.12, tile: [21, 42], bands: '#e9e3d4' },
  ];
  const hotelB = hotelFacades.map(() => new GeoBuilder());

  // local frame for a lot: a = along road, o = outward from the road, y = up
  const frame = (ox, oz, ax, az, outx, outz, y0) => ({
    P: (a, y, o) => [ox + ax * a + outx * o, y0 + y, oz + az * a + outz * o],
    yaw: Math.atan2(ax, az), ax, az, outx, outz, y0,
  });
  // axis-aligned (in lot frame) box: wa along road, wo outward
  const boxF = (b, F, a, y, o, wa, h, wo, color) => {
    const [x, yy, z] = F.P(a, y, o);
    if (color) b.cbox(x, yy, z, wo, h, wa, F.yaw, color); else b.box(x, yy, z, wo, h, wa, F.yaw);
  };
  const solid = (F, a, o, wa, wo, h) => { const [x, , z] = F.P(a, 0, o); obstacles.push({ x, z, w: wo, d: wa, yaw: F.yaw, h: F.y0 + h }); };
  // sign quad facing direction (nx,nz); text reads correctly for a viewer looking against the normal
  const signQ = (b, cx, cy, cz, nx, nz, w, h, slot) => {
    const rx = nz, rz = -nx; // viewer's right when looking along -n
    const [u0, u1, v0, v1] = slotUV(slot);
    const base = b.count;
    const hw = w / 2, hh = h / 2;
    b.vert(cx - rx * hw, cy - hh, cz - rz * hw, u0, v0, nx, 0, nz);
    b.vert(cx + rx * hw, cy - hh, cz + rz * hw, u1, v0, nx, 0, nz);
    b.vert(cx + rx * hw, cy + hh, cz + rz * hw, u1, v1, nx, 0, nz);
    b.vert(cx - rx * hw, cy + hh, cz - rz * hw, u0, v1, nx, 0, nz);
    b.quad(base, base + 1, base + 2, base + 3);
  };
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  // sign on the road-facing wall
  const wallSign = (F, a, y, o, w, h, slot) => { const [x, yy, z] = F.P(a, y, o - 0.08); signQ(signs, x, yy, z, -F.outx, -F.outz, w, h, slot); };
  // pole sign by the road, readable from both directions of travel
  const poleSign = (F, a, o, height, slot) => {
    boxF(trim, F, a, height / 2, o, 0.35, height, 0.35, '#5a5f66');
    boxF(trim, F, a, height + 1.1, o, 0.4, 2.6, 5.4, '#2b2f36');
    const [x, y, z] = F.P(a, height + 1.1, o);
    signQ(signs, x + F.ax * 0.22, y, z + F.az * 0.22, F.ax, F.az, 5, 2.2, slot);
    signQ(signs, x - F.ax * 0.22, y, z - F.az * 0.22, -F.ax, -F.az, 5, 2.2, slot);
    const [px, , pz] = F.P(a, 0, o); obstacles.push({ x: px, z: pz, r: 0.35 });
  };

  // ---------------- building kits ----------------
  const storefront = (F, a, wa, h, slot, awnColor) => {
    // shop window + door + awning + sign on an existing or new wall at o = 0
    boxF(glass, F, a, 1.55, -0.05, wa * 0.82, 2.7, 0.12);
    boxF(trim, F, a + wa * 0.28, 1.25, -0.1, 1.3, 2.5, 0.1, '#2a2622');
    boxF(trim, F, a, 2.95, -0.11, wa * 0.86, 0.18, 0.14, '#3a3530');
    // striped awning: alternate colour bands
    const n = Math.max(3, Math.round(wa * 0.9));
    for (let k = 0; k < n; k++) {
      const aa = a - wa * 0.43 + (k + 0.5) * (wa * 0.86 / n);
      boxF(trim, F, aa, 3.35, -0.85, wa * 0.86 / n, 0.12, 1.7, k % 2 ? '#f4f1ea' : awnColor);
    }
    if (h > 4.6) wallSign(F, a, Math.min(h - 0.7, 4.35), 0, Math.min(wa * 0.72, 7), 1.05, slot);
  };

  const shop = (F, a, o, wa, wo, h) => {
    const paint = pick(PAINT);
    boxF(wall, F, a, h / 2, o + wo / 2, wa, h, wo, paint);
    boxF(trim, F, a, h + 0.3, o + wo / 2, wa + 0.3, 0.6, wo + 0.3, '#5d5a55');
    const F2 = { ...F, P: (aa, y, oo) => F.P(aa, y, oo + o) };
    storefront(F2, a, wa, h, pick(SLOT.shop), pick(AWN));
    solid(F, a, o + wo / 2, wa, wo, h);
  };

  const hotel = (F, a, o, wa, wo, h, slot) => {
    const k = Math.floor(r() * hotelB.length);
    const [x, y, z] = F.P(a, h / 2, o + wo / 2);
    hotelB[k].box(x, y, z, wo, h, wa, F.yaw, hotelFacades[k].tile);
    // podium / lobby
    boxF(wall, F, a, 2.6, o + 1.2, wa + 1, 5.2, 2.6, '#d8d2c6');
    boxF(glass, F, a, 2.1, o - 0.12, wa * 0.7, 3.6, 0.12);
    // entrance canopy on two posts
    boxF(trim, F, a, 4.4, o - 2.6, 9, 0.35, 5.2, '#2b2f36');
    boxF(lit, F, a, 4.18, o - 2.6, 8.2, 0.06, 4.4);
    for (const s of [-1, 1]) { boxF(trim, F, a + s * 4.2, 2.2, o - 4.9, 0.3, 4.4, 0.3, '#9aa0a6'); const [px, , pz] = F.P(a + s * 4.2, 0, o - 4.9); obstacles.push({ x: px, z: pz, r: 0.3 }); }
    // rooftop sign frame + sign (facing the road and the other way)
    boxF(trim, F, a, h + 0.6, o + wo / 2, wa * 0.8, 1.2, 0.6, '#3a3f46');
    const sw = Math.min(wa * 0.85, 22), shh = sw / 5;
    const [sx, sy, sz] = F.P(a, h + 1.2 + shh / 2, o + wo / 2);
    boxF(trim, F, a, h + 1.2 + shh / 2, o + wo / 2, sw + 0.4, shh + 0.4, 0.4, '#1d2026');
    signQ(signs, sx - F.outx * 0.25, sy, sz - F.outz * 0.25, -F.outx, -F.outz, sw, shh, slot);
    signQ(signs, sx + F.outx * 0.25, sy, sz + F.outz * 0.25, F.outx, F.outz, sw, shh, slot);
    solid(F, a, o + wo / 2, wa, wo, h);
  };

  const gasStation = (F, a, o) => {
    // canopy
    boxF(trim, F, a, 5.4, o + 6, 18, 0.9, 11, '#f2f2f2');
    boxF(trim, F, a, 5.4, o + 0.48, 18.1, 0.5, 0.1, '#d81e1e');
    boxF(lit, F, a, 4.93, o + 6, 16, 0.05, 9);
    for (const sa of [-6, 6]) for (const so of [3, 9]) {
      boxF(trim, F, a + sa, 2.5, o + so, 0.45, 5, 0.45, '#d9d9d9');
      const [px, , pz] = F.P(a + sa, 0, o + so); obstacles.push({ x: px, z: pz, r: 0.35 });
    }
    // pump islands
    for (const sa of [-3, 3]) {
      boxF(trim, F, a + sa, 0.12, o + 6, 1.4, 0.25, 5, '#9b9b9b');
      for (const so of [4.8, 7.2]) { boxF(trim, F, a + sa, 0.95, o + so, 0.7, 1.7, 0.9, '#d81e1e'); const [px, , pz] = F.P(a + sa, 0, o + so); obstacles.push({ x: px, z: pz, r: 0.6 }); }
    }
    // convenience store behind
    const wa = 14, wo = 9, h = 4.8;
    boxF(wall, F, a, h / 2, o + 15 + wo / 2, wa, h, wo, '#f4f1ea');
    boxF(trim, F, a, h + 0.3, o + 15 + wo / 2, wa + 0.3, 0.6, wo + 0.3, '#d81e1e');
    const F2 = { ...F, P: (aa, y, oo) => F.P(aa, y, oo + o + 15) };
    storefront(F2, a, wa, h, SLOT.mart[0], '#d81e1e');
    solid(F, a, o + 15 + wo / 2, wa, wo, h);
    poleSign(F, a + 11, o - 2, 6.5, SLOT.fuel[0]);
  };

  const diner = (F, a, o) => {
    const wa = 18, wo = 10, h = 4.6;
    boxF(wall, F, a, h / 2, o + wo / 2, wa, h, wo, '#dfe4e8');
    boxF(trim, F, a, 0.6, o - 0.05, wa + 0.2, 0.25, 0.14, '#c4161c');
    boxF(trim, F, a, 3.9, o - 0.08, wa + 0.2, 0.3, 0.16, '#c4161c');
    boxF(glass, F, a, 2.25, o - 0.06, wa * 0.9, 2.3, 0.12);
    boxF(trim, F, a, h + 0.25, o + wo / 2, wa + 0.4, 0.5, wo + 0.4, '#b8bec4');
    wallSign(F, a, h + 1.3, 0.3 + o, 8, 1.5, SLOT.diner[0]);
    boxF(trim, F, a, h + 1.3, o + 0.45, 8.3, 1.8, 0.2, '#2b2f36');
    solid(F, a, o + wo / 2, wa, wo, h);
    poleSign(F, a - 12, o - 2, 7, SLOT.diner[0]);
  };

  const motel = (F, a, o) => {
    const wa = 32, wo = 9, h = 6.6, paint = pick(['#f0d9a8', '#cfe3e3', '#f2d0c4']);
    boxF(wall, F, a, h / 2, o + 2 + wo / 2, wa, h, wo, paint);
    boxF(trim, F, a, 3.35, o + 0.9, wa + 0.4, 0.25, 2.4, '#7b6a58'); // upper walkway
    boxF(trim, F, a, 4.3, o - 0.25, wa + 0.4, 0.9, 0.08, '#c9c2b5'); // railing
    boxF(trim, F, a, h + 0.2, o + 1 + wo / 2, wa + 1, 0.4, wo + 3, '#7b4a2b');
    for (let k = 0; k < 8; k++) {
      const aa = a - wa / 2 + 2 + k * (wa - 4) / 7;
      for (const fy of [1.1, 4.4]) {
        boxF(trim, F, aa - 0.9, fy, o + 1.95, 1, 2.1, 0.1, '#5b3a29');
        boxF(glass, F, aa + 0.7, fy + 0.3, o + 1.95, 1.5, 1.1, 0.1);
      }
    }
    for (let k = 0; k < 5; k++) boxF(trim, F, a - wa / 2 + k * wa / 4, 1.7, o - 0.2, 0.2, 3.4, 0.2, '#7b6a58');
    solid(F, a, o + 2 + wo / 2, wa, wo, h);
    poleSign(F, a + wa / 2 + 3, o - 2, 7.5, SLOT.motel[0]);
  };

  const house = (F, a, o) => {
    const wa = 8 + r() * 4, wo = 7 + r() * 3, h = r() < 0.5 ? 3.2 : 5.8;
    const paint = pick(PAINT), roofC = pick(ROOF);
    boxF(wall, F, a, h / 2, o + wo / 2, wa, h, wo, paint);
    const [x, , z] = F.P(a, 0, o + wo / 2);
    roof.gable(x, F.y0 + h, z, wo, wa, 2.2 + r() * 1.2, F.yaw, roofC);
    boxF(trim, F, a + wa * 0.2, 1.1, o - 0.06, 1.1, 2.2, 0.1, '#4a3426');
    for (const s of [-1, 1]) if (s < 0 || wa > 9) boxF(glass, F, a - wa * 0.22 * (s < 0 ? 1 : -1.4) , 1.6, o - 0.06, 1.4, 1.1, 0.1);
    if (h > 4) for (const s of [-1, 1]) boxF(glass, F, a + s * wa * 0.25, 4.3, o - 0.06, 1.3, 1.0, 0.1);
    boxF(trim, F, a + wa * 0.2, 0.1, o - 1, 2.2, 0.2, 2, '#9b9488'); // path
    solid(F, a, o + wo / 2, wa, wo, h);
  };

  // ---------------- downtown: storefronts on the first row of blocks ----------------
  for (const b of frontRow) {
    // building local x = lateral; the face toward the road is at local x = side * w/2
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    const lx = c * b.side, lz = -s * b.side; // toward the road
    const ox = b.x + lx * b.w / 2, oz = b.z + lz * b.w / 2;
    const ax = Math.sin(b.yaw), az = Math.cos(b.yaw);
    const F = frame(ox, oz, ax, az, -lx, -lz, b.base + 1);
    const units = Math.max(1, Math.floor(b.d / 9));
    const uw = b.d / units;
    for (let k = 0; k < units; k++) {
      const a = -b.d / 2 + uw * (k + 0.5);
      if (r() < 0.12) continue;
      storefront(F, a, uw - 1.2, 5, k === 0 && r() < 0.25 ? SLOT.hotel[Math.floor(r() * 3)] : pick(SLOT.shop), pick(AWN));
    }
  }

  // ---------------- roadside lots everywhere else ----------------
  const placed = [];
  const clearOf = (x, z, rad) => {
    for (const p of placed) if (Math.hypot(p[0] - x, p[1] - z) < p[2] + rad) return false;
    for (const ob of obstacles) {
      if (ob.r) continue;
      if (Math.abs(ob.x - x) > 80 || Math.abs(ob.z - z) > 80) continue;
      if (Math.hypot(ob.x - x, ob.z - z) < Math.hypot(ob.w, ob.d) / 2 + rad) return false;
    }
    return true;
  };
  const lotFits = (F, wa, wo) => {
    let lo = 1e9, hi = -1e9;
    for (let ia = -1; ia <= 1; ia += 0.5) for (let io = 0; io <= 1; io += 0.25) {
      const [x, , z] = F.P(ia * wa / 2, 0, -2 + io * (wo + 4));
      if (isWaterAt(x, z)) return null;
      if (MAP.inPark && MAP.inPark(x, z, 4)) return null;
      if (track.net && track.net.edgeDist(x, z) < 7.5) return null;
      const near = track.nearestIndex(x, z, 3);
      if (near.index >= 0) {
        if (near.dist < track.width[near.index] * 0.5 + 7.5) return null;
        const zn = track.zone[near.index];
        if (zn === ZONES.tunnel.id || zn === ZONES.bridge.id) return null;
      }
      const hgt = terrain.heightAt(x, z);
      lo = Math.min(lo, hgt); hi = Math.max(hi, hgt);
    }
    if (hi - lo > 3.2 || lo < 0.6) return null;
    return lo;
  };

  const kinds = {
    [ZONES.highway.id]: [['gas', 2], ['diner', 2], ['motel', 2], ['shops', 3], ['hotel', 1]],
    [ZONES.coast.id]: [['hotel', 4], ['shops', 3], ['house', 3], ['diner', 1]],
    [ZONES.mountain.id]: [['house', 5], ['inn', 2], ['shops', 1], ['gas', 1]],
    [ZONES.city.id]: [['shops', 3], ['hotel', 2]],
  };
  for (const [k, list] of Object.entries(MAP.townKinds || {})) kinds[ZONES[k].id] = list;
  const sizes = { gas: [22, 26], diner: [26, 12], motel: [40, 14], shops: [30, 14], hotel: [30, 22], inn: [22, 16], house: [12, 11] };
  const weighted = (list) => { let t = 0; for (const [, w] of list) t += w; let v = r() * t; for (const [k, w] of list) { v -= w; if (v <= 0) return k; } return list[0][0]; };
  const stepM = 34;
  const stride = Math.max(1, Math.round(stepM / track.step));
  for (let i = 0; i < N; i += stride) {
    const zone = track.zone[i];
    const list = kinds[zone];
    if (!list) continue;
    if (i < 45 || i > N - 25) continue;
    if (zone === ZONES.city.id && r() < 0.5) continue;
    for (const [side, row] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      if (r() < (row ? 0.45 : zone === ZONES.mountain.id ? 0.4 : 0.15)) continue;
      const kind = row && (zone === ZONES.coast.id || zone === ZONES.mountain.id) ? 'house' : weighted(list);
      const [wa, wo] = sizes[kind];
      const hw = track.width[i] * 0.5;
      // city lots sit behind the existing downtown rows; second row further back
      const off = hw + (zone === ZONES.city.id ? 125 + row * 40 : 10 + r() * 6 + row * (34 + r() * 12));
      const rx = track.rx[i] * side, rz = track.rz[i] * side;
      const ox = track.px[i] + rx * off, oz = track.pz[i] + rz * off;
      const ax = track.tx[i], az = track.tz[i];
      const cx = ox + rx * wo / 2, cz = oz + rz * wo / 2;
      const rad = Math.hypot(wa, wo) / 2;
      if (!clearOf(cx, cz, rad)) continue;
      const F0 = frame(ox, oz, ax, az, rx, rz, 0);
      const base = lotFits(F0, wa, wo);
      if (base == null) continue;
      const F = frame(ox, oz, ax, az, rx, rz, base - 0.25);
      placed.push([cx, cz, rad]);
      // paved forecourt so lots don't float on grass
      boxF(trim, F, 0, 0.06, wo / 2 - 1.5, wa + 2, 0.3, wo + 3, kind === 'house' ? '#7f8a6a' : '#8d8b86');
      if (kind === 'gas') gasStation(F, 0, 0);
      else if (kind === 'diner') diner(F, 0, 1);
      else if (kind === 'motel') motel(F, 0, 1);
      else if (kind === 'house') house(F, 0, 2);
      else if (kind === 'hotel' || kind === 'inn') {
        const tall = kind === 'hotel';
        hotel(F, 0, 6, tall ? 24 : 18, tall ? 16 : 12, tall ? 22 + r() * 34 : 10 + r() * 4, tall ? pick(SLOT.hotel) : SLOT.inn[0]);
      } else {
        // strip of 2-3 shops
        const n = 2 + Math.floor(r() * 2), sw = wa / n;
        for (let k = 0; k < n; k++) shop(F, -wa / 2 + sw * (k + 0.5), 1, sw - 0.4, 10 + r() * 3, 4.8 + r() * 2.5);
      }
    }
  }

  // ---------------- meshes ----------------
  const add = (b, mat, shadow = true) => {
    if (!b.count) return;
    const m = new THREE.Mesh(b.build(false), mat);
    m.castShadow = shadow; m.receiveShadow = true;
    group.add(m);
  };
  add(wall, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
  add(trim, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1 }));
  add(roof, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }));
  const glassMat = new THREE.MeshStandardMaterial({ color: '#6d8fa8', roughness: 0.1, metalness: 0.35, emissive: '#ffcf8f', emissiveIntensity: 0.04 });
  add(glass, glassMat, false);
  const litMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff3dc', emissiveIntensity: 1.5 });
  add(lit, litMat, false);
  const atlas = signAtlas();
  const signMat = new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, emissive: '#ffffff', emissiveIntensity: 0.35, roughness: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  add(signs, signMat, false);
  hotelFacades.forEach((f, k) => {
    if (!hotelB[k].count) return;
    const tex = makeFacadeTextures(300 + k, f);
    const mat = new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.emissive, emissive: '#ffffff', emissiveIntensity: 0, roughnessMap: tex.rm, metalnessMap: tex.rm, roughness: 1, metalness: 1, envMapIntensity: 1.3 });
    (mats.facades ||= []).push(mat);
    add(hotelB[k], mat);
  });
  // night glow: shop windows, signs, canopy lights
  mats.townGlow = [[glassMat, 0.04, 1.8], [signMat, 0.35, 1.5], [litMat, 0.6, 2.4]];
  return placed;
}

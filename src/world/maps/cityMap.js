import { fbm, smoothstep, lerp } from '../../core/noise.js';
import { inFence } from '../airportData.js';

// A Metro Manila city map at true 1:1 scale, built from OpenStreetMap data.
// +x is east, +z south (north is -z). Every region shares one projection
// with its origin at 14.570 N, 121.046 E (around Guadalupe on EDSA), so the
// regions line up and a car can drive from one into the next.
const LAT0 = 14.57, LON0 = 121.046;
const KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KZ = 110574;
export const projectLL = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];
// [S, W, N, E] in degrees to [x0, z0, x1, z1] in metres
export const coreOf = ([S, W, N, E]) => { const [x0, z1] = projectLL(S, W), [x1, z0] = projectLL(N, E); return [x0, z0, x1, z1]; };

export function makeCityMap(DATA, BLD, meta) {
const pairs = (a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
const [BX0, BZ0, BX1, BZ1] = DATA.bounds;
const [LAT0, LON0] = DATA.origin;
const KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KZ = 110574;
const project = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];

const RIVERS = DATA.rivers.map((r) => ({ name: r.n, hw: r.hw, pts: pairs(r.p) }));

// ---------------------------------------------------------------- rasters
// signed distance to the nearest river bank (negative = on the water), and
// park cover, both on a grid so lookups are cheap enough for physics
const RC = meta.rc || 8, PAD = 400;
const GX0 = BX0 - PAD, GZ0 = BZ0 - PAD;
const GW = Math.ceil((BX1 - BX0 + 2 * PAD) / RC) + 1, GH = Math.ceil((BZ1 - BZ0 + 2 * PAD) / RC) + 1;
let RD = null, PK = null;
const FAR = 200;
function riverField() {
  RD = new Float32Array(GW * GH).fill(FAR);
  for (const r of RIVERS) {
    const p = r.pts, reach = r.hw + FAR;
    for (let k = 0; k < p.length - 1; k++) {
      const [ax, az] = p[k], [bx, bz] = p[k + 1];
      const dx = bx - ax, dz = bz - az, ll = dx * dx + dz * dz || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - GX0) / RC)), i1 = Math.min(GW - 1, Math.ceil((Math.max(ax, bx) + reach - GX0) / RC));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - GZ0) / RC)), j1 = Math.min(GH - 1, Math.ceil((Math.max(az, bz) + reach - GZ0) / RC));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = GX0 + i * RC, z = GZ0 + j * RC;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / ll));
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.hw;
        const q = j * GW + i;
        if (d < RD[q]) RD[q] = d;
      }
    }
  }
}
// park kinds: 1 park/garden, 2 golf course, 3 cemetery
const KIND = { park: 1, garden: 1, golf_course: 2, cemetery: 3 };
function parkField() {
  PK = new Uint8Array(GW * GH);
  for (const pk of DATA.parks) {
    const poly = pairs(pk.p), v = KIND[pk.k] || 1;
    let z0 = Infinity, z1 = -Infinity;
    for (const [, z] of poly) { z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const j0 = Math.max(0, Math.ceil((z0 - GZ0) / RC)), j1 = Math.min(GH - 1, Math.floor((z1 - GZ0) / RC));
    for (let j = j0; j <= j1; j++) {
      const z = GZ0 + j * RC, xs = [];
      for (let k = 0; k < poly.length; k++) {
        const [ax, az] = poly[k], [bx, bz] = poly[(k + 1) % poly.length];
        if ((az <= z) !== (bz <= z)) xs.push(ax + (z - az) / (bz - az) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const i0 = Math.max(0, Math.ceil((xs[q] - GX0) / RC)), i1 = Math.min(GW - 1, Math.floor((xs[q + 1] - GX0) / RC));
        for (let i = i0; i <= i1; i++) PK[j * GW + i] = v;
      }
    }
  }
}
function sample(arr, x, z, def) {
  const fx = (x - GX0) / RC, fz = (z - GZ0) / RC;
  const i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= GW - 1 || j >= GH - 1) return def;
  const u = fx - i, v = fz - j, q = j * GW + i;
  return lerp(lerp(arr[q], arr[q + 1], u), lerp(arr[q + GW], arr[q + GW + 1], u), v);
}
function riverEdge(x, z) {
  if (!RD) riverField();
  return sample(RD, x, z, FAR);
}
function parkAt(x, z) {
  if (!PK) parkField();
  const i = Math.round((x - GX0) / RC), j = Math.round((z - GZ0) / RC);
  if (i < 0 || j < 0 || i >= GW || j >= GH) return 0;
  return PK[j * GW + i];
}
const inPark = (x, z, pad = 0) => !!(parkAt(x, z) || pad && (parkAt(x + pad, z) || parkAt(x - pad, z) || parkAt(x, z + pad) || parkAt(x, z - pad)));

// ---------------------------------------------------------------- ground
const GROUND = 1.62; // streets sit at y = 2
// the sea, lakes and hills round the metro (seamless map only)
const EDGE = meta.edge || null;
function height(x, z) {
  if (EDGE && inFence(x, z)) return GROUND; // the airfield is dead flat (airport.js)
  let h = GROUND + fbm(x * 0.01, z * 0.01, 2) * 0.08;
  if (EDGE) h = EDGE.height(x, z, h);
  // river channels with short embankments
  const d = riverEdge(x, z);
  h = lerp(-4.5, h, smoothstep(-8, 5, d));
  return h;
}
const isWaterAt = EDGE ? (x, z) => !inFence(x, z) && (riverEdge(x, z) < -2 || EDGE.isSea(x, z)) : (x, z) => riverEdge(x, z) < -2;

// ---------------------------------------------------------------- districts
// High-rise districts: [x, z, radius, strength]
const CBDS = meta.cbds || [];
function towerBoost(x, z) {
  let b = 0;
  for (const [cx, cz, r, k] of CBDS) b = Math.max(b, k * (1 - smoothstep(r * 0.3, r, Math.hypot(x - cx, z - cz))));
  return b;
}
// nearest anchor names the district (city) for the HUD
const DISTRICTS = meta.districts;
function districtAt(x, z) {
  let best = '', bd = Infinity;
  for (const [n, dx, dz] of DISTRICTS) { const d = (x - dx) ** 2 + (z - dz) ** 2; if (d < bd) { bd = d; best = n; } }
  return best;
}

// Trees: dense in parks and along the golf course edges, scattered over the
// neighbourhoods, palms along the river.
function treeRule(x, z, h, d, slope, r) {
  const pk = parkAt(x, z);
  const pick = (palm) => [r() < palm ? 'palm' : 'broad', 0.75 + r() * 0.6];
  if (pk === 1) return r() < 0.32 ? pick(0.25) : null;
  if (pk === 2) return r() < (inPark(x, z, 60) ? 0.02 : 0.3) ? pick(0.2) : null;
  if (pk === 3) return r() < 0.06 ? pick(0.3) : null;
  const rd = riverEdge(x, z);
  if (rd > 0 && rd < 25) return r() < 0.1 ? pick(0.5) : null;
  return null;
}

// The invisible reference route (sessions and the attract camera use a
// loop; nothing of it is drawn): a tour along real avenues.
const POINTS = pairs(DATA.route).map(([x, z], k) => (k ? [x, 2, z, 'city'] : [x, 2, z, 'city', meta.name]));

const T = { x0: Math.floor(BX0 - 200), z0: Math.floor(BZ0 - 200) };
T.size = Math.ceil(Math.max(BX1 - BX0, BZ1 - BZ0) + 400);
T.res = 400;
if (EDGE) { T.x0 = EDGE.x0; T.z0 = EDGE.z0; T.size = EDGE.size; T.res = 560; } // ~76 m cells, as before

// one label per district for the full-screen map: the middle of its anchors
const DISTRICT_LABELS = [...new Set(DISTRICTS.map((d) => d[0]))].map((n) => {
  const a = DISTRICTS.filter((d) => d[0] === n);
  return [n, a.reduce((s, d) => s + d[1], 0) / a.length, a.reduce((s, d) => s + d[2], 0) / a.length];
});

return {
  id: meta.id,
  districtLabels: DISTRICT_LABELS,
  name: meta.name,
  blurb: meta.blurb,
  loading: meta.loading || 'Mapping the metro',
  city: true,
  data: DATA,
  bounds: DATA.bounds,
  project,
  points: POINTS,
  roadY: 2,
  terrain: T,
  height,
  cityMask: EDGE ? (x, z) => (inPark(x, z) || inFence(x, z) ? 0 : 1) * smoothstep(4, 20, riverEdge(x, z)) * smoothstep(20, 60, EDGE.shore(x, z)) * (1 - smoothstep(2.4, 6, height(x, z))) : (x, z) => (inPark(x, z) ? 0 : 1) * smoothstep(4, 20, riverEdge(x, z)),
  cityColor: '#55565a',
  waterColor: '#2c4f4c',
  isWaterAt,
  edge: EDGE,
  riverDist: (x, z) => [riverEdge(x, z), 0],
  riverEdge,
  water: { rects: [], rivers: RIVERS },
  parkAt,
  inPark,
  treeRule,
  towerBoost,
  districtAt,
  reserved: [],
  buildingHeight: (boost, r, row) => 7 + r() * 13 + row * 3 + boost * (28 + r() * 150 * boost),
  signs: [],
  tokenBase: 100,
  recordKey: 'timeattack_' + meta.id,
  modes: { freeroam: { desc: meta.desc || 'Metro Manila street for street at real scale: Makati, Mandaluyong, San Juan, Pasig and BGC. Cars and jeepneys fill the roads, with weather and a day-night cycle.' } },
  bld: BLD,
  core: meta.coreLL ? coreOf(meta.coreLL) : null,
  stream: !!meta.stream,
  coreLL: meta.coreLL,
  landmarks: meta.landmarks !== false,
  region: meta.region || null,
};
}

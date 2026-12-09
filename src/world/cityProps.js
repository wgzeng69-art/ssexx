import * as THREE from 'three';
import { sh, shared } from './shared.js';
import { MAP } from './trackData.js';
import { buildManila, LOWRISE, FACADE_TILE } from './manilaProps.js';
import { FACADES, buildVegetation } from './props.js';
import { buildOSMBuildings } from './osmBuildings.js';
import { campusAt, campusesNear } from './schoolsData.js';
import { florenceAt, florenceToWorld } from './florence.js';
import { airport, inFence, terminalAt } from './airportData.js';
import { buildSignals } from './trafficSignals.js';
import { makeFacadeTextures, makeLightPoolTexture, makeSignTexture, rng } from '../render/textures.js';

// Everything that stands along a real city's streets: buildings on every
// block frontage (towers in the business districts, low-rise elsewhere),
// street lamps on the avenues, trees in the parks and along the river, the
// landmarks, the elevated rail line and a river ferry. Buildings and lamps
// are instanced per square tile so far-off tiles cost nothing.
const TILE = 800;
const G = 2; // occupancy grid cell (m)

// Real MRT-3 stations (lat, lon)
const MRT_STATIONS = [
  ['SANTOLAN-ANNAPOLIS', 14.6078, 121.0566], ['ORTIGAS', 14.5876, 121.0567], ['SHAW BLVD', 14.5813, 121.0535],
  ['BONI', 14.5738, 121.0481], ['GUADALUPE', 14.5669, 121.0456], ['BUENDIA', 14.5543, 121.0346],
  ['AYALA', 14.5491, 121.0280], ['MAGALLANES', 14.5419, 121.0195],
];

// tile (seamless map only): { key, box: [x0, z0, x1, z1], roads, bld, near, signs }
// builds just what stands inside that box, against the streets around it.
export function buildCity(track, terrain, mats, tile = null) {
  const net = track.net;
  const group = new THREE.Group();
  group.name = 'props';
  const obstacles = [];
  const chunks = [];
  const roads = tile ? tile.roads : net.roads;
  const own = tile ? (x, z) => x >= tile.box[0] && x < tile.box[2] && z >= tile.box[1] && z < tile.box[3] : () => true;
  const nearOwn = tile ? (x, z) => x >= tile.box[0] - 30 && x < tile.box[2] + 30 && z >= tile.box[1] - 30 && z < tile.box[3] + 30 : () => true;
  const r = rng(tile ? tile.seed : 4242);
  const roadY = net.roadY;
  // is there a flyover deck over (x, z) above height y?
  const dTmp = {};
  const underDeck = (x, z, y) => { const n = net.surface(x, z, 1e4, dTmp, 0); return !!n && n.y > y + 1.5; };

  // ---------------------------------------------------------------- materials
  if (!shared.active || !mats.facades) mats.facades = [];
  const facadeMat = (f, seed, instanced, tile) => sh(`facade:${seed}:${!!instanced}`, () => {
    const tex = makeFacadeTextures(seed, f);
    const m = new THREE.MeshStandardMaterial({
      map: tex.map, emissiveMap: tex.emissive, emissive: '#ffffff', emissiveIntensity: 0,
      roughnessMap: tex.rm, metalnessMap: tex.rm, roughness: 1, metalness: 1, envMapIntensity: 1.2,
    });
    if (instanced) instancedFacade(m, tile);
    mats.facades.push(m);
    return m;
  });
  FACADES.forEach((f, k) => facadeMat(f, 100 + k, false)); // used by the landmarks
  const OFFICE = [0, 1, 3, 4].map((k) => ({ mat: facadeMat(FACADES[k], 100 + k, true, FACADE_TILE[k]), tile: FACADE_TILE[k] }));
  const LOW = LOWRISE.map((f, k) => ({ mat: facadeMat(f, 500 + k, true, f.tile), tile: f.tile }));
  const roofMat = sh('cityRoof', () => new THREE.MeshStandardMaterial({ color: '#7d7a73', roughness: 0.9 }));
  const padMat = sh('cityPad', () => new THREE.MeshStandardMaterial({ color: '#9d9a92', roughness: 0.95 }));

  // ---------------------------------------------------------------- landmarks
  const lmFrom = obstacles.length;
  const lm = MAP.landmarks === false || tile ? { animate: [] } : buildManila(track, terrain, group, mats, obstacles);
  // (a streamed tile gets the landmarks built once for the whole map)
  const lmObs = tile ? tile.lmObs || [] : obstacles.slice(lmFrom);

  // ---------------------------------------------------------------- occupancy
  const [BX0, BZ0, BX1, BZ1] = tile ? [tile.box[0] - 40, tile.box[1] - 40, tile.box[2] + 40, tile.box[3] + 40] : MAP.bounds;
  const OX0 = BX0 - 40, OZ0 = BZ0 - 40;
  const OW = Math.ceil((BX1 - BX0 + 80) / G), OH = Math.ceil((BZ1 - BZ0 + 80) / G);
  const occ = new Uint8Array(OW * OH);
  const cellOf = (x, z) => {
    const i = Math.floor((x - OX0) / G), j = Math.floor((z - OZ0) / G);
    return i < 0 || j < 0 || i >= OW || j >= OH ? -1 : j * OW + i;
  };
  const mark = (x, z, v = 1) => { const c = cellOf(x, z); if (c >= 0 && occ[c] < v) occ[c] = v; };
  // streets with their pavements (and flyovers' footprints)
  for (const rd of roads) {
    for (let i = 0; i < rd.N; i++) {
      if (tile && (rd.px[i] < OX0 - 40 || rd.pz[i] < OZ0 - 40 || rd.px[i] > BX1 + 80 || rd.pz[i] > BZ1 + 80)) continue;
      const L = rd.width[i] * 0.5 + rd.walk + 0.6;
      const j = Math.min(rd.N - 1, i + 1);
      for (const f of [0, 0.5]) {
        const x = rd.px[i] + (rd.px[j] - rd.px[i]) * f, z = rd.pz[i] + (rd.pz[j] - rd.pz[i]) * f;
        for (let l = -L; l <= L; l += 1.5) mark(x + rd.rx[i] * l, z + rd.rz[i] * l, 2);
        mark(x + rd.rx[i] * L, z + rd.rz[i] * L, 2); mark(x - rd.rx[i] * L, z - rd.rz[i] * L, 2);
      }
    }
  }
  // a rotated rectangle: test it's free / stamp it
  const rect = (x, z, w, d, yaw, fn) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let a = -w / 2; a <= w / 2 + 0.01; a += Math.min(1.5, w / 2)) {
      for (let b = -d / 2; b <= d / 2 + 0.01; b += Math.min(1.5, d / 2)) {
        if (fn(x + a * c + b * s, z - a * s + b * c) === false) return false;
      }
    }
    return true;
  };
  const free = (x, z, w, d, yaw) => rect(x, z, Math.max(1, w - 1.6), Math.max(1, d - 1.6), yaw, (px, pz) => {
    const cc = cellOf(px, pz);
    return cc >= 0 && occ[cc] === 0;
  }) && rect(x, z, w, d, yaw, (px, pz) => !net.roadNear(px, pz, 0.4, -1, false));
  for (const o of tile ? lmObs : obstacles) {
    if (tile && (o.x < BX0 - 200 || o.x > BX1 + 200 || o.z < BZ0 - 200 || o.z > BZ1 + 200)) continue;
    if (o.r) { for (let a = 0; a < 6.28; a += 0.5) mark(o.x + Math.cos(a) * o.r, o.z + Math.sin(a) * o.r); mark(o.x, o.z); }
    else rect(o.x, o.z, o.w + 4, o.d + 4, o.yaw || 0, (px, pz) => { mark(px, pz); });
  }

  // school campuses: nothing generated inside them (see schools.js)
  if (tile) {
    const cx = (BX0 + BX1) / 2, cz = (BZ0 + BZ1) / 2;
    for (const sc of campusesNear(cx, cz, Math.max(BX1 - BX0, BZ1 - BZ0) / 2 + 60)) {
      const [x0, z0, x1, z1] = sc.box;
      for (let x = Math.max(x0, BX0 - 40); x <= Math.min(x1, BX1 + 40); x += G * 0.5) for (let z = Math.max(z0, BZ0 - 40); z <= Math.min(z1, BZ1 + 40); z += G * 0.5) if (campusAt(x, z) === sc) mark(x, z);
    }
    // nor where The Florence stands (florence.js)
    {
      const cs = [[-60, -36], [60, -36], [60, 24], [-60, 24]].map(([a, b]) => florenceToWorld(a, b));
      const fx0 = Math.min(...cs.map((c) => c[0])), fx1 = Math.max(...cs.map((c) => c[0])), fz0 = Math.min(...cs.map((c) => c[1])), fz1 = Math.max(...cs.map((c) => c[1]));
      if (fx0 < BX1 + 40 && fx1 > BX0 - 40 && fz0 < BZ1 + 40 && fz1 > BZ0 - 40) {
        for (let x = Math.max(fx0, BX0 - 40); x <= Math.min(fx1, BX1 + 40); x += G * 0.5) for (let z = Math.max(fz0, BZ0 - 40); z <= Math.min(fz1, BZ1 + 40); z += G * 0.5) if (florenceAt(x, z)) mark(x, z);
      }
    }
    // nor on the airfield (airport.js)
    const ap = airport();
    if (ap && ap.box[0] < BX1 + 40 && ap.box[2] > BX0 - 40 && ap.box[1] < BZ1 + 40 && ap.box[3] > BZ0 - 40) {
      for (let x = Math.max(ap.box[0], BX0 - 40); x <= Math.min(ap.box[2], BX1 + 40); x += G * 0.5) for (let z = Math.max(ap.box[1], BZ0 - 40); z <= Math.min(ap.box[3], BZ1 + 40); z += G * 0.5) if (inFence(x, z)) mark(x, z);
    }
  }

  // ---------------------------------------------------------------- real buildings (OSM)
  // where a hand-made landmark stands, it replaces the plain footprint
  const onLandmark = (x, z) => {
    for (const o of lmObs) {
      if (o.r) { if (Math.hypot(x - o.x, z - o.z) < o.r + 4) return true; continue; }
      if (o.w < 3 && o.d < 3) continue;
      const c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0), dx = x - o.x, dz = z - o.z;
      if (Math.abs(dx * c - dz * s) < o.w / 2 + 4 && Math.abs(dx * s + dz * c) < o.d / 2 + 4) return true;
    }
    return false;
  };
  const osmCells = new Set();
  const ok = (x, z) => Math.floor(x / 40) * 100003 + Math.floor(z / 40);
  // buildings filed under the neighbouring tiles that reach over the edge
  if (tile && tile.near) for (const [x, z, w, d, yaw] of tile.near) {
    if (x < BX0 - 60 || x > BX1 + 60 || z < BZ0 - 60 || z > BZ1 + 60) continue;
    rect(x, z, w + 0.6, d + 0.6, yaw, (px, pz) => { mark(px, pz); });
    osmCells.add(ok(x, z));
  }
  const osm = !tile || tile.bld ? buildOSMBuildings({
    net, terrain, mats, obstacles, group, chunks,
    bld: tile ? tile.bld : MAP.bld, signSink: tile ? tile.signs : null,
    skip: (x, z) => onLandmark(x, z) || florenceAt(x, z) || !!campusAt(x, z) || !!terminalAt(x, z, 2), // schools and airport terminals get their own buildings (schools.js, airport.js)
    nearRoad: (x, z) => {
      const i = Math.floor((x - OX0) / G), j = Math.floor((z - OZ0) / G);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const ii = i + a, jj = j + b;
        if (ii >= 0 && jj >= 0 && ii < OW && jj < OH && occ[jj * OW + ii] === 2) return true;
      }
      return false;
    },
    stamp: (x, z, w, d, yaw) => {
      rect(x, z, w + 0.6, d + 0.6, yaw, (px, pz) => { mark(px, pz); });
      osmCells.add(ok(x, z));
    },
  }) : { animate: () => {} };
  // generated buildings only fill the gaps OSM hasn't mapped
  const osmNear = (x, z) => {
    const cx = Math.floor(x / 40), cz = Math.floor(z / 40);
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) if (osmCells.has((cx + ix) * 100003 + cz + iz)) return true;
    return false;
  };

  // ---------------------------------------------------------------- buildings
  const tiles = new Map();
  const TL = tile ? tile.box[2] - tile.box[0] : TILE; // (one bucket per streamed tile)
  const tileOf = (x, z) => {
    if (tile) { x = (tile.box[0] + tile.box[2]) / 2; z = (tile.box[1] + tile.box[3]) / 2; }
    const k = Math.floor(x / TL) + ':' + Math.floor(z / TL);
    let t = tiles.get(k);
    if (!t) tiles.set(k, (t = { cx: (Math.floor(x / TL) + 0.5) * TL, cz: (Math.floor(z / TL) + 0.5) * TL, office: OFFICE.map(() => []), low: LOW.map(() => []), roof: [], pad: [], pole: [], head: [], pool: [], tall: [] }));
    return t;
  };
  const tower = MAP.buildingHeight;
  let nB = 0;
  const place = (x, z, w, d, yaw, kind, boost) => {
    const base = terrain.heightAt(x, z) - 0.8;
    const t = tileOf(x, z);
    let h;
    if (kind === 'tower') {
      h = tower(boost, r, 1);
      const k = Math.floor(r() * OFFICE.length);
      (h > 45 ? t.tall : t.office[k]).push([x, base, z, w, h, d, yaw, k]);
      if (r() < 0.8) t.roof.push([x + (r() - 0.5) * w * 0.3, base + h, z + (r() - 0.5) * d * 0.3, w * 0.4, 2.6, d * 0.4, yaw]);
      if (h > 90) t.roof.push([x, base + h, z, 1, 14, 1, yaw]);
    } else if (kind === 'mid') {
      h = 9 + r() * 14 + boost * 25;
      const k = Math.floor(r() * (r() < 0.5 ? OFFICE.length : LOW.length));
      if (r() < 0.5) t.office[k % OFFICE.length].push([x, base, z, w, h, d, yaw]);
      else t.low[k % LOW.length].push([x, base, z, w, h, d, yaw]);
      if (r() < 0.5) t.roof.push([x + (r() - 0.5) * w * 0.4, base + h, z + (r() - 0.5) * d * 0.4, 3, 2.2, 3, yaw]);
    } else {
      h = 4.5 + r() * 4 + (r() < 0.25 ? 3 : 0);
      t.low[Math.floor(r() * LOW.length)].push([x, base, z, w, h, d, yaw]);
      if (r() < 0.35) t.roof.push([x + (r() - 0.5) * w * 0.4, base + h, z + (r() - 0.5) * d * 0.4, 1.8, 1.6, 1.8, yaw]);
    }
    obstacles.push({ x, z, w, d, yaw, h: base + h });
    rect(x, z, w + 0.6, d + 0.6, yaw, (px, pz) => { mark(px, pz); });
    nB++;
  };
  // walk both sides of every street, filling the frontage
  for (const rd of roads) {
    if (rd.elevated && !rd.approach || rd.cls === 6 || rd.length < 25) continue;
    const step = rd.step;
    for (const side of [-1, 1]) {
      let s = 3 + r() * 6;
      while (s < rd.length - 3) {
        const i = Math.min(rd.N - 1, Math.round(s / step));
        const px = rd.px[i], pz = rd.pz[i];
        if (rd.junction[i] || rd.py[i] > net.roadY + 0.3 || !nearOwn(px, pz)) { s += 5; continue; }
        const boost = MAP.towerBoost(px, pz);
        let kind = 'low', f, dpt, back;
        if (boost > 0.3 && r() < 0.3 + boost * 0.55) { kind = 'tower'; f = 22 + r() * 22; dpt = 20 + r() * 22; back = 3 + r() * 5; }
        else if (boost > 0.12 || rd.cls <= 2 && r() < 0.6) { kind = 'mid'; f = 13 + r() * 12; dpt = 12 + r() * 12; back = 1.5 + r() * 3; }
        else { f = 7 + r() * 6; dpt = 9 + r() * 7; back = 0.4 + r() * 1.2; }
        const yaw = Math.atan2(rd.tx[i], rd.tz[i]);
        const off = rd.width[i] * 0.5 + rd.walk + back;
        let ok = false;
        for (const k of [1, 0.7, 0.5]) {
          const dd = Math.max(6, dpt * k);
          const lat = (off + dd / 2) * side;
          const x = px + rd.rx[i] * lat, z = pz + rd.rz[i] * lat;
          if (!own(x, z) || MAP.isWaterAt(x, z) || MAP.inPark(x, z) || MAP.riverEdge(x, z) < dd * 0.5 + 6) break;
          if (!osmNear(x, z) && free(x, z, dd, f, yaw)) { place(x, z, dd, f, yaw, kind, boost); ok = true; break; }
        }
        s += ok ? f + 0.6 + r() * (kind === 'low' ? 1.2 : 3) : 2.5;
      }
    }
  }

  // fill the insides of the blocks (back lots, alleys we don't have)
  {
    const tmp = {};
    const FS = 15;
    const fx0 = tile ? Math.ceil(tile.box[0] / FS) * FS : BX0 + 20, fx1 = tile ? tile.box[2] : BX1 - 20;
    const fz0 = tile ? Math.ceil(tile.box[1] / FS) * FS : BZ0 + 20, fz1 = tile ? tile.box[3] : BZ1 - 20;
    for (let x = fx0; x < fx1; x += FS) {
      for (let z = fz0; z < fz1; z += FS) {
        const jx = x + (r() - 0.5) * 6, jz = z + (r() - 0.5) * 6;
        if (!own(jx, jz)) continue;
        const c0 = cellOf(jx, jz);
        if (c0 < 0 || occ[c0] || osmNear(jx, jz)) continue;
        if (MAP.inPark(jx, jz, 4) || MAP.riverEdge(jx, jz) < 14 || r() < 0.12) continue;
        const n = net.nearest(jx, jz, 1, -1, tmp, true);
        if (!n || n.edge > 75) continue;
        const rd = n.road;
        const yaw = Math.atan2(rd.tx[n.i], rd.tz[n.i]);
        const boost = MAP.towerBoost(jx, jz);
        let kind = 'low', w = 8 + r() * 6, d = 8 + r() * 6;
        if (boost > 0.35 && r() < 0.25 + boost * 0.4) { kind = 'tower'; w = 20 + r() * 16; d = 20 + r() * 16; }
        else if (boost > 0.15 && r() < 0.6) { kind = 'mid'; w = 12 + r() * 10; d = 12 + r() * 10; }
        for (const k of [1, 0.75, 0.55]) {
          const ww = Math.max(6, w * k), dd = Math.max(6, d * k);
          if (free(jx, jz, ww, dd, yaw)) { place(jx, jz, ww, dd, yaw, kind, boost); break; }
        }
      }
    }
  }

  // ---------------------------------------------------------------- street lamps
  for (const rd of roads) {
    if (rd.cls > 3 || rd.cls === 6 && !rd.elevated || rd.carpark) continue;
    const every = rd.cls <= 1 ? 42 : 55;
    let n = 0;
    for (let s = every * 0.5; s < rd.length - 8; s += every, n++) {
      const i = Math.min(rd.N - 1, Math.round(s / rd.step));
      if (rd.junction[i] || rd.junction[Math.max(0, i - 3)] || rd.junction[Math.min(rd.N - 1, i + 3)]) continue;
      const deck = rd.waterBridge || (rd.elevated && !rd.approach) || rd.py[i] > roadY + 0.3;
      const side = rd.oneway ? 1 : n % 2 ? 1 : -1;
      const off = deck ? 0.2 : Math.min(1.4, rd.walk * 0.5 + 0.3);
      const hw = rd.width[i] * 0.5 + off;
      const x = rd.px[i] + rd.rx[i] * hw * side, z = rd.pz[i] + rd.rz[i] * hw * side;
      if (!own(x, z)) continue;
      if (!deck && net.roadNear(x, z, 0.2, rd.id)) continue;
      const y = rd.py[i] + (deck ? 1.05 : 0.2);
      if (underDeck(x, z, y)) continue;
      const yaw = Math.atan2(rd.tx[i], rd.tz[i]) + (side > 0 ? Math.PI : 0);
      const t = tileOf(x, z);
      t.pole.push([x, y, z, yaw]);
      const arm = 2.4;
      const hx = x - rd.rx[i] * side * arm, hz = z - rd.rz[i] * side * arm;
      t.head.push([hx, y + 8.6, hz, yaw]);
      t.pool.push([hx, rd.py[i] + 0.06, hz]);
      if (!deck) obstacles.push({ x, z, r: 0.16, y0: y }); // the 22 cm pole
    }
  }

  // ---------------------------------------------------------------- meshes
  const box = sh('cityBox', () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const poleGeo = sh('lampPoleGeo', () => mergeLamp());
  const headGeo = sh('lampHeadGeo', () => new THREE.BoxGeometry(0.5, 0.18, 1.0));
  const poolGeo = sh('lampPoolGeo', () => new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2));
  const poleMat = sh('lampPole', () => new THREE.MeshStandardMaterial({ color: '#4b5056', roughness: 0.5, metalness: 0.7 }));
  const headMat = sh('lampHead', () => new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffcf8a', emissiveIntensity: 0.0, roughness: 0.3 }));
  mats.lampHead = headMat;
  const poolMat = sh('lightPool', () => new THREE.MeshBasicMaterial({
    map: makeLightPoolTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
  }));
  mats.lightPool = poolMat;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const inst = (geo, mat, list, fill, shadow = true) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((e, n) => { fill(e); m4.compose(p, q, sc); im.setMatrixAt(n, m4); });
    im.castShadow = shadow; im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  };
  const boxFill = ([x, y, z, w, h, d, yaw]) => { p.set(x, y, z); q.setFromAxisAngle(up, yaw); sc.set(w, h, d); };
  const ptFill = ([x, y, z, yaw]) => { p.set(x, y, z); q.setFromAxisAngle(up, yaw || 0); sc.set(1, 1, 1); };
  let nInst = 0;
  for (const t of tiles.values()) {
    const near = new THREE.Group(), far = new THREE.Group();
    for (const g of [near, far]) {
      g.userData.center = new THREE.Vector2(t.cx, t.cz);
      g.userData.half = TL / 2;
    }
    near.userData.range = 1500; // low-rise blocks and lamps
    far.userData.range = 4200; // the skyline
    const add = (g, m) => { if (m) { g.add(m); nInst++; } };
    t.office.forEach((list, k) => add(near, inst(box, OFFICE[k].mat, list, boxFill)));
    t.low.forEach((list, k) => add(near, inst(box, LOW[k].mat, list, boxFill)));
    // towers taller than ~45 m stay in view from far away
    const byMat = OFFICE.map(() => []);
    for (const e of t.tall) byMat[e[7]].push(e);
    byMat.forEach((list, k) => add(far, inst(box, OFFICE[k].mat, list, boxFill)));
    add(near, inst(box, roofMat, t.roof, boxFill));
    add(near, inst(poleGeo, poleMat, t.pole, ptFill));
    add(near, inst(headGeo, headMat, t.head, ptFill, false));
    const pools = inst(poolGeo, poolMat, t.pool, ptFill, false);
    if (pools) { pools.receiveShadow = false; pools.renderOrder = 2; add(near, pools); }
    for (const g of [near, far]) if (g.children.length) { group.add(g); chunks.push(g); }
  }
  void padMat;

  // ---------------------------------------------------------------- MRT-3
  const animate = [...lm.animate, osm.animate];
  if (!tile) {
    buildMRT(net, terrain, group, obstacles, animate, chunks);
    buildFerry(group, animate);
    buildSignals(net, group, chunks, obstacles, animate);
  }

  // ---------------------------------------------------------------- trees
  const treeSpots = (addTree) => {
    const tr = rng(tile ? tile.seed + 99 : 99);
    const T = MAP.terrain;
    const ok = (x, z) => {
      const c = cellOf(x, z);
      return c >= 0 && occ[c] === 0 && !MAP.isWaterAt(x, z);
    };
    // parks, golf courses, cemeteries, river banks
    const gx0 = tile ? Math.ceil(tile.box[0] / 12) * 12 : T.x0 + 20, gx1 = tile ? tile.box[2] : T.x0 + T.size - 20;
    const gz0 = tile ? Math.ceil(tile.box[1] / 12) * 12 : T.z0 + 20, gz1 = tile ? tile.box[3] : T.z0 + T.size - 20;
    for (let x = gx0; x < gx1; x += 12) {
      for (let z = gz0; z < gz1; z += 12) {
        const jx = x + (tr() - 0.5) * 12, jz = z + (tr() - 0.5) * 12;
        if (!own(jx, jz)) continue;
        if (!MAP.parkAt(jx, jz) && MAP.riverEdge(jx, jz) > 25) continue;
        if (!ok(jx, jz)) continue;
        const h = terrain.heightAt(jx, jz);
        const t = MAP.treeRule(jx, jz, h, 99, 0, tr);
        if (t) addTree(t[0], jx, h, jz, t[1], tr() * 6);
      }
    }
    // street trees on the avenues and in the leafy villages
    for (const rd of roads) {
      if (rd.elevated || rd.cls === 6 || rd.cls === 0) continue;
      const every = rd.cls <= 2 ? 22 : 34;
      for (let s = 8; s < rd.length - 8; s += every * (0.8 + tr() * 0.4)) {
        const i = Math.min(rd.N - 1, Math.round(s / rd.step));
        if (rd.junction[i]) continue;
        const side = tr() < 0.5 ? -1 : 1;
        if (rd.cls >= 4 && tr() < 0.75) continue;
        const lat = (rd.width[i] * 0.5 + (rd.walk ? rd.walk * 0.7 : 3)) * side;
        const x = rd.px[i] + rd.rx[i] * lat, z = rd.pz[i] + rd.rz[i] * lat;
        if (!own(x, z) || net.roadNear(x, z, 0.5, rd.id)) continue;
        const c = cellOf(x, z);
        if (c < 0 || occ[c] === 1) continue; // inside a building
        if (underDeck(x, z, rd.py[i])) continue;
        addTree(tr() < 0.35 ? 'palm' : 'broad', x, rd.py[i] + 0.2, z, 0.7 + tr() * 0.45, tr() * 6);
      }
    }
  };
  buildVegetation(track, terrain, group, chunks, r, [], obstacles, treeSpots);

  if (!tile) console.info(`city: ${net.roads.length} streets, ${nB} buildings, ${nInst} instanced meshes, ${obstacles.length} obstacles`);
  return { group, chunks, lamps: [], turbines: [], obstacles, lots: [], animate };
}

// Seamless map: the pieces that span many tiles, built once for the whole map
export function buildCityShared(track, terrain, mats) {
  const net = track.net, group = new THREE.Group(), chunks = [], obstacles = [], animate = [];
  group.name = 'cityShared';
  // the landmarks (their facades are the city's own)
  let lmObs = [];
  if (MAP.landmarks !== false) {
    if (!mats.facades) mats.facades = [];
    FACADES.forEach((f, k) => sh(`facade:${100 + k}:false`, () => {
      const tex = makeFacadeTextures(100 + k, f);
      const m = new THREE.MeshStandardMaterial({
        map: tex.map, emissiveMap: tex.emissive, emissive: '#ffffff', emissiveIntensity: 0,
        roughnessMap: tex.rm, metalnessMap: tex.rm, roughness: 1, metalness: 1, envMapIntensity: 1.2,
      });
      mats.facades.push(m);
      return m;
    }));
    const lm = buildManila(track, terrain, group, mats, obstacles);
    animate.push(...lm.animate);
    lmObs = obstacles.slice();
  }
  buildMRT(net, terrain, group, obstacles, animate, chunks);
  buildFerry(group, animate);
  buildSignals(net, group, chunks, obstacles, animate);
  return { group, chunks, obstacles, animate, lmObs };
}

// Facade texture on instanced unit boxes: scale the UVs by each instance's
// size so windows keep their real size on every building.
function instancedFacade(m, tile) {
  const uTile = { value: new THREE.Vector2(tile[0], tile[1]) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTile = uTile;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uTile;\nvarying vec4 vRoof;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
  vRoof = vec4(0.0);
  #ifdef USE_INSTANCING
  {
    vec3 isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vec2 fu = uv * vec2(abs(normal.x) > 0.5 ? isc.z : isc.x, isc.y) / uTile;
    if (abs(normal.y) > 0.5) fu = vec2(0.01);
    vMapUv = fu; vEmissiveMapUv = fu; vRoughnessMapUv = fu; vMetalnessMapUv = fu;
    // flat roofs: world position and distance to the roof edge, for stained concrete instead of wall paint
    if (normal.y > 0.5) vRoof = vec4((modelMatrix * instanceMatrix * vec4(position, 1.0)).xz, min(min(uv.x, 1.0 - uv.x) * isc.x, min(uv.y, 1.0 - uv.y) * isc.z), 1.0);
  }
  #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vRoof;
float rHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rHash(i), rHash(i + vec2(1, 0)), f.x), mix(rHash(i + vec2(0, 1)), rHash(i + vec2(1, 1)), f.x), f.y);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  if (vRoof.w > 0.5) {
    vec2 q = vRoof.xy;
    vec3 r = vec3(0.085, 0.083, 0.079) * (0.72 + 0.4 * rNoise(q * 0.12)) * (0.9 + 0.12 * rNoise(q * 1.1));
    r = mix(r, r * vec3(0.8, 0.86, 0.78), smoothstep(0.6, 0.85, rNoise(q * 0.05 + 3.0)));
    diffuseColor.rgb = vRoof.z < 0.3 ? vec3(0.15, 0.147, 0.14) : r * (0.62 + 0.38 * smoothstep(0.3, 1.4, vRoof.z));
  }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  if (vRoof.w > 0.5) roughnessFactor = 0.95;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  if (vRoof.w > 0.5) metalnessFactor = 0.0;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  if (vRoof.w > 0.5) totalEmissiveRadiance = vec3(0.0);');
  };
  m.customProgramCacheKey = () => 'facadeInst';
}

function mergeLamp() {
  const pole = new THREE.BoxGeometry(0.22, 9, 0.22).translate(0, 4.5, 0);
  // arm reaching over the road along local -x
  const arm = new THREE.BoxGeometry(2.6, 0.14, 0.14).translate(-1.3, 8.9, 0);
  const g = new THREE.BufferGeometry();
  const parts = [pole, arm].map((x) => x.toNonIndexed());
  for (const a of ['position', 'normal', 'uv']) {
    const arrs = parts.map((x) => x.attributes[a].array);
    const out = new Float32Array(arrs.reduce((n, x) => n + x.length, 0));
    let o = 0;
    for (const x of arrs) { out.set(x, o); o += x.length; }
    g.setAttribute(a, new THREE.BufferAttribute(out, a === 'uv' ? 2 : 3));
  }
  return g;
}

// The MRT-3 guideway on its real alignment along EDSA: up on the viaduct,
// at street level between walls, or out of sight underground; with the
// stations and two trains shuttling end to end.
function buildMRT(net, terrain, group, obstacles, animate, chunks) {
  const raw = MAP.data.mrt;
  if (!raw || raw.length < 6) return;
  const roadY = net.roadY;
  const DECK = 10.5; // rail level above the street on the viaduct
  // resample every 4 m with a target level
  const xs = [], zs = [], lv = [];
  for (let k = 0; k + 3 < raw.length; k += 3) {
    const ax = raw[k], az = raw[k + 1], bx = raw[k + 3], bz = raw[k + 4];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
    for (let q = 0; q < n; q++) { xs.push(ax + (bx - ax) * q / n); zs.push(az + (bz - az) * q / n); lv.push(raw[k + 2]); }
  }
  const N = xs.length;
  if (N < 4) return;
  // rail height, smoothed into ramps (~150 m)
  const tgt = lv.map((l) => roadY + (l > 0 ? DECK : l < 0 ? -9 : 0.4));
  const ys = new Float32Array(N);
  const W = 18;
  for (let i = 0; i < N; i++) {
    let s = 0, c = 0;
    for (let k = -W; k <= W; k++) { const j = Math.max(0, Math.min(N - 1, i + k)); s += tgt[j]; c++; }
    ys[i] = s / c;
  }
  const yaw = (i) => { const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1); return Math.atan2(xs[b] - xs[a], zs[b] - zs[a]); };
  const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
  const concrete = M('#d5d8da'), blue = M('#1f5fa8', { roughness: 0.5 }), glass = M('#5d7d93', { roughness: 0.12, metalness: 0.6 });
  const train = M('#eef1f4', { roughness: 0.35, metalness: 0.2 }), trainWin = M('#1d2730', { roughness: 0.1, metalness: 0.5 });
  const parts = { concrete: [], blue: [], glass: [] };
  const put = (k, x, y, z, w, h, d, a) => parts[k].push([x, y, z, w, h, d, a]);
  for (let i = 0; i < N - 1; i += 2) {
    const j = Math.min(N - 1, i + 2);
    const x = (xs[i] + xs[j]) / 2, z = (zs[i] + zs[j]) / 2, y = (ys[i] + ys[j]) / 2;
    if (y < roadY - 1.5) continue; // underground
    const a = Math.atan2(xs[j] - xs[i], zs[j] - zs[i]);
    const len = Math.hypot(xs[j] - xs[i], zs[j] - zs[i]) + 0.3;
    const c = Math.cos(a), s = Math.sin(a);
    if (y > roadY + 3) {
      put('concrete', x, y - 1.5, z, 9, 1.5, len, a);
    } else {
      // street level: track bed between walls the cars can't cross
      put('concrete', x, Math.min(y, roadY) - 0.3, z, 9, 0.4, len, a);
    }
    for (const sd of [-1, 1]) {
      const wx = x + c * 4.3 * sd, wz = z - s * 4.3 * sd;
      put('concrete', wx, y, wz, 0.35, 1.2, len, a);
      if (y < roadY + 3 && !net.roadNear(wx, wz, 0.3)) obstacles.push({ x: wx, z: wz, w: 0.6, d: len, yaw: a, h: y + 1.2 });
    }
  }
  // columns under the viaduct, kept off the carriageways
  for (let i = 0; i < N; i += 8) {
    if (ys[i] < roadY + 5) continue;
    const x = xs[i], z = zs[i];
    if (net.roadNear(x, z, 1.0)) continue;
    const bot = roadY - 1;
    put('concrete', x, bot, z, 2.2, ys[i] - 1.5 - bot, 1.6, yaw(i));
    obstacles.push({ x, z, r: 1.2, top: ys[i] - 2 });
  }
  // stations on the viaduct / at street level
  const stops = [];
  for (const [name, lat, lon] of MRT_STATIONS) {
    const [sx, sz] = MAP.project(lat, lon);
    let bi = -1, bd = 1e9;
    for (let i = 0; i < N; i++) { const d = (xs[i] - sx) ** 2 + (zs[i] - sz) ** 2; if (d < bd) { bd = d; bi = i; } }
    if (bi < 0 || bd > 200 * 200) continue;
    stops.push(bi);
    if (ys[bi] < roadY - 1.5) continue;
    for (let i = Math.max(0, bi - 30); i < Math.min(N - 1, bi + 30); i += 3) {
      const j = Math.min(N - 1, i + 3);
      const x = (xs[i] + xs[j]) / 2, z = (zs[i] + zs[j]) / 2, y = (ys[i] + ys[j]) / 2;
      const a = Math.atan2(xs[j] - xs[i], zs[j] - zs[i]), len = Math.hypot(xs[j] - xs[i], zs[j] - zs[i]) + 0.3;
      const c = Math.cos(a), s = Math.sin(a);
      put('concrete', x, y + 1.2, z, 20, 0.6, len, a);
      for (const sd of [-1, 1]) put('glass', x + c * 9.6 * sd, y + 1.8, z - s * 9.6 * sd, 0.3, 3.2, len, a);
      put('blue', x, y + 5.3, z, 22, 0.8, len, a);
    }
    const a = yaw(bi), c = Math.cos(a), s = Math.sin(a);
    for (const sd of [-1, 1]) {
      const tex = makeSignTexture([name], '#1f5fa8', '#ffffff');
      const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.3, roughness: 0.5 });
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), m);
      pl.position.set(xs[bi] + c * 10.2 * sd, ys[bi] + 7.3, zs[bi] - s * 10.2 * sd);
      pl.rotation.y = a + Math.PI / 2 * sd;
      group.add(pl);
    }
  }
  const box = new THREE.BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const mats = { concrete, blue, glass };
  // per tile so they cull with the city
  const tiles = new Map();
  for (const [k, list] of Object.entries(parts)) for (const e of list) {
    const key = Math.floor(e[0] / TILE) + ':' + Math.floor(e[2] / TILE);
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { cx: (Math.floor(e[0] / TILE) + 0.5) * TILE, cz: (Math.floor(e[2] / TILE) + 0.5) * TILE, concrete: [], blue: [], glass: [] }));
    t[k].push(e);
  }
  for (const t of tiles.values()) {
    const g = new THREE.Group();
    g.userData.center = new THREE.Vector2(t.cx, t.cz);
    g.userData.half = TILE / 2;
    g.userData.range = 3000;
    for (const k of ['concrete', 'blue', 'glass']) {
      if (!t[k].length) continue;
      const im = new THREE.InstancedMesh(box, mats[k], t[k].length);
      t[k].forEach(([x, y, z, w, h, d, a], n) => { p.set(x, y, z); q.setFromAxisAngle(up, a); sc.set(w, h, d); m4.compose(p, q, sc); im.setMatrixAt(n, m4); });
      im.castShadow = true; im.receiveShadow = true;
      im.computeBoundingSphere();
      g.add(im);
    }
    group.add(g);
    chunks.push(g);
  }
  // trains
  const carGeo = new THREE.BoxGeometry(2.9, 3.2, 12.6);
  const winGeo = new THREE.BoxGeometry(2.96, 1.1, 11.4);
  const stripeGeo = new THREE.BoxGeometry(2.95, 0.35, 12.65);
  const makeTrain = () => {
    const cars = [];
    for (let k = 0; k < 3; k++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(carGeo, train); body.position.y = 1.9; body.castShadow = true;
      const win = new THREE.Mesh(winGeo, trainWin); win.position.y = 2.5;
      const st = new THREE.Mesh(stripeGeo, blue); st.position.y = 1.2;
      g.add(body, win, st);
      group.add(g);
      cars.push(g);
    }
    return cars;
  };
  stops.sort((a, b) => a - b);
  const at = (f, lat) => {
    const a = Math.max(0, Math.min(N - 2, Math.floor(f))), t = Math.max(0, Math.min(1, f - a)), b = a + 1;
    const yw = Math.atan2(xs[b] - xs[a], zs[b] - zs[a]);
    return [xs[a] + (xs[b] - xs[a]) * t + Math.cos(yw) * lat, ys[a] + (ys[b] - ys[a]) * t, zs[a] + (zs[b] - zs[a]) * t - Math.sin(yw) * lat, yw];
  };
  for (const [phase, dir0] of [[0.2, 1], [0.7, -1]]) {
    const cars = makeTrain();
    let f = N * phase, dir = dir0, wait = 0;
    animate.push((dt) => {
      if (wait > 0) wait -= dt;
      else {
        const prev = f;
        f += dir * dt * 4.5; // ~18 m/s in 4 m samples
        for (const sIdx of stops) if ((prev - sIdx) * (f - sIdx) < 0) { f = sIdx; wait = 8; }
        if (f > N - 12) { f = N - 12; dir = -1; wait = 12; }
        if (f < 12) { f = 12; dir = 1; wait = 12; }
      }
      cars.forEach((g, k) => {
        const [x, y, z, yw] = at(f - dir * k * 3.3, dir > 0 ? 2.2 : -2.2);
        g.position.set(x, y + 0.75, z);
        g.rotation.y = yw;
        g.visible = y > roadY - 2;
      });
    });
  }
  void terrain; void chunks;
}

// a passenger ferry plying the Pasig
function buildFerry(group, animate) {
  const pasig = MAP.water.rivers.filter((r) => r.name === 'Pasig River').sort((a, b) => b.pts.length - a.pts.length)[0];
  if (!pasig) return;
  const river = pasig.pts.filter(([x, z]) => x > -2600 && x < 2600 && Math.abs(z) < 2500);
  if (river.length < 4) return;
  const segs = [];
  let total = 0;
  for (let k = 0; k < river.length - 1; k++) {
    const l = Math.hypot(river[k + 1][0] - river[k][0], river[k + 1][1] - river[k][1]);
    if (l > 300) continue;
    segs.push([river[k], river[k + 1], total, l]); total += l;
  }
  if (!segs.length) return;
  const M = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 });
  const boat = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.6, 15), M('#ebe8e0')); hull.position.y = 0.4;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2, 9), M('#1d2730')); cabin.position.y = 2.2;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.3, 10), M('#1f5fa8')); roof.position.y = 3.3;
  hull.castShadow = cabin.castShadow = true;
  boat.add(hull, cabin, roof);
  group.add(boat);
  let d = total * 0.3, dir = 1, wait = 0;
  animate.push((dt) => {
    if (wait > 0) { wait -= dt; return; }
    d += dir * dt * 6;
    if (d > total - 20) { d = total - 20; dir = -1; wait = 12; }
    if (d < 20) { d = 20; dir = 1; wait = 12; }
    const sg = segs.find((g) => d <= g[2] + g[3]) || segs[segs.length - 1];
    const t = (d - sg[2]) / sg[3];
    const [a, b] = [sg[0], sg[1]];
    const side = dir > 0 ? 14 : -14;
    const dx = (b[0] - a[0]) / sg[3], dz = (b[1] - a[1]) / sg[3];
    boat.position.set(a[0] + (b[0] - a[0]) * t - dz * side, -0.6 + Math.sin(performance.now() * 0.0012) * 0.08, a[1] + (b[1] - a[1]) * t + dx * side);
    boat.rotation.y = Math.atan2(dx, dz) + (dir > 0 ? 0 : Math.PI);
  });
}

import * as THREE from 'three';
import { GeoBuilder } from './geomUtil.js';
import { ZONES, isWaterAt, MAP } from './trackData.js';
import { buildCity } from './cityProps.js';
import { fbm, smoothstep } from '../core/noise.js';
import { buildTown } from './town.js';
import { makeFacadeTextures, makeSignTexture, rng, makeLightPoolTexture, makeFoliageAtlas, makeBarkTexture, makeNoiseTexture } from '../render/textures.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sh } from './shared.js';

export const WIND = { uWindT: { value: 0 } };
const _tc = new THREE.Color();
export const FACADES = [
  { wall: '#c9c3b8', wallNoise: ['#bdb7ac', '#d4cec3'], glassA: '#33424f', glassB: '#5b7385', cols: 6, rows: 10, mx: 0.12, my: 0.18, tile: [18, 35] },
  { wall: '#3b4a57', wallNoise: ['#33414d', '#45545f'], glassA: '#1d2c38', glassB: '#6d8ea6', cols: 8, rows: 16, mx: 0.05, my: 0.08, tile: [20, 56], bands: '#2a3640' },
  { wall: '#8c5a43', wallNoise: ['#7c4f3a', '#9a6650'], glassA: '#262a2e', glassB: '#4d5a63', cols: 5, rows: 8, mx: 0.2, my: 0.25, tile: [16, 28] },
  { wall: '#dfe3e6', wallNoise: ['#d0d5d9', '#eceff1'], glassA: '#1f3a4f', glassB: '#88b4d0', cols: 4, rows: 14, mx: 0.04, my: 0.06, tile: [16, 49] },
  { wall: '#a59a86', wallNoise: ['#978d7a', '#b2a893'], glassA: '#2c3238', glassB: '#56626b', cols: 7, rows: 9, mx: 0.15, my: 0.2, tile: [21, 31] },
];

export function buildProps(track, terrain, mats) {
  if (MAP.city) return buildCity(track, terrain, mats);
  const group = new THREE.Group();
  group.name = 'props';
  const r = rng(4242);
  const chunks = [];

  const obstacles = []; // collision shapes for walking: {x,z,w,d,yaw} boxes or {x,z,r} circles
  const frontRow = [];
  const lamps = buildBuildingsAndLamps(track, terrain, group, mats, r, obstacles, frontRow);
  const lots = buildTown(track, terrain, group, mats, r, obstacles, frontRow);
  buildGrandstand(track, group, mats, r);
  buildSigns(track, group);
  const animate = [];
  const turbines = buildLandmarks(track, terrain, group, mats, obstacles);
  buildVegetation(track, terrain, group, chunks, r, lots, obstacles);
  return { group, chunks, lamps, turbines, obstacles, lots, animate };
}

function buildBuildingsAndLamps(track, terrain, group, mats, r, obstacles, frontRow = []) {
  const N = track.N;
  const builders = FACADES.map(() => new GeoBuilder());
  const roofB = new GeoBuilder();
  const placed = (MAP.reserved || []).map(([x, z, rad]) => [x, z, rad * 2]);
  const zoneOk = new Set((MAP.buildZones || ['city']).map((k) => ZONES[k].id));
  const fits = (x, z, w, d, yaw) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const pts = [[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2], [w / 2, 0], [-w / 2, 0], [0, d / 2], [0, -d / 2]];
    for (const [lx, lz] of pts) {
      const px = x + lx * c + lz * s, pz = z - lx * s + lz * c;
      if (track.edgeDist(px, pz) < 7.5) return false;
      if (Math.abs(terrain.heightAt(px, pz) - 2) > 3) return false;
    }
    for (const b of placed) if (Math.hypot(b[0] - x, b[1] - z) < (b[2] + Math.max(w, d)) * 0.55) return false;
    return true;
  };
  const startProtect = (i) => i < 45 || i > N - 25;
  for (const row of [0, 1, 2]) {
    for (let i = 0; i < N; i += 9) {
      if (!zoneOk.has(track.zone[i])) continue;
      for (const side of [-1, 1]) {
        if (startProtect(i) && side === 1) continue;
        if (r() < 0.15) continue;
        const w = 16 + r() * 18, d = 16 + r() * 16;
        const hw = track.width[i] * 0.5;
        const lat = side * (hw + 8 + d / 2 + row * 38 + r() * 6);
        const x = track.px[i] + track.rx[i] * lat, z = track.pz[i] + track.rz[i] * lat;
        const yaw = Math.atan2(track.tx[i], track.tz[i]);
        if (!fits(x, z, w, d, yaw)) continue;
        let h;
        if (MAP.towerBoost) h = MAP.buildingHeight(MAP.towerBoost(x, z), r, row);
        else {
          const centre = 1 - smoothstep(150, 500, Math.hypot(x + 150, z + 60));
          h = 12 + r() * 30 + centre * (40 + r() * 110) + row * 10;
        }
        const st = Math.floor(r() * FACADES.length);
        const base = terrain.heightAt(x, z) - 1;
        builders[st].box(x, base + h / 2, z, w, h, d, yaw, FACADES[st].tile);
        // rooftop details
        roofB.box(x + (r() - 0.5) * w * 0.4, base + h + 1.2, z + (r() - 0.5) * d * 0.4, w * 0.3, 2.4, d * 0.3, yaw);
        if (h > 70) roofB.box(x, base + h + 5, z, 1, 10, 1, yaw);
        placed.push([x, z, Math.max(w, d)]);
        obstacles.push({ x, z, w, d, yaw, h: base + h });
        if (row === 0) frontRow.push({ x, z, w, d, yaw, side, base });
      }
    }
  }
  mats.facades = [];
  FACADES.forEach((f, k) => {
    const tex = makeFacadeTextures(100 + k, f);
    const mat = new THREE.MeshStandardMaterial({
      map: tex.map, emissiveMap: tex.emissive, emissive: '#ffffff', emissiveIntensity: 0,
      roughnessMap: tex.rm, metalnessMap: tex.rm, roughness: 1, metalness: 1, envMapIntensity: 1.3,
    });
    mats.facades.push(mat);
    const mesh = new THREE.Mesh(builders[k].build(false), mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  });
  const roofs = new THREE.Mesh(roofB.build(false), new THREE.MeshStandardMaterial({ color: '#77736c', roughness: 0.9 }));
  roofs.castShadow = true;
  group.add(roofs);

  // ---------- street lamps ----------
  const lampSpots = [];
  const jn = track.net ? track.net.roads[0].junction : null;
  for (let i = 0; i < N; i++) {
    const z = track.zone[i];
    let every = 0, sides = [];
    if (z === ZONES.city.id) { every = 15; sides = [-1, 1]; }
    else if (z === ZONES.highway.id) { every = 30; sides = [i % 60 < 30 ? -1 : 1]; }
    else if (z === ZONES.bridge.id) { every = 20; sides = [-1, 1]; }
    else if (z === ZONES.coast.id) { every = 35; sides = [-1]; }
    else continue;
    if (i % every !== 0) continue;
    for (const side of sides) {
      if (jn && jn[i]) continue;
      const off = z === ZONES.city.id ? 2.2 : z === ZONES.highway.id ? 1.4 : 0.9;
      lampSpots.push([track, i, side, off]);
    }
  }
  // side streets: a lamp every ~30 m, alternating sides
  for (const rd of track.net ? track.net.roads : []) {
    if (rd.loop) continue;
    for (let i = 6, n = 0; i < rd.N - 6; i += 15, n++) {
      let ok = true;
      for (let k = -4; k <= 4 && ok; k++) if (rd.junction[Math.max(0, Math.min(rd.N - 1, i + k))]) ok = false;
      if (ok) lampSpots.push([rd, i, n % 2 ? 1 : -1, 1.6]);
    }
  }
  const poleB = new GeoBuilder();
  const headB = new GeoBuilder();
  const pools = [];
  for (const [t, i, side, off] of lampSpots) {
    const hw = t.width[i] * 0.5 + off;
    const x = t.px[i] + t.rx[i] * hw * side, z = t.pz[i] + t.rz[i] * hw * side;
    const y = t.py[i];
    const yaw = Math.atan2(t.tx[i], t.tz[i]);
    poleB.box(x, y + 4.5, z, 0.22, 9, 0.22, yaw);
    obstacles.push({ x, z, r: 0.25 });
    // arm reaching over the road
    const arm = 2.6;
    const ax = x - t.rx[i] * side * arm / 2, az = z - t.rz[i] * side * arm / 2;
    poleB.box(ax, y + 8.9, az, arm, 0.14, 0.14, yaw + Math.PI / 2);
    const hx = x - t.rx[i] * side * arm, hz = z - t.rz[i] * side * arm;
    headB.box(hx, y + 8.75, hz, 0.5, 0.18, 1.0, yaw);
    pools.push([hx, y + 0.06, hz]);
  }
  const poleMesh = new THREE.Mesh(poleB.build(false), new THREE.MeshStandardMaterial({ color: '#4b5056', roughness: 0.5, metalness: 0.7 }));
  poleMesh.castShadow = true;
  const headMat = new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffcf8a', emissiveIntensity: 0.0, roughness: 0.3 });
  mats.lampHead = headMat;
  const headMesh = new THREE.Mesh(headB.build(false), headMat);
  group.add(poleMesh, headMesh);
  // light pools on the road surface (night only)
  const poolGeo = new THREE.PlaneGeometry(14, 14);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    map: makeLightPoolTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
  });
  mats.lightPool = poolMat;
  const poolMesh = new THREE.InstancedMesh(poolGeo, poolMat, pools.length);
  const m4 = new THREE.Matrix4();
  pools.forEach((p, n) => { m4.makeTranslation(p[0], p[1], p[2]); poolMesh.setMatrixAt(n, m4); });
  poolMesh.renderOrder = 2;
  poolMesh.frustumCulled = false;
  group.add(poolMesh);
  return pools;
}

function buildGrandstand(track, group, mats, r) {
  const i = 12;
  const yaw = Math.atan2(track.tx[i], track.tz[i]);
  const hw = track.width[i] * 0.5;
  const gb = new GeoBuilder();
  const seatB = new GeoBuilder();
  const len = 70;
  const lat = hw + 10;
  const cx = track.px[i] + track.rx[i] * lat, cz = track.pz[i] + track.rz[i] * lat;
  const y = track.py[i];
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const local = (lx, lz) => [cx + lx * c + lz * s, cz - lx * s + lz * c];
  // stepped tiers rising away from road (local x = away from road? use right vector)
  for (let t = 0; t < 8; t++) {
    const away = t * 1.6;
    const px = cx + track.rx[i] * away, pz = cz + track.rz[i] * away;
    gb.box(px, y + 0.5 + t * 0.9, pz, 1.6, 1 + t * 1.8, len, yaw + Math.PI / 2 - Math.PI / 2, [4, 4]);
    // crowd row
    for (let k = 0; k < 40; k++) {
      if (r() < 0.25) continue;
      const along = -len / 2 + 1 + k * (len - 2) / 40;
      const qx = px + track.tx[i] * along, qz = pz + track.tz[i] * along;
      seatB.box(qx, y + 1.2 + t * 1.8 + 0.4, qz, 0.5, 0.8 + r() * 0.3, 0.45, yaw);
    }
  }
  void local;
  // roof
  const roofX = cx + track.rx[i] * 8, roofZ = cz + track.rz[i] * 8;
  gb.box(roofX, y + 19, roofZ, 16, 0.6, len + 4, yaw, [4, 4]);
  for (let k = -3; k <= 3; k++) {
    const qx = cx + track.rx[i] * 14 + track.tx[i] * k * 11, qz = cz + track.rz[i] * 14 + track.tz[i] * k * 11;
    gb.box(qx, y + 9.5, qz, 0.6, 19, 0.6, yaw);
  }
  const stand = new THREE.Mesh(gb.build(false), new THREE.MeshStandardMaterial({ color: '#d6d9dd', roughness: 0.7, metalness: 0.2 }));
  stand.castShadow = true; stand.receiveShadow = true;
  const crowdGeo = seatB.build(false);
  const cols = [];
  const palette = ['#e74c3c', '#3498db', '#f1c40f', '#ecf0f1', '#2ecc71', '#9b59b6', '#e67e22', '#1abc9c', '#34495e'];
  const col = new THREE.Color();
  for (let v = 0; v < crowdGeo.attributes.position.count; v += 24) {
    col.set(palette[Math.floor(r() * palette.length)]);
    for (let k = 0; k < 24; k++) cols.push(col.r, col.g, col.b);
  }
  crowdGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const crowd = new THREE.Mesh(crowdGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  group.add(stand, crowd);
}

function buildSigns(track, group) {
  const signs = MAP.signs ? MAP.signs.map(([[x, z], lines]) => [track.nearestIndex(x, z, 4).index / track.N, lines]) : [
    [0.08, ['ROUTE 9', 'EXPRESSWAY  →']],
    [0.2, ['SALTLINE COAST', '2 km']],
    [0.36, ['HARBOR SPAN', 'BRIDGE']],
    [0.52, ['CINDER RIDGE', 'PASS  ↑']],
    [0.82, ['MERIDIAN', 'CITY CENTRE']],
  ];
  const steel = new THREE.MeshStandardMaterial({ color: '#7c838b', roughness: 0.4, metalness: 0.8 });
  for (const [f, lines] of signs) {
    const i = Math.floor(f * track.N);
    const yaw = Math.atan2(track.tx[i], track.tz[i]);
    const hw = track.width[i] * 0.5 + 1.5;
    const g = new THREE.Group();
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 8, 0.4), steel);
      leg.position.set(side * hw, 4, 0);
      leg.castShadow = true;
      g.add(leg);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.5, 0.5), steel);
    beam.position.y = 7.6;
    g.add(beam);
    const tex = makeSignTexture(lines);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.5), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.08 }));
    panel.position.set(-2, 6.2, -0.3);
    panel.rotation.y = Math.PI;
    panel.castShadow = true;
    g.add(panel);
    g.position.set(track.px[i], track.py[i], track.pz[i]);
    g.rotation.y = yaw;
    group.add(g);
  }
}

function buildLandmarks(track, terrain, group, mats, obstacles) {
  // Lighthouse on the coast headland
  const lh = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: '#f2f0ea', roughness: 0.6 });
  const red = new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.6 });
  for (let k = 0; k < 5; k++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(3.2 - k * 0.35, 3.5 - k * 0.35, 5, 20), k % 2 ? red : white);
    seg.position.y = 2.5 + k * 5;
    seg.castShadow = true;
    lh.add(seg);
  }
  const lampMat = new THREE.MeshStandardMaterial({ color: '#fff7d0', emissive: '#fff1b0', emissiveIntensity: 2 });
  mats.lighthouse = lampMat;
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 2.4, 12), lampMat);
  lamp.position.y = 26.5;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2.4, 12), red);
  cap.position.y = 29;
  lh.add(lamp, cap);
  const lx = 1318, lz = 400;
  lh.position.set(lx, Math.max(terrain.heightAt(lx, lz), 1), lz);
  obstacles.push({ x: lx, z: lz, r: 3.6 });
  group.add(lh);

  // Wind turbines on the northern ridge
  const turbines = [];
  const tMat = new THREE.MeshStandardMaterial({ color: '#eef1f3', roughness: 0.45, metalness: 0.1 });
  const bladeGeo = new THREE.BoxGeometry(1.2, 22, 0.3);
  bladeGeo.translate(0, 11, 0);
  for (let k = 0; k < 7; k++) {
    const x = -300 + k * 210, z = -720 - (k % 2) * 90;
    const y = terrain.heightAt(x, z);
    const t = new THREE.Group();
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 50, 10), tMat);
    tower.position.y = 25;
    tower.castShadow = true;
    const nac = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 6), tMat);
    nac.position.set(0, 50, 0.8);
    const hub = new THREE.Group();
    hub.position.set(0, 50, 4);
    for (let b = 0; b < 3; b++) {
      const bl = new THREE.Mesh(bladeGeo, tMat);
      bl.rotation.z = b * Math.PI * 2 / 3;
      bl.castShadow = true;
      hub.add(bl);
    }
    t.add(tower, nac, hub);
    t.position.set(x, y - 1, z);
    obstacles.push({ x, z, r: 1.7 });
    t.rotation.y = 0.3;
    group.add(t);
    turbines.push(hub);
  }
  return turbines;
}

// Leaf-card trees: each crown is a few dozen textured cards (see makeFoliageAtlas)
// with normals pointing out of the crown volume, so they shade like a soft
// mass of leaves instead of flat paper.
function card(gb, B, W, L, uv, nrm) {
  const base = gb.count;
  const [u0, v0, u1, v1] = uv;
  const pts = [
    [B[0] - W[0], B[1] - W[1], B[2] - W[2], u0, v0],
    [B[0] + W[0], B[1] + W[1], B[2] + W[2], u1, v0],
    [B[0] + W[0] + L[0], B[1] + W[1] + L[1], B[2] + W[2] + L[2], u1, v1],
    [B[0] - W[0] + L[0], B[1] - W[1] + L[1], B[2] - W[2] + L[2], u0, v1],
  ];
  for (const [x, y, z, u, v] of pts) { const n = nrm(x, y, z); gb.vert(x, y, z, u, v, n[0], n[1], n[2]); }
  gb.quad(base, base + 1, base + 2, base + 3);
}
const norm3 = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

function treeGeometries(lod = 1) {
  // lod 0: fewer, larger cards for distant chunks
  const R = rng(515);
  const unit = () => { for (;;) { const v = [R() * 2 - 1, R() * 2 - 1, R() * 2 - 1]; const l = Math.hypot(...v); if (l > 0.2 && l < 1) return v.map((c) => c / l); } };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const mergeBark = (parts) => {
    const g = mergeGeometries(parts.map((p) => p.toNonIndexed()), false);
    g.computeBoundingSphere();
    return g;
  };
  const limb = (r0, r1, len, x, y, z, tiltX, tiltZ, yaw) => {
    const c = new THREE.CylinderGeometry(r1, r0, len, 5, 1, true);
    c.translate(0, len / 2, 0);
    c.rotateX(tiltX); c.rotateZ(tiltZ); c.rotateY(yaw);
    c.translate(x, y, z);
    return c;
  };

  // ---- broadleaf: lobed crown of cluster cards + trunk and limbs ----
  const bl = new GeoBuilder();
  const C = [0, 5.3, 0], RX = 2.9, RY = 2.3;
  const lobes = [[0, 0, 0, 1], [1.2, 0.5, 0.4, 0.75], [-1, 0.3, -0.8, 0.75], [0.2, 1.1, -0.2, 0.7], [-0.4, -0.4, 1.1, 0.7]];
  const NB = lod ? 70 : 26;
  for (let i = 0; i < NB; i++) {
    const lb = lobes[i % lobes.length];
    const d = unit(); d[1] = d[1] * 0.8 + 0.15;
    const rr = (0.25 + R() * 0.7) * lb[3];
    const P = [C[0] + lb[0] + d[0] * RX * rr, C[1] + lb[1] + d[1] * RY * rr, C[2] + lb[2] + d[2] * RX * rr];
    const a = unit(), b0 = unit();
    const bv = norm3(...cross(a, b0)), av = norm3(...cross(bv, a));
    const sz = (1.05 + R() * 0.5) * (lod ? 1 : 1.45);
    const W = a.map((c) => c * sz), L = av.map((c) => c * sz * 2);
    const B = [P[0] - L[0] / 2, P[1] - L[1] / 2, P[2] - L[2] / 2];
    const uv = R() < 0.5 ? [0, 0, 0.5, 0.5] : [0.5, 0, 1, 0.5];
    card(bl, B, W, L, uv, (x, y, z) => norm3((x - C[0]) / RX, (y - C[1]) / RY + 0.35, (z - C[2]) / RX));
  }
  const broad = bl.build(false);
  const broadTrunk = mergeBark([
    limb(0.32, 0.2, 4.6, 0, 0, 0, 0, 0, 0),
    limb(0.14, 0.06, 2.6, 0, 3.2, 0, 0.9, 0, 0.3),
    limb(0.13, 0.06, 2.4, 0, 3.6, 0, 0.85, 0, 2.4),
    limb(0.12, 0.05, 2.2, 0, 3.9, 0, 0.8, 0, 4.3),
    limb(0.1, 0.05, 1.8, 0, 4.4, 0, 0.5, 0, 5.6),
  ]);

  // ---- conifer: whorls of drooping branch cards around a tall stem ----
  const pn = new GeoBuilder();
  const whorls = lod ? 13 : 7;
  for (let k = 0; k < whorls; k++) {
    const f = k / whorls;
    const y = 1.6 + f * 8.4;
    const rad = 2.7 * Math.pow(1 - f, 0.95) + 0.35;
    const nb = lod ? (k > whorls - 3 ? 3 : 5) : 4;
    for (let j = 0; j < nb; j++) {
      const a = j / nb * Math.PI * 2 + k * 2.4 + R() * 0.4;
      const ca = Math.cos(a), sa = Math.sin(a);
      const droop = -0.35 - R() * 0.2;
      const L = [ca * rad, droop * rad, sa * rad];
      const tilt = (R() - 0.5) * 0.5;
      const W = [-sa * rad * 0.5, tilt * rad * 0.3, ca * rad * 0.5];
      card(pn, [0, y + 0.25, 0], W, L, [0, 0.5, 0.5, 1], (x, yy, z) => norm3(x, 0.55 + (yy - y) * 0.2, z));
    }
  }
  // crossed tip
  for (const a of [0, Math.PI / 2]) card(pn, [0, 11.2, 0], [Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45], [0, -1.9, 0], [0, 0.5, 0.5, 1], (x, y, z) => norm3(x, 1, z));
  const pine = pn.build(false);
  const pineTrunk = mergeBark([limb(0.3, 0.06, 10.6, 0, 0, 0, 0, 0, 0)]);

  // ---- palm: curved ringed trunk and arching V-section fronds ----
  const palmTrunk = new THREE.CylinderGeometry(0.17, 0.27, 8, 7, 8);
  const pt = palmTrunk.attributes.position;
  for (let k = 0; k < pt.count; k++) {
    const y = pt.getY(k) + 4;
    pt.setXYZ(k, pt.getX(k) + (y * y) * 0.012, y, pt.getZ(k));
  }
  palmTrunk.computeVertexNormals();
  const fr = new GeoBuilder();
  const top = [0.77, 8.05, 0];
  const NF = lod ? 12 : 8, SEG = lod ? 5 : 3;
  for (let f = 0; f < NF; f++) {
    const a = f / NF * Math.PI * 2 + R() * 0.3;
    const ca = Math.cos(a), sa = Math.sin(a);
    const len = 3.8 + R() * 1.0, lift = 0.5 + R() * 0.5 + (f % 3 === 0 ? 0.5 : 0);
    const base = fr.count;
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG, s = t * len;
      const y = top[1] + s * lift - s * s * (0.13 + R() * 0.02);
      const hw = Math.sin(Math.min(1, t * 1.25 + 0.1) * Math.PI) * 1.05 + 0.15;
      const cx = top[0] + ca * s, cz = top[2] + sa * s;
      const sx = -sa * hw, sz = ca * hw, dropY = -hw * 0.45;
      const v = 0.5 + t * 0.5;
      const n = norm3(ca * 0.4, 1, sa * 0.4);
      fr.vert(cx - sx, y + dropY, cz - sz, 0.5, v, n[0], n[1], n[2]);
      fr.vert(cx, y, cz, 0.75, v, n[0], n[1], n[2]);
      fr.vert(cx + sx, y + dropY, cz + sz, 1, v, n[0], n[1], n[2]);
    }
    for (let k = 0; k < SEG; k++) {
      const i0 = base + k * 3, i1 = i0 + 3;
      fr.quad(i0, i0 + 1, i1 + 1, i1);
      fr.quad(i0 + 1, i0 + 2, i1 + 2, i1 + 1);
    }
  }
  const palmFol = fr.build(false);
  return { pine, pineTrunk, broad, broadTrunk, palmTrunk, palmFol };
}

function mergeLathe(cones) {
  const gb = new GeoBuilder();
  for (const [, rad, y0, h] of cones) {
    const seg = 8;
    const base = gb.count;
    gb.vert(0, y0 + h, 0, 0.5, 1, 0, 1, 0);
    for (let k = 0; k <= seg; k++) {
      const a = k / seg * Math.PI * 2;
      const nx = Math.cos(a), nz = Math.sin(a);
      gb.vert(nx * rad, y0, nz * rad, k / seg, 0, nx * 0.8, 0.5, nz * 0.8);
    }
    for (let k = 0; k < seg; k++) gb.tri(base, base + 2 + k, base + 1 + k);
  }
  return gb.build(false);
}

export function buildVegetation(track, terrain, group, chunks, r, lots = [], obstacles = null, citySpots = null) {
  // coarse grid of building lots so trees don't grow through them
  const LG = 60, lotGrid = new Map();
  for (const l of lots) for (let gx = Math.floor((l[0] - l[2]) / LG); gx <= Math.floor((l[0] + l[2]) / LG); gx++) for (let gz = Math.floor((l[1] - l[2]) / LG); gz <= Math.floor((l[1] + l[2]) / LG); gz++) {
    const k = gx + ',' + gz; if (!lotGrid.has(k)) lotGrid.set(k, []); lotGrid.get(k).push(l);
  }
  const inLot = (x, z) => (lotGrid.get(Math.floor(x / LG) + ',' + Math.floor(z / LG)) || []).some((l) => Math.hypot(l[0] - x, l[1] - z) < l[2] + 3);
  const V = sh('vegetation', () => {
  const geos = treeGeometries(1), geosFar = treeGeometries(0);
  const atlas = makeFoliageAtlas();
  const leafMat = (amt, rough) => {
    const m = new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: rough, metalness: 0, envMapIntensity: 0.6 });
    const uAmt = { value: amt };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uWindT = WIND.uWindT;
      sh.uniforms.uSwayAmt = uAmt;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindT; uniform float uSwayAmt;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef USE_INSTANCING
  float sw = sin(uWindT * 1.3 + instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05) + 0.4 * sin(uWindT * 2.7 + instanceMatrix[3].z * 0.11);
  float hk = max(position.y - 1.0, 0.0);
  float flutter = sin(uWindT * 6.0 + position.x * 3.1 + position.z * 2.7 + instanceMatrix[3].x) * 0.025 * hk;
  transformed.x += sw * uSwayAmt * hk + flutter; transformed.z += sw * uSwayAmt * 0.6 * hk; transformed.y += flutter * 0.5;
  #endif`);
      sh.fragmentShader = sh.fragmentShader
        // keep the crown-shaped normals on both faces of each card
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '').replace('normal = normal * faceDirection;', ''))
        // keep cut-out coverage as mip levels average alpha away in the distance
        .replace('#include <alphatest_fragment>', `
  vec2 mdx = dFdx(vMapUv * 1024.0), mdy = dFdy(vMapUv * 1024.0);
  float mlod = max(0.0, 0.5 * log2(max(dot(mdx, mdx), dot(mdy, mdy))));
  diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + mlod * 0.3));
  #include <alphatest_fragment>`);
    };
    m.customProgramCacheKey = () => 'leaf';
    return m;
  };
  const folPine = leafMat(0.03, 0.9);
  const folBroad = leafMat(0.045, 0.8);
  const folPalm = leafMat(0.07, 0.7);
  const bark = new THREE.MeshStandardMaterial({ map: makeBarkTexture(false), roughness: 1, color: '#d8d0c8' });
  const palmBark = new THREE.MeshStandardMaterial({ map: makeBarkTexture(true), roughness: 1 });
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position;
  for (let k = 0; k < rp.count; k++) {
    const x = rp.getX(k), y = rp.getY(k), z = rp.getZ(k);
    const f = 1 + fbm(x * 1.3 + 3, z * 1.3 + y, 2) * 0.5;
    rp.setXYZ(k, x * f * 1.3, y * f * 0.7, z * f);
  }
  rockGeo.computeVertexNormals();
  const rockTex = makeNoiseTexture(23, '#8a857c', ['#6f6a62', '#9c978d', '#5d5953', '#a8a296', '#7c7468'], 40000, 256);
  const rockMat = new THREE.MeshStandardMaterial({ color: '#bdb6aa', map: rockTex, bumpMap: rockTex, bumpScale: 3, roughness: 0.92, flatShading: true });

    return { geos, geosFar, folPine, folBroad, folPalm, bark, palmBark, rockGeo, rockMat };
  });
  const { geos, geosFar, folPine, folBroad, folPalm, bark, palmBark, rockGeo, rockMat } = V;

  const CH = 450;
  const buckets = new Map();
  const add = (type, x, y, z, s, rot) => {
    const key = `${Math.floor(x / CH)},${Math.floor(z / CH)}`;
    let b = buckets.get(key);
    if (!b) { b = { pine: [], broad: [], palm: [], rock: [], cx: (Math.floor(x / CH) + 0.5) * CH, cz: (Math.floor(z / CH) + 0.5) * CH }; buckets.set(key, b); }
    b[type].push([x, y, z, s, rot]);
    if (obstacles) obstacles.push({ x, z, r: type === 'rock' ? s * 1.1 : type === 'palm' ? 0.28 * s : 0.32 * s, y0: y });
  };
  const step = 13;
  const T = MAP.terrain;
  // buildings on a coarse grid so city trees don't grow through them
  const BG = 8, bgrid = new Set();
  if (MAP.treeRule && !citySpots) for (const o of obstacles || []) {
    if (o.r) continue;
    const rad = Math.hypot(o.w, o.d) / 2 + 2;
    for (let gx = Math.floor((o.x - rad) / BG); gx <= Math.floor((o.x + rad) / BG); gx++) for (let gz = Math.floor((o.z - rad) / BG); gz <= Math.floor((o.z + rad) / BG); gz++) {
      const cx = (gx + 0.5) * BG - o.x, cz = (gz + 0.5) * BG - o.z;
      const c = Math.cos(o.yaw || 0), sn = Math.sin(o.yaw || 0);
      const lx = cx * c - cz * sn, lz = cx * sn + cz * c;
      if (Math.abs(lx) < o.w / 2 + 6 && Math.abs(lz) < o.d / 2 + 6) bgrid.add(gx + ',' + gz);
    }
  }
  if (citySpots) citySpots(add);
  else for (let x = T.x0 + 50; x < T.x0 + T.size - 50; x += step) {
    for (let z = T.z0 + 50; z < T.z0 + T.size - 50; z += step) {
      const jx = x + (r() - 0.5) * step, jz = z + (r() - 0.5) * step;
      if (isWaterAt(jx, jz)) continue;
      const h = terrain.heightAt(jx, jz);
      if (h < 1.6) continue;
      const near = track.nearestIndex(jx, jz, 2);
      const d = track.net ? track.net.edgeDist(jx, jz, 2) : near.index >= 0 ? near.dist - track.width[near.index] * 0.5 : 999;
      if (d < 9) continue;
      if (inLot(jx, jz)) continue;
      // keep props off the steep cut-and-cover hillside around tunnels (heightfield is coarse there)
      if (near.index >= 0 && track.zone[near.index] === ZONES.tunnel.id && d < 90) continue;
      const slope = terrain.slopeAt(jx, jz);
      if (MAP.treeRule) {
        if (bgrid.has(Math.floor(jx / BG) + ',' + Math.floor(jz / BG))) continue;
        const t = MAP.treeRule(jx, jz, h, d, slope, r);
        if (t) add(t[0], jx, h, jz, t[1], r() * 6);
        continue;
      }
      const city = jx > -760 && jx < 380 && jz > -330 && jz < 210;
      const dens = fbm(jx * 0.006, jz * 0.006, 3) * 0.5 + 0.5;
      const coastal = jx > 1080 && h < 14;
      if (slope > 0.9) {
        if (r() < 0.05) add('rock', jx, h, jz, 1.5 + r() * 3, r() * 6);
        continue;
      }
      if (city) {
        if (d < 40 && d > 12 && r() < 0.05) add('broad', jx, h, jz, 0.7 + r() * 0.3, r() * 6);
        continue;
      }
      if (coastal) {
        if (d < 40 && r() < 0.35) add('palm', jx, h, jz, 0.8 + r() * 0.5, r() * 6);
        else if (r() < 0.02) add('rock', jx, h, jz, 1 + r() * 2.5, r() * 6);
        continue;
      }
      const highland = h > 30 || jz < -480;
      const p = dens * (d < 60 ? 0.9 : 0.55);
      if (r() > p) continue;
      if (highland) add(h > 175 ? 'rock' : 'pine', jx, h, jz, 0.8 + r() * 0.7, r() * 6);
      else add(r() < 0.7 ? 'broad' : 'pine', jx, h, jz, 0.75 + r() * 0.6, r() * 6);
    }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const mk = (geo, mat, list, shadow, sink = 0.2, far = null) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    if (far) im.userData.lod = [geo, far];
    list.forEach(([x, y, z, sc, rot], n) => {
      q.setFromAxisAngle(up, rot);
      s.set(sc, sc, sc);
      p.set(x, y - sink, z);
      m4.compose(p, q, s);
      im.setMatrixAt(n, m4);
      // per-tree colour variation
      const v = 0.82 + ((x * 12.9898 + z * 78.233) % 1 + 1) % 1 * 0.36;
      im.setColorAt(n, _tc.setRGB(v * (0.95 + (rot % 0.1)), v, v * (0.9 + (rot % 0.2))));
    });
    im.castShadow = shadow;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  };
  for (const b of buckets.values()) {
    const g = new THREE.Group();
    const parts = [
      mk(geos.pine, folPine, b.pine, true, 0.2, geosFar.pine), mk(geos.pineTrunk, bark, b.pine, false),
      mk(geos.broad, folBroad, b.broad, true, 0.2, geosFar.broad), mk(geos.broadTrunk, bark, b.broad, false),
      mk(geos.palmFol, folPalm, b.palm, true, 0.2, geosFar.palmFol), mk(geos.palmTrunk, palmBark, b.palm, true),
      mk(rockGeo, rockMat, b.rock, true, 1.2),
    ];
    for (const part of parts) if (part) g.add(part);
    g.userData.center = new THREE.Vector2(b.cx, b.cz);
    g.userData.half = CH / 2;
    if (citySpots) g.userData.range = 1000; // city trees hide behind the buildings anyway
    g.userData.lods = parts.filter((m) => m && m.userData.lod);
    group.add(g);
    chunks.push(g);
  }
}

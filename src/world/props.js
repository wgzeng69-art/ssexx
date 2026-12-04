import * as THREE from 'three';
import { GeoBuilder } from './geomUtil.js';
import { ZONES, isWaterAt } from './trackData.js';
import { fbm, smoothstep } from '../core/noise.js';
import { buildTown } from './town.js';
import { makeFacadeTextures, makeSignTexture, rng, makeLightPoolTexture } from '../render/textures.js';

export const WIND = { uWindT: { value: 0 } };
const _tc = new THREE.Color();
const FACADES = [
  { wall: '#c9c3b8', wallNoise: ['#bdb7ac', '#d4cec3'], glassA: '#33424f', glassB: '#5b7385', cols: 6, rows: 10, mx: 0.12, my: 0.18, tile: [18, 35] },
  { wall: '#3b4a57', wallNoise: ['#33414d', '#45545f'], glassA: '#1d2c38', glassB: '#6d8ea6', cols: 8, rows: 16, mx: 0.05, my: 0.08, tile: [20, 56], bands: '#2a3640' },
  { wall: '#8c5a43', wallNoise: ['#7c4f3a', '#9a6650'], glassA: '#262a2e', glassB: '#4d5a63', cols: 5, rows: 8, mx: 0.2, my: 0.25, tile: [16, 28] },
  { wall: '#dfe3e6', wallNoise: ['#d0d5d9', '#eceff1'], glassA: '#1f3a4f', glassB: '#88b4d0', cols: 4, rows: 14, mx: 0.04, my: 0.06, tile: [16, 49] },
  { wall: '#a59a86', wallNoise: ['#978d7a', '#b2a893'], glassA: '#2c3238', glassB: '#56626b', cols: 7, rows: 9, mx: 0.15, my: 0.2, tile: [21, 31] },
];

export function buildProps(track, terrain, mats) {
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
  const turbines = buildLandmarks(track, terrain, group, mats, obstacles);
  buildVegetation(track, terrain, group, chunks, r, lots, obstacles);
  return { group, chunks, lamps, turbines, obstacles, lots };
}

function buildBuildingsAndLamps(track, terrain, group, mats, r, obstacles, frontRow = []) {
  const N = track.N;
  const builders = FACADES.map(() => new GeoBuilder());
  const roofB = new GeoBuilder();
  const placed = [];
  const fits = (x, z, w, d, yaw) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const pts = [[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2], [w / 2, 0], [-w / 2, 0], [0, d / 2], [0, -d / 2]];
    for (const [lx, lz] of pts) {
      const px = x + lx * c + lz * s, pz = z - lx * s + lz * c;
      const near = track.nearestIndex(px, pz, 3);
      if (near.index >= 0 && near.dist < track.width[near.index] * 0.5 + 7.5) return false;
      if (Math.abs(terrain.heightAt(px, pz) - 2) > 3) return false;
    }
    for (const b of placed) if (Math.hypot(b[0] - x, b[1] - z) < (b[2] + Math.max(w, d)) * 0.55) return false;
    return true;
  };
  const startProtect = (i) => i < 45 || i > N - 25;
  for (const row of [0, 1, 2]) {
    for (let i = 0; i < N; i += 9) {
      if (track.zone[i] !== ZONES.city.id) continue;
      for (const side of [-1, 1]) {
        if (startProtect(i) && side === 1) continue;
        if (r() < 0.15) continue;
        const w = 16 + r() * 18, d = 16 + r() * 16;
        const hw = track.width[i] * 0.5;
        const lat = side * (hw + 8 + d / 2 + row * 38 + r() * 6);
        const x = track.px[i] + track.rx[i] * lat, z = track.pz[i] + track.rz[i] * lat;
        const yaw = Math.atan2(track.tx[i], track.tz[i]);
        if (!fits(x, z, w, d, yaw)) continue;
        const centre = 1 - smoothstep(150, 500, Math.hypot(x + 150, z + 60));
        const h = 12 + r() * 30 + centre * (40 + r() * 110) + row * 10;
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
      const off = z === ZONES.city.id ? 2.2 : z === ZONES.highway.id ? 1.4 : 0.9;
      lampSpots.push([i, side, off]);
    }
  }
  const poleB = new GeoBuilder();
  const headB = new GeoBuilder();
  const pools = [];
  for (const [i, side, off] of lampSpots) {
    const hw = track.width[i] * 0.5 + off;
    const x = track.px[i] + track.rx[i] * hw * side, z = track.pz[i] + track.rz[i] * hw * side;
    const y = track.py[i];
    const yaw = Math.atan2(track.tx[i], track.tz[i]);
    poleB.box(x, y + 4.5, z, 0.22, 9, 0.22, yaw);
    obstacles.push({ x, z, r: 0.25 });
    // arm reaching over the road
    const arm = 2.6;
    const ax = x - track.rx[i] * side * arm / 2, az = z - track.rz[i] * side * arm / 2;
    poleB.box(ax, y + 8.9, az, arm, 0.14, 0.14, yaw + Math.PI / 2);
    const hx = x - track.rx[i] * side * arm, hz = z - track.rz[i] * side * arm;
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
  const signs = [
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

function treeGeometries() {
  const pineFol = new GeoBuilder();
  const pine = mergeLathe([
    [0, 2.2, 3.0, 4.2], [0, 1.7, 5.0, 3.6], [0, 1.2, 7.2, 3.0],
  ]);
  void pineFol;
  const pineTrunk = new THREE.CylinderGeometry(0.18, 0.28, 3, 6);
  pineTrunk.translate(0, 1.5, 0);
  const broad = new THREE.IcosahedronGeometry(2.6, 1);
  const p = broad.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    const f = 1 + fbm(x * 0.7, z * 0.7 + y, 2) * 0.35;
    p.setXYZ(k, x * f * 1.1, y * f * 0.85 + 4.8, z * f * 1.1);
  }
  broad.computeVertexNormals();
  const broadTrunk = new THREE.CylinderGeometry(0.2, 0.32, 4, 6);
  broadTrunk.translate(0, 2, 0);
  // palm: curved trunk + frond fan
  const palmTrunk = new THREE.CylinderGeometry(0.16, 0.28, 8, 6, 6);
  const pt = palmTrunk.attributes.position;
  for (let k = 0; k < pt.count; k++) {
    const y = pt.getY(k) + 4;
    pt.setXYZ(k, pt.getX(k) + (y * y) * 0.012, y, pt.getZ(k));
  }
  palmTrunk.computeVertexNormals();
  const fronds = new GeoBuilder();
  for (let f = 0; f < 8; f++) {
    const a = f / 8 * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    const base = fronds.count;
    const tipX = 0.77 + dx * 3.6, tipZ = dz * 3.6;
    const sideX = -dz * 0.6, sideZ = dx * 0.6;
    fronds.vert(0.77, 8, 0, 0, 0);
    fronds.vert(0.77 + dx * 1.8 + sideX, 8.6, dz * 1.8 + sideZ, 1, 0);
    fronds.vert(tipX, 6.6, tipZ, 1, 1);
    fronds.vert(0.77 + dx * 1.8 - sideX, 8.6, dz * 1.8 - sideZ, 0, 1);
    fronds.quad(base, base + 1, base + 2, base + 3);
    fronds.quad(base, base + 3, base + 2, base + 1);
  }
  const palmFol = fronds.build(true);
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

function buildVegetation(track, terrain, group, chunks, r, lots = [], obstacles = null) {
  // coarse grid of building lots so trees don't grow through them
  const LG = 60, lotGrid = new Map();
  for (const l of lots) for (let gx = Math.floor((l[0] - l[2]) / LG); gx <= Math.floor((l[0] + l[2]) / LG); gx++) for (let gz = Math.floor((l[1] - l[2]) / LG); gz <= Math.floor((l[1] + l[2]) / LG); gz++) {
    const k = gx + ',' + gz; if (!lotGrid.has(k)) lotGrid.set(k, []); lotGrid.get(k).push(l);
  }
  const inLot = (x, z) => (lotGrid.get(Math.floor(x / LG) + ',' + Math.floor(z / LG)) || []).some((l) => Math.hypot(l[0] - x, l[1] - z) < l[2] + 3);
  const geos = treeGeometries();
  const folPine = new THREE.MeshStandardMaterial({ color: '#2f4f2a', roughness: 0.9, flatShading: true });
  const folBroad = new THREE.MeshStandardMaterial({ color: '#4d6e2c', roughness: 0.9, flatShading: true });
  const folPalm = new THREE.MeshStandardMaterial({ color: '#4f7a2a', roughness: 0.8, side: THREE.DoubleSide });
  // leaves sway in the wind (shared clock, advanced by the game loop)
  for (const [m, amt] of [[folPine, 0.035], [folBroad, 0.05], [folPalm, 0.09]]) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uWindT = WIND.uWindT;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindT;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef USE_INSTANCING
  float sw = sin(uWindT * 1.3 + instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05) + 0.4 * sin(uWindT * 2.7 + instanceMatrix[3].z * 0.11);
  float hk = max(position.y - 1.0, 0.0);
  transformed.x += sw * ${amt} * hk; transformed.z += sw * ${amt * 0.6} * hk;
  #endif`);
    };
  }
  const bark = new THREE.MeshStandardMaterial({ color: '#4a3826', roughness: 1 });
  const palmBark = new THREE.MeshStandardMaterial({ color: '#7d6a4f', roughness: 1 });
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position;
  for (let k = 0; k < rp.count; k++) {
    const x = rp.getX(k), y = rp.getY(k), z = rp.getZ(k);
    const f = 1 + fbm(x * 1.3 + 3, z * 1.3 + y, 2) * 0.5;
    rp.setXYZ(k, x * f * 1.3, y * f * 0.7, z * f);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({ color: '#7a756d', roughness: 0.95, flatShading: true });

  const CH = 700;
  const buckets = new Map();
  const add = (type, x, y, z, s, rot) => {
    const key = `${Math.floor(x / CH)},${Math.floor(z / CH)}`;
    let b = buckets.get(key);
    if (!b) { b = { pine: [], broad: [], palm: [], rock: [], cx: (Math.floor(x / CH) + 0.5) * CH, cz: (Math.floor(z / CH) + 0.5) * CH }; buckets.set(key, b); }
    b[type].push([x, y, z, s, rot]);
    if (obstacles) obstacles.push({ x, z, r: type === 'rock' ? s * 1.1 : type === 'palm' ? 0.3 * s : 0.45 * s });
  };
  const step = 13;
  for (let x = -1450; x < 1700; x += step) {
    for (let z = -1250; z < 1650; z += step) {
      const jx = x + (r() - 0.5) * step, jz = z + (r() - 0.5) * step;
      if (isWaterAt(jx, jz)) continue;
      const h = terrain.heightAt(jx, jz);
      if (h < 1.6) continue;
      const near = track.nearestIndex(jx, jz, 2);
      const d = near.index >= 0 ? near.dist - track.width[near.index] * 0.5 : 999;
      if (d < 9) continue;
      if (inLot(jx, jz)) continue;
      // keep props off the steep cut-and-cover hillside around tunnels (heightfield is coarse there)
      if (near.index >= 0 && track.zone[near.index] === ZONES.tunnel.id && d < 90) continue;
      const slope = terrain.slopeAt(jx, jz);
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
  const mk = (geo, mat, list, shadow, sink = 0.2) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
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
      mk(geos.pine, folPine, b.pine, true), mk(geos.pineTrunk, bark, b.pine, false),
      mk(geos.broad, folBroad, b.broad, true), mk(geos.broadTrunk, bark, b.broad, false),
      mk(geos.palmFol, folPalm, b.palm, true), mk(geos.palmTrunk, palmBark, b.palm, true),
      mk(rockGeo, rockMat, b.rock, true, 1.2),
    ];
    for (const part of parts) if (part) g.add(part);
    g.userData.center = new THREE.Vector2(b.cx, b.cz);
    group.add(g);
    chunks.push(g);
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GeoBuilder } from './geomUtil.js';
import { MAP, isWaterAt } from './trackData.js';
import { makeFacadeTextures, makeSignTexture } from '../render/textures.js';

// Landmarks of the Metro Manila map (see maps/manila.js for the layout) and
// the dense city blocks that fill the spaces between its roads.

// Low-rise residential / shophouse facades: pastel walls, small windows.
const LOWRISE = [
  { wall: '#d9cfb6', wallNoise: ['#cbbfa5', '#e3d9c4'], glassA: '#2b3238', glassB: '#56636c', cols: 3, rows: 3, mx: 0.25, my: 0.3, tile: [11, 9] },
  { wall: '#b9c7ae', wallNoise: ['#aabb9f', '#c7d3bd'], glassA: '#263036', glassB: '#4d5b63', cols: 3, rows: 3, mx: 0.28, my: 0.32, tile: [10, 9] },
  { wall: '#d6ab90', wallNoise: ['#c99d82', '#dfb8a0'], glassA: '#2c2f33', glassB: '#5a6066', cols: 4, rows: 3, mx: 0.22, my: 0.3, tile: [13, 9] },
  { wall: '#c8cbcf', wallNoise: ['#babdc2', '#d4d7da'], glassA: '#24313b', glassB: '#4f6574', cols: 4, rows: 4, mx: 0.18, my: 0.24, tile: [12, 12] },
];

export function buildManila(track, terrain, group, mats, obstacles) {
  const gy = (x, z) => terrain.heightAt(x, z);
  const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
  const mat = {
    white: M('#ebe8e0', { roughness: 0.7 }),
    stone: M('#c4b294', { roughness: 0.95 }),
    darkStone: M('#8f8170', { roughness: 0.95 }),
    brick: M('#8b4a36', { roughness: 0.9 }),
    roofRed: M('#9a3d2b', { roughness: 0.75 }),
    roofGreen: M('#3f6b4f', { roughness: 0.7 }),
    thatch: M('#a9864f', { roughness: 1 }),
    concrete: M('#a7a49c', { roughness: 0.9 }),
    paving: M('#8e8a80', { roughness: 0.95 }),
    asphalt: M('#4b4b4d', { roughness: 0.95 }),
    glass: M('#5d7d93', { roughness: 0.12, metalness: 0.6, envMapIntensity: 1.4 }),
    bronze: M('#6b4f2c', { roughness: 0.45, metalness: 0.75 }),
    sand: M('#dcc995', { roughness: 1 }),
    pond: M('#2f5c66', { roughness: 0.1, metalness: 0.2 }),
    mrt: M('#d5d8da', { roughness: 0.6 }),
    mrtBlue: M('#1f5fa8', { roughness: 0.5 }),
    train: M('#eef1f4', { roughness: 0.35, metalness: 0.2 }),
    trainWin: M('#1d2730', { roughness: 0.1, metalness: 0.5 }),
    flag: M('#d8312a', { roughness: 0.8, side: THREE.DoubleSide }),
    color: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
  };
  const B = {}; // GeoBuilders per material
  const P = {}; // primitive geometries per material (merged at the end)
  const gb = (k) => (B[k] ||= new GeoBuilder());
  const box = (k, x, y, z, w, h, d, yaw = 0, solid = true, tile = [4, 4]) => {
    gb(k).box(x, y + h / 2, z, w, h, d, yaw, tile);
    if (solid) obstacles.push({ x, z, w, d, yaw, h: y + h });
  };
  const prim = (k, geo, x, y, z, yaw = 0, sx = 1, sy = 1, sz = 1) => {
    geo.scale(sx, sy, sz);
    geo.rotateY(yaw);
    geo.translate(x, y, z);
    for (const a of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(a)) geo.deleteAttribute(a);
    (P[k] ||= []).push(geo.index ? geo.toNonIndexed() : geo);
  };
  const cyl = (k, x, y, z, rt, rb, h, seg = 16, solid = true) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    prim(k, g, x, y + h / 2, z);
    if (solid) obstacles.push({ x, z, r: Math.max(rt, rb) });
  };
  const dome = (k, x, y, z, r, sy = 1, seg = 20) => prim(k, new THREE.SphereGeometry(r, seg, 10, 0, Math.PI * 2, 0, Math.PI / 2), x, y, z, 0, 1, sy, 1);
  const cone = (k, x, y, z, r, h, seg = 4, yaw = Math.PI / 4) => prim(k, new THREE.ConeGeometry(r, h, seg), x, y + h / 2, z, yaw);
  const flat = (k, x, z, w, d, yaw = 0, lift = 0.06) => prim(k, new THREE.BoxGeometry(w, 0.12, d), x, gy(x, z) + lift, z, yaw);
  const disc = (k, x, z, r, sx = 1, sz = 1, lift = 0.07) => prim(k, new THREE.CylinderGeometry(r, r, 0.1, 28), x, gy(x, z) + lift, z, 0, sx, 1, sz);
  // facing: yaw that turns a box's local +z toward the nearest road
  const faceRoad = (x, z) => {
    const n = track.net.nearest(x, z, 4);
    if (!n) return 0;
    return Math.atan2(n.x - x, n.z - z);
  };
  const glowMats = [];
  const sign = (text, x, y, z, yaw, w = 14, bg = '#1c3f73', fg = '#ffffff') => {
    const tex = makeSignTexture(Array.isArray(text) ? text : [text], bg, fg);
    const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.15, roughness: 0.5 });
    glowMats.push([m, 0.15, 1.4]);
    // printed on both faces so it never reads backwards
    const geo = new THREE.PlaneGeometry(w, w / 2);
    for (const flip of [0, Math.PI]) {
      const pl = new THREE.Mesh(geo, m);
      pl.position.set(x, y, z);
      pl.rotation.y = yaw + flip;
      group.add(pl);
    }
  };
  // put a sign on the face of a box (local +z face) at height y
  const faceSign = (text, x, y, z, yaw, depth, w, bg, fg) => sign(text, x + Math.sin(yaw) * (depth / 2 + 0.15), y, z + Math.cos(yaw) * (depth / 2 + 0.15), yaw, w, bg, fg);

  // A Spanish-colonial church: nave, raised facade with pediment, bell tower,
  // optional dome over the crossing. Facade faces local +z.
  const church = (x, z, yaw, { w = 14, l = 34, h = 11, tower = 24, domeR = 0, stone = 'stone' } = {}) => {
    const y = gy(x, z) - 0.3;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const L = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    box(stone, x, y, z, w, h, l, yaw);
    // gable roof
    const rg = new THREE.CylinderGeometry(w * 0.62, w * 0.62, l, 3, 1);
    rg.rotateX(-Math.PI / 2);
    prim('roofRed', rg, x, y + h + w * 0.17, z, yaw, 1, 0.55, 1);
    // facade
    const [fx, fz] = L(0, l / 2 + 0.8);
    box(stone, fx, y, fz, w + 4, h + 5, 1.8, yaw);
    const ped = new THREE.CylinderGeometry((w + 4) * 0.58, (w + 4) * 0.58, 1.8, 3, 1);
    ped.rotateX(-Math.PI / 2);
    prim(stone, ped, fx, y + h + 5 + (w + 4) * 0.14, fz, yaw, 1, 0.5, 1);
    const [ddx, ddz] = L(0, l / 2 + 1.75);
    box('darkStone', ddx, y, ddz, w * 0.28, h * 0.55, 0.3, yaw, false); // door
    // bell tower on the left of the facade
    const [tx, tz] = L(-(w / 2 + 2.5), l / 2 - 2);
    box(stone, tx, y, tz, 6.5, tower, 6.5, yaw);
    box('darkStone', tx, y + tower - 5, tz, 6.9, 2.5, 6.9, yaw, false);
    cone('roofRed', tx, y + tower, tz, 5, 6, 4, yaw + Math.PI / 4);
    cyl('bronze', tx, y + tower + 6, tz, 0.12, 0.12, 2.2, 4, false);
    if (domeR) {
      const [dx, dz] = L(0, -l * 0.18);
      cyl(stone, dx, y + h, dz, domeR, domeR, 4, 20, false);
      dome('roofRed', dx, y + h + 4, dz, domeR * 1.02, 0.9);
      cyl('white', dx, y + h + 4 + domeR * 0.9, dz, 1, 1, 2.5, 10, false);
    }
  };
  const tower = (x, z, w, d, h, yaw, fac = 1, crown = true) => {
    const y = gy(x, z) - 1;
    const f = mats.facades[fac % mats.facades.length];
    (B['fac' + fac] ||= new GeoBuilder()).box(x, y + h / 2, z, w, h, d, yaw, FACADE_TILE[fac] || [18, 35]);
    B['fac' + fac].mat = f;
    obstacles.push({ x, z, w, d, yaw, h: y + h });
    if (crown) box('concrete', x, y + h, z, w * 0.7, 3, d * 0.7, yaw, false);
  };

  // ---------------- Macati ----------------
  {
    // Ayala Triangle Gardens: paths, a fountain and a sign
    const [ax, az] = [-672, 1196];
    flat('paving', ax, az, 3, 40, 0.4);
    flat('paving', ax, az, 36, 3, 0.4);
    disc('paving', ax, az, 7);
    disc('pond', ax, az, 5.5, 1, 1, 0.12);
    cyl('white', ax, gy(ax, az), az, 0.5, 0.8, 2.6, 10, false);
    sign('AYALA TRIANGLE', ax + 4, gy(ax, az) + 2.6, az + 16, faceRoad(ax + 4, az + 16), 9, '#245c3a');
    // Greenbelt: park with a pond and the domed chapel, mall wings to the south
    const [gx, gz] = [-640, 1335];
    disc('pond', gx + 8, gz + 6, 16, 1.3, 1);
    const cy = gy(gx, gz);
    cyl('white', gx + 8, cy, gz + 6, 6, 6, 5, 20);
    dome('white', gx + 8, cy + 5, gz + 6, 6.4, 0.85);
    cyl('bronze', gx + 8, cy + 10.4, gz + 6, 0.15, 0.15, 2.5, 4, false);
    const yA = Math.atan2(105, 40) - Math.PI / 2; // along Ayala Avenue
    box('white', -690, gy(-690, 1398) - 0.3, 1398, 52, 15, 22, yA);
    box('glass', -690, gy(-690, 1398) + 4, 1398 - 11.3, 48, 8, 0.4, yA, false);
    box('white', -615, gy(-615, 1408) - 0.3, 1408, 46, 15, 22, yA);
    faceSign('GREENBELT', -690, gy(-690, 1398) + 13, 1398, yA + Math.PI, 22, 16, '#2d5a3c');
    // Glorietta: a broad mall with a glass rotunda
    const [lx, lz] = [-525, 1400];
    const ly = gy(lx, lz) - 0.3;
    box('white', lx, ly, lz, 105, 19, 62, yA);
    cyl('glass', lx - 20, ly, lz - 26, 22, 22, 24, 28);
    dome('white', lx - 20, ly + 24, lz - 26, 22.5, 0.3);
    faceSign('GLORIETTA', lx + 10, ly + 15, lz, yA + Math.PI, 62, 18, '#7a1f3d');
    // Macati City Hall: the tall civic tower in Poblacion
    const [hx, hz] = [-890, 1045];
    const hy = faceRoad(hx, hz);
    tower(hx, hz, 30, 24, 92, hy, 3);
    box('white', hx, gy(hx, hz) + 92, hz, 12, 8, 12, hy, false);
    box('white', hx + 22, gy(hx, hz) - 0.3, hz + 10, 26, 12, 30, hy);
    faceSign('MACATI CITY HALL', hx, gy(hx, hz) + 9, hz, hy, 24, 16, '#1c3f73');
    cyl('mrt', hx - 26, gy(hx, hz), hz - 18, 0.12, 0.15, 14, 6, false);
    box('flag', hx - 26, gy(hx, hz) + 11.5, hz - 18 + 1.6, 0.05, 2, 3.2, hy, false);
    // Sts Peter & Paul, the old Poblacion church
    church(-805, 995, faceRoad(-805, 995), { w: 13, l: 30, h: 10, tower: 21 });
    // Rockwell: the old Power Plant, now a mall, with its two smokestacks
    const [px, pz] = [-655, 885];
    const pyw = faceRoad(px, pz);
    const py = gy(px, pz) - 0.3;
    box('brick', px, py, pz, 44, 22, 78, pyw);
    box('glass', px, py + 22, pz, 30, 4, 70, pyw, false);
    const c = Math.cos(pyw), s = Math.sin(pyw);
    for (const k of [-1, 1]) cyl('brick', px + s * k * 30 + c * 10, py, pz + c * k * 30 - s * 10, 2.4, 3.2, 52, 14);
    faceSign('POWER PLANT', px, py + 16, pz, pyw - Math.PI / 2, 44, 14, '#3a2a22');
    // Forbes Park: villas behind the walls, around the polo field
    const villas = [[-380, 1520], [-330, 1600], [-240, 1650], [-150, 1600], [-110, 1500], [-160, 1400], [-250, 1380], [-400, 1620], [-60, 1580], [-300, 1700], [-180, 1720], [-90, 1680]];
    for (const [vx, vz] of villas) {
      const vy = gy(vx, vz) - 0.3, yaw = (vx * 0.013) % 1;
      box('white', vx, vy, vz, 16, 7, 13, yaw);
      cone('roofRed', vx, vy + 7, vz, 11.5, 4.5, 4, yaw + Math.PI / 4);
    }
  }

  // ---------------- Mandaloya ----------------
  {
    // Megamall: two huge blocks joined by a sky bridge
    const my = gy(125, 187) - 0.3;
    box('white', 125, my, 145, 130, 26, 55);
    box('white', 125, my, 230, 130, 26, 55);
    box('glass', 125, my + 12, 187, 20, 7, 32, 0, false);
    box('mrtBlue', 125, my + 26, 145, 132, 1.2, 57, 0, false);
    box('mrtBlue', 125, my + 26, 230, 132, 1.2, 57, 0, false);
    faceSign('MEGAMALL', 125, my + 19, 230, 0, 55, 30, '#1f5fa8');
    faceSign('MEGAMALL', 125, my + 19, 145, Math.PI, 55, 30, '#1f5fa8');
    faceSign('MEGAMALL', 125, my + 19, 187, -Math.PI / 2, 130, 30, '#1f5fa8');
    // Shangri-La Plaza: podium mall and twin towers
    const sy = gy(215, 290) - 0.3;
    box('white', 215, sy, 290, 80, 18, 50, 0.08);
    tower(195, 288, 26, 26, 186, 0.08, 1);
    tower(242, 296, 26, 26, 168, 0.08, 1);
    faceSign('SHANGRI-LA PLAZA', 215, sy + 13, 290, 0.08, 50, 20, '#8a6a2a');
    // Wack Wack golf course: bunkers, greens with flags, a clubhouse
    const holes = [[-560, 150], [-400, 120], [-330, 260], [-470, 340], [-590, 280], [-420, 230]];
    for (const [hx, hz] of holes) {
      disc('sand', hx + 14, hz + 6, 6, 1.6, 0.8, 0.08);
      cyl('white', hx, gy(hx, hz), hz, 0.05, 0.05, 2.6, 4, false);
      box('flag', hx, gy(hx, hz) + 2, hz + 0.6, 0.04, 0.6, 1.1, 0, false);
    }
    box('white', -565, gy(-565, 60) - 0.3, 60, 42, 8, 20, 0.2);
    box('roofGreen', -565, gy(-565, 60) + 7.7, 60, 46, 1.2, 24, 0.2, false);
    sign('WACK WACK', -540, gy(-540, 75) + 2.5, 75, faceRoad(-540, 75), 10, '#245c3a');
    // Mandaloya City Hall, columns along its front, with a flag on the lawn
    const [cx, cz] = [-955, 470];
    const cyw = faceRoad(cx, cz);
    const cy = gy(cx, cz) - 0.3;
    box('white', cx, cy, cz, 52, 15, 24, cyw);
    box('white', cx, cy + 15, cz, 36, 4, 18, cyw, false);
    const cc = Math.cos(cyw), cs = Math.sin(cyw);
    for (let k = -5; k <= 5; k++) cyl('white', cx + cc * k * 4.4 + cs * 13.5, cy, cz - cs * k * 4.4 + cc * 13.5, 0.7, 0.7, 13, 10, false);
    faceSign('MANDALOYA CITY HALL', cx, cy + 17, cz, cyw, 24, 18, '#1c3f73');
    cyl('mrt', -930, gy(-930, 520), 520, 0.12, 0.15, 14, 6, false);
    box('flag', -930, gy(-930, 520) + 11.5, 521.6, 0.05, 2, 3.2, 0, false);
  }

  // ---------------- San Juanito ----------------
  {
    // Greenhills Shopping Center with its car park
    const [gx, gz] = [-300, -210];
    const gyw = faceRoad(gx, gz + 80);
    const gyy = gy(gx, gz) - 0.3;
    box('white', gx, gyy, gz, 120, 16, 60, gyw);
    box('glass', gx - 25, gyy + 4, gz, 40, 14, 62, gyw, false);
    box('roofGreen', gx, gyy + 16, gz, 122, 1, 62, gyw, false);
    flat('asphalt', gx + Math.sin(gyw) * 62, gz + Math.cos(gyw) * 62, 110, 50, gyw);
    faceSign('GREENHILLS', gx + 15, gyy + 11, gz, gyw, 60, 20, '#2b6b3a');
    // Pinaglabanan Shrine: a plaza with the tall white monument
    const [sx, sz] = [-690, -345];
    const sy = gy(sx, sz);
    disc('paving', sx, sz, 22);
    box('white', sx, sy, sz, 10, 1.2, 10, 0.3, true);
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * Math.PI * 2 + 0.3;
      prim('white', new THREE.CylinderGeometry(0.4, 1.6, 22 - k * 2.2, 4), sx + Math.sin(a) * 2.2, sy + 1.2 + (22 - k * 2.2) / 2, sz + Math.cos(a) * 2.2, a);
    }
    cyl('bronze', sx, sy + 23, sz, 0.8, 1.3, 3.2, 8, false);
    dome('bronze', sx, sy + 26.2, sz, 0.8, 1.4, 8);
    for (const [ox, oz] of [[9, 4], [-8, 6], [3, -10]]) {
      cyl('bronze', sx + ox, sy, sz + oz, 0.5, 0.6, 1.8, 8, true);
      dome('bronze', sx + ox, sy + 1.8, sz + oz, 0.45, 1.2, 8);
    }
    sign('PINAGLABANAN SHRINE', sx + 18, sy + 2.5, sz + 14, faceRoad(sx + 18, sz + 14), 12, '#3a3a3a');
    // Santuario del Santo Cristo
    church(-890, -405, faceRoad(-890, -405), { w: 15, l: 36, h: 12, tower: 26 });
    // the arena
    const [ax, az] = [-1165, -150];
    const ay = gy(ax, az) - 0.3;
    cyl('white', ax, ay, az, 34, 34, 15, 36);
    cyl('glass', ax, ay + 4, az, 34.3, 34.3, 5, 36, false);
    dome('concrete', ax, ay + 15, az, 35, 0.28, 36);
    const arw = faceRoad(ax, az);
    sign('SAN JUANITO ARENA', ax + Math.sin(arw) * 36, ay + 12, az + Math.cos(arw) * 36, arw, 18, '#8a1f2a');
  }

  // ---------------- Pasigro ----------------
  {
    // Cathedral of the Immaculate Conception and Plaza Rizal
    church(790, 735, faceRoad(790, 735), { w: 17, l: 42, h: 13, tower: 30, domeR: 7.5 });
    const [rx, rz] = [850, 715];
    const ry = gy(rx, rz);
    flat('paving', rx, rz, 56, 56, 0.1);
    box('white', rx, ry, rz, 4, 2, 4, 0.1);
    prim('white', new THREE.CylinderGeometry(0.5, 1.4, 12, 4), rx, ry + 8, rz, Math.PI / 4 + 0.1);
    cyl('bronze', rx + 4, ry, rz + 4, 0.5, 0.5, 2.6, 8, true);
    dome('bronze', rx + 4, ry + 2.6, rz + 4, 0.45, 1.2, 8);
    sign('PLAZA RIZAL', rx + 26, ry + 2.5, rz - 26, faceRoad(rx + 26, rz - 26), 10, '#3a3a3a');
    // Pasigro City Hall
    const [hx, hz] = [690, 690];
    const hyw = faceRoad(hx, hz);
    box('white', hx, gy(hx, hz) - 0.3, hz, 40, 18, 22, hyw);
    box('glass', hx, gy(hx, hz) + 3, hz, 30, 12, 22.4, hyw, false);
    faceSign('PASIGRO CITY HALL', hx, gy(hx, hz) + 15, hz, hyw, 22, 16, '#1c3f73');
    // Tiendesitas: a village of market stalls with pyramid roofs
    const [tx, tz] = [1150, 250];
    const tyw = faceRoad(tx, tz);
    const tc = Math.cos(tyw), ts = Math.sin(tyw);
    const walls = ['#d9583b', '#e7b33a', '#3f8fc0', '#5aa457', '#c95f9b', '#e48b3c'];
    const cb = gb('color');
    let n = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 1; j++) {
      const lx = i * 12, lz = j * 13;
      const x = tx + lx * tc + lz * ts, z = tz - lx * ts + lz * tc;
      const y = gy(x, z) - 0.2;
      const v0 = cb.count;
      cb.box(x, y + 2, z, 8, 4, 8, tyw);
      const col = new THREE.Color(walls[n++ % walls.length]);
      (cb.cols ||= []);
      for (let v = v0; v < cb.count; v++) cb.cols.push(col.r, col.g, col.b);
      obstacles.push({ x, z, w: 8, d: 8, yaw: tyw, h: y + 4 });
      cone('thatch', x, y + 4, z, 7.4, 3.6, 4, tyw + Math.PI / 4);
    }
    sign('TIENDESITAS', tx - ts * 34, gy(tx, tz) + 4, tz - tc * 34, tyw + Math.PI, 14, '#b5462a');
    // Arcovia: a white lifestyle mall with a curved glass front
    const [ox, oz] = [1165, 60];
    const oyw = faceRoad(ox, oz);
    const oy = gy(ox, oz) - 0.3;
    box('white', ox, oy, oz, 64, 16, 36, oyw);
    cyl('glass', ox + Math.sin(oyw) * 16, oy, oz + Math.cos(oyw) * 16, 14, 14, 16, 24);
    faceSign('ARCOVIA', ox + 18 * Math.cos(oyw), oy + 12, oz - 18 * Math.sin(oyw), oyw, 36, 12, '#555555');
    // Rainforest Park gate
    const [kx, kz] = [1085, 630];
    const kyw = faceRoad(kx, kz);
    const ky = gy(kx, kz);
    for (const k of [-1, 1]) box('stone', kx + Math.cos(kyw) * k * 7, ky, kz - Math.sin(kyw) * k * 7, 1.6, 7, 1.6, kyw);
    box('roofGreen', kx, ky + 7, kz, 17, 1.4, 2.4, kyw, false);
    sign('RAINFOREST PARK', kx + Math.sin(kyw) * 1.3, ky + 9.4, kz + Math.cos(kyw) * 1.3, kyw, 9, '#245c3a');
  }

  // ---------------- Taguera ----------------
  {
    // Bonifacio High Street: a park strip lined with low shops
    for (const side of [-1, 1]) for (let k = -2; k <= 2; k++) {
      const x = 660 + k * 15, z = 1265 + side * 34;
      box(k % 2 ? 'white' : 'stone', x, gy(x, z) - 0.3, z, 13, 7 + (k & 1) * 3, 12, 0);
      box('glass', x, gy(x, z) + 0.6, z - side * 6.1, 12, 3.6, 0.3, 0, false);
    }
    flat('paving', 660, 1265, 80, 6, 0);
    // Burgos Circle: a fountain in the middle of the roundabout park
    disc('pond', 470, 1300, 7, 1, 1, 0.12);
    cyl('white', 470, gy(470, 1300), 1300, 0.7, 1.2, 3.4, 10, false);
    // The Mind Museum: a faceted silver building
    const mm = M('#c9d0d6', { roughness: 0.25, metalness: 0.85 });
    mat.mind = mm;
    const my = gy(760, 1335) - 0.3;
    for (const [ox, oz, w, h, d, yw, tilt] of [[0, 0, 34, 12, 22, 0.3, 0.12], [-10, 6, 18, 17, 14, -0.4, -0.18], [12, -6, 16, 14, 12, 0.9, 0.2]]) {
      const g = new THREE.BoxGeometry(w, h, d);
      g.rotateZ(tilt);
      prim('mind', g, 760 + ox, my + h / 2 - 1, 1335 + oz, yw);
      obstacles.push({ x: 760 + ox, z: 1335 + oz, w, d, yaw: yw, h: my + h });
    }
    sign('THE MIND MUSEUM', 760 - 24, my + 3, 1335 - 22, faceRoad(736, 1313), 12, '#222222');
    // Market! Market!
    const mky = faceRoad(990, 1220);
    box('white', 990, gy(990, 1220) - 0.3, 1220, 90, 20, 56, mky);
    box('glass', 990, gy(990, 1220) + 3, 1220, 64, 9, 56.6, mky, false);
    faceSign('MARKET! MARKET!', 990, gy(990, 1220) + 16, 1220, mky, 56, 22, '#e2583a');
    // Venice Grand Canal, McKinley Hill: pastel Italianate blocks, a canal, a campanile
    const vy = faceRoad(500, 1550);
    const vc = Math.cos(vy), vs = Math.sin(vy);
    const pastel = ['#e7c9a1', '#d9a48f', '#efe0b8', '#c9b3d6', '#b9d3c2'];
    const vb = gb('color');
    let pi = 0;
    for (const side of [-1, 1]) for (let k = -3; k <= 3; k++) {
      const x = 500 + vc * side * 16 + vs * k * 13, z = 1550 - vs * side * 16 + vc * k * 13;
      const h = 9 + ((k + 3) % 3) * 3, y = gy(x, z) - 0.3;
      const v0 = vb.count;
      vb.box(x, y + h / 2, z, 12, h, 12.6, vy);
      const col = new THREE.Color(pastel[pi++ % pastel.length]);
      (vb.cols ||= []);
      for (let v = v0; v < vb.count; v++) vb.cols.push(col.r, col.g, col.b);
      obstacles.push({ x, z, w: 12, d: 12.6, yaw: vy, h: y + h });
      box('roofRed', x, y + h, z, 12.6, 0.8, 13.2, vy, false);
    }
    flat('pond', 500, 1550, 12, 92, vy, 0.12);
    const [cx2, cz2] = [500 + vs * 52, 1550 + vc * 52];
    box('stone', cx2, gy(cx2, cz2) - 0.3, cz2, 6, 30, 6, vy);
    cone('roofRed', cx2, gy(cx2, cz2) + 29.7, cz2, 4.8, 6, 4, vy + Math.PI / 4);
    sign('VENICE GRAND CANAL', cx2 + vc * 6, gy(cx2, cz2) + 4, cz2 - vs * 6, vy, 11, '#8a5a2a');
    // the American Cemetery: rows of white crosses on the lawn and a memorial
    const crossGeo = mergeGeometries([new THREE.BoxGeometry(0.22, 1.1, 0.12).translate(0, 0.55, 0), new THREE.BoxGeometry(0.7, 0.18, 0.12).translate(0, 0.78, 0)]);
    const spots = [];
    for (let x = 650; x <= 870; x += 4.5) for (let z = 1580; z <= 1790; z += 6) {
      const dx = x - 760, dz = z - 1680, rr = Math.hypot(dx, dz);
      if (rr > 105 || rr < 22) continue;
      if (Math.abs(dx) < 4 || Math.abs(dz) < 4) continue; // paths
      spots.push([x, z]);
    }
    const crosses = new THREE.InstancedMesh(crossGeo, mat.white, spots.length);
    const m4 = new THREE.Matrix4();
    spots.forEach(([x, z], k) => { m4.makeTranslation(x, gy(x, z) - 0.05, z); crosses.setMatrixAt(k, m4); });
    crosses.castShadow = true; crosses.receiveShadow = true;
    group.add(crosses);
    flat('paving', 760, 1680, 3.4, 210);
    flat('paving', 760, 1680, 210, 3.4);
    const ey = gy(760, 1680);
    disc('paving', 760, 1680, 18);
    box('white', 760, ey, 1680, 14, 3, 14, 0);
    box('white', 760, ey + 3, 1680, 5, 18, 5, 0);
    box('bronze', 760, ey + 21, 1680, 1.2, 4, 1.2, 0, false);
    sign('AMERICAN CEMETERY', 760, ey + 2.5, 1560, Math.PI, 12, '#245c3a');
  }

  // ---------------- EDSA and the elevated MRT ----------------
  const animate = [];
  const edsa = new Set(['Macati · EDSA', 'Guadalupe Bridge', 'Mandaloya · EDSA']);
  let i0 = -1, i1 = -1;
  for (let i = 0; i < track.N; i++) if (edsa.has(track.placeName(i))) { if (i0 < 0) i0 = i; i1 = i; }
  if (i0 >= 0) {
    const N = track.N;
    const at = (f, lat, out) => { // fractional sample -> position on the guideway centre
      const a = Math.floor(f), t = f - a, b = Math.min(N - 1, a + 1);
      out.x = track.px[a] + (track.px[b] - track.px[a]) * t + track.rx[a] * lat;
      out.z = track.pz[a] + (track.pz[b] - track.pz[a]) * t + track.rz[a] * lat;
      out.y = track.py[a] + (track.py[b] - track.py[a]) * t;
      out.yaw = Math.atan2(track.tx[a], track.tz[a]);
      return out;
    };
    const DECK = 10.5;
    const start = i0 + 12, end = i1 - 4;
    for (let i = start; i < end; i += 3) {
      const j = Math.min(end, i + 3);
      const x = (track.px[i] + track.px[j]) / 2, z = (track.pz[i] + track.pz[j]) / 2, y = (track.py[i] + track.py[j]) / 2;
      const yaw = Math.atan2(track.px[j] - track.px[i], track.pz[j] - track.pz[i]);
      const len = Math.hypot(track.px[j] - track.px[i], track.pz[j] - track.pz[i]) + 0.3;
      box('mrt', x, y + DECK, z, 9, 1.5, len, yaw, false);
      box('mrt', x + Math.cos(yaw) * 4.3, y + DECK + 1.5, z - Math.sin(yaw) * 4.3, 0.35, 1, len, yaw, false);
      box('mrt', x - Math.cos(yaw) * 4.3, y + DECK + 1.5, z + Math.sin(yaw) * 4.3, 0.35, 1, len, yaw, false);
    }
    // portal frames over the road every ~30 m (columns stand clear of the kerbs)
    const jn = track.net.roads[0].junction;
    for (let i = start; i < end; i += 15) {
      let clear = true;
      for (let k = -5; k <= 5; k++) if (jn[i + k]) clear = false;
      if (!clear) continue;
      const yaw = Math.atan2(track.tx[i], track.tz[i]);
      const hw = track.width[i] * 0.5 + 1.6;
      const y = track.py[i];
      for (const side of [-1, 1]) {
        const x = track.px[i] + track.rx[i] * hw * side, z = track.pz[i] + track.rz[i] * hw * side;
        const g = Math.min(gy(x, z), y) - 6;
        box('mrt', x, g, z, 1.4, y + DECK - g, 1.4, yaw, false);
        obstacles.push({ x, z, r: 0.8 });
      }
      box('mrt', track.px[i], y + DECK - 1.4, track.pz[i], hw * 2 + 1.4, 1.4, 1.6, yaw, false);
    }
    // stations
    const stations = [['GUADALUPE', 0.3], ['BONI', 0.66], ['SHAW BLVD', 0.9]].map(([name, f]) => [name, Math.floor(start + (end - start) * f)]);
    for (const [name, c] of stations) {
      for (let i = c - 28; i < c + 28; i += 4) {
        const j = i + 4;
        const x = (track.px[i] + track.px[j]) / 2, z = (track.pz[i] + track.pz[j]) / 2, y = (track.py[i] + track.py[j]) / 2;
        const yaw = Math.atan2(track.px[j] - track.px[i], track.pz[j] - track.pz[i]);
        const len = Math.hypot(track.px[j] - track.px[i], track.pz[j] - track.pz[i]) + 0.3;
        box('mrt', x, y + DECK + 1.5, z, 20, 0.6, len, yaw, false);
        box('glass', x + Math.cos(yaw) * 9.6, y + DECK + 2.1, z - Math.sin(yaw) * 9.6, 0.3, 3.2, len, yaw, false);
        box('glass', x - Math.cos(yaw) * 9.6, y + DECK + 2.1, z + Math.sin(yaw) * 9.6, 0.3, 3.2, len, yaw, false);
        box('mrtBlue', x, y + DECK + 5.6, z, 22, 0.8, len, yaw, false);
      }
      const yaw = Math.atan2(track.tx[c], track.tz[c]);
      for (const side of [-1, 1]) {
        const x = track.px[c] + track.rx[c] * 10.2 * side, z = track.pz[c] + track.rz[c] * 10.2 * side;
        sign(name, x, track.py[c] + DECK + 7.6, z, yaw + Math.PI / 2 * side, 9, '#1f5fa8');
      }
    }
    // two trains shuttling up and down EDSA, stopping at the stations
    const carGeo = new THREE.BoxGeometry(2.9, 3.2, 12.6);
    const winGeo = new THREE.BoxGeometry(2.96, 1.1, 11.4);
    const stripeGeo = new THREE.BoxGeometry(2.95, 0.35, 12.65);
    const makeTrain = () => {
      const cars = [];
      for (let k = 0; k < 3; k++) {
        const g = new THREE.Group();
        const body = new THREE.Mesh(carGeo, mat.train); body.position.y = 1.9; body.castShadow = true;
        const win = new THREE.Mesh(winGeo, mat.trainWin); win.position.y = 2.5;
        const st = new THREE.Mesh(stripeGeo, mat.mrtBlue); st.position.y = 1.2;
        g.add(body, win, st);
        group.add(g);
        cars.push(g);
      }
      return cars;
    };
    const stopAt = stations.map((s) => s[1]);
    const p = {};
    for (const [phase, dir0] of [[0.15, 1], [0.7, -1]]) {
      const cars = makeTrain();
      let f = start + (end - start) * phase, dir = dir0, wait = 0;
      const span = end - start;
      animate.push((dt) => {
        if (wait > 0) wait -= dt;
        else {
          const prev = f;
          f += dir * dt * 8.5; // ~17 m/s in samples (2 m each)
          for (const sIdx of stopAt) if ((prev - sIdx) * (f - sIdx) < 0) { f = sIdx; wait = 7; }
          if (f > end - 8) { f = end - 8; dir = -1; wait = 10; }
          if (f < start + 8) { f = start + 8; dir = 1; wait = 10; }
        }
        cars.forEach((g, k) => {
          const fk = Math.max(start, Math.min(end - 1, f - dir * k * 6.6));
          at(fk, dir > 0 ? 2.2 : -2.2, p);
          g.position.set(p.x, p.y + DECK + 0.75, p.z);
          g.rotation.y = p.yaw;
        });
        void span;
      });
    }
  }

  // ---------------- a river ferry on the Pasig ----------------
  {
    const river = MAP.water.rivers[0].pts.slice(3, 13);
    const segs = [];
    let total = 0;
    for (let k = 0; k < river.length - 1; k++) {
      const l = Math.hypot(river[k + 1][0] - river[k][0], river[k + 1][1] - river[k][1]);
      segs.push([river[k], river[k + 1], total, l]); total += l;
    }
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.6, 15), mat.white); hull.position.y = 0.4;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2, 9), mat.trainWin); cabin.position.y = 2.2;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.3, 10), mat.mrtBlue); roof.position.y = 3.3;
    hull.castShadow = cabin.castShadow = true;
    boat.add(hull, cabin, roof);
    group.add(boat);
    let d = 300, dir = 1, wait = 0;
    animate.push((dt) => {
      if (wait > 0) { wait -= dt; return; }
      d += dir * dt * 6;
      if (d > total - 20) { d = total - 20; dir = -1; wait = 12; }
      if (d < 20) { d = 20; dir = 1; wait = 12; }
      const sg = segs.find((g) => d <= g[2] + g[3]) || segs[segs.length - 1];
      const t = (d - sg[2]) / sg[3];
      const [a, b] = [sg[0], sg[1]];
      const side = dir > 0 ? 12 : -12;
      const dx = (b[0] - a[0]) / sg[3], dz = (b[1] - a[1]) / sg[3];
      boat.position.set(a[0] + (b[0] - a[0]) * t - dz * side, -0.6 + Math.sin(performance.now() * 0.0012) * 0.08, a[1] + (b[1] - a[1]) * t + dx * side);
      boat.rotation.y = Math.atan2(dx, dz) + (dir > 0 ? 0 : Math.PI);
    });
  }

  // ---------------- build meshes ----------------
  for (const [k, b] of Object.entries(B)) {
    if (!b.count) continue;
    const geo = b.build(false);
    let m = b.mat || mat[k];
    if (b.cols) { geo.setAttribute('color', new THREE.Float32BufferAttribute(b.cols, 3)); m = mat.color; }
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const [k, list] of Object.entries(P)) {
    const mesh = new THREE.Mesh(mergeGeometries(list, false), mat[k]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  }
  (mats.townGlow ||= []).push(...glowMats);
  return { animate };
}

const FACADE_TILE = [[18, 35], [20, 56], [16, 28], [16, 49], [21, 31]];

// Fill the city blocks between the roads: low-rise neighbourhoods, with mid-
// and high-rise towers where the business districts are.
export function buildInfill(track, terrain, group, mats, r, obstacles, lots) {
  const T = MAP.terrain;
  const office = (mats.facades || []).slice(0, 5);
  const low = LOWRISE.map((f, k) => {
    const tex = makeFacadeTextures(500 + k, f);
    const m = new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.emissive, emissive: '#ffffff', emissiveIntensity: 0, roughnessMap: tex.rm, metalnessMap: tex.rm, roughness: 1, metalness: 1, envMapIntensity: 0.8 });
    mats.facades.push(m);
    return m;
  });
  const lowB = low.map(() => new GeoBuilder());
  const offB = office.map(() => new GeoBuilder());
  const roofB = new GeoBuilder();
  const padB = new GeoBuilder(); // concrete lot under each building, so the gaps read as streets
  // occupancy grid of everything already standing
  const G = 10, occ = new Set();
  const mark = (x, z, rad) => {
    for (let gx = Math.floor((x - rad) / G); gx <= Math.floor((x + rad) / G); gx++) for (let gz = Math.floor((z - rad) / G); gz <= Math.floor((z + rad) / G); gz++) occ.add(gx + ',' + gz);
  };
  const free = (x, z, rad) => {
    for (let gx = Math.floor((x - rad) / G); gx <= Math.floor((x + rad) / G); gx++) for (let gz = Math.floor((z - rad) / G); gz <= Math.floor((z + rad) / G); gz++) if (occ.has(gx + ',' + gz)) return false;
    return true;
  };
  for (const o of obstacles) mark(o.x, o.z, o.r ? o.r + 1 : Math.hypot(o.w, o.d) / 2 - 1);
  for (const l of lots || []) mark(l[0], l[1], l[2]);
  for (const [x, z, rad] of MAP.reserved) mark(x, z, rad + 6);
  const STEP = 37;
  for (let x = T.x0 + 100; x < T.x0 + T.size - 100; x += STEP) {
    for (let z = T.z0 + 100; z < T.z0 + T.size - 100; z += STEP) {
      const jx = x + (r() - 0.5) * 12, jz = z + (r() - 0.5) * 12;
      const nn = track.net.nearest(jx, jz, 11);
      if (!nn || nn.dist > 430) continue;
      const near = { dist: nn.dist, w: nn.road.width[nn.i], tx: nn.road.tx[nn.i], tz: nn.road.tz[nn.i] };
      const boost = MAP.towerBoost(jx, jz);
      const big = boost > 0.35 && r() < 0.75;
      const w = big ? 22 + r() * 14 : 14 + r() * 12, d = big ? 20 + r() * 12 : 13 + r() * 11;
      const rad = Math.hypot(w, d) / 2;
      if (near.dist < near.w * 0.5 + rad + 9 || track.net.edgeDist(jx, jz) < rad + 7) continue;
      if (MAP.inPark(jx, jz, rad + 6) || MAP.riverDist(jx, jz)[0] < rad + 8 || isWaterAt(jx, jz)) continue;
      const h0 = terrain.heightAt(jx, jz);
      if (Math.abs(h0 - 2) > 2.2 || terrain.slopeAt(jx, jz) > 0.12) continue;
      if (!free(jx, jz, rad)) continue;
      if (r() < 0.08) continue; // the odd empty lot
      const yaw = Math.atan2(near.tx, near.tz);
      const base = h0 - 1;
      if (big) {
        const h = MAP.buildingHeight(boost, r, 2);
        const k = Math.floor(r() * offB.length);
        offB[k].box(jx, base + h / 2, jz, w, h, d, yaw, FACADE_TILE[k]);
        roofB.box(jx + (r() - 0.5) * w * 0.3, base + h + 1.2, jz + (r() - 0.5) * d * 0.3, w * 0.35, 2.4, d * 0.35, yaw);
        if (h > 90) roofB.box(jx, base + h + 6, jz, 1, 12, 1, yaw);
        obstacles.push({ x: jx, z: jz, w, d, yaw, h: base + h });
      } else {
        const h = 6 + r() * 7 + boost * 18 + (r() < 0.12 ? 8 + r() * 10 : 0);
        const k = Math.floor(r() * lowB.length);
        lowB[k].box(jx, base + h / 2, jz, w, h, d, yaw, LOWRISE[k].tile);
        // rooftop water tank
        if (r() < 0.5) roofB.box(jx + (r() - 0.5) * w * 0.5, base + h + 1, jz + (r() - 0.5) * d * 0.5, 2.2, 2, 2.2, yaw);
        obstacles.push({ x: jx, z: jz, w, d, yaw, h: base + h });
      }
      padB.box(jx, h0 - 0.1, jz, w + 5, 0.4, d + 5, yaw, [6, 6]);
      mark(jx, jz, rad);
    }
  }
  const add = (b, m) => {
    if (!b.count) return;
    const mesh = new THREE.Mesh(b.build(false), m);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  };
  lowB.forEach((b, k) => add(b, low[k]));
  offB.forEach((b, k) => add(b, office[k]));
  add(roofB, new THREE.MeshStandardMaterial({ color: '#7d7a73', roughness: 0.9 }));
  const pad = new THREE.Mesh(padB.build(false), new THREE.MeshStandardMaterial({ color: '#a29f97', roughness: 0.95 }));
  pad.receiveShadow = true;
  group.add(pad);
}

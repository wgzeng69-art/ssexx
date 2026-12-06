import * as THREE from 'three';
import { sh } from './shared.js';

// Walk-in shops: some street-facing ground floors are real rooms behind a
// glass front with an open door. Far away each one is drawn like any other
// ground floor (instanced placeholders); within ~260 m its room, glass and
// fittings are built and the placeholder is hidden. On foot you can walk in
// through the door (see onFoot's hollow-building collision).

export const FLOOR = 4.0; // ground floor height (the room is under this)
const CEIL = 3.4; // inside ceiling
const NEAR = 260, FAR = 380, CELL = 200;

const PRODUCT = ['#d64541', '#f2c230', '#2d8a4b', '#1d5fa8', '#e8732a', '#f4f1ea', '#7b2cbf', '#13a8c4', '#c0392b', '#ffd23f', '#5bd12a'];
const BRAND = ['#c8312b', '#1d5fa8', '#2d8a4b', '#e8732a', '#f2c230', '#16324f', '#6b3a1f', '#d32f2f'];

const hash = (i) => {
  let x = (i * 2654435761) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; x = Math.imul(x, 3266489917) >>> 0; x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
};

// Room layout in the shop's own frame: t along the front, n outward from the
// building centre (front glass at n = half). Pure data, so the fittings'
// obstacles can be made at load time while meshes are built later.
export function shopLayout(s) {
  const { half, along, din, seed } = s;
  const nF = half, nB = half - din;
  const W = along * 2;
  const diner = hash(seed + 5) < 0.4;
  const items = []; // [t, n, y0, st, sn, h, color, solid, light]
  const doorW = 1.8;
  const doorT = Math.max(-along + 1.4, Math.min(along - 1.4, (hash(seed + 7) - 0.5) * W * 0.4));
  if (!diner) {
    // gondola shelves running front-to-back, a till by the door, fridges at the back
    const len = Math.min(din - 3.6, 6);
    const rows = Math.max(1, Math.floor((W - 3) / 2.3));
    for (let k = 0; k < rows; k++) {
      const t = -along + 1.9 + k * 2.3 + (W - 3 - (rows - 1) * 2.3) * 0.5 - 0.4;
      if (Math.abs(t - doorT) < 1.3 && len > 0) continue;
      if (len < 1.5) break;
      const n = nB + 1.9 + len / 2;
      items.push([t, n, 0, 0.6, len, 1.5, '#c9ccd0', true]);
      for (const side of [-1, 1]) for (let lv = 0; lv < 3; lv++) {
        const c = PRODUCT[Math.floor(hash(seed * 13 + k * 7 + lv * 3 + side) * PRODUCT.length)];
        items.push([t + side * 0.33, n, 0.25 + lv * 0.45, 0.08, len - 0.2, 0.32, c, false]);
      }
    }
    const tillT = doorT + (doorT > 0 ? -2.3 : 2.3);
    if (Math.abs(tillT) < along - 1) items.push([tillT, nF - 1.6, 0, 1.8, 0.7, 1.0, '#3a3f45', true]);
    // fridges along the back wall (lit)
    items.push([0, nB + 0.45, 0, W - 0.8, 0.7, 2.1, '#dfe9f2', true, true]);
    for (let k = 0; k < Math.floor((W - 1) / 1.2); k++) {
      const t = -along + 0.9 + k * 1.2;
      items.push([t, nB + 0.83, 0.3, 0.9, 0.04, 1.6, PRODUCT[Math.floor(hash(seed + k * 11) * PRODUCT.length)], false, false]);
    }
  } else {
    // counter and menu board at the back, tables in front
    items.push([0, nB + 1.4, 0, Math.min(W - 1.2, 6), 0.8, 1.05, '#6b3a1f', true]);
    items.push([0, nB + 1.4, 1.05, Math.min(W - 1.2, 6) + 0.1, 0.9, 0.06, '#e8e2d4', false]);
    items.push([0, nB + 0.15, 1.9, Math.min(W - 1.6, 5), 0.06, 1.0, '#fff3c4', false, true]);
    const nT = Math.max(0, Math.floor((din - 4.2) / 2.1));
    for (let r = 0; r < nT; r++) for (let k = 0; k < Math.floor((W - 1.6) / 2.4); k++) {
      const t = -along + 1.6 + k * 2.4, n = nF - 1.7 - r * 2.1;
      if (Math.abs(t - doorT) < 1.4 && r === 0) continue;
      items.push([t, n, 0.7, 0.9, 0.9, 0.06, '#f4f1ea', true]);
      items.push([t, n, 0, 0.12, 0.12, 0.7, '#3a3a3a', false]);
      for (const sd of [-1, 1]) items.push([t + sd * 0.75, n, 0, 0.45, 0.45, 0.45, '#c8312b', false]);
    }
  }
  return { items, doorT, doorW, diner, nF, nB };
}

export function createGlassShops(list, { group, ATLAS, SHOP, boxGeo }) {
  const N = list.length;
  if (!N) return { animate() {} };
  // ---------------------------------------------------- far placeholders
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const geo = boxGeo.clone();
  geo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(Float32Array.from(list, (s) => s.st), 1));
  const ground = new THREE.InstancedMesh(geo, ATLAS.inst, N);
  const strip = new THREE.InstancedMesh(boxGeo, SHOP, N);
  const mats = [];
  list.forEach((s, k) => {
    q.setFromAxisAngle(up, s.yaw);
    p.set(s.x, s.y0 - 0.8, s.z); sc.set(s.w, s.fl + 0.8, s.d); m4.compose(p, q, sc);
    ground.setMatrixAt(k, m4);
    const fx = s.x + s.nx * (s.half + 0.14), fz = s.z + s.nz * (s.half + 0.14);
    q.setFromAxisAngle(up, Math.atan2(s.nx, s.nz));
    p.set(fx, s.y0, fz); sc.set(s.along * 2 - 0.5, 3.5, 0.24); m4.compose(p, q, sc);
    strip.setMatrixAt(k, m4);
    mats.push([ground.instanceMatrix.array.slice(k * 16, k * 16 + 16), strip.instanceMatrix.array.slice(k * 16, k * 16 + 16)]);
  });
  for (const m of [ground, strip]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); group.add(m); }
  const hideAt = (k, hide) => {
    for (const [im, j] of [[ground, 0], [strip, 1]]) {
      if (hide) im.instanceMatrix.array.fill(0, k * 16, k * 16 + 16);
      else im.instanceMatrix.array.set(mats[k][j], k * 16);
      im.instanceMatrix.needsUpdate = true;
    }
  };

  // ---------------------------------------------------- near rooms
  const roomMat = sh('glassShops:roomMat', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 }));
  const lightMat = sh('glassShops:lightMat', () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  const glassMat = sh('glassShops:glassMat', () => new THREE.MeshStandardMaterial({ color: '#a9cbe0', transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide }));
  const cells = new Map();
  list.forEach((s, k) => {
    const key = Math.floor(s.x / CELL) + ':' + Math.floor(s.z / CELL);
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { cx: (Math.floor(s.x / CELL) + 0.5) * CELL, cz: (Math.floor(s.z / CELL) + 0.5) * CELL, shops: [], g: null }));
    c.shops.push(k);
  });

  const build = (c) => {
    const R = { p: [], n: [], c: [] }, Lt = { p: [], n: [], c: [] }, G = { p: [], n: [], c: [] };
    const col = new THREE.Color();
    for (const k of c.shops) {
      const s = list[k], L = s.layout;
      const cs = Math.cos(s.yaw), sn = Math.sin(s.yaw);
      // (t, n) -> obstacle-local (lx, lz) -> world
      const toL = (t, n) => (s.a ? [n * s.a, t] : [t, n * s.b]);
      const W = (lx, lz) => [s.x + lx * cs + lz * sn, s.z - lx * sn + lz * cs];
      const nrm = (nx, nz) => [nx * cs + nz * sn, -nx * sn + nz * cs];
      // axis-aligned box in (t, n): centre t, n, bottom y0 (above floor), sizes st, sn, h
      const box = (B, t, n, y0, st, snn, h, color) => {
        col.set(color);
        const [lx, lz] = toL(t, n);
        const [sx, sz] = s.a ? [snn, st] : [st, snn];
        const hx = sx / 2, hz = sz / 2, ya = s.y0 + y0, yb = ya + h;
        const faces = [
          [[1, 0, 0], [[hx, ya, -hz], [hx, yb, -hz], [hx, yb, hz], [hx, ya, hz]]],
          [[-1, 0, 0], [[-hx, ya, hz], [-hx, yb, hz], [-hx, yb, -hz], [-hx, ya, -hz]]],
          [[0, 0, 1], [[hx, ya, hz], [hx, yb, hz], [-hx, yb, hz], [-hx, ya, hz]]],
          [[0, 0, -1], [[-hx, ya, -hz], [-hx, yb, -hz], [hx, yb, -hz], [hx, ya, -hz]]],
          [[0, 1, 0], [[-hx, yb, -hz], [-hx, yb, hz], [hx, yb, hz], [hx, yb, -hz]]],
          [[0, -1, 0], [[-hx, ya, hz], [-hx, ya, -hz], [hx, ya, -hz], [hx, ya, hz]]],
        ];
        for (const [[fx, fy, fz], v] of faces) {
          const [wnx, wnz] = nrm(fx, fz);
          for (const ix of [0, 1, 2, 0, 2, 3]) {
            const [vx, vy, vz] = v[ix];
            const [wx, wz] = W(lx + vx, lz + vz);
            B.p.push(wx, vy, wz); B.n.push(wnx, fy, wnz); B.c.push(col.r, col.g, col.b);
          }
        }
      };
      // a vertical glass pane in the front plane from t0 to t1
      const pane = (t0, t1, y0, y1, n) => {
        const [ax, az] = W(...toL(t0, n)), [bx, bz] = W(...toL(t1, n));
        const [wnx, wnz] = nrm(...(s.a ? [s.a, 0] : [0, s.b]));
        const Y0 = s.y0 + y0, Y1 = s.y0 + y1;
        const v = [[ax, Y0, az], [bx, Y0, bz], [bx, Y1, bz], [ax, Y1, az]];
        for (const ix of [0, 1, 2, 0, 2, 3]) { G.p.push(...v[ix]); G.n.push(wnx, 0, wnz); G.c.push(1, 1, 1); }
      };
      const { nF, nB, doorT, doorW, items } = L;
      const al = s.along, fl = s.fl;
      const wallC = s.wall, brand = BRAND[Math.floor(hash(s.seed + 3) * BRAND.length)];
      const depth = nF - nB;
      box(R, 0, (nF + nB) / 2, -0.05, al * 2, depth, 0.08, '#d8d3c8'); // floor
      for (let tq = -al + 1.2; tq < al - 0.6; tq += 1.2) box(R, tq, (nF + nB) / 2, 0.031, 0.03, depth - 0.2, 0.005, '#bdb6a8'); // tile joints
      box(R, 0, (nF + nB) / 2, CEIL, al * 2, depth, fl - CEIL, '#ecebe6'); // ceiling + slab
      if (s.roof) box(R, 0, (nF + nB) / 2, fl, al * 2 + 0.2, depth + 0.2, 0.25, '#8f8b84');
      for (const sd of [-1, 1]) box(R, sd * (al - 0.1), (nF + nB) / 2, 0, 0.2, depth, fl, wallC);
      box(R, 0, nB + 0.1, 0, al * 2 - 0.4, 0.2, CEIL, brand);
      // front: fascia, top frame, kick plate, mullions, glass with a door gap
      box(R, 0, nF - 0.1, 3.15, al * 2, 0.22, fl - 3.15, '#2b2f35');
      box(R, 0, nF - 0.08, 0, al * 2, 0.16, 0.22, '#30343a');
      const d0 = doorT - doorW / 2, d1 = doorT + doorW / 2;
      const posts = [-al + 0.1, d0, d1, al - 0.1];
      for (let tq = -al + 1.7; tq < al - 0.8; tq += 1.6) if (tq < d0 - 0.5 || tq > d1 + 0.5) posts.push(tq);
      for (const tq of posts) box(R, tq, nF - 0.06, 0, 0.09, 0.14, 3.15, '#30343a');
      box(R, doorT, nF - 0.06, 2.45, doorW, 0.14, 0.12, '#30343a');
      const edges = [-al + 0.15, ...posts.filter((t) => t > -al + 0.2 && t < al - 0.2).sort((a, b) => a - b), al - 0.15];
      for (let e = 0; e < edges.length - 1; e++) {
        const t0 = edges[e] + 0.045, t1 = edges[e + 1] - 0.045;
        if (t0 >= d0 - 0.05 && t1 <= d1 + 0.05) { pane(t0, t1, 2.51, 3.15, nF - 0.06); continue; } // over the door
        if (t1 - t0 > 0.05) pane(t0, t1, 0.22, 3.15, nF - 0.06);
      }
      // the door, swung open inside
      {
        const [ax, az] = W(...toL(d1 - 0.05, nF - 0.1)), [bx, bz] = W(...toL(d1 - 0.12, nF - 0.1 - doorW * 0.48));
        const v = [[ax, s.y0 + 0.02, az], [bx, s.y0 + 0.02, bz], [bx, s.y0 + 2.4, bz], [ax, s.y0 + 2.4, az]];
        for (const ix of [0, 1, 2, 0, 2, 3]) { G.p.push(...v[ix]); G.n.push(0, 0, 1); G.c.push(1, 1, 1); }
      }
      // ceiling lights
      for (let tq = -al + 1.6; tq < al - 1; tq += 2.6) for (let nq = nB + 1.5; nq < nF - 0.8; nq += 2.6) box(Lt, tq, nq, CEIL - 0.04, 1.2, 0.3, 0.04, '#fff6dc');
      for (const it of items) box(it[8] ? Lt : R, it[0], it[1], it[2], it[3], it[4], it[5], it[6]);
      hideAt(k, true);
    }
    const g = new THREE.Group();
    const mk = (B, mat, shadow) => {
      if (!B.p.length) return;
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3));
      bg.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3));
      bg.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3));
      const m = new THREE.Mesh(bg, mat);
      m.castShadow = shadow; m.receiveShadow = shadow;
      g.add(m);
    };
    mk(R, roomMat, true); mk(Lt, lightMat, false); mk(G, glassMat, false);
    g.children.forEach((m) => { if (m.material === glassMat) m.renderOrder = 2; });
    group.add(g);
    c.g = g;
  };
  const drop = (c) => {
    group.remove(c.g);
    c.g.traverse((m) => m.geometry && m.geometry.dispose());
    c.g = null;
    for (const k of c.shops) hideAt(k, false);
  };

  let tick = 0;
  return {
    count: N,
    animate(dt, cam) {
      if (!cam || (tick -= dt) > 0) return;
      tick = 0.4;
      let built = 0;
      for (const c of cells.values()) {
        const d = Math.hypot(c.cx - cam.x, c.cz - cam.z) - CELL * 0.7;
        if (c.g && d > FAR) drop(c);
        else if (!c.g && d < NEAR && built < 2) { build(c); built++; }
      }
    },
  };
}

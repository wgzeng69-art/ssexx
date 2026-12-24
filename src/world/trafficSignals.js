import * as THREE from 'three';
import { GeoBuilder } from './geomUtil.js';

// Traffic lights at the signalised junctions found by CityNet._signals:
// a pole on the kerb at each stop line with a mast arm over the lanes, a
// signal head on the arm and a second one low on the pole, plus painted
// stop lines and zebra crossings. The lamps follow net.sigState.
const TILE = 600;
const LENS = [['#ff2a1a', '#3a0e0b'], ['#ffb21a', '#3a2a0b'], ['#2aff6a', '#0b3a1a']];

export function buildSignals(net, group, chunks, obstacles, animate) {
  if (!net.signals || !net.signals.length) return;
  const tiles = new Map();
  const T = (x, z) => {
    const k = Math.floor(x / TILE) + ':' + Math.floor(z / TILE);
    let t = tiles.get(k);
    if (!t) tiles.set(k, (t = { cx: (Math.floor(x / TILE) + 0.5) * TILE, cz: (Math.floor(z / TILE) + 0.5) * TILE, pole: [], arm: [], head: [], paint: new GeoBuilder() }));
    return t;
  };
  const quad = (b, cx, y, cz, ax, az, ha, bx, bz, hb) => {
    // rectangle centred on c, half extent ha along a, hb along b
    const n = b.count;
    b.vert(cx - ax * ha - bx * hb, y, cz - az * ha - bz * hb, 0, 0);
    b.vert(cx + ax * ha - bx * hb, y, cz + az * ha - bz * hb, 1, 0);
    b.vert(cx - ax * ha + bx * hb, y, cz - az * ha + bz * hb, 0, 1);
    b.vert(cx + ax * ha + bx * hb, y, cz + az * ha + bz * hb, 1, 1);
    // keep the face up whichever way a x b points
    if (ax * bz - az * bx < 0) b.quad(n, n + 1, n + 3, n + 2); else b.quad(n, n + 2, n + 3, n + 1);
  };

  let nHeads = 0;
  for (const sig of net.signals) {
    for (const a of sig.arms) {
      const rd = a.rd;
      // ---- zebra crossing across the whole arm
      {
        const i = a.iWalk, w = rd.width[i], y = rd.py[i] + 0.05;
        const t = T(rd.px[i], rd.pz[i]);
        for (let u = -w / 2 + 0.6; u <= w / 2 - 0.5; u += 1.1) {
          quad(t.paint, rd.px[i] + rd.rx[i] * u, y, rd.pz[i] + rd.rz[i] * u, rd.rx[i], rd.rz[i], 0.28, rd.tx[i], rd.tz[i], 1.5);
        }
      }
      if (!a.inbound) continue;
      const i = a.iStop, w = rd.width[i], y = rd.py[i] + 0.05, dir = a.dir;
      const t = T(rd.px[i], rd.pz[i]);
      // ---- stop line across the inbound lanes
      const u0 = rd.oneway ? -w / 2 + 0.3 : 0.25 * dir, u1 = rd.oneway ? w / 2 - 0.3 : (w / 2 - 0.3) * dir;
      const um = (u0 + u1) / 2, uh = Math.abs(u1 - u0) / 2;
      quad(t.paint, rd.px[i] + rd.rx[i] * um, y, rd.pz[i] + rd.rz[i] * um, rd.rx[i], rd.rz[i], uh, rd.tx[i], rd.tz[i], 0.25);
      // ---- pole on the kerb at the stop line (right of the traffic)
      const side = rd.oneway ? 1 : dir;
      const off = w / 2 + Math.min(1.2, (rd.walk || 0.8) * 0.4 + 0.3);
      const px = rd.px[i] + rd.rx[i] * off * side, pz = rd.pz[i] + rd.rz[i] * off * side;
      if (net.roadNear(px, pz, 0.3, rd.id)) continue;
      const py = rd.py[i] + (rd.walk ? 0.2 : 0);
      const ux = -rd.rx[i] * side, uz = -rd.rz[i] * side; // toward the lanes
      const reach = Math.min(rd.oneway ? w * 0.6 : w * 0.35, 7.5) + (off - w / 2);
      const face = Math.atan2(-rd.tx[i] * dir, -rd.tz[i] * dir);
      t.pole.push([px, py, pz, 6.4]);
      t.arm.push([px, py + 6.1, pz, Math.atan2(-uz, ux), reach]);
      t.head.push([px + ux * reach * 0.85, py + 5.45, pz + uz * reach * 0.85, face, sig.id, a.ph]);
      t.head.push([px + ux * 0.25, py + 3.1, pz + uz * 0.25, face, sig.id, a.ph]);
      nHeads += 2;
      obstacles.push({ x: px, z: pz, r: 0.2, y0: py });
    }
  }

  // ---- meshes
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 1, 8);
  poleGeo.translate(0, 0.5, 0);
  const armGeo = new THREE.BoxGeometry(1, 0.13, 0.13);
  armGeo.translate(0.5, 0, 0);
  const headGeo = (() => {
    const b = new THREE.BoxGeometry(0.42, 1.12, 0.3);
    const back = new THREE.BoxGeometry(0.62, 1.32, 0.04); back.translate(0, 0, -0.16);
    const parts = [b, back];
    for (let k = 0; k < 3; k++) {
      const v = new THREE.BoxGeometry(0.3, 0.03, 0.18); v.translate(0, 0.5 - k * 0.36, 0.24);
      parts.push(v);
    }
    return mergeGeos(parts);
  })();
  const lensGeo = new THREE.CircleGeometry(0.12, 14);
  lensGeo.translate(0, 0, 0.152);
  const metal = new THREE.MeshStandardMaterial({ color: '#3c4147', roughness: 0.55, metalness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({ color: '#1b1d1f', roughness: 0.6, metalness: 0.2 });
  const lensMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  const paintMat = new THREE.MeshStandardMaterial({ color: '#e9e8e1', roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const lensOn = LENS.map(([on]) => new THREE.Color(on)), lensOff = LENS.map(([, off]) => new THREE.Color(off));
  const live = []; // { g, heads, lenses[3], state[] }
  for (const t of tiles.values()) {
    const g = new THREE.Group();
    g.userData.center = new THREE.Vector2(t.cx, t.cz);
    g.userData.half = TILE / 2;
    g.userData.range = 1200;
    if (t.paint.count) { const m = new THREE.Mesh(t.paint.build(true), paintMat); m.receiveShadow = true; m.renderOrder = 1; g.add(m); }
    if (t.pole.length) {
      const im = new THREE.InstancedMesh(poleGeo, metal, t.pole.length);
      t.pole.forEach(([x, y, z, h], n) => { p.set(x, y, z); q.identity(); sc.set(1, h, 1); m4.compose(p, q, sc); im.setMatrixAt(n, m4); });
      im.castShadow = true; im.computeBoundingSphere(); g.add(im);
      const am = new THREE.InstancedMesh(armGeo, metal, t.arm.length);
      t.arm.forEach(([x, y, z, yaw, len], n) => { p.set(x, y, z); q.setFromAxisAngle(up, yaw); sc.set(len, 1, 1); m4.compose(p, q, sc); am.setMatrixAt(n, m4); });
      am.castShadow = true; am.computeBoundingSphere(); g.add(am);
      const hm = new THREE.InstancedMesh(headGeo, headMat, t.head.length);
      const lenses = [0, 1, 2].map(() => new THREE.InstancedMesh(lensGeo, lensMat, t.head.length));
      t.head.forEach(([x, y, z, yaw], n) => {
        q.setFromAxisAngle(up, yaw); sc.set(1, 1, 1);
        p.set(x, y, z); m4.compose(p, q, sc); hm.setMatrixAt(n, m4);
        for (let k = 0; k < 3; k++) {
          p.set(x, y + 0.36 - k * 0.36, z); m4.compose(p, q, sc); lenses[k].setMatrixAt(n, m4);
          lenses[k].setColorAt(n, lensOff[k]);
        }
      });
      hm.castShadow = true; hm.computeBoundingSphere(); g.add(hm);
      for (const l of lenses) { l.computeBoundingSphere(); g.add(l); }
      live.push({ g, heads: t.head, lenses, state: new Int8Array(t.head.length).fill(-1) });
    }
    if (g.children.length) { group.add(g); chunks.push(g); }
  }

  let acc = 0;
  animate.push((dt) => {
    net.sigT += dt;
    acc += dt;
    if (acc < 0.1) return;
    acc = 0;
    for (const L of live) {
      if (!L.g.visible) continue;
      let dirty = false;
      L.heads.forEach((h, n) => {
        const s = net.sigState(h[4], h[5]);
        if (s === L.state[n]) return;
        L.state[n] = s;
        dirty = true;
        for (let k = 0; k < 3; k++) {
          const lit = (s === 0 && k === 2) || (s === 1 && k === 1) || (s === 2 && k === 0);
          L.lenses[k].setColorAt(n, col.copy(lit ? lensOn[k] : lensOff[k]));
        }
      });
      if (dirty) for (const l of L.lenses) l.instanceColor.needsUpdate = true;
    }
  });
  console.log(`signals: ${net.signals.length} junctions, ${nHeads} heads`);
}

function mergeGeos(list) {
  const pos = [], nor = [], idx = [];
  let base = 0;
  for (const g0 of list) {
    const g = g0.index ? g0 : g0;
    const P = g.attributes.position.array, Nn = g.attributes.normal.array;
    for (let k = 0; k < P.length; k++) { pos.push(P[k]); nor.push(Nn[k]); }
    const I = g.index.array;
    for (let k = 0; k < I.length; k++) idx.push(I[k] + base);
    base += P.length / 3;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

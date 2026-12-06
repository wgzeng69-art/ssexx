import * as THREE from 'three';
import { GeoBuilder } from './geomUtil.js';

// Geometry for a real city's streets, cut into square tiles so the
// renderer can skip what is out of view or far away:
//  - asphalt ribbons (lane markings from the shared road texture)
//  - kerbed sidewalks on ground streets, broken at junctions
//  - flyovers: deck slab, parapets and pillars; river bridges likewise
//  - plain asphalt patches over junctions
const TILE = 600;

// opt (streaming one tile at a time): `want(key)` limits the output to
// those tiles, `roads` and `patches` to what touches them.
export const tileKey = (x, z) => Math.floor(x / TILE) + ':' + Math.floor(z / TILE);
export const ROAD_TILE = TILE;
export function buildCityRoads(net, group, roadMat, walkMat, concMat, obstacles, opt = {}) {
  const tiles = new Map(), want = opt.want;
  // with opt.box, per-sample work is limited to samples in [x0, z0, x1, z1]
  const box = opt.box;
  let trash = null; // what falls outside the wanted tiles is built into this and dropped
  const T = (x, z) => {
    const k = Math.floor(x / TILE) + ':' + Math.floor(z / TILE);
    if (want && !want(k)) return trash || (trash = { road: new GeoBuilder(), walk: new GeoBuilder(), conc: new GeoBuilder() });
    let t = tiles.get(k);
    if (!t) tiles.set(k, (t = { k, cx: (Math.floor(x / TILE) + 0.5) * TILE, cz: (Math.floor(z / TILE) + 0.5) * TILE, road: new GeoBuilder(), walk: new GeoBuilder(), conc: new GeoBuilder() }));
    return t;
  };
  const pillars = [];

  for (const rd of opt.roads || net.roads) {
    const N = rd.N, keep = rd.keep;
    const w0 = rd.width[0];
    // which part of the 4-lane texture to use
    let u0 = 0, u1 = 1;
    if (rd.oneway) { u0 = 0.04; u1 = 0.46; } else if (w0 < 9.5) { u0 = 0.25; u1 = 0.75; }
    const deck = rd.elevated || rd.waterBridge;
    const walkW = rd.walk;
    const ks = [];
    for (let i = 0; i < N; i++) if (keep[i]) ks.push(i);
    const inB = box ? (i) => rd.px[i] > box[0] && rd.px[i] < box[2] && rd.pz[i] > box[1] && rd.pz[i] < box[3] : () => true;
    // ---- ribbon, segment by segment into the tile of its midpoint
    for (let q = 0; q < ks.length - 1; q++) {
      const i = ks[q], j = ks[q + 1];
      if (!inB(i) && !inB(j)) continue;
      const t = T((rd.px[i] + rd.px[j]) / 2, (rd.pz[i] + rd.pz[j]) / 2);
      const b = t.road, base = b.count;
      for (const k of [i, j]) {
        const hw = rd.width[k] * 0.5, y = rd.py[k] + 0.015, v = rd.s[k] / 24;
        b.vert(rd.px[k] - rd.rx[k] * hw, y, rd.pz[k] - rd.rz[k] * hw, u0, v);
        b.vert(rd.px[k] + rd.rx[k] * hw, y, rd.pz[k] + rd.rz[k] * hw, u1, v);
      }
      b.quad(base, base + 1, base + 3, base + 2);
    }
    // ---- sides: parapets on decks (with a retaining wall down to the
    // ground on low ramps), kerbed pavement on ground streets
    const deckAt = (i) => rd.waterBridge || (rd.elevated && !rd.approach) || rd.py[i] > net.roadY + 0.3;
    // low deck samples with a street running underneath: no retaining wall
    // there (it would box in the street below), just the deck edge
    const over = new Uint8Array(N);
    if (rd.elevated && !rd.waterBridge) for (let i = 0; i < N; i++) {
      if (!inB(i)) continue;
      const h = rd.py[i] - net.roadY;
      if (h > 0.3 && h < 5 && net.roadBelow(rd.px[i], rd.pz[i], rd.width[i] * 0.5 + 1, rd.id, rd.py[i] - 1.5)) over[i] = 1;
    }
    for (let i = 0; i < N; i++) if (over[i]) { if (i > 0) over[i - 1] |= 2; if (i < N - 1) over[i + 1] |= 2; }
    const deckProf = (i) => {
      const h = rd.py[i] - net.roadY, bot = h < 5 && !rd.waterBridge && !over[i] ? -(h + 0.4) : -1.3;
      return [[0, 0], [0, 1.05], [0.35, 1.05], [0.35, bot]];
    };
    const wy = 0.2 + (rd.id % 3) * 0.004;
    rd.walkH = wy;
    const walkProf = [[0, 0], [0, wy - 0.02], [0.1, wy], [walkW, wy], [walkW + 0.1, -0.9]];
    const plainProf = [[0, 0], [1.2, -0.05], [2.5, -0.9]];
    // (kept across tile builds: each tile fills in its own samples)
    if (!rd.par) rd.par = new Uint8Array(N); // parapet bits per sample: 1 left, 2 right
    if (!rd.kerb) rd.kerb = new Uint8Array(N); // pavement built, same bits (pedestrians keep to these)
    for (const side of [-1, 1]) {
      const flush = (a, b, mode) => {
        if (b - a < 1) return;
        const builder = mode === 1 && walkW ? 'walk' : 'conc';
        const prof = mode === 2 ? deckProf : walkW ? walkProf : plainProf;
        // the run's kept samples, split where the tile changes
        let idx = [a];
        for (let i = a + 1; i < b; i++) if (keep[i]) idx.push(i);
        idx.push(b);
        let s0 = 0;
        for (let q = 1; q < idx.length; q++) {
          const ta = T(rd.px[idx[s0]], rd.pz[idx[s0]]), tb = T(rd.px[idx[q]], rd.pz[idx[q]]);
          if (ta !== tb || q === idx.length - 1) { sweep(ta[builder], rd, idx.slice(s0, q + 1), side, prof); s0 = q; }
        }
      };
      // mode per sample: 0 open (junction / another street), 1 ground, 2 deck
      let runStart = -1, runMode = 0;
      for (let i = 0; i <= N; i++) {
        let mode = 0;
        if (i < N && inB(i)) {
          const dk = deckAt(i);
          let open = false;
          if (!dk) {
            // the pavement runs on until it would land on another street's
            // carriageway (the crossing street at a junction, the other half of
            // a dual carriageway, a ramp), so corners keep their sidewalk
            for (const f of [0.08, 0.55, 1]) {
              const lat = (rd.width[i] * 0.5 + Math.max(1.2, walkW) * f) * side;
              if (net.roadNear(rd.px[i] + rd.rx[i] * lat, rd.pz[i] + rd.rz[i] * lat, 0.25, rd.id)) { open = true; break; }
            }
          }
          if (dk) {
            // two decks side by side at the same height: no wall between them
            const lat = (rd.width[i] * 0.5 + 0.6) * side;
            open = !!net.deckNear(rd.px[i] + rd.rx[i] * lat, rd.pz[i] + rd.rz[i] * lat, rd.py[i], 0.2, rd.id);
          }
          mode = open ? 0 : dk ? 2 : 1;
          if (mode === 2) rd.par[i] |= side < 0 ? 1 : 2;
          if (mode === 1 && walkW) rd.kerb[i] |= side < 0 ? 1 : 2;
        }
        if (mode !== runMode) {
          if (runMode) flush(runStart, mode ? i : i - 1, runMode);
          runStart = i; runMode = mode;
        }
      }
    }
    // ---- deck underside and pillars
    if (deck || rd.approach) {
      for (let q = 0; q < ks.length - 1; q++) {
        const i = ks[q], j = ks[q + 1];
        if (!inB(i) && !inB(j)) continue;
        if (!rd.waterBridge && rd.py[i] - net.roadY < 5 && rd.py[j] - net.roadY < 5 && !over[i] && !over[j]) continue;
        const t = T(rd.px[i], rd.pz[i]), b = t.conc, base = b.count;
        for (const k of [i, j]) {
          const hw = rd.width[k] * 0.5 + 0.35, y = rd.py[k] - 1.3;
          b.vert(rd.px[k] + rd.rx[k] * hw, y, rd.pz[k] + rd.rz[k] * hw, 0, rd.s[k] * 0.1, 0, -1, 0);
          b.vert(rd.px[k] - rd.rx[k] * hw, y, rd.pz[k] - rd.rz[k] * hw, 3, rd.s[k] * 0.1, 0, -1, 0);
        }
        b.quad(base, base + 1, base + 3, base + 2);
      }
      const every = rd.waterBridge ? 45 : 32;
      for (let s = every * 0.5; s < rd.length - 10; s += every) {
        let i = 0;
        while (i < N - 1 && rd.s[i] < s) i++;
        if (want && !want(tileKey(rd.px[i], rd.pz[i]))) continue;
        const top = rd.py[i] - 1.3;
        if (top - net.roadY < 3.7 && !rd.waterBridge) continue;
        // keep pillars off every street underneath (ramps still at ground
        // level count, they are flagged elevated), across the pillar's width
        const pw = Math.min(rd.width[i] * 0.55, 7);
        if (!rd.waterBridge) {
          let hit = false;
          for (const f of [-0.5, 0, 0.5]) {
            const x = rd.px[i] + rd.rx[i] * pw * f, z = rd.pz[i] + rd.rz[i] * pw * f;
            const o = net.roadBelow(x, z, 1.2, rd.id, top - 0.5);
            if (o) { hit = true; break; }
          }
          if (hit) continue;
        }
        const yaw = Math.atan2(rd.tx[i], rd.tz[i]);
        pillars.push([rd.px[i], rd.pz[i], top, yaw, pw]);
        obstacles.push({ x: rd.px[i], z: rd.pz[i], w: pw, d: 1.6, yaw, top });
      }
    }
  }
  // ---- junction patches
  for (const [x, z, r, y] of opt.patches || net.patches) {
    const b = T(x, z).road, c = b.count, seg = 12;
    b.vert(x, y + 0.03, z, 0.31, 0.05);
    for (let k = 0; k <= seg; k++) {
      const a = k / seg * Math.PI * 2;
      b.vert(x + Math.cos(a) * r, y + 0.03, z + Math.sin(a) * r, 0.31, 0.05);
    }
    for (let k = 0; k < seg; k++) b.tri(c, c + 2 + k, c + 1 + k);
  }

  const chunks = [];
  for (const t of tiles.values()) {
    const g = new THREE.Group();
    g.userData.center = new THREE.Vector2(t.cx, t.cz);
    g.userData.half = TILE / 2;
    if (t.road.count) { const m = new THREE.Mesh(t.road.build(true), roadMat); m.receiveShadow = true; g.add(m); }
    if (t.walk.count) { const m = new THREE.Mesh(t.walk.build(true), walkMat); m.receiveShadow = true; g.add(m); }
    if (t.conc.count) { const m = new THREE.Mesh(t.conc.build(true), concMat); m.receiveShadow = true; m.castShadow = true; g.add(m); }
    group.add(g);
    chunks.push(g);
  }
  if (pillars.length) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(geo, concMat, pillars.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    pillars.forEach(([x, z, top, yaw, w], n) => {
      const bot = net.roadY - 2;
      p.set(x, bot, z); q.setFromAxisAngle(up, yaw); s.set(w, top - bot, 1.6);
      m4.compose(p, q, s); im.setMatrixAt(n, m4);
    });
    im.castShadow = true;
    group.add(im);
  }
  return { chunks };
}

// profile sweep along the listed samples of one side of a road
function sweep(gb, rd, idx, side, profile) {
  const P = typeof profile === 'function' ? profile : () => profile;
  const m = P(idx[0]).length;
  const base = gb.count;
  for (const i of idx) {
    const prof = P(i);
    const hw = rd.width[i] * 0.5;
    const rx = rd.rx[i] * side, rz = rd.rz[i] * side;
    let u = 0;
    for (let k = 0; k < m; k++) {
      const [px, py] = prof[k];
      if (k) u += Math.hypot(px - prof[k - 1][0], py - prof[k - 1][1]);
      const lat = hw + px;
      const pa = prof[Math.max(0, k - 1)], pb = prof[Math.min(m - 1, k + 1)];
      let nx = -(pb[1] - pa[1]), ny = pb[0] - pa[0];
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      gb.vert(rd.px[i] + rx * lat, rd.py[i] + py, rd.pz[i] + rz * lat, u * 0.5, rd.s[i] * 0.25, rx * nx, ny, rz * nx);
    }
  }
  for (let j = 0; j < idx.length - 1; j++) {
    for (let k = 0; k < m - 1; k++) {
      const p0 = base + j * m + k, p1 = p0 + 1, p2 = p0 + m, p3 = p2 + 1;
      if (side > 0) gb.quad(p0, p2, p3, p1); else gb.quad(p0, p1, p3, p2);
    }
  }
}

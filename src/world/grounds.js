// The open ground of a real campus: driveways from gate to gate, walkways to
// every building, a car park, garden plazas, lamps, benches, flower beds and
// planting on lawns. The map data has none of this, so the layout is invented;
// it is worked out once per school and always comes out the same.
import * as THREE from 'three';
import { makeLightPoolTexture } from '../render/textures.js';

const ROAD_W = 5.5, WALK_W = 2.8, CELL = 2;
const CONC = '#a39e93', WOOD = '#8a5c34', STEEL = '#3b3f45', LEAF = ['#3f6b35', '#4b7a3c', '#365e2e'], BLOOM = ['#d8453e', '#e9b830', '#e87fae', '#f2f0e6', '#8a5cc0'];

// g: { free, inside, NI, NJ, hu, hv, find, take } — 1 m grids over the campus frame
export function planGrounds(P, g, R) {
  const { free, inside, NI, NJ, hu, hv } = g;
  const at = (grid, u, v) => { const i = Math.floor(u + hu), j = Math.floor(v + hv); return i >= 0 && j >= 0 && i < NI && j < NJ ? grid[j * NI + i] : 0; };
  const G = { roads: [], walks: [], parks: [], gardens: [], lamps: [], benches: [], beds: [], hedges: [], shrubs: [] };
  P.grounds = G;
  const gate = P.gate;

  // ---- a car park near the main gate, gardens in the biggest open spaces
  for (const [L, W, rot] of [[36, 17, 0], [36, 17, 1], [23, 17, 0], [23, 17, 1]]) {
    const wu = rot ? W : L, wv = rot ? L : W;
    const c = g.find(wu + 3, wv + 3, (u, v) => -Math.hypot(u - gate.u, v - gate.v));
    if (!c) continue;
    const A = rot ? [0, 1] : [1, 0], e = [1, -1].map((s) => [c[0] + A[0] * s * L / 2, c[1] + A[1] * s * L / 2, s]).sort((a, b) => Math.hypot(a[0] - gate.u, a[1] - gate.v) - Math.hypot(b[0] - gate.u, b[1] - gate.v))[0];
    G.parks.push({ c, A, B: [-A[1], A[0]], L, W, door: [e[0], e[1]], out: [e[0] + A[0] * e[2] * 2.5, e[1] + A[1] * e[2] * 2.5] });
    g.take(c[0], c[1], wu, wv, 0.5);
    break;
  }
  for (let k = 0; k < 4; k++) {
    const c = g.find(24, 24, (u, v) => -Math.hypot(u, v)) || (k ? null : g.find(17, 17, (u, v) => -Math.hypot(u, v)));
    if (!c) break;
    G.gardens.push({ c, r: at(free, c[0] + 11, c[1]) && at(free, c[0], c[1] + 11) && at(free, c[0] - 11, c[1]) && at(free, c[0], c[1] - 11) ? 10 : 7, kind: k % 2 });
    g.take(c[0], c[1], 24, 24, 14);
  }

  // ---- coarse grid for finding ways, with the distance to the nearest building
  const ni = Math.ceil(2 * hu / CELL), nj = Math.ceil(2 * hv / CELL), D = new Float32Array(ni * nj);
  const cu = (i) => -hu + (i + 0.5) * CELL, cv = (j) => -hv + (j + 0.5) * CELL;
  const solid = [...P.blocks.filter((b) => b.k !== 'roof'), ...P.fields, ...P.pools, ...G.parks];
  const canteen = P.canteen;
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    const u = cu(i), v = cv(j);
    let ok = at(inside, u, v);
    if (ok) for (const b of solid) {
      const du = u - b.c[0], dv = v - b.c[1];
      if (Math.abs(du * b.A[0] + dv * b.A[1]) < b.L / 2 + 1 && Math.abs(du * b.B[0] + dv * b.B[1]) < b.W / 2 + 1) { ok = 0; break; }
    }
    if (ok && canteen && Math.abs(u - canteen.c[0]) < canteen.wu / 2 + 1 && Math.abs(v - canteen.c[1]) < canteen.wv / 2 + 1) ok = 0;
    if (ok && Math.hypot(u - P.flag[0], v - P.flag[1]) < 3) ok = 0;
    if (ok && G.gardens.some((q) => Math.hypot(u - q.c[0], v - q.c[1]) < 4)) ok = 0;
    D[j * ni + i] = ok ? 99 : 0;
  }
  const all = P.blocks.concat(P.fields, P.pools, G.parks);
  free.fill(0);
  const hard = new Uint8Array(NI * NJ); // where lamps and benches may stand: paving round the buildings too
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
    const u = -hu + i + 0.5, v = -hv + j + 0.5;
    if (!inside[j * NI + i] || Math.hypot(u - P.flag[0], v - P.flag[1]) < 5 || Math.hypot(u - gate.u, v - gate.v) < 9) continue;
    if (canteen && Math.abs(u - canteen.c[0]) < canteen.wu / 2 + 3 && Math.abs(v - canteen.c[1]) < canteen.wv / 2 + 3) continue;
    if (G.gardens.some((q) => Math.hypot(u - q.c[0], v - q.c[1]) < q.r + 1.5)) continue;
    let gap = 9; // metres to the nearest building, pitch, pool or car park
    for (const b of all) gap = Math.min(gap, Math.max(Math.abs((u - b.c[0]) * b.A[0] + (v - b.c[1]) * b.A[1]) - b.L / 2, Math.abs((u - b.c[0]) * b.B[0] + (v - b.c[1]) * b.B[1]) - b.W / 2));
    if (gap > 1.2) hard[j * NI + i] = 1;
    if (gap > 3) free[j * NI + i] = 1;
  }
  const relax = (k, i, j, w) => { const d = i < 0 || j < 0 || i >= ni || j >= nj ? 0 : D[j * ni + i]; if (d + w < D[k]) D[k] = d + w; };
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) { const k = j * ni + i; if (D[k]) { relax(k, i - 1, j, 1); relax(k, i, j - 1, 1); relax(k, i - 1, j - 1, 1.4); relax(k, i + 1, j - 1, 1.4); } }
  for (let j = nj - 1; j >= 0; j--) for (let i = ni - 1; i >= 0; i--) { const k = j * ni + i; if (D[k]) { relax(k, i + 1, j, 1); relax(k, i, j + 1, 1); relax(k, i + 1, j + 1, 1.4); relax(k, i - 1, j + 1, 1.4); } }
  const near = (u, v, r = 5) => { // nearest passable cell
    let b = -1, bd = Infinity;
    const i0 = Math.floor((u + hu) / CELL), j0 = Math.floor((v + hv) / CELL);
    for (let j = Math.max(0, j0 - r); j <= Math.min(nj - 1, j0 + r); j++) for (let i = Math.max(0, i0 - r); i <= Math.min(ni - 1, i0 + r); i++) {
      if (!D[j * ni + i]) continue;
      const d = Math.hypot(cu(i) - u, cv(j) - v); if (d < bd) { bd = d; b = j * ni + i; }
    }
    return b;
  };
  const net = new Uint8Array(ni * nj); // cells a way already runs through
  const lay = (list, pts, w) => {
    list.push(pts);
    for (let k = 1; k < pts.length; k++) {
      const [a, b] = [pts[k - 1], pts[k]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(len / 0.5) || 1;
      for (let q = 0; q <= n; q++) {
        const u = a[0] + (b[0] - a[0]) * q / n, v = a[1] + (b[1] - a[1]) * q / n, r = w / 2 + 0.3;
        const ci = Math.floor((u + hu) / CELL), cj = Math.floor((v + hv) / CELL);
        if (ci >= 0 && cj >= 0 && ci < ni && cj < nj) net[cj * ni + ci] = 1;
        for (let j = Math.max(0, Math.floor(v - r + hv)); j < Math.min(NJ, v + r + hv); j++) for (let i = Math.max(0, Math.floor(u - r + hu)); i < Math.min(NI, u + r + hu); i++) if (Math.hypot(i + 0.5 - hu - u, j + 0.5 - hv - v) < r) free[j * NI + i] = hard[j * NI + i] = 0;
      }
    }
  };
  // cheapest way from (u, v) to the existing network, pulled straight
  const way = (list, w, u, v, head, reach = 5) => {
    const s = near(u, v, reach);
    if (s < 0) return false;
    const cost = new Float64Array(ni * nj).fill(Infinity), from = new Int32Array(ni * nj).fill(-1), heap = [[0, s]];
    cost[s] = 0;
    const need = w / 2 / CELL + 0.6;
    let end = -1;
    while (heap.length) {
      const top = heap[0], last = heap.pop();
      if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[i] = heap[c]; i = c; } heap[i] = last; }
      const [d, k] = top;
      if (d > cost[k]) continue;
      if (net[k]) { end = k; break; }
      const i = k % ni, j = (k - i) / ni;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const x = i + a, y = j + b;
        if ((!a && !b) || x < 0 || y < 0 || x >= ni || y >= nj) continue;
        const q = y * ni + x;
        if (!D[q] || (a && b && (!D[j * ni + x] || !D[y * ni + i]))) continue;
        const c = d + Math.hypot(a, b) * (1 + 5 * Math.max(0, need - D[q]));
        if (c >= cost[q]) continue;
        cost[q] = c; from[q] = k;
        let h = heap.length; heap.push([c, q]);
        while (h) { const p = (h - 1) >> 1; if (heap[p][0] <= c) break; heap[h] = heap[p]; h = p; }
        heap[h] = [c, q];
      }
    }
    if (end < 0) return false;
    const cells = []; for (let k = end; k >= 0; k = from[k]) cells.push([cu(k % ni), cv(Math.floor(k / ni)), D[k]]);
    cells.reverse();
    const open = (a, b, lim) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])); for (let q = 1; q < n; q++) { const x = Math.floor((a[0] + (b[0] - a[0]) * q / n + hu) / CELL), y = Math.floor((a[1] + (b[1] - a[1]) * q / n + hv) / CELL); if (!(D[y * ni + x] >= lim)) return false; } return true; };
    const pts = [...head, cells[0]];
    for (let i = 0; i < cells.length - 1;) {
      let j = i + 1, lim = Math.min(need, cells[i][2]);
      for (let k = i + 2; k < cells.length; k++) { lim = Math.min(lim, cells[k][2]); if (open(cells[i], cells[k], lim)) j = k; }
      pts.push(cells[j]); i = j;
    }
    lay(list, pts, w);
    return true;
  };
  const inward = (q, a, b) => [q.u + q.T[0] * a + q.N[0] * b, q.v + q.T[1] * a + q.N[1] * b];
  { const p = near(...inward(gate, 1.5, 7)); lay(G.roads, [inward(gate, 1.5, 0), inward(gate, 1.5, 5), ...(p >= 0 ? [[cu(p % ni), cv(Math.floor(p / ni))]] : [])], ROAD_W); }
  const gd = (q) => Math.hypot(q.u - gate.u, q.v - gate.v);
  for (const q of P.gates.slice().sort((a, b) => gd(a) - gd(b))) if (!way(G.roads, ROAD_W, ...inward(q, 0, 5), [inward(q, 0, 0), inward(q, 0, 4)], 4)) lay(G.walks, [inward(q, 0, 0), inward(q, 0, 4)], WALK_W); // hemmed in by buildings: just a landing
  for (const q of G.parks) way(G.roads, ROAD_W, ...q.out, [q.door, q.out]);
  for (const q of G.gardens) way(G.walks, WALK_W, q.c[0] + 5, q.c[1], []);
  for (const b of P.blocks) {
    if (b.k === 'roof' || b.k === 'passage') continue;
    // from the open side; if that is walled in, the other side or an end
    for (const [x, y] of [[0, b.open], [0, -b.open], [1, 0], [-1, 0]]) {
      const q = (m) => { const e = x * (b.L / 2 + m), t = y * (b.W / 2 + m); return [b.c[0] + b.A[0] * e + b.B[0] * t, b.c[1] + b.A[1] * e + b.B[1] * t]; };
      if (way(G.walks, WALK_W, ...q(3), [q(0)], 2)) break;
    }
  }
  if (canteen) way(G.walks, WALK_W, canteen.c[0] + (canteen.rot ? canteen.wu / 2 + 2 : 0), canteen.c[1] - (canteen.rot ? 0 : canteen.wv / 2 + 2), []);

  // ---- lamps, benches, flower beds and hedges along the ways
  const spot = (u, v, r = 0.7) => {
    for (const [a, b] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) if (!at(hard, u + a, v + b)) return false;
    for (let j = Math.floor(v - r + hv); j <= v + r + hv; j++) for (let i = Math.floor(u - r + hu); i <= u + r + hu; i++) if (i >= 0 && j >= 0 && i < NI && j < NJ) free[j * NI + i] = hard[j * NI + i] = 0;
    return true;
  };
  let n = 0;
  for (const [list, w] of [[G.roads, ROAD_W], [G.walks, WALK_W]]) for (const pts of list) {
    let next = 5;
    for (let k = 1, run = 0; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      for (; next < run + len; next += 5) {
        const s = next - run, sd = n % 2 ? 1 : -1, off = sd * (w / 2 + 1.6), u = a[0] + d[0] * s - d[1] * off, v = a[1] + d[1] * s + d[0] * off;
        const r = Math.atan2(-d[1], d[0]), e = [u, v, r, sd];
        const kind = n++ % 6; // lamp, bench, hedge, lamp, flowers, hedge
        if (kind === 0 || kind === 3) { if (G.lamps.length < 110 && !G.lamps.some((l) => Math.hypot(l[0] - u, l[1] - v) < 11) && spot(u, v)) G.lamps.push(e); }
        else if (kind === 1) { if (spot(u, v)) G.benches.push(e); } else if (kind === 4) { if (spot(u, v)) G.beds.push([...e, n]); } else if (spot(u, v)) G.hedges.push(e);
      }
      run += len;
    }
  }
  // lamps and flower beds in front of the buildings
  for (const b of P.blocks) {
    if (b.k === 'roof' || b.k === 'passage' || b.L < 9) continue;
    for (const sd of [1, -1]) for (let s = -b.L / 2 + 3, q = 0; s < b.L / 2 - 2; s += 6, q++) {
      const t = sd * (b.W / 2 + 2.3), u = b.c[0] + b.A[0] * s + b.B[0] * t, v = b.c[1] + b.A[1] * s + b.B[1] * t, e = [u, v, Math.atan2(-b.A[1], b.A[0]), sd];
      if (q % 2) { if (G.beds.length < 70 && spot(u, v)) G.beds.push([...e, q]); } else if (G.lamps.length < 110 && !G.lamps.some((l) => Math.hypot(l[0] - u, l[1] - v) < 11) && spot(u, v)) G.lamps.push(e);
    }
  }
  for (let k = 0; k < 900 && G.shrubs.length < 130; k++) {
    const i = Math.floor(R() * NI), j = Math.floor(R() * NJ);
    if (!free[j * NI + i]) continue;
    const u = -hu + i + 0.5, v = -hv + j + 0.5;
    if (!G.shrubs.some((t) => Math.hypot(t[0] - u, t[1] - v) < 5)) G.shrubs.push([u, v, 0.6 + R() * 0.6, k]);
  }
}

// shared, so the night switch reaches every campus
let LAMP = null;
export function lampMats() {
  return (LAMP ||= {
    head: new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffcf8a', emissiveIntensity: 0, roughness: 0.3 }),
    pool: new THREE.MeshBasicMaterial({ map: makeLightPoolTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
    headGeo: new THREE.BoxGeometry(0.42, 0.3, 0.42), poolGeo: new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2),
  });
}

export function buildGrounds(P, M, MT, ob, sh) {
  const G = P.grounds, yb = P.yb, { hu, hv } = P;
  // ---- the painted ground: lawns, paving, driveways, bay lines
  const k = Math.min(8, 2048 / (2 * Math.max(hu, hv)));
  const tex = sh.canvasTex(Math.ceil(2 * hu * k), Math.ceil(2 * hv * k), (c, w, h) => {
    c.setTransform(w / (2 * hu), 0, 0, h / (2 * hv), w / 2, h / 2); // draw in campus metres
    let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
    c.fillStyle = '#55703f'; c.fillRect(-hu, -hv, 2 * hu, 2 * hv);
    for (let q = 0; q < 2600; q++) { c.fillStyle = ['#5f7b47', '#4c6638', '#597443'][q % 3]; const z = 0.8 + R() * 3; c.fillRect(-hu + R() * 2 * hu, -hv + R() * 2 * hv, z, z * 0.7); }
    const tile = document.createElement('canvas'); tile.width = tile.height = 32;
    const t = tile.getContext('2d'); t.fillStyle = '#9b958a'; t.fillRect(0, 0, 32, 32); t.fillStyle = '#a59f93'; t.fillRect(0, 0, 15, 15); t.fillRect(16, 16, 15, 15); t.fillStyle = '#928c81'; t.fillRect(16, 0, 15, 15);
    const pave = c.createPattern(tile, 'repeat'); pave.setTransform(new DOMMatrix().scale(2 / 32));
    const rect = (b, m, fill) => { c.save(); c.transform(b.A[0], b.A[1], b.B[0], b.B[1], b.c[0], b.c[1]); c.fillStyle = fill; c.fillRect(-b.L / 2 - m, -b.W / 2 - m, b.L + 2 * m, b.W + 2 * m); c.restore(); };
    const line = (pts, wd, style, dash) => { c.strokeStyle = style; c.lineWidth = wd; c.lineJoin = 'round'; c.lineCap = dash ? 'butt' : 'round'; c.setLineDash(dash || []); c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke(); };
    for (const b of P.fields) rect(b, 2.5, b.x5 === 'soccer' ? '#a65a3c' : '#3d6b57');
    for (const b of [...P.blocks, ...P.pools]) rect(b, 2.8, pave);
    if (P.canteen) rect({ c: P.canteen.c, A: [1, 0], B: [0, 1], L: P.canteen.wu, W: P.canteen.wv }, 2, pave);
    c.fillStyle = pave; c.beginPath(); c.arc(P.flag[0], P.flag[1], 4, 0, 7); c.fill();
    for (const q of G.gardens) { c.fillStyle = '#c9c4b6'; c.beginPath(); c.arc(...q.c, q.r + 0.3, 0, 7); c.fill(); c.fillStyle = pave; c.beginPath(); c.arc(...q.c, q.r, 0, 7); c.fill(); }
    for (const p of G.walks) line(p, WALK_W + 0.5, '#c9c4b6');
    for (const p of G.walks) line(p, WALK_W, pave);
    for (const p of G.roads) line(p, ROAD_W + 0.8, '#c9c4b6');
    for (const b of G.parks) rect(b, 0.4, '#c9c4b6');
    for (const p of G.roads) line(p, ROAD_W, '#46484b');
    for (const p of G.roads) line(p, 0.22, '#e6dfc2', [2, 2.5]);
    for (const b of G.parks) {
      rect(b, 0, '#46484b');
      c.save(); c.transform(b.A[0], b.A[1], b.B[0], b.B[1], b.c[0], b.c[1]); c.fillStyle = '#eeeeea';
      for (let x = -b.L / 2 + 2; x <= b.L / 2 - 1.9; x += 2.65) for (const y of [-b.W / 2 + 0.3, b.W / 2 - 5.3]) c.fillRect(x - 0.1, y, 0.2, 5);
      c.restore();
    }
  });
  const pos = [], uv = [], idx = [];
  for (const [u, v] of P.lp) { pos.push(u, yb, v); uv.push((u + hu) / (2 * hu), 1 - (v + hv) / (2 * hv)); }
  for (const t of THREE.ShapeUtils.triangulateShape(P.lp.map(([u, v]) => new THREE.Vector2(u, v)), [])) {
    const [a, b, c] = t.map((i) => P.lp[i]), up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0;
    idx.push(t[0], ...(up ? [t[1], t[2]] : [t[2], t[1]]));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  tex.anisotropy = 8;
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  ground.receiveShadow = true; P.extra.push(ground);

  // ---- things standing on it (a along the way, b across it)
  const put = (u, v, r) => (m, a, b, y, w, h, d, hex) => m.box(u + a * Math.cos(r) + b * Math.sin(r), yb + y, v - a * Math.sin(r) + b * Math.cos(r), w, h, d, r, hex, y > 0.1);
  const bench = (u, v, r, sd) => {
    const B = put(u, v, r);
    for (const a of [-0.7, 0.7]) B(MT, a, 0, 0, 0.08, 0.42, 0.42, STEEL);
    B(M, 0, 0, 0.42, 1.8, 0.07, 0.48, WOOD); B(M, 0, 0.24 * sd, 0.55, 1.8, 0.4, 0.06, WOOD);
    ob(u, v, 1.8, 0.55, r, yb - 1, yb + 0.5);
  };
  const bed = (u, v, r, n) => {
    const B = put(u, v, r);
    B(M, 0, 0, 0, 2.6, 0.42, 0.95, CONC); B(M, 0, 0, 0.42, 2.4, 0.12, 0.75, LEAF[2]);
    for (let q = 0; q < 8; q++) B(M, -1.05 + q * 0.3, (q % 2 - 0.5) * 0.36, 0.5, 0.2, 0.2 + (q * 3 % 4) * 0.04, 0.2, BLOOM[(q + n) % 5]);
    ob(u, v, 2.6, 0.95, r, yb - 1, yb + 0.6);
  };
  const { head, pool, headGeo, poolGeo } = lampMats();
  const lamp = (u, v) => { MT.box(u, yb, v, 0.34, 0.3, 0.34, 0, STEEL); MT.box(u, yb + 0.3, v, 0.12, 3.6, 0.12, 0, STEEL); MT.box(u, yb + 4.2, v, 0.6, 0.08, 0.6, 0, STEEL, true); ob(u, v, 0.3, 0.3, 0, yb - 1, yb + 4.2); };
  for (const [u, v] of G.lamps) lamp(u, v);
  for (const e of G.benches) bench(...e);
  for (const [u, v, r, , n] of G.beds) bed(u, v, r, n);
  for (const [u, v, r] of G.hedges) { put(u, v, r)(M, 0, 0, 0, 2.6, 0.8, 0.7, LEAF[1]); ob(u, v, 2.6, 0.7, r, yb - 1, yb + 0.8); }
  for (const [u, v, q, n] of G.shrubs) { M.box(u, yb, v, q, q * 0.8, q, n, LEAF[n % 3]); if (n % 3 === 0) M.box(u + 0.1, yb + q * 0.8, v, q * 0.4, 0.14, q * 0.4, n, BLOOM[n % 5]); }
  for (const { c, r, kind } of G.gardens) {
    // a fountain or a planted centre, ringed by benches and flower beds
    for (let q = 0; q < 8; q++) { const a = q * Math.PI / 4; M.box(c[0] + Math.cos(a) * 2.4, yb, c[1] + Math.sin(a) * 2.4, 2.15, 0.55, 0.35, -a + Math.PI / 2, CONC); }
    ob(c[0], c[1], 4.6, 4.6, 0, yb - 1, yb + 0.6); ob(c[0], c[1], 4.6, 4.6, Math.PI / 4, yb - 1, yb + 0.6);
    if (kind) {
      for (const a of [0, Math.PI / 4]) M.box(c[0], yb, c[1], 4.1, 0.4, 4.1, a, LEAF[2]);
      M.box(c[0], yb, c[1], 0.45, 3.6, 0.45, 0.3, '#5a4330'); for (let q = 0; q < 3; q++) M.box(c[0] + (q - 1) * 0.8, yb + 3 + q * 0.6, c[1] + (q % 2 - 0.5), 3.6, 1.8, 3.4, q * 0.7, LEAF[q], true);
    } else {
      for (const a of [0, Math.PI / 4]) M.box(c[0], yb, c[1], 4.1, 0.36 + a * 0.01, 4.1, a, '#3aa0c2');
      M.box(c[0], yb, c[1], 0.7, 1.5, 0.7, 0.4, CONC); M.box(c[0], yb + 1.5, c[1], 1.7, 0.18, 1.7, 0, CONC, true); M.box(c[0], yb + 1.68, c[1], 1.4, 0.06, 1.4, 0, '#7cc6dd'); M.box(c[0], yb + 1.68, c[1], 0.14, 0.7, 0.14, 0, '#c8ecf5');
    }
    for (let q = 0; q < 8; q++) {
      const a = q * Math.PI / 4 + 0.39, d = r - 2, u = c[0] + Math.cos(a) * d, v = c[1] + Math.sin(a) * d, rr = -a - Math.PI / 2;
      // not where a way comes in
      if ([...G.walks.map((p) => [p, WALK_W]), ...G.roads.map((p) => [p, ROAD_W])].some(([p, w]) => p.some((b, i) => {
        if (!i) return false;
        const o = p[i - 1], x = b[0] - o[0], y = b[1] - o[1], t = Math.max(0, Math.min(1, ((u - o[0]) * x + (v - o[1]) * y) / (x * x + y * y || 1)));
        return Math.hypot(u - o[0] - x * t, v - o[1] - y * t) < w / 2 + 0.7;
      }))) continue;
      if (q % 2) bed(u, v, rr, q); else bench(u, v, rr, -1);
    }
    for (const a of [0.8, 3.94]) { const p = [c[0] + Math.cos(a) * (r - 0.6), c[1] + Math.sin(a) * (r - 0.6)]; lamp(...p); P.extraLamps.push(p); }
  }
  const all = [...G.lamps, ...P.extraLamps];
  if (all.length) {
    const heads = new THREE.InstancedMesh(headGeo, head, all.length), pools = new THREE.InstancedMesh(poolGeo, pool, all.length), m = new THREE.Matrix4();
    all.forEach(([u, v], i) => { heads.setMatrixAt(i, m.makeTranslation(u, yb + 4.05, v)); pools.setMatrixAt(i, m.makeTranslation(u, yb + 0.06, v)); });
    heads.userData.shared = pools.userData.shared = true;
    P.extra.push(heads, pools);
  }
}

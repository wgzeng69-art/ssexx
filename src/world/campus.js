// The real school campuses (campusData.js, from OpenStreetMap): every mapped
// building stands on its real footprint. A footprint is a set of rectangles;
// each becomes classroom wings (schools.js buildWing), a hall, a parking deck
// or a plain block. Room layouts, colours and unmapped floor counts are guesses.
import * as THREE from 'three';
import { CAMPUSES } from './campusData.js';
import { styleOf } from './kit.js';

const FH = 3.4, ST = 4.4;
const GLASS = '#3f5a68', CONC = '#8f8b83', STEEL = '#3b3f45', WOOD = '#8a5c34';
export const campusFor = (name) => CAMPUSES.find((c) => c.name === name) || null;

// the point of outline lp nearest to (u, v): edge, distance along it, inward normal
function onOutline(lp, u, v, inPoly, room = 6) {
  let best = null;
  for (let k = 0; k < lp.length; k++) {
    const a = lp[k], b = lp[(k + 1) % lp.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < room * 2) continue;
    const T = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const at = Math.max(room, Math.min(len - room, (u - a[0]) * T[0] + (v - a[1]) * T[1]));
    const p = [a[0] + T[0] * at, a[1] + T[1] * at], d = Math.hypot(p[0] - u, p[1] - v);
    if (best && d >= best.d) continue;
    let N = [-T[1], T[0]];
    if (!inPoly(lp, p[0] + N[0] * 1.5, p[1] + N[1] * 1.5)) N = [-N[0], -N[1]];
    best = { u: p[0], v: p[1], T, N, edge: k, at, len, d };
  }
  return best;
}

export const mainGate = (P, C, inPoly) => (C.main ? onOutline(P.lp, ...P.toL(...C.main), inPoly) : null);

// rectangles into the campus frame; classroom blocks into wings
export function planCampus(P, C, inPoly) {
  const loc = ([x, z, a, L, W, x5]) => {
    const dx = Math.cos(a), dz = Math.sin(a), A = [dx * P.ux + dz * P.uz, dx * P.vx + dz * P.vz];
    return { c: P.toL(x, z), A, B: [-A[1], A[0]], L, W, x5 };
  };
  P.pal = C.pal;
  const gates = C.gates.map(([x, z, n]) => ({ ...onOutline(P.lp, ...P.toL(x, z), inPoly, 3.5), n }))
    .filter((g) => g.T && g.d < 12);
  // The main gate takes the mapped gate beside it. Names on the map are real;
  // gates the map leaves unnamed get the unused numbers, in order along the wall.
  const mg = P.gate, dm = (g) => Math.hypot(g.u - mg.u, g.v - mg.v);
  mg.n = gates.filter((g) => dm(g) <= 10).sort((a, b) => dm(a) - dm(b))[0]?.n || '';
  const per = [0]; P.lp.forEach((a, k) => { const b = P.lp[(k + 1) % P.lp.length]; per.push(per[k] + Math.hypot(b[0] - a[0], b[1] - a[1])); });
  const along = (g) => (per[g.edge] + g.at - per[mg.edge] - mg.at + per.at(-1)) % per.at(-1);
  P.gates = [];
  for (const g of gates.filter((q) => dm(q) > 10).sort((a, b) => along(a) - along(b))) {
    // neighbours need room for their pillars: slide along the wall, or leave it out
    const len = per[g.edge + 1] - per[g.edge], a0 = g.at;
    const clash = (at) => at < 3.5 || at > len - 3.5 || [mg, ...P.gates].some((q) => q.edge === g.edge && Math.abs(q.at - at) < (q === mg ? 10 : 8));
    const at = [0, 2, -2, 4, -4, 6, -6, 8, -8].map((d) => a0 + d).find((x) => !clash(x));
    if (at === undefined) continue;
    g.u += g.T[0] * (at - a0); g.v += g.T[1] * (at - a0); g.at = at; P.gates.push(g);
  }
  const used = new Set([mg, ...P.gates].map((g) => g.n)); let num = 1;
  for (const g of [mg, ...P.gates]) if (!g.n) { while (used.has('Gate ' + num)) num++; g.n = 'Gate ' + num; used.add(g.n); }
  P.fields = C.fields.map(loc); P.pools = C.pools.map(loc);
  P.blocks = [];
  for (const b of C.b) b.r.forEach((r, i) => P.blocks.push({ ...loc(r), F: b.F, k: i && b.k !== 'park' && b.k !== 'roof' ? 'class' : b.k, n: i ? null : b.n }));
  P.inBlock = (u, v, m = 0, skip = null) => P.blocks.some((b) => b !== skip && b.k !== 'roof'
    && Math.abs((u - b.c[0]) * b.A[0] + (v - b.c[1]) * b.A[1]) < b.L / 2 + m && Math.abs((u - b.c[0]) * b.B[0] + (v - b.c[1]) * b.B[1]) < b.W / 2 + m);
  P.wings = [];
  for (const b of P.blocks) {
    // the open side: where the ground beside it is free and inside the campus
    let sc = 0;
    for (const sd of [1, -1]) for (let k = -2; k <= 2; k++) for (const o of [2, 6]) {
      const s = b.L * k / 5, t = sd * (b.W / 2 + o), u = b.c[0] + s * b.A[0] + t * b.B[0], v = b.c[1] + s * b.A[1] + t * b.B[1];
      if (inPoly(P.lp, u, v) && !P.inBlock(u, v, 0, b)) sc += sd;
    }
    b.open = sc >= 0 ? 1 : -1;
    if (b.k !== 'class') continue;
    if (b.L < 12.5 || b.W < 8) { b.k = 'solid'; continue; }
    const n = Math.max(1, Math.round((b.L - ST) / 8));
    // t = 0 is the corridor edge of a wing; side: which long side it is on, out: corridor faces outward
    const wing = (side, D, out, gap = 0) => {
      const e = side * (out ? b.W / 2 : b.W / 2 - D - gap), dir = out ? -side : side;
      const B = [b.B[0] * dir, b.B[1] * dir];
      P.wings.push({ A: b.A, B, L: b.L, n, F: b.F, D, c: b.c, wu: b.L, wv: b.W, flat: b.W > 15 || b.F > 3,
        o: [b.c[0] - b.A[0] * b.L / 2 + b.B[0] * e, b.c[1] - b.A[1] * b.L / 2 + b.B[1] * e] });
    };
    if (b.W < 16.4) wing(b.open, b.W, true);
    else if (b.W <= 27) { wing(1, b.W / 2 - 0.1, true); wing(-1, b.W / 2 - 0.1, true); }
    else { const D = Math.min(12, (b.W - 7) / 2); wing(1, D, false); wing(-1, D, false); b.yard = true; }
    for (const w of P.wings) if (w.c === b.c) { w.b = b; w.hidden = b.W >= 16.4 && b.W <= 27; }
  }
  P.style = styleOf(P.s.name);
  planEntries(P, mg);
}

// Gates with a building right behind them lead into it: a car-park building, or a
// classroom block, where a ground-floor room becomes a lobby you walk through.
// Side gates get a closed passage to the doors, the main gate an open canopy.
function planEntries(P, mg) {
  const taken = new Set();
  for (const g of [mg, ...P.gates]) {
    const rel = (b) => { const du = g.u - b.c[0], dv = g.v - b.c[1]; return [du * b.A[0] + dv * b.A[1], du * b.B[0] + dv * b.B[1]]; };
    const p = [g.u + g.N[0] * 3, g.v + g.N[1] * 3];
    if (P.blocks.some((b) => b.k === 'park' && Math.abs((p[0] - b.c[0]) * b.A[0] + (p[1] - b.c[1]) * b.A[1]) < b.L / 2 && Math.abs((p[0] - b.c[0]) * b.B[0] + (p[1] - b.c[1]) * b.B[1]) < b.W / 2)) { g.kind = 'deck'; continue; }
    let best = null;
    for (const b of P.blocks) {
      if (b.k !== 'class' || taken.has(b) || Math.abs(g.N[0] * b.A[0] + g.N[1] * b.A[1]) > 0.12) continue;
      const [s, t] = rel(b), d = Math.abs(t) - b.W / 2;
      if (d < 1 || d > 13 || Math.abs(s) > b.L / 2 + 1 || (g.N[0] * b.B[0] + g.N[1] * b.B[1]) * t > 0) continue;
      if (!best || d < best.d) best = { b, d, s };
    }
    if (!best) continue;
    const { b, d, s } = best, ws = P.wings.filter((w) => w.b === b), n = ws[0].n, RW = (b.L - ST) / n;
    const k = Math.max(0, Math.min(n - 1, Math.floor((s + b.L / 2) / RW)));
    for (const w of ws) w.lobby = k;
    taken.add(b);
    const ac = ((k + 0.5) * RW - b.L / 2 - s) * Math.sign(g.T[0] * b.A[0] + g.T[1] * b.A[1]);
    const a0 = Math.min(g === mg ? -4 : -3.3, ac - 3.1), a1 = Math.max(g === mg ? 5 : 3.3, ac + 3.1);
    g.kind = 'building'; g.entry = { b, d, ac, a0, a1, walled: g !== mg };
    if (g !== mg) { const am = (a0 + a1) / 2, bm = (0.45 + d) / 2; P.blocks.push({ k: 'passage', c: [g.u + g.T[0] * am + g.N[0] * bm, g.v + g.T[1] * am + g.N[1] * bm], A: g.T, B: g.N, L: a1 - a0, W: d - 0.5, F: 1, open: 1 }); }
  }
}

// the way from such a gate to the building's doors
function buildEntry(P, g, M, MT, GL, LT, ob, floors, KM, bx) {
  const yb = P.yb, [wallC, trimC] = P.pal, { d, ac, a0, a1, walled } = g.entry, y1 = yb + 3.02;
  bx(M, a0, a1, 0.3, d + 0.1, y1, y1 + 0.2, wallC); bx(M, a0 - 0.12, a1 + 0.12, 0.28, 0.42, y1 - 0.04, y1 + 0.3, trimC);
  for (const a of [a0, a1]) bx(M, a - 0.12, a + 0.12, 0.3, d, y1 - 0.04, y1 + 0.3, trimC);
  bx(M, a0, a1, 0.3, d + 0.2, yb - 0.3, yb + 0.03, '#8f8778');
  for (let q = 1.4; q < d; q += 2.4) bx(LT, ac - 0.8, ac + 0.8, q - 0.06, q + 0.06, y1 - 0.05, y1, '#fff');
  if (walled) {
    for (const a of [a0 + 0.1, a1 - 0.1]) {
      bx(M, a - 0.1, a + 0.1, 0.4, d, yb, yb + 1, wallC); bx(GL, a - 0.03, a + 0.03, 0.4, d, yb + 1, y1 - 0.4, '#fff'); bx(M, a - 0.1, a + 0.1, 0.4, d, y1 - 0.4, y1, wallC);
      for (let q = 0.5; q < d; q += 1.6) bx(M, a - 0.12, a + 0.12, q - 0.07, q + 0.07, yb + 1, y1 - 0.4, trimC);
      bx(M, a - 0.1, a + 0.1, 0.4, d, yb - 1.4, yb, wallC, false); ob(...at2(g, a, (0.4 + d) / 2), 0.24, d - 0.4, Math.atan2(-g.T[1], g.T[0]), yb - 1, y1);
    }
    for (const [p, q] of [[a0, -3.2], [3.2, a1]]) if (q - p > 0.1) bx(M, p, q, 0.3, 0.45, yb, y1, wallC, true);
  } else for (const a of [a0 + 0.2, a1 - 0.2]) for (const q of [1.6, d - 0.5]) bx(M, a - 0.17, a + 0.17, q - 0.17, q + 0.17, yb, y1, trimC, true);
  for (const a of [ac - 2.6, ac + 2.6]) KM.add('pot', ...at2(g, a, d - 0.55), yb + 0.03, g.T, g.N);
}
const at2 = (g, a, b) => [g.u + g.T[0] * a + g.N[0] * b, g.v + g.T[1] * a + g.N[1] * b];

// everything that isn't a classroom wing
export function buildCampus(P, M, MT, GL, LT, KM, ob, floors, sh) {
  const yb = P.yb, [wallC, trimC, roofC] = P.pal;
  P.courts = [];
  const tool = (b) => {
    const r = Math.atan2(-b.A[1], b.A[0]);
    const at = (s, t) => [b.c[0] + s * b.A[0] + t * b.B[0], b.c[1] + s * b.A[1] + t * b.B[1]];
    return { r, at,
      bx: (m, s0, s1, t0, t1, y0, y1, hex, solid = false) => {
        const [u, v] = at((s0 + s1) / 2, (t0 + t1) / 2);
        m.box(u, y0, v, s1 - s0, y1 - y0, t1 - t0, r, hex, y0 > yb + 0.5);
        if (solid) ob(u, v, s1 - s0, t1 - t0, r, y0 <= yb + 0.2 ? yb - 1 : y0, y1);
      },
      floor: (s0, s1, t0, t1, y, ramp) => floors.push({ o: b.c, A: b.A, B: b.B, s0, s1, t0, t1, y, ...ramp }) };
  };
  const plane = (b, mat, L, W, y, rx = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(L, W), mat);
    m.rotation.order = 'YXZ'; m.rotation.set(-Math.PI / 2, tool(b).r + rx, 0); m.position.set(b.c[0], y, b.c[1]);
    m.receiveShadow = true; P.extra.push(m);
  };
  for (const b of P.blocks) {
    const { bx, floor, at, r } = tool(b), hl = b.L / 2, hw = b.W / 2, H = b.F * FH;
    b.top = yb + H;
    if (b.k === 'solid') {
      bx(M, -hl, hl, -hw, hw, yb - 1.4, yb + H, wallC, true);
      if (b.L > 4) for (let f = 0; f < b.F; f++) {
        const y = yb + f * FH;
        bx(M, -hl + 0.6, hl - 0.6, -hw - 0.04, hw + 0.04, y + 1, y + 2.4, GLASS);
        if (b.W > 3) bx(M, -hl - 0.04, hl + 0.04, -hw + 0.6, hw - 0.6, y + 1, y + 2.4, GLASS);
      }
      bx(M, -hl - 0.15, hl + 0.15, -hw - 0.15, hw + 0.15, yb + H, yb + H + 0.35, trimC);
    } else if (b.k === 'roof') {
      for (let s = -hl + 0.4; s <= hl; s += 6) for (const t of [-hw + 0.2, hw - 0.2]) bx(MT, s - 0.08, s + 0.08, t - 0.08, t + 0.08, yb, yb + 2.9, STEEL, true);
      bx(M, -hl, hl, -hw, hw, yb + 2.9, yb + 3.05, roofC);
    } else if (b.k === 'park') {
      const lv = 3, h = 3, rs = Math.min(hl - 5, 13), rt = hw - 4.6; b.top = yb + lv * h + 1;
      for (let s = -hl + 0.5; s <= hl; s += (b.L - 1) / Math.max(1, Math.round(b.L / 9))) for (const t of [-hw + 0.4, rt - 0.3, hw - 0.4]) bx(M, s - 0.25, s + 0.25, t - 0.25, t + 0.25, yb - 1, yb + lv * h, CONC, true);
      for (let f = 1; f <= lv; f++) {
        const y = yb + f * h;
        for (const [s0, s1, t0, t1] of [[-hl, hl, -hw, rt], [-hl, -rs, rt, hw], [rs, hl, rt, hw]]) { bx(M, s0, s1, t0, t1, y - 0.3, y, CONC); floor(s0, s1, t0, t1, y); }
        for (const t of [-hw, hw - 0.15]) bx(M, -hl, hl, t, t + 0.15, y - 0.35, y + 1, wallC, true);
        for (const s of [-hl, hl - 0.15]) bx(M, s, s + 0.15, -hw, hw, y - 0.35, y + 1, wallC, true);
        bx(M, -rs + 0.1, rs, rt - 0.15, rt, y, y + 1, wallC, true);
        // the ramp up from the level below
        const S = 12;
        for (let q = 0; q < S; q++) { const s0 = -rs + 2 * rs * q / S, yt = y - h + h * (q + 1) / S; bx(M, s0, s0 + 2 * rs / S, rt, hw - 0.15, yt - 0.35, yt, CONC); }
        floor(-rs, rs, rt, hw, y - h, { ax: 's', c0: -rs, c1: rs, y1: y });
      }
    } else if (b.k === 'hall' || b.k === 'church') {
      const HH = b.k === 'hall' ? 8.5 : 9.5; b.top = yb + HH;
      bx(M, -hl, hl, -hw, hw, yb - 1.4, yb + 0.12, b.k === 'hall' ? '#b98a54' : '#b9b2a4'); floor(-hl, hl, -hw, hw, yb + 0.12);
      // walls with doorways (3 m) and a band of high windows
      const wall = (along, e, len, doors) => {
        const W = (m, a0, a1, y0, y1, hex, solid) => (along ? bx(m, a0, a1, e - 0.15, e + 0.15, y0, y1, hex, solid) : bx(m, e - 0.15, e + 0.15, a0, a1, y0, y1, hex, solid));
        let a = -len; const cuts = [...doors, null];
        for (const d of cuts) {
          const z = d === null ? len : d - 1.5;
          W(M, a, z, yb, yb + 4.8, wallC, true); if (d !== null) { W(M, d - 1.5, d + 1.5, yb + 2.8, yb + 4.8, trimC); a = d + 1.5; }
        }
        W(GL, -len, len, yb + 4.8, yb + 6.6, '#fff'); W(M, -len, len, yb + 6.6, yb + HH, wallC);
        for (let q = -len; q <= len + 0.01; q += (2 * len) / Math.max(2, Math.round(len / 3))) W(M, q - 0.2, q + 0.2, yb + 4.8, yb + 6.6, trimC);
      };
      wall(true, hw - 0.15, hl, [-hl * 0.6, hl * 0.6]); wall(true, -hw + 0.15, hl, [-hl * 0.6, hl * 0.6]);
      wall(false, hl - 0.15, hw, b.k === 'church' ? [] : [0]); wall(false, -hl + 0.15, hw, [0]);
      // curved roof with closed ends
      const an = 0.55, R0 = (hw + 0.5) / Math.sin(an), S = 10;
      for (let q = 0; q < S; q++) {
        const p = [q, q + 1].map((k) => { const a = -an + 2 * an * k / S; return [Math.sin(a) * R0, yb + HH + (Math.cos(a) - Math.cos(an)) * R0]; });
        const V = (s, [t, y]) => { const [u, v] = at(s, t); return [u, y, v]; };
        MT.face([V(-hl - 0.5, p[0]), V(hl + 0.5, p[0]), V(hl + 0.5, p[1]), V(-hl - 0.5, p[1])], roofC, [0, 1, 0]);
        for (const e of [-1, 1]) for (const i of [-1, 1]) M.face([V(e * hl, [p[0][0], yb + HH]), V(e * hl, [p[1][0], yb + HH]), V(e * hl, p[1]), V(e * hl, p[0])], wallC, [i * b.A[0], 0, i * b.A[1]]); // seen from both sides
      }
      if (b.k === 'hall') {
        P.courts.push({ c: b.c, Lc: 28, Wc: 15, r });
        for (const sd of [-1, 1]) {
          const s = sd * 14.6, X = (a, c) => [Math.min(s - sd * a, s - sd * c), Math.max(s - sd * a, s - sd * c)];
          bx(MT, s - 0.1, s + 0.1, -0.1, 0.1, yb, yb + 3.7, STEEL, true);
          bx(MT, ...X(0, 1.3), -0.05, 0.05, yb + 3.5, yb + 3.6, STEEL); bx(M, ...X(1.3, 1.36), -0.9, 0.9, yb + 3, yb + 4.05, '#f2f2f2');
          bx(MT, ...X(1.36, 1.85), -0.24, 0.24, yb + 3.15, yb + 3.19, '#e2571e');
          const rows = Math.min(6, Math.floor((hw - 9.5) / 0.9)), sl = hl * 0.6 - 3;
          for (let q = 0; q < rows; q++) {
            const e = hw - 0.4 - q * 0.9, y = yb + 0.12 + (rows - q) * 0.42, T = sd > 0 ? [e - 0.9, e] : [-e, -e + 0.9];
            bx(M, -sl, sl, ...T, yb, y, q % 2 ? trimC : CONC); floor(-sl, sl, ...T, y);
          }
        }
      } else {
        for (let s = -hl + 5; s < hl - 7; s += 1.3) for (const sd of [-1, 1]) {
          const T = sd > 0 ? [1.2, hw - 2.5] : [-hw + 2.5, -1.2];
          bx(M, s, s + 0.4, ...T, yb + 0.12, yb + 0.56, WOOD); bx(M, s - 0.08, s, ...T, yb + 0.12, yb + 1, WOOD);
        }
        bx(M, hl - 5, hl - 0.3, -hw + 1, hw - 1, yb + 0.12, yb + 0.55, WOOD); floor(hl - 5, hl, -hw + 1, hw - 1, yb + 0.55);
        bx(M, hl - 0.6, hl - 0.4, -0.15, 0.15, yb + 2.4, yb + 6, WOOD); bx(M, hl - 0.6, hl - 0.4, -1, 1, yb + 4.5, yb + 4.8, WOOD);
      }
    }
    if (b.n) { // the building's real name on the side that faces the grounds
      const tex = sh.canvasTex(1024, 72, (c, w, h) => {
        c.fillStyle = trimC; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = 'bold 44px system-ui, sans-serif'; c.fillText(b.n.toUpperCase(), w / 2, h / 2 + 2, w - 30);
      });
      const w = Math.min(14, b.L * 0.8), m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 72 / 1024), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
      const [u, v] = at(0, b.open * (hw + 0.72)); m.position.set(u, b.top - 0.6, v); m.rotation.y = Math.atan2(b.B[0] * b.open, b.B[1] * b.open);
      P.extra.push(m);
    }
  }
  // ---- playing fields
  for (const f of P.fields) {
    const soccer = f.x5 === 'soccer', { bx } = tool(f);
    const tex = sh.canvasTex(1024, 512, (c, w, h) => {
      if (soccer) for (let k = 0; k < 12; k++) { c.fillStyle = k % 2 ? '#4f8a3a' : '#5a9743'; c.fillRect(k * w / 12, 0, w / 12 + 1, h); } else { c.fillStyle = '#2f6f5e'; c.fillRect(0, 0, w, h); }
      c.strokeStyle = '#f3f3ee'; c.lineWidth = 5; const m = 24, X = w - 2 * m, Y = h - 2 * m;
      c.strokeRect(m, m, X, Y); c.beginPath(); c.moveTo(w / 2, m); c.lineTo(w / 2, h - m); c.stroke();
      if (soccer) {
        c.beginPath(); c.arc(w / 2, h / 2, 62, 0, 7); c.stroke();
        for (const x of [m, w - m - 120]) c.strokeRect(x, h / 2 - 125, 120, 250);
        for (const x of [m, w - m - 42]) c.strokeRect(x, h / 2 - 58, 42, 116);
      } else { for (const y of [m + 50, h - m - 50]) { c.beginPath(); c.moveTo(m, y); c.lineTo(w - m, y); c.stroke(); } c.beginPath(); c.moveTo(w * 0.27, h / 2); c.lineTo(w * 0.73, h / 2); c.stroke(); }
    });
    plane(f, new THREE.MeshStandardMaterial({ map: tex, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }), f.L, f.W, yb + 0.03);
    if (soccer) for (const e of [-1, 1]) {
      const s = e * (f.L / 2 * (1 - 48 / 1024));
      for (const t of [-3.7, 3.7]) bx(MT, s - 0.06, s + 0.06, t - 0.06, t + 0.06, yb, yb + 2.44, '#f4f4f4', true);
      bx(MT, s - 0.06, s + 0.06, -3.7, 3.7, yb + 2.4, yb + 2.52, '#f4f4f4');
    } else bx(MT, -0.03, 0.03, -f.W / 2 + 1, f.W / 2 - 1, yb + 0.1, yb + 1, '#e8e8e8', true);
  }
  // ---- pools
  for (const p of P.pools) {
    const { bx } = tool(p), hl = p.L / 2, hw = p.W / 2;
    bx(M, -hl - 1.5, hl + 1.5, -hw - 1.5, hw + 1.5, yb - 0.3, yb + 0.05, '#d9d4c6');
    for (const t of [-hw - 0.3, hw]) bx(M, -hl - 0.3, hl + 0.3, t, t + 0.3, yb, yb + 0.35, '#f1efe8', true);
    for (const s of [-hl - 0.3, hl]) bx(M, s, s + 0.3, -hw, hw, yb, yb + 0.35, '#f1efe8', true);
    bx(M, -hl, hl, -hw, hw, yb, yb + 0.22, '#2f9fc4');
    if (p.L > 18) for (let t = -hw + 2.5; t < hw - 1; t += 2.5) bx(M, -hl, hl, t - 0.05, t + 0.05, yb + 0.2, yb + 0.26, '#e23b3b');
    if (p.x5) {
      for (let s = -hl - 1; s <= hl + 1.1; s += (p.L + 2) / 4) for (const t of [-hw - 1.2, hw + 1.2]) bx(MT, s - 0.12, s + 0.12, t - 0.12, t + 0.12, yb, yb + 5, STEEL, true);
      bx(M, -hl - 2, hl + 2, -hw - 2, hw + 2, yb + 5, yb + 5.2, roofC);
    }
  }
  // ---- the other gates: a closed leaf and an open one, no two neighbours alike
  let turn = 0;
  if (P.gate.entry) buildEntry(P, P.gate, M, MT, GL, LT, ob, floors, KM, tool({ c: [P.gate.u, P.gate.v], A: P.gate.T, B: P.gate.N }).bx);
  for (const g of P.gates) {
    const look = g.kind === 'deck' ? 'deck' : P.style + (g.kind === 'building' || turn++ % 2 === 0 ? '_sideA' : '_sideB');
    KM.add(look, g.u, g.v, yb, g.T, g.N);
    const back = { xs_sideB: 3.2, ic_sideB: 2.4 }[look];
    if (back) for (const s of [-3, 3]) { const [u, v] = at2(g, s, back); ob(u, v, 0.55, 0.55, Math.atan2(-g.T[1], g.T[0]), yb - 1, yb + 3); }
    const b = { c: [g.u, g.v], A: g.T, B: g.N }, { bx, r } = tool(b);
    for (const s of [-3, 3]) { const [u, v] = at2(g, s, 0); ob(u, v, 0.6, 0.6, r, yb - 1, yb + 3); }
    { const [u, v] = [g.u - g.T[0] * 1.07, g.v - g.T[1] * 1.07]; ob(u, v, 3.4, 0.2, r, yb - 1, yb + 2); }
    if (g.entry) buildEntry(P, g, M, MT, GL, LT, ob, floors, KM, bx);
    gateSign(P, M, sh, g, 0, r, 3.4);
  }
  gateSign(P, M, sh, P.gate, 0.5, Math.atan2(-P.gate.T[1], P.gate.T[0]), 4.1);
}

// the gate's number on a board over it, readable from the street and from inside
function gateSign(P, M, sh, g, a, r, y) {
  const u = g.u + g.T[0] * a, v = g.v + g.T[1] * a;
  M.box(u, P.yb + y, v, 4.4, 1, 0.24, r, P.pal[1], true);
  const tex = sh.canvasTex(512, 112, (c, w, h) => {
    c.fillStyle = P.pal[1]; c.fillRect(0, 0, w, h); c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = '#fff'; c.font = 'bold 74px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(g.n.toUpperCase(), w / 2, h / 2 + 4);
  });
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 });
  for (const sd of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 0.94), mat);
    m.position.set(u + g.N[0] * sd * 0.14, P.yb + y + 0.5, v + g.N[1] * sd * 0.14); m.rotation.y = Math.atan2(g.N[0] * sd, g.N[1] * sd); P.extra.push(m);
  }
}

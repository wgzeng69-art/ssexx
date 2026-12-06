// The street network of a real city map (from OpenStreetMap): every road
// is an open polyline resampled every ~3 m with the same per-sample arrays
// as Track (px/py/pz, tx/tz, rx/rz, width), so builders, physics and
// traffic can treat any street alike. Junctions come from the map's
// topology (roads sharing a node), not from geometry, so flyovers pass over
// the streets below without joining them.
import { CellIndex } from './cellIndex.js';

const STEP = 3;
const DECK = 6.5; // height of one flyover level

export class CityNet {
  constructor(data, roadY = 2) {
    this.city = true;
    this.roadY = roadY;
    this.cell = 40;
    this.hash = new CellIndex(this.cell);
    this.fine = new CellIndex(16); // 16 m cells for short-range "is there a road here" checks
    this.roads = [];
    const jSamples = new Map(); // junction id -> [[road, sample], ...]
    for (const d of data.roads) {
      const rd = this._build(d, roadY);
      for (let q = 0; q < d.j.length; q += 2) {
        const k = rd.vtx[d.j[q]];
        const id = d.j[q + 1];
        let arr = jSamples.get(id);
        if (!arr) jSamples.set(id, (arr = []));
        arr.push([rd, k]);
      }
    }
    this.hash.build(this.roads);
    this.fine.build(this.roads);
    this._links(jSamples);
    this._rank();
    this._heights(jSamples);
    this._seal(jSamples);
    this._squeeze();
    this._signals(jSamples);
    this.patches = this.patches.map(([rd, k, r]) => [rd.px[k], rd.pz[k], r, rd.py[k]]);
    for (const rd of this.roads) {
      this._keep(rd);
    }
  }

  // samples the renderer needs: ends, polyline corners (and their rounded
  // neighbours), junction edges, and a sample every ~30 m (~9 m on ramps)
  _keep(rd) {
    const k = this._u8(rd.N), N = rd.N;
    k[0] = k[N - 1] = 1;
    for (const v of rd.vtx) for (let q = Math.max(0, v - 2); q <= Math.min(N - 1, v + 2); q++) k[q] = 1;
    const every = rd.elevated ? 3 : 10;
    if (rd.approach) for (let i = 0; i < N; i++) if ((rd.py[i] > this.roadY + 0.3) !== (rd.py[Math.max(0, i - 1)] > this.roadY + 0.3)) k[i] = k[Math.max(0, i - 1)] = 1;
    for (let i = 0; i < N; i += every) k[i] = 1;
    for (let i = 1; i < N; i++) if (rd.junction[i] !== rd.junction[i - 1]) k[i] = k[i - 1] = 1;
    rd.keep = k;
  }

  _build(d, roadY) {
    const p = d.p, nV = p.length / 2;
    const xs = [], zs = [], vtx = new Array(nV);
    for (let v = 0; v < nV - 1; v++) {
      const ax = p[2 * v], az = p[2 * v + 1], bx = p[2 * v + 2], bz = p[2 * v + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
      vtx[v] = xs.length;
      for (let k = 0; k < n; k++) { xs.push(ax + (bx - ax) * k / n); zs.push(az + (bz - az) * k / n); }
    }
    vtx[nV - 1] = xs.length;
    xs.push(p[2 * nV - 2]); zs.push(p[2 * nV - 1]);
    const N = xs.length;
    const r = {
      id: this.roads.length, name: d.n || null, cls: d.c, oneway: !!d.o, elevated: d.e || 0, waterBridge: !!d.b,
      closed: false, N, vtx,
      px: this._f32(N), pz: this._f32(N), py: this._f32(N).fill(roadY),
      tx: this._f32(N), tz: this._f32(N), rx: this._f32(N), rz: this._f32(N),
      s: this._f32(N), width: this._f32(N).fill(d.w),
      junction: this._u8(N), links: [],
    };
    r.px.set(xs); r.pz.set(zs);
    // sidewalk width: avenues get proper pavements, side streets a narrow one
    r.walk = r.elevated || r.waterBridge || r.cls === 6 ? 0 : r.cls <= 3 ? 3.0 : 1.4;
    for (let i = 1; i < N; i++) r.s[i] = r.s[i - 1] + Math.hypot(r.px[i] - r.px[i - 1], r.pz[i] - r.pz[i - 1]);
    r.length = r.s[N - 1];
    r.step = r.length / Math.max(1, N - 1);
    for (let i = 0; i < N; i++) {
      // tangent averaged over ~6 m so polyline corners turn smoothly
      const a = Math.max(0, i - 2), b = Math.min(N - 1, i + 2);
      let dx = r.px[b] - r.px[a], dz = r.pz[b] - r.pz[a];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      r.tx[i] = dx; r.tz[i] = dz; r.rx[i] = -dz; r.rz[i] = dx;
    }
    this.roads.push(r);
    return r;
  }

  // How many decks up each flyover really is. OSM's layer tag only orders
  // what crosses what (layer=5 is not five storeys), so a flyover is level 1
  // unless it passes over another flyover, then one above that.
  _rank() {
    const el = this.roads.filter((rd) => rd.elevated).sort((a, b) => a.elevated - b.elevated);
    for (const rd of el) {
      rd.level = 1;
      const linked = new Set(rd.links.map((l) => l.b));
      for (let i = 0; i < rd.N; i += 2) {
        const c = 16, cx = Math.floor(rd.px[i] / c), cz = Math.floor(rd.pz[i] / c);
        for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
          const arr = this.fine.at(cx + ix, cz + iz);
          if (!arr) continue;
          for (let k = 0; k < arr.length; k += 2) {
            const o = this.roads[arr[k]];
            if (o === rd || !o.elevated || !o.level || o.elevated >= rd.elevated || linked.has(o.id)) continue;
            const j = arr[k + 1], lim = (rd.width[i] + o.width[j]) * 0.5;
            if ((o.px[j] - rd.px[i]) ** 2 + (o.pz[j] - rd.pz[i]) ** 2 < lim * lim) rd.level = Math.max(rd.level, Math.min(3, o.level + 1));
          }
        }
      }
    }
  }

  // Flyovers sit at their deck height and ramp down to the streets they
  // meet. OSM usually draws only the span as the bridge, so where a
  // flyover's end runs straight on into a ground street, most of the ramp
  // goes onto that street (an embankment) for a drivable grade (~9%).
  _heights(jSamples) {
    const H = (rd) => (rd.elevated ? rd.level * DECK : 0);
    const nodeOf = new Map();
    for (const [id, list] of jSamples) for (const [rd, k] of list) {
      if (k === 0) nodeOf.set(rd.id + ':0', id);
      if (k === rd.N - 1) nodeOf.set(rd.id + ':1', id);
    }
    const nodeH = (id) => { let h = Infinity; for (const [rd] of jSamples.get(id)) h = Math.min(h, H(rd)); return h; };
    // walk outward from a node along ground streets that carry straight on
    const approach = (rd, end, need) => {
      const segs = [];
      let cur = rd, curEnd = end, dist = 0;
      for (let hop = 0; hop < 4 && dist < need; hop++) {
        const id = nodeOf.get(cur.id + ':' + curEnd);
        if (id === undefined) break;
        const list = jSamples.get(id);
        if (list.length !== 2) break;
        const [o, k] = list[0][0] === cur ? list[1] : list[0];
        if (o === cur || o.elevated || o.approach || o.waterBridge || (k !== 0 && k !== o.N - 1)) break;
        // direction check: leaving the node along o should continue cur's heading
        const ci = curEnd ? cur.N - 1 : 0, sg = curEnd ? 1 : -1;
        const og = k === 0 ? 1 : -1;
        if ((cur.tx[ci] * sg) * (o.tx[k] * og) + (cur.tz[ci] * sg) * (o.tz[k] * og) < 0.75) break;
        // usable length: up to its first junction with another street
        let len = o.length;
        for (const l of o.links) {
          const d = k === 0 ? o.s[l.i] : o.length - o.s[l.i];
          if (d > 1 && d < len) len = d;
        }
        segs.push({ o, k, off: dist, len });
        dist += len;
        if (len < o.length - 1) break;
        cur = o; curEnd = k === 0 ? 1 : 0;
      }
      return { segs, avail: Math.max(0, dist - 12) };
    };
    for (const rd of this.roads) {
      if (!rd.elevated || rd.approach) continue;
      const top = H(rd);
      rd.py.fill(this.roadY + top);
      for (const end of [0, 1]) {
        const id = nodeOf.get(rd.id + ':' + end);
        const h0 = id === undefined ? 0 : nodeH(id);
        if (h0 >= top) continue;
        let dH = top - h0;
        const need = dH * 16;
        const ap = h0 === 0 && id !== undefined ? approach(rd, end, need) : { segs: [], avail: 0 };
        const rOut = Math.min(ap.avail, need);
        const rIn = Math.min(need - rOut, rd.length * 0.45);
        const R = Math.max(1, rOut + rIn);
        // no room for the ramp: a lower deck (still clear of cars below)
        if (R < need) dH = Math.min(dH, Math.max(4.5, R * 0.13));
        const ramp = (u) => h0 + dH * sm(Math.max(0, Math.min(1, u / R)));
        for (let i = 0; i < rd.N; i++) {
          const s = end ? rd.length - rd.s[i] : rd.s[i];
          rd.py[i] = Math.min(rd.py[i], this.roadY + ramp(rOut + s));
        }
        for (const { o, k, off } of ap.segs) {
          o.elevated = 1; o.level = 0; o.approach = true;
          for (let i = 0; i < o.N; i++) {
            const d = off + (k === 0 ? o.s[i] : o.length - o.s[i]);
            const u = rOut - d;
            if (u > 0) o.py[i] = Math.max(o.py[i], this.roadY + ramp(u));
          }
        }
      }
    }
  }

  // Where roads meeting at a node still disagree on height (a stub joining
  // a flyover mid-span, a capped short deck next to a full one), ramp the
  // lower ones up to the highest within their own length.
  _seal(jSamples) {
    for (let pass = 0; pass < 3; pass++) {
      let changed = 0;
      for (const [, list] of jSamples) {
        let hi = -Infinity;
        for (const [rd, k] of list) hi = Math.max(hi, rd.py[k]);
        for (const [rd, k] of list) {
          const dH = hi - rd.py[k];
          if (dH < 0.25) continue;
          const L = Math.max(8, dH * 16);
          const sk = rd.s[k];
          for (let i = 0; i < rd.N; i++) {
            const d = Math.abs(rd.s[i] - sk);
            if (d < L) rd.py[i] += dH * (1 - sm(d / L));
          }
          if (!rd.elevated) { rd.elevated = 1; rd.level = 0; rd.approach = true; }
          changed++;
        }
      }
      if (!changed) break;
    }
  }

  // per-road sample arrays are views into big shared blocks: thousands of
  // small typed arrays each carry their own object and allocation overhead
  _f32(n) {
    if (!this._fp || this._fo + n > this._fp.length) { this._fp = new Float32Array(Math.max(n, 1 << 20)); this._fo = 0; }
    const v = this._fp.subarray(this._fo, this._fo + n); this._fo += n; return v;
  }
  _u8(n) {
    if (!this._bp || this._bo + n > this._bp.length) { this._bp = new Uint8Array(Math.max(n, 1 << 20)); this._bo = 0; }
    const v = this._bp.subarray(this._bo, this._bo + n); this._bo += n; return v;
  }

  _key(cx, cz) { return cx * 100003 + cz; }

  _index(rd) {
    for (let i = 0; i < rd.N; i++) { this.hash.add(rd.id, i, rd.px[i], rd.pz[i]); this.fine.add(rd.id, i, rd.px[i], rd.pz[i]); }
  }


  // Traffic signals at the big ground-level junctions. Junction nodes close
  // together (a divided avenue crossing another) form one intersection with
  // one controller; each road arriving from outside gets a stop line, and
  // arms are split into two phases by direction.
  _signals(jSamples) {
    this.signals = [];
    this.sigT = 0;
    for (const rd of this.roads) rd.stops = null;
    const nodes = [];
    for (const [id, list] of jSamples) {
      if (list.length < 2) continue;
      let ok = true, maxW = 0, big = 0, arms = 0;
      for (const [rd, k] of list) {
        if (rd.elevated || rd.waterBridge || rd.py[k] > this.roadY + 0.3 || rd.cls === 6) { ok = false; break; }
        maxW = Math.max(maxW, rd.width[k]);
        if (rd.cls <= 3) big++;
        arms += (k > 0) + (k < rd.N - 1);
      }
      if (!ok || arms < 3 || big < 1) continue;
      const [r0, k0] = list[0];
      nodes.push({ id, list, maxW, big, x: r0.px[k0], z: r0.pz[k0], c: -1 });
    }
    // cluster nodes within 32 m
    const clusters = [];
    for (const n of nodes) {
      if (n.c >= 0) continue;
      const cl = [n]; n.c = clusters.length;
      for (let q = 0; q < cl.length; q++) for (const m of nodes) {
        if (m.c < 0 && (m.x - cl[q].x) ** 2 + (m.z - cl[q].z) ** 2 < 32 * 32) { m.c = n.c; cl.push(m); }
      }
      clusters.push(cl);
    }
    const cands = [];
    for (const cl of clusters) {
      // two different avenues must meet here (a divided avenue's two
      // carriageways share a name, so they count once)
      const roads = new Set(), names = new Set();
      let score = 0;
      for (const n of cl) for (const [rd] of n.list) {
        if (roads.has(rd)) continue;
        roads.add(rd);
        if (rd.cls <= 3) { names.add(rd.name || '#' + rd.id); score += 4 - rd.cls; }
      }
      if (names.size < 2) continue;
      const at = new Map(); // road -> node samples in this cluster
      for (const n of cl) for (const [rd, k] of n.list) { if (!at.has(rd)) at.set(rd, []); at.get(rd).push(k); }
      const arms = [];
      for (const n of cl) for (const [rd, k] of n.list) for (const dir of [1, -1]) {
        if (dir > 0 ? k === 0 : k === rd.N - 1) continue;
        // arms leading to another node of the same intersection are inside it
        if (at.get(rd).some((k2) => k2 !== k && (k - k2) * dir > 0 && Math.abs(rd.s[k] - rd.s[k2]) < 45)) continue;
        const hw = n.maxW * 0.5 + 1.5;
        const D = hw + 4.6; // stop line distance from the node
        const room = dir > 0 ? rd.s[k] : rd.length - rd.s[k];
        if (room < D + 6) continue;
        const at_ = (d) => { const s = rd.s[k] - dir * d; let i = Math.round(s / rd.step); return Math.max(0, Math.min(rd.N - 1, i)); };
        // the arm points away from the node: -dir along the road
        const ox = -rd.tx[k] * dir, oz = -rd.tz[k] * dir;
        arms.push({ rd, k, dir, hw, iStop: at_(D), iWalk: at_(hw + 2.1), ox, oz, inbound: !rd.oneway || dir > 0, w: rd.width[k] });
      }
      if (arms.length < 3) continue;
      // phases: the widest arm's axis vs the cross direction
      let main = arms[0];
      for (const a of arms) if (a.w > main.w || (a.w === main.w && a.rd.cls < main.rd.cls)) main = a;
      for (const a of arms) a.ph = Math.abs(a.ox * main.ox + a.oz * main.oz) > 0.6 ? 0 : 1;
      const used = [0, 0];
      for (const a of arms) if (a.inbound) used[a.ph]++;
      if (!used[0] || !used[1]) continue;
      let cx = 0, cz = 0;
      for (const n of cl) { cx += n.x; cz += n.z; }
      const g0 = 15 + Math.random() * 6, g1 = 10 + Math.random() * 4;
      cands.push({ x: cx / cl.length, z: cz / cl.length, arms, g: [g0, g1], cycle: g0 + g1 + 10, off: Math.random() * 60, score: score + arms.length });
    }
    // biggest first, none closer than 110 m to another
    cands.sort((a, b) => b.score - a.score);
    for (const sig of cands) {
      if (this.signals.some((o) => (o.x - sig.x) ** 2 + (o.z - sig.z) ** 2 < 110 * 110)) continue;
      sig.id = this.signals.length;
      this.signals.push(sig);
      for (const a of sig.arms) if (a.inbound) {
        if (!a.rd.stops) a.rd.stops = [];
        a.rd.stops.push({ i: a.iStop, dir: a.dir, sig: sig.id, ph: a.ph });
      }
    }
  }

  // An extra drivable strip (car park deck or ramp) from a to b, linearly
  // graded: it only takes part in surface lookups, nothing drives it on its own.
  // par: 1 / 2 = solid wall on the left / right edge
  addStrip(ax, az, ay, bx, bz, by, width, par = 0) {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.ceil(len / 2) + 1);
    const tx = (bx - ax) / len, tz = (bz - az) / len;
    const r = {
      id: this.roads.length, name: null, cls: 6, oneway: true, elevated: 1, carpark: true, waterBridge: false, closed: false, N: n, vtx: [],
      px: new Float32Array(n), pz: new Float32Array(n), py: new Float32Array(n),
      tx: new Float32Array(n).fill(tx), tz: new Float32Array(n).fill(tz), rx: new Float32Array(n).fill(-tz), rz: new Float32Array(n).fill(tx),
      s: new Float32Array(n), width: new Float32Array(n).fill(width), junction: new Uint8Array(n), links: [], walk: 0,
      par: new Uint8Array(n).fill(typeof par === 'function' ? 0 : par), keep: new Uint8Array(n),
    };
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      if (typeof par === 'function') r.par[i] = par(f);
      r.px[i] = ax + (bx - ax) * f; r.pz[i] = az + (bz - az) * f; r.py[i] = ay + (by - ay) * f; r.s[i] = len * f;
    }
    r.length = len; r.step = len / (n - 1);
    this.roads.push(r);
    this._index(r);
    return r;
  }

  // 0 green, 1 amber, 2 red for phase ph of signal id
  sigState(id, ph) {
    const g = this.signals[id];
    const t = (this.sigT + g.off) % g.cycle;
    const start = ph ? g.g[0] + 5 : 0, end = start + g.g[ph];
    if (t >= start && t < end) return 0;
    if (t >= end && t < end + 3) return 1;
    return 2;
  }

  _links(jSamples) {
    this.patches = [];
    for (const [, list] of jSamples) {
      if (list.length < 2) continue;
      let maxW = 0;
      for (const [rd, k] of list) maxW = Math.max(maxW, rd.width[k]);
      // kerbs and lamps stay clear of the junction
      for (const [rd, k] of list) {
        const reach = maxW * 0.5 + 3;
        for (let q = k; q >= 0 && rd.s[k] - rd.s[q] < reach; q--) rd.junction[q] = 3;
        for (let q = k; q < rd.N && rd.s[q] - rd.s[k] < reach; q++) rd.junction[q] = 3;
      }
      for (const [a, i] of list) for (const [b, j] of list) if (a !== b || i !== j) a.links.push({ i, b: b.id, j });
      const [r0, k0] = list[0];
      if (list.length >= 2 && !(list.length === 2 && list[0][0] !== list[1][0] && (list[0][1] === 0 || list[0][1] === r0.N - 1) && (list[1][1] === 0 || list[1][1] === list[1][0].N - 1) && list[0][0].width[0] === list[1][0].width[0])) {
        this.patches.push([r0, k0, maxW * 0.5 + 1.5]);
      }
    }
    for (const rd of this.roads) rd.links.sort((p, q) => p.i - q.i);
  }

  // Nearest centreline sample to (x, z) over all roads (or only ground-level
  // roads with ground = true). Returns { road, i, dist, edge, lat, x, z, y }.
  nearest(x, z, ring = 2, skip = -1, out = {}, ground = false) {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let bd = Infinity, br = -1, bi = -1;
    for (let ix = -ring; ix <= ring; ix++) for (let iz = -ring; iz <= ring; iz++) {
      const arr = this.hash.at(cx + ix, cz + iz);
      if (!arr) continue;
      for (let k = 0; k < arr.length; k += 2) {
        if (arr[k] === skip) continue;
        const rd = this.roads[arr[k]];
        if (ground && rd.elevated || rd.carpark) continue;
        const i = arr[k + 1];
        const dx = rd.px[i] - x, dz = rd.pz[i] - z, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; br = arr[k]; bi = i; }
      }
    }
    if (br < 0) return null;
    return this._fill(this.roads[br], bi, x, z, out);
  }

  // The road surface under (x, z) for something at height yRef: the
  // highest deck not more than `step` above it (so ramps can be climbed and
  // flyovers overhead are ignored). Also reports `block` when a deck's
  // body sits at car height (the side of a ramp or flyover), and `deep`:
  // how far inside (negative) any road surface at about our height we are.
  surface(x, z, yRef, out = {}, step = 0.6) {
    const c = 16, cx = Math.floor(x / c), cz = Math.floor(z / c);
    let best = null, by = -Infinity;
    out.block = false;
    out.deep = 1e9; // how far inside the nearest road surface at our level
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      const arr = this.fine.at(cx + ix, cz + iz);
      if (!arr) continue;
      for (let k = 0; k < arr.length; k += 2) {
        const rd = this.roads[arr[k]], i = arr[k + 1];
        const dx = x - rd.px[i], dz = z - rd.pz[i];
        const lat = dx * rd.rx[i] + dz * rd.rz[i], along = dx * rd.tx[i] + dz * rd.tz[i];
        if (Math.abs(along) > rd.step * 0.75 + 0.2) continue;
        if (Math.abs(lat) > rd.width[i] * 0.5 + 0.6) continue;
        const y = rd.py[i];
        if (y <= yRef + step && y > yRef - 1.5) out.deep = Math.min(out.deep, Math.abs(lat) - rd.width[i] * 0.5);
        if (y <= yRef + step) { if (y > by) { by = y; best = [rd, i]; } }
        else if (rd.elevated && !rd.carpark && (y - 1.4 < yRef + 1.6 || y - this.roadY < 5.2)) out.block = true;
      }
    }
    if (!best) return null;
    return this._fill(best[0], best[1], x, z, out);
  }

  // The built pavement under (x, z), if any: a ground street's kerbed
  // sidewalk (see cityRoads), at its top surface. { road, i, y } or null.
  pavement(x, z, yRef, out = {}) {
    const c = 16, cx = Math.floor(x / c), cz = Math.floor(z / c);
    let best = null, ba = Infinity;
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      const arr = this.fine.at(cx + ix, cz + iz);
      if (!arr) continue;
      for (let k = 0; k < arr.length; k += 2) {
        const rd = this.roads[arr[k]];
        if (!rd.walk || !rd.kerb || rd.elevated) continue;
        const i = arr[k + 1];
        const dx = x - rd.px[i], dz = z - rd.pz[i];
        const along = Math.abs(dx * rd.tx[i] + dz * rd.tz[i]);
        if (along > rd.step * 0.6 + 0.15 || along >= ba) continue;
        const lat = dx * rd.rx[i] + dz * rd.rz[i], e = Math.abs(lat) - rd.width[i] * 0.5;
        if (e < -0.05 || e > rd.walk + 0.1) continue;
        if (!(rd.kerb[i] & (lat < 0 ? 1 : 2))) continue;
        if (rd.py[i] > yRef + 0.9 || rd.py[i] < yRef - 2) continue;
        ba = along; best = rd; out.i = i;
      }
    }
    if (!best) return null;
    out.road = best; out.y = best.py[out.i] + (best.walkH || 0.2);
    return out;
  }

  // Side-by-side roads at different heights (a ramp leaving a flyover, a
  // deck running above the edge of the avenue below) are drawn from OSM
  // centre lines with nominal widths, so their slabs and parapets cut into
  // each other. Narrow both where they overlap so a gap is left between
  // them, tapering the width in and out.
  _squeeze() {
    const GAP = 0.9, R = this.roadY;
    const caps = this.roads.map((rd) => null);
    this.roads.forEach((rd, a) => {
      for (let i = 0; i < rd.N; i++) {
        const c = 16, cx = Math.floor(rd.px[i] / c), cz = Math.floor(rd.pz[i] / c);
        for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
          const arr = this.fine.at(cx + ix, cz + iz);
          if (!arr) continue;
          for (let k = 0; k < arr.length; k += 2) {
            const b = arr[k]; if (b === a) continue;
            const q = this.roads[b], j = arr[k + 1];
            if (rd.py[i] < R + 0.3 && q.py[j] < R + 0.3) continue;
            const dy = Math.abs(q.py[j] - rd.py[i]);
            if (dy < 0.4 || dy > 5.2) continue;
            if (Math.abs(rd.tx[i] * q.tx[j] + rd.tz[i] * q.tz[j]) < 0.85) continue;
            const dx = q.px[j] - rd.px[i], dz = q.pz[j] - rd.pz[i];
            if (Math.abs(dx * rd.tx[i] + dz * rd.tz[i]) > 3) continue;
            const lat = Math.abs(dx * rd.rx[i] + dz * rd.rz[i]), wa = rd.width[i], wb = q.width[j];
            if (lat > (wa + wb) / 2 + GAP) continue;
            if (lat - GAP < 5.2) continue; // stacked in the data: narrowing can't part them
            const cap = 2 * Math.max(0, lat - GAP) * wa / (wa + wb);
            const cs = caps[a] || (caps[a] = new Float32Array(rd.N).fill(1e9));
            cs[i] = Math.min(cs[i], cap);
          }
        }
      }
    });
    let n = 0;
    this.roads.forEach((rd, a) => {
      const cs = caps[a];
      if (!cs) return;
      for (let i = 1; i < rd.N; i++) cs[i] = Math.min(cs[i], cs[i - 1] + 0.12 * (rd.s[i] - rd.s[i - 1]));
      for (let i = rd.N - 2; i >= 0; i--) cs[i] = Math.min(cs[i], cs[i + 1] + 0.12 * (rd.s[i + 1] - rd.s[i]));
      const wMin = Math.max(5.2, rd.width[0] * 0.45);
      for (let i = 0; i < rd.N; i++) if (cs[i] < rd.width[i]) { rd.width[i] = Math.max(Math.min(wMin, rd.width[i]), cs[i]); n++; }
    });
    this.squeezed = n;
  }

  // another road's surface within r metres of (x, z) at about height y
  deckNear(x, z, y, r, skip = -1) {
    const c = 16, cx = Math.floor(x / c), cz = Math.floor(z / c);
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      const arr = this.fine.at(cx + ix, cz + iz);
      if (!arr) continue;
      for (let k = 0; k < arr.length; k += 2) {
        if (arr[k] === skip) continue;
        const rd = this.roads[arr[k]], i = arr[k + 1];
        if (Math.abs(rd.py[i] - y) > 0.5) continue;
        const dx = x - rd.px[i], dz = z - rd.pz[i];
        if (Math.abs(dx * rd.tx[i] + dz * rd.tz[i]) > rd.step * 0.75 + 0.2) continue;
        if (Math.abs(dx * rd.rx[i] + dz * rd.rz[i]) < rd.width[i] * 0.5 + r) return rd;
      }
    }
    return null;
  }

  // a road (other than `skip`) within r metres of (x, z) whose surface is
  // below yMax there (the streets and ramps under a deck)
  roadBelow(x, z, r, skip, yMax) {
    const c = 16, cx = Math.floor(x / c), cz = Math.floor(z / c);
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      const arr = this.fine.at(cx + ix, cz + iz);
      if (!arr) continue;
      for (let k = 0; k < arr.length; k += 2) {
        if (arr[k] === skip) continue;
        const rd = this.roads[arr[k]], i = arr[k + 1];
        if (rd.py[i] > yMax) continue;
        const dx = rd.px[i] - x, dz = rd.pz[i] - z, lim = rd.width[i] * 0.5 + r;
        if (dx * dx + dz * dz < lim * lim) return rd;
      }
    }
    return null;
  }

  // is any road (other than `skip`) within r metres of (x, z)? (r <= 16)
  roadNear(x, z, r, skip = -1, ground = true) {
    const c = 16, cx = Math.floor(x / c), cz = Math.floor(z / c);
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      const arr = this.fine.at(cx + ix, cz + iz);
      if (!arr) continue;
      for (let k = 0; k < arr.length; k += 2) {
        if (arr[k] === skip) continue;
        const rd = this.roads[arr[k]];
        if (ground && rd.elevated) continue;
        const i = arr[k + 1], dx = rd.px[i] - x, dz = rd.pz[i] - z;
        const lim = rd.width[i] * 0.5 + r;
        if (dx * dx + dz * dz < lim * lim) return rd;
      }
    }
    return null;
  }

  _fill(rd, i, x, z, out) {
    const N = rd.N;
    const j = Math.min(N - 1, i + 1), h = Math.max(0, i - 1);
    let a = i, b = j;
    const fwd = (x - rd.px[i]) * rd.tx[i] + (z - rd.pz[i]) * rd.tz[i];
    if (fwd < 0) { a = h; b = i; }
    const sx = rd.px[b] - rd.px[a], sz = rd.pz[b] - rd.pz[a];
    const ll = sx * sx + sz * sz || 1;
    const f = a === b ? 0 : Math.max(0, Math.min(1, ((x - rd.px[a]) * sx + (z - rd.pz[a]) * sz) / ll));
    const qx = rd.px[a] + sx * f, qz = rd.pz[a] + sz * f;
    out.road = rd; out.i = i;
    out.x = qx; out.z = qz;
    out.dist = Math.hypot(x - qx, z - qz);
    out.lat = (x - qx) * rd.rx[i] + (z - qz) * rd.rz[i];
    out.edge = out.dist - rd.width[i] * 0.5;
    out.y = rd.py[a] + (rd.py[b] - rd.py[a]) * f;
    return out;
  }

  local(rd, hint, x, z, out = {}, win = 6) {
    let bd = Infinity, bi = hint;
    for (let k = -win; k <= win; k++) {
      const i = hint + k;
      if (i < 0 || i >= rd.N) continue;
      const dx = rd.px[i] - x, dz = rd.pz[i] - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; bi = i; }
    }
    return this._fill(rd, bi, x, z, out);
  }

  edgeDist(x, z, ring = 1) {
    const n = this.nearest(x, z, ring, -1, _tmp, true);
    return n ? n.edge : 1e9;
  }
}
const _tmp = {};
const sm = (t) => t * t * (3 - 2 * t);
export { DECK };

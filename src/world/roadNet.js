import * as THREE from 'three';

// A city's road network: the race loop (road 0) plus every other street as
// an open polyline sampled every ~2 m, with the same per-sample arrays as
// Track (px/py/pz, tx/tz, rx/rz, width) so the road builders can sweep them.
// Finds where roads meet (links, for traffic to turn) and which samples sit
// inside a junction (no kerbs, barriers or lamps there).
export class RoadNet {
  constructor(track, defs, roadY = 2) {
    this.track = track;
    this.cell = 40;
    this.hash = new Map();
    const loop = {
      id: 0, name: null, loop: true, closed: true, N: track.N, step: track.step,
      px: track.px, py: track.py, pz: track.pz, tx: track.tx, tz: track.tz, rx: track.rx, rz: track.rz, width: track.width,
    };
    this.roads = [loop];
    this._index(loop);
    for (const def of defs) {
      const pts = def.pts.map((p) => p.slice());
      // snap both ends onto the centreline of a road already built
      for (const e of [0, pts.length - 1]) {
        const n = this.nearest(pts[e][0], pts[e][1], 2);
        if (n && n.dist < 45) pts[e] = [n.x, n.z];
      }
      const road = this._build(def, pts, roadY);
      this._index(road);
    }
    this._junctions();
    this._kerbClear();
    this._heights(roadY);
  }

  // A kerb or sidewalk that would lie on another road's pavement (shallow
  // merges, roads running close) is left out on that side.
  _kerbClear() {
    for (const r of this.roads) {
      const offs = r.loop ? [0.35, 3, 5.9] : [0.3, 2.4, 4.6];
      for (let i = 0; i < r.N; i++) for (const side of [-1, 1]) {
        const bit = side < 0 ? 1 : 2;
        if (r.junction[i] & bit) continue;
        for (const o of offs) {
          const lat = (r.width[i] * 0.5 + o) * side;
          const n = this.nearest(r.px[i] + r.rx[i] * lat, r.pz[i] + r.rz[i] * lat, 1, r.id, _tmp);
          if (n && n.edge < 0.2) { r.junction[i] |= bit; break; }
        }
      }
    }
  }

  // Streets meet the loop at the loop's height (it rises onto bridge
  // ramps): ease each street's profile to it over ~50 m around the link.
  _heights(roadY) {
    const loop = this.roads[0];
    for (const r of this.roads) {
      if (r.loop) continue;
      const ls = r.links.filter((l) => l.b === 0);
      if (!ls.length) continue;
      for (let k = 0; k < r.N; k++) {
        let y = roadY;
        for (const l of ls) {
          const d = Math.abs(k - l.i) * r.step;
          const t = Math.max(0, Math.min(1, (d - 4) / 46));
          const w = 1 - t * t * (3 - 2 * t);
          y += (loop.py[l.j] - roadY) * w;
        }
        r.py[k] = y;
      }
    }
  }

  _key(cx, cz) { return cx * 100003 + cz; }

  _index(road) {
    road.junction = new Uint8Array(road.N);
    road.links = [];
    for (let i = 0; i < road.N; i++) {
      const k = this._key(Math.floor(road.px[i] / this.cell), Math.floor(road.pz[i] / this.cell));
      let arr = this.hash.get(k);
      if (!arr) this.hash.set(k, (arr = []));
      arr.push(road.id, i);
    }
  }

  _build(def, pts, roadY) {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, roadY, z)), false, 'centripetal', 0.5);
    curve.arcLengthDivisions = 2000;
    const L = curve.getLength();
    const N = Math.max(3, Math.round(L / 2) + 1);
    const r = {
      id: this.roads.length, name: def.name, closed: false, N, step: L / (N - 1), length: L,
      px: new Float32Array(N), py: new Float32Array(N), pz: new Float32Array(N),
      tx: new Float32Array(N), tz: new Float32Array(N), rx: new Float32Array(N), rz: new Float32Array(N),
      width: new Float32Array(N).fill(def.w),
    };
    const v = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      curve.getPointAt(i / (N - 1), v);
      r.px[i] = v.x; r.py[i] = roadY; r.pz[i] = v.z;
    }
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
      let dx = r.px[b] - r.px[a], dz = r.pz[b] - r.pz[a];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      r.tx[i] = dx; r.tz[i] = dz; r.rx[i] = -dz; r.rz[i] = dx;
    }
    this.roads.push(r);
    return r;
  }

  // Nearest centreline sample to (x, z) over all roads (or just `only`, or
  // skipping `skip`). Returns { road, i, dist, edge, x, z, y } or null.
  nearest(x, z, ring = 2, skip = -1, out = {}) {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let bd = Infinity, br = -1, bi = -1;
    for (let ix = -ring; ix <= ring; ix++) for (let iz = -ring; iz <= ring; iz++) {
      const arr = this.hash.get(this._key(cx + ix, cz + iz));
      if (!arr) continue;
      for (let k = 0; k < arr.length; k += 2) {
        if (arr[k] === skip) continue;
        const rd = this.roads[arr[k]], i = arr[k + 1];
        const dx = rd.px[i] - x, dz = rd.pz[i] - z, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; br = arr[k]; bi = i; }
      }
    }
    if (br < 0) return null;
    return this._fill(this.roads[br], bi, x, z, out);
  }

  // refine to the segment around sample i: lateral offset, height, edge distance
  _fill(rd, i, x, z, out) {
    const N = rd.N;
    const j = rd.closed ? (i + 1) % N : Math.min(N - 1, i + 1);
    const h = rd.closed ? (i - 1 + N) % N : Math.max(0, i - 1);
    // pick the neighbouring segment the point falls on
    let a = i, b = j;
    const fwd = (x - rd.px[i]) * rd.tx[i] + (z - rd.pz[i]) * rd.tz[i];
    if (fwd < 0) { a = h; b = i; }
    const sx = rd.px[b] - rd.px[a], sz = rd.pz[b] - rd.pz[a];
    const ll = sx * sx + sz * sz || 1;
    const f = Math.max(0, Math.min(1, ((x - rd.px[a]) * sx + (z - rd.pz[a]) * sz) / ll));
    const qx = rd.px[a] + sx * f, qz = rd.pz[a] + sz * f;
    out.road = rd; out.i = i; out.f = fwd < 0 ? i - (1 - f) : i + f;
    out.x = qx; out.z = qz;
    out.dist = Math.hypot(x - qx, z - qz);
    out.lat = (x - qx) * rd.rx[i] + (z - qz) * rd.rz[i];
    out.edge = out.dist - rd.width[i] * 0.5;
    out.y = rd.py[a] + (rd.py[b] - rd.py[a]) * f;
    return out;
  }

  // Cheap tracking: search a few samples around a known position on a road.
  local(rd, hint, x, z, out = {}, win = 6) {
    let bd = Infinity, bi = hint;
    for (let k = -win; k <= win; k++) {
      let i = hint + k;
      if (rd.closed) i = (i + rd.N) % rd.N; else if (i < 0 || i >= rd.N) continue;
      const dx = rd.px[i] - x, dz = rd.pz[i] - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; bi = i; }
    }
    return this._fill(rd, bi, x, z, out);
  }

  // Distance from (x, z) to the nearest road edge (negative = on a road).
  edgeDist(x, z, ring = 2) {
    const n = this.nearest(x, z, ring, -1, _tmp);
    return n ? n.edge : 1e9;
  }

  _junctions() {
    const pts = [];
    for (const a of this.roads) {
      const ha = a.width[0] * 0.5;
      for (let i = 0; i < a.N; i++) {
        const x = a.px[i], z = a.pz[i];
        const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
        // nearest sample of each other road around here
        const best = new Map();
        for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
          const arr = this.hash.get(this._key(cx + ix, cz + iz));
          if (!arr) continue;
          for (let k = 0; k < arr.length; k += 2) {
            if (arr[k] === a.id) continue;
            const b = this.roads[arr[k]], j = arr[k + 1];
            const dx = b.px[j] - x, dz = b.pz[j] - z;
            const along = dx * a.tx[i] + dz * a.tz[i], lat = dx * a.rx[i] + dz * a.rz[i];
            // the other road's pavement reaches this sample: open this side
            // (bit 1 = left, bit 2 = right) so kerbs and barriers break
            if (Math.abs(along) < b.width[j] * 0.5 + 3.5 && Math.abs(lat) < a.width[i] * 0.5 + 7) {
              if (lat > 1) a.junction[i] |= 2;
              else if (lat < -1) a.junction[i] |= 1;
              else a.junction[i] |= 4;
            }
            const d = Math.hypot(dx, dz);
            const cur = best.get(arr[k]);
            if (!cur || d < cur[1]) best.set(arr[k], [j, d]);
          }
        }
        // a link where the two centrelines meet (local minimum of distance)
        for (const [bid, [j, d]] of best) {
          if (d > 2.6) continue;
          const b = this.roads[bid];
          const prev = a.links[a.links.length - 1];
          if (prev && prev.b === bid && Math.abs(prev.i - i) < 8) {
            if (d < prev.d) { prev.i = i; prev.j = j; prev.d = d; }
            continue;
          }
          a.links.push({ i, b: bid, j, d });
          pts.push([x, z, Math.max(ha, b.width[j] * 0.5) + 2.5]);
        }
      }
    }
    // junction patches (deduplicated)
    this.patches = [];
    for (const p of pts) if (!this.patches.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 6)) this.patches.push(p);
  }
}
const _tmp = {};

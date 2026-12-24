import * as THREE from 'three';
import { TRACK_POINTS, ZONES, ZONE_LIST } from './trackData.js';

// Track: dense arc-length samples of the road spline with frames, widths,
// curvature, a precomputed racing line and a speed profile. All spatial
// queries for physics, AI, race progress and world building go through here.
export class Track {
  constructor() {
    const pts = TRACK_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
    curve.arcLengthDivisions = 6000;
    this.curve = curve;
    const L = curve.getLength();
    const N = Math.floor(L / 2);
    this.N = N;
    this.length = L;
    this.step = L / N;

    this.px = new Float32Array(N); this.py = new Float32Array(N); this.pz = new Float32Array(N);
    this.tx = new Float32Array(N); this.tz = new Float32Array(N);
    this.rx = new Float32Array(N); this.rz = new Float32Array(N);
    this.width = new Float32Array(N);
    this.zone = new Uint8Array(N);
    this.curv = new Float32Array(N);
    this.grade = new Float32Array(N);

    const nCtrl = pts.length;
    // place names: a point's 5th entry names the road from there on (wraps around)
    this.labels = [];
    this.label = new Uint8Array(N);
    const ctrlLabel = [];
    let cur = [...TRACK_POINTS].reverse().find((p) => p[4])?.[4];
    for (const p of TRACK_POINTS) {
      if (p[4]) cur = p[4];
      const l = cur || ZONES[p[3]].label;
      if (!this.labels.includes(l)) this.labels.push(l);
      ctrlLabel.push(this.labels.indexOf(l));
    }
    const v = new THREE.Vector3();
    const rawW = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = i / N;
      curve.getPointAt(u, v);
      this.px[i] = v.x; this.py[i] = v.y; this.pz[i] = v.z;
      const t = curve.getUtoTmapping(u);
      const seg = Math.min(nCtrl - 1, Math.floor(t * nCtrl));
      const zname = TRACK_POINTS[seg][3];
      this.zone[i] = ZONES[zname].id;
      this.label[i] = ctrlLabel[seg];
      rawW[i] = ZONES[zname].width;
    }
    // Smooth widths so transitions between regions taper naturally.
    const W = 30;
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let k = -W; k <= W; k++) s += rawW[(i + k + N) % N];
      this.width[i] = s / (2 * W + 1);
    }
    // Smooth heights a bit to remove spline wobble on long grades.
    const sy = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let k = -10; k <= 10; k++) s += this.py[(i + k + N) % N];
      sy[i] = s / 21;
    }
    this.py.set(sy);

    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      let dx = this.px[b] - this.px[a], dz = this.pz[b] - this.pz[a];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      this.tx[i] = dx; this.tz[i] = dz;
      this.rx[i] = -dz; this.rz[i] = dx;
      this.grade[i] = (this.py[b] - this.py[a]) / (2 * this.step);
    }
    for (let i = 0; i < N; i++) {
      const a = (i - 2 + N) % N, b = (i + 2) % N;
      const dtx = this.tx[b] - this.tx[a], dtz = this.tz[b] - this.tz[a];
      this.curv[i] = (dtx * this.rx[i] + dtz * this.rz[i]) / (4 * this.step);
    }
    this._buildRacingLine();
    this._buildSpatialHash();
  }

  zoneName(i) { return ZONE_LIST[this.zone[i]]; }
  placeName(i) { return this.labels[this.label[i]]; }

  wrap(i) { return ((i % this.N) + this.N) % this.N; }

  // Minimum-curvature racing line via iterative relaxation (elastic band).
  _buildRacingLine() {
    const N = this.N;
    const off = new Float32Array(N);
    const lim = new Float32Array(N);
    for (let i = 0; i < N; i++) lim[i] = this.width[i] * 0.5 - 2.4;
    const K = 7;
    const tmp = new Float32Array(N);
    for (let it = 0; it < 220; it++) {
      for (let i = 0; i < N; i++) {
        const a = (i - K + N) % N, b = (i + K) % N;
        // positions of neighbours on the current line
        const ax = this.px[a] + this.rx[a] * off[a], az = this.pz[a] + this.rz[a] * off[a];
        const bx = this.px[b] + this.rx[b] * off[b], bz = this.pz[b] + this.rz[b] * off[b];
        const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
        // project midpoint onto this sample's lateral axis
        let o = (mx - this.px[i]) * this.rx[i] + (mz - this.pz[i]) * this.rz[i];
        o = off[i] + (o - off[i]) * 0.6;
        tmp[i] = Math.max(-lim[i], Math.min(lim[i], o));
      }
      off.set(tmp);
    }
    this.lineOff = off;
    // Curvature of the racing line, then a speed profile with braking pass.
    const lx = new Float32Array(N), lz = new Float32Array(N);
    for (let i = 0; i < N; i++) { lx[i] = this.px[i] + this.rx[i] * off[i]; lz[i] = this.pz[i] + this.rz[i] * off[i]; }
    const kk = new Float32Array(N);
    const S = 4;
    for (let i = 0; i < N; i++) {
      const a = (i - S + N) % N, b = (i + S) % N;
      const ax = lx[i] - lx[a], az = lz[i] - lz[a];
      const bx = lx[b] - lx[i], bz = lz[b] - lz[i];
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      const cross = ax * bz - az * bx;
      const ang = Math.asin(Math.max(-1, Math.min(1, cross / (la * lb + 1e-6))));
      kk[i] = Math.abs(ang) / ((la + lb) * 0.5 + 1e-6);
    }
    const ks = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let m = 0;
      for (let k = -3; k <= 3; k++) m = Math.max(m, kk[(i + k + N) % N]);
      ks[i] = m;
    }
    this.lineCurv = ks;
    // Base speed profile for mu=1 (scaled per car at runtime).
    const g = 9.81;
    const vp = new Float32Array(N);
    for (let i = 0; i < N; i++) vp[i] = Math.min(95, Math.sqrt(g * 1.0 / Math.max(ks[i], 1e-4)));
    const decel = 9.0;
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 2 * N; j >= 0; j--) {
        const i = j % N, n = (i + 1) % N;
        const lim2 = Math.sqrt(vp[n] * vp[n] + 2 * decel * this.step);
        if (vp[i] > lim2) vp[i] = lim2;
      }
    }
    this.speedProfile = vp;
  }

  _buildSpatialHash() {
    this.cell = 40;
    this.hash = new Map();
    for (let i = 0; i < this.N; i++) {
      const k = this._key(Math.floor(this.px[i] / this.cell), Math.floor(this.pz[i] / this.cell));
      let arr = this.hash.get(k);
      if (!arr) { arr = []; this.hash.set(k, arr); }
      arr.push(i);
    }
  }
  _key(cx, cz) { return cx * 100003 + cz; }

  // Nearest sample index globally (spatial hash, expands rings until found).
  nearestIndex(x, z, maxRing = 6) {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= maxRing; r++) {
      for (let ix = -r; ix <= r; ix++) for (let iz = -r; iz <= r; iz++) {
        if (Math.max(Math.abs(ix), Math.abs(iz)) !== r) continue;
        const arr = this.hash.get(this._key(cx + ix, cz + iz));
        if (!arr) continue;
        for (const i of arr) {
          const dx = this.px[i] - x, dz = this.pz[i] - z, d = dx * dx + dz * dz;
          if (d < bd) { bd = d; best = i; }
        }
      }
      if (best >= 0 && r >= 1) break;
    }
    if (best < 0) {
      for (let i = 0; i < this.N; i++) {
        const dx = this.px[i] - x, dz = this.pz[i] - z, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = i; }
      }
    }
    return { index: best, dist: Math.sqrt(bd) };
  }

  // Distance from (x,z) to the nearest road edge, counting a city's other
  // streets too (for world building). Negative = on a road.
  edgeDist(x, z) {
    if (this.net) return this.net.edgeDist(x, z, 3);
    const r = this.nearestIndex(x, z, 3);
    return r.index < 0 ? 1e9 : r.dist - this.width[r.index] * 0.5;
  }

  // Distance from (x,z) to the road centreline (for world building).
  distToRoad(x, z) {
    const r = this.nearestIndex(x, z, 3);
    if (r.index < 0) return { dist: 1e9, index: -1 };
    return r;
  }

  // Local projection near a hint index. Fills `out` with s, lateral offset,
  // fractional index, road height and frame vectors.
  project(x, z, hint, out, window = 24) {
    const N = this.N;
    let best = hint, bd = Infinity;
    for (let k = -window; k <= window; k++) {
      const i = (hint + k + N) % N;
      const dx = this.px[i] - x, dz = this.pz[i] - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    // Refine along the segment
    const i0 = best, i1 = (best + 1) % N;
    const ax = this.px[i0], az = this.pz[i0];
    const sx = this.px[i1] - ax, sz = this.pz[i1] - az;
    let f = ((x - ax) * sx + (z - az) * sz) / (sx * sx + sz * sz);
    let base = i0;
    if (f < 0) { base = (i0 - 1 + N) % N; f += 1; }
    f = Math.max(0, Math.min(1, f));
    const b1 = (base + 1) % N;
    const cx = this.px[base] + (this.px[b1] - this.px[base]) * f;
    const cz = this.pz[base] + (this.pz[b1] - this.pz[base]) * f;
    const rx = this.rx[base] + (this.rx[b1] - this.rx[base]) * f;
    const rz = this.rz[base] + (this.rz[b1] - this.rz[base]) * f;
    const rl = Math.hypot(rx, rz) || 1;
    out.index = best;
    out.base = base;
    out.frac = f;
    out.s = (base + f) * this.step;
    out.rx = rx / rl; out.rz = rz / rl;
    out.tx = out.rz; out.tz = -out.rx;
    out.lat = (x - cx) * out.rx + (z - cz) * out.rz;
    out.y = this.py[base] + (this.py[b1] - this.py[base]) * f;
    out.halfW = (this.width[base] + (this.width[b1] - this.width[base]) * f) * 0.5;
    out.grade = this.grade[base];
    return out;
  }

  // World position at arc length s with lateral offset.
  pointAt(s, lat, out) {
    const N = this.N;
    let fi = s / this.step;
    fi = ((fi % N) + N) % N;
    const i0 = Math.floor(fi), i1 = (i0 + 1) % N, f = fi - i0;
    const rx = this.rx[i0] + (this.rx[i1] - this.rx[i0]) * f;
    const rz = this.rz[i0] + (this.rz[i1] - this.rz[i0]) * f;
    out.x = this.px[i0] + (this.px[i1] - this.px[i0]) * f + rx * lat;
    out.z = this.pz[i0] + (this.pz[i1] - this.pz[i0]) * f + rz * lat;
    out.y = this.py[i0] + (this.py[i1] - this.py[i0]) * f;
    out.heading = Math.atan2(this.tx[i0], this.tz[i0]);
    out.index = i0;
    return out;
  }

  lineOffsetAt(s) {
    const N = this.N;
    let fi = ((s / this.step) % N + N) % N;
    const i0 = Math.floor(fi), i1 = (i0 + 1) % N, f = fi - i0;
    return this.lineOff[i0] + (this.lineOff[i1] - this.lineOff[i0]) * f;
  }
  speedAt(s) {
    const N = this.N;
    const i = Math.floor((((s / this.step) % N) + N) % N);
    return this.speedProfile[i];
  }
  widthAt(s) {
    const N = this.N;
    const i = Math.floor((((s / this.step) % N) + N) % N);
    return this.width[i];
  }
  // Signed forward distance from s0 to s1 along the loop in (-L/2, L/2].
  deltaS(s0, s1) {
    let d = s1 - s0;
    const L = this.length;
    while (d > L / 2) d -= L;
    while (d <= -L / 2) d += L;
    return d;
  }
}

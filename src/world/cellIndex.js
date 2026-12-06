// Road samples by grid cell, packed into typed arrays: a Map of small
// arrays per cell costs several times more memory, which matters once the
// whole metro's streets are in one network. at(cx, cz) returns the cell's
// list [roadId, sample, roadId, sample, ...] (or null), in road order.
export class CellIndex {
  constructor(size) {
    this.size = size;
    this.W = this.H = 0;
    this.off = new Uint32Array(1);
    this.data = new Int32Array(0);
    this.extra = new Map(); // cells touched by roads added after build()
  }

  build(roads) {
    const c = this.size;
    let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity;
    for (const rd of roads) for (let i = 0; i < rd.N; i++) {
      const a = Math.floor(rd.px[i] / c), b = Math.floor(rd.pz[i] / c);
      if (a < i0) i0 = a; if (a > i1) i1 = a; if (b < j0) j0 = b; if (b > j1) j1 = b;
    }
    if (i0 > i1) return;
    const W = i1 - i0 + 1, H = j1 - j0 + 1;
    const off = new Uint32Array(W * H + 1);
    for (const rd of roads) for (let i = 0; i < rd.N; i++) off[(Math.floor(rd.pz[i] / c) - j0) * W + Math.floor(rd.px[i] / c) - i0 + 1]++;
    for (let q = 1; q <= W * H; q++) off[q] += off[q - 1];
    const cur = off.slice(0, W * H), data = new Int32Array(off[W * H] * 2);
    for (const rd of roads) for (let i = 0; i < rd.N; i++) {
      const q = (Math.floor(rd.pz[i] / c) - j0) * W + Math.floor(rd.px[i] / c) - i0;
      const o = cur[q]++ * 2;
      data[o] = rd.id; data[o + 1] = i;
    }
    Object.assign(this, { i0, j0, W, H, off, data });
  }

  // one more sample after build() (car park decks)
  add(id, i, x, z) {
    const a = Math.floor(x / this.size), b = Math.floor(z / this.size), k = a * 100003 + b;
    const old = this.at(a, b);
    const arr = new Int32Array((old ? old.length : 0) + 2);
    if (old) arr.set(old);
    arr[arr.length - 2] = id; arr[arr.length - 1] = i;
    this.extra.set(k, arr);
  }

  at(a, b) {
    if (this.extra.size) { const e = this.extra.get(a * 100003 + b); if (e) return e; }
    const i = a - this.i0, j = b - this.j0;
    if (i < 0 || j < 0 || i >= this.W || j >= this.H) return null;
    const q = j * this.W + i, lo = this.off[q], hi = this.off[q + 1];
    return hi > lo ? this.data.subarray(lo * 2, hi * 2) : null;
  }
}

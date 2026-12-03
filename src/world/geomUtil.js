import * as THREE from 'three';

// Accumulates triangles for one material, then emits a single BufferGeometry.
export class GeoBuilder {
  constructor() {
    this.pos = []; this.nor = []; this.uv = []; this.idx = []; this.col = null;
  }
  get count() { return this.pos.length / 3; }
  vert(x, y, z, u, v, nx = 0, ny = 1, nz = 0) {
    this.pos.push(x, y, z); this.uv.push(u, v); this.nor.push(nx, ny, nz);
    return this.count - 1;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }

  // Oriented box. uvMode: 'facade' scales uv by size/tile.
  box(cx, cy, cz, w, h, d, rotY = 0, tile = [1, 1], roofUV = null) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const N = (x, y, z) => [x * c + z * s, y, -x * s + z * c];
    const faces = [
      // normal, 4 corners (local), uv extents (width, height)
      [[0, 0, 1], [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]], w, h],
      [[0, 0, -1], [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]], w, h],
      [[1, 0, 0], [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]], d, h],
      [[-1, 0, 0], [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]], d, h],
      [[0, 1, 0], [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]], -1, -1],
      [[0, -1, 0], [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]], -1, -1],
    ];
    for (const [n, cs, fw, fh] of faces) {
      const nn = N(...n);
      const base = this.count;
      const uvs = fw < 0
        ? (roofUV ? roofUV : [[0, 0], [0.02, 0], [0.02, 0.02], [0, 0.02]])
        : [[0, 0], [fw / tile[0], 0], [fw / tile[0], fh / tile[1]], [0, fh / tile[1]]];
      for (let k = 0; k < 4; k++) {
        const p = P(...cs[k]);
        this.vert(p[0], p[1], p[2], uvs[k][0], uvs[k][1], nn[0], nn[1], nn[2]);
      }
      this.quad(base, base + 1, base + 2, base + 3);
    }
  }

  build(computeNormals = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    if (computeNormals) g.computeVertexNormals();
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// Sweep a 2D profile (lat outward, y) along the road edge between sample
// indices [i0, i1] (inclusive, wrapping). side = +1 right, -1 left.
// edgeOff: lateral distance from road edge where profile x=0 sits.
export function sweepProfile(gb, track, i0, count, side, profile, edgeOff = 0, vScale = 0.25, closed = false) {
  const N = track.N;
  const m = profile.length;
  // profile lengths for u coord
  const ulen = [0];
  for (let k = 1; k < m; k++) ulen.push(ulen[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]));
  const base = gb.count;
  for (let j = 0; j <= count; j++) {
    const i = (i0 + j) % N;
    const hw = track.width[i] * 0.5;
    const rx = track.rx[i] * side, rz = track.rz[i] * side;
    for (let k = 0; k < m; k++) {
      const [px, py] = profile[k];
      const lat = hw + edgeOff + px;
      // approximate normal from profile segment
      const a = profile[Math.max(0, k - 1)], b = profile[Math.min(m - 1, k + 1)];
      let nx = -(b[1] - a[1]), ny = (b[0] - a[0]);
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      gb.vert(track.px[i] + rx * lat, track.py[i] + py, track.pz[i] + rz * lat,
        ulen[k] * 0.5, j * track.step * vScale, rx * nx, ny, rz * nx);
    }
  }
  for (let j = 0; j < count; j++) {
    for (let k = 0; k < m - 1; k++) {
      const a = base + j * m + k, b = a + 1, c = a + m, d = c + 1;
      if (side > 0) gb.quad(a, c, d, b); else gb.quad(a, b, d, c);
    }
  }
}

export function zoneRuns(track) {
  const runs = [];
  const N = track.N;
  // find a boundary to start from so runs don't split across index 0
  let start = 0;
  for (let i = 0; i < N; i++) if (track.zone[i] !== track.zone[(i - 1 + N) % N]) { start = i; break; }
  let cur = { zone: track.zone[start], i0: start, count: 0 };
  for (let k = 1; k <= N; k++) {
    const i = (start + k) % N;
    if (track.zone[i] !== cur.zone || k === N) {
      cur.count = k - (cur.i0 - start + N) % N;
      runs.push(cur);
      cur = { zone: track.zone[i], i0: i, count: 0 };
    }
  }
  return runs;
}

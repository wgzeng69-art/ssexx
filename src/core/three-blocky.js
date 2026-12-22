// Drop-in for 'three' (see vite.config.js): everything from three.js, but the
// round primitives are built with few sides so the whole world reads chunky.
import * as T from 'three/src/Three.js';
export * from 'three/src/Three.js';

export class CylinderGeometry extends T.CylinderGeometry {
  constructor(rt = 1, rb = 1, h = 1, rs = 8, hs = 1, open = false, ts = 0, tl = Math.PI * 2) {
    super(rt, rb, h, Math.max(3, Math.min(rs, Math.max(rt, rb) > 8 ? rs : 8)), hs, open, ts, tl);
  }
}
export class SphereGeometry extends T.SphereGeometry {
  constructor(r = 1, ws = 32, hs = 16, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) {
    const big = r > 60;
    super(r, big ? ws : Math.max(3, Math.min(ws, 8)), big ? hs : Math.max(2, Math.min(hs, 6)), ps, pl, ts, tl);
  }
}
export class TorusGeometry extends T.TorusGeometry {
  constructor(r = 1, tube = 0.4, rs = 12, ts = 48, arc = Math.PI * 2) {
    super(r, tube, Math.min(rs, 4), Math.min(ts, 8), arc);
  }
}
export class CapsuleGeometry extends T.CapsuleGeometry {
  constructor(r = 1, len = 1, cs = 4, rs = 8) { super(r, len, Math.min(cs, 2), Math.min(rs, 8)); }
}
export class LatheGeometry extends T.LatheGeometry {
  constructor(points, segments = 12, ps = 0, pl = Math.PI * 2) { super(points, Math.min(segments, 8), ps, pl); }
}

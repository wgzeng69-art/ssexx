// Car-to-car collision using three circles per car (good fit for a car's
// footprint), resolved with positional correction plus a proper rigid-body
// impulse in the ground plane (linear + yaw).
const OFFS = [-0.32, 0, 0.32];

export function resolveCarCollisions(cars, onHit) {
  const n = cars.length;
  for (let i = 0; i < n; i++) {
    const A = cars[i];
    for (let j = i + 1; j < n; j++) {
      const B = cars[j];
      const dx0 = B.x - A.x, dz0 = B.z - A.z;
      const reach = (A.dims.L + B.dims.L) * 0.5 + 0.5;
      if (dx0 * dx0 + dz0 * dz0 > reach * reach) continue;
      if (Math.abs(A.y - B.y) > 4) continue;
      collidePair(A, B, onHit);
    }
  }
}

function collidePair(A, B, onHit) {
  const afx = Math.sin(A.heading), afz = Math.cos(A.heading);
  const bfx = Math.sin(B.heading), bfz = Math.cos(B.heading);
  const ra = A.dims.W * 0.5, rb = B.dims.W * 0.5;
  let best = null;
  for (const oa of OFFS) {
    const ax = A.x + afx * oa * A.dims.L, az = A.z + afz * oa * A.dims.L;
    for (const ob of OFFS) {
      const bx = B.x + bfx * ob * B.dims.L, bz = B.z + bfz * ob * B.dims.L;
      const dx = bx - ax, dz = bz - az;
      const d2 = dx * dx + dz * dz;
      const rr = ra + rb;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 0.001;
        const pen = rr - d;
        if (!best || pen > best.pen) best = { pen, nx: dx / d, nz: dz / d, ax, az, d };
      }
    }
  }
  if (!best) return;
  const { pen, nx, nz } = best;
  const mA = A.frozen ? 1e9 : A.mass, mB = B.frozen ? 1e9 : B.mass;
  const iA = 1 / mA, iB = 1 / mB;
  // positional correction
  const corr = pen / (iA + iB) * 0.9;
  A.x -= nx * corr * iA; A.z -= nz * corr * iA;
  B.x += nx * corr * iB; B.z += nz * corr * iB;
  // contact point & lever arms
  const cx = best.ax + nx * ra, cz = best.az + nz * ra;
  const rAx = cx - A.x, rAz = cz - A.z, rBx = cx - B.x, rBz = cz - B.z;
  const va = A.worldVel({}), vb = B.worldVel({});
  const wA = A.dyn.r, wB = B.dyn.r;
  const vax = va.x + wA * rAz, vaz = va.z - wA * rAx;
  const vbx = vb.x + wB * rBz, vbz = vb.z - wB * rBx;
  const rvx = vax - vbx, rvz = vaz - vbz;
  const vn = rvx * nx + rvz * nz;
  if (vn <= 0) return;
  const IA = A.dyn.Izz, IB = B.dyn.Izz;
  const rnA = rAz * nx - rAx * nz, rnB = rBz * nx - rBx * nz;
  const e = 0.25;
  const K = iA + iB + (A.frozen ? 0 : rnA * rnA / IA) + (B.frozen ? 0 : rnB * rnB / IB);
  const J = -(1 + e) * vn / K;
  // tangential friction impulse
  const tx = -nz, tz = nx;
  const vt = rvx * tx + rvz * tz;
  const Jt = Math.max(-Math.abs(J) * 0.3, Math.min(Math.abs(J) * 0.3, -vt / (iA + iB)));
  const ix = J * nx + Jt * tx, iz = J * nz + Jt * tz;
  if (!A.frozen) {
    A.setWorldVel(va.x + ix * iA, va.z + iz * iA);
    A.dyn.r += (rAz * ix - rAx * iz) / IA * 0.6;
  }
  if (!B.frozen) {
    B.setWorldVel(vb.x - ix * iB, vb.z - iz * iB);
    B.dyn.r -= (rBz * ix - rBx * iz) / IB * 0.6;
  }
  A.carHit = Math.max(A.carHit, vn);
  B.carHit = Math.max(B.carHit, vn);
  if (onHit) onHit(A, B, vn, cx, (A.y + B.y) / 2 + 0.6, cz);
}

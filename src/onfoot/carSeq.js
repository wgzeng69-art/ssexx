// Keyframed getting in and out of a car.
//
// Every joint has its own key list (time s, value), played back with a
// monotone cubic, so the body moves in stages rather than sliding between two
// poses: the hand finds the handle, the door swings, one foot comes out and
// plants, then the other, the hips rise over the feet, a couple of steps clear
// the door, and the door is pushed shut (and the reverse to get in).
//
// Positions are in the car's frame: lat = metres out from the centre line
// toward the door side, along = metres forward. yaw = turn from the car's
// heading toward the door side (pi/2 = facing straight out of the door).
// Limbs are D (door side) and O (other side); leg [flex, knee, foot, out],
// arm [raise, out, elbow] (angles in radians, "out" away from the body).
// wL / wU: how much the keyframes (vs the walk cycle) drive the legs / upper
// body; walk: speed fed to the walk cycle while wL is 0; gnd: 0 = standing on
// the car's floor level, 1 = on the ground outside; door: 0 shut .. 1 open.

const monotone = (keys, t) => {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let k = 0;
  while (k < n - 2 && t > keys[k + 1][0]) k++;
  const [t0, v0] = keys[k], [t1, v1] = keys[k + 1];
  const h = t1 - t0, s = (v1 - v0) / h;
  // tangents: zero at turning points, else a weighted mean of the neighbouring slopes (no overshoot)
  const tan = (i) => {
    if (i <= 0 || i >= n - 1) return 0;
    const sa = (keys[i][1] - keys[i - 1][1]) / (keys[i][0] - keys[i - 1][0]);
    const sb = (keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]);
    if (sa * sb <= 0) return 0;
    return 2 / (1 / sa + 1 / sb);
  };
  let m0 = tan(k), m1 = tan(k + 1);
  if (s === 0) { m0 = m1 = 0; }
  const u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * h * m1;
};

// d = car dims: W2 half width, sz seat z, dF / dR front / rear of the door
export function exitTracks({ W2, sz }) {
  return {
    end: 3.6,
    lat: [[0, W2 - 0.5], [0.65, W2 - 0.48], [0.95, W2 - 0.4], [1.2, W2 - 0.3], [1.45, W2 - 0.15], [1.65, W2 + 0.05], [1.85, W2 + 0.3], [2.2, W2 + 0.6], [2.55, W2 + 0.85], [2.95, W2 + 0.85], [3.25, W2 + 0.6], [3.6, W2 + 0.58]],
    // walks clear behind the open door, then follows it in, pushing it shut
    along: [[0, sz], [1.45, sz], [1.85, sz - 0.05], [2.2, sz - 0.3], [2.55, sz - 0.55], [2.8, sz - 0.5], [3.25, sz - 0.05], [3.6, sz]],
    yaw: [[0, 0], [0.65, 0.1], [0.95, 0.4], [1.2, 0.95], [1.45, 1.45], [1.85, 1.5], [2.2, 1.95], [2.55, 1.6], [2.85, 0.4], [3.6, 0.3]],
    hip: [[0, 0.5], [1.45, 0.5], [1.65, 0.62], [1.85, 0.93], [2.0, 0.95]],
    lean: [[0, -0.12], [0.65, -0.05], [1.2, 0.05], [1.45, 0.15], [1.65, 0.55], [1.85, 0.15], [2.0, 0.03]],
    wL: [[0, 1], [1.9, 1], [2.05, 0]],
    wU: [[0, 1], [3.35, 1], [3.6, 0]],
    walk: [[0, 0], [2.0, 0], [2.1, 1.1], [2.5, 1.1], [2.65, 0.3], [2.85, 0.6], [3.1, 1.2], [3.3, 0.6], [3.45, 0]],
    gnd: [[0, 0], [1.85, 0], [2.0, 1]],
    door: [[0, 0], [0.38, 0], [0.45, 0.08], [0.7, 0.8], [0.85, 0.85], [2.9, 0.85], [3.0, 0.78], [3.25, 0.06], [3.3, 0]],
    look: [[0, 0], [0.3, 0.55], [0.95, 0.3], [1.5, 0], [2.7, 0], [2.85, -0.25], [3.3, 0]],
    legD: [
      [[0, 1.45], [0.8, 1.45], [0.95, 1.35], [1.1, 1.25], [1.2, 1.45], [1.45, 1.5], [1.65, 1.2], [1.85, 0.15], [1.95, 0.1]],
      [[0, 1.45], [0.8, 1.45], [0.95, 1.0], [1.1, 1.1], [1.2, 1.6], [1.45, 1.6], [1.65, 1.3], [1.85, 0.15], [1.95, 0.1]],
      [[0, 0], [0.95, 0.4], [1.2, 0], [1.85, 0]],
      [[0, 0], [0.8, 0.05], [0.95, 0.6], [1.1, 0.75], [1.2, 0.45], [1.45, 0.15], [1.85, 0.05]],
    ],
    legO: [
      [[0, 1.45], [1.2, 1.4], [1.3, 1.25], [1.45, 1.5], [1.65, 1.2], [1.85, 0.15], [1.95, 0.1]],
      [[0, 1.45], [1.2, 1.4], [1.3, 1.0], [1.45, 1.6], [1.65, 1.3], [1.85, 0.15], [1.95, 0.1]],
      [[0, 0], [1.3, 0.35], [1.45, 0]],
      [[0, 0], [1.1, -0.25], [1.3, -0.1], [1.45, 0.12], [1.85, 0.05]],
    ],
    // door-side hand: to the handle, pushes the door open, grips the frame to stand, then pushes the door shut
    armD: [
      [[0, 1.0], [0.2, 0.8], [0.35, 0.55], [0.65, 0.65], [0.95, 0.9], [1.45, 1.35], [1.75, 1.2], [1.95, 0.2], [2.6, 0.15], [2.85, 1.25], [3.15, 1.15], [3.4, 0.15]],
      [[0, 0.1], [0.35, 0.75], [0.65, 1.0], [0.95, 0.5], [1.45, 0.25], [1.95, 0.1], [2.6, 0.08], [2.85, -0.2], [3.15, -0.15], [3.4, 0.08]],
      [[0, 0.7], [0.35, 0.6], [0.65, 0.1], [0.95, 0.5], [1.45, 0.9], [1.75, 0.5], [1.95, 0.2], [2.6, 0.2], [2.85, 0.35], [3.15, 0.05], [3.4, 0.2]],
    ],
    // other hand: off the wheel, pushes on the seat to stand
    armO: [
      [[0, 1.0], [0.6, 1.0], [0.95, 0.6], [1.45, -0.2], [1.75, -0.3], [1.95, 0.15]],
      [[0, 0.1], [1.45, 0.25], [1.95, 0.1]],
      [[0, 0.7], [0.95, 0.5], [1.45, 0.15], [1.95, 0.2]],
    ],
  };
}

export function enterTracks({ W2, sz, dR }) {
  return {
    end: 3.35,
    lat: [[0, W2 + 0.55], [0.5, W2 + 0.55], [0.85, W2 + 0.8], [1.1, W2 + 0.7], [1.35, W2 + 0.45], [1.5, W2 + 0.4], [1.75, W2 + 0.05], [1.95, W2 - 0.15], [2.25, W2 - 0.3], [2.55, W2 - 0.45], [2.65, W2 - 0.5]],
    along: [[0, dR + 0.1], [0.5, dR + 0.1], [0.85, dR - 0.25], [1.1, sz - 0.35], [1.35, sz - 0.1], [1.5, sz]],
    yaw: [[0, -1.57], [0.5, -1.5], [0.85, -0.6], [1.1, 0.3], [1.35, 1.2], [1.5, 1.55], [1.95, 1.55], [2.25, 0.9], [2.55, 0.15], [2.7, 0]],
    hip: [[0, 0.95], [1.5, 0.95], [1.65, 0.8], [1.95, 0.5]],
    lean: [[0, 0.03], [0.35, 0.12], [0.8, 0.05], [1.5, 0.05], [1.7, 0.45], [1.95, 0.15], [2.3, -0.05], [2.7, -0.12]],
    wL: [[0, 0], [1.4, 0], [1.55, 1]],
    wU: [[0, 0], [0.1, 1]],
    walk: [[0, 0], [0.5, 0], [0.6, 0.8], [1.35, 0.8], [1.45, 0]],
    gnd: [[0, 1], [1.6, 1], [1.95, 0]],
    door: [[0, 0], [0.32, 0], [0.4, 0.08], [0.85, 0.85], [2.7, 0.85], [2.85, 0.8], [3.1, 0.06], [3.15, 0]],
    look: [[0, 0], [0.8, 0.3], [1.3, 0], [2.6, 0], [2.75, 0.5], [3.1, 0.2], [3.3, 0]],
    // sitting down facing out: the front-side leg (O) swings in first, then the door-side one
    legD: [
      [[0, 0.1], [1.45, 0.1], [1.65, 0.6], [1.95, 1.45], [2.3, 1.45], [2.4, 1.2], [2.5, 1.1], [2.6, 1.45]],
      [[0, 0.1], [1.45, 0.1], [1.65, 0.9], [1.95, 1.6], [2.3, 1.6], [2.4, 1.0], [2.5, 1.1], [2.6, 1.45]],
      [[0, 0], [2.3, 0], [2.45, 0.4], [2.6, 0]],
      [[0, 0.05], [1.95, 0.15], [2.3, 0.45], [2.45, 0.7], [2.6, 0.05]],
    ],
    legO: [
      [[0, 0.1], [1.45, 0.1], [1.65, 0.6], [1.95, 1.45], [2.0, 1.45], [2.1, 1.25], [2.25, 1.3], [2.35, 1.45]],
      [[0, 0.1], [1.45, 0.1], [1.65, 0.9], [1.95, 1.6], [2.0, 1.6], [2.1, 1.0], [2.25, 1.1], [2.35, 1.45]],
      [[0, 0], [2.0, 0], [2.12, 0.35], [2.35, 0]],
      [[0, 0.05], [1.95, 0.12], [2.05, -0.3], [2.25, -0.2], [2.4, 0]],
    ],
    // door-side hand: takes the handle, pulls the door open, steadies on the frame, reaches out and pulls the door shut, then the wheel
    armD: [
      [[0, 0.15], [0.3, 0.9], [0.45, 0.85], [0.8, 0.7], [1.0, 0.2], [1.6, 1.2], [1.95, 1.1], [2.55, 0.9], [2.7, 0.6], [2.85, 0.6], [3.1, 0.9], [3.3, 1.0]],
      [[0, 0.08], [0.3, 0.15], [0.8, 0.6], [1.0, 0.1], [1.6, 0.3], [1.95, 0.3], [2.55, 0.4], [2.7, 1.0], [2.85, 0.95], [3.1, 0.3], [3.3, 0.1]],
      [[0, 0.2], [0.3, 0.4], [0.8, 0.15], [1.0, 0.2], [1.6, 0.9], [1.95, 0.8], [2.55, 0.5], [2.7, 0.1], [2.85, 0.2], [3.1, 1.0], [3.3, 0.7]],
    ],
    armO: [
      [[0, 0.15], [1.5, 0.15], [1.75, -0.2], [1.95, -0.3], [2.4, 0.3], [2.8, 1.0]],
      [[0, 0.08], [1.95, 0.25], [2.8, 0.1]],
      [[0, 0.2], [1.95, 0.15], [2.8, 0.7]],
    ],
  };
}

// sample every track at time t
export function sample(tr, t) {
  const s = (k) => monotone(k, t);
  return {
    lat: s(tr.lat), along: s(tr.along), yaw: s(tr.yaw), hip: s(tr.hip), lean: s(tr.lean),
    wL: s(tr.wL), wU: s(tr.wU), walk: s(tr.walk), gnd: s(tr.gnd), door: Math.max(0, Math.min(1, s(tr.door))), look: s(tr.look),
    legD: tr.legD.map(s), legO: tr.legO.map(s), armD: tr.armD.map(s), armO: tr.armO.map(s),
  };
}

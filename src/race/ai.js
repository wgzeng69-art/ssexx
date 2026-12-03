// Racing AI. Drives the same physics model as the player through inputs only.
// - follows a precomputed minimum-curvature racing line
// - target speed from the line's curvature with look-ahead braking,
//   scaled by the car's grip and the driver's skill
// - plans overtakes around slower cars, defends a bit, avoids traffic
// - traction management, recovery when stuck or facing the wrong way
const _p = { x: 0, y: 0, z: 0, heading: 0, index: 0 };

export const DRIVER_NAMES = [
  'R. Valen', 'M. Okafor', 'S. Lindqvist', 'K. Tanabe', 'L. Moreau', 'D. Kovac', 'A. Reyes', 'J. Whitlock',
  'T. Brandt', 'N. Sato', 'E. Castell', 'P. Ivers', 'C. Duarte', 'H. Ahn', 'V. Petrov', 'O. Strand',
];

export class AIDriver {
  constructor(car, skill = 0.93, opts = {}) {
    this.car = car;
    this.skill = skill;
    this.aggr = opts.aggression ?? 0.5;
    this.latOffset = 0; // current avoidance offset relative to racing line
    this.planTimer = 0;
    this.stuck = 0;
    this.noisePhase = Math.random() * 100;
    this.lineBias = (Math.random() - 0.5) * 0.8;
    this.rubber = 1;
  }

  update(dt, ctx) {
    const car = this.car;
    const tr = ctx.track;
    const t = car.track;
    const u = car.dyn.u;
    const speed = Math.max(0, u);
    const s = t.s;
    const inp = car.input;

    // --- recovery ---
    const trackYaw = Math.atan2(t.tx, t.tz);
    let rel = car.heading - trackYaw;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    if (ctx.racing && (speed < 1.2 || Math.abs(rel) > 1.9)) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 3) {
      this.stuck = 0;
      this.resets = (this.resets || 0) + 1;
      car.placeAt(tr, s, tr.lineOffsetAt(s));
      return;
    }

    // --- choose lateral target (racing line + overtaking) ---
    const la = 7 + speed * 0.5;
    const halfW = t.halfW;
    let desired = tr.lineOffsetAt(s + la) + this.lineBias;
    this.planTimer -= dt;
    let blocker = null, bd = 1e9;
    for (const o of ctx.cars) {
      if (o === car) continue;
      const ds = tr.deltaS(s, o.track.s);
      if (ds < -2 || ds > 32 + speed * 0.4) continue;
      const dl = o.track.lat - t.lat;
      const closing = speed - o.dyn.u * (o.oncoming ? -1 : 1);
      if (Math.abs(dl) < 2.6 && closing > -1 && ds < bd) { bd = ds; blocker = o; }
    }
    if (blocker) {
      if (this.planTimer <= 0) {
        const ol = blocker.track.lat;
        const roomL = halfW + ol; // space on the left side (negative lat)
        const roomR = halfW - ol;
        const lineNow = tr.lineOffsetAt(s + la);
        // prefer the side with room, biased toward the racing line
        const left = ol - 3.1, right = ol + 3.1;
        const scoreL = roomL - 3 - Math.abs(left - lineNow) * 0.15;
        const scoreR = roomR - 3 - Math.abs(right - lineNow) * 0.15;
        this.passTarget = scoreL > scoreR ? left : right;
        this.planTimer = 0.8;
      }
      desired = this.passTarget;
    }
    desired = Math.max(-halfW + 1.6, Math.min(halfW - 1.6, desired));
    this.latOffset += (desired - this.latOffset) * Math.min(1, dt * 2.2);

    // --- steering towards look-ahead point ---
    tr.pointAt(s + la, this.latOffset, _p);
    const dx = _p.x - car.x, dz = _p.z - car.z;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const lx = fz, lz = -fx;
    const fwd = dx * fx + dz * fz, left = dx * lx + dz * lz;
    const ang = Math.atan2(left, Math.max(0.1, fwd));
    let steer = -ang * (2.4 / (1 + speed * 0.012));
    steer += car.dyn.r * 0.06;
    // slight human imperfection on lower skill
    steer += Math.sin(ctx.time * 1.3 + this.noisePhase) * (1.02 - this.skill) * 0.25;
    inp.steer = Math.max(-1, Math.min(1, steer));

    // --- speed planning ---
    const spec = car.dyn.spec;
    const grip = spec.mu * (car.dyn.handling === 'arcade' ? 1.12 : 1) * car.gripScale;
    const aero = 1 + spec.cl * 0.25;
    const scale = Math.sqrt(grip * aero) * this.skill * this.rubber;
    let vt = 1e9;
    const decel = 8.5 * grip * this.skill;
    const horizon = speed * speed / (2 * decel) + 15;
    for (let k = 0; k <= horizon; k += 4) {
      const vp = tr.speedAt(s + k) * scale;
      const allowed = Math.sqrt(vp * vp + 2 * decel * k);
      if (allowed < vt) vt = allowed;
    }
    if (blocker && bd < 10 && Math.abs(blocker.track.lat - this.latOffset) < 2.2) vt = Math.min(vt, blocker.dyn.u * (blocker.oncoming ? -1 : 1) - 1);
    if (ctx.countdown) vt = 0;
    const err = vt - speed;
    if (err < -0.8) {
      inp.throttle = 0;
      inp.brake = Math.min(1, -err * 0.25);
    } else {
      inp.brake = 0;
      inp.throttle = Math.min(1, 0.35 + err * 0.4);
    }
    // traction management
    const slip = Math.abs(car.dyn.slipR);
    if (slip > 0.14 || car.dyn.spinR > 0.3) inp.throttle *= 0.5;
    inp.handbrake = false;
    // gear: AI uses automatic
    car.dyn.manual = false;
    car.indicator = this.passTarget && blocker ? Math.sign(this.passTarget - t.lat) : 0;
  }
}

// Simple traffic driver: lane keeping, cruise speed, gap keeping.
export class TrafficDriver {
  constructor(car, lane, dir, cruise) {
    this.car = car;
    this.lane = lane; // lateral offset
    this.dir = dir; // +1 with track direction, -1 oncoming
    this.cruise = cruise;
    car.oncoming = dir < 0;
  }
  update(dt, ctx) {
    const car = this.car, tr = ctx.track, t = car.track;
    const speed = car.dyn.u;
    const la = 6 + speed * 0.45;
    tr.pointAt(t.s + la * this.dir, this.lane, _p);
    const dx = _p.x - car.x, dz = _p.z - car.z;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const fwd = dx * fx + dz * fz, left = dx * fz - dz * fx;
    const ang = Math.atan2(left, Math.max(0.1, fwd));
    car.input.steer = Math.max(-1, Math.min(1, -ang * 2.2 + car.dyn.r * 0.05));
    // gap keeping to anything ahead in our lane
    let gap = 1e9, gapSpeed = 0;
    for (const o of ctx.cars) {
      if (o === car) continue;
      const ds = tr.deltaS(t.s, o.track.s) * this.dir;
      if (ds <= 0 || ds > 45) continue;
      if (Math.abs(o.track.lat - this.lane) > 2.2) continue;
      if (ds < gap) { gap = ds; gapSpeed = o.dyn.u * (o.oncoming === car.oncoming ? 1 : -1); }
    }
    const curv = Math.abs(tr.lineCurv[Math.floor(((t.s / tr.step) % tr.N + tr.N) % tr.N)]);
    let vt = Math.min(this.cruise, Math.sqrt(6 / Math.max(curv, 1e-4)));
    if (gap < 45) vt = Math.min(vt, gapSpeed + (gap - 10) * 0.4);
    const err = vt - speed;
    car.input.throttle = err > 0 ? Math.min(0.6, err * 0.3) : 0;
    car.input.brake = err < -1 ? Math.min(1, -err * 0.2) : 0;
    car.input.handbrake = false;
  }
}

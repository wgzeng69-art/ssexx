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
    this.latOffset = 0; // current lateral target relative to the track centre line
    this.planTimer = 0;
    this.stuck = 0;
    this.noisePhase = Math.random() * 100;
    this.lineBias = (Math.random() - 0.5) * 0.8;
    this.rubber = 1;
    this.conf = 1; // confidence 0.8..1: drops after slides and impacts, recovers on clean driving
    this.passSide = 0; // committed overtaking side (-1 / +1), 0 = none
    this.passTimer = 0;
    this.mistake = 0; // seconds left of a driver error
    this.mistakeTimer = 8 + Math.random() * 30;
    this.thr = 0; this.brk = 0; // smoothed pedals
    this.defend = 0;
  }

  // Largest racing-line curvature in the next `dist` metres (1/m).
  _curvAhead(tr, s, dist) {
    let m = 0;
    for (let k = 0; k <= dist; k += 10) {
      const i = Math.floor((((s + k) / tr.step) % tr.N + tr.N) % tr.N);
      m = Math.max(m, Math.abs(tr.lineCurv[i]));
    }
    return m;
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

    // --- confidence: back off after slides / wall hits, recover when clean ---
    const slip = Math.abs(car.dyn.slipR);
    if (slip > 0.2 || car.wallHit > 1) this.conf = Math.max(0.82, this.conf - dt * 0.5 - (car.wallHit > 1 ? 0.06 : 0));
    else this.conf = Math.min(1, this.conf + dt * 0.12);

    // --- human fallibility: rare lifts / wide moments on lower skill ---
    this.mistakeTimer -= dt;
    if (this.mistakeTimer <= 0) {
      this.mistakeTimer = 18 + Math.random() * 40 + this.skill * 60;
      if (ctx.racing && Math.random() < (1.03 - this.skill) * 3) this.mistake = 0.5 + Math.random() * 0.6;
    }
    if (this.mistake > 0) this.mistake -= dt;

    // --- awareness of nearby cars ---
    const la = 7 + speed * 0.5;
    const halfW = t.halfW;
    let desired = tr.lineOffsetAt(s + la) + this.lineBias;
    this.planTimer -= dt;
    this.passTimer -= dt;
    const curvAhead = this._curvAhead(tr, s, 70 + speed * 1.2);
    const tightAhead = curvAhead > 0.012; // a real corner: avoid starting a pass here
    let blocker = null, bd = 1e9;
    let behind = null, behindD = 1e9;
    let sideL = false, sideR = false;
    for (const o of ctx.cars) {
      if (o === car) continue;
      const ds = tr.deltaS(s, o.track.s);
      const dl = o.track.lat - t.lat;
      // side-by-side: never close the door
      if (Math.abs(ds) < 5.5 && Math.abs(dl) < 3.4) { if (dl < 0) sideL = true; else sideR = true; }
      if (ds >= -2 && ds <= 32 + speed * 0.4) {
        const closing = speed - o.dyn.u * (o.oncoming ? -1 : 1);
        if (Math.abs(dl) < 2.6 && closing > -1 && ds < bd) { bd = ds; blocker = o; }
      } else if (ds < -2 && ds > -26 && !o.oncoming && Math.abs(dl) < 3 && -ds < behindD) { behind = o; behindD = -ds; }
    }

    if (blocker) {
      const ol = blocker.track.lat;
      if (this.planTimer <= 0 || !this.passSide) {
        const roomL = halfW + ol; // space on the left side (negative lat)
        const roomR = halfW - ol;
        const lineNow = tr.lineOffsetAt(s + la);
        // commit to a side; prefer the side with room and the inside of the next corner
        const leftT = ol - 3.1, rightT = ol + 3.1;
        const cornerDir = Math.sign(tr.lineOffsetAt(s + 60) - tr.lineOffsetAt(s + 10));
        let scoreL = roomL - 3 - Math.abs(leftT - lineNow) * 0.15 - (cornerDir > 0 ? 0.8 : 0);
        let scoreR = roomR - 3 - Math.abs(rightT - lineNow) * 0.15 - (cornerDir < 0 ? 0.8 : 0);
        // keep the old choice unless the other side is clearly better (hysteresis)
        if (this.passSide < 0) scoreL += 1.5; else if (this.passSide > 0) scoreR += 1.5;
        const lim = halfW - 2.2;
        const okL = leftT >= -lim, okR = rightT <= lim;
        if (!okL) scoreL = -99;
        if (!okR) scoreR = -99;
        this.passSide = scoreL > scoreR ? -1 : 1;
        this.noPass = !okL && !okR;
        this.passTarget = this.passSide < 0 ? leftT : rightT;
        this.planTimer = 0.7;
        this.passTimer = 2.5;
      }
      if (!blocker.oncoming && this.passSide && !this.noPass) this.passTarget = Math.max(-halfW + 2.2, Math.min(halfW - 2.2, ol + this.passSide * 3.1)); // track the target's lateral movement
      desired = this.noPass ? desired : this.passTarget;
      // someone is already alongside on the chosen side: stay on our line instead of squeezing
      if ((this.passSide < 0 && sideL) || (this.passSide > 0 && sideR)) desired = t.lat;
    } else {
      if (this.passTimer <= 0) this.passSide = 0;
      // defend: cover the inside line against a close car behind (strong drivers only, straights only)
      this.defend = 0;
      if (behind && behindD < 12 && this.skill > 0.95 && !tightAhead && speed > 20) {
        const shift = Math.max(-1.6, Math.min(1.6, behind.track.lat - t.lat));
        desired += shift * 0.8; this.defend = 1;
      }
    }
    // keep a car-width from anything alongside
    if (sideL && !sideR && desired < t.lat) desired = t.lat;
    if (sideR && !sideL && desired > t.lat) desired = t.lat;
    desired = Math.max(-halfW + 1.6, Math.min(halfW - 1.6, desired));
    this.latOffset += (desired - this.latOffset) * Math.min(1, dt * (blocker ? 2.8 : 2.2));

    // --- slipstream: tuck in behind the car ahead on straights ---
    const drafting = blocker && bd > 6 && bd < 30 && !tightAhead && Math.abs(blocker.track.lat - t.lat) < 2;

    // --- steering towards look-ahead point ---
    tr.pointAt(s + la, this.latOffset, _p);
    const dx = _p.x - car.x, dz = _p.z - car.z;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const lx = fz, lz = -fx;
    const fwd = dx * fx + dz * fz, left = dx * lx + dz * lz;
    const ang = Math.atan2(left, Math.max(0.1, fwd));
    let steer = -ang * (2.4 / (1 + speed * 0.012));
    steer += car.dyn.r * 0.06;
    steer += Math.sin(ctx.time * 1.3 + this.noisePhase) * (1.02 - this.skill) * 0.25;
    inp.steer = Math.max(-1, Math.min(1, steer));

    // --- speed planning ---
    const spec = car.dyn.spec;
    const grip = spec.mu * (car.dyn.handling === 'casual' ? 1.3 : car.dyn.handling === 'arcade' ? 1.12 : 1) * car.gripScale;
    const aero = 1 + spec.cl * 0.25;
    const scale = Math.sqrt(grip * aero) * this.skill * this.rubber * this.conf * (this.mistake > 0 ? 0.9 : 1);
    let vt = 1e9;
    const decel = 8.5 * grip * this.skill * (0.9 + 0.1 * this.conf);
    const horizon = speed * speed / (2 * decel) + 15;
    for (let k = 0; k <= horizon; k += 4) {
      const vp = tr.speedAt(s + k) * scale;
      const allowed = Math.sqrt(vp * vp + 2 * decel * k);
      if (allowed < vt) vt = allowed;
    }
    if (blocker && bd < 10 && Math.abs(blocker.track.lat - this.latOffset) < 2.2) vt = Math.min(vt, blocker.dyn.u * (blocker.oncoming ? -1 : 1) - 1);
    if (drafting) vt *= 1.02; // use the tow
    if (ctx.countdown) vt = 0;
    const err = vt - speed;
    let thr, brk;
    if (err < -0.8) { thr = 0; brk = Math.min(1, -err * 0.25); }
    else { brk = 0; thr = Math.min(1, 0.35 + err * 0.4); }
    // traction management
    if (slip > 0.14 || car.dyn.spinR > 0.3) thr *= 0.5;
    if (this.mistake > 0) thr *= 0.4;
    // smooth the pedals a little (no on/off chatter); braking reacts fast
    this.thr += (thr - this.thr) * Math.min(1, dt * 14);
    this.brk += (brk - this.brk) * Math.min(1, dt * (brk > this.brk ? 30 : 12));
    inp.throttle = ctx.countdown ? 0 : this.thr;
    inp.brake = this.brk;
    inp.handbrake = false;
    // nitro on long clear straights for strong drivers, or to complete a pass
    const clear = curvAhead < 0.004;
    inp.nitro = !!(ctx.racing && this.skill >= 0.93 && car.dyn.nitro > 0.55 && speed > 30 && inp.throttle > 0.9 && clear && !car.dyn.limiter && (blocker || behind || this.skill > 1.0 || car.dyn.nitro > 0.98) && car.dyn.gear > 1);
    // gear: AI uses automatic
    car.dyn.manual = false;
    car.indicator = this.passSide && blocker ? Math.sign(this.passTarget - t.lat) : 0;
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
    for (const o of ctx.peds ? [...ctx.cars, ...ctx.peds] : ctx.cars) {
      if (o === car) continue;
      const ds = tr.deltaS(t.s, o.track.s) * this.dir;
      if (ds <= 0 || ds > 45) continue;
      if (o.isPed) { if (Math.abs(o.track.lat - this.lane) < 2.6) { gap = Math.min(gap, ds - 2); gapSpeed = 0; } continue; }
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

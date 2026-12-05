// Planar two-axle vehicle dynamics with:
//  - engine torque curve, clutch slip, rev limiter, engine braking
//  - gearbox (auto/manual) with shift time and torque interruption
//  - load transfer (longitudinal and lateral) feeding tyre loads
//  - Pacejka-style lateral tyre curve with friction-circle coupling,
//    so wheelspin/brake lockup steal lateral grip (power oversteer, drifts)
//  - handbrake, aero drag & downforce, rolling resistance, grade
//  - speed-sensitive steering, arcade stability/countersteer assists
// Body frame: x forward (u), y left (v), yaw rate r (+ = turning left).

const G = 9.81;
const RHO = 1.225;

export class VehicleDynamics {
  constructor(spec, dims, handling = 'arcade') {
    this.setSpec(spec, dims);
    this.handling = handling;
    this.reset();
  }

  setSpec(spec, dims) {
    const s = spec;
    this.spec = s;
    this.m = s.mass;
    this.L = dims.wb;
    this.a = this.L * (1 - s.frontW); // CG -> front axle
    this.b = this.L * s.frontW; // CG -> rear axle
    this.h = s.cgH;
    this.R = dims.R;
    this.Izz = this.m * this.a * this.b * 1.05;
    this.trackW = dims.W * 0.85;
    // engine: torque curve scaled so peak power == hp
    this.redline = s.redline;
    this.idle = s.idle;
    const watts = s.hp * 745.7;
    let peak = 0;
    for (let rpm = 1000; rpm <= s.redline; rpm += 50) {
      const p = this._curve(rpm) * rpm * Math.PI / 30;
      if (p > peak) peak = p;
    }
    this.Tmax = watts / peak;
    // gearbox from desired top speed / first gear speed at redline
    const wRed = s.redline * Math.PI / 30;
    const nG = s.gears;
    const top = wRed * this.R / s.vTop;
    const first = wRed * this.R / s.v1;
    this.ratios = [];
    const spread = 1 - (s.closeRatio || 0);
    for (let i = 0; i < nG; i++) {
      const f = i / (nG - 1);
      // progressive spacing: closer at the top
      const g = Math.pow(f, 0.85 * spread + 0.15);
      this.ratios.push(first * Math.pow(top / first, g));
    }
    this.reverseRatio = this.ratios[0] * 1.1;
    this.drive = s.drive;
    this.mu = s.mu;
    this.brakeMax = this.m * G * 1.15 * s.brake;
    this.cdA = s.cdA;
    this.cl = s.cl;
    this.maxSteer = s.steer;
    this.shiftTime = s.shift;
    this.response = s.response || 1;
    this.turbo = !!s.turbo;
  }

  _curve(rpm) {
    const r = rpm / this.spec.redline;
    if (this.spec.torqueLow) return Math.max(0.35, 1 - Math.pow((r - 0.42) / 0.75, 2));
    return Math.max(0.3, 1 - Math.pow((r - 0.62) / 0.62, 2) * 0.85);
  }

  reset() {
    this.u = 0; this.v = 0; this.r = 0;
    this.gear = 1; // 1..n, -1 reverse, 0 neutral
    this.rpm = this.idle;
    this.shiftTimer = 0;
    this.steerAngle = 0;
    this.ax = 0; this.ay = 0;
    this.slipF = 0; this.slipR = 0; // lateral slip angles
    this.spinR = 0; this.spinF = 0; // longitudinal overload (wheelspin) 0..1
    this.lockF = 0; this.lockR = 0;
    this.wheelAngVel = 0;
    this.boost = 0;
    this.limiter = false;
    this.manual = false;
    this.reverseHold = 0;
    this.lastShift = 0; // +1/-1 event for audio
    this.nitro = 1; // charge 0..1
    this.nitroOn = false;
    this.assists = this.assists || { tc: 'auto', abs: 'auto', stability: 'auto' };
  }

  shiftUp() {
    if (this.gear < this.ratios.length && this.shiftTimer <= 0) {
      this.gear = this.gear === -1 ? 1 : this.gear + 1;
      this.shiftTimer = this.shiftTime;
      this.lastShift = 1;
    }
  }
  shiftDown() {
    if (this.shiftTimer > 0) return;
    if (this.gear > 1) {
      this.gear--; this.shiftTimer = this.shiftTime * 0.8; this.lastShift = -1;
    } else if (this.gear === 1 && Math.abs(this.u) < 2) {
      this.gear = -1; this.lastShift = -1;
    }
  }

  tireCurve(alpha) {
    // Pacejka-like: peak ~9 deg, falls to ~0.72 when sliding
    const B = 9.5, C = 1.45;
    return Math.sin(C * Math.atan(B * alpha));
  }

  // inp: {throttle, brake, steer, handbrake}; grade: dy/dx along heading
  step(dt, inp, grade = 0, gripScale = 1) {
    // 'casual' (Regular): arcade assists plus planted grip driving, the car
    // goes where it is steered and only the handbrake breaks traction
    const casual = this.handling === 'casual';
    const arcade = this.handling === 'arcade' || casual;
    const s = this.spec;
    let throttle = inp.throttle, brake = inp.brake;
    const speed = Math.abs(this.u);
    // assists: 'on' / 'off' / 'auto' (auto = on in Arcade, off in Simulation)
    const A = this.assists || {};
    const eff = (v) => v === 'on' || (v !== 'off' && arcade);
    const tcOn = eff(A.tc), absOn = eff(A.abs), stabOn = eff(A.stability);
    // nitro: short, rechargeable burst of extra drive force
    const wantN = !!inp.nitro && throttle > 0.3 && this.gear > 0 && this.nitro > 0.02;
    if (wantN) this.nitro = Math.max(0, this.nitro - dt / 3.2); else this.nitro = Math.min(1, this.nitro + dt * (inp.nitro ? 0 : 0.07));
    this.nitroOn = wantN;

    // --- reverse logic: hold brake at standstill engages reverse ---
    if (this.gear === -1) {
      // in reverse: brake pedal drives backwards, throttle brakes
      const t = throttle;
      throttle = brake; brake = t;
      if (inp.throttle > 0.1 && this.u > -0.5) { this.gear = 1; throttle = inp.throttle; brake = 0; }
    } else if (brake > 0.2 && this.u < 0.6 && throttle < 0.1) {
      this.reverseHold += dt;
      if (this.reverseHold > 0.25) { this.gear = -1; this.reverseHold = 0; }
    } else this.reverseHold = 0;

    // --- steering: speed-sensitive lock, smoothing ---
    const lockScale = 1 / (1 + speed * (arcade ? 0.055 : 0.045));
    let target = -inp.steer * this.maxSteer * Math.max(0.18, lockScale);
    // arcade countersteer assist: lean into the slide
    const beta = speed > 3 ? Math.atan2(this.v, Math.abs(this.u)) : 0;
    if (stabOn && speed > 5 && !inp.handbrake) target += beta * 0.55 * (1 - Math.abs(inp.steer) * 0.5);
    else if (stabOn && speed > 5) target += beta * 0.3;
    const steerRate = (arcade ? 5.0 : 4.0) * this.response;
    this.steerAngle += Math.max(-steerRate * dt, Math.min(steerRate * dt, target - this.steerAngle));
    const delta = this.steerAngle;

    // --- engine & driveline ---
    const ratio = this.gear === -1 ? this.reverseRatio : this.gear > 0 ? this.ratios[this.gear - 1] : 0;
    const wheelRpm = (this.u / this.R) * 60 / (2 * Math.PI);
    let engRpm = Math.abs(wheelRpm * ratio);
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    const shifting = this.shiftTimer > 0;
    // clutch slip at low speed so launches rev up
    const launchRpm = this.idle + (this.redline - this.idle) * 0.45;
    if (engRpm < launchRpm && throttle > 0.05) engRpm = Math.max(engRpm, this.idle + (launchRpm - this.idle) * throttle);
    if (shifting) engRpm = this.rpm + (engRpm - this.rpm) * Math.min(1, dt * 18);
    engRpm = Math.max(this.idle, engRpm);
    // wheelspin flares revs
    engRpm *= 1 + this.spinR * 0.25 * (this.drive !== 'FWD' ? 1 : 0) + this.spinF * 0.25 * (this.drive !== 'RWD' ? 1 : 0);
    this.limiter = engRpm >= this.redline;
    if (engRpm > this.redline) engRpm = this.redline + Math.random() * 120;
    this.rpm += (engRpm - this.rpm) * Math.min(1, dt * 20);

    // auto gearbox
    if (!this.manual && this.gear > 0 && !shifting) {
      const up = this.redline * 0.93, down = this.redline * 0.48;
      if (this.rpm > up && this.gear < this.ratios.length && throttle > 0.2) this.shiftUp();
      else if (this.gear > 1) {
        const lowerRpm = engRpm * this.ratios[this.gear - 2] / this.ratios[this.gear - 1];
        if (this.rpm < down && lowerRpm < this.redline * 0.82) this.shiftDown();
      }
    }

    // turbo spool
    if (this.turbo) this.boost += ((throttle > 0.5 && this.rpm > this.redline * 0.35 ? 1 : 0) - this.boost) * Math.min(1, dt * (throttle > 0.5 ? 2.2 : 6));
    const boostMul = this.turbo ? 0.82 + 0.18 * this.boost : 1;

    let engTorque = this._curve(this.rpm) * this.Tmax * throttle * boostMul;
    if (this.limiter) engTorque *= 0.1;
    if (shifting || this.gear === 0) engTorque = 0;
    // engine braking when off throttle
    const engBrake = throttle < 0.05 && this.gear !== 0 && !shifting ? -0.12 * this.Tmax * (this.rpm / this.redline) : 0;
    const dir = this.gear === -1 ? -1 : 1;
    let Fdrive = (engTorque * ratio * 0.88 / this.R) * dir;
    let FengBrake = speed > 0.5 ? (engBrake * ratio / this.R) * Math.sign(this.u) : 0;

    // --- loads with weight transfer ---
    const down = this.cl * this.u * this.u * 0.5 * RHO;
    const Wtot = this.m * G + down;
    const dFz = this.m * this.ax * this.h / this.L;
    let Fzf = (this.m * G * this.b) / this.L - dFz + down * 0.45;
    let Fzr = (this.m * G * this.a) / this.L + dFz + down * 0.55;
    Fzf = Math.max(Fzf, Wtot * 0.12); Fzr = Math.max(Fzr, Wtot * 0.12);
    const muBase = this.mu * gripScale * (casual ? 1.3 : arcade ? 1.12 : 1.0);
    // lateral load transfer reduces axle grip slightly (tyre load sensitivity)
    const latT = Math.min(0.35, Math.abs(this.ay) * this.h / (G * this.trackW));
    const muF = muBase * (1 - latT * 0.18), muR = muBase * (1 - latT * 0.18);

    // --- slip angles ---
    const uAbs = Math.max(Math.abs(this.u), 2.5);
    const uSign = this.u >= 0 ? 1 : -1;
    const alphaF = Math.atan2(this.v + this.a * this.r, uAbs) - delta * uSign;
    const alphaR = Math.atan2(this.v - this.b * this.r, uAbs);
    this.slipF = alphaF; this.slipR = alphaR;

    // --- longitudinal forces per axle ---
    const fShare = this.drive === 'FWD' ? 1 : this.drive === 'AWD' ? 0.4 : 0;
    let FxF = Fdrive * fShare + FengBrake * fShare;
    let FxR = Fdrive * (1 - fShare) + FengBrake * (1 - fShare);
    if (this.drive === 'FWD') FxR = 0;
    if (brake > 0 && speed > 0.05) {
      const bf = this.brakeMax * brake;
      FxF -= bf * 0.64 * Math.sign(this.u);
      FxR -= bf * 0.36 * Math.sign(this.u);
    }
    // --- friction circle per axle ---
    // longitudinal (drive/brake) friction is a bit lower than peak lateral
    // and gets no arcade bonus: launches and braking stay traction-limited.
    const longK = 0.86 / (arcade ? 1.12 : 1.0);
    const capF = muF * Fzf, capR = muR * Fzr;
    const capFL = capF * longK, capRL = capR * longK;
    let hbLat = 1;
    if (inp.handbrake) {
      if (speed > 0.3) FxR = -Math.sign(this.u) * capRL * 0.8;
      hbLat = arcade ? 0.32 : 0.28;
    }

    const tcLimit = arcade ? 0.97 : 1.05;
    this.spinF = 0; this.spinR = 0; this.lockF = 0; this.lockR = 0;
    // Arcade: traction control + ABS keep the tyres just under the limit
    // (no wheelspin/lock), except deliberate handbrake slides. Sim: tyres
    // overload into wheelspin/lock-up, which costs grip and lateral force.
    if (Math.abs(FxF) > capFL) {
      const over = Math.abs(FxF) / capFL;
      const drv = Fdrive * FxF > 0, on = drv ? tcOn : absOn;
      if (!on) {
        if (drv) this.spinF = Math.min(1, (over - 1) * 2 + 0.3); else this.lockF = Math.min(1, (over - 1) * 2 + 0.3);
      }
      FxF = Math.sign(FxF) * capFL * (on ? tcLimit : 0.88);
    }
    if (Math.abs(FxR) > capRL) {
      const over = Math.abs(FxR) / capRL;
      const powerSlide = arcade && !casual && throttle > 0.9 && Math.abs(beta) > 0.18 && speed > 8;
      const drv = Fdrive * FxR > 0, on = drv ? tcOn : absOn;
      if (!on || powerSlide) {
        if (drv) this.spinR = Math.min(1, (over - 1) * 2 + 0.3); else this.lockR = Math.min(1, (over - 1) * 2 + 0.3);
      }
      FxR = Math.sign(FxR) * capRL * (on && !inp.handbrake && !powerSlide ? tcLimit : 0.88);
    }
    if (inp.handbrake && speed > 2) this.lockR = 1;
    const latCapF = Math.sqrt(Math.max(0, capF * capF - FxF * FxF)) + capF * 0.08;
    const latCapR = Math.sqrt(Math.max(0, capR * capR - FxR * FxR)) * hbLat + capR * 0.06;
    let FyF = -this.tireCurve(alphaF) * capF;
    let FyR = -this.tireCurve(alphaR) * capR * (inp.handbrake ? hbLat : 1);
    FyF = Math.max(-latCapF, Math.min(latCapF, FyF));
    FyR = Math.max(-latCapR, Math.min(latCapR, FyR));

    // low-speed fade-in of lateral forces avoids jitter at standstill
    const lowFade = Math.min(1, speed / 1.5);
    FyF *= lowFade; FyR *= lowFade;

    // --- resistances ---
    const drag = -0.5 * RHO * this.cdA * this.u * Math.abs(this.u) * (1 - (this.draft || 0) * 0.24);
    const roll = speed > 0.1 ? -Math.sign(this.u) * this.m * G * 0.013 : 0;
    const gradeF = -this.m * G * grade;

    const cd = Math.cos(delta), sd = Math.sin(delta);
    const Fnitro = wantN ? this.m * G * 0.42 * (1 - Math.min(0.85, speed / 110)) : 0;
    const Fx = FxF * cd - FyF * sd + FxR + drag + roll + gradeF + Fnitro;
    const Fy = FxF * sd + FyF * cd + FyR;
    let Mz = this.a * (FyF * cd + FxF * sd) - this.b * FyR;

    // arcade stability: damp excessive yaw unless drifting deliberately
    if (stabOn) {
      const drifting = inp.handbrake || (!casual && Math.abs(beta) > 0.25);
      const rLim = (muBase * G * 0.92) / Math.max(4, Math.abs(this.u));
      const rTarget = Math.max(-rLim, Math.min(rLim, this.u * Math.tan(delta) / this.L));
      const damp = drifting ? 0.6 : casual ? 3.5 : 2.2;
      Mz -= (this.r - rTarget) * this.Izz * damp * Math.min(1, speed / 10);
      // keep drift angles controllable
      if (Math.abs(beta) > 0.6) Mz += Math.sign(beta) * (Math.abs(beta) - 0.6) * this.Izz * 6;
    }

    this.ax = this.ax + (Fx / this.m - this.ax) * Math.min(1, dt * 8);
    this.ay = this.ay + (Fy / this.m - this.ay) * Math.min(1, dt * 8);

    this.u += (Fx / this.m + this.r * this.v) * dt;
    this.v += (Fy / this.m - this.r * this.u) * dt;
    this.r += (Mz / this.Izz) * dt;

    // Regular: pull yaw toward the steered path and bleed off sideways slip
    if (casual && !inp.handbrake && speed > 1.5) {
      const rLim = (muBase * G) / Math.max(4, Math.abs(this.u));
      const rT = Math.max(-rLim, Math.min(rLim, this.u * Math.tan(delta) / this.L));
      this.r += (rT - this.r) * Math.min(1, dt * 7);
      this.v *= 1 - Math.min(1, dt * 5);
    }
    // drift sustain in arcade: sliding doesn't scrub as much speed
    if (arcade && !casual && Math.abs(beta) > 0.2 && throttle > 0.5 && this.u > 8) this.u += Math.abs(this.v) * 0.25 * dt;

    // standstill clamp
    if (speed < 0.3 && throttle < 0.05 && (brake > 0 || inp.handbrake)) { this.u *= 0.8; }
    if (Math.abs(this.u) < 0.05 && throttle < 0.05 && this.gear !== -1) this.u = 0;
    if (speed < 1.5) { this.v *= 1 - Math.min(1, dt * 6); this.r *= 1 - Math.min(1, dt * 4); }
    // cannot roll backwards in forward gear under power (simplification)
    if (this.gear > 0 && this.u < -0.5 && throttle > 0.3) this.u += dt * 4;

    this.wheelAngVel = this.u / this.R * (1 + (this.drive === 'FWD' ? this.spinF : this.spinR) * 0.6);
    if (this.lockR > 0.5 && inp.handbrake) this.wheelAngVel *= 0.0;
    this.throttle = throttle;
    this.brakeIn = brake;
    return delta;
  }

  get speed() { return Math.hypot(this.u, this.v); }
  get kmh() { return Math.abs(this.u) * 3.6; }
  get bodySlip() { return Math.abs(this.u) > 2 ? Math.atan2(this.v, Math.abs(this.u)) : 0; }
}

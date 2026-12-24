import * as THREE from 'three';
import { buildPerson, applyClips, cadence } from './person.js';

// A person's skeleton and how it moves: the Blender-made person (person.js, the
// player and the guards) or a simple box figure. Motion-captured walk, run and
// idle where the model has them; jumps, falls, swimming, sitting, punches and
// getting in and out of cars are worked out here on top.
//
// Bones: root (feet) > body (hips) > chest (waist) > neck > head; legs and arms
// are { up, lo, end } bone chains (hip/knee/ankle, shoulder/elbow/wrist).

const sstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Periodic Catmull-Rom through evenly spaced keys over one gait cycle (degrees).
// Cycle 0 = this leg's heel strike. Hip: + flexed forward; knee: + bent;
// foot: global pitch, + toes down.
function gaitCurve(keys) {
  const n = keys.length;
  return (c) => {
    const x = (((c % 1) + 1) % 1) * n, i = Math.floor(x), t = x - i;
    const p0 = keys[(i - 1 + n) % n], p1 = keys[i % n], p2 = keys[(i + 1) % n], p3 = keys[(i + 2) % n];
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  };
}
// walking: stance 0-60 %, toe-off ~60 %, knee peak in swing ~70 %
const WALK_HIP = gaitCurve([30, 25, 15, 5, -5, -10, -5, 10, 25, 32]);
const WALK_KNEE = gaitCurve([5, 18, 15, 8, 5, 15, 38, 60, 45, 15]);
const WALK_FOOT = gaitCurve([-15, 0, 0, 0, 2, 12, 32, 12, -2, -12]);
// running: stance 0-30 %, then flight; high knee and heel recovery in swing
const RUN_HIP = gaitCurve([35, 20, 5, -10, -15, -5, 20, 45, 55, 45]);
const RUN_KNEE = gaitCurve([20, 40, 35, 25, 40, 80, 110, 105, 70, 30]);
const RUN_FOOT = gaitCurve([-5, 2, 8, 28, 38, 25, 10, 0, -5, -8]);

export class Character {
  constructor(opts = {}) {
    if (!opts.real) { this._initBlocky(opts); return; }
    buildPerson(this, opts);
    this.phase = 0;
    this.tumble = 0;
    this.sit = 0; // 0 standing .. 1 seated in a car
    this.gsit = 0; // 0 standing .. 1 sitting on the ground
    this.punch = 0; // 0 none, else 0..1 through a right jab
    this.swim = 0; // 0..1 swimming
    this.ov = null; // keyframed pose override (getting in / out of a car)
    this._sp = 0; this._acc = 0; this._yaw = null; this._turn = 0;
    this._land = 0; this._airW = 0; this._wasAir = false; this._lastVy = 0; this._blink = 2;
  }

  // chunky box person on the same skeleton, so every pose and animation still works
  _initBlocky(opts) {
    const bone = (parent, x, y, z) => { const b = new THREE.Bone(); b.position.set(x, y, z); parent.add(b); return b; };
    this.root = new THREE.Group();
    const body = bone(this.root, 0, 0.95, 0), chest = bone(body, 0, 0.06, 0), neck = bone(chest, 0, 0.5, 0), head = bone(neck, 0, 0.128, 0.014);
    const chain = (parent, x, y, l1, l2) => { const up = bone(parent, x, y, 0); const lo = bone(up, 0, -l1, 0); const end = bone(lo, 0, -l2, 0); return { up, lo, end }; };
    this.legL = chain(body, 0.095, -0.06, 0.45, 0.35);
    this.legR = chain(body, -0.095, -0.06, 0.45, 0.35);
    this.armL = chain(chest, 0.21, 0.42, 0.29, 0.25);
    this.armR = chain(chest, -0.21, 0.42, 0.29, 0.25);
    Object.assign(this, { body, chest, neck, head });
    const M = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });
    const top = M(opts.jacket || '#b01e30'), pants = M(opts.pants || '#2d3e5c'), shoe = M(opts.shoes || '#2a2d33');
    const SK = ['#f0c8a0', '#e0ac82', '#c68a62', '#a56b45', '#7a4a2e'], HR = ['#1c1410', '#2b1d12', '#4a3020', '#101010', '#6b4a2a'];
    const skin = M(SK[Math.floor(Math.random() * SK.length)]), hair = M(HR[Math.floor(Math.random() * HR.length)]), dark = M('#14161a');
    const baseTop = top.color.clone(), basePants = pants.color.clone();
    this.outfit = (t, p) => { if (t) top.color.set(t); else top.color.copy(baseTop); if (p) pants.color.set(p); else pants.color.copy(basePants); };
    const add = (parent, m, w, h, d, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
    add(body, pants, 0.38, 0.2, 0.22, 0, -0.06, 0);
    add(chest, top, 0.42, 0.56, 0.25, 0, 0.24, 0);
    add(head, skin, 0.27, 0.27, 0.27, 0, 0.04, 0);
    add(head, hair, 0.29, 0.1, 0.29, 0, 0.19, -0.005);
    add(head, hair, 0.29, 0.2, 0.08, 0, 0.1, -0.11);
    add(head, dark, 0.05, 0.05, 0.02, 0.06, 0.06, 0.137);
    add(head, dark, 0.05, 0.05, 0.02, -0.06, 0.06, 0.137);
    for (const L of [this.legL, this.legR]) {
      add(L.up, pants, 0.16, 0.46, 0.18, 0, -0.22, 0);
      add(L.lo, pants, 0.15, 0.36, 0.17, 0, -0.17, 0);
      add(L.end, shoe, 0.16, 0.09, 0.27, 0, 0.0, 0.05);
    }
    for (const A of [this.armL, this.armR]) {
      add(A.up, top, 0.13, 0.3, 0.13, 0, -0.14, 0);
      add(A.lo, top, 0.115, 0.17, 0.115, 0, -0.085, 0);
      add(A.lo, skin, 0.105, 0.1, 0.105, 0, -0.2, 0);
    }
    this.eyes = []; this.lids = [];
    this.phase = 0; this.tumble = 0; this.sit = 0; this.gsit = 0; this.punch = 0; this.swim = 0; this.ov = null;
    this._sp = 0; this._acc = 0; this._yaw = null; this._turn = 0;
    this._land = 0; this._airW = 0; this._wasAir = false; this._lastVy = 0; this._blink = 2;
  }

  // speed m/s, airborne, t seconds, vy vertical speed; tumble 0..1 lying down, sit 0..1 seated
  animate(dt, speed, air, t, vy = 0) {
    dt = Math.min(Math.max(dt, 0), 0.05);
    const D = DEG;
    // ---- smoothed inputs: acceleration, turn rate, landing impact, airborne weight
    const acc = dt > 0 ? (speed - this._sp) / dt : 0;
    this._sp = speed;
    this._acc += (clamp(acc, -15, 15) - this._acc) * Math.min(1, dt * 4);
    const yaw = this.root.rotation.y;
    let dyaw = this._yaw === null ? 0 : yaw - this._yaw;
    while (dyaw > Math.PI) dyaw -= TAU;
    while (dyaw < -Math.PI) dyaw += TAU;
    this._yaw = yaw;
    this._turn += ((dt > 0 ? dyaw / dt : 0) - this._turn) * Math.min(1, dt * 5);
    if (this._wasAir && !air) this._land = clamp(-this._lastVy / 9, 0.3, 1);
    this._wasAir = air;
    if (air) this._lastVy = vy;
    this._land = Math.max(0, this._land - dt * 2.6);
    this._airW += ((air ? 1 : 0) - this._airW) * Math.min(1, dt * 10);
    const airW = this._airW, land = this._land * this._land * (3 - 2 * this._land);

    // ---- gait: cadence and stride from speed, walk/run blend
    const runW = sstep(2.6, 3.8, speed);
    const move = sstep(0.05, 0.7, speed);
    const idle = 1 - move;
    const f = this.clips ? Math.max(0.3, cadence(speed, runW)) : lerp(0.55 + 0.27 * speed, 1.15 + 0.075 * speed, runW); // cycles per second
    if (!air && speed > 0.05) this.phase += TAU * f * dt;
    const c = this.phase / TAU, ph = this.phase;
    const stride = speed / f;
    const sW = clamp((0.6 * stride) / 0.65, 0.3, 1.6), sR = clamp((0.3 * stride) / 0.69, 0.5, 1.5);
    const leg = (cc) => {
      const Fw = 10 + (WALK_HIP(cc) - 10) * sW, Kw = WALK_KNEE(cc) * (0.6 + 0.4 * Math.min(1, sW)), Pw = WALK_FOOT(cc) * Math.min(1, sW);
      const Fr = 10 + (RUN_HIP(cc) - 10) * sR, Kr = RUN_KNEE(cc) * (0.85 + 0.15 * Math.min(1.2, sR)), Pr = RUN_FOOT(cc);
      return [lerp(Fw, Fr, runW) * move * D, lerp(Kw, Kr, runW) * move * D, lerp(Pw, Pr, runW) * move * D];
    };
    let [FL, KL, PL] = leg(c), [FR, KR, PR] = leg(c + 0.5);
    // relaxed stance: weight drifts from leg to leg, the free knee softens
    const wsh = Math.sin(t * 0.31) * 0.7 + Math.sin(t * 0.13 + 1) * 0.3;
    KL += idle * 8 * D * Math.max(0, -wsh); FL += idle * 3 * D * Math.max(0, -wsh);
    KR += idle * 8 * D * Math.max(0, wsh); FR += idle * 3 * D * Math.max(0, wsh);
    // airborne: reach on take-off, tuck at the top, legs reach down to land
    if (airW > 0.001) {
      const a = sstep(3, -3, vy);
      const mixA = (v, target) => v + (target - v) * airW;
      FL = mixA(FL, lerp(40, 28, a) * D); KL = mixA(KL, lerp(75, 30, a) * D); PL = mixA(PL, lerp(15, 0, a) * D);
      FR = mixA(FR, lerp(-5, 12, a) * D); KR = mixA(KR, lerp(45, 22, a) * D); PR = mixA(PR, lerp(30, 5, a) * D);
    }
    // landing: knees and hips absorb the impact
    FL += land * 32 * D; FR += land * 28 * D; KL += land * 55 * D; KR += land * 50 * D;
    // ankles: keep the requested foot pitch (heel strike, roll, toe-off)
    const legs = [[this.legL, FL, KL, PL], [this.legR, FR, KR, PR]];
    for (const [L, F, K, P] of legs) {
      L.up.rotation.set(-F, 0, 0);
      L.lo.rotation.set(K, 0, 0);
      L.end.rotation.set(P + F - K, 0, 0);
    }
    // hips sit as high as the longer leg allows, so the planted foot stays on the ground
    const { thigh: l1, shin: l2 } = this.dim || { thigh: 0.45, shin: 0.35 };
    const reach = (F, K, P) => l1 * Math.cos(F) + l2 * Math.cos(F - K) + (P > 0 ? 0.09 * Math.cos(P) + 0.17 * Math.sin(P) : 0.09 * Math.cos(P) + 0.07 * Math.sin(-P));
    let h = Math.max(reach(FL, KL, PL), reach(FR, KR, PR));
    h += runW * move * 0.055 * (0.5 - 0.5 * Math.cos(2 * TAU * (c - 0.175))); // flight phase
    h = lerp(h, l1 + l2 + 0.09, airW);

    // ---- pelvis and torso
    const wk = move * (1 - runW) * Math.min(1, sW), rn = move * runW;
    const breathe = Math.sin(t * 1.6) * (0.6 + 0.4 * runW * move + 0.6 * land);
    const body = this.body, chest = this.chest, neck = this.neck;
    body.rotation.y = -(0.1 * wk + 0.07 * rn) * Math.cos(ph);
    let roll = (0.05 * wk + 0.03 * rn) * Math.sin(ph + 0.6) + idle * wsh * 0.035;
    roll += clamp(-this._turn * speed * 0.025, -0.3, 0.3) * (1 - airW);
    body.rotation.z = roll;
    body.position.x = (0.018 * wk + 0.008 * rn) * Math.sin(ph + 0.6) + idle * wsh * 0.018;
    body.position.z = 0;
    let lean = 0.045 * wk + 0.17 * rn + clamp(this._acc * 0.02, -0.12, 0.16) * (1 - airW) + 0.28 * land + airW * lerp(0.15, 0.02, sstep(3, -3, vy));
    body.rotation.x = lean;
    body.position.y = h + 0.06 + breathe * 0.002;
    chest.rotation.set(0.02 * idle + 0.03 * rn, (0.18 * wk + 0.22 * rn) * Math.cos(ph), -roll * 0.65);
    chest.scale.set(1 + breathe * 0.004, 1, 1 + breathe * 0.007);
    // head stays level and looks ahead; idle glances around
    const look = idle * (0.38 * Math.sin(t * 0.17) * Math.sin(t * 0.071 + 2) + 0.12 * Math.sin(t * 0.53));
    neck.rotation.set(-lean * 0.65 - chest.rotation.x + idle * 0.07 * Math.sin(t * 0.23) + land * 0.1,
      -(body.rotation.y + chest.rotation.y) * 0.9 + look, -(roll + chest.rotation.z) * 0.85);
    for (const e of this.eyes) { e.rotation.y = look * 0.6; e.rotation.x = 0; }
    // blinks every few seconds
    this._blink -= dt;
    if (this._blink < -0.14) this._blink = 2 + Math.random() * 3.5;
    const b = this._blink < 0 ? Math.sin((-this._blink / 0.14) * Math.PI) : 0;
    for (const l of this.lids) l.rotation.x = 0.95 * b;

    // ---- arms swing against the legs; elbows bend more when running
    const aw = lerp(0.3 * Math.min(1.3, sW), 0.75, runW) * move;
    // runners swing the arm further back than forward and keep the hand near the chest
    const fwd = (a) => (a > 0 ? a * (1 - 0.4 * runW) : a);
    let aL = fwd(-aw * Math.cos(ph - 0.35)), aR = fwd(aw * Math.cos(ph - 0.35));
    let eL = lerp(0.2, 1.5, runW * move) + Math.max(0, aL) * lerp(0.45, 0.15, runW) - Math.max(0, -aL) * 0.25 * runW + idle * 0.12;
    let eR = lerp(0.2, 1.5, runW * move) + Math.max(0, aR) * lerp(0.45, 0.15, runW) - Math.max(0, -aR) * 0.25 * runW + idle * 0.12;
    let abL = 0.07 + rn * 0.06, abR = 0.07 + rn * 0.06;
    let crossL = rn * 0.12 * Math.max(0, aL), crossR = rn * 0.12 * Math.max(0, aR);
    if (airW > 0.001) {
      const a = sstep(3, -3, vy);
      // arms drive upward on take-off, then open out for balance on the way down
      aL += (lerp(1.9, 0.3, a) - aL) * airW; aR += (lerp(1.7, 0.2, a) - aR) * airW;
      eL += (lerp(0.45, 0.35, a) - eL) * airW; eR += (lerp(0.5, 0.35, a) - eR) * airW;
      abL += lerp(0.15, 0.75, a) * airW; abR += lerp(0.15, 0.75, a) * airW;
    }
    aL += land * 0.45; aR += land * 0.4; eL += land * 0.4; eR += land * 0.4;
    this.armL.up.rotation.set(-aL, crossL, abL);
    this.armR.up.rotation.set(-aR, -crossR, -abR);
    this.armL.lo.rotation.set(-eL, 0, 0);
    this.armR.lo.rotation.set(-eR, 0, 0);
    this.armL.end.rotation.set(0.1 + rn * 0.2, 0, 0);
    this.armR.end.rotation.set(0.1 + rn * 0.2, 0, 0);

    if (this.clips) applyClips(this, c, t, move, runW, (1 - airW) * (1 - 0.8 * land), speed);

    // ---- a right jab: fist up by the chin, punch straight out, back to guard
    if (this.punch > 0) {
      const u = this.punch, e = Math.sin(Math.min(1, u * 1.6) * Math.PI * 0.5) * (u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4);
      const w = Math.min(1, Math.sin(u * Math.PI) * 3);
      const mx = (o, x, y, z) => { o.rotation.x += (x - o.rotation.x) * w; o.rotation.y += (y - o.rotation.y) * w; o.rotation.z += (z - o.rotation.z) * w; };
      mx(this.armR.up, -0.55 - 1.0 * e, 0.25 * e, -0.15);
      mx(this.armR.lo, -1.9 * (1 - e) - 0.05, 0, 0);
      mx(this.armL.up, -0.75, -0.3, 0.2);
      mx(this.armL.lo, -1.9, 0, 0);
      chest.rotation.y += (0.45 * e - 0.1) * w;
      body.rotation.x += 0.08 * e * w;
    }

    // ---- knocked over: thrown onto the back, limbs flailing on the way down
    const k1 = this.tumble;
    if (k1 > 0.01) {
      const fl = Math.sin(Math.PI * k1) * 0.5;
      body.rotation.x = lerp(body.rotation.x, -1.45, k1);
      body.position.y = lerp(body.position.y, 0.2, k1);
      this.armL.up.rotation.z = lerp(abL, 1.3, k1) + fl * Math.sin(t * 11);
      this.armR.up.rotation.z = lerp(-abR, -1.3, k1) - fl * Math.sin(t * 9 + 1);
      this.armL.up.rotation.x = lerp(this.armL.up.rotation.x, -0.4, k1); this.armR.up.rotation.x = lerp(this.armR.up.rotation.x, -0.2, k1);
      this.legL.up.rotation.z = k1 * 0.3; this.legR.up.rotation.z = -k1 * 0.3;
      this.legL.up.rotation.x = lerp(this.legL.up.rotation.x, -0.3, k1) + fl * Math.sin(t * 8);
      this.legR.up.rotation.x = lerp(this.legR.up.rotation.x, -0.1, k1) - fl * Math.sin(t * 7);
      this.legL.lo.rotation.x = lerp(this.legL.lo.rotation.x, 0.4, k1); this.legR.lo.rotation.x = lerp(this.legR.lo.rotation.x, 0.2, k1);
      neck.rotation.x = lerp(neck.rotation.x, 0.4, k1);
    }

    // ---- seated (getting in / out of the car): thighs forward, knees bent, hands on the wheel
    const k = this.sit;
    if (k > 0.001) {
      const mix = (o, v) => { o.rotation.x += (v - o.rotation.x) * k; };
      mix(this.legL.up, -1.45); mix(this.legR.up, -1.45);
      mix(this.legL.lo, 1.45); mix(this.legR.lo, 1.45);
      mix(this.legL.end, 0); mix(this.legR.end, 0);
      mix(this.armL.up, -1.0); mix(this.armR.up, -1.0);
      mix(this.armL.lo, -0.7); mix(this.armR.lo, -0.7);
      for (const o of [this.armL.up, this.armR.up, this.legL.up, this.legR.up]) { o.rotation.y *= 1 - k; o.rotation.z *= 1 - k; }
      body.rotation.x += (-0.12 - body.rotation.x) * k;
      body.rotation.z *= 1 - k; body.position.x *= 1 - k;
      body.rotation.y *= 1 - k; chest.rotation.y *= 1 - k; neck.rotation.y *= 1 - k;
      body.position.y += (0.5 - body.position.y) * k;
    }

    // ---- sitting on the ground: legs out in front, knees up a little, hands on the knees
    const gk = this.gsit;
    if (gk > 0.001) {
      const mix = (o, v) => { o.rotation.x += (v - o.rotation.x) * gk; o.rotation.y *= 1 - gk; o.rotation.z *= 1 - gk; };
      mix(this.legL.up, -1.15); mix(this.legR.up, -1.3);
      mix(this.legL.lo, 1.0); mix(this.legR.lo, 0.65);
      mix(this.legL.end, 0.2); mix(this.legR.end, 0.5);
      mix(this.armL.up, -0.75); mix(this.armR.up, -0.7);
      mix(this.armL.lo, -0.45); mix(this.armR.lo, -0.5);
      body.rotation.x += (-0.12 - body.rotation.x) * gk;
      body.rotation.z *= 1 - gk; body.position.x *= 1 - gk;
      body.rotation.y *= 1 - gk; chest.rotation.y *= 1 - gk;
      body.position.y += (0.17 - body.position.y) * gk;
    }

    // ---- swimming, badly: a panicky doggy paddle, head craned up out of the water
    const sw = this.swim || 0;
    if (sw > 0.01) {
      const s = t * 5.2, mx = (o, ax, v) => { o.rotation[ax] += (v - o.rotation[ax]) * sw; };
      mx(body, 'x', 0.55 + Math.sin(s * 0.5) * 0.08); mx(body, 'z', Math.sin(s * 0.5) * 0.12); mx(body, 'y', 0);
      mx(this.armL.up, 'x', -1.7 + Math.sin(s) * 0.9); mx(this.armR.up, 'x', -1.7 + Math.sin(s + Math.PI) * 0.9);
      mx(this.armL.up, 'z', 0.55 + Math.cos(s) * 0.3); mx(this.armR.up, 'z', -0.55 + Math.cos(s) * 0.3);
      mx(this.armL.up, 'y', 0); mx(this.armR.up, 'y', 0);
      mx(this.armL.lo, 'x', -0.7 - Math.max(0, Math.cos(s)) * 0.9); mx(this.armR.lo, 'x', -0.7 - Math.max(0, -Math.cos(s)) * 0.9);
      mx(this.legL.up, 'x', -0.35 + Math.sin(s * 1.7) * 0.45); mx(this.legR.up, 'x', -0.35 - Math.sin(s * 1.7) * 0.45);
      mx(this.legL.up, 'z', 0.15); mx(this.legR.up, 'z', -0.15);
      mx(this.legL.lo, 'x', 0.6 + Math.max(0, Math.sin(s * 1.7)) * 0.5); mx(this.legR.lo, 'x', 0.6 + Math.max(0, -Math.sin(s * 1.7)) * 0.5);
      mx(chest, 'y', Math.sin(s) * 0.15);
      mx(neck, 'x', -0.85); mx(neck, 'y', 0);
    }

    // ---- keyframed pose (getting in / out of a car): see carSeq.js.
    // ov = { side, wL, wU, hip, lean, look, legD, legO, armD, armO }; side 1
    // means the door-side limbs are the left ones.
    const O = this.ov;
    if (O) {
      const D = O.side >= 0, legs = D ? [[this.legL, O.legD, 1], [this.legR, O.legO, -1]] : [[this.legR, O.legD, -1], [this.legL, O.legO, 1]];
      const arms = D ? [[this.armL, O.armD, 1], [this.armR, O.armO, -1]] : [[this.armR, O.armD, -1], [this.armL, O.armO, 1]];
      const mx = (o, ax, v, w) => { o.rotation[ax] += (v - o.rotation[ax]) * w; };
      const wL = O.wL, wU = O.wU;
      if (wL > 0.001) {
        for (const [L, [F, K, P, A], sg] of legs) {
          mx(L.up, 'x', -F, wL); mx(L.up, 'y', 0, wL); mx(L.up, 'z', sg * A, wL);
          mx(L.lo, 'x', K, wL); mx(L.end, 'x', P + F - K, wL);
        }
        body.position.y += (O.hip - body.position.y) * wL;
        body.position.x *= 1 - wL;
        body.rotation.z *= 1 - wL; body.rotation.y *= 1 - wL;
      }
      if (wU > 0.001) {
        for (const [A, [R, Ab, E], sg] of arms) {
          mx(A.up, 'x', -R, wU); mx(A.up, 'y', 0, wU); mx(A.up, 'z', sg * Ab, wU);
          mx(A.lo, 'x', -E, wU); mx(A.end, 'x', 0.1, wU);
        }
        body.rotation.x += (O.lean - body.rotation.x) * Math.max(wL, wU * 0.5);
        chest.rotation.y *= 1 - wU;
        neck.rotation.y += ((D ? 1 : -1) * O.look - neck.rotation.y) * wU;
        neck.rotation.x += (-body.rotation.x * 0.6 - neck.rotation.x) * wU;
      }
    }
  }
}

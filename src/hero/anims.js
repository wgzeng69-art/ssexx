import * as THREE from 'three';
import ual from '../assets/person/ual.json';
// Moves come from two places: hand-keyed ones below, and clips from Quaternius's
// Universal Animation Library (CC0), retargeted by tools/ual_retarget.py.
// Hand-keyed moves, laid over the walking/idle animation. A key is
// [time 0..1, pose]; a pose gives bone rotations [x, y, z] and `y` / `z`,
// an offset of the whole body. `hit` is the moment the effect happens.
// Arms: up x < 0 raises forward; left z > 0 and right z < 0 open outwards;
// lo x < 0 bends the elbow. Legs: up x < 0 lifts the thigh; lo x > 0 bends the knee.
const guard = { armL: [-0.75, -0.3, 0.2], foreL: [-1.9, 0, 0], armR: [-0.55, 0.25, -0.2], foreR: [-1.8, 0, 0] };
const stance = (y = -0.05) => ({ y, thighL: [-0.35, 0, 0.1], shinL: [0.4, 0, 0], footL: [-0.05, 0, 0], thighR: [0.15, 0, -0.1], shinR: [0.25, 0, 0], footR: [-0.4, 0, 0] });
const crouch = (k) => ({ y: -0.42 * k, thighL: [-1.25 * k, 0, 0.12], shinL: [1.7 * k, 0, 0], footL: [-0.45 * k, 0, 0], thighR: [-1.25 * k, 0, -0.12], shinR: [1.7 * k, 0, 0], footR: [-0.45 * k, 0, 0] });
export const MOVES = {
  jab: { dur: 0.34, hit: 0.45, keys: [[0, guard], [0.2, { ...guard, ...stance(), chest: [0.05, -0.35, 0] }], [0.45, { ...stance(-0.08), body: [0.12, 0, 0], chest: [0.1, 0.55, 0], armR: [-1.6, 0.15, -0.05], foreR: [-0.05, 0, 0], armL: [-0.7, -0.35, 0.3], foreL: [-2.0, 0, 0] }], [1, guard]] },
  hook: { dur: 0.38, hit: 0.5, keys: [[0, guard], [0.22, { ...guard, ...stance(), chest: [0, 0.55, 0.05], armL: [-0.9, 0, 1.35], foreL: [-1.4, 0, 0] }], [0.5, { ...stance(-0.1), chest: [0.12, -0.75, -0.08], body: [0.08, -0.25, 0], armL: [-1.45, -0.7, 0.75], foreL: [-1.15, 0, 0], armR: [-0.8, 0.3, -0.3], foreR: [-2.0, 0, 0] }], [1, guard]] },
  upper: { dur: 0.48, hit: 0.55, keys: [[0, guard], [0.3, { ...crouch(0.55), body: [0.3, 0, 0], chest: [0.15, -0.45, 0], armR: [0.45, 0, -0.35], foreR: [-1.5, 0, 0], armL: [-0.9, -0.3, 0.3], foreL: [-1.9, 0, 0] }], [0.55, { y: 0.14, body: [-0.14, 0, 0], chest: [-0.18, 0.6, 0], neck: [-0.15, 0, 0], armR: [-2.55, 0.25, -0.15], foreR: [-0.7, 0, 0], armL: [-0.4, -0.2, 0.45], foreL: [-1.6, 0, 0], thighL: [-0.55, 0, 0.08], shinL: [0.9, 0, 0], footL: [0.4, 0, 0], footR: [0.55, 0, 0] }], [1, guard]] },
  beam: { dur: 0.8, hit: 0.28, keys: [[0, {}], [0.16, { ...stance(), body: [-0.08, 0, 0], neck: [-0.25, 0, 0], head: [-0.15, 0, 0], armL: [0.35, 0, 0.5], foreL: [-1.1, 0, 0], armR: [0.35, 0, -0.5], foreR: [-1.1, 0, 0], chest: [-0.15, 0, 0] }], [0.3, { ...stance(-0.12), body: [0.14, 0, 0], chest: [0.12, 0, 0], neck: [0.1, 0, 0], head: [0.02, 0, 0], armL: [0.55, 0, 0.65], foreL: [-0.5, 0, 0], armR: [0.55, 0, -0.65], foreR: [-0.5, 0, 0] }], [0.82, { ...stance(-0.13), body: [0.16, 0, 0], chest: [0.13, 0, 0], neck: [0.1, 0, 0], armL: [0.6, 0, 0.68], foreL: [-0.45, 0, 0], armR: [0.6, 0, -0.68], foreR: [-0.45, 0, 0] }], [1, {}]] },
  bolt: { dur: 0.62, hit: 0.46, keys: [[0, {}], [0.32, { ...stance(-0.14), body: [0.05, -0.55, 0], chest: [0.05, -0.55, 0], neck: [0, 0.6, 0], armR: [0.3, 0, -0.6], foreR: [-1.9, 0, 0], armL: [-0.7, 0.6, 0.15], foreL: [-1.6, 0, 0] }], [0.48, { ...stance(-0.12), body: [0.2, 0.05, 0], chest: [0.12, 0.1, 0], neck: [-0.1, 0, 0], armR: [-1.55, -0.28, 0.02], foreR: [-0.1, 0, 0], handR: [-1.0, 0, 0], armL: [-1.55, 0.28, -0.02], foreL: [-0.1, 0, 0], handL: [-1.0, 0, 0] }], [0.72, { ...stance(-0.1), body: [-0.06, 0, 0], armR: [-1.75, -0.2, -0.1], foreR: [-0.35, 0, 0], armL: [-1.75, 0.2, 0.1], foreL: [-0.35, 0, 0] }], [1, {}]] },
  slam: { dur: 1.05, hit: 0.56, keys: [[0, {}], [0.14, { ...crouch(0.6), body: [0.25, 0, 0], armR: [0.6, 0, -0.4], armL: [0.6, 0, 0.4] }], [0.36, { y: 0.95, body: [-0.2, 0, 0], chest: [-0.2, -0.35, 0], armR: [-2.9, 0, -0.2], foreR: [-1.2, 0, 0], armL: [-1.3, 0, 0.7], foreL: [-0.6, 0, 0], thighL: [-1.1, 0, 0.05], shinL: [1.6, 0, 0], thighR: [-0.2, 0, -0.05], shinR: [1.2, 0, 0], footL: [0.3, 0, 0], footR: [0.6, 0, 0] }], [0.56, { y: -0.52, body: [0.75, 0, 0], chest: [0.3, 0.45, 0], neck: [-0.55, 0, 0], head: [-0.3, 0, 0], armR: [-1.25, 0.2, -0.12], foreR: [-0.05, 0, 0], armL: [0.7, 0, 0.85], foreL: [-0.3, 0, 0], thighL: [-2.05, 0, 0.18], shinL: [2.1, 0, 0], footL: [-0.6, 0, 0], thighR: [-0.45, 0, -0.14], shinR: [1.9, 0, 0], footR: [0.4, 0, 0] }], [0.8, { y: -0.48, body: [0.7, 0, 0], chest: [0.28, 0.4, 0], neck: [-0.55, 0, 0], head: [-0.35, 0, 0], armR: [-1.2, 0.2, -0.12], foreR: [-0.1, 0, 0], armL: [0.6, 0, 0.8], foreL: [-0.4, 0, 0], thighL: [-2.0, 0, 0.18], shinL: [2.05, 0, 0], footL: [-0.6, 0, 0], thighR: [-0.4, 0, -0.14], shinR: [1.85, 0, 0], footR: [0.4, 0, 0] }], [1, {}]] },
  grip: { dur: 2.2, hit: 0.1, keys: [[0, {}], [0.08, { ...stance(), chest: [0, -0.35, 0], armR: [-1.5, -0.1, -0.15], foreR: [-0.35, 0, 0], handR: [-0.9, 0, 0], armL: [0.2, 0, 0.45], foreL: [-0.8, 0, 0] }], [0.68, { ...stance(-0.08), chest: [-0.12, -0.3, 0], neck: [-0.15, 0, 0], armR: [-2.1, -0.1, -0.2], foreR: [-0.5, 0, 0], handR: [-0.7, 0, 0], armL: [0.3, 0, 0.55], foreL: [-1.0, 0, 0] }], [0.76, { ...stance(), chest: [-0.2, -0.75, 0], armR: [-2.6, 0, -0.6], foreR: [-1.4, 0, 0] }], [0.86, { ...stance(-0.14), body: [0.28, 0.2, 0], chest: [0.15, 0.7, 0], armR: [-0.85, 0.5, 0.2], foreR: [-0.05, 0, 0], armL: [0.5, 0, 0.6] }], [1, {}]] },
  iron: { dur: 0.75, hit: 0.5, keys: [[0, {}], [0.3, { ...crouch(0.3), body: [0.2, 0, 0], armL: [-0.7, -0.7, 0.2], foreL: [-1.7, 0, 0], armR: [-0.7, 0.7, -0.2], foreR: [-1.7, 0, 0], neck: [0.25, 0, 0] }], [0.55, { ...crouch(0.18), body: [-0.08, 0, 0], chest: [-0.2, 0, 0], neck: [-0.15, 0, 0], armL: [-0.15, 0.2, 1.35], foreL: [-2.2, 0, 0], armR: [-0.15, -0.2, -1.35], foreR: [-2.2, 0, 0] }], [1, {}]] },
  ward: { dur: 0.7, hit: 0.45, keys: [[0, {}], [0.3, { ...crouch(0.35), body: [0.22, 0, 0], armL: [-1.25, -0.85, 0], foreL: [-1.3, 0, 0], armR: [-1.25, 0.85, 0], foreR: [-1.3, 0, 0], neck: [0.3, 0, 0] }], [0.5, { y: 0.04, body: [-0.1, 0, 0], chest: [-0.18, 0, 0], armL: [-0.35, 0, 1.5], foreL: [-0.15, 0, 0], armR: [-0.35, 0, -1.5], foreR: [-0.15, 0, 0], neck: [-0.2, 0, 0] }], [1, {}]] },
  takeoff: { dur: 0.6, hit: 0.3, keys: [[0, {}], [0.28, { ...crouch(0.75), body: [0.35, 0, 0], armL: [0.7, 0, 0.3], armR: [0.7, 0, -0.3], neck: [-0.3, 0, 0] }], [0.5, { y: 0.05, body: [-0.1, 0, 0], armR: [-3.0, 0, -0.1], armL: [0.15, 0, 0.3], thighL: [-0.1, 0, 0], shinL: [0.1, 0, 0], footL: [0.7, 0, 0], footR: [0.7, 0, 0], neck: [-0.25, 0, 0] }], [1, {}]] },
  landing: { dur: 0.95, hit: 0.02, keys: [[0, { y: -0.55, body: [0.6, 0, 0], neck: [-0.45, 0, 0], armR: [-1.0, 0.2, -0.15], foreR: [-0.15, 0, 0], armL: [0.55, 0, 0.9], foreL: [-0.5, 0, 0], thighL: [-2.0, 0, 0.2], shinL: [2.1, 0, 0], footL: [-0.55, 0, 0], thighR: [-0.3, 0, -0.15], shinR: [1.9, 0, 0], footR: [0.5, 0, 0] }], [0.5, { y: -0.52, body: [0.55, 0, 0], neck: [-0.55, 0, 0], head: [-0.15, 0, 0], armR: [-0.95, 0.2, -0.15], foreR: [-0.2, 0, 0], armL: [0.5, 0, 0.8], foreL: [-0.6, 0, 0], thighL: [-1.95, 0, 0.2], shinL: [2.05, 0, 0], footL: [-0.55, 0, 0], thighR: [-0.3, 0, -0.15], shinR: [1.85, 0, 0], footR: [0.5, 0, 0] }], [1, {}]] },
  hurt: { dur: 0.36, hit: 0, keys: [[0, {}], [0.25, { y: -0.04, body: [-0.22, 0.15, 0], chest: [-0.2, 0.25, 0], neck: [-0.35, 0.2, 0], armL: [-0.4, 0, 0.75], foreL: [-1.1, 0, 0], armR: [-0.3, 0, -0.75], foreR: [-1.1, 0, 0], thighL: [0.25, 0, 0], shinL: [0.3, 0, 0] }], [1, {}]] },
  levelup: { dur: 1.3, hit: 0.3, keys: [[0, {}], [0.2, { ...crouch(0.35), body: [0.2, 0, 0], armL: [-0.5, -0.4, 0.15], foreL: [-1.9, 0, 0], armR: [-0.5, 0.4, -0.15], foreR: [-1.9, 0, 0] }], [0.38, { y: 0.08, body: [-0.12, 0, 0], chest: [-0.2, 0, 0], neck: [-0.35, 0, 0], head: [-0.2, 0, 0], armL: [0.1, 0, 1.0], foreL: [-0.4, 0, 0], armR: [0.1, 0, -1.0], foreR: [-0.4, 0, 0] }], [0.78, { y: 0.06, body: [-0.1, 0, 0], chest: [-0.18, 0, 0], neck: [-0.3, 0, 0], armL: [0.1, 0, 1.05], foreL: [-0.4, 0, 0], armR: [0.1, 0, -1.05], foreR: [-0.4, 0, 0] }], [1, {}]] },
};

// move -> [clip, seconds it plays in]. `slam`, `ward`, `iron`, `grip`, `beam`,
// `upper` and `levelup` have no match in the library and stay keyed.
const CLIPPED = { jab: ['jab', 0.5], hook: ['cross', 0.6], bolt: ['bolt', 0.7], hurt: ['hurt', 0.36], hurtHead: ['hurtHead', 0.42], takeoff: ['takeoff', 0.75], landing: ['land', 0.95], death: ['death', 1.7] };
const bytes = (b64) => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Int16Array(a.buffer); };
const CLIP = {};
for (const k in ual.clips) CLIP[k] = { ...ual.clips[k], q: bytes(ual.clips[k].q) };
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();

// lays frame `u` (0..1) of a clip over the current pose with weight w
export function applyClip(char, name, u, w, loop = false) {
  const c = CLIP[name];
  if (!char.B || w <= 0 || !c) return;
  const x = loop ? (u % 1) * c.n : Math.min(1, Math.max(0, u)) * (c.n - 1);
  const i = Math.floor(x) % c.n, j = loop ? (i + 1) % c.n : Math.min(c.n - 1, i + 1), k = x - Math.floor(x), N = ual.bones.length * 4;
  ual.bones.forEach((bone, b) => {
    qa.fromArray(c.q, i * N + b * 4).normalize(); qb.fromArray(c.q, j * N + b * 4).normalize();
    char.B[bone].quaternion.slerp(qa.slerp(qb, k), w);
  });
  char.body.position.y += (c.lift[i] + (c.lift[j] - c.lift[i]) * k) * w;
  char.body.position.z += (c.fwd[i] + (c.fwd[j] - c.fwd[i]) * k) * w;
}

const BONES = { body: (c) => c.body, chest: (c) => c.chest, neck: (c) => c.neck, head: (c) => c.head, armL: (c) => c.armL.up, foreL: (c) => c.armL.lo, handL: (c) => c.armL.end, armR: (c) => c.armR.up, foreR: (c) => c.armR.lo, handR: (c) => c.armR.end, thighL: (c) => c.legL.up, shinL: (c) => c.legL.lo, footL: (c) => c.legL.end, thighR: (c) => c.legR.up, shinR: (c) => c.legR.lo, footR: (c) => c.legR.end };
const smooth = (u) => u * u * (3 - 2 * u);

// lays a pose over the current one with weight w
export function applyPose(char, pose, w) {
  if (w <= 0) return;
  for (const k in pose) {
    if (k === 'y') { char.body.position.y += pose.y * w; continue; }
    if (k === 'z') { char.body.position.z += pose.z * w; continue; }
    const o = BONES[k](char), r = o.rotation, t = pose[k];
    r.set(r.x + (t[0] - r.x) * w, r.y + (t[1] - r.y) * w, r.z + (t[2] - r.z) * w);
  }
}

// plays one move on one character
export class Move {
  constructor(name, onHit, dur) {
    this.clip = CLIPPED[name];
    this.def = this.clip ? { hit: name === 'takeoff' ? 0.22 : CLIP[this.clip[0]].hit } : MOVES[name];
    this.name = name; this.dur = dur || (this.clip ? this.clip[1] : this.def.dur); this.t = 0; this.onHit = onHit;
  }
  // the hand that strikes in a punch
  static side(name) { return CLIPPED[name] ? CLIP[CLIPPED[name][0]].side : 'R'; }
  get done() { return this.t >= this.dur; }
  step(char, dt) {
    this.t += dt;
    const u = Math.min(1, this.t / this.dur), keys = this.def.keys;
    if (this.onHit && u >= this.def.hit) { const f = this.onHit; this.onHit = null; f(); }
    if (this.clip) { // fade in and out of the walk pose; a fall stays down
      const out = this.name === 'death' ? 1 : (this.dur - this.t) / 0.12;
      applyClip(char, this.clip[0], u, Math.max(0, Math.min(1, this.t / 0.08, out)));
      return;
    }
    let i = 0;
    while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
    const [t0, a] = keys[i], [t1, b] = keys[i + 1], k = smooth(Math.min(1, Math.max(0, (u - t0) / (t1 - t0 || 1))));
    // blend the two keys bone by bone; a bone missing from one fades to the walk pose
    const env = Math.min(1, this.t / 0.07, (this.dur - this.t) / 0.1 + 0.0001);
    for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const inA = name in a, inB = name in b, w = env * (inA && inB ? 1 : inA ? 1 - k : k);
      if (name === 'y' || name === 'z') { applyPose(char, { [name]: (a[name] || 0) * (1 - k) + (b[name] || 0) * k }, env); continue; }
      const p = inA && inB ? a[name].map((v, j) => v + (b[name][j] - v) * k) : (a[name] || b[name]);
      applyPose(char, { [name]: p }, w);
    }
  }
}

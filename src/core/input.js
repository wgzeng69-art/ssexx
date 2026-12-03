import { Bindings, ACTIONS } from './bindings.js';

// Keyboard (rebindable), gamepad, touch and tilt merged into one driving
// state. Keyboard steering ramps in/out so digital keys still feel analogue.
const GP_MAP = { 0: 'GP_A', 1: 'GP_B', 2: 'GP_X', 3: 'GP_Y', 4: 'GP_LB', 5: 'GP_RB', 8: 'GP_BACK', 9: 'GP_START', 10: 'GP_LS', 11: 'GP_RS', 12: 'GP_UP', 13: 'GP_DOWN', 14: 'GP_LEFT', 15: 'GP_RIGHT' };

export class Input {
  constructor(getSettings = () => ({})) {
    this.getSettings = getSettings;
    this.bind = new Bindings(getSettings);
    this.keys = new Set();
    this.pressed = new Set(); // edge-triggered this frame
    this.gpHeld = new Set();
    this.state = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
    this.touch = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, held: {} };
    this.steerKey = 0;
    this.enabled = true;
    this.lastDevice = 'keyboard';
    this.capture = null; // when set, the next key press is handed to this callback (rebinding)
    this.tiltOn = false;
    this.tiltSteer = 0;
    this._rumbleT = 0;
    window.addEventListener('keydown', (e) => {
      if (this.capture) { e.preventDefault(); const f = this.capture; this.capture = null; f(e.code); return; }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (e.code === 'ControlLeft' || e.code === 'ControlRight') e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      this.lastDevice = 'keyboard';
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    this._gpPrev = {};
  }

  get cfg() { return this.getSettings() || {}; }
  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(...codes) { return codes.some((c) => this.pressed.has(c)); }
  // action helpers (keyboard slots + fixed gamepad button + touch)
  act(id) {
    const a = this.bind.def(id);
    return this.hit(...this.bind.codes(id), '__act_' + id, ...(a.gp ? [a.gp] : []));
  }
  held(id) {
    const a = this.bind.def(id);
    return this.down(...this.bind.codes(id)) || (a.gp && this.gpHeld.has(a.gp)) || !!this.touch.held[id];
  }

  _pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && [...pads].find((p) => p && p.connected);
    this.pad = gp || null;
    this.gpHeld.clear();
    if (!gp) return null;
    const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
    for (const [i, code] of Object.entries(GP_MAP)) {
      const now = b(+i);
      if (now) this.gpHeld.add(code);
      if (now && !this._gpPrev[code]) this.pressed.add(code);
      this._gpPrev[code] = now;
    }
    const dz = this.cfg.deadzone ?? 0.08;
    let steer = gp.axes[0] || 0;
    if (Math.abs(steer) < dz) steer = 0;
    else steer = Math.sign(steer) * (Math.abs(steer) - dz) / (1 - dz);
    const rt = gp.buttons[7] ? gp.buttons[7].value : 0;
    const lt = gp.buttons[6] ? gp.buttons[6].value : 0;
    if (Math.abs(steer) > 0 || rt > 0.05 || lt > 0.05) this.lastDevice = 'gamepad';
    const sens = this.cfg.steerSens ?? 1;
    return { steer: Math.sign(steer) * Math.pow(Math.abs(steer), 1.4 / sens), throttle: rt, brake: lt, handbrake: b(0) || b(2) };
  }

  // ---- tilt steering (iPad / phone): rotate the device like a steering wheel
  setTilt(on) {
    if (on === this.tiltOn) return;
    this.tiltOn = on;
    if (!on) { window.removeEventListener('devicemotion', this._motion); this.tiltSteer = 0; return; }
    this._motion = (e) => {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null) return;
      const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
      let sx, sy;
      if (ang === 90) { sx = g.y; sy = -g.x; } else if (ang === 270 || ang === -90) { sx = -g.y; sy = g.x; } else if (ang === 180) { sx = -g.x; sy = -g.y; } else { sx = g.x; sy = g.y; }
      const wheel = -Math.atan2(sx, Math.hypot(sy, g.z || 0) || 0.001); // + = turned clockwise
      let v = wheel / 0.62; // ~35° of wheel for full lock
      if (Math.abs(v) < 0.06) v = 0;
      this.tiltSteer = Math.max(-1, Math.min(1, (this.cfg.tiltInvert ? -v : v)));
    };
    const start = () => window.addEventListener('devicemotion', this._motion);
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        DeviceMotionEvent.requestPermission().then((r) => { if (r === 'granted') start(); else this.tiltDenied = true; }).catch(() => { this.tiltDenied = true; });
      } else start();
    } catch (e) { this.tiltDenied = true; }
  }

  rumble(strong, weak, ms = 120) {
    if (this.cfg.rumble === false || !this.pad) return;
    const now = performance.now();
    if (now - this._rumbleT < 90) return;
    this._rumbleT = now;
    const a = this.pad.vibrationActuator;
    if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => {});
  }

  update(dt) {
    const gp = this._pollGamepad();
    const sens = this.cfg.steerSens ?? 1;
    const left = this.down(...this.bind.codes('left'));
    const right = this.down(...this.bind.codes('right'));
    const want = (right ? 1 : 0) - (left ? 1 : 0);
    // ramp: faster return to centre than turn-in
    const rate = (want === 0 ? 7 : Math.sign(want) !== Math.sign(this.steerKey) && this.steerKey !== 0 ? 9 : 4.2) * (0.6 + sens * 0.4);
    this.steerKey += Math.max(-rate * dt, Math.min(rate * dt, want - this.steerKey));
    let steer = this.steerKey;
    let throttle = this.down(...this.bind.codes('throttle')) ? 1 : 0;
    let brake = this.down(...this.bind.codes('brake')) ? 1 : 0;
    let handbrake = this.down(...this.bind.codes('handbrake'));
    let nitro = this.held('nitro');
    if (gp) {
      if (Math.abs(gp.steer) > Math.abs(steer)) steer = gp.steer;
      throttle = Math.max(throttle, gp.throttle);
      brake = Math.max(brake, gp.brake);
      handbrake = handbrake || gp.handbrake;
    }
    const t = this.touch;
    if (t.active) {
      steer = Math.abs(t.steer) > Math.abs(steer) ? t.steer : steer;
      throttle = Math.max(throttle, t.throttle);
      brake = Math.max(brake, t.brake);
      handbrake = handbrake || t.handbrake;
    }
    if (this.tiltOn && Math.abs(this.tiltSteer) > Math.abs(steer)) steer = this.tiltSteer;
    this.state.steer = steer;
    this.state.throttle = throttle;
    this.state.brake = brake;
    this.state.handbrake = handbrake;
    this.state.nitro = nitro;
  }

  endFrame() { this.pressed.clear(); }
}

export { ACTIONS };

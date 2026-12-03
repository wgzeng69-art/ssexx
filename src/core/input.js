// Keyboard, gamepad and touch input merged into one driving state.
// Keyboard steering ramps in/out so digital keys still feel analogue.
export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set(); // edge-triggered this frame
    this.state = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.touch = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.steerKey = 0;
    this.enabled = true;
    this.lastDevice = 'keyboard';
    window.addEventListener('keydown', (e) => {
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

  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(...codes) { return codes.some((c) => this.pressed.has(c)); }

  // gamepad buttons mapped to virtual key codes for hit()
  _pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && [...pads].find((p) => p && p.connected);
    if (!gp) return null;
    const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
    const map = { 0: 'GP_A', 1: 'GP_B', 3: 'GP_Y', 9: 'GP_START', 5: 'GP_RB', 4: 'GP_LB', 8: 'GP_BACK', 12: 'GP_UP', 13: 'GP_DOWN', 14: 'GP_LEFT', 15: 'GP_RIGHT' };
    for (const [i, code] of Object.entries(map)) {
      const now = b(+i);
      if (now && !this._gpPrev[code]) this.pressed.add(code);
      this._gpPrev[code] = now;
    }
    let steer = gp.axes[0] || 0;
    if (Math.abs(steer) < 0.08) steer = 0;
    const rt = gp.buttons[7] ? gp.buttons[7].value : 0;
    const lt = gp.buttons[6] ? gp.buttons[6].value : 0;
    if (Math.abs(steer) > 0 || rt > 0.05 || lt > 0.05) this.lastDevice = 'gamepad';
    return { steer: Math.sign(steer) * Math.pow(Math.abs(steer), 1.4), throttle: rt, brake: lt, handbrake: b(0) || b(2) };
  }

  update(dt) {
    const gp = this._pollGamepad();
    const left = this.down('KeyA', 'ArrowLeft');
    const right = this.down('KeyD', 'ArrowRight');
    const want = (right ? 1 : 0) - (left ? 1 : 0);
    // ramp: faster return to centre than turn-in
    const rate = want === 0 ? 7 : Math.sign(want) !== Math.sign(this.steerKey) && this.steerKey !== 0 ? 9 : 4.2;
    this.steerKey += Math.max(-rate * dt, Math.min(rate * dt, want - this.steerKey));
    let steer = this.steerKey;
    let throttle = this.down('KeyW', 'ArrowUp') ? 1 : 0;
    let brake = this.down('KeyS', 'ArrowDown') ? 1 : 0;
    let handbrake = this.down('Space');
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
    this.state.steer = steer;
    this.state.throttle = throttle;
    this.state.brake = brake;
    this.state.handbrake = handbrake;
  }

  endFrame() { this.pressed.clear(); }
}

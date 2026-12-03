// On-screen controls for touch devices. Left thumb: steering pad (drag
// horizontally, analogue). Right thumb: throttle & brake pedals, handbrake.
export class TouchControls {
  constructor(root, input, game) {
    this.input = input;
    this.game = game;
    const el = document.createElement('div');
    el.id = 'touch';
    el.innerHTML = `
      <div class="t-steer"><div class="t-knob"></div><span>◀ STEER ▶</span></div>
      <div class="t-right">
        <button class="t-btn t-hb" data-k="hb">HB</button>
        <button class="t-btn t-brake" data-k="brake">BRAKE</button>
        <button class="t-btn t-gas" data-k="gas">GAS</button>
      </div>
      <div class="t-top">
        <button class="t-small" data-k="cam">CAM</button>
        <button class="t-small" data-k="reset">RESET</button>
        <button class="t-small" data-k="pause">II</button>
      </div>`;
    root.appendChild(el);
    this.el = el;
    const t = input.touch;
    const steer = el.querySelector('.t-steer');
    const knob = el.querySelector('.t-knob');
    let steerId = null, cx = 0;
    steer.addEventListener('touchstart', (e) => {
      const tt = e.changedTouches[0];
      steerId = tt.identifier;
      const r = steer.getBoundingClientRect();
      cx = r.left + r.width / 2;
      t.active = true;
      this._steer(tt.clientX, cx, r.width, knob);
      e.preventDefault();
    }, { passive: false });
    steer.addEventListener('touchmove', (e) => {
      for (const tt of e.changedTouches) if (tt.identifier === steerId) {
        const r = steer.getBoundingClientRect();
        this._steer(tt.clientX, cx, r.width, knob);
      }
      e.preventDefault();
    }, { passive: false });
    const endSteer = (e) => {
      for (const tt of e.changedTouches) if (tt.identifier === steerId) { steerId = null; t.steer = 0; knob.style.transform = 'translateX(0)'; }
    };
    steer.addEventListener('touchend', endSteer);
    steer.addEventListener('touchcancel', endSteer);
    const hold = (k, on) => {
      t.active = true;
      if (k === 'gas') t.throttle = on ? 1 : 0;
      if (k === 'brake') t.brake = on ? 1 : 0;
      if (k === 'hb') t.handbrake = on;
    };
    el.querySelectorAll('.t-btn').forEach((b) => {
      b.addEventListener('touchstart', (e) => { hold(b.dataset.k, true); b.classList.add('on'); e.preventDefault(); }, { passive: false });
      const up = (e) => { hold(b.dataset.k, false); b.classList.remove('on'); e.preventDefault(); };
      b.addEventListener('touchend', up, { passive: false });
      b.addEventListener('touchcancel', up, { passive: false });
    });
    el.querySelectorAll('.t-small').forEach((b) => b.addEventListener('touchstart', (e) => {
      const k = b.dataset.k;
      if (k === 'cam') input.pressed.add('KeyC');
      if (k === 'reset') input.pressed.add('KeyR');
      if (k === 'pause') input.pressed.add('Escape');
      e.preventDefault();
    }, { passive: false }));
    this.show(false);
  }
  _steer(x, cx, w, knob) {
    const v = Math.max(-1, Math.min(1, (x - cx) / (w * 0.4)));
    this.input.touch.steer = Math.sign(v) * Math.pow(Math.abs(v), 1.3);
    knob.style.transform = `translateX(${v * w * 0.35}px)`;
  }
  show(v) { this.el.style.display = v ? 'block' : 'none'; }
  static isTouchDevice() { return 'ontouchstart' in window || navigator.maxTouchPoints > 0; }
}

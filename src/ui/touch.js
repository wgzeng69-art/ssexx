// On-screen controls for touch devices. Left thumb: steering pad (drag
// horizontally, analogue). Right thumb: throttle & brake pedals, handbrake.
// Control placement per finger count. Zones: bottom-left/right (thumbs),
// mid-left/right (above the thumbs) and upper-left/right (index fingers).
export const TOUCH_LAYOUTS = {
  2: { bl: ['steer'], br: ['hb', 'brake', 'gas'], mr: ['look', 'horn', 'nitro', 'shDn', 'shUp'] },
  4: { bl: ['steer'], br: ['brake', 'gas'], tl: ['shDn', 'hb', 'look'], tr: ['shUp', 'nitro', 'horn'] },
  6: { bl: ['steer'], br: ['gas'], ml: ['brake', 'hb'], mr: ['nitro', 'horn'], tl: ['shDn', 'look'], tr: ['shUp'] },
};

export class TouchControls {
  constructor(root, input, game) {
    this.input = input;
    this.game = game;
    const el = document.createElement('div');
    el.id = 'touch';
    el.innerHTML = `
      <div class="t-dlook"></div>
      <div class="tz tz-bl"></div><div class="tz tz-br"></div>
      <div class="tz tz-ml"></div><div class="tz tz-mr"></div>
      <div class="tz tz-tl"></div><div class="tz tz-tr"></div>
      <div class="t-parts">
        <div class="t-steer" data-c="steer"><div class="t-knob"></div><span>◀ STEER ▶</span></div>
        <button class="t-btn t-hb" data-k="hb" data-c="hb">HB</button>
        <button class="t-btn t-brake" data-k="brake" data-c="brake">BRAKE</button>
        <button class="t-btn t-gas" data-k="gas" data-c="gas">GAS</button>
        <button class="t-hold" data-h="nitro" data-c="nitro">NOS</button>
        <button class="t-hold" data-h="horn" data-c="horn">HORN</button>
        <button class="t-hold" data-h="lookBack" data-c="look">LOOK</button>
        <button class="t-tap" data-a="shiftDown" data-c="shDn">SH ▼</button>
        <button class="t-tap" data-a="shiftUp" data-c="shUp">SH ▲</button>
      </div>
      <div class="t-foot">
        <div class="t-look"></div>
        <div class="t-joy"><div class="t-jknob"></div></div>
        <div class="t-fbtns">
          <button class="t-fb t-call" data-f="call">CALL<br>CAR</button>
          <button class="t-fb t-enter" data-f="enter">INTERACT</button>
          <button class="t-fb t-punch" data-f="punch">PUNCH</button>
          <button class="t-fb t-run" data-f="run">RUN</button>
          <button class="t-fb t-jump" data-f="jump">JUMP</button>
        </div>
      </div>
      <div class="t-top">
        <button class="t-small t-exit" data-a="enterExit">EXIT CAR</button>
        <button class="t-small t-exit t-auto" data-a="autopilot">AUTO</button>
        <button class="t-small t-carbtn" data-a="camera">CAM</button>
        <button class="t-small t-carbtn" data-a="reset">RESET</button>
        <button class="t-small" data-a="lights">LIGHTS</button>
        <button class="t-small t-holdsm t-carbtn" data-h="rewind">REWIND</button>
        <button class="t-small" data-a="photo">PHOTO</button>
        <button class="t-small" data-a="fullscreen">FULL</button>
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
    const tap = (b) => b.addEventListener('touchstart', (e) => {
      if (b.dataset.a) input.pressed.add('__act_' + b.dataset.a);
      if (b.dataset.k === 'pause') input.pressed.add('Escape');
      b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 120);
      e.preventDefault();
    }, { passive: false });
    el.querySelectorAll('.t-small:not(.t-holdsm), .t-tap').forEach(tap);
    el.querySelectorAll('[data-h]').forEach((b) => {
      const id = b.dataset.h;
      b.addEventListener('touchstart', (e) => { t.active = true; t.held[id] = true; b.classList.add('on'); e.preventDefault(); }, { passive: false });
      const up = (e) => { t.held[id] = false; b.classList.remove('on'); e.preventDefault(); };
      b.addEventListener('touchend', up, { passive: false });
      b.addEventListener('touchcancel', up, { passive: false });
    });
    this._setupFoot(el);
    this._setupCarLook(el.querySelector('.t-dlook'));
    this.show(false);
  }

  // on-foot controls: floating joystick, drag-to-look anywhere else, buttons
  _setupFoot(el) {
    const joy = el.querySelector('.t-joy'), jk = el.querySelector('.t-jknob'), look = el.querySelector('.t-look');
    const foot = () => this.game.onFoot;
    let jid = null, jc = [0, 0];
    joy.addEventListener('touchstart', (e) => {
      const tt = e.changedTouches[0]; jid = tt.identifier;
      const r = joy.getBoundingClientRect(); jc = [r.left + r.width / 2, r.top + r.height / 2];
      this._joy(tt.clientX, tt.clientY, jc, r.width, jk); e.preventDefault();
    }, { passive: false });
    joy.addEventListener('touchmove', (e) => {
      for (const tt of e.changedTouches) if (tt.identifier === jid) this._joy(tt.clientX, tt.clientY, jc, joy.getBoundingClientRect().width, jk);
      e.preventDefault();
    }, { passive: false });
    const jend = (e) => { for (const tt of e.changedTouches) if (tt.identifier === jid) { jid = null; foot().touchMove.x = 0; foot().touchMove.y = 0; jk.style.transform = ''; } };
    joy.addEventListener('touchend', jend); joy.addEventListener('touchcancel', jend);
    const lk = new Map();
    look.addEventListener('touchstart', (e) => { for (const tt of e.changedTouches) lk.set(tt.identifier, [tt.clientX, tt.clientY]); e.preventDefault(); }, { passive: false });
    look.addEventListener('touchmove', (e) => {
      for (const tt of e.changedTouches) {
        const pr = lk.get(tt.identifier); if (!pr) continue;
        foot().touchLook.dx += tt.clientX - pr[0]; foot().touchLook.dy += tt.clientY - pr[1];
        lk.set(tt.identifier, [tt.clientX, tt.clientY]);
      }
      e.preventDefault();
    }, { passive: false });
    const lend = (e) => { for (const tt of e.changedTouches) lk.delete(tt.identifier); };
    look.addEventListener('touchend', lend); look.addEventListener('touchcancel', lend);
    el.querySelectorAll('.t-fb').forEach((b) => {
      const k = b.dataset.f;
      b.addEventListener('touchstart', (e) => {
        b.classList.add('on');
        if (k === 'jump') foot().touchJump = true;
        if (k === 'run') foot().touchRun = true;
        if (k === 'enter') this.input.pressed.add('__act_enterExit');
        if (k === 'call') this.input.pressed.add('__act_reset');
        if (k === 'punch') this.input.pressed.add('__act_punch');
        e.preventDefault();
      }, { passive: false });
      const up = (e) => { b.classList.remove('on'); if (k === 'run') foot().touchRun = false; e.preventDefault(); };
      b.addEventListener('touchend', up, { passive: false }); b.addEventListener('touchcancel', up, { passive: false });
    });
  }
  // driving: drag on any empty part of the screen to orbit the camera; double-tap to snap back
  _setupCarLook(area) {
    const lk = new Map();
    let lastTap = 0;
    area.addEventListener('touchstart', (e) => {
      for (const tt of e.changedTouches) lk.set(tt.identifier, [tt.clientX, tt.clientY]);
      const now = performance.now();
      if (now - lastTap < 300) this.game.cam.resetLook();
      lastTap = now;
      e.preventDefault();
    }, { passive: false });
    area.addEventListener('touchmove', (e) => {
      for (const tt of e.changedTouches) {
        const pr = lk.get(tt.identifier); if (!pr) continue;
        this.game.cam.addLook(tt.clientX - pr[0], tt.clientY - pr[1]);
        lk.set(tt.identifier, [tt.clientX, tt.clientY]);
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => { for (const tt of e.changedTouches) lk.delete(tt.identifier); };
    area.addEventListener('touchend', end); area.addEventListener('touchcancel', end);
  }
  _joy(x, y, c, w, knob) {
    let dx = (x - c[0]) / (w * 0.4), dy = (y - c[1]) / (w * 0.4);
    const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
    const f = this.game.onFoot; f.touchMove.x = dx; f.touchMove.y = -dy;
    knob.style.transform = `translate(${dx * w * 0.32}px, ${dy * w * 0.32}px)`;
  }
  // 'race' | 'freeroam' (shows EXIT CAR) | 'foot' (walking controls)
  setMode(m) {
    this.mode = m;
    this.el.classList.toggle('foot', m === 'foot');
    this.el.classList.toggle('roam', m === 'freeroam');
    if (m !== 'foot') { const f = this.game.onFoot; if (f) { f.touchMove.x = f.touchMove.y = 0; f.touchRun = false; } }
  }
  // the INTERACT button says what it will do (get in, buy food, talk, sit...)
  setInteract(label) {
    if (label === this._iLabel) return;
    this._iLabel = label;
    const b = this.el.querySelector('.t-enter');
    if (b) b.textContent = label;
  }
  // AUTO lights up while the autopilot drives
  setAuto(on) {
    if (on === this._auto) return;
    this._auto = on;
    this.el.querySelector('.t-auto')?.classList.toggle('lit', on);
  }
  _steer(x, cx, w, knob) {
    const v = Math.max(-1, Math.min(1, (x - cx) / (w * 0.4)));
    this.input.touch.steer = Math.sign(v) * Math.pow(Math.abs(v), 1.3);
    knob.style.transform = `translateX(${v * w * 0.35}px)`;
  }
  // size / handedness / finger layout from settings
  applyLayout(st) {
    this.el.style.setProperty('--ts', String(st.touchScale ?? 1));
    const flip = !!st.touchLeft;
    this.el.classList.toggle('flip', flip);
    const n = String(st.touchLayout || '4');
    this.el.dataset.fingers = n;
    // which zone each control sits in, for right-handed play (left-handed mirrors it)
    const L = TOUCH_LAYOUTS[n] || TOUCH_LAYOUTS['4'];
    const sw = (z) => (flip ? z.replace(/l$/, 'R').replace(/r$/, 'l').replace('R', 'r') : z);
    const parts = this.el.querySelector('.t-parts');
    this.el.querySelectorAll('.tz > *').forEach((c) => parts.appendChild(c));
    for (const [zone, ids] of Object.entries(L)) {
      const zEl = this.el.querySelector('.tz-' + sw(zone));
      for (const id of ids) zEl.appendChild(this.el.querySelector(`[data-c="${id}"]`));
    }
  }
  show(v) { this.el.style.display = v ? 'block' : 'none'; }
  static isTouchDevice() { return 'ontouchstart' in window || navigator.maxTouchPoints > 0; }
}

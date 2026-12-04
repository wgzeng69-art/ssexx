// Holds a steady 60 fps.
//  - Caps high-refresh (120 Hz) screens at 60 so frames are evenly paced.
//  - Every half second, if frames were dropped it lowers the internal render
//    resolution a step; when frames are steady it raises it again, but not
//    straight back to a level that was just too slow.
//  - If the lowest resolution still can't hold 60 and Quality is Auto, it drops
//    a detail level; after a long steady spell at full resolution it tries one
//    level up, and stops trying if that level can't hold 60.
//  - iOS Low Power Mode caps games at 30 fps: if the rate sits at 30 no matter
//    what, that's a cap, not a slow GPU, so it stops cutting the graphics.
const MIN_RES = 0.55;

export class FrameGovernor {
  constructor(game) {
    this.g = game;
    this.enabled = true;
    this.lastRender = 0;
    this.acc = 0; this.n = 0;
    this.cool = 0;
    this.good = 0;
    this.ceiling = 1; this.ceilT = 0; this.fails = 0;
    this.noUp = false; this.upT = -1;
    this.lowRuns = 0; this.throttled = false;
    this.fps = 60;
    this.el = null;
  }

  // called with each requestAnimationFrame time; false = skip this display refresh
  shouldRender(now) {
    if (this.enabled && this.lastRender && now - this.lastRender < 1000 / 60 - 2.5) return false;
    const dt = this.lastRender ? (now - this.lastRender) / 1000 : 1 / 60;
    this.lastRender = now;
    this._sample(dt);
    return true;
  }

  _sample(dt) {
    if (dt > 1) { this.acc = this.n = 0; return; } // paused, tab switch or a load hitch
    this.acc += dt; this.n++;
    this.cool -= dt; this.ceilT -= dt;
    if (this.upT >= 0) this.upT += dt;
    if (this.acc < 0.5) return;
    const fps = this.n / this.acc;
    this.acc = this.n = 0;
    this.fps = fps;
    this._show();
    const g = this.g, r = g.renderer;
    if (!this.enabled || g.state === 'loading' || this.cool > 0) return;
    const auto = g.save.settings.quality === 'auto';

    // Low Power Mode style 30 fps cap: rate pinned at 30 even at minimum resolution
    if (Math.abs(fps - 30) < 1.5 && r.dprScale <= MIN_RES + 0.01) {
      if (++this.lowRuns >= 3 && !this.throttled) {
        this.throttled = true;
        r.dprScale = 1; r.resize();
        this.cool = 2;
      }
      return;
    }
    this.lowRuns = 0;
    if (this.throttled) { if (fps > 45) this.throttled = false; else return; }

    if (fps < 55) {
      this.good = 0;
      // a quality step we tried can't hold 60: go back down and stop trying
      if (this.upT >= 0 && this.upT < 15) { this.noUp = true; this.upT = -1; g.qualityStep++; r.dprScale = 1; g.applySettings(); this.cool = 1.5; return; }
      if (r.dprScale > MIN_RES + 0.001) {
        // each time a level proves too slow, wait longer before trying it again
        this.ceiling = r.dprScale - 0.05; this.ceilT = Math.min(300, 25 * 2 ** this.fails++);
        r.dprScale = Math.max(MIN_RES, r.dprScale - (fps < 45 ? 0.15 : 0.08));
        r.resize();
        this.cool = 0.6;
      } else if (auto && g.qualityStep < 2) {
        g.qualityStep++;
        r.dprScale = 0.85;
        g.applySettings();
        this.cool = 1.5;
      }
    } else if (fps > 58.5) {
      this.good += 0.5;
      const cap = Math.min(1, this.ceilT > 0 ? this.ceiling : 1);
      if (this.good >= 4 && r.dprScale < cap - 0.01) {
        r.dprScale = Math.min(cap, r.dprScale + 0.05);
        r.resize();
        this.good = 0; this.cool = 0.6;
      } else if (this.good >= 15 && auto && !this.noUp && g.qualityStep > 0 && r.dprScale >= 0.999) {
        g.qualityStep--;
        g.applySettings();
        this.upT = 0; this.good = 0; this.cool = 1;
      }
    } else this.good = 0;
  }

  // optional on-screen counter (Settings > Show FPS)
  _show() {
    const on = !!this.g.save.settings.showFps;
    if (!on) { if (this.el) this.el.style.display = 'none'; return; }
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.style.cssText = 'position:fixed;left:max(8px,env(safe-area-inset-left));top:max(6px,env(safe-area-inset-top));z-index:50;font:600 11px/1.3 Inter,system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.45);padding:3px 7px;border-radius:6px;pointer-events:none';
      document.body.appendChild(this.el);
    }
    const r = this.g.renderer;
    const q = this.g.save.settings.quality === 'auto' ? (['high', 'medium', 'low'][this.g.qualityStep] || 'low') : this.g.save.settings.quality;
    this.el.style.display = 'block';
    this.el.textContent = `${Math.round(this.fps)} FPS · ${Math.round(r.dprScale * 100)}% res · ${q}${this.throttled ? ' · 30 fps cap (Low Power Mode?)' : ''}`;
  }
}

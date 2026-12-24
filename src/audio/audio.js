// Fully synthesized audio (Web Audio API): multi-layer engine with load-
// dependent timbre, turbo whistle and blow-off, tyre squeal, wind, rain,
// impacts, gear-shift pops, UI and countdown tones.
export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = { master: 0.8, engine: 0.9, sfx: 0.9 };
  }

  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') { this.ctx.resume(); this._silent(); } return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    const ctx = new AC();
    this.ctx = ctx;
    this._silent();
    this.master = ctx.createGain();
    this.master.gain.value = this.volume.master;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.volume.sfx;
    this.sfxBus.connect(this.master);
    this.engBus = ctx.createGain();
    this.engBus.gain.value = this.volume.engine;
    this.engBus.connect(this.master);

    // noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.97 * b0 + 0.03 * w; d[i] = w * 0.6 + b0 * 2; }
    this.noiseBuf = buf;

    this.player = this._makeEngine(this.engBus, 1);
    this.other = this._makeEngine(this.engBus, 0.5);
    this.tire = this._noiseVoice('bandpass', 1100, 3.5);
    this.tire2 = this._noiseVoice('bandpass', 1700, 6);
    this.wind = this._noiseVoice('lowpass', 500, 0.7);
    this.rain = this._noiseVoice('highpass', 2500, 0.5);
    this.scrape = this._noiseVoice('bandpass', 3000, 2);
    this.turbo = ctx.createOscillator();
    this.turbo.type = 'sine';
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turbo.connect(this.turboGain).connect(this.engBus);
    this.turbo.start();
    this._prevBoost = 0;
  }

  // iOS/Safari only unlocks audio after a sound is started inside a user gesture.
  _silent() {
    try {
      const c = this.ctx, b = c.createBuffer(1, 1, 22050), src = c.createBufferSource();
      src.buffer = b; src.connect(c.destination); src.start(0);
    } catch (e) { /* ignore */ }
  }

  _noiseVoice(type, freq, q) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start();
    return { src, f, g };
  }

  _makeEngine(bus, level) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1200; lp.Q.value = 2.5;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.6); }
    shaper.curve = curve;
    const pre = ctx.createGain();
    pre.gain.value = 0.6;
    pre.connect(shaper).connect(lp).connect(out).connect(bus);
    const mk = (type, gain) => {
      const o = ctx.createOscillator();
      o.type = type;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(pre);
      o.start();
      return { o, g };
    };
    const osc = [mk('sawtooth', 0.55), mk('square', 0.3), mk('sawtooth', 0.22), mk('triangle', 0.4)];
    // intake/exhaust rasp
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf; n.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass'; nf.frequency.value = 600; nf.Q.value = 1.2;
    const ng = ctx.createGain(); ng.gain.value = 0.0;
    n.connect(nf).connect(ng).connect(pre);
    n.start();
    // amplitude modulation for cylinder "chug" at low rpm
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.15;
    const am = ctx.createGain();
    am.gain.value = 1;
    lfo.connect(lfoG).connect(am.gain);
    lfo.start();
    return { out, lp, osc, ng, nf, lfo, level, pre };
  }

  setVolumes(v) {
    Object.assign(this.volume, v);
    if (!this.ctx) return;
    this.master.gain.value = this.volume.master;
    this.engBus.gain.value = this.volume.engine;
    this.sfxBus.gain.value = this.volume.sfx;
  }

  // rpm, throttle, redline, cylinders, gain multiplier
  _driveEngine(e, rpm, throttle, cyl, gain, limiter) {
    const t = this.ctx.currentTime;
    const f = Math.max(20, (rpm / 60) * (cyl / 2));
    const ramp = 0.03;
    e.osc[0].o.frequency.setTargetAtTime(f, t, ramp);
    e.osc[1].o.frequency.setTargetAtTime(f * 0.5, t, ramp);
    e.osc[2].o.frequency.setTargetAtTime(f * 2.01, t, ramp);
    e.osc[3].o.frequency.setTargetAtTime(f * 0.25, t, ramp);
    e.lfo.frequency.setTargetAtTime(f * 0.25, t, ramp);
    const load = 0.35 + throttle * 0.65;
    e.lp.frequency.setTargetAtTime(500 + f * (2.2 + throttle * 4) + (limiter ? 600 : 0), t, 0.05);
    e.ng.gain.setTargetAtTime(0.05 + throttle * 0.18, t, 0.05);
    e.nf.frequency.setTargetAtTime(300 + f * 1.5, t, 0.05);
    e.osc[2].g.gain.setTargetAtTime(0.08 + throttle * 0.25, t, 0.05);
    e.out.gain.setTargetAtTime(gain * e.level * load * 0.32, t, 0.04);
  }

  updateDriving(state) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const p = state.player;
    if (p) {
      this._driveEngine(this.player, p.rpm, p.throttle, p.cyl, state.paused ? 0 : 1, p.limiter);
      // turbo
      if (p.turbo) {
        this.turbo.frequency.setTargetAtTime(1800 + p.boost * 5200, t, 0.05);
        this.turboGain.gain.setTargetAtTime(p.boost * 0.025 * (state.paused ? 0 : 1), t, 0.05);
        if (this._prevBoost > 0.7 && p.throttle < 0.1) this.blowOff();
        this._prevBoost = p.throttle > 0.1 ? p.boost : this._prevBoost * 0.5;
      } else this.turboGain.gain.setTargetAtTime(0, t, 0.05);
      const skid = state.paused ? 0 : Math.min(1, p.skid);
      this.tire.g.gain.setTargetAtTime(skid * 0.28, t, 0.04);
      this.tire2.g.gain.setTargetAtTime(skid * skid * 0.12, t, 0.04);
      this.tire.f.frequency.setTargetAtTime(900 + skid * 500, t, 0.1);
      const sp = state.paused ? 0 : p.speed;
      this.wind.g.gain.setTargetAtTime(Math.min(0.5, (sp / 90) ** 2 * 0.5), t, 0.1);
      this.wind.f.frequency.setTargetAtTime(300 + sp * 12, t, 0.1);
      this.scrape.g.gain.setTargetAtTime(state.paused ? 0 : Math.min(0.3, p.scrape * 0.3), t, 0.03);
    } else {
      this.player.out.gain.setTargetAtTime(0, t, 0.1);
      this.tire.g.gain.setTargetAtTime(0, t, 0.1);
      this.tire2.g.gain.setTargetAtTime(0, t, 0.1);
      this.wind.g.gain.setTargetAtTime(0, t, 0.1);
      this.turboGain.gain.setTargetAtTime(0, t, 0.1);
      this.scrape.g.gain.setTargetAtTime(0, t, 0.1);
    }
    const o = state.other;
    if (o && !state.paused) this._driveEngine(this.other, o.rpm, o.throttle, o.cyl, Math.max(0, 1 - o.dist / 60), false);
    else this.other.out.gain.setTargetAtTime(0, t, 0.1);
    this.rain.g.gain.setTargetAtTime((state.rain || 0) * 0.16, t, 0.3);
  }

  _burst({ freq = 800, q = 1, dur = 0.2, gain = 0.5, type = 'bandpass', thump = 0 }) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
    if (thump) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(110, t);
      o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
      const og = ctx.createGain();
      og.gain.setValueAtTime(thump, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(og).connect(this.sfxBus);
      o.start(t); o.stop(t + 0.35);
    }
  }

  impact(strength) {
    const s = Math.min(1, strength);
    this._burst({ freq: 400 + Math.random() * 300, q: 0.8, dur: 0.15 + s * 0.35, gain: 0.25 + s * 0.6, thump: 0.3 + s * 0.8 });
    if (s > 0.4) this._burst({ freq: 3500, q: 3, dur: 0.3, gain: 0.2 * s, type: 'bandpass' });
  }
  shift(up) {
    this._burst({ freq: up ? 180 : 260, q: 2, dur: 0.08, gain: 0.35, type: 'lowpass', thump: up ? 0.2 : 0 });
    if (up && Math.random() < 0.6) setTimeout(() => this._burst({ freq: 700, q: 1.5, dur: 0.06, gain: 0.3, type: 'bandpass' }), 40);
  }
  backfire() { this._burst({ freq: 300, q: 1, dur: 0.1, gain: 0.5, thump: 0.3 }); }
  blowOff() { this._burst({ freq: 4200, q: 1.2, dur: 0.35, gain: 0.12, type: 'highpass' }); }
  thunder() { this._burst({ freq: 120, q: 0.5, dur: 2.5, gain: 0.7, type: 'lowpass', thump: 0.5 }); }
  whoosh(gain = 0.25) { this._burst({ freq: 600, q: 0.6, dur: 0.45, gain, type: 'bandpass' }); }

  tone(freq, dur = 0.15, gain = 0.25, type = 'sine') {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.02);
  }
  ui(kind = 'click') {
    if (kind === 'hover') this.tone(1400, 0.05, 0.05, 'triangle');
    else if (kind === 'back') this.tone(500, 0.1, 0.12, 'triangle');
    else if (kind === 'buy') { this.tone(880, 0.12, 0.15, 'triangle'); setTimeout(() => this.tone(1320, 0.2, 0.15, 'triangle'), 90); }
    else if (kind === 'error') this.tone(180, 0.2, 0.15, 'square');
    else this.tone(900, 0.07, 0.12, 'triangle');
  }
  // Horn: two detuned tones held while the key is down.
  horn(on) {
    if (!this.ctx) return;
    if (!this._horn) {
      const ctx = this.ctx;
      const g = ctx.createGain(); g.gain.value = 0;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
      g.connect(lp).connect(this.sfxBus);
      const mk = (f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(g); o.start(); return o; };
      mk(415); mk(523);
      this._horn = g;
    }
    this._horn.gain.setTargetAtTime(on ? 0.16 : 0, this.ctx.currentTime, on ? 0.01 : 0.04);
  }
  // door latch clunk (delayed for the door shutting)
  doorSound(open) { if (!this.ctx) return; this._burst({ freq: 900, q: 1.5, dur: 0.08, gain: 0.12, thump: 0.05 }); setTimeout(() => this._burst({ freq: 260, q: 0.8, dur: 0.14, gain: 0.3, thump: 0.35 }), open ? 1250 : 1150); }
  footstep(heavy) { if (!this.ctx) return; this._burst({ freq: heavy ? 380 : 520, q: 0.9, dur: 0.07, gain: heavy ? 0.12 : 0.06, type: 'bandpass', thump: heavy ? 0.12 : 0.05 }); }
  nitro() { this._burst({ freq: 1500, q: 0.7, dur: 0.6, gain: 0.3, type: 'bandpass' }); }
  countdown(go) { this.tone(go ? 1320 : 660, go ? 0.6 : 0.25, 0.3, 'square'); }
  reward() { [660, 880, 1100, 1320].forEach((f, i) => setTimeout(() => this.tone(f, 0.18, 0.14, 'triangle'), i * 80)); }
}

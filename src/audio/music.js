// Original synthesized soundtrack (no audio files): a tempo-locked step
// sequencer with kick, hats, clap, bass, arpeggio and pad voices.
// "menu" is a calm, beatless mood; "race" is a driving 124 bpm groove whose
// arpeggio and hats open up with speed.
const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
const PROG = [
  { root: 45, chord: [57, 60, 64, 67] }, // Am
  { root: 41, chord: [53, 57, 60, 64] }, // F
  { root: 48, chord: [60, 64, 67, 71] }, // C
  { root: 43, chord: [55, 59, 62, 65] }, // G
];
const ARP = [0, 1, 2, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 3, 1, 2];

export class Music {
  constructor(audio) {
    this.audio = audio;
    this.mood = 'menu';
    this.energy = 0;
    this.volume = 0.45;
    this.enabled = true;
    this.step = 0;
    this.nextTime = 0;
    this.timer = null;
    this.ready = false;
  }

  init() {
    const a = this.audio;
    if (!a.ctx || this.ready) return;
    const ctx = a.ctx;
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    // gentle echo for space
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.36;
    const fb = ctx.createGain(); fb.gain.value = 0.34;
    const wet = ctx.createGain(); wet.gain.value = 0.3;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    this.fx = ctx.createGain();
    this.fx.connect(delay); delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(wet);
    wet.connect(this.bus);
    this.bus.connect(a.master);
    this.nextTime = ctx.currentTime + 0.1;
    this.step = 0;
    this.timer = setInterval(() => this._tick(), 60);
    this.ready = true;
    this.setVolume(this.volume);
  }

  setVolume(v) {
    this.volume = v;
    if (!this.ready) return;
    this.bus.gain.setTargetAtTime(this.enabled ? v * 0.55 : 0, this.ctx.currentTime, 0.4);
  }
  setEnabled(on) { this.enabled = on; this.setVolume(this.volume); }
  setMood(m) { this.mood = m; }
  setEnergy(e) { this.energy = Math.max(0, Math.min(1, e)); }

  _tick() {
    if (!this.ready) return;
    const ctx = this.ctx;
    if (ctx.state !== 'running' || !this.enabled || this.volume <= 0.001) { this.nextTime = Math.max(this.nextTime, ctx.currentTime); return; }
    const bpm = this.mood === 'race' ? 124 : 84;
    const dur = 60 / bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.25) {
      this._play(this.step, this.nextTime, dur);
      this.nextTime += dur;
      this.step = (this.step + 1) % 64;
    }
  }

  _env(g, t, a, peak, hold, rel) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  }

  _osc(type, freq, t, a, peak, hold, rel, cutoff, dest, detune = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.8;
    const g = ctx.createGain();
    this._env(g, t, a, peak, hold, rel);
    o.connect(f).connect(g).connect(dest);
    o.start(t); o.stop(t + a + hold + rel + 0.05);
  }

  _noise(t, dur, type, freq, q, peak, dest) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.audio.noiseBuf;
    s.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    this._env(g, t, 0.002, peak, 0, dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.2); s.stop(t + dur + 0.05);
  }

  _kick(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain(); this._env(g, t, 0.002, 0.9, 0.02, 0.22);
    o.connect(g).connect(this.bus); o.start(t); o.stop(t + 0.3);
  }

  _play(step, t, dur) {
    const bar = Math.floor(step / 16) % 4;
    const s16 = step % 16;
    const ch = PROG[bar];
    const race = this.mood === 'race';
    if (race) {
      if (s16 % 4 === 0) this._kick(t);
      if (s16 === 4 || s16 === 12) this._noise(t, 0.16, 'bandpass', 1800, 0.8, 0.28, this.bus);
      if (s16 % 2 === 0 || this.energy > 0.5) this._noise(t, s16 % 4 === 2 ? 0.1 : 0.04, 'highpass', 7500, 0.5, (s16 % 4 === 2 ? 0.12 : 0.06) * (0.5 + this.energy), this.bus);
      // rolling off-beat bass
      if (s16 % 4 === 2 || s16 === 0 || s16 === 7 || s16 === 11) this._osc('sawtooth', hz(ch.root - (s16 === 11 ? 0 : 12)), t, 0.004, 0.32, dur * 1.2, 0.12, 380 + this.energy * 500, this.bus);
      // arp lead
      const n = ch.chord[ARP[s16] % 4] + 12;
      this._osc('square', hz(n), t, 0.004, 0.06 + this.energy * 0.07, dur * 0.7, 0.12, 1400 + this.energy * 2600, this.bus);
      this._osc('square', hz(n), t + dur * 0.5, 0.004, 0.035, dur * 0.4, 0.1, 1400 + this.energy * 2000, this.fx);
    } else if (s16 % 2 === 0) {
      const n = ch.chord[ARP[s16] % 4] + 12;
      this._osc('triangle', hz(n), t, 0.01, 0.07, dur * 0.8, 0.5, 2200, this.bus);
      this._osc('triangle', hz(n), t, 0.01, 0.05, dur * 0.8, 0.5, 2200, this.fx);
    }
    if (s16 === 0) {
      // pad: one long, slowly swelling chord per bar
      const bars = dur * 16;
      for (const n of ch.chord) {
        this._osc('sawtooth', hz(n), t, bars * 0.35, race ? 0.035 : 0.05, bars * 0.5, bars * 0.3, race ? 900 : 700, this.bus, -7);
        this._osc('sawtooth', hz(n), t, bars * 0.35, race ? 0.035 : 0.05, bars * 0.5, bars * 0.3, race ? 900 : 700, this.bus, 7);
      }
      if (!race) this._osc('sine', hz(ch.root), t, 0.05, 0.22, bars * 0.7, bars * 0.3, 300, this.bus);
    }
  }
}

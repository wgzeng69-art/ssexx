import { CARS, STYLE_DEFAULT, UPGRADES } from '../vehicles/carData.js';

const KEY = 'apex-horizon-save-v1';

const DEFAULT_SETTINGS = {
  map: 'metro',
  seamlessDefault: true,
  quality: 'auto',
  fps60: true,
  showFps: false,
  handling: 'casual',
  transmission: 'auto',
  units: 'kmh',
  master: 0.8,
  engine: 0.9,
  sfx: 0.9,
  shake: 1,
  blur: true,
  touch: 'auto',
  camera: 'chase',
  difficulty: 'medium',
  keys: {},
  steerSens: 1,
  deadzone: 0.08,
  tilt: false,
  tiltInvert: false,
  rumble: true,
  music: 0.45,
  touchScale: 1,
  touchLeft: false,
  touchLayout: '4', // fingers: '2' | '4' | '6'
  tc: 'auto',
  abs: 'auto',
  stability: 'auto',
  lineHint: false,
};

function defaults() {
  const cars = {};
  for (const c of CARS) {
    cars[c.id] = {
      owned: c.price === 0,
      upgrades: {},
      paint: c.paint,
      finish: c.finish,
      wheel: c.wheel,
      rim: c.rim,
      style: { ...STYLE_DEFAULT },
    };
  }
  return {
    version: 1,
    credits: 15000,
    selected: 'kestrel',
    cars,
    records: {}, // mode -> best (lap ms / score)
    stats: { races: 0, wins: 0, distance: 0, driftBest: 0, nearMissBest: 0, earned: 0 },
    collected: [], // free-roam token ids picked up on foot
    needs: { hunger: 1, energy: 1 }, // 1 = full, 0 = starving / exhausted
    unlocks: {}, // purchased cosmetic items: 'cat:id' -> true
    championship: null, // { round, points: {name: pts}, results: [] }
    champWins: 0,
    settings: { ...DEFAULT_SETTINGS },
  };
}

export class SaveSystem {
  constructor() {
    this.data = defaults();
    this.load();
    this._giftBest();
  }
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      const base = defaults();
      this.data = { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) }, stats: { ...base.stats, ...(d.stats || {}) } };
      // regular grip driving replaced the drifty arcade model as the default
      if (!this.data.settings.handlingV2) { if (this.data.settings.handling === 'arcade') this.data.settings.handling = 'casual'; this.data.settings.handlingV2 = true; }
      // the seamless whole-metro map became the default (once; the player can switch back)
      if (!this.data.settings.seamlessDefault) { this.data.settings.map = 'metro'; this.data.settings.seamlessDefault = true; }
      // make sure new cars appear for old saves
      for (const c of CARS) if (!this.data.cars[c.id]) this.data.cars[c.id] = base.cars[c.id];
      for (const c of CARS) this.data.cars[c.id].style = { ...STYLE_DEFAULT, ...(this.data.cars[c.id].style || {}) };
      if (!this.data.unlocks) this.data.unlocks = {};
      if (!Array.isArray(this.data.collected)) this.data.collected = [];
      if (!this.data.needs) this.data.needs = { hunger: 1, energy: 1 };
      if (!this.data.cars[this.data.selected]?.owned) this.data.selected = 'kestrel';
    } catch (e) {
      console.warn('Save load failed, starting fresh', e);
    }
  }
  // once per save: the player's own car (Apex Omega: 10 gears, ~700 km/h),
  // every performance upgrade maxed, and selected
  _giftBest() {
    if (this.data.giftOmega) return;
    const st = this.data.cars.omega;
    if (!st) return;
    st.owned = true;
    for (const k of Object.keys(UPGRADES)) st.upgrades[k] = UPGRADES[k].levels.length - 1;
    this.data.selected = 'omega';
    this.data.giftOmega = true;
    this.save();
  }
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* storage unavailable */ }
  }
  reset() { this.data = defaults(); this.save(); }
  get settings() { return this.data.settings; }
  carState(id) { return this.data.cars[id]; }
  // cash (pesos); onMoney(delta, balance) lets the HUD show every gain and spend
  addCredits(n) { const b = this.data.credits; this.data.credits = Math.max(0, Math.round(b + n)); if (n > 0) this.data.stats.earned += n; this.save(); this.onMoney?.(this.data.credits - b, this.data.credits); }
  spend(n) {
    if (this.data.credits < n) return false;
    this.data.credits -= n; this.save(); this.onMoney?.(-n, this.data.credits); return true;
  }
}

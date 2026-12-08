import * as THREE from 'three';

// Gas stations at their real OpenStreetMap spots (brands parodied), a fuel
// tank for your car, and filling up: stop at a station and the attendant
// fills the tank, paid from your cash.
const BRAND = {
  Petron: ['PETRONI', '#1d4ed8', '#e11d48'], Shell: ['SHELLBY', '#facc15', '#dc2626'], Caltex: ['CALREX', '#dc2626', '#16a34a'],
  Unioil: ['UNOIL', '#f97316', '#1e3a8a'], SEAOIL: ['SEAFUEL', '#0ea5e9', '#f8fafc'], Phoenix: ['FENIX', '#ea580c', '#111827'],
  'Flying V': ['FLYING W', '#ef4444', '#f8fafc'], Total: ['TOTALE', '#2563eb', '#ef4444'],
};
const GEN = ['GASOLINA', '#16a34a', '#f8fafc'];
export const PRICE_L = 62; // pesos per litre
export const TANK_L = 60;
const PER_M = 1 / 70000; // tank fraction burned per metre (about 70 km a tank)

function brandOf(name) {
  for (const k in BRAND) if (name && name.toLowerCase().includes(k.toLowerCase())) return BRAND[k];
  return GEN;
}

function signTex(text, bg, fg) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 64);
  g.fillStyle = fg; g.fillRect(0, 50, 256, 14);
  g.fillStyle = '#ffffff'; g.font = '900 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 28);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class FuelStations {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.built = new Map();
    this._at = null;
    this._fillT = 0;
    fetch('world/fuel.json').then((r) => (r.ok ? r.json() : [])).then((a) => {
      this.list = a.map(([x, z, n]) => ({ x, z, brand: brandOf(n) }));
    }).catch(() => {});
    this._post = new THREE.MeshStandardMaterial({ color: '#d9dde3', roughness: 0.6 });
    this._roof = new THREE.MeshStandardMaterial({ color: '#f3f4f6', roughness: 0.5 });
    this._pump = new THREE.MeshStandardMaterial({ color: '#374151', roughness: 0.5 });
  }

  get fuel() { const s = this.game.save.data; if (s.fuel == null) s.fuel = 1; return s.fuel; }
  set fuel(v) { this.game.save.data.fuel = Math.max(0, Math.min(1, v)); }

  nearest(x, z, r = 1e9) {
    let best = null, bd = r;
    for (const s of this.list) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
    return best ? { s: best, d: bd } : null;
  }

  _build(s) {
    const g = new THREE.Group();
    const [name, bg, fg] = s.brand;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(16, 0.7, 10), this._roof);
    roof.position.y = 5.4; g.add(roof);
    const band = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.9, 10.2), new THREE.MeshStandardMaterial({ color: bg, roughness: 0.5 }));
    band.position.y = 5.0; g.add(band);
    for (const [px, pz] of [[-6, -3.5], [6, -3.5], [-6, 3.5], [6, 3.5]]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5, 0.35), this._post); p.position.set(px, 2.5, pz); g.add(p);
    }
    for (const px of [-3, 3]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(1, 1.7, 0.6), this._pump); p.position.set(px, 0.85, 0); g.add(p);
    }
    const tex = signTex(name, bg, fg);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    sign.position.set(9.5, 8, 0); sign.rotation.y = Math.PI / 2; g.add(sign);
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.3, 7.5, 0.3), this._post); pole.position.set(9.5, 3.75, 0); g.add(pole);
    const y = this.game.world.groundAt ? this.game.world.groundAt(s.x, s.z, {}, 40) : 2;
    g.position.set(s.x, Math.max(1.6, y), s.z);
    return g;
  }

  update(dt) {
    const G = this.game, sess = G.session;
    if (!sess || sess.attract || sess.cfg.mode !== 'freeroam' || !this.list.length) { this.group.visible = false; return; }
    this.group.visible = true;
    const foot = G.onFoot.active, p = sess.player;
    const fx = foot ? G.onFoot.x : p.x, fz = foot ? G.onFoot.z : p.z;
    // stations near you get built, far ones dropped
    this._scanT = (this._scanT || 0) - dt;
    if (this._scanT <= 0) {
      this._scanT = 1.5;
      const want = new Set();
      for (const s of this.list) if (Math.abs(s.x - fx) < 700 && Math.abs(s.z - fz) < 700) want.add(s);
      for (const [s, m] of this.built) if (!want.has(s)) { this.group.remove(m); this.built.delete(s); }
      for (const s of want) if (!this.built.has(s)) { const m = this._build(s); this.built.set(s, m); this.group.add(m); }
    }
    if (foot || !p) { this._at = null; return; }
    // burn fuel by distance driven, more with your foot down
    const sp = Math.abs(p.dyn.u);
    const before = this.fuel;
    this.fuel = before - sp * dt * PER_M * (0.55 + 0.6 * (p.input.throttle || 0));
    if (this.fuel <= 0 && before > 0) G.hud.hint('Out of fuel! Push on to a gas station, or get out and walk', 4);
    if (this.fuel < 0.15 && before >= 0.15) G.hud.hint('Fuel low: find a gas station (orange dots on the full map)', 4);
    p.noFuel = this.fuel <= 0;
    // filling up: stop at a station
    const n = this.nearest(p.x, p.z, 26);
    if (n && sp < 1.5 && this.fuel < 0.98) {
      this._fillT += dt;
      if (this._fillT > 1.2) {
        this._fillT = -1e9; // once per stop
        const litres = (1 - this.fuel) * TANK_L;
        const afford = Math.floor(G.save.data.credits / PRICE_L);
        const L = Math.min(litres, afford);
        if (L < 0.5) { G.hud.hint(`Not enough cash for fuel (₱${PRICE_L}/L)`, 3); return; }
        const cost = Math.round(L * PRICE_L);
        G.save.spend(cost);
        this.fuel += L / TANK_L;
        G.audio.reward?.();
        G.hud.hint(`${n.s.brand[0]}: filled ${L.toFixed(1)} L for ₱${cost.toLocaleString()}`, 3);
      } else if (this._fillT > 0 && this._fillT < dt * 1.5) G.hud.hint(`${n.s.brand[0]}: filling up...`, 1.2);
    } else if (sp >= 1.5 || !n) this._fillT = 0;
  }

  // small markers on the minimap / big map (world coordinates, px = pixels per metre)
  drawMap(c, x, z, range, px) {
    c.save();
    for (const s of this.list) {
      if (Math.abs(s.x - x) > range || Math.abs(s.z - z) > range) continue;
      c.fillStyle = '#ff9f1a'; c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 1.2 / px;
      c.beginPath(); c.arc(s.x, s.z, 3.6 / px, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    c.restore();
  }
}

// Tuning shops (at real car-repair / tyre shop spots, renamed): stop in
// front of one and the garage opens: paint, wheels, body kits, underglow
// and performance upgrades, paid from your cash.
export class TuneShops {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.built = new Map();
    this._stopT = 0; this._armed = true;
    fetch('world/tune.json').then((r) => (r.ok ? r.json() : [])).then((a) => { this.list = a.map(([x, z]) => ({ x, z })); }).catch(() => {});
    this._wall = new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.8 });
    this._door = new THREE.MeshStandardMaterial({ color: '#9aa3ad', roughness: 0.5, metalness: 0.4 });
    this._tex = signTex('APEX TUNING', '#7c3aed', '#facc15');
  }

  nearest(x, z, r) { let b = null, bd = r; for (const s of this.list) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; b = s; } } return b; }

  _build(s) {
    const g = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(14, 6, 10), this._wall); wall.position.set(0, 3, -6); g.add(wall);
    for (const dx of [-3.4, 3.4]) { const d = new THREE.Mesh(new THREE.BoxGeometry(5.6, 4.2, 0.2), this._door); d.position.set(dx, 2.1, -0.95); g.add(d); }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 2), new THREE.MeshBasicMaterial({ map: this._tex }));
    sign.position.set(0, 5.1, -0.9); g.add(sign);
    const y = this.game.world.groundAt(s.x, s.z, {}, 40);
    g.position.set(s.x, Math.max(1.6, y), s.z);
    return g;
  }

  update(dt) {
    const G = this.game, sess = G.session;
    if (!sess || sess.attract || sess.cfg.mode !== 'freeroam' || !this.list.length) { this.group.visible = false; return; }
    this.group.visible = true;
    const foot = G.onFoot.active, p = sess.player;
    const fx = foot ? G.onFoot.x : p.x, fz = foot ? G.onFoot.z : p.z;
    this._scanT = (this._scanT || 0) - dt;
    if (this._scanT <= 0) {
      this._scanT = 1.5;
      const want = new Set(this.list.filter((s) => Math.abs(s.x - fx) < 700 && Math.abs(s.z - fz) < 700));
      for (const [s, m] of this.built) if (!want.has(s)) { this.group.remove(m); this.built.delete(s); }
      for (const s of want) if (!this.built.has(s)) { const m = this._build(s); this.built.set(s, m); this.group.add(m); }
    }
    if (foot || !p) return;
    const n = this.nearest(p.x, p.z, 24);
    if (!n) { this._armed = true; this._stopT = 0; return; }
    if (!this._armed) return;
    if (Math.abs(p.dyn.u) < 1.5) {
      this._stopT += dt;
      if (this._stopT > 1) {
        this._armed = false; this._stopT = 0;
        const pose = G._pose();
        G.openGarage(() => G.toWorld(pose));
      }
    } else this._stopT = 0;
  }

  drawMap(c, x, z, range, px) {
    c.save();
    for (const s of this.list) {
      if (Math.abs(s.x - x) > range || Math.abs(s.z - z) > range) continue;
      c.fillStyle = '#b57cff'; c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 1.2 / px;
      c.beginPath(); c.rect(s.x - 4 / px, s.z - 4 / px, 8 / px, 8 / px); c.fill(); c.stroke();
    }
    c.restore();
  }
}

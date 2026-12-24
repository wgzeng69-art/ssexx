// Hero mode: pick hero or villain, fight computer-controlled rivals from the
// other side, level up and spend skill points on powers. The school campuses
// and the two team bases are safe: no fighting there.
import * as THREE from 'three';
import { Character } from '../onfoot/character.js';
import { inPoly, allSchools } from '../world/schoolsData.js';
import { HeroUI } from '../ui/heroUI.js';
import { POWERS, power, SIDES, START_POINTS, POINTS_PER_LEVEL, MAX_RANK, MAX_PASSIVE, FOURTH_SLOT_LEVEL, xpFor } from './powers.js';

const MAX_RIVALS = 3, BASE_R = 14;
const fresh = () => ({ side: null, level: 1, xp: 0, points: START_POINTS, ranks: {}, slots: [null, null, null, null], passives: { strength: 0, vitality: 0, healing: 0, energy: 0 }, suit: 0, mask: true, cape: true, wins: 0 });
const turn = (from, to, k) => { let a = to - from; while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return from + a * Math.min(1, k); };
const V = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class HeroSystem {
  constructor(game) {
    this.game = game;
    const d = game.save.data;
    this.s = d.hero = { ...fresh(), ...(d.hero || {}) };
    this.rivals = []; this.pool = []; this.shots = []; this.fx = []; this.on = {}; this.cool = {};
    this.hp = this.maxHp(); this.en = this.maxEn(); this.spawnT = 3; this.t = 0; this.ward = 0; this.bases = null;
    this.geo = { ball: new THREE.SphereGeometry(1, 12, 10), rod: new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), ring: new THREE.RingGeometry(0.82, 1, 40), pillar: new THREE.CylinderGeometry(1, 1, 1, 32, 1, true) };
    this.ui = new HeroUI(game.uiRoot, this);
  }

  // ---------------------------------------------------------------- progress
  get active() { return !!this.s.side; }
  maxHp() { return 100 + 12 * this.s.passives.vitality + 8 * (this.s.level - 1); }
  maxEn() { return 100 + 8 * this.s.passives.energy; }
  power() { return 1 + 0.06 * this.s.passives.strength + 0.04 * (this.s.level - 1); }
  slotCount() { return this.s.level >= FOURTH_SLOT_LEVEL ? 4 : 3; }
  save() { this.game.save.save(); }

  choose(side) {
    this.s.side = side; this.s.suit = 0;
    this.clearRivals(); this.hp = this.maxHp(); this.en = this.maxEn(); this.spawnT = 4;
    if (!side) this.stopAll();
    this.costume(); this.save();
    this.game.hud.hint(side ? `You are a ${SIDES[side].name.toLowerCase()} now · get out of the car to use your powers` : 'Hero mode off', 3);
  }
  unlock(id) {
    const r = this.s.ranks[id] || 0;
    if (this.s.points < 1 || r >= MAX_RANK) return;
    this.s.points--; this.s.ranks[id] = r + 1;
    if (!r) { const i = this.s.slots.slice(0, this.slotCount()).indexOf(null); if (i >= 0) this.s.slots[i] = id; }
    this.save();
  }
  equip(id, i) {
    if (!this.s.ranks[id] || i >= this.slotCount()) return;
    const old = this.s.slots.indexOf(id);
    if (old >= 0) this.s.slots[old] = this.s.slots[i];
    if (this.s.slots[i] && this.s.slots[i] !== id && old < 0) this.on[this.s.slots[i]] = false;
    this.s.slots[i] = id; this.save();
  }
  train(id) {
    if (this.s.points < 1 || this.s.passives[id] >= MAX_PASSIVE) return;
    this.s.points--; this.s.passives[id]++; this.save();
  }
  gain(xp) {
    this.s.xp += xp;
    while (this.s.xp >= xpFor(this.s.level)) {
      this.s.xp -= xpFor(this.s.level); this.s.level++; this.s.points += POINTS_PER_LEVEL; this.hp = this.maxHp(); this.en = this.maxEn();
      this.game.audio.reward?.();
      this.game.hud.hint(`Level ${this.s.level}! +${POINTS_PER_LEVEL} skill points${this.s.level === FOURTH_SLOT_LEVEL ? ' · a 4th power slot' : ''}`, 3);
    }
    this.save();
  }

  // ---------------------------------------------------------------- places
  // the two team bases, on the streets near where the game starts
  _bases() {
    if (this.bases || !this.game.world?.cityStream) return this.bases;
    const at = (x, z) => this.game.world.nearestRoadPose(x, z, 0, 400);
    // the first street near each wanted spot that is well clear of every school
    const clearOfSchools = (q) => allSchools().every((s) => Math.hypot(Math.max(s.box[0] - q.x, 0, q.x - s.box[2]), Math.max(s.box[1] - q.z, 0, q.z - s.box[3])) > 60);
    const find = (x, z) => { for (let d = 0; d <= 300; d += 60) for (let a = 0; a < (d ? 8 : 1); a++) { const q = at(x + Math.sin(a * Math.PI / 4) * d, z + Math.cos(a * Math.PI / 4) * d); if (q && clearOfSchools(q)) return q; } return null; };
    const h = find(-800, -3500), v = find(-250, -3900);
    if (!h || !v) return null;
    this.bases = {};
    for (const [side, q] of [['hero', h], ['villain', v]]) {
      const y = this.game.world.groundAt(q.x, q.z, {}, q.y + 1), col = SIDES[side].color;
      const g = new THREE.Group(); g.position.set(q.x, y, q.z);
      const ring = new THREE.Mesh(this.geo.ring, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(6); ring.position.y = 0.12;
      const beam = new THREE.Mesh(this.geo.pillar, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
      beam.scale.set(1.2, 80, 1.2); beam.position.y = 40;
      g.add(ring, beam); this.game.scene.add(g);
      this.bases[side] = { x: q.x, z: q.z, y, heading: q.heading };
    }
    return this.bases;
  }

  // on or right beside a school campus
  onCampus(x, z, pad = 8) {
    const S = this.game.schools;
    if (!S) return false;
    for (const b of S.built.values()) {
      const P = b.P, [u, v] = P.toL(x, z);
      if (inPoly(P.lp, u, v) || inPoly(P.lp, u + pad, v) || inPoly(P.lp, u - pad, v) || inPoly(P.lp, u, v + pad) || inPoly(P.lp, u, v - pad)) return true;
    }
    return false;
  }
  atBase(x, z) { return !!this.bases && Object.values(this.bases).some((b) => Math.hypot(b.x - x, b.z - z) < BASE_R); }
  safe(x, z) { return this.onCampus(x, z) || this.atBase(x, z); }

  // is the air at (x, y, z) inside a building or wall?
  solid(x, y, z) {
    for (const o of this.game.world.obstaclesNear(x, z)) {
      if (o.r || (o.h && y > o.h) || (o.y0 !== undefined && y < o.y0)) continue;
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw), dx = x - o.x, dz = z - o.z;
      if (Math.abs(dx * c - dz * s) < o.w / 2 && Math.abs(dx * s + dz * c) < o.d / 2) return true;
    }
    return false;
  }
  _clear(a, b) {
    const n = Math.ceil(a.distanceTo(b));
    for (let k = 1; k < n; k++) { V.lerpVectors(a, b, k / n); if (this.solid(V.x, V.y, V.z)) return false; }
    return true;
  }

  // ---------------------------------------------------------------- using powers
  stopAll() {
    this.on = {}; this.ward = 0;
    const f = this.game.onFoot; if (f) f.flying = false;
    if (this.bubble) this.bubble.visible = false;
  }
  use(i) {
    const f = this.game.onFoot, id = this.s.slots[i];
    if (!this.active || !id || i >= this.slotCount() || this.game.state !== 'race') return;
    if (!f.active || f.busy || f.knock > 0 || f.swimming || f.sitting) { this.game.hud.hint('Get out on foot to use powers', 1.4); return; }
    const p = power(id), rank = this.s.ranks[id];
    if (p.kind === 'toggle') {
      this.on[id] = !this.on[id];
      if (this.on[id] && this.en < 8) { this.on[id] = false; this.game.hud.hint('Not enough energy', 1.2); }
      if (id === 'flight') { f.flying = this.on[id]; if (this.on[id]) { f.vy = 4; f.air = true; } }
      return;
    }
    if (f.flying && !p.air) { this.game.hud.hint(`${p.name} only works on the ground`, 1.4); return; }
    if (id !== 'bubble' && this.safe(f.x, f.z)) { this.game.hud.hint('No fighting here: campuses and bases are safe', 1.6); return; }
    if (this.cool[id] > 0) return;
    if (this.en < p.cost) { this.game.hud.hint('Not enough energy', 1.2); return; }
    this.en -= p.cost; this.cool[id] = p.cool;
    const dmg = (p.dmg || 0) * (1 + 0.18 * (rank - 1)) * this.power();
    if (id === 'bubble') { this.ward = 3 + rank * 0.6; this.game.audio.tone?.(520, 0.3, 0.05, 'sine'); return; }
    const from = new THREE.Vector3(f.x, f.y + 1.6, f.z), target = this._aim(from, p.range);
    if (target) f.heading = Math.atan2(target.x - f.x, target.z - f.z);
    const dir = target ? new THREE.Vector3(target.x, target.y + 1.2, target.z).sub(from).normalize() : new THREE.Vector3(Math.sin(f.heading), 0, Math.cos(f.heading));
    if (id === 'beam') {
      const end = target ? new THREE.Vector3(target.x, target.y + 1.2, target.z) : from.clone().addScaledVector(dir, p.range);
      this._beam(from, end, '#ff3b30');
      if (target) this.hurt(target, dmg);
      this.game.audio.tone?.(1400, 0.15, 0.06, 'sawtooth');
    } else if (id === 'bolt') {
      this._shot(from, dir, dmg, true, SIDES[this.s.side].color);
      this.game.audio.tone?.(300, 0.18, 0.08, 'square');
    } else if (id === 'slam') {
      f.punchT = 0.42;
      this._ring(f.x, f.y + 0.2, f.z, p.range, SIDES[this.s.side].color);
      for (const r of [...this.rivals]) if (r.hp > 0 && Math.hypot(r.x - f.x, r.z - f.z) < p.range && Math.abs(r.y - f.y) < 2.5) { this.hurt(r, dmg); this._knock(r, f.x, f.z, 3); }
      this.game.audio.impact?.(0.6); this.game.cam.bump?.(0.4);
    } else if (id === 'grip') {
      if (!target) { this.en += p.cost; this.cool[id] = 0.3; this.game.hud.hint('No rival in reach', 1); return; }
      target.held = 1.6 + rank * 0.15; target.heldDmg = dmg;
    }
  }
  // the rival you most likely mean: close, and in front of the camera
  _aim(from, range) {
    const f = this.game.onFoot, fx = Math.sin(f.camYaw), fz = Math.cos(f.camYaw);
    let best = null, bs = 1e9;
    for (const r of this.rivals) {
      if (r.hp <= 0) continue;
      const dx = r.x - f.x, dz = r.z - f.z, d = Math.hypot(dx, dz, r.y - f.y);
      if (d > range || !this._clear(from, new THREE.Vector3(r.x, r.y + 1.2, r.z))) continue;
      const score = d * (2 - (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1));
      if (score < bs) { bs = score; best = r; }
    }
    return best;
  }
  punch(fx, fz, run) {
    const f = this.game.onFoot;
    if (!this.active || this.safe(f.x, f.z)) return false;
    for (const r of this.rivals) {
      const dx = r.x - f.x, dz = r.z - f.z, d = Math.hypot(dx, dz);
      if (r.hp > 0 && d < (run ? 2.4 : 1.9) && Math.abs(r.y - f.y) < 1.8 && (dx * fx + dz * fz) / (d || 1) > 0.3) { this.hurt(r, (run ? 16 : 10) * this.power()); this._knock(r, f.x, f.z, run ? 1.6 : 0.6); this.game.audio.impact?.(0.25); return true; }
    }
    return false;
  }

  // ---------------------------------------------------------------- damage
  hurt(r, dmg) {
    if (r.hp <= 0) return;
    r.hp -= dmg; r.bar.visible = true; this._bar(r);
    if (r.hp > 0) return;
    r.gone = 1.6; r.held = 0; r.bar.visible = false;
    this.s.wins++;
    const xp = 40 + 12 * r.level;
    this.game.hud.hint(`${r.name} is down · +${xp} XP`, 1.8);
    this.gain(xp);
  }
  _knock(r, x, z, d) {
    const dx = r.x - x, dz = r.z - z, l = Math.hypot(dx, dz) || 1, nx = r.x + dx / l * d, nz = r.z + dz / l * d;
    if (!this.solid(nx, r.y + 1, nz)) { r.x = nx; r.z = nz; }
  }
  damage(dmg) {
    if (this.ward > 0 || this.hp <= 0) return;
    if (this.on.iron) dmg *= 0.45 - 0.05 * (this.s.ranks.iron || 1);
    this.hp -= dmg; this.sinceHit = 0; this.ui.flash();
    if (this.hp <= 0) this._down();
  }
  _down() {
    const f = this.game.onFoot, base = this._bases()?.[this.s.side];
    this.stopAll(); this.clearRivals();
    this.hp = this.maxHp(); this.en = this.maxEn(); this.spawnT = 8;
    this.s.xp = Math.floor(this.s.xp * 0.7); this.save();
    if (base) { f.x = f._px = base.x; f.z = f._pz = base.z; f.y = base.y + 0.1; f.vx = f.vy = f.vz = 0; f.air = false; }
    this.game.cam.snap = true;
    this.game.hud.hint('You were knocked out · back at your base', 3);
  }

  // ---------------------------------------------------------------- rivals
  _spawn() {
    const g = this.game, f = g.onFoot, side = SIDES[this.s.side];
    let q = null;
    for (let k = 0; k < 6 && !q; k++) {
      const a = Math.random() * Math.PI * 2, d = 22 + Math.random() * 20, c = g.world.nearestRoadPose(f.x + Math.sin(a) * d, f.z + Math.cos(a) * d, 0, 60);
      if (c && Math.hypot(c.x - f.x, c.z - f.z) > 14 && Math.hypot(c.x - f.x, c.z - f.z) < 60 && !this.safe(c.x, c.z) && !this.onCampus(c.x, c.z, 20)) q = c;
    }
    if (!q) return;
    let slot = this.pool.find((p) => !p.used);
    if (!slot) {
      const char = new Character({ real: true, jacket: '#222222', pants: '#111111', shoes: '#0d0d0d' });
      const bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(document.createElement('canvas')), depthWrite: false, toneMapped: false, fog: false }));
      bar.material.map.image.width = 256; bar.material.map.image.height = 56; bar.material.map.colorSpace = THREE.SRGBColorSpace;
      bar.scale.set(1.5, 0.33, 1); bar.position.y = 2.15; char.root.add(bar);
      this.pool.push(slot = { char, bar, gear: this.gear(char), used: false });
    }
    slot.used = true;
    const level = Math.max(1, this.s.level + Math.floor(Math.random() * 3) - 1), suits = SIDES[this.s.side === 'hero' ? 'villain' : 'hero'];
    slot.char.outfit(...suits.suits[Math.floor(Math.random() * suits.suits.length)]);
    slot.gear.set({ mask: true, cape: Math.random() < 0.5, color: suits.cape });
    g.scene.add(slot.char.root);
    const y = g.world.groundAt(q.x, q.z, {}, q.y + 1), used = new Set(this.rivals.map((r) => r.name));
    const names = side.rivals.filter((n) => !used.has(n)), flyer = level >= 3 && Math.random() < 0.4;
    const r = { slot, bar: slot.bar, char: slot.char, name: names[Math.floor(Math.random() * names.length)] || side.rivals[0], level, max: 60 + 18 * level, x: q.x, y, z: q.z, h: 0, sp: 0, flyer, shooter: flyer || Math.random() < 0.35, cd: 1.5, held: 0, gone: 0 };
    r.hp = r.max; this.rivals.push(r); this._bar(r); r.bar.visible = true;
  }
  _bar(r) {
    const cv = r.bar.material.map.image, c = cv.getContext('2d');
    c.clearRect(0, 0, 256, 56);
    c.fillStyle = 'rgba(10,12,16,.75)'; c.fillRect(0, 0, 256, 56);
    c.font = '600 28px system-ui, sans-serif'; c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(`${r.name} · Lv ${r.level}`, 128, 29);
    c.fillStyle = '#444'; c.fillRect(12, 38, 232, 10);
    c.fillStyle = '#ff4d4d'; c.fillRect(12, 38, 232 * Math.max(0, r.hp / r.max), 10);
    r.bar.material.map.needsUpdate = true;
  }
  _remove(r) {
    this.game.scene.remove(r.char.root); r.slot.used = false;
    r.char.root.rotation.x = 0; r.char.root.scale.setScalar(1);
    this.rivals.splice(this.rivals.indexOf(r), 1);
  }
  clearRivals() { while (this.rivals.length) this._remove(this.rivals[0]); for (const s of this.shots) this.game.scene.remove(s.mesh); this.shots = []; }

  _rival(r, dt, f, peace) {
    const g = this.game, root = r.char.root;
    const dx = f.x - r.x, dz = f.z - r.z, flat = Math.hypot(dx, dz), dist = Math.hypot(flat, f.y - r.y);
    if (flat > 110) { this._remove(r); return; }
    r.sp = 0;
    if (r.gone > 0) { // beaten: falls, then leaves
      r.gone -= dt; r.char.tumble = Math.min(1, r.char.tumble + dt * 4);
      r.y = Math.max(g.world.groundAt(r.x, r.z, {}, r.y), r.y - 14 * dt);
      if (r.gone <= 0) { r.char.tumble = 0; this._remove(r); return; }
    } else if (r.held > 0) { // in your grip
      r.held -= dt;
      r.y += (Math.max(f.y, g.world.groundAt(r.x, r.z, {}, r.y)) + 3 - r.y) * Math.min(1, dt * 4);
      r.h += dt * 6;
      if (r.held <= 0) { this._knock(r, f.x, f.z, 8); this.hurt(r, r.heldDmg); g.audio.impact?.(0.5); }
    } else {
      r.h = turn(r.h, Math.atan2(dx, dz), dt * 8);
      const want = r.shooter ? 11 : 1.3, speed = r.flyer ? 6.5 : 4.2;
      if (!peace && (flat > want || (!r.shooter && flat > 1.3))) {
        const step = Math.min(flat - want, speed * dt);
        let moved = false;
        for (const turnBy of [0, 0.9, -0.9, 1.7, -1.7]) {
          const a = Math.atan2(dx, dz) + turnBy, nx = r.x + Math.sin(a) * step, nz = r.z + Math.cos(a) * step;
          if (this.solid(nx, r.y + 1, nz) || this.onCampus(nx, nz, 4)) continue;
          r.x = nx; r.z = nz; moved = true; break;
        }
        if (moved) r.sp = speed;
      }
      const ground = g.world.groundAt(r.x, r.z, {}, r.y);
      const ty = r.flyer ? Math.max(ground + 1.5, f.y + (f.y > ground + 2 ? 0 : 2.5)) : ground;
      r.y += Math.max(-9 * dt, Math.min(6 * dt, ty - r.y));
      r.cd -= dt;
      if (!peace && r.cd <= 0) {
        const from = new THREE.Vector3(r.x, r.y + 1.5, r.z), to = new THREE.Vector3(f.x, f.y + 1.1, f.z);
        if (r.shooter && dist < 26 && this._clear(from, to)) { this._shot(from, to.sub(from).normalize(), 6 + 2.2 * r.level, false, '#ff5a36'); r.cd = 2.6; }
        else if (!r.shooter && dist < 1.9) { r.swing = 0.42; this.damage(6 + 2 * r.level); g.audio.impact?.(0.15); r.cd = 1.3; }
      }
    }
    root.position.set(r.x, r.y, r.z); root.rotation.y = r.h;
    if (r.swing > 0) r.swing -= dt;
    r.char.punch = r.swing > 0 ? 1 - r.swing / 0.42 : 0;
    r.char.animate(dt, r.sp, false, this.t + r.level);
    if (r.flyer && r.gone <= 0 && r.y > g.world.groundAt(r.x, r.z, {}, r.y) + 0.5) this._flyPose(r.char, r.sp);
    r.slot.gear.wave(this.t, r.sp);
  }

  // ---------------------------------------------------------------- effects
  _mesh(geo, color, opacity = 1) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending }));
    this.game.scene.add(m);
    return m;
  }
  _beam(a, b, color) {
    const m = this._mesh(this.geo.rod, color), d = b.clone().sub(a), l = d.length();
    m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.normalize()); m.scale.set(0.07, l, 0.07);
    this.fx.push({ m, t: 0.18, life: 0.18 });
  }
  _ring(x, y, z, size, color) {
    const m = this._mesh(this.geo.ring, color); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z);
    this.fx.push({ m, t: 0.4, life: 0.4, grow: size });
  }
  _shot(from, dir, dmg, mine, color) {
    const mesh = this._mesh(this.geo.ball, color); mesh.scale.setScalar(0.22); mesh.position.copy(from).addScaledVector(dir, 0.6);
    this.shots.push({ mesh, vel: dir.clone().multiplyScalar(mine ? 30 : 17), dmg, mine, t: 2 });
  }
  _effects(dt, f) {
    for (const e of [...this.fx]) {
      e.t -= dt; e.m.material.opacity = Math.max(0, e.t / e.life);
      if (e.grow) e.m.scale.setScalar(0.5 + e.grow * (1 - e.t / e.life));
      if (e.t <= 0) { this.game.scene.remove(e.m); e.m.material.dispose(); this.fx.splice(this.fx.indexOf(e), 1); }
    }
    for (const s of [...this.shots]) {
      s.t -= dt;
      let hit = false;
      for (let k = 0; k < 3 && !hit; k++) {
        const p = s.mesh.position.addScaledVector(s.vel, dt / 3);
        if (s.mine) { const r = this.rivals.find((q) => q.hp > 0 && Math.hypot(q.x - p.x, q.z - p.z) < 0.8 && p.y > q.y - 0.2 && p.y < q.y + 2.2); if (r) { this.hurt(r, s.dmg); hit = true; } }
        else if (f.active && Math.hypot(f.x - p.x, f.z - p.z) < 0.7 && p.y > f.y - 0.2 && p.y < f.y + 2.1) { this.damage(s.dmg); hit = true; }
        if (this.solid(p.x, p.y, p.z)) hit = true;
      }
      if (hit || s.t <= 0) { this.game.scene.remove(s.mesh); s.mesh.material.dispose(); this.shots.splice(this.shots.indexOf(s), 1); }
    }
  }

  // ---------------------------------------------------------------- looks
  // a mask over the eyes and a cape, hung on a character's bones
  gear(char) {
    const mask = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.091, 0.042, 20, 1, true, -1.25, 2.5), new THREE.MeshStandardMaterial({ color: '#101014', roughness: 0.6, side: THREE.DoubleSide }));
    mask.position.set(0, 0.112, 0.014); mask.scale.z = 1.12;
    const eyes = new THREE.MeshBasicMaterial({ color: '#f4f4f4', toneMapped: false });
    for (const x of [-0.032, 0.032]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 0.011), eyes); e.position.set(x, 0.001, 0.0935); e.rotation.y = x * 8; mask.add(e); }
    const geo = new THREE.PlaneGeometry(0.38, 0.86, 3, 8); geo.translate(0, -0.43, 0);
    const base = geo.attributes.position.array.slice();
    const cape = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#c8202f', roughness: 0.75, side: THREE.DoubleSide }));
    cape.position.set(0, 0.34, -0.15); cape.rotation.x = 0.1; cape.castShadow = true;
    mask.visible = cape.visible = false;
    char.head.add(mask); char.chest.add(cape);
    return {
      mask, cape,
      set({ mask: m, cape: c, color }) { mask.visible = m; cape.visible = c; if (color) cape.material.color.set(color); },
      wave(t, speed) {
        if (!cape.visible) return;
        const a = geo.attributes.position, lift = Math.min(1.25, speed * 0.11);
        for (let i = 0; i < a.count; i++) {
          const x = base[i * 3], k = -base[i * 3 + 1];
          a.array[i * 3] = x * (1 + k * 0.5);
          a.array[i * 3 + 1] = -k * Math.cos(lift * k);
          a.array[i * 3 + 2] = -k * Math.sin(lift * k) - k * 0.06 + Math.sin(t * 9 - k * 7 + x * 6) * 0.035 * k * (0.4 + lift);
        }
        a.needsUpdate = true; geo.computeVertexNormals();
      },
    };
  }
  costume() {
    const f = this.game.onFoot;
    if (!f?.char?.head) return;
    this.mine ||= this.gear(f.char);
    if (!this.active) { this.mine.set({ mask: false, cape: false }); this.game.schools?._applyOutfit(); if (!this.game.save.data.uniformOn) f.char.outfit?.(null, null); return; }
    const side = SIDES[this.s.side];
    f.char.outfit(...side.suits[this.s.suit % side.suits.length]);
    this.mine.set({ mask: this.s.mask, cape: this.s.cape, color: side.cape });
  }
  _flyPose(ch, speed) {
    const lean = Math.min(1, speed / 9);
    ch.root.rotation.order = 'YXZ'; ch.root.rotation.x = lean * 1.15;
    ch.legL.up.rotation.set(0.05 + 0.1 * (1 - lean), 0, 0.04); ch.legR.up.rotation.set(-0.15 * (1 - lean), 0, -0.04);
    ch.legL.lo.rotation.set(0.15, 0, 0); ch.legR.lo.rotation.set(0.5 * (1 - lean) + 0.05, 0, 0);
    ch.legL.end.rotation.set(0.6, 0, 0); ch.legR.end.rotation.set(0.6, 0, 0);
    ch.armR.up.rotation.set(-2.9 * lean, 0, -0.25 * (1 - lean) - 0.05); ch.armR.lo.rotation.set(0, 0, 0);
    ch.armL.up.rotation.set(0.15 * lean, 0, 0.25); ch.armL.lo.rotation.set(-0.2, 0, 0);
    ch.neck.rotation.x = -0.6 * lean;
  }
  // called by the walking code after it has animated you
  pose(f, dt, speed) {
    const ch = f.char;
    if (f.flying && f.air) this._flyPose(ch, speed);
    else if (ch.root.rotation.x) ch.root.rotation.x = 0;
    this.mine?.wave(this.t, f.flying ? speed : speed * 0.8);
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    const g = this.game, f = g.onFoot;
    this.t += dt;
    if (!this.dressed && f.char?.ready) { this.dressed = true; if (this.active) this.costume(); }
    this._bases();
    if (!this.active) { this.ui.update(); return; }
    if (!f.active) { // in the car: powers off, rivals gone
      if (this.on.flight || this.on.speed || this.on.iron || this.ward > 0) this.stopAll();
      if (this.rivals.length || this.shots.length) this.clearRivals();
    }
    for (const id in this.cool) this.cool[id] -= dt;
    let drain = 0;
    for (const p of POWERS) if (this.on[p.id]) drain += p.drain * (1 - 0.1 * ((this.s.ranks[p.id] || 1) - 1));
    this.en = Math.max(0, Math.min(this.maxEn(), this.en + dt * (drain ? -drain : 7 + 0.4 * this.s.passives.energy)));
    if (this.en <= 0 && drain) { this.stopAll(); g.hud.hint('Out of energy', 1.4); }
    if (f.flying && (f.swimming || f.knock > 0)) { this.on.flight = false; f.flying = false; }
    f.speedMul = this.on.speed ? 1.9 + 0.2 * this.s.ranks.speed : 1;
    f.flySpeed = 11 + 3 * (this.s.ranks.flight || 1);
    this.sinceHit = (this.sinceHit ?? 9) + dt;
    if (this.sinceHit > 4) this.hp = Math.min(this.maxHp(), this.hp + dt * (2 + 0.6 * this.s.passives.healing));
    else this.hp = Math.min(this.maxHp(), this.hp + dt * 0.6 * this.s.passives.healing);
    if (this.ward > 0) {
      this.ward -= dt;
      this.bubble ||= this._mesh(this.geo.ball, '#66ccff', 0.22);
      this.bubble.visible = this.ward > 0; this.bubble.position.set(f.x, f.y + 0.95, f.z); this.bubble.scale.setScalar(1.25 + Math.sin(this.t * 8) * 0.03);
    } else if (this.bubble) this.bubble.visible = false;
    // rivals
    if (f.active) {
      const peace = this.ui.open || this.safe(f.x, f.z);
      if (this.onCampus(f.x, f.z, 4)) { if (this.rivals.length) this.clearRivals(); }
      else if (!peace && (this.spawnT -= dt) <= 0) {
        this.spawnT = 5;
        if (this.rivals.filter((r) => r.hp > 0).length < Math.min(MAX_RIVALS, 1 + Math.floor(this.s.level / 2))) this._spawn();
      }
      for (const r of [...this.rivals]) if (this.rivals.includes(r)) this._rival(r, dt, f, peace);
    }
    this._effects(dt, f);
    this.ui.update();
  }
}

// Hero mode: pick hero or villain, fight computer-controlled rivals from the
// other side, level up and spend skill points on powers. The school campuses
// and the two team bases are safe: no fighting there.
import * as THREE from 'three';
import { Character } from '../onfoot/character.js';
import { inPoly, allSchools } from '../world/schoolsData.js';
import { HeroUI } from '../ui/heroUI.js';
import { Effects } from './fx.js';
import { Move, applyPose, applyClip } from './anims.js';
import { POWERS, power, SIDES, START_POINTS, POINTS_PER_LEVEL, MAX_RANK, MAX_PASSIVE, FOURTH_SLOT_LEVEL, xpFor, FX_LEVEL, moveLevel, powerStats, blurMul, flyMax, PASSIVES } from './powers.js';
import { RUN } from '../onfoot/onFoot.js';

const MAX_RIVALS = 3, BASE_R = 14;
const fresh = () => ({ side: null, level: 1, xp: 0, points: START_POINTS, ranks: {}, slots: [null, null, null, null], passives: { strength: 0, vitality: 0, healing: 0, energy: 0 }, moved: { speed: 0, flight: 0 }, wins: 0 });
const turn = (from, to, k) => { let a = to - from; while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return from + a * Math.min(1, k); };
const V = new THREE.Vector3();
// a point fixed to a bone, in the world
const onBone = (bone, x, y, z) => { bone.updateWorldMatrix(true, false); return bone.localToWorld(new THREE.Vector3(x, y, z)); };
const hand = (ch, side) => onBone(side === 'L' ? ch.armL.end : ch.armR.end, 0, -0.07, 0.02);
const foot = (ch, side) => onBone(side === 'L' ? ch.legL.end : ch.legR.end, 0, -0.05, 0.04);
const chestAt = (o) => new THREE.Vector3(o.x, o.y + 1.2, o.z);

export class HeroSystem {
  constructor(game) {
    this.game = game;
    const d = game.save.data;
    this.s = d.hero = { ...fresh(), ...(d.hero || {}) };
    this.rivals = []; this.pool = []; this.shots = []; this.on = {}; this.cool = {}; this.move = null; this.combo = 0; this.lean = 0; this.bank = 0;
    this.fx = null; // made when hero mode is first used
    this.hp = this.maxHp(); this.en = this.maxEn(); this.spawnT = 3; this.t = 0; this.ward = 0; this.bases = null;
    this.geo = { ring: new THREE.RingGeometry(0.82, 1, 48), pillar: new THREE.CylinderGeometry(1, 1, 1, 32, 1, true) };
    this.ui = new HeroUI(game.uiRoot, this);
  }

  // ---------------------------------------------------------------- progress
  get active() { return !!this.s.side; }
  moveLevel(id) { return moveLevel(this.s.moved[id]); }
  fancy(id) { return this.active && this.moveLevel(id) >= FX_LEVEL; }
  // distance covered with a movement power goes towards its level
  _trainMove(dt, f) {
    const flying = f.flying && f.air, id = flying ? 'flight' : this.on.speed ? 'speed' : null;
    const v = Math.hypot(f.vx, flying ? f.vy : 0, f.vz);
    if (!id || v < 3) return;
    const was = this.moveLevel(id), before = this.snapshot();
    this.s.moved[id] += v * dt;
    const now = this.moveLevel(id), name = id === 'speed' ? 'Speed' : 'Flight';
    if (now === was) return;
    this.ui.note(`${name} level ${now}`, [...this.gains(before, [id]), ...(now === FX_LEVEL ? ['Movement effects unlocked'] : [])]);
    if (now === FX_LEVEL) this.game.audio.tone?.(880, 0.4, 0.08, 'sine');
    if (now % 10 === 0) this.save();
  }
  stats(id) { return powerStats(id, { rank: this.s.ranks[id] || 1, level: id === 'speed' || id === 'flight' ? this.moveLevel(id) : this.s.level, strength: this.power(), run: RUN }); }
  snapshot() { return Object.fromEntries(POWERS.filter((p) => this.s.ranks[p.id]).map((p) => [p.id, this.stats(p.id)])); }
  // one line for each power whose numbers changed since `before`, with what was added
  gains(before, ids) {
    const after = this.snapshot(), lines = [];
    for (const id of ids || Object.keys(after)) {
      const was = before[id];
      const parts = (after[id] || []).map(([name, v, unit], i) => {
        if (!was) return `${v}${unit} ${name}`;
        const add = Math.round((v - was[i][1]) * 10) / 10;
        return add ? `${add > 0 ? '+' : ''}${add}${unit} ${name} (now ${v}${unit})` : null;
      }).filter(Boolean);
      if (parts.length) lines.push(`${power(id).name}: ${parts.join(' · ')}`);
    }
    return lines;
  }
  get color() { return SIDES[this.s.side].color; }
  get fxs() { return (this.fx ||= new Effects(this.game)); }
  maxHp() { return 100 + 12 * this.s.passives.vitality + 8 * (this.s.level - 1); }
  maxEn() { return 100 + 8 * this.s.passives.energy; }
  power() { return 1 + 0.06 * this.s.passives.strength + 0.04 * (this.s.level - 1); }
  slotCount() { return this.s.level >= FOURTH_SLOT_LEVEL ? 4 : 3; }
  save() { this.game.save.save(); }

  choose(side) {
    this.s.side = side;
    this.clearRivals(); this.hp = this.maxHp(); this.en = this.maxEn(); this.spawnT = 4;
    if (!side) this.stopAll();
    this.save();
    this.game.hud.hint(side ? `You are a ${SIDES[side].name.toLowerCase()} now · get out of the car to use your powers` : 'Hero mode off', 3);
  }
  unlock(id) {
    const r = this.s.ranks[id] || 0;
    if (this.s.points < 1 || r >= MAX_RANK) return;
    const before = this.snapshot();
    this.s.points--; this.s.ranks[id] = r + 1;
    this.ui.note(`${power(id).name} ${r ? `rank ${r + 1}` : 'unlocked'}`, this.gains(before, [id]));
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
    const before = this.snapshot(), hp = this.maxHp(), en = this.maxEn();
    this.s.points--; this.s.passives[id]++; this.save();
    const lines = this.gains(before);
    if (this.maxHp() > hp) lines.push(`Health: +${this.maxHp() - hp} (now ${this.maxHp()})`);
    if (this.maxEn() > en) lines.push(`Energy: +${this.maxEn() - en} (now ${this.maxEn()})`);
    if (id === 'healing') lines.push('Healing: +0.6 health a second');
    this.ui.note(`${PASSIVES.find((p) => p.id === id).name} ${this.s.passives[id]}`, lines);
  }
  gain(xp) {
    this.s.xp += xp;
    while (this.s.xp >= xpFor(this.s.level)) {
      const before = this.snapshot(), hp = this.maxHp();
      this.s.xp -= xpFor(this.s.level); this.s.level++; this.s.points += POINTS_PER_LEVEL; this.hp = this.maxHp(); this.en = this.maxEn();
      this.game.audio.reward?.();
      const f = this.game.onFoot;
      if (f.active) {
        const at = new THREE.Vector3(f.x, f.y + 0.1, f.z), e = this.fxs;
        this._play('levelup', () => {
          for (let k = 0; k < 4; k++) e.ring(at.clone().setY(at.y + k * 0.5), '#ffd54f', 3.5 - k * 0.5, 0.6 + k * 0.1);
          e.glow.burst(90, chestAt(f), 7, { color: '#ffd54f', bright: 2.6, size: 0.3, life: 1.1, drag: 2, g: -2 });
          e.beam(() => at.clone(), () => at.clone().setY(at.y + 14), '#ffd54f', 0.9);
          e.flash('#ffd54f', 0.45); e.quake(0.2);
          e.efk.play('power', () => (f.active ? { x: f.x, y: f.y, z: f.z } : null)); e.efk.play('light', chestAt(f));
        });
      }
      this.ui.note(`Level ${this.s.level}!`, [`+${POINTS_PER_LEVEL} skill points${this.s.level === FOURTH_SLOT_LEVEL ? ' · a 4th power slot' : ''}`, `Health: +${this.maxHp() - hp} (now ${this.maxHp()})`, ...this.gains(before)], 6);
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
    this.on = {}; this.ward = 0; this.move = null;
    const f = this.game.onFoot; if (f) { f.flying = false; f.castT = 0; }
    if (this.bubble) this.bubble.visible = false;
    this._trails(false); this.fx?.speedLines(0);
  }
  _play(name, onHit, dur) {
    this.move = new Move(name, onHit, dur);
    const f = this.game.onFoot;
    if (!name.startsWith('hurt') && name !== 'landing') f.castT = this.move.dur * 0.8;
  }
  use(i) {
    const f = this.game.onFoot, id = this.s.slots[i];
    if (!this.active || !id || i >= this.slotCount() || this.game.state !== 'race') return;
    if (!f.active || f.busy || f.knock > 0 || f.swimming || f.sitting) { this.game.hud.hint('Get out on foot to use powers', 1.4); return; }
    const p = power(id), rank = this.s.ranks[id], e = this.fxs, col = this.color;
    if (p.kind === 'toggle') {
      this.on[id] = !this.on[id];
      if (this.on[id] && this.en < 8) { this.on[id] = false; this.game.hud.hint('Not enough energy', 1.2); }
      if (id === 'flight') {
        if (this.on[id]) {
          const launch = () => {
            if (!this.on.flight) return;
            f.flying = true; f.vy = 9; f.air = true; f.y += 0.15;
            f.camPitch = Math.min(f.camPitch, 0.08); // start out flying level
            this.game.audio.whoosh?.(0.3);
            if (!this.fancy('flight')) return;
            const at = new THREE.Vector3(f.x, f.y, f.z);
            e.smoke(at, 34, 6); e.ring(at.clone().setY(at.y + 0.1), '#dff2ff', 5, 0.5, null, 1); e.ring(at, col, 3, 0.35);
            e.rubble(at, 10, 4, 0.07); e.quake(0.22, 6); e.efk.play('boom', at);
          };
          if (f.air) { f.flying = true; } else this._play('takeoff', launch);
        } else f.flying = false;
      }
      if (id === 'speed' && this.on[id] && this.fancy('speed')) { e.ring(chestAt(f), col, 2.2, 0.3, new THREE.Vector3(Math.sin(f.heading), 0, Math.cos(f.heading))); e.glow.burst(40, chestAt(f), 4, { color: col, bright: 2.5, size: 0.25, life: 0.5 }); e.quake(0.08, 7); }
      if (id === 'iron') {
        if (this.on[id]) this._play('iron', () => { e.ring(new THREE.Vector3(f.x, f.y + 0.1, f.z), '#cfd8e3', 2.4, 0.4); e.sparks.burst(50, chestAt(f), 5, { color: '#e8f0ff', bright: 2.5, size: 0.25, life: 0.6 }); e.quake(0.15); e.flash('#dfe8f5', 0.25); this.game.audio.impact?.(0.3); });
        this._metal(this.on[id]);
      }
      return;
    }
    if (f.flying && !p.air) { this.game.hud.hint(`${p.name} only works on the ground`, 1.4); return; }
    if (id !== 'bubble' && this.safe(f.x, f.z)) { this.game.hud.hint('No fighting here: campuses and bases are safe', 1.6); return; }
    if (this.cool[id] > 0 || (this.move && !this.move.name.startsWith('hurt') && !this.move.done && this.move.t < this.move.dur * 0.6)) return;
    if (this.en < p.cost) { this.game.hud.hint('Not enough energy', 1.2); return; }
    const from = new THREE.Vector3(f.x, f.y + 1.6, f.z), target = this._aim(from, p.range);
    if (id === 'grip' && !target) { this.game.hud.hint('No rival in reach', 1); return; }
    this.en -= p.cost; this.cool[id] = p.cool;
    const dmg = (p.dmg || 0) * (1 + 0.18 * (rank - 1)) * this.power();
    if (target) f.heading = Math.atan2(target.x - f.x, target.z - f.z);
    const ahead = () => new THREE.Vector3(Math.sin(f.heading), 0, Math.cos(f.heading));
    const alive = () => (target && target.hp > 0 && this.rivals.includes(target) ? target : null);
    const eye = (x) => () => onBone(f.char.head, x, 0.112, 0.11);
    if (id === 'bubble') {
      this._play('ward', () => {
        this.ward = 3 + rank * 0.6;
        e.ring(new THREE.Vector3(f.x, f.y + 0.1, f.z), '#4fc3ff', 3.2, 0.5); e.dome(new THREE.Vector3(f.x, f.y, f.z), '#4fc3ff', 2.6, 0.5);
        e.efk.play('light', chestAt(f));
        e.sparks.burst(60, chestAt(f), 6, { color: '#8fe0ff', bright: 3, size: 0.26, life: 0.6, drag: 3 }); e.light(chestAt(f), '#4fc3ff', 45, 0.5);
        this.game.audio.tone?.(520, 0.3, 0.05, 'sine');
      });
    } else if (id === 'beam') {
      const fwd = ahead();
      const end = () => { const r = alive(); return r ? chestAt(r).setY(r.y + 1.35) : from.clone().addScaledVector(fwd, p.range * 0.6).setY(f.y + (f.flying ? 1.2 : 0.3)); };
      // the eyes charge, then fire
      for (const x of [-0.033, 0.033]) e.glow.emit({ x: eye(x)().x, y: eye(x)().y, z: eye(x)().z, size: 0.05, end: 0.3, life: 0.24, color: '#ff5a3c', bright: 3 });
      this._play('beam', () => {
        for (const x of [-0.033, 0.033]) e.beam(eye(x), end, '#ff2d1a', 0.45);
        e.quake(0.14, 2); e.flash('#ff3a22', 0.22);
        const r = alive(), at = end();
        e.efk.play('fire', { x: at.x, y: r ? r.y : this.game.world.groundAt(at.x, at.z, {}, at.y), z: at.z });
        if (r) { this.hurt(r, dmg); e.impact(at, '#ff5a2a', 1.2); } else e.scorch(at.clone().setY(this.game.world.groundAt(at.x, at.z, {}, at.y)), 1.1);
        this.game.audio.tone?.(1400, 0.4, 0.06, 'sawtooth');
      });
    } else if (id === 'bolt') {
      // energy gathers in the throwing hand
      this.charge = { t: 0.26, at: () => hand(f.char, 'R'), color: col };
      this._play('bolt', () => {
        const a = hand(f.char, 'R').lerp(hand(f.char, 'L'), 0.5), r = alive();
        const dir = r ? chestAt(r).sub(a).normalize() : ahead();
        this._shot(a.addScaledVector(dir, 0.2), dir, dmg, true, col);
        e.star(a, col, 2.4, 0.16); e.ring(a, col, 1.3, 0.25, dir.clone()); e.quake(0.12, 3); e.light(a, col, 35, 0.2);
        this.game.audio.tone?.(300, 0.18, 0.08, 'square');
      });
    } else if (id === 'slam') {
      this._play('slam', () => {
        const at = new THREE.Vector3(f.x, f.y, f.z).addScaledVector(ahead(), 0.7), low = at.clone().setY(f.y + 0.15);
        e.cracks(at, p.range * 0.8); e.rubble(at, 30, 6, 0.13); e.smoke(at, 60, 9, '#bfb5a5', 1.1, 1.3, 0.65);
        e.ring(low, '#ffffff', p.range, 0.35, null, 1.4); e.ring(low, col, p.range * 1.35, 0.55); e.dome(at, col, p.range * 0.85, 0.45);
        e.star(low, col, 5, 0.25); e.sparks.burst(70, low, 12, { color: '#ffd9a0', bright: 3, size: 0.25, life: 0.55, drag: 2, g: 14, up: 0.1 });
        for (let k = 0; k < 6; k++) { const q = k / 6 * 6.28; e.arc(low.clone(), low.clone().add(V.set(Math.cos(q) * p.range, 0.1, Math.sin(q) * p.range)), col, 0.3, 0.45, 0.09); }
        e.efk.play('boom', low, { scale: 1.2 }); e.efk.play('blow3', low, { scale: 1.8 });
        e.light(low, col, 80, 0.45); e.flash('#ffffff', 0.35); e.quake(0.6, 9); e.freeze(0.07);
        for (const r of [...this.rivals]) if (r.hp > 0 && Math.hypot(r.x - f.x, r.z - f.z) < p.range && Math.abs(r.y - f.y) < 2.5) { this.hurt(r, dmg); this._knock(r, f.x, f.z, 3.2, 5); e.impact(chestAt(r), col, 0.8); }
        this.game.audio.impact?.(0.8); this.game.cam.bump?.(0.4);
      });
    } else if (id === 'grip') {
      const hold = 1.6 + rank * 0.15;
      this._play('grip', () => {
        const r = alive();
        if (!r) return;
        r.held = hold; r.heldDmg = dmg;
        e.efk.play('dark', () => (r.held > 0 && this.rivals.includes(r) ? { x: r.x, y: r.y, z: r.z } : null));
        e.impact(chestAt(r), col, 0.7); this.game.audio.tone?.(180, hold, 0.04, 'sine');
      }, hold / 0.74);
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
    this.combo = this.t - (this.lastPunch || -9) < 0.9 ? (this.combo + 1) % 3 : 0;
    this.lastPunch = this.t;
    const name = ['jab', 'hook', 'upper'][this.combo], side = Move.side(name), heavy = this.combo === 2 || run;
    f.punchT = 0;
    this._play(name, () => {
      const e = this.fxs, col = this.color, a = hand(f.char, side);
      const hx = Math.sin(f.heading), hz = Math.cos(f.heading);
      e.ring(a, '#ffffff', heavy ? 1.1 : 0.6, 0.2, new THREE.Vector3(hx, this.combo === 2 ? 0.8 : 0, hz).normalize(), 1);
      for (const r of this.rivals) {
        const dx = r.x - f.x, dz = r.z - f.z, d = Math.hypot(dx, dz);
        if (r.hp > 0 && d < (run ? 2.4 : 1.9) && Math.abs(r.y - f.y) < 1.8 && (dx * hx + dz * hz) / (d || 1) > 0.3) {
          const at = chestAt(r).lerp(a, 0.4);
          this.hurt(r, (run ? 16 : [9, 11, 15][this.combo]) * this.power()); this._knock(r, f.x, f.z, heavy ? 1.6 : 0.4, this.combo === 2 ? 4 : 0);
          if (heavy) e.efk.play('blow3', at);
          e.impact(at, col, heavy ? 1.1 : 0.65); e.quake(heavy ? 0.28 : 0.12, heavy ? 4 : 0); e.freeze(heavy ? 0.08 : 0.04);
          this.game.audio.impact?.(heavy ? 0.45 : 0.25);
          return;
        }
      }
      this.game.audio.whoosh?.(0.08);
    });
    return true;
  }

  // ---------------------------------------------------------------- damage
  hurt(r, dmg) {
    if (r.hp <= 0) return;
    r.hp -= dmg; r.bar.visible = true; this._bar(r);
    const e = this.fxs;
    e.number(new THREE.Vector3(r.x, r.y + 1.9, r.z), String(Math.round(Math.min(dmg, 9999))), dmg >= 30 ? '#ff9a3c' : '#ffe27a');
    if (!r.held) r.move = new Move(Math.random() < 0.5 ? 'hurt' : 'hurtHead');
    if (r.hp > 0) return;
    r.move = new Move('death');
    const at = chestAt(r), col = SIDES[this.s.side === 'hero' ? 'villain' : 'hero'].color;
    e.star(at, col, 4, 0.3); e.ring(at, col, 3, 0.5); e.glow.burst(60, at, 5, { color: col, bright: 2.5, size: 0.3, life: 1, drag: 2, g: -1.5 }); e.smoke(new THREE.Vector3(r.x, r.y, r.z), 18, 3);
    e.efk.play('thunder', { x: r.x, y: r.y, z: r.z });
    r.gone = 2.4; r.held = 0; r.bar.visible = false;
    this.s.wins++;
    const xp = 40 + 12 * r.level;
    this.game.hud.hint(`${r.name} is down · +${xp} XP`, 1.8);
    this.gain(xp);
  }
  // thrown back `d` metres, and popped `up` into the air
  _knock(r, x, z, d, up = 0) {
    const dx = r.x - x, dz = r.z - z, l = Math.hypot(dx, dz) || 1;
    r.kx = dx / l * d * 6; r.kz = dz / l * d * 6; r.ky = up;
  }
  damage(dmg) {
    if (this.hp <= 0) return;
    if (this.ward > 0) { // the shield lights up where it was struck
      const u = this.bubble?.material.uniforms;
      if (u) { u.hit.value = 1; u.hitDir.value.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize(); }
      return;
    }
    if (this.on.iron) dmg *= 0.45 - 0.05 * (this.s.ranks.iron || 1);
    this.hp -= dmg; this.sinceHit = 0; this.ui.flash();
    const f = this.game.onFoot;
    this.fxs.quake(0.18);
    if (!this.move && !this.on.flight) this._play(Math.random() < 0.5 ? 'hurt' : 'hurtHead');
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
    const r = { kx: 0, kz: 0, ky: 0, vy: 0, move: null, slot, bar: slot.bar, char: slot.char, name: names[Math.floor(Math.random() * names.length)] || side.rivals[0], level, max: 60 + 18 * level, x: q.x, y, z: q.z, h: 0, sp: 0, flyer, shooter: flyer || Math.random() < 0.35, cd: 1.5, held: 0, gone: 0 };
    r.hp = r.max; this.rivals.push(r); this._bar(r); r.bar.visible = true;
    // they arrive in a burst
    const e = this.fxs, col = SIDES[this.s.side === 'hero' ? 'villain' : 'hero'].color, at = new THREE.Vector3(q.x, y, q.z);
    e.beam(() => at.clone(), () => at.clone().setY(y + 16), col, 0.55); e.ring(at.clone().setY(y + 0.1), col, 3, 0.5); e.smoke(at, 24, 4); e.light(chestAt(r), col, 50, 0.4); e.efk.play('meteo', at);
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
    if (r.trail) this.fx.drop(r.trail);
    r.char.root.rotation.x = 0; r.char.root.scale.setScalar(1);
    this.rivals.splice(this.rivals.indexOf(r), 1);
  }
  clearRivals() { while (this.rivals.length) this._remove(this.rivals[0]); for (const s of this.shots) this._endShot(s); this.shots = []; }

  _rival(r, dt, f, peace) {
    const g = this.game, root = r.char.root;
    const dx = f.x - r.x, dz = f.z - r.z, flat = Math.hypot(dx, dz), dist = Math.hypot(flat, f.y - r.y);
    if (flat > 110) { this._remove(r); return; }
    r.sp = 0;
    const e = this.fxs;
    if (r.kx || r.kz || r.ky) { // still flying from a blow
      const nx = r.x + r.kx * dt, nz = r.z + r.kz * dt;
      if (!this.solid(nx, r.y + 1, nz)) { r.x = nx; r.z = nz; } else { e.impact(chestAt(r), '#cccccc', 0.6); r.kx = r.kz = 0; }
      const k = Math.max(0, 1 - 7 * dt); r.kx *= k; r.kz *= k;
      r.y += r.ky * dt; if (r.ky) r.ky -= 16 * dt;
      const floor = g.world.groundAt(r.x, r.z, {}, r.y + 0.5);
      if (r.y <= floor && r.ky < 0) { r.y = floor; r.ky = 0; e.smoke(new THREE.Vector3(r.x, floor, r.z), 10, 2.5); }
      if (Math.abs(r.kx) + Math.abs(r.kz) < 0.3) r.kx = r.kz = 0;
      if (Math.hypot(r.kx, r.kz) > 6 && Math.random() < 0.6) e.dust.emit({ x: r.x, y: r.y + 0.1, z: r.z, size: 0.4, end: 1.3, life: 0.5, a: 0.4, color: '#b9b2a6' });
    }
    if (r.gone > 0) { // beaten: falls, then leaves
      r.gone -= dt;
      r.y = Math.max(g.world.groundAt(r.x, r.z, {}, r.y), r.y - 14 * dt);
      if (r.gone <= 0) { this._remove(r); return; }
    } else if (r.held > 0) { // in your grip
      r.held -= dt;
      r.y += (Math.max(f.y, g.world.groundAt(r.x, r.z, {}, r.y)) + 3 + Math.sin(this.t * 5) * 0.15 - r.y) * Math.min(1, dt * 4);
      r.h += dt * 2.5;
      // energy wraps the one you hold, tied back to your hand
      const mid = chestAt(r), col = this.color, a = this.t * 9;
      for (let k = 0; k < 3; k++) e.glow.emit({ x: mid.x + Math.cos(a + k * 2.1) * 0.75, y: mid.y - 0.6 + ((this.t * 1.3 + k / 3) % 1) * 1.3, z: mid.z + Math.sin(a + k * 2.1) * 0.75, size: 0.26, life: 0.35, color: col, bright: 2.8 });
      if ((r.zap = (r.zap || 0) - dt) <= 0) { r.zap = 0.09; e.arc(hand(f.char, 'R'), mid, col, 0.12, 0.4, 0.06); e.light(mid, col, 18, 0.14); }
      if (r.held <= 0) { // hurled away, into the ground
        r.held = 0; this._knock(r, f.x, f.z, 7, -9); this.hurt(r, r.heldDmg); g.audio.impact?.(0.6);
        const down = new THREE.Vector3(r.x, g.world.groundAt(r.x, r.z, {}, r.y), r.z);
        e.impact(mid, col, 1.3); e.cracks(down, 2.4); e.rubble(down, 16, 5); e.smoke(down, 30, 5); e.quake(0.35, 5); e.freeze(0.06);
      }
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
        const col = SIDES[this.s.side === 'hero' ? 'villain' : 'hero'].color;
        if (r.shooter && dist < 26 && this._clear(from, to)) {
          r.cd = 2.6; this.fxs.glow.emit({ x: from.x, y: from.y, z: from.z, size: 0.1, end: 0.7, life: 0.3, color: col, bright: 3 });
          r.move = new Move('bolt', () => { if (r.hp <= 0) return; const a = hand(r.char, 'R').lerp(hand(r.char, 'L'), 0.5), dir = chestAt(f).sub(a).normalize(); this._shot(a, dir, 6 + 2.2 * r.level, false, col); this.fxs.star(a, col, 1.6, 0.14); });
        } else if (!r.shooter && dist < 1.9) {
          r.cd = 1.3; r.combo = ((r.combo || 0) + 1) % 3;
          r.move = new Move(['jab', 'hook', 'upper'][r.combo], () => { if (r.hp > 0 && Math.hypot(f.x - r.x, f.z - r.z) < 2.2) { this.damage(6 + 2 * r.level); this.fxs.impact(chestAt(f).lerp(chestAt(r), 0.3), col, 0.7); g.audio.impact?.(0.2); } });
        }
      }
    }
    root.position.set(r.x, r.y, r.z); root.rotation.y = r.h;
    const aloft = r.flyer && r.gone <= 0 && r.y > g.world.groundAt(r.x, r.z, {}, r.y) + 0.5;
    r.char.animate(dt, aloft ? 0 : r.sp, false, this.t + r.level);
    if (aloft) this._flyPose(r.char, r.sp, 0);
    if (r.held > 0) applyPose(r.char, { body: [-0.3, 0, Math.sin(this.t * 7) * 0.2], neck: [-0.4, 0, 0], armL: [-0.3 + Math.sin(this.t * 11) * 0.3, 0, 1.4], armR: [-0.3 - Math.sin(this.t * 9) * 0.3, 0, -1.4], thighL: [-0.5 + Math.sin(this.t * 8) * 0.4, 0, 0.15], thighR: [-0.3 - Math.sin(this.t * 8) * 0.4, 0, -0.15], shinL: [0.8, 0, 0], shinR: [0.6, 0, 0] }, 1);
    if (r.move) { r.move.step(r.char, dt); if (r.move?.done && r.move.name !== 'death') r.move = null; }
    if (aloft) { r.trail ||= e.ribbon(18, 0.16, SIDES[this.s.side === 'hero' ? 'villain' : 'hero'].color, 2); r.trail.push(chestAt(r).setY(r.y + 0.3)); r.trail.draw(g.renderer.camera.position, 0.8); }
    else if (r.trail) { r.trail.cut(); r.trail.draw(g.renderer.camera.position, 0.8); }
    r.slot.gear.wave(this.t, r.sp);
  }

  // ---------------------------------------------------------------- energy shots
  _shot(from, dir, dmg, mine, color) {
    const e = this.fxs, mesh = new THREE.Group();
    const core = new THREE.Mesh(this.ball ||= new THREE.SphereGeometry(1, 16, 12), e.mat('#ffffff', 1, 2.5));
    core.scale.setScalar(0.14);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: e.glowTex, color: new THREE.Color(color).multiplyScalar(2.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    halo.scale.setScalar(1.3); mesh.add(halo, core); mesh.position.copy(from); this.game.scene.add(mesh);
    const trail = e.ribbon(16, 0.34, color, 2.4);
    this.shots.push({ mesh, core, halo, trail, color, vel: dir.clone().multiplyScalar(mine ? 27 : 16), dmg, mine, t: 2 });
  }
  _endShot(s) { this.game.scene.remove(s.mesh); s.core.material.dispose(); s.halo.material.dispose(); this.fx.drop(s.trail); }
  _shots(dt, f) {
    const e = this.fx, cam = this.game.renderer.camera.position;
    for (const s of [...this.shots]) {
      s.t -= dt;
      let hit = null;
      for (let k = 0; k < 3 && !hit; k++) {
        const p = s.mesh.position.addScaledVector(s.vel, dt / 3);
        if (s.mine) { const r = this.rivals.find((q) => q.hp > 0 && Math.hypot(q.x - p.x, q.z - p.z) < 0.8 && p.y > q.y - 0.2 && p.y < q.y + 2.2); if (r) { this.hurt(r, s.dmg); this._knock(r, p.x - s.vel.x, p.z - s.vel.z, 0.9); hit = 'body'; } }
        else if (f.active && Math.hypot(f.x - p.x, f.z - p.z) < (this.ward > 0 ? 1.2 : 0.7) && p.y > f.y - 0.2 && p.y < f.y + 2.3) { this.damage(s.dmg); hit = 'body'; }
        if (this.solid(p.x, p.y, p.z) || p.y < this.game.world.groundAt(p.x, p.z, {}, p.y)) hit = 'wall';
      }
      const p = s.mesh.position;
      s.halo.scale.setScalar(1.3 + Math.sin(this.t * 40) * 0.2);
      s.trail.push(p); s.trail.draw(cam);
      for (let k = 0; k < 2; k++) e.glow.emit({ x: p.x + (Math.random() - 0.5) * 0.25, y: p.y + (Math.random() - 0.5) * 0.25, z: p.z + (Math.random() - 0.5) * 0.25, vx: (Math.random() - 0.5), vy: (Math.random() - 0.5), vz: (Math.random() - 0.5), size: 0.2, life: 0.3, color: s.color, bright: 2.5 });
      if (Math.random() < 0.35) e.arc(p.clone(), p.clone().add(V.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.2)), s.color, 0.08, 0.15, 0.04);
      if (hit || s.t <= 0) {
        if (hit) { e.efk.play('blow6', p, { scale: s.mine ? 1.2 : 0.8 }); e.impact(p.clone(), s.color, s.mine ? 1.2 : 0.8); e.smoke(p, 8, 2, '#8a8580', 0.5, 0.7, 0.4); if (s.mine) { e.quake(0.15); e.freeze(0.04); } }
        this._endShot(s); this.shots.splice(this.shots.indexOf(s), 1);
      }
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
  // hovering upright, then stretched out as speed builds; `bank` rolls into turns
  _flyPose(ch, speed, bank, vy = 0) {
    const go = Math.hypot(speed, vy), climb = Math.atan2(vy, speed); // head first up, level, or down
    const lean = Math.max(0, Math.min(1, (go - 1) / 10)), fast = Math.max(0, Math.min(1, (go - 13) / 6)), bob = Math.sin(this.t * 2.1), h = 1 - lean;
    ch.root.rotation.order = 'YXZ'; ch.root.rotation.x = lean * (1.57 - climb) * 0.83; ch.root.rotation.z = bank;
    ch.body.position.y += bob * 0.05 * h;
    applyPose(ch, {
      body: [0.04 * h, 0, 0], chest: [-0.08 * lean, 0, 0], neck: [-0.55 * lean, 0, 0], head: [-0.25 * lean, 0, 0],
      thighL: [-0.3 * h + bob * 0.04, 0, 0.05], shinL: [0.55 * h + 0.08, 0, 0], footL: [0.65, 0, 0],
      thighR: [0.06 * h - bob * 0.03, 0, -0.05], shinR: [0.2 * h + 0.03 + Math.sin(this.t * 17) * 0.02 * lean, 0, 0], footR: [0.65, 0, 0],
      armR: [-3.0 * lean + 0.05 * h, 0, -0.34 * h - 0.04 + bob * 0.03 * h], foreR: [-0.05 - 0.2 * h, 0, 0], handR: [0, 0, 0],
      armL: [-3.0 * fast + 0.18 * lean * (1 - fast), 0, 0.34 * h + 0.14 * lean * (1 - fast) - bob * 0.03 * h], foreL: [-0.05 - 0.2 * h, 0, 0], handL: [0, 0, 0],
    }, 1);
  }
  // called by the walking code after it has animated you
  pose(f, dt, speed) {
    const ch = f.char;
    if (f.castT > 0) f.castT -= dt;
    const flying = f.flying && f.air;
    let turned = ch.root.rotation.y - (this.lastYaw ?? ch.root.rotation.y); turned = Math.atan2(Math.sin(turned), Math.cos(turned)); this.lastYaw = ch.root.rotation.y;
    this.bank += ((flying ? Math.max(-0.7, Math.min(0.7, -turned / Math.max(dt, 0.001) * 0.18)) : 0) - this.bank) * Math.min(1, dt * 5);
    if (flying) { this._flyPose(ch, speed, this.bank, f.vy); this.flownFast = Math.max(this.flownFast || 0, -f.vy, speed * 0.5); }
    else {
      if (ch.root.rotation.x || ch.root.rotation.z) ch.root.rotation.x = ch.root.rotation.z = 0;
      if (this.wasFlying && !f.air && f.active) this._land(f);
      this.lean += ((this.on.speed && speed > 3 ? 1 : 0) - this.lean) * Math.min(1, dt * 8);
      if (this.lean > 0.02) { // the library's sprint, leaning into it
        this.stride = (this.stride || 0) + dt * 2.3;
        applyClip(ch, 'sprint', this.stride, this.lean, true);
        applyPose(ch, { body: [0.3, 0, 0], neck: [-0.25, 0, 0] }, this.lean * 0.6);
      }
    }
    this.wasFlying = flying || (this.wasFlying && f.air);
    if (this.move) { this.move.step(ch, dt); if (this.move?.done) this.move = null; }
  }
  _land(f) {
    const hard = Math.min(1, (this.flownFast || 0) / 9); this.flownFast = 0;
    if (!this.fancy('flight')) { if (hard > 0.5) { this._play('landing'); f.castT = 0.55; } return; }
    const e = this.fxs, at = new THREE.Vector3(f.x, f.y, f.z);
    e.smoke(at, 14 + Math.round(30 * hard), 3 + 4 * hard); e.quake(0.08 + 0.25 * hard);
    if (hard > 0.5) { this._play('landing'); f.castT = 0.55; e.cracks(at, 1.6 + hard); e.rubble(at, 16, 4, 0.09); e.ring(at.clone().setY(at.y + 0.1), this.color, 4.5, 0.5); this.game.audio.impact?.(0.5); }
  }
  // trails from hands and feet in flight
  _trails(on, f, dt) {
    if (!this.fx) return;
    if (on && !this.trail) this.trail = [['armL', 0.11, 'h'], ['armR', 0.11, 'h'], ['legL', 0.14, 'f'], ['legR', 0.14, 'f']].map(([limb, w, k]) => ({ side: limb.slice(-1), k, r: this.fx.ribbon(22, w, this.color, 2.2) }));
    if (!this.trail) return;
    const cam = this.game.renderer.camera.position;
    let any = false;
    for (const t of this.trail) {
      if (on) t.r.push(t.k === 'h' ? hand(f.char, t.side) : foot(f.char, t.side)); else { t.r.cut(); t.r.cut(); }
      t.r.draw(cam, on ? Math.min(1, Math.hypot(f.vx, f.vy, f.vz) / 7) : 0.6);
      any ||= t.r.pts.length > 1;
    }
    if (!on && !any) { for (const t of this.trail) this.fx.drop(t.r); this.trail = null; }
  }
  _metal(on) {
    const m = this.game.onFoot.char.mesh?.material;
    if (!m) return;
    for (const x of m) { x.metalness = on ? 0.9 : 0; x.roughness = on ? 0.28 : 0.82; x.emissive.set(on ? '#2a323c' : '#000000'); }
  }
  // everything that runs on by itself: trails, afterimages, auras
  _auras(dt, f) {
    const e = this.fx, col = this.color, on = f.active;
    const flying = on && f.flying && f.air, speed = Math.hypot(f.vx, flying ? f.vy : 0, f.vz), air = flying && this.fancy('flight');
    this._trails(air, f, dt);
    if (air && speed > 12) {
      const back = new THREE.Vector3(-f.vx, -f.vy, -f.vz).normalize();
      for (let k = 0; k < 3; k++) e.glow.emit({ x: f.x + (Math.random() - 0.5) * 3, y: f.y + 1 + (Math.random() - 0.5) * 2, z: f.z + (Math.random() - 0.5) * 3, vx: back.x * 22, vy: back.y * 22, vz: back.z * 22, size: 0.14, life: 0.22, color: '#dff4ff', bright: 2 });
      if (!this.boomed) { this.boomed = true; const dir = back.clone().negate(); e.efk.play('gun', chestAt(f), { heading: Math.atan2(dir.x, dir.z) }); e.ring(chestAt(f), '#ffffff', 5, 0.55, dir, 1.6); e.ring(chestAt(f).addScaledVector(dir, -1.2), col, 3, 0.45, dir); e.quake(0.3, 10); this.game.audio.impact?.(0.4); }
    } else if (speed < 8) this.boomed = false;
    const rush = on && this.on.speed && speed > 4 && !flying && this.fancy('speed');
    if (rush) {
      if ((this.ghostT = (this.ghostT || 0) - dt) <= 0) { this.ghostT = 0.085; e.ghost(f.char, col); }
      for (let k = 0; k < 2; k++) e.sparks.emit({ x: f.x + (Math.random() - 0.5) * 0.6, y: f.y + Math.random() * 1.6, z: f.z + (Math.random() - 0.5) * 0.6, size: 0.2, life: 0.3, color: col, bright: 3 });
      if (Math.random() < 0.3) e.arc(new THREE.Vector3(f.x, f.y + Math.random() * 1.7, f.z), new THREE.Vector3(f.x - f.vx * 0.12, f.y + Math.random() * 1.2, f.z - f.vz * 0.12), col, 0.12, 0.3, 0.05);
      if (Math.random() < 0.5) e.dust.emit({ x: f.x, y: f.y + 0.05, z: f.z, vx: -f.vx * 0.15, vy: 0.5, vz: -f.vz * 0.15, size: 0.35, end: 1.4, life: 0.6, a: 0.45, color: '#b9b2a6' });
    }
    e.speedLines(rush ? 0.8 : air ? (speed - 8) / 9 : 0);
    if (on && this.on.iron && Math.random() < 0.25) e.sparks.emit({ x: f.x + (Math.random() - 0.5) * 0.6, y: f.y + Math.random() * 1.8, z: f.z + (Math.random() - 0.5) * 0.6, size: 0.3, life: 0.25, color: '#f0f6ff', bright: 2.5 });
    if (!this.on.iron && this.wasIron) this._metal(false);
    this.wasIron = this.on.iron;
    if (this.charge) {
      const c = this.charge, at = c.at();
      for (let k = 0; k < 3; k++) { const a = Math.random() * 6.28, b = Math.random() * 3.14, d = 0.6; e.glow.emit({ x: at.x + Math.cos(a) * Math.sin(b) * d, y: at.y + Math.cos(b) * d, z: at.z + Math.sin(a) * Math.sin(b) * d, vx: -Math.cos(a) * Math.sin(b) * d * 7, vy: -Math.cos(b) * d * 7, vz: -Math.sin(a) * Math.sin(b) * d * 7, size: 0.18, life: 0.14, color: c.color, bright: 3 }); }
      e.glow.emit({ x: at.x, y: at.y, z: at.z, size: 0.5, life: 0.06, color: c.color, bright: 2 });
      if ((c.t -= dt) <= 0) this.charge = null;
    }
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    const g = this.game, f = g.onFoot;
    this.t += dt;
    if (this.active) this.fxs; // start loading the effects before the first fight
    // a heavy hit holds the fight still for a few frames
    const slow = this.fx && this.fx.stop > 0 ? 0.12 : 1;
    if (this.fx) this.fx.stop = Math.max(0, this.fx.stop - dt);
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
    this._trainMove(dt, f);
    f.speedMul = this.on.speed ? blurMul(this.s.ranks.speed, this.moveLevel('speed')) : 1;
    f.flySpeed = flyMax(this.s.ranks.flight || 1, this.moveLevel('flight'));
    this.sinceHit = (this.sinceHit ?? 9) + dt;
    if (this.sinceHit > 4) this.hp = Math.min(this.maxHp(), this.hp + dt * (2 + 0.6 * this.s.passives.healing));
    else this.hp = Math.min(this.maxHp(), this.hp + dt * 0.6 * this.s.passives.healing);
    if (this.ward > 0) {
      this.ward -= dt;
      this.bubble ||= this.fxs.shield();
      const u = this.bubble.material.uniforms;
      this.bubble.visible = this.ward > 0; this.bubble.position.set(f.x, f.y + 0.95, f.z); this.bubble.scale.setScalar(1.3 + Math.sin(this.t * 8) * 0.02);
      u.time.value = this.t; u.alpha.value = Math.min(1, this.ward * 1.5); u.hit.value = Math.max(0, u.hit.value - dt * 2.5);
    } else if (this.bubble) this.bubble.visible = false;
    // rivals
    if (f.active) {
      const peace = this.ui.open || this.safe(f.x, f.z);
      if (this.onCampus(f.x, f.z, 4)) { if (this.rivals.length) this.clearRivals(); }
      else if (!peace && (this.spawnT -= dt) <= 0) {
        this.spawnT = 5;
        if (this.rivals.filter((r) => r.hp > 0).length < Math.min(MAX_RIVALS, 1 + Math.floor(this.s.level / 2))) this._spawn();
      }
      for (const r of [...this.rivals]) if (this.rivals.includes(r)) this._rival(r, dt * slow, f, peace);
    }
    if (this.fx) { this._shots(dt * slow, f); this._auras(dt, f); this.fx.update(dt * slow); }
    this.ui.update();
  }
}

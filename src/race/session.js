import { MAP } from '../world/trackData.js';
import { Vehicle } from '../vehicles/vehicle.js';
import { CARS, carById, effectiveSpec, perfIndex } from '../vehicles/carData.js';
import { AIDriver, DRIVER_NAMES } from './ai.js';
import { resolveCarCollisions } from './collisions.js';
import { MODES, DIFFICULTY, POSITION_PAY } from './modes.js';

const STEP = 1 / 120;

// One event from grid to results: owns the participating cars, the fixed-
// step simulation, race timing/progress, positions and mode scoring.
export class RaceSession {
  constructor(game, cfg) {
    this.game = game;
    this.cfg = cfg;
    this.mode = MODES[cfg.mode];
    this.track = game.world.track;
    this.cars = [];
    this.ai = [];
    this.time = 0; // since GO
    this.clock = 0; // total
    this.countdown = cfg.mode === 'freeroam' ? 0 : 3.99;
    this.state = this.countdown > 0 ? 'countdown' : 'running';
    this.acc = 0;
    this.messages = [];
    this.finishedOrder = [];
    this.L = this.track.length;
    this.drift = { total: 0, chain: 0, mult: 1, active: false, idle: 0, chainTime: 0, best: 0 };
    this.trafficScore = { score: 0, nearMiss: 0, combo: 0, comboT: 0, timer: this.mode.timer || 0, nextCp: 1, speedPts: 0, nearMissPts: 0 };
    this.setup();
  }

  get player() { return this.playerCar; }

  setup() {
    const g = this.game;
    const save = g.save.data;
    const cfg = this.cfg;
    const def = carById(save.selected);
    const st = save.cars[def.id];
    const pspec = effectiveSpec(def, st.upgrades);
    const handling = save.settings.handling;
    this.playerCar = g.getPlayerVehicle(def, st, pspec, handling);
    this.playerCar.race = this._raceState('You');
    this.playerCar.isPlayer = true;
    this.ownCar = this.playerCar;
    this.cars.push(this.playerCar);

    // opponents
    const n = this.mode.solo ? 0 : (cfg.opponents ?? this.mode.opponents ?? 7);
    const diff = DIFFICULTY[cfg.difficulty || 'medium'];
    const roster = cfg.roster || this._makeRoster(n, def.id, diff);
    this.roster = roster;
    roster.slice(0, n).forEach((r, i) => {
      const cdef = carById(r.carId);
      let spec = effectiveSpec(cdef, {});
      // performance matching: keep only 30% of the gap in power-to-weight
      // and cornering grip so the field is competitive with any player car;
      // driver skill then decides the order.
      const grip = (x) => x.mu * (1 + x.cl * 0.25);
      const pw = (x) => x.hp / x.mass;
      const keep = 0.3;
      const pwT = pw(pspec) * (1 + (pw(spec) / pw(pspec) - 1) * keep);
      const gT = grip(pspec) * (1 + (grip(spec) / grip(pspec) - 1) * keep);
      spec = { ...spec, hp: spec.hp * pwT / pw(spec), mu: spec.mu * gT / grip(spec) };
      const car = g.makeVehicle(cdef, { paint: r.paint || cdef.paint, finish: cdef.finish, wheel: cdef.wheel, rim: cdef.rim }, spec, 'arcade', r.name);
      car.race = this._raceState(r.name);
      this.cars.push(car);
      const ai = new AIDriver(car, r.skill, { aggression: 0.5 });
      this.ai.push(ai);
    });

    // grid
    const s0 = this.startS();
    this.s0 = s0;
    const total = this.cars.length;
    const order = [...this.cars];
    // player starts in the back half of the grid
    const pIdx = Math.min(total - 1, Math.max(0, Math.floor(total * 0.62)));
    order.splice(order.indexOf(this.playerCar), 1);
    order.splice(pIdx, 0, this.playerCar);
    order.forEach((car, k) => {
      const row = Math.floor(k / 2), col = k % 2;
      const s = this.mode.solo ? s0 - 6 : s0 - 9 - row * 10 - col * 4;
      const w = this.track.widthAt(s);
      const lat = this.mode.solo ? (cfg.mode === 'freeroam' ? w * 0.18 : 0) : (col ? 1 : -1) * w * 0.2;
      car.placeAt(this.track, s, lat);
      car.race.dist = this.track.deltaS(s0, s);
      car.race.lastS = car.track.s;
      car.frozen = this.state === 'countdown';
    });

    if (cfg.mode === 'freeroam') this.playerCar.race.dist = 0;
    for (const c of this.cars) c.gripScale = 1;
  }

  _makeRoster(n, playerCarId, diff) {
    const names = [...DRIVER_NAMES].sort(() => Math.random() - 0.5);
    const playerCls = carById(playerCarId).cls;
    const pool = CARS.filter((c) => c.id !== playerCarId);
    const sameClass = pool.filter((c) => c.cls === playerCls);
    const roster = [];
    for (let i = 0; i < n; i++) {
      const src = i < 2 && sameClass.length ? sameClass : pool;
      const c = src[Math.floor(Math.random() * src.length)];
      const skill = diff.skill + (Math.random() - 0.5) * 2 * diff.spread - (i % 3 === 2 ? diff.spread : 0);
      roster.push({ name: names[i], carId: c.id, skill, paint: null });
    }
    return roster;
  }

  startS() {
    const m = this.mode;
    if (m.sprint) return m.sprint[0] * this.L;
    if (this.cfg.mode === 'freeroam' && this.cfg.startS != null) return this.cfg.startS;
    return 0;
  }

  raceLength() {
    if (this.mode.sprint) return (this.mode.sprint[1] - this.mode.sprint[0]) * this.L;
    const laps = this.cfg.laps ?? this.mode.laps;
    return laps * this.L;
  }

  _raceState(name) {
    return { name, dist: 0, lastS: 0, lap: 0, lapStart: 0, lapTimes: [], bestLap: null, finished: false, finishTime: 0, position: 1, wrongWay: 0 };
  }

  msg(text, kind = 'info', dur = 2) {
    this.messages.push({ text, kind, dur, t: 0 });
  }

  // ------------------------------------------------------------------
  update(dt, controls) {
    this.clock += dt;
    const player = this.playerCar;
    const env = this.game.env;
    const grip = 1 - env.wetness * 0.17;
    for (const c of this.cars) c.gripScale = grip;
    for (const c of this.game.traffic.cars) c.gripScale = grip;

    if (this.state === 'countdown') {
      const prev = Math.ceil(this.countdown);
      this.countdown -= dt;
      const now = Math.ceil(this.countdown);
      if (now !== prev && now > 0) this.game.audio.countdown(false);
      // engines rev on the grid
      for (const c of this.cars) {
        const thr = c.isPlayer ? controls.throttle : 0.15 + Math.random() * 0.25;
        c.dyn.rpm += ((c.dyn.idle + thr * (c.dyn.redline - c.dyn.idle) * 0.85) - c.dyn.rpm) * Math.min(1, dt * 6);
        c.dyn.throttle = thr;
        c.input.throttle = 0; c.input.brake = 0;
      }
      if (this.countdown <= 0) {
        this.state = 'running';
        this.game.audio.countdown(true);
        this.msg('GO!', 'go', 1.2);
        for (const c of this.cars) { c.frozen = false; c.race.lapStart = 0; }
        this.time = 0;
      }
    } else if (!(this.timeOut)) {
      this.time += dt;
    }

    const ctx = { track: this.track, cars: [...this.cars, ...this.game.traffic.cars], time: this.clock, racing: this.state === 'running', countdown: this.state === 'countdown', peds: this.game.onFoot?.active ? [this.game.onFoot] : null };
    if (this.state !== 'countdown') {
      for (const ai of this.ai) ai.update(dt, ctx);
      // rubber banding (gentle)
      for (const ai of this.ai) {
        const gap = ai.car.race.dist - player.race.dist;
        ai.rubber = gap > 150 ? 0.965 : gap < -200 ? 1.035 : 1;
        if (ai.car.race.finished) { ai.car.input.throttle = Math.min(ai.car.input.throttle, 0.4); }
      }
    }
    // player
    if (this.state !== 'countdown' && this.game.onFoot?.active) {
      // parked while you walk around
      player.input.throttle = 0; player.input.brake = 0.4; player.input.steer = 0; player.input.handbrake = true; player.input.nitro = false;
    } else if (this.state !== 'countdown') {
      player.input.throttle = controls.throttle;
      player.input.brake = controls.brake;
      player.input.steer = controls.steer;
      player.input.handbrake = controls.handbrake;
      player.input.nitro = !!controls.nitro;
      if (player.race.finished && this.state === 'finished') { player.input.throttle = 0; player.input.brake = 0.3; }
    }
    for (const c of this.cars) if (c.parkedCar) {
      const i = c.input;
      i.throttle = 0; i.steer = 0; i.nitro = false;
      i.brake = c.dyn.u > 0.8 ? 1 : 0.1; i.handbrake = c.dyn.u <= 0.8;
    }
    this.game.traffic.update(dt, ctx, player, this.game.onFoot?.active ? this.game.onFoot : player);

    // slipstream: less drag when tucked in close behind another car
    for (const c of this.cars) {
      let d = 0;
      if (c.dyn.u > 18 && this.state === 'running') {
        for (const o of ctx.cars) {
          if (o === c || o.oncoming) continue;
          const ds = this.track.deltaS(c.track.s, o.track.s);
          if (ds > 3 && ds < 34 && Math.abs(o.track.lat - c.track.lat) < 2.4 && o.dyn.u > 15) d = Math.max(d, 1 - ds / 34);
        }
      }
      c.dyn.draft = d;
    }

    // fixed-step physics
    this.acc += Math.min(dt, 0.1);
    const all = ctx.cars;
    while (this.acc >= STEP) {
      for (const c of all) c.physicsStep(STEP, this.track);
      resolveCarCollisions(all, this.game.onCarHit);
      this.acc -= STEP;
    }

    // progress & timing
    for (const c of this.cars) this._progress(c);
    if (this.cfg.mode !== 'freeroam') this._positions();
    this._modeUpdate(dt);

    for (const m of this.messages) m.t += dt;
    this.messages = this.messages.filter((m) => m.t < m.dur);
  }

  _progress(c) {
    const r = c.race;
    const s = c.track.s;
    const ds = this.track.deltaS(r.lastS, s);
    r.lastS = s;
    if (this.state === 'countdown' || Math.abs(ds) > 60) return;
    if (r.finished) { r.dist += ds; return; }
    r.dist += ds;
    // wrong way
    const yaw = Math.atan2(c.track.tx, c.track.tz);
    let rel = c.heading - yaw;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    r.wrongWay = Math.abs(rel) > 2.0 && c.dyn.u > 3 ? r.wrongWay + 1 / 60 : 0;
    if (this.cfg.mode === 'freeroam') return;
    const lapLen = this.L;
    const lapsDone = Math.floor(r.dist / lapLen);
    if (!this.mode.sprint && lapsDone > r.lap && r.dist > 0) {
      const lt = this.time - r.lapStart;
      r.lapTimes.push(lt);
      if (r.bestLap == null || lt < r.bestLap) r.bestLap = lt;
      r.lap = lapsDone;
      r.lapStart = this.time;
      if (c.isPlayer) this._onPlayerLap(lt);
    }
    const total = this.raceLength();
    if (r.dist >= total && total > 0) {
      r.finished = true;
      r.finishTime = this.time;
      this.finishedOrder.push(c);
      if (c.isPlayer) this._onPlayerFinish();
    }
  }

  _onPlayerLap(lt) {
    const laps = this.cfg.laps ?? this.mode.laps;
    const r = this.playerCar.race;
    const isBest = r.bestLap === lt;
    if (r.lap < laps) this.msg(r.lap === laps - 1 ? 'FINAL LAP' : `LAP ${r.lap + 1}/${laps}`, 'lap', 2.2);
    if (this.cfg.mode === 'timeattack') {
      const rec = this.game.save.data.records[MAP.recordKey || 'timeattack'];
      if (rec == null || lt < rec) {
        this.game.save.data.records[MAP.recordKey || 'timeattack'] = lt;
        this.game.save.save();
        this.newRecord = true;
        this.msg(`NEW RECORD  ${fmtTime(lt)}`, 'record', 3);
      } else if (isBest) this.msg(`BEST LAP  ${fmtTime(lt)}`, 'lap', 2.5);
    }
  }

  _onPlayerFinish() {
    if (this.cfg.mode === 'drift') this._bankDrift();
    this.state = 'finished';
    this.finishClock = this.clock;
    this.msg(this.mode.solo ? 'FINISH' : `FINISHED ${ordinal(this.playerCar.race.position)}`, 'finish', 3);
  }

  _positions() {
    const sorted = [...this.cars].sort((a, b) => {
      if (a.race.finished && b.race.finished) return a.race.finishTime - b.race.finishTime;
      if (a.race.finished) return -1;
      if (b.race.finished) return 1;
      return b.race.dist - a.race.dist;
    });
    sorted.forEach((c, i) => { c.race.position = i + 1; });
    this.order = sorted;
  }

  _modeUpdate(dt) {
    const p = this.playerCar;
    const mode = this.cfg.mode;
    if (this.state === 'countdown') return;
    if (mode === 'drift' && this.state === 'running') {
      const d = this.drift;
      const beta = Math.abs(p.dyn.bodySlip);
      const sp = p.dyn.speed;
      const drifting = sp > 9 && beta > 0.16 && beta < 1.6 && p.dyn.u > 0;
      if (p.wallHit > 2 || p.carHit > 2) {
        if (d.chain > 0) this.msg('CHAIN LOST', 'bad', 1.5);
        d.chain = 0; d.mult = 1; d.chainTime = 0; d.active = false;
      } else if (drifting) {
        d.active = true;
        d.idle = 0;
        d.chainTime += dt;
        d.mult = Math.min(5, 1 + Math.floor(d.chainTime / 2.5));
        d.chain += sp * Math.min(beta, 1.0) * dt * 14 * d.mult;
      } else if (d.active) {
        d.idle += dt;
        if (d.idle > 1.2) this._bankDrift();
      }
    }
    if (mode === 'traffic' && this.state === 'running') {
      const t = this.trafficScore;
      t.timer -= dt;
      t.comboT -= dt;
      if (t.comboT <= 0) t.combo = 0;
      if (p.dyn.speed > 30) { t.speedPts += (p.dyn.speed - 30) * dt * 8; }
      t.score = Math.round(t.speedPts + t.nearMissPts);
      const cpLen = this.raceLength() / this.mode.checkpoints;
      if (p.race.dist >= t.nextCp * cpLen && t.nextCp < this.mode.checkpoints) {
        t.nextCp++;
        t.timer += 24;
        this.msg('CHECKPOINT  +24s', 'lap', 1.8);
        this.game.audio.reward();
      }
      if (p.carHit > 3) { t.combo = 0; }
      if (t.timer <= 0) {
        t.timer = 0;
        this.state = 'finished';
        this.timeOut = true;
        this.finishClock = this.clock;
        this.msg('TIME UP', 'bad', 3);
      }
    }
    if (mode === 'freeroam') {
      this.game.save.data.stats.distance += Math.abs(p.dyn.u) * dt;
    }
    p.carHit = Math.max(0, p.carHit - dt * 20);
  }

  _bankDrift() {
    const d = this.drift;
    if (d.chain > 50) {
      const pts = Math.round(d.chain);
      d.total += pts;
      if (pts > d.best) d.best = pts;
      this.msg(`+${pts.toLocaleString()} DRIFT`, 'drift', 1.6);
    }
    d.chain = 0; d.mult = 1; d.chainTime = 0; d.active = false; d.idle = 0;
  }

  onNearMiss() {
    const t = this.trafficScore;
    t.combo = Math.min(10, t.combo + 1);
    t.comboT = 4;
    t.nearMiss++;
    const pts = 300 * t.combo;
    t.nearMissPts += pts;
    this.msg(`NEAR MISS  +${pts}${t.combo > 1 ? `  x${t.combo}` : ''}`, 'near', 1.3);
  }

  resetPlayer() {
    const p = this.playerCar;
    if (p.free) {
      const q = this.game.world.nearestRoadPose(p.x, p.z, p.heading, 1e9);
      if (q) { p.placeFree(this.track, q.x, q.z, q.y, q.heading); return; }
    }
    const s = p.track.s;
    const w = this.track.widthAt(s);
    const lat = Math.max(-w * 0.3, Math.min(w * 0.3, p.track.lat));
    p.placeAt(this.track, s, this.cfg.mode === 'freeroam' ? lat : this.track.lineOffsetAt(s) * 0.5);
    p.race.lastS = p.track.s;
    if (this.cfg.mode === 'drift') { this.drift.chain = 0; this.drift.mult = 1; }
  }

  // ------------------------------------------------------------------
  results() {
    const g = this.game;
    const save = g.save.data;
    const mode = this.cfg.mode;
    const p = this.playerCar;
    const diff = DIFFICULTY[this.cfg.difficulty || 'medium'];
    const rows = [];
    const lines = [];
    let credits = 0;
    let title = '';
    let medal = null;
    if (!this.mode.solo) {
      // estimate unfinished cars' times
      const total = this.raceLength();
      for (const c of this.cars) {
        if (!c.race.finished) {
          const rem = Math.max(0, total - c.race.dist);
          const avg = Math.max(15, c.race.dist / Math.max(1, this.time));
          c.race.finishTime = this.time + rem / avg;
          c.race.estimated = true;
        }
      }
      const sorted = [...this.cars].sort((a, b) => a.race.finishTime - b.race.finishTime);
      sorted.forEach((c, i) => {
        c.race.position = i + 1;
        rows.push({ pos: i + 1, name: c.race.name, car: c.def ? `${c.def.make} ${c.def.model}` : '', time: c.race.finishTime, best: c.race.bestLap, player: c.isPlayer, est: c.race.estimated });
      });
      const pos = p.race.position;
      const base = this.mode.reward || 6000;
      const pay = Math.round(base * (POSITION_PAY[pos - 1] || 0.04) * diff.mult / 10) * 10;
      lines.push([`${ordinal(pos)} place`, pay]);
      credits += pay;
      if (pos === 1) { lines.push(['Victory bonus', Math.round(1500 * diff.mult)]); credits += Math.round(1500 * diff.mult); save.stats.wins++; }
      if (p.race.bestLap && (this.cfg.laps ?? this.mode.laps) > 0) {
        const fastest = Math.min(...this.cars.map((c) => c.race.bestLap || 1e9));
        if (p.race.bestLap <= fastest + 1e-6) { lines.push(['Fastest lap', 1000]); credits += 1000; }
      }
      title = pos === 1 ? 'VICTORY' : pos <= 3 ? 'PODIUM' : 'RACE COMPLETE';
    } else if (mode === 'timeattack') {
      const best = p.race.bestLap;
      lines.push(['Session complete', 2000]); credits += 2000;
      if (this.newRecord) { lines.push(['New personal record', 3000]); credits += 3000; }
      rows.push(...p.race.lapTimes.map((t, i) => ({ pos: i + 1, name: `Lap ${i + 1}`, time: t, best: t === best ? t : null, player: t === best })));
      title = this.newRecord ? 'NEW RECORD' : 'SESSION COMPLETE';
    } else if (mode === 'drift') {
      const score = this.drift.total;
      const tg = this.mode.targets;
      medal = score >= tg[2] ? 'gold' : score >= tg[1] ? 'silver' : score >= tg[0] ? 'bronze' : null;
      const pay = Math.round(score / 12 / 10) * 10;
      lines.push(['Drift score', pay]); credits += pay;
      if (medal) { const b = { bronze: 1500, silver: 4000, gold: 9000 }[medal]; lines.push([`${medal[0].toUpperCase() + medal.slice(1)} medal`, b]); credits += b; }
      if (score > save.stats.driftBest) { save.stats.driftBest = score; lines.push(['Personal best', 2000]); credits += 2000; }
      rows.push({ pos: 1, name: 'Total score', score, player: true }, { pos: 2, name: 'Best chain', score: this.drift.best });
      title = medal ? `${medal.toUpperCase()} MEDAL` : 'DRIFT COMPLETE';
    } else if (mode === 'traffic') {
      const t = this.trafficScore;
      let score = Math.round(t.speedPts + t.nearMissPts);
      if (!this.timeOut) { const bonus = Math.round(t.timer * 150); score += bonus; }
      const tg = this.mode.targets;
      medal = this.timeOut ? null : score >= tg[2] ? 'gold' : score >= tg[1] ? 'silver' : score >= tg[0] ? 'bronze' : null;
      const pay = Math.round(score / 6 / 10) * 10;
      lines.push([this.timeOut ? 'Score (time up)' : 'Score', pay]); credits += pay;
      if (medal) { const b = { bronze: 2000, silver: 5000, gold: 10000 }[medal]; lines.push([`${medal[0].toUpperCase() + medal.slice(1)} medal`, b]); credits += b; }
      if (t.nearMiss > save.stats.nearMissBest) save.stats.nearMissBest = t.nearMiss;
      rows.push({ pos: 1, name: 'Score', score, player: true }, { pos: 2, name: 'Near misses', score: t.nearMiss }, { pos: 3, name: 'Time left', time: this.timeOut ? 0 : t.timer });
      title = this.timeOut ? 'TIME UP' : medal ? `${medal.toUpperCase()} MEDAL` : 'COMPLETE';
    }
    save.stats.races++;
    return { title, rows, lines, credits, medal, mode, position: p.race.position, solo: !!this.mode.solo };
  }

  dispose() {
    const g = this.game;
    for (const c of this.cars) if (c !== this.ownCar && !c.stolen && !c._nav) g.disposeVehicle(c);
  }

  // a car the player has taken (or got back into) becomes the player's car;
  // the one left behind stays parked where it is
  addParked(car) {
    if (!this.cars.includes(car)) this.cars.push(car);
    if (car !== this.playerCar) { car.parkedCar = true; car.isPlayer = false; if (!car.race) car.race = this._raceState('Parked'); }
  }
  swapPlayer(car) {
    const old = this.playerCar;
    if (old === car) return;
    this.addParked(car);
    const race = old.race;
    old.race = car.race && car !== old ? car.race : this._raceState('Parked');
    car.race = race;
    old.isPlayer = false; old.parkedCar = true;
    car.isPlayer = true; car.parkedCar = false; car.free = true; car.nav = null; car.frozen = false;
    car.dyn.manual = old.dyn.manual; car.dyn.handling = old.dyn.handling;
    car.gripScale = old.gripScale;
    this.game._applyAids(car);
    this.playerCar = car;
    // keep at most two taken cars parked around; older ones go back to traffic
    const taken = this.cars.filter((c) => c.stolen && c !== car);
    while (taken.length > 2) {
      const c = taken.shift();
      this.cars.splice(this.cars.indexOf(c), 1);
      this.game.traffic.unclaim?.(c);
    }
  }
}

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(3)}`;
}
export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

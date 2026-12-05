import { Vehicle } from '../vehicles/vehicle.js';
import { TRAFFIC_SHAPES } from '../vehicles/carData.js';
import { ZONES } from '../world/trackData.js';

const CAR_SPEC = { mass: 1500, hp: 180, redline: 6200, idle: 800, gears: 6, vTop: 58, v1: 14, drive: 'FWD', frontW: 0.58, cgH: 0.55, mu: 1.0, brake: 1.0, cdA: 0.75, cl: 0, steer: 0.6, shift: 0.3 };
const JEEP_SPEC = { mass: 2200, hp: 110, redline: 4200, idle: 700, gears: 5, vTop: 30, v1: 8, drive: 'RWD', frontW: 0.47, cgH: 0.8, mu: 0.95, brake: 0.9, cdA: 1.6, cl: 0, steer: 0.5, shift: 0.45 };
const JEEP_SHAPE = { jeepney: true, L: 5.6, W: 1.95, wb: 3.6, R: 0.38 };
const JEEP_PAINTS = ['chrome', 'chrome', 'chrome', '#c21d1d', '#1f4e9c', '#0fa36b', '#f5c518', '#7b2cbf', '#e8e4da'];

const _p = { x: 0, z: 0 };

// Traffic for a city with a street map: cars and jeepneys drive every
// street (the race loop is just road 0), keep right, pick a turn at
// junctions, slow for corners and for whatever is in front of them, and
// are recycled around the player. Same interface as TrafficSystem.
export class NetTraffic {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    this.net = track.net;
    this.cars = [];
    this.drivers = [];
    this.pool = [];
    this.jeepPool = [];
    for (let i = 0; i < 16; i++) {
      const def = TRAFFIC_SHAPES[i % TRAFFIC_SHAPES.length];
      const color = def.colors[Math.floor(Math.random() * def.colors.length)];
      this.pool.push(this._make({ shape: def.shape, spec: { ...CAR_SPEC }, paint: color, finish: 'gloss', wheel: 'deep', rim: '#9aa0a6', handling: 'arcade', detail: 0, name: 'Traffic' }));
    }
    for (let i = 0; i < 9; i++) {
      const v = this._make({ shape: JEEP_SHAPE, spec: { ...JEEP_SPEC }, paint: JEEP_PAINTS[i % JEEP_PAINTS.length], handling: 'arcade', detail: i < 4 ? 1 : 0, name: 'Jeepney' });
      v.isJeepney = true;
      this.jeepPool.push(v);
    }
    this.active = false;
  }

  _make(opts) {
    const car = new Vehicle(opts);
    car.isTraffic = true;
    car.root.visible = false;
    car.nav = { road: null, i: 0 };
    this.scene.add(car.root);
    return car;
  }

  dispose() {
    this.stop();
    for (const c of [...this.pool, ...this.jeepPool]) {
      this.scene.remove(c.root);
      c.root.traverse((m) => { m.geometry?.dispose(); });
    }
    this.pool = []; this.jeepPool = [];
  }

  start(count, playerS, focus = null) {
    this.stop();
    const nJ = Math.min(this.jeepPool.length, Math.round(count * 0.45));
    const nC = Math.min(this.pool.length, count);
    const list = [...this.pool.slice(0, nC), ...this.jeepPool.slice(0, nJ)];
    this.active = true;
    const f = focus ? { x: focus.x, z: focus.z } : this.track.pointAt(playerS, 0, {});
    for (const car of list) {
      car.root.visible = true;
      const d = new NetDriver(car, this);
      this.cars.push(car);
      this.drivers.push(d);
    }
    for (const d of this.drivers) this._respawn(d, f, true);
  }

  stop() {
    for (const c of this.cars) c.root.visible = false;
    this.cars = []; this.drivers = [];
    this.active = false;
  }

  // Put a driver somewhere on the street map within a ring around the focus.
  _respawn(d, focus, initial = false) {
    const net = this.net, car = d.car;
    for (let tries = 0; tries < 40; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = initial ? 30 + Math.random() * 380 : 200 + Math.random() * 230;
      const n = net.nearest(focus.x + Math.cos(a) * r, focus.z + Math.sin(a) * r, 2);
      if (!n || n.dist > 40) continue;
      const rd = n.road;
      if (!rd.closed && (n.i < 8 || n.i > rd.N - 9)) continue;
      if (rd.loop && this.track.zone[n.i] === ZONES.tunnel.id) continue;
      // mostly on the main roads; side streets get the odd car
      if (net.city && rd.cls >= 4 && tries < 30 && Math.random() < 0.8) continue;
      const dir = rd.oneway ? 1 : Math.random() < 0.5 ? 1 : -1;
      const x = rd.px[n.i], z = rd.pz[n.i];
      let clear = true;
      for (const o of this.cars) if (o !== car && Math.hypot(o.x - x, o.z - z) < 22) { clear = false; break; }
      if (!clear) continue;
      d.setRoad(rd, n.i, dir, Math.random() < 0.5 ? 0 : 1);
      const lat = d.lat(n.i);
      car.x = x + rd.rx[n.i] * lat; car.z = z + rd.rz[n.i] * lat; car.y = rd.py[n.i];
      car.heading = Math.atan2(rd.tx[n.i] * dir, rd.tz[n.i] * dir);
      car.dyn.reset();
      car.dyn.u = d.cruise * 0.8;
      car.track.index = rd.loop ? n.i : car.track.index;
      if (rd.loop) this.track.project(car.x, car.z, n.i, car.track);
      else { car.track.lat = 1e3; car.track.grade = 0; }
      car.pitch = car.roll = car.pitchV = car.rollV = 0;
      car.nearMissArmed = true;
      d.stuck = 0;
      return true;
    }
    return false;
  }

  update(dt, ctx, player, focus = player) {
    if (!this.active) return;
    for (const d of this.drivers) {
      const c = d.car;
      const far = Math.hypot(c.x - focus.x, c.z - focus.z);
      if (far > 480 || (d.dead && far > 90) || (d.stuck > 14 && far > 40) || d.stuck > 40) { this._respawn(d, focus); continue; }
      d.update(dt, ctx);
    }
  }

  // near miss in world space: the player slips past a car at speed without touching
  checkNearMiss(player, onNearMiss) {
    const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    for (const c of this.cars) {
      const dx = c.x - player.x, dz = c.z - player.z;
      const ds = dx * fx + dz * fz, dl = Math.abs(dx * fz - dz * fx);
      const cvx = Math.sin(c.heading) * c.dyn.u, cvz = Math.cos(c.heading) * c.dyn.u;
      const rel = Math.abs(player.dyn.u - (cvx * fx + cvz * fz));
      if (Math.abs(ds) < 3 && dl < (player.dims.W + c.dims.W) / 2 + 1.3 && rel > 12 && c.nearMissArmed) {
        c.nearMissArmed = false;
        if (c.carHit > 0.5) continue;
        c._nmPending = true;
      }
      if (c._nmPending && ds < -6) {
        c._nmPending = false;
        if (c.carHit < 0.5) onNearMiss(c);
      }
      if (Math.abs(ds) > 40 || dl > 40) { c.nearMissArmed = true; c._nmPending = false; c.carHit = 0; }
    }
  }
}

// Drives one car along the street map with pure pursuit on its lane.
class NetDriver {
  constructor(car, sys) {
    this.car = car;
    this.sys = sys;
    this.net = sys.net;
    this.track = sys.track;
    this.jeep = !!car.isJeepney;
    this.stuck = 0;
    this.stopT = 0;
    this.nextStop = 80 + Math.random() * 200;
  }

  setRoad(rd, i, dir, laneK) {
    this.car.nav.road = rd; this.car.nav.i = i;
    this.dir = dir;
    this.laneK = laneK;
    this.plan = null; // { link, b, j, dir }
    this.decided = -1; // link index already decided on
    this.dead = false;
    const w = rd.width[i];
    const CLS = [21, 16, 14, 12, 9, 7, 12];
    const base = rd.loop ? (this.track.zone[i] === ZONES.highway.id ? 24 : 17) : rd.cls !== undefined ? CLS[rd.cls] : w >= 15 ? 15 : w >= 12 ? 13 : 10.5;
    this.cruise = (base + Math.random() * 3) * (this.jeep ? 0.82 : 1);
    if (this.jeep) this.laneK = 1; // jeepneys hug the kerb
  }

  // lateral offset on the road for our lane (keep right)
  lat(i, rd = this.car.nav.road, dir = this.dir) {
    const w = rd.width[i];
    if (rd.oneway) return w >= 6.5 ? (this.laneK ? 0.22 : -0.18) * w : 0;
    const two = w >= 14;
    const off = two ? (this.laneK ? 0.375 : 0.125) * w : 0.25 * w;
    return off * dir;
  }

  // samples ahead (in our direction) from i to j on road rd
  _ahead(rd, i, j, dir) {
    let d = (j - i) * dir;
    if (rd.closed) { d = ((d % rd.N) + rd.N) % rd.N; if (d > rd.N / 2) d -= rd.N; }
    return d;
  }

  _choose(rd, i) {
    // first link ahead within ~70 m
    const maxS = Math.ceil(70 / rd.step);
    let best = null, bd = 1e9;
    for (let k = 0; k < rd.links.length; k++) {
      const l = rd.links[k];
      const a = this._ahead(rd, i, l.i, this.dir);
      if (a > 2 && a < maxS && a < bd) { bd = a; best = k; }
    }
    if (best === null || best === this.decided) return;
    this.decided = best;
    const l = rd.links[best];
    const b = this.net.roads[l.b];
    const opts = [];
    const m = this.net.city ? 4 : 14;
    if (b.closed || l.j < b.N - 1 - m) opts.push(1);
    if (!b.oneway && (b.closed || l.j > m)) opts.push(-1);
    if (!opts.length) return;
    // must turn when our road ends here
    const ending = !rd.closed && (this.dir > 0 ? rd.N - 1 - l.i : l.i) < 18;
    if (!ending && Math.random() > 0.4) return;
    this.plan = { link: l, b, j: l.j, dir: opts[Math.floor(Math.random() * opts.length)] };
  }

  // a point la metres ahead in our lane, continuing through a planned turn
  _target(la, out) {
    const rd = this.car.nav.road, i = this.car.nav.i;
    let rem = la / rd.step;
    if (this.plan) {
      const a = this._ahead(rd, i, this.plan.link.i, this.dir);
      if (a < rem) {
        const b = this.plan.b;
        let j = Math.round(this.plan.j + this.plan.dir * (rem - a) * rd.step / b.step);
        j = b.closed ? ((j % b.N) + b.N) % b.N : Math.max(0, Math.min(b.N - 1, j));
        const lt = this.lat(j, b, this.plan.dir);
        out.x = b.px[j] + b.rx[j] * lt; out.z = b.pz[j] + b.rz[j] * lt;
        return out;
      }
    }
    let j = Math.round(i + this.dir * rem);
    if (rd.closed) j = ((j % rd.N) + rd.N) % rd.N;
    else j = Math.max(0, Math.min(rd.N - 1, j));
    const lt = this.lat(j, rd);
    out.x = rd.px[j] + rd.rx[j] * lt; out.z = rd.pz[j] + rd.rz[j] * lt;
    return out;
  }

  update(dt, ctx) {
    const car = this.car, nav = car.nav, rd = nav.road, i = nav.i;
    const speed = car.dyn.u;
    // reached the planned junction: carry on along the new road
    if (this.plan && this._ahead(rd, i, this.plan.link.i, this.dir) <= 1) {
      const p = this.plan;
      const lk = this.laneK;
      this.setRoad(p.b, p.j, p.dir, lk);
      this.decided = -1;
      // don't immediately re-take the link we arrived through
      const back = p.b.links.findIndex((l) => l.b === rd.id && Math.abs(l.j - p.link.i) < 6);
      if (back >= 0) this.decided = back;
    } else if (!this.plan) this._choose(rd, i);
    // end of a dead-end street
    if (!rd.closed && !this.plan && (this.dir > 0 ? rd.N - 1 - i : i) < 8) this.dead = true;

    // shorter look-ahead near a turn so cars don't cut across the corner
    const la = (this.plan ? 3.5 : 5) + Math.max(0, speed) * (this.plan ? 0.3 : 0.42);
    this._target(la, _p);
    const dx = _p.x - car.x, dz = _p.z - car.z;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const fwd = dx * fx + dz * fz, left = dx * fz - dz * fx;
    const ang = Math.atan2(left, Math.max(0.1, fwd));
    car.input.steer = Math.max(-1, Math.min(1, -ang * 2.2 + car.dyn.r * 0.05));

    // target speed: road curvature ahead, planned turn, cars in front
    let vt = this.dead ? 0 : this.cruise;
    const k2 = rd.closed ? (i + this.dir * 15 + rd.N) % rd.N : Math.max(0, Math.min(rd.N - 1, i + this.dir * 15));
    const turn = Math.abs(Math.atan2(rd.tx[i] * rd.tz[k2] - rd.tz[i] * rd.tx[k2], rd.tx[i] * rd.tx[k2] + rd.tz[i] * rd.tz[k2]));
    if (turn > 0.05) vt = Math.min(vt, Math.sqrt(4.5 * Math.abs(15 * rd.step) / turn));
    if (this.plan) {
      const dist = this._ahead(rd, i, this.plan.link.i, this.dir) * rd.step;
      // sharper turns are taken slower (jeepneys slower still)
      const pl = this.plan;
      const dot = (rd.tx[i] * pl.b.tx[pl.j] + rd.tz[i] * pl.b.tz[pl.j]) * this.dir * pl.dir;
      const ang = Math.acos(Math.max(-1, Math.min(1, dot)));
      const vTurn = (9.5 - 5.5 * Math.min(1, ang / 1.6)) * (this.jeep ? 0.8 : 1);
      vt = Math.min(vt, vTurn + Math.max(0, dist - 6) * 0.3);
    }
    let gap = 1e9, gapSpeed = 0;
    const list = ctx.peds ? [...ctx.cars, ...ctx.peds] : ctx.cars;
    for (const o of list) {
      if (o === car) continue;
      const ox = o.x - car.x, oz = o.z - car.z;
      const ds = ox * fx + oz * fz;
      if (ds <= 0 || ds > 40) continue;
      const dl = Math.abs(ox * fz - oz * fx);
      if (dl > (o.isPed ? 2.4 : 2.1) + ds * 0.02) continue;
      if (o.isPed) { gap = Math.min(gap, ds - 2); gapSpeed = 0; continue; }
      const ou = (o.dyn.u || 0) * (Math.sin(o.heading) * fx + Math.cos(o.heading) * fz);
      if (ds < gap) { gap = ds; gapSpeed = ou; }
    }
    const L = (car.dims.L + 4) * 0.5 + 3;
    if (gap < 40) vt = Math.min(vt, Math.max(0, gapSpeed) + (gap - L - 3) * 0.45);
    // jeepneys pull over now and then to load passengers
    if (this.jeep) {
      this.nextStop -= Math.max(0, speed) * dt;
      if (this.nextStop <= 0 && !this.plan) { this.stopT = 3 + Math.random() * 4; this.nextStop = 220 + Math.random() * 380; }
      if (this.stopT > 0) { this.stopT -= dt; vt = 0; car.indicator = 1; } else car.indicator = 0;
    } else car.indicator = this.plan ? Math.sign(this._turnSide()) : 0;
    vt = Math.max(0, vt);
    const err = vt - speed;
    car.input.throttle = err > 0 ? Math.min(this.jeep ? 0.8 : 0.6, err * 0.3) : 0;
    car.input.brake = err < -0.6 ? Math.min(1, -err * 0.25) : vt < 0.3 && speed < 1.5 ? 0.6 : 0;
    car.input.handbrake = false;
    // stuck (blocked or wedged) counter
    if (speed < 0.6 && vt > 2) this.stuck += dt; else if (speed > 2) this.stuck = 0;
    if (this.dead) this.stuck += dt;
  }

  // +1 = turning right, -1 = left (for the indicator)
  _turnSide() {
    const rd = this.car.nav.road, i = this.car.nav.i, p = this.plan;
    const ax = rd.tx[i] * this.dir, az = rd.tz[i] * this.dir;
    const bx = p.b.tx[p.j] * p.dir, bz = p.b.tz[p.j] * p.dir;
    const cr = ax * bz - az * bx;
    return Math.abs(cr) < 0.3 ? 0 : cr > 0 ? 1 : -1;
  }
}

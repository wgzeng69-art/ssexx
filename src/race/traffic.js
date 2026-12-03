import { Vehicle } from '../vehicles/vehicle.js';
import { TrafficDriver } from './ai.js';
import { TRAFFIC_SHAPES } from '../vehicles/carData.js';
import { ZONES } from '../world/trackData.js';

const TRAFFIC_SPEC = { mass: 1500, hp: 180, redline: 6200, idle: 800, gears: 6, vTop: 58, v1: 14, drive: 'FWD', frontW: 0.58, cgH: 0.55, mu: 1.0, brake: 1.0, cdA: 0.75, cl: 0, steer: 0.6, shift: 0.3 };

// Ambient traffic in both directions, recycled around the player so a
// small pool fills the whole island. Reports near misses.
export class TrafficSystem {
  constructor(scene, track, count = 14) {
    this.scene = scene;
    this.track = track;
    this.cars = [];
    this.drivers = [];
    this.count = count;
    this.pool = [];
    // build a pool once (models are expensive)
    for (let i = 0; i < 22; i++) {
      const def = TRAFFIC_SHAPES[i % TRAFFIC_SHAPES.length];
      const color = def.colors[Math.floor(Math.random() * def.colors.length)];
      const car = new Vehicle({ shape: def.shape, spec: { ...TRAFFIC_SPEC }, paint: color, finish: 'gloss', wheel: 'deep', rim: '#9aa0a6', handling: 'arcade', detail: 0, name: 'Traffic' });
      car.isTraffic = true;
      car.root.visible = false;
      scene.add(car.root);
      this.pool.push(car);
    }
    this.active = false;
  }

  start(count, playerS) {
    this.stop();
    this.count = Math.min(count, this.pool.length);
    this.active = true;
    for (let i = 0; i < this.count; i++) {
      const car = this.pool[i];
      car.root.visible = true;
      const d = new TrafficDriver(car, 0, 1, 15);
      this.cars.push(car);
      this.drivers.push(d);
      this._respawn(d, playerS, true, i);
    }
  }

  stop() {
    for (const c of this.cars) c.root.visible = false;
    this.cars = []; this.drivers = [];
    this.active = false;
  }

  _respawn(d, playerS, initial = false, i = 0) {
    const tr = this.track;
    const L = tr.length;
    let s;
    if (initial) s = playerS + 60 + (i / this.count) * 700 * (i % 2 ? 1 : -0.5);
    else s = playerS + (Math.random() < 0.7 ? 1 : -1) * (280 + Math.random() * 220);
    s = ((s % L) + L) % L;
    const idx = Math.floor(s / tr.step) % tr.N;
    const w = tr.width[idx];
    const zone = tr.zone[idx];
    const oncoming = Math.random() < 0.45;
    const laneN = Math.random() < 0.5 ? 0.125 : 0.375;
    d.dir = oncoming ? -1 : 1;
    d.lane = (oncoming ? -1 : 1) * w * laneN;
    d.car.oncoming = oncoming;
    d.cruise = zone === ZONES.highway.id ? 26 + Math.random() * 6 : zone === ZONES.city.id ? 15 + Math.random() * 4 : zone === ZONES.bridge.id ? 22 : 16 + Math.random() * 4;
    // avoid spawning on top of another car
    for (const o of this.cars) {
      if (o === d.car) continue;
      if (Math.abs(tr.deltaS(o.track.s, s)) < 14 && Math.abs(o.track.lat - d.lane) < 2.5) { s = (s + 30) % L; }
    }
    d.car.placeAt(tr, s, d.lane);
    if (oncoming) d.car.heading += Math.PI;
    d.car.dyn.u = d.cruise * 0.9;
    d.car.nearMissArmed = true;
  }

  update(dt, ctx, player, focus = player) {
    if (!this.active) return;
    const tr = this.track;
    for (const d of this.drivers) {
      d.cruise = d.cruise || 15;
      const ds = tr.deltaS(focus.track.s, d.car.track.s);
      if (Math.abs(ds) > 520) this._respawn(d, focus.track.s);
      // update lane width as road changes
      const w = tr.width[d.car.track.index];
      d.lane = Math.sign(d.lane) * w * (Math.abs(d.lane) / w > 0.25 ? 0.375 : 0.125);
      d.update(dt, ctx);
    }
  }

  // near miss: player passes within a small lateral gap at speed without touching
  checkNearMiss(player, onNearMiss) {
    const tr = this.track;
    for (const c of this.cars) {
      const ds = tr.deltaS(player.track.s, c.track.s);
      const dl = Math.abs(c.track.lat - player.track.lat);
      const rel = Math.abs(player.dyn.u - c.dyn.u * (c.oncoming ? -1 : 1));
      if (Math.abs(ds) < 3 && dl < (player.dims.W + c.dims.W) / 2 + 1.3 && rel > 12 && c.nearMissArmed) {
        if (c.carHit > 0.5) { c.nearMissArmed = false; continue; }
        c.nearMissArmed = false;
        c._nmPending = true;
      }
      if (c._nmPending && ds < -6) {
        c._nmPending = false;
        if (c.carHit < 0.5) onNearMiss(c);
      }
      if (Math.abs(ds) > 40) { c.nearMissArmed = true; c._nmPending = false; c.carHit = 0; }
    }
  }
}

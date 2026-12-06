import { Vehicle } from '../vehicles/vehicle.js';
import { TRAFFIC_SHAPES } from '../vehicles/carData.js';
import * as THREE from 'three';
import { ZONES } from '../world/trackData.js';

import { repairCar } from '../vehicles/damage.js';

const CAR_SPEC = { mass: 1500, hp: 180, redline: 6200, idle: 800, gears: 6, vTop: 58, v1: 14, drive: 'FWD', frontW: 0.58, cgH: 0.55, mu: 1.0, brake: 1.0, cdA: 0.75, cl: 0, steer: 0.6, shift: 0.3 };
const JEEP_SPEC = { mass: 2200, hp: 110, redline: 4200, idle: 700, gears: 5, vTop: 30, v1: 8, drive: 'RWD', frontW: 0.47, cgH: 0.8, mu: 0.95, brake: 0.9, cdA: 1.6, cl: 0, steer: 0.5, shift: 0.45 };
const JEEP_SHAPE = { jeepney: true, L: 5.6, W: 1.95, wb: 3.6, R: 0.38 };
const JEEP_PAINTS = ['chrome', 'chrome', 'chrome', '#c21d1d', '#1f4e9c', '#0fa36b', '#f5c518', '#7b2cbf', '#e8e4da'];

const _p = { x: 0, z: 0 };
const _q2 = {};
const _q = {};
const _m4 = new THREE.Matrix4(), _q4 = new THREE.Quaternion(), _sc = new THREE.Vector3(), _pos = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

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
    for (let i = 0; i < 20; i++) {
      const def = TRAFFIC_SHAPES[i % TRAFFIC_SHAPES.length];
      const color = def.colors[Math.floor(Math.random() * def.colors.length)];
      const v = this._make({ shape: def.shape, spec: { ...CAR_SPEC }, paint: color, finish: 'gloss', wheel: 'deep', rim: '#9aa0a6', handling: 'arcade', detail: 0, name: 'Traffic' });
      v.kind = def.kind; v.paintCol = color;
      this.pool.push(v);
    }
    for (let i = 0; i < 9; i++) {
      const v = this._make({ shape: JEEP_SHAPE, spec: { ...JEEP_SPEC }, paint: JEEP_PAINTS[i % JEEP_PAINTS.length], handling: 'arcade', detail: i < 4 ? 1 : 0, name: 'Jeepney' });
      v.isJeepney = true; v.kind = 'jeepney'; v.paintCol = JEEP_PAINTS[i % JEEP_PAINTS.length];
      this.jeepPool.push(v);
    }
    this.active = false;
    this.agents = [];
    this.liteCars = []; // agents currently drawn as distant proxies (for the minimap)
    this._buildProxies(scene);
  }

  // Distant traffic: one instanced draw for every far car's body, one for
  // the jeepneys and one for all their lights, so the streets can be busy
  // without hundreds of full car models.
  _buildProxies(scene) {
    const MAX = (this.maxAgents = 160);
    const col = (g, c) => {
      const n = g.attributes.position.count, a = new Float32Array(n * 3), cc = new THREE.Color(c);
      for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g.toNonIndexed ? g.toNonIndexed() : g;
    };
    const box = (w, h, d, x, y, z, c) => col(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
    const merge = (parts) => {
      let n = 0; for (const g of parts) n += g.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), cl = new Float32Array(n * 3);
      let o = 0;
      for (const g of parts) {
        const gi = g.index ? g.toNonIndexed() : g;
        pos.set(gi.attributes.position.array, o * 3); nor.set(gi.attributes.normal.array, o * 3); cl.set(gi.attributes.color.array, o * 3);
        o += gi.attributes.position.count;
      }
      const m = new THREE.BufferGeometry();
      m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); m.setAttribute('color', new THREE.BufferAttribute(cl, 3));
      return m;
    };
    // unit car 4.8 x 1.84 x 1.46 (scaled per car); white parts take the paint
    const wheels = [];
    for (const [x, z] of [[-0.8, 1.4], [0.8, 1.4], [-0.8, -1.4], [0.8, -1.4]]) wheels.push(box(0.24, 0.62, 0.62, x, 0.31, z, '#151515'));
    const carG = merge([
      box(1.84, 0.5, 4.8, 0, 0.55, 0, '#ffffff'),
      box(1.6, 0.46, 2.3, 0, 1.03, -0.25, '#2a3038'),
      box(1.5, 0.06, 2.0, 0, 1.28, -0.3, '#ffffff'),
      ...wheels,
    ]);
    const jw = [];
    for (const [x, z] of [[-0.85, 1.9], [0.85, 1.9], [-0.85, -1.7], [0.85, -1.7]]) jw.push(box(0.26, 0.76, 0.76, x, 0.38, z, '#151515'));
    const jeepG = merge([
      box(1.9, 0.75, 5.6, 0, 0.85, 0, '#ffffff'),
      box(1.95, 0.55, 4.2, 0, 1.5, -0.5, '#20242a'),
      box(1.98, 0.12, 4.4, 0, 1.85, -0.5, '#ffffff'),
      box(1.7, 0.45, 1.1, 0, 1.35, 2.35, '#d8dde3'),
      ...jw,
    ]);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 });
    this.proxyCar = new THREE.InstancedMesh(carG, mat, MAX);
    this.proxyJeep = new THREE.InstancedMesh(jeepG, mat, MAX);
    // lights: unit car; front pair white, rear pair red
    const lq = [];
    for (const sx of [-0.62, 0.62]) {
      lq.push(col(new THREE.PlaneGeometry(0.34, 0.16).translate(sx, 0.7, 2.41), '#fff4d6'));
      lq.push(col(new THREE.PlaneGeometry(0.34, 0.16).rotateY(Math.PI).translate(sx, 0.72, -2.41), '#ff2a1a'));
    }
    const lightG = merge(lq.map((g) => { g.computeVertexNormals(); return g; }));
    this.lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
    this.proxyLight = new THREE.InstancedMesh(lightG, this.lightMat, MAX * 2);
    for (const m of [this.proxyCar, this.proxyJeep, this.proxyLight]) {
      m.frustumCulled = false; m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
    }
    this.proxyCar.setColorAt(0, new THREE.Color()); this.proxyJeep.setColorAt(0, new THREE.Color());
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
    for (const m of [this.proxyCar, this.proxyJeep, this.proxyLight]) { this.scene.remove(m); m.geometry.dispose(); m.dispose?.(); }
    this.pool = []; this.jeepPool = [];
  }

  // count: how many full cars may be near you at once (they are the ones
  // you can hit); far: how many lightweight cars fill the streets beyond.
  start(count, playerS, focus = null, far = 0) {
    this.stop();
    for (const c of [...this.pool, ...this.jeepPool]) if (c.stolen || c._nav) { c.stolen = false; if (c._nav) c.nav = c._nav; c.free = false; c.isPlayer = false; c.parkedCar = false; }
    this.active = true;
    const f = focus ? { x: focus.x, z: focus.z } : this.track.pointAt(playerS, 0, {});
    const nJ = Math.min(this.jeepPool.length, Math.round(count * 0.45));
    const nC = Math.min(this.pool.length, count);
    this.freeCars = this.pool.slice(0, nC);
    this.freeJeeps = this.jeepPool.slice(0, nJ);
    const total = Math.min(this.maxAgents, nC + nJ + far);
    const jeepShare = (nJ / Math.max(1, nC + nJ)) * 0.8;
    for (let k = 0; k < total; k++) {
      const jeep = Math.random() < jeepShare;
      const def = TRAFFIC_SHAPES[Math.floor(Math.random() * TRAFFIC_SHAPES.length)];
      const proxy = {
        x: 0, y: 0, z: 0, heading: 0, isLite: true, isJeepney: jeep,
        dims: jeep ? { L: 5.6, W: 1.95, H: 2.2 } : { L: def.shape.L, W: def.shape.W, H: def.shape.roofY },
        dyn: { u: 0, r: 0, speed: 0 }, input: { throttle: 0, brake: 0, steer: 0 }, indicator: 0,
        nav: { road: null, i: 0 },
        kind: jeep ? 'jeepney' : def.kind,
        color: new THREE.Color(jeep ? JEEP_PAINTS[k % JEEP_PAINTS.length].replace('chrome', '#c9ced6') : def.colors[Math.floor(Math.random() * def.colors.length)]),
      };
      const ag = { proxy, full: null };
      ag.driver = new NetDriver(proxy, this);
      this.agents.push(ag);
    }
    // the closest ones first get the full cars
    for (const ag of this.agents) this._place(ag, f, 20, 400, true);
    this._assign(f, true);
  }

  stop() {
    for (const ag of this.agents) if (ag.full) ag.full.root.visible = false;
    for (const c of [...this.pool, ...this.jeepPool]) c.root.visible = false;
    this.agents = [];
    this.cars = []; this.drivers = []; this.liteCars = [];
    this.active = false;
    if (this.proxyCar) { this.proxyCar.count = 0; this.proxyJeep.count = 0; this.proxyLight.count = 0; }
  }

  // the player takes this car: it leaves traffic for good (until the session ends)
  claim(car) {
    const k = this.agents.findIndex((a) => a.full === car);
    if (k < 0) return false;
    this.agents.splice(k, 1);
    car.stolen = true; car._nav = car.nav; car.nav = null; car.free = true;
    car.indicator = 0;
    this.cars = this.cars.filter((c) => c !== car);
    this.drivers = this.agents.filter((ag) => ag.full).map((ag) => ag.driver);
    return true;
  }
  // a stolen car the player has left behind goes back to the pool
  unclaim(car) {
    if (!car.stolen) return;
    car.stolen = false; car.nav = car._nav || car.nav; car.free = false; car.isPlayer = false; car.parkedCar = false;
    car.root.visible = false;
    (car.isJeepney ? this.freeJeeps : this.freeCars).push(car);
  }

  // Put an agent (as a far proxy) on the street map within a ring around
  // the focus, mostly on highways and avenues.
  _place(ag, focus, rMin, rMax, initial = false) {
    if (ag.full) this._release(ag);
    const net = this.net, d = ag.driver, car = ag.proxy;
    const W = [1, 1, 0.6, 0.3, 0.05, 0.015, 0.4];
    for (let tries = 0; tries < 70; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = rMin + Math.random() * (rMax - rMin); // denser close in
      const n = net.nearest(focus.x + Math.cos(a) * r, focus.z + Math.sin(a) * r, 2);
      if (!n || n.dist > 40) continue;
      const rd = n.road;
      if (rd.carpark) continue;
      if (!rd.closed && (n.i < 8 || n.i > rd.N - 9)) continue;
      if (rd.loop && this.track.zone[n.i] === ZONES.tunnel.id) continue;
      if (net.city && tries < 55 && Math.random() > (rd.cls !== undefined ? W[rd.cls] ?? 0.1 : 0.5)) continue;
      let dir = rd.oneway ? 1 : Math.random() < 0.5 ? 1 : -1;
      if (!d._wayOn(rd, n.i, dir)) { if (rd.oneway || !d._wayOn(rd, n.i, -dir)) continue; dir = -dir; }
      d.setRoad(rd, n.i, dir, Math.floor(Math.random() * 4));
      const lat = d.lat(n.i);
      const x = rd.px[n.i] + rd.rx[n.i] * lat, z = rd.pz[n.i] + rd.rz[n.i] * lat;
      // new arrivals appear out of sight when possible (no popping in ahead of you)
      if (!initial && tries < 60 && this._seen(x, z)) continue;
      let clear = true;
      for (const o of this.agents) {
        if (o === ag || !o.proxy.nav.road) continue;
        const c = o.full || o.proxy;
        if ((c.x - x) ** 2 + (c.z - z) ** 2 < 100) { clear = false; break; }
      }
      if (!clear) continue;
      car.x = x; car.z = z; car.y = rd.py[n.i];
      car.heading = Math.atan2(rd.tx[n.i] * dir, rd.tz[n.i] * dir);
      car.dyn.u = d.cruise * (initial ? 0.6 + Math.random() * 0.4 : 0.85);
      d.stuck = 0; d.stopT = 0;
      return true;
    }
    return false;
  }

  // a near agent takes over a full car (so it can be hit and has detail)
  _attach(ag) {
    const p = ag.proxy, list = p.isJeepney ? this.freeJeeps : this.freeCars;
    if (!list.length) return false;
    let k = list.findIndex((v) => v.kind === p.kind);
    if (k < 0) k = 0;
    const car = list.splice(k, 1)[0];
    if (car.damage) repairCar(car);
    if (!p.isJeepney && car.model && car.model.mats && car.model.mats.paint) car.model.mats.paint.color.copy(p.color);
    else p.color.set(String(car.paintCol).replace('chrome', '#c9ced6'));
    p.kind = car.kind;
    const rd = p.nav.road;
    car.nav.road = rd; car.nav.i = p.nav.i;
    car.x = p.x; car.z = p.z; car.y = p.y; car.heading = p.heading;
    car.dyn.reset(); car.dyn.u = p.dyn.u;
    if (rd.loop) this.track.project(car.x, car.z, p.nav.i, car.track);
    else { car.track.lat = 1e3; car.track.grade = 0; }
    car.pitch = car.roll = car.pitchV = car.rollV = 0;
    car.nearMissArmed = true;
    car.carHit = 0; ag.driver._hit = 0; ag.driver.rec = null;
    car.root.visible = true;
    ag.full = car; ag.driver.car = car; ag.driver.jeep = !!car.isJeepney;
    return true;
  }

  // ...and gives it back when it is far away again
  _release(ag) {
    const car = ag.full, p = ag.proxy;
    p.x = car.x; p.z = car.z; p.y = car.y; p.heading = car.heading;
    p.dyn.u = Math.max(0, car.dyn.u);
    p.nav.road = car.nav.road; p.nav.i = car.nav.i;
    car.root.visible = false;
    ag.driver.rec = null; ag.driver._hit = 0;
    (car.isJeepney ? this.freeJeeps : this.freeCars).push(car);
    ag.full = null; ag.driver.car = p; ag.driver.jeep = p.isJeepney;
  }

  _assign(focus, initial = false) {
    const d2 = (ag) => { const c = ag.full || ag.proxy; return (c.x - focus.x) ** 2 + (c.z - focus.z) ** 2; };
    for (const ag of this.agents) if (ag.full && d2(ag) > 175 * 175) this._release(ag);
    const near = this.agents.filter((ag) => !ag.full && ag.proxy.nav.road && d2(ag) < (initial ? 160 : 135) ** 2);
    near.sort((a, b) => d2(a) - d2(b));
    for (const ag of near) this._attach(ag);
    this.cars = this.agents.filter((ag) => ag.full).map((ag) => ag.full);
    this.drivers = this.agents.filter((ag) => ag.full).map((ag) => ag.driver);
  }

  update(dt, ctx, player, focus = player) {
    if (!this.active) return;
    this._assignT = (this._assignT || 0) - dt;
    if (this._assignT <= 0) { this._assignT = 0.25; this._assign(focus); }
    const lite = (this.liteCars = []);
    for (const ag of this.agents) if (!ag.full) lite.push(ag.proxy);
    const all = { ...ctx, cars: lite.length ? [...ctx.cars, ...lite] : ctx.cars };
    for (const ag of this.agents) {
      const d = ag.driver, c = ag.full || ag.proxy;
      const far = Math.hypot(c.x - focus.x, c.z - focus.z);
      // recycle cars that are far away, or stuck / at a dead end, but only out of sight
      const hidden = !this._seen(c.x, c.z);
      if (far > 440 || (hidden && ((d.dead && far > 60) || (d.stuck > 8 && far > 25)))) { this._place(ag, focus, 230, 420); continue; }
      d.update(dt, all);
      if (!ag.full) this._liteStep(ag, dt);
    }
    this._drawProxies();
  }

  // roughly in the camera's view?
  _seen(x, z) {
    const cam = this.cam;
    if (!cam) return false;
    const e = cam.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1;
    const dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz);
    return d < 700 && -(dx * e[8] + dz * e[10]) / l > d * 0.45 - 8;
  }

  // kinematic driving for a far car: speed from the driver's pedals, steer
  // straight at its lane target, height from the road
  _liteStep(ag, dt) {
    const p = ag.proxy, d = ag.driver, inp = p.input;
    const acc = inp.throttle * (p.isJeepney ? 4 : 6) - inp.brake * 8;
    p.dyn.u = Math.max(0, p.dyn.u + acc * dt);
    if (inp.brake > 0.5 && p.dyn.u < 0.5) p.dyn.u = 0;
    p.dyn.speed = p.dyn.u;
    const t = d._target(4 + p.dyn.u * 0.35, _p);
    const dx = t.x - p.x, dz = t.z - p.z;
    if (dx * dx + dz * dz > 0.01) {
      let dh = Math.atan2(dx, dz) - p.heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      p.heading += dh * Math.min(1, dt * 6);
    }
    p.x += Math.sin(p.heading) * p.dyn.u * dt;
    p.z += Math.cos(p.heading) * p.dyn.u * dt;
    const q = this.net.local(p.nav.road, p.nav.i, p.x, p.z, _q, 3);
    p.nav.i = q.i;
    p.y += (q.y - p.y) * Math.min(1, dt * 10);
  }

  _drawProxies() {
    let nc = 0, nj = 0, nl = 0;
    for (const p of this.liteCars) {
      const L = p.dims.L, s = p.isJeepney ? 1 : L / 4.8;
      _q4.setFromAxisAngle(_up, p.heading);
      _sc.set(p.isJeepney ? 1 : p.dims.W / 1.84, p.isJeepney ? 1 : p.dims.H / 1.46, s);
      _pos.set(p.x, p.y, p.z);
      _m4.compose(_pos, _q4, _sc);
      if (p.isJeepney) { this.proxyJeep.setMatrixAt(nj, _m4); this.proxyJeep.setColorAt(nj++, p.color); }
      else { this.proxyCar.setMatrixAt(nc, _m4); this.proxyCar.setColorAt(nc++, p.color); }
      if (p.isJeepney) { _sc.set(1.05, 1.25, 5.6 / 4.8); _m4.compose(_pos, _q4, _sc); }
      this.proxyLight.setMatrixAt(nl++, _m4);
    }
    this.proxyCar.count = nc; this.proxyJeep.count = nj; this.proxyLight.count = nl;
    for (const m of [this.proxyCar, this.proxyJeep, this.proxyLight]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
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
    this.laneF = laneK; // lane position, eased toward laneK during a lane change
    this.lc = 0; // lane-change indicator side while moving across
    this.plan = null; // { link, b, j, dir }
    this.decided = new Set(); // links already decided on (taken or passed by)
    this.dead = false;
    this.pass = null; this.pLat = null;
    if (rd !== this._relaxRd) { this.relax = false; this._relaxRd = rd; }
    if (this.ut && this.ut.dir !== dir) this.ut = null;
    const w = rd.width[i];
    const CLS = [21, 16, 14, 12, 9, 7, 12];
    const base = rd.loop ? (this.track.zone[i] === ZONES.highway.id ? 24 : 17) : rd.cls !== undefined ? CLS[rd.cls] : w >= 15 ? 15 : w >= 12 ? 13 : 10.5;
    this.cruise = (base + Math.random() * 3) * (this.jeep ? 0.82 : 1);
  }

  // lateral offset on the road for our lane (keep right): wide roads get a
  // lane per ~3.4 m; laneK counts from the inside lane, jeepneys keep to
  // the kerb lane
  lat(i, rd = this.car.nav.road, dir = this.dir) {
    if (this.pLat != null && rd === this.car.nav.road) return this.pLat; // going round something
    const w = rd.width[i];
    const kk = rd === this.car.nav.road && this.laneF !== undefined ? this.laneF : this.laneK;
    if (rd.oneway) {
      const n = Math.max(1, Math.round(w / 3.4));
      const k = this.jeep ? n - 1 : Math.min(n - 1, kk);
      return (-0.5 + (k + 0.5) / n) * w * 0.94;
    }
    const n = Math.max(1, Math.round(w / 2 / 3.4));
    const k = this.jeep ? n - 1 : Math.min(n - 1, kk);
    return ((k + 0.5) / n) * w * 0.5 * 0.95 * dir;
  }

  // samples ahead (in our direction) from i to j on road rd
  _ahead(rd, i, j, dir) {
    let d = (j - i) * dir;
    if (rd.closed) { d = ((d % rd.N) + rd.N) % rd.N; if (d > rd.N / 2) d -= rd.N; }
    return d;
  }

  // where we could go at a link: 1 / -1 along road b, legally
  _opts(l) {
    const b = this.net.roads[l.b], m = this.net.city ? 4 : 14, o = [];
    if (b.closed || l.j < b.N - 1 - m) o.push(1);
    if ((!b.oneway || this.relax) && (b.closed || l.j > m)) o.push(-1);
    return o;
  }

  _choose(rd, i) {
    // the nearest junction ahead within ~70 m that leads somewhere (several
    // roads can meet at the same point: each is weighed in turn)
    const maxS = Math.ceil(70 / rd.step);
    let best = null, bd = 1e9, opts = null;
    for (let k = 0; k < rd.links.length; k++) {
      if (this.decided.has(k)) continue;
      const l = rd.links[k];
      const a = this._ahead(rd, i, l.i, this.dir);
      if (!(a > 2 && a < maxS && a < bd)) continue;
      const o = this._opts(l);
      if (!o.length) { this.decided.add(k); continue; } // a one-way street the wrong way, or a stub
      bd = a; best = k; opts = o;
    }
    if (best === null) return;
    this.decided.add(best);
    const l = rd.links[best];
    // must turn when it's the last way on before our road ends
    const ending = !rd.closed && !this._wayOn(rd, l.i, this.dir);
    if (!ending && Math.random() > 0.4) return;
    this.plan = { link: l, b: this.net.roads[l.b], j: l.j, dir: opts[Math.floor(Math.random() * opts.length)] };
  }

  // can a car heading dir from sample i on rd get anywhere (a closed loop, or
  // a junction ahead with a legal way on)?
  _wayOn(rd, i, dir) {
    if (rd.closed) return true;
    for (const l of rd.links) if ((l.i - i) * dir > 2 && this._opts(l).length) return true;
    return false;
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
    const car = this.car;
    // just been hit: stop, then straighten back into the lane and carry on
    const hit = car.carHit || 0;
    if (hit > (this._hit || 0) + 1.5) this.rec = { t: 0, u: 0, wait: 0, goal: null };
    this._hit = hit;
    if (this.rec && this._recover(dt, ctx)) { this.why = 'rec'; return; }
    if (this.ut) {
      if (car.isLite) this._utDone(); // out of sight: just turned round
      else { this._uturn(dt); return; }
    }
    // lost track of where on the road we are (thrown clear, shuffled): find it again
    if (!car.isLite && car.nav.road && (car.x - car.nav.road.px[car.nav.i]) ** 2 + (car.z - car.nav.road.pz[car.nav.i]) ** 2 > 400) {
      const r0 = car.nav.road; let bi = car.nav.i, bd = 1e18;
      for (let k = 0; k < r0.N; k++) { const d = (r0.px[k] - car.x) ** 2 + (r0.pz[k] - car.z) ** 2; if (d < bd) { bd = d; bi = k; } }
      if (bd < 400) car.nav.i = bi;
      else {
        const n = this.net.nearest(car.x, car.z, 1, -1, _q2, true);
        if (n && n.road && !n.road.loop) {
          const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
          const dir = n.road.oneway ? 1 : (n.road.tx[n.i] * fx + n.road.tz[n.i] * fz >= 0 ? 1 : -1);
          this.setRoad(n.road, n.i, dir, this.laneK); this.plan = null; this.dead = false;
        } else car.nav.i = bi;
      }
    }
    const nav = car.nav, rd = nav.road, i = nav.i;
    const speed = car.dyn.u;
    // reached the planned junction: carry on along the new road
    if (this.plan && this._ahead(rd, i, this.plan.link.i, this.dir) <= 1) {
      const p = this.plan;
      const lk = this.laneK;
      this.setRoad(p.b, p.j, p.dir, lk);
      // don't immediately re-take the link we arrived through
      const back = p.b.links.findIndex((l) => l.b === rd.id && Math.abs(l.j - p.link.i) < 6);
      if (back >= 0) this.decided.add(back);
    } else if (!this.plan) this._choose(rd, i);
    // end of a dead-end street
    if (!rd.closed && !this.plan && (this.dir > 0 ? rd.N - 1 - i : i) < 8) {
      // at the end of the road: any legal way on right here (a junction we
      // were already level with when we got here counts too)
      let ex = null;
      for (const l of rd.links) {
        const a = this._ahead(rd, i, l.i, this.dir);
        if (a < -2 || a > 10) continue;
        const o = this._opts(l);
        if (o.length) { ex = { link: l, b: this.net.roads[l.b], j: l.j, dir: o[Math.floor(Math.random() * o.length)] }; if (Math.random() < 0.5) break; }
      }
      if (ex) this.plan = ex; else this.dead = true;
    }
    // stopped at the dead end: turn round and head back the way we came
    if (this.dead && speed < 0.8) {
      this.deadT = (this.deadT || 0) + dt;
      if (this.deadT > 1.2) {
        this.deadT = 0;
        // turn round: a U-turn, or a three-point turn where it's too narrow
        // nowhere legal to go back that way either (a one-way stub): head out any way at all
        if (!this._wayOn(rd, i, -this.dir)) this.relax = true;
        if (car.isLite) this.setRoad(rd, i, -this.dir, this.laneK);
        else { (this.sys._ut ||= { start: 0, done: 0, gaveUp: 0, maxT: 0 }).start++; this.ut = { h: car.heading + Math.PI, ph: 1, next: 1, t: 0, pt: 0, dir: -this.dir }; this._uturn(dt); }
        return;
      }
    } else this.deadT = 0;

    // shorter look-ahead near a turn so cars don't cut across the corner
    const la = (this.plan ? 3.5 : 5) + Math.max(0, speed) * (this.plan ? 0.3 : 0.42);
    this._target(la, _p);
    const dx = _p.x - car.x, dz = _p.z - car.z;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const fwd = dx * fx + dz * fz, left = dx * fz - dz * fx;
    const ang = Math.atan2(left, Math.max(0.1, fwd));
    car.input.steer = Math.max(-1, Math.min(1, -ang * 2.2 + car.dyn.r * 0.05));

    // target speed: road curvature ahead, planned turn, cars in front
    let vt = this.dead ? 0 : this.cruise; this.why = this.dead ? 'dead' : 'free';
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
    this._stopD = 1e9;
    // traffic lights: stop at the line on red, and on amber when there's room
    if (rd.stops && this.net.sigState) {
      const half = car.dims.L * 0.5;
      // how far past sample i the car's centre is, along our direction
      const along = ((car.x - rd.px[i]) * rd.tx[i] + (car.z - rd.pz[i]) * rd.tz[i]) * this.dir;
      let best = null, bd = 1e9;
      for (const st of rd.stops) {
        if (st.dir !== this.dir) continue;
        const d = (rd.s[st.i] - rd.s[i]) * this.dir - along - half;
        if (d > -2.5 && d < 70 && d < bd) { bd = d; best = st; }
      }
      this.redStop = false;
      this._stopD = bd;
      if (best) {
        const s = this.net.sigState(best.sig, best.ph);
        const brakeD = speed * speed / (2 * 3.2);
        // too close to stop when it turned amber: carry on through
        if (s === 1 && bd <= brakeD + 2 && speed > 3) this.commit = best;
        if (s === 0) this.commit = null;
        if (best !== this.commit && (s === 2 ? bd > (speed < 2 ? -2.5 : -0.2) : s === 1 && bd > brakeD + 2)) {
          const room = Math.max(0, bd - 0.9);
          vt = Math.min(vt, Math.sqrt(2 * 2.6 * room), room * 1.1);
          this.redStop = true; if (vt < 1) this.why = 'red';
        }
      }
    }
    let gap = 1e9, gapSpeed = 0, gapObj = null;
    if (this.ignoreT > 0) this.ignoreT -= dt; else this.ignore = null;
    const list = ctx.peds ? [...ctx.cars, ...ctx.peds] : ctx.cars;
    for (const o of list) {
      if (o === car || o === this.ignore || (this.pass && o === this.pass.car)) continue;
      const ox = o.x - car.x, oz = o.z - car.z;
      const ds = ox * fx + oz * fz;
      if (ds <= 0 || ds > 40) continue;
      const dl = Math.abs(ox * fz - oz * fx);
      if (dl > (o.isPed ? 2.4 : 2.1) + ds * 0.02) continue;
      if (o.isPed) { gap = Math.min(gap, ds - 2); gapSpeed = 0; continue; }
      const ou = (o.dyn.u || 0) * (Math.sin(o.heading) * fx + Math.cos(o.heading) * fz);
      const hc = Math.cos(o.heading - car.heading);
      if (hc < -0.5) {
        // oncoming: only a hazard if it's actually in our lane (on a bend the
        // cone sweeps over the other lane)
        const olat = (o.x - rd.px[i]) * rd.rx[i] + (o.z - rd.pz[i]) * rd.rz[i];
        if (Math.abs(olat - this.lat(i)) > ((o.dims?.W || 1.9) + car.dims.W) * 0.5 + 0.3) continue;
      } else if (hc < 0.8 && Math.abs(o.dyn.u || 0) > 2.5 && ds > 9) continue; // crossing and moving: it'll be gone by the time we get there
      if (ds < gap) { gap = ds; gapSpeed = ou; gapObj = o; this._gw = hc > 0.8 ? 'car-same' : hc < -0.5 ? 'car-onc' : 'car-cross'; }
    }
    this._go = gapObj; const L = (car.dims.L + 4) * 0.5 + 3;
    if (gap < 40) { const v2 = Math.max(0, gapSpeed) + (gap - L - 3) * 0.45; if (v2 < vt && v2 < 1) this.why = gapObj ? this._gw + (gapObj.isPlayer || gapObj === this.sys._player ? '-PLAYER' : '') + (gapObj.isLite ? '-lite' : '') : 'ped'; vt = Math.min(vt, v2); }
    // held up by a car across our path or coming the other way (a junction
    // standoff): after a few seconds, go anyway
    if (gapObj && speed < 0.8 && gap < 14 && !this.redStop && Math.cos(gapObj.heading - car.heading) < 0.7) {
      this.xWait = (this.xWait || 0) + dt;
      if (this.xWait > 1.5) { this.ignore = gapObj; this.ignoreT = 4; this.xWait = 0; }
    } else this.xWait = 0;
    // stuck behind a car that isn't moving (parked, crashed, the player
    // sitting there): after a few seconds, pull out round it
    if (!this.pass && gapObj && gap < 14 && Math.abs(gapObj.dyn?.u || 0) < 0.5 && speed < 0.6 && !this.redStop) {
      this.blockT = (this.blockT || 0) + dt;
      if (this.blockT > 4) {
        this.blockT = 0;
        const ii = car.nav.i;
        const olat = (gapObj.x - rd.px[ii]) * rd.rx[ii] + (gapObj.z - rd.pz[ii]) * rd.rz[ii];
        const mine = this.lat(ii);
        const side = Math.sign(olat - mine) || -Math.sign(mine) || 1;
        const tgt = olat - side * ((gapObj.dims?.W || 1.9) * 0.5 + car.dims.W * 0.5 + 0.8);
        const hw = rd.width[ii] * 0.5;
        if (Math.abs(tgt) < hw + 0.5) this.pass = { car: gapObj, t: 0, tgt, cur: mine };
      }
    } else if (!this.pass) this.blockT = 0;
    if (this.pass) {
      const P = this.pass, c = P.car;
      P.t += dt;
      const behind = (c.x - car.x) * fx + (c.z - car.z) * fz < -((c.dims?.L || 4.5) * 0.5 + car.dims.L * 0.5 + 2);
      const done = behind || P.t > 12;
      this.pLat = null;
      const home = this.lat(car.nav.i);
      const want = done ? home : P.tgt;
      P.cur += Math.sign(want - P.cur) * Math.min(Math.abs(want - P.cur), dt * 1.6);
      if (done && Math.abs(P.cur - home) < 0.1) { this.pass = null; this.pLat = null; }
      else { this.pLat = P.cur; vt = Math.min(vt, done ? vt : 6); }
    }
    this._laneChange(dt, ctx, speed, gap, gapSpeed, this._stopD < 35);
    // jeepneys pull over now and then to load passengers
    if (this.jeep) {
      this.nextStop -= Math.max(0, speed) * dt;
      if (this.nextStop <= 0 && !this.plan) { this.stopT = 3 + Math.random() * 4; this.nextStop = 220 + Math.random() * 380; }
      if (this.stopT > 0) { this.stopT -= dt; vt = 0; car.indicator = 1; } else car.indicator = 0;
    } else car.indicator = this.lc ? this.lc : this.plan ? Math.sign(this._turnSide()) : 0;
    vt = Math.max(0, vt);
    this._vt = vt; const err = vt - speed;
    car.input.throttle = err > 0 ? Math.min(this.jeep ? 0.8 : 0.6, err * 0.3) : 0;
    car.input.brake = err < -0.6 ? Math.max(Math.min(1, -err * 0.25), vt < 0.3 ? 0.7 : 0) : 0;
    car.input.handbrake = false;
    // stopped and waiting: on the handbrake (a held brake pedal at a
    // standstill engages reverse and the car creeps backwards)
    if (vt < 0.3 && Math.abs(speed) < 1.2) { car.input.brake = 0; car.input.throttle = 0; car.input.handbrake = true; }
    // stuck (blocked or wedged) counter
    if (speed < 0.6 && vt > 2) this.stuck += dt; else if (speed > 2) this.stuck = 0;
    if (this.dead) this.stuck += dt;
    // wedged (nose into a post, a kerb or another car in a tight turn): back
    // up a car length on opposite lock, then pull forward again
    const inp = car.input;
    if (speed > 4) this.bkN = 0;
    if (this.bk) {
      const B = this.bk;
      B.t += dt;
      inp.throttle = 0; inp.handbrake = false; inp.steer = B.s;
      inp.brake = speed < -1.6 ? 0 : 0.6; // (held at a stop, the brake selects reverse)
      this.why = 'back';
      if (B.t > 2 || (B.t > 0.8 && Math.hypot(car.x - B.x, car.z - B.z) > 2.5)) { this.bk = null; this.stuck = 0; }
    } else if (this.stuck > 2 && !this.dead && !this.ut && !car.isLite) {
      this.stuck = 0;
      this.bkN = (this.bkN || 0) + 1;
      if (this.bkN > 3) { this.bkN = 0; this.rec = { t: 0, u: 0, wait: 0, goal: null }; } // still stuck: shuffle clear
      else this.bk = { t: 0, s: -(Math.sign(inp.steer) || 1), x: car.x, z: car.z };
    }
  }

  lanes(i, rd = this.car.nav.road) {
    const w = rd.width[i];
    return Math.max(1, Math.round(rd.oneway ? w / 3.4 : w / 2 / 3.4));
  }

  // move over a lane when stuck behind something slow, to line up for a
  // planned turn, or now and then just because; only when the target lane
  // is clear beside and behind
  _laneChange(dt, ctx, speed, gap, gapSpeed, nearStop) {
    const car = this.car, rd = car.nav.road, i = car.nav.i;
    this.lcCool = (this.lcCool || 0) - dt;
    // ease across (about 2.4 s for a lane)
    if (this.laneF !== this.laneK) {
      const d = this.laneK - this.laneF;
      this.laneF += Math.sign(d) * Math.min(Math.abs(d), dt / 2.4);
      this.lc = Math.sign(d);
      if (this.laneF === this.laneK) this.lcHold = 0.8;
      return;
    }
    if (this.lcHold > 0) { this.lcHold -= dt; if (this.lcHold <= 0) this.lc = 0; } else this.lc = 0;
    if (this.jeep || this.lcCool > 0 || speed < 3 || nearStop || rd.junction[i]) return;
    const n = this.lanes(i);
    if (n < 2) return;
    // the lane must carry on for a while
    const i2 = Math.max(0, Math.min(rd.N - 1, i + this.dir * Math.round(45 / rd.step)));
    if (this.lanes(i2) < n || (!rd.closed && (this.dir > 0 ? rd.N - 1 - i : i) * rd.step < 50)) return;
    const k = Math.min(n - 1, this.laneK);
    let want = k;
    let planD = 1e9;
    if (this.plan) planD = this._ahead(rd, i, this.plan.link.i, this.dir) * rd.step;
    if (this.plan && planD > 28) {
      const side = this._turnSide();
      if (side > 0 && k < n - 1) want = k + 1; // right turn: kerb lane
      else if (side < 0 && k > 0) want = k - 1; // left turn: inside lane
    }
    if (want === k && planD > 40) {
      if (gap < 28 && gapSpeed < Math.min(this.cruise * 0.75, speed + 1)) want = k > 0 && (k === n - 1 || Math.random() < 0.6) ? k - 1 : k + 1;
      else if (Math.random() < dt / 35) want = k > 0 && (k === n - 1 || Math.random() < 0.5) ? k - 1 : k + 1;
    }
    want = Math.max(0, Math.min(n - 1, want));
    if (want === k) return;
    // is the target lane clear?
    const save = this.laneF;
    this.laneF = want;
    const lt = this.lat(i);
    this.laneF = save;
    const fx = rd.tx[i] * this.dir, fz = rd.tz[i] * this.dir;
    const ahead = Math.max(16, speed * 1.4);
    for (const o of ctx.cars) {
      if (o === car) continue;
      const ox = o.x - rd.px[i], oz = o.z - rd.pz[i];
      const olat = ox * rd.rx[i] + oz * rd.rz[i];
      if (Math.abs(olat - lt) > 2.3) continue;
      const ds = (o.x - car.x) * fx + (o.z - car.z) * fz;
      const ou = (o.dyn && o.dyn.u) || 0;
      if (ds > -10 && ds < ahead) { this.lcCool = 1.5; return; }
      if (ds <= -10 && ds > -35 && ou > speed + 2) { this.lcCool = 1.5; return; }
    }
    this.laneK = want;
    this.laneF = k;
    this.lcCool = 7 + Math.random() * 8;
  }

  // a U-turn / three-point turn, driven on the pedals and the wheel: forward
  // on full left lock (we keep right, so the road opens to the left) until
  // the nose nears the kerb, back up on right lock until the tail nears the
  // other kerb, and again, until we face back the way we came
  _uturn(dt) {
    const car = this.car, u = this.ut, rd = car.nav.road, inp = car.input;
    u.t += dt; u.pt += dt;
    const speed = car.dyn.u;
    inp.handbrake = false;
    car.indicator = -1;
    let e = u.h - car.heading; e = Math.atan2(Math.sin(e), Math.cos(e));
    if (Math.abs(e) < 0.3 && speed > -0.3) { const S = this.sys._ut; if (S) { S.done++; S.maxT = Math.max(S.maxT, u.t); } this._utDone(); return; }
    if (u.t > 13) { if (this.sys._ut) this.sys._ut.gaveUp++; this._utDone(); this.rec = { t: 0.8, u: 0, wait: 0, goal: null }; return; } // give up: shuffle round
    const q = this.net.local(rd, car.nav.i, car.x, car.z, _q, 4);
    car.nav.i = q.i;
    const i = q.i, half = rd.width[i] * 0.5 + Math.min(rd.walk || 0, 2) * 0.7; // (over the kerb a little, as people do)
    const lat = (x, z) => (x - rd.px[i]) * rd.rx[i] + (z - rd.pz[i]) * rd.rz[i];
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading), L2 = car.dims.L * 0.5 + 0.5;
    const c = lat(car.x, car.z);
    if (u.ph === 0) {
      // stop before changing direction
      inp.steer = u.next === 1 ? -1 : 1;
      if (speed > 0.25) { inp.throttle = 0; inp.brake = 1; }
      else if (speed < -0.25) { inp.brake = 0; inp.throttle = 0.7; } // (in reverse the throttle brakes)
      else { u.ph = u.next; u.pt = 0; }
      return;
    }
    if (u.ph === 1) {
      // forward, full left lock, at walking pace
      inp.steer = -1;
      inp.brake = speed > 2.6 ? 0.5 : 0;
      inp.throttle = speed < 2.8 ? 0.5 : 0;
      const n = lat(car.x + fx * L2, car.z + fz * L2);
      if ((Math.abs(n) > half - 0.3 && Math.abs(n) > Math.abs(c)) || u.pt > 6 || (u.pt > 1.5 && speed < 0.2)) { u.ph = 0; u.next = 2; }
    } else {
      // reverse on right lock (holding the brake at a stop selects reverse)
      inp.steer = 1;
      inp.throttle = 0;
      inp.brake = speed < -2 ? 0 : 0.55;
      const b = lat(car.x - fx * L2, car.z - fz * L2);
      if ((Math.abs(b) > half - 0.3 && Math.abs(b) > Math.abs(c) && u.pt > 0.6) || u.pt > 4.5 || (u.pt > 1.8 && speed > -0.2)) { u.ph = 0; u.next = 1; }
    }
  }

  _utDone() {
    const car = this.car, u = this.ut, rd = car.nav.road;
    this.ut = null;
    const q = this.net.local(rd, car.nav.i, car.x, car.z, _q, 6);
    this.setRoad(rd, q.i, u.dir, this.laneK);
    this.stuck = 0;
    car.indicator = 0;
  }

  // returns true while recovering (it drives the car itself)
  _recover(dt, ctx) {
    const car = this.car, r = this.rec, rd = car.nav.road, inp = car.input;
    r.t += dt;
    inp.throttle = 0; inp.steer = 0; inp.handbrake = false; inp.brake = 1;
    car.indicator = 0;
    if (!rd) { this.rec = null; return false; }
    if (r.t < 0.8) return true; // come to a stop
    if (!r.goal) {
      // our lane, a few metres on from where we ended up
      let bi = 0, bd = 1e9;
      for (let k = 0; k < rd.N; k++) { const d = (rd.px[k] - car.x) ** 2 + (rd.pz[k] - car.z) ** 2; if (d < bd) { bd = d; bi = k; } }
      const i = Math.max(0, Math.min(rd.N - 1, bi + this.dir * Math.max(1, Math.round(2.5 / rd.step))));
      const lt = this.lat(i);
      const g = { x: rd.px[i] + rd.rx[i] * lt, z: rd.pz[i] + rd.rz[i] * lt, h: Math.atan2(rd.tx[i] * this.dir, rd.tz[i] * this.dir), x0: car.x, z0: car.z, h0: car.heading, i };
      const dist = Math.hypot(g.x - car.x, g.z - car.z);
      let dh = g.h - car.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      if (dist < 1.2 && Math.abs(dh) < 0.3) { this.rec = null; return false; } // still fine: just drive on
      if (dist > 14) { this.rec = null; this.stuck = 99; return false; } // thrown far: cleared away once out of sight
      g.dh = dh;
      r.goal = g;
    }
    const g = r.goal;
    // wait while another car sits where we want to be
    for (const o of ctx.cars) {
      if (o === car || !o.dims) continue;
      if ((o.x - g.x) ** 2 + (o.z - g.z) ** 2 < 3.2 * 3.2 && (o.x - car.x) ** 2 + (o.z - car.z) ** 2 > 1) {
        r.wait += dt;
        if (r.wait > 5) { this.rec = null; this.stuck = 99; }
        return true;
      }
    }
    // ease back into the lane
    r.u = Math.min(1, r.u + dt / 1.3);
    const e = r.u * r.u * (3 - 2 * r.u);
    car.x = g.x0 + (g.x - g.x0) * e; car.z = g.z0 + (g.z - g.z0) * e;
    car.heading = g.h0 + g.dh * e;
    car.dyn.u = 0; car.dyn.v = 0; car.dyn.r = 0;
    if (r.u >= 1) { car.nav.i = g.i; this.rec = null; this.stuck = 0; car.dyn.u = 1.5; inp.brake = 0; }
    return true;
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

import * as THREE from 'three';
import { buildCar } from './carModel.js';
import { damageCar } from './damage.js';
import { VehicleDynamics } from './vehiclePhysics.js';
import { buildJeepney } from './jeepney.js';
import { ZONES, isWaterAt, MAP } from '../world/trackData.js';

const _v = new THREE.Vector3();

// A car in the world: visual model + dynamics + track tracking + wall
// collision + suspension/light/wheel animation.
export class Vehicle {
  constructor({ shape, spec, paint, finish, wheel, rim, style, handling = 'arcade', detail = 1, name = 'Car', isPlayer = false, def = null }) {
    this.name = name;
    this.def = def;
    this.isPlayer = isPlayer;
    this.shape = shape;
    this.model = shape.jeepney ? buildJeepney(shape, { paint, detail }) : buildCar(shape, { paint, finish, wheel, rim, style, detail, frontW: spec.frontW });
    this.root = this.model.root;
    this.dims = this.model.dims;
    this.dyn = new VehicleDynamics(spec, this.dims, handling);
    this.x = 0; this.y = 0; this.z = 0; this.heading = 0;
    this.track = { index: 0, s: 0, lat: 0, y: 0, halfW: 8, rx: 1, rz: 0, tx: 0, tz: 1, grade: 0, base: 0, frac: 0 };
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
    this.pitch = 0; this.pitchV = 0; this.roll = 0; this.rollV = 0; this.heave = 0;
    this.wallHit = 0; this.wallPoint = new THREE.Vector3(); this.wallCooldown = 0;
    this.carHit = 0;
    this.headlightsOn = false;
    this.brakeLight = 0;
    this.blinkT = 0;
    this.indicator = 0;
    this.race = null;
    this.radius = Math.max(this.dims.W, this.dims.L) * 0.5;
    this.mass = spec.mass;
    this.frozen = false;
    this.gripScale = 1;
    // free = drive anywhere (city streets, lawns) instead of between the
    // race loop's walls; nav = { road, i } for traffic following the street map
    this.free = false;
    this.nav = null;
    this.ground = { road: null, name: null };
    this._nn = {};
    this._reacq = 0;
  }

  setSpec(spec) {
    this.dyn.setSpec(spec, this.dims);
    this.mass = spec.mass;
  }

  placeAt(trackObj, s, lat) {
    this._inside = undefined;
    const p = trackObj.pointAt(s, lat, {});
    this.x = p.x; this.z = p.z; this.y = p.y;
    this.heading = p.heading;
    this.dyn.reset();
    this.track.index = p.index;
    trackObj.project(this.x, this.z, p.index, this.track);
    this.pitch = this.roll = this.pitchV = this.rollV = 0;
    this.syncVisual(0);
  }

  // drop the car at a world position (free-driving cars only)
  placeFree(trackObj, x, z, y, heading) {
    this._inside = undefined;
    this.sink = 0; this.sunk = false;
    this.x = x; this.z = z; this.y = y; this.heading = heading;
    this.dyn.reset();
    const r = trackObj.nearestIndex(x, z, 3);
    if (r.index >= 0) trackObj.project(x, z, r.index, this.track);
    this.pitch = this.roll = this.pitchV = this.rollV = 0;
    this.syncVisual(0);
  }

  get speed() { return this.dyn.speed; }
  get forwardX() { return Math.sin(this.heading); }
  get forwardZ() { return Math.cos(this.heading); }

  worldVel(out) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const lx = Math.cos(this.heading), lz = -Math.sin(this.heading);
    out.x = fx * this.dyn.u + lx * this.dyn.v;
    out.z = fz * this.dyn.u + lz * this.dyn.v;
    return out;
  }
  setWorldVel(vx, vz) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const lx = Math.cos(this.heading), lz = -Math.sin(this.heading);
    this.dyn.u = vx * fx + vz * fz;
    this.dyn.v = vx * lx + vz * lz;
  }

  physicsStep(h, trackObj) {
    if (this.frozen) { this.dyn.u = this.dyn.v = this.dyn.r = 0; return; }
    const t = this.track;
    // grade along our heading
    const along = Math.sin(this.heading) * t.tx + Math.cos(this.heading) * t.tz;
    const grade = t.grade * along;
    if (this.dmgCool > 0) this.dmgCool -= h;
    // a wrecked engine loses power
    const thr = this.input.throttle;
    if (this.damage > 0.7) this.input.throttle = thr * Math.max(0.25, 1 - (this.damage - 0.7) * 2.5);
    if (this.noFuel) this.input.throttle = 0; // empty tank
    this.dyn.step(h, this.input, grade, this.gripScale);
    this.input.throttle = thr;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const lx = fz, lz = -fx;
    this.x += (fx * this.dyn.u + lx * this.dyn.v) * h;
    this.z += (fz * this.dyn.u + lz * this.dyn.v) * h;
    this.heading += this.dyn.r * h;
    if (this.nav) return this._navStep(trackObj);
    const ox = this.x - (fx * this.dyn.u + lx * this.dyn.v) * h, oz = this.z - (fz * this.dyn.u + lz * this.dyn.v) * h;
    trackObj.project(this.x, this.z, t.index, t);
    if (this.free && trackObj.net) return trackObj.net.city ? this._cityStep(h, trackObj, ox, oz) : this._freeStep(h, trackObj, ox, oz);
    this.y = t.y;
    this._walls(h);
  }

  // traffic on the street map: height and heading from the road it follows
  _navStep(tr) {
    const t = this.track, n = this.nav;
    if (n.road.loop) {
      tr.project(this.x, this.z, n.i, t);
      n.i = t.index;
      this.y = t.y;
    } else {
      const q = tr.net.local(n.road, n.i, this.x, this.z, this._nn, 3);
      n.i = q.i;
      this.y = q.y;
      t.lat = 1e3; t.grade = 0;
      t.tx = n.road.tx[q.i]; t.tz = n.road.tz[q.i];
      // knocked off its lane (a crash): buildings, posts and walls stop it too
      if (tr.world && q.edge > -1.5) this._obstacles(tr.world);
    }
  }

  // Free driving: ride whichever road is under the car, else the terrain;
  // the loop's walls only apply on bridge decks; buildings, posts and the
  // river edge stop the car.
  _freeStep(h, tr, ox, oz) {
    const t = this.track, g = this.ground;
    const prevIndex = t.index;
    // drifted far from the loop: find the nearest loop sample again
    if (Math.abs(t.lat) > 45 && ++this._reacq % 8 === 0) {
      const r = tr.nearestIndex(this.x, this.z, 3);
      if (r.index >= 0) tr.project(this.x, this.z, r.index, t);
    }
    if (Math.abs(tr.deltaS(prevIndex * tr.step, t.index * tr.step)) > 60) this._inside = undefined;
    const zone = tr.zone[t.index];
    const deck = zone === ZONES.bridge.id || zone === ZONES.tunnel.id;
    // the loop's barriers (kerb rail, jersey wall, parapet) are solid from
    // both sides, except where a side street opens them
    const bar = t.halfW + (zone === ZONES.city.id ? 0.85 : zone === ZONES.tunnel.id ? 1.0 : 0.6);
    const jn = tr.net.roads[0].junction[t.index];
    const open = zone !== ZONES.tunnel.id && (jn & (t.lat < 0 ? 1 : 2));
    if (this._inside === undefined || Math.abs(t.lat) > bar + 20) this._inside = Math.abs(t.lat) < bar;
    if (!open && Math.abs(t.lat) < bar + 8) this._walls(h, this._inside ? bar - 0.4 : bar + 0.4, !this._inside);
    if (open) this._inside = Math.abs(t.lat) < bar;
    if (deck && this._inside) {
      this.y = t.y; g.road = tr.net.roads[0]; g.name = null;
      return;
    }
    let y, onRoad = false;
    g.road = null; g.name = null;
    if (this._inside && Math.abs(t.lat) < t.halfW + 0.8) { y = t.y; onRoad = true; g.road = tr.net.roads[0]; }
    const n = tr.net.nearest(this.x, this.z, 1, -1, this._nn);
    if (n && n.edge < 0.8 && (!onRoad || n.road.id) && (n.road.id || this._inside)) {
      if (!onRoad) y = n.y;
      onRoad = true;
      if (n.road.id) { g.road = n.road; g.name = n.road.name; }
    }
    // sidewalks are solid ground a kerb's height above the road (the car
    // mounts them instead of sinking into the slab)
    let walk = false;
    if (!onRoad && n) {
      const rd = n.road, bit = n.lat < 0 ? 1 : 2;
      const w0 = rd.loop ? 0.35 : 0.3, w1 = rd.loop ? 5.95 : 4.6;
      const hasWalk = !rd.loop || tr.zone[n.i] === ZONES.city.id;
      if (hasWalk && n.edge > w0 - 0.3 && n.edge < w1 && !(rd.junction[n.i] & bit) && (!rd.loop || !this._inside)) { y = n.y + 0.2; walk = true; }
    }
    if (!onRoad && !walk) {
      t.grade = 0;
      if (isWaterAt(this.x, this.z)) { this._bounce(ox, oz, h); return; }
      y = tr.world ? tr.world.terrain.heightAt(this.x, this.z) : t.y;
    } else if (walk) t.grade = 0;
    else if (g.road && !g.road.loop) t.grade = 0;
    // no driving off a ledge or up a step (bridge ends, ramps, kerbs of
    // raised ground): treat a sudden height change as a wall
    if (y - this.y > 0.9 || y - this.y < -1.1) { this._bounce(ox, oz, h); return; }
    // stay inside the map
    const T = MAP.terrain;
    if (this.x < T.x0 + 30 || this.x > T.x0 + T.size - 30 || this.z < T.z0 + 30 || this.z > T.z0 + T.size - 30) { this._bounce(ox, oz, h); return; }
    this.y += (y - this.y) * (onRoad ? 1 : Math.min(1, h * (walk ? 20 : 14)));
    if (tr.world) this._obstacles(tr.world);
  }

  // Driving a real city's streets: ride the deck under the car (flyovers
  // overhead don't count), mount kerbs onto the pavement, bump off the
  // sides of ramps and decks, the river, buildings and posts.
  _cityStep(h, tr, ox, oz) {
    const t = this.track, g = this.ground, net = tr.net;
    t.grade = 0; t.lat = 1e3;
    const n = net.surface(this.x, this.z, this.y, this._nn, 0.7);
    if (this._nn.block && !(this._nn.deep < -1)) { this._bounce(ox, oz, h); return; }
    let y, onRoad = false, walk = false;
    g.road = null; g.name = null;
    const pave = !(n && n.edge < 0.1) && net.pavement(this.x, this.z, this.y, this._pv || (this._pv = {})) && this._pv.y < net.roadY + 0.6;
    if (n && n.edge < 0.6 && !pave) {
      y = n.y; onRoad = true; g.road = n.road; g.name = n.road.name;
      // grade along the car for the engine
      const rd = n.road, j = Math.min(rd.N - 1, n.i + 1), k = Math.max(0, n.i - 1);
      t.tx = rd.tx[n.i]; t.tz = rd.tz[n.i];
      t.grade = (rd.py[j] - rd.py[k]) / Math.max(0.5, rd.s[j] - rd.s[k]);
      // a deck's parapet is a solid wall at the road edge
      if (rd.par && rd.par[n.i] & (n.lat < 0 ? 1 : 2)) {
        const rel = this.heading - Math.atan2(t.tx, t.tz);
        const ext = Math.abs(Math.sin(rel)) * this.dims.L * 0.5 + Math.abs(Math.cos(rel)) * this.dims.W * 0.5;
        const over = Math.abs(n.lat) + ext - rd.width[n.i] * 0.5;
        if (over > 0 && over < ext + 0.8) {
          t.lat = n.lat; t.rx = rd.rx[n.i]; t.rz = rd.rz[n.i];
          this._walls(h, rd.width[n.i] * 0.5);
          t.lat = 1e3;
        }
      }
    } else if (pave) {
      y = this._pv.y; walk = true; g.name = this._pv.road.name;
    } else {
      if (MAP.isWaterAt(this.x, this.z)) { this._sinking(h, tr); return; }
      y = tr.world.terrain.heightAt(this.x, this.z);
    }
    if (this.sink > 0 && !this.sunk) this.sink = Math.max(0, this.sink - h * 0.5); // dragged back out in time
    // (you can drop off the seawall onto the beach or into the water)
    if (y - this.y > 0.9 || (y - this.y < -1.1 && !(MAP.edge && !onRoad && !walk && y < 1.3))) { this._bounce(ox, oz, h); return; }
    const T = MAP.terrain;
    if (this.x < T.x0 + 60 || this.x > T.x0 + T.size - 60 || this.z < T.z0 + 60 || this.z > T.z0 + T.size - 60) { this._bounce(ox, oz, h); return; }
    this.y += (y - this.y) * (onRoad ? 1 : Math.min(1, h * (walk ? 20 : 14)));
    this._obstacles(tr.world);
  }

  // Driven into the sea or a river: it floats for a moment, wallows to a
  // stop and goes down. A sunk car stays on the bottom until it's called back.
  _sinking(h, tr) {
    const g = this.ground;
    g.road = null; g.name = null;
    if (!this.sink) { this.sink = 0; this.splash = (this.splash || 0) + 1; }
    this.sink = Math.min(1, this.sink + h / 3.2);
    if (this.sink >= 1) this.sunk = true;
    const drag = Math.min(1, h * (1.2 + this.sink * 4));
    this.dyn.u *= 1 - drag; this.dyn.v *= 1 - drag; this.dyn.r *= 1 - Math.min(1, h * 2.5);
    if (this.sunk) this.dyn.u = this.dyn.v = this.dyn.r = 0;
    const floor = tr.world.terrain.heightAt(this.x, this.z);
    const wy = (tr.world.terrain.waterY?.(this.x, this.z) ?? -0.6) + 0.6;
    const ty = Math.max(floor + 0.3, -0.75 + wy * (1 - this.sink) - this.sink * this.sink * 2.6);
    this.y += (ty - this.y) * Math.min(1, h * 2.5);
  }

  _bounce(ox, oz, h) {
    const dx = this.x - ox, dz = this.z - oz, l = Math.hypot(dx, dz) || 1;
    this.x = ox; this.z = oz;
    const vn = this.dyn.speed;
    this._hit(dx / l, dz / l, 0, vn, 0.3);
    void h;
  }

  // push the car out of anything solid near it (3 circles along the body)
  _obstacles(world) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const r = this.dims.W * 0.5;
    const stamp = (this._stamp = (this._stamp || 0) + 1);
    for (const off of OFFS) {
      const cx = this.x + fx * off * this.dims.L, cz = this.z + fz * off * this.dims.L;
      for (const o of world.obstaclesNear(cx, cz)) {
        if (o._s === stamp && o._o === off) continue;
        o._s = stamp; o._o = off;
        if (o.h !== undefined && o.y0 !== undefined && o.y0 > this.y + 3) continue;
        if (o.top !== undefined && this.y > o.top - 0.5) continue; // pillar under the deck we're on
        if (o.y0 !== undefined && o.h === undefined && Math.abs(this.y - o.y0) > 2.5) continue; // a post or tree on another level
        let nx, nz, pen;
        if (o.r) {
          const dx = cx - o.x, dz = cz - o.z, d = Math.hypot(dx, dz);
          pen = o.r + r - d;
          if (pen <= 0) continue;
          nx = dx / (d || 1); nz = dz / (d || 1);
        } else {
          const c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0);
          const dx = cx - o.x, dz = cz - o.z;
          const lx = dx * c - dz * s, lz = dx * s + dz * c;
          const hw = o.w * 0.5, hd = o.d * 0.5;
          const qx = Math.max(-hw, Math.min(hw, lx)), qz = Math.max(-hd, Math.min(hd, lz));
          let ux = lx - qx, uz = lz - qz;
          const d = Math.hypot(ux, uz);
          if (d > 0) { pen = r - d; if (pen <= 0) continue; ux /= d; uz /= d; }
          else {
            // centre inside the box: leave by the nearest face
            const ex = hw - Math.abs(lx), ez = hd - Math.abs(lz);
            if (ex < ez) { ux = Math.sign(lx) || 1; uz = 0; pen = ex + r; } else { ux = 0; uz = Math.sign(lz) || 1; pen = ez + r; }
          }
          nx = ux * c + uz * s; nz = -ux * s + uz * c;
        }
        // nx,nz point away from the obstacle: the wall normal points into it
        this.x += nx * pen; this.z += nz * pen;
        this.worldVel(_v);
        const vn = -(_v.x * nx + _v.z * nz);
        if (vn > 0) this._hit(-nx, -nz, 0, vn, 0.25);
      }
    }
    // the circles leave the body's corners uncovered: push corners out of boxes too
    const L = this.dims.L * 0.5, Wd = this.dims.W * 0.5;
    for (let q = 0; q < 4; q++) {
      const a = q < 2 ? L : -L, b = q % 2 ? Wd : -Wd;
      const px = this.x + fx * a + fz * b, pz = this.z + fz * a - fx * b;
      for (const o of world.obstaclesNear(px, pz)) {
        if (o.r || (o.y0 !== undefined && o.y0 > this.y + 3) || (o.top !== undefined && this.y > o.top - 0.5)) continue;
        if (o.h !== undefined && o.h < this.y + 0.3) continue;
        const c = Math.cos(o.yaw || 0), sn = Math.sin(o.yaw || 0);
        const dx = px - o.x, dz = pz - o.z;
        const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
        const ex = o.w * 0.5 - Math.abs(lx), ez = o.d * 0.5 - Math.abs(lz);
        if (ex <= 0 || ez <= 0) continue;
        let ux, uz, pen;
        if (ex < ez) { ux = Math.sign(lx) || 1; uz = 0; pen = ex; } else { ux = 0; uz = Math.sign(lz) || 1; pen = ez; }
        const nx = ux * c + uz * sn, nz = -ux * sn + uz * c;
        this.x += nx * pen; this.z += nz * pen;
        this.worldVel(_v);
        const vn = -(_v.x * nx + _v.z * nz);
        if (vn > 0) this._hit(-nx, -nz, 0, vn, 0.25);
      }
    }
  }

  // reflect velocity off a surface whose outward normal (into the obstacle)
  // is (nx, nz); vn = closing speed
  _hit(nx, nz, _u, vn, rest) {
    // a hard hit on a wall is heard by people nearby
    if (vn > 8 && Vehicle.onImpact && (this.isPlayer || this.free)) Vehicle.onImpact(this, vn, this.x + nx * 2, this.z + nz * 2);
    this.worldVel(_v);
    const along = _v.x * nx + _v.z * nz;
    let vx = _v.x, vz = _v.z;
    if (along > 0) { vx -= nx * along * (1 + rest); vz -= nz * along * (1 + rest); }
    const fr = Math.max(0.5, 1 - vn * 0.03);
    this.setWorldVel(vx * fr, vz * fr);
    this.dyn.r *= 0.5;
    if (vn > this.wallHit) this.wallHit = vn;
    this.wallPoint.set(this.x + nx * this.dims.L * 0.4, this.y + 0.5, this.z + nz * this.dims.L * 0.4);
    if (vn > 3) damageCar(this, this.wallPoint.x, this.wallPoint.y, this.wallPoint.z, vn);
  }

  // Keep the car inside the road's walls, or (out = true) outside a
  // barrier at lateral distance `limit` when it is beside the road.
  _walls(h, limit = this.track.halfW + 0.45, out = false) {
    const t = this.track;
    const rel = this.heading - Math.atan2(t.tx, t.tz);
    const ext = Math.abs(Math.sin(rel)) * this.dims.L * 0.5 + Math.abs(Math.cos(rel)) * this.dims.W * 0.5;
    const over = out ? limit - (Math.abs(t.lat) - ext) : Math.abs(t.lat) + ext - limit;
    this.wallCooldown = Math.max(0, this.wallCooldown - h);
    if (over <= 0) return;
    const side = Math.sign(t.lat) || 1; // +1 = right side wall
    const nx = t.rx * side * (out ? -1 : 1), nz = t.rz * side * (out ? -1 : 1); // normal into the wall
    this.x -= nx * over; this.z -= nz * over;
    t.lat -= side * over * (out ? -1 : 1);
    this.worldVel(_v);
    const vn = _v.x * nx + _v.z * nz;
    if (vn > 0) {
      const rest = 0.28;
      let vx = _v.x - nx * vn * (1 + rest), vz = _v.z - nz * vn * (1 + rest);
      // scraping friction scales with impact
      const fr = Math.max(0.6, 1 - vn * 0.025);
      vx *= fr; vz *= fr;
      this.setWorldVel(vx, vz);
      // yaw response: hitting at an angle swings the car parallel to the wall
      const tangentYaw = Math.atan2(t.tx, t.tz);
      let d = tangentYaw - this.heading;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (Math.abs(d) > Math.PI / 2) d = d > 0 ? d - Math.PI : d + Math.PI; // facing backwards: align reversed
      this.dyn.r = this.dyn.r * 0.4 + d * Math.min(1.5, vn * 0.15);
      if (vn > this.wallHit) this.wallHit = vn;
      this.wallPoint.set(this.x + nx * ext, this.y + 0.5, this.z + nz * ext);
    } else if (this.dyn.speed > 6) {
      // grinding along the wall
      this.wallHit = Math.max(this.wallHit, 0.8);
      this.wallPoint.set(this.x + nx * ext, this.y + 0.5, this.z + nz * ext);
    }
  }

  // Called once per rendered frame.
  syncVisual(dt, darkness = 0) {
    const m = this.model;
    const t = this.track;
    const along = Math.sin(this.heading) * t.tx + Math.cos(this.heading) * t.tz;
    const roadPitch = Math.atan(t.grade * along);
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.set(-roadPitch, this.heading, 0);

    if (dt > 0) {
      // suspension springs (body pitch & roll from accelerations)
      const k = 70, c = 11;
      const pitchT = Math.max(-0.06, Math.min(0.06, -this.dyn.ax * 0.0055));
      const rollT = Math.max(-0.07, Math.min(0.07, this.dyn.ay * 0.0065));
      this.pitchV += ((pitchT - this.pitch) * k - this.pitchV * c) * dt;
      this.rollV += ((rollT - this.roll) * k - this.rollV * c) * dt;
      this.pitch += this.pitchV * dt;
      this.roll += this.rollV * dt;
      // road texture vibration at speed
      this.heave = Math.sin(performance.now() * 0.05 + this.x) * Math.min(0.006, this.dyn.speed * 0.0001);
    }
    m.body.rotation.set(this.pitch, 0, this.roll);
    m.body.position.y = this.heave - Math.abs(this.roll) * 0.2;

    for (const w of m.wheels) {
      const spin = w.userData.spin;
      spin.rotation.x += this.dyn.wheelAngVel * dt;
      if (w.userData.front) w.rotation.y = this.dyn.steerAngle;
      // wheels stay planted while body moves: counter body pitch/roll height
      const sideSign = w.position.x > 0 ? 1 : -1;
      const z = w.position.z;
      w.position.y = w.userData.baseY + (-this.roll * sideSign * this.dims.W * 0.25) * 0.3 + (this.pitch * z) * 0.2;
    }
    if (m.steeringWheel) m.steeringWheel.rotation.z = -this.dyn.steerAngle * 6;

    // lights
    const braking = this.input.brake > 0.1 && this.dyn.gear !== -1 || (this.dyn.gear === -1 && this.input.throttle > 0.1);
    this.brakeLight += ((braking ? 1 : 0) - this.brakeLight) * Math.min(1, dt * 20);
    const night = darkness;
    m.mats.tailMat.emissiveIntensity = 0.4 + night * 1.2 + this.brakeLight * 5;
    m.mats.headMat.emissiveIntensity = this.headlightsOn ? 6 : 0.4;
    m.mats.revMat.emissiveIntensity = this.dyn.gear === -1 ? 4 : 0;
    this.blinkT += dt;
    const on = Math.floor(this.blinkT * 2.5) % 2 === 0;
    m.mats.indMat.emissiveIntensity = this.indicator !== 0 && on ? 5 : 0;
  }

  // world position of a wheel's contact patch (0 FL,1 FR,2 RL,3 RR)
  wheelContact(i, out) {
    const w = this.model.wheels[i];
    out.set(w.position.x, 0.02, w.position.z);
    out.applyAxisAngle(_up, this.heading);
    out.x += this.x; out.y += this.y; out.z += this.z;
    return out;
  }
}
const _up = new THREE.Vector3(0, 1, 0);
const OFFS = [-0.32, 0, 0.32];

import * as THREE from 'three';
import { buildCar } from './carModel.js';
import { VehicleDynamics } from './vehiclePhysics.js';

const _v = new THREE.Vector3();

// A car in the world: visual model + dynamics + track tracking + wall
// collision + suspension/light/wheel animation.
export class Vehicle {
  constructor({ shape, spec, paint, finish, wheel, rim, style, handling = 'arcade', detail = 1, name = 'Car', isPlayer = false, def = null }) {
    this.name = name;
    this.def = def;
    this.isPlayer = isPlayer;
    this.shape = shape;
    this.model = buildCar(shape, { paint, finish, wheel, rim, style, detail, frontW: spec.frontW });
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
  }

  setSpec(spec) {
    this.dyn.setSpec(spec, this.dims);
    this.mass = spec.mass;
  }

  placeAt(trackObj, s, lat) {
    const p = trackObj.pointAt(s, lat, {});
    this.x = p.x; this.z = p.z; this.y = p.y;
    this.heading = p.heading;
    this.dyn.reset();
    this.track.index = p.index;
    trackObj.project(this.x, this.z, p.index, this.track);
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
    this.dyn.step(h, this.input, grade, this.gripScale);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const lx = fz, lz = -fx;
    this.x += (fx * this.dyn.u + lx * this.dyn.v) * h;
    this.z += (fz * this.dyn.u + lz * this.dyn.v) * h;
    this.heading += this.dyn.r * h;
    trackObj.project(this.x, this.z, t.index, t);
    this.y = t.y;
    this._walls(h);
  }

  _walls(h) {
    const t = this.track;
    const rel = this.heading - Math.atan2(t.tx, t.tz);
    const ext = Math.abs(Math.sin(rel)) * this.dims.L * 0.5 + Math.abs(Math.cos(rel)) * this.dims.W * 0.5;
    const limit = t.halfW + 0.45;
    const over = Math.abs(t.lat) + ext - limit;
    this.wallCooldown = Math.max(0, this.wallCooldown - h);
    if (over <= 0) return;
    const side = Math.sign(t.lat); // +1 = right side wall
    const nx = t.rx * side, nz = t.rz * side; // outward normal
    this.x -= nx * over; this.z -= nz * over;
    t.lat -= side * over;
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

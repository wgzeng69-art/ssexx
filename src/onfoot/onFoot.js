import * as THREE from 'three';
import { Character } from './character.js';

// Walking around the island: character physics, collisions with the world
// and cars, third-person orbit camera, and getting in/out of your car.
const G = 22, WALK = 2.3, RUN = 6.4, JUMP = 7.2, RADIUS = 0.35;
const _info = {}, _info2 = {};

export class OnFoot {
  constructor(game) {
    this.game = game;
    this.char = new Character();
    this.char.root.visible = false;
    game.scene.add(this.char.root);
    this.active = false;
    this.x = 0; this.y = 0; this.z = 0; this.heading = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.air = false;
    this.knock = 0; // seconds left lying down
    this.camYaw = 0; this.camPitch = 0.25; this.camDist = 4.4;
    this.lookIdle = 0;
    this.track = { index: 0, s: 0, lat: 0, y: 0, halfW: 8 };
    this.dyn = { u: 0, speed: 0 };
    this.dims = { W: 0.6, L: 0.6 };
    this.oncoming = false;
    this.isPed = true;
    this.stepPhase = 0;
    this.touchMove = { x: 0, y: 0 };
    this.touchLook = { dx: 0, dy: 0 };
    this._setupMouse(game.canvas);
  }

  _setupMouse(canvas) {
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { if (this.active && e.pointerType === 'mouse') drag = [e.clientX, e.clientY]; });
    window.addEventListener('pointermove', (e) => {
      if (!drag || !this.active) return;
      this.camYaw -= (e.clientX - drag[0]) * 0.006;
      this.camPitch = Math.max(-0.35, Math.min(1.2, this.camPitch + (e.clientY - drag[1]) * 0.004));
      drag = [e.clientX, e.clientY];
      this.lookIdle = 0;
    });
    window.addEventListener('pointerup', () => { drag = null; });
    canvas.addEventListener('wheel', (e) => { if (this.active) this.camDist = Math.max(2.2, Math.min(9, this.camDist * (1 + e.deltaY * 0.001))); }, { passive: true });
  }

  // Step out of the car on the driver's (left) side.
  exitCar(car) {
    const lx = Math.cos(car.heading), lz = -Math.sin(car.heading); // car's left
    const off = car.dims.W / 2 + 0.7;
    this.x = car.x + lx * off; this.z = car.z + lz * off;
    if (this._blocked(this.x, this.z)) { this.x = car.x - lx * off; this.z = car.z - lz * off; }
    this.y = this.game.world.groundAt(this.x, this.z, _info, car.y + 1) ;
    this.heading = car.heading + Math.PI / 2;
    this.vx = this.vy = this.vz = 0;
    this.camYaw = car.heading;
    this.camPitch = 0.22;
    this.knock = 0;
    this.char.tumble = 0;
    this.active = true;
    this.char.root.visible = true;
    this._project();
    this._sync(0, 0);
  }

  hide() { this.active = false; this.char.root.visible = false; }

  _project() {
    const w = this.game.world;
    const near = w.track.nearestIndex(this.x, this.z, 4);
    if (near.index >= 0) w.track.project(this.x, this.z, near.index, this.track);
  }

  _blocked(x, z) {
    const w = this.game.world;
    w.groundAt(x, z, _info2, this.y);
    return _info2.wall;
  }

  // push the character out of buildings, posts and landmarks
  _collideStatic() {
    for (const o of this.game.world.obstaclesNear(this.x, this.z)) {
      if (o.r) {
        const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz), m = o.r + RADIUS;
        if (d < m && d > 1e-4) { this.x = o.x + dx / d * m; this.z = o.z + dz / d * m; }
        continue;
      }
      if (o.h && this.y > o.h - 0.5) continue; // on the roof
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      const dx = this.x - o.x, dz = this.z - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const hx = o.w / 2 + RADIUS, hz = o.d / 2 + RADIUS;
      if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
        const px = hx - Math.abs(lx), pz = hz - Math.abs(lz);
        let nlx = lx, nlz = lz;
        if (px < pz) nlx = Math.sign(lx || 1) * hx; else nlz = Math.sign(lz || 1) * hz;
        this.x = o.x + nlx * c + nlz * s;
        this.z = o.z - nlx * s + nlz * c;
      }
    }
  }

  // cars: solid boxes; a fast car knocks you over
  _collideCars(cars) {
    for (const car of cars) {
      if (!car || !car.dims) continue;
      const dx = this.x - car.x, dz = this.z - car.z;
      if (dx * dx + dz * dz > 49) continue;
      if (this.y > car.y + car.dims.H + 0.2 || this.y < car.y - 1.5) continue;
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      const lf = dx * fx + dz * fz, ll = dx * fz - dz * fx;
      const hl = car.dims.L / 2 + RADIUS * 0.8, hw = car.dims.W / 2 + RADIUS * 0.8;
      if (Math.abs(lf) >= hl || Math.abs(ll) >= hw) continue;
      const sp = car.dyn.speed;
      if (sp > 4.5 && this.knock <= 0) {
        // hit: thrown in the car's direction of travel
        const v = car.worldVel({});
        this.vx = v.x * 0.75 + (ll >= 0 ? fz : -fz) * 2; this.vz = v.z * 0.75 + (ll >= 0 ? -fx : fx) * 2;
        this.vy = 3 + sp * 0.12; this.air = true;
        this.knock = 2.2;
        this.game.audio.impact(Math.min(1, sp / 20) * 0.6);
        this.game.cam.bump(0.4);
      }
      // push out along the shallow axis
      if (hl - Math.abs(lf) < hw - Math.abs(ll)) {
        const nl = Math.sign(lf || 1) * hl;
        this.x = car.x + fx * nl + fz * ll; this.z = car.z + fz * nl - fx * ll;
      } else {
        const nl = Math.sign(ll || 1) * hw;
        this.x = car.x + fx * lf + fz * nl; this.z = car.z + fz * lf - fx * nl;
      }
    }
  }

  update(dt, input, cars) {
    if (!this.active) return;
    const inp = input;
    const b = inp.bind;
    // --- movement intent (camera-relative) ---
    let mx = 0, my = 0;
    if (inp.down(...b.codes('throttle'))) my += 1;
    if (inp.down(...b.codes('brake'))) my -= 1;
    if (inp.down(...b.codes('right'))) mx += 1;
    if (inp.down(...b.codes('left'))) mx -= 1;
    const pad = inp.pad;
    if (pad) {
      const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
      if (Math.hypot(ax, ay) > 0.15) { mx += ax; my -= ay; }
      const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0;
      if (Math.abs(rx) > 0.15) { this.camYaw -= rx * dt * 2.6; this.lookIdle = 0; }
      if (Math.abs(ry) > 0.15) this.camPitch = Math.max(-0.35, Math.min(1.2, this.camPitch + ry * dt * 1.6));
    }
    mx += this.touchMove.x; my += this.touchMove.y;
    if (this.touchLook.dx || this.touchLook.dy) {
      this.camYaw -= this.touchLook.dx * 0.007;
      this.camPitch = Math.max(-0.35, Math.min(1.2, this.camPitch + this.touchLook.dy * 0.005));
      this.touchLook.dx = this.touchLook.dy = 0;
      this.lookIdle = 0;
    }
    const mag = Math.min(1, Math.hypot(mx, my));
    const sprint = inp.held('shiftUp') || inp.held('nitro') || this.touchRun || (this.touchRunAuto && Math.hypot(this.touchMove.x, this.touchMove.y) > 0.95);
    const want = this.knock > 0 ? 0 : mag * (sprint ? RUN : WALK);
    // world direction: camera forward = (sin camYaw, cos camYaw); right = (-cos, sin)
    let dirX = 0, dirZ = 0;
    if (mag > 0.05) {
      const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
      dirX = fx * my - fz * mx; dirZ = fz * my + fx * mx;
      const l = Math.hypot(dirX, dirZ); dirX /= l; dirZ /= l;
    }
    // --- horizontal velocity ---
    const acc = this.air ? 4 : 14;
    const tvx = dirX * want, tvz = dirZ * want;
    if (this.knock <= 0 || !this.air) {
      this.vx += (tvx - this.vx) * Math.min(1, dt * acc);
      this.vz += (tvz - this.vz) * Math.min(1, dt * acc);
    }
    if (mag > 0.05 && this.knock <= 0) {
      const th = Math.atan2(dirX, dirZ);
      let d = th - this.heading;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.heading += d * Math.min(1, dt * 12);
    }
    // jump
    if (!this.air && this.knock <= 0 && (inp.hit(...b.codes('handbrake'), 'GP_A') || this.touchJump)) {
      this.vy = JUMP; this.air = true;
    }
    this.touchJump = false;
    // --- integrate & resolve ---
    const ox = this.x, oz = this.z;
    this.x += this.vx * dt; this.z += this.vz * dt;
    // walls (water, bridge edges, tunnel walls): slide along by reverting the blocked axis
    if (this._blocked(this.x, this.z)) {
      if (!this._blocked(this.x, oz)) this.z = oz;
      else if (!this._blocked(ox, this.z)) this.x = ox;
      else { this.x = ox; this.z = oz; }
      this.vx *= 0.3; this.vz *= 0.3;
    }
    this._collideStatic();
    this._collideCars(cars);
    const gy = this.game.world.groundAt(this.x, this.z, _info, this.y);
    // too steep a step up (cliff / building roof edge from below): block
    if (!this.air && gy > this.y + 1.2) { this.x = ox; this.z = oz; }
    this.vy -= G * dt;
    this.y += this.vy * dt;
    const ground = this.game.world.groundAt(this.x, this.z, _info, this.y);
    if (this.y <= ground) {
      if (this.air && this.vy < -2) this.game.audio.footstep(true);
      this.y = ground; this.vy = 0; this.air = false;
    } else if (this.y > ground + 0.35) this.air = true;
    else if (!this.air) { this.y = ground; this.vy = 0; }
    if (this.knock > 0) {
      this.knock -= dt;
      if (!this.air) { this.vx *= 1 - Math.min(1, dt * 5); this.vz *= 1 - Math.min(1, dt * 5); }
    }
    this.char.tumble += ((this.knock > 0.4 ? 1 : 0) - this.char.tumble) * Math.min(1, dt * (this.knock > 0.4 ? 9 : 3));
    const sp = Math.hypot(this.vx, this.vz);
    this.dyn.u = sp; this.dyn.speed = sp;
    this._project();
    // footsteps
    const prev = Math.floor(this.char.phase / Math.PI);
    this._sync(dt, sp);
    if (!this.air && sp > 0.8 && Math.floor(this.char.phase / Math.PI) !== prev) this.game.audio.footstep(sp > 4);
    // camera drifts back behind the character while walking
    this.lookIdle += dt;
    if (this.lookIdle > 1.5 && sp > 1) {
      let d = this.heading - this.camYaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.camYaw += d * Math.min(1, dt * 0.9);
    }
  }

  _sync(dt, sp) {
    const r = this.char.root;
    r.position.set(this.x, this.y, this.z);
    r.rotation.y = this.heading;
    this.char.animate(dt, sp, this.air && this.knock <= 0, performance.now() / 1000);
  }

  updateCamera(dt, cam, snap) {
    const tx = this.x, ty = this.y + 1.45, tz = this.z;
    const cp = Math.cos(this.camPitch);
    let px = tx - Math.sin(this.camYaw) * cp * this.camDist;
    let pz = tz - Math.cos(this.camYaw) * cp * this.camDist;
    let py = ty + Math.sin(this.camPitch) * this.camDist;
    const gy = this.game.world.groundAt(px, pz, _info2, py) + 0.35;
    if (py < gy) py = gy;
    if (!this._cam || snap) this._cam = new THREE.Vector3(px, py, pz);
    const k = Math.min(1, dt * 12);
    this._cam.x += (px - this._cam.x) * k; this._cam.y += (py - this._cam.y) * k; this._cam.z += (pz - this._cam.z) * k;
    cam.position.copy(this._cam);
    cam.lookAt(tx, ty, tz);
    cam.fov += (58 - cam.fov) * Math.min(1, dt * 4);
    cam.updateProjectionMatrix();
  }

  distTo(car) { return Math.hypot(car.x - this.x, car.z - this.z); }
}

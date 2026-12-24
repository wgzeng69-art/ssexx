import { exitTracks, enterTracks, sample } from './carSeq.js';
import * as THREE from 'three';
import { Character } from './character.js';
import { MAP } from '../world/trackData.js';

// Walking around the island: character physics, collisions with the world
// and cars, third-person orbit camera, and getting in/out of your car.
const G = 22, WALK = 2.3, RUN = 6.4, JUMP = 7.2, RADIUS = 0.35, PUNCH = 0.42;
// swimming (not well): slow, tiring, head just out of the water
const WATER_Y = -0.6, SWIM = 0.95, SWIM_FAST = 1.45, SWIM_Y = WATER_Y - 1.0;
const _info = {}, _info2 = {};

export class OnFoot {
  constructor(game) {
    this.game = game;
    this.char = new Character({ real: true });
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
      this.camPitch = this._pitch(this.camPitch + (e.clientY - drag[1]) * 0.004);
      drag = [e.clientX, e.clientY];
      this.lookIdle = 0;
    });
    window.addEventListener('pointerup', () => { drag = null; });
    canvas.addEventListener('wheel', (e) => { if (this.active) this.camDist = Math.max(2.2, Math.min(9, this.camDist * (1 + e.deltaY * 0.001))); }, { passive: true });
  }

  // ---- getting in and out: door swings open, driver climbs out / in, door shuts
  _carPoint(car, side, lat, z) {
    const lx = Math.cos(car.heading) * side, lz = -Math.sin(car.heading) * side; // car's left (side=1) or right
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    return { x: car.x + lx * lat + fx * z, z: car.z + lz * lat + fz * z };
  }
  _seatZ(car) { const d = car.dims; return d.doorF != null ? (d.doorF + d.doorR) / 2 - 0.2 : -0.2; }

  exitCar(car) {
    let side = 1;
    const out = this._carPoint(car, 1, car.dims.W / 2 + 0.75, this._seatZ(car) + 0.15);
    if (this._blocked(out.x, out.z)) side = -1;
    this.side = side;
    const seat = this._carPoint(car, side, car.dims.W / 2 - 0.5, this._seatZ(car));
    this.x = seat.x; this.z = seat.z; this.y = car.y;
    this.heading = car.heading;
    this.vx = this.vy = this.vz = 0;
    // keep looking from wherever the driving camera was: no cut, no forced angle
    const cam = this.game.renderer.camera, ty = this.y + 1.45;
    const hx = this.x - cam.position.x, hz = this.z - cam.position.z, hd = Math.hypot(hx, hz);
    if (hd > 0.5) {
      this.camYaw = Math.atan2(hx, hz);
      this.camPitch = Math.max(-0.35, Math.min(1.2, Math.atan2(cam.position.y - ty, hd)));
    } else { this.camYaw = car.heading; this.camPitch = 0.22; }
    this._cam = cam.position.clone();
    this.lookIdle = 0;
    this.knock = 0;
    this.char.tumble = 0;
    this.char.sit = 0;
    this.sitting = false; this.char.gsit = 0; this.punchT = 0;
    this.active = true;
    this.char.root.visible = true;
    this.seq = { type: 'exit', t: 0, car };
    this._updateSeq(0); // seated pose from the first frame
  }

  // walk to the door, then climb in; onDone() runs once seated with the door shut
  startEnter(car, onDone) {
    const out = this._carPoint(car, 1, car.dims.W / 2 + 0.75, this._seatZ(car) + 0.15);
    const outR = this._carPoint(car, -1, car.dims.W / 2 + 0.75, this._seatZ(car) + 0.15);
    // use whichever door is closer
    this.side = Math.hypot(out.x - this.x, out.z - this.z) <= Math.hypot(outR.x - this.x, outR.z - this.z) || this._blocked(outR.x, outR.z) ? 1 : -1;
    this.vx = this.vz = 0;
    this.seq = { type: 'approach', t: 0, car, onDone };
  }

  // take a car from its driver: open the driver's door, drag them out, get in
  startJack(car, onDone) {
    const out = this._carPoint(car, 1, car.dims.W / 2 + 0.75, this._seatZ(car) + 0.15);
    this.side = this._blocked(out.x, out.z) ? -1 : 1;
    this.vx = this.vz = 0;
    this.seq = { type: 'approach', t: 0, car, onDone, jack: true };
  }

  // the driver who was pulled out: sits, is dragged out, falls, gets up, runs off
  _victimChar() {
    if (!this._vic) {
      const cols = [['#2f6f4f', '#3a3a3a'], ['#d9d4c7', '#2d3e5c'], ['#3b5ba5', '#22252a'], ['#c76b2e', '#4a3b2a']];
      const [jacket, pants] = cols[Math.floor(Math.random() * cols.length)];
      const c = new Character({ jacket, pants });
      c.root.visible = false;
      this.game.scene.add(c.root);
      this._vic = { char: c, state: 'off', t: 0, x: 0, y: 0, z: 0, heading: 0 };
    }
    return this._vic;
  }

  // runs every frame (the victim keeps running off after you drive away)
  updateVictim(dt) {
    const v = this._vic;
    if (!v || v.state === 'off' || v.state === 'held') return;
    v.t += dt;
    const c = v.char;
    let sp = 0;
    if (v.state === 'down') {
      c.tumble = 1;
      if (v.t > 1.3) c.tumble = Math.max(0, 1 - (v.t - 1.3) / 0.6);
      if (v.t > 1.9) { v.state = 'flee'; v.t = 0; this.game.audio.footstep?.(true); }
    } else if (v.state === 'flee') {
      c.tumble = 0;
      sp = 5.2;
      v.x += Math.sin(v.heading) * sp * dt; v.z += Math.cos(v.heading) * sp * dt;
      // swerve around walls
      const w = this.game.world;
      for (const o of w.obstaclesNear(v.x, v.z)) {
        const r = o.r ? o.r + 0.4 : 0;
        if (r && Math.hypot(v.x - o.x, v.z - o.z) < r) v.heading += dt * 3;
      }
      if (v.t > 7) { v.state = 'off'; c.root.visible = false; return; }
    }
    v.y = this.game.world.groundAt(v.x, v.z, _info2, v.y + 1);
    c.root.position.set(v.x, v.y, v.z);
    c.root.rotation.y = v.heading;
    c.animate(dt, sp, false, performance.now() / 1000, 0);
  }

  // eat something from a street stall: hand to mouth a few times, then a
  // sprint boost for a while
  eat(bites = 4) { this.eatT = bites * 0.75; this.boostT = 90; }

  get busy() { return !!this.seq; }

  _door(car) {
    if (this._doorCar !== car) {
      if (this._doorG) { this._doorG.parent?.remove(this._doorG); this._doorG.traverse((o) => o.geometry?.dispose()); }
      const d = car.dims;
      const len = Math.max(0.8, (d.doorF ?? 0.6) - (d.doorR ?? -0.6));
      const sill = 0.32, belt = d.beltY ?? 0.95, win = Math.max(0.25, Math.min(0.42, d.H - belt - 0.08));
      const g = new THREE.Group();
      const pivot = new THREE.Group();
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.07, belt - sill, len), car.model.mats.paint);
      panel.position.set(0, (belt + sill) / 2, -len / 2); panel.castShadow = true;
      const glassM = car.model.glassMesh?.material || new THREE.MeshStandardMaterial({ color: '#1b2630', transparent: true, opacity: 0.5 });
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.03, win, len * 0.86), glassM);
      pane.position.set(0, belt + win / 2, -len * 0.5);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.16), new THREE.MeshStandardMaterial({ color: '#202225', metalness: 0.6, roughness: 0.3 }));
      handle.position.set(0.05, belt - 0.12, -len * 0.75);
      pivot.add(panel, pane, handle);
      // dark opening left behind in the body
      const gap = new THREE.Mesh(new THREE.BoxGeometry(0.04, belt - sill + win * 0.8, len * 0.94), new THREE.MeshStandardMaterial({ color: '#0b0c0e', roughness: 1 }));
      gap.position.set(0, (sill + belt + win * 0.8) / 2, -len / 2);
      g.add(pivot, gap);
      this.game.scene.add(g);
      this._doorG = g; this._doorPivot = pivot; this._doorGap = gap; this._doorCar = car; this._doorLen = len;
    }
    return this._doorG;
  }
  _setDoor(car, open) {
    const g = this._door(car);
    g.visible = open > 0.01;
    if (!g.visible) return;
    const side = this.side || 1;
    const hinge = this._carPoint(car, side, car.dims.W / 2 - 0.04, car.dims.doorF ?? 0.6);
    g.position.set(hinge.x, car.y, hinge.z);
    g.rotation.y = car.heading;
    this._doorPivot.rotation.y = -side * open * 1.15;
    this._doorPivot.position.x = 0; this._doorGap.position.x = -side * 0.03;
    // mirror for the passenger side
    this._doorPivot.children.forEach((c) => { if (c.geometry.parameters.depth === 0.16) c.position.x = 0.05 * side; });
  }

  _updateSeq(dt) {
    const q = this.seq, car = q.car, side = this.side || 1;
    q.t += dt;
    const d = car.dims, W2 = d.W / 2, sz = this._seatZ(car);
    const dR = d.doorR ?? -0.6;
    let sp = 0;
    const turnTo = (h, k) => { let a = h - this.heading; while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; this.heading += a * Math.min(1, k); };
    if (q.type === 'approach') {
      // walk to the door handle, then face the car
      const to = this._carPoint(car, side, W2 + 0.55, dR + 0.1);
      const dx = to.x - this.x, dz = to.z - this.z, dist = Math.hypot(dx, dz);
      const face = car.heading - side * Math.PI / 2;
      if (dist < 0.12 || q.t > 4) {
        turnTo(face, dt * 10);
        let a = face - this.heading; a = Math.atan2(Math.sin(a), Math.cos(a));
        if (Math.abs(a) < 0.15 || q.t > 4.5) { this.x = to.x; this.z = to.z; q.type = 'enter'; q.t = 0; q.tr = enterTracks({ W2, sz, dR }); if (q.jack) this.game.audio.doorSound?.(true); }
      } else {
        const v = Math.min(WALK, dist * 3);
        this.x += dx / dist * v * dt; this.z += dz / dist * v * dt;
        turnTo(dist > 0.6 ? Math.atan2(dx, dz) : face, dt * 9);
        sp = v;
      }
      this.y = this.game.world.groundAt(this.x, this.z, _info, this.y);
      this._setDoor(car, 0);
      this.char.sit = 0; this.char.ov = null;
    } else {
      if (!q.tr) q.tr = exitTracks({ W2, sz });
      // a car-jack holds the enter sequence with the door open while the
      // driver is dragged out
      const HOLD = 0.85, PULL = 1.4;
      let T = q.t, u = -1;
      if (q.jack) { if (q.t >= HOLD + PULL) T = q.t - PULL; else if (q.t >= HOLD) { T = HOLD; u = (q.t - HOLD) / PULL; } }
      const P = sample(q.tr, T);
      if (q.jack) this._jackVictim(car, side, W2, sz, q.t < HOLD ? 0 : u < 0 ? 1 : u);
      if (u >= 0) {
        // reach in with both hands, then haul back
        const sm = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
        const pull = sm(0.3, 0.6, u), back = sm(0.25, 0.75, u) * (1 - sm(0.8, 1, u));
        P.armD = [1.35 - pull * 0.6, 0.2, 0.25 + pull * 1.2];
        P.armO = [1.25 - pull * 0.55, 0.15, 0.3 + pull * 1.1];
        P.lean = 0.3 * (1 - pull) - 0.15 * back;
        P.lat += back * 0.45;
        P.walk = back > 0.2 && back < 0.9 ? 0.6 : 0;
      }
      const at = this._carPoint(car, side, P.lat, P.along);
      this.x = at.x; this.z = at.z;
      this.heading = car.heading + side * P.yaw;
      const g = this.game.world.groundAt(this.x, this.z, _info, car.y + 1);
      this.y = car.y + (g - car.y) * P.gnd;
      this._setDoor(car, P.door);
      this.char.sit = 0;
      this.char.ov = { side, wL: P.wL, wU: P.wU, hip: P.hip, lean: P.lean, look: P.look, legD: P.legD, legO: P.legO, armD: P.armD, armO: P.armO };
      sp = P.walk;
      if (q.t >= q.tr.end + (q.jack ? 1.4 : 0)) {
        this.seq = null; this._setDoor(car, 0); this.char.ov = null;
        if (q.type === 'enter') { q.onDone && q.onDone(); return; }
      }
    }
    this.dyn.u = this.dyn.speed = 0;
    this._project();
    this._sync(dt, sp);
  }

  // the driver during a jack: u = 0 seated, 0..1 dragged out and falling
  _jackVictim(car, side, W2, sz, u) {
    const v = this._victimChar(), c = v.char;
    if (v.state !== 'held' && u < 1) { v.state = 'held'; c.root.visible = true; }
    if (v.state !== 'held') return;
    const sm = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    const k = sm(0.3, 0.75, u);
    const seat = this._carPoint(car, side, W2 - 0.5, sz), out = this._carPoint(car, side, W2 + 1.55, sz + 0.25);
    v.x = seat.x + (out.x - seat.x) * k; v.z = seat.z + (out.z - seat.z) * k;
    const g = this.game.world.groundAt(v.x, v.z, _info2, car.y + 1);
    v.y = car.y + (g - car.y) * k + Math.sin(k * Math.PI) * 0.15;
    v.heading = car.heading + side * (Math.PI / 2) * sm(0.2, 0.7, u);
    c.sit = 1 - sm(0.25, 0.55, u);
    c.tumble = sm(0.65, 1, u);
    c.root.position.set(v.x, v.y, v.z);
    c.root.rotation.y = v.heading;
    c.animate(0.016, k > 0 && k < 1 ? 1.5 : 0, false, performance.now() / 1000, 0);
    if (u >= 1) {
      // on the ground: lie there a moment, then run off away from the car
      v.state = 'down'; v.t = 0;
      v.heading = Math.atan2(v.x - car.x, v.z - car.z) + (Math.random() - 0.5) * 0.6;
      this.game.audio.impact?.(0.15);
    }
  }

  hide() {
    this.active = false; this.char.root.visible = false;
    if (this.seq) { const c = this.seq.car; this.seq = null; if (c) this._setDoor(c, 0); }
    this.char.sit = 0; this.char.ov = null;
    this.sitting = false; this.char.gsit = 0; this.punchT = 0; this.char.punch = 0;
  }

  // sit down on the ground right here / get back up
  sit(on) {
    if (on && (this.air || this.knock > 0 || this.seq)) return false;
    this.sitting = on;
    if (on) { this.vx = this.vz = 0; }
    return true;
  }

  // throw a punch (or shove): true if a new one started
  startPunch() {
    if (this.seq || this.knock > 0 || this.punchT > 0 || this.eatT > 0) return false;
    if (this.sitting) { this.sitting = false; return false; }
    this.punchT = PUNCH;
    return true;
  }

  _project() {
    const w = this.game.world;
    const near = w.track.nearestIndex(this.x, this.z, 4);
    if (near.index >= 0) w.track.project(this.x, this.z, near.index, this.track);
  }

  _blocked(x, z) {
    const w = this.game.world;
    w.groundAt(x, z, _info2, this.y);
    return _info2.wall && !_info2.water; // you can wade (then swim) into water
  }

  // thrown into the water from a sinking car: straight out, already swimming
  bailOut(car) {
    this.exitCar(car);
    this.seq = null; this._setDoor(car, 0);
    this.char.ov = null; this.char.sit = 0;
    const lx = Math.cos(car.heading), lz = -Math.sin(car.heading);
    this.x = car.x + lx * (car.dims.W / 2 + 0.9); this.z = car.z + lz * (car.dims.W / 2 + 0.9);
    this.y = SWIM_Y; this.vx = this.vz = this.vy = 0;
    this.swimming = true; this.char.swim = 1;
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
      if (o.y0 !== undefined && this.y + 1.6 < o.y0) continue; // a wall on the floor above
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      const dx = this.x - o.x, dz = this.z - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (o.hollow && this.y < o.hollow.top && this._hollow(o, lx, lz, c, s)) continue;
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

  // A walk-in shop: its ground-floor room is open through the door in the
  // glass front. (t, n): along the front / outward from the building centre.
  // Returns true when this handled the building (inside the room or in the
  // doorway); false lets the solid-box push apply.
  _hollow(o, lx, lz, c, s) {
    const H = o.hollow, R = RADIUS;
    const tn = (x, z) => H.a ? [z, x * H.a] : [x, z * H.b];
    const [t, n] = tn(lx, lz);
    const pdx = (this._px ?? this.x) - o.x, pdz = (this._pz ?? this.z) - o.z;
    const [pt, pn] = tn(pdx * c - pdz * s, pdx * s + pdz * c);
    if (Math.abs(t) > H.along + R || n > H.half + R || n < H.nB - R) return false;
    const inDoor = Math.abs(t - H.doorT) < H.doorW / 2 - R * 0.6;
    const wasIn = pn < H.half - 0.15 && pn > H.nB && Math.abs(pt) < H.along - 0.1; // was in the room last frame
    if (!inDoor && !wasIn) return false; // outside: the building is solid except at the door
    // inside (or walking through the door): keep within the room's walls
    let T = Math.max(-H.along + 0.25 + R, Math.min(H.along - 0.25 - R, t));
    let N = Math.max(H.nB + 0.25 + R, n);
    if (!inDoor) N = Math.min(H.half - 0.15 - R, N);
    else T = t;
    if (N > H.half && !inDoor) return false;
    const [nlx, nlz] = H.a ? [N * H.a, T] : [T, N * H.b];
    this.x = o.x + nlx * c + nlz * s;
    this.z = o.z - nlx * s + nlz * c;
    return true;
  }

  // cars: solid boxes; a fast car knocks you over
  _collideCars(cars) {
    for (const car of cars) {
      if (!car || !car.dims || car.gone) continue;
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

  // right stick / touch drag turn the camera (mouse drag is handled on the canvas)
  // how far the camera can tilt; in flight it swings right under you, to look (and fly) up
  _pitch(p) { return Math.max(this.flying ? -1.25 : -0.35, Math.min(1.25, p)); }

  _look(dt, inp) {
    const pad = inp.pad;
    if (pad) {
      const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0;
      if (Math.abs(rx) > 0.15) this.camYaw -= rx * dt * 2.6;
      if (Math.abs(ry) > 0.15) this.camPitch = this._pitch(this.camPitch + ry * dt * 1.6);
    }
    if (this.touchLook.dx || this.touchLook.dy) {
      this.camYaw -= this.touchLook.dx * 0.007;
      this.camPitch = this._pitch(this.camPitch + this.touchLook.dy * 0.005);
      this.touchLook.dx = this.touchLook.dy = 0;
    }
  }

  update(dt, input, cars) {
    if (!this.active) return;
    this._look(dt, input);
    if (this.seq) { this._updateSeq(dt); return; }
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
    }
    mx += this.touchMove.x; my += this.touchMove.y;
    const mag = Math.min(1, Math.hypot(mx, my));
    // run only while the run button is held (the stick alone always walks)
    const nd = this.game.save.data.needs;
    // too hungry or too tired to run
    const sprint = (inp.held('shiftUp') || inp.held('nitro') || this.touchRun) && !(nd && (nd.hunger < 0.08 || nd.energy < 0.08));
    this._sprinting = sprint;
    if (this.boostT > 0) this.boostT -= dt;
    // sitting: moving the stick (or jump) gets you up
    if (this.sitting && (mag > 0.35 || this.touchJump || inp.hit(...b.codes('handbrake'), 'GP_A') || this.knock > 0)) { this.sitting = false; this.touchJump = false; this._standT = 0.35; }
    if (this._standT > 0) this._standT -= dt;
    const still = this.sitting || this._standT > 0;
    if (this.punchT > 0) this.punchT -= dt;
    let want = this.knock > 0 || this.eatT > 0 || still ? 0 : (this.punchT > 0 ? 0.35 : 1) * mag * (sprint ? RUN * (this.boostT > 0 ? 1.3 : 1) : WALK) * (this.speedMul || 1);
    // hero mode's flight: you go where the camera points (Space and Ctrl also climb and dive)
    if (this.flying && !still && this.knock <= 0) want = mag * (this.flySpeed || 14);
    if (this.castT > 0 && !this.flying) want *= 0.15; // planted while a move plays out
    // in the water: a slow paddle, and only while you've got the energy
    if (this.swimming) {
      want = this.drownT > 0 ? 0 : mag * (sprint ? SWIM_FAST : SWIM);
      this.stam = Math.max(0, (this.stam ?? 1) - dt * (sprint && mag > 0.1 ? 1 / 16 : 1 / 38));
      if (this.stam <= 0) this.drownT = (this.drownT || 0) + dt;
    } else { this.stam = Math.min(1, (this.stam ?? 1) + dt / 5); this.drownT = 0; }
    // world direction: camera forward = (sin camYaw, cos camYaw); right = (-cos, sin)
    let dirX = 0, dirZ = 0;
    if (mag > 0.05) {
      const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
      dirX = fx * my - fz * mx; dirZ = fz * my + fx * mx;
      const l = Math.hypot(dirX, dirZ); dirX /= l; dirZ /= l;
    }
    // in flight, forward and back follow the camera's tilt; nearly level flies level
    let climb = 0;
    if (this.flying && want > 0 && mag > 0.05) {
      const tilt = -Math.sign(this.camPitch) * Math.max(0, Math.abs(this.camPitch) - 0.12) * 1.3;
      const ahead = my / Math.hypot(mx, my), side = 1 - Math.abs(ahead);
      climb = want * Math.sin(Math.max(-1.45, Math.min(1.45, tilt))) * ahead;
      want *= side + (1 - side) * Math.cos(Math.min(1.45, Math.abs(tilt)));
    } else if (!this.flying && this.camPitch < -0.35) this.camPitch = -0.35;
    // --- horizontal velocity ---
    const acc = this.swimming ? 2.2 : this.air ? 4 : 14;
    const tvx = dirX * want, tvz = dirZ * want;
    if (this.knock <= 0 || !this.air) {
      this.vx += (tvx - this.vx) * Math.min(1, dt * acc);
      this.vz += (tvz - this.vz) * Math.min(1, dt * acc);
    }
    if (mag > 0.05 && this.knock <= 0 && !still) {
      const th = Math.atan2(dirX, dirZ);
      let d = th - this.heading;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.heading += d * Math.min(1, dt * 12);
    }
    // jump
    if (!this.flying && !this.air && !this.swimming && this.knock <= 0 && !still && (inp.hit(...b.codes('handbrake'), 'GP_A') || this.touchJump)) {
      this.vy = JUMP; this.air = true;
    }
    this.touchJump = false;
    // --- integrate & resolve ---
    const ox = this.x, oz = this.z;
    // very high ranks are very fast: move in short steps so walls still stop you
    const steps = Math.max(1, Math.ceil(Math.hypot(this.vx, this.vz) * dt / 0.5));
    for (let k = 0; k < steps; k++) {
      const px = this.x, pz = this.z;
      this.x += this.vx * dt / steps; this.z += this.vz * dt / steps;
      // walls (water, bridge edges, tunnel walls): slide along by reverting the blocked axis
      if (this._blocked(this.x, this.z)) {
        if (!this._blocked(this.x, pz)) this.z = pz;
        else if (!this._blocked(px, this.z)) this.x = px;
        else { this.x = px; this.z = pz; }
        this.vx *= 0.3; this.vz *= 0.3;
      }
      this._collideStatic();
      this._collideCars(cars);
      this._px = this.x; this._pz = this.z;
    }
    const gy = this.game.world.groundAt(this.x, this.z, _info, this.y);
    // too steep a step up (cliff / building roof edge from below): block
    if (!this.air && !this.swimming && gy > this.y + 1.2) { this.x = ox; this.z = oz; }
    // deep water: swim (float with your head out; sink if you run out of energy)
    const deep = _info.water && gy < SWIM_Y + 0.2;
    if (deep && !this.swimming && this.y < WATER_Y + 0.3) {
      this.swimming = true; this.sitting = false;
      this.game.audio.impact?.(0.25);
      this.game.hud?.hint?.('Swimming... not very well. Get back to land before you tire out', 3);
    } else if (!deep && this.swimming && gy > SWIM_Y + 0.1) this.swimming = false;
    if (this.swimming) {
      const t = performance.now() / 1000;
      const wy = this.game.world.terrain.waterY?.(this.x, this.z) ?? WATER_Y;
      const ty = wy - 1.0 + Math.sin(t * 2.6) * 0.07 - Math.min(2.5, (this.drownT || 0) * 1.1);
      this.y += (ty - this.y) * Math.min(1, dt * 6);
      this.vy = 0; this.air = false;
      if (this.stam < 0.3 && !this._tiredHint) { this._tiredHint = true; this.game.hud?.hint?.('You are getting tired... swim to shore!', 2.5); }
      if (this.drownT > 2.6) this._washAshore();
    } else {
    this._tiredHint = false;
    if (this.flying) {
      const up = inp.down(...b.codes('handbrake')), down = inp.down(...b.codes('shiftDown'));
      this.vy += ((up ? 8 : down ? -10 : climb) - this.vy) * Math.min(1, dt * 6);
      if (this.vy > 1) this.air = true; // lift off again from the ground
      if (this.y > 90 && this.vy > 0) this.vy = 0;
    } else this.vy -= G * dt;
    this.y += this.vy * dt;
    const ground = this.game.world.groundAt(this.x, this.z, _info, this.y);
    if (this.y <= ground) {
      if (this.air && this.vy < -2) this.game.audio.footstep(true);
      this.y = ground; this.vy = 0; this.air = false;
    } else if (this.y > ground + 0.35) this.air = true;
    else if (!this.air) { this.y = ground; this.vy = 0; }
    }
    this.char.swim += ((this.swimming ? 1 : 0) - this.char.swim) * Math.min(1, dt * 4);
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
    if (!this.air && !this.swimming && sp > 0.8 && Math.floor(this.char.phase / Math.PI) !== prev) this.game.audio.footstep(sp > 4);
    // the camera stays where you point it (no auto-swing behind the character)
  }

  _sync(dt, sp) {
    const r = this.char.root;
    r.position.set(this.x, this.y, this.z);
    r.rotation.y = this.heading;
    const gs = this.sitting ? 1 : 0;
    this.char.gsit += (gs - this.char.gsit) * Math.min(1, dt * (gs ? 5 : 6));
    if (this.char.gsit < 0.002 && !gs) this.char.gsit = 0;
    this.char.punch = this.punchT > 0 ? 1 - this.punchT / PUNCH : 0;
    this.char.animate(dt, this.flying && this.air ? 0 : sp, this.air && this.knock <= 0 && !this.flying, performance.now() / 1000, this.vy);
    this.game.hero?.pose(this, dt, sp);
    if (this.eatT > 0) {
      this.eatT -= dt;
      const b = Math.max(0, Math.sin(this.eatT * Math.PI / 0.75));
      this.char.armR.up.rotation.set(-0.5 - b * 0.75, -0.35 * b, -0.1);
      this.char.armR.lo.rotation.set(-0.6 - b * 1.55, 0, 0);
      this.char.armL.up.rotation.set(-0.55, 0.3, 0.1);
      this.char.armL.lo.rotation.set(-1.3, 0, 0);
    }
  }

  updateCamera(dt, cam, snap) {
    const tx = this.x, ty = this.y + 1.45, tz = this.z;
    const cp = Math.cos(this.camPitch);
    let px = tx - Math.sin(this.camYaw) * cp * this.camDist;
    let pz = tz - Math.cos(this.camYaw) * cp * this.camDist;
    let py = ty + Math.sin(this.camPitch) * this.camDist;
    // pull the camera in if something (tunnel walls/ceiling, buildings, hillside) is in the way
    const STEPS = 10;
    for (let k = 1; k <= STEPS; k++) {
      const f = k / STEPS;
      const qx = tx + (px - tx) * f, qy = ty + (py - ty) * f, qz = tz + (pz - tz) * f;
      if (this._camBlocked(qx, qy, qz)) {
        const f2 = Math.max(0.15, (k - 1.3) / STEPS);
        px = tx + (px - tx) * f2; py = ty + (py - ty) * f2; pz = tz + (pz - tz) * f2;
        break;
      }
    }
    const gy = this.game.world.groundAt(px, pz, _info2, py) + 0.35;
    if (py < gy) py = gy;
    if (!this._cam || snap) this._cam = new THREE.Vector3(px, py, pz);
    const k = Math.min(1, dt * (12 + Math.hypot(this.vx, this.vz) * 0.5)); // keep up however fast you go
    this._cam.x += (px - this._cam.x) * k; this._cam.y += (py - this._cam.y) * k; this._cam.z += (pz - this._cam.z) * k;
    cam.position.copy(this._cam);
    const fx = this.game.hero?.fx, shake = fx ? fx.shake * fx.shake : 0;
    if (shake) { const t = performance.now() / 1000; cam.position.x += Math.sin(t * 71) * shake * 0.6; cam.position.y += Math.sin(t * 93 + 2) * shake * 0.6; cam.position.z += Math.sin(t * 57 + 4) * shake * 0.6; }
    cam.lookAt(tx, ty, tz);
    cam.fov += (58 + (fx ? fx.kick : 0) + (this.flying && this.game.hero?.fancy('flight') ? Math.min(14, Math.hypot(this.vx, this.vz) * 0.6) : 0) + (this.speedMul > 1 && this.dyn.speed > 4 && this.game.hero?.fancy('speed') ? 9 : 0) - cam.fov) * Math.min(1, dt * 4);
    cam.updateProjectionMatrix();
  }

  _camBlocked(x, y, z) {
    const w = this.game.world;
    const g = w.groundAt(x, z, _info2, y);
    if (_info2.wall && !_info2.water) return true;
    if (_info2.road && w.track.zone[_info2.index] === 5 && y > g + 6.6) return true; // tunnel ceiling
    if (!_info2.road && g > y + 0.2) return true;
    for (const o of w.obstaclesNear(x, z)) {
      if (o.r || !o.h || y > o.h) continue;
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw), dx = x - o.x, dz = z - o.z;
      if (o.hollow && y < o.hollow.top - 0.1) {
        const H = o.hollow, lx = dx * c - dz * s, lz = dx * s + dz * c;
        const t = H.a ? lz : lx, n = H.a ? lx * H.a : lz * H.b;
        if (Math.abs(t) < H.along - 0.3 && n > H.nB + 0.3 && n < H.half - 0.2) continue; // inside the shop
      }
      if (Math.abs(dx * c - dz * s) < o.w / 2 + 0.2 && Math.abs(dx * s + dz * c) < o.d / 2 + 0.2) return true;
    }
    return false;
  }

  // too tired to swim any more: you black out and wash up on the nearest shore
  _washAshore() {
    const w = this.game.world;
    let q = null;
    // drift in towards the middle of the map until there's a street nearby
    const B = w.MAPB || (w.MAPB = (MAP.bounds || [this.x, this.z, this.x, this.z]));
    const cx = (B[0] + B[2]) / 2, cz = (B[1] + B[3]) / 2, L = Math.hypot(cx - this.x, cz - this.z) || 1;
    for (let d = 0; d < L + 400 && !q; d += 150) q = w.nearestRoadPose?.(this.x + (cx - this.x) / L * d, this.z + (cz - this.z) / L * d, this.heading, 400);
    this.swimming = false; this.drownT = 0; this.stam = 0.35; this.char.swim = 0;
    this.vx = this.vz = this.vy = 0;
    if (q) {
      // the pavement beside the road
      const lx = Math.cos(q.heading), lz = -Math.sin(q.heading);
      this.x = q.x + lx * 5; this.z = q.z + lz * 5;
      this.y = w.groundAt(this.x, this.z, _info, q.y + 1);
      if (_info.water) { this.x = q.x; this.z = q.z; this.y = q.y; }
    }
    this.knock = 1.6;
    this._cam = null;
    this.game.hud?.hint?.('You nearly drowned and washed up on shore', 3);
  }

  distTo(car) { return Math.hypot(car.x - this.x, car.z - this.z); }
}

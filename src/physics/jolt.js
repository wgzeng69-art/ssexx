import * as THREE from 'three';
import initJolt from 'jolt-physics';

// Jolt Physics (WebAssembly build) running next to the game's own car and
// walking code. Piece by piece it takes over: this first piece gives the
// world real rigid bodies. The ground under you is a height field, nearby
// walls and poles are static colliders, and your car, traffic and you are
// kinematic bodies that shove loose props (cones, bins, barrels, crates)
// around with real collisions and friction.
const LAYER_STATIC = 0, LAYER_MOVING = 1;
const FIELD_N = 64, FIELD_CELL = 1.5; // height field: 64 samples at 1.5 m = 94 m square
const REBUILD_DIST = 26;
const STATIC_R = 55;

export class Physics {
  static async create(game) {
    const Jolt = await initJolt();
    return new Physics(game, Jolt);
  }

  constructor(game, Jolt) {
    this.game = game;
    this.J = Jolt;
    const settings = new Jolt.JoltSettings();
    const filter = new Jolt.ObjectLayerPairFilterTable(2);
    filter.EnableCollision(LAYER_STATIC, LAYER_MOVING);
    filter.EnableCollision(LAYER_MOVING, LAYER_MOVING);
    const bp = new Jolt.BroadPhaseLayerInterfaceTable(2, 2);
    bp.MapObjectToBroadPhaseLayer(LAYER_STATIC, new Jolt.BroadPhaseLayer(0));
    bp.MapObjectToBroadPhaseLayer(LAYER_MOVING, new Jolt.BroadPhaseLayer(1));
    settings.mObjectLayerPairFilter = filter;
    settings.mBroadPhaseLayerInterface = bp;
    settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(bp, 2, filter, 2);
    this.jolt = new Jolt.JoltInterface(settings);
    Jolt.destroy(settings);
    this.system = this.jolt.GetPhysicsSystem();
    this.bodies = this.system.GetBodyInterface();
    this.system.SetGravity(new Jolt.Vec3(0, -9.81, 0));
    this.acc = 0;
    this.ground = null;          // { id, cx, cz }
    this.statics = new Map();    // obstacle -> body id
    this.props = [];             // { body, mesh, home }
    this.kin = new Map();        // car/char -> { id, shape key }
    this._v = new Jolt.Vec3(); this._r = new Jolt.RVec3(); this._q = new Jolt.Quat();
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this._propGeo = {
      cone: new THREE.ConeGeometry(0.22, 0.7, 6).translate(0, 0.35, 0),
      bin: new THREE.CylinderGeometry(0.3, 0.26, 0.9, 6).translate(0, 0.45, 0),
      crate: new THREE.BoxGeometry(0.7, 0.7, 0.7).translate(0, 0.35, 0),
      barrel: new THREE.CylinderGeometry(0.3, 0.3, 0.9, 8).translate(0, 0.45, 0),
    };
    this._propMat = {
      cone: new THREE.MeshStandardMaterial({ color: '#ff6a1a', roughness: 0.7 }),
      bin: new THREE.MeshStandardMaterial({ color: '#2f6f4f', roughness: 0.8 }),
      crate: new THREE.MeshStandardMaterial({ color: '#a8793f', roughness: 0.9 }),
      barrel: new THREE.MeshStandardMaterial({ color: '#2c5fb0', roughness: 0.6 }),
    };
    this.ready = true;
    this.spawnCx = null;
  }

  // ---- helpers
  _make(shape, x, y, z, qy, motion, layer) {
    const J = this.J;
    this._r.Set(x, y, z);
    this._q.Set(0, Math.sin(qy / 2), 0, Math.cos(qy / 2));
    const cs = new J.BodyCreationSettings(shape, this._r, this._q, motion, layer);
    const body = this.bodies.CreateBody(cs);
    J.destroy(cs);
    this.bodies.AddBody(body.GetID(), motion === J.EMotionType_Static ? J.EActivation_DontActivate : J.EActivation_Activate);
    return body;
  }

  _remove(body) {
    this.bodies.RemoveBody(body.GetID());
    this.bodies.DestroyBody(body.GetID());
  }

  // ---- ground: a height field sampled from the game's walking surface
  _rebuildGround(x, z) {
    const J = this.J, w = this.game.world;
    const x0 = Math.round(x / FIELD_CELL) * FIELD_CELL - (FIELD_N / 2) * FIELD_CELL;
    const z0 = Math.round(z / FIELD_CELL) * FIELD_CELL - (FIELD_N / 2) * FIELD_CELL;
    const hs = new J.HeightFieldShapeSettings();
    hs.mSampleCount = FIELD_N;
    hs.mBlockSize = 4;
    hs.mBitsPerSample = 8;
    hs.mOffset = new J.Vec3(x0, 0, z0);
    hs.mScale = new J.Vec3(FIELD_CELL, 1, FIELD_CELL);
    hs.mHeightSamples.resize(FIELD_N * FIELD_N);
    const info = {};
    let lo = 1e9, hi = -1e9;
    const hv = new Float32Array(FIELD_N * FIELD_N);
    for (let j = 0; j < FIELD_N; j++) for (let i = 0; i < FIELD_N; i++) {
      info.wall = false;
      const y = w.groundAt(x0 + i * FIELD_CELL, z0 + j * FIELD_CELL, info, this._refY);
      hv[j * FIELD_N + i] = y;
      if (y < lo) lo = y; if (y > hi) hi = y;
    }
    hs.mMinHeightValue = lo - 0.01;
    hs.mMaxHeightValue = hi + 0.01;
    const ptr = J.getPointer(hs.mHeightSamples.data()) / 4;
    J.HEAPF32.set(hv, ptr);
    const res = hs.Create();
    if (res.HasError()) { console.warn('jolt height field', res.GetError().c_str()); J.destroy(hs); return; }
    const shape = res.Get();
    if (this.ground) this._remove(this.ground.body);
    const body = this._make(shape, 0, 0, 0, 0, J.EMotionType_Static, LAYER_STATIC);
    this.ground = { body, cx: x, cz: z };
    J.destroy(hs);
  }

  // ---- static colliders from the game's obstacle grid
  _syncStatics(x, z) {
    const J = this.J, w = this.game.world, C = w._cell;
    const want = new Set();
    for (let gx = Math.floor((x - STATIC_R) / C); gx <= Math.floor((x + STATIC_R) / C); gx++) {
      for (let gz = Math.floor((z - STATIC_R) / C); gz <= Math.floor((z + STATIC_R) / C); gz++) {
        for (const o of w.obGrid.get(gx + ',' + gz) || []) want.add(o);
      }
    }
    for (const [o, body] of this.statics) if (!want.has(o)) { this._remove(body); this.statics.delete(o); }
    let made = 0;
    for (const o of want) {
      if (this.statics.has(o) || made > 40) continue;
      const gy = w.groundAt(o.x, o.z, {}, this._refY);
      const y0 = o.y0 !== undefined ? o.y0 : gy;
      const h = Math.min(o.h || 6, 14);
      let shape;
      if (o.r) shape = new J.CylinderShape(h / 2, o.r, 0.02);
      else shape = new J.BoxShape(new J.Vec3(o.w / 2, h / 2, o.d / 2), 0.02);
      const yaw = o.yaw || 0;
      const body = this._make(shape, o.x, y0 + h / 2, o.z, -yaw * 0 + (o.r ? 0 : yaw), J.EMotionType_Static, LAYER_STATIC);
      this.statics.set(o, body);
      made++;
    }
  }

  // ---- loose props scattered near where you are
  _spawnProps(x, z) {
    const J = this.J, w = this.game.world;
    // drop the ones far away
    for (let k = this.props.length - 1; k >= 0; k--) {
      const p = this.props[k], pos = p.body.GetPosition();
      if (Math.hypot(pos.GetX() - x, pos.GetZ() - z) > 170) {
        this._remove(p.body); this.group.remove(p.mesh); this.props.splice(k, 1);
      }
    }
    if (this.props.length >= 36) return;
    const info = {};
    for (let tries = 0; tries < 40 && this.props.length < 36; tries++) {
      const a = Math.random() * Math.PI * 2, d = 25 + Math.random() * 120;
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      const near = w.track.nearestIndex(px, pz, 3);
      if (near.index < 0) continue;
      const pr = w.track.project ? w.track.project(px, pz, near.index, {}) : null;
      info.wall = false;
      const y = w.groundAt(px, pz, info, this._refY);
      if (info.wall || info.water) continue;
      if (w.obstaclesNear(px, pz).some((o) => Math.hypot(o.x - px, o.z - pz) < (o.r || Math.hypot(o.w, o.d) / 2) + 1)) continue;
      const kinds = ['cone', 'cone', 'cone', 'bin', 'crate', 'barrel'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      let shape, sy;
      if (kind === 'cone') { shape = new J.CylinderShape(0.35, 0.2, 0.02); sy = 0.35; }
      else if (kind === 'bin') { shape = new J.CylinderShape(0.45, 0.28, 0.02); sy = 0.45; }
      else if (kind === 'crate') { shape = new J.BoxShape(new J.Vec3(0.35, 0.35, 0.35), 0.02); sy = 0.35; }
      else { shape = new J.CylinderShape(0.45, 0.3, 0.02); sy = 0.45; }
      const body = this._make(shape, px, y + sy + 0.05, pz, Math.random() * 6, J.EMotionType_Dynamic, LAYER_MOVING);
      body.SetFriction(0.7); body.SetRestitution(0.15);
      const mesh = new THREE.Mesh(this._propGeo[kind], this._propMat[kind]);
      mesh.castShadow = true;
      mesh.userData.sy = sy;
      this.group.add(mesh);
      this.props.push({ body, mesh });
    }
  }

  // ---- cars and the walker as kinematic bodies
  _kinematic(key, x, y, z, yaw, hx, hy, hz, dt) {
    const J = this.J;
    let k = this.kin.get(key);
    if (!k) {
      const shape = new J.BoxShape(new J.Vec3(hx, hy, hz), 0.02);
      const body = this._make(shape, x, y, z, yaw, J.EMotionType_Kinematic, LAYER_MOVING);
      k = { body, seen: 0 };
      this.kin.set(key, k);
    }
    this._r.Set(x, y, z);
    this._q.Set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    this.bodies.MoveKinematic(k.body.GetID(), this._r, this._q, dt);
    k.seen = this._frame;
  }

  update(dt, cars, walker) {
    if (!this.ready) return;
    dt = Math.min(dt, 0.05);
    this._frame = (this._frame || 0) + 1;
    const f = walker || cars[0];
    if (!f) return;
    this._refY = f.y + 2;
    const fx = f.x, fz = f.z;
    if (!this.ground || Math.hypot(fx - this.ground.cx, fz - this.ground.cz) > REBUILD_DIST) {
      this._rebuildGround(fx, fz);
      this._syncStatics(fx, fz);
    } else if (this._frame % 30 === 0) this._syncStatics(fx, fz);
    if (this.spawnCx === null || Math.hypot(fx - this.spawnCx, fz - this.spawnCz) > 60) {
      this.spawnCx = fx; this.spawnCz = fz;
      this._spawnProps(fx, fz);
    }
    // kinematic bodies for the cars close to you and for the walker
    for (const c of cars) {
      if (!c.dims || Math.hypot(c.x - fx, c.z - fz) > 70) continue;
      const d = c.dims;
      this._kinematic(c, c.x, c.y + d.H * 0.5 + 0.1, c.z, c.heading, d.W / 2, d.H * 0.5 - 0.05, d.L / 2, dt);
    }
    if (walker) this._kinematic(walker, walker.x, walker.y + 0.9, walker.z, walker.heading || 0, 0.3, 0.9, 0.3, dt);
    for (const [key, k] of this.kin) if (k.seen !== this._frame) { this._remove(k.body); this.kin.delete(key); }
    // fixed 60 Hz steps
    this.acc += dt;
    let n = 0;
    while (this.acc >= 1 / 60 && n < 3) { this.jolt.Step(1 / 60, 1); this.acc -= 1 / 60; n++; }
    if (n === 3) this.acc = 0;
    for (const p of this.props) {
      const pos = p.body.GetPosition(), q = p.body.GetRotation();
      p.mesh.position.set(pos.GetX(), pos.GetY() - p.mesh.userData.sy, pos.GetZ());
      p.mesh.quaternion.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      // knocked far below the world: respawn later
      if (pos.GetY() < -50) pos.SetY?.(0);
    }
  }
}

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
    this.rags = new Set();
    this.debris = [];            // crash pieces: { body, mesh, t }
    this._dGeo = new THREE.BoxGeometry(1, 1, 1);
    this._dMat = new THREE.MeshStandardMaterial({ roughness: 0.5 });
    this._glassMat = new THREE.MeshStandardMaterial({ color: '#9fc6d9', roughness: 0.1, transparent: true, opacity: 0.7 });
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
    return; // no loose cones, crates or barrels on the road
    const J = this.J, w = this.game.world;
    // drop the ones far away
    for (let k = this.props.length - 1; k >= 0; k--) {
      const p = this.props[k], pos = p.body.GetPosition();
      const gx = this.ground ? this.ground.cx : x, gz = this.ground ? this.ground.cz : z;
      if (Math.hypot(pos.GetX() - gx, pos.GetZ() - gz) > 44 || pos.GetY() < -20) { // left the height field: would fall through
        this._remove(p.body); this.group.remove(p.mesh); this.props.splice(k, 1);
      }
    }
    if (this.props.length >= 48) return;
    const info = {};
    let stacks = this.props.filter((q) => q.stack).length ? 0 : 2; // a couple of crate pyramids to smash through
    for (let tries = 0; tries < 40 && this.props.length < 48; tries++) {
      const a = Math.random() * Math.PI * 2, d = 10 + Math.random() * 30;
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      const near = w.track.nearestIndex(px, pz, 3);
      if (near.index < 0) continue;
      const pr = w.track.project ? w.track.project(px, pz, near.index, {}) : null;
      info.wall = false;
      const y = w.groundAt(px, pz, info, this._refY);
      if (info.wall || info.water) continue;
      if (w.obstaclesNear(px, pz).some((o) => Math.hypot(o.x - px, o.z - pz) < (o.r || Math.hypot(o.w, o.d) / 2) + 1)) continue;
      if (stacks > 0) { stacks--; this._pyramid(px, y, pz, Math.random() * 6); continue; }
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

  // a pyramid of crates (4-3-2-1) that collapses when a car ploughs into it
  _pyramid(x, y, z, yaw) {
    const J = this.J, c = Math.cos(yaw), sn = Math.sin(yaw);
    for (let row = 0; row < 4; row++) for (let i = 0; i < 4 - row; i++) {
      const lx = (i - (3 - row) / 2) * 0.76;
      const shape = new J.BoxShape(new J.Vec3(0.35, 0.35, 0.35), 0.02);
      const body = this._make(shape, x + lx * c, y + 0.37 + row * 0.72, z - lx * sn, yaw, J.EMotionType_Dynamic, LAYER_MOVING);
      body.SetFriction(0.8); body.SetRestitution(0.05);
      const mesh = new THREE.Mesh(this._propGeo.crate, this._propMat.crate);
      mesh.castShadow = true; mesh.userData.sy = 0.35;
      this.group.add(mesh);
      this.props.push({ body, mesh, stack: true });
    }
  }

  // ---- crash debris: bumper chunks, panels and glass shards that really tumble
  burst(x, y, z, vx, vz, color, strength) {
    if (!this.ready) return;
    const J = this.J, n = Math.min(10, 3 + Math.floor(strength * 0.6));
    for (let i = 0; i < n; i++) {
      if (this.debris.length >= 70) this._dropDebris(0);
      const glass = i % 3 === 0;
      const w = glass ? 0.06 + Math.random() * 0.1 : 0.12 + Math.random() * 0.3;
      const h = glass ? 0.05 : 0.05 + Math.random() * 0.1;
      const d = glass ? 0.06 + Math.random() * 0.1 : 0.15 + Math.random() * 0.4;
      const shape = new J.BoxShape(new J.Vec3(w / 2, h / 2, d / 2), 0.01);
      const body = this._make(shape, x + (Math.random() - 0.5) * 0.8, y + 0.3 + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.8, Math.random() * 6, J.EMotionType_Dynamic, LAYER_MOVING);
      body.SetFriction(0.6); body.SetRestitution(0.3);
      this.bodies.SetMotionQuality(body.GetID(), J.EMotionQuality_LinearCast);
      const k = 0.35 + Math.random() * 0.4;
      this._v.Set(vx * k + (Math.random() - 0.5) * strength * 0.5, 2 + Math.random() * strength * 0.25, vz * k + (Math.random() - 0.5) * strength * 0.5);
      body.SetLinearVelocity(this._v);
      this._v.Set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
      body.SetAngularVelocity(this._v);
      const mat = glass ? this._glassMat : this._dMat.clone();
      if (!glass) mat.color.copy(color || new THREE.Color('#888'));
      const mesh = new THREE.Mesh(this._dGeo, mat);
      mesh.scale.set(w, h, d);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.debris.push({ body, mesh, t: 0, own: !glass });
    }
  }

  _dropDebris(k) {
    const d = this.debris[k];
    this._remove(d.body); this.group.remove(d.mesh);
    if (d.own) d.mesh.material.dispose();
    this.debris.splice(k, 1);
  }

  // ---- ragdolls: a person as six jointed boxes that flop and tumble
  ragdoll(x, y, z, heading, vx, vz, cols) {
    if (!this.ready) return null;
    const J = this.J, ch = Math.cos(heading), sh = Math.sin(heading);
    const W = (lx, ly) => [x + lx * ch, y + ly, z - lx * sh]; // local side offset -> world
    const defs = [
      ['torso', 0, 1.18, 0.36, 0.6, 0.24, cols.shirt],
      ['head', 0, 1.62, 0.23, 0.23, 0.23, cols.skin],
      ['armL', 0.25, 1.15, 0.1, 0.56, 0.1, cols.shirt],
      ['armR', -0.25, 1.15, 0.1, 0.56, 0.1, cols.shirt],
      ['legL', 0.1, 0.5, 0.14, 0.8, 0.15, cols.pants],
      ['legR', -0.1, 0.5, 0.14, 0.8, 0.15, cols.pants],
    ];
    const gf = new J.GroupFilterTable(6);
    for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) gf.DisableCollision(a, b);
    this._ragId = (this._ragId || 0) + 1;
    const parts = [];
    defs.forEach(([name, lx, ly, w, h, d, col], i) => {
      const [px, py, pz] = W(lx, ly);
      const shape = new J.BoxShape(new J.Vec3(w / 2, h / 2, d / 2), 0.01);
      this._r.Set(px, py, pz);
      this._q.Set(0, Math.sin(heading / 2), 0, Math.cos(heading / 2));
      const cs = new J.BodyCreationSettings(shape, this._r, this._q, J.EMotionType_Dynamic, LAYER_MOVING);
      cs.mCollisionGroup.SetGroupFilter(gf);
      cs.mCollisionGroup.SetGroupID(this._ragId);
      cs.mCollisionGroup.SetSubGroupID(i);
      cs.mLinearDamping = 0.15; cs.mAngularDamping = 0.5;
      const body = this.bodies.CreateBody(cs);
      J.destroy(cs);
      this.bodies.AddBody(body.GetID(), J.EActivation_Activate);
      body.SetFriction(0.8);
      this._v.Set(vx + (Math.random() - 0.5) * 1.5, 3 + Math.random() * 2, vz + (Math.random() - 0.5) * 1.5);
      body.SetLinearVelocity(this._v);
      const mesh = new THREE.Mesh(this._dGeo, new THREE.MeshStandardMaterial({ color: col, roughness: 0.8 }));
      mesh.scale.set(w, h, d); mesh.castShadow = true;
      this.group.add(mesh);
      parts.push({ body, mesh });
    });
    const joint = (a, b, jx, jy, ax, ay, az, half) => {
      const [wx, wy, wz] = W(jx, jy);
      const cs = new J.ConeConstraintSettings();
      cs.mSpace = J.EConstraintSpace_WorldSpace;
      cs.mPoint1 = new J.RVec3(wx, wy, wz); cs.mPoint2 = new J.RVec3(wx, wy, wz);
      // twist axes in world space (rotated by the heading about Y)
      const tx = ax * ch + az * sh, tz = -ax * sh + az * ch;
      cs.mTwistAxis1 = new J.Vec3(tx, ay, tz); cs.mTwistAxis2 = new J.Vec3(tx, ay, tz);
      cs.mHalfConeAngle = half;
      const c = cs.Create(parts[a].body, parts[b].body);
      J.destroy(cs);
      this.system.AddConstraint(c);
      return c;
    };
    const cons = [
      joint(0, 1, 0, 1.5, 0, 1, 0, 0.7),
      joint(0, 2, 0.22, 1.43, 0, -1, 0, 1.4),
      joint(0, 3, -0.22, 1.43, 0, -1, 0, 1.4),
      joint(0, 4, 0.1, 0.92, 0, -1, 0, 1.0),
      joint(0, 5, -0.1, 0.92, 0, -1, 0, 1.0),
    ];
    const self = this;
    const rag = {
      pos() { const p = parts[0].body.GetPosition(); return { x: p.GetX(), y: p.GetY(), z: p.GetZ() }; },
      remove() {
        for (const c of cons) self.system.RemoveConstraint(c);
        for (const pt of parts) { self._remove(pt.body); self.group.remove(pt.mesh); pt.mesh.material.dispose(); }
        self.rags.delete(this);
      },
      parts,
    };
    this.rags.add(rag);
    return rag;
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
      this.spawnCx = null; // re-run the prop pass on the new field
    } else if (this._frame % 30 === 0) this._syncStatics(fx, fz);
    if (this.spawnCx === null || Math.hypot(fx - this.spawnCx, fz - this.spawnCz) > 20) {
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
    for (const rg of this.rags) for (const pt of rg.parts) {
      const pos = pt.body.GetPosition(), q = pt.body.GetRotation();
      pt.mesh.position.set(pos.GetX(), pos.GetY(), pos.GetZ());
      pt.mesh.quaternion.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
    }
    for (let k = this.debris.length - 1; k >= 0; k--) {
      const d = this.debris[k];
      d.t += dt;
      if (d.t > 14 || d.body.GetPosition().GetY() < -20) { this._dropDebris(k); continue; }
      const pos = d.body.GetPosition(), q = d.body.GetRotation();
      d.mesh.position.set(pos.GetX(), pos.GetY(), pos.GetZ());
      d.mesh.quaternion.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
    }
    for (const p of this.props) {
      const pos = p.body.GetPosition(), q = p.body.GetRotation();
      p.mesh.position.set(pos.GetX(), pos.GetY() - p.mesh.userData.sy, pos.GetZ());
      p.mesh.quaternion.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      // knocked far below the world: respawn later
      if (pos.GetY() < -50) pos.SetY?.(0);
    }
  }
}

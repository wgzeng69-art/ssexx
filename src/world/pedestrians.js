import * as THREE from 'three';

// People walking the pavements. Each walker keeps to the built pavement on
// one side of a street (turning back where it ends), steps back from the
// kerb when a car comes at it and is knocked down if hit. All of them are
// drawn with a handful of instanced body parts (torso, head, hair, two arms,
// two legs), posed every frame for a simple walk cycle. Walkers are only
// recycled (moved near you again) where the camera can't see them.

const SKIN = ['#8d5a3b', '#a8714a', '#c48a5f', '#e0b48a', '#6b4329', '#d9a27a'];
const SHIRT = ['#e8e4da', '#1f2933', '#c8312b', '#1d5fa8', '#2d8a4b', '#f2c230', '#7b2cbf', '#e8732a', '#13a8c4', '#ffffff', '#6b7280', '#d97ab0'];
const PANTS = ['#1f2a3a', '#2b2b2b', '#3b4a5c', '#6b5a43', '#d9d4c7', '#22324a', '#5a3d2b'];
const HAIR = ['#120d0a', '#1f1610', '#2e2018', '#5a3d2b', '#0b0b0b'];

const KEEP = 230, KEEP_SEEN = 340; // recycle beyond KEEP when out of view, always beyond KEEP_SEEN

export class Pedestrians {
  constructor(scene, net, count = 90) {
    this.net = net;
    this.scene = scene;
    this.N = count;
    this.n = 0;
    this.R = net.roadY;
    const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 3, 8);
    const parts = {
      torso: cap(0.19, 0.38).scale(1, 1, 0.68),
      head: new THREE.SphereGeometry(0.115, 10, 8),
      hair: new THREE.SphereGeometry(0.122, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 0.012, -0.008),
      arm: cap(0.055, 0.52).translate(0, -0.29, 0), // pivot at the shoulder
      leg: cap(0.075, 0.74).translate(0, -0.42, 0), // pivot at the hip
    };
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const mk = (geo, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true; m.receiveShadow = true;
      m.count = 0;
      m.setColorAt(0, new THREE.Color());
      scene.add(m);
      return m;
    };
    const N = count;
    this.m = { torso: mk(parts.torso, N), head: mk(parts.head, N), hair: mk(parts.hair, N), arm: mk(parts.arm, N * 2), leg: mk(parts.leg, N * 2) };
    this.peds = [];
    const C = (a) => new THREE.Color(a[Math.floor(Math.random() * a.length)]);
    for (let k = 0; k < N; k++) {
      this.peds.push({
        rd: null, s: 0, dir: 1, side: 1, off: 0, speed: 1.3, phase: Math.random() * 6.3, scale: 0.9 + Math.random() * 0.17,
        x: 0, y: 0, z: 0, heading: 0, wait: 0,
        back: 0, alert: 0, maxB: null, facing: false, startle: 0, // stepped back from the kerb (m), time left on alert
        down: 0, lie: 0, kx: 0, kz: 0, dx: 0, dz: 0, // knocked down: timer, pose, slide velocity, offset from the pavement
        skin: C(SKIN), shirt: C(SHIRT), pants: C(PANTS), hair: C(HAIR), isPed: true, dims: { L: 0.5, W: 0.5 },
      });
    }
    this.active = false;
    this.cam = null;
  }

  dispose() {
    for (const m of Object.values(this.m)) { this.scene.remove(m); m.dispose?.(); }
  }

  start(focus, n = this.N) {
    this.active = true;
    this.n = Math.min(n, this.N);
    for (let k = 0; k < this.n; k++) this._place(this.peds[k], focus, 5, 190, false);
  }
  stop() {
    this.active = false;
    for (const m of Object.values(this.m)) m.count = 0;
  }

  // is (x, z) in front of the camera (roughly in view)?
  _seen(x, z) {
    const c = this._cv;
    if (!c) return false;
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    return d < 700 && dx * c.fx + dz * c.fz > d * 0.45 - 6;
  }

  _hasWalk(rd, i, side) {
    return !!(rd.kerb && rd.kerb[Math.max(0, Math.min(rd.N - 1, i))] & (side < 0 ? 1 : 2));
  }

  _place(p, f, r0, r1, hidden = true) {
    const net = this.net;
    for (let tries = 0; tries < 50; tries++) {
      const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0);
      const n = net.nearest(f.x + Math.cos(a) * r, f.z + Math.sin(a) * r, 2, -1, {}, true);
      if (!n || n.dist > 40) continue;
      const rd = n.road;
      if (!(rd.walk > 0) || rd.elevated || rd.waterBridge || rd.py[n.i] > this.R + 0.3) continue;
      // busier on the avenues
      if (rd.cls >= 4 && tries < 30 && Math.random() < 0.6) continue;
      let side = Math.random() < 0.5 ? 1 : -1;
      if (!this._hasWalk(rd, n.i, side)) side = -side;
      if (!this._hasWalk(rd, n.i, side) || !this._hasWalk(rd, n.i - 2, side) || !this._hasWalk(rd, n.i + 2, side)) continue;
      p.rd = rd; p.s = rd.s[n.i]; p.side = side; p.dir = Math.random() < 0.5 ? 1 : -1;
      p.off = 0.45 + Math.random() * Math.max(0.05, rd.walk - 1.5); // room behind to step back
      p.speed = 1.05 + Math.random() * 0.6;
      p.back = 0; p.alert = 0; p.maxB = null; p.startle = 0; p.down = 0; p.lie = 0; p.dx = p.dz = p.kx = p.kz = 0; p.wait = 0;
      this._spot(p, _v);
      // new arrivals appear out of sight (when possible)
      if (hidden && tries < 40 && this._seen(_v.x, _v.z)) continue;
      if (net.roadNear(_v.x, _v.z, 1.2, rd.id)) continue; // a pavement squeezed against another street
      p.x = _v.x; p.z = _v.z; p.y = _v.y;
      p.heading = Math.atan2(rd.tx[n.i] * p.dir, rd.tz[n.i] * p.dir);
      return true;
    }
    p.rd = null;
    return false;
  }

  // the point on the pavement for (road, s, side, offset + step back) plus any knock offset
  _spot(p, out) {
    const rd = p.rd, f = Math.max(0, Math.min(rd.N - 1.001, p.s / rd.step));
    const i = Math.floor(f), j = Math.min(rd.N - 1, i + 1), u = f - i;
    const lat = (rd.width[i] * 0.5 + p.off + p.back) * p.side;
    out.x = rd.px[i] + (rd.px[j] - rd.px[i]) * u + rd.rx[i] * lat + p.dx;
    out.z = rd.pz[i] + (rd.pz[j] - rd.pz[i]) * u + rd.rz[i] * lat + p.dz;
    out.y = rd.py[i] + 0.2;
    out.i = i;
    return out;
  }

  update(dt, focus, cars, walker = null, cam = null) {
    if (!this.active) return;
    if (cam) {
      const e = cam.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1;
      this._cv = { x: cam.position.x, z: cam.position.z, fx: -e[8] / l, fz: -e[10] / l };
    } else this._cv = null;
    const T = this.m;
    let n = 0;
    for (let q = 0; q < this.n; q++) {
      const p = this.peds[q];
      if (p.rd) {
        const d = Math.hypot(p.x - focus.x, p.z - focus.z);
        if (d > KEEP_SEEN || (d > KEEP && !this._seen(p.x, p.z))) p.rd = null;
      }
      if (!p.rd) { this._place(p, focus, 120, 210); if (!p.rd) continue; }
      this._step(p, dt, cars, walker);
      this._draw(p, n++);
    }
    for (const k of Object.keys(T)) {
      const m = T[k];
      m.count = k === 'arm' || k === 'leg' ? n * 2 : n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  // how far back from the kerb we can step: a couple of paces, at most just
  // past the pavement's back edge, and never onto another street
  _backRoom(p) {
    const rd = p.rd, pave = Math.max(0, rd.walk - 0.3 - p.off), want = Math.min(Math.max(pave, 0.9), pave + 0.2);
    if (want <= pave) return pave;
    const keep = p.back;
    p.back = want; this._spot(p, _w); p.back = keep;
    return this.net.roadNear(_w.x, _w.z, 1.0, rd.id) ? pave : want;
  }

  _step(p, dt, cars, walker) {
    const rd = p.rd, ox = p.x, oz = p.z;
    // cars: one coming at us (step back from the kerb); one hitting us (knocked down)
    let threat = 0;
    if (p.down <= 0) for (const c of cars) {
      if (!c || !c.dyn) continue;
      const ddx = p.x - c.x, ddz = p.z - c.z;
      if (ddx * ddx + ddz * ddz > 400) continue;
      const sp = c.dyn.u || 0;
      if (Math.abs(sp) < 1.5) continue;
      const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      const ahead = (ddx * fx + ddz * fz) * Math.sign(sp), lat = ddx * fz - ddz * fx;
      const hw = (c.dims ? c.dims.W : 1.9) / 2, hl = (c.dims ? c.dims.L : 4.6) / 2;
      if (Math.abs(ahead) < hl + 0.3 && Math.abs(lat) < hw + 0.3 && Math.abs(sp) > 3) {
        // hit: thrown along with the car, a little to the side
        const k = Math.min(9, Math.abs(sp) * 0.55), sl = lat >= 0 ? 1 : -1;
        p.kx = fx * Math.sign(sp) * k + fz * sl * k * 0.35;
        p.kz = fz * Math.sign(sp) * k - fx * sl * k * 0.35;
        p.down = 2.6 + Math.random();
        p.heading = Math.atan2(p.kx, p.kz);
        threat = 0;
        break;
      }
      if (ahead < -1 || ahead > 6 + Math.abs(sp) * 1.4 || Math.abs(lat) > hw + 2.4) continue;
      threat = 1;
    }
    let moving = false;
    if (p.down > 0) {
      // knocked down: slide to a stop, lie there, get up
      p.down -= dt;
      p.lie = Math.min(1, p.lie + dt * 5);
      p.dx += p.kx * dt; p.dz += p.kz * dt;
      const fr = Math.max(0, 1 - dt * 3.2);
      p.kx *= fr; p.kz *= fr;
    } else if (p.lie > 0) {
      p.lie = Math.max(0, p.lie - dt * 1.6); // getting up
    } else if (Math.hypot(p.dx, p.dz) > 0.05) {
      // back onto the pavement after a fall (or a shove), walking
      const dl = Math.hypot(p.dx, p.dz), st = Math.min(dl, 1.4 * dt);
      p.dx -= p.dx / dl * st; p.dz -= p.dz / dl * st;
      moving = true;
    } else {
      p.dx = p.dz = 0;
      if (threat) p.alert = 1.6;
      if (p.alert > 0) {
        // turn to face the street, then take a few steps backwards toward
        // the buildings and wait for the car to pass
        p.alert -= dt;
        if (p.maxB == null) p.maxB = this._backRoom(p);
        if (p.facing && p.back < p.maxB - 0.02) { p.back = Math.min(p.maxB, p.back + 1.25 * dt); moving = true; }
      } else {
        p.maxB = null;
        if (p.wait > 0) p.wait -= dt;
        else {
          const ns = p.s + p.dir * p.speed * dt;
          const ni = Math.round(ns / rd.step + p.dir * 0.6);
          if (ns < 1 || ns > rd.length - 1 || !this._hasWalk(rd, ni, p.side)) { p.dir = -p.dir; p.wait = 0.4 + Math.random() * 1.6; }
          else { p.s = ns; moving = true; }
        }
        if (p.back > 0) { p.back = Math.max(0, p.back - 0.5 * dt); moving = true; }
      }
    }
    // a walker (you, on foot) bumping into us: shuffle aside
    if (walker && p.down <= 0) {
      const wx = p.x - walker.x, wz = p.z - walker.z, wd = Math.hypot(wx, wz);
      if (wd < 0.7 && wd > 1e-3) { const k = (0.7 - wd) / wd; p.dx += wx * k; p.dz += wz * k; }
    }
    this._spot(p, _v);
    p.x = _v.x; p.y = _v.y; p.z = _v.z;
    // face where we're going; when waiting for a car, face the street
    const vx = p.x - ox, vz = p.z - oz, sp = Math.hypot(vx, vz) / Math.max(dt, 1e-4);
    p.facing = false;
    if (p.down <= 0 && p.lie <= 0) {
      let want = null;
      if (p.alert > 0) want = Math.atan2(-rd.rx[_v.i] * p.side, -rd.rz[_v.i] * p.side); // facing the street (stepping back)
      else if (moving && sp > 0.2) want = Math.atan2(vx, vz);
      if (want !== null) {
        let dh = want - p.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        const rate = p.alert > 0 ? 9 : 7;
        p.heading += Math.max(-dt * rate, Math.min(dt * rate, dh));
        p.facing = Math.abs(dh) < 0.5;
      }
    }
    p.startle += ((p.alert > 0 && p.down <= 0 ? 1 : 0) - p.startle) * Math.min(1, dt * 8);
    // walk cycle from how fast we actually move (backwards when stepping back)
    if (moving && p.down <= 0 && p.lie <= 0) p.phase += dt * Math.max(1.1, Math.min(3, sp)) * 4.2 * (p.alert > 0 ? -1 : 1);
    else p.phase += (Math.round(p.phase / Math.PI) * Math.PI - p.phase) * Math.min(1, dt * 6); // ease to standing
  }

  _draw(p, k) {
    const T = this.m, sw = Math.sin(p.phase), s = p.scale, lie = p.lie;
    const bob = lie > 0 ? 0 : Math.abs(Math.cos(p.phase)) * 0.035 * s;
    _base.makeRotationY(p.heading).setPosition(p.x, p.y + bob + lie * 0.12, p.z);
    if (lie > 0) _base.multiply(_r.makeRotationX(lie * Math.PI * 0.48)); // fall forward, pivot at the feet
    _sc.makeScale(s, s, s);
    _base.multiply(_sc);
    const lean = lie > 0 ? 0 : p.alert > 0 ? -0.08 : 0.04;
    _m.copy(_base).multiply(_t.makeTranslation(0, 1.18, 0)).multiply(_r.makeRotationX(lean));
    T.torso.setMatrixAt(k, _m); T.torso.setColorAt(k, p.shirt);
    _m.copy(_base).multiply(_t.makeTranslation(0, 1.62, 0.02 + lean * 0.4));
    T.head.setMatrixAt(k, _m); T.head.setColorAt(k, p.skin);
    T.hair.setMatrixAt(k, _m); T.hair.setColorAt(k, p.hair);
    const spread = lie > 0 ? 0.6 * lie : 0;
    for (const side of [-1, 1]) {
      const j = k * 2 + (side > 0 ? 1 : 0);
      const st = p.startle * (1 - lie);
      _m.copy(_base).multiply(_t.makeTranslation(side * 0.25, 1.43, 0)).multiply(_r.makeRotationX(-sw * side * 0.5 * (1 - st * 0.6) - spread * 1.6 - st * 0.75)).multiply(_r2.makeRotationZ(side * (0.08 + spread + st * 0.25)));
      T.arm.setMatrixAt(j, _m); T.arm.setColorAt(j, p.shirt);
      _m.copy(_base).multiply(_t.makeTranslation(side * 0.1, 0.92, 0)).multiply(_r.makeRotationX(sw * side * 0.55)).multiply(_r2.makeRotationZ(side * spread * 0.3));
      T.leg.setMatrixAt(j, _m); T.leg.setColorAt(j, p.pants);
    }
  }
}

const _v = { x: 0, y: 0, z: 0, i: 0 }, _w = { x: 0, y: 0, z: 0, i: 0 };
const _base = new THREE.Matrix4(), _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _r = new THREE.Matrix4(), _r2 = new THREE.Matrix4(), _sc = new THREE.Matrix4();

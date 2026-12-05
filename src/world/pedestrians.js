import * as THREE from 'three';

// People walking the pavements. Each walker follows a street's pavement at
// its own pace, turns onto another street at corners (or turns back), and
// steps out of the way of a car coming at it. All of them are drawn with a
// handful of instanced body parts (torso, head, hair, two arms, two legs),
// posed every frame for a simple walk cycle.

const SKIN = ['#8d5a3b', '#a8714a', '#c48a5f', '#e0b48a', '#6b4329', '#d9a27a'];
const SHIRT = ['#e8e4da', '#1f2933', '#c8312b', '#1d5fa8', '#2d8a4b', '#f2c230', '#7b2cbf', '#e8732a', '#13a8c4', '#ffffff', '#6b7280', '#d97ab0'];
const PANTS = ['#1f2a3a', '#2b2b2b', '#3b4a5c', '#6b5a43', '#d9d4c7', '#22324a', '#5a3d2b'];
const HAIR = ['#120d0a', '#1f1610', '#2e2018', '#5a3d2b', '#0b0b0b'];

export class Pedestrians {
  constructor(scene, net, count = 90) {
    this.net = net;
    this.scene = scene;
    this.N = count;
    this.R = net.roadY;
    // streets with a pavement, at ground level
    this.walkRoads = net.roads.filter((rd) => rd.walk > 0 && !rd.elevated && !rd.waterBridge && rd.length > 25);
    const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 3, 8);
    const parts = {
      torso: cap(0.19, 0.38).scale(1, 1, 0.68).translate(0, 0, 0),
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
        x: 0, y: 0, z: 0, heading: 0, dodge: 0, dvx: 0, dvz: 0, dx: 0, dz: 0, wait: 0,
        skin: C(SKIN), shirt: C(SHIRT), pants: C(PANTS), hair: C(HAIR), isPed: true, dims: { L: 0.5, W: 0.5 },
      });
    }
    this.active = false;
  }

  dispose() {
    for (const m of Object.values(this.m)) { this.scene.remove(m); m.dispose?.(); }
  }

  start(focus, n = this.N) {
    this.active = true;
    this.n = Math.min(n, this.N);
    for (let k = 0; k < this.n; k++) this._place(this.peds[k], focus, 5, 190);
  }
  stop() {
    this.active = false;
    for (const m of Object.values(this.m)) m.count = 0;
  }

  _place(p, f, r0, r1) {
    const net = this.net;
    for (let tries = 0; tries < 40; tries++) {
      const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0);
      const n = net.nearest(f.x + Math.cos(a) * r, f.z + Math.sin(a) * r, 2, -1, {}, true);
      if (!n || n.dist > 40) continue;
      const rd = n.road;
      if (!(rd.walk > 0) || rd.elevated || rd.waterBridge || rd.length < 25 || rd.py[n.i] > this.R + 0.3) continue;
      // busier on the avenues
      if (rd.cls >= 4 && tries < 30 && Math.random() < 0.6) continue;
      p.rd = rd; p.s = rd.s[n.i]; p.dir = Math.random() < 0.5 ? 1 : -1; p.side = Math.random() < 0.5 ? 1 : -1;
      p.off = 0.45 + Math.random() * Math.max(0.1, rd.walk - 0.9);
      p.speed = 1.05 + Math.random() * 0.6;
      p.dodge = 0; p.dx = p.dz = 0; p.wait = 0;
      this._pose(p);
      return true;
    }
    p.rd = null;
    return false;
  }

  // position on the pavement from (road, s, side, offset)
  _pose(p) {
    const rd = p.rd, f = Math.max(0, Math.min(rd.N - 1.001, p.s / rd.step));
    const i = Math.floor(f), j = Math.min(rd.N - 1, i + 1), u = f - i;
    const lat = (rd.width[i] * 0.5 + p.off) * p.side;
    const bx = rd.px[i] + (rd.px[j] - rd.px[i]) * u, bz = rd.pz[i] + (rd.pz[j] - rd.pz[i]) * u;
    p.x = bx + rd.rx[i] * lat + p.dx; p.z = bz + rd.rz[i] * lat + p.dz;
    p.y = rd.py[i] + 0.2;
    p.heading = Math.atan2(rd.tx[i] * p.dir, rd.tz[i] * p.dir);
  }

  // at the end of a street: carry on along another one with a pavement, or turn back
  _corner(p) {
    const rd = p.rd, atEnd = p.dir > 0 ? rd.N - 1 : 0;
    const opts = rd.links.filter((l) => Math.abs(l.i - atEnd) < 3).map((l) => [this.net.roads[l.b], l.j]).filter(([b]) => b.walk > 0 && !b.elevated && b.length > 25);
    if (opts.length && Math.random() < 0.85) {
      const [b, j] = opts[Math.floor(Math.random() * opts.length)];
      p.rd = b;
      p.dir = j < b.N / 2 ? 1 : -1;
      p.s = b.s[Math.max(0, Math.min(b.N - 1, j + p.dir * 3))];
      p.off = Math.min(p.off, b.walk - 0.3);
    } else {
      p.dir = -p.dir;
      p.wait = Math.random() * 1.5;
    }
  }

  update(dt, focus, cars, walker = null) {
    if (!this.active) return;
    const T = this.m;
    let n = 0;
    for (let q = 0; q < this.n; q++) {
      const p = this.peds[q];
      if (!p.rd || Math.hypot(p.x - focus.x, p.z - focus.z) > 230) { this._place(p, focus, 120, 210); if (!p.rd) continue; }
      // walk
      if (p.wait > 0) p.wait -= dt;
      else {
        p.s += p.dir * p.speed * dt;
        if (p.s < 2 || p.s > p.rd.length - 2) this._corner(p);
      }
      // a car coming: step back from the kerb (and jump clear when close)
      let threat = 0;
      for (const c of cars) {
        if (!c || !c.dyn) continue;
        const ddx = p.x - c.x, ddz = p.z - c.z;
        const d2 = ddx * ddx + ddz * ddz;
        if (d2 > 144) continue;
        const sp = c.dyn.speed || 0;
        if (sp < 2) continue;
        const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
        const ahead = ddx * fx + ddz * fz, lat = ddx * fz - ddz * fx;
        if (ahead < -2 || Math.abs(lat) > 3.2) continue;
        const k = Math.min(1, (12 - Math.sqrt(d2)) / 8) * Math.min(1, sp / 8);
        if (k > threat) { threat = k; p.dvx = (lat >= 0 ? fz : -fz); p.dvz = (lat >= 0 ? -fx : fx); }
      }
      if (threat > 0) p.dodge = Math.max(p.dodge, 0.9 * threat + 0.1);
      if (p.dodge > 0) {
        p.dodge -= dt * 0.6;
        const push = Math.max(0, p.dodge) * 5.5 * dt;
        p.dx += p.dvx * push; p.dz += p.dvz * push;
      } else {
        p.dx *= 1 - Math.min(1, dt * 0.8); p.dz *= 1 - Math.min(1, dt * 0.8);
      }
      // make room for you when you walk into someone
      if (walker) {
        const wx = p.x - walker.x, wz = p.z - walker.z, wd = Math.hypot(wx, wz);
        if (wd < 0.75 && wd > 1e-3) { const k = (0.75 - wd) / wd; p.dx += wx * k; p.dz += wz * k; }
      }
      const dl = Math.hypot(p.dx, p.dz);
      if (dl > 4) { p.dx *= 4 / dl; p.dz *= 4 / dl; }
      this._pose(p);
      // walk cycle
      const moving = p.wait <= 0 ? 1 : 0;
      p.phase += dt * p.speed * 4.2 * moving + (p.dodge > 0.2 ? dt * 6 : 0);
      this._draw(p, n++);
    }
    for (const k of Object.keys(T)) {
      const m = T[k];
      m.count = k === 'arm' || k === 'leg' ? n * 2 : n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  _draw(p, k) {
    const T = this.m, sw = Math.sin(p.phase), s = p.scale;
    const bob = Math.abs(Math.cos(p.phase)) * 0.035 * s;
    const lean = p.dodge > 0.3 ? 0.25 : 0.04;
    _base.makeRotationY(p.heading).setPosition(p.x, p.y + bob, p.z);
    _sc.makeScale(s, s, s);
    _base.multiply(_sc);
    // torso
    _m.copy(_base).multiply(_t.makeTranslation(0, 1.18, 0)).multiply(_r.makeRotationX(lean));
    T.torso.setMatrixAt(k, _m); T.torso.setColorAt(k, p.shirt);
    _m.copy(_base).multiply(_t.makeTranslation(0, 1.62, 0.02 + lean * 0.4));
    T.head.setMatrixAt(k, _m); T.head.setColorAt(k, p.skin);
    T.hair.setMatrixAt(k, _m); T.hair.setColorAt(k, p.hair);
    for (const side of [-1, 1]) {
      const j = k * 2 + (side > 0 ? 1 : 0);
      _m.copy(_base).multiply(_t.makeTranslation(side * 0.25, 1.43, 0)).multiply(_r.makeRotationX(-sw * side * 0.5)).multiply(_r2.makeRotationZ(side * 0.08));
      T.arm.setMatrixAt(j, _m); T.arm.setColorAt(j, p.shirt);
      _m.copy(_base).multiply(_t.makeTranslation(side * 0.1, 0.92, 0)).multiply(_r.makeRotationX(sw * side * 0.55));
      T.leg.setMatrixAt(j, _m); T.leg.setColorAt(j, p.pants);
    }
  }
}

const _base = new THREE.Matrix4(), _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _r = new THREE.Matrix4(), _r2 = new THREE.Matrix4(), _sc = new THREE.Matrix4();

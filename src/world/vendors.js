import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Character } from '../onfoot/character.js';

// Street food on the wide pavements: fishball carts, sorbetes (ice cream)
// carts, taho sellers and corn grills. The carts are instanced; the
// nearest vendors are full animated characters (stirring the wok, ringing
// the bell, fanning the grill) and you can walk up and buy something.

export const FOOD = {
  fishball: { label: 'Fishballs', price: 20, eat: 'Fishballs with sweet sauce', sign: ['FISHBALL', 'KIKIAM · KWEK-KWEK'], bg: '#c8312b', canopy: ['#d6322b', '#f2efe6'], steam: true },
  sorbetes: { label: 'Sorbetes', price: 25, eat: 'Dirty ice cream in a cone', sign: ['SORBETES', 'UBE · KESO · TSOKOLATE'], bg: '#e05aa0', canopy: ['#f2c230', '#2f7fd8'], bell: true },
  taho: { label: 'Taho', price: 30, eat: 'Warm taho with arnibal and sago', sign: null, canopy: null },
  mais: { label: 'Inihaw na mais', price: 35, eat: 'Grilled corn with butter', sign: ['INIHAW', 'MAIS · BBQ'], bg: '#2d8a4b', canopy: ['#2d8a4b', '#f2efe6'], smoke: true },
};
const TYPES = Object.keys(FOOD);
const VIEW = 170, FULL = 42, MAXFULL = 4;

const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// one colour per vertex, so a whole cart is a single instanced draw
function painted(geo, col) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { a[k * 3] = c.r; a[k * 3 + 1] = c.g; a[k * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const B = (w, h, d, x, y, z, col) => painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), col);
const C = (r0, r1, h, x, y, z, col, seg = 12, rx = 0) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); if (rx) g.rotateZ(rx); g.translate(x, y, z); return painted(g, col); };
function canopy(y, r, cols) {
  const g = new THREE.ConeGeometry(r, 0.42, 8, 1, true).toNonIndexed();
  g.translate(0, y, 0);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  const c0 = new THREE.Color(cols[0]), c1 = new THREE.Color(cols[1]);
  for (let k = 0; k < n; k++) { const c = Math.floor(k / 3) % 2 ? c1 : c0; a[k * 3] = c.r; a[k * 3 + 1] = c.g; a[k * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}

// local frame: +x faces the street (customers), z along the pavement
function cartGeo(type) {
  const P = [];
  const steel = '#c9ced3', dark = '#26282b', wood = '#8a5a33';
  if (type === 'fishball') {
    P.push(B(0.8, 0.62, 1.5, 0, 0.72, 0, wood), B(0.86, 0.05, 1.56, 0, 1.06, 0, steel));
    P.push(C(0.3, 0.3, 0.06, 0.38, 0.3, -0.45, dark, 14, Math.PI / 2), C(0.3, 0.3, 0.06, -0.38, 0.3, -0.45, dark, 14, Math.PI / 2));
    P.push(B(0.05, 0.5, 0.05, 0, 0.25, 0.65, dark));
    P.push(C(0.3, 0.2, 0.12, 0.05, 1.14, 0.35, dark, 14), C(0.25, 0.25, 0.02, 0.05, 1.19, 0.35, '#b8862a', 14));
    P.push(C(0.07, 0.07, 0.2, 0.25, 1.18, -0.2, '#e8e4da', 8), C(0.07, 0.07, 0.2, 0.25, 1.18, -0.42, '#7a2414', 8), C(0.07, 0.07, 0.2, 0.25, 1.18, -0.62, '#d9b23a', 8));
    for (let q = 0; q < 6; q++) P.push(B(0.012, 0.22, 0.012, 0.32 + (q % 2) * 0.03, 1.32, -0.2 + q * 0.012, '#d8c49a'));
    P.push(C(0.02, 0.02, 2.0, -0.3, 1.0, 0, dark, 6), canopy(2.15, 1.05, FOOD.fishball.canopy));
    P.push(C(0.05, 0.05, 0.28, -0.2, 1.22, -0.55, '#3a7fc0', 8)); // gas tank
  } else if (type === 'sorbetes') {
    P.push(B(0.7, 0.55, 1.35, 0, 0.75, 0, '#f2c230'), B(0.72, 0.18, 1.37, 0, 0.62, 0, '#e05aa0'), B(0.72, 0.1, 1.37, 0, 0.98, 0, '#2f7fd8'));
    P.push(C(0.28, 0.28, 0.06, 0.38, 0.3, -0.35, dark, 14, Math.PI / 2), C(0.28, 0.28, 0.06, -0.38, 0.3, -0.35, dark, 14, Math.PI / 2));
    for (const [z, col] of [[-0.4, '#7b2cbf'], [0, '#f5e6c4'], [0.4, '#6b3b22']]) P.push(C(0.17, 0.17, 0.12, 0, 1.08, z, steel, 14), C(0.18, 0.18, 0.04, 0, 1.16, z, col, 14));
    P.push(B(0.6, 0.04, 0.04, 0, 1.0, 0.75, dark), B(0.04, 0.3, 0.04, 0.28, 0.86, 0.75, dark), B(0.04, 0.3, 0.04, -0.28, 0.86, 0.75, dark));
    P.push(C(0.02, 0.02, 1.7, -0.25, 1.0, -0.6, dark, 6), canopy(1.95, 0.8, FOOD.sorbetes.canopy));
  } else if (type === 'taho') {
    // carried: a yoke over the shoulder with two aluminium buckets, set down for a sale
    P.push(C(0.24, 0.2, 0.42, 0, 0.21, -0.6, steel, 14), C(0.25, 0.25, 0.04, 0, 0.44, -0.6, '#9aa0a6', 14));
    P.push(C(0.2, 0.18, 0.34, 0, 0.17, 0.6, steel, 14), C(0.21, 0.21, 0.04, 0, 0.36, 0.6, '#9aa0a6', 14));
    P.push(C(0.025, 0.025, 1.5, 0, 1.0, 0, '#8a6a3b', 6, Math.PI / 2).rotateY(Math.PI / 2));
    for (const z of [-0.6, 0.6]) P.push(B(0.01, 0.6, 0.01, 0, 0.72, z, '#ddd'));
    P.push(B(0.3, 0.02, 0.3, 0.32, 0.5, 0, '#d8c49a')); // stool with cups
    P.push(C(0.04, 0.035, 0.1, 0.28, 0.56, 0.06, '#f2efe6', 8), C(0.04, 0.035, 0.1, 0.36, 0.56, -0.06, '#f2efe6', 8));
  } else {
    P.push(B(0.6, 0.12, 1.2, 0, 0.82, 0, '#2a2a2a'), B(0.5, 0.02, 1.1, 0, 0.89, 0, '#d65a1f'));
    for (const [x, z] of [[0.25, 0.55], [-0.25, 0.55], [0.25, -0.55], [-0.25, -0.55]]) P.push(B(0.04, 0.78, 0.04, x, 0.39, z, '#3a3a3a'));
    for (let q = 0; q < 5; q++) P.push(C(0.045, 0.045, 0.26, 0, 0.95, -0.4 + q * 0.2, '#e8c04a', 8, Math.PI / 2).rotateY(0));
    P.push(B(0.7, 0.5, 0.6, -0.1, 0.25, 0.9, '#3a7fc0')); // cooler box
    P.push(C(0.02, 0.02, 1.8, -0.35, 0.95, 0, '#26282b', 6), canopy(2.0, 1.0, FOOD.mais.canopy));
  }
  return mergeGeometries(P, false);
}

// a simple standing person (customers, far vendors): one instanced draw
function personGeo(shirt, pants) {
  const P = [];
  const skin = '#a8714a', hair = '#16100c';
  P.push(C(0.075, 0.07, 0.82, 0.1, 0.41, 0, pants, 8), C(0.075, 0.07, 0.82, -0.1, 0.41, 0, pants, 8));
  P.push(painted(new THREE.CapsuleGeometry(0.19, 0.38, 3, 8).scale(1, 1, 0.68).translate(0, 1.15, 0), shirt));
  P.push(C(0.055, 0.05, 0.6, 0.25, 1.05, 0, shirt, 6), C(0.055, 0.05, 0.6, -0.25, 1.05, 0, shirt, 6));
  P.push(painted(new THREE.SphereGeometry(0.115, 10, 8).translate(0, 1.6, 0), skin));
  P.push(painted(new THREE.SphereGeometry(0.122, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 1.615, -0.01), hair));
  return mergeGeometries(P, false);
}

function signTex(lines, bg) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 256, 96);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 40px Arial, sans-serif'; x.fillText(lines[0], 128, 36);
  x.font = 'bold 18px Arial, sans-serif'; x.fillText(lines[1], 128, 74);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Vendors {
  constructor(game) {
    this.game = game;
    const w = game.world, net = w.net;
    this.spots = [];
    if (!net || !net.city) return;
    this._id = 0;
    this.byTile = new Map(); // seamless map: tile key -> { spots, obstacles }
    const cs = w.cityStream;
    if (cs) {
      // the seamless map: carts come and go with the tiles of buildings
      // (a tile's carts need its pavements and buildings in place)
      this._wait = [];
      this._hook = {
        built: (key, box, roads) => this._wait.push([key, box, roads]),
        dropped: (key) => this._dropTile(key),
      };
      cs.listeners.add(this._hook);
      for (const key of cs.loaded.keys()) {
        const [i, j] = key.split(':').map(Number), T = 600;
        this._wait.push([key, [i * T, j * T, (i + 1) * T, (j + 1) * T], w.roadStream._roadsNear(key).roads]);
      }
    } else this._findSpots(w, net);
    const scene = game.scene;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.1, side: THREE.DoubleSide });
    this.carts = {};
    this.signs = {};
    for (const t of TYPES) {
      const n = cs ? 60 : this.spots.filter((s) => s.type === t).length;
      if (!n) continue;
      const m = new THREE.InstancedMesh(cartGeo(t), mat, Math.min(n, 60));
      m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      scene.add(m); this.carts[t] = m;
      if (FOOD[t].sign) {
        const sg = new THREE.PlaneGeometry(0.9, 0.34).rotateY(Math.PI / 2).translate(0.43, 0.72, 0);
        const sm = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ map: signTex(FOOD[t].sign, FOOD[t].bg), roughness: 0.7 }), Math.min(n, 60));
        sm.count = 0; sm.frustumCulled = false;
        scene.add(sm); this.signs[t] = sm;
      }
    }
    const looks = [['#e8e4da', '#1f2a3a'], ['#1d5fa8', '#2b2b2b'], ['#f2c230', '#3b4a5c'], ['#2d8a4b', '#6b5a43'], ['#c8312b', '#22324a']];
    this.people = looks.map(([a, b]) => {
      const m = new THREE.InstancedMesh(personGeo(a, b), mat, 60);
      m.count = 0; m.castShadow = true; m.frustumCulled = false; scene.add(m); return m;
    });
    // full characters for the nearest few vendors
    this.full = [];
    for (let k = 0; k < MAXFULL; k++) {
      const [jacket, pants] = looks[k % looks.length];
      const c = new Character({ jacket, pants });
      c.root.visible = false; scene.add(c.root);
      this.full.push({ char: c, spot: null });
    }
    this.near = [];
    this._t = 0;
    this._bell = 0;
  }

  // every ~150 m along the avenues' wide pavements, clear of junctions,
  // other streets and buildings
  _findSpots(w, net, roads = net.roads, box = null, out = null) {
    let id = this._id;
    for (const rd of roads) {
      if (!rd.kerb || rd.cls > 3 || rd.elevated || rd.walk < 2.5 || rd.length < 120) continue;
      const step = 130 + hash(rd.id) * 80;
      for (let s = 40 + hash(rd.id + 7) * 60; s < rd.length - 30; s += step) {
        const i = Math.min(rd.N - 1, Math.round(s / rd.step));
        const side = hash(rd.id * 13 + s) < 0.5 ? -1 : 1;
        if (!(rd.kerb[i] & (side < 0 ? 1 : 2))) continue;
        let jn = false;
        for (let q = -6; q <= 6; q++) if (rd.junction[Math.max(0, Math.min(rd.N - 1, i + q))]) jn = true;
        if (jn) continue;
        const lat = rd.width[i] / 2 + rd.walk - 0.75;
        const x = rd.px[i] + rd.rx[i] * lat * side, z = rd.pz[i] + rd.rz[i] * lat * side;
        if (box && (x < box[0] || x >= box[2] || z < box[1] || z >= box[3])) continue;
        if (net.roadNear(x, z, 2.5, rd.id)) continue;
        let hit = false;
        for (const o of w.obstaclesNear(x, z)) {
          if (o.r ? Math.hypot(o.x - x, o.z - z) < o.r + 1.6 : (() => { const c = Math.cos(o.yaw || 0), sn = Math.sin(o.yaw || 0), dx = x - o.x, dz = z - o.z; return Math.abs(dx * c - dz * sn) < o.w / 2 + 1.2 && Math.abs(dx * sn + dz * c) < o.d / 2 + 1.2; })()) { hit = true; break; }
        }
        if (hit) continue;
        const type = TYPES[Math.floor(hash(id * 3.7 + rd.id) * 100) % 10 < 4 ? 0 : Math.floor(hash(id * 5.1 + 2) * 100) % 10 < 4 ? 1 : hash(id + 9) < 0.5 ? 2 : 3];
        // facing the street
        const fx = -rd.rx[i] * side, fz = -rd.rz[i] * side;
        const sp = { id: id++, type, label: FOOD[type].label, price: FOOD[type].price, x, z, y: rd.py[i] + 0.2, yaw: Math.atan2(fx, fz) - Math.PI / 2, fx, fz, tx: rd.tx[i], tz: rd.tz[i], walk: rd.walk, rd: rd.id, side, cust: Math.floor(hash(id * 9.3) * 3), look: Math.floor(hash(id * 2.2) * 5) };
        this.spots.push(sp);
        // solid for cars and walkers; box local x runs across the cart
        const ob = { x, z, w: 0.9, d: type === 'taho' ? 1.5 : 1.6, yaw: Math.atan2(-fz, fx), h: sp.y + 1.2 };
        w.addObstacle?.(ob);
        if (out) { out.spots.push(sp); out.obstacles.push(ob); }
      }
    }
    this._id = id;
    if (!box) console.log(`vendors: ${this.spots.length} street food spots`);
  }

  _addTile(key, box, roads) {
    if (this.byTile.has(key)) return;
    const t = { spots: [], obstacles: [] };
    this.byTile.set(key, t);
    this._findSpots(this.game.world, this.game.world.net, roads, box, t);
  }

  _dropTile(key) {
    this._wait = this._wait.filter((e) => e[0] !== key);
    const t = this.byTile.get(key);
    if (!t) return;
    this.byTile.delete(key);
    const gone = new Set(t.spots);
    // (in place: the walkers hold this same list)
    let n = 0;
    for (const s of this.spots) if (!gone.has(s)) this.spots[n++] = s;
    this.spots.length = n;
    this.near = this.near.filter((s) => !gone.has(s));
    for (const f of this.full) if (gone.has(f.spot)) { f.spot = null; f.char.root.visible = false; }
    if (t.obstacles.length) this.game.world.removeObstacles(t.obstacles);
  }

  dispose() {
    if (this._hook) this.game.world.cityStream?.listeners.delete(this._hook);
    const objs = [...Object.values(this.carts || {}), ...Object.values(this.signs || {}), ...(this.people || []), ...(this.full || []).map((f) => f.char.root)];
    for (const o of objs) o.parent?.remove(o);
  }

  // where the vendor stands (behind the cart) and where you buy (in front)
  _vendorPos(sp) { return { x: sp.x - sp.fx * 0.75, z: sp.z - sp.fz * 0.75 }; }
  _buyPos(sp) { return { x: sp.x + sp.fx * 0.9, z: sp.z + sp.fz * 0.9 }; }

  update(dt, focus) {
    // seamless map: place the carts of tiles whose pavements are built
    if (this._wait && this._wait.length) {
      const rs = this.game.world.roadStream;
      for (let k = 0; k < this._wait.length; k++) {
        const [key, box, roads] = this._wait[k];
        if (!rs.loaded.has(key)) continue;
        this._wait.splice(k, 1);
        this._addTile(key, box, roads);
        this._scan = 0;
        break; // one tile a frame
      }
    }
    if (!this.spots.length) return;
    this._t += dt;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    // refresh the visible set twice a second
    if (!this.near.length || (this._scan = (this._scan || 0) - dt) <= 0) {
      this._scan = 0.5;
      this.near = this.spots.filter((s) => Math.abs(s.x - focus.x) < VIEW && Math.abs(s.z - focus.z) < VIEW);
      this.near.sort((a, b) => Math.hypot(a.x - focus.x, a.z - focus.z) - Math.hypot(b.x - focus.x, b.z - focus.z));
      this.near.length = Math.min(this.near.length, 50);
      const cnt = {};
      for (const t in this.carts) { this.carts[t].count = 0; if (this.signs[t]) this.signs[t].count = 0; }
      for (const m of this.people) m.count = 0;
      for (const s of this.near) {
        const cm = this.carts[s.type];
        q.setFromAxisAngle(up, s.yaw);
        p.set(s.x, s.y, s.z); m4.compose(p, q, one);
        const n = cnt[s.type] = (cnt[s.type] || 0);
        if (n >= cm.instanceMatrix.count) continue;
        cm.setMatrixAt(n, m4); cm.count = n + 1;
        if (this.signs[s.type]) { this.signs[s.type].setMatrixAt(n, m4); this.signs[s.type].count = n + 1; }
        cnt[s.type]++;
        // customers waiting in front
        for (let k = 0; k < s.cust; k++) {
          const pm = this.people[(s.look + k + 1) % this.people.length];
          if (pm.count >= 60) continue;
          const b = this._buyPos(s), off = (k % 2 ? 1 : -1) * (1.15 + Math.floor(k / 2) * 0.7); // leave the middle free for you
          p.set(b.x + s.tx * off + s.fx * 0.25, s.y, b.z + s.tz * off + s.fz * 0.25);
          q.setFromAxisAngle(up, Math.atan2(-s.fx, -s.fz) + (k - 0.5) * 0.3);
          m4.compose(p, q, one); pm.setMatrixAt(pm.count++, m4);
        }
      }
      for (const t in this.carts) { this.carts[t].instanceMatrix.needsUpdate = true; if (this.signs[t]) this.signs[t].instanceMatrix.needsUpdate = true; }
      // far vendors: static figures; the nearest few: full characters
      const fullSet = this.near.filter((s) => Math.hypot(s.x - focus.x, s.z - focus.z) < FULL).slice(0, MAXFULL);
      for (const f of this.full) if (!fullSet.includes(f.spot)) { f.spot = null; f.char.root.visible = false; }
      for (const s of fullSet) if (!this.full.some((f) => f.spot === s)) { const f = this.full.find((f) => !f.spot); if (f) { f.spot = s; f.char.root.visible = true; } }
      for (const s of this.near) {
        if (fullSet.includes(s)) continue;
        const pm = this.people[s.look];
        if (pm.count >= 60) continue;
        const v = this._vendorPos(s);
        p.set(v.x, s.y, v.z); q.setFromAxisAngle(up, Math.atan2(s.fx, s.fz));
        m4.compose(p, q, one); pm.setMatrixAt(pm.count++, m4);
      }
      for (const m of this.people) m.instanceMatrix.needsUpdate = true;
    }
    // animate the near vendors at work
    for (const f of this.full) {
      const s = f.spot;
      if (!s) continue;
      const c = f.char, v = this._vendorPos(s);
      c.root.position.set(v.x, s.y, v.z);
      c.root.rotation.y = Math.atan2(s.fx, s.fz);
      c.animate(dt, 0, false, this._t + s.id, 0);
      const t = this._t * 1.0 + s.id;
      if (s.type === 'fishball') {
        // stirring the wok with a strainer
        c.armR.up.rotation.set(-0.9 - Math.sin(t * 6) * 0.15, 0.25 + Math.cos(t * 6) * 0.2, -0.15);
        c.armR.lo.rotation.set(-0.9, 0, 0);
      } else if (s.type === 'sorbetes') {
        // ringing the hand bell now and then
        const ring = Math.sin(t * 0.7) > 0.6;
        c.armR.up.rotation.set(ring ? -1.7 : -0.15, 0, ring ? -0.2 + Math.sin(t * 22) * 0.25 : -0.1);
        c.armR.lo.rotation.set(ring ? -0.6 : -0.15, 0, 0);
      } else if (s.type === 'mais') {
        // fanning the coals
        c.armL.up.rotation.set(-0.8, 0, 0.3 + Math.sin(t * 9) * 0.35);
        c.armL.lo.rotation.set(-1.0, 0, 0);
      } else {
        c.armR.up.rotation.set(-0.5, 0, -0.1); c.armR.lo.rotation.set(-1.2, 0, 0);
      }
    }
    // steam, smoke and the sorbetes bell
    const fx = this.game.effects, env = this.game.env;
    for (const s of this.near) {
      const d = Math.hypot(s.x - focus.x, s.z - focus.z);
      if (d > 70) break;
      if (FOOD[s.type].steam && Math.random() < dt * 6) fx.smoke.emit(s.x + 0.05 * s.fx, s.y + 1.25, s.z + 0.05 * s.fz, (Math.random() - 0.5) * 0.2, 0.5, (Math.random() - 0.5) * 0.2, 1.2, 0.25, 0.9, 0.18, 1, -0.2);
      if (FOOD[s.type].smoke && Math.random() < dt * 9) {
        const col = (this._sc ||= new THREE.Color()).setScalar(0.55 * (1 - (env?.darkness || 0) * 0.6));
        fx.smoke.emit(s.x, s.y + 1.0, s.z, (Math.random() - 0.5) * 0.3, 0.7, (Math.random() - 0.5) * 0.3, 1.8, 0.35, 1.4, 0.22, 1, -0.25, col);
      }
      if (FOOD[s.type].bell && d < 30 && Math.sin((this._t + s.id) * 0.7) > 0.6 && (this._bell -= dt) <= 0) {
        this._bell = 0.18;
        this.game.audio.tone?.(2350 + Math.random() * 60, 0.09, 0.05 * (1 - d / 30), 'triangle');
      }
    }
  }

  // the stall you're standing at, if any
  at(x, z) {
    for (const s of this.near) {
      const b = this._buyPos(s);
      if (Math.hypot(b.x - x, b.z - z) < 1.6 || Math.hypot(s.x - x, s.z - z) < 1.7) return s;
    }
    return null;
  }

  buy(s) {
    const g = this.game, f = FOOD[s.type];
    if (!g.save.spend(f.price)) { g.hud.hint(`Not enough cash for ${f.label} (₱${f.price})`, 2); return false; }
    g.audio.reward?.();
    g.onFoot.eat(4);
    const nd = g.save.data.needs;
    if (nd) { nd.hunger = Math.min(1, nd.hunger + 0.12 + f.price / 120); nd.energy = Math.min(1, nd.energy + 0.08); }
    g.hud.hint(`${f.eat} · ₱${f.price} · less hungry, faster sprint for 90 s`, 3);
    return true;
  }
}

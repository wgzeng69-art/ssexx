import * as THREE from 'three';
import { MAP } from './trackData.js';

// Animals in the hills (deer and goats that bolt, wild boars that charge),
// fish round you when you swim, and sharks that come for you if you swim
// too far out to sea.
const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });

const KINDS = {
  deer: { body: '#8b5a2b', belly: '#d9b98a', len: 1.5, h: 0.95, speed: 9, flee: 26, horns: true },
  goat: { body: '#d8d2c4', belly: '#bdb5a3', len: 1.1, h: 0.7, speed: 6.5, flee: 16, horns: true },
  boar: { body: '#3b2f2a', belly: '#2a211d', len: 1.3, h: 0.75, speed: 8, flee: 0, tusks: true, charge: true },
};

function makeAnimal(kind) {
  const K = KINDS[kind], g = new THREE.Group(), B = mat(K.body), L = mat(K.belly);
  const legs = [];
  const bodyY = K.h, bl = K.len, bw = bl * 0.36, bh = bl * 0.42;
  g.add(box(bw, bh, bl, B, 0, bodyY, 0));
  g.add(box(bw * 0.9, bh * 0.4, bl * 0.8, L, 0, bodyY - bh * 0.35, 0));
  const neck = box(bw * 0.5, bh * 0.9, bw * 0.5, B, 0, bodyY + bh * 0.55, bl * 0.42); neck.rotation.x = -0.4; g.add(neck);
  g.add(box(bw * 0.55, bw * 0.5, bw * 0.95, B, 0, bodyY + bh * 0.95, bl * 0.58));
  if (K.horns) for (const s of [-1, 1]) { const hn = box(0.05, 0.38, 0.05, mat('#e8dcc0'), s * bw * 0.2, bodyY + bh * 1.35, bl * 0.52); hn.rotation.x = -0.5; g.add(hn); }
  if (K.tusks) for (const s of [-1, 1]) g.add(box(0.04, 0.04, 0.16, mat('#efe8d8'), s * bw * 0.22, bodyY + bh * 0.75, bl * 0.82));
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * bw * 0.32, bodyY - bh * 0.3, sz * bl * 0.36);
    pivot.add(box(0.11, bodyY - bh * 0.3, 0.11, B, 0, -(bodyY - bh * 0.3) / 2, 0));
    g.add(pivot); legs.push(pivot);
  }
  g.traverse((o) => { o.castShadow = true; });
  return { g, legs, kind, K };
}

function makeShark() {
  const g = new THREE.Group(), S = mat('#5d6b78'), W = mat('#d6dde3');
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.55, 3.4, 8), S); body.rotation.x = Math.PI / 2; g.add(body);
  const belly = new THREE.Mesh(new THREE.ConeGeometry(0.45, 3.0, 8), W); belly.rotation.x = Math.PI / 2; belly.position.y = -0.15; g.add(belly);
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 4), S); fin.position.set(0, 0.75, -0.1); fin.scale.z = 0.25; g.add(fin);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.0, 4), S); tail.position.set(0, 0.2, -2.0); tail.rotation.x = -0.6; tail.scale.x = 0.2; g.add(tail);
  return g;
}

export class Wildlife {
  constructor(game) {
    this.game = game;
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.animals = [];
    // fish: one instanced school that follows you in the water
    const fg = new THREE.ConeGeometry(0.08, 0.32, 5); fg.rotateX(Math.PI / 2);
    this.fish = new THREE.InstancedMesh(fg, new THREE.MeshStandardMaterial({ color: '#c9d6e0', roughness: 0.3, metalness: 0.4 }), 40);
    this.fish.frustumCulled = false; this.fish.visible = false;
    this.fishP = Array.from({ length: 40 }, (_, i) => ({ a: Math.random() * 6.28, r: 2 + Math.random() * 6, y: -1.5 - Math.random() * 2.5, s: 0.4 + Math.random() * 0.6, ph: i }));
    this.group.add(this.fish);
    this.shark = null;
    this._d = new THREE.Object3D();
  }

  _wildAt(x, z) {
    const E = MAP.edge;
    if (!E) return false;
    const h = this.game.world.terrain.heightAt(x, z);
    return h > 10 && E.shore(x, z) > 60;
  }

  _spawnAnimals(px, pz) {
    if (this.animals.length >= 14) return;
    for (let t = 0; t < 4; t++) {
      const a = Math.random() * 6.28, r = 70 + Math.random() * 150;
      const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
      if (!this._wildAt(x, z)) continue;
      const kinds = ['deer', 'deer', 'goat', 'goat', 'boar'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      const herd = kind === 'boar' ? 1 : 1 + Math.floor(Math.random() * 3);
      for (let k = 0; k < herd && this.animals.length < 14; k++) {
        const A = makeAnimal(kind);
        Object.assign(A, { x: x + (Math.random() - 0.5) * 8, z: z + (Math.random() - 0.5) * 8, hd: Math.random() * 6.28, state: 'graze', t: Math.random() * 4, step: 0, down: 0 });
        this.group.add(A.g); this.animals.push(A);
      }
      return;
    }
  }

  update(dt) {
    const G = this.game, s = G.session;
    if (!s || s.attract || s.cfg.mode !== 'freeroam' || !MAP.edge) { this.group.visible = false; return; }
    this.group.visible = true;
    const f = G.onFoot, foot = f.active, p = s.player;
    const me = foot ? f : p;
    const tr = G.world.terrain;
    // ---- land animals
    this._spawnT = (this._spawnT || 0) - dt;
    if (this._spawnT <= 0) { this._spawnT = 2; if (this._wildAt(me.x, me.z) || this.animals.length) this._spawnAnimals(me.x, me.z); }
    for (let i = this.animals.length - 1; i >= 0; i--) {
      const A = this.animals[i];
      const dx = me.x - A.x, dz = me.z - A.z, d = Math.hypot(dx, dz);
      if (d > 380) { this.group.remove(A.g); this.animals.splice(i, 1); continue; }
      if (A.down > 0) { A.down -= dt; A.g.rotation.z = Math.min(1.5, A.g.rotation.z + dt * 6); if (A.down <= 0) { this.group.remove(A.g); this.animals.splice(i, 1); } continue; }
      // a car at speed runs it over
      if (!foot && d < 2.2 && Math.abs(p.dyn.u) > 6) { A.down = 8; G.audio.impact?.(0.4); continue; }
      A.t -= dt;
      let sp = 0;
      if (A.K.charge && foot && d < 14 && A.state !== 'flee') A.state = 'charge';
      else if (A.K.flee && d < A.K.flee && A.state !== 'flee') { A.state = 'flee'; A.t = 4 + Math.random() * 3; }
      if (A.state === 'charge') {
        A.hd = Math.atan2(dx, dz); sp = A.K.speed;
        if (d < 1.3) {
          if (f.knock <= 0) { f.knock = 1.6; f.vx = Math.sin(A.hd) * 5; f.vz = Math.cos(A.hd) * 5; f.vy = 3; f.air = true; G.audio.impact?.(0.5); G.hud.hint('A wild boar rammed you!', 2.5); }
          A.state = 'flee'; A.t = 5;
        }
        if (d > 30) A.state = 'graze';
      } else if (A.state === 'flee') {
        A.hd = Math.atan2(-dx, -dz) + Math.sin(A.t * 2) * 0.3; sp = A.K.speed;
        if (A.t <= 0) A.state = 'graze';
      } else {
        if (A.t <= 0) { A.t = 2 + Math.random() * 5; A.walk = Math.random() < 0.5; A.hd += (Math.random() - 0.5) * 2; }
        sp = A.walk ? 1.1 : 0;
      }
      const nx = A.x + Math.sin(A.hd) * sp * dt, nz = A.z + Math.cos(A.hd) * sp * dt;
      if (this._wildAt(nx, nz) || A.state !== 'graze') { A.x = nx; A.z = nz; } else A.hd += Math.PI * 0.5;
      A.step += dt * sp * 2.2;
      const sw = sp > 0.1 ? Math.sin(A.step) * Math.min(0.7, 0.25 + sp * 0.06) : 0;
      A.legs[0].rotation.x = sw; A.legs[3].rotation.x = sw; A.legs[1].rotation.x = -sw; A.legs[2].rotation.x = -sw;
      A.g.position.set(A.x, tr.heightAt(A.x, A.z), A.z);
      A.g.rotation.y = A.hd;
    }
    // ---- fish round a swimmer
    const swim = foot && f.swimming;
    this.fish.visible = swim;
    if (swim) {
      const tt = performance.now() / 1000;
      for (let i = 0; i < this.fishP.length; i++) {
        const q = this.fishP[i];
        q.a += dt * q.s * (i % 2 ? 1 : -1) * 0.6;
        const x = f.x + Math.cos(q.a) * q.r, z = f.z + Math.sin(q.a) * q.r;
        this._d.position.set(x, -0.6 + q.y + Math.sin(tt + q.ph) * 0.15, z);
        this._d.rotation.set(0, q.a + (i % 2 ? 0 : Math.PI), 0);
        this._d.updateMatrix();
        this.fish.setMatrixAt(i, this._d.matrix);
      }
      this.fish.instanceMatrix.needsUpdate = true;
    }
    // ---- sharks, far out at sea
    const farOut = swim && MAP.edge.shore(f.x, f.z) < -350;
    if (farOut && !this.shark) {
      this._sharkT = (this._sharkT ?? 4) - dt;
      if (this._sharkT <= 0) {
        const a = Math.random() * 6.28, g = makeShark();
        this.shark = { g, x: f.x + Math.cos(a) * 70, z: f.z + Math.sin(a) * 70, ang: a, r: 70 };
        this.group.add(g);
        G.hud.hint('Something is circling you... SWIM BACK TO SHORE!', 3.5);
      }
    } else if (!farOut) this._sharkT = 4;
    const S = this.shark;
    if (S) {
      if (!swim || MAP.edge.shore(f.x, f.z) > -150) { this.group.remove(S.g); this.shark = null; }
      else {
        // circle in, tighter and tighter, then strike
        S.r = Math.max(0, S.r - dt * 4.5);
        S.ang += dt * (0.5 + 12 / Math.max(6, S.r));
        const tx = f.x + Math.cos(S.ang) * S.r, tz = f.z + Math.sin(S.ang) * S.r;
        const hd = Math.atan2(tx - S.x, tz - S.z);
        S.x = tx; S.z = tz;
        S.g.position.set(S.x, -0.6 - 0.35, S.z); S.g.rotation.y = hd;
        if (S.r < 1.5) {
          G.audio.impact?.(1); G.cam?.bump?.(1);
          const lost = Math.min(G.save.data.credits, 500);
          if (lost) G.save.addCredits(-lost);
          this.group.remove(S.g); this.shark = null; this._sharkT = 12;
          f._washAshore();
          G.hud.hint(`A shark got you! You woke up on the beach${lost ? ` (lost ₱${lost} in the water)` : ''}`, 4);
        }
      }
    }
  }
}

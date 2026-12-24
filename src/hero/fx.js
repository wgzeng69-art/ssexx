// Hero mode's effects: pooled particles, ribbon trails, lightning, beams,
// shockwaves, ground cracks, flying debris, a shield, afterimages and lights.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Efk } from './efk.js';

const V = new THREE.Vector3(), W = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
const rnd = (a, b) => a + Math.random() * (b - a);
const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const radial = (stops) => canvasTex(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); for (const [at, a] of stops) g.addColorStop(at, `rgba(255,255,255,${a})`); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });

// ---------------------------------------------------------------- particles
class Particles {
  constructor(scene, max, tex, additive) {
    this.max = max; this.i = 0;
    const g = (this.geo = new THREE.BufferGeometry());
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max); this.rot = new Float32Array(max);
    this.p = Array.from({ length: max }, () => ({ life: 0 }));
    for (const [n, a, k] of [['position', this.pos, 3], ['pcolor', this.col, 4], ['psize', this.size, 1], ['prot', this.rot, 1]]) g.setAttribute(n, new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, scale: { value: 600 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: 'attribute vec4 pcolor; attribute float psize; attribute float prot; uniform float scale; varying vec4 vC; varying float vR; void main(){ vC = pcolor; vR = prot; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(512.0, psize * scale / max(0.1, -mv.z)); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform sampler2D map; varying vec4 vC; varying float vR; void main(){ vec2 q = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR); vec4 t = texture2D(map, mat2(c, -s, s, c) * q + 0.5); gl_FragColor = vec4(vC.rgb * t.rgb, vC.a * t.a); if (gl_FragColor.a < 0.004) discard; }',
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = additive ? 8 : 7;
    scene.add(this.points);
  }
  emit(o) {
    const p = this.p[this.i = (this.i + 1) % this.max];
    Object.assign(p, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, size: 0.2, end: 0, life: 1, a: 1, rot: Math.random() * 6.28, spin: 0, bright: 1, floor: -1e9 }, o);
    p.max = p.life; C.set(o.color || '#ffffff'); p.r = C.r * p.bright; p.gr = C.g * p.bright; p.b = C.b * p.bright;
  }
  burst(n, at, speed, o) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, u = rnd(o.up ?? -1, 1), r = Math.sqrt(1 - u * u), s = rnd(speed * 0.35, speed);
      this.emit({ ...o, x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * r * s, vy: u * s, vz: Math.sin(a) * r * s, size: (o.size || 0.2) * rnd(0.6, 1.4), life: (o.life || 0.6) * rnd(0.6, 1.3) });
    }
  }
  update(dt) {
    for (let k = 0; k < this.max; k++) {
      const p = this.p[k];
      if (p.life <= 0) { this.size[k] = 0; this.col[k * 4 + 3] = 0; continue; }
      p.life -= dt;
      const d = Math.max(0, 1 - p.drag * dt); p.vx *= d; p.vy = p.vy * d - p.g * dt; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      if (p.y < p.floor) { p.y = p.floor; p.vy *= -0.35; p.vx *= 0.7; p.vz *= 0.7; }
      const u = 1 - Math.max(0, p.life) / p.max;
      this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
      this.col[k * 4] = p.r; this.col[k * 4 + 1] = p.gr; this.col[k * 4 + 2] = p.b; this.col[k * 4 + 3] = p.a * Math.min(1, u * 12) * (1 - u * u);
      this.size[k] = p.size + (p.end - p.size) * u * (p.end ? 1 : 0); this.rot[k] = p.rot;
    }
    for (const n of ['position', 'pcolor', 'psize', 'prot']) this.geo.attributes[n].needsUpdate = true;
  }
  clear() { for (const p of this.p) p.life = 0; }
}

// ---------------------------------------------------------------- ribbons (trails)
class Ribbon {
  constructor(scene, n, width, color, bright = 2) {
    this.n = n; this.width = width; this.pts = [];
    const g = (this.geo = new THREE.BufferGeometry()), idx = [];
    this.pos = new Float32Array(n * 6); this.col = new Float32Array(n * 8);
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false;
    this.color = new THREE.Color(color).multiplyScalar(bright);
    scene.add(this.mesh);
  }
  push(p) { this.pts.unshift(p.clone()); if (this.pts.length > this.n) this.pts.pop(); }
  cut() { if (this.pts.length) this.pts.pop(); }
  draw(cam, fade = 1) {
    const P = this.pts;
    this.mesh.visible = P.length > 1;
    if (!this.mesh.visible) return;
    for (let i = 0; i < this.n; i++) {
      const j = Math.min(i, P.length - 1), a = P[j], b = P[Math.max(0, j - 1)], c = P[Math.min(P.length - 1, j + 1)];
      V.subVectors(b, c); W.subVectors(cam, a); V.cross(W).normalize();
      const k = 1 - i / (this.n - 1), w = this.width * k * 0.5;
      for (let s = 0; s < 2; s++) {
        const o = (i * 2 + s) * 3, sg = s ? -w : w;
        this.pos[o] = a.x + V.x * sg; this.pos[o + 1] = a.y + V.y * sg; this.pos[o + 2] = a.z + V.z * sg;
        this.col.set([this.color.r, this.color.g, this.color.b, k * fade * (i < P.length ? 1 : 0)], (i * 2 + s) * 4);
      }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); this.mesh.material.dispose(); }
}

// ---------------------------------------------------------------- shaders
const BEAM_FRAG = `uniform vec3 color; uniform float time, alpha, len; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){ float flow = n(vec2(vUv.x * 14.0, vUv.y * len * 2.2 - time * 30.0)) * 0.6 + n(vec2(vUv.x * 30.0, vUv.y * len * 6.0 - time * 55.0)) * 0.4;
  float a = alpha * (0.35 + flow) * smoothstep(0.0, 0.02, vUv.y); gl_FragColor = vec4(color * (0.7 + flow), a); }`;
const SHIELD = {
  vertexShader: 'varying vec3 vN, vP, vV; void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
  fragmentShader: `uniform vec3 color, hitDir; uniform float time, alpha, hit; varying vec3 vN, vP, vV;
float hex(vec2 p){ p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5; p = abs(fract(p) - 0.5); return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0); }
void main(){ float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  vec3 d = normalize(vP); vec2 uv = vec2(atan(d.z, d.x) * 2.55, d.y * 5.0 - time * 0.35);
  float line = 1.0 - smoothstep(0.02, 0.11, hex(uv));
  float scan = smoothstep(0.9, 1.0, sin(d.y * 9.0 - time * 6.0));
  float r = distance(d, hitDir), ripple = hit * smoothstep(0.18, 0.0, abs(r - (1.0 - hit) * 2.0)) + hit * smoothstep(0.6, 0.0, r);
  float a = alpha * (fres * 0.85 + line * (0.18 + fres * 0.6 + ripple) + scan * 0.12 + ripple * 0.8 + 0.04);
  gl_FragColor = vec4(color * (1.0 + line + ripple * 2.0), clamp(a, 0.0, 1.0)); }`,
};

// ----------------------------------------------------------------
export class Effects {
  constructor(game) {
    const scene = (this.scene = game.scene); this.game = game; this.t = 0;
    const soft = radial([[0, 1], [0.25, 0.8], [0.6, 0.18], [1, 0]]);
    const spark = canvasTex(128, 128, (c) => { c.translate(64, 64); for (const [w, h] of [[62, 5], [5, 62], [26, 3], [3, 26]]) { const g = c.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h)); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, w, h, 0, 0, 7); c.fill(); } });
    const puff = canvasTex(128, 128, (c) => { for (let i = 0; i < 46; i++) { const x = 64 + rnd(-28, 28), y = 64 + rnd(-28, 28), r = rnd(12, 30), g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,0.32)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); } });
    this.glow = new Particles(scene, 1800, soft, true);
    this.sparks = new Particles(scene, 900, spark, true);
    this.dust = new Particles(scene, 700, puff, false);
    this.glowTex = soft;
    this.crackTex = canvasTex(512, 512, (c) => {
      c.translate(256, 256); c.strokeStyle = '#000'; c.lineCap = 'round';
      const branch = (x, y, a, len, w) => { for (let k = 0; k < 6 && len > 4; k++) { const nx = x + Math.cos(a) * len / 3, ny = y + Math.sin(a) * len / 3; c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke(); x = nx; y = ny; a += rnd(-0.5, 0.5); w *= 0.78; if (Math.random() < 0.3) branch(x, y, a + (Math.random() < 0.5 ? 0.9 : -0.9), len * 0.55, w * 0.7); len *= 0.86; } };
      for (let i = 0; i < 13; i++) branch(0, 0, i / 13 * 6.28 + rnd(-0.2, 0.2), rnd(120, 210), rnd(7, 13));
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 90); g.addColorStop(0, 'rgba(0,0,0,0.85)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 90, 0, 7); c.fill();
    });
    this.efk = new Efk(game); this.efk.start();
    this.items = []; // short-lived things: {t, life, step(u, dt), end()}
    this.ribbons = [];
    this.geo = {
      rod: new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0), ball: new THREE.SphereGeometry(1, 32, 24),
      ring: new THREE.RingGeometry(0.55, 1, 64, 1), dome: new THREE.SphereGeometry(1, 40, 12, 0, Math.PI * 2, 0, Math.PI / 2), flat: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    };
    this.ringTex = canvasTex(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 24, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.55, 'rgba(255,255,255,0.3)'); g.addColorStop(0.85, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
    this.debris = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: '#77736c', roughness: 0.95 }), 90);
    this.debris.frustumCulled = false; this.debris.castShadow = true; this.rocks = []; this.debris.count = 0; scene.add(this.debris);
    this.lights = [0, 1].map(() => { const l = new THREE.PointLight('#ffffff', 0, 16, 1.6); scene.add(l); return { l, t: 0, life: 1, power: 0 }; });
    this.shake = 0; this.kick = 0; this.stop = 0;
    // a full-screen layer for speed lines and flashes
    this.screen = document.createElement('div'); this.screen.className = 'hero-screen'; game.uiRoot.appendChild(this.screen);
    this.lines = document.createElement('div'); this.lines.className = 'hero-lines'; this.screen.appendChild(this.lines);
    this.flashEl = document.createElement('div'); this.flashEl.className = 'hero-flash'; this.screen.appendChild(this.flashEl);
  }

  mat(color, opacity = 1, bright = 2, extra = {}) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(bright), transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, ...extra });
    return m;
  }
  add(obj, life, step) {
    this.scene.add(obj);
    const it = { obj, t: 0, life, step, end: () => { this.scene.remove(obj); obj.traverse((o) => { o.material?.dispose?.(); if (o.userData.own) o.geometry.dispose(); }); } };
    this.items.push(it);
    return it;
  }
  ribbon(n, width, color, bright) { const r = new Ribbon(this.scene, n, width, color, bright); this.ribbons.push(r); return r; }
  drop(r) { r.dispose(); const i = this.ribbons.indexOf(r); if (i >= 0) this.ribbons.splice(i, 1); }

  light(at, color, power = 40, life = 0.3) {
    const s = this.lights[0].t <= this.lights[1].t ? this.lights[0] : this.lights[1];
    s.l.position.copy(at); s.l.color.set(color); s.t = s.life = life; s.power = power;
  }
  flash(color, a = 0.35) { const e = this.flashEl; e.style.background = `radial-gradient(circle, ${color} 0%, transparent 75%)`; e.style.transition = 'none'; e.style.opacity = a; void e.offsetWidth; e.style.transition = 'opacity .35s ease-out'; e.style.opacity = 0; }
  quake(s, kick = 0) { this.shake = Math.min(0.6, this.shake + s); this.kick = Math.max(this.kick, kick); }
  freeze(s) { this.stop = Math.max(this.stop, s); }

  // ---- ready-made pieces
  star(at, color, size = 2.4, life = 0.18) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: new THREE.Color(color).multiplyScalar(2.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    s.position.copy(at); s.renderOrder = 9;
    this.add(s, life, (u) => { s.scale.setScalar(size * (0.5 + u * 0.8)); s.material.opacity = 1 - u; });
  }
  ring(at, color, size, life = 0.45, tilt = null, bright = 2) {
    const m = new THREE.Mesh(this.geo.flat, this.mat(color, 1, bright, { map: this.ringTex }));
    m.position.copy(at); if (tilt) m.quaternion.setFromUnitVectors(Y, tilt);
    this.add(m, life, (u) => { m.scale.setScalar(0.2 + size * (1 - (1 - u) ** 3)); m.material.opacity = (1 - u) ** 1.4; });
  }
  dome(at, color, size, life = 0.4) {
    const m = new THREE.Mesh(this.geo.dome, new THREE.ShaderMaterial({ ...SHIELD, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { color: { value: new THREE.Color(color) }, time: { value: 0 }, alpha: { value: 1 }, hit: { value: 0 }, hitDir: { value: new THREE.Vector3(0, 1, 0) } } }));
    m.position.copy(at);
    this.add(m, life, (u) => { m.scale.setScalar(0.3 + size * (1 - (1 - u) ** 3)); m.material.uniforms.alpha.value = 1 - u; m.material.uniforms.time.value = this.t; });
  }
  cracks(at, size, life = 7) {
    const m = new THREE.Mesh(this.geo.flat, new THREE.MeshBasicMaterial({ map: this.crackTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    m.position.set(at.x, at.y + 0.04, at.z); m.rotation.y = Math.random() * 6.28; m.scale.setScalar(size);
    this.add(m, life, (u) => { m.material.opacity = 0.85 * Math.min(1, (1 - u) * 3); });
  }
  scorch(at, size = 0.8) {
    const m = new THREE.Mesh(this.geo.flat, new THREE.MeshBasicMaterial({ map: this.glowTex, color: '#000000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.position.set(at.x, at.y + 0.03, at.z); m.scale.setScalar(size);
    this.add(m, 4, (u) => { m.material.opacity = 0.7 * (1 - u); });
  }
  rubble(at, n, speed, size = 0.1) {
    for (let k = 0; k < n; k++) {
      if (this.rocks.length >= 90) this.rocks.shift();
      const a = Math.random() * 6.28, s = rnd(speed * 0.3, speed);
      this.rocks.push({ p: at.clone().add(V.set(Math.cos(a) * rnd(0.2, 0.9), 0.1, Math.sin(a) * rnd(0.2, 0.9))), v: new THREE.Vector3(Math.cos(a) * s, rnd(2.5, 7), Math.sin(a) * s), r: new THREE.Euler(rnd(0, 6), rnd(0, 6), 0), w: rnd(-12, 12), s: size * rnd(0.4, 1.5), t: rnd(1.4, 2.6), floor: at.y });
    }
  }
  smoke(at, n, speed, color = '#b9b2a6', size = 0.9, life = 1.1, a = 0.55) {
    for (let k = 0; k < n; k++) {
      const q = Math.random() * 6.28, s = rnd(speed * 0.4, speed);
      this.dust.emit({ x: at.x + Math.cos(q) * 0.3, y: at.y + rnd(0, 0.3), z: at.z + Math.sin(q) * 0.3, vx: Math.cos(q) * s, vy: rnd(0.1, 0.9), vz: Math.sin(q) * s, drag: 2.6, size: size * rnd(0.6, 1.2), end: size * 3, life: life * rnd(0.7, 1.3), a, color, spin: rnd(-1.2, 1.2) });
    }
  }
  impact(at, color, k = 1) {
    this.star(at, '#ffffff', 1.5 * k, 0.12); this.star(at, color, 3 * k, 0.22);
    this.sparks.burst(Math.round(22 * k), at, 9 * k, { color, bright: 3, size: 0.28, life: 0.4, drag: 3, g: 9 });
    this.glow.burst(Math.round(30 * k), at, 5 * k, { color, bright: 2.2, size: 0.22, life: 0.5, drag: 4 });
    this.ring(at, color, 1.4 * k, 0.28, V.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).normalize().clone());
    this.light(at, color, 35 * k, 0.25);
  }
  // a jagged bolt between two points, redrawn every frame while it lasts
  arc(a, b, color, life = 0.18, jitter = 0.35, width = 0.07) {
    const r = this.ribbon(14, width, color, 3);
    const obj = new THREE.Group();
    this.add(obj, life, (u) => {
      r.pts.length = 0;
      for (let i = 0; i < 14; i++) { const k = i / 13, j = Math.sin(k * Math.PI) * jitter; r.pts.push(new THREE.Vector3().lerpVectors(a, b, k).add(V.set(rnd(-j, j), rnd(-j, j), rnd(-j, j)))); }
      r.draw(this.game.renderer.camera.position, 1 - u);
    });
    const it = this.items[this.items.length - 1], end = it.end;
    it.end = () => { this.drop(r); end(); };
  }
  // a beam from a moving start point; returns when done
  beam(from, to, color, life = 0.5) {
    const layer = (radius, col, alpha) => {
      const m = new THREE.Mesh(this.geo.rod, new THREE.ShaderMaterial({ uniforms: { color: { value: new THREE.Color(col).multiplyScalar(2.6) }, time: { value: 0 }, alpha: { value: alpha }, len: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: BEAM_FRAG }));
      m.userData = { radius, alpha };
      return m;
    };
    const g = new THREE.Group(), parts = [layer(0.022, '#ffffff', 1), layer(0.055, color, 0.85), layer(0.13, color, 0.3)];
    g.add(...parts);
    let tick = 0;
    this.add(g, life, (u, dt) => {
      const a = from(), b = to(), d = W.subVectors(b, a), len = d.length();
      g.position.copy(a); g.quaternion.setFromUnitVectors(Y, d.normalize());
      const k = Math.min(1, u * 9) * (u > 0.75 ? (1 - u) * 4 : 1);
      for (const m of parts) { const r = m.userData.radius * k * (1 + Math.sin(this.t * 70) * 0.12); m.scale.set(r, len, r); m.material.uniforms.time.value = this.t; m.material.uniforms.len.value = len; }
      if ((tick -= dt) <= 0) {
        tick = 0.03;
        this.sparks.burst(4, b, 7, { color, bright: 3, size: 0.22, life: 0.35, drag: 2, g: 12 });
        this.glow.burst(3, b, 2, { color, bright: 2.4, size: 0.5, life: 0.25 });
        this.dust.emit({ x: b.x, y: b.y, z: b.z, vy: rnd(0.6, 1.4), vx: rnd(-0.4, 0.4), vz: rnd(-0.4, 0.4), size: 0.3, end: 1.4, life: 0.9, a: 0.35, color: '#3a3533' });
        this.glow.emit({ x: a.x, y: a.y, z: a.z, size: 0.3, life: 0.08, color, bright: 2.5 });
        this.light(b, color, 30, 0.12);
      }
    });
  }
  shield() {
    const m = new THREE.Mesh(this.geo.ball, new THREE.ShaderMaterial({ ...SHIELD, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { color: { value: new THREE.Color('#4fc3ff') }, time: { value: 0 }, alpha: { value: 1 }, hit: { value: 0 }, hitDir: { value: new THREE.Vector3(0, 0, 1) } } }));
    m.visible = false; m.renderOrder = 6; this.scene.add(m);
    return m;
  }
  // frozen, glowing copies of a character, left behind while it moves fast
  ghost(char, color, life = 0.28) {
    if (!char.mesh) return;
    const g = cloneSkinned(char.root), m = this.mat(color, 0.35, 1.2);
    g.traverse((o) => { if (o.isMesh) { o.material = o.isSkinnedMesh ? m : new THREE.MeshBasicMaterial({ visible: false }); o.castShadow = false; o.frustumCulled = false; } });
    const it = this.add(g, life, (u) => { m.opacity = 0.35 * (1 - u); });
    // each copy has its own skeleton, which holds a texture on the GPU
    const end = it.end; it.end = () => { g.traverse((o) => o.skeleton?.dispose()); end(); };
  }
  number(at, text, color = '#ffd54f') {
    const tex = canvasTex(192, 80, (c) => { c.font = '900 56px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 9; c.strokeStyle = '#1a1208'; c.strokeText(text, 96, 42); c.fillStyle = color; c.fillText(text, 96, 42); });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false, fog: false }));
    s.position.copy(at); s.renderOrder = 20; const x = rnd(-0.6, 0.6), z = rnd(-0.6, 0.6);
    const it = this.add(s, 0.8, (u) => { const pop = u < 0.15 ? 0.6 + u * 4 : 1.2 - Math.min(0.3, (u - 0.15) * 0.8); s.scale.set(0.95 * pop, 0.4 * pop, 1); s.position.set(at.x + x * u, at.y + 1.1 * (1 - (1 - u) ** 2), at.z + z * u); s.material.opacity = Math.min(1, (1 - u) * 2.5); });
    const end = it.end; it.end = () => { tex.dispose(); end(); };
  }

  speedLines(k) { const v = Math.max(0, Math.min(1, k)); if (Math.abs(v - (this._lines || 0)) > 0.03) { this._lines = v; this.lines.style.opacity = v * 0.75; } }

  update(dt) {
    this.t += dt;
    this.efk.update(dt);
    const cam = this.game.renderer.camera;
    const scale = this.game.renderer.r.domElement.height / (2 * Math.tan(cam.fov * Math.PI / 360));
    for (const p of [this.glow, this.sparks, this.dust]) { p.mat.uniforms.scale.value = scale; p.update(dt); }
    for (const it of [...this.items]) {
      it.t += dt;
      if (it.t >= it.life) { it.end(); this.items.splice(this.items.indexOf(it), 1); } else it.step(it.t / it.life, dt);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    let n = 0;
    for (let i = this.rocks.length - 1; i >= 0; i--) {
      const r = this.rocks[i];
      if ((r.t -= dt) <= 0) { this.rocks.splice(i, 1); continue; }
      r.v.y -= 18 * dt; r.p.addScaledVector(r.v, dt); r.r.x += r.w * dt; r.r.z += r.w * 0.6 * dt;
      if (r.p.y < r.floor + r.s) { r.p.y = r.floor + r.s; if (r.v.y < -2) this.smoke(r.p, 1, 0.4, '#b9b2a6', 0.25, 0.5, 0.4); r.v.y *= -0.35; r.v.x *= 0.6; r.v.z *= 0.6; r.w *= 0.5; }
      const s = r.s * Math.min(1, r.t * 2);
      m.compose(r.p, q.setFromEuler(r.r), V.set(s, s * 0.7, s)); this.debris.setMatrixAt(n++, m);
    }
    this.debris.count = n; this.debris.instanceMatrix.needsUpdate = true;
    for (const s of this.lights) { s.t = Math.max(0, s.t - dt); s.l.intensity = s.power * (s.t / s.life) ** 2; }
    this.shake = Math.max(0, this.shake - dt * 1.6); this.kick = Math.max(0, this.kick - dt * 22);
  }
  clear() {
    this.efk.clear();
    for (const it of this.items) it.end();
    this.items = []; this.rocks = []; this.debris.count = 0;
    for (const p of [this.glow, this.sparks, this.dust]) { p.clear(); p.update(0); }
    for (const s of this.lights) { s.t = 0; s.l.intensity = 0; }
    this.speedLines(0);
  }
}

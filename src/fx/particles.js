import * as THREE from 'three';
import { makeSmokeSprite, makeRadialSprite } from '../render/textures.js';

// Pooled GPU point particles. One draw call per system.
class PointPool {
  constructor(scene, max, { texture, additive = false, color = '#ffffff' }) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.col = new Float32Array(max * 3);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: texture }, uScale: { value: 600 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } },
      vertexShader: `
        attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
        uniform float uScale; varying float vA; varying vec3 vC; varying float vFog;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uScale / max(0.1, -mv.z);
          vA = aAlpha; vC = aColor; vFog = -mv.z;
        }`,
      fragmentShader: `
        uniform sampler2D map; uniform vec3 fogColor; uniform float fogDensity;
        varying float vA; varying vec3 vC; varying float vFog;
        void main(){
          vec4 t = texture2D(map, gl_PointCoord);
          float f = 1.0 - exp(-fogDensity*fogDensity*vFog*vFog);
          vec3 c = mix(vC, fogColor, f);
          gl_FragColor = vec4(c, t.a * vA);
          if (gl_FragColor.a < 0.003) discard;
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mat = mat;
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
    this.baseColor = new THREE.Color(color);
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, alpha, drag = 1, grav = 0, color = null) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life;
    this.size[i] = size; this.grow[i] = grow; this.a0[i] = alpha; this.alpha[i] = alpha;
    this.drag[i] = drag; this.grav[i] = grav;
    const c = color || this.baseColor;
    this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
  }
  update(dt, fog) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt; this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      this.alpha[i] = this.a0[i] * (k < 0.85 ? k / 0.85 : (1 - k) / 0.15 * 0.5 + 0.5);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    if (fog) { this.mat.uniforms.fogColor.value.copy(fog.color); this.mat.uniforms.fogDensity.value = fog.density; }
  }
  setScale(h) { this.mat.uniforms.uScale.value = h * 0.9; }
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.smoke = new PointPool(scene, 900, { texture: makeSmokeSprite(), color: '#e8e8e8' });
    this.sparks = new PointPool(scene, 400, { texture: makeRadialSprite('rgba(255,240,200,1)', 'rgba(255,120,20,0)', 32), additive: true, color: '#ffb347' });
    this.dust = new PointPool(scene, 300, { texture: makeSmokeSprite(), color: '#a89878' });
    this.skids = new SkidMarks(scene);
    this._smokeCol = new THREE.Color();
  }
  tireSmoke(p, vel, intensity, wet, darkness) {
    const n = Math.random() < intensity ? 1 : 0;
    for (let i = 0; i < n; i++) {
      const c = this._smokeCol.setScalar(wet ? 0.75 : 0.92).multiplyScalar(1 - darkness * 0.75);
      this.smoke.emit(p.x + (Math.random() - 0.5) * 0.4, p.y + 0.25, p.z + (Math.random() - 0.5) * 0.4,
        vel.x * 0.25 + (Math.random() - 0.5) * 1.5, 0.6 + Math.random() * 1.2, vel.z * 0.25 + (Math.random() - 0.5) * 1.5,
        (wet ? 0.7 : 1.4) + Math.random() * 1.0, 0.7, wet ? 1.6 : 2.4, (wet ? 0.12 : 0.26) * Math.min(1, intensity + 0.2), 1.2, -0.3, c);
    }
  }
  sparkBurst(p, vel, count, strength = 1) {
    for (let i = 0; i < count; i++) {
      this.sparks.emit(p.x, p.y, p.z,
        vel.x * 0.6 + (Math.random() - 0.5) * 8 * strength, 1 + Math.random() * 5 * strength, vel.z * 0.6 + (Math.random() - 0.5) * 8 * strength,
        0.25 + Math.random() * 0.45, 0.18 + Math.random() * 0.15, -0.1, 1, 1.5, 12);
    }
  }
  nitroFlame(p, vel) {
    const c = this._flameCol || (this._flameCol = new THREE.Color('#5fb4ff'));
    for (let i = 0; i < 2; i++) {
      this.sparks.emit(p.x + (Math.random() - 0.5) * 0.3, p.y, p.z + (Math.random() - 0.5) * 0.3,
        vel.x * 0.9 + (Math.random() - 0.5) * 2, 0.3 + Math.random() * 0.8, vel.z * 0.9 + (Math.random() - 0.5) * 2,
        0.18 + Math.random() * 0.12, 0.5, -1.2, 1, 3, 0, c);
    }
  }
  dustPuff(p, vel) {
    this.dust.emit(p.x, p.y + 0.3, p.z, vel.x * 0.2, 0.8, vel.z * 0.2, 1.5, 1, 2.5, 0.25, 1, -0.1);
  }
  update(dt, fog, h) {
    this.smoke.setScale(h); this.sparks.setScale(h); this.dust.setScale(h);
    this.smoke.update(dt, fog);
    this.sparks.update(dt, fog);
    this.dust.update(dt, fog);
    this.skids.update();
  }
  clear() {
    for (const p of [this.smoke, this.sparks, this.dust]) p.life.fill(0);
    this.skids.clear();
  }
}

// Ring buffer of quads laid on the road.
class SkidMarks {
  constructor(scene) {
    this.max = 5000;
    this.pos = new Float32Array(this.max * 4 * 3);
    this.col = new Float32Array(this.max * 4 * 4);
    const idx = new Uint32Array(this.max * 6);
    for (let i = 0; i < this.max; i++) {
      const v = i * 4;
      idx.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, color: '#ffffff' });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.cursor = 0;
    this.last = new Map();
    this.dirty = false;
  }
  // key identifies a wheel; p is contact point; dir is right-vector for width
  mark(key, p, rx, rz, width, alpha) {
    const prev = this.last.get(key);
    if (!prev || alpha <= 0.02) { this.last.set(key, alpha > 0.02 ? { x: p.x, y: p.y, z: p.z, rx, rz, a: alpha } : null); return; }
    const d = Math.hypot(p.x - prev.x, p.z - prev.z);
    if (d < 0.35) return;
    if (d > 4) { this.last.set(key, { x: p.x, y: p.y, z: p.z, rx, rz, a: alpha }); return; }
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const w = width / 2;
    const y0 = prev.y + 0.035, y1 = p.y + 0.035;
    const P = this.pos, o = i * 12;
    P[o] = prev.x - prev.rx * w; P[o + 1] = y0; P[o + 2] = prev.z - prev.rz * w;
    P[o + 3] = prev.x + prev.rx * w; P[o + 4] = y0; P[o + 5] = prev.z + prev.rz * w;
    P[o + 6] = p.x + rx * w; P[o + 7] = y1; P[o + 8] = p.z + rz * w;
    P[o + 9] = p.x - rx * w; P[o + 10] = y1; P[o + 11] = p.z - rz * w;
    const C = this.col, c = i * 16;
    for (let k = 0; k < 4; k++) {
      C[c + k * 4] = 0.04; C[c + k * 4 + 1] = 0.04; C[c + k * 4 + 2] = 0.045;
      C[c + k * 4 + 3] = (k < 2 ? prev.a : alpha) * 0.75;
    }
    this.last.set(key, { x: p.x, y: p.y, z: p.z, rx, rz, a: alpha });
    this.dirty = true;
  }
  update() {
    if (!this.dirty) return;
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
    this.dirty = false;
  }
  clear() {
    this.pos.fill(0); this.col.fill(0); this.last.clear(); this.dirty = true;
  }
}

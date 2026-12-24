import * as THREE from 'three';

// Optional driving-line guide painted on the road ahead of the player.
// Green = keep your speed, orange = lift, red = brake now.
const N = 36, STEP = 4.5;
const _p = { x: 0, y: 0, z: 0, heading: 0, index: 0 };

export class LineHint {
  constructor(scene) {
    this.pos = new Float32Array(N * 2 * 3);
    this.col = new Float32Array(N * 2 * 3);
    const idx = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(on, track, car) {
    this.mesh.visible = on;
    if (!on) return;
    const s0 = car.track.s;
    const speed = Math.max(0, car.dyn.u);
    const spec = car.dyn.spec;
    const grip = spec.mu * (car.dyn.handling === 'casual' ? 1.3 : car.dyn.handling === 'arcade' ? 1.12 : 1) * (car.gripScale || 1);
    const scale = Math.sqrt(grip * (1 + spec.cl * 0.25)) * 0.95;
    const decel = 8.5 * grip * 0.95;
    for (let i = 0; i < N; i++) {
      const s = s0 + 3 + i * STEP;
      track.pointAt(s, track.lineOffsetAt(s), _p);
      const rx = Math.cos(_p.heading), rz = -Math.sin(_p.heading);
      const w = 0.7 * (1 - i / N * 0.4);
      const o = i * 6;
      this.pos[o] = _p.x - rx * w; this.pos[o + 1] = _p.y + 0.14; this.pos[o + 2] = _p.z - rz * w;
      this.pos[o + 3] = _p.x + rx * w; this.pos[o + 4] = _p.y + 0.14; this.pos[o + 5] = _p.z + rz * w;
      // speed we could carry here vs what we are doing now
      const k = 3 + i * STEP;
      const vp = track.speedAt(s) * scale;
      const allowed = Math.sqrt(vp * vp + 2 * decel * k);
      const ratio = speed / Math.max(5, allowed);
      let r = 0.2, g = 0.9, b = 0.45;
      if (ratio > 1.12) { r = 1; g = 0.18; b = 0.15; } else if (ratio > 0.95) { r = 1; g = 0.62; b = 0.1; }
      this.col[o] = this.col[o + 3] = r; this.col[o + 1] = this.col[o + 4] = g; this.col[o + 2] = this.col[o + 5] = b;
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
}

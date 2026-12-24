import * as THREE from 'three';
import { ZONES, MAP } from './trackData.js';

// Glowing tokens hidden off the road around the island. They can only be
// picked up on foot, so getting out of the car is worth it.
export const TOKEN_COUNT = 24;
export const TOKEN_REWARD = 1500;
export const TOKEN_BONUS = 30000;

export class Collectibles {
  constructor(scene, world) {
    this.world = world;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.items = [];
    const geo = new THREE.OctahedronGeometry(0.45, 0);
    const mat = new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffb000', emissiveIntensity: 1.6, metalness: 0.6, roughness: 0.25 });
    const beamGeo = new THREE.CylinderGeometry(0.12, 0.35, 40, 8, 1, true);
    beamGeo.translate(0, 20, 0);
    const beamMat = new THREE.MeshBasicMaterial({ color: '#ffcc44', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const tr = world.track;
    let seed = 1337;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const info = {}, p = {};
    for (let i = 0; i < TOKEN_COUNT; i++) {
      let pos = null;
      for (let tries = 0; tries < 40 && !pos; tries++) {
        const s = ((i + rnd() * 0.8) / TOKEN_COUNT) * tr.length;
        tr.pointAt(s, 0, p);
        const idx = Math.floor(s / tr.step) % tr.N;
        if (tr.zone[idx] === ZONES.tunnel.id || tr.zone[idx] === ZONES.bridge.id) continue;
        const side = rnd() < 0.5 ? -1 : 1;
        const lat = side * (tr.width[idx] / 2 + 12 + rnd() * 30);
        tr.pointAt(s, lat, p);
        const y = world.groundAt(p.x, p.z, info);
        if (info.wall || info.road || info.water) continue;
        if (Math.abs(y - p.y) > 14) continue; // keep them reachable, not up a cliff
        if (world.obstaclesNear(p.x, p.z).some((o) => Math.hypot(o.x - p.x, o.z - p.z) < (o.r || Math.max(o.w, o.d) / 2) + 2)) continue;
        pos = { x: p.x, y, z: p.z };
      }
      if (!pos) continue;
      const g = new THREE.Group();
      g.position.set(pos.x, pos.y, pos.z);
      const gem = new THREE.Mesh(geo, mat);
      gem.position.y = 1.1;
      const beam = new THREE.Mesh(beamGeo, beamMat);
      g.add(gem, beam);
      this.group.add(g);
      this.items.push({ id: (MAP.tokenBase || 0) + i, x: pos.x, y: pos.y, z: pos.z, g, gem });
    }
    this.group.visible = false;
  }

  // apply what's already been collected (from the save)
  sync(collected) {
    for (const it of this.items) it.g.visible = !collected.includes(it.id);
  }

  remaining(collected) { return this.items.filter((it) => !collected.includes(it.id)).length; }

  // returns the picked-up item or null
  update(dt, t, walker, collected) {
    let got = null;
    for (const it of this.items) {
      if (!it.g.visible) continue;
      it.gem.rotation.y = t * 1.8 + (it.id % 100);
      it.gem.position.y = 1.1 + Math.sin(t * 2.4 + it.id) * 0.15;
      if (walker && !got && Math.abs(walker.x - it.x) < 1.4 && Math.abs(walker.z - it.z) < 1.4 && Math.abs(walker.y - it.y) < 2.5) {
        it.g.visible = false;
        collected.push(it.id);
        got = it;
      }
    }
    return got;
  }
}

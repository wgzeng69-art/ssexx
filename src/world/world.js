import * as THREE from 'three';
import { Track } from './track.js';
import { Terrain } from './terrain.js';
import { buildRoad } from './roadBuilder.js';
import { buildProps } from './props.js';
import { ZONES } from './trackData.js';

// Owns all static world content and its per-frame upkeep (LOD/visibility,
// animated landmarks, water).
export class World {
  constructor(scene, mats, progress = () => {}) {
    this.scene = scene;
    this.mats = mats;
    progress(0.1, 'Surveying the island');
    this.track = new Track();
    progress(0.3, 'Sculpting terrain');
    this.terrain = new Terrain(this.track);
    scene.add(this.terrain.mesh, this.terrain.water);
    progress(0.55, 'Paving roads');
    const road = buildRoad(this.track, mats);
    scene.add(road.group);
    this.tunnelRanges = road.tunnelInfo.ranges;
    progress(0.75, 'Raising the city');
    const props = buildProps(this.track, this.terrain, mats);
    scene.add(props.group);
    this.chunks = props.chunks;
    this.turbines = props.turbines;
    this.drawDistance = 3200;
    progress(0.9, 'Final touches');
  }

  inTunnel(index) {
    return this.track.zone[index] === ZONES.tunnel.id;
  }

  update(dt, camPos) {
    this.terrain.update(dt);
    for (const t of this.turbines) t.rotation.z += dt * 0.6;
    const dd = this.drawDistance;
    for (const c of this.chunks) {
      const d = Math.hypot(c.userData.center.x - camPos.x, c.userData.center.y - camPos.z);
      c.visible = d < dd * 0.55 + 500;
    }
  }
}

export { ZONES };
export const tmpV = new THREE.Vector3();

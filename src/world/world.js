import * as THREE from 'three';
import { Track } from './track.js';
import { RoadNet } from './roadNet.js';
import { CityNet } from './cityNet.js';
import { RoadStream } from './roadStream.js';
import { CityStream } from './cityStream.js';
import { Terrain } from './terrain.js';
import { buildRoad } from './roadBuilder.js';
import { buildProps } from './props.js';
import { ZONES, isWaterAt, MAP } from './trackData.js';

// Owns all static world content and its per-frame upkeep (LOD/visibility,
// animated landmarks, water).
export class World {
  constructor(scene, mats, progress = () => {}) {
    this.scene = scene;
    this.mats = mats;
    progress(0.1, MAP.loading);
    this.track = new Track();
    this.track.world = this;
    // a real city's street map (no race loop), or a map's side streets
    // around its race loop
    this.city = !!MAP.city;
    this.net = MAP.city ? new CityNet(MAP.data, MAP.roadY) : MAP.roads ? new RoadNet(this.track, MAP.roads, MAP.roadY) : null;
    this.track.net = this.net;
    if (this.net && MAP.stream) this.net.stream = true;
    progress(0.3, 'Sculpting terrain');
    this.terrain = new Terrain(this.track);
    scene.add(this.terrain.mesh, this.terrain.water);
    this.objects = [this.terrain.mesh, this.terrain.water];
    progress(0.55, 'Paving roads');
    const road = buildRoad(this.track, mats, this.net);
    scene.add(road.group);
    this.objects.push(road.group);
    this.tunnelRanges = road.tunnelInfo.ranges;
    this.terrain.setPortals(road.tunnelInfo.portals);
    progress(0.75, 'Raising the city');
    // (the seamless map builds its buildings and props per tile: cityStream.js)
    const props = MAP.stream ? { group: new THREE.Group(), animate: [], chunks: [], obstacles: [], lots: [], turbines: [] } : buildProps(this.track, this.terrain, mats);
    scene.add(props.group);
    this.objects.push(props.group);
    this.animators = props.animate || [];
    this.chunks = [...props.chunks, ...(road.chunks || [])];
    this.turbines = props.turbines;
    // spatial grid of walking obstacles (buildings, lamp posts, landmarks)
    this.obstacles = road.obstacles ? [...props.obstacles, ...road.obstacles] : props.obstacles;
    this.lots = props.lots;
    this.obGrid = new Map();
    const CELL = 50;
    this._cell = CELL;
    for (const o of this.obstacles) {
      const rad = o.r || Math.hypot(o.w, o.d) / 2;
      for (let gx = Math.floor((o.x - rad) / CELL); gx <= Math.floor((o.x + rad) / CELL); gx++) {
        for (let gz = Math.floor((o.z - rad) / CELL); gz <= Math.floor((o.z + rad) / CELL); gz++) {
          const k = gx + ',' + gz;
          if (!this.obGrid.has(k)) this.obGrid.set(k, []);
          this.obGrid.get(k).push(o);
        }
      }
    }
    this._near = { index: -1, dist: 0 };
    this._nn = {};
    this._proj = { index: 0, s: 0, lat: 0, y: 0, halfW: 8, rx: 1, rz: 0, tx: 0, tz: 1 };
    this.drawDistance = this.city ? 2600 : 3200;
    if (MAP.stream) {
      this.roadStream = new RoadStream(this, this.net, mats, scene);
      this.cityStream = new CityStream(this, this.roadStream, mats, scene);
      this.animators.push(this.cityStream.animate);
    }
    progress(0.9, 'Final touches');
  }

  addObstacle(o) {
    this.obstacles.push(o);
    const rad = o.r || Math.hypot(o.w, o.d) / 2, CELL = this._cell;
    for (let gx = Math.floor((o.x - rad) / CELL); gx <= Math.floor((o.x + rad) / CELL); gx++) {
      for (let gz = Math.floor((o.z - rad) / CELL); gz <= Math.floor((o.z + rad) / CELL); gz++) {
        const k = gx + ',' + gz;
        if (!this.obGrid.has(k)) this.obGrid.set(k, []);
        this.obGrid.get(k).push(o);
      }
    }
  }

  removeObstacles(list) {
    const gone = new Set(list), CELL = this._cell;
    for (const o of list) {
      const rad = o.r || Math.hypot(o.w, o.d) / 2;
      for (let gx = Math.floor((o.x - rad) / CELL); gx <= Math.floor((o.x + rad) / CELL); gx++) {
        for (let gz = Math.floor((o.z - rad) / CELL); gz <= Math.floor((o.z + rad) / CELL); gz++) {
          const k = gx + ',' + gz, arr = this.obGrid.get(k);
          if (!arr) continue;
          const left = arr.filter((q) => !gone.has(q));
          if (left.length) this.obGrid.set(k, left); else this.obGrid.delete(k);
        }
      }
    }
    this.obstacles = this.obstacles.filter((q) => !gone.has(q));
  }

  obstaclesNear(x, z) {
    return this.obGrid.get(Math.floor(x / this._cell) + ',' + Math.floor(z / this._cell)) || [];
  }

  // Walking surface at (x, z): road deck where on the road (bridge, tunnel),
  // terrain elsewhere. `info.wall` is set where you can't walk (water, bridge
  // edge, tunnel wall).
  groundAt(x, z, info = {}, refY = -1e9) {
    if (this.city) {
      const y = this._cityGround(x, z, info, refY);
      // inside a school: its floors, stairs and yard
      const s = this.schools ? this.schools.floorAt(x, z, refY) : -Infinity;
      if (s > y) { info.wall = false; info.water = false; info.road = false; info.school = true; return s; }
      const fl = this.florence ? this.florence.floorAt(x, z, refY) : -Infinity;
      if (fl > y) { info.wall = false; info.water = false; info.road = false; return fl; }
      return y;
    }
    const tr = this.track;
    info.wall = false; info.road = false; info.water = false; info.index = -1;
    let y = this.terrain.heightAt(x, z);
    const near = tr.nearestIndex(x, z, 3);
    if (near.index >= 0) {
      const p = tr.project(x, z, near.index, this._proj);
      info.index = p.index; info.s = p.s; info.lat = p.lat;
      const zone = tr.zone[p.index];
      const al = Math.abs(p.lat);
      const deck = zone === ZONES.bridge.id || zone === ZONES.tunnel.id;
      const above = zone === ZONES.tunnel.id && refY > p.y + 4; // walking on the hill over the tunnel
      if (!above && al < p.halfW + (deck ? 0.9 : 1.2)) { y = p.y; info.road = true; }
      else if (!above && deck && al < p.halfW + 14 && (zone === ZONES.tunnel.id || y < p.y - 1.5)) info.wall = true;
    }
    if (!info.road && this.net) {
      const n = this.net.nearest(x, z, 1, 0, this._nn);
      if (n && n.edge < 1.2) { y = n.y; info.road = true; info.net = n.road; }
    }
    if (!info.road && isWaterAt(x, z) && y < 0.4) { info.water = true; info.wall = true; }
    return y;
  }

  // City: the highest street deck within a step of refY (flyovers over
  // your head don't count), its pavement, else the ground; water is a wall.
  _cityGround(x, z, info, refY) {
    info.wall = false; info.road = false; info.water = false; info.index = -1;
    const ref = refY < -1e8 ? 1e4 : refY;
    let y = this.terrain.heightAt(x, z);
    const n = this.net.surface(x, z, ref, this._nn, 0.8);
    if (n && n.edge < 0.05) { y = n.y; info.road = true; info.net = n.road; return y; }
    const pv = this.net.pavement(x, z, ref, this._pv || (this._pv = {}));
    if (pv && pv.y < this.net.roadY + 0.6) { info.road = true; info.net = pv.road; return pv.y; }
    if (n && n.edge < 0.3) { y = n.y; info.road = true; info.net = n.road; return y; }
    if (n && (n.road.elevated || n.road.waterBridge) && n.edge < 0.4) { info.wall = true; return y; }
    if (MAP.isWaterAt(x, z) && y < 0.4) { info.water = true; info.wall = true; }
    return y;
  }

  // A place to put a car back on the street map near (x, z): on the
  // nearest road, in the right-hand lane of the direction closest to
  // `heading`. Null when no road is within `maxD`.
  nearestRoadPose(x, z, heading = 0, maxD = 80) {
    if (!this.net) return null;
    const n = this.net.nearest(x, z, 3, -1, {}, !!this.city);
    if (!n || n.dist > maxD) return null;
    const rd = n.road, i = n.i;
    let dir = Math.sin(heading) * rd.tx[i] + Math.cos(heading) * rd.tz[i] >= 0 ? 1 : -1;
    if (rd.oneway) dir = 1;
    const lat = rd.oneway ? rd.width[i] * 0.2 : rd.width[i] * 0.25 * dir;
    return { x: rd.px[i] + rd.rx[i] * lat, z: rd.pz[i] + rd.rz[i] * lat, y: rd.py[i], heading: Math.atan2(rd.tx[i] * dir, rd.tz[i] * dir), road: rd, i, dir };
  }

  // Take everything this world added out of the scene and free GPU memory.
  dispose() {
    this.roadStream?.dispose();
    this.cityStream?.dispose();
    const geos = new Set(), mats = new Set(), texs = new Set();
    if (this.roadStream) for (const m of Object.values(this.mats.city || {})) { mats.add(m); if (m.map) texs.add(m.map); }
    for (const o of this.objects) {
      o.parent?.remove(o);
      o.traverse((m) => {
        if (m.geometry) geos.add(m.geometry);
        if (m.userData.lod) for (const g of m.userData.lod) geos.add(g);
        for (const mt of [].concat(m.material || [])) {
          mats.add(mt);
          for (const k of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'bumpMap']) if (mt[k]) texs.add(mt[k]);
        }
      });
    }
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
    for (const k of ['facades', 'lampHead', 'lightPool', 'lighthouse', 'townGlow', 'road', 'barrier', 'steel', 'tunnelLight']) delete this.mats[k];
    delete this.mats.city;
  }

  inTunnel(index) {
    return this.track.zone[index] === ZONES.tunnel.id;
  }

  update(dt, camPos) {
    this.terrain.update(dt, camPos);
    this.roadStream?.update(dt, camPos.x, camPos.z);
    this.cityStream?.update(dt, camPos.x, camPos.z);
    for (const t of this.turbines) t.rotation.z += dt * 0.6;
    for (const a of this.animators) a(dt, camPos);
    const dd = this.drawDistance;
    for (const c of this.chunks) {
      const d = Math.hypot(c.userData.center.x - camPos.x, c.userData.center.y - camPos.z);
      // tiles with their own range scale it with the quality's draw distance
      c.visible = d < (c.userData.range ? c.userData.range * dd / 3200 + c.userData.half : dd * 0.55 + 500);
      // full-detail tree cards only within ~160 m (distance to the chunk's square)
      if (c.visible && c.userData.lods) {
        const h = c.userData.half;
        const ex = Math.max(0, Math.abs(c.userData.center.x - camPos.x) - h), ez = Math.max(0, Math.abs(c.userData.center.y - camPos.z) - h);
        const near = Math.hypot(ex, ez) < 160 ? 0 : 1;
        for (const m of c.userData.lods) m.geometry = m.userData.lod[near];
      }
    }
  }
}

export { ZONES };
export const tmpV = new THREE.Vector3();

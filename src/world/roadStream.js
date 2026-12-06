import * as THREE from 'three';
import { buildCityRoads, tileKey, ROAD_TILE } from './cityRoads.js';

// Seamless map: the whole metro's street network is in memory (for driving,
// GPS and traffic), but its geometry (asphalt, pavements, kerbs, flyover
// decks and pillars) is only built for the 600 m tiles within render
// distance of the camera. Tiles ahead are built a few per frame within a
// small time budget; tiles far behind are thrown away.
export class RoadStream {
  constructor(world, net, mats, scene) {
    this.world = world; this.net = net; this.mats = mats; this.scene = scene;
    this.range = 1400; // render distance (m), set from the quality setting
    this.loaded = new Map(); // key -> { group, obstacles }
    this.pending = [];
    this._t = 0;
    this.stats = { built: 0, dropped: 0, maxMs: 0, totalMs: 0 };
    // which roads and junction patches touch each tile
    const byTile = new Map(), add = (k, v) => { let a = byTile.get(k); if (!a) byTile.set(k, (a = { roads: [], patches: [] })); return a; };
    for (const rd of net.roads) {
      let last = '';
      for (let i = 0; i < rd.N; i += 4) {
        const k = tileKey(rd.px[i], rd.pz[i]);
        if (k !== last) { const a = add(k, 0); if (a.roads[a.roads.length - 1] !== rd) a.roads.push(rd); last = k; }
      }
      const k = tileKey(rd.px[rd.N - 1], rd.pz[rd.N - 1]);
      const a = add(k, 0); if (a.roads[a.roads.length - 1] !== rd) a.roads.push(rd);
    }
    // a road counts in its neighbours' tiles too: a segment's midpoint can
    // fall in a tile no sample of it was checked in
    for (const p of net.patches) add(tileKey(p[0], p[1]), 0).patches.push(p);
    this.byTile = byTile;
  }

  // the tiles wanted around (x, z), nearest first
  _wanted(x, z, R = this.range) {
    const T = ROAD_TILE, out = [];
    const i0 = Math.floor((x - R) / T), i1 = Math.floor((x + R) / T), j0 = Math.floor((z - R) / T), j1 = Math.floor((z + R) / T);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const ex = Math.max(0, Math.abs((i + 0.5) * T - x) - T / 2), ez = Math.max(0, Math.abs((j + 0.5) * T - z) - T / 2);
      const d = Math.hypot(ex, ez);
      if (d < R) out.push([d, i + ':' + j]);
    }
    out.sort((a, b) => a[0] - b[0]);
    return out.map((o) => o[1]);
  }

  _roadsNear(key) {
    // the tile's roads plus its neighbours' (segments are filed by midpoint)
    const [i, j] = key.split(':').map(Number), set = new Set(), patches = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const t = this.byTile.get((i + a) + ':' + (j + b));
      if (!t) continue;
      for (const rd of t.roads) set.add(rd);
      if (!a && !b) patches.push(...t.patches);
    }
    return { roads: [...set], patches };
  }

  _build(key) {
    const t0 = performance.now();
    const group = new THREE.Group(), obstacles = [];
    const { roads, patches } = this._roadsNear(key);
    if (roads.length || patches.length) {
      const m = this.mats.city;
      const [i, j] = key.split(':').map(Number), T = ROAD_TILE, M = 45; // margin > longest kept segment
      const box = [i * T - M, j * T - M, (i + 1) * T + M, (j + 1) * T + M];
      buildCityRoads(this.net, group, m.road, m.walk, m.conc, obstacles, { want: (k) => k === key, roads, patches, box });
      this.scene.add(group);
      for (const o of obstacles) this.world.addObstacle(o);
    }
    this.loaded.set(key, { group, obstacles });
    const ms = performance.now() - t0, st = this.stats;
    st.built++; st.totalMs += ms; st.maxMs = Math.max(st.maxMs, ms);
  }

  _drop(key) {
    const t = this.loaded.get(key);
    this.loaded.delete(key);
    if (!t) return;
    this.stats.dropped++;
    this.scene.remove(t.group);
    t.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    if (t.obstacles.length) this.world.removeObstacles(t.obstacles);
  }

  // build everything near (x, z) at once (start, teleport)
  fill(x, z) {
    for (const k of this._wanted(x, z)) if (!this.loaded.has(k)) this._build(k);
  }

  update(dt, x, z) {
    this._t -= dt;
    if (this._t <= 0) {
      this._t = 0.3;
      const want = this._wanted(x, z), keep = new Set(want);
      this.pending = want.filter((k) => !this.loaded.has(k));
      // drop tiles well past the render distance (hysteresis: no flicker at the edge)
      const far = this.range + ROAD_TILE;
      for (const k of [...this.loaded.keys()]) {
        if (keep.has(k)) continue;
        const [i, j] = k.split(':').map(Number);
        const ex = Math.max(0, Math.abs((i + 0.5) * ROAD_TILE - x) - ROAD_TILE / 2), ez = Math.max(0, Math.abs((j + 0.5) * ROAD_TILE - z) - ROAD_TILE / 2);
        if (Math.hypot(ex, ez) > far) this._drop(k);
      }
    }
    // a few tiles a frame, nearest first, within ~6 ms
    const t0 = performance.now();
    while (this.pending.length && performance.now() - t0 < 6) {
      const k = this.pending.shift();
      if (!this.loaded.has(k)) this._build(k);
    }
  }

  dispose() { for (const k of [...this.loaded.keys()]) this._drop(k); }
}

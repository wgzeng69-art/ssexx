import * as THREE from 'three';
import { buildCity, buildCityShared } from './cityProps.js';
import { footprints, signPool } from './osmBuildings.js';
import { shared, sharedResources } from './shared.js';
import { ROAD_TILE } from './cityRoads.js';
import { loadSchools, schoolsReady } from './schoolsData.js';
import { loadAirport, airportReady } from './airportData.js';

// Seamless map, stage 2: the buildings, car parks, street lamps and trees of
// each 600 m tile within render distance. A tile's real (OSM) buildings come
// from a small file covering 5x5 tiles, fetched when first needed; gap-filling
// buildings, lamps and trees are generated from the tile's key, so a tile
// thrown away and built again comes back the same. Materials, textures and
// shared shapes are made once (see shared.js) and kept until the map closes.
const SUPER = 5;

export class CityStream {
  constructor(world, roadStream, mats, scene) {
    this.world = world; this.roads = roadStream; this.mats = mats; this.scene = scene;
    this.range = 1400;
    this.loaded = new Map(); // key -> { group, obstacles, chunks, animate, signs }
    this.files = new Map(); // super key -> data | 'loading' | 'error'
    this.feet = new Map(); // tile key -> raw footprints (for the neighbours)
    this.pending = [];
    this.listeners = new Set(); // { built(key, box, roads), dropped(key) } (street vendors)
    this._t = 0;
    this._gap = 0;
    this.stats = { built: 0, dropped: 0, maxMs: 0, totalMs: 0, fetched: 0, failed: 0 };
    this.shared = new Map();
    this.group = new THREE.Group();
    this.group.name = 'cityStream';
    scene.add(this.group);
    // what's built once for the whole map: the MRT line, ferry, traffic signals
    shared.set(this.shared);
    if (!mats.facades) mats.facades = [];
    try {
      const g = buildCityShared(world.track, world.terrain, mats);
      this.global = g;
      this.group.add(g.group);
      for (const c of g.chunks) world.chunks.push(c);
      for (const o of g.obstacles) world.addObstacle(o);
      this.signs = signPool(this.group, mats);
    } finally { shared.set(null); }
    this.animate = (dt, cam) => {
      this.signs.animate(dt, cam);
      for (const a of this.global.animate) a(dt, cam);
      for (const t of this.loaded.values()) for (const a of t.animate) a(dt, cam);
    };
  }

  _superOf(key) {
    const [i, j] = key.split(':').map(Number);
    return Math.floor(i / SUPER) + '_' + Math.floor(j / SUPER);
  }

  // the tile's building slice; undefined while its file is still on its way
  _slice(key) {
    const f = this.files.get(this._superOf(key));
    if (f === 'error') return null;
    if (!f || f === 'loading') return undefined;
    return f[key] || null;
  }

  _fetch(sk) {
    if (this.files.has(sk)) return;
    this.files.set(sk, 'loading');
    const [a, b] = sk.split('_');
    fetch(`world/b/b${a}_${b}.json`).then((r) => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then((d) => { if (!this.disposed) { this.files.set(sk, d); this.stats.fetched++; } }, () => {
      // missing file (sea, outside the data): no real buildings there
      if (!this.disposed) { this.files.set(sk, 'error'); this.stats.failed++; }
    });
  }

  // the tile and its neighbours' files are in (or known missing)
  _ready(key) {
    const [i, j] = key.split(':').map(Number);
    let ok = true;
    if (!schoolsReady()) { loadSchools(); ok = false; } // campuses keep their ground clear
    if (!airportReady()) { loadAirport(); ok = false; } // and the airfield
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const k = (i + a) + ':' + (j + b);
      if (this._slice(k) === undefined) { this._fetch(this._superOf(k)); ok = false; }
    }
    return ok;
  }

  _feet(key) {
    let f = this.feet.get(key);
    if (!f) { const s = this._slice(key); f = s ? footprints(s) : []; this.feet.set(key, f); }
    return f;
  }

  _build(key) {
    const t0 = performance.now();
    const [i, j] = key.split(':').map(Number), T = ROAD_TILE;
    const near = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) near.push(...this._feet((i + a) + ':' + (j + b)));
    const tile = {
      key, box: [i * T, j * T, (i + 1) * T, (j + 1) * T],
      roads: this.roads._roadsNear(key).roads, bld: this._slice(key), near, signs: [], lmObs: this.global.lmObs,
      seed: (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0,
    };
    shared.set(this.shared);
    let res;
    try { res = buildCity(this.world.track, this.world.terrain, this.mats, tile); } finally { shared.set(null); }
    this.group.add(res.group);
    for (const c of res.chunks) this.world.chunks.push(c);
    for (const o of res.obstacles) this.world.addObstacle(o);
    this.loaded.set(key, { group: res.group, obstacles: res.obstacles, chunks: res.chunks, animate: res.animate.filter(Boolean), signs: tile.signs });
    this._signsDirty = true;
    for (const l of this.listeners) l.built(key, tile.box, tile.roads);
    const ms = performance.now() - t0, st = this.stats;
    st.built++; st.totalMs += ms; st.maxMs = Math.max(st.maxMs, ms);
  }

  _drop(key) {
    const t = this.loaded.get(key);
    this.loaded.delete(key);
    if (!t) return;
    this.stats.dropped++;
    this.group.remove(t.group);
    const keep = this._keep || (this._keep = sharedResources(this.shared));
    const geos = new Set(), mats = new Set();
    t.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !keep.has(o.geometry)) geos.add(o.geometry);
      for (const m of [].concat(o.material || [])) if (!keep.has(m)) mats.add(m);
    });
    for (const g of geos) g.dispose();
    for (const m of mats) {
      for (const k of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap']) if (m[k] && !keep.has(m[k])) m[k].dispose();
      m.dispose();
    }
    if (t.chunks.length) { const gone = new Set(t.chunks); this.world.chunks = this.world.chunks.filter((c) => !gone.has(c)); }
    if (t.obstacles.length) this.world.removeObstacles(t.obstacles);
    this._signsDirty = true;
    for (const l of this.listeners) l.dropped(key);
  }

  _syncSigns() {
    if (!this._signsDirty) return;
    this._signsDirty = false;
    const all = [];
    for (const t of this.loaded.values()) for (const s of t.signs) all.push(s);
    this.signs.set(all);
  }

  // (shared resources made since the last drop are added to the keep list)
  _sharedChanged() { this._keep = null; }

  // build everything near (x, z) at once (start, teleport); resolves when done
  async fill(x, z) {
    const want = this.roads._wanted(x, z);
    for (let n = 0; n < 600; n++) {
      if (want.every((k) => this._ready(k))) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    for (const k of want) if (!this.loaded.has(k) && this._ready(k)) { this._build(k); this._sharedChanged(); }
    this._syncSigns();
  }

  update(dt, x, z) {
    this._t -= dt;
    if (this._t <= 0) {
      this._t = 0.3;
      const want = this.roads._wanted(x, z, this.range), keep = new Set(want);
      this.pending = want.filter((k) => !this.loaded.has(k));
      const far = this.range + ROAD_TILE;
      for (const k of [...this.loaded.keys()]) {
        if (keep.has(k)) continue;
        const [i, j] = k.split(':').map(Number);
        const ex = Math.max(0, Math.abs((i + 0.5) * ROAD_TILE - x) - ROAD_TILE / 2), ez = Math.max(0, Math.abs((j + 0.5) * ROAD_TILE - z) - ROAD_TILE / 2);
        if (Math.hypot(ex, ez) > far) this._drop(k);
      }
      // forget building files nothing near needs any more
      if (this.files.size > 12) {
        const need = new Set();
        for (const k of want) need.add(this._superOf(k));
        for (const k of this.loaded.keys()) need.add(this._superOf(k));
        for (const [sk, f] of this.files) if (!need.has(sk) && f !== 'loading') {
          this.files.delete(sk);
          for (const k of [...this.feet.keys()]) if (this._superOf(k) === sk) this.feet.delete(k);
        }
      }
    }
    // one tile every few frames at most (a tile takes tens of ms), nearest first
    if ((this._gap -= dt) > 0) { this._syncSigns(); return; }
    for (let n = 0; n < this.pending.length; n++) {
      const k = this.pending[n];
      if (this.loaded.has(k)) continue;
      if (!this._ready(k)) continue;
      this.pending.splice(n, 1);
      this._build(k);
      this._sharedChanged();
      this._gap = 0.12;
      break;
    }
    this._syncSigns();
  }

  dispose() {
    this.disposed = true;
    for (const k of [...this.loaded.keys()]) this._drop(k);
    this.scene.remove(this.group);
    // the global pieces and everything shared
    const res = sharedResources(this.shared);
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry) res.add(o.geometry);
      for (const m of [].concat(o.material || [])) {
        res.add(m);
        for (const k of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap']) if (m[k]) res.add(m[k]);
      }
    });
    for (const r of res) r.dispose();
    this.shared.clear();
    this.files.clear(); this.feet.clear();
  }
}

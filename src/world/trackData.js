import { MERIDIAN } from './maps/meridian.js';
import { MANILA } from './maps/manila.js';
import { REGIONS, loadRegion, forgetRegion, loadMetro, METRO_INFO } from './maps/regions.js';

// Road zone types. Every map is one continuous closed road; each stretch of
// it has a zone type that decides its width, barriers and roadside dressing.
// Maps can give stretches their own place names (shown on the HUD).
export const ZONES = {
  city: { id: 0, width: 17, label: 'Downtown Meridian' },
  highway: { id: 1, width: 19, label: 'Route 9 Expressway' },
  coast: { id: 2, width: 15, label: 'Saltline Coast Road' },
  bridge: { id: 3, width: 15, label: 'Harbor Span Bridge' },
  mountain: { id: 4, width: 13, label: 'Cinder Ridge Pass' },
  tunnel: { id: 5, width: 13, label: 'Ridge Tunnel' },
};
export const ZONE_LIST = Object.keys(ZONES);

export const MAPS = { meridian: MERIDIAN, manila: MANILA };
export const MAP_LIST = ['meridian', 'manila', 'metro'];
// maps that load on demand, for the map menu before they are loaded
export const MAP_STUBS = { metro: METRO_INFO };

// The active map. These are live bindings: setMap() before building a World.
export let MAP = MERIDIAN;
export let TRACK_POINTS = MAP.points;
export let isWaterAt = MAP.isWaterAt;

// Region maps load on demand: ensureMap() before setMap().
export const isRegion = (id) => REGIONS.some((r) => r.id === id);
export async function ensureMap(id) {
  if (!MAPS[id] && isRegion(id)) MAPS[id] = await loadRegion(id);
  if (!MAPS[id] && id === 'metro') MAPS[id] = await loadMetro();
  return MAPS[id];
}
// drop downloaded regions other than `keep` (they hold their data in memory)
export function forgetMaps(keep) {
  for (const r of REGIONS) if (!keep.includes(r.id) && r.id !== MAP.id) { delete MAPS[r.id]; forgetRegion(r.id); }
}
export function prefetchMap(id) { if (!MAPS[id] && isRegion(id)) loadRegion(id).catch(() => {}); }
// the city map whose core holds (x, z), shrunk by `inset` metres
const CORES = () => [MANILA, ...REGIONS];
export function regionAt(x, z, inset = 0) {
  for (const r of CORES()) {
    const [x0, z0, x1, z1] = r.core;
    if (x > x0 + inset && x < x1 - inset && z > z0 + inset && z < z1 - inset) return r.id;
  }
  return null;
}
export function regionsNear(x, z, d) {
  return CORES().filter((r) => { const [x0, z0, x1, z1] = r.core; return x > x0 - d && x < x1 + d && z > z0 - d && z < z1 + d; }).map((r) => r.id);
}

export function setMap(id) {
  MAP = MAPS[id] || MERIDIAN;
  TRACK_POINTS = MAP.points;
  isWaterAt = MAP.isWaterAt;
  return MAP;
}

export const SEA_LEVEL = 0;

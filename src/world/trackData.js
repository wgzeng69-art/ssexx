import { MERIDIAN } from './maps/meridian.js';
import { MANILA } from './maps/manila.js';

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
export const MAP_LIST = ['meridian', 'manila'];

// The active map. These are live bindings: setMap() before building a World.
export let MAP = MERIDIAN;
export let TRACK_POINTS = MAP.points;
export let isWaterAt = MAP.isWaterAt;

export function setMap(id) {
  MAP = MAPS[id] || MERIDIAN;
  TRACK_POINTS = MAP.points;
  isWaterAt = MAP.isWaterAt;
  return MAP;
}

export const SEA_LEVEL = 0;

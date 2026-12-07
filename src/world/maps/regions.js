import { makeCityMap, projectLL, coreOf } from './cityMap.js';
import { loadEdge } from './edge.js';
import { loadDetails } from '../details.js';
import { DISTRICTS as CORE_DISTRICTS } from './manila.js';

// The regions around the Metro Manila core map. Each one is a separate data
// file (public/regions/<id>.json) loaded when you drive towards it; every
// region owns its core rectangle (S, W, N, E in degrees) and carries about
// 650 m of the neighbouring streets past it, so the hand-over happens on a
// road both regions share.

// [name, lat, lon]: the nearest anchor names the city on the HUD
const TOWNS = [
  ['Quezon City', 14.618, 121.040], ['Quezon City', 14.628, 121.062], ['Quezon City', 14.650, 121.030], ['Quezon City', 14.655, 121.060],
  ['Quezon City', 14.640, 121.078], ['Quezon City', 14.678, 121.045], ['Quezon City', 14.690, 121.075], ['Quezon City', 14.705, 121.055],
  ['Quezon City', 14.720, 121.035], ['Quezon City', 14.725, 121.065], ['Quezon City', 14.742, 121.060], ['Quezon City', 14.700, 121.090],
  ['Quezon City', 14.735, 121.085], ['Quezon City', 14.632, 121.020],
  ['Caloocan', 14.652, 120.983], ['Caloocan', 14.640, 120.995], ['Caloocan', 14.758, 121.045], ['Caloocan', 14.772, 121.030],
  ['Caloocan', 14.752, 121.020],
  ['Malabon', 14.663, 120.957], ['Malabon', 14.676, 120.948], ['Navotas', 14.655, 120.938], ['Navotas', 14.640, 120.945],
  ['Manila', 14.620, 120.968], ['Manila', 14.612, 120.990],
  ['Valenzuela', 14.700, 120.975], ['Valenzuela', 14.690, 120.950], ['Valenzuela', 14.715, 120.945], ['Valenzuela', 14.725, 120.975],
  ['Valenzuela', 14.705, 120.995], ['Valenzuela', 14.745, 120.985], ['Meycauayan', 14.770, 120.955],
  ['Marikina', 14.632, 121.098], ['Marikina', 14.650, 121.110], ['Marikina', 14.668, 121.110], ['Marikina', 14.618, 121.103],
  ['Pasig', 14.575, 121.090], ['Cainta', 14.578, 121.118], ['Cainta', 14.600, 121.120], ['Taytay', 14.565, 121.135],
  ['Antipolo', 14.588, 121.176], ['Antipolo', 14.610, 121.150], ['Antipolo', 14.630, 121.140], ['Antipolo', 14.640, 121.180],
  ['Antipolo', 14.570, 121.190],
  ['San Mateo', 14.697, 121.118], ['San Mateo', 14.712, 121.128], ['San Mateo', 14.690, 121.140],
  ['Rodriguez', 14.735, 121.140], ['Rodriguez', 14.760, 121.145], ['Rodriguez', 14.725, 121.110],
];
const DISTRICTS = TOWNS.map(([n, la, lo]) => [n, ...projectLL(la, lo)]);
// one name per town on the full-screen map (Caloocan comes in two pieces)
export const TOWN_LABELS = [
  ['Quezon City', 14.650, 121.050], ['Quezon City', 14.720, 121.060], ['Caloocan', 14.652, 120.985], ['Caloocan', 14.758, 121.035],
  ['Malabon', 14.668, 120.955], ['Navotas', 14.650, 120.940], ['Valenzuela', 14.705, 120.968], ['Meycauayan', 14.770, 120.955],
  ['Marikina', 14.640, 121.103], ['Cainta', 14.585, 121.118], ['Taytay', 14.565, 121.140], ['Antipolo', 14.592, 121.172],
  ['San Mateo', 14.700, 121.125], ['Rodriguez', 14.750, 121.145], ['Manila', 14.615, 120.975],
].map(([n, la, lo]) => [n, ...projectLL(la, lo)]);
const cbd = (la, lo, r, k) => [...projectLL(la, lo), r, k];

export const REGIONS = [
  { id: 'qc', name: 'Quezon City', blurb: 'Cubao · Diliman · Timog · Eastwood', coreLL: [14.609, 121.011, 14.665, 121.081],
    cbds: [cbd(14.620, 121.053, 650, 0.85), cbd(14.609, 121.080, 380, 0.8), cbd(14.655, 121.032, 650, 0.85), cbd(14.640, 121.045, 500, 0.5)] },
  { id: 'commonwealth', name: 'Commonwealth', blurb: 'Quezon City · Commonwealth · Batasan · Novaliches', coreLL: [14.665, 121.011, 14.700, 121.081],
    cbds: [cbd(14.676, 121.032, 500, 0.5)] },
  { id: 'fairview', name: 'Fairview', blurb: 'Quezon City · Fairview · Novaliches · North Caloocan', coreLL: [14.700, 121.011, 14.785, 121.081],
    cbds: [cbd(14.734, 121.058, 450, 0.45)] },
  { id: 'caloocan', name: 'Caloocan', blurb: 'Caloocan · Malabon · Navotas', coreLL: [14.609, 120.930, 14.672, 121.011],
    cbds: [cbd(14.657, 120.984, 450, 0.45)] },
  { id: 'valenzuela', name: 'Valenzuela', blurb: 'Valenzuela · North Caloocan', coreLL: [14.672, 120.930, 14.785, 121.011],
    cbds: [cbd(14.700, 120.983, 400, 0.35)] },
  { id: 'marikina', name: 'Marikina', blurb: 'Marikina · Concepcion · Santo Niño', coreLL: [14.609, 121.081, 14.700, 121.125],
    cbds: [cbd(14.632, 121.100, 400, 0.35)] },
  { id: 'cainta', name: 'Cainta', blurb: 'Cainta · East Pasig · Rosario', coreLL: [14.560, 121.081, 14.609, 121.125],
    cbds: [cbd(14.588, 121.090, 350, 0.4)] },
  { id: 'antipolo', name: 'Antipolo', blurb: 'Antipolo · Taytay · Cainta', coreLL: [14.560, 121.125, 14.690, 121.200],
    cbds: [cbd(14.588, 121.176, 350, 0.3)] },
  { id: 'sanmateo', name: 'San Mateo', blurb: 'San Mateo · Rodriguez · Payatas', coreLL: [14.690, 121.081, 14.785, 121.200],
    cbds: [] },
];
for (const r of REGIONS) { r.core = coreOf(r.coreLL); r.districts = DISTRICTS; r.landmarks = false; }

const loading = {};
// fetch a region's data and build its map (cached; returns a promise)
export function loadRegion(id) {
  const meta = REGIONS.find((r) => r.id === id);
  if (!meta) return Promise.reject(new Error('no region ' + id));
  if (!loading[id]) {
    loading[id] = fetch(`regions/${id}.json`).then((r) => {
      if (!r.ok) throw new Error(`regions/${id}.json: ${r.status}`);
      return r.json();
    }).then(({ data, bld }) => makeCityMap(data, bld, {
      ...meta, loading: `Driving into ${meta.name}`,
      desc: `${meta.blurb}, street for street from OpenStreetMap, at real scale.`,
    }));
    loading[id].catch(() => { delete loading[id]; });
  }
  return loading[id];
}
export function forgetRegion(id) { delete loading[id]; }

// The seamless map (beta): every street of the core and all the regions in
// one network, built around you as you drive; no buildings yet.
export const METRO_INFO = { id: 'metro', name: 'Seamless Metro', blurb: 'Makati to Antipolo, Valenzuela to BGC · one map, no loading between cities' };
const NO_BLD = { boxes: '', nBoxes: 0, polys: '', nPolys: 0, names: [], pois: [] };
let metro = null;
export function loadMetro() {
  if (!metro) {
    metro = fetch('world/metro.json').then((r) => {
      if (!r.ok) throw new Error(`world/metro.json: ${r.status}`);
      return r.json();
    }).then(async (data) => {
      // sea and hills round the edge (the map still works without them)
      const edge = await loadEdge(data.bounds).catch((e) => { console.warn('map edge', e); return null; });
      await loadDetails().catch((e) => console.warn('building details', e)); // Blender models (tanks, AC units, balconies)
      return [data, edge];
    }).then(([data, edge]) => makeCityMap(data, NO_BLD, {
      edge,
      ...METRO_INFO, stream: true, rc: 16, loading: 'Mapping the whole metro',
      districts: [...CORE_DISTRICTS.filter((d) => d[0] !== 'Quezon City' && d[0] !== 'Manila'), ...DISTRICTS],
      cbds: [], desc: 'Every street from Makati and BGC to Quezon City, Caloocan, Valenzuela, Marikina, San Mateo and Antipolo in one map with no loading screens. Streets only for now: buildings come next.',
    }));
    metro.catch(() => { metro = null; });
  }
  return metro;
}

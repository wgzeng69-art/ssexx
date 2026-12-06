import DATA from './manilaData.js';
import BLD from './manilaBuildings.js';
import { makeCityMap } from './cityMap.js';

// Makati, Mandaluyong, San Juan, Pasig and Taguig (BGC), plus the edges of
// Manila and Quezon City. The other regions are in regions.js.
// High-rise districts: [x, z, radius, strength]
const CBDS = [
  [-2430, 1450, 950, 1], // Makati CBD: Ayala Avenue, Salcedo, Legazpi
  [-1750, 650, 380, 0.7], // Poblacion / Century City
  [-980, 600, 320, 0.85], // Rockwell
  [1450, -1600, 760, 0.95], // Ortigas Center
  [900, -1100, 420, 0.65], // Shaw / EDSA
  [320, -420, 380, 0.55], // Boni / Pioneer
  [1780, -580, 300, 0.6], // Capitol Commons
  [3150, -950, 320, 0.5], // ArcoVia
  [550, 1950, 1000, 1], // Bonifacio Global City
  [350, -3450, 420, 0.3], // Greenhills
];
// nearest anchor names the district (city) for the HUD
export const DISTRICTS = [
  ['Makati', -2300, 1300], ['Makati', -1300, 900], ['Makati', -3300, 300], ['Makati', -1000, 2600],
  ['Mandaluyong', -900, -1100], ['Mandaluyong', 500, -900], ['Mandaluyong', -200, -2100], ['Mandaluyong', -1600, -1800],
  ['San Juan', -1300, -3500], ['San Juan', 200, -3800], ['San Juan', -2200, -2800],
  ['Pasig', 2400, -1200], ['Pasig', 3300, 600], ['Pasig', 1700, -100], ['Pasig', 3600, -2600],
  ['Taguig', 600, 2300], ['Taguig', 2100, 2600], ['Taguig', 1200, 3900], ['Taguig', 3400, 3000],
  ['Quezon City', 2300, -4300], ['Quezon City', 800, -4600],
  ['Manila', -3900, -1500], ['Manila', -3900, -3500], ['Pasay', -3600, 4000],
];
export const MANILA = makeCityMap(DATA, BLD, {
  id: 'manila',
  name: 'Metro Manila',
  blurb: 'Makati · Mandaluyong · San Juan · Pasig · Taguig',
  cbds: CBDS,
  districts: DISTRICTS,
  // the part of the data this region owns; past it, the next region loads
  coreLL: [14.531, 121.011, 14.609, 121.081], // S, W, N, E
  desc: 'Metro Manila street for street at real scale: Makati, Mandaluyong, San Juan, Pasig and BGC. Cars and jeepneys fill the roads, with weather and a day-night cycle.',
});

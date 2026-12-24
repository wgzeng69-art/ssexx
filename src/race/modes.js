// Event definitions. Track positions are fractions of the map's loop.
export const MODES = {
  freeroam: {
    id: 'freeroam', title: 'Free Roam', tag: 'EXPLORE', icon: '◎',
    desc: 'Cruise the whole island at your own pace. Live traffic, dynamic weather and a full day-night cycle.',
    solo: true, traffic: 12, laps: 0,
  },
  circuit: {
    id: 'circuit', title: 'Circuit Race', tag: 'RACE', icon: '⟳',
    desc: 'Wheel-to-wheel against seven rivals around the full island loop: city, coast, bridge and mountain.',
    laps: 2, opponents: 7, reward: 9000,
  },
  sprint: {
    id: 'sprint', title: 'Coastal Sprint', tag: 'RACE', icon: '➜',
    desc: 'Point to point from the expressway, along the coast, across the bridge and up into Cinder Ridge.',
    laps: 0, opponents: 7, reward: 7000, sprint: [0.075, 0.62],
  },
  timeattack: {
    id: 'timeattack', title: 'Time Attack', tag: 'SOLO', icon: '⏱',
    desc: 'An empty island and a stopwatch. Three laps to set your fastest possible lap.',
    solo: true, laps: 3, reward: 3000,
  },
  drift: {
    id: 'drift', title: 'Drift Zone', tag: 'SKILL', icon: '∿',
    desc: 'One lap. Hold big angles at high speed to chain multipliers. Hitting walls wipes your chain.',
    solo: true, laps: 1, reward: 0, targets: [40000, 90000, 160000],
  },
  traffic: {
    id: 'traffic', title: 'Rush Hour', tag: 'SKILL', icon: '⚡',
    desc: 'Beat the clock through dense two-way traffic. Checkpoints add time; near misses build your score.',
    solo: true, laps: 1, traffic: 22, timer: 50, checkpoints: 8, targets: [15000, 30000, 50000],
  },
  championship: {
    id: 'championship', title: 'Horizon Championship', tag: 'CAREER', icon: '★',
    desc: 'Four rounds against the same field. Points decide the title and the biggest payout on the island.',
  },
};

export const CHAMPIONSHIP = [
  { mode: 'circuit', laps: 1, time: 15.5, weather: 'clear', title: 'Round 1 · Meridian Loop' },
  { mode: 'sprint', time: 18.6, weather: 'cloudy', title: 'Round 2 · Saltline Sprint' },
  { mode: 'circuit', laps: 1, time: 11, weather: 'rain', title: 'Round 3 · Storm Circuit' },
  { mode: 'circuit', laps: 2, time: 21.5, weather: 'clear', title: 'Final · Midnight Grand Prix' },
];
export const CHAMP_POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
export const CHAMP_REWARD = [60000, 30000, 18000, 10000, 6000, 4000, 3000, 2000];

export const DIFFICULTY = {
  easy: { label: 'Easy', skill: 0.86, spread: 0.04, mult: 0.7 },
  medium: { label: 'Medium', skill: 0.93, spread: 0.035, mult: 1 },
  hard: { label: 'Hard', skill: 0.985, spread: 0.025, mult: 1.4 },
  pro: { label: 'Pro', skill: 1.03, spread: 0.015, mult: 1.9 },
};

export const TIMES = { dawn: 6.6, day: 13, sunset: 19.0, night: 23 };

export const POSITION_PAY = [1, 0.62, 0.45, 0.32, 0.22, 0.15, 0.1, 0.06];

// Per-map names and routes for the events (maps/*.js `modes` and `champ`).
const BASE = Object.fromEntries(Object.entries(MODES).map(([k, m]) => [k, { title: m.title, desc: m.desc, sprint: m.sprint }]));
const BASE_CHAMP = CHAMPIONSHIP.map((r) => r.title);
export function applyMapText(map) {
  for (const [k, m] of Object.entries(MODES)) Object.assign(m, BASE[k], (map.modes || {})[k] || {});
  CHAMPIONSHIP.forEach((r, i) => { r.title = (map.champ || BASE_CHAMP)[i]; });
}

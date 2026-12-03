// Hand-designed world route. One continuous closed road network that passes
// through every region of the island: downtown, the highway, the coast,
// the bay bridge, the mountain switchbacks and the ridge tunnel.
// Each control point: [x, y, z, zone]. The zone applies to the segment that
// starts at that point.

export const ZONES = {
  city: { id: 0, width: 17, label: 'Downtown Meridian' },
  highway: { id: 1, width: 19, label: 'Route 9 Expressway' },
  coast: { id: 2, width: 15, label: 'Saltline Coast Road' },
  bridge: { id: 3, width: 15, label: 'Harbor Span Bridge' },
  mountain: { id: 4, width: 13, label: 'Cinder Ridge Pass' },
  tunnel: { id: 5, width: 13, label: 'Ridge Tunnel' },
};
export const ZONE_LIST = Object.keys(ZONES);

export const TRACK_POINTS = [
  [-320, 2, 0, 'city'],
  [-120, 2, 0, 'city'],
  [80, 2, 0, 'city'],
  [210, 2, -12, 'city'],
  [262, 2, -90, 'city'],
  [270, 2, -210, 'city'],
  [320, 2.5, -272, 'highway'],
  [460, 4, -300, 'highway'],
  [700, 7, -300, 'highway'],
  [930, 10, -250, 'highway'],
  [1120, 10, -120, 'highway'],
  [1230, 8, 80, 'coast'],
  [1225, 6, 300, 'coast'],
  [1285, 5, 480, 'coast'],
  [1260, 5, 660, 'coast'],
  [1150, 7, 800, 'bridge'],
  [960, 13, 900, 'bridge'],
  [720, 16, 940, 'bridge'],
  [480, 13, 920, 'mountain'],
  [300, 18, 860, 'mountain'],
  [150, 30, 900, 'mountain'],
  [10, 40, 850, 'mountain'],
  [60, 47, 760, 'mountain'],
  [200, 54, 700, 'mountain'],
  [150, 60, 610, 'mountain'],
  [-40, 66, 600, 'mountain'],
  [-230, 68, 640, 'tunnel'],
  [-420, 62, 600, 'tunnel'],
  [-560, 52, 480, 'mountain'],
  [-640, 38, 320, 'mountain'],
  [-650, 22, 180, 'city'],
  [-600, 8, 70, 'city'],
  [-500, 3, 8, 'city'],
];

// Water: everything east of the coast line and the bay south of the bridge.
export function isWaterAt(x, z) {
  if (x > 1340) return true;
  if (z > 860 && x > 560 && x < 1220) return true;
  return false;
}

export const SEA_LEVEL = 0;

import { fbm, ridged, smoothstep, lerp } from '../../core/noise.js';

// Meridian Island: the original map. One continuous closed road through
// downtown, the expressway, the coast, the bay bridge, the mountain
// switchbacks and the ridge tunnel.
// Each control point: [x, y, z, zone]. The zone applies to the segment that
// starts at that point.
const POINTS = [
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

function height(x, z) {
  let h = 3 + fbm(x * 0.0022, z * 0.0022, 4) * 14;
  // Mountain massif behind the bay
  const mdx = (x + 230) / 520, mdz = (z - 760) / 420;
  const md = mdx * mdx + mdz * mdz;
  const mmask = Math.exp(-md * 1.6);
  h += mmask * (150 + ridged(x * 0.004, z * 0.004, 5) * 70);
  // Far northern hills framing the horizon
  const north = smoothstep(-450, -900, z);
  h += north * (40 + ridged(x * 0.003 + 5, z * 0.003, 4) * 90);
  // Western hills
  const west = smoothstep(-750, -1150, x);
  h += west * (30 + fbm(x * 0.004, z * 0.004, 4) * 60);
  // City plateau
  const cityMask = smoothstep(-820, -700, x) * (1 - smoothstep(330, 420, x)) * smoothstep(-380, -300, z) * (1 - smoothstep(170, 260, z));
  h = lerp(h, 2, cityMask);
  // Coast and bay
  const coast = smoothstep(1300, 1380, x);
  const bay = smoothstep(820, 890, z) * smoothstep(520, 600, x) * (1 - smoothstep(1200, 1280, x));
  const ocean = smoothstep(1250, 1600, z);
  const water = Math.max(coast, bay, ocean * smoothstep(300, 500, x));
  // beaches: flatten to ~1m just before water
  const beach = smoothstep(1240, 1310, x) * (1 - coast);
  h = lerp(h, 1.2, beach * 0.85);
  h = lerp(h, -14, water);
  return h;
}

export const MERIDIAN = {
  id: 'meridian',
  name: 'Meridian Island',
  blurb: 'Downtown, coast road, bay bridge and mountain pass',
  loading: 'Surveying the island',
  points: POINTS,
  terrain: { x0: -1500, z0: -1300, size: 3600, res: 360 },
  height,
  cityMask: (x, z) => smoothstep(-760, -680, x) * (1 - smoothstep(300, 380, x)) * smoothstep(-330, -280, z) * (1 - smoothstep(150, 210, z)),
  // Water: everything east of the coast line and the bay south of the bridge.
  isWaterAt(x, z) {
    if (x > 1340) return true;
    if (z > 860 && x > 560 && x < 1220) return true;
    return false;
  },
  water: { rects: [[1340, -3000, 3000, 6000], [560, 860, 660, 3000]], rivers: [] },
  tokenBase: 0,
};

import { fbm, ridged, smoothstep, lerp } from '../../core/noise.js';

// Metro Manila (fictionalised): five districts on one loop, laid out after
// the real cities (north is -z, east is +x, roughly 1 km real = 330 m here).
//   San Juanito (San Juan)    north-west: Greenhills, Pinaglabanan Shrine,
//                             Santuario del Santo Cristo, the arena
//   Mandaloya (Mandaluyong)   centre: EDSA with the elevated MRT, Shaw Blvd,
//                             Megamall & Shangri-La, Wack Wack golf, city hall
//   Macati (Makati)           south-west, across the Pasig River: Ayala Ave
//                             CBD, Ayala Triangle, Greenbelt, Glorietta,
//                             Rockwell's Power Plant, Poblacion, Forbes Park
//   Pasigro (Pasig)           east: Kapitolyo, Plaza Rizal and the cathedral,
//                             C-5, Tiendesitas, Rainforest Park, Ortigas
//   Taguera (Taguig)          south-east, across the river: Bonifacio Global
//                             City, High Street, Burgos Circle, the Mind
//                             Museum, Market! Market!, McKinley Hill's Venice
//                             canal mall and the American Cemetery
// The Pasig River runs from the east, past Pasig, down to Guadalupe and
// north-west past Rockwell; the Marikina River joins it from the north.
// Each control point: [x, y, z, zone, place name (inherited until the next)].
const POINTS = [
  [-850, 2, 1160, 'city', 'Macati · Ayala Avenue'],
  [-700, 2, 1222, 'city'],
  [-560, 2, 1282, 'city'],
  [-455, 2, 1322, 'highway', 'Macati · EDSA'],
  [-370, 2, 1250, 'highway'],
  [-315, 2.5, 1140, 'highway'],
  [-282, 4, 1035, 'highway'],
  [-262, 5.5, 985, 'bridge', 'Guadalupe Bridge'],
  [-240, 6.2, 900, 'bridge'],
  [-222, 5.5, 815, 'highway', 'Mandaloya · EDSA'],
  [-200, 4, 760, 'highway'],
  [-160, 2.5, 640, 'highway'],
  [-112, 2, 525, 'highway'],
  [-70, 2, 432, 'city', 'Mandaloya · Shaw Boulevard'],
  [20, 2, 395, 'city'],
  [150, 2, 410, 'city'],
  [290, 2, 450, 'city', 'Pasigro · Kapitolyo'],
  [430, 2, 495, 'city'],
  [580, 2, 545, 'city'],
  [720, 2, 600, 'city', 'Pasigro · Plaza Rizal'],
  [860, 2, 632, 'city'],
  [930, 2, 688, 'city'],
  [955, 3.5, 740, 'highway', 'Pasigro · C-5 Road'],
  [968, 5.5, 778, 'bridge', 'C-5 Bridge'],
  [985, 6.2, 835, 'bridge'],
  [1000, 5.5, 895, 'highway', 'Taguera · C-5 Road'],
  [1008, 3.5, 940, 'highway'],
  [1005, 2, 1010, 'highway'],
  [960, 2, 1085, 'city', 'Taguera · Market! Market!'],
  [860, 2, 1125, 'city'],
  [720, 2, 1150, 'city', 'Taguera · Bonifacio Global City'],
  [560, 2, 1165, 'city'],
  [430, 2, 1205, 'city'],
  [370, 2, 1300, 'city', 'Taguera · Burgos Circle'],
  [400, 2, 1400, 'city', 'Taguera · McKinley Hill'],
  [550, 2, 1462, 'city'],
  [760, 2, 1472, 'city'],
  [960, 2, 1420, 'highway', 'Taguera · C-5 Road'],
  [1110, 2, 1310, 'highway'],
  [1175, 2, 1140, 'highway'],
  [1186, 3.5, 975, 'highway'],
  [1188, 5.5, 925, 'bridge', 'C-5 Bridge'],
  [1185, 6.2, 862, 'bridge'],
  [1180, 5.5, 800, 'highway', 'Pasigro · C-5 Road'],
  [1170, 3.5, 755, 'highway'],
  [1150, 2, 690, 'highway'],
  [1110, 2, 560, 'highway'],
  [1078, 2, 435, 'highway'],
  [1065, 2, 330, 'highway'],
  [1055, 2, 170, 'highway'],
  [1030, 2, 40, 'highway'],
  [950, 2, -30, 'city', 'Pasigro · Ortigas Avenue'],
  [800, 2, -50, 'city'],
  [620, 2, -45, 'city'],
  [440, 2, -30, 'city', 'Mandaloya · Ortigas Avenue'],
  [260, 2, -25, 'city'],
  [90, 2, -30, 'city'],
  [-80, 2, -45, 'city', 'San Juanito · Greenhills'],
  [-260, 2, -70, 'city'],
  [-440, 2, -110, 'city'],
  [-600, 2, -190, 'city', 'San Juanito · Pinaglabanan'],
  [-740, 2, -280, 'city'],
  [-880, 2, -320, 'city'],
  [-1000, 2, -270, 'city'],
  [-1060, 2, -150, 'city'],
  [-1050, 2, -10, 'city', 'Mandaloya · Boni Avenue'],
  [-990, 2, 140, 'city'],
  [-900, 2, 290, 'city'],
  [-830, 2, 430, 'city'],
  [-795, 2, 560, 'city'],
  [-780, 3, 650, 'city'],
  [-772, 4.5, 700, 'city'],
  [-766, 5.5, 732, 'bridge', 'Estrella Bridge'],
  [-758, 6, 790, 'bridge'],
  [-750, 5.5, 845, 'city', 'Macati · Rockwell'],
  [-748, 3.5, 885, 'city'],
  [-790, 2, 925, 'city', 'Macati · Poblacion'],
  [-880, 2, 945, 'city'],
  [-970, 2, 965, 'city'],
  [-1040, 2, 1005, 'city', 'Macati · Buendia'],
  [-1050, 2, 1060, 'city'],
  [-985, 2, 1100, 'city', 'Macati · Ayala Avenue'],
];

// The city's other streets (the loop above is the race route through them).
// Roads are listed so each one's ends can snap onto roads listed before it
// (or onto the loop). w = width: 19 expressway, 15/13 avenue, 10-11 street.
const ROADS = [
  { name: 'Mandaloya · EDSA', w: 19, pts: [[-72, 430], [-40, 250], [-15, 80], [5, -30], [30, -250], [55, -520]] },
  { name: 'Mandaloya · Shaw Boulevard', w: 15, pts: [[-72, 432], [-250, 470], [-480, 495], [-700, 505], [-808, 505]] },
  { name: 'Mandaloya · Boni Avenue', w: 13, pts: [[-160, 640], [-400, 690], [-620, 700], [-782, 655]] },
  { name: 'Mandaloya · Pioneer Street', w: 10, pts: [[-400, 690], [-425, 495]] },
  { name: 'Mandaloya · Julia Vargas Avenue', w: 13, pts: [[-15, 60], [200, 68], [450, 85], [700, 98], [900, 95], [1043, 100]] },
  { name: 'Pasigro · Meralco Avenue', w: 13, pts: [[605, -45], [600, 100], [590, 300], [580, 545]] },
  { name: 'Pasigro · ADB Avenue', w: 13, pts: [[330, -28], [330, 90], [320, 300], [295, 452]] },
  { name: 'Pasigro · Caruncho Avenue', w: 13, pts: [[862, 632], [875, 450], [890, 250], [915, 98]] },
  { name: 'Pasigro · Amang Rodriguez Avenue', w: 13, pts: [[955, -32], [980, -250], [1010, -540]] },
  { name: 'Pasigro · C-5 Road', w: 19, pts: [[1030, 40], [1068, -200], [1110, -520]] },
  { name: 'Pasigro · Kapitolyo Road', w: 10, pts: [[360, 470], [372, 640], [520, 700], [650, 590]] },
  { name: 'San Juanito · Wilson Street', w: 10, pts: [[-455, -112], [-480, -300], [-500, -540]] },
  { name: 'San Juanito · N. Domingo Street', w: 13, pts: [[30, -250], [-200, -330], [-490, -420], [-700, -470], [-900, -490], [-1000, -452]] },
  { name: 'San Juanito · Santolan Road', w: 10, pts: [[-1000, -270], [-1010, -380], [-1000, -450]] },
  { name: 'Macati · Makati Avenue', w: 13, pts: [[-725, 1213], [-705, 1120], [-712, 1010], [-760, 930]] },
  { name: 'Macati · Paseo de Roxas', w: 13, pts: [[-598, 1262], [-640, 1165], [-706, 1112]] },
  { name: 'Macati · Kalayaan Avenue', w: 13, pts: [[-712, 1012], [-560, 1018], [-420, 1028], [-290, 1045], [-150, 1062], [50, 1082], [250, 1110], [425, 1185]] },
  { name: 'Macati · McKinley Road', w: 11, pts: [[-372, 1252], [-200, 1292], [0, 1330], [200, 1368], [397, 1398]] },
  { name: 'Macati · J.P. Rizal Avenue', w: 11, pts: [[-748, 882], [-900, 848], [-1100, 792], [-1380, 700]] },
  { name: 'Macati · Gil Puyat Avenue', w: 15, pts: [[-1040, 1005], [-1250, 1062], [-1520, 1100]] },
  { name: 'Taguera · 5th Avenue', w: 11, pts: [[560, 1165], [575, 1300], [585, 1466]] },
  { name: 'Taguera · 26th Street', w: 11, pts: [[388, 1352], [500, 1358], [700, 1385], [880, 1372], [1042, 1362]] },
  { name: 'Taguera · 9th Avenue', w: 11, pts: [[862, 1125], [868, 1260], [880, 1372]] },
  { name: 'Taguera · Lawton Avenue', w: 13, pts: [[690, 1470], [610, 1600], [560, 1860]] },
  // closing the network: every street ends at another street
  { name: 'San Juanito · Ortigas Avenue', w: 15, pts: [[-500, -540], [-200, -548], [55, -520], [400, -530], [700, -540], [1010, -540], [1110, -520]] },
  { name: 'Macati · Chino Roces Avenue', w: 11, pts: [[-1380, 700], [-1425, 840], [-1475, 975], [-1520, 1100]] },
  { name: 'Taguera · Bayani Road', w: 11, pts: [[560, 1860], [760, 1885], [940, 1820], [1050, 1640], [1047, 1369]] },
];

// Rivers as centre polylines with a half width.
const RIVERS = [
  { hw: 40, pts: [[2100, 990], [1700, 930], [1300, 880], [1000, 830], [700, 870], [400, 930], [100, 960], [-120, 935], [-240, 900], [-420, 845], [-600, 800], [-760, 780], [-950, 745], [-1200, 640], [-1500, 470], [-2300, 260]] },
  { hw: 30, pts: [[1440, -1500], [1400, -700], [1340, 0], [1320, 500], [1300, 880]] },
];

function riverDist(x, z) {
  let best = 1e9, hw = 0;
  for (const r of RIVERS) {
    const p = r.pts;
    for (let k = 0; k < p.length - 1; k++) {
      const ax = p[k][0], az = p[k][1], bx = p[k + 1][0], bz = p[k + 1][1];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.hw;
      if (d < best) { best = d; hw = r.hw; }
    }
  }
  return [best, hw]; // distance from the water's edge (negative = on the water)
}

// Manila Bay lies off to the west, Laguna de Bay to the south-east.
const bayW = (x) => smoothstep(-1700, -1900, x);
const bayS = (x, z) => smoothstep(2150, 2450, z) * smoothstep(-200, 400, x);

function height(x, z) {
  // the metro sits on a flat alluvial plain
  let h = 2 + fbm(x * 0.004, z * 0.004, 3) * 0.5;
  // Sierra Madre foothills (Antipolo) to the east, Quezon City ridge north
  h += smoothstep(1500, 2000, x) * (35 + ridged(x * 0.003, z * 0.003, 4) * 80);
  h += smoothstep(-850, -1250, z) * (18 + ridged(x * 0.003 + 7, z * 0.003, 4) * 45);
  h = lerp(h, -6, Math.max(bayW(x), bayS(x, z)));
  // river channels with sloped embankments
  const [d] = riverDist(x, z);
  h = lerp(h, -4.5, 1 - smoothstep(-6, 8, d));
  return h;
}

function isWaterAt(x, z) {
  if (bayW(x) > 0.6 || bayS(x, z) > 0.6) return true;
  return riverDist(x, z)[0] < -2;
}

// Parks and open green spaces: [x, z, radius]
// (4th entry: open lawn, trees only around the edge)
const PARKS = [
  [-672, 1196, 22], // Ayala Triangle Gardens
  [-640, 1335, 42], // Greenbelt
  [-460, 230, 185, 1], // Wack Wack golf course
  [1060, 690, 55], // Rainforest Park
  [-260, 1520, 210, 1], // Forbes Park & the polo field
  [660, 1265, 30], // Bonifacio High Street
  [470, 1300, 22], // Burgos Circle
  [760, 1680, 140, 1], // the American Cemetery

  [850, 715, 34], // Plaza Rizal
  [-690, -345, 42], // Pinaglabanan Shrine grounds
  [-930, 520, 30], // city hall lawn, Mandaloya
];
const inPark = (x, z, pad = 0) => PARKS.some((p) => Math.hypot(x - p[0], z - p[1]) < p[2] + pad);

// Business districts: tower height boost falls off from each centre.
const CBDS = [
  [-700, 1210, 320, 1], // Makati CBD (Ayala)
  [-640, 935, 120, 0.75], // Rockwell
  [440, 170, 330, 0.95], // Ortigas Center
  [-80, 470, 230, 0.45], // Shaw / EDSA condos
  [600, 700, 140, 0.5], // Capitol Commons
  [640, 1250, 330, 1], // Bonifacio Global City
  [-300, -150, 190, 0.25], // Greenhills
];
function towerBoost(x, z) {
  let b = 0;
  for (const [cx, cz, r, k] of CBDS) b = Math.max(b, k * (1 - smoothstep(r * 0.35, r, Math.hypot(x - cx, z - cz))));
  return b;
}

// Footprints kept clear for landmarks: [x, z, radius]
const RESERVED = [
  ...PARKS,
  [-520, 1395, 70], // Glorietta
  [-890, 1045, 32], // Macati City Hall
  [-805, 995, 30], // St Peter & Paul church
  [-655, 885, 60], // Power Plant Mall
  [62, 187, 52], [125, 187, 52], [188, 187, 52], // Megamall
  [215, 290, 55], // Shangri-La
  [-300, -205, 95], // Greenhills Shopping Center
  [-890, -405, 32], // Santuario del Santo Cristo
  [-1165, -150, 50], // arena
  [790, 735, 34], [690, 690, 30], // cathedral, Pasig city hall
  [990, 1220, 55], // Market! Market!
  [760, 1335, 30], // the Mind Museum
  [500, 1550, 62], // Venice Grand Canal, McKinley Hill
  [1150, 250, 70], [1165, 60, 55], // Tiendesitas, Arcovia
];

// Trees: dense in the parks and out in the hills, palms and acacias along the
// avenues and the riverbanks, the odd tree in the neighbourhoods.
function treeRule(x, z, h, d, slope, r) {
  const park = PARKS.find((p) => Math.hypot(x - p[0], z - p[1]) < p[2]);
  const pick = (palm) => [r() < palm ? 'palm' : 'broad', 0.75 + r() * 0.6];
  if (park) {
    const edge = Math.hypot(x - park[0], z - park[1]) > park[2] - 35;
    const open = park[3]; // golf course, polo field, cemetery: trees around the edges
    if (r() < (open ? (edge ? 0.45 : 0.03) : 0.5)) return pick(0.25);
    return null;
  }
  if (x > 1400 || z < -800 || h > 8) return r() < 0.45 ? pick(0.12) : null;
  const rd = riverDist(x, z)[0];
  if (rd > 0 && rd < 30) return r() < 0.12 ? pick(0.5) : null;
  if (d < 22) return r() < 0.16 ? pick(0.55) : null;
  return r() < 0.02 ? pick(0.3) : null;
}

export const MANILA = {
  id: 'manila',
  name: 'Metro Manila',
  blurb: 'San Juanito · Mandaloya · Macati · Pasigro · Taguera',
  loading: 'Mapping the metro',
  points: POINTS,
  roads: ROADS,
  roadY: 2,
  terrain: { x0: -2000, z0: -1300, size: 4000, res: 400 },
  height,
  cityMask: (x, z) => (inPark(x, z) ? 0 : 1) * smoothstep(12, 30, riverDist(x, z)[0]) * (1 - smoothstep(1350, 1500, x)) * (1 - smoothstep(-700, -900, z)),
  cityColor: '#4f5052',
  waterColor: '#2c4f4c',
  isWaterAt,
  riverDist,
  water: { rects: [[-6000, -6000, 4150, 12000], [-200, 2300, 6000, 6000]], rivers: RIVERS },
  parks: PARKS,
  inPark,
  treeRule,
  towerBoost,
  reserved: RESERVED,
  bridgeTowers: false,
  buildZones: ['city', 'highway'],
  buildingHeight: (boost, r, row) => 7 + r() * 13 + row * 3 + boost * (28 + r() * 150 * boost),
  townKinds: { city: [['shops', 4], ['hotel', 1], ['gas', 1]], highway: [['gas', 3], ['shops', 3], ['hotel', 1]] },
  signs: [
    [[-620, 1255], ['EDSA', 'GUADALUPE  →']],
    [[-150, 610], ['SHAW BLVD', 'PASIGRO  →']],
    [[880, 645], ['C-5 ROAD', 'TAGUERA · BGC']],
    [[1150, 1250], ['C-5 ROAD', 'PASIGRO  ↑']],
    [[800, 1140], ['BGC', 'HIGH STREET']],
    [[700, -48], ['ORTIGAS AVE', 'SAN JUANITO']],
    [[-990, 140], ['ESTRELLA BR.', 'MACATI  ↓']],
    [[-920, 950], ['AYALA AVE', 'MACATI CBD']],
  ],
  tokenBase: 100,
  recordKey: 'timeattack_manila',
  modes: {
    freeroam: { desc: 'Drive any street in all five districts: Macati, Mandaloya, Pasigro, Taguera and San Juanito. Cars and jeepneys fill the roads, with weather and a day-night cycle.' },
    circuit: { desc: 'Wheel-to-wheel against seven rivals around the full metro loop: Ayala, EDSA, Shaw, C-5, BGC, Ortigas and Greenhills.' },
    sprint: { title: 'EDSA Sprint', desc: 'Point to point from Ayala Avenue, up EDSA over Guadalupe Bridge, through Pasigro and BGC in Taguera, then west on Ortigas Avenue.', sprint: [0.012, 0.68] },
    timeattack: { desc: 'Empty streets and a stopwatch. Three laps of the metro to set your fastest lap.' },
    championship: { desc: 'Four rounds against the same field. Points decide the title and the biggest payout in the metro.' },
  },
  champ: ['Round 1 · Ayala Loop', 'Round 2 · EDSA Sprint', 'Round 3 · Monsoon Circuit', 'Final · Midnight Metro GP'],
};

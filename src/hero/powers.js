// Hero mode's numbers: the two sides, powers, passives and the rivals' suits.
export const START_POINTS = 3, POINTS_PER_LEVEL = 3, FOURTH_SLOT_LEVEL = 10;
export const xpFor = (level) => 100 * level;
// Ranks have no limit. Past rank 5, the two numbers that would run out (damage
// Iron Hide lets through, energy a power drains) shrink by a tenth a rank instead.
export const ironTaken = (rank) => (rank <= 5 ? 0.45 - 0.05 * rank : 0.2 * 0.9 ** (rank - 5));
export const drainFactor = (rank) => (rank <= 5 ? 1 - 0.1 * (rank - 1) : 0.6 * 0.9 ** (rank - 5));

// kind: 'toggle' stays on and drains energy; the rest cost energy per use. `air`: usable while flying
export const POWERS = [
  { id: 'flight', name: 'Skylift', btn: 'FLY', kind: 'toggle', drain: 3.5, air: true, info: 'Fly where you look: tilt the camera up and push forward to climb.' },
  { id: 'speed', name: 'Blur Step', btn: 'SPEED', kind: 'toggle', drain: 5, info: 'Run much faster.' },
  { id: 'beam', name: 'Sun Gaze', btn: 'BEAM', cost: 12, cool: 0.6, dmg: 18, range: 28, air: true, info: 'Eye beam that hits at once.' },
  { id: 'bolt', name: 'Pulse Shot', btn: 'BOLT', cost: 10, cool: 0.8, dmg: 24, range: 32, info: 'A ball of energy that flies at your target.' },
  { id: 'slam', name: 'Quake Fist', btn: 'SLAM', cost: 18, cool: 2, dmg: 36, range: 4.5, info: 'A heavy blow that hits everyone close by.' },
  { id: 'grip', name: 'Mind Grip', btn: 'GRIP', cost: 22, cool: 5, dmg: 32, range: 18, info: 'Lift a rival, hold them, then throw them.' },
  { id: 'iron', name: 'Iron Hide', btn: 'IRON', kind: 'toggle', drain: 6, air: true, info: 'Take far less damage.' },
  { id: 'bubble', name: 'Ward', btn: 'WARD', cost: 30, cool: 10, info: 'A shield that blocks everything for a few seconds.' },
];
export const power = (id) => POWERS.find((p) => p.id === id);

// moving with a power trains it: a level every MOVE_STEP metres. The movement
// effects (air, trails, shockwaves, afterimages) start at FX_LEVEL.
export const MOVE_STEP = 25;
export const FX_LEVEL = 100;
export const moveLevel = (metres) => 1 + Math.floor((metres || 0) / MOVE_STEP);
export const PASSIVES = [
  { id: 'strength', name: 'Strength', info: '+6% damage a point' },
  { id: 'vitality', name: 'Vitality', info: '+60 health a point' },
  { id: 'healing', name: 'Healing', info: '+0.6 health a second a point' },
  { id: 'energy', name: 'Energy', info: '+8 energy and faster recharge a point' },
];

export const SIDES = {
  hero: { name: 'Hero', color: '#3aa8ff', suits: [['#1f4fbf', '#1b2a55'], ['#b3202f', '#1d2433'], ['#e0a21a', '#2a2f3a']], cape: '#c8202f', rivals: ['Gloomjack', 'Static', 'Rook', 'Cinder', 'Nightwire'] },
  villain: { name: 'Villain', color: '#c04cff', suits: [['#2a1238', '#121016'], ['#141414', '#5a0f14'], ['#0f3a2a', '#101820']], cape: '#4b1670', rivals: ['Beacon', 'Vanguard', 'Comet', 'Bulwark', 'Daybreak'] },
};

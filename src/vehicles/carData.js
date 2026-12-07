// Vehicle catalogue. All manufacturers and models are fictional.
// shape: procedural body description (metres, t = 0 front .. 1 rear)
// spec:  drivetrain & chassis numbers fed to the physics model

export const CLASSES = {
  street: { label: 'Tuned Street', color: '#3fb6ff' },
  sports: { label: 'Sports', color: '#34d399' },
  muscle: { label: 'Muscle', color: '#f59e0b' },
  classic: { label: 'Classic', color: '#e6c27a' },
  suv: { label: 'Performance SUV', color: '#94a3b8' },
  super: { label: 'Supercar', color: '#f43f5e' },
  hyper: { label: 'Hypercar', color: '#a855f7' },
};

export const CARS = [
  {
    id: 'kestrel', make: 'Kestrel', model: 'GT-S', cls: 'sports', price: 0, year: 2026,
    desc: 'Mid-engined, balanced and forgiving. The perfect first step into serious driving.',
    paint: '#d7263d', finish: 'metallic', rim: '#2b2d31', wheel: 'split',
    shape: { L: 4.40, W: 1.82, roofY: 1.27, wb: 2.48, R: 0.335, tw: 0.25, fo: 0.98, noseY: 0.62, hoodY: 0.80, beltY: 0.86, deckY: 0.93, tailY: 0.89, sill: 0.25, cab: [0.30, 0.43, 0.56, 0.74], roofW: 0.68, dip: 0.035, n: 3.2, wing: 'duck', lights: 'slim', exhaust: 2, sideIntake: true },
    spec: { mass: 1420, hp: 330, redline: 7800, idle: 950, gears: 6, vTop: 79, v1: 17, drive: 'RWD', frontW: 0.44, cgH: 0.46, mu: 1.12, brake: 1.15, cdA: 0.66, cl: 0.12, steer: 0.62, shift: 0.16 },
  },
  {
    id: 'vanta', make: 'Vanta', model: 'Hatch R', cls: 'street', price: 0, year: 2025,
    desc: 'A tuned hot hatch. Front-driven, eager to rotate and lethal through the city.',
    paint: '#f2f2f2', finish: 'gloss', rim: '#e5e7eb', wheel: 'mesh',
    shape: { L: 4.22, W: 1.80, roofY: 1.44, wb: 2.62, R: 0.33, tw: 0.24, fo: 0.88, noseY: 0.72, hoodY: 0.96, beltY: 1.0, deckY: 1.06, tailY: 1.02, sill: 0.27, cab: [0.29, 0.44, 0.86, 0.975], roofW: 0.78, dip: 0.02, n: 3.6, wing: 'roof', lights: 'slim', exhaust: 2, hatch: true },
    spec: { mass: 1290, hp: 290, redline: 7000, idle: 900, gears: 6, vTop: 72, v1: 15, drive: 'FWD', frontW: 0.61, cgH: 0.5, mu: 1.08, brake: 1.08, cdA: 0.70, cl: 0.06, steer: 0.66, shift: 0.18 },
  },
  {
    id: 'bruiser', make: 'Hartline', model: 'Bruiser 427', cls: 'muscle', price: 28000, year: 2024,
    desc: 'Supercharged V8 brute. Enormous torque, loose rear end, made for smoke.',
    paint: '#1f4e9c', finish: 'metallic', rim: '#c0c4c9', wheel: 'deep',
    shape: { L: 4.86, W: 1.94, roofY: 1.36, wb: 2.84, R: 0.355, tw: 0.29, fo: 1.0, noseY: 0.86, hoodY: 0.99, beltY: 1.0, deckY: 1.01, tailY: 0.99, sill: 0.30, cab: [0.40, 0.53, 0.66, 0.80], roofW: 0.72, dip: -0.035, n: 5.2, wing: 'lip', lights: 'round', exhaust: 4, scoop: true, stripes: true },
    spec: { mass: 1760, hp: 650, redline: 6600, idle: 750, gears: 6, vTop: 88, v1: 20, drive: 'RWD', frontW: 0.54, cgH: 0.52, mu: 1.02, brake: 1.0, cdA: 0.78, cl: 0.05, steer: 0.58, shift: 0.2, torqueLow: true },
  },
  {
    id: 'ronin', make: 'Kaido', model: 'Ronin RS-7', cls: 'street', price: 36000, year: 2026,
    desc: 'Twin-turbo all-wheel-drive street legend. Built to be tuned, built to win.',
    paint: '#f5c518', finish: 'gloss', rim: '#1d1d1f', wheel: 'turbine',
    shape: { L: 4.52, W: 1.86, roofY: 1.32, wb: 2.62, R: 0.34, tw: 0.27, fo: 0.95, noseY: 0.70, hoodY: 0.87, beltY: 0.91, deckY: 0.99, tailY: 0.97, sill: 0.23, cab: [0.33, 0.45, 0.62, 0.78], roofW: 0.72, dip: 0.03, n: 4.0, wing: 'big', lights: 'slim', exhaust: 1, turbo: true },
    spec: { mass: 1450, hp: 520, redline: 8200, idle: 1000, gears: 6, vTop: 86, v1: 18, drive: 'AWD', frontW: 0.53, cgH: 0.47, mu: 1.14, brake: 1.12, cdA: 0.72, cl: 0.22, steer: 0.64, shift: 0.14, turbo: true },
  },
  {
    id: 'strada', make: 'Veloce', model: 'Strada V10', cls: 'super', price: 85000, year: 2026,
    desc: 'Screaming naturally aspirated V10 with four-wheel drive. Sharp, savage, stable.',
    paint: '#5bd12a', finish: 'pearl', rim: '#18191b', wheel: '5spoke',
    shape: { L: 4.55, W: 1.96, roofY: 1.17, wb: 2.62, R: 0.35, tw: 0.3, fo: 1.05, noseY: 0.50, hoodY: 0.78, beltY: 0.83, deckY: 0.96, tailY: 0.93, sill: 0.19, cab: [0.30, 0.42, 0.53, 0.71], roofW: 0.6, dip: 0.07, n: 3.0, wing: 'wing', lights: 'slim', exhaust: 2, sideIntake: true },
    spec: { mass: 1520, hp: 640, redline: 8700, idle: 1000, gears: 7, vTop: 92, v1: 18, drive: 'AWD', frontW: 0.42, cgH: 0.42, mu: 1.22, brake: 1.25, cdA: 0.70, cl: 0.32, steer: 0.6, shift: 0.1 },
  },
  {
    id: 'falcata', make: 'Ardente', model: 'Falcata 812', cls: 'super', price: 125000, year: 2025,
    desc: 'Front-mid V12 grand tourer. Huge power through the rear wheels only. Respect it.',
    paint: '#b3121e', finish: 'metallic', rim: '#c9ccd1', wheel: '5spoke',
    shape: { L: 4.70, W: 1.97, roofY: 1.27, wb: 2.72, R: 0.35, tw: 0.31, fo: 1.0, noseY: 0.62, hoodY: 0.86, beltY: 0.90, deckY: 0.96, tailY: 0.91, sill: 0.21, cab: [0.45, 0.56, 0.66, 0.83], roofW: 0.66, dip: 0.05, n: 3.2, wing: 'duck', lights: 'slim', exhaust: 4 },
    spec: { mass: 1630, hp: 800, redline: 8900, idle: 950, gears: 7, vTop: 96, v1: 20, drive: 'RWD', frontW: 0.47, cgH: 0.44, mu: 1.2, brake: 1.25, cdA: 0.72, cl: 0.25, steer: 0.58, shift: 0.1 },
  },
  {
    id: 'aether', make: 'Lumen', model: 'Aether Hyper X', cls: 'hyper', price: 230000, year: 2027,
    desc: 'Hybrid all-wheel-drive hypercar with active aero. Violent and precise.',
    paint: '#e8eef5', finish: 'pearl', rim: '#0f1012', wheel: 'turbine',
    shape: { L: 4.62, W: 2.0, roofY: 1.14, wb: 2.70, R: 0.36, tw: 0.32, fo: 1.05, noseY: 0.46, hoodY: 0.74, beltY: 0.80, deckY: 0.99, tailY: 1.0, sill: 0.17, cab: [0.30, 0.40, 0.50, 0.66], roofW: 0.56, dip: 0.09, n: 2.8, wing: 'big', lights: 'slim', exhaust: 2, sideIntake: true },
    spec: { mass: 1480, hp: 1150, redline: 9000, idle: 1000, gears: 7, vTop: 112, v1: 22, drive: 'AWD', frontW: 0.43, cgH: 0.40, mu: 1.32, brake: 1.4, cdA: 0.76, cl: 0.55, steer: 0.56, shift: 0.08 },
  },
  {
    id: 'spectre', make: 'Noctis', model: 'Spectre LM', cls: 'hyper', price: 275000, year: 2027,
    desc: 'A road-legal endurance prototype. Massive downforce, no compromises, rear-drive.',
    paint: '#101317', finish: 'matte', rim: '#d4af37', wheel: 'mesh',
    shape: { L: 4.85, W: 2.0, roofY: 1.10, wb: 2.82, R: 0.36, tw: 0.33, fo: 1.1, noseY: 0.42, hoodY: 0.72, beltY: 0.78, deckY: 0.99, tailY: 1.03, sill: 0.15, cab: [0.30, 0.38, 0.48, 0.62], roofW: 0.5, dip: 0.12, n: 2.6, wing: 'lmp', lights: 'slim', exhaust: 2, fin: true, sideIntake: true },
    spec: { mass: 1290, hp: 1050, redline: 9200, idle: 1100, gears: 7, vTop: 108, v1: 21, drive: 'RWD', frontW: 0.42, cgH: 0.36, mu: 1.36, brake: 1.45, cdA: 0.74, cl: 0.85, steer: 0.55, shift: 0.08 },
  },
  {
    id: 'pico', make: 'Mira', model: 'Pico 1.6', cls: 'street', price: 9000, year: 2024,
    desc: 'A tiny, light city hatch. Not fast, but it darts through traffic and costs next to nothing.',
    paint: '#ffb703', finish: 'gloss', rim: '#e5e7eb', wheel: 'multi',
    shape: { L: 3.9, W: 1.74, roofY: 1.43, wb: 2.48, R: 0.31, tw: 0.22, fo: 0.78, noseY: 0.72, hoodY: 0.9, beltY: 0.96, deckY: 1.02, tailY: 0.98, sill: 0.26, cab: [0.30, 0.44, 0.84, 0.97], roofW: 0.8, dip: 0.01, n: 3.6, wing: 'roof', lights: 'round', exhaust: 1, hatch: true },
    spec: { mass: 1080, hp: 165, redline: 7200, idle: 900, gears: 5, vTop: 60, v1: 14, drive: 'FWD', frontW: 0.62, cgH: 0.5, mu: 1.0, brake: 1.0, cdA: 0.66, cl: 0.03, steer: 0.7, shift: 0.2 },
  },
  {
    id: 'shiro', make: 'Kaido', model: 'Shiro 200', cls: 'street', price: 22000, year: 2023,
    desc: 'Front-engined, rear-drive turbo coupe. Light, balanced and born to drift.',
    paint: '#f2f2f2', finish: 'satin', rim: '#1d1d1f', wheel: 'deep',
    shape: { L: 4.45, W: 1.74, roofY: 1.29, wb: 2.53, R: 0.33, tw: 0.25, fo: 0.92, noseY: 0.66, hoodY: 0.86, beltY: 0.9, deckY: 0.98, tailY: 0.95, sill: 0.22, cab: [0.36, 0.48, 0.64, 0.8], roofW: 0.72, dip: 0.03, n: 3.6, wing: 'big', lights: 'slim', exhaust: 1, turbo: true },
    spec: { mass: 1250, hp: 380, redline: 7600, idle: 900, gears: 6, vTop: 78, v1: 17, drive: 'RWD', frontW: 0.52, cgH: 0.47, mu: 1.06, brake: 1.08, cdA: 0.68, cl: 0.1, steer: 0.72, shift: 0.15, turbo: true },
  },
  {
    id: 'ostra', make: 'Ostra', model: 'Spyder', cls: 'sports', price: 32000, year: 2025,
    desc: 'A short, low two-seat roadster. Modest power, featherweight, and it changes direction like a go-kart.',
    paint: '#0fa36b', finish: 'metallic', rim: '#c9ccd1', wheel: '5spoke',
    shape: { L: 4.0, W: 1.76, roofY: 1.17, wb: 2.33, R: 0.32, tw: 0.23, fo: 0.85, noseY: 0.6, hoodY: 0.82, beltY: 0.86, deckY: 0.92, tailY: 0.9, sill: 0.22, cab: [0.36, 0.5, 0.62, 0.8], roofW: 0.62, dip: 0.05, n: 3.4, wing: 'duck', lights: 'round', exhaust: 2 },
    spec: { mass: 1060, hp: 250, redline: 7500, idle: 900, gears: 6, vTop: 71, v1: 16, drive: 'RWD', frontW: 0.5, cgH: 0.43, mu: 1.14, brake: 1.12, cdA: 0.62, cl: 0.08, steer: 0.72, shift: 0.15 },
  },
  {
    id: 'stallion', make: 'Hartline', model: "Stallion '69", cls: 'classic', price: 34000, year: 1969,
    desc: 'A big-block fastback from another era. Four gears, loads of torque, very little grip.',
    paint: '#bf360c', finish: 'gloss', rim: '#c0c4c9', wheel: 'deep',
    shape: { L: 4.75, W: 1.84, roofY: 1.31, wb: 2.75, R: 0.34, tw: 0.25, fo: 1.02, noseY: 0.82, hoodY: 0.95, beltY: 0.97, deckY: 0.99, tailY: 0.97, sill: 0.28, cab: [0.42, 0.55, 0.66, 0.88], roofW: 0.72, dip: -0.03, n: 5.6, wing: 'duck', lights: 'round', exhaust: 2, scoop: true, stripes: true },
    spec: { mass: 1580, hp: 430, redline: 6200, idle: 700, gears: 4, vTop: 75, v1: 22, drive: 'RWD', frontW: 0.56, cgH: 0.54, mu: 0.96, brake: 0.9, cdA: 0.82, cl: 0.0, steer: 0.56, shift: 0.25, torqueLow: true },
  },
  {
    id: 'atlas', make: 'Atlas', model: 'Trailhawk TT', cls: 'suv', price: 46000, year: 2026,
    desc: 'A twin-turbo, all-wheel-drive family truck that embarrasses sports cars. Tall, heavy, unstoppable.',
    paint: '#37474f', finish: 'matte', rim: '#0f1012', wheel: 'multi',
    shape: { L: 4.85, W: 1.98, roofY: 1.7, wb: 2.9, R: 0.39, tw: 0.29, fo: 0.92, noseY: 0.98, hoodY: 1.13, beltY: 1.19, deckY: 1.25, tailY: 1.21, sill: 0.48, cab: [0.31, 0.44, 0.88, 0.975], roofW: 0.82, dip: 0, n: 4.6, wing: 'roof', lights: 'slim', exhaust: 4, hatch: true },
    spec: { mass: 2250, hp: 600, redline: 6500, idle: 750, gears: 8, vTop: 80, v1: 16, drive: 'AWD', frontW: 0.52, cgH: 0.66, mu: 1.0, brake: 1.05, cdA: 0.95, cl: 0.02, steer: 0.56, shift: 0.12, turbo: true },
  },
  {
    id: 'wolfe', make: 'Brandt', model: 'Wolfe RS', cls: 'sports', price: 58000, year: 2026,
    desc: 'Rear-engined flat-six with a howl to 9,000 rpm. Traction for days, a tail that bites if you lift.',
    paint: '#c6ff00', finish: 'gloss', rim: '#18191b', wheel: 'split',
    shape: { L: 4.52, W: 1.85, roofY: 1.29, wb: 2.45, R: 0.34, tw: 0.28, fo: 0.95, noseY: 0.6, hoodY: 0.8, beltY: 0.86, deckY: 0.95, tailY: 0.97, sill: 0.22, cab: [0.28, 0.42, 0.55, 0.86], roofW: 0.7, dip: 0.04, n: 3.3, wing: 'big', lights: 'round', exhaust: 2 },
    spec: { mass: 1450, hp: 520, redline: 9000, idle: 950, gears: 7, vTop: 88, v1: 18, drive: 'RWD', frontW: 0.38, cgH: 0.44, mu: 1.2, brake: 1.25, cdA: 0.68, cl: 0.28, steer: 0.62, shift: 0.1 },
  },
  {
    id: 'kessler', make: 'Kessler', model: 'S8 Sport', cls: 'sports', price: 64000, year: 2026,
    desc: 'A four-door executive saloon with a twin-turbo V8 and all-wheel drive. Business suit, boxing gloves.',
    paint: '#0d47a1', finish: 'metallic', rim: '#6b7280', wheel: 'turbine',
    shape: { L: 4.98, W: 1.9, roofY: 1.43, wb: 2.95, R: 0.35, tw: 0.27, fo: 0.98, noseY: 0.72, hoodY: 0.91, beltY: 0.97, deckY: 1.0, tailY: 0.98, sill: 0.27, cab: [0.32, 0.45, 0.69, 0.84], roofW: 0.76, dip: 0.015, n: 3.8, wing: 'lip', lights: 'slim', exhaust: 4, turbo: true },
    spec: { mass: 1880, hp: 620, redline: 7200, idle: 800, gears: 8, vTop: 86, v1: 17, drive: 'AWD', frontW: 0.54, cgH: 0.5, mu: 1.12, brake: 1.2, cdA: 0.74, cl: 0.06, steer: 0.6, shift: 0.09, turbo: true },
  },
  {
    id: 'vento', make: 'Ardente', model: 'Vento V12', cls: 'super', price: 160000, year: 2027,
    desc: 'A knife-edged mid-engined wedge with a naturally aspirated V12 and four-wheel drive.',
    paint: '#ff6b1a', finish: 'pearl', rim: '#0f1012', wheel: 'blade',
    shape: { L: 4.6, W: 2.03, roofY: 1.12, wb: 2.7, R: 0.355, tw: 0.32, fo: 1.08, noseY: 0.44, hoodY: 0.72, beltY: 0.8, deckY: 0.97, tailY: 0.98, sill: 0.17, cab: [0.28, 0.39, 0.5, 0.68], roofW: 0.58, dip: 0.1, n: 2.9, wing: 'wing', lights: 'slim', exhaust: 4, sideIntake: true },
    spec: { mass: 1550, hp: 770, redline: 8500, idle: 1000, gears: 7, vTop: 98, v1: 20, drive: 'AWD', frontW: 0.42, cgH: 0.4, mu: 1.26, brake: 1.3, cdA: 0.72, cl: 0.4, steer: 0.58, shift: 0.09 },
  },
  {
    // the player's own ridiculous machine: 10 gears, ~700 km/h, 0-200 in about 0.7 s
    // (numbers below are before upgrades; it ships with every upgrade maxed)
    id: 'omega', make: 'Apex', model: 'Omega', cls: 'hyper', price: 0, year: 2030,
    desc: 'Ten gears, seven hundred km/h, and grip that should not be possible. Hold on.',
    paint: '#ff3b1f', finish: 'pearl', rim: '#0f1012', wheel: 'turbine',
    shape: { L: 4.7, W: 2.02, roofY: 1.06, wb: 2.78, R: 0.36, tw: 0.33, fo: 1.08, noseY: 0.4, hoodY: 0.7, beltY: 0.77, deckY: 0.97, tailY: 1.0, sill: 0.15, cab: [0.31, 0.4, 0.49, 0.63], roofW: 0.52, dip: 0.12, n: 2.7, wing: 'lmp', lights: 'slim', exhaust: 2, fin: true, sideIntake: true },
    spec: { mass: 1300, hp: 6400, redline: 11000, idle: 1100, gears: 10, vTop: 181, v1: 34, drive: 'AWD', frontW: 0.45, cgH: 0.32, mu: 7.6, brake: 5.6, cdA: 0.6, cl: 0.9, steer: 0.55, shift: 0.05 },
  },
  {
    id: 'volta', make: 'Volta', model: 'EV-1', cls: 'hyper', price: 310000, year: 2027,
    desc: 'Four electric motors, instant torque, silent and brutal. No tailpipes, no mercy.',
    paint: '#4dd0e1', finish: 'pearl', rim: '#0f1012', wheel: 'turbine',
    shape: { L: 4.75, W: 2.0, roofY: 1.15, wb: 2.8, R: 0.36, tw: 0.32, fo: 1.05, noseY: 0.48, hoodY: 0.74, beltY: 0.8, deckY: 0.97, tailY: 0.98, sill: 0.17, cab: [0.27, 0.38, 0.52, 0.7], roofW: 0.58, dip: 0.08, n: 2.8, wing: 'duck', lights: 'slim', exhaust: 0, sideIntake: true },
    spec: { mass: 1950, hp: 1400, redline: 10000, idle: 1000, gears: 3, vTop: 112, v1: 32, drive: 'AWD', frontW: 0.48, cgH: 0.38, mu: 1.3, brake: 1.4, cdA: 0.7, cl: 0.45, steer: 0.57, shift: 0.05 },
  },
];

export const TRAFFIC_SHAPES = [
  { kind: 'sedan', colors: ['#c9ccd1', '#2b2f36', '#7a1f1f', '#e6e6e6', '#1d3557', '#556b2f'], shape: { L: 4.8, W: 1.84, roofY: 1.46, wb: 2.8, R: 0.32, tw: 0.22, fo: 0.95, noseY: 0.76, hoodY: 0.93, beltY: 0.98, deckY: 1.0, tailY: 0.98, sill: 0.3, cab: [0.33, 0.46, 0.68, 0.82], roofW: 0.76, dip: 0.01, n: 3.8, wing: 'none', lights: 'slim', exhaust: 1 } },
  { kind: 'suv', colors: ['#1f2933', '#ffffff', '#8a8f98', '#3c5a3c', '#6b3e26'], shape: { L: 4.75, W: 1.92, roofY: 1.72, wb: 2.85, R: 0.37, tw: 0.25, fo: 0.92, noseY: 0.98, hoodY: 1.12, beltY: 1.18, deckY: 1.24, tailY: 1.2, sill: 0.45, cab: [0.30, 0.43, 0.88, 0.975], roofW: 0.82, dip: 0, n: 4.5, wing: 'roof', lights: 'slim', exhaust: 1, hatch: true } },
  { kind: 'taxi', colors: ['#f2c12e'], shape: { L: 4.7, W: 1.82, roofY: 1.48, wb: 2.75, R: 0.32, tw: 0.22, fo: 0.95, noseY: 0.78, hoodY: 0.94, beltY: 0.99, deckY: 1.01, tailY: 0.99, sill: 0.3, cab: [0.34, 0.47, 0.68, 0.82], roofW: 0.76, dip: 0.01, n: 3.8, wing: 'none', lights: 'slim', exhaust: 1, taxi: true } },
  { kind: 'van', colors: ['#f4f4f4', '#d9dde3', '#2a4d8f'], shape: { L: 5.3, W: 2.0, roofY: 2.2, wb: 3.3, R: 0.36, tw: 0.24, fo: 0.8, noseY: 1.0, hoodY: 1.15, beltY: 1.2, deckY: 2.05, tailY: 2.0, sill: 0.42, cab: [0.12, 0.22, 0.97, 0.995], roofW: 0.9, dip: 0, n: 6, wing: 'none', lights: 'slim', exhaust: 1, hatch: true, van: true } },
  { kind: 'compact', colors: ['#e63946', '#a8dadc', '#457b9d', '#f1faee', '#ffb703'], shape: { L: 3.95, W: 1.74, roofY: 1.48, wb: 2.5, R: 0.3, tw: 0.2, fo: 0.78, noseY: 0.74, hoodY: 0.92, beltY: 0.97, deckY: 1.04, tailY: 1.0, sill: 0.28, cab: [0.30, 0.44, 0.84, 0.97], roofW: 0.8, dip: 0, n: 3.6, wing: 'none', lights: 'round', exhaust: 1, hatch: true } },
];

export const PAINTS = [
  '#d7263d', '#b3121e', '#ff6b1a', '#f5c518', '#5bd12a', '#0fa36b', '#13a8c4', '#1f4e9c', '#3a2ec2',
  '#7b2cbf', '#e83f8a', '#f2f2f2', '#c9ccd1', '#6b7280', '#2b2d31', '#101317', '#d4af37', '#7f5539',
  '#8b0000', '#ff9e9e', '#ffd9a0', '#c6ff00', '#00695c', '#4dd0e1', '#0d47a1', '#9fa8da', '#4a148c', '#bf360c',
  '#78909c', '#37474f', '#a1887f', '#e0d6c4',
];
export const FINISHES = ['gloss', 'metallic', 'pearl', 'matte', 'satin', 'candy', 'chrome'];
export const WHEEL_STYLES = ['5spoke', 'split', 'mesh', 'turbine', 'deep', 'blade', 'multi'];

// Cosmetic shop. Items cost credits once, then can be swapped freely between cars.
export const STYLE_DEFAULT = { stripe: 'none', stripeColor: '#f5f5f5', wing: 'stock', tint: 'stock', glow: 'none', head: '#fff3e0' };
export const STRIPE_COLORS = ['#f5f5f5', '#101317', '#d7263d', '#f5c518', '#13a8c4', '#1f4e9c', '#5bd12a', '#ff6b1a', '#d4af37', '#e83f8a'];
export const STYLE = {
  stripe: { label: 'Racing stripes', desc: 'Bonnet-to-boot stripes in any colour', items: [['none', 'None', 0], ['single', 'Centre', 1500], ['double', 'Double', 2200], ['twin', 'Twin wide', 2800], ['gt', 'GT', 3200]] },
  wing: { label: 'Rear wing', desc: 'Bolt-on aero for the tail', items: [['stock', 'Stock', 0], ['ducktail', 'Ducktail', 1800], ['carbon', 'Carbon wing', 3000], ['gt', 'GT wing', 4500]] },
  tint: { label: 'Window tint', desc: 'Darker glass all round', items: [['stock', 'Stock', 0], ['light', 'Light', 600], ['dark', 'Dark', 900], ['limo', 'Blackout', 1200]] },
  glow: { label: 'Underglow', desc: 'Neon light under the car', items: [['none', 'Off', 0], ['#00e5ff', 'Cyan', 2500], ['#ff2bd6', 'Magenta', 2500], ['#7cff3a', 'Lime', 2500], ['#ff6a00', 'Orange', 2500], ['#ffffff', 'White', 2500], ['#ff1e1e', 'Red', 2500]] },
  head: { label: 'Headlights', desc: 'Bulb colour', items: [['#fff3e0', 'Halogen', 0], ['#ffffff', 'Xenon', 400], ['#bfe0ff', 'Ice blue', 700], ['#ffb347', 'Amber', 700], ['#9dffb0', 'Green', 700]] },
};
export const styleKey = (cat, id) => `${cat}:${id}`;
export const RIM_COLORS = ['#c9ccd1', '#2b2d31', '#0f1012', '#d4af37', '#e5e7eb', '#b91c1c', '#1d4ed8', '#7c3aed'];

export const UPGRADES = {
  engine: { label: 'Engine', desc: 'Power and torque', levels: [0, 6000, 14000, 30000] },
  turbo: { label: 'Forced Induction', desc: 'Boost pressure, top-end power', levels: [0, 8000, 18000, 34000] },
  tires: { label: 'Tires', desc: 'Grip in every direction', levels: [0, 4000, 9000, 20000] },
  brakes: { label: 'Brakes', desc: 'Stopping power', levels: [0, 3000, 7000, 15000] },
  suspension: { label: 'Suspension', desc: 'Body control and response', levels: [0, 3500, 8000, 17000] },
  transmission: { label: 'Transmission', desc: 'Faster shifts, closer ratios', levels: [0, 3500, 8500, 18000] },
  weight: { label: 'Weight Reduction', desc: 'Lighter is faster everywhere', levels: [0, 5000, 12000, 26000] },
};

export function carById(id) { return CARS.find((c) => c.id === id) || CARS[0]; }

// Apply upgrade levels to a base spec -> effective spec.
export function effectiveSpec(car, up = {}) {
  const s = { ...car.spec };
  const lv = (k) => up[k] || 0;
  s.hp *= 1 + lv('engine') * 0.08 + lv('turbo') * 0.07;
  s.vTop *= 1 + lv('turbo') * 0.015 + lv('engine') * 0.01;
  s.mu *= 1 + lv('tires') * 0.045 + lv('suspension') * 0.015;
  s.brake *= 1 + lv('brakes') * 0.1;
  s.mass *= 1 - lv('weight') * 0.035;
  s.shift *= 1 - lv('transmission') * 0.2;
  s.response = 1 + lv('suspension') * 0.08;
  s.closeRatio = lv('transmission') * 0.04;
  return s;
}

// Performance index 100..999 for UI.
export function perfIndex(spec) {
  const pw = spec.hp / (spec.mass / 1000);
  const v = pw * 0.55 + spec.mu * 180 + spec.brake * 60 + spec.vTop * 1.5 + spec.cl * 60;
  return Math.round(Math.max(100, Math.min(999, v - 120)));
}

export function perfClass(pi) {
  if (pi >= 900) return 'X';
  if (pi >= 800) return 'S2';
  if (pi >= 700) return 'S1';
  if (pi >= 600) return 'A';
  if (pi >= 500) return 'B';
  if (pi >= 400) return 'C';
  return 'D';
}

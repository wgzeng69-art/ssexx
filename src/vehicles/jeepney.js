import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildWheel } from './carModel.js';

// A Filipino jeepney: long open-sided passenger body behind a chrome-nosed
// bonnet, flared front wings, bonnet ornaments, a route board on the roof
// and colourful stripes. Same model contract as buildCar (root, body,
// wheels, dims, mats, glassMesh) so the Vehicle class drives it unchanged.

export const ROUTES = [
  'MACATI · PASIGRO', 'CUBAO · AYALA', 'SAN JUANITO · CUBAO', 'GUADALUPE · TAGUERA',
  'MANDALOYA · QUIAPO', 'PATEROS · TAGUERA', 'ORTIGAS · CROSSING', 'BONI · KALENTONG',
];
const STRIPES = ['#d7263d', '#f5c518', '#1f4e9c', '#0fa36b', '#ff6b1a', '#7b2cbf', '#13a8c4', '#e83f8a'];

let _shared = null;
function shared() {
  if (_shared) return _shared;
  _shared = {
    chrome: new THREE.MeshStandardMaterial({ color: '#dfe3e8', metalness: 1, roughness: 0.18 }),
    dark: new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.85 }),
    seat: new THREE.MeshStandardMaterial({ color: '#5a2a22', roughness: 0.7 }),
    black: new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.6 }),
    boards: new Map(),
  };
  return _shared;
}

function boardTex(text) {
  const S = shared();
  if (S.boards.has(text)) return S.boards.get(text);
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f7f3e8'; g.fillRect(0, 0, 512, 64);
  g.strokeStyle = '#c21d1d'; g.lineWidth = 6; g.strokeRect(3, 3, 506, 58);
  g.fillStyle = '#16181c';
  g.font = 'bold 40px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 35, 480);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  S.boards.set(text, t);
  return t;
}

const bx = (w, h, d, x, y, z, rx = 0, ry = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
};
const cy = (r0, r1, h, seg, x, y, z, axis = 'y') => {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return g;
};

export function buildJeepney(shape, opts = {}) {
  const S = shared();
  const detail = opts.detail ?? 0;
  const L = shape.L, W = shape.W, R = shape.R, wb = shape.wb;
  const hw = W / 2;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const stainless = !opts.paint || opts.paint === 'chrome';
  const paint = new THREE.MeshStandardMaterial(stainless
    ? { color: '#c9ced4', metalness: 0.9, roughness: 0.28 }
    : { color: opts.paint, metalness: 0.25, roughness: 0.38 });
  const rand = Math.random;
  const stripeMat = new THREE.MeshStandardMaterial({ color: STRIPES[Math.floor(rand() * STRIPES.length)], roughness: 0.45 });
  const stripe2 = new THREE.MeshStandardMaterial({ color: STRIPES[Math.floor(rand() * STRIPES.length)], roughness: 0.45 });

  // z: +front. Front axle at zf, rear at zr; the body is shifted so the CG is at 0.
  const nose = L / 2, tail = -L / 2;
  const zf = nose - 1.0, zr = zf - wb;
  const cab = zf - 0.55; // windscreen line
  const floor = 0.62, belt = 1.28, roofY = 2.18;

  const P = [], C = [], D = [], ST = [], ST2 = [], SE = [];
  // bonnet and engine bay
  P.push(bx(W * 0.82, 0.62, nose - cab - 0.15, 0, 0.95, (nose - 0.15 + cab) / 2));
  P.push(bx(W * 0.8, 0.08, nose - cab - 0.1, 0, 1.28, (nose - 0.1 + cab) / 2, 0.05));
  // flared front wings over the wheels
  for (const sx of [-1, 1]) {
    P.push(bx(0.34, 0.08, 1.5, sx * (hw - 0.12), 0.98, zf + 0.05, 0, 0));
    P.push(bx(0.3, 0.42, 0.08, sx * (hw - 0.12), 0.76, zf + 0.78, -0.5));
    P.push(bx(0.3, 0.3, 0.08, sx * (hw - 0.12), 0.8, zf - 0.7, 0.35));
    // running board / step between the axles
    C.push(bx(0.28, 0.05, zf - zr - 1.5, sx * (hw - 0.05), 0.45, (zf + zr) / 2 - 0.1));
  }
  // chrome grille, bumper, and the bonnet ornaments (horses + spikes)
  C.push(bx(W * 0.78, 0.6, 0.12, 0, 0.95, nose - 0.08));
  for (let k = -5; k <= 5; k++) D.push(bx(0.04, 0.5, 0.04, k * 0.13, 0.95, nose - 0.01));
  C.push(bx(W + 0.1, 0.18, 0.2, 0, 0.5, nose + 0.02));
  C.push(bx(0.08, 0.5, 0.08, -0.55, 0.75, nose + 0.12));
  C.push(bx(0.08, 0.5, 0.08, 0.55, 0.75, nose + 0.12));
  for (const sx of [-0.45, 0.45]) {
    C.push(bx(0.08, 0.28, 0.36, sx, 1.47, nose - 0.45, -0.3)); // horse body
    C.push(bx(0.07, 0.22, 0.1, sx, 1.62, nose - 0.27, 0.4)); // neck/head
  }
  for (let k = 0; k < 4; k++) C.push(cy(0.012, 0.012, 0.9, 5, -0.7 + k * 0.47, 1.7, nose - 0.35));
  // side mirrors
  for (const sx of [-1, 1]) {
    C.push(bx(0.04, 0.04, 0.4, sx * (hw + 0.12), 1.55, cab + 0.25));
    D.push(bx(0.06, 0.24, 0.16, sx * (hw + 0.3), 1.6, cab + 0.35));
  }
  // passenger body: lower sides, back, the cab front pillars
  const bodyL = cab - tail;
  const bz = (cab + tail) / 2;
  for (const sx of [-1, 1]) {
    P.push(bx(0.06, belt - floor + 0.3, bodyL, sx * (hw - 0.03), (belt + floor - 0.3) / 2, bz));
    ST.push(bx(0.02, 0.12, bodyL - 0.2, sx * (hw + 0.005), belt - 0.18, bz));
    ST2.push(bx(0.02, 0.06, bodyL - 0.2, sx * (hw + 0.005), belt - 0.34, bz));
    ST.push(bx(0.02, 0.1, bodyL, sx * (hw + 0.005), roofY - 0.2, bz));
    // window pillars along the open sides
    for (let z = cab - 0.05; z > tail + 0.15; z -= 0.62) C.push(bx(0.05, roofY - belt - 0.15, 0.05, sx * (hw - 0.03), (roofY + belt - 0.15) / 2, z));
    C.push(bx(0.05, roofY - belt, 0.05, sx * (hw - 0.03), (roofY + belt) / 2, tail + 0.05));
    // upper rail with fringe-coloured band
    P.push(bx(0.06, 0.24, bodyL, sx * (hw - 0.03), roofY - 0.2, bz));
  }
  // rear: chrome corners, a wide entrance with a step, tail panel
  for (const sx of [-1, 1]) P.push(bx(0.42, belt - floor + 0.3, 0.06, sx * (hw - 0.21), (belt + floor - 0.3) / 2, tail + 0.03));
  C.push(bx(W * 0.6, 0.06, 0.32, 0, 0.42, tail - 0.1));
  C.push(bx(W + 0.06, 0.12, 0.12, 0, 0.55, tail - 0.02));
  // roof with a visor over the windscreen
  P.push(bx(W + 0.12, 0.1, L - 1.45 + 0.35, 0, roofY, (cab + 0.35 + tail - 0.05) / 2));
  C.push(bx(W + 0.16, 0.04, 0.06, 0, roofY + 0.06, cab + 0.36));
  if (detail) for (let k = 0; k < 6; k++) C.push(bx(0.05, 0.05, L - 1.6, -0.75 + k * 0.3, roofY + 0.08, (cab + tail) / 2));
  // windscreen frame + roof board
  C.push(bx(W * 0.86, 0.06, 0.06, 0, belt + 0.02, cab));
  for (const sx of [-1, 1]) C.push(bx(0.07, roofY - belt, 0.07, sx * (hw - 0.06), (roofY + belt) / 2, cab, -0.12));
  // interior: dark floor/ceiling and long side benches
  D.push(bx(W - 0.14, 0.05, bodyL - 0.1, 0, floor, bz));
  D.push(bx(W - 0.14, 0.03, bodyL - 0.1, 0, roofY - 0.07, bz));
  for (const sx of [-1, 1]) {
    SE.push(bx(0.42, 0.12, bodyL - 1.0, sx * (hw - 0.3), floor + 0.42, bz - 0.35));
    SE.push(bx(0.08, 0.4, bodyL - 1.0, sx * (hw - 0.1), floor + 0.68, bz - 0.35));
  }
  SE.push(bx(W - 0.3, 0.12, 0.45, 0, floor + 0.42, cab - 0.45)); // driver's bench
  D.push(bx(W - 0.2, 0.45, 0.25, 0, belt - 0.1, cab - 0.05)); // dashboard
  // chassis + bumper-to-bumper underside
  D.push(bx(W * 0.7, 0.25, L - 0.6, 0, 0.42, 0));

  const add = (list, mat, cast = true) => {
    if (!list.length) return null;
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = cast; m.receiveShadow = true;
    body.add(m);
    return m;
  };
  const paintMesh = add(P, paint);
  add(C, S.chrome);
  add(D, S.dark, false);
  add(ST, stripeMat, false);
  add(ST2, stripe2, false);
  add(SE, S.seat, false);

  // windscreen
  const glassMat = new THREE.MeshStandardMaterial({ color: '#0b1016', transparent: true, opacity: 0.55, metalness: 0.2, roughness: 0.05 });
  const glassMesh = new THREE.Mesh(bx(W * 0.82, roofY - belt - 0.12, 0.03, 0, (roofY + belt) / 2, cab, -0.12), glassMat);
  body.add(glassMesh);

  // route board on the roof, front and both sides
  const board = new THREE.MeshStandardMaterial({ map: boardTex(opts.route || ROUTES[Math.floor(rand() * ROUTES.length)]), roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.08 });
  board.emissiveMap = board.map;
  const front = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.95, 0.26), board);
  front.position.set(0, roofY + 0.2, cab + 0.3);
  const fb = new THREE.Mesh(bx(W * 0.97, 0.3, 0.04, 0, roofY + 0.2, cab + 0.28), S.chrome);
  body.add(front, fb);
  if (detail) {
    for (const sx of [-1, 1]) {
      const sb = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.22), board);
      sb.position.set(sx * (hw + 0.02), roofY - 0.42, bz + 0.3);
      sb.rotation.y = sx * Math.PI / 2;
      body.add(sb);
    }
  }

  // lights
  const headMat = new THREE.MeshStandardMaterial({ color: '#fff3e0', emissive: '#fff3e0', emissiveIntensity: 0.4, roughness: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: '#7a0b0b', emissive: '#ff2020', emissiveIntensity: 0.4, roughness: 0.4 });
  const indMat = new THREE.MeshStandardMaterial({ color: '#7a4a00', emissive: '#ffa000', emissiveIntensity: 0, roughness: 0.4 });
  const revMat = new THREE.MeshStandardMaterial({ color: '#cccccc', emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.4 });
  const HG = [], TG = [], IG = [], RG = [];
  for (const sx of [-1, 1]) {
    HG.push(cy(0.13, 0.13, 0.06, 14, sx * 0.62, 1.0, nose - 0.02, 'z'));
    HG.push(cy(0.07, 0.07, 0.05, 10, sx * 0.4, 0.62, nose + 0.1, 'z'));
    IG.push(bx(0.14, 0.08, 0.04, sx * 0.62, 0.78, nose));
    TG.push(bx(0.12, 0.26, 0.04, sx * (hw - 0.2), 0.95, tail - 0.01));
    RG.push(bx(0.1, 0.08, 0.04, sx * (hw - 0.2), 0.75, tail - 0.01));
    IG.push(bx(0.1, 0.08, 0.04, sx * (hw - 0.2), 1.14, tail - 0.01));
  }
  for (let k = -2; k <= 2; k++) TG.push(cy(0.03, 0.03, 0.04, 6, k * 0.3, roofY - 0.06, tail - 0.02, 'z'));
  const lm = (g, m) => { const mesh = new THREE.Mesh(mergeGeometries(g), m); body.add(mesh); };
  lm(HG, headMat); lm(TG, tailMat); lm(IG, indMat); lm(RG, revMat);

  // wheels: chrome hubcaps
  const wheels = [];
  for (const [az, isFront] of [[zf, true], [zr, false]]) {
    for (const sx of [-1, 1]) {
      const w = buildWheel({ R, tw: 0.24 }, 'deep', '#e5e7eb', detail);
      w.position.set(sx * (hw - 0.17), R, az);
      if (sx < 0) w.scale.x = -1;
      w.userData.front = isFront;
      w.userData.baseY = R;
      root.add(w);
      wheels.push(w);
    }
  }

  const cgZ = zf - wb * 0.47;
  for (const c of [...root.children]) c.position.z -= cgZ;

  // contact shadow
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 6, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.3, L * 1.1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.85, color: '#000' }));
  blob.position.y = 0.03;
  blob.renderOrder = 1;
  root.add(blob);

  const dims = {
    L, W, H: roofY, wb, R,
    frontZ: zf - cgZ, rearZ: zr - cgZ, noseZ: nose - cgZ, tailZ: tail - cgZ,
    eyeY: 1.75, eyeZ: cab - 0.5 - cgZ, hoodY: 1.45, hoodZ: cab + 0.2 - cgZ,
    headZ: nose - cgZ, headY: 1.0, halfF: 0.62 / 0.66,
    doorF: cab - 0.2 - cgZ, doorR: cab - 1 - cgZ, beltY: belt,
  };
  return {
    root, body, wheels, dims, steeringWheel: null,
    mats: { paint, headMat, tailMat, indMat, revMat },
    paintMesh, glassMesh, style: null, headColor: new THREE.Color('#fff3e0'),
    applyStyle() {},
  };
}

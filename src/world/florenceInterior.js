import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Inside The Florence: the ground-floor lobby of the central back core (through
// the arch at the foot of the V) and a furnished unit on the 22nd floor, reached
// by the elevator. Both sit in the site's own frame (x along the street, z
// toward the street, y up). The tower's outer wall is single-sided, so from
// inside you look straight out through it: floor-to-ceiling glass for free.

const FL = 3.1;
export const LOBBY = { x0: -11.45, x1: 11.45, z0: -15.45, z1: -9.45, h: 4.4 };
export const UNIT = { x0: -11.45, x1: -0.55, z0: -15.45, z1: -9.45, h: 2.85, floor: 22 };
const ELEV = [5.9, -14.3];            // where you stand to call the elevator (lobby)
const DOOR = [-6.2, -14.3];           // the unit's front door (unit)

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

function tex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
}

export function buildInterior(site, y0, rect) {
  const r = rng(31);
  const lit = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
  // everything inside is glowing a little so the sun's shadow from the tower doesn't blacken it
  const glow = (map, color, k = 0.5) => new THREE.MeshStandardMaterial({ map, color: map ? '#c9c6bf' : color, emissive: map ? '#ffffff' : color, emissiveMap: map || null, emissiveIntensity: k, roughness: 0.55 });

  const marble = tex(512, 512, (x, w, h) => {
    const n = 4, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      x.fillStyle = (i + j) % 2 ? '#d9d3c6' : '#efeadd'; x.fillRect(i * s, j * s, s, s);
      x.strokeStyle = 'rgba(120,108,90,0.25)'; x.lineWidth = 1;
      for (let k = 0; k < 5; k++) { x.beginPath(); x.moveTo(i * s + r() * s, j * s); x.bezierCurveTo(i * s + r() * s, j * s + s * 0.3, i * s + r() * s, j * s + s * 0.6, i * s + r() * s, j * s + s); x.stroke(); }
    }
    x.strokeStyle = 'rgba(80,70,58,0.35)'; x.lineWidth = 2;
    for (let i = 0; i <= n; i++) { x.beginPath(); x.moveTo(i * s, 0); x.lineTo(i * s, h); x.stroke(); x.beginPath(); x.moveTo(0, i * s); x.lineTo(w, i * s); x.stroke(); }
  }, [6, 3]);
  const wood = tex(512, 256, (x, w, h) => {
    for (let i = 0; i < 8; i++) {
      const g = 150 + r() * 40; x.fillStyle = `rgb(${g + 40},${g - 8},${g - 62})`; x.fillRect(0, i * h / 8, w, h / 8);
      x.fillStyle = 'rgba(70,40,15,0.12)'; for (let k = 0; k < 12; k++) x.fillRect(r() * w, i * h / 8 + r() * 28, 20 + r() * 80, 1);
      x.fillStyle = 'rgba(40,22,8,0.45)'; x.fillRect(0, i * h / 8, w, 2);
      for (let k = 0; k < 3; k++) x.fillRect(r() * w, i * h / 8, 2, h / 8);
    }
  }, [3, 2]);
  const panel = tex(256, 256, (x, w, h) => {
    x.fillStyle = '#e8dfca'; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(110,84,52,0.55)'; x.fillRect(0, h * 0.62, w, h * 0.38);
    x.fillStyle = 'rgba(40,24,10,0.45)'; for (let i = 0; i < 4; i++) x.fillRect(i * 64, h * 0.62, 2, h * 0.38);
    x.fillStyle = 'rgba(255,250,235,0.7)'; x.fillRect(0, h * 0.6, w, 5);
  }, [8, 1]);
  const sign = tex(1024, 128, (x) => {
    x.fillStyle = '#f4efe2'; x.font = '600 70px "Segoe UI", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    if ('letterSpacing' in x) x.letterSpacing = '12px';
    x.fillText('THE FLORENCE', 520, 66);
  });
  const unitDoor = tex(128, 256, (x, w, h) => {
    x.fillStyle = '#6b4a2d'; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(30,16,6,0.35)'; x.fillRect(12, 14, w - 24, h * 0.4); x.fillRect(12, h * 0.52, w - 24, h * 0.4);
    x.fillStyle = '#d6b36a'; x.fillRect(w - 22, h * 0.5, 7, 22);
    x.fillStyle = '#e9d9a8'; x.font = 'bold 26px Arial'; x.textAlign = 'center'; x.fillText('2208', w / 2, 40);
  });
  const floorInd = tex(128, 64, (x, w, h) => {
    x.fillStyle = '#101214'; x.fillRect(0, 0, w, h); x.fillStyle = '#ff7a2e'; x.font = 'bold 44px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('L', w / 2, h / 2 + 2);
  });

  const MT = {
    marble: glow(marble, '#fff', 0.1), wood: glow(wood, '#fff', 0.22), panel: glow(panel, '#fff', 0.45),
    wall: lit('#efe7d4', { emissive: '#d8cfba', emissiveIntensity: 0.55 }),
    ceil: lit('#f7f3ea', { emissive: '#f0ead8', emissiveIntensity: 0.6 }),
    lamp: new THREE.MeshBasicMaterial({ color: '#fff4dc' }),
    steel: lit('#9aa0a6', { metalness: 0.7, roughness: 0.3, emissive: '#555a60', emissiveIntensity: 0.4 }),
    dark: lit('#1d2024', { emissive: '#0c0d0f', emissiveIntensity: 0.4 }),
    top: lit('#e5dfd1', { emissive: '#cfc7b3', emissiveIntensity: 0.4, roughness: 0.25 }),
    sofa: lit('#6f7c8a', { emissive: '#3a434c', emissiveIntensity: 0.4, roughness: 0.95 }),
    sofa2: lit('#c5a77a', { emissive: '#7b6644', emissiveIntensity: 0.4, roughness: 0.95 }),
    white: lit('#f6f3ea', { emissive: '#bcb8ac', emissiveIntensity: 0.4 }),
    pot: lit('#c7bfae', { emissive: '#756f62', emissiveIntensity: 0.3 }),
    leaf: lit('#3f8a45', { emissive: '#1d4a22', emissiveIntensity: 0.5, roughness: 1 }),
    brass: lit('#c8a35a', { metalness: 0.8, roughness: 0.3, emissive: '#6e5628', emissiveIntensity: 0.4 }),
    glassy: new THREE.MeshStandardMaterial({ color: '#a9cde0', transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.3, depthWrite: false }),
    sign: new THREE.MeshBasicMaterial({ map: sign, transparent: true, depthWrite: false }),
    door: glow(unitDoor, '#fff', 0.5),
    ind: new THREE.MeshBasicMaterial({ map: floorInd }),
    bed: lit('#f1ece0', { emissive: '#b9b4a6', emissiveIntensity: 0.45, roughness: 1 }),
    blue: lit('#355c86', { emissive: '#1c3248', emissiveIntensity: 0.45, roughness: 1 }),
    tv: new THREE.MeshBasicMaterial({ color: '#0b1118' }),
  };
  const parts = {};
  const put = (key, geo, x, y, z, ry = 0, rx = 0) => {
    const g = geo.clone();
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0)), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    (parts[key] ||= []).push(g.index ? g.toNonIndexed() : g);
  };
  // box with its base on y
  const box = (key, w, h, d, x, y, z, ry = 0) => put(key, new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, ry);
  // a one-sided plane in a room: plan face (u by v), normal pointing where `n` says
  const wallPlane = (key, w, h, x, y, z, ry, uv) => {
    const g = new THREE.PlaneGeometry(w, h);
    if (uv) { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * uv[0], a.getY(i) * uv[1]); }
    put(key, g, x, y + h / 2, z, ry);
  };
  const floorCeil = (floorKey, x0, x1, z0, z1, yF, yC, uvF) => {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const f = new THREE.PlaneGeometry(w, d); const a = f.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * uvF[0], a.getY(i) * uvF[1]);
    put(floorKey, f, cx, yF, cz, 0, -Math.PI / 2);
    put('ceil', new THREE.PlaneGeometry(w, d), cx, yC, cz, 0, Math.PI / 2);
  };
  // walls of a room: back (z0), left (x0), right (x1). The front (z1) stays open to the glass.
  const room = (R, yF, wallKey, uvK) => {
    const cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2, w = R.x1 - R.x0, d = R.z1 - R.z0;
    wallPlane(wallKey, w, R.h, cx, yF, R.z0, 0, [uvK * w / 3, 1]);
    wallPlane(wallKey, d, R.h, R.x0, yF, cz, Math.PI / 2, [uvK * d / 3, 1]);
    wallPlane(wallKey, d, R.h, R.x1, yF, cz, -Math.PI / 2, [uvK * d / 3, 1]);
  };
  const plant = (x, y, z, s = 1) => {
    put('pot', new THREE.CylinderGeometry(0.28 * s, 0.22 * s, 0.5 * s, 10), x, y + 0.25 * s, z);
    for (let i = 0; i < 5; i++) put('leaf', new THREE.IcosahedronGeometry(0.34 * s, 1), x + (r() - 0.5) * 0.35 * s, y + (0.75 + r() * 0.6) * s, z + (r() - 0.5) * 0.35 * s);
  };
  // a sofa facing +z (rotate with ry): seat, back, arms
  const sofa = (key, x, y, z, ry, w = 2.2) => {
    const g = new THREE.Group(); void g;
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    const add = (bw, bh, bd, lx, ly, lz) => { const [px, pz] = P(lx, lz); box(key, bw, bh, bd, px, y + ly, pz, ry); };
    add(w, 0.42, 0.9, 0, 0, 0); add(w, 0.5, 0.2, 0, 0.42, -0.4); add(0.2, 0.28, 0.9, -w / 2 + 0.1, 0.42, 0); add(0.2, 0.28, 0.9, w / 2 - 0.1, 0.42, 0);
  };

  // ============================================================ the lobby
  {
    const L = LOBBY, yF = 0.05, yC = L.h, cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2;
    floorCeil('marble', L.x0, L.x1, L.z0, L.z1, yF, yC, [6, 3]);
    room(L, yF, 'panel', 1);
    // ceiling light strips
    for (let i = -3; i <= 3; i++) put('lamp', new THREE.PlaneGeometry(0.5, 4.8), i * 3.2, yC - 0.02, cz, 0, Math.PI / 2);
    // the front: a dark frame at head height and mullions, with the doorway open in the middle
    box('dark', L.x1 - L.x0, 0.3, 0.12, cx, yC - 0.3, L.z1);
    for (let k = -3; k <= 3; k++) if (Math.abs(k) > 1) box('dark', 0.07, yC - 0.3, 0.1, k * 3.3, yF, L.z1);
    box('dark', 0.1, yC - 0.3, 0.12, -1.85, yF, L.z1); box('dark', 0.1, yC - 0.3, 0.12, 1.85, yF, L.z1);
    // reception: a curved-ish desk of three stone-topped wood boxes under THE FLORENCE
    const dz = -13.3;
    box('wood', 5.4, 1.05, 0.7, -6.4, yF, dz); box('top', 5.7, 0.07, 0.95, -6.4, yF + 1.05, dz);
    box('wood', 0.7, 1.05, 2.2, -9.15, yF, dz - 1.1); box('top', 0.95, 0.07, 2.5, -9.15, yF + 1.05, dz - 1.1);
    box('wood', 0.7, 1.05, 2.2, -3.65, yF, dz - 1.1); box('top', 0.95, 0.07, 2.5, -3.65, yF + 1.05, dz - 1.1);
    box('dark', 0.55, 0.38, 0.05, -6.8, yF + 1.12, dz + 0.1);              // a monitor
    wallPlane('sign', 7.2, 0.9, -6.4, 2.2, L.z0 + 0.02, 0);
    box('brass', 7.4, 0.04, 0.03, -6.4, 3.12, L.z0 + 0.03);
    // a wood slat feature wall behind the sign
    box('wood', 7.6, 3.1, 0.06, -6.4, yF, L.z0 + 0.04);
    wallPlane('sign', 7.2, 0.9, -6.4, 1.9, L.z0 + 0.075, 0);
    // elevator bank on the back wall: four steel doors with floor indicators
    for (let i = 0; i < 4; i++) {
      const ex = 2.2 + i * 2.3;
      box('steel', 1.5, 2.45, 0.08, ex, yF, L.z0 + 0.05); box('dark', 0.03, 2.45, 0.1, ex, yF, L.z0 + 0.06);
      box('brass', 1.74, 0.07, 0.12, ex, yF + 2.45, L.z0 + 0.06); box('brass', 0.07, 2.52, 0.12, ex - 0.82, yF, L.z0 + 0.06); box('brass', 0.07, 2.52, 0.12, ex + 0.82, yF, L.z0 + 0.06);
      wallPlane('ind', 0.5, 0.25, ex, 2.7, L.z0 + 0.04, 0);
    }
    box('brass', 0.12, 0.3, 0.05, 1.05, yF + 1.1, L.z0 + 0.05); box('brass', 0.12, 0.3, 0.05, 10.2, yF + 1.1, L.z0 + 0.05);
    // lounge: two sofas and a low table on a rug, an armchair, plants
    box('blue', 4.2, 0.02, 2.6, -6.4, yF, -10.9);
    sofa('sofa', -7.2, yF, -10.2, Math.PI, 2.4); sofa('sofa', -7.2, yF, -11.7, 0, 2.4);
    box('top', 1.2, 0.04, 0.7, -7.2, yF + 0.36, -10.95); box('white', 0.1, 0.36, 0.1, -7.7, yF, -10.95); box('white', 0.1, 0.36, 0.1, -6.7, yF, -10.95);
    sofa('sofa2', -4.4, yF, -10.95, -Math.PI / 2, 1.1);
    sofa('sofa2', 6.6, yF, -11.6, Math.PI, 1.8); box('top', 0.9, 0.04, 0.6, 6.6, yF + 0.36, -10.4); box('white', 0.1, 0.36, 0.1, 6.2, yF, -10.4); box('white', 0.1, 0.36, 0.1, 7.0, yF, -10.4);
    plant(-10.7, yF, -10.0, 1.4); plant(10.7, yF, -10.0, 1.4); plant(-10.7, yF, -14.8, 1.2); plant(-1.2, yF, -14.8, 1.2); plant(11.0, yF, -14.8, 1.2);
    // the security desk by the door and the mailboxes
    box('wood', 2.0, 1.0, 0.6, 3.4, yF, -10.0); box('top', 2.2, 0.06, 0.8, 3.4, yF + 1.0, -10.0);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) box('steel', 0.34, 0.26, 0.04, 8.2 + i * 0.4, yF + 0.9 + j * 0.3, L.z0 + 0.04) && 0;
    // pendant globe lights along the middle
    for (const px of [-8, -3.5, 3.5, 8.5]) { put('lamp', new THREE.SphereGeometry(0.22, 10, 8), px, yC - 0.9, -12.4); box('dark', 0.015, 0.9, 0.015, px, yC - 0.9, -12.4); }
  }

  // ============================================================ the unit, 22nd floor
  const yU = (UNIT.floor - 1) * FL + 0.05;
  {
    const U = UNIT, yF = yU, yC = yU + U.h, cz = (U.z0 + U.z1) / 2;
    floorCeil('wood', U.x0, U.x1, U.z0, U.z1, yF, yC, [4, 2.2]);
    room(U, yF, 'wall', 1);
    // closing wall on the +x side is room()'s right wall; add the room divider with a doorway
    const px = -4.8;
    wallPlane('wall', 2.0, U.h, px, yF, U.z0 + 1.0, Math.PI / 2, [1, 1]); wallPlane('wall', 2.0, U.h, px, yF, U.z0 + 1.0, -Math.PI / 2, [1, 1]);
    wallPlane('wall', 2.6, U.h, px, yF, U.z1 - 1.3, Math.PI / 2, [1, 1]); wallPlane('wall', 2.6, U.h, px, yF, U.z1 - 1.3, -Math.PI / 2, [1, 1]);
    wallPlane('wall', 1.4, 0.75, px, yF + 2.1, -12.6, Math.PI / 2, [1, 1]); wallPlane('wall', 1.4, 0.75, px, yF + 2.1, -12.6, -Math.PI / 2, [1, 1]);
    // the front door on the back wall, with a shoe cabinet and mirror
    wallPlane('door', 0.95, 2.1, DOOR[0], yF, U.z0 + 0.03, 0);
    box('brass', 1.15, 0.05, 0.05, DOOR[0], yF + 2.1, U.z0 + 0.04); box('brass', 0.05, 2.1, 0.05, DOOR[0] - 0.55, yF, U.z0 + 0.04); box('brass', 0.05, 2.1, 0.05, DOOR[0] + 0.55, yF, U.z0 + 0.04);
    box('wood', 1.4, 0.9, 0.35, -8.0, yF, U.z0 + 0.2);
    // ceiling lamps
    for (const [lx, lz] of [[-8.5, -12.5], [-6.5, -11.2], [-2.8, -12.4]]) put('lamp', new THREE.CylinderGeometry(0.28, 0.28, 0.05, 14), lx, yC - 0.03, lz);
    // kitchen run along the back wall (left), island, fridge
    box('white', 3.0, 0.9, 0.62, -9.5, yF, U.z0 + 0.34); box('top', 3.0, 0.05, 0.66, -9.5, yF + 0.9, U.z0 + 0.36);
    box('white', 3.0, 0.7, 0.35, -9.5, yF + 1.55, U.z0 + 0.2);
    box('steel', 0.8, 1.9, 0.7, -11.0, yF, U.z0 + 0.4); box('steel', 0.6, 0.02, 0.5, -9.9, yF + 0.95, U.z0 + 0.4);
    box('white', 0.1, 1.0, 0.0, 0, yF, 0) && 0;
    // dining table and four chairs near the glass
    box('wood', 1.6, 0.06, 0.9, -8.7, yF + 0.72, -10.9); for (const [tx, tz] of [[-9.4, -10.4], [-8.0, -10.4], [-9.4, -11.4], [-8.0, -11.4]]) { box('wood', 0.04, 0.72, 0.04, tx, yF, tz); }
    for (const [cx2, cz2, ry] of [[-9.3, -10.05, 0], [-8.1, -10.05, 0], [-9.3, -11.75, Math.PI], [-8.1, -11.75, Math.PI]]) { box('white', 0.42, 0.06, 0.42, cx2, yF + 0.45, cz2, ry); box('white', 0.42, 0.45, 0.05, cx2, yF + 0.45, cz2 + (ry ? 0.2 : -0.2), ry); box('wood', 0.05, 0.45, 0.05, cx2, yF, cz2); }
    // living: TV on the left wall, sofa facing it, rug and a floor lamp; the divider side is the bedroom
    box('blue', 1.9, 0.02, 2.4, -9.2, yF, -13.2 + 0) && 0;
    box('wood', 0.4, 0.45, 2.2, U.x0 + 0.22, yF, -13.4); box('tv', 0.05, 0.78, 1.5, U.x0 + 0.1, yF + 0.9, -13.4);
    sofa('sofa', -6.9, yF, -13.4, -Math.PI / 2, 2.5);
    box('top', 0.8, 0.04, 0.8, -8.6, yF + 0.38, -13.4);
    box('blue', 2.2, 0.02, 3.0, -8.4, yF, -13.4);
    plant(-10.7, yF, -14.9, 1.2);
    // bedroom: bed with a headboard on the back wall, side tables, wardrobe on the right wall
    box('bed', 1.7, 0.45, 2.1, -2.5, yF, -14.4); box('white', 1.8, 0.12, 2.2, -2.5, yF + 0.4, -14.4);
    box('blue', 1.75, 0.08, 1.2, -2.5, yF + 0.52, -13.9); box('white', 0.6, 0.12, 0.38, -3.0, yF + 0.55, -15.0); box('white', 0.6, 0.12, 0.38, -2.0, yF + 0.55, -15.0);
    box('wood', 2.3, 1.1, 0.1, -2.5, yF, U.z0 + 0.07);
    box('wood', 0.45, 0.5, 0.4, -3.65, yF, -15.1); box('wood', 0.45, 0.5, 0.4, -1.35, yF, -15.1);
    box('wood', 0.6, 2.3, 2.4, U.x1 - 0.32, yF, -12.0); box('dark', 0.03, 1.8, 0.03, U.x1 - 0.63, yF + 0.3, -12.0);
    plant(-4.3, yF, -9.9, 1.0);
    // sheer curtains hanging inside the glass, and a sliding-door frame
    box('dark', U.x1 - U.x0, 0.06, 0.06, (U.x0 + U.x1) / 2, yC - 0.06, U.z1 - 0.04);
    box('dark', 0.06, U.h, 0.06, U.x0 + 0.05, yF, U.z1 - 0.04); box('dark', 0.06, U.h, 0.06, U.x1 - 0.05, yF, U.z1 - 0.04);
    box('dark', 0.05, U.h - 0.1, 0.05, -4.8, yF, U.z1 - 0.04); box('dark', 0.05, U.h - 0.1, 0.05, -8.2, yF, U.z1 - 0.04);
    put('glassy', new THREE.PlaneGeometry(U.x1 - U.x0, U.h), (U.x0 + U.x1) / 2, yF + U.h / 2, U.z1 - 0.02);
  }

  // ---------------------------------------------------------------- merge by material and place
  const keys = { marble: 'marble', wood: 'wood', panel: 'panel', wall: 'wall', ceil: 'ceil', lamp: 'lamp', steel: 'steel', dark: 'dark', top: 'top', sofa: 'sofa', sofa2: 'sofa2', white: 'white', pot: 'pot', leaf: 'leaf', brass: 'brass', glassy: 'glassy', sign: 'sign', door: 'door', ind: 'ind', bed: 'bed', blue: 'blue', tv: 'tv' };
  const group = new THREE.Group(); group.name = 'florence-inside';
  for (const [k, list] of Object.entries(parts)) {
    const m = new THREE.Mesh(mergeGeometries(list, false), MT[keys[k]]);
    m.castShadow = false; m.receiveShadow = false;
    if (k === 'glassy' || k === 'sign') m.renderOrder = 3;
    group.add(m);
  }
  site.add(group);

  // ---------------------------------------------------------------- collision
  // the core's outer shell, ground floor only (h = just over the lobby), with a doorway
  const H0 = LOBBY.h + 0.2;
  rect(0, -15.75, 24, 0.7, 0, H0);                                    // back wall
  rect(-11.85, -12.5, 0.6, 7, 0, H0); rect(11.85, -12.5, 0.6, 7, 0, H0); // sides
  rect(-6.95, -9.15, 10.2, 0.5, 0, H0); rect(6.95, -9.15, 10.2, 0.5, 0, H0); // front, with the doorway between
  // furniture
  rect(-6.4, -13.3, 5.7, 0.95, 0, 1.1); rect(-9.15, -14.4, 0.95, 2.5, 0, 1.1); rect(-3.65, -14.4, 0.95, 2.5, 0, 1.1);
  rect(-7.2, -10.95, 2.4, 2.4, 0, 0.9); rect(3.4, -10.0, 2.2, 0.8, 0, 1.1); rect(6.6, -11.6, 1.8, 0.9, 0, 0.9);
  // the unit's walls, up on the 22nd floor (only felt by someone standing up there)
  const upW = (lx, lz, w, d) => rect(lx, lz, w, d, 0, UNIT.floor * FL + 0.5, (UNIT.floor - 1) * FL - 1);
  upW(0, -15.75, 24, 0.7); upW(-11.85, -12.5, 0.6, 7); upW(-0.3, -12.5, 0.5, 7);
  upW(0, -9.2, 24, 0.5);                                              // the glass line, you can't walk out
  upW(-4.8, -14.45, 0.2, 2.0); upW(-4.8, -10.65, 0.2, 2.6);          // the bedroom door is the gap between
  upW(-8.0, -15.1, 1.4, 0.4); upW(-9.5, -15.1, 3.0, 0.65); upW(-11.0, -15.0, 0.8, 0.7);
  upW(-9.4, -10.9, 1.9, 1.2);                                          // dining table
  upW(-11.2, -13.4, 0.5, 2.2); upW(-6.9, -13.4, 0.95, 2.5);           // TV unit and sofa
  upW(-2.5, -14.4, 1.8, 2.1);                                          // the bed
  upW(-0.9, -12.0, 0.6, 2.4);                                          // wardrobe
  return { group, elevator: ELEV, door: DOOR, yU };
}

// the floors and the INTERACT points, in the world
export class FlorenceInside {
  constructor(game) { this.game = game; game.world.florence = this; }
  static set(layout) { FlorenceInside.L = layout; }
  _local(x, z) {
    const L = FlorenceInside.L; if (!L) return null;
    const dx = x - L.x, dz = z - L.z;
    return [dx * L.cy - dz * L.sy, dx * L.sy + dz * L.cy];
  }
  _world(lx, lz) { const L = FlorenceInside.L; return [L.x + lx * L.cy + lz * L.sy, L.z - lx * L.sy + lz * L.cy]; }
  // the walkable floors here: the lobby, and the unit on the 22nd floor
  floorAt(x, z, refY) {
    const L = FlorenceInside.L; if (!L) return -Infinity;
    const [u, v] = this._local(x, z);
    if (Math.abs(u) > 13 || v < -17 || v > -8) return -Infinity;
    let best = -Infinity;
    const A = LOBBY, B = UNIT;
    if (u > A.x0 - 0.3 && u < A.x1 + 0.3 && v > A.z0 - 0.3 && v < A.z1 + 0.5) { const y = L.y0 + 0.05; if (y <= refY + 1.6 && y > best) best = y; }
    if (u > B.x0 - 0.3 && u < B.x1 + 0.3 && v > B.z0 - 0.3 && v < B.z1 + 0.1) { const y = L.y0 + L.yU; if (y <= refY + 0.65 && y > best) best = y; }
    return best;
  }
  target(f) {
    const L = FlorenceInside.L; if (!L || !f.active) return null;
    const [u, v] = this._local(f.x, f.z);
    if (Math.abs(u) > 13 || v < -17 || v > -8) return null;
    const up = f.y - L.y0 > 40;
    if (!up) {
      if (f.y - L.y0 > 1.5) return null;
      if (Math.hypot(u - ELEV[0], v - ELEV[1]) < 3.3 && u > 0.5) return { kind: 'school', pri: 'high', label: 'Take the elevator up to Unit 2208 (22F)', btn: 'ELEVATOR', act: () => this._ride(true) };
    } else if (Math.hypot(u - DOOR[0], v - DOOR[1]) < 1.9) return { kind: 'school', pri: 'high', label: 'Leave the unit · elevator to the lobby', btn: 'ELEVATOR', act: () => this._ride(false) };
    return null;
  }
  _ride(toUnit) {
    const g = this.game, f = g.onFoot, L = FlorenceInside.L;
    const [lx, lz] = toUnit ? [DOOR[0] + 0.0, DOOR[1] + 1.4] : [ELEV[0], ELEV[1] + 1.5];
    const [x, z] = this._world(lx, lz), [x2, z2] = this._world(lx, lz + (toUnit ? 1 : 1));
    f.x = x; f.z = z; f._px = x; f._pz = z; f.vx = f.vz = 0; f.vy = 0;
    f.heading = Math.atan2(x2 - x, z2 - z);
    f.y = L.y0 + (toUnit ? L.yU : 0.05);
    g.audio?.doorSound?.(true);
    g.hud.hint(toUnit ? 'Ding · 22nd floor · Unit 2208. The whole city is out the window.' : 'Ding · ground floor', 2.6);
    g.cam.snap = true;
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeTireTexture } from '../render/textures.js';

// Procedural car builder. Bodies are lofted from cross-sections whose
// silhouette is driven by a handful of design parameters; wheel arches are
// carved by raising the section floor around each axle so the wheels sit in
// real openings. Parts are merged per material for few draw calls.

const smooth = (pts) => (t) => {
  // monotone-ish cubic interpolation through [t, v] keypoints
  if (t <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [t0, v0] = pts[i], [t1, v1] = pts[i + 1];
    if (t <= t1) {
      const u = (t - t0) / (t1 - t0);
      const s = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * s;
    }
  }
  return pts[pts.length - 1][1];
};

let _tireTex = null;
const sharedMats = {};
function getShared() {
  if (sharedMats.glass) return sharedMats;
  _tireTex = makeTireTexture();
  sharedMats.glass = new THREE.MeshPhysicalMaterial({ color: '#0b1016', metalness: 0.2, roughness: 0.08, transparent: true, opacity: 0.86, envMapIntensity: 1.2 });
  sharedMats.trim = new THREE.MeshStandardMaterial({ color: '#0c0d0f', roughness: 0.55, metalness: 0.2 });
  sharedMats.carbon = new THREE.MeshStandardMaterial({ color: '#16181b', roughness: 0.3, metalness: 0.4 });
  sharedMats.chrome = new THREE.MeshStandardMaterial({ color: '#e8e8e8', roughness: 0.12, metalness: 1 });
  sharedMats.interior = new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.85 });
  sharedMats.liner = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 1, side: THREE.DoubleSide });
  sharedMats.tire = new THREE.MeshStandardMaterial({ color: '#1c1c1c', roughness: 0.92, map: _tireTex });
  sharedMats.disc = new THREE.MeshStandardMaterial({ color: '#6d6f73', roughness: 0.4, metalness: 0.9 });
  sharedMats.plate = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.5 });
  sharedMats.lens = new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 0, roughness: 0.04, transparent: true, opacity: 0.18, envMapIntensity: 1.4, depthWrite: false });
  sharedMats.grille = new THREE.MeshStandardMaterial({ map: makeGrilleTexture(), color: '#ffffff', roughness: 0.5, metalness: 0.35 });
  sharedMats.handle = new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.3, metalness: 0.7 });
  sharedMats.taxiSign = new THREE.MeshStandardMaterial({ color: '#fff7c2', emissive: '#ffd34d', emissiveIntensity: 0.6 });
  return sharedMats;
}

export function makePaintMaterial(color, finish) {
  const p = { color, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.2 };
  if (finish === 'gloss') Object.assign(p, { metalness: 0.05, roughness: 0.25 });
  if (finish === 'metallic') Object.assign(p, { metalness: 0.65, roughness: 0.3 });
  if (finish === 'pearl') Object.assign(p, { metalness: 0.4, roughness: 0.22, iridescence: 0.6, iridescenceIOR: 1.6, sheen: 0.4, sheenColor: '#ffffff' });
  if (finish === 'matte') Object.assign(p, { metalness: 0.2, roughness: 0.62, clearcoat: 0, envMapIntensity: 0.6 });
  if (finish === 'satin') Object.assign(p, { metalness: 0.35, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35, envMapIntensity: 0.9 });
  if (finish === 'candy') Object.assign(p, { metalness: 0.75, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, sheen: 0.8, sheenColor: color, envMapIntensity: 1.5 });
  if (finish === 'chrome') Object.assign(p, { metalness: 1, roughness: 0.06, clearcoat: 1 });
  const m = new THREE.MeshPhysicalMaterial(p);
  // real paint never reflects all the light: cap the base colour's albedo so
  // white cars don't blow out in the sun
  const mx = Math.max(m.color.r, m.color.g, m.color.b);
  if (mx > 0.72) m.color.multiplyScalar(0.72 / mx);
  return m;
}

function bodyFunctions(s) {
  const [c0, c1, c2, c3] = s.cab;
  const top = smooth([[0, s.noseY - 0.06], [0.035, s.noseY], [c0, s.hoodY], [(c0 + c3) / 2, s.beltY], [c3, s.deckY], [0.965, s.tailY], [1, s.tailY - 0.1]]);
  const half = s.W / 2;
  const wf = smooth([[0, 0.8], [0.06, 0.94], [0.16, 0.995], [0.5, 0.965], [0.78, 1.0], [0.95, 0.97], [1, 0.86]]);
  const bot = smooth([[0, s.sill + 0.1], [0.06, s.sill], [0.94, s.sill], [1, s.sill + 0.12]]);
  const zf = s.L / 2 - s.fo, zr = zf - s.wb;
  const Ra = s.R + 0.07;
  const zAt = (t) => s.L / 2 - t * s.L;
  const arch = (z) => {
    let y = -1;
    for (const az of [zf, zr]) {
      const d = Math.abs(z - az);
      if (d < Ra) y = Math.max(y, s.R + Math.sqrt(Ra * Ra - d * d));
    }
    return y;
  };
  const dipAt = (t) => (t < c0 ? s.dip * Math.min(1, t / 0.15) : t > c3 ? s.dip * 0.6 * Math.min(1, (1 - t) / 0.12) : 0);
  // fender flares: the body swells over each wheel (more at the rear), so the
  // car reads as sitting on its wheels with a narrower waist between them
  const sporty = Math.max(0, Math.min(1, (4.4 - s.n) / 1.6));
  const flareF = 0.018 + 0.02 * sporty, flareR = 0.03 + 0.035 * sporty;
  const flare = (z) => {
    let f = 0;
    for (const [az, amp] of [[zf, flareF], [zr, flareR]]) {
      const d = Math.abs(z - az) / (Ra * 1.9);
      if (d < 1) f = Math.max(f, amp * (0.5 + 0.5 * Math.cos(d * Math.PI)));
    }
    return f;
  };
  const outer = (t) => half * wf(t) + flare(zAt(t));
  const rTop = Math.max(0.05, Math.min(0.15, 0.36 / s.n));
  const tumble = 0.06 + 0.02 * sporty;
  const shoulder = (t) => outer(t) - tumble - flare(zAt(t)) * 0.6;
  const cabHalf = (t) => shoulder(t) - rTop * 0.75;
  // plan-view corner rounding at the nose and tail (radius in metres)
  const Rn = 0.42 + 0.12 * sporty, Rt = 0.34;
  const planK = (t) => {
    const e = Math.min(1, Math.min((t * s.L) / Rn, ((1 - t) * s.L) / Rt));
    return 0.66 + 0.34 * Math.sqrt(Math.max(0, 1 - (1 - e) * (1 - e)));
  };
  const planHalf = (t) => outer(t) * planK(t);
  const dipC = (t) => Math.min(0.045, dipAt(t));
  return { top, wf, bot, zf, zr, Ra, zAt, arch, half, dipAt: dipC, flare, outer, shoulder, cabHalf, rTop, tumble, planHalf };
}

// Where the shut lines go (body-local z/x/y): doors, hood, boot lid, bumpers, fuel flap.
function bodyPanels(s, F) {
  const [c0, , , c3] = s.cab;
  const cabLen = (c3 - c0) * s.L;
  const zDF = F.zAt(c0 + 0.01);
  const four = cabLen > 2.35 && !s.hatch;
  const zMid = four ? F.zAt(c0 + (c3 - c0) * 0.47) : -99;
  const zDR = four ? F.zAt(c0 + (c3 - c0) * 0.84) : F.zAt(c0 + (c3 - c0) * 0.5);
  const handles = four ? [zMid + 0.2, zDR + 0.2] : [zDR + 0.2];
  return {
    handles,
    door: new THREE.Vector4(zDF, zMid, zDR, s.sill + 0.1),
    ht: new THREE.Vector4(F.zAt(c0 - 0.015), F.half * 0.7, F.zAt(Math.min(0.97, c3 + 0.02)), F.half * 0.66),
    bmp: new THREE.Vector4(F.zAt(0.075), F.zAt(0.935), F.zAt(Math.min(0.93, c3 + 0.03)), F.top(Math.min(0.93, c3 + 0.03)) - 0.13),
  };
}

function makeGrilleTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#050506'; ctx.fillRect(0, 0, 128, 64);
  ctx.strokeStyle = '#3a3c40'; ctx.lineWidth = 2.2;
  const r = 8, h = r * Math.sqrt(3);
  for (let row = -1; row < 6; row++) for (let col = -1; col < 10; col++) {
    const cx = col * r * 1.5, cy = row * h + (col % 2 ? h / 2 : 0);
    ctx.beginPath();
    for (let k = 0; k <= 6; k++) { const a = k * Math.PI / 3; ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4.5, 1.2);
  t.anisotropy = 4;
  return t;
}

// Half cross-section of the body (bottom centre -> top centre, x >= 0) as H+1
// points: flat floor, small radius into the flank, flank bulging out to the
// widest point and tucking in toward the shoulder, a shoulder radius, then a
// hood/deck top whose fender peaks sit above a slight centre valley.
const H_SEG = [3, 4, 7, 5, 7];
const H = H_SEG.reduce((a, b) => a + b, 0);
function bodyHalfSection(xMax, yB, yT, rTop, tumble, dip, out) {
  const h = Math.max(0.06, yT - yB);
  const rb = Math.min(0.09, h * 0.28), rt = Math.min(rTop, h * 0.42);
  const xb = xMax - 0.045, xt = xMax - tumble;
  const ym = yB + rb + (h - rb - rt) * 0.38;
  out.length = 0;
  const push = (x, y) => out.push([x, y]);
  // floor
  for (let i = 0; i < H_SEG[0]; i++) push((xb - rb) * (i / H_SEG[0]), yB);
  // bottom radius
  for (let i = 0; i < H_SEG[1]; i++) { const a = -Math.PI / 2 + (i / H_SEG[1]) * Math.PI / 2; push(xb - rb + Math.cos(a) * rb, yB + rb + Math.sin(a) * rb); }
  // flank: quadratic bezier whose apex reaches xMax
  const p0 = [xb, yB + rb], p2 = [xt, yT - rt];
  const c = [2 * xMax - (p0[0] + p2[0]) / 2, 2 * ym - (p0[1] + p2[1]) / 2];
  for (let i = 0; i < H_SEG[2]; i++) { const u = i / H_SEG[2], v = 1 - u; push(v * v * p0[0] + 2 * v * u * c[0] + u * u * p2[0], v * v * p0[1] + 2 * v * u * c[1] + u * u * p2[1]); }
  // shoulder radius
  for (let i = 0; i < H_SEG[3]; i++) { const a = (i / H_SEG[3]) * Math.PI / 2; push(xt - rt + Math.cos(a) * rt, yT - rt + Math.sin(a) * rt); }
  // top surface: fender peak at the edge, valley toward the centre
  const xe = xt - rt;
  for (let i = 0; i <= H_SEG[4]; i++) {
    const x = xe * (1 - i / H_SEG[4]);
    const q = 1 - (x / Math.max(xe, 1e-3)) ** 2;
    push(x, yT - dip * q * q);
  }
  return out;
}

function bodySectionAt(F, t, out) {
  const topY = F.top(t);
  let botY = F.bot(t);
  const ar = F.arch(F.zAt(t));
  if (ar > botY) botY = Math.min(ar, topY - 0.08);
  return bodyHalfSection(F.planHalf(t), botY, topY, F.rTop, F.tumble, F.dipAt(t), out);
}

// A patch lying on the body surface (both sides), lifted by `off` along the
// section normal: t0..t1 along the car, k0..k1 = fractional index along the
// half section (0 bottom centre .. H top centre). Lamps built this way wrap
// over the curved corners instead of poking out as boxes.
function surfacePatch(F, t0, t1, k0, k1, off, nt = 6, nk = 8) {
  const out = [], half = [];
  for (const sx of [-1, 1]) {
    const pos = [], idx = [];
    for (let i = 0; i <= nt; i++) {
      const t = t0 + (t1 - t0) * (i / nt);
      bodySectionAt(F, t, half);
      const z = F.zAt(t);
      for (let j = 0; j <= nk; j++) {
        const kf = Math.min(H - 0.001, k0 + (k1 - k0) * (j / nk));
        const k = Math.floor(kf), u = kf - k;
        const a = half[k], b = half[k + 1];
        // the half section runs counter-clockwise, so (dy, -dx) points outward
        let nx = b[1] - a[1], ny = -(b[0] - a[0]);
        const l = Math.hypot(nx, ny) || 1;
        const x = a[0] + (b[0] - a[0]) * u + (nx / l) * off, y = a[1] + (b[1] - a[1]) * u + (ny / l) * off;
        pos.push(sx * x, y, z);
      }
    }
    for (let i = 0; i < nt; i++) for (let j = 0; j < nk; j++) {
      const a = i * (nk + 1) + j, b = a + 1, c = a + nk + 1, d = c + 1;
      if (sx > 0) idx.push(a, d, b, a, c, d); else idx.push(a, b, d, a, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    out.push(g);
  }
  return out;
}

function loftBody(s, F) {
  const SL = 80, SR = H * 2;
  const pos = [];
  const idx = [];
  const half = [];
  for (let i = 0; i <= SL; i++) {
    // denser near the nose and tail, where the profile turns fastest
    const tl = i / SL;
    const t = tl - Math.sin(tl * Math.PI * 2) * 0.045;
    const z = F.zAt(t);
    bodySectionAt(F, t, half);
    // ring: bottom centre -> right side -> top centre -> left side
    for (let k = 0; k < H; k++) pos.push(half[k][0], half[k][1], z);
    for (let k = H; k > 0; k--) pos.push(-half[k][0], half[k][1], z);
  }
  for (let i = 0; i < SL; i++) for (let k = 0; k < SR; k++) {
    const a = i * SR + k, b = i * SR + ((k + 1) % SR), c = a + SR, d = b + SR;
    idx.push(a, d, b, a, c, d);
  }
  // end caps
  for (const [ring, flip] of [[0, false], [SL, true]]) {
    let cx = 0, cy = 0;
    for (let k = 0; k < SR; k++) { cy += pos[(ring * SR + k) * 3 + 1]; }
    cy /= SR;
    const ci = pos.length / 3;
    pos.push(cx, cy, pos[ring * SR * 3 + 2]);
    for (let k = 0; k < SR; k++) {
      const a = ring * SR + k, b = ring * SR + ((k + 1) % SR);
      if (flip) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Greenhouse sections. Patch over [t0,t1] x [th0,th1] (theta 0..PI across top).
function cabinPatch(s, F, t0, t1, th0, th1, grow, segT = 18, segA = 16) {
  const [c0, c1, c2, c3] = s.cab;
  const roof = (t) => {
    if (t < c1) { const u = (t - c0) / (c1 - c0); return F.top(c0) + (s.roofY - F.top(c0)) * Math.sin(u * Math.PI / 2) ** 0.8; }
    if (t > c2) { const u = (t - c2) / (c3 - c2); return s.roofY + (F.top(c3) - s.roofY) * (s.hatch ? u ** 3 : u ** 1.3); }
    const u = (t - c1) / (c2 - c1);
    return s.roofY + Math.sin(u * Math.PI) * 0.025;
  };
  const pos = [], idx = [];
  for (let i = 0; i <= segT; i++) {
    const t = t0 + (t1 - t0) * (i / segT);
    const z = F.zAt(t);
    const base = F.top(t) - 0.03;
    const rt = Math.max(base + 0.02, roof(t));
    const hb = F.cabHalf(t);
    // pinch the ends so the greenhouse closes onto the body
    const endT = Math.min((t - c0) / 0.03, (c3 - t) / 0.03, 1);
    const halfB = hb * (0.75 + 0.25 * Math.max(0, endT));
    const halfT = halfB * s.roofW / 0.93;
    const h = rt - base;
    // section: flat side glass leaning in, roof-rail radius, gently crowned roof
    const rr = Math.min(0.09, h * 0.35, halfT * 0.4);
    const sideLen = Math.hypot(halfB - halfT, h - rr), arcLen = rr * Math.PI / 2, roofLen = halfT - rr;
    const total = sideLen + arcLen + roofLen;
    const sec = (f) => {
      let d = f * total;
      if (d <= sideLen) { const u = d / sideLen; return [halfB + (halfT - halfB) * u, base + (h - rr) * u]; }
      d -= sideLen;
      if (d <= arcLen) { const a = d / rr; return [halfT - rr + Math.cos(a) * rr, rt - rr + Math.sin(a) * rr]; }
      d -= arcLen;
      const x = halfT - rr - d;
      const q = 1 - (x / Math.max(halfT - rr, 1e-3)) ** 2;
      return [x, rt + 0.018 * q];
    };
    for (let k = 0; k <= segA; k++) {
      const th = th0 + (th1 - th0) * (k / segA);
      // theta 0 = right base, PI/2 = roof centre, PI = left base
      const right = th <= Math.PI / 2;
      const q = right ? th / (Math.PI / 2) : (Math.PI - th) / (Math.PI / 2);
      const [px, py] = sec(Math.pow(Math.max(0, Math.min(1, q)), 0.6));
      pos.push((right ? px : -px) * (1 + grow), py + grow * 0.5, z);
    }
  }
  const W = segA + 1;
  for (let i = 0; i < segT; i++) for (let k = 0; k < segA; k++) {
    const a = i * W + k, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, c, d, a, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function box(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return g;
}
// box offset in its own rotated frame (for parts nested inside a tilted housing)
function obox(w, h, d, ox, oy, oz, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(ox, oy, oz);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return g;
}
function cyl(r0, r1, h, seg, x, y, z, axis = 'z') {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}
const strip = (g) => { g.deleteAttribute('uv'); return g; };
function merge(list) {
  const clean = list.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal') ng.deleteAttribute(k);
    if (!ng.attributes.normal) ng.computeVertexNormals();
    return ng;
  });
  return mergeGeometries(clean, false);
}

export function buildWheelSmooth(s, style, rimColor, detail = 1) {
  const M = getShared();
  const R = s.R, tw = s.tw;
  const steer = new THREE.Group();
  const spin = new THREE.Group();
  steer.add(spin);
  // tyre: lathe profile (rounded shoulders)
  const pr = [];
  const segs = detail ? 10 : 5;
  const rIn = R * 0.68;
  pr.push(new THREE.Vector2(rIn, -tw / 2));
  for (let i = 0; i <= segs; i++) {
    const a = -Math.PI / 2 + (i / segs) * Math.PI;
    pr.push(new THREE.Vector2(R - 0.04 + Math.cos(a) * 0.04, Math.sin(a) * (tw / 2)));
  }
  pr.push(new THREE.Vector2(rIn, tw / 2));
  const tire = new THREE.LatheGeometry(pr, detail ? 28 : 14);
  tire.rotateZ(Math.PI / 2);
  // tread uv mapping already from lathe: repeat
  const tireMesh = new THREE.Mesh(tire, M.tire);
  tireMesh.castShadow = true;
  spin.add(tireMesh);
  // rim
  const rimMat = new THREE.MeshStandardMaterial({ color: rimColor, metalness: 0.85, roughness: 0.25 });
  const rimParts = [];
  const rr = rIn + 0.005;
  const face = tw / 2 - 0.035;
  const barrelG = new THREE.CylinderGeometry(rr, rr, tw * 0.9, detail ? 24 : 12, 1, true);
  barrelG.rotateZ(Math.PI / 2);
  rimParts.push(strip(barrelG));
  const barrel = new THREE.RingGeometry(rr * 0.92, rr, detail ? 24 : 12);
  barrel.rotateY(Math.PI / 2); barrel.translate(face + 0.01, 0, 0);
  rimParts.push(barrel);
  rimParts.push(strip(cyl(0.07, 0.08, 0.06, 10, face, 0, 0, 'x')));
  const spoke = (n, w, depth, twist = 0, pair = 0) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      for (const o of pair ? [-pair, pair] : [0]) {
        const g = new THREE.BoxGeometry(depth, rr * 0.92, w);
        g.translate(0, rr * 0.46, 0);
        g.applyMatrix4(new THREE.Matrix4().makeRotationX(a + o));
        if (twist) g.applyMatrix4(new THREE.Matrix4().makeRotationY(twist));
        g.translate(face - depth / 2, 0, 0);
        rimParts.push(strip(g));
      }
    }
  };
  if (style === 'blade') spoke(7, 0.05, 0.05, 0.5);
  else if (style === 'multi') { spoke(20, 0.014, 0.04); spoke(10, 0.03, 0.05); }
  else if (style === '5spoke') spoke(5, 0.065, 0.05);
  else if (style === 'split') spoke(5, 0.035, 0.05, 0, 0.11);
  else if (style === 'mesh') { spoke(10, 0.022, 0.04); spoke(10, 0.018, 0.03, 0.25); }
  else if (style === 'turbine') spoke(14, 0.03, 0.045, 0.35);
  else { spoke(6, 0.05, 0.06); const dish = new THREE.RingGeometry(rr * 0.55, rr * 0.92, 24); dish.rotateY(Math.PI / 2); dish.translate(face - 0.06, 0, 0); rimParts.push(dish); }
  const rim = new THREE.Mesh(merge(rimParts), rimMat);
  rim.castShadow = true;
  spin.add(rim);
  // brake disc spins; caliper does not
  const disc = new THREE.Mesh(cyl(rr * 0.8, rr * 0.8, 0.03, 20, face - 0.11, 0, 0, 'x'), M.disc);
  spin.add(disc);
  const caliperMat = new THREE.MeshStandardMaterial({ color: '#c81d25', roughness: 0.4, metalness: 0.3 });
  const cal = new THREE.Mesh(box(0.06, rr * 0.5, rr * 0.35, face - 0.1, rr * 0.55, 0), caliperMat);
  steer.add(cal);
  steer.userData = { spin, rimMat, caliperMat, side: 1 };
  return steer;
}

// Build a complete car. Returns { root, parts } where parts carries the
// animated nodes and swappable materials.
export function buildCar(shape, opts = {}) {
  return buildBlockyCar(shape, opts);
}

function buildCarSmooth(shape, opts = {}) {
  const s = shape;
  const M = getShared();
  const detail = opts.detail ?? 1;
  const F = bodyFunctions(s);
  const paint = makePaintMaterial(opts.paint || '#cc2222', opts.finish || 'metallic');
  const root = new THREE.Group();
  const body = new THREE.Group(); // pitches/rolls with suspension
  root.add(body);

  const paintG = [loftBody(s, F)];
  const glassG = [];
  const trimG = [];
  const chromeG = [];
  const [c0, c1, c2, c3] = s.cab;

  // greenhouse: glass shell + painted roof & pillars
  glassG.push(cabinPatch(s, F, c0, c3, 0.02, Math.PI - 0.02, 0, detail ? 20 : 10, detail ? 16 : 8));
  paintG.push(cabinPatch(s, F, c1 - 0.015, c2 + 0.015, 0.42, Math.PI - 0.42, 0.012, 10, 10));
  for (const [a0, a1] of [[0.02, 0.2], [Math.PI - 0.2, Math.PI - 0.02]]) {
    paintG.push(cabinPatch(s, F, c0, c1 + 0.01, a0, a1, 0.01, 10, 3)); // A-pillars
    if (!s.hatch) paintG.push(cabinPatch(s, F, c2 - 0.01, c3, a0 * 0.5, a1 + 0.35, 0.01, 10, 5)); // C-pillars
    const bmid = (c1 + c2) / 2;
    paintG.push(cabinPatch(s, F, bmid - 0.012, bmid + 0.012, a0 * 0.5, a1 + 0.25, 0.012, 2, 6)); // B-pillar
  }
  if (s.hatch) {
    for (const [a0, a1] of [[0.02, 0.45], [Math.PI - 0.45, Math.PI - 0.02]]) paintG.push(cabinPatch(s, F, c2 - 0.02, c3, a0, a1, 0.01, 8, 5));
  }

  // painted arch lips following the flared fenders
  for (const az of [F.zf, F.zr]) {
    const tA = (s.L / 2 - az) / s.L;
    if (F.top(tA) - (s.R + F.Ra) < 0.07) continue;
    for (const sx of [-1, 1]) {
      const lip = new THREE.TorusGeometry(F.Ra + 0.004, 0.024, 6, 22, Math.PI);
      lip.scale(1, 1, 0.9);
      lip.rotateY(Math.PI / 2);
      lip.translate(sx * (F.outer(tA) - 0.03), s.R, az);
      paintG.push(lip);
    }
  }
  // wheel well liners
  for (const az of [F.zf, F.zr]) {
    const lin = new THREE.CylinderGeometry(F.Ra - 0.01, F.Ra - 0.01, s.W * 0.92, 18, 1, true, 0, Math.PI);
    lin.rotateZ(Math.PI / 2);
    lin.translate(0, s.R, az);
    trimG.push(lin);
  }

  const tFront = 0.02, tRear = 0.985;
  const zF = F.zAt(tFront), zR = F.zAt(tRear);
  const halfF = F.planHalf(0.05);
  const halfR = F.planHalf(0.97);
  const topF = F.top(0.04), topR = F.top(0.97);
  // grille & lower intake
  trimG.push(box(s.W * 0.52, 0.18, 0.1, 0, s.sill + 0.14, zF - 0.04));
  const grilleG = [box(s.W * 0.48, 0.14, 0.02, 0, s.sill + 0.14, zF + 0.012)];
  if (s.lights === 'round') {
    chromeG.push(box(s.W * 0.56, 0.035, 0.1, 0, s.sill + 0.24, zF));
    trimG.push(box(s.W * 0.56, 0.18, 0.1, 0, topF - 0.17, zF + 0.0));
  }
  // diffuser
  trimG.push(box(s.W * 0.74, 0.14, 0.4, 0, s.sill + 0.06, zR + 0.12));
  for (let k = -2; k <= 2; k++) trimG.push(box(0.02, 0.16, 0.38, k * s.W * 0.13, s.sill + 0.04, zR + 0.14));
  // side skirts
  for (const sx of [-1, 1]) trimG.push(box(0.05, 0.06, (F.zf - F.zr) - F.Ra * 2 - 0.1, sx * (F.half * 0.95), s.sill + 0.04, (F.zf + F.zr) / 2));
  // side intakes
  if (s.sideIntake) for (const sx of [-1, 1]) { const tz = F.zr + F.Ra + 0.38; const tt = (s.L / 2 - tz) / s.L; trimG.push(box(0.04, 0.16, 0.42, sx * (F.half * F.wf(tt) * 0.985), s.sill + 0.26, tz, 0, sx * 0.08, 0)); }
  // mirrors
  for (const sx of [-1, 1]) {
    const tz = F.zAt(c0 + 0.035);
    paintG.push(box(0.18, 0.09, 0.12, sx * (F.shoulder(c0) + 0.08), F.top(c0) + 0.11, tz));
    trimG.push(box(0.12, 0.03, 0.05, sx * (F.shoulder(c0) - 0.01), F.top(c0) + 0.08, tz));
  }
  // exhausts
  const nEx = s.exhaust ?? 1; // 0 = electric, no tailpipes
  for (let k = 0; k < nEx; k++) {
    const x = nEx === 1 ? -s.W * 0.28 : nEx === 2 ? (k ? 1 : -1) * s.W * 0.28 : (k < 2 ? -1 : 1) * s.W * (0.26 + (k % 2) * 0.08);
    chromeG.push(strip(cyl(0.045, 0.05, 0.14, 12, x, s.sill + 0.09, zR + 0.04)));
    trimG.push(strip(cyl(0.032, 0.032, 0.145, 10, x, s.sill + 0.09, zR + 0.04)));
  }
  // number plates
  const plates = [box(0.52, 0.12, 0.02, 0, s.sill + 0.26, zR - 0.03), box(0.52, 0.12, 0.02, 0, s.sill + 0.22, zF + 0.03)];
  // hood scoop / stripes
  if (s.scoop) paintG.push(box(0.5, 0.08, 0.7, 0, F.top(0.2) + 0.02, F.zAt(0.2)));
  // wings
  const deckZ = F.zAt(0.95), deckT = F.top(0.95);
  if (s.wing === 'duck') paintG.push(box(s.W * 0.78, 0.03, 0.22, 0, F.top(0.975) + 0.03, F.zAt(0.975), -0.35));
  if (s.wing === 'lip') paintG.push(box(s.W * 0.7, 0.025, 0.12, 0, F.top(0.985) + 0.02, F.zAt(0.985), -0.25));
  if (s.wing === 'roof') paintG.push(box(s.W * 0.6, 0.03, 0.22, 0, s.roofY - 0.02, F.zAt(s.cab[3]) + 0.12, -0.15));
  if (s.wing === 'wing' || s.wing === 'big' || s.wing === 'lmp') {
    const h = s.wing === 'wing' ? 0.18 : s.wing === 'big' ? 0.36 : 0.42;
    const w = s.wing === 'lmp' ? s.W * 0.98 : s.W * 0.86;
    const ch = s.wing === 'lmp' ? 0.42 : 0.3;
    trimG.push(box(w, 0.04, ch, 0, deckT + h, deckZ - 0.05, -0.12));
    for (const sx of [-1, 1]) {
      trimG.push(box(0.025, h + 0.04, 0.16, sx * w * 0.32, deckT + h / 2, deckZ));
      trimG.push(box(0.02, 0.16, ch + 0.06, sx * w / 2, deckT + h + 0.02, deckZ - 0.05));
    }
  }
  if (s.fin) paintG.push(box(0.025, 0.32, 1.3, 0, s.roofY - 0.05, F.zAt(s.cab[3]) - 0.3, 0.2));

  // lights (separate emissive materials so brake/head intensities animate)
  const headMat = new THREE.MeshStandardMaterial({ color: '#f5f7ff', emissive: '#e8f0ff', emissiveIntensity: 0.4, roughness: 0.1, metalness: 0.3 });
  const tailMat = new THREE.MeshStandardMaterial({ color: '#5a0508', emissive: '#ff1a1a', emissiveIntensity: 0.6, roughness: 0.3 });
  const indMat = new THREE.MeshStandardMaterial({ color: '#5a3a05', emissive: '#ff9a1a', emissiveIntensity: 0, roughness: 0.3 });
  const revMat = new THREE.MeshStandardMaterial({ color: '#cfcfcf', emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.3 });
  const headG = [], tailG = [], indG = [], revG = [], lensG = [];
  const slope = Math.atan2(F.top(0.12) - F.top(0.02), s.L * 0.1);
  for (const sx of [-1, 1]) {
    if (s.lights === 'round') {
      headG.push(strip(cyl(0.085, 0.085, 0.06, 16, sx * halfF * 0.68, topF - 0.17, zF + 0.02)));
      headG.push(strip(cyl(0.065, 0.065, 0.06, 16, sx * halfF * 0.45, topF - 0.17, zF + 0.02)));
    } else {
      indG.push(box(0.1, 0.035, 0.08, sx * halfF * 0.9, F.top(0.04) - 0.09, F.zAt(0.04)));
    }
    const tlx = sx * F.planHalf(0.99) * 0.6, tly = F.top(0.99) - 0.09, tlz = F.zAt(0.99), tly2 = sx * 0.3;
    tailG.push(obox(0.46, 0.085, 0.06, 0, 0, 0, tlx, tly, tlz, 0, tly2, 0));
    trimG.push(obox(0.49, 0.11, 0.05, 0, 0, 0.012, tlx, tly, tlz, 0, tly2, 0)); // tail surround
    lensG.push(obox(0.47, 0.09, 0.02, 0, 0, -0.035, tlx, tly, tlz, 0, tly2, 0));
    indG.push(box(0.1, 0.04, 0.05, sx * F.planHalf(0.99) * 0.6, F.top(0.99) - 0.17, F.zAt(0.995)));
    revG.push(box(0.12, 0.04, 0.05, sx * F.planHalf(0.995) * 0.3, F.top(0.995) - 0.17, F.zAt(0.998)));
  }
  if (s.lights !== 'round') {
    // headlamp units wrapped over the front corners: dark housing, chrome
    // reflector, main lamp + LED running-light strip, clear lens on top
    trimG.push(...surfacePatch(F, 0.006, 0.084, 12.6, 21.3, 0.003, 6, 10));
    chromeG.push(...surfacePatch(F, 0.013, 0.075, 13.4, 20.5, 0.005, 6, 10));
    headG.push(...surfacePatch(F, 0.066, 0.076, 13.6, 20.3, 0.008, 1, 10));
    headG.push(...surfacePatch(F, 0.026, 0.05, 15.6, 18.6, 0.008, 2, 5));
    indG.push(...surfacePatch(F, 0.012, 0.028, 13.0, 14.8, 0.008, 2, 3));
    lensG.push(...surfacePatch(F, 0.008, 0.082, 12.9, 21.1, 0.011, 6, 10));
  }
  if (s.lights === 'slim') tailG.push(box(F.planHalf(0.995) * 1.05, 0.022, 0.03, 0, F.top(0.995) - 0.05, F.zAt(0.997)));

  // rubber window seal along the glass base, door handles
  {
    const segs = 22;
    for (const sx of [-1, 1]) {
      let prev = null;
      for (let i = 0; i <= segs; i++) {
        const t = c0 + 0.01 + (c3 - c0 - 0.02) * (i / segs);
        const hb = F.cabHalf(t);
        const endT = Math.min((t - c0) / 0.03, (c3 - t) / 0.03, 1);
        const pt = new THREE.Vector3(sx * (hb * (0.75 + 0.25 * Math.max(0, endT)) + 0.006), F.top(t) - 0.02, F.zAt(t));
        if (prev) {
          const len = pt.distanceTo(prev);
          const g = new THREE.BoxGeometry(0.022, 0.022, len + 0.004);
          g.lookAt(new THREE.Vector3().subVectors(pt, prev));
          g.translate((pt.x + prev.x) / 2, (pt.y + prev.y) / 2, (pt.z + prev.z) / 2);
          trimG.push(g);
        }
        prev = pt;
      }
    }
  }
  const handleG = [];
  for (const zH of bodyPanels(s, F).handles) {
    const t = (s.L / 2 - zH) / s.L;
    for (const sx of [-1, 1]) handleG.push(box(0.03, 0.03, 0.17, sx * (F.shoulder(t) + F.rTop * 0.35 + 0.012), F.top(t) - F.rTop * 0.9 - 0.04, zH));
  }
  const add = (geos, mat, cast = true) => {
    if (!geos.length) return null;
    const m = new THREE.Mesh(merge(geos), mat);
    m.castShadow = cast;
    m.receiveShadow = false;
    body.add(m);
    return m;
  };
  const paintMesh = add(paintG, paint);
  const glassMesh = add(glassG, M.glass.clone(), false);
  add(trimG, M.trim);
  add(chromeG, M.chrome);
  add(plates, M.plate, false);
  add(lensG, M.lens, false);
  add(handleG, M.handle, false);
  {
    const gm = new THREE.Mesh(grilleG[0], M.grille);
    body.add(gm);
  }
  add(headG, headMat, false);
  add(tailG, tailMat, false);
  add(indG, indMat, false);
  add(revG, revMat, false);
  if (s.taxi) {
    const sign = new THREE.Mesh(box(0.5, 0.14, 0.24, 0, s.roofY + 0.07, F.zAt((c1 + c2) / 2)), M.taxiSign);
    body.add(sign);
  }
  if (s.stripes) {
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#f5f5f5', roughness: 0.3 });
    const g = [];
    for (const sx of [-0.12, 0.12]) g.push(box(0.14, 0.012, s.L * 0.36, sx, F.top(0.18) + 0.004, F.zAt(0.19), slope * 0.5));
    add(g, stripeMat, false);
  }

  // interior (seen through glass / cockpit camera)
  let steeringWheel = null;
  if (detail) {
    const ig = [];
    const seatZ = F.zAt((c1 + c2) / 2) - 0.15;
    const floorY = s.sill + 0.12;
    for (const sx of [-1, 1]) {
      ig.push(box(0.5, 0.12, 0.5, sx * 0.38, floorY + 0.12, seatZ));
      ig.push(box(0.5, 0.62, 0.12, sx * 0.38, floorY + 0.42, seatZ - 0.26, -0.22));
    }
    ig.push(box(s.W * 0.86, 0.16, 0.5, 0, F.top(c0) - 0.02, F.zAt(c0) - 0.28));
    ig.push(box(0.22, 0.24, 0.8, 0, floorY + 0.1, seatZ + 0.15));
    ig.push(box(s.W * 0.86, 0.04, (c3 - c0) * s.L, 0, floorY, F.zAt((c0 + c3) / 2)));
    add(ig, M.interior, false);
    const sw = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 8, 24), M.interior);
    const hub = new THREE.Mesh(box(0.2, 0.05, 0.03, 0, 0, 0), M.interior);
    sw.add(rim, hub);
    sw.position.set(0.38, F.top(c0) + 0.02, F.zAt(c0) - 0.5);
    sw.rotation.x = -0.35;
    sw.rotation.order = 'XZY';
    body.add(sw);
    steeringWheel = sw;
  }

  // wheels
  const wheels = [];
  for (const [az, front] of [[F.zf, true], [F.zr, false]]) {
    for (const sx of [-1, 1]) {
      const w = buildWheel(s, opts.wheel || '5spoke', opts.rim || '#c9ccd1', detail);
      const x = sx * (F.half * 0.965 - s.tw / 2 - 0.01);
      w.position.set(x, s.R, az);
      if (sx < 0) w.scale.x = -1;
      w.userData.front = front;
      w.userData.baseY = s.R;
      root.add(w);
      wheels.push(w);
    }
  }

  // shift everything so the CG sits at the origin (z) — physics frame
  const cgZ = F.zf - s.wb * (1 - (opts.frontW ?? 0.45));
  for (const c of [...root.children]) c.position.z -= cgZ;

  // contact shadow blob (cheap AO under the car)
  const blobTex = getBlobTexture();
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(s.W * 1.25, s.L * 1.1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.85, color: '#000' }));
  blob.position.y = 0.03;
  blob.renderOrder = 1;
  root.add(blob);

  const dims = {
    L: s.L, W: s.W, H: s.roofY, wb: s.wb, R: s.R,
    frontZ: F.zf - cgZ, rearZ: F.zr - cgZ,
    noseZ: s.L / 2 - cgZ, tailZ: -s.L / 2 - cgZ,
    eyeY: s.roofY - 0.2, eyeZ: F.zAt((c1 + c2) / 2) - 0.15 - cgZ,
    hoodY: F.top(c0) + 0.12, hoodZ: F.zAt(c0) + 0.05 - cgZ,
    headZ: F.zAt(0.03) - cgZ, headY: topF - 0.1, halfF,
    doorF: F.zAt(c0 + 0.01) - cgZ, doorR: F.zAt(c0 + (c3 - c0) * 0.5) - cgZ, beltY: s.beltY,
  };
  const model = {
    root, body, wheels, dims, steeringWheel,
    mats: { paint, headMat, tailMat, indMat, revMat },
    paintMesh, glassMesh, style: null, headColor: new THREE.Color('#fff3e0'),
  };

  // ---- cosmetic shop items (stripes, wing, tint, underglow, headlight colour)
  const panelInfo = bodyPanels(s, F);
  const stripeU = {
    uSt: { value: 0 }, uStC: { value: new THREE.Color('#ffffff') }, uHalf: { value: s.W / 2 },
    uDoorZ: { value: panelInfo.door }, uHT: { value: panelInfo.ht }, uBmp: { value: panelInfo.bmp },
  };
  const patch = (m) => {
    if (m.userData.striped) return;
    m.userData.striped = true;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, stripeU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObjP; varying vec3 vObjN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position; vObjN = objectNormal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vObjP; varying vec3 vObjN; uniform int uSt; uniform vec3 uStC; uniform float uHalf;
        uniform vec4 uDoorZ; uniform vec4 uHT; uniform vec4 uBmp;
        float shut(float d, float w) { float fw = fwidth(d); return 1.0 - smoothstep(w, w + fw * 1.5, abs(d)); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float ax = abs(vObjP.x) / uHalf; float sm = 0.0;
        if (uSt == 1) sm = step(ax, 0.15);
        else if (uSt == 2) sm = step(0.07, ax) * step(ax, 0.2);
        else if (uSt == 3) sm = step(0.14, ax) * step(ax, 0.5);
        else if (uSt == 4) sm = max(step(ax, 0.1), step(0.2, ax) * step(ax, 0.27));
        diffuseColor.rgb = mix(diffuseColor.rgb, uStC, sm);
        // panel shut lines
        {
          vec3 on = normalize(vObjN);
          float sideF = smoothstep(0.45, 0.7, abs(on.x)), topF = smoothstep(0.5, 0.75, on.y);
          const float w = 0.0035;
          float above = step(uDoorZ.w - 0.01, vObjP.y);
          float pl = 0.0;
          pl = max(pl, sideF * above * shut(vObjP.z - uDoorZ.x, w));
          pl = max(pl, sideF * above * shut(vObjP.z - uDoorZ.y, w));
          pl = max(pl, sideF * above * shut(vObjP.z - uDoorZ.z, w));
          pl = max(pl, sideF * shut(vObjP.y - uDoorZ.w, w) * step(uDoorZ.z, vObjP.z) * step(vObjP.z, uDoorZ.x));
          pl = max(pl, topF * shut(vObjP.z - uHT.x, w) * step(abs(vObjP.x), uHT.y));
          pl = max(pl, topF * shut(abs(vObjP.x) - uHT.y, w) * step(uHT.x, vObjP.z));
          pl = max(pl, topF * shut(vObjP.z - uHT.z, w) * step(abs(vObjP.x), uHT.w));
          pl = max(pl, topF * shut(abs(vObjP.x) - uHT.w, w) * step(vObjP.z, uHT.z));
          pl = max(pl, sideF * shut(vObjP.z - uBmp.x, w));
          pl = max(pl, sideF * shut(vObjP.z - uBmp.y, w));
          pl = max(pl, sideF * step(0.0, vObjP.x) * shut(length(vec2(vObjP.z - uBmp.z, vObjP.y - uBmp.w)) - 0.065, w * 0.8));
          float px = length(fwidth(vObjP));
          pl *= 1.0 - smoothstep(0.008, 0.035, px);
          diffuseColor.rgb *= 1.0 - pl * 0.85;
        }`);
    };
    m.customProgramCacheKey = () => 'paint2';
    m.needsUpdate = true;
  };
  patch(paint);
  const TINT = { stock: ['#0b1016', 0.86], light: ['#17222c', 0.78], dark: ['#06090c', 0.92], limo: ['#000000', 0.985] };
  let wingG = null, glowMesh = null;
  const wDeckT = F.top(0.95), wDeckZ = F.zAt(0.95); // body-local (body group already shifted by -cgZ)
  model.applyStyle = (st) => {
    st = { stripe: 'none', stripeColor: '#ffffff', wing: 'stock', tint: 'stock', glow: 'none', head: '#fff3e0', ...(st || {}) };
    model.style = st;
    // stripes
    patch(model.mats.paint);
    stripeU.uSt.value = { none: 0, single: 1, double: 2, twin: 3, gt: 4 }[st.stripe] || 0;
    stripeU.uStC.value.set(st.stripeColor);
    // tint
    const [tc, to] = TINT[st.tint] || TINT.stock;
    glassMesh.material.color.set(tc); glassMesh.material.opacity = to;
    // headlights
    model.headColor.set(st.head);
    headMat.color.set(st.head); headMat.emissive.set(st.head);
    // wing
    if (wingG) { body.remove(wingG); wingG.traverse((o) => o.geometry && o.geometry.dispose()); wingG = null; }
    if (st.wing !== 'stock') {
      const g = [], tg = [];
      const W = s.W;
      if (st.wing === 'ducktail') g.push(box(W * 0.8, 0.035, 0.24, 0, wDeckT + 0.04, wDeckZ - 0.05, -0.3));
      else {
        const gt = st.wing === 'gt';
        const h = gt ? 0.4 : 0.14, w = W * (gt ? 0.96 : 0.82), ch = gt ? 0.34 : 0.24;
        tg.push(box(w, 0.035, ch, 0, wDeckT + h, wDeckZ - 0.05, -0.1));
        if (gt) tg.push(box(w, 0.025, ch * 0.55, 0, wDeckT + h + 0.1, wDeckZ - 0.12, -0.2));
        for (const sx of [-1, 1]) {
          tg.push(box(0.025, h + 0.04, 0.14, sx * w * 0.3, wDeckT + h / 2, wDeckZ));
          tg.push(box(0.02, gt ? 0.24 : 0.16, ch + 0.06, sx * w / 2, wDeckT + h + 0.03, wDeckZ - 0.05));
        }
      }
      wingG = new THREE.Group();
      const mk = (parts, mat) => { if (!parts.length) return; const m = new THREE.Mesh(merge(parts), mat); m.castShadow = true; wingG.add(m); };
      mk(g, model.mats.paint); mk(tg, M.trim);
      wingG.position.z = 0; body.add(wingG);
    }
    // underglow
    if (glowMesh) { root.remove(glowMesh); glowMesh.material.dispose(); glowMesh.geometry.dispose(); glowMesh = null; }
    if (st.glow !== 'none') {
      const m = new THREE.MeshBasicMaterial({ map: getBlobTexture(), color: new THREE.Color(st.glow).multiplyScalar(1.7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.95, fog: false });
      glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(s.L * 1.25, s.W * 1.7).rotateX(-Math.PI / 2), m);
      glowMesh.position.set(0, 0.05, F.zAt(0.5) - cgZ);
      glowMesh.renderOrder = 2;
      root.add(glowMesh);
    }
  };
  if (opts.style) model.applyStyle(opts.style);
  return model;
}

let _blob = null;
function getBlobTexture() {
  if (_blob) return _blob;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  _blob = new THREE.CanvasTexture(c);
  // use as alpha: white areas = dark shadow because material colour is black
  return _blob;
}

export function setPaint(car, color, finish) {
  const old = car.mats.paint;
  const m = makePaintMaterial(color, finish);
  car.paintMesh.material = m;
  car.mats.paint = m;
  old.dispose();
  if (car.applyStyle) car.applyStyle(car.style);
}

export function setWheels(car, shape, style, rimColor) {
  for (const w of car.wheels) {
    const parent = w.parent;
    const nw = buildWheel(shape, style, rimColor, 1);
    nw.position.copy(w.position);
    nw.scale.copy(w.scale);
    nw.userData.front = w.userData.front;
    nw.userData.baseY = w.userData.baseY;
    parent.add(nw);
    parent.remove(w);
    const idx = car.wheels.indexOf(w);
    car.wheels[idx] = nw;
  }
}


// ---------------------------------------------------------------------------
// Blocky look: the whole car is chunky boxes and 8-sided wheels. Same model
// contract as the smooth builder above (root, body, wheels, dims, mats, ...).
let _bTire = null;
export function buildWheel(s, style, rimColor) {
  const R = s.R, tw = s.tw;
  _bTire = _bTire || new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 1 });
  const steer = new THREE.Group(), spin = new THREE.Group();
  steer.add(spin);
  const tire = new THREE.Mesh(cyl(R, R, tw, 8, 0, 0, 0, 'x'), _bTire);
  tire.castShadow = true;
  spin.add(tire);
  const rimMat = new THREE.MeshStandardMaterial({ color: rimColor, metalness: 0.2, roughness: 0.5 });
  const rr = R * 0.6;
  const parts = [cyl(rr, rr, tw + 0.03, 8, 0, 0, 0, 'x'), box(tw + 0.05, R * 1.05, 0.07, 0, 0, 0), box(tw + 0.05, 0.07, R * 1.05, 0, 0, 0)];
  spin.add(new THREE.Mesh(merge(parts), rimMat));
  const caliperMat = new THREE.MeshStandardMaterial({ color: '#c81d25', roughness: 0.6 });
  steer.add(new THREE.Mesh(box(0.07, R * 0.45, R * 0.3, tw / 2 - 0.06, R * 0.5, 0), caliperMat));
  steer.userData = { spin, rimMat, caliperMat, side: 1 };
  return steer;
}

function buildBlockyCar(s, opts = {}) {
  const M = getShared();
  const detail = opts.detail ?? 1;
  const paint = makePaintMaterial(opts.paint || '#cc2222', opts.finish || 'metallic');
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const [c0, c1, c2, c3] = s.cab;
  const L = s.L, W = s.W, hw = W / 2;
  const zAt = (t) => L / 2 - t * L;
  const zf = L / 2 - s.fo, zr = zf - s.wb;
  const Ra = s.R + 0.07;
  const zc0 = zAt(c0), zc1 = zAt(c1), zc2 = zAt(c2), zc3 = zAt(c3);
  const cabW = W * (0.5 + 0.45 * s.roofW);
  const paintG = [], glassG = [], trimG = [], chromeG = [], plates = [], handleG = [];
  const bk = (zA, zB, y0, y1, w, x = 0) => box(w, y1 - y0, Math.abs(zA - zB), x, (y0 + y1) / 2, (zA + zB) / 2);
  const beam = (x, y0, z0, y1, z1, th) => {
    const len = Math.hypot(y1 - y0, z1 - z0);
    const g = new THREE.BoxGeometry(th, th, len);
    g.lookAt(new THREE.Vector3(0, y1 - y0, z1 - z0));
    g.translate(x, (y0 + y1) / 2, (z0 + z1) / 2);
    return g;
  };

  // body blocks (nose, hood, cabin floor, deck, tail)
  const zN = zAt(0.05), zT = zAt(0.95);
  paintG.push(bk(zN, L / 2, s.sill, s.noseY, W * 0.94));
  paintG.push(bk(zc0, zN, s.sill, s.hoodY, W * 0.98));
  paintG.push(bk(zc3, zc0, s.sill, s.beltY, W));
  paintG.push(bk(zT, zc3, s.sill, s.deckY, W * 0.99));
  paintG.push(bk(-L / 2, zT, s.sill, s.tailY, W * 0.94));
  // chunky fender flares over the wheels
  const wx = hw - s.tw / 2 + s.tw * 0.35;
  for (const az of [zf, zr]) for (const sx of [-1, 1]) paintG.push(box(s.tw + 0.1, 0.07, Ra * 2.5, sx * wx, s.R * 2 + 0.05, az));
  // bumpers, skirts, grille
  trimG.push(bk(L / 2 - 0.1, L / 2 + 0.03, s.sill - 0.02, s.sill + 0.16, W * 0.98));
  trimG.push(bk(-L / 2 - 0.03, -L / 2 + 0.1, s.sill - 0.02, s.sill + 0.16, W * 0.98));
  trimG.push(bk(L / 2 - 0.04, L / 2 + 0.035, s.sill + 0.2, s.sill + 0.34, W * 0.5));
  for (const sx of [-1, 1]) trimG.push(bk(zf - Ra * 1.1, zr + Ra * 1.1, s.sill - 0.03, s.sill + 0.05, 0.06, sx * (hw + 0.01)));
  // cabin: glass wedge with painted roof, pillars and mirrors
  const sh = new THREE.Shape();
  sh.moveTo(zc0, s.beltY); sh.lineTo(zc1, s.roofY - 0.06); sh.lineTo(zc2, s.roofY - 0.06); sh.lineTo(zc3, s.beltY); sh.closePath();
  const gg = new THREE.ExtrudeGeometry(sh, { depth: cabW - 0.04, bevelEnabled: false });
  gg.rotateY(-Math.PI / 2);
  gg.translate((cabW - 0.04) / 2, 0, 0);
  glassG.push(gg);
  paintG.push(bk(zc2 - 0.03, zc1 + 0.03, s.roofY - 0.07, s.roofY, cabW));
  for (const sx of [-1, 1]) {
    const x = sx * (cabW / 2 - 0.01);
    paintG.push(beam(x, s.beltY, zc0, s.roofY - 0.04, zc1, 0.075));
    paintG.push(beam(x, s.beltY, zc3, s.roofY - 0.04, zc2, s.hatch ? 0.12 : 0.1));
    paintG.push(bk((zc1 + zc2) / 2 - 0.04, (zc1 + zc2) / 2 + 0.04, s.beltY, s.roofY - 0.04, 0.07, x));
    paintG.push(box(0.16, 0.1, 0.12, sx * (cabW / 2 + 0.1), s.beltY + 0.1, zc0 - 0.12));
    for (const hz of [zc0 - (zc0 - zc3) * 0.28, zc0 - (zc0 - zc3) * 0.7]) handleG.push(box(0.04, 0.035, 0.16, sx * (hw + 0.025), s.beltY - 0.1, hz));
  }
  // exhausts, plates, hood scoop, wings, fin, taxi sign
  const nEx = s.exhaust ?? 1;
  for (let k = 0; k < nEx; k++) {
    const x = nEx === 1 ? -W * 0.28 : nEx === 2 ? (k ? 1 : -1) * W * 0.28 : (k < 2 ? -1 : 1) * W * (0.26 + (k % 2) * 0.08);
    chromeG.push(box(0.1, 0.1, 0.14, x, s.sill + 0.06, -L / 2 - 0.04));
  }
  plates.push(box(0.52, 0.13, 0.03, 0, s.sill + 0.28, -L / 2 - 0.03), box(0.52, 0.13, 0.03, 0, s.sill + 0.06, L / 2 + 0.04));
  if (s.scoop) paintG.push(box(0.5, 0.1, 0.7, 0, s.hoodY + 0.05, zAt(0.2)));
  const deckZ = zAt(0.95);
  if (s.wing === 'duck') paintG.push(box(W * 0.78, 0.05, 0.24, 0, s.tailY + 0.05, -L / 2 + 0.1, -0.25));
  if (s.wing === 'lip') paintG.push(box(W * 0.7, 0.05, 0.14, 0, s.tailY + 0.04, -L / 2 + 0.06, -0.2));
  if (s.wing === 'roof') paintG.push(box(W * 0.6, 0.05, 0.24, 0, s.roofY + 0.04, zc3 + 0.02, -0.12));
  if (s.wing === 'wing' || s.wing === 'big' || s.wing === 'lmp') {
    const h = s.wing === 'wing' ? 0.2 : s.wing === 'big' ? 0.38 : 0.44;
    const w = s.wing === 'lmp' ? W * 0.98 : W * 0.86;
    trimG.push(box(w, 0.06, s.wing === 'lmp' ? 0.44 : 0.32, 0, s.deckY + h, deckZ - 0.05, -0.1));
    for (const sx of [-1, 1]) {
      trimG.push(box(0.06, h + 0.05, 0.14, sx * w * 0.3, s.deckY + h / 2, deckZ));
      trimG.push(box(0.04, 0.18, 0.4, sx * w / 2, s.deckY + h + 0.04, deckZ - 0.05));
    }
  }
  if (s.fin) paintG.push(box(0.06, 0.34, 1.2, 0, s.roofY + 0.1, zc3 + 0.3));
  // lights
  const headMat = new THREE.MeshStandardMaterial({ color: '#f5f7ff', emissive: '#e8f0ff', emissiveIntensity: 0.4, roughness: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: '#7a0a10', emissive: '#ff1a1a', emissiveIntensity: 0.6, roughness: 0.4 });
  const indMat = new THREE.MeshStandardMaterial({ color: '#7a4a05', emissive: '#ff9a1a', emissiveIntensity: 0, roughness: 0.4 });
  const revMat = new THREE.MeshStandardMaterial({ color: '#cfcfcf', emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.4 });
  const headG = [], tailG = [], indG = [], revG = [];
  for (const sx of [-1, 1]) {
    headG.push(box(W * 0.2, 0.11, 0.07, sx * hw * 0.62, s.noseY - 0.1, L / 2 + 0.005));
    indG.push(box(W * 0.07, 0.07, 0.07, sx * hw * 0.85, s.noseY - 0.1, L / 2 + 0.005));
    tailG.push(box(W * 0.22, 0.11, 0.06, sx * hw * 0.6, s.tailY - 0.1, -L / 2 - 0.005));
    indG.push(box(W * 0.07, 0.07, 0.06, sx * hw * 0.86, s.tailY - 0.1, -L / 2 - 0.005));
    revG.push(box(W * 0.07, 0.06, 0.06, sx * hw * 0.3, s.tailY - 0.1, -L / 2 - 0.005));
  }
  if (s.lights === 'slim') tailG.push(box(W * 0.9, 0.04, 0.05, 0, s.tailY - 0.03, -L / 2 - 0.005));

  const add = (geos, mat, cast = true) => {
    if (!geos.length) return null;
    const m = new THREE.Mesh(merge(geos), mat);
    m.castShadow = cast;
    body.add(m);
    return m;
  };
  const paintMesh = add(paintG, paint);
  const glassMesh = add(glassG, M.glass.clone(), false);
  add(trimG, M.trim);
  add(chromeG, M.chrome);
  add(plates, M.plate, false);
  add(handleG, M.handle, false);
  add(headG, headMat, false); add(tailG, tailMat, false); add(indG, indMat, false); add(revG, revMat, false);
  if (s.taxi) body.add(new THREE.Mesh(box(0.5, 0.15, 0.26, 0, s.roofY + 0.075, (zc1 + zc2) / 2), M.taxiSign));
  if (s.stripes) {
    const sm = new THREE.MeshStandardMaterial({ color: '#f5f5f5', roughness: 0.6 });
    add([box(0.14, 0.01, zc0 - zN, -0.12, s.hoodY + 0.006, (zc0 + zN) / 2), box(0.14, 0.01, zc0 - zN, 0.12, s.hoodY + 0.006, (zc0 + zN) / 2),
      box(0.14, 0.01, zc3 - zT, -0.12, s.deckY + 0.006, (zc3 + zT) / 2), box(0.14, 0.01, zc3 - zT, 0.12, s.deckY + 0.006, (zc3 + zT) / 2),
      box(0.14, 0.01, zc1 - zc2, -0.12, s.roofY + 0.006, (zc1 + zc2) / 2), box(0.14, 0.01, zc1 - zc2, 0.12, s.roofY + 0.006, (zc1 + zc2) / 2)], sm, false);
  }

  // interior
  let steeringWheel = null;
  if (detail) {
    const ig = [];
    const seatZ = zAt((c1 + c2) / 2) - 0.15, floorY = s.sill + 0.12;
    for (const sx of [-1, 1]) {
      ig.push(box(0.5, 0.14, 0.5, sx * 0.38, floorY + 0.12, seatZ));
      ig.push(box(0.5, 0.62, 0.12, sx * 0.38, floorY + 0.42, seatZ - 0.26, -0.22));
    }
    ig.push(box(W * 0.86, 0.18, 0.5, 0, s.hoodY - 0.08, zc0 - 0.28));
    ig.push(box(0.22, 0.24, 0.8, 0, floorY + 0.1, seatZ + 0.15));
    ig.push(box(W * 0.86, 0.04, zc0 - zc3, 0, floorY, (zc0 + zc3) / 2));
    add(ig, M.interior, false);
    const sw = new THREE.Group();
    const rimG = [box(0.34, 0.045, 0.045, 0, 0.16, 0), box(0.34, 0.045, 0.045, 0, -0.16, 0), box(0.045, 0.34, 0.045, 0.16, 0, 0), box(0.045, 0.34, 0.045, -0.16, 0, 0)];
    sw.add(new THREE.Mesh(merge(rimG), M.interior));
    sw.position.set(0.38, s.hoodY - 0.04, zc0 - 0.5);
    sw.rotation.x = -0.35;
    sw.rotation.order = 'XZY';
    body.add(sw);
    steeringWheel = sw;
  }

  // wheels (chunky: they stand a little proud of the body)
  const wheels = [];
  for (const [az, front] of [[zf, true], [zr, false]]) {
    for (const sx of [-1, 1]) {
      const w = buildWheel(s, opts.wheel, opts.rim || '#c9ccd1');
      w.position.set(sx * wx, s.R, az);
      if (sx < 0) w.scale.x = -1;
      w.userData.front = front;
      w.userData.baseY = s.R;
      root.add(w);
      wheels.push(w);
    }
  }

  const cgZ = zf - s.wb * (1 - (opts.frontW ?? 0.45));
  for (const c of [...root.children]) c.position.z -= cgZ;

  const blob = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.25, L * 1.1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: getBlobTexture(), transparent: true, depthWrite: false, opacity: 0.85, color: '#000' }));
  blob.position.y = 0.03;
  blob.renderOrder = 1;
  root.add(blob);

  const dims = {
    L, W, H: s.roofY, wb: s.wb, R: s.R,
    frontZ: zf - cgZ, rearZ: zr - cgZ,
    noseZ: L / 2 - cgZ, tailZ: -L / 2 - cgZ,
    eyeY: s.roofY - 0.2, eyeZ: zAt((c1 + c2) / 2) - 0.15 - cgZ,
    hoodY: s.hoodY + 0.12, hoodZ: zc0 + 0.05 - cgZ,
    headZ: zAt(0.03) - cgZ, headY: s.noseY - 0.1, halfF: hw * 0.9,
    doorF: zc0 + 0.01 * L * -1 - cgZ, doorR: zAt(c0 + (c3 - c0) * 0.5) - cgZ, beltY: s.beltY,
  };
  const model = {
    root, body, wheels, dims, steeringWheel,
    mats: { paint, headMat, tailMat, indMat, revMat },
    paintMesh, glassMesh, style: null, headColor: new THREE.Color('#fff3e0'),
  };

  const TINT = { stock: ['#0b1016', 0.86], light: ['#17222c', 0.78], dark: ['#06090c', 0.92], limo: ['#000000', 0.985] };
  let extraG = null, glowMesh = null;
  model.applyStyle = (st) => {
    st = { stripe: 'none', stripeColor: '#ffffff', wing: 'stock', tint: 'stock', glow: 'none', head: '#fff3e0', ...(st || {}) };
    model.style = st;
    const [tc, to] = TINT[st.tint] || TINT.stock;
    glassMesh.material.color.set(tc); glassMesh.material.opacity = to;
    model.headColor.set(st.head);
    headMat.color.set(st.head); headMat.emissive.set(st.head);
    if (extraG) { body.remove(extraG); extraG.traverse((o) => o.geometry && o.geometry.dispose()); extraG = null; }
    extraG = new THREE.Group();
    const mk = (parts, mat) => { if (!parts.length) return; const m = new THREE.Mesh(merge(parts), mat); m.castShadow = true; extraG.add(m); };
    const stripes = { single: [[0, 0.3]], double: [[-0.14, 0.1], [0.14, 0.1]], twin: [[-0.3, 0.2], [0.3, 0.2]], gt: [[-0.14, 0.1], [0.14, 0.1], [-0.4, 0.1], [0.4, 0.1]] }[st.stripe];
    if (stripes) {
      const sg = [];
      for (const [x, w] of stripes) {
        sg.push(box(w, 0.012, zc0 - zN, x, s.hoodY + 0.012, (zc0 + zN) / 2), box(w, 0.012, zc1 - zc2, x, s.roofY + 0.012, (zc1 + zc2) / 2), box(w, 0.012, zc3 - zT, x, s.deckY + 0.012, (zc3 + zT) / 2));
      }
      mk(sg, new THREE.MeshStandardMaterial({ color: st.stripeColor, roughness: 0.5 }));
    }
    if (st.wing !== 'stock') {
      const g = [], tg = [];
      if (st.wing === 'ducktail') g.push(box(W * 0.8, 0.05, 0.26, 0, s.deckY + 0.05, deckZ - 0.05, -0.3));
      else {
        const gt = st.wing === 'gt';
        const h = gt ? 0.42 : 0.16, w = W * (gt ? 0.96 : 0.82), ch = gt ? 0.36 : 0.26;
        tg.push(box(w, 0.06, ch, 0, s.deckY + h, deckZ - 0.05, -0.1));
        for (const sx of [-1, 1]) {
          tg.push(box(0.06, h + 0.05, 0.14, sx * w * 0.3, s.deckY + h / 2, deckZ));
          tg.push(box(0.04, gt ? 0.26 : 0.18, ch + 0.06, sx * w / 2, s.deckY + h + 0.03, deckZ - 0.05));
        }
      }
      mk(g, model.mats.paint); mk(tg, M.trim);
    }
    body.add(extraG);
    if (glowMesh) { root.remove(glowMesh); glowMesh.material.dispose(); glowMesh.geometry.dispose(); glowMesh = null; }
    if (st.glow !== 'none') {
      const m = new THREE.MeshBasicMaterial({ map: getBlobTexture(), color: new THREE.Color(st.glow).multiplyScalar(1.7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 });
      glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.7, L * 1.25).rotateX(-Math.PI / 2), m);
      glowMesh.position.set(0, 0.05, zAt(0.5) - cgZ);
      glowMesh.renderOrder = 2;
      root.add(glowMesh);
    }
  };
  if (opts.style) model.applyStyle(opts.style);
  return model;
}

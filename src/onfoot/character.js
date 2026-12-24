import * as THREE from 'three';
// the realistic player: smooth round shapes, not the world's chunky ones
import * as ROUND from 'three/src/Three.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Procedural person (~1.77 m) on a real skeleton: the clothes and neck are
// skinned meshes whose vertices blend between bones at the hips, knees,
// shoulders, elbows and waist, so joints bend smoothly instead of showing
// seams. The head has a painted skin texture (lips, stubble, brows, blush),
// eyes with irises and lids, and hair grown from the scalp with a real hairline.
//
// Bones: root (feet) > body (hips) > chest (waist) > neck > head; legs and arms
// are { up, lo, end } bone chains (hip/knee/ankle, shoulder/elbow/wrist).

const sstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Periodic Catmull-Rom through evenly spaced keys over one gait cycle (degrees).
// Cycle 0 = this leg's heel strike. Hip: + flexed forward; knee: + bent;
// foot: global pitch, + toes down.
function gaitCurve(keys) {
  const n = keys.length;
  return (c) => {
    const x = (((c % 1) + 1) % 1) * n, i = Math.floor(x), t = x - i;
    const p0 = keys[(i - 1 + n) % n], p1 = keys[i % n], p2 = keys[(i + 1) % n], p3 = keys[(i + 2) % n];
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  };
}
// walking: stance 0-60 %, toe-off ~60 %, knee peak in swing ~70 %
const WALK_HIP = gaitCurve([30, 25, 15, 5, -5, -10, -5, 10, 25, 32]);
const WALK_KNEE = gaitCurve([5, 18, 15, 8, 5, 15, 38, 60, 45, 15]);
const WALK_FOOT = gaitCurve([-15, 0, 0, 0, 2, 12, 32, 12, -2, -12]);
// running: stance 0-30 %, then flight; high knee and heel recovery in swing
const RUN_HIP = gaitCurve([35, 20, 5, -10, -15, -5, 20, 45, 55, 45]);
const RUN_KNEE = gaitCurve([20, 40, 35, 25, 40, 80, 110, 105, 70, 30]);
const RUN_FOOT = gaitCurve([-5, 2, 8, 28, 38, 25, 10, 0, -5, -8]);

// Fill a [y, r] profile (y descending) with extra rings so bends deform smoothly.
function densify(profile, step) {
  const out = [profile[0]];
  for (let i = 1; i < profile.length; i++) {
    const [y0, r0] = profile[i - 1], [y1, r1] = profile[i];
    const n = Math.max(1, Math.ceil(Math.abs(y1 - y0) / step));
    for (let k = 1; k <= n; k++) out.push([lerp(y0, y1, k / n), lerp(r0, r1, k / n)]);
  }
  return out;
}

// Tube around Y following a [y, r] profile (y descending). disp(y, a) adds
// radial offset in metres (fabric folds). UVs are in metres.
function tube(profile, { seg = 20, sx = 1, sz = 1, step = 0.015, disp = null, capBottom = true } = {}) {
  const pts = densify(profile, step);
  const pos = [], uv = [], idx = [];
  pts.forEach(([y, r], i) => {
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * TAU;
      const rr = Math.max(0, r + (disp && r > 0.01 ? disp(y, a) : 0));
      pos.push(Math.sin(a) * rr * sx, y, Math.cos(a) * rr * sz);
      uv.push((k / seg) * TAU * 0.06, y);
    }
    if (i > 0) for (let k = 0; k < seg; k++) {
      const a = (i - 1) * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  });
  if (capBottom) {
    const L = pts.length - 1, ci = pos.length / 3;
    pos.push(0, pts[L][0], 0); uv.push(0, pts[L][0]);
    for (let k = 0; k < seg; k++) { const a = L * (seg + 1) + k; idx.push(ci, a + 1, a); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Loft super-elliptic rings: sections [y, halfW, halfD, zOff]; disp(y, a) radial offset.
function loftY(sections, n = 2.6, ring = 22, capTop = false, capBot = false, disp = null) {
  const pos = [], uv = [], idx = [];
  sections.forEach(([y, hw, hd, zo], i) => {
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * TAU;
      const c = Math.cos(a), s = Math.sin(a);
      let px = hw * Math.sign(s) * Math.pow(Math.abs(s), 2 / n), pz = hd * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
      if (disp) { const l = Math.hypot(px, pz) || 1, f = 1 + disp(y, a) / l; px *= f; pz *= f; }
      pos.push(px, y, zo + pz);
      uv.push((k / ring) * (hw + hd) * 3.2, y);
    }
    if (i > 0) for (let k = 0; k < ring; k++) {
      const a = (i - 1) * (ring + 1) + k, b = a + 1, cc = a + ring + 1, d = cc + 1;
      idx.push(a, b, cc, b, d, cc);
    }
  });
  const capAt = (i, up) => {
    const [y, , , zo] = sections[i];
    const ci = pos.length / 3;
    pos.push(0, y, zo); uv.push(0, y);
    for (let k = 0; k < ring; k++) {
      const a = i * (ring + 1) + k;
      if (up) idx.push(ci, a, a + 1); else idx.push(ci, a + 1, a);
    }
  };
  if (capTop) capAt(sections.length - 1, sections[sections.length - 1][0] > sections[0][0]);
  if (capBot) capAt(0, sections[0][0] > sections[sections.length - 1][0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Loft along +z (shoes): sections [z, halfW, yTop, yBot]
function loftZ(sections, ring = 18) {
  const pos = [], idx = [];
  sections.forEach(([z, hw, yt, yb], i) => {
    const cy = (yt + yb) / 2, hh = (yt - yb) / 2;
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * TAU;
      const c = Math.cos(a), s = Math.sin(a);
      pos.push(hw * Math.sign(c) * Math.pow(Math.abs(c), 0.7), cy + hh * Math.sign(s) * Math.pow(Math.abs(s), 0.7), z);
    }
    if (i > 0) for (let k = 0; k < ring; k++) {
      const a = (i - 1) * (ring + 1) + k, b = a + 1, cc = a + ring + 1, d = cc + 1;
      idx.push(a, b, cc, b, d, cc);
    }
  });
  for (const [i, back] of [[0, true], [sections.length - 1, false]]) {
    const [z, , yt, yb] = sections[i];
    const ci = pos.length / 3;
    pos.push(0, (yt + yb) / 2, z);
    for (let k = 0; k < ring; k++) { const a = i * (ring + 1) + k; if (back) idx.push(ci, a + 1, a); else idx.push(ci, a, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- textures
const _tex = {};
function canvasTex(key, W, H, paint, srgb, repeat) {
  if (_tex[key]) return _tex[key];
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  paint(c.getContext('2d'), W, H);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = 4;
  return (_tex[key] = t);
}

// twill weave + fibre noise (UVs are in metres)
const fabricTexture = () => canvasTex('fabric', 128, 128, (ctx, S) => {
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const w = ((x + y) % 4 < 2 ? 0.62 : 0.4) + (Math.random() - 0.5) * 0.25;
    const i = (y * S + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, w * 255)); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}, false, [14, 14]);

// hair: strands running from the crown down (sphere UV v)
const hairTexture = () => canvasTex('hair', 256, 128, (ctx, W, H) => {
  const img = ctx.createImageData(W, H);
  const col = new Float32Array(W);
  for (let x = 0; x < W; x++) col[x] = Math.random();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // streaks with slight waviness and clumping
    const xs = (x + Math.round(Math.sin(y * 0.15 + x * 0.05) * 2) + W) % W;
    const clump = 0.5 + 0.5 * Math.sin(x * 0.21 + Math.sin(y * 0.05) * 2);
    const v = 0.55 + 0.3 * col[xs] + 0.15 * clump;
    const i = (y * W + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.min(255, v * 255); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}, true, [3, 1]);

// eye ball (sphere UV, front +z at u = 0.25, v = 0.5)
const eyeTexture = () => canvasTex('eye', 256, 128, (ctx, W, H) => {
  const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 70);
  g.addColorStop(0, '#f1ece6'); g.addColorStop(0.6, '#e8ddd4'); g.addColorStop(1, '#cfa79c');
  ctx.fillStyle = '#cfa79c'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 140, H);
  // iris with radial fibres and a dark limbal ring
  const ir = 21;
  const ig = ctx.createRadialGradient(64, 64, 4, 64, 64, ir);
  ig.addColorStop(0, '#2a1a0e'); ig.addColorStop(0.35, '#6a4724'); ig.addColorStop(0.75, '#4b3119'); ig.addColorStop(1, '#1a110a');
  ctx.fillStyle = ig; ctx.beginPath(); ctx.arc(64, 64, ir, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(190,150,90,0.35)'; ctx.lineWidth = 1;
  for (let k = 0; k < 70; k++) {
    const a = (k / 70) * TAU + Math.random() * 0.05, r0 = 8 + Math.random() * 3, r1 = 14 + Math.random() * 6;
    ctx.beginPath(); ctx.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0); ctx.lineTo(64 + Math.cos(a) * r1, 64 + Math.sin(a) * r1); ctx.stroke();
  }
  ctx.fillStyle = '#050403'; ctx.beginPath(); ctx.arc(64, 64, 7.5, 0, TAU); ctx.fill();
}, true);

// Unit sphere direction -> sculpted head, in head-radius units.
function headDeform(x, y, z) {
  // skull proportions: narrower than deep, taller than wide
  x *= 0.86; y *= 1.13;
  // jaw and chin taper below the cheekbones
  const jaw = sstep(-0.05, -0.85, y);
  x *= 1 - 0.3 * jaw;
  if (z > 0) z *= 1 - 0.12 * jaw; else z *= 1 - 0.35 * jaw;
  if (y < -0.6 && z > 0.2) z += 0.06 * sstep(-0.6, -0.95, y); // chin
  // fuller back of the skull, flatter face
  if (z < 0 && y > -0.3) z *= 1.08;
  if (z > 0) z *= 0.94;
  const front = sstep(0.2, 0.7, z);
  const g = (cx, cy, rx, ry) => Math.exp(-(((x - cx) / rx) ** 2) - (((y - cy) / ry) ** 2));
  // nose: bridge to tip, nostril wings
  z += 0.15 * g(0, -0.12, 0.14, 0.32) * front * (1 + 0.35 * sstep(0.1, -0.3, y));
  z += 0.03 * (g(-0.1, -0.32, 0.07, 0.06) + g(0.1, -0.32, 0.07, 0.06)) * front;
  // brow ridge and eye sockets
  z += 0.04 * Math.exp(-(((y - 0.24) / 0.08) ** 2)) * front * Math.exp(-((x / 0.55) ** 2));
  z -= 0.05 * (g(-0.33, 0.1, 0.15, 0.1) + g(0.33, 0.1, 0.15, 0.1)) * front;
  // cheekbones
  z += 0.025 * (g(-0.45, -0.08, 0.2, 0.15) + g(0.45, -0.08, 0.2, 0.15)) * front;
  // lips: upper and fuller lower lip, mouth line, chin groove
  z += 0.028 * g(0, -0.49, 0.22, 0.045) * front;
  z += 0.034 * g(0, -0.565, 0.19, 0.05) * front;
  z -= 0.014 * g(0, -0.525, 0.21, 0.013) * front;
  z -= 0.012 * g(0, -0.66, 0.2, 0.04) * front;
  // philtrum groove
  z -= 0.008 * g(0, -0.42, 0.04, 0.05) * front;
  return [x, y, z];
}

// Hairline height (head units) at a scalp point: high on the forehead, low at
// the nape, lifted over the ears, with short sideburns.
function hairline(X, Z) {
  let yl = lerp(-0.6, 0.47, sstep(-0.3, 0.75, Z));
  const ax = Math.abs(X);
  const ear = Math.exp(-((Z / 0.35) ** 2)) * sstep(0.55, 0.85, ax);
  yl = lerp(yl, 0.1, ear);
  const sb = Math.exp(-(((Z - 0.3) / 0.09) ** 2)) * sstep(0.6, 0.8, ax);
  yl = lerp(yl, -0.22, sb);
  // temples recede slightly
  yl += 0.06 * Math.exp(-(((ax - 0.45) / 0.15) ** 2)) * sstep(0.4, 0.75, Z);
  return yl;
}

const SKIN = [193, 142, 106];
const HAIR = [42, 30, 22];

// Face texture painted on the head sphere's UVs, sampling the sculpted shape.
const faceTexture = () => canvasTex('face', 512, 256, (ctx, W, H) => {
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const u = (px + 0.5) / W, v = (py + 0.5) / H;
    const th = v * Math.PI, ph = u * TAU;
    const [X, Y, Z] = headDeform(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th));
    const ax = Math.abs(X), front = sstep(0.2, 0.7, Z);
    let r = SKIN[0], gg = SKIN[1], b = SKIN[2];
    const mix = (c, k) => { r += (c[0] - r) * k; gg += (c[1] - gg) * k; b += (c[2] - b) * k; };
    // low-frequency tone variation and fine pores
    const tone = 1 + 0.035 * Math.sin(X * 9 + Y * 7.3) * Math.sin(Z * 8.1 - Y * 5) + (Math.random() - 0.5) * 0.04;
    r *= tone; gg *= tone; b *= tone;
    // warmth on cheeks, nose and ears
    mix([205, 120, 100], 0.16 * Math.exp(-(((ax - 0.45) / 0.18) ** 2) - (((Y + 0.15) / 0.15) ** 2)) * front);
    mix([200, 115, 95], 0.12 * Math.exp(-((X / 0.12) ** 2) - (((Y + 0.3) / 0.1) ** 2)) * front);
    // shadowed eye sockets
    const sock = Math.exp(-(((ax - 0.31) / 0.14) ** 2) - (((Y - 0.07) / 0.1) ** 2)) * front;
    mix([120, 80, 70], 0.22 * sock);
    // lips with a darker parting line
    const ld = (X / 0.22) ** 2 + ((Y + 0.53) / (Y > -0.525 ? 0.05 : 0.065)) ** 2;
    const lip = sstep(1.0, 0.55, ld) * front;
    mix([168, 92, 84], 0.75 * lip);
    mix([80, 40, 36], 0.7 * Math.exp(-(((Y + 0.525) / 0.01) ** 2)) * sstep(0.23, 0.16, ax) * front);
    // five-o'clock shadow on the jaw, chin and upper lip
    const beard = sstep(-0.22, -0.38, Y) * sstep(-0.45, -0.05, Z) * (1 - lip) * sstep(0.95, 0.8, ax);
    mix([78, 66, 66], beard * (0.2 + 0.18 * Math.random()));
    // eyebrows: arched strokes, thicker towards the nose
    const yb = 0.3 + 0.05 * Math.sin(Math.PI * Math.min(1, Math.max(0, (ax - 0.1) / 0.42)));
    const bw = lerp(0.032, 0.018, sstep(0.12, 0.5, ax));
    const brow = sstep(0.08, 0.13, ax) * sstep(0.55, 0.45, ax) * Math.exp(-(((Y - yb) / bw) ** 2)) * front;
    mix(HAIR, Math.min(1, brow * (0.55 + 0.5 * Math.random())));
    // scalp shows hair colour under the hairline so the edge reads as dense hair
    const yl = hairline(X, Z);
    mix(HAIR, 0.75 * sstep(yl - 0.06, yl + 0.02, Y));
    const i = (py * W + px) * 4;
    d[i] = Math.min(255, r); d[i + 1] = Math.min(255, gg); d[i + 2] = Math.min(255, b); d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}, true);

function sculptedHead(R) {
  const g = new ROUND.SphereGeometry(R, 56, 40);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = headDeform(p.getX(i) / R, p.getY(i) / R, p.getZ(i) / R);
    p.setXYZ(i, x * R, y * R, z * R);
  }
  g.computeVertexNormals();
  return g;
}

// Hair grown out of the scalp: a shell over the sculpted head whose thickness
// falls below the skin outside the hairline, so the two meet in a natural edge.
function hairGeometry(R) {
  const g = new ROUND.SphereGeometry(1, 64, 44);
  const p = g.attributes.position, keep = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const ux = p.getX(i), uy = p.getY(i), uz = p.getZ(i);
    const [X, Y, Z] = headDeform(ux, uy, uz);
    const yl = hairline(X, Z);
    const inHair = sstep(yl - 0.02, yl + 0.07, Y);
    const clumps = 1 + 0.3 * Math.sin(ux * 23 + uz * 17) * Math.sin(uy * 19 - ux * 11);
    let h = (0.05 + 0.13 * sstep(-0.2, 0.85, Y) + 0.07 * Math.exp(-(((Z - 0.55) / 0.3) ** 2)) * sstep(0.3, 0.7, Y)) * clumps;
    h = inHair * h - (1 - inHair) * 0.1;
    keep[i] = inHair > 0.003 ? 1 : 0;
    const l = Math.hypot(X, Y, Z);
    p.setXYZ(i, (X + (X / l) * h) * R, (Y + (Y / l) * h) * R, (Z + (Z / l) * h) * R);
  }
  // drop triangles that are entirely buried under the skin
  const idx = g.index.array, out = [];
  for (let t = 0; t < idx.length; t += 3) if (keep[idx[t]] || keep[idx[t + 1]] || keep[idx[t + 2]]) out.push(idx[t], idx[t + 1], idx[t + 2]);
  g.setIndex(out);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- skinning
// Each skinned part: geometry in its bone's local space plus a weight function
// (local x, y, z) -> [[boneIndex, weight], ...].
function applyWeights(g, fn) {
  const p = g.attributes.position, n = p.count;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const list = fn(p.getX(i), p.getY(i), p.getZ(i)).filter((e) => e[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const tot = list.reduce((s, e) => s + e[1], 0) || 1;
    list.forEach(([bi, w], k) => { si[i * 4 + k] = bi; sw[i * 4 + k] = w / tot; });
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
}
function prep(g) {
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
  return g;
}

export class Character {
  constructor(opts = {}) {
    if (!opts.real) { this._initBlocky(opts); return; }
    const fab = fabricTexture();
    const jacket = new THREE.MeshPhysicalMaterial({ color: opts.jacket || '#b01e30', roughness: 0.8, bumpMap: fab, bumpScale: 0.5, sheen: 0.5, sheenRoughness: 0.6, sheenColor: '#ff8a8a' });
    const jeans = new THREE.MeshPhysicalMaterial({ color: opts.pants || '#2d3e5c', roughness: 0.86, bumpMap: fab, bumpScale: 0.8, sheen: 0.4, sheenColor: '#8fa6c8' });
    // change of clothes (a school uniform): null puts back the usual
    const base = [jacket.color.clone(), jacket.sheenColor.clone(), jeans.color.clone()];
    this.outfit = (top, pants) => {
      if (top) { jacket.color.set(top); jacket.sheenColor.set(top); } else { jacket.color.copy(base[0]); jacket.sheenColor.copy(base[1]); }
      if (pants) jeans.color.set(pants); else jeans.color.copy(base[2]);
    };
    const skin = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(SKIN[0] / 255, SKIN[1] / 255, SKIN[2] / 255, THREE.SRGBColorSpace), roughness: 0.55, sheen: 0.35, sheenRoughness: 0.5, sheenColor: '#ff9c7a' });
    const face = new THREE.MeshPhysicalMaterial({ map: faceTexture(), roughness: 0.55, sheen: 0.35, sheenRoughness: 0.5, sheenColor: '#ff9c7a' });
    const hairM = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: hairTexture(), bumpMap: hairTexture(), bumpScale: 1.2, roughness: 0.5, sheen: 0.6, sheenRoughness: 0.4, sheenColor: '#7a5c48' });
    hairM.color.setRGB(HAIR[0] / 255 * 1.25, HAIR[1] / 255 * 1.25, HAIR[2] / 255 * 1.25, THREE.SRGBColorSpace);
    const dark = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.6 });
    const sole = new THREE.MeshStandardMaterial({ color: '#ececec', roughness: 0.7 });
    const shoeM = new THREE.MeshStandardMaterial({ color: opts.shoes || '#2a2d33', roughness: 0.6 });
    const eyeM = new THREE.MeshPhysicalMaterial({ map: eyeTexture(), roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.04 });
    const lash = new THREE.MeshStandardMaterial({ color: '#1a120d', roughness: 0.8 });
    const metal = new THREE.MeshStandardMaterial({ color: '#b8bcc2', roughness: 0.3, metalness: 1 });
    const mesh = (g, m, parent) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };

    // ---- skeleton
    const bones = [];
    const bone = (parent, x, y, z) => { const b = new THREE.Bone(); b.position.set(x, y, z); parent.add(b); bones.push(b); return b; };
    this.root = new THREE.Group();
    const body = bone(this.root, 0, 0.95, 0);
    const chest = bone(body, 0, 0.06, 0);
    const neck = bone(chest, 0, 0.5, 0);
    const head = bone(neck, 0, 0.128, 0.014);
    const chain = (parent, x, y, l1, l2) => { const up = bone(parent, x, y, 0); const lo = bone(up, 0, -l1, 0); const end = bone(lo, 0, -l2, 0); return { up, lo, end }; };
    this.legL = chain(body, 0.095, -0.06, 0.45, 0.35);
    this.legR = chain(body, -0.095, -0.06, 0.45, 0.35);
    this.armL = chain(chest, 0.21, 0.42, 0.29, 0.25);
    this.armR = chain(chest, -0.21, 0.42, 0.29, 0.25);
    Object.assign(this, { body, chest, neck, head });
    const I = (b) => bones.indexOf(b);

    const parts = new Map(); // material -> [{ g, bone }]
    const skinned = (mat, g, b, fn) => { applyWeights(g, fn); if (!parts.has(mat)) parts.set(mat, []); parts.get(mat).push({ g, b }); };

    // ---- jeans: pelvis blends into both thighs at the crotch
    const pelvis = loftY([[-0.17, 0.11, 0.08, 0], [-0.1, 0.158, 0.105, 0], [-0.02, 0.168, 0.112, 0.005], [0.07, 0.158, 0.105, 0.005]], 2.4, 28, false, true);
    skinned(jeans, pelvis, body, (x, y) => {
      const wl = 0.55 * sstep(-0.07, -0.17, y), fL = sstep(-0.05, 0.05, x);
      return [[I(body), 1 - wl], [I(this.legL.up), wl * fL], [I(this.legR.up), wl * (1 - fL)]];
    });
    // one continuous leg from hip to hem, creased behind the knee and stacked at the ankle
    const legDisp = (y, a) => {
      const back = (1 - Math.cos(a)) / 2;
      return 0.003 * Math.sin(y * 210 + a) * Math.exp(-(((y + 0.46) / 0.05) ** 2)) * back
        + 0.004 * Math.sin(y * 150 + a * 2) * sstep(-0.72, -0.8, y)
        + 0.0018 * Math.sin(a * 3 + y * 25) * sstep(-0.05, -0.3, y) * (1 - sstep(-0.3, -0.42, y));
    };
    const legProfile = [[0.03, 0.08], [0, 0.092], [-0.08, 0.094], [-0.2, 0.084], [-0.33, 0.068], [-0.42, 0.058], [-0.45, 0.057], [-0.48, 0.058],
      [-0.53, 0.06], [-0.61, 0.058], [-0.7, 0.052], [-0.78, 0.055], [-0.83, 0.059], [-0.85, 0.061], [-0.855, 0.03]];
    for (const L of [this.legL, this.legR]) {
      skinned(jeans, tube(legProfile, { seg: 22, sz: 1.07, disp: legDisp }), L.up, (x, y) => {
        const hip = 0.5 * sstep(-0.12, 0.04, y), knee = sstep(-0.4, -0.5, y);
        return [[I(body), hip], [I(L.up), (1 - knee) * (1 - hip)], [I(L.lo), knee]];
      });
    }
    // belt (rides on the hips)
    const beltG = loftY([[0.035, 0.162, 0.109, 0.005], [0.07, 0.161, 0.108, 0.005]], 2.4, 28);
    skinned(dark, beltG, body, () => [[I(body), 1]]);
    mesh(new THREE.BoxGeometry(0.05, 0.035, 0.01).translate(0, 0.052, 0.116), metal, body);

    // ---- jacket torso: waist follows the hips, shoulders follow the arms
    const torsoW = (x, y) => {
      const wb = 0.6 * sstep(0.07, -0.045, y);
      const sh = 0.5 * sstep(0.13, 0.205, Math.abs(x)) * sstep(0.3, 0.44, y);
      const nk = 0.35 * sstep(0.47, 0.52, y);
      const arm = x > 0 ? this.armL.up : this.armR.up;
      return [[I(body), wb], [I(arm), sh], [I(neck), nk], [I(chest), Math.max(0.05, 1 - wb - sh - nk)]];
    };
    const torsoDisp = (y, a) => 0.003 * Math.sin(a * 7 + y * 40) * sstep(0.12, -0.03, y)
      + 0.002 * Math.sin(y * 55 + a * 4) * Math.exp(-(((y - 0.25) / 0.1) ** 2)) * Math.abs(Math.sin(a));
    skinned(jacket, loftY([
      [-0.04, 0.17, 0.115, 0.004], [0.0, 0.164, 0.111, 0.004], [0.06, 0.158, 0.106, 0.004], [0.12, 0.162, 0.109, 0.008], [0.18, 0.168, 0.112, 0.012],
      [0.23, 0.176, 0.117, 0.014], [0.28, 0.184, 0.12, 0.016], [0.35, 0.194, 0.118, 0.012], [0.4, 0.2, 0.11, 0.004],
      [0.435, 0.196, 0.1, -0.004], [0.46, 0.17, 0.088, -0.008], [0.48, 0.12, 0.075, -0.008], [0.5, 0.08, 0.065, -0.006], [0.515, 0.066, 0.06, -0.004],
    ], 2.7, 36, false, false, torsoDisp), chest, torsoW);
    // hem band and zip move with the jacket
    skinned(dark, loftY([[-0.045, 0.173, 0.118, 0.004], [-0.015, 0.171, 0.117, 0.004]], 2.7, 36), chest, torsoW);
    skinned(dark, new THREE.BoxGeometry(0.01, 0.5, 0.012, 1, 12, 1).translate(0, 0.23, 0.127), chest, torsoW);
    mesh(new THREE.BoxGeometry(0.012, 0.022, 0.004).translate(0, 0.47, 0.134), metal, chest); // zip pull
    // collar
    skinned(jacket, tube([[0.045, 0.072], [0.02, 0.074], [0.0, 0.077], [-0.035, 0.082]], { seg: 24, sx: 1.05, sz: 0.95, capBottom: false }).translate(0, 0.53, -0.004), chest,
      (x, y) => { const k = 0.3 * sstep(0.51, 0.57, y + 0.53 - 0.53); return [[I(chest), 1 - k], [I(neck), k]]; });

    // ---- sleeves: one tube from a rounded deltoid down to the cuff
    const sleeveDisp = (y, a) => {
      const inner = (1 + Math.cos(a)) / 2;
      return 0.0028 * Math.sin(y * 180 + a * 1.5) * Math.exp(-(((y + 0.3) / 0.06) ** 2)) * (0.3 + inner)
        + 0.0022 * Math.sin(y * 240) * sstep(-0.44, -0.5, y)
        + 0.0012 * Math.sin(a * 3 + y * 22);
    };
    const sleeveProfile = [[0.045, 0.0], [0.04, 0.028], [0.028, 0.046], [0.01, 0.055], [-0.02, 0.058], [-0.07, 0.058], [-0.16, 0.056], [-0.26, 0.051],
      [-0.29, 0.05], [-0.31, 0.05], [-0.35, 0.049], [-0.45, 0.044], [-0.51, 0.043], [-0.525, 0.047], [-0.54, 0.047], [-0.542, 0.028]];
    for (const A of [this.armL, this.armR]) {
      skinned(jacket, tube(sleeveProfile, { seg: 22, sz: 1.04, step: 0.012, disp: sleeveDisp }), A.up, (x, y) => {
        const sh = 0.5 * sstep(-0.07, 0.05, y), el = sstep(-0.25, -0.33, y);
        return [[I(chest), sh], [I(A.up), (1 - el) * (1 - sh)], [I(A.lo), el]];
      });
    }

    // ---- neck (skin): base follows the chest, top follows the head
    skinned(skin, tube([[0.11, 0.047], [0.08, 0.048], [0.05, 0.05], [0.0, 0.054], [-0.02, 0.058]], { seg: 20, sz: 1.08, capBottom: false }), neck,
      (x, y) => { const c = 0.6 * sstep(0.03, -0.02, y); return [[I(chest), c], [I(neck), 1 - c]]; });

    // build the skinned meshes in the bind pose
    this.root.updateMatrixWorld(true);
    const skel = new THREE.Skeleton(bones);
    const wp = new THREE.Vector3();
    for (const [mat, list] of parts) {
      const geos = list.map(({ g, b }) => { b.getWorldPosition(wp); return prep(g.translate(wp.x, wp.y, wp.z)); });
      const merged = mergeGeometries(geos, false);
      const sm = new THREE.SkinnedMesh(merged, mat);
      sm.castShadow = true; sm.receiveShadow = true; sm.frustumCulled = false;
      this.root.add(sm);
      sm.bind(skel);
    }

    // ---- head: sculpted face with painted skin, eyes with lids, grown hair
    const HR = 0.1;
    this.eyes = []; this.lids = [];
    mesh(sculptedHead(HR), face, head);
    for (const sx of [-1, 1]) {
      const ear = new ROUND.SphereGeometry(0.026, 14, 10); ear.scale(0.32, 1.25, 0.78); ear.rotateY(sx * 0.3); ear.rotateX(-0.12);
      mesh(ear.translate(sx * 0.087, 0.0, -0.005), skin, head);
      const ex = sx * 0.031, ey = 0.011, ez = 0.071;
      const eye = mesh(new ROUND.SphereGeometry(0.0125, 24, 16), eyeM, head);
      eye.position.set(ex, ey, ez); this.eyes.push(eye);
      // upper lid (blinks) with a lash line under its edge, lower lid
      const lid = new THREE.Group(); lid.position.set(ex, ey, ez); head.add(lid); this.lids.push(lid);
      const up = (r, len, m) => mesh(new ROUND.SphereGeometry(r, 20, 10, 0, TAU, 0, len).rotateX(0.62), m, lid);
      up(0.0136, Math.PI * 0.235, lash);
      up(0.014, Math.PI * 0.215, skin);
      mesh(new ROUND.SphereGeometry(0.0136, 20, 8, 0, TAU, Math.PI * 0.82, Math.PI * 0.18).rotateX(-0.45).translate(ex, ey, ez), skin, head);
    }
    mesh(hairGeometry(HR), hairM, head);

    // ---- hands (rigid on the wrists) and sneakers (rigid on the ankles)
    const hand = (side) => {
      const ps = [];
      const palm = new ROUND.CapsuleGeometry(0.03, 0.04, 4, 12); palm.scale(0.62, 1, 1.15); palm.translate(0, -0.05, 0);
      ps.push(palm);
      ps.push(new ROUND.CylinderGeometry(0.024, 0.026, 0.04, 12).translate(0, -0.005, 0));
      for (let f = 0; f < 4; f++) {
        const fl = [0.052, 0.06, 0.057, 0.046][f];
        const fg = new ROUND.CapsuleGeometry(0.0085, fl, 3, 8);
        fg.translate(0, -fl / 2, 0); fg.rotateX(0.35);
        fg.translate(side * 0.004, -0.095, -0.025 + f * 0.017);
        ps.push(fg);
      }
      const th = new ROUND.CapsuleGeometry(0.01, 0.04, 3, 8);
      th.translate(0, -0.02, 0); th.rotateX(0.6); th.rotateZ(side * -0.35);
      th.translate(side * -0.012, -0.045, 0.035);
      ps.push(th);
      return mergeGeometries(ps.map((g) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; }), false);
    };
    mesh(hand(1), skin, this.armL.end);
    mesh(hand(-1), skin, this.armR.end);
    for (const L of [this.legL, this.legR]) {
      mesh(loftZ([[-0.065, 0.032, -0.012, -0.07], [-0.04, 0.042, 0.005, -0.07], [0.02, 0.047, -0.005, -0.07], [0.09, 0.048, -0.035, -0.07], [0.15, 0.04, -0.045, -0.07], [0.185, 0.022, -0.055, -0.068]]), shoeM, L.end);
      mesh(loftZ([[-0.072, 0.036, -0.06, -0.09], [0.0, 0.05, -0.06, -0.09], [0.1, 0.053, -0.06, -0.09], [0.19, 0.03, -0.062, -0.088]]), sole, L.end);
      mesh(new THREE.BoxGeometry(0.05, 0.05, 0.02).rotateX(-0.4).translate(0, 0.005, 0.03), shoeM, L.end);
      for (let k = 0; k < 4; k++) mesh(new THREE.BoxGeometry(0.036, 0.004, 0.006).translate(0, -0.005 - k * 0.011, 0.045 + k * 0.016).rotateX(-0.35), sole, L.end); // laces
    }

    // smooth shading and soft textures, against the game's blocky defaults
    this.root.traverse((o) => {
      if (!o.material) return;
      Object.defineProperty(o.material, 'flatShading', { value: false, writable: true, configurable: true });
      for (const k of ['map', 'bumpMap']) if (o.material[k]) Object.defineProperty(o.material[k], 'magFilter', { value: THREE.LinearFilter, writable: true, configurable: true });
    });

    this.phase = 0;
    this.tumble = 0;
    this.sit = 0; // 0 standing .. 1 seated in a car
    this.gsit = 0; // 0 standing .. 1 sitting on the ground
    this.punch = 0; // 0 none, else 0..1 through a right jab
    this.swim = 0; // 0..1 swimming
    this.ov = null; // keyframed pose override (getting in / out of a car)
    this._sp = 0; this._acc = 0; this._yaw = null; this._turn = 0;
    this._land = 0; this._airW = 0; this._wasAir = false; this._lastVy = 0; this._blink = 2;
  }

  // chunky box person on the same skeleton, so every pose and animation still works
  _initBlocky(opts) {
    const bone = (parent, x, y, z) => { const b = new THREE.Bone(); b.position.set(x, y, z); parent.add(b); return b; };
    this.root = new THREE.Group();
    const body = bone(this.root, 0, 0.95, 0), chest = bone(body, 0, 0.06, 0), neck = bone(chest, 0, 0.5, 0), head = bone(neck, 0, 0.128, 0.014);
    const chain = (parent, x, y, l1, l2) => { const up = bone(parent, x, y, 0); const lo = bone(up, 0, -l1, 0); const end = bone(lo, 0, -l2, 0); return { up, lo, end }; };
    this.legL = chain(body, 0.095, -0.06, 0.45, 0.35);
    this.legR = chain(body, -0.095, -0.06, 0.45, 0.35);
    this.armL = chain(chest, 0.21, 0.42, 0.29, 0.25);
    this.armR = chain(chest, -0.21, 0.42, 0.29, 0.25);
    Object.assign(this, { body, chest, neck, head });
    const M = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });
    const top = M(opts.jacket || '#b01e30'), pants = M(opts.pants || '#2d3e5c'), shoe = M(opts.shoes || '#2a2d33');
    const SK = ['#f0c8a0', '#e0ac82', '#c68a62', '#a56b45', '#7a4a2e'], HR = ['#1c1410', '#2b1d12', '#4a3020', '#101010', '#6b4a2a'];
    const skin = M(SK[Math.floor(Math.random() * SK.length)]), hair = M(HR[Math.floor(Math.random() * HR.length)]), dark = M('#14161a');
    const baseTop = top.color.clone(), basePants = pants.color.clone();
    this.outfit = (t, p) => { if (t) top.color.set(t); else top.color.copy(baseTop); if (p) pants.color.set(p); else pants.color.copy(basePants); };
    const add = (parent, m, w, h, d, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
    add(body, pants, 0.38, 0.2, 0.22, 0, -0.06, 0);
    add(chest, top, 0.42, 0.56, 0.25, 0, 0.24, 0);
    add(head, skin, 0.27, 0.27, 0.27, 0, 0.04, 0);
    add(head, hair, 0.29, 0.1, 0.29, 0, 0.19, -0.005);
    add(head, hair, 0.29, 0.2, 0.08, 0, 0.1, -0.11);
    add(head, dark, 0.05, 0.05, 0.02, 0.06, 0.06, 0.137);
    add(head, dark, 0.05, 0.05, 0.02, -0.06, 0.06, 0.137);
    for (const L of [this.legL, this.legR]) {
      add(L.up, pants, 0.16, 0.46, 0.18, 0, -0.22, 0);
      add(L.lo, pants, 0.15, 0.36, 0.17, 0, -0.17, 0);
      add(L.end, shoe, 0.16, 0.09, 0.27, 0, 0.0, 0.05);
    }
    for (const A of [this.armL, this.armR]) {
      add(A.up, top, 0.13, 0.3, 0.13, 0, -0.14, 0);
      add(A.lo, top, 0.115, 0.17, 0.115, 0, -0.085, 0);
      add(A.lo, skin, 0.105, 0.1, 0.105, 0, -0.2, 0);
    }
    this.eyes = []; this.lids = [];
    this.phase = 0; this.tumble = 0; this.sit = 0; this.gsit = 0; this.punch = 0; this.swim = 0; this.ov = null;
    this._sp = 0; this._acc = 0; this._yaw = null; this._turn = 0;
    this._land = 0; this._airW = 0; this._wasAir = false; this._lastVy = 0; this._blink = 2;
  }

  // speed m/s, airborne, t seconds, vy vertical speed; tumble 0..1 lying down, sit 0..1 seated
  animate(dt, speed, air, t, vy = 0) {
    dt = Math.min(Math.max(dt, 0), 0.05);
    const D = DEG;
    // ---- smoothed inputs: acceleration, turn rate, landing impact, airborne weight
    const acc = dt > 0 ? (speed - this._sp) / dt : 0;
    this._sp = speed;
    this._acc += (clamp(acc, -15, 15) - this._acc) * Math.min(1, dt * 4);
    const yaw = this.root.rotation.y;
    let dyaw = this._yaw === null ? 0 : yaw - this._yaw;
    while (dyaw > Math.PI) dyaw -= TAU;
    while (dyaw < -Math.PI) dyaw += TAU;
    this._yaw = yaw;
    this._turn += ((dt > 0 ? dyaw / dt : 0) - this._turn) * Math.min(1, dt * 5);
    if (this._wasAir && !air) this._land = clamp(-this._lastVy / 9, 0.3, 1);
    this._wasAir = air;
    if (air) this._lastVy = vy;
    this._land = Math.max(0, this._land - dt * 2.6);
    this._airW += ((air ? 1 : 0) - this._airW) * Math.min(1, dt * 10);
    const airW = this._airW, land = this._land * this._land * (3 - 2 * this._land);

    // ---- gait: cadence and stride from speed, walk/run blend
    const runW = sstep(2.6, 3.8, speed);
    const move = sstep(0.05, 0.7, speed);
    const idle = 1 - move;
    const f = lerp(0.55 + 0.27 * speed, 1.15 + 0.075 * speed, runW); // cycles per second
    if (!air && speed > 0.05) this.phase += TAU * f * dt;
    const c = this.phase / TAU, ph = this.phase;
    const stride = speed / f;
    const sW = clamp((0.6 * stride) / 0.65, 0.3, 1.6), sR = clamp((0.3 * stride) / 0.69, 0.5, 1.5);
    const leg = (cc) => {
      const Fw = 10 + (WALK_HIP(cc) - 10) * sW, Kw = WALK_KNEE(cc) * (0.6 + 0.4 * Math.min(1, sW)), Pw = WALK_FOOT(cc) * Math.min(1, sW);
      const Fr = 10 + (RUN_HIP(cc) - 10) * sR, Kr = RUN_KNEE(cc) * (0.85 + 0.15 * Math.min(1.2, sR)), Pr = RUN_FOOT(cc);
      return [lerp(Fw, Fr, runW) * move * D, lerp(Kw, Kr, runW) * move * D, lerp(Pw, Pr, runW) * move * D];
    };
    let [FL, KL, PL] = leg(c), [FR, KR, PR] = leg(c + 0.5);
    // relaxed stance: weight drifts from leg to leg, the free knee softens
    const wsh = Math.sin(t * 0.31) * 0.7 + Math.sin(t * 0.13 + 1) * 0.3;
    KL += idle * 8 * D * Math.max(0, -wsh); FL += idle * 3 * D * Math.max(0, -wsh);
    KR += idle * 8 * D * Math.max(0, wsh); FR += idle * 3 * D * Math.max(0, wsh);
    // airborne: reach on take-off, tuck at the top, legs reach down to land
    if (airW > 0.001) {
      const a = sstep(3, -3, vy);
      const mixA = (v, target) => v + (target - v) * airW;
      FL = mixA(FL, lerp(40, 28, a) * D); KL = mixA(KL, lerp(75, 30, a) * D); PL = mixA(PL, lerp(15, 0, a) * D);
      FR = mixA(FR, lerp(-5, 12, a) * D); KR = mixA(KR, lerp(45, 22, a) * D); PR = mixA(PR, lerp(30, 5, a) * D);
    }
    // landing: knees and hips absorb the impact
    FL += land * 32 * D; FR += land * 28 * D; KL += land * 55 * D; KR += land * 50 * D;
    // ankles: keep the requested foot pitch (heel strike, roll, toe-off)
    const legs = [[this.legL, FL, KL, PL], [this.legR, FR, KR, PR]];
    for (const [L, F, K, P] of legs) {
      L.up.rotation.set(-F, 0, 0);
      L.lo.rotation.set(K, 0, 0);
      L.end.rotation.set(P + F - K, 0, 0);
    }
    // hips sit as high as the longer leg allows, so the planted foot stays on the ground
    const reach = (F, K, P) => 0.45 * Math.cos(F) + 0.35 * Math.cos(F - K) + (P > 0 ? 0.09 * Math.cos(P) + 0.17 * Math.sin(P) : 0.09 * Math.cos(P) + 0.07 * Math.sin(-P));
    let h = Math.max(reach(FL, KL, PL), reach(FR, KR, PR));
    h += runW * move * 0.055 * (0.5 - 0.5 * Math.cos(2 * TAU * (c - 0.175))); // flight phase
    h = lerp(h, 0.89 - land * 0.0, airW);

    // ---- pelvis and torso
    const wk = move * (1 - runW) * Math.min(1, sW), rn = move * runW;
    const breathe = Math.sin(t * 1.6) * (0.6 + 0.4 * runW * move + 0.6 * land);
    const body = this.body, chest = this.chest, neck = this.neck;
    body.rotation.y = -(0.1 * wk + 0.07 * rn) * Math.cos(ph);
    let roll = (0.05 * wk + 0.03 * rn) * Math.sin(ph + 0.6) + idle * wsh * 0.035;
    roll += clamp(-this._turn * speed * 0.025, -0.3, 0.3) * (1 - airW);
    body.rotation.z = roll;
    body.position.x = (0.018 * wk + 0.008 * rn) * Math.sin(ph + 0.6) + idle * wsh * 0.018;
    body.position.z = 0;
    let lean = 0.045 * wk + 0.17 * rn + clamp(this._acc * 0.02, -0.12, 0.16) * (1 - airW) + 0.28 * land + airW * lerp(0.15, 0.02, sstep(3, -3, vy));
    body.rotation.x = lean;
    body.position.y = h + 0.06 + breathe * 0.002;
    chest.rotation.set(0.02 * idle + 0.03 * rn, (0.18 * wk + 0.22 * rn) * Math.cos(ph), -roll * 0.65);
    chest.scale.set(1 + breathe * 0.004, 1, 1 + breathe * 0.007);
    // head stays level and looks ahead; idle glances around
    const look = idle * (0.38 * Math.sin(t * 0.17) * Math.sin(t * 0.071 + 2) + 0.12 * Math.sin(t * 0.53));
    neck.rotation.set(-lean * 0.65 - chest.rotation.x + idle * 0.07 * Math.sin(t * 0.23) + land * 0.1,
      -(body.rotation.y + chest.rotation.y) * 0.9 + look, -(roll + chest.rotation.z) * 0.85);
    for (const e of this.eyes) { e.rotation.y = look * 0.6; e.rotation.x = 0; }
    // blinks every few seconds
    this._blink -= dt;
    if (this._blink < -0.14) this._blink = 2 + Math.random() * 3.5;
    const b = this._blink < 0 ? Math.sin((-this._blink / 0.14) * Math.PI) : 0;
    for (const l of this.lids) l.rotation.x = 0.95 * b;

    // ---- arms swing against the legs; elbows bend more when running
    const aw = lerp(0.3 * Math.min(1.3, sW), 0.75, runW) * move;
    // runners swing the arm further back than forward and keep the hand near the chest
    const fwd = (a) => (a > 0 ? a * (1 - 0.4 * runW) : a);
    let aL = fwd(-aw * Math.cos(ph - 0.35)), aR = fwd(aw * Math.cos(ph - 0.35));
    let eL = lerp(0.2, 1.5, runW * move) + Math.max(0, aL) * lerp(0.45, 0.15, runW) - Math.max(0, -aL) * 0.25 * runW + idle * 0.12;
    let eR = lerp(0.2, 1.5, runW * move) + Math.max(0, aR) * lerp(0.45, 0.15, runW) - Math.max(0, -aR) * 0.25 * runW + idle * 0.12;
    let abL = 0.07 + rn * 0.06, abR = 0.07 + rn * 0.06;
    let crossL = rn * 0.12 * Math.max(0, aL), crossR = rn * 0.12 * Math.max(0, aR);
    if (airW > 0.001) {
      const a = sstep(3, -3, vy);
      // arms drive upward on take-off, then open out for balance on the way down
      aL += (lerp(1.9, 0.3, a) - aL) * airW; aR += (lerp(1.7, 0.2, a) - aR) * airW;
      eL += (lerp(0.45, 0.35, a) - eL) * airW; eR += (lerp(0.5, 0.35, a) - eR) * airW;
      abL += lerp(0.15, 0.75, a) * airW; abR += lerp(0.15, 0.75, a) * airW;
    }
    aL += land * 0.45; aR += land * 0.4; eL += land * 0.4; eR += land * 0.4;
    this.armL.up.rotation.set(-aL, crossL, abL);
    this.armR.up.rotation.set(-aR, -crossR, -abR);
    this.armL.lo.rotation.set(-eL, 0, 0);
    this.armR.lo.rotation.set(-eR, 0, 0);
    this.armL.end.rotation.set(0.1 + rn * 0.2, 0, 0);
    this.armR.end.rotation.set(0.1 + rn * 0.2, 0, 0);

    // ---- a right jab: fist up by the chin, punch straight out, back to guard
    if (this.punch > 0) {
      const u = this.punch, e = Math.sin(Math.min(1, u * 1.6) * Math.PI * 0.5) * (u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4);
      const w = Math.min(1, Math.sin(u * Math.PI) * 3);
      const mx = (o, x, y, z) => { o.rotation.x += (x - o.rotation.x) * w; o.rotation.y += (y - o.rotation.y) * w; o.rotation.z += (z - o.rotation.z) * w; };
      mx(this.armR.up, -0.55 - 1.0 * e, 0.25 * e, -0.15);
      mx(this.armR.lo, -1.9 * (1 - e) - 0.05, 0, 0);
      mx(this.armL.up, -0.75, -0.3, 0.2);
      mx(this.armL.lo, -1.9, 0, 0);
      chest.rotation.y += (0.45 * e - 0.1) * w;
      body.rotation.x += 0.08 * e * w;
    }

    // ---- knocked over: thrown onto the back, limbs flailing on the way down
    const k1 = this.tumble;
    if (k1 > 0.01) {
      const fl = Math.sin(Math.PI * k1) * 0.5;
      body.rotation.x = lerp(body.rotation.x, -1.45, k1);
      body.position.y = lerp(body.position.y, 0.2, k1);
      this.armL.up.rotation.z = lerp(abL, 1.3, k1) + fl * Math.sin(t * 11);
      this.armR.up.rotation.z = lerp(-abR, -1.3, k1) - fl * Math.sin(t * 9 + 1);
      this.armL.up.rotation.x = lerp(this.armL.up.rotation.x, -0.4, k1); this.armR.up.rotation.x = lerp(this.armR.up.rotation.x, -0.2, k1);
      this.legL.up.rotation.z = k1 * 0.3; this.legR.up.rotation.z = -k1 * 0.3;
      this.legL.up.rotation.x = lerp(this.legL.up.rotation.x, -0.3, k1) + fl * Math.sin(t * 8);
      this.legR.up.rotation.x = lerp(this.legR.up.rotation.x, -0.1, k1) - fl * Math.sin(t * 7);
      this.legL.lo.rotation.x = lerp(this.legL.lo.rotation.x, 0.4, k1); this.legR.lo.rotation.x = lerp(this.legR.lo.rotation.x, 0.2, k1);
      neck.rotation.x = lerp(neck.rotation.x, 0.4, k1);
    }

    // ---- seated (getting in / out of the car): thighs forward, knees bent, hands on the wheel
    const k = this.sit;
    if (k > 0.001) {
      const mix = (o, v) => { o.rotation.x += (v - o.rotation.x) * k; };
      mix(this.legL.up, -1.45); mix(this.legR.up, -1.45);
      mix(this.legL.lo, 1.45); mix(this.legR.lo, 1.45);
      mix(this.legL.end, 0); mix(this.legR.end, 0);
      mix(this.armL.up, -1.0); mix(this.armR.up, -1.0);
      mix(this.armL.lo, -0.7); mix(this.armR.lo, -0.7);
      for (const o of [this.armL.up, this.armR.up, this.legL.up, this.legR.up]) { o.rotation.y *= 1 - k; o.rotation.z *= 1 - k; }
      body.rotation.x += (-0.12 - body.rotation.x) * k;
      body.rotation.z *= 1 - k; body.position.x *= 1 - k;
      body.rotation.y *= 1 - k; chest.rotation.y *= 1 - k; neck.rotation.y *= 1 - k;
      body.position.y += (0.5 - body.position.y) * k;
    }

    // ---- sitting on the ground: legs out in front, knees up a little, hands on the knees
    const gk = this.gsit;
    if (gk > 0.001) {
      const mix = (o, v) => { o.rotation.x += (v - o.rotation.x) * gk; o.rotation.y *= 1 - gk; o.rotation.z *= 1 - gk; };
      mix(this.legL.up, -1.15); mix(this.legR.up, -1.3);
      mix(this.legL.lo, 1.0); mix(this.legR.lo, 0.65);
      mix(this.legL.end, 0.2); mix(this.legR.end, 0.5);
      mix(this.armL.up, -0.75); mix(this.armR.up, -0.7);
      mix(this.armL.lo, -0.45); mix(this.armR.lo, -0.5);
      body.rotation.x += (-0.12 - body.rotation.x) * gk;
      body.rotation.z *= 1 - gk; body.position.x *= 1 - gk;
      body.rotation.y *= 1 - gk; chest.rotation.y *= 1 - gk;
      body.position.y += (0.17 - body.position.y) * gk;
    }

    // ---- swimming, badly: a panicky doggy paddle, head craned up out of the water
    const sw = this.swim || 0;
    if (sw > 0.01) {
      const s = t * 5.2, mx = (o, ax, v) => { o.rotation[ax] += (v - o.rotation[ax]) * sw; };
      mx(body, 'x', 0.55 + Math.sin(s * 0.5) * 0.08); mx(body, 'z', Math.sin(s * 0.5) * 0.12); mx(body, 'y', 0);
      mx(this.armL.up, 'x', -1.7 + Math.sin(s) * 0.9); mx(this.armR.up, 'x', -1.7 + Math.sin(s + Math.PI) * 0.9);
      mx(this.armL.up, 'z', 0.55 + Math.cos(s) * 0.3); mx(this.armR.up, 'z', -0.55 + Math.cos(s) * 0.3);
      mx(this.armL.up, 'y', 0); mx(this.armR.up, 'y', 0);
      mx(this.armL.lo, 'x', -0.7 - Math.max(0, Math.cos(s)) * 0.9); mx(this.armR.lo, 'x', -0.7 - Math.max(0, -Math.cos(s)) * 0.9);
      mx(this.legL.up, 'x', -0.35 + Math.sin(s * 1.7) * 0.45); mx(this.legR.up, 'x', -0.35 - Math.sin(s * 1.7) * 0.45);
      mx(this.legL.up, 'z', 0.15); mx(this.legR.up, 'z', -0.15);
      mx(this.legL.lo, 'x', 0.6 + Math.max(0, Math.sin(s * 1.7)) * 0.5); mx(this.legR.lo, 'x', 0.6 + Math.max(0, -Math.sin(s * 1.7)) * 0.5);
      mx(chest, 'y', Math.sin(s) * 0.15);
      mx(neck, 'x', -0.85); mx(neck, 'y', 0);
    }

    // ---- keyframed pose (getting in / out of a car): see carSeq.js.
    // ov = { side, wL, wU, hip, lean, look, legD, legO, armD, armO }; side 1
    // means the door-side limbs are the left ones.
    const O = this.ov;
    if (O) {
      const D = O.side >= 0, legs = D ? [[this.legL, O.legD, 1], [this.legR, O.legO, -1]] : [[this.legR, O.legD, -1], [this.legL, O.legO, 1]];
      const arms = D ? [[this.armL, O.armD, 1], [this.armR, O.armO, -1]] : [[this.armR, O.armD, -1], [this.armL, O.armO, 1]];
      const mx = (o, ax, v, w) => { o.rotation[ax] += (v - o.rotation[ax]) * w; };
      const wL = O.wL, wU = O.wU;
      if (wL > 0.001) {
        for (const [L, [F, K, P, A], sg] of legs) {
          mx(L.up, 'x', -F, wL); mx(L.up, 'y', 0, wL); mx(L.up, 'z', sg * A, wL);
          mx(L.lo, 'x', K, wL); mx(L.end, 'x', P + F - K, wL);
        }
        body.position.y += (O.hip - body.position.y) * wL;
        body.position.x *= 1 - wL;
        body.rotation.z *= 1 - wL; body.rotation.y *= 1 - wL;
      }
      if (wU > 0.001) {
        for (const [A, [R, Ab, E], sg] of arms) {
          mx(A.up, 'x', -R, wU); mx(A.up, 'y', 0, wU); mx(A.up, 'z', sg * Ab, wU);
          mx(A.lo, 'x', -E, wU); mx(A.end, 'x', 0.1, wU);
        }
        body.rotation.x += (O.lean - body.rotation.x) * Math.max(wL, wU * 0.5);
        chest.rotation.y *= 1 - wU;
        neck.rotation.y += ((D ? 1 : -1) * O.look - neck.rotation.y) * wU;
        neck.rotation.x += (-body.rotation.x * 0.6 - neck.rotation.x) * wU;
      }
    }
  }
}

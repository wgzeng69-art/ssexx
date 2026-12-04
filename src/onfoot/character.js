import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Procedural person (~1.77 m): tapered limbs lathed from anatomical profiles,
// a lofted torso, sculpted head, hands with fingers and sneakers. Jointed so
// we can animate walk, run, jump, idle, sitting and a tumble when hit by a car.
//
// Hierarchy: root (feet) > body (hip pivot) > pelvis, legs, chest (waist pivot)
// > torso, neck > head, arms. Limbs: { up, lo, end } pivot groups.

const sstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// Revolve a [y, r] profile (y going down from the joint) around Y; sx/sz squash
// the cross-section into an ellipse.
function lathe(profile, sx = 1, sz = 1, segs = 14) {
  // LatheGeometry wants the outline bottom-to-top for outward-facing triangles
  const pts = profile.map(([y, r]) => new THREE.Vector2(Math.max(r, 1e-4), y)).sort((a, b) => a.y - b.y);
  const g = new THREE.LatheGeometry(pts, segs);
  g.scale(sx, 1, sz);
  g.computeVertexNormals();
  return g;
}

// Loft elliptical (super-elliptic) rings: sections [y, halfW, halfD, zOff].
function loftY(sections, n = 2.6, ring = 22, capTop = false, capBot = false) {
  const pos = [], uv = [], idx = [];
  sections.forEach(([y, hw, hd, zo], i) => {
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      pos.push(hw * Math.sign(s) * Math.pow(Math.abs(s), 2 / n), y, zo + hd * Math.sign(c) * Math.pow(Math.abs(c), 2 / n));
      uv.push(k / ring * 3, y * 6);
    }
    if (i > 0) for (let k = 0; k < ring; k++) {
      const a = (i - 1) * (ring + 1) + k, b = a + 1, cc = a + ring + 1, d = cc + 1;
      idx.push(a, b, cc, b, d, cc);
    }
  });
  const capAt = (i, up) => {
    const [y, , , zo] = sections[i];
    const ci = pos.length / 3;
    pos.push(0, y, zo); uv.push(0.5, y * 6);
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
      const a = (k / ring) * Math.PI * 2;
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

const clean = (g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k); return n; };
const mergeAll = (list) => mergeGeometries(list.map(clean), false);

let _fabric = null;
function fabricTexture() {
  if (_fabric) return _fabric;
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // twill weave + fibre noise
    const w = ((x + y) % 4 < 2 ? 0.62 : 0.4) + (Math.random() - 0.5) * 0.25;
    const v = Math.max(0, Math.min(255, w * 255));
    const i = (y * S + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  _fabric = new THREE.CanvasTexture(c);
  _fabric.wrapS = _fabric.wrapT = THREE.RepeatWrapping;
  _fabric.repeat.set(6, 6);
  return _fabric;
}

function sculptedHead(R) {
  const g = new THREE.SphereGeometry(R, 44, 34);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) / R, y = p.getY(i) / R, z = p.getZ(i) / R;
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
    // nose: bridge to tip
    const nx = x / 0.14, ny = (y + 0.12) / 0.32;
    z += 0.15 * Math.exp(-(nx * nx + ny * ny)) * front * (1 + 0.35 * sstep(0.1, -0.3, y));
    // brow ridge and eye sockets
    z += 0.04 * Math.exp(-(((y - 0.24) / 0.08) ** 2)) * front * Math.exp(-((x / 0.55) ** 2));
    for (const ex of [-0.33, 0.33]) z -= 0.05 * Math.exp(-(((x - ex) / 0.15) ** 2) - (((y - 0.1) / 0.1) ** 2)) * front;
    // cheekbones
    for (const ex of [-0.45, 0.45]) z += 0.025 * Math.exp(-(((x - ex) / 0.2) ** 2) - (((y + 0.08) / 0.15) ** 2)) * front;
    p.setXYZ(i, x * R, y * R, z * R);
  }
  g.computeVertexNormals();
  return g;
}

export class Character {
  constructor(opts = {}) {
    const fab = fabricTexture();
    const jacket = new THREE.MeshPhysicalMaterial({ color: opts.jacket || '#b81f32', roughness: 0.78, bumpMap: fab, bumpScale: 0.6, sheen: 0.5, sheenRoughness: 0.6, sheenColor: '#ff8a8a' });
    const jeans = new THREE.MeshPhysicalMaterial({ color: opts.pants || '#2d3e5c', roughness: 0.85, bumpMap: fab, bumpScale: 0.9, sheen: 0.4, sheenColor: '#8fa6c8' });
    const skin = new THREE.MeshPhysicalMaterial({ color: opts.skin || '#c18e6a', roughness: 0.52, sheen: 0.35, sheenRoughness: 0.5, sheenColor: '#ff9c7a' });
    const hairM = new THREE.MeshStandardMaterial({ color: opts.hair || '#1e1611', roughness: 0.55, bumpMap: fab, bumpScale: 1.5 });
    const dark = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.6 });
    const sole = new THREE.MeshStandardMaterial({ color: '#ececec', roughness: 0.7 });
    const shoeM = new THREE.MeshStandardMaterial({ color: opts.shoes || '#2a2d33', roughness: 0.6 });
    const eyeW = new THREE.MeshStandardMaterial({ color: '#f2efe9', roughness: 0.25 });
    const iris = new THREE.MeshStandardMaterial({ color: '#2b1d14', roughness: 0.15 });
    const lips = new THREE.MeshStandardMaterial({ color: '#9a5a50', roughness: 0.5 });
    const metal = new THREE.MeshStandardMaterial({ color: '#b8bcc2', roughness: 0.3, metalness: 1 });
    const mesh = (g, m, parent) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };

    this.root = new THREE.Group();
    const body = new THREE.Group(); // hip pivot (lean / tumble)
    body.position.y = 0.95;
    this.root.add(body);
    this.body = body;

    // ---- pelvis + belt
    mesh(loftY([[-0.17, 0.11, 0.08, 0], [-0.1, 0.158, 0.105, 0], [-0.02, 0.168, 0.112, 0.005], [0.07, 0.158, 0.105, 0.005]], 2.4, 22, false, true), jeans, body);
    mesh(loftY([[0.035, 0.162, 0.109, 0.005], [0.07, 0.161, 0.108, 0.005]], 2.4), dark, body);
    mesh(new THREE.BoxGeometry(0.05, 0.035, 0.01).translate(0, 0.052, 0.116), metal, body);

    // ---- chest (waist pivot) with lofted jacket torso
    const chest = new THREE.Group();
    chest.position.y = 0.06;
    body.add(chest);
    this.chest = chest;
    mesh(loftY([
      [-0.04, 0.17, 0.115, 0.004], [0.06, 0.158, 0.106, 0.004], [0.18, 0.168, 0.112, 0.012],
      [0.28, 0.182, 0.12, 0.016], [0.35, 0.19, 0.118, 0.012], [0.4, 0.186, 0.11, 0.004],
      [0.44, 0.165, 0.098, -0.004], [0.47, 0.13, 0.085, -0.008], [0.495, 0.09, 0.07, -0.006], [0.51, 0.066, 0.06, -0.004],
    ], 2.7, 26), jacket, chest);
    // collar, zip, hem band, chest pocket flap
    mesh(lathe([[0.04, 0.072], [0.0, 0.076], [-0.035, 0.08]], 1.05, 0.95, 18).translate(0, 0.53, -0.004), jacket, chest);
    mesh(new THREE.BoxGeometry(0.012, 0.5, 0.012).translate(0, 0.23, 0.127), dark, chest);
    mesh(loftY([[-0.045, 0.173, 0.118, 0.004], [-0.015, 0.171, 0.117, 0.004]], 2.7, 26), dark, chest);

    // ---- neck + head
    const neck = new THREE.Group();
    neck.position.y = 0.5;
    chest.add(neck);
    this.neck = neck;
    mesh(lathe([[0.1, 0.048], [0.05, 0.05], [0.0, 0.054], [-0.02, 0.058]], 1, 1.05, 14), skin, neck);
    const head = new THREE.Group();
    head.position.set(0, 0.128, 0.014);
    neck.add(head);
    const HR = 0.1;
    mesh(sculptedHead(HR), skin, head);
    // ears
    for (const sx of [-1, 1]) {
      const ear = new THREE.SphereGeometry(0.026, 10, 8); ear.scale(0.35, 1.25, 0.8);
      mesh(ear.translate(sx * 0.087, 0.0, -0.005), skin, head);
    }
    // eyes, brows, mouth
    for (const sx of [-1, 1]) {
      mesh(new THREE.SphereGeometry(0.0125, 12, 10).translate(sx * 0.031, 0.011, 0.072), eyeW, head);
      mesh(new THREE.SphereGeometry(0.0068, 10, 8).translate(sx * 0.031, 0.011, 0.0815), iris, head);
      mesh(new THREE.BoxGeometry(0.032, 0.006, 0.008).rotateZ(sx * 0.1).translate(sx * 0.032, 0.031, 0.085), hairM, head);
    }
    mesh(new THREE.CapsuleGeometry(0.005, 0.03, 3, 6).rotateZ(Math.PI / 2).translate(0, -0.052, 0.087), lips, head);
    // hair: a cap over the skull, short at the back and sides
    const hairG = new THREE.SphereGeometry(HR * 1.07, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.52);
    hairG.scale(0.9, 1.12, 1.06);
    hairG.rotateX(-0.38);
    mesh(hairG.translate(0, 0.012, -0.012), hairM, head);
    this.head = head;

    // ---- limbs: up (shoulder/hip) > lo (elbow/knee) > end (wrist/ankle)
    const limb = (parent, x, y, gUp, matU, lenU, gLo, matL, lenL, endG, endMat, wrapLo) => {
      const up = new THREE.Group(); up.position.set(x, y, 0); parent.add(up);
      mesh(gUp, matU, up);
      const lo = new THREE.Group(); lo.position.y = -lenU; up.add(lo);
      mesh(gLo, matL, lo);
      if (wrapLo) mesh(wrapLo[0], wrapLo[1], lo);
      const end = new THREE.Group(); end.position.y = -lenL; lo.add(end);
      for (const [g, m] of endG) mesh(g, m, end);
      return { up, lo, end };
    };
    // legs: jeans over anatomical thigh / calf, sneakers
    const thigh = lathe([[0.03, 0.08], [0, 0.092], [-0.08, 0.094], [-0.2, 0.084], [-0.33, 0.068], [-0.42, 0.058], [-0.45, 0.056]], 1, 1.08);
    const shin = lathe([[0.02, 0.058], [-0.04, 0.056], [-0.12, 0.06], [-0.2, 0.056], [-0.32, 0.05], [-0.38, 0.052], [-0.4, 0.054], [-0.405, 0.03]], 1, 1.06);
    const shoe = () => {
      const upper = loftZ([[-0.065, 0.032, -0.012, -0.07], [-0.04, 0.042, 0.005, -0.07], [0.02, 0.047, -0.005, -0.07], [0.09, 0.048, -0.035, -0.07], [0.15, 0.04, -0.045, -0.07], [0.185, 0.022, -0.055, -0.068]]);
      const so = loftZ([[-0.072, 0.036, -0.06, -0.09], [0.0, 0.05, -0.06, -0.09], [0.1, 0.053, -0.06, -0.09], [0.19, 0.03, -0.062, -0.088]]);
      const tongue = new THREE.BoxGeometry(0.05, 0.05, 0.02).rotateX(-0.4).translate(0, 0.005, 0.03);
      return [[upper, shoeM], [so, sole], [tongue, shoeM]];
    };
    this.legL = limb(body, 0.095, -0.06, thigh, jeans, 0.45, shin, jeans, 0.41, shoe());
    this.legR = limb(body, -0.095, -0.06, thigh, jeans, 0.45, shin, jeans, 0.41, shoe());
    for (const L of [this.legL, this.legR]) L.end.position.y = -0.35; // ankle 9 cm up: sole on the ground

    // arms: jacket sleeves, cuffs, skin wrists and articulated hands
    const upperArm = lathe([[0.0, 0.058], [-0.06, 0.06], [-0.16, 0.056], [-0.26, 0.052], [-0.3, 0.05]], 1, 1.05);
    const foreArm = lathe([[0.02, 0.05], [-0.06, 0.05], [-0.16, 0.044], [-0.22, 0.043], [-0.235, 0.046], [-0.25, 0.046], [-0.252, 0.03]], 1.08, 1);
    const hand = (side) => {
      const parts = [];
      const palm = new THREE.CapsuleGeometry(0.03, 0.04, 4, 10); palm.scale(0.62, 1, 1.15); palm.translate(0, -0.05, 0);
      parts.push(palm);
      parts.push(new THREE.CylinderGeometry(0.024, 0.026, 0.04, 10).translate(0, -0.005, 0)); // wrist
      for (let f = 0; f < 4; f++) {
        const fl = [0.052, 0.06, 0.057, 0.046][f];
        const fg = new THREE.CapsuleGeometry(0.0085, fl, 3, 6);
        fg.translate(0, -fl / 2, 0); fg.rotateX(0.35); // slight natural curl
        fg.translate(side * 0.004, -0.095, -0.025 + f * 0.017);
        parts.push(fg);
      }
      const th = new THREE.CapsuleGeometry(0.01, 0.04, 3, 6);
      th.translate(0, -0.02, 0); th.rotateX(0.6); th.rotateZ(side * -0.35);
      th.translate(side * -0.012, -0.045, 0.035);
      parts.push(th);
      return mergeAll(parts);
    };
    for (const sx of [-1, 1]) {
      const d = new THREE.SphereGeometry(0.06, 16, 12); d.scale(1.05, 0.9, 1.1);
      mesh(d.translate(sx * 0.2, 0.405, -0.002), jacket, chest);
    }
    this.armL = limb(chest, 0.218, 0.425, upperArm, jacket, 0.29, foreArm, jacket, 0.25, [[hand(1), skin]]);
    this.armR = limb(chest, -0.218, 0.425, upperArm, jacket, 0.29, foreArm, jacket, 0.25, [[hand(-1), skin]]);

    this.phase = 0;
    this.tumble = 0;
    this.sit = 0; // 0 standing .. 1 seated in a car
  }

  // speed m/s, airborne, dt; tumble 0..1 lying down
  animate(dt, speed, air, t) {
    const run = Math.min(1, Math.max(0, (speed - 2.5) / 3));
    const moving = Math.min(1, speed / 1.2);
    this.phase += dt * (speed > 0.2 ? 4 + speed * 1.45 : 0);
    const ph = this.phase;
    const amp = (0.42 + run * 0.5) * moving;
    const s = Math.sin(ph), c = Math.cos(ph);
    // legs (positive thigh value = swung forward)
    let lT = s * amp, rT = -s * amp;
    let lK = Math.max(0, -c) * (0.55 + run * 1.0) * moving + 0.06 + Math.max(0, s) * 0.12 * moving;
    let rK = Math.max(0, c) * (0.55 + run * 1.0) * moving + 0.06 + Math.max(0, -s) * 0.12 * moving;
    // arms swing opposite the legs, elbows bend more when running
    let aL = -s * amp * (0.75 + run * 0.3), aR = s * amp * (0.75 + run * 0.3);
    let elbowL = 0.18 + run * 1.25 + Math.max(0, aL) * 0.25, elbowR = 0.18 + run * 1.25 + Math.max(0, aR) * 0.25;
    let lean = run * 0.2 * moving + 0.03 * moving;
    // idle: breathing and a slow weight shift
    const idle = 1 - moving;
    const breathe = Math.sin(t * 1.7) * 0.008 * idle;
    const shift = Math.sin(t * 0.45) * idle;
    if (air) { lT = 0.5; rT = -0.25; lK = 1.1; rK = 0.5; aL = 1.0; aR = 0.8; elbowL = elbowR = 0.7; lean = 0.08; }

    this.legL.up.rotation.x = -lT; this.legR.up.rotation.x = -rT;
    this.legL.lo.rotation.x = lK; this.legR.lo.rotation.x = rK;
    // ankles keep the sole roughly flat, with heel strike and toe-off
    const ankle = (L, thighF, knee) => { L.end.rotation.x = (thighF - knee) * 0.9 + (air ? 0.3 : 0) + Math.max(0, -thighF) * 0.45 * moving - Math.max(0, thighF) * 0.18 * moving; };
    ankle(this.legL, lT, lK); ankle(this.legR, rT, rK);
    this.armL.up.rotation.x = -aL; this.armR.up.rotation.x = -aR;
    this.armL.up.rotation.z = 0.1 + run * 0.08; this.armR.up.rotation.z = -0.1 - run * 0.08;
    this.armL.lo.rotation.x = -elbowL; this.armR.lo.rotation.x = -elbowR;
    this.armL.end.rotation.x = 0.1; this.armR.end.rotation.x = 0.1;
    // hips twist and sway with the stride, shoulders counter-rotate, head stays steady
    this.body.rotation.y = s * 0.09 * moving;
    this.body.rotation.z = c * 0.035 * moving * (1 - run * 0.5) + shift * 0.02;
    this.chest.rotation.y = -s * 0.16 * moving * (1 + run * 0.4);
    this.chest.rotation.z = -c * 0.03 * moving - shift * 0.015;
    this.chest.rotation.x = 0;
    this.chest.scale.set(1 + breathe * 0.6, 1, 1 + breathe);
    this.neck.rotation.y = -(this.body.rotation.y + this.chest.rotation.y) * 0.85;
    this.neck.rotation.z = -(this.body.rotation.z + this.chest.rotation.z) * 0.8;
    this.body.rotation.x = lean + this.tumble * -1.45;
    this.body.position.x = shift * 0.012;
    this.body.position.y = 0.95 - this.tumble * 0.75 + (Math.abs(c) - 0.6) * 0.035 * moving * (1 + run) + breathe * 0.5;
    if (this.tumble > 0.01) { // sprawled
      const k = this.tumble;
      this.armL.up.rotation.z = 0.1 + k * 1.2; this.armR.up.rotation.z = -0.1 - k * 1.2;
      this.legL.up.rotation.z = k * 0.3; this.legR.up.rotation.z = -k * 0.3;
    } else { this.legL.up.rotation.z = 0; this.legR.up.rotation.z = 0; }
    this.neck.rotation.x = -lean * 0.7;
    // seated (getting in / out of the car): thighs forward, knees bent, hands on the wheel
    const k = this.sit;
    if (k > 0.001) {
      const mix = (o, v) => { o.rotation.x += (v - o.rotation.x) * k; };
      mix(this.legL.up, -1.45); mix(this.legR.up, -1.45);
      mix(this.legL.lo, 1.45); mix(this.legR.lo, 1.45);
      mix(this.legL.end, 0); mix(this.legR.end, 0);
      mix(this.armL.up, -1.0); mix(this.armR.up, -1.0);
      mix(this.armL.lo, -0.7); mix(this.armR.lo, -0.7);
      this.body.rotation.x += (-0.12 - this.body.rotation.x) * k;
      this.body.rotation.y *= 1 - k; this.chest.rotation.y *= 1 - k; this.neck.rotation.y *= 1 - k;
      this.body.position.y += (0.5 - this.body.position.y) * k;
    }
  }
}

// The person model made in Blender (tools/blender/avatar.py, anims.py): a skinned
// body in jacket, jeans and sneakers, or a guard's uniform, with motion-captured
// walk, run and idle. MakeHuman base body (CC0), CMU motion capture.
import * as THREE from 'three';
import meta from '../assets/person/person.json';
import anims from '../assets/person/anims.json';
import binUrl from '../assets/person/person.bin?url';
import colUrl from '../assets/person/person_col.webp?url';
import nrmUrl from '../assets/person/person_nrm.webp?url';
import femMeta from '../assets/person/female.json';
import femBinUrl from '../assets/person/female.bin?url';
import femColUrl from '../assets/person/female_col.webp?url';
import femNrmUrl from '../assets/person/female_nrm.webp?url';

const bytes = (b64) => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a.buffer; };
// the single-file build inlines assets as data: URLs, which can't be fetched on the artifact page
const load = (url) => (url.startsWith('data:') ? Promise.resolve(bytes(url.slice(url.indexOf(',') + 1))) : fetch(url).then((r) => r.arrayBuffer()));

const PARTS = { player: ['skin', 'eyeL', 'eyeR', 'hair', 'locks', 'top', 'pants', 'shoes', 'sole'], guard: ['skin', 'eyeL', 'eyeR', 'hair', 'top', 'pants', 'shoes', 'sole', 'cap', 'gear'] };
PARTS.female = [...PARTS.player, 'long'];
const BODY = { male: { meta, bin: binUrl, col: colUrl, nrm: nrmUrl, kinds: ['player', 'guard'] }, female: { meta: femMeta, bin: femBinUrl, col: femColUrl, nrm: femNrmUrl, kinds: ['female'] } };
const geo = {}, tex = {};
const geometry = (body) => (geo[body] ||= load(BODY[body].bin).then((buf) => {
  const { off, lo, hi, n, groups } = BODY[body].meta, view = (k, T) => new T(buf, off[k][0], off[k][1]);
  const q = view('pos', Uint16Array), pos = new Float32Array(n * 3), uv = view('uv', Uint16Array);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = lo[a] + (hi[a] - lo[a]) * q[i * 3 + a] / 65535;
  const all = view('idx', Uint16Array), out = {};
  for (const kind of BODY[body].kinds) {
    const keep = PARTS[kind];
    const g = new THREE.BufferGeometry(), idx = [];
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
    g.setAttribute('normal', new THREE.BufferAttribute(view('nrm', Int8Array), 3, true));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(view('si', Uint8Array), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(view('sw', Uint8Array), 4, true));
    // four materials: body and hair, top, trousers, shoes
    for (const [m, names] of [[0, ['skin', 'eyeL', 'eyeR', 'hair', 'locks', 'cap', 'gear', ...(kind === 'guard' ? [] : ['sole'])]], [1, ['top']], [2, ['pants']], [3, ['shoes', ...(kind === 'guard' ? ['sole'] : [])]]]) {
      const st = idx.length;
      for (const [nm, a, c] of groups) if (names.includes(nm) && keep.includes(nm)) for (let i = a; i < a + c; i++) idx.push(all[i]);
      g.addGroup(st, idx.length - st, m);
    }
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
    out[kind] = g;
  }
  return out;
}));
function textures(body) {
  if (tex[body]) return tex[body];
  const t = (url, srgb) => { const m = new THREE.TextureLoader().load(url); m.flipY = true; m.anisotropy = 4; if (srgb) m.colorSpace = THREE.SRGBColorSpace; return m; };
  return (tex[body] = { map: t(BODY[body].col, true), normalMap: t(BODY[body].nrm, false) });
}

export const DIM = { thigh: meta.bones.thighL[1] - meta.bones.shinL[1], shin: meta.bones.shinL[1] - meta.bones.footL[1], foot: meta.bones.footL[1], up: 0.06 };

// gives `c` (a Character) its bones and, once loaded, its skin
export function buildPerson(c, opts) {
  const body = opts.female ? 'female' : 'male', J = BODY[body].meta.bones, B = {}, root = (c.root = new THREE.Group());
  const at = (k) => (k === 'body' ? [0, J.thighL[1] + DIM.up, J.thighL[2]] : J[k]);
  const PAR = { chest: 'body', neck: 'chest', head: 'neck', armL: 'chest', foreL: 'armL', handL: 'foreL', armR: 'chest', foreR: 'armR', handR: 'foreR', thighL: 'body', shinL: 'thighL', footL: 'shinL', toeL: 'footL', thighR: 'body', shinR: 'thighR', footR: 'shinR', toeR: 'footR' };
  const order = Object.keys(J);
  for (const k of order) {
    const b = (B[k] = new THREE.Bone()), p = at(k), q = PAR[k] ? at(PAR[k]) : [0, 0, 0];
    b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); (PAR[k] ? B[PAR[k]] : root).add(b);
  }
  const inv = order.map((k) => { const p = at(k); return new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]); });
  c.B = B; c.body = B.body; c.chest = B.chest; c.neck = B.neck; c.head = B.head;
  c.legL = { up: B.thighL, lo: B.shinL, end: B.footL }; c.legR = { up: B.thighR, lo: B.shinR, end: B.footR };
  c.armL = { up: B.armL, lo: B.foreL, end: B.handL }; c.armR = { up: B.armR, lo: B.foreR, end: B.handR };
  c.eyes = []; c.lids = []; c.dim = DIM; c.clips = anims; c.relaxed = !opts.guard;
  const { map, normalMap } = textures(body), base = [opts.jacket || '#b3202f', opts.pants || '#40557d', opts.shoes || '#34373d'];
  const mats = [null, ...base].map((col) => {
    const m = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.82, color: col || '#ffffff' });
    Object.defineProperty(m, 'flatShading', { value: false, writable: true, configurable: true }); // smooth, unlike the world
    return m;
  });
  mats[0].roughness = 0.62;
  c.outfit = (top, pants) => { mats[1].color.set(top || base[0]); mats[2].color.set(pants || base[1]); };
  geometry(body).then((g) => {
    const mesh = (c.mesh = new THREE.SkinnedMesh(g[opts.female ? 'female' : opts.guard ? 'guard' : 'player'], mats));
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    root.add(mesh); mesh.bind(new THREE.Skeleton(order.map((k) => B[k]), inv), new THREE.Matrix4());
    c.ready = true;
  }).catch((e) => console.warn('person model failed to load', e));
}

// ---- motion capture
const Q = {};
for (const k of ['walk', 'run', 'idle']) Q[k] = new Int16Array(bytes(anims[k].q));
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion(), v = new THREE.Vector3();
const sample = (out, k, bone, x) => {
  const { n } = anims[k], a = Q[k], N = anims.bones.length * 4, i = Math.floor(x * n) % n, j = (i + 1) % n, u = x * n - Math.floor(x * n);
  out.fromArray(a, i * N + bone * 4).normalize(); qc.fromArray(a, j * N + bone * 4).normalize(); return out.slerp(qc, u);
};
const curve = (arr, x) => { const n = arr.length, i = Math.floor(x * n) % n, u = x * n - Math.floor(x * n); return arr[i] + (arr[(i + 1) % n] - arr[i]) * u; };

// mixes the clips over the pose already set (weight w); c is the gait cycle, 0 = left heel down
const eu = new THREE.Euler(), RELAX = { armL: [0.05, 0, 0.13], armR: [0.02, 0, -0.13], foreL: [-0.22, 0, -0.04], foreR: [-0.28, 0, 0.04], handL: [0, 0, 0], handR: [0, 0, 0] };
const X = new THREE.Vector3(1, 0, 0), qx = new THREE.Quaternion();
export function applyClips(ch, cyc, t, move, runW, w, speed = 0) {
  const c = ((cyc % 1) + 1) % 1, it = (t / anims.idle.dur) % 1;
  anims.bones.forEach((name, i) => {
    sample(qa, 'idle', i, it);
    const ease = ch.relaxed && RELAX[name]; // the player's arms hang; the captured stance has hands on hips
    if (ease) qa.setFromEuler(eu.set(ease[0] + Math.sin(t * 1.7) * 0.012, ease[1], ease[2]));
    if (move > 0.001) { if (runW < 0.999) sample(qb, 'walk', i, c); else qb.identity(); if (runW > 0.001) { const r = sample(new THREE.Quaternion(), 'run', i, c); if (runW >= 0.999) qb.copy(r); else qb.slerp(r, runW); } qa.slerp(qb, move); }
    // a sprint swings the thighs further than the captured jog
    if (runW > 0 && speed > 3.3 && name.startsWith('thigh')) { const a = 2 * Math.atan2(qa.x, qa.w); qa.premultiply(qx.setFromAxisAngle(X, (a + 0.2) * runW * Math.min(0.45, (speed - 3.3) * 0.14))); }
    ch.B[name].quaternion.slerp(qa, w);
  });
  // stand the lower foot on the ground (plus the lift of a running stride)
  const B = ch.B; let low = 9;
  for (const s of 'LR') {
    const f = B['foot' + s];
    for (const z of [-0.06, 0.13]) {
      v.set(0, -DIM.foot, z).applyQuaternion(f.quaternion).add(f.position).applyQuaternion(B['shin' + s].quaternion).add(B['shin' + s].position).applyQuaternion(B['thigh' + s].quaternion).add(B['thigh' + s].position).applyQuaternion(B.body.quaternion);
      low = Math.min(low, v.y);
    }
  }
  const lift = move * ((1 - runW) * Math.min(curve(anims.walk.lift, c), 0.02) + runW * curve(anims.run.lift, c));
  B.body.position.y += (lift - low - B.body.position.y) * w;
  B.body.position.x += (move * ((1 - runW) * curve(anims.walk.side, c) + runW * curve(anims.run.side, c)) - B.body.position.x) * w;
}
// cycles per second that keep the feet from sliding at this speed
export const cadence = (speed, runW) => { const w = speed / (anims.walk.stride * (0.62 + 0.38 * Math.min(1.25, speed / 1.32))), r = speed / (anims.run.stride * Math.max(0.8, 0.62 + 0.38 * speed / 3.23)); return w + (r - w) * runW; };

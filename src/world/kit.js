// The schools' building kit, modelled in Blender (tools/blender/school_kit.py):
// arcades, railings, windows, cornices and gates, a style for each school.
// Colours are slots, filled from the school's palette; soft shadows are baked in.
import * as THREE from 'three';
import meta from '../assets/kit/kit.json';
import binUrl from '../assets/kit/kit.bin?url';

let buf = null;
const inline = (b64) => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a.buffer; };
// the single-file build inlines the kit as a data: URL, which can't be fetched on the artifact page
if (binUrl.startsWith('data:')) buf = inline(binUrl.slice(binUrl.indexOf(',') + 1));
else fetch(binUrl).then((r) => r.arrayBuffer()).then((b) => { buf = b; });
export const kitReady = () => !!buf;

const STYLE = [[/^Assumption/, 'ac'], [/^La Salle/, 'ls'], [/^Xavier/, 'xs'], [/^Immaculate/, 'ic'], [/^Jubilee/, 'jc']];
export const styleOf = (name) => (STYLE.find(([re]) => re.test(name)) || [])[1] || null;

// after the palette's wall, trim and roof: steel, concrete, glass, white, wood, gold, stone, leaf, yellow
const FIXED = ['#3b3f45', '#a09c94', '#7f9caa', '#f4f2ec', '#8a5c34', '#d9ac45', '#d8cfbc', '#4a7d3c', '#e8b820'];
const read = (name) => { const e = meta[name]; return { n: e.n, p: new Int16Array(buf, ...e.p), q: new Int8Array(buf, ...e.q), c: new Uint8Array(buf, ...e.c), i: new Uint16Array(buf, ...e.i) }; };
const colours = (d, pal) => {
  const cs = [...pal, ...FIXED].map((h) => new THREE.Color(h)), out = new Float32Array(d.n * 3);
  for (let k = 0; k < d.n; k++) { const c = cs[d.c[k * 2]], a = d.c[k * 2 + 1] / 255; out[k * 3] = c.r * a; out[k * 3 + 1] = c.g * a; out[k * 3 + 2] = c.b * a; }
  return out;
};

export function kitGeometry(name, pal) {
  const d = read(name), g = new THREE.BufferGeometry(), pos = new Float32Array(d.n * 3);
  for (let k = 0; k < pos.length; k++) pos[k] = d.p[k] / 1000;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.q, 3, true));
  g.setAttribute('color', new THREE.BufferAttribute(colours(d, pal), 3));
  g.setIndex(new THREE.BufferAttribute(d.i, 1));
  return g;
}

let mat = null;
export function kitMaterial() {
  if (mat) return mat;
  mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  Object.defineProperty(mat, 'flatShading', { value: false, writable: true, configurable: true }); // round columns stay round
  return mat;
}

// a piece's matrix in the campus frame: `along` the wall, `into` the building.
// Where that would mirror the piece, it is turned round instead.
export function place(u, y, v, along, into, sx = 1) {
  const s = -along[1] * into[0] + along[0] * into[1] < 0 ? -1 : 1, X = new THREE.Vector3(along[0] * s, 0, along[1] * s);
  const Z = new THREE.Vector3(-X.z, 0, X.x); // square to the wall
  return new THREE.Matrix4().makeBasis(X.multiplyScalar(sx), new THREE.Vector3(0, 1, 0), Z).setPosition(u, y, v);
}

// pieces merged into one mesh (gates and lobbies, always drawn); these may be mirrored
export class KitMesh {
  constructor(pal) { this.pal = pal; this.P = []; this.N = []; this.C = []; this.i = []; }
  add(name, u, v, y, T, N) {
    const d = read(name), col = colours(d, this.pal), b = this.P.length / 3, mirror = -T[1] * N[0] + T[0] * N[1] < 0;
    for (let k = 0; k < d.n; k++) {
      const x = d.p[k * 3] / 1000, h = d.p[k * 3 + 1] / 1000, z = d.p[k * 3 + 2] / 1000, a = d.q[k * 3] / 127, e = d.q[k * 3 + 1] / 127, f = d.q[k * 3 + 2] / 127;
      this.P.push(u + T[0] * x + N[0] * z, y + h, v + T[1] * x + N[1] * z); this.N.push(T[0] * a + N[0] * f, e, T[1] * a + N[1] * f);
      this.C.push(col[k * 3], col[k * 3 + 1], col[k * 3 + 2]);
    }
    for (let k = 0; k < d.i.length; k += 3) this.i.push(b + d.i[k], b + d.i[k + (mirror ? 2 : 1)], b + d.i[k + (mirror ? 1 : 2)]);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setIndex(this.P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); g.computeBoundingSphere(); return g;
  }
}

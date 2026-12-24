import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Building details modelled in Blender (tools/blender/building_details.py):
// rooftop water tanks, wall AC units and balconies. Each model is flattened
// to one geometry with its material colours baked into vertex colours, so
// the city can draw thousands of them as a single instanced mesh.
export const DETAILS = { tank: null, ac: null, balcony: null, mat: null, laundry: null, pipe: null, cable: null, pole: null, clothMat: null, pipeMat: null, cableMat: null };

// Street clutter, built here rather than in Blender because they are a few boxes each.
// A box from (x0,y0,z0) to (x1,y1,z1) with flat normals and one colour.
function boxInto(out, x0, y0, z0, x1, y1, z1, col) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const F = [[1, 5, 6, 2, 1, 0, 0], [4, 0, 3, 7, -1, 0, 0], [3, 2, 6, 7, 0, 1, 0], [4, 5, 1, 0, 0, -1, 0], [5, 4, 7, 6, 0, 0, 1], [0, 1, 2, 3, 0, 0, -1]];
  for (const [a, b, c, d, nx, ny, nz] of F) {
    const A = v[a], B = v[b], C = v[c];
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], wx = C[0] - A[0], wy = C[1] - A[1], wz = C[2] - A[2];
    const flip = (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz < 0;
    for (const k of flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) { out.p.push(...v[k]); out.n.push(nx, ny, nz); out.c.push(...col); }
  }
}
function geoOf(out) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.c, 3));
  g.computeBoundingSphere();
  return g;
}
// laundry on a balcony (balcony space: wall at z = 0, outward +z, slab top near y = 0)
function laundryGeo() {
  const o = { p: [], n: [], c: [] };
  const cols = [[0.75, 0.12, 0.1], [0.9, 0.85, 0.75], [0.15, 0.3, 0.65], [0.95, 0.7, 0.1], [0.2, 0.55, 0.3], [0.85, 0.4, 0.6], [0.3, 0.3, 0.32], [0.95, 0.95, 0.95]];
  boxInto(o, -1.35, 1.93, 0.58, 1.35, 1.95, 0.6, [0.2, 0.2, 0.2]);
  let x = -1.25, k = 0;
  while (x < 1.1) {
    const w = 0.3 + ((k * 37) % 5) * 0.06, hh = 0.35 + ((k * 53) % 4) * 0.12;
    boxInto(o, x, 1.93 - hh, 0.585, x + w, 1.93, 0.595, cols[(k * 3) % cols.length]);
    x += w + 0.06 + ((k * 17) % 3) * 0.05; k++;
  }
  return geoOf(o);
}
// a downpipe, unit height
function pipeGeo() {
  const o = { p: [], n: [], c: [] };
  boxInto(o, -0.06, 0, -0.06, 0.06, 1, 0.06, [0.42, 0.43, 0.42]);
  return geoOf(o);
}
// a concrete utility pole with a crossarm and insulators, foot at y = 0
function poleGeo() {
  const o = { p: [], n: [], c: [] };
  const con = [0.55, 0.54, 0.5], arm = [0.3, 0.3, 0.3], ins = [0.75, 0.75, 0.7];
  boxInto(o, -0.13, 0, -0.13, 0.13, 9.2, 0.13, con);
  boxInto(o, -0.8, 8.2, -0.05, 0.8, 8.32, 0.05, arm);
  boxInto(o, -0.05, 8.2, -0.8, 0.05, 8.32, 0.8, arm);
  for (const [ix, iz] of [[-0.7, 0], [0.7, 0], [0, -0.7], [0, 0.7]]) boxInto(o, ix - 0.04, 8.32, iz - 0.04, ix + 0.04, 8.45, iz + 0.04, ins);
  boxInto(o, 0.13, 6.4, -0.25, 0.6, 7.1, 0.25, [0.42, 0.44, 0.43]); // transformer can
  return geoOf(o);
}
// a sagging bundle of cables along x from -0.5 to 0.5 (scaled to the facade width; sag stays in metres)
function cableGeo() {
  const o = { p: [], n: [], c: [] };
  const N = 18;
  for (let w = 0; w < 3; w++) {
    const sag = 0.4 + w * 0.22, dz = w * 0.09, dy = -w * 0.14;
    for (let i = 0; i < N; i++) {
      const xa = -0.5 + i / N, xb = xa + 1 / N, xm = (xa + xb) / 2;
      const ya = dy - sag * (1 - 4 * xa * xa), yb = dy - sag * (1 - 4 * xb * xb), r = 0.03;
      // four long sides of a sloped square tube from (xa, ya) to (xb, yb)
      const P = (x, y, sy, sz) => [x, y + sy * r, dz + sz * r];
      for (const [s1, s2, ny, nz] of [[[1, 1], [1, -1], 1, 0], [[-1, -1], [-1, 1], -1, 0], [[-1, 1], [1, 1], 0, 1], [[1, -1], [-1, -1], 0, -1]]) {
        const q = [P(xa, ya, ...s1), P(xb, yb, ...s1), P(xb, yb, ...s2), P(xa, ya, ...s2)];
        for (const k of [0, 1, 2, 0, 2, 3]) { o.p.push(...q[k]); o.n.push(0, ny, nz); o.c.push(0.05, 0.05, 0.05); }
      }
      void xm;
    }
  }
  return geoOf(o);
}

function flatten(scene) {
  const parts = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    const c = o.material.color || new THREE.Color(1, 1, 1);
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    parts.push({ p: g.attributes.position.array, nr: g.attributes.normal.array, col });
  });
  const N = parts.reduce((s, q) => s + q.p.length, 0);
  const P = new Float32Array(N), Nn = new Float32Array(N), C = new Float32Array(N);
  let off = 0;
  for (const q of parts) { P.set(q.p, off); Nn.set(q.nr, off); C.set(q.col, off); off += q.p.length; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
  geo.computeBoundingSphere();
  return geo;
}

let pending = null;
export function loadDetails() {
  if (pending) return pending;
  const L = new GLTFLoader();
  const one = (name) => L.loadAsync(`models/${name}.json`).then((g) => flatten(g.scene));
  pending = Promise.all([one('water_tank'), one('ac_unit'), one('balcony')]).then(([tank, ac, balcony]) => {
    Object.assign(DETAILS, {
      tank, ac, balcony, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.1 }),
      laundry: laundryGeo(), pipe: pipeGeo(), cable: cableGeo(), pole: poleGeo(),
      clothMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
      pipeMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }),
      cableMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }),
    });
    return DETAILS;
  });
  return pending;
}

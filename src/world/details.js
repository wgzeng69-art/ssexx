import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Building details modelled in Blender (tools/blender/building_details.py):
// rooftop water tanks, wall AC units and balconies. Each model is flattened
// to one geometry with its material colours baked into vertex colours, so
// the city can draw thousands of them as a single instanced mesh.
export const DETAILS = { tank: null, ac: null, balcony: null, mat: null };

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
    Object.assign(DETAILS, { tank, ac, balcony, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.1 }) });
    return DETAILS;
  });
  return pending;
}

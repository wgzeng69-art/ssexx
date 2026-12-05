import * as THREE from 'three';

// Body damage: impacts dent the panels around the point of contact (the
// mesh vertices are pushed in, so the dent stays where you hit), hard hits
// craze the glass, and a badly damaged car smokes and loses power.
const _inv = new THREE.Matrix4(), _p = new THREE.Vector3(), _d = new THREE.Vector3();

export function damageCar(car, wx, wy, wz, vn) {
  if (vn < 2.5 || !car.model || !car.model.body) return;
  if (car.dmgCool > 0) return;
  car.dmgCool = 0.12;
  car.damage = Math.min(1, (car.damage || 0) + Math.min(0.35, (vn - 2) * 0.014));
  const body = car.model.body;
  body.updateMatrixWorld(true);
  _inv.copy(body.matrixWorld).invert();
  _p.set(wx, wy, wz).applyMatrix4(_inv);
  // push toward the middle of the car, mostly horizontally
  _d.set(car.x - wx, 0, car.z - wz);
  if (_d.lengthSq() < 1e-4) _d.set(0, 0, 1);
  _d.normalize().transformDirection(_inv);
  _d.y = -0.15; _d.normalize();
  const R = Math.min(1.15, 0.45 + vn * 0.035);
  const depth = Math.min(0.2, vn * 0.011);
  body.traverse((m) => {
    if (!m.isMesh || !m.geometry || !m.geometry.attributes.position || m.userData.noDent) return;
    let g = m.geometry;
    // the mesh's position in body space (meshes sit directly in body here)
    const ox = m.position.x, oy = m.position.y, oz = m.position.z;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const bs = g.boundingSphere;
    if (Math.hypot(bs.center.x + ox - _p.x, bs.center.y + oy - _p.y, bs.center.z + oz - _p.z) > bs.radius + R) return;
    if (!m.userData.dmgOrig) {
      g = m.geometry = g.clone();
      m.userData.dmgOrig = Float32Array.from(g.attributes.position.array);
    }
    const P = g.attributes.position.array, O = m.userData.dmgOrig;
    let moved = false;
    for (let k = 0; k < P.length; k += 3) {
      const dx = P[k] + ox - _p.x, dy = P[k + 1] + oy - _p.y, dz = P[k + 2] + oz - _p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > R * R) continue;
      const f = 1 - Math.sqrt(d2) / R, a = depth * f * f * (0.8 + 0.4 * Math.sin(k * 12.9898));
      P[k] += _d.x * a; P[k + 1] += _d.y * a; P[k + 2] += _d.z * a;
      // never more than ~30 cm out of shape
      const ex = P[k] - O[k], ey = P[k + 1] - O[k + 1], ez = P[k + 2] - O[k + 2], e = Math.hypot(ex, ey, ez);
      if (e > 0.3) { const s = 0.3 / e; P[k] = O[k] + ex * s; P[k + 1] = O[k + 1] + ey * s; P[k + 2] = O[k + 2] + ez * s; }
      moved = true;
    }
    if (moved) {
      g.attributes.position.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
    }
  });
  // a hard hit crazes the glass
  if (vn > 9 && !car.glassBroken) {
    body.traverse((m) => {
      if (m.isMesh && m.material && m.material.transparent && m.material.opacity > 0.5 && m.material.isMeshPhysicalMaterial) {
        m.material.color.set('#4f5a60'); m.material.roughness = 0.55; m.material.opacity = 0.93;
      }
    });
    car.glassBroken = true;
  }
}

// back to factory shape
export function repairCar(car) {
  car.damage = 0;
  if (!car.model || !car.model.body) return;
  car.model.body.traverse((m) => {
    const O = m.userData && m.userData.dmgOrig;
    if (!O) return;
    m.geometry.attributes.position.array.set(O);
    m.geometry.attributes.position.needsUpdate = true;
    m.geometry.computeVertexNormals();
    m.geometry.computeBoundingSphere();
  });
  if (car.glassBroken) {
    car.glassBroken = false;
    if (car.model.applyStyle) car.model.applyStyle(car.model.style);
    body0(car);
  }
}

function body0(car) {
  car.model.body.traverse((m) => {
    if (m.isMesh && m.material && m.material.isMeshPhysicalMaterial && m.material.transparent && m.material.roughness === 0.55) {
      m.material.roughness = 0.08;
      if (!car.model.applyStyle) { m.material.color.set('#0b1016'); m.material.opacity = 0.86; }
    }
  });
}

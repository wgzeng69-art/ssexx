// School campuses (public/world/schools.json, from OpenStreetMap): loaded
// before the city streams in, so the real buildings inside a campus can be
// left out and the generated school (see schools.js) stands there instead.

const CELL = 200;
let list = null, pending = null;
const grid = new Map();

function decode(a, id) {
  const poly = [];
  let x = a[1], z = a[2];
  poly.push([x, z]);
  for (let i = 3; i < a.length; i += 2) { x += a[i]; z += a[i + 1]; poly.push([x, z]); }
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, cx = 0, cz = 0;
  for (const [px, pz] of poly) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); cx += px; cz += pz; }
  return { id, name: a[0] || 'Public School', poly, box: [x0, z0, x1, z1], cx: cx / poly.length, cz: cz / poly.length };
}

export function loadSchools() {
  if (!pending) {
    pending = fetch('world/schools.json').then((r) => (r.ok ? r.json() : [])).catch(() => []).then((a) => {
      list = a.map(decode);
      for (const s of list) {
        const [x0, z0, x1, z1] = s.box;
        for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
          const k = i * 100003 + j;
          let e = grid.get(k); if (!e) grid.set(k, (e = [])); e.push(s);
        }
      }
      return list;
    });
  }
  return pending;
}
export const schoolsReady = () => list !== null;
export const allSchools = () => list || [];

export function inPoly(pts, x, z) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// the campus at (x, z), if any
export function campusAt(x, z) {
  if (!list) return null;
  const e = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  if (!e) return null;
  for (const s of e) {
    const b = s.box;
    if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
    if (inPoly(s.poly, x, z)) return s;
  }
  return null;
}

// campuses whose box comes within r of (x, z)
export function campusesNear(x, z, r) {
  const out = new Set();
  if (!list) return out;
  for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
    const e = grid.get(i * 100003 + j);
    if (e) for (const s of e) out.add(s);
  }
  return out;
}

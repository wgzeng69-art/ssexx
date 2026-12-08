// Manila's airport (public/world/airport.json, from OpenStreetMap; see
// tools/airport_extract.py): the aerodrome fence, runways, taxiways, aprons,
// terminals, hangars, gates and aircraft stands. Loaded before the city
// streams in, so nothing generated (filler buildings, trees) lands on the
// airfield and the real terminal footprints are left to airport.js.
import { inPoly } from './schoolsData.js';

let data = null, pending = null;
let mask = null; // 4 m raster of the fence: 1 inside
const MR = 4;

function polyBox(p) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return [x0, z0, x1, z1];
}

// scanline fill of a polygon into a raster
function raster(p, box) {
  const W = Math.ceil((box[2] - box[0]) / MR) + 1, H = Math.ceil((box[3] - box[1]) / MR) + 1;
  const m = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) {
    const z = box[1] + (j + 0.5) * MR, xs = [];
    for (let i = 0, k = p.length - 1; i < p.length; k = i++) {
      const [xa, za] = p[i], [xb, zb] = p[k];
      if ((za > z) !== (zb > z)) xs.push(xa + (z - za) / (zb - za) * (xb - xa));
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const i0 = Math.max(0, Math.ceil((xs[q] - box[0]) / MR - 0.5)), i1 = Math.min(W - 1, Math.floor((xs[q + 1] - box[0]) / MR - 0.5));
      for (let i = i0; i <= i1; i++) m[j * W + i] = 1;
    }
  }
  return { m, W, H };
}

export function loadAirport() {
  if (!pending) {
    pending = fetch('world/airport.json').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
      if (!d || !d.fence) { data = { none: true }; return data; }
      data = d;
      d.box = polyBox(d.fence);
      d.cx = (d.box[0] + d.box[2]) / 2; d.cz = (d.box[1] + d.box[3]) / 2;
      mask = raster(d.fence, d.box);
      for (const t of d.terminals) {
        t.box = polyBox(t.p);
        let A = 0;
        for (let i = 0, k = t.p.length - 1; i < t.p.length; k = i++) A += t.p[k][0] * t.p[i][1] - t.p[i][0] * t.p[k][1];
        t.area = Math.abs(A) / 2;
      }
      return d;
    });
  }
  return pending;
}
export const airportReady = () => data !== null;
export const airport = () => (data && !data.none ? data : null);

// inside the airport fence?
export function inFence(x, z) {
  if (!mask) return false;
  const b = data.box, i = Math.floor((x - b[0]) / MR), j = Math.floor((z - b[1]) / MR);
  return i >= 0 && j >= 0 && i < mask.W && j < mask.H && mask.m[j * mask.W + i] === 1;
}

// the terminal building whose footprint holds (x, z), if any (pad metres of margin)
export function terminalAt(x, z, pad = 0) {
  if (!mask) return null;
  for (const t of data.terminals) {
    const b = t.box;
    if (x < b[0] - pad || x > b[2] + pad || z < b[1] - pad || z > b[3] + pad) continue;
    if (inPoly(t.p, x, z)) return t;
  }
  return null;
}

// the airfield on a 2D map whose transform maps world metres to pixels
export function drawAirport(g) {
  if (!data || data.none) return;
  const poly = (p) => { g.beginPath(); p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); g.closePath(); };
  const line = (p) => { g.beginPath(); p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); };
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.fillStyle = 'rgba(70,96,74,0.5)'; poly(data.fence); g.fill();
  g.fillStyle = 'rgba(150,152,158,0.75)'; for (const a of data.aprons) { poly(a); g.fill(); }
  g.strokeStyle = 'rgba(150,152,158,0.75)'; for (const t of data.taxiways) { g.lineWidth = Math.max(t.w, 14); line(t.p); g.stroke(); }
  g.strokeStyle = 'rgba(225,228,234,0.95)'; for (const r of data.runways) { g.lineWidth = Math.max(r.w, 30); g.lineCap = 'butt'; line(r.p); g.stroke(); }
  g.fillStyle = 'rgba(120,170,230,0.95)'; for (const t of data.terminals) { poly(t.p); g.fill(); }
  g.restore();
}

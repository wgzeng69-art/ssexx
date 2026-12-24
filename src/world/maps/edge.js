import { fbm, ridged, smoothstep, lerp } from '../../core/noise.js';

// The world beyond the streets: a land / sea / mountain raster (25 m cells)
// built from OpenStreetMap's coastline, Laguna de Bay, the reservoirs and
// fishponds, with open sea all round the metro and hills to the east.
// world/edge.png holds 0 = city land, 127 = water, 254 = mountain land, and
// covers the map's bounds plus 6 km on every side.
const M = 6000, R = 25;

export async function loadEdge(bounds) {
  const blob = await fetch('world/edge.png').then((r) => {
    if (!r.ok) throw new Error(`world/edge.png: ${r.status}`);
    return r.blob();
  });
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const W = bmp.width, H = bmp.height;
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  const px = g.getImageData(0, 0, W, H).data;
  bmp.close?.();
  // the outline of the playable land for the maps (blocky, GTA style)
  const coast = await fetch('world/coast.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const kind = new Uint8Array(W * H);
  for (let k = 0; k < W * H; k++) { const v = px[k * 4]; kind[k] = v < 64 ? 0 : v < 190 ? 1 : 2; }
  return makeEdge(kind, W, H, bounds[0] - M, bounds[1] - M, coast);
}

// chamfer distance (metres) from every cell to the nearest cell where src is set
function distance(W, H, src) {
  const BIG = 65000, A = R, D = Math.round(R * 1.414);
  const d = new Uint16Array(W * H);
  for (let k = 0; k < W * H; k++) d[k] = src(k) ? 0 : BIG;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i; let v = d[k];
    if (!v) continue;
    if (i > 0) v = Math.min(v, d[k - 1] + A);
    if (j > 0) {
      v = Math.min(v, d[k - W] + A);
      if (i > 0) v = Math.min(v, d[k - W - 1] + D);
      if (i < W - 1) v = Math.min(v, d[k - W + 1] + D);
    }
    d[k] = v;
  }
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    const k = j * W + i; let v = d[k];
    if (!v) continue;
    if (i < W - 1) v = Math.min(v, d[k + 1] + A);
    if (j < H - 1) {
      v = Math.min(v, d[k + W] + A);
      if (i < W - 1) v = Math.min(v, d[k + W + 1] + D);
      if (i > 0) v = Math.min(v, d[k + W - 1] + D);
    }
    d[k] = v;
  }
  return d;
}

function makeEdge(kind, W, H, X0, Z0, coast) {
  // signed distance to the shore: + on land, - on the water
  const toWater = distance(W, H, (k) => kind[k] === 1);
  const toLand = distance(W, H, (k) => kind[k] !== 1);
  const sd = new Int16Array(W * H);
  for (let k = 0; k < W * H; k++) sd[k] = kind[k] === 1 ? -Math.min(30000, toLand[k]) : Math.min(30000, toWater[k]);
  // how far into the hills from the last street
  const hill = distance(W, H, (k) => kind[k] === 0);
  for (let k = 0; k < W * H; k++) if (kind[k] !== 2) hill[k] = 0;
  const bil = (arr, x, z, out) => {
    const fx = (x - X0) / R, fz = (z - Z0) / R;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return out;
    const u = fx - i, v = fz - j, q = j * W + i;
    return lerp(lerp(arr[q], arr[q + 1], u), lerp(arr[q + W], arr[q + W + 1], u), v);
  };
  const shore = (x, z) => bil(sd, x, z, -3000);
  // a small picture of the sea and the hills for the minimap and the big map
  let img = null;
  const mapImage = () => {
    if (img) return img;
    const S = 4, w = Math.ceil(W / S), h = Math.ceil(H / S);
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = cv.getContext('2d'), id = g.createImageData(w, h), d = id.data;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = kind[Math.min(H - 1, j * S) * W + Math.min(W - 1, i * S)], q = (j * w + i) * 4;
      if (k === 1) { d[q] = 20; d[q + 1] = 23; d[q + 2] = 27; d[q + 3] = 255; } else if (k === 2) { d[q] = 42; d[q + 1] = 46; d[q + 2] = 52; d[q + 3] = 255; }
    }
    g.putImageData(id, 0, 0);
    img = cv;
    return img;
  };
  let path = null;
  const coastPath = () => {
    if (path || !coast || typeof Path2D === 'undefined') return path;
    path = new Path2D();
    for (const r of coast.rings) {
      for (let i = 0; i < r.length; i += 2) (i ? path.lineTo(r[i], r[i + 1]) : path.moveTo(r[i], r[i + 1]));
      path.closePath();
    }
    return path;
  };
  return {
    coastPath,
    x0: X0, z0: Z0, size: Math.max(W, H) * R, W, H, R, mapImage,
    shore,
    isSea: (x, z) => shore(x, z) < -3,
    // ground height for the city plain at `ground`
    height(x, z, ground) {
      const s = shore(x, z);
      if (s < 0) return lerp(-0.3, -9, smoothstep(0, 220, -s)) + fbm(x * 0.004, z * 0.004, 2) * 0.6; // sea floor
      let h = lerp(-0.3, ground, smoothstep(0, 45, s)); // beach up to street level
      const d = bil(hill, x, z, 0);
      if (d > 0) {
        // the hills east of Antipolo and San Mateo: rising from the last
        // street, falling away to the sea on their far side
        const up = smoothstep(0, 1900, d) * smoothstep(0, 900, s);
        const n = fbm(x * 0.0006 + 3, z * 0.0006, 4) * 0.5 + 0.5, rg = ridged(x * 0.0011, z * 0.0011, 4);
        h += up * (220 + 380 * n + 220 * rg) + smoothstep(0, 300, d) * smoothstep(0, 300, s) * fbm(x * 0.01, z * 0.01, 3) * 6;
      }
      return h;
    },
  };
}

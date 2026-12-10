// Place icons for the minimap and the full map: malls, schools, clothing and
// shoe stores (public/world/icons.json, from OpenStreetMap), the airport, the
// tuning shops, and the nearest gas station when the tank is low. Each is a
// map pin (round head, pointed tip on the spot) drawn upright in screen space
// even when the minimap is rotated; pins that would overlap are skipped.
// Every pin is rendered once per size into a small sprite, so they stay crisp
// and cost one drawImage each.

import { florenceToWorld } from '../world/florence.js';

export const ICON = { mall: 0, school: 1, clothes: 2, shoes: 3, airport: 4, tune: 5, gas: 6, house: 7 };
// the player's home: a unit in The Florence, pinned at its forecourt
export const HOUSE = (() => { const [x, z] = florenceToWorld(0, 12); return { x, z, name: 'House' }; })();
// [top, bottom] of each pin's gradient
const COL = [
  ['#ff7ab8', '#d6246f'], ['#5cb4ff', '#1f6fd1'], ['#3ee0c4', '#0f9a85'], ['#ffb25c', '#e0700f'],
  ['#7fc8ff', '#2b7bd6'], ['#c89bff', '#7a3fe0'], ['#ff6a6a', '#c81e2b'], ['#ffd45c', '#e8a30f'],
];
export const LEGEND = [[ICON.airport, 'Airport'], [ICON.mall, 'Mall'], [ICON.school, 'School'], [ICON.clothes, 'Clothing'], [ICON.shoes, 'Shoes'], [ICON.tune, 'Apex Tuning'], [ICON.gas, 'Gas (when low)'], [ICON.house, 'House']];
const MINOR = new Set([ICON.school, ICON.clothes, ICON.shoes]);

// glyphs on a 24-unit grid. Bag, cap, plane, wrench and pump are from Material Icons (Apache License 2.0);
// the shirt and the sneaker are drawn here.
const GLYPH = [
  'M19 6h-2c0-2.76-2.24-5-5-5S7 3.24 7 6H5c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-7-3c1.66 0 3 1.34 3 3H9c0-1.66 1.34-3 3-3zm0 10c-2.76 0-5-2.24-5-5h2c0 1.66 1.34 3 3 3s3-1.34 3-3h2c0 2.76-2.24 5-5 5z',
  'M5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82zM12 3L1 9l11 6 9-4.91V17h2V9L12 3z',
  'M8.5 3L2.5 6.2l2.2 4.3 2.3-1.1V21h10V9.4l2.3 1.1 2.2-4.3-6-3.2c-.4 1.7-1.8 2.8-3.5 2.8S8.9 4.7 8.5 3z',
  'M2 7.5h4.5l1.8 2.7c.3.4.7.6 1.2.7l5.2 1.1c4.2.9 7.3 2.4 7.3 5.3V18H2V7.5zM2 19.2h20.5V21H2z',
  'M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z',
  'M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z',
  'M19.77 7.23l.01-.01-3.72-3.72L15 4.56l2.11 2.11c-.94.36-1.61 1.26-1.61 2.33 0 1.38 1.12 2.5 2.5 2.5.36 0 .69-.08 1-.21v7.21c0 .55-.45 1-1 1s-1-.45-1-1V14c0-1.1-.9-2-2-2h-1V5c0-1.1-.9-2-2-2H6c-1.1 0-2 .9-2 2v16h10v-7.5h1.5v5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V9c0-.69-.28-1.32-.73-1.77zM12 10H6V5h6v5zm6 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z',
  'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
];
let paths = null;

let places = [];
let pending = null;
export function loadIcons() {
  if (!pending) pending = fetch('world/icons.json').then((r) => (r.ok ? r.json() : [])).then((a) => { places = a; }).catch(() => {});
  return pending;
}

// the outline of a pin whose head (radius r) is centred on (0, 0), tip at (0, 1.75r)
function pinPath(c, r) {
  const a = 0.62; // where the tail leaves the head
  const tip = r * 1.75;
  c.beginPath();
  c.arc(0, 0, r, Math.PI / 2 + a, Math.PI / 2 - a);
  c.quadraticCurveTo(r * 0.28, tip * 0.82, 0, tip);
  c.quadraticCurveTo(-r * 0.28, tip * 0.82, -r * Math.sin(a) * 1.0, r * Math.cos(a));
  c.closePath();
}

const sprites = new Map();
// a sprite of one icon: pin (with tail) or round badge, head radius r CSS px, at k device px per CSS px
function sprite(t, r, k, pin) {
  const key = t + '|' + r + '|' + k + '|' + (pin ? 1 : 0);
  let s = sprites.get(key);
  if (s) return s;
  if (!paths) paths = GLYPH.map((d) => new Path2D(d));
  const pad = 3, w = Math.ceil((r * 2 + pad * 2) * k), h = Math.ceil((r * (pin ? 2.75 : 2) + pad * 2 + 2) * k);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const c = cv.getContext('2d');
  c.scale(k, k);
  const cx = r + pad, cy = r + pad;
  c.translate(cx, cy);
  const shape = () => (pin ? pinPath(c, r) : (c.beginPath(), c.arc(0, 0, r, 0, Math.PI * 2)));
  // soft drop shadow
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 3 * k; c.shadowOffsetY = 1.2 * k;
  shape(); c.fillStyle = '#fff'; c.fill();
  c.restore();
  // white rim, then the coloured body inset by the rim
  const rim = Math.max(1.2, r * 0.14);
  c.save();
  c.translate(0, pin ? rim * 0.35 : 0);
  c.scale((r - rim) / r, (r - rim) / r);
  shape();
  const g = c.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, COL[t][0]); g.addColorStop(1, COL[t][1]);
  c.fillStyle = g; c.fill();
  // glossy highlight on the upper half of the head
  c.beginPath(); c.ellipse(0, -r * 0.42, r * 0.7, r * 0.42, 0, 0, Math.PI * 2);
  const hl = c.createLinearGradient(0, -r, 0, -r * 0.1);
  hl.addColorStop(0, 'rgba(255,255,255,0.35)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = hl; c.fill();
  c.restore();
  // the glyph, white with a faint dark edge so it reads on light colours
  const gs = (r * 1.3) / 24;
  c.save();
  c.translate(-12 * gs, -12 * gs); c.scale(gs, gs);
  c.shadowColor = 'rgba(0,0,0,0.35)'; c.shadowBlur = 1.5 * k; c.shadowOffsetY = 0.5 * k;
  c.fillStyle = '#fff'; c.fill(paths[t]);
  c.restore();
  s = { cv, ox: cx, oy: cy, w: w / k, h: h / k };
  sprites.set(key, s);
  return s;
}

// one round badge (no tail) centred on screen point (x, y)
export function badge(c, t, x, y, r) {
  const k = Math.hypot(c.getTransform().a, c.getTransform().b) || 1;
  const s = sprite(t, r, Math.min(3, Math.ceil(k * 2) / 2), false);
  c.drawImage(s.cv, x - s.ox, y - s.oy, s.w, s.h);
}

// All icons within `range` metres of (x, z), on a canvas whose current transform maps world -> screen.
// opts: { r: head radius px, minor: also schools / stores, tune: [{x, z}], gas: {x, z} | null,
//   clip: [cx, cy, radius] in CSS px, scale: device pixels per CSS px of the canvas }
export function drawIcons(c, x, z, range, opts) {
  const T = c.getTransform();
  const R = opts.r || 8;
  const k = opts.scale || 1;
  const pts = [];
  const add = (px, pz, t, pri) => {
    if (Math.abs(px - x) > range || Math.abs(pz - z) > range) return;
    pts.push([(T.a * px + T.c * pz + T.e) / k, (T.b * px + T.d * pz + T.f) / k, t, pri]);
  };
  if (opts.gas) add(opts.gas.x, opts.gas.z, ICON.gas, 0);
  add(HOUSE.x, HOUSE.z, ICON.house, 0.5); // always shown, wins any overlap
  for (const s of opts.tune || []) add(s.x, s.z, ICON.tune, 1);
  for (const p of places) {
    if (MINOR.has(p[2]) && !opts.minor) continue;
    add(p[0], p[1], p[2], p[2] === ICON.school ? 2.5 : MINOR.has(p[2]) ? 3 : 2); // schools win over stores
  }
  // most important first for the overlap test, but drawn back to front (lower on screen in front)
  pts.sort((a, b) => a[3] - b[3]);
  const placed = [];
  for (const p of pts) {
    const r = MINOR.has(p[2]) ? Math.round(R * 0.82) : R;
    const hx = p[0], hy = p[1] - r * 1.75; // the head sits above the spot
    if (opts.clip) { const [cx, cy, cr] = opts.clip; if (Math.hypot(hx - cx, hy - cy) > cr - r - 2) continue; }
    if (placed.some((q) => Math.abs(q[0] - hx) < (q[2] + r) * 0.95 && Math.abs(q[1] - hy) < (q[2] + r) * 1.05)) continue;
    placed.push([hx, hy, r, p[2]]);
  }
  // no school in view: a small school badge on the rim, pointing at the nearest one within 2 km
  let edge = null;
  if (opts.clip && opts.minor && !placed.some((q) => q[3] === ICON.school)) {
    let best = 2000, bp = null;
    for (const p of places) if (p[2] === ICON.school) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < best) { best = d; bp = p; } }
    if (bp) {
      const [cx, cy, cr] = opts.clip;
      const sx = (T.a * bp[0] + T.c * bp[1] + T.e) / k - cx, sy = (T.b * bp[0] + T.d * bp[1] + T.f) / k - cy, l = Math.hypot(sx, sy) || 1;
      const er = Math.round(R * 0.85), rr = cr - er - 3;
      edge = [cx + (sx / l) * rr, cy + (sy / l) * rr, er];
    }
  }
  placed.sort((a, b) => a[1] - b[1]);
  c.save();
  c.setTransform(k, 0, 0, k, 0, 0);
  const sk = Math.min(3, Math.ceil(k * 2) / 2);
  for (const [hx, hy, r, t] of placed) {
    const s = sprite(t, r, sk, true);
    c.drawImage(s.cv, hx - s.ox, hy - s.oy, s.w, s.h);
    if (t === ICON.house && opts.labels) {
      c.font = '700 12px system-ui, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.75)'; c.fillStyle = '#ffe9a8';
      c.strokeText('House', hx + r + 5, hy); c.fillText('House', hx + r + 5, hy);
    }
  }
  if (edge) { const s = sprite(ICON.school, edge[2], sk, false); c.drawImage(s.cv, edge[0] - s.ox, edge[1] - s.oy, s.w, s.h); }
  c.restore();
}

// the key, bottom-left of the full map
export function drawLegend(c, x, y) {
  const r = 9, row = 24, w = 156;
  c.save();
  c.fillStyle = 'rgba(8,12,18,0.8)';
  c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 1;
  c.beginPath(); c.roundRect(x, y - LEGEND.length * row - 14, w, LEGEND.length * row + 14, 10); c.fill(); c.stroke();
  c.font = '600 12px system-ui, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
  LEGEND.forEach(([t, name], i) => {
    const cy = y - (LEGEND.length - i) * row + 2;
    badge(c, t, x + 20, cy, r);
    c.fillStyle = 'rgba(235,238,245,0.95)'; c.fillText(name, x + 38, cy);
  });
  c.restore();
}

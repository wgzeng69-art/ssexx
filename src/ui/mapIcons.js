// Place icons for the minimap and the full map: malls, schools, clothing and
// shoe stores (public/world/icons.json, from OpenStreetMap), the tuning shops,
// and the nearest gas station when the tank is low. Icons are drawn upright
// in screen space even when the minimap is rotated, and ones that would
// overlap are skipped.

export const ICON = { mall: 0, school: 1, clothes: 2, shoes: 3, airport: 4, tune: 5, gas: 6 };
const COL = ['#ff5fa2', '#4aa3ff', '#2ed3b7', '#ffa24a', '#9fd3ff', '#b57cff', '#e5484d'];
export const LEGEND = [[ICON.airport, 'Airport'], [ICON.mall, 'Mall'], [ICON.school, 'School'], [ICON.clothes, 'Clothing'], [ICON.shoes, 'Shoes'], [ICON.tune, 'Apex Tuning'], [ICON.gas, 'Gas (when low)']];

let places = [];
let pending = null;
export function loadIcons() {
  if (!pending) pending = fetch('world/icons.json').then((r) => (r.ok ? r.json() : [])).then((a) => { places = a; }).catch(() => {});
  return pending;
}

// the white glyph of an icon, centred on (0, 0), about 2s across
function glyph(c, t, s) {
  c.fillStyle = '#fff'; c.strokeStyle = '#fff'; c.lineWidth = Math.max(1, s * 0.22); c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath();
  switch (t) {
    case ICON.mall: // shopping bag
      c.rect(-s * 0.6, -s * 0.25, s * 1.2, s * 0.95); c.fill();
      c.beginPath(); c.arc(0, -s * 0.25, s * 0.35, Math.PI, 0); c.stroke(); break;
    case ICON.school: // mortarboard
      c.moveTo(0, -s * 0.7); c.lineTo(s * 0.95, -s * 0.2); c.lineTo(0, s * 0.3); c.lineTo(-s * 0.95, -s * 0.2); c.closePath(); c.fill();
      c.beginPath(); c.rect(-s * 0.45, -s * 0.05, s * 0.9, s * 0.55); c.fill(); break;
    case ICON.clothes: // t-shirt
      c.moveTo(-s * 0.35, -s * 0.7); c.lineTo(-s * 0.95, -s * 0.35); c.lineTo(-s * 0.7, s * 0.05); c.lineTo(-s * 0.45, -s * 0.1); c.lineTo(-s * 0.45, s * 0.75);
      c.lineTo(s * 0.45, s * 0.75); c.lineTo(s * 0.45, -s * 0.1); c.lineTo(s * 0.7, s * 0.05); c.lineTo(s * 0.95, -s * 0.35); c.lineTo(s * 0.35, -s * 0.7);
      c.quadraticCurveTo(0, -s * 0.35, -s * 0.35, -s * 0.7); c.fill(); break;
    case ICON.shoes: // sneaker
      c.moveTo(-s * 0.85, s * 0.45); c.lineTo(-s * 0.85, -s * 0.55); c.lineTo(-s * 0.35, -s * 0.55); c.lineTo(-s * 0.1, -s * 0.1);
      c.lineTo(s * 0.6, s * 0.05); c.quadraticCurveTo(s * 0.95, s * 0.15, s * 0.9, s * 0.45); c.closePath(); c.fill(); break;
    case ICON.airport: // plane
      c.moveTo(0, -s * 0.9); c.lineTo(s * 0.12, -s * 0.2); c.lineTo(s * 0.9, s * 0.2); c.lineTo(s * 0.12, s * 0.1); c.lineTo(s * 0.1, s * 0.6);
      c.lineTo(s * 0.35, s * 0.85); c.lineTo(-s * 0.35, s * 0.85); c.lineTo(-s * 0.1, s * 0.6); c.lineTo(-s * 0.12, s * 0.1);
      c.lineTo(-s * 0.9, s * 0.2); c.lineTo(-s * 0.12, -s * 0.2); c.closePath(); c.fill(); break;
    case ICON.tune: // wrench
      c.save(); c.rotate(-Math.PI / 4);
      c.rect(-s * 0.14, -s * 0.2, s * 0.28, s * 1.05); c.fill();
      c.beginPath(); c.arc(0, -s * 0.45, s * 0.38, 0, Math.PI * 2); c.fill();
      c.globalCompositeOperation = 'destination-out';
      c.beginPath(); c.rect(-s * 0.12, -s * 0.95, s * 0.24, s * 0.45); c.fill();
      c.restore(); break;
    case ICON.gas: // fuel pump
      c.rect(-s * 0.6, -s * 0.7, s * 0.8, s * 1.4); c.fill();
      c.beginPath(); c.moveTo(s * 0.2, -s * 0.35); c.lineTo(s * 0.6, -s * 0.1); c.lineTo(s * 0.6, s * 0.5); c.stroke();
      c.fillStyle = COL[ICON.gas]; c.fillRect(-s * 0.45, -s * 0.55, s * 0.5, s * 0.35); break;
  }
}

// one round badge at screen point (x, y) of radius r
export function badge(c, t, x, y, r) {
  c.save();
  c.translate(x, y);
  c.fillStyle = 'rgba(0,0,0,0.55)';
  c.beginPath(); c.arc(0, r * 0.12, r + 1.5, 0, Math.PI * 2); c.fill();
  c.fillStyle = COL[t];
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1.2; c.stroke();
  // the glyph goes on a layer of its own so the wrench's cut-out doesn't punch through the badge
  glyph(c, t, r * 0.62);
  c.restore();
}

// All icons within `range` metres of (x, z), on a canvas whose current transform maps world -> screen.
// opts: { r: badge radius px, minor: also schools / stores, tune: [{x, z}], gas: {x, z} | null,
//   clip: [cx, cy, radius] in CSS px, scale: device pixels per CSS px of the canvas }
export function drawIcons(c, x, z, range, opts) {
  const T = c.getTransform();
  const r = opts.r || 8;
  const pts = [];
  const add = (px, pz, t, pri) => {
    if (Math.abs(px - x) > range || Math.abs(pz - z) > range) return;
    const sx = T.a * px + T.c * pz + T.e, sy = T.b * px + T.d * pz + T.f;
    pts.push([sx, sy, t, pri]);
  };
  if (opts.gas) add(opts.gas.x, opts.gas.z, ICON.gas, 0);
  for (const s of opts.tune || []) add(s.x, s.z, ICON.tune, 1);
  for (const p of places) {
    if (p[2] !== ICON.mall && p[2] !== ICON.airport && !opts.minor) continue;
    add(p[0], p[1], p[2], p[2] === ICON.mall || p[2] === ICON.airport ? 2 : 3);
  }
  pts.sort((a, b) => a[3] - b[3]);
  const placed = [];
  c.save();
  c.resetTransform();
  if (opts.scale) c.scale(opts.scale, opts.scale);
  const k = opts.scale || 1;
  for (const [sx0, sy0, t] of pts) {
    const sx = sx0 / k, sy = sy0 / k;
    if (opts.clip) { const [cx, cy, cr] = opts.clip; if (Math.hypot(sx - cx, sy - cy) > cr - r) continue; }
    if (placed.some(([px, py]) => Math.abs(px - sx) < r * 2.1 && Math.abs(py - sy) < r * 2.1)) continue;
    placed.push([sx, sy]);
    badge(c, t, sx, sy, r);
  }
  c.restore();
}

// the key, bottom-left of the full map
export function drawLegend(c, x, y) {
  const r = 9, row = 24, w = 150;
  c.save();
  c.fillStyle = 'rgba(8,12,18,0.78)';
  c.beginPath(); c.roundRect(x, y - LEGEND.length * row - 14, w, LEGEND.length * row + 14, 10); c.fill();
  c.font = '600 12px system-ui, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
  LEGEND.forEach(([t, name], i) => {
    const cy = y - (LEGEND.length - i) * row;
    badge(c, t, x + 18, cy, r);
    c.fillStyle = 'rgba(235,238,245,0.95)'; c.fillText(name, x + 34, cy);
  });
  c.restore();
}

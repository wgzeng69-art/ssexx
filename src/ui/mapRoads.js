// Streets for the minimap and the full map as vector paths, so they stay
// sharp at any zoom (the old way scaled up one 2048 px picture of the whole
// metro). The roads are cut into 1 km cells, one Path2D per road class per
// cell, and only the cells in view are stroked. Beyond the drivable network
// the map-only roads of public/world/outer.json carry the streets on to the
// coast, so the map doesn't stop at a rectangle.

// colour and width on screen (px) per road class: 0 expressway, 1 primary, 2 secondary,
// 3 tertiary, 4 residential, 5 lane, 6 ramp
export const ROAD_STYLE = [
  ['rgba(255,190,90,0.95)', 6.5], ['rgba(245,236,200,0.95)', 5], ['rgba(230,230,235,0.9)', 4], ['rgba(210,212,220,0.85)', 3.4],
  ['rgba(170,174,184,0.7)', 2.4], ['rgba(170,174,184,0.7)', 1.8], ['rgba(255,190,90,0.8)', 2.6],
];
const ORDER = [5, 4, 3, 2, 6, 1, 0];
const CELL = 1000;

let outer = null, outerP = null;
export function loadOuterRoads() {
  if (!outerP) {
    outerP = fetch('world/outer.json').then((r) => (r.ok ? r.json() : null)).then((d) => { outer = d; return d; }).catch(() => null);
  }
  return outerP;
}

class RoadLayer {
  constructor(net) {
    this.cells = new Map();
    const at = (x, z) => {
      const k = Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
      let e = this.cells.get(k);
      if (!e) this.cells.set(k, (e = ORDER.map(() => null)));
      return e;
    };
    // one polyline into the cells it passes through (each segment goes to its start point's cell)
    const add = (cls, xs, zs, n) => {
      let cur = null, ck = null;
      for (let i = 1; i < n; i++) {
        const k = Math.floor(xs[i - 1] / CELL) * 100003 + Math.floor(zs[i - 1] / CELL);
        if (k !== ck) {
          const e = at(xs[i - 1], zs[i - 1]);
          cur = e[cls] || (e[cls] = new Path2D());
          cur.moveTo(xs[i - 1], zs[i - 1]); ck = k;
        }
        cur.lineTo(xs[i], zs[i]);
      }
    };
    if (net) {
      const xs = [], zs = [];
      for (const r of net.roads) {
        if (r.carpark) continue;
        xs.length = zs.length = 0;
        for (let i = 0; i < r.N; i++) if (i === 0 || i === r.N - 1 || !r.keep || r.keep[i]) { xs.push(r.px[i]); zs.push(r.pz[i]); }
        add(r.cls, xs, zs, xs.length);
      }
    }
    if (outer) {
      const xs = [], zs = [];
      outer.p.forEach((p, j) => {
        xs.length = zs.length = 0;
        let x = p[0], z = p[1]; xs.push(x); zs.push(z);
        for (let i = 2; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; xs.push(x); zs.push(z); }
        add(outer.c[j], xs, zs, xs.length);
      });
    }
    this.hasOuter = !!outer;
  }

  // stroke the streets within r metres of (x, z); pxPerM: screen pixels per metre;
  // onlyOuter: just the map-only roads (when the drivable ones come from a picture)
  draw(c, x, z, r, pxPerM, onlyOuter = false, outerSet = null) {
    const c0x = Math.floor((x - r) / CELL), c1x = Math.floor((x + r) / CELL);
    const c0z = Math.floor((z - r) / CELL), c1z = Math.floor((z + r) / CELL);
    const set = onlyOuter ? outerSet : this;
    if (!set) return;
    const minor = pxPerM > 0.06; // skip lanes and side streets when zoomed far out
    const thin = Math.min(1, Math.max(0.22, pxPerM / 0.12)); // and draw the rest thinner
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (let o = 0; o < ORDER.length; o++) {
      const cls = ORDER[o];
      if (!minor && (cls === 4 || cls === 5)) continue;
      c.strokeStyle = ROAD_STYLE[cls][0];
      c.lineWidth = Math.max(ROAD_STYLE[cls][1] * thin / pxPerM, 1);
      for (let ix = c0x; ix <= c1x; ix++) for (let iz = c0z; iz <= c1z; iz++) {
        const e = set.cells.get(ix * 100003 + iz);
        if (e && e[cls]) c.stroke(e[cls]);
      }
    }
  }
}

let cached = null, cachedNet = null, cachedOuter = false, outerOnly = null;
// the layer for this road network (rebuilt once the outer roads arrive)
export function roadLayer(net) {
  if (!cached || cachedNet !== net || cachedOuter !== !!outer) {
    cached = new RoadLayer(net); cachedNet = net; cachedOuter = !!outer;
  }
  return cached;
}
// just the outer roads (for the zoomed-out full map, which draws the city from a picture)
export function outerLayer() {
  if (!outer) return null;
  if (!outerOnly) outerOnly = new RoadLayer(null);
  return outerOnly;
}

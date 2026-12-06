import { TOWN_LABELS } from '../world/maps/regions.js';
import { MANILA } from '../world/maps/manila.js';
import { MAP } from '../world/trackData.js';

// One picture of the streets of every region (public/regions/overview.webp),
// drawn under the detailed map of the region you are in, so the minimap and
// the full-screen map show the whole of the north and east.
export const OVERVIEW_BOUNDS = [-13144, -24437, 17238, 4865];
let img = null, ok = false;
export function overview() {
  if (!img) {
    img = new Image();
    img.onload = () => { ok = true; };
    img.src = 'regions/overview.webp';
  }
  return ok ? img : null;
}
export function drawOverview(c) {
  const im = overview();
  if (!im) return;
  const [x0, z0, x1, z1] = OVERVIEW_BOUNDS;
  c.drawImage(im, x0, z0, x1 - x0, z1 - z0);
}
// town names for the whole area
export const ALL_LABELS = [...TOWN_LABELS, ...MANILA.districtLabels.filter(([n]) => !TOWN_LABELS.some(([m]) => m === n))];

// The metro as one island on the maps: dark muted sea, the land inside its
// blocky outline, the hills, then the streets on top.
export const MAP_SEA = 'rgb(20,23,27)', MAP_LAND = 'rgb(36,40,46)';
export function drawLand(c) {
  const E = MAP.edge, path = E.coastPath();
  if (path) { c.fillStyle = MAP_LAND; c.fill(path, 'evenodd'); c.save(); c.clip(path, 'evenodd'); }
  c.imageSmoothingEnabled = true;
  c.drawImage(E.mapImage(), E.x0, E.z0, E.W * E.R, E.H * E.R);
  // the street picture has an opaque near-black background: keep only what is lighter than the land
  const op = c.globalCompositeOperation;
  c.globalCompositeOperation = 'lighten';
  drawOverview(c);
  c.globalCompositeOperation = op;
  if (path) c.restore();
}
// a thin line round the playable world (px = screen pixels per metre)
export function drawCoastLine(c, px) {
  const path = MAP.edge?.coastPath();
  if (!path) return;
  c.save();
  c.lineJoin = 'miter'; c.miterLimit = 6;
  c.lineWidth = 1.3 / px; c.strokeStyle = 'rgba(160,172,188,0.5)';
  c.stroke(path);
  c.restore();
}

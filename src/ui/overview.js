import { TOWN_LABELS } from '../world/maps/regions.js';
import { MANILA } from '../world/maps/manila.js';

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

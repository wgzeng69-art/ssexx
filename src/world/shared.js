// While the seamless map builds one tile, materials, textures and shaders
// are made once and shared by every tile (sh(key, make)); outside of that
// (the other maps, built in one go) make() simply runs every time.
let SH = null;
export const shared = { set(map) { SH = map; }, get active() { return !!SH; } };
export function sh(key, make) {
  if (!SH) return make();
  if (!SH.has(key)) SH.set(key, make());
  return SH.get(key);
}
// every material held in a shared map (to leave alone when a tile is freed)
export function sharedMaterials(map) {
  const out = new Set();
  const visit = (v, depth) => {
    if (!v || depth > 2) return;
    if (v.isMaterial) { out.add(v); return; }
    if (Array.isArray(v)) { for (const x of v) visit(x, depth + 1); return; }
    if (typeof v === 'object' && !v.isTexture) for (const x of Object.values(v)) visit(x, depth + 1);
  };
  for (const v of map.values()) visit(v, 0);
  return out;
}

// every material, geometry and texture held in a shared map
export function sharedResources(map) {
  const out = new Set();
  const visit = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 3 || out.has(v)) return;
    if (v.isMaterial) {
      out.add(v);
      for (const k of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'bumpMap', 'alphaMap']) if (v[k]) out.add(v[k]);
      return;
    }
    if (v.isBufferGeometry || v.isTexture) { out.add(v); return; }
    if (Array.isArray(v)) { for (const x of v) visit(x, depth + 1); return; }
    for (const x of Object.values(v)) visit(x, depth + 1);
  };
  for (const v of map.values()) visit(v, 0);
  return out;
}

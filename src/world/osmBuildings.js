import * as THREE from 'three';
import { sh } from './shared.js';
import { buildCarParks } from './carParks.js';
import { MAP } from './trackData.js';
import { GeoBuilder } from './geomUtil.js';
import { makeFacadeTextures, makeShopfrontTexture, makeRoofTexture } from '../render/textures.js';
import { LOWRISE } from './manilaProps.js';
import { FACADES } from './props.js';
import { DETAILS } from './details.js';
import { createGlassShops, shopLayout, FLOOR } from './glassShops.js';

// The real buildings of the map, from OpenStreetMap footprints: near-
// rectangular ones as instanced boxes, the rest extruded from their
// outlines. Heights come from the building:levels / height tags where
// mapped, else from the building type, its size and the district. Street-
// facing ground floors get shop fronts and awnings, houses get corrugated
// roofs, flat roofs get water tanks, and the named places (shops, banks,
// restaurants, malls, towers) get signs, drawn only near the camera.

const TILE = 800;
const SINK = 0.8;

// building kinds (see process_b.py)
const K = { generic: 0, house: 1, apartments: 2, commercial: 3, office: 4, industrial: 5, civic: 6, church: 7, roof: 8, construction: 9, garage: 10 };

const HOUSES = [
  { wall: '#ecd9a8', wallNoise: ['#dfca95', '#f3e3b9'], glassA: '#2e3133', glassB: '#5b6164', cols: 2, rows: 2, mx: 0.28, my: 0.3, tile: [8, 6.2] },
  { wall: '#eeb48c', wallNoise: ['#e3a57b', '#f4c29e'], glassA: '#2b2e30', glassB: '#565d61', cols: 2, rows: 2, mx: 0.3, my: 0.32, tile: [7, 6.2] },
  { wall: '#a9d3b4', wallNoise: ['#98c6a4', '#b8dec2'], glassA: '#283033', glassB: '#4f5b60', cols: 3, rows: 2, mx: 0.3, my: 0.3, tile: [10, 6.2] },
  { wall: '#a9c9e3', wallNoise: ['#98bbd7', '#b8d4eb'], glassA: '#262d33', glassB: '#4e5a63', cols: 2, rows: 2, mx: 0.27, my: 0.3, tile: [8, 6.2] },
  { wall: '#eec2cf', wallNoise: ['#e2b2c1', '#f4d0da'], glassA: '#2d2f31', glassB: '#5a5f63', cols: 2, rows: 2, mx: 0.3, my: 0.32, tile: [7, 6.2] },
  { wall: '#d9d4cc', wallNoise: ['#c9c3ba', '#e4dfd8'], glassA: '#2b2f31', glassB: '#555c60', cols: 3, rows: 2, mx: 0.25, my: 0.3, tile: [9, 6.2] },
];
const WAREHOUSE = { wall: '#a9adb0', wallNoise: ['#9a9ea1', '#b6babd'], glassA: '#3a4146', glassB: '#6b767d', cols: 6, rows: 1, mx: 0.1, my: 0.42, tile: [24, 8] };

const hash = (i) => {
  let x = (i * 2654435761) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; x = Math.imul(x, 3266489917) >>> 0; x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
};

function bytes(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new DataView(u.buffer);
}

function heightOf(i, kind, lv, hd, area, x, z) {
  if (hd) return hd / 10;
  if (lv) return lv * 3.1 + (lv > 2 ? 1.5 : 0.4);
  const r = hash(i), r2 = hash(i + 7919), b = MAP.towerBoost(x, z);
  switch (kind) {
    case K.house: return r < 0.5 ? 3.3 + r2 * 0.6 : 6.3 + r2 * 0.6;
    case K.apartments: return (3 + Math.floor(r * 5 + b * 14)) * 3.0 + 0.6;
    case K.commercial: return area > 3000 ? 12 + r * 14 + b * 10 : (1 + Math.floor(r * 3 + b * 4)) * 3.6;
    case K.office: return (4 + Math.floor(r * 10 + b * 28)) * 3.5;
    case K.industrial: return 6 + r * 5;
    case K.civic: return (2 + Math.floor(r * 3)) * 3.6;
    case K.church: return 10 + r * 6;
    case K.roof: return 4.6;
    case K.construction: return 3 + r * 5;
    case K.garage: return (1 + Math.floor(r * 4)) * 3;
    default: {
      if (b > 0.3 && area > 450) return r < 0.25 + b * 0.6 ? 45 + r2 * 170 * b : 15 + r2 * 40 * b;
      if (area > 1500) return 8 + r * 10 + b * 30;
      if (area > 300) return (2 + Math.floor(r * 3.5 + b * 9)) * 3.1;
      if (area > 90) return (1 + Math.floor(r * 2.6 + b * 5)) * 3.0 + 0.4;
      return r < 0.6 ? 3.2 + r2 * 0.6 : 6.1 + r2 * 0.6;
    }
  }
}

// Weathering, in world space so it never repeats with the facade tile:
// each building gets its own shade of paint, rain streaks run down from the
// roofline, grime collects near the ground and in the corners, and flat roofs
// get a concrete parapet. vAge = (height above base, depth below roofline,
// distance to the nearest corner, per-building seed), all in metres.
const WEATHER_GLSL = `
float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y);
}
vec3 weather(vec3 c, vec3 wp, vec4 a, float glass, float kd) {
  float sd = a.w;
  if (a.x < -98.0) {
    // flat roof: stained grey concrete, a pale parapet rim with a shadow just inside it
    float n1 = wNoise(wp.xz * 0.12 + sd * 9.0), n2 = wNoise(wp.xz * 1.1);
    vec3 r = vec3(0.085, 0.083, 0.079) * (0.82 + 0.28 * fract(sd * 7.13)) * (0.72 + 0.4 * n1) * (0.9 + 0.12 * n2);
    r = mix(r, r * vec3(0.8, 0.86, 0.78), smoothstep(0.6, 0.85, wNoise(wp.xz * 0.05 + 3.0)));
    if (a.z < 0.35) r = vec3(0.15, 0.147, 0.14);
    else r *= 0.62 + 0.38 * smoothstep(0.35, 1.6, a.z);
    return r;
  }
  // paint: brightness and a slight warm/cool shift per building
  c *= 0.88 + 0.24 * fract(sd * 7.13);
  c *= mix(vec3(1.04, 1.0, 0.95), vec3(0.95, 0.99, 1.05), fract(sd * 3.71));
  float along = wp.x * 0.83 + wp.z * 0.56;
  // wall finish: 0 painted plaster with touched-up patches, 1 bare concrete, 2 tiles, 3 old and stained
  float mt = fract(sd * 11.7), old = 1.0;
  if (glass < 0.5 && kd > 0.5) {
    if (mt < 0.25) {
      float l = dot(c, vec3(0.3, 0.59, 0.11));
      c = mix(c, vec3(l) * vec3(1.0, 0.98, 0.94) * 0.8, 0.85);
      c *= 0.85 + 0.25 * wNoise(vec2(along, wp.y) * 0.6 + sd * 3.0);
    } else if (mt < 0.45) {
      vec2 tg = vec2(along, wp.y) * 3.2;
      vec2 td = abs(fract(tg) - 0.5);
      float fwt = fwidth(tg.x) + fwidth(tg.y);
      c *= 0.93 + 0.12 * wHash(floor(tg));
      c *= 1.0 - 0.3 * smoothstep(0.42, 0.47, max(td.x, td.y)) * (1.0 - smoothstep(0.2, 0.6, fwt));
    } else if (mt < 0.65) {
      old = 1.8; c *= 0.86;
      c = mix(c, c * vec3(0.82, 0.92, 0.75), (1.0 - smoothstep(0.0, 4.0, a.x)) * 0.8);
    } else {
      vec2 pc = floor(vec2(along / 2.7, wp.y / 2.1) + sd * 31.0);
      if (wHash(pc) < 0.09) c *= mix(vec3(0.88, 0.88, 0.86), vec3(1.08, 1.05, 1.0), wHash(pc + 1.7));
    }
  }
  // rain streaks: narrow vertical bands, strongest just below the roofline
  float st = smoothstep(0.62, 0.95, wNoise(vec2(along * 1.6, wp.y * 0.035 + sd * 13.0)));
  st *= 0.45 + 0.55 * (1.0 - smoothstep(0.0, 14.0, a.y));
  // blotchy large-scale staining
  float bl = wNoise(vec2(along * 0.12, wp.y * 0.09) + sd * 5.0);
  float ground = 1.0 - smoothstep(0.0, 2.8, a.x);
  float corner = 1.0 - smoothstep(0.0, 0.7, a.z);
  float dark = (0.3 * st + 0.12 * smoothstep(0.45, 1.0, bl)) * old + 0.22 * ground + 0.14 * corner;
  c *= 1.0 - clamp(dark, 0.0, 0.5);
  // parapet: a concrete coping band with a shadow line under it
  // roofline: parapet coping, a projecting cornice and its shadow; at the foot a darker plinth
  if (a.y < 0.5) c = mix(c, vec3(0.15, 0.147, 0.14) * (0.85 + 0.3 * fract(sd * 5.3)), 0.75);
  else if (a.y < 0.62) c *= 0.75;
  else if (a.y < 0.95) c = mix(c, vec3(0.3, 0.295, 0.28), 0.35) * 1.1;
  else if (a.y < 1.35) c *= mix(0.6, 1.0, smoothstep(0.95, 1.35, a.y));
  if (kd > 0.5 && glass < 0.5 && a.x < 1.7) c = a.x > 1.55 ? c * 1.2 : mix(c, vec3(0.1, 0.097, 0.092) * (0.85 + 0.3 * wNoise(vec2(along, wp.y) * 2.0)), 0.75);
  return c;
}`;

// Per-window variety and fake depth, worked out from the window grid of the
// style: every window gets its own blinds, curtains, open sash, grille and
// night light; walls get sills, floor ledges and a ground-floor base; and the
// wall finish (paint, bare concrete, tiles, old stained) comes from the
// building's seed. Declares fLit for the emissive chunk.
const FACADE_GLSL = `
  vec3 fLit = vec3(0.0);
  {
    int si = int(vStyle + 0.5);
    vec4 wn = uWin[si]; float kd = uKind[si];
    vec4 rmT = textureGrad(roughnessMap, aUv, aGx, aGy);
    float glass = step(0.45, rmT.b) * step(rmT.g, 0.4);
    vec2 cf = vFu * wn.xy, cell = floor(cf), wl = fract(cf);
    float wx = (wl.x - wn.z) / (1.0 - 2.0 * wn.z), wt = (1.0 - wn.w - wl.y) / (1.0 - 2.0 * wn.w);
    // the seed is the same at every vertex of a building, but interpolation adds rounding noise: snap it
    float sd = vAge.w < -0.5 ? fract(sin(dot(floor(vWp.xz / 60.0), vec2(12.9898, 78.233))) * 43758.5453) : vAge.w;
    sd = floor(sd * 251.0 + 0.5) / 251.0;
    vec4 ag = vec4(vAge.xyz, sd);
    float h1 = wHash(cell + sd * 17.0), h2 = wHash(cell.yx + sd * 29.0 + 3.1);
    float roof = step(vAge.x, -98.0);
    vec3 c = diffuseColor.rgb, c0 = c;
    // how small a window is on screen: past about a pixel, per-window detail only shimmers
    float far = smoothstep(0.22, 0.7, max(fwidth(cf.x), fwidth(cf.y)));
    if (roof < 0.5 && glass > 0.5) {
      c *= 0.65 + 0.7 * h1;
      float blind = 0.0;
      if (kd > 0.5) {
        if (h2 < 0.28) {
          float bl = 0.2 + 0.7 * fract(h1 * 7.3);
          if (wt < bl) { blind = 1.0; c = mix(c, vec3(0.32, 0.29, 0.23) * (0.75 + 0.4 * fract(h1 * 3.1)) * (0.85 + 0.15 * step(0.5, fract(wt * 14.0))), 0.85); }
        } else if (h2 < 0.42) {
          if (wx < 0.28 || wx > 0.72) c = mix(c, mix(vec3(0.42, 0.1, 0.08), vec3(0.12, 0.25, 0.35), step(0.5, fract(h1 * 5.7))), 0.75);
        } else if (h2 < 0.52) c *= 0.22;
        // window grilles, mostly on the lower floors
        if (fract(sd * 9.1) < 0.55 && (cell.y < 2.0 + 3.0 * fract(sd * 4.3) || h2 > 0.85)) {
          vec2 gb = vec2(wx * 5.0, wt * 4.0);
          float fw = max(fwidth(gb.x), fwidth(gb.y));
          vec2 dd = abs(fract(gb + 0.5) - 0.5);
          float bar = 1.0 - smoothstep(0.07, 0.07 + fw, min(dd.x, dd.y));
          c = mix(c, vec3(0.025), bar * 0.9 * (1.0 - smoothstep(0.25, 0.6, fw)));
        }
      }
      // recess: the reveal shades the top and one side of the opening
      c *= mix(0.5, 1.0, smoothstep(0.0, 0.14, wt)) * mix(0.72, 1.0, smoothstep(0.0, 0.07, wx));
      // lights at night: a different set of windows in every building
      if (fract(h1 * 13.1 + h2) < 0.36) fLit = mix(vec3(1.0, 0.78, 0.5), vec3(0.72, 0.85, 1.0), step(0.78, h2)) * (0.45 + 0.55 * h1) * (1.0 - 0.5 * blind);
    } else if (roof < 0.5 && kd > 0.5) {
      // sill under each window, a ledge at each floor line
      float inx = step(-0.1, wx) * step(wx, 1.1);
      float sy = wl.y - wn.w;
      if (inx > 0.5 && sy < 0.0 && sy > -0.035) c *= 1.28;
      else if (inx > 0.5 && sy <= -0.035 && sy > -0.09) c *= 0.68;
      if (wl.y > 0.972 || wl.y < 0.016) c *= 1.16;
      else if (wl.y > 0.925) c *= mix(0.72, 1.0, smoothstep(0.972, 0.925, wl.y));
    }
    c = mix(c, c0 * (kd > 0.5 ? 0.85 : 1.0), far);
    fLit = mix(fLit, vec3(0.95, 0.8, 0.6) * 0.24 * smoothstep(0.1, 0.6, rmT.b) * (0.7 + 0.6 * fract(sd * 3.3)), far * (1.0 - roof));
    diffuseColor.rgb = weather(c, vWp, ag, glass, kd);
  }`;

// All facade styles packed in one 4 x 4 atlas so every tile draws its
// buildings with one material: boxes carry their style per instance,
// extruded walls per vertex; the shader wraps UVs inside the style's cell.
function facadeAtlas(styles, mats, kinds) {
  const CW = 256, CH = 512, N = 4;
  const mk = () => { const c = document.createElement('canvas'); c.width = CW * N; c.height = CH * N; return c; };
  const cm = mk(), ce = mk(), cr = mk();
  styles.forEach((st, k) => {
    const t = makeFacadeTextures(900 + k, st);
    const x = (k % N) * CW, y = (N - 1 - Math.floor(k / N)) * CH;
    cm.getContext('2d').drawImage(t.map.image, x, y);
    ce.getContext('2d').drawImage(t.emissive.image, x, y);
    cr.getContext('2d').drawImage(t.rm.image, x, y);
    t.map.dispose(); t.emissive.dispose(); t.rm.dispose();
  });
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  };
  const map = tex(cm, true), emi = tex(ce, true), rm = tex(cr, false);
  const tiles = styles.map((st) => new THREE.Vector2(st.tile[0], st.tile[1]));
  while (tiles.length < 16) tiles.push(new THREE.Vector2(10, 10));
  // per style: window grid (cols, rows, x margin, y margin) and kind (0 office glass, 1 mid-rise, 2 house, 3 warehouse)
  const win = styles.map((st) => new THREE.Vector4(st.cols, st.rows, st.mx, st.my));
  while (win.length < 16) win.push(new THREE.Vector4(1, 1, 0.3, 0.3));
  const kind = Array.from({ length: 16 }, (_, k) => kinds[k] ?? 1);
  const make = (instanced) => {
    const m = new THREE.MeshStandardMaterial({
      map, emissiveMap: emi, emissive: '#ffffff', emissiveIntensity: 0,
      roughnessMap: rm, metalnessMap: rm, roughness: 1, metalness: 1, envMapIntensity: 1.2,
    });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTiles = { value: tiles };
      sh.uniforms.uWin = { value: win }; sh.uniforms.uKind = { value: kind };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uTiles[16];\nattribute float aStyle;\nvarying vec2 vFu;\nvarying float vStyle;\nvarying vec3 vWp;\nvarying vec4 vAge;')
        .replace('#include <uv_vertex>', instanced ? `#include <uv_vertex>
  {
    vec3 isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vFu = uv * vec2(abs(normal.x) > 0.5 ? isc.z : isc.x, isc.y) / uTiles[int(aStyle)];
    if (abs(normal.y) > 0.5) vFu = vec2(0.02);
    vStyle = aStyle;
    // weathering inputs: height above the base, distance below the roofline, distance to the nearest corner, a per-building seed
    float fw = abs(normal.x) > 0.5 ? isc.z : isc.x;
    vAge = abs(normal.y) > 0.5 ? vec4(-99.0, 0.0, min(min(uv.x, 1.0 - uv.x) * isc.x, min(uv.y, 1.0 - uv.y) * isc.z), 0.0) : vec4(uv.y * isc.y, (1.0 - uv.y) * isc.y, min(uv.x, 1.0 - uv.x) * fw, 0.0);
    vAge.w = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
    vWp = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
  }` : `#include <uv_vertex>
  vFu = uv; vStyle = aStyle;
  vWp = (modelMatrix * vec4(position, 1.0)).xyz;
  vAge = vec4(uv.y * uTiles[int(aStyle)].y, 99.0, 99.0, -1.0);`);
      const pre = `
  vec2 aCell = vec2(mod(vStyle + 0.5, 4.0) - 0.5, floor((vStyle + 0.5) / 4.0));
  vec2 aUv = (fract(vFu) * 0.97 + 0.015 + aCell) * 0.25;
  vec2 aGx = dFdx(vFu) * 0.2425, aGy = dFdy(vFu) * 0.2425;`;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFu;\nvarying float vStyle;\nvarying vec3 vWp;\nvarying vec4 vAge;\nuniform vec4 uWin[16];\nuniform float uKind[16];' + WEATHER_GLSL)
        .replace('#include <map_fragment>', pre + '\n  diffuseColor *= textureGrad(map, aUv, aGx, aGy);' + FACADE_GLSL)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= fLit;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vAge.x < -98.0 ? 0.95 : roughness * textureGrad(roughnessMap, aUv, aGx, aGy).g;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vAge.x < -98.0 ? 0.0 : metalness * textureGrad(metalnessMap, aUv, aGx, aGy).b;');
    };
    m.customProgramCacheKey = () => (instanced ? 'atlasI' : 'atlasW');
    mats.facades.push(m);
    return m;
  };
  return { inst: make(true), plain: make(false), tiles: styles.map((st) => st.tile) };
}
function instanced(m, tile, key) {
  const uTile = { value: new THREE.Vector2(tile[0], tile[1]) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTile = uTile;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uTile;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
  #ifdef USE_INSTANCING
  {
    vec3 isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vec2 fu = uv * vec2(abs(normal.x) > 0.5 ? isc.z : isc.x, isc.y) / uTile;
    if (abs(normal.y) > 0.5) fu = vec2(0.01);
    #ifdef USE_MAP
    vMapUv = fu;
    #endif
    #ifdef USE_EMISSIVEMAP
    vEmissiveMapUv = fu;
    #endif
  }
  #endif`);
  };
  m.customProgramCacheKey = () => key;
}

// gable roof: ridge along local x, eaves at y = 0, ridge at y = 1
function gableGeo() {
  const g = new GeoBuilder();
  const S = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, u) => {
    const e1 = [bx - ax, by - ay, bz - az], e2 = [dx - ax, dy - ay, dz - az];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n); n = n.map((v) => v / l);
    const b = g.count;
    g.vert(ax, ay, az, 0, 0, ...n); g.vert(bx, by, bz, u, 0, ...n); g.vert(cx, cy, cz, u, 1, ...n); g.vert(dx, dy, dz, 0, 1, ...n);
    g.quad(b, b + 1, b + 2, b + 3);
  };
  // two slopes (normals up and out), two gable ends
  S(-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, 0, -0.5, 1, 0, 1);
  S(0.5, 0, -0.5, -0.5, 0, -0.5, -0.5, 1, 0, 0.5, 1, 0, 1);
  for (const sx of [-1, 1]) {
    const b = g.count;
    g.vert(0.5 * sx, 0, -0.5, 0.01, 0.01, sx, 0, 0); g.vert(0.5 * sx, 0, 0.5, 0.01, 0.01, sx, 0, 0); g.vert(0.5 * sx, 1, 0, 0.01, 0.01, sx, 0, 0);
    if (sx > 0) g.tri(b + 2, b + 1, b); else g.tri(b, b + 1, b + 2);
  }
  return g.build();
}

// footprint centres are int16 at 1/BQ m, relative to (BOX, BOZ)
let BLD = null, BQ = 4, BOX = 0, BOZ = 0;
export function buildOSMBuildings({ net, terrain, mats, obstacles, group, chunks, skip, stamp, nearRoad, bld = MAP.bld, signSink = null }) {
  BLD = bld; BQ = BLD.q || 4; BOX = BLD.ox || 0; BOZ = BLD.oz || 0;
  const t0 = performance.now();
  const r = (() => { let s = 1234567; return () => ((s = Math.imul(s, 1103515245) + 12345 >>> 0) / 4294967296); })();

  // ------------------------------------------------------------ materials
  const OFFICE = [0, 1, 3, 4].map((k) => FACADES[k]);
  const MID = LOWRISE;
  const HOUSE = HOUSES;
  const STYLES = [...OFFICE, ...MID, ...HOUSE, WAREHOUSE];
  const ledgeCol = (st) => ledgeColFor(STYLES, st);
  const S_OFF = 0, S_MID = OFFICE.length, S_HOUSE = S_MID + MID.length, S_WARE = S_HOUSE + HOUSE.length;
  const ATLAS = sh('osmAtlas', () => facadeAtlas(STYLES, mats, STYLES.map((_, k) => (k < S_MID ? 0 : k < S_HOUSE ? 1 : k < S_WARE ? 2 : 3))));
  const SHOP = sh('osmShop', () => {
  const shopTex = makeShopfrontTexture(31);
  const SHOP = new THREE.MeshStandardMaterial({ map: shopTex.map, emissiveMap: shopTex.emissive, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.75 });
  instanced(SHOP, [12, 3.6], 'shopInst');
  mats.facades.push(SHOP);
  return SHOP;
  });
  const roofMat = sh('osmRoof', () => { const roofTex = makeRoofTexture(); roofTex.repeat.set(1, 1); return new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.55, metalness: 0.35 }); });
  const ledgeMat = sh('osmLedge', () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 }));
  const flatMat = sh('osmFlat', () => {
    // roof slabs of outline buildings and rooftop plant rooms: stained concrete in world space
    const m = new THREE.MeshStandardMaterial({ color: '#5e5b56', roughness: 0.95 });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
        .replace('#include <project_vertex>', `#include <project_vertex>
  #ifdef USE_INSTANCING
  vWp = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
  #else
  vWp = (modelMatrix * vec4(position, 1.0)).xyz;
  #endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;' + WEATHER_GLSL)
        .replace('#include <map_fragment>', `#include <map_fragment>
  {
    vec2 q = vWp.xz + vWp.y * 0.7;
    diffuseColor.rgb *= (0.72 + 0.42 * wNoise(q * 0.12)) * (0.9 + 0.14 * wNoise(q * 1.1));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.8, 0.86, 0.78), smoothstep(0.6, 0.85, wNoise(q * 0.05 + 3.0)));
  }`);
    };
    m.customProgramCacheKey = () => 'osmFlatW';
    return m;
  });
  const awnMat = sh('osmAwn', () => new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide }));
  const tankMat = sh('osmTank', () => new THREE.MeshStandardMaterial({ roughness: 0.5 }));
  const ROOFC = ['#9c3b2c', '#3f6e9a', '#5b7f4a', '#8b8f93', '#a8552f', '#6c6f74', '#b5b1a8', '#2f5c7c'].map((c) => new THREE.Color(c));
  const AWNC = ['#a63a33', '#2f5d8c', '#3f7a52', '#c99a3e', '#d9d4c7', '#5f6a74', '#8a4a3a', '#3a3f45'].map((c) => new THREE.Color(c));
  const _lc = new Map();
// ledges and cornices: the wall paint of the style, a shade lighter
function ledgeColFor(styles, st) {
  if (!_lc.has(st)) _lc.set(st, new THREE.Color(styles[st].wall).multiplyScalar(1.02));
  return _lc.get(st);
}
const TANKC = ['#2f6fb5', '#eceae4', '#2a8fbf', '#d8d4ca'].map((c) => new THREE.Color(c));

  // ------------------------------------------------------------ tiles
  const tiles = new Map();
  const tileOf = (x, z) => {
    const k = Math.floor(x / TILE) + ':' + Math.floor(z / TILE);
    let t = tiles.get(k);
    if (!t) {
      tiles.set(k, (t = {
        cx: (Math.floor(x / TILE) + 0.5) * TILE, cz: (Math.floor(z / TILE) + 0.5) * TILE,
        box: [], tall: [], walls: null, wallsTall: null, wst: [], wstTall: [],
        flat: null, gable: [], shop: [], awn: [], tank: [], cap: [], ac: [], bal: [], laun: [], pipe: [], cab: [], ledge: [], sill: [], pole: [],
      }));
    }
    return t;
  };

  // ------------------------------------------------------------ helpers
  const nTmp = {};
  // nearest street (ground) and the direction to it
  const toRoad = (x, z) => {
    const n = net.nearest(x, z, 1, -1, nTmp, true);
    if (!n) return null;
    return { d: n.dist, dx: (n.x - x) / (n.dist || 1), dz: (n.z - z) / (n.dist || 1), cls: n.road.cls, edge: n.edge, elev: !!n.road.elevated };
  };
  const pickStyle = (i, kind, h, area) => {
    const q = hash(i + 31);
    if (kind === K.industrial || kind === K.garage && h < 8) return S_WARE;
    if (h > 40 || kind === K.office && h > 20) return S_OFF + Math.floor(q * OFFICE.length);
    if (kind === K.house || h < 8 && area < 220) return S_HOUSE + Math.floor(q * HOUSE.length);
    if (h > 22 && q < 0.4) return S_OFF + Math.floor(hash(i + 3) * OFFICE.length);
    return S_MID + Math.floor(q * MID.length);
  };
  // shop front + awning along a wall (x0,z0)-(x1,z1) whose outward normal is (nx,nz)
  const shopFront = (t, i, x0, z0, x1, z1, nx, nz, base) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 3.5) return;
    const L = len - 0.5, cx = (x0 + x1) / 2 + nx * 0.14, cz = (z0 + z1) / 2 + nz * 0.14;
    const yaw = Math.atan2(nx, nz);
    t.shop.push([cx, base + SINK, cz, L, 3.5, 0.24, yaw]);
    if (hash(i + 9) < 0.75) t.awn.push([cx + nx * 0.7, base + SINK + 3.05, cz + nz * 0.7, L, 0.08, 1.4, yaw, AWNC[Math.floor(hash(i + 11) * AWNC.length)]]);
  };

  // ------------------------------------------------------------ decode
  const placed = []; // [x, z, hw, hd, yaw, base, h, faces...] for signs
  const grid = new Map(); // 24 m cells -> building indices (for signs)
  const gkey = (x, z) => Math.floor(x / 24) * 100003 + Math.floor(z / 24);
  const remember = (rec) => {
    const k = gkey(rec.x, rec.z);
    let a = grid.get(k); if (!a) grid.set(k, (a = []));
    a.push(placed.length); placed.push(rec);
  };
  net.buildings = placed; // (for audits)
  let nBox = 0, nPoly = 0, nDrop = 0, nShop = 0;
  const glassList = [];
  const kept = { boxes: new Int32Array(BLD.nBoxes).fill(-1), polys: new Int32Array(BLD.nPolys).fill(-1) };

  // ------------------------------------------------------------ decode
  const B = [], P = [];
  {
    const dv = bytes(BLD.boxes);
    for (let i = 0; i < BLD.nBoxes; i++) {
      const o = i * 14;
      // OSM angle is the long edge's direction in (x, z); our yaw rotates local x
      B.push({
        i, x: dv.getInt16(o, true) / BQ + BOX, z: dv.getInt16(o + 2, true) / BQ + BOZ,
        w: dv.getUint16(o + 4, true) / 20, d: dv.getUint16(o + 6, true) / 20,
        yaw: -dv.getUint16(o + 8, true) / 65535 * Math.PI,
        hd: dv.getUint16(o + 10, true), lv: dv.getUint8(o + 12), kind: dv.getUint8(o + 13),
      });
    }
  }
  {
    const dv = bytes(BLD.polys);
    let o = 0;
    for (let i = 0; i < BLD.nPolys; i++) {
      const x = dv.getInt16(o, true) / BQ + BOX, z = dv.getInt16(o + 2, true) / BQ + BOZ;
      const nv = dv.getUint8(o + 4), lv = dv.getUint8(o + 5), kind = dv.getUint8(o + 6), hd = dv.getUint16(o + 8, true);
      o += 10;
      const pts = [];
      for (let k = 0; k < nv; k++) { pts.push([x + dv.getInt16(o, true) / 20, z + dv.getInt16(o + 2, true) / 20]); o += 4; }
      P.push({ i, x, z, lv, kind, hd, pts });
    }
  }

  // ------------------------------------------------------------ resolve
  // Streets and their pavements are kept clear: a box that pokes into one
  // is cut back from that side, an outline has its offending corners
  // pushed back. Overlaps: the biggest buildings go first and later ones are
  // cut back off them (or dropped when mostly a duplicate).
  const res = resolver(net, nearRoad);
  let nCut = 0;
  const polyArea = (pts) => { let a = 0; for (let k = 0; k < pts.length; k++) { const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length]; a += ax * bz - bx * az; } return a / 2; };
  for (const p of P) { p.area = polyArea(p.pts); if (p.area < 0) { p.pts.reverse(); p.area = -p.area; } }
  P.sort((a, b) => b.area - a.area);
  const goodP = [];
  let nFold = 0;
  const cross = (a, b, c, d) => {
    const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  };
  const selfCross = (pts) => {
    const n = pts.length;
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (cross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
    return false;
  };
  // the smallest rectangle around an outline (tried over every edge direction)
  const rectOf = (p) => {
    let best = null;
    for (let k = 0; k < p.pts.length; k++) {
      const [ax, az] = p.pts[k], [bx, bz] = p.pts[(k + 1) % p.pts.length];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.5) continue;
      const ux = (bx - ax) / l, uz = (bz - az) / l, vx = -uz, vz = ux;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, z] of p.pts) { const a = x * ux + z * uz, b = x * vx + z * vz; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
      const area = (a1 - a0) * (b1 - b0);
      if (!best || area < best.area) {
        const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
        best = { area, x: ux * am + vx * bm, z: uz * am + vz * bm, w: a1 - a0, d: b1 - b0, yaw: Math.atan2(-uz, ux) };
      }
    }
    if (!best || best.w < 2.5 || best.d < 2.5) return null;
    // L- and U-shaped outlines: keep the rectangle closer to the real floor area
    const k = Math.sqrt(Math.max(0.55, Math.min(1, p.area / best.area)));
    return { i: BLD.nBoxes + p.i, poly: p.i, x: best.x, z: best.z, w: best.w * k, d: best.d * k, yaw: best.yaw, hd: p.hd, lv: p.lv, kind: p.kind };
  };
  let nFixed = 0;
  for (const p of P) {
    if (skip(p.x, p.z)) { nDrop++; continue; }
    const orig = p.pts.map((v) => v.slice());
    const r = res.fixPoly(p.pts);
    // an outline that can't be cleared off the street (or folds over itself
    // when its corners are pushed back, so its walls would face inward)
    // becomes a box around its shape, which is then trimmed to fit
    if (!r || (r === 2 && (polyArea(p.pts) <= p.area * 0.3 || selfCross(p.pts)))) {
      if (r) nFold++;
      p.pts = orig;
      const b = rectOf(p);
      if (b) B.push(b); else nDrop++;
      continue;
    }
    if (r === 2) nCut++;
    p.area = polyArea(p.pts);
    res.claimPoly(p.pts);
    goodP.push(p);
  }
  B.sort((a, b) => b.w * b.d - a.w * a.d);
  const goodB = [];
  // a box that won't fit where it is: nudge it off the street (up to 6 m)
  // and/or shrink it until it fits, rather than leave a gap
  const SH = [[0, 0]];
  for (const m of [3, 6]) for (let a = 0; a < 8; a++) SH.push([Math.cos(a * Math.PI / 4) * m, Math.sin(a * Math.PI / 4) * m]);
  const rescue = (b) => {
    if (b.w * b.d < 16 || res.claimed(b.x, b.z)) return null; // tiny, or a duplicate of a building already placed
    if (res.corridor(b.x, b.z) > 6 + Math.min(b.w, b.d) * 0.5) return null; // standing deep in a street: no nudge saves it
    for (const sc of [1, 0.7]) for (const [ox, oz] of SH) {
      if (sc === 1 && !ox && !oz) continue;
      const t = { ...b, x: b.x + ox, z: b.z + oz, w: b.w * sc, d: b.d * sc };
      if (res.claimed(t.x, t.z)) continue;
      const r = res.fixBox(t);
      if (r && t.w * t.d >= b.w * b.d * 0.3) return t;
    }
    return null;
  };
  for (let b of B) {
    if (skip(b.x, b.z)) { nDrop++; continue; }
    let r = res.fixBox(b);
    if (!r) {
      const t = rescue(b);
      if (!t) { nDrop++; continue; }
      b = t; r = 2; nFixed++;
    } else if (b.poly != null) nFixed++;
    if (r === 2) nCut++;
    res.claimBox(b);
    goodB.push(b);
  }
  goodB.sort((a, b) => a.i - b.i);
  goodP.sort((a, b) => a.i - b.i);

  // boxes
  // Ground floor level for a footprint: the highest ground under it (and
  // never below the street beside it), so a building on a slope or a river
  // bank isn't sunk into the dip under its middle. dep: how much further the
  // walls must reach down to meet the lowest ground.
  const groundOf = (pts) => {
    let hi = -1e9, lo = 1e9, cx = 0, cz = 0;
    for (const [px, pz] of pts) { const h = terrain.heightAt(px, pz); hi = Math.max(hi, h); lo = Math.min(lo, h); cx += px / pts.length; cz += pz / pts.length; }
    const n = net.nearest(cx, cz, 2, -1, {}, true);
    let floor = Math.max(terrain.heightAt(cx, cz), hi - 0.3);
    if (n && n.dist < 40) floor = Math.max(floor, n.y - 0.45);
    return { base: floor - SINK, dep: Math.min(8, Math.max(0, floor - lo)) };
  };
  const emitBox = ({ i, x, z, w, d, yaw, hd, lv, kind, poly }) => {
    if (poly != null) kept.polys[poly] = placed.length; // an outline drawn as a box keeps its sign
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const corner = (a, b) => [x + a * c + b * s, z - a * s + b * c];
    const area = w * d;
    let h = heightOf(i, kind, lv, hd, area, x, z);
    const { base, dep } = groundOf([[x, z], corner(-w / 2, -d / 2), corner(w / 2, -d / 2), corner(-w / 2, d / 2), corner(w / 2, d / 2)]);
    const t = tileOf(x, z);
    if (kind === K.roof) {
      // canopy (petrol stations, covered courts): a slab on posts
      t.flat = t.flat || new GeoBuilder();
      t.flat.box(x, base + SINK + 4.6, z, w, 0.5, d, yaw);
      for (const [a, b] of [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]]) {
        const [px, pz] = corner(a * w, b * d);
        t.flat.box(px, base + SINK + 2.2, pz, 0.4, 4.6, 0.4, yaw);
      }
      kept.boxes[i] = placed.length;
      remember({ x, z, w, d, yaw, base, h: 5, poly: null });
      nBox++;
      return;
    }
    const st = pickStyle(i, kind, h, area);
    // shop front on the face toward the street
    const rd = toRoad(x, z);
    let shop = false, face = null;
    if (rd && rd.edge < Math.max(w, d) * 0.5 + 9 && rd.cls <= 5 && h < 120 && kind !== K.church && kind !== K.civic && kind !== K.construction) {
      const p = kind === K.commercial ? 1 : kind === K.house ? 0.12 : kind === K.apartments ? 0.45 : kind === K.office ? 0.35 : kind === K.industrial ? 0.05 : rd.cls <= 3 ? 0.6 : 0.35;
      if (hash(i + 43) < p) {
        // which face: local axes (c, -s) is +x, (s, c) is +z
        const faces = [[1, 0, w, d], [-1, 0, w, d], [0, 1, d, w], [0, -1, d, w]];
        let bd = -2;
        for (const [a, b] of faces) {
          const nx = a * c + b * s, nz = -a * s + b * c;
          const dot = nx * rd.dx + nz * rd.dz;
          if (dot > bd) { bd = dot; face = [a, b, nx, nz]; }
        }
        shop = true; nShop++;
      }
    }
    // some shops on the avenues are walk-in rooms behind glass
    let glass = null;
    if (shop) {
      const [a, b, nx, nz] = face;
      const half = a ? w / 2 : d / 2, along = a ? d / 2 : w / 2;
      if (rd.cls <= 3 && kind !== K.house && kind !== K.industrial && h >= 3.8 && h < 80 && along * 2 >= 6 && along * 2 <= 30 && half * 2 >= 6 && hash(i + 97) < 0.3) {
        const fl = h < FLOOR + 0.3 ? h : FLOOR;
        const din = Math.min(half * 2 - 0.3, 10);
        glass = { x, z, yaw, w, d, a, b, nx, nz, half, along, din, fl, y0: base + SINK, st, seed: i, wall: '#e6e1d6', roof: fl === h };
        glass.layout = shopLayout(glass);
      }
    }
    if (!glass) (h > 40 ? t.tall : t.box).push([x, base - dep, z, w, h + SINK + dep, d, yaw, st]);
    else {
      const g = glass;
      if (!g.roof) (h > 40 ? t.tall : t.box).push([x, g.y0 + g.fl, z, w, h - g.fl, d, yaw, st]);
      // the solid ground floor behind the room
      const back = g.half * 2 - g.din;
      if (back > 0.3) {
        const nc = (-g.half + (g.half - g.din)) / 2;
        t.box.push([x + g.nx * nc, base - dep, z + g.nz * nc, g.a ? back : w, g.fl + SINK + dep, g.a ? d : back, yaw, st]);
      }
      glassList.push(g);
    }
    obstacles.push(glass ? { x, z, w, d, yaw, h: base + SINK + h, hollow: { a: glass.a, b: glass.b, half: glass.half, along: glass.along, nB: glass.layout.nB, doorT: glass.layout.doorT, doorW: glass.layout.doorW, top: glass.y0 + 3.4 } } : { x, z, w, d, yaw, h: base + SINK + h });
    if (glass) {
      // the fittings you bump into inside
      for (const it of glass.layout.items) {
        if (!it[7]) continue;
        const [lx, lz] = glass.a ? [it[1] * glass.a, it[0]] : [it[0], it[1] * glass.b];
        const [sx, sz] = glass.a ? [it[4], it[3]] : [it[3], it[4]];
        obstacles.push({ x: x + lx * c + lz * s, z: z - lx * s + lz * c, w: sx, d: sz, yaw, h: glass.y0 + it[2] + it[5] });
      }
    }
    stamp(x, z, w, d, yaw);
    // roof
    const top = base + SINK + h;
    const houseLike = st >= S_HOUSE && st < S_WARE;
    // modelled depth: a slab ring at every floor line (where the painted ledge is) and a cornice under the roofline
    if (!glass && st >= S_MID && st < S_WARE && h >= 5.5 && h < 90) {
      const S = STYLES[st], fh = S.tile[1] / S.rows, y0 = base - dep, lc = ledgeCol(st);
      let n = 0;
      for (let y = y0 + Math.ceil((base + SINK + 2.6 - y0) / fh) * fh; y < top - 1.6 && n < 30; y += fh, n++) t.ledge.push([x, y - 0.05, z, w + 0.26, 0.12, d + 0.26, yaw, lc]);
      if (!houseLike) t.ledge.push([x, top - 0.95, z, w + 0.5, 0.33, d + 0.5, yaw, lc]);
    }
    if (houseLike && hash(i + 13) < 0.7) {
      const long = w >= d;
      const span = long ? d : w;
      t.gable.push([x, top, z, (long ? w : d) + 0.3, Math.min(2.6, span * 0.28), span + 0.3, yaw + (long ? 0 : Math.PI / 2), ROOFC[Math.floor(hash(i + 17) * ROOFC.length)]]);
    } else if (h < 40) {
      if (area > 40 && hash(i + 19) < 0.55) {
        const q1 = hash(i + 23) - 0.5, q2 = hash(i + 29) - 0.5;
        const [tx, tz] = corner(q1 * w * 0.6, q2 * d * 0.6);
        t.tank.push([tx, top, tz, 0.85, 1.7, 0.85, 0, TANKC[Math.floor(hash(i + 37) * TANKC.length)]]);
      }
      if (area > 300 && hash(i + 41) < 0.6) t.cap.push([x, top, z, w * 0.3, 2.4, d * 0.3, yaw]);
    } else {
      t.cap.push([x, top, z, w * 0.45, 3, d * 0.45, yaw]);
      if (h > 100) t.cap.push([x, top + 3, z, 0.6, 12, 0.6, yaw]);
    }
    // balconies and wall AC units (Blender models) up the street-facing wall
    if (DETAILS.ac && rd && rd.edge < Math.max(w, d) * 0.5 + 40 && h >= 7 && h < 90 && !houseLike && kind !== K.industrial && kind !== K.church && kind !== K.civic && kind !== K.construction && kind !== K.garage) {
      let wf = null, bd = -2;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = a * c + b * s, nz = -a * s + b * c, dot = nx * rd.dx + nz * rd.dz;
        if (dot > bd) { bd = dot; wf = [a, b, nx, nz]; }
      }
      const [a, , nx, nz] = wf;
      const half = a ? w / 2 : d / 2, len = (a ? d : w) - 2;
      const tx = -nz, tz = nx, wy = Math.atan2(nx, nz);
      const bays = Math.floor(len / 3.6);
      const floors = Math.min(24, Math.floor((h - FLOOR) / 3.2));
      const balc = kind === K.apartments ? 0.85 : kind === K.office ? 0 : 0.3;
      const hasBal = bays >= 1 && hash(i + 61) < balc;
      const pAC = kind === K.office ? 0.12 : 0.3;
      let nB = 0, nA = 0;
      for (let f = 0; f < floors; f++) {
        const fy = base + SINK + FLOOR + f * 3.2;
        for (let k = 0; k < bays; k++) {
          const off = -len / 2 + 1.8 + k * 3.6;
          const px = x + nx * half + tx * off, pz = z + nz * half + tz * off;
          if (hasBal && (k + (hash(i + 67) < 0.5 ? 0 : 1)) % 2 === 0 && nB < 40) {
            t.bal.push([px, fy - 0.15, pz, 1, 1, 1, wy]); nB++;
            if (hash(i * 13 + f * 5 + k) < 0.32) t.laun.push([px, fy - 0.15, pz, hash(i + f + k) < 0.5 ? 1 : -1, 1, 1, wy]);
          }
          else if (hash(i * 31 + f * 7 + k) < pAC && nA < 18) t.ac.push([px + tx * (hash(i + f + k * 3) - 0.5) * 1.4, fy + 0.5, pz, 1, 1, 1, wy]), nA++;
        }
      }
      // downpipes at the facade corners, and a sagging bundle of cables along the front
      for (const sg of [-1, 1]) {
        if (hash(i + sg * 13 + 5) < 0.6) t.pipe.push([x + nx * (half + 0.1) + tx * sg * (len / 2 + 0.6), base - 0.5, z + nz * (half + 0.1) + tz * sg * (len / 2 + 0.6), 1, h + SINK + 0.6, 1, wy]);
      }
      if (kind !== K.office && hash(i + 71) < 0.75) t.cab.push([x + nx * (half + 0.35), base + SINK + 5.4 + hash(i + 3) * 0.9, z + nz * (half + 0.35), len + 1.6, 1, 1, wy]);
      // window sills that really stick out, under each window of the street face (the facade's UVs run along -tangent)
      if (st >= S_MID && st < S_HOUSE) {
        const S = STYLES[st], cw = S.tile[0] / S.cols, fh = S.tile[1] / S.rows, L = a ? d : w, y0 = base - dep, lc = ledgeCol(st);
        const sw = cw * (1 - 2 * S.mx) + 0.24;
        let n = 0;
        for (let r = 0; n < 150; r++) {
          const y = y0 + (r + S.my) * fh;
          if (y > base + SINK + h - 1.4) break;
          if (y < base + SINK + 2.8) continue;
          for (let k = 0; (k + 1) * cw <= L + 0.01 && n < 150; k++, n++) {
            const off = L / 2 - (k + 0.5) * cw;
            t.sill.push([x + nx * (half + 0.07) + tx * off, y - 0.09, z + nz * (half + 0.07) + tz * off, sw, 0.08, 0.16, wy, lc]);
          }
        }
      }
      // overhead cables across the street, strung between a utility pole on each kerb
      const hw = rd.d - rd.edge;
      if (!rd.elev && hw > 2.5 && hw < 13 && rd.edge - half < 9 && hash(i + 83) < 0.3) {
        const k1 = rd.d - hw - 0.7, k2 = rd.d + hw + 0.7, py = base + SINK - 0.4;
        const p1x = x + rd.dx * k1, p1z = z + rd.dz * k1, p2x = x + rd.dx * k2, p2z = z + rd.dz * k2;
        t.pole.push([p1x, py, p1z, 1, 1, 1, 0], [p2x, py, p2z, 1, 1, 1, 0]);
        const cy = py + 8.3, span = k2 - k1, cyaw = Math.atan2(-rd.dz, rd.dx);
        t.cab.push([(p1x + p2x) / 2, cy, (p1z + p2z) / 2, span, 1, 1, cyaw]);
        // and the service drop from the pole to the building
        const fx = x + nx * half, fz = z + nz * half, dl = Math.hypot(p1x - fx, p1z - fz);
        if (dl > 1) t.cab.push([(p1x + fx) / 2, cy - 1.4, (p1z + fz) / 2, dl, 1, 1, Math.atan2(-(p1z - fz) / dl, (p1x - fx) / dl)]);
      }
    }
    if (shop) {
      const [a, b, nx, nz] = face;
      const half = a ? w / 2 : d / 2, along = a ? d / 2 : w / 2;
      const fx = x + nx * half, fz = z + nz * half;
      const tx = -nz, tz = nx;
      if (glass) {
        // awning only: the glass front is built with the room
        if (hash(i + 9) < 0.75) t.awn.push([fx + nx * 0.84, base + SINK + 3.3, fz + nz * 0.84, along * 2 - 0.5, 0.08, 1.4, Math.atan2(nx, nz), AWNC[Math.floor(hash(i + 11) * AWNC.length)]]);
      } else shopFront(t, i, fx - tx * along, fz - tz * along, fx + tx * along, fz + tz * along, nx, nz, base);
    }
    kept.boxes[i] = placed.length;
    remember({ x, z, w, d, yaw, base, h, shop, poly: null });
    nBox++;
  };
  // multi-storey car parks become drivable (see carParks.js) instead of solid blocks
  {
    const parks = [];
    const want = (r) => r && r.w * r.d > 600 && Math.min(r.w, r.d) > 17.5 && Math.max(r.w, r.d) > 29;
    for (let k = goodB.length - 1; k >= 0; k--) {
      const b = goodB[k];
      if (b.kind !== K.garage || !want(b)) continue;
      parks.push({ x: b.x, z: b.z, w: b.w, d: b.d, yaw: b.yaw, h: heightOf(b.i, b.kind, b.lv, b.hd, b.w * b.d, b.x, b.z), src: ['b', k] });
    }
    for (let k = goodP.length - 1; k >= 0; k--) {
      const p = goodP[k];
      if (p.kind !== K.garage || p.area < 600) continue;
      const r = rectOf(p);
      if (!want(r)) continue;
      parks.push({ x: r.x, z: r.z, w: r.w, d: r.d, yaw: r.yaw, h: heightOf(100000 + p.i, p.kind, p.lv, p.hd, p.area, p.x, p.z), src: ['p', k] });
    }
    // a garage overlapped by another mapped building (a mall deck, a tower
    // on a podium) stays a solid block
    const inBox = (b, x, z) => { const c = Math.cos(b.yaw || 0), s = Math.sin(b.yaw || 0), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c - dz * s) < b.w / 2 && Math.abs(dx * s + dz * c) < b.d / 2; };
    const inPoly = (pts, x, z) => { let o = false; for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) { const [xa, za] = pts[a], [xb, zb] = pts[b]; if ((za > z) !== (zb > z) && x < xa + (z - za) * (xb - xa) / (zb - za)) o = !o; } return o; };
    for (let q = parks.length - 1; q >= 0; q--) {
      const pk = parks[q], self = pk.src[0] === 'b' ? goodB[pk.src[1]] : goodP[pk.src[1]];
      const c = Math.cos(pk.yaw), sn = Math.sin(pk.yaw);
      let hit = false;
      for (let a = 0; a <= 6 && !hit; a++) for (let b = 0; b <= 6 && !hit; b++) {
        const lx = (a / 6 - 0.5) * (pk.w - 2), lz = (b / 6 - 0.5) * (pk.d - 2);
        const x = pk.x + lx * c + lz * sn, z = pk.z - lx * sn + lz * c;
        for (const o of goodB) if (o !== self && Math.abs(o.x - x) < 120 && Math.abs(o.z - z) < 120 && inBox(o, x, z)) { hit = true; break; }
        if (!hit) for (const o of obstacles) if (!o.r && o.w > 3 && o.d > 3 && Math.abs(o.x - x) < 150 && Math.abs(o.z - z) < 150 && inBox(o, x, z)) { hit = true; break; }
        if (!hit) for (const o of goodP) if (o !== self && Math.abs(o.x - x) < 150 && Math.abs(o.z - z) < 150 && inPoly(o.pts, x, z)) { hit = true; break; }
      }
      if (hit) parks.splice(q, 1);
    }
    const blocked = (x, z, self) => {
      for (const o of goodB) if (o !== self && Math.abs(o.x - x) < 120 && Math.abs(o.z - z) < 120 && inBox(o, x, z)) return true;
      for (const o of obstacles) if (!o.r && Math.abs(o.x - x) < 150 && Math.abs(o.z - z) < 150 && inBox(o, x, z)) return true;
      for (const o of goodP) if (o !== self && Math.abs(o.x - x) < 150 && Math.abs(o.z - z) < 150 && inPoly(o.pts, x, z)) return true;
      const sf = net.surface(x, z, net.roadY + 6, {}, 0);
      return !!(sf && sf.edge < 1 && (sf.y > net.roadY + 0.5 || (sf.road.par && sf.road.par[sf.i]))); // a flyover or a walled deck
    };
    for (const pk of parks) { const self = pk.src[0] === 'b' ? goodB[pk.src[1]] : goodP[pk.src[1]]; pk.blocked = (x, z) => blocked(x, z, self); }
    buildCarParks(parks, { net, terrain, group, chunks, obstacles });
    const dropB = new Set(), dropP = new Set();
    for (const pk of parks) if (pk.built) { (pk.src[0] === 'b' ? dropB : dropP).add(pk.src[1]); stamp(pk.x, pk.z, pk.w, pk.d, pk.yaw); }
    for (let k = goodB.length - 1; k >= 0; k--) if (dropB.has(k)) goodB.splice(k, 1);
    for (let k = goodP.length - 1; k >= 0; k--) if (dropP.has(k)) goodP.splice(k, 1);
  }
  for (const b of goodB) emitBox(b);

  // outlines
  const emitPoly = ({ i, x, z, lv, kind, hd, pts, area }) => {
    const nv = pts.length;
    const h = heightOf(100000 + i, kind, lv, hd, area, x, z);
    const { base, dep } = groundOf([[x, z], ...pts]);
    const top = base + SINK + h;
    const t = tileOf(x, z);
    const st = kind === K.roof ? -1 : pickStyle(100000 + i, kind, h, area);
    const tall = h > 40;
    let gb = null, tw = null, ws = null;
    if (st >= 0) {
      if (tall) { gb = t.wallsTall || (t.wallsTall = new GeoBuilder()); ws = t.wstTall; } else { gb = t.walls || (t.walls = new GeoBuilder()); ws = t.wst; }
      tw = STYLES[st].tile;
    }
    t.flat = t.flat || new GeoBuilder();
    const y0 = kind === K.roof ? base + SINK + 4.1 : base - dep, y1 = kind === K.roof ? base + SINK + 4.6 : top;
    // walls, with UVs in metres / facade tile
    let u = 0;
    const rd = toRoad(x, z);
    const shopP = kind === K.commercial ? 1 : kind === K.church || kind === K.civic || kind === K.roof ? 0 : 0.5;
    for (let k = 0; k < nv; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % nv];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nx = (bz - az) / len, nz = -(bx - ax) / len;
      const target = gb || t.flat;
      const tile = tw || [10, 10];
      const b0 = target.count;
      target.vert(ax, y0, az, u / tile[0], 0, nx, 0, nz);
      target.vert(bx, y0, bz, (u + len) / tile[0], 0, nx, 0, nz);
      target.vert(bx, y1, bz, (u + len) / tile[0], (y1 - y0) / tile[1], nx, 0, nz);
      target.vert(ax, y1, az, u / tile[0], (y1 - y0) / tile[1], nx, 0, nz);
      target.quad(b0, b0 + 3, b0 + 2, b0 + 1);
      if (ws) ws.push(st, st, st, st);
      u += len;
      obstacles.push({ x: (ax + bx) / 2, z: (az + bz) / 2, w: len, d: 0.8, yaw: Math.atan2(nx, nz), h: y1 });
      // shop fronts along street-facing walls of low and mid-rise blocks
      if (rd && h < 120 && shopP && len > 4 && (nx * rd.dx + nz * rd.dz) > 0.6 && hash(100000 + i * 31 + k) < shopP) {
        // the street must actually be in front of this wall
        const mx = (ax + bx) / 2 + nx * 8, mz = (az + bz) / 2 + nz * 8;
        if (net.roadNear(mx, mz, 4, -1, true)) { shopFront(t, 100000 + i * 31 + k, ax, az, bx, bz, nx, nz, base); nShop++; }
      }
    }
    // roof cap
    const contour = pts.map(([px, pz]) => new THREE.Vector2(px, pz));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const b0 = t.flat.count;
    for (const [px, pz] of pts) t.flat.vert(px, y1, pz, 0.02, 0.02, 0, 1, 0);
    for (const [a, b, c] of tris) {
      // keep the cap facing up
      const [ax, az] = pts[a], [bx, bz] = pts[b], [cx, cz] = pts[c];
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (ny > 0) t.flat.tri(b0 + a, b0 + b, b0 + c); else t.flat.tri(b0 + a, b0 + c, b0 + b);
    }
    if (kind === K.roof) {
      const b1 = t.flat.count;
      for (const [px, pz] of pts) t.flat.vert(px, y0, pz, 0.02, 0.02, 0, -1, 0);
      for (const [a, b, c] of tris) t.flat.tri(b1 + a, b1 + c, b1 + b);
    }
    if (h < 40 && area > 200) {
      for (let q = 0; q < Math.min(4, area / 400); q++) {
        const [px, pz] = pts[Math.floor(hash(i * 7 + q) * nv)];
        const tx = x + (px - x) * 0.5, tz = z + (pz - z) * 0.5;
        t.tank.push([tx, top, tz, 0.9, 1.8, 0.9, 0, TANKC[Math.floor(hash(i * 5 + q) * TANKC.length)]]);
      }
    }
    stampPoly(stamp, pts);
    kept.polys[i] = placed.length;
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const [px, pz] of pts) { mnx = Math.min(mnx, px); mxx = Math.max(mxx, px); mnz = Math.min(mnz, pz); mxz = Math.max(mxz, pz); }
    remember({ x, z, w: mxx - mnx, d: mxz - mnz, yaw: 0, base, h, poly: pts });
    nPoly++;
  };
  for (const p of goodP) emitPoly(p);

  // ------------------------------------------------------------ meshes
  const box = sh('osmBox', () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const gable = sh('osmGable', () => gableGeo());
  const tank = sh('osmTankGeo', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), ax = new THREE.Vector3(1, 0, 0);
  const inst = (geo, mat, list, tilt = 0, shadow = true, colors = true) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const colored = colors && list[0].length > 7;
    list.forEach((e, n) => {
      p.set(e[0], e[1], e[2]); q.setFromAxisAngle(up, e[6]);
      if (tilt) q.multiply(qt.setFromAxisAngle(ax, tilt));
      sc.set(e[3], e[4], e[5]); m4.compose(p, q, sc); im.setMatrixAt(n, m4);
      if (colored) im.setColorAt(n, e[7]);
    });
    im.castShadow = shadow; im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  };
  let nMesh = 0;
  for (const t of tiles.values()) {
    const near = new THREE.Group(), far = new THREE.Group(), detail = new THREE.Group();
    for (const g of [near, far, detail]) { g.userData.center = new THREE.Vector2(t.cx, t.cz); g.userData.half = TILE / 2; }
    near.userData.range = 1600;
    far.userData.range = 4200;
    detail.userData.range = 650;
    const add = (g, m) => { if (m) { g.add(m); nMesh++; } };
    const boxes = (list) => {
      if (!list.length) return null;
      const geo = box.clone();
      geo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(Float32Array.from(list, (e) => e[7]), 1));
      return inst(geo, ATLAS.inst, list, 0, true, false);
    };
    const walls = (gb, st) => {
      if (!gb) return null;
      const geo = gb.build();
      geo.setAttribute('aStyle', new THREE.Float32BufferAttribute(st, 1));
      const m = new THREE.Mesh(geo, ATLAS.plain); m.castShadow = m.receiveShadow = true;
      return m;
    };
    add(near, boxes(t.box));
    add(far, boxes(t.tall));
    add(near, walls(t.walls, t.wst));
    add(far, walls(t.wallsTall, t.wstTall));
    if (t.flat) { const m = new THREE.Mesh(t.flat.build(), flatMat); m.castShadow = m.receiveShadow = true; add(near, m); }
    add(near, inst(gable, roofMat, t.gable));
    add(near, inst(box, flatMat, t.cap));
    add(detail, inst(box, ledgeMat, t.ledge, 0, false));
    add(detail, inst(box, ledgeMat, t.sill, 0, false));
    add(detail, inst(box, SHOP, t.shop, 0, false));
    add(detail, inst(box, awnMat, t.awn, 0.22, false));
    if (DETAILS.tank) {
      add(detail, inst(DETAILS.tank, DETAILS.mat, t.tank.map((e) => [e[0], e[1], e[2], e[3] / 0.9, e[4] / 1.8, e[5] / 0.9, e[6] + e[0] * 0.37, e[7]]), 0, false));
      add(detail, inst(DETAILS.ac, DETAILS.mat, t.ac, 0, false, false));
      add(detail, inst(DETAILS.balcony, DETAILS.mat, t.bal, 0, true, false));
      add(detail, inst(DETAILS.laundry, DETAILS.clothMat, t.laun, 0, false, false));
      add(detail, inst(DETAILS.pipe, DETAILS.pipeMat, t.pipe, 0, false, false));
      add(detail, inst(DETAILS.cable, DETAILS.cableMat, t.cab, 0, false, false));
      add(detail, inst(DETAILS.pole, DETAILS.pipeMat, t.pole, 0, true, false));
    } else add(detail, inst(tank, tankMat, t.tank, 0, false));
    for (const g of [near, far, detail]) if (g.children.length) { group.add(g); chunks.push(g); }
  }

  // ------------------------------------------------------------ signs
  const signs = buildSignList(placed, grid, gkey, kept, net, toRoad);
  let signAnim = () => {};
  if (signSink) signSink.push(...signs);
  else { const pool = signPool(group, mats); pool.set(signs); signAnim = pool.animate; }
  const shops = createGlassShops(glassList, { group, ATLAS, SHOP, boxGeo: box });
  const animate = (dt, cam) => { signAnim(dt, cam); shops.animate(dt, cam); };
  console.log(`osm buildings: ${nBox} boxes, ${nPoly} outlines, ${nDrop} dropped, ${nFixed} refitted (${nFold} folded outlines), ${nCut} trimmed, ${nShop} shop fronts (${glassList.length} walk-in), ${signs.length} signs, ${nMesh} meshes, ${(performance.now() - t0).toFixed(0)} ms`);
  return { animate };
}

function stampPoly(stamp, pts) {
  // stamp the bounding box of each edge's inner strip (cheap, good enough)
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  stamp((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0, pts);
}

// ---------------------------------------------------------------- signs
// Names were parodied when the map data was built (tools: process_tiles.py),
// but chains not on its brand list only had one letter changed. The common ones
// get a clearer parody here.
const STRONGER = [
  [/Philippine Bosiness Bank/i, 'Philippine Busyness Bank'], [/Asie United Bank/i, 'Asia Untied Bank'], [/Philtrost Bank/i, 'Philtrust-Me Bank'],
  [/Bank of Commerca/i, 'Bank of Commas'], [/Robinsens/i, 'Robbinsons'], [/Savamore/i, 'SaveLots'], [/Ace Herdware/i, 'Ace Hardwear'],
  [/Kenny Rogers Roastars/i, 'Kenny Rodgers Roasters'], [/M Lhuellier/i, 'M Luiller'], [/Cebuano Lhuiller/i, 'Cebuana Lullier'],
  [/Mightee Mert/i, 'Mighty Mart-ish'], [/Minuta Burger/i, 'Minute-ish Burger'], [/Office Werehouse/i, 'Office Wherehouse'],
  [/Social Security Systam/i, 'Social Secure-ity System'], [/PCSO Latto/i, 'PSCO Lotta'], [/\bHonde\b/, 'Hondo'], [/Phoanix/i, 'Phoenics'],
  [/Saaoil/i, 'Seaoyl'], [/Totel/i, 'TotalE'], [/Flyeng V/i, 'Flying Vee'], [/Motortrada/i, 'Motortrader'], [/Uncle Jon's/i, "Uncle Juan's"],
];
const stronger = (n) => { if (!n) return n; for (const [re, to] of STRONGER) if (re.test(n)) return n.replace(re, to); return n; };
const CATC = {
  1: [['#c8312b', '#fff'], ['#f2c230', '#222'], ['#1d5fa8', '#fff'], ['#2d8a4b', '#fff'], ['#e8732a', '#fff'], ['#f4f1ea', '#c8312b']],
  2: [['#c8312b', '#ffd23a'], ['#ffd23a', '#c8312b'], ['#2b2b2b', '#f7e7c3'], ['#6b3a1f', '#fff'], ['#e8732a', '#fff']],
  3: [['#16324f', '#fff'], ['#0f5aa6', '#ffd23a'], ['#b31b1b', '#fff'], ['#f4f1ea', '#16324f']],
  4: [['#2d8a4b', '#fff'], ['#f4f1ea', '#2d8a4b'], ['#c8312b', '#fff']],
  5: [['#2b2b2b', '#e8d7a8']], 6: [['#d32f2f', '#fff'], ['#f2c230', '#1d5fa8']], 7: [['#3a3a3a', '#fff']], 8: [['#2f3b45', '#fff']],
};
function buildSignList(placed, grid, gkey, kept, net, toRoad) {
  const signs = [];
  const faceOf = (b, px, pz) => {
    // the wall of building b nearest the street in front of the place
    const rd = toRoad(px, pz) || toRoad(b.x, b.z);
    const dx = rd ? rd.dx : 1, dz = rd ? rd.dz : 0;
    if (b.poly) {
      const pts = b.poly; let best = null, bs = -Infinity;
      for (let k = 0; k < pts.length; k++) {
        const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length];
        const len = Math.hypot(bx - ax, bz - az); if (len < 3) continue;
        const nx = (bz - az) / len, nz = -(bx - ax) / len;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const sc = (nx * dx + nz * dz) * 2 - Math.hypot(mx - px, mz - pz) / 30;
        if (sc > bs) { bs = sc; best = [mx, mz, nx, nz, len]; }
      }
      return best;
    }
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    let best = null, bd = -2;
    for (const [a, bb] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = a * c + bb * s, nz = -a * s + bb * c, dot = nx * dx + nz * dz;
      if (dot > bd) { bd = dot; const half = a ? b.w / 2 : b.d / 2; best = [b.x + nx * half, b.z + nz * half, nx, nz, a ? b.d : b.w]; }
    }
    return best;
  };
  // shops, cafes, banks...: a board over the shop front of the building they're in
  const used = new Map();
  for (const [x, z, cat, name] of BLD.pois) {
    let bi = -1, bd = 32;
    const gx = Math.floor(x / 24), gz = Math.floor(z / 24);
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      const a = grid.get((gx + ix) * 100003 + gz + iz); if (!a) continue;
      for (const k of a) { const b = placed[k]; const d = Math.hypot(b.x - x, b.z - z) - Math.min(b.w, b.d) * 0.4; if (d < bd) { bd = d; bi = k; } }
    }
    if (bi < 0) continue;
    const b = placed[bi];
    const f = faceOf(b, x, z); if (!f) continue;
    const key = bi + ':' + f[0].toFixed(1);
    const slot = used.get(key) || 0; used.set(key, slot + 1);
    const w = Math.min(4.6, Math.max(2.4, f[4] - 0.6));
    const off = (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * (w + 0.4);
    if (Math.abs(off) > f[4] / 2 + 1) continue;
    const tx = -f[3], tz = f[2];
    const pal = CATC[cat] || CATC[1];
    const [bg, fg] = pal[Math.floor(hash(signs.length + 3) * pal.length)];
    const y = b.base + SINK + (b.h > 5 ? 3.95 : b.h - 0.6);
    signs.push({ x: f[0] + f[2] * 0.3 + tx * off, y, z: f[1] + f[3] * 0.3 + tz * off, nx: f[2], nz: f[3], w, h: 0.95, text: stronger(name), bg, fg, big: false });
  }
  // named buildings (malls, towers, churches, schools): a big sign near the top
  for (const [type, idx, name] of BLD.names) {
    const k = type ? kept.polys[idx] : kept.boxes[idx];
    if (k < 0) continue;
    const b = placed[k];
    if (b.h < 9 && b.w * b.d < 500) continue;
    const f = faceOf(b, b.x, b.z); if (!f) continue;
    const w = Math.min(f[4] * 0.75, Math.max(6, Math.min(22, name.length * 1.1)));
    const y = b.base + SINK + Math.max(5, b.h - (b.h > 30 ? 4 : 2.2));
    signs.push({ x: f[0] + f[2] * 0.3, y, z: f[1] + f[3] * 0.3, nx: f[2], nz: f[3], w, h: w * 0.2, text: stronger(name), bg: 'rgba(0,0,0,0)', fg: '#ffffff', big: true });
  }
  return signs;
}

// Most shop signs in the city have been up for years: sun-bleached, streaked
// with dirt, peeling and rusting at the edges. Seeded by the sign's position,
// so a sign looks the same every time it is drawn.
function weatherSign(ctx, W, H, s) {
  let q = (Math.floor(s.x * 7.3) * 73856093) ^ (Math.floor(s.z * 5.1) * 19349663);
  const r = () => ((q = Math.imul(q, 1103515245) + 12345 >>> 0) / 4294967296);
  r(); r();
  const age = r();
  if (age < 0.3) return;
  const k = (age - 0.3) / 0.7;
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = `rgba(236,230,214,${(s.big ? 0.12 : 0.18) + k * (s.big ? 0.18 : 0.4)})`;
  ctx.fillRect(0, 0, W, H);
  if (!s.big) {
    for (let i = 0; i < 4 + k * 10; i++) {
      const x = r() * W, len = H * (0.3 + r() * 0.8);
      const g = ctx.createLinearGradient(0, 0, 0, len);
      g.addColorStop(0, `rgba(40,32,22,${0.25 + k * 0.3})`); g.addColorStop(1, 'rgba(40,32,22,0)');
      ctx.fillStyle = g; ctx.fillRect(x, 0, 2 + r() * 6, len);
    }
    for (let i = 0; i < k * 9; i++) {
      ctx.fillStyle = r() < 0.5 ? `rgba(220,214,200,${0.5 + r() * 0.4})` : `rgba(150,140,120,${0.4 + r() * 0.4})`;
      ctx.fillRect(r() * W, r() * H, 4 + r() * 22, 3 + r() * 10);
    }
    ctx.fillStyle = `rgba(120,60,25,${0.25 + k * 0.45})`;
    for (const cx of [0, W]) for (let i = 0; i < 6; i++) ctx.fillRect(cx - (cx ? 10 + r() * 14 : 0), H * (0.5 + r() * 0.5), 6 + r() * 12, 3 + r() * 6);
    ctx.fillStyle = `rgba(30,25,18,${0.2 + k * 0.3})`; ctx.fillRect(0, H - 6, W, 6);
  }
  ctx.restore();
}

// Only the signs near the camera exist as meshes; each gets its own small
// canvas texture when it comes into range.
export function signPool(group, mats) {
  const SMALL = 140, BIG = 650, MAX = 44;
  const cell = 120;
  let signs = [], idx = new Map(), bigs = [];
  // (the seamless map swaps the list as tiles come and go: boards still
  // wanted keep their canvas, keyed by the sign itself)
  const set = (list) => {
    signs = list; idx = new Map();
    signs.forEach((s, i) => {
      const k = Math.floor(s.x / cell) * 100003 + Math.floor(s.z / cell);
      let a = idx.get(k); if (!a) idx.set(k, (a = [])); a.push(i);
    });
    bigs = signs.map((s, i) => (s.big ? i : -1)).filter((i) => i >= 0);
    acc = 1;
  };
  const plane = new THREE.PlaneGeometry(1, 1);
  const pool = [];
  const active = new Map(); // sign -> pool entry
  const free = [];
  const mk = () => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0, transparent: true, roughness: 0.6 });
    mats.facades.push(mat);
    const m = new THREE.Mesh(plane, mat); m.visible = false; group.add(m);
    const e = { c, ctx: c.getContext('2d'), tex, m };
    pool.push(e); free.push(e);
  };
  for (let i = 0; i < MAX; i++) mk();
  const draw = (e, s) => {
    const { c, ctx } = e;
    const W = s.big ? 512 : 256, H = Math.max(48, Math.round(W * s.h / s.w));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; e.tex.dispose(); }
    ctx.clearRect(0, 0, W, H);
    if (!s.big) { ctx.fillStyle = s.bg; ctx.fillRect(0, 0, W, H); ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, H - 4, W, 4); }
    ctx.fillStyle = s.fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let fs = H * 0.62;
    const font = (z) => `${s.big ? 800 : 700} ${z}px "Segoe UI", Arial, sans-serif`;
    ctx.font = font(fs);
    const tw = ctx.measureText(s.text).width;
    if (tw > W * 0.92) { fs *= W * 0.92 / tw; ctx.font = font(fs); }
    if (s.big) { ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 6; }
    ctx.fillText(s.text, W / 2, H / 2 + 1);
    ctx.shadowBlur = 0;
    weatherSign(ctx, W, H, s);
    e.tex.needsUpdate = true;
    e.m.position.set(s.x, s.y, s.z);
    e.m.rotation.set(0, Math.atan2(s.nx, s.nz), 0);
    e.m.scale.set(s.w, s.h, 1);
    e.m.visible = true;
  };
  let acc = 1;
  const want = [];
  const animate = (dt, cam) => {
    if (!cam || (acc += dt) < 0.3) return;
    acc = 0;
    want.length = 0;
    const cx = Math.floor(cam.x / cell), cz = Math.floor(cam.z / cell);
    const R = Math.ceil(SMALL / cell);
    for (let ix = -R; ix <= R; ix++) for (let iz = -R; iz <= R; iz++) {
      const a = idx.get((cx + ix) * 100003 + cz + iz); if (!a) continue;
      for (const i of a) { const s = signs[i]; if (s.big) continue; const d = Math.hypot(s.x - cam.x, s.z - cam.z); if (d < SMALL) want.push([d, i]); }
    }
    for (const i of bigs) { const s = signs[i]; const d = Math.hypot(s.x - cam.x, s.z - cam.z); if (d < BIG) want.push([d * 0.35, i]); }
    want.sort((a, b) => a[0] - b[0]);
    const keep = new Set();
    for (let k = 0; k < Math.min(MAX, want.length); k++) keep.add(signs[want[k][1]]);
    for (const [sg, e] of active) if (!keep.has(sg)) { e.m.visible = false; active.delete(sg); free.push(e); }
    let budget = 6;
    for (const sg of keep) {
      if (active.has(sg) || !free.length || budget-- <= 0) continue;
      const e = free.pop(); draw(e, sg); active.set(sg, e);
    }
  };
  return { set, animate };
}

// ---------------------------------------------------------------- fitting
export function resolver(net, nearRoad) {
  const Y = net.roadY, o = {};
  // how far (x, z) is inside a street + its pavement (> 0 = inside), and
  // the way out (o.nx, o.nz)
  const corridor = (x, z) => {
    if (!nearRoad(x, z)) return 0;
    const c = 16, cx = Math.floor(x / c), cz = Math.floor(z / c);
    let best = 0;
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      const arr = net.fine.at(cx + ix, cz + iz);
      if (!arr) continue;
      for (let k = 0; k < arr.length; k += 2) {
        const rd = net.roads[arr[k]], i = arr[k + 1];
        if (rd.carpark) continue; // (a rebuilt tile's own car park decks)
        const dx = x - rd.px[i], dz = z - rd.pz[i];
        if (Math.abs(dx * rd.tx[i] + dz * rd.tz[i]) > rd.step * 0.75 + 0.3) continue;
        const lat = dx * rd.rx[i] + dz * rd.rz[i];
        const reach = rd.width[i] * 0.5 + (rd.walk && rd.py[i] < Y + 0.3 ? rd.walk : 0.4) + 0.3;
        const pen = reach - Math.abs(lat);
        if (pen > best) { best = pen; const sg = lat < 0 ? -1 : 1; o.nx = rd.rx[i] * sg; o.nz = rd.rz[i] * sg; }
      }
    }
    return best;
  };
  // footprints already placed, in 20 m cells
  const cells = new Map(), CS = 20;
  const insert = (f, x0, z0, x1, z1) => {
    for (let i = Math.floor(x0 / CS); i <= Math.floor(x1 / CS); i++) for (let j = Math.floor(z0 / CS); j <= Math.floor(z1 / CS); j++) {
      const k = i * 100003 + j; let a = cells.get(k); if (!a) cells.set(k, (a = [])); a.push(f);
    }
  };
  const inside = (f, x, z) => {
    if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) return false;
    if (f.pts) {
      let c = false; const p = f.pts;
      for (let a = 0, b = p.length - 1; a < p.length; b = a++) {
        if ((p[a][1] > z) !== (p[b][1] > z) && x < (p[b][0] - p[a][0]) * (z - p[a][1]) / (p[b][1] - p[a][1]) + p[a][0]) c = !c;
      }
      return c;
    }
    const dx = x - f.x, dz = z - f.z;
    return Math.abs(dx * f.c - dz * f.s) < f.hw - 0.05 && Math.abs(dx * f.s + dz * f.c) < f.hd - 0.05;
  };
  const claimed = (x, z) => {
    const a = cells.get(Math.floor(x / CS) * 100003 + Math.floor(z / CS));
    if (a) for (const f of a) if (inside(f, x, z)) return true;
    return false;
  };
  const bad = (x, z) => corridor(x, z) > 0 || claimed(x, z);

  const fixBox = (b) => {
    const area0 = b.w * b.d;
    let cut = false;
    for (let it = 0; it < 5; it++) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw), hw = b.w / 2, hd = b.d / 2;
      // perimeter samples (just inside the walls) and a coarse interior grid
      const pts = [];
      const nx = Math.max(1, Math.ceil(b.w / 1.5)), nz = Math.max(1, Math.ceil(b.d / 1.5));
      for (let q = 0; q <= nx; q++) { const lx = -hw + 0.1 + (b.w - 0.2) * q / nx; pts.push([lx, -hd + 0.1], [lx, hd - 0.1]); }
      for (let q = 1; q < nz; q++) { const lz = -hd + 0.1 + (b.d - 0.2) * q / nz; pts.push([-hw + 0.1, lz], [hw - 0.1, lz]); }
      for (let lx = -hw + 3; lx < hw - 1; lx += 3) for (let lz = -hd + 3; lz < hd - 1; lz += 3) pts.push([lx, lz]);
      pts.push([0, 0]);
      let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity, nb = 0;
      for (const [lx, lz] of pts) {
        if (!bad(b.x + lx * c + lz * s, b.z - lx * s + lz * c)) continue;
        nb++;
        mnx = Math.min(mnx, lx); mxx = Math.max(mxx, lx); mnz = Math.min(mnz, lz); mxz = Math.max(mxz, lz);
      }
      if (!nb) return cut ? 2 : 1;
      if (nb > pts.length * 0.6) return 0;
      // cheapest single cut that clears every offending sample
      const opts = [[hw - (mnx - 0.3), 0, 1], [(mxx + 0.3) + hw, 0, -1], [hd - (mnz - 0.3), 1, 1], [(mxz + 0.3) + hd, 1, -1]];
      opts.sort((p, q) => p[0] - q[0]);
      const [k, axis, side] = opts[0];
      if (axis === 0) {
        b.w -= k; const sh = -side * k / 2; b.x += sh * c; b.z -= sh * s;
      } else {
        b.d -= k; const sh = -side * k / 2; b.x += sh * s; b.z += sh * c;
      }
      cut = true;
      if (b.w < 2.5 || b.d < 2.5 || b.w * b.d < area0 * 0.35) return 0;
    }
    return 0;
  };
  const claimBox = (b) => {
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), r = Math.hypot(b.w, b.d) / 2;
    insert({ x: b.x, z: b.z, c, s, hw: b.w / 2, hd: b.d / 2, x0: b.x - r, x1: b.x + r, z0: b.z - r, z1: b.z + r }, b.x - r, b.z - r, b.x + r, b.z + r);
  };
  const perim = (pts, fn) => {
    let n = 0, nb = 0;
    for (let k = 0; k < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length];
      const m = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2));
      for (let q = 0; q < m; q++) { n++; if (fn(ax + (bx - ax) * q / m, az + (bz - az) * q / m)) nb++; }
    }
    return nb / Math.max(1, n);
  };
  const fixPoly = (pts) => {
    let moved = false;
    for (let it = 0; it < 2; it++) {
      for (const v of pts) {
        const pen = corridor(v[0], v[1]);
        if (pen > 0) { v[0] += o.nx * (pen + 0.2); v[1] += o.nz * (pen + 0.2); moved = true; }
      }
    }
    if (perim(pts, (x, z) => corridor(x, z) > 0) > 0.04 || perim(pts, (x, z) => corridor(x, z) > 0.9) > 0) return 0;
    if (perim(pts, claimed) > 0.25) return 0;
    return moved ? 2 : 1;
  };
  const claimPoly = (pts) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    insert({ pts, x0, x1, z0, z1 }, x0, z0, x1, z1);
  };
  return { fixBox, claimBox, fixPoly, claimPoly, corridor, claimed };
}

// raw footprints of a building slice as [x, z, w, d, yaw] (the seamless map
// stamps a neighbouring tile's buildings so its gap fillers keep off them)
export function footprints(bld) {
  const out = [], q = bld.q || 4, ox = bld.ox || 0, oz = bld.oz || 0;
  let dv = bytes(bld.boxes);
  for (let i = 0; i < bld.nBoxes; i++) {
    const o = i * 14;
    out.push([dv.getInt16(o, true) / q + ox, dv.getInt16(o + 2, true) / q + oz, dv.getUint16(o + 4, true) / 20, dv.getUint16(o + 6, true) / 20, -dv.getUint16(o + 8, true) / 65535 * Math.PI]);
  }
  dv = bytes(bld.polys);
  let o = 0;
  for (let i = 0; i < bld.nPolys; i++) {
    const x = dv.getInt16(o, true) / q + ox, z = dv.getInt16(o + 2, true) / q + oz, nv = dv.getUint8(o + 4);
    o += 10;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < nv; k++) {
      const px = x + dv.getInt16(o, true) / 20, pz = z + dv.getInt16(o + 2, true) / 20; o += 4;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz);
    }
    if (nv) out.push([(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0]);
  }
  return out;
}

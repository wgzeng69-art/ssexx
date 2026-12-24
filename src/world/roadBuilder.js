import * as THREE from 'three';
import { buildCityRoads } from './cityRoads.js';
import { GeoBuilder, sweepProfile, zoneRuns } from './geomUtil.js';
import { ZONES, MAP } from './trackData.js';
import {
  makeRoadTexture, makeConcreteTexture, makeSidewalkTexture, makeCurbTexture,
  makeBannerTexture, makeGroundNoise,
} from '../render/textures.js';

// Builds the drivable road surface plus all road-attached structures:
// shoulders, sidewalks, barriers, guardrails, the bridge and the tunnel.
// Split zone runs where a side street meets this side of the road (bit 1 =
// left, 2 = right, 4 = centre) so kerbs, rails and barriers leave a gap.
function openRuns(runs, jn, side, N) {
  if (!jn) return runs;
  const bit = side < 0 ? 1 : 2;
  const out = [];
  for (const run of runs) {
    let st = -1;
    for (let j = 0; j <= run.count; j++) {
      const i = (run.i0 + j) % N;
      const open = j < run.count && !(jn[i] & bit);
      if (open && st < 0) st = j;
      else if (!open && st >= 0) {
        if (j - st > 1) out.push({ zone: run.zone, i0: (run.i0 + st) % N, count: j - st });
        st = -1;
      }
    }
  }
  return out;
}

export function buildRoad(track, mats, net = null) {
  const jn = net ? net.roads[0].junction : null;
  const group = new THREE.Group();
  group.name = 'road';
  const N = track.N;

  // ---------- road surface ----------
  const { map, rough } = makeRoadTexture();
  const noise = makeGroundNoise();
  const grain = noise.clone(); grain.repeat.set(10, 16); grain.needsUpdate = true;
  const roadMat = new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0, color: '#ffffff', bumpMap: grain, bumpScale: 0.6 });
  // world-space wear: big repaired/faded patches, lighter aged asphalt, and
  // puddles that turn to mirrors when it rains (uWet driven by environment)
  const uWet = { value: 0 };
  roadMat.userData.uWet = uWet;
  roadMat.onBeforeCompile = (sh) => {
    sh.uniforms.uWet = uWet; sh.uniforms.uRN = { value: noise };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRW; uniform float uWet; uniform sampler2D uRN;\nfloat roadPuddle;')
      .replace('#include <map_fragment>', `#include <map_fragment>
  vec3 rnL = texture2D(uRN, vRW.xz * 0.0045).rgb, rnM = texture2D(uRN, vRW.xz * 0.031).rgb;
  float paint = smoothstep(0.12, 0.3, dot(diffuseColor.rgb, vec3(0.33)));
  float age = 0.82 + 0.42 * rnL.b + 0.18 * (rnM.g - 0.5);
  float patchA = smoothstep(0.62, 0.66, rnM.b) * 0.35;
  vec3 asphalt = diffuseColor.rgb * age * (1.0 - patchA) * vec3(1.0, 0.99, 0.97);
  vec3 lines = diffuseColor.rgb * (0.72 + 0.28 * smoothstep(0.25, 0.6, rnM.r)) ;
  diffuseColor.rgb = mix(asphalt, lines, paint);
  roadPuddle = smoothstep(0.56, 0.68, rnL.g + (rnM.r - 0.5) * 0.25) * uWet;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor * (0.9 + 0.2 * rnM.r), 0.04, roadPuddle);
  diffuseColor.rgb *= 1.0 - roadPuddle * 0.4;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize(mix(normal, normalize(vNormal), roadPuddle));');
  };
  Object.defineProperty(roadMat, 'flatShading', { value: false, writable: true, configurable: true }); // its puddle shader needs the smooth normal
  mats.road = roadMat;
  if (net && net.city) {
    // a real city: just its streets (no loop)
    const concTex = makeConcreteTexture();
    const concMat = new THREE.MeshStandardMaterial({ map: concTex, color: '#b9b6ae', roughness: 0.9, side: THREE.DoubleSide });
    const walkMat = new THREE.MeshStandardMaterial({ map: makeSidewalkTexture(), roughness: 0.9, side: THREE.DoubleSide });
    mats.barrier = concMat;
    mats.city = { road: roadMat, walk: walkMat, conc: concMat };
    // seamless map: the tiles are built around the camera as you go (RoadStream)
    if (net.stream) return { group, chunks: [], obstacles: [], tunnelInfo: { ranges: [], portals: [] } };
    const obstacles = [];
    const { chunks } = buildCityRoads(net, group, roadMat, walkMat, concMat, obstacles);
    return { group, chunks, obstacles, tunnelInfo: { ranges: [], portals: [] } };
  }
  const rb = new GeoBuilder();
  const vPer = 1 / 24; // texture repeats every 24 m
  for (let i = 0; i <= N; i++) {
    const k = i % N;
    const hw = track.width[k] * 0.5;
    const y = track.py[k] + 0.02;
    const v = i * track.step * vPer;
    rb.vert(track.px[k] - track.rx[k] * hw, y, track.pz[k] - track.rz[k] * hw, 0, v);
    rb.vert(track.px[k] + track.rx[k] * hw, y, track.pz[k] + track.rz[k] * hw, 1, v);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    rb.quad(a, b, d, c);
  }
  const roadGeo = rb.build(true);
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = true;
  group.add(road);

  // ---------- shoulders (gravel/concrete strip + skirt into terrain) ----------
  const concTex = makeConcreteTexture();
  const shoulderMat = new THREE.MeshStandardMaterial({ map: concTex, color: '#8a8780', roughness: 0.95, side: THREE.DoubleSide });
  const sb = new GeoBuilder();
  const runs = zoneRuns(track);
  for (const side of [-1, 1]) {
    for (const run of openRuns(runs, jn, side, N)) {
      if (run.zone === ZONES.bridge.id || run.zone === ZONES.tunnel.id) continue;
      sweepProfile(sb, track, run.i0, run.count, side, [[0, 0.015], [1.6, 0.0], [3.2, -0.9]], 0, 0.25);
    }
  }
  const shoulders = new THREE.Mesh(sb.build(true), shoulderMat);
  shoulders.receiveShadow = true;
  group.add(shoulders);

  // ---------- barriers by zone ----------
  const barrierMat = new THREE.MeshStandardMaterial({ map: concTex, color: '#c9c6bf', roughness: 0.85, side: THREE.DoubleSide });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#b7bcc2', roughness: 0.35, metalness: 0.85, side: THREE.DoubleSide });
  const walkMat = new THREE.MeshStandardMaterial({ map: makeSidewalkTexture(), roughness: 0.9, side: THREE.DoubleSide });
  mats.barrier = barrierMat; mats.steel = steelMat;
  const bb = new GeoBuilder(); // concrete
  const gb = new GeoBuilder(); // steel
  const wb = new GeoBuilder(); // sidewalk
  const jersey = [[0, 0], [0.12, 0.08], [0.2, 0.32], [0.32, 0.85], [0.45, 0.85], [0.5, 0], [0.5, -0.6]];
  const parapet = [[0, 0], [0, 1.1], [0.35, 1.1], [0.35, -0.3]];
  const curbWalk = [[0, 0], [0, 0.18], [0.1, 0.2], [5.5, 0.2], [5.6, -0.8]];
  const rail = [[0, 0.62], [0.08, 0.68], [0.08, 0.78], [0, 0.84]];
  const postIdx = [];
  for (const side of [-1, 1]) {
    for (const run of (run0 => run0)(openRuns(runs, jn, side, N))) {
      const z = run.zone;
      if (z === ZONES.city.id) {
        sweepProfile(wb, track, run.i0, run.count, side, curbWalk, 0.35, 0.25);
        sweepProfile(gb, track, run.i0, run.count, side, [[0, 0.95], [0.05, 1.0], [0.05, 1.05], [0, 1.1]], 0.85, 0.25);
        for (let j = 0; j < run.count; j += 2) postIdx.push([(run.i0 + j) % N, side, 0.85, 1.05, 0.05]);
      } else if (z === ZONES.highway.id) {
        sweepProfile(bb, track, run.i0, run.count, side, jersey, 0.6, 0.25);
      } else if (z === ZONES.bridge.id) {
        sweepProfile(bb, track, run.i0, run.count, side, parapet, 0.6, 0.25);
        sweepProfile(gb, track, run.i0, run.count, side, [[0.05, 1.1], [0.05, 1.5], [0.15, 1.5], [0.15, 1.1]], 0.6, 0.25);
      } else if (z === ZONES.tunnel.id) {
        // handled by tunnel tube
      } else {
        sweepProfile(gb, track, run.i0, run.count, side, rail, 0.7, 0.25);
        for (let j = 0; j < run.count; j += 2) postIdx.push([(run.i0 + j) % N, side, 0.75, 0.8, 0.1]);
      }
    }
  }
  // guardrail posts as one instanced mesh
  const postGeo = new THREE.BoxGeometry(1, 1, 1);
  postGeo.translate(0, 0.5, 0);
  const posts = new THREE.InstancedMesh(postGeo, steelMat, postIdx.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  postIdx.forEach(([i, side, off, h, w], n) => {
    const hw = track.width[i] * 0.5 + off + 0.04;
    p.set(track.px[i] + track.rx[i] * hw * side, track.py[i] - 0.3, track.pz[i] + track.rz[i] * hw * side);
    q.setFromAxisAngle(up, Math.atan2(track.tx[i], track.tz[i]));
    sc.set(w, h + 0.3, w);
    m4.compose(p, q, sc);
    posts.setMatrixAt(n, m4);
  });
  posts.castShadow = true;
  group.add(posts);

  const bm = new THREE.Mesh(bb.build(true), barrierMat);
  bm.castShadow = true; bm.receiveShadow = true;
  const gm = new THREE.Mesh(gb.build(true), steelMat);
  gm.castShadow = true;
  const wm = new THREE.Mesh(wb.build(true), walkMat);
  wm.receiveShadow = true;
  group.add(bm, gm, wm);

  // ---------- tunnel ----------
  const tunnelInfo = buildTunnel(track, runs, group, concTex, mats);
  // ---------- bridge ----------
  buildBridge(track, runs, group, concTex, steelMat);
  // ---------- start line & curbs ----------
  mats._jn = jn;
  buildStartArea(track, group, mats);
  delete mats._jn;
  // ---------- the city's other streets ----------
  if (net) buildNetRoads(net, group, roadMat, walkMat, shoulderMat);

  return { group, tunnelInfo };
}

function buildTunnel(track, runs, group, concTex, mats) {
  const N = track.N;
  const wallMat = new THREE.MeshStandardMaterial({ map: concTex, color: '#a7a39a', roughness: 0.9, side: THREE.DoubleSide });
  const lightMat = new THREE.MeshStandardMaterial({ color: '#ffd89a', emissive: '#ffb35a', emissiveIntensity: 3, roughness: 0.4 });
  mats.tunnelLight = lightMat;
  const tb = new GeoBuilder();
  const lb = new GeoBuilder();
  const ranges = [];
  const portals = [], portalInfo = [];
  for (const run of runs) {
    if (run.zone !== ZONES.tunnel.id) continue;
    // tube runs from portal to portal (plus a little lip so it meets the headwalls)
    const i0 = (run.i0 - 1 + N) % N, count = run.count + 2;
    ranges.push([i0, count]);
    // arch profile across the road: built as a sweep of a half-ring per sample
    const seg = 18;
    const base = tb.count;
    for (let j = 0; j <= count; j++) {
      const i = (i0 + j) % N;
      const hw = track.width[i] * 0.5 + 1.2;
      for (let k = 0; k <= seg; k++) {
        const a = Math.PI * (k / seg);
        const lat = Math.cos(a) * hw;
        const y = Math.sin(a) * 7.5 - (k === 0 || k === seg ? 0.6 : 0);
        const nx = -Math.cos(a), ny = -Math.sin(a);
        tb.vert(track.px[i] + track.rx[i] * lat, track.py[i] + Math.max(y, -0.6), track.pz[i] + track.rz[i] * lat,
          k / seg * 6, j * track.step * 0.15, track.rx[i] * nx, ny, track.rz[i] * nx);
      }
      if (j % 6 === 0) {
        // ceiling light strip segment
        const yl = track.py[i] + 7.3;
        for (const lat of [-2.2, 2.2]) {
          lb.box(track.px[i] + track.rx[i] * lat, yl, track.pz[i] + track.rz[i] * lat, 0.5, 0.12, 2.2, Math.atan2(track.tx[i], track.tz[i]));
        }
      }
    }
    const m = seg + 1;
    for (let j = 0; j < count; j++) for (let k = 0; k < seg; k++) {
      const a = base + j * m + k, b = a + 1, c = a + m, d = c + 1;
      tb.quad(a, b, d, c);
    }
    // portals: a concrete headwall around the arch at each end, set into the hillside
    for (const [pi, dir] of [[run.i0, -1], [(run.i0 + run.count) % N, 1]]) {
      const hw = track.width[pi] * 0.5 + 1.2;
      const shape = new THREE.Shape();
      const W = hw + 22, top = 19, bot = -4;
      shape.moveTo(-W, bot); shape.lineTo(W, bot); shape.lineTo(W, top); shape.lineTo(-W, top); shape.lineTo(-W, bot);
      const hole = new THREE.Path();
      hole.moveTo(hw, -0.6);
      for (let k = 0; k <= 24; k++) { const a = Math.PI * k / 24; hole.lineTo(Math.cos(a) * hw, Math.max(-0.6, Math.sin(a) * 7.5)); }
      hole.lineTo(-hw, -0.6);
      hole.lineTo(hw, -0.6);
      shape.holes.push(hole);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false, curveSegments: 4 });
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 0.12, uv.getY(k) * 0.12);
      geo.translate(0, 0, dir > 0 ? -2 : -1); // 3 m thick, mostly outside the arch
      const X = new THREE.Vector3(track.rx[pi], 0, track.rz[pi]);
      const Y = new THREE.Vector3(0, 1, 0);
      const Z = new THREE.Vector3(-track.tx[pi], 0, -track.tz[pi]); // X × Y = -tangent
      const m = new THREE.Matrix4().makeBasis(X, Y, Z);
      m.setPosition(track.px[pi], track.py[pi], track.pz[pi]);
      geo.applyMatrix4(m);
      portals.push(geo);
      portalInfo.push({ x: track.px[pi], y: track.py[pi], z: track.pz[pi], dx: track.tx[pi] * -dir, dz: track.tz[pi] * -dir, hw, grade: (track.py[(pi - dir * 3 + N) % N] - track.py[pi]) / (3 * track.step) });
    }
  }
  const tunnel = new THREE.Mesh(tb.build(false), wallMat);
  tunnel.receiveShadow = true;
  tunnel.castShadow = true;
  const lights = new THREE.Mesh(lb.build(false), lightMat);
  group.add(tunnel, lights);
  const headMat = new THREE.MeshStandardMaterial({ map: concTex, color: '#b9b4a8', roughness: 0.9 });
  for (const g of portals) { const m = new THREE.Mesh(g, headMat); m.castShadow = true; m.receiveShadow = true; group.add(m); }
  return { ranges, portals: portalInfo };
}

function buildBridge(track, runs, group, concTex, steelMat) {
  const N = track.N;
  const deckMat = new THREE.MeshStandardMaterial({ map: concTex, color: '#b5b2aa', roughness: 0.85 });
  const towerMat = new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.5, metalness: 0.3 });
  const db = new GeoBuilder();
  const tb = new GeoBuilder();
  const cableMat = new THREE.MeshStandardMaterial({ color: '#d9d9d9', roughness: 0.3, metalness: 0.9 });
  const cables = [];
  for (const run of runs) {
    if (run.zone !== ZONES.bridge.id) continue;
    // deck underside: girder box under road
    for (const side of [-1, 1]) {
      sweepProfile(db, track, run.i0, run.count, side, [[0.6, 0], [0.6, -2.2], [-0.5, -2.6]], 0.0, 0.2);
    }
    const ub = db.count;
    for (let j = 0; j <= run.count; j++) {
      const i = (run.i0 + j) % N;
      const hw = track.width[i] * 0.5 + 0.1;
      const y = track.py[i] - 2.6;
      db.vert(track.px[i] - track.rx[i] * hw, y, track.pz[i] - track.rz[i] * hw, 0, j * 0.5, 0, -1, 0);
      db.vert(track.px[i] + track.rx[i] * hw, y, track.pz[i] + track.rz[i] * hw, 3, j * 0.5, 0, -1, 0);
    }
    for (let j = 0; j < run.count; j++) {
      const a = ub + j * 2;
      db.quad(a, a + 1, a + 3, a + 2);
      db.quad(a, a + 2, a + 3, a + 1);
    }
    // pillars
    for (let j = 10; j < run.count - 5; j += 22) {
      const i = (run.i0 + j) % N;
      const yaw = Math.atan2(track.tx[i], track.tz[i]);
      const top = track.py[i] - 2.4;
      const h = top + 16;
      db.box(track.px[i], top - h / 2, track.pz[i], track.width[i] * 0.7, h, 3.5, yaw, [4, 4]);
    }
    // two towers with cables
    const L = run.count;
    const towers = MAP.bridgeTowers === false ? [] : [Math.floor(L * 0.3), Math.floor(L * 0.7)];
    for (const tj of towers) {
      const i = (run.i0 + tj) % N;
      const yaw = Math.atan2(track.tx[i], track.tz[i]);
      const hw = track.width[i] * 0.5 + 1.6;
      const topY = track.py[i] + 48;
      for (const side of [-1, 1]) {
        const x = track.px[i] + track.rx[i] * hw * side, z = track.pz[i] + track.rz[i] * hw * side;
        tb.box(x, (topY + track.py[i] - 18) / 2, z, 2.2, topY - track.py[i] + 18, 3, yaw, [4, 4]);
        // cables fanning to the deck
        for (let c = 1; c <= 9; c++) {
          for (const dir of [-1, 1]) {
            const k = (i + dir * c * 9 + N) % N;
            const hk = track.width[k] * 0.5 + 0.9;
            const ax = track.px[k] + track.rx[k] * hk * side, az = track.pz[k] + track.rz[k] * hk * side;
            cables.push([new THREE.Vector3(x, topY - c * 2.2, z), new THREE.Vector3(ax, track.py[k] + 1.4, az)]);
          }
        }
      }
      // cross beams
      tb.box(track.px[i], topY - 1, track.pz[i], hw * 2 + 2, 2.4, 2.6, yaw, [4, 4]);
      tb.box(track.px[i], track.py[i] + 26, track.pz[i], hw * 2 + 2, 1.8, 2.2, yaw, [4, 4]);
    }
  }
  const deck = new THREE.Mesh(db.build(true), deckMat);
  deck.castShadow = true; deck.receiveShadow = true;
  const towers = new THREE.Mesh(tb.build(false), towerMat);
  towers.castShadow = true;
  group.add(deck, towers);
  if (cables.length) {
    const cyl = new THREE.CylinderGeometry(0.07, 0.07, 1, 5, 1);
    cyl.translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(cyl, cableMat, cables.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
    cables.forEach(([a, b], n) => {
      dir.subVectors(b, a);
      const len = dir.length();
      q.setFromUnitVectors(up, dir.normalize());
      s.set(1, len, 1);
      m4.compose(a, q, s);
      im.setMatrixAt(n, m4);
    });
    group.add(im);
  }
}

function buildStartArea(track, group, mats) {
  const N = track.N;
  const i = 0;
  const yaw = Math.atan2(track.tx[i], track.tz[i]);
  const hw = track.width[i] * 0.5;
  // checkered start/finish line
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const ctx = c.getContext('2d');
  for (let x = 0; x < 32; x++) for (let y = 0; y < 4; y++) {
    ctx.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4';
    ctx.fillRect(x * 8, y * 8, 8, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const lineGeo = new THREE.PlaneGeometry(hw * 2, 1.6);
  lineGeo.rotateX(-Math.PI / 2);
  const line = new THREE.Mesh(lineGeo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  line.rotation.y = yaw;
  line.position.set(track.px[i], track.py[i] + 0.04, track.pz[i]);
  line.receiveShadow = true;
  group.add(line);

  // gantry
  const steel = mats.steel;
  const gantry = new THREE.Group();
  const legGeo = new THREE.BoxGeometry(0.8, 9, 0.8);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, steel);
    leg.position.set(side * (hw + 1.5), 4.5, 0);
    leg.castShadow = true;
    gantry.add(leg);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 4, 1.6, 1.2), steel);
  beam.position.y = 9;
  beam.castShadow = true;
  gantry.add(beam);
  const bannerTex = makeBannerTexture('APEX HORIZON  ·  START / FINISH', '#0b0d12', '#ff3d2e');
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 3.6, 1.4), new THREE.MeshStandardMaterial({ map: bannerTex, emissive: '#ffffff', emissiveMap: bannerTex, emissiveIntensity: 0.6 }));
  banner.position.set(0, 9, 0.62);
  const banner2 = banner.clone();
  banner2.position.z = -0.62;
  banner2.rotation.y = Math.PI;
  gantry.add(banner, banner2);
  gantry.position.set(track.px[i], track.py[i], track.pz[i]);
  gantry.rotation.y = yaw;
  group.add(gantry);

  // red/white curbs on the city corners
  const curbMat = new THREE.MeshStandardMaterial({ map: makeCurbTexture(), roughness: 0.6 });
  const cb = new GeoBuilder();
  for (let k = 0; k < N; k++) {
    if (track.zone[k] !== ZONES.city.id) continue;
    if (Math.abs(track.curv[k]) < 0.008) continue;
    if (mats._jn && mats._jn[k]) continue;
    const side = track.curv[k] > 0 ? 1 : -1; // inside of the corner
    const hw2 = track.width[k] * 0.5;
    const yaw2 = Math.atan2(track.tx[k], track.tz[k]);
    const lat = side * (hw2 - 0.45);
    cb.box(track.px[k] + track.rx[k] * lat, track.py[k] + 0.03, track.pz[k] + track.rz[k] * lat, 0.9, 0.06, track.step + 0.05, yaw2, [1, 1],
      [[0, (k % 4) / 4], [1, (k % 4) / 4], [1, (k % 4 + 1) / 4], [0, (k % 4 + 1) / 4]]);
  }
  const curbs = new THREE.Mesh(cb.build(false), curbMat);
  curbs.receiveShadow = true;
  group.add(curbs);
}

// Side streets: an asphalt ribbon with the same markings texture (two lanes
// for the narrow ones), kerbed sidewalks broken at junctions, and plain
// asphalt discs that pave over the gaps where roads meet.
function buildNetRoads(net, group, roadMat, walkMat, shoulderMat) {
  const rb = new GeoBuilder(), wb = new GeoBuilder(), sb = new GeoBuilder(), pb = new GeoBuilder();
  const curbWalk = [[0, 0], [0, 0.18], [0.1, 0.2], [4.2, 0.2], [4.3, -0.9]];
  for (const rd of net.roads) {
    if (rd.loop) continue;
    const N = rd.N;
    // narrow streets only use the middle two lanes of the 4-lane texture
    const u0 = rd.width[0] < 12 ? 0.25 : 0, u1 = rd.width[0] < 12 ? 0.75 : 1;
    const base = rb.count;
    for (let i = 0; i < N; i++) {
      const hw = rd.width[i] * 0.5, y = rd.py[i] + 0.012, v = i * rd.step / 24;
      rb.vert(rd.px[i] - rd.rx[i] * hw, y, rd.pz[i] - rd.rz[i] * hw, u0, v);
      rb.vert(rd.px[i] + rd.rx[i] * hw, y, rd.pz[i] + rd.rz[i] * hw, u1, v);
    }
    for (let i = 0; i < N - 1; i++) { const a = base + i * 2; rb.quad(a, a + 1, a + 3, a + 2); }
    const runs = [{ zone: 0, i0: 0, count: N - 1 }];
    for (const side of [-1, 1]) {
      for (const run of openRuns(runs, rd.junction, side, N + 1)) {
        sweepProfile(wb, rd, run.i0, run.count, side, curbWalk, 0.3, 0.25);
      }
      // concrete skirt under everything so the edge never floats
      sweepProfile(sb, rd, 0, N - 1, side, [[0, -0.05], [3, -0.4], [6, -1.4]], 0, 0.25);
    }
  }
  // junction patches
  const hy = (x, z) => net.nearest(x, z, 1).y + 0.03;
  for (const [x, z, r] of net.patches) {
    const c = pb.count, seg = 24;
    pb.vert(x, hy(x, z), z, 0.31, 0.05);
    for (let k = 0; k <= seg; k++) {
      const a = k / seg * Math.PI * 2, vx = x + Math.cos(a) * r, vz = z + Math.sin(a) * r;
      pb.vert(vx, hy(vx, vz), vz, 0.31, 0.05);
    }
    for (let k = 0; k < seg; k++) pb.tri(c, c + 2 + k, c + 1 + k);
  }
  const roads = new THREE.Mesh(rb.build(true), roadMat);
  roads.receiveShadow = true;
  const walks = new THREE.Mesh(wb.build(true), walkMat);
  walks.receiveShadow = true;
  const skirt = new THREE.Mesh(sb.build(true), shoulderMat);
  skirt.receiveShadow = true;
  const patchMat = roadMat.clone();
  patchMat.onBeforeCompile = roadMat.onBeforeCompile;
  patchMat.polygonOffset = true; patchMat.polygonOffsetFactor = -1; patchMat.polygonOffsetUnits = -1;
  const patches = new THREE.Mesh(pb.build(true), patchMat);
  patches.receiveShadow = true;
  group.add(roads, walks, skirt, patches);
}

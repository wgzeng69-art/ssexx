import * as THREE from 'three';
import { sh } from './shared.js';
import { GeoBuilder } from './geomUtil.js';

// Multi-storey car parks you can drive into: open concrete decks on
// perimeter columns, zig-zag ramps up the two long sides (U-turn at each
// end) and an open rooftop level. Decks and ramps are registered with the
// street net as drivable strips, so the car rides them like any flyover.
//
// Local frame per car park: u along the long side (length A), v across (B).
// Lane S1 is at v = -B/2 (ramps 0, 2, ..., going +u), S2 at v = +B/2
// (ramps 1, 3, ..., going -u); the middle strip is the parking bays.

const LANE = 4.6, END = 10, SLAB = 0.3, EDGE = 0.6;

export function buildCarParks(list, { net, terrain, group, chunks, obstacles }) {
  const conc = sh('carParks:conc', () => new THREE.MeshStandardMaterial({ color: '#a7a49d', roughness: 0.92 }));
  const deckM = sh('carParks:deckM', () => new THREE.MeshStandardMaterial({ color: '#6d6f72', roughness: 0.95 }));
  const paintM = sh('carParks:paintM', () => new THREE.MeshStandardMaterial({ color: '#f1efe6', roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const yellowM = sh('carParks:yellowM', () => new THREE.MeshStandardMaterial({ color: '#e8b81f', roughness: 0.7 }));
  let n = 0;
  // on the seamless map a tile can be built again after it was dropped: its
  // car parks' strips are already in the street net, so they aren't added twice
  const seen = net._parkSeen || (net._parkSeen = new Map()); // key -> entrance side
  for (const P of list) {
    let { x, z, w, d, yaw, h } = P;
    const pkKey = Math.round(x * 4) + ':' + Math.round(z * 4);
    const again = seen.has(pkKey);
    // long side along u
    let ux = Math.cos(yaw), uz = -Math.sin(yaw), A = w, B = d;
    if (d > w) { ux = Math.sin(yaw); uz = Math.cos(yaw); A = d; B = w; }
    let vx = -uz, vz = ux;
    // face the entrance (ramp 0 starts at u = -A/2 in lane S1) to the
    // nearest street: try the four ways round
    if (again) {
      const pick = seen.get(pkKey);
      ux *= pick[0]; uz *= pick[0]; vx *= pick[1]; vz *= pick[1];
    } else {
      let best = Infinity, pick = null;
      for (const su of [1, -1]) for (const sv of [1, -1]) {
        const at = (du, dv) => [x - ux * su * (A / 2 + du) - vx * sv * (B / 2 - dv), z - uz * su * (A / 2 + du) - vz * sv * (B / 2 - dv)];
        // the approach must be open ground
        let open = true;
        for (const [du, dv] of [[1, 3], [4, 3], [8, 3], [4, 1], [4, 5.5]]) { const [ex, ez] = at(du, dv); if (P.blocked && P.blocked(ex, ez)) { open = false; break; } }
        if (!open) continue;
        const [ex, ez] = at(4, 3);
        const n = net.nearest(ex, ez, 2, -1, {}, true);
        const dd = n ? Math.max(0, n.edge) : 1e9;
        if (dd < best - 0.5) { best = dd; pick = [su, sv]; }
      }
      if (!pick || best > 40) continue;
      ux *= pick[0]; uz *= pick[0]; vx *= pick[1]; vz *= pick[1];
      P.pick = pick;
    }
    // which parapet bit (1 = left, 2 = right of travel) is the -v side
    const leftIsNegV = (dirU) => (-uz * dirU * vx + ux * dirU * vz) > 0; // right vector . v > 0
    const bitSide = (dirU, vSign) => ((vSign < 0) === leftIsNegV(dirU) ? 1 : 2);
    const ramp = A - 2 * END;
    if (ramp < 13 || B < 17) continue;
    const hL = Math.min(3.0, ramp * 0.16);
    const L = Math.max(2, Math.min(5, Math.round(h / 3)));
    // the ground floor sits at the level of the entrance
    const base = terrain.heightAt(x - ux * (A / 2 - END) - vx * (B / 2 - 3), z - uz * (A / 2 - END) - vz * (B / 2 - 3));
    const Y = (m) => base + m * hL;
    const W = (u, v) => [x + ux * u + vx * v, z + uz * u + vz * v];
    const u0 = -A / 2 + END, u1 = A / 2 - END;
    const s1 = -B / 2 + EDGE + LANE / 2, s2 = B / 2 - EDGE - LANE / 2, mid = 0, midW = B - 2 * (LANE + EDGE);
    const strip = (ua, ub, v, ya, yb, wd, par) => {
      const [ax, az] = W(ua, v), [bx, bz] = W(ub, v);
      if (!again) net.addStrip(ax, az, ya, bx, bz, yb, wd, par);
    };
    const g = new GeoBuilder(), gd = new GeoBuilder(), gp = new GeoBuilder(), gy = new GeoBuilder();
    const yawU = Math.atan2(ux, uz);
    // a sloped box from 8 corners (index = ui*4 + si*2 + ti), faces wound outward
    const hexa = (b, pts) => {
      const c = b.count;
      let cx = 0, cy = 0, cz = 0;
      for (const p of pts) { b.vert(p[0], p[1], p[2], 0, 0); cx += p[0] / 8; cy += p[1] / 8; cz += p[2] / 8; }
      for (const f of [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]]) {
        const [A0, B0, C0] = f.map((k) => pts[k]);
        const e1 = [B0[0] - A0[0], B0[1] - A0[1], B0[2] - A0[2]], e2 = [C0[0] - A0[0], C0[1] - A0[1], C0[2] - A0[2]];
        const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        let fx = 0, fy = 0, fz = 0;
        for (const k of f) { fx += pts[k][0] / 4; fy += pts[k][1] / 4; fz += pts[k][2] / 4; }
        if (nx * (fx - cx) + ny * (fy - cy) + nz * (fz - cz) >= 0) b.quad(c + f[0], c + f[1], c + f[2], c + f[3]);
        else b.quad(c + f[3], c + f[2], c + f[1], c + f[0]);
      }
    };
    // slab under a strip: between a u-range at height y (sloped for ramps)
    const slab = (b, ua, ub, v, wd, ya, yb) => {
      const pts = [];
      for (const [u, y] of [[ua, ya], [ub, yb]]) for (const s of [-1, 1]) for (const t of [0, -SLAB]) {
        const [px, pz] = W(u, v + s * wd / 2);
        pts.push([px, y + t, pz]);
      }
      hexa(b, pts);
    };
    const wall = (b, ua, ub, v, ya, yb, hh, th = 0.2) => {
      const pts = [];
      for (const [u, y] of [[ua, ya], [ub, yb]]) for (const s of [-1, 1]) for (const t of [hh, 0]) {
        const [px, pz] = W(u, v + s * th / 2);
        pts.push([px, y + t, pz]);
      }
      hexa(b, pts);
    };
    // ---- decks 1..L
    for (let m = 1; m <= L; m++) {
      const y = Y(m);
      // middle strip: parking bays, full length
      // (as several strips: the street lookup only searches ~16 m around a sample)
      const nm = Math.max(1, Math.ceil(midW / 9));
      for (let q = 0; q < nm; q++) strip(-A / 2, A / 2, mid - midW / 2 + midW * (q + 0.5) / nm, y, y, midW / nm, 0);
      slab(gd, -A / 2, A / 2, mid, midW, y, y);
      // lanes: cut where the arriving ramp (m-1) and departing ramp (m) run
      for (const [v, lane] of [[s1, 0], [s2, 1]]) {
        const cut = (m - 1) % 2 === lane || (m < L && m % 2 === lane);
        const pb = bitSide(1, lane ? 1 : -1), sv = v + (lane ? EDGE : -EDGE) / 2;
        if (cut) {
          strip(-A / 2, u0, v, y, y, LANE, pb);
          strip(u1, A / 2, v, y, y, LANE, pb);
          slab(gd, -A / 2, u0, sv, LANE + EDGE, y, y); slab(gd, u1, A / 2, sv, LANE + EDGE, y, y);
        } else {
          strip(-A / 2, A / 2, v, y, y, LANE, pb);
          slab(gd, -A / 2, A / 2, sv, LANE + EDGE, y, y);
        }
      }
      // perimeter parapets (open at the ramp ends so you can see out)
      wall(g, -A / 2, A / 2, -B / 2 + 0.1, y, y, 1.05);
      wall(g, -A / 2, A / 2, B / 2 - 0.1, y, y, 1.05);
      for (const u of [-A / 2 + 0.1, A / 2 - 0.1]) {
        const [ax, az] = W(u, 0);
        g.box(ax, y + 0.52, az, B, 1.05, 0.2, yawU);
      }

      // parking bay lines on the middle strip
      for (let u = -A / 2 + 2.5; u < A / 2 - 2; u += 2.6) {
        for (const sv of [-1, 1]) {
          const [px, pz] = W(u, sv * (midW / 2 - 2.5));
          gp.box(px, y + 0.01, pz, 0.08, 0.02, 5, yawU + Math.PI / 2);
        }
      }
      // ramp-end yellow kerbs on the cut lanes
    }
    // ---- ramps 0..L-1
    for (let k = 0; k < L; k++) {
      const lane = k % 2, v = lane ? s2 : s1;
      const ua = lane ? u1 : u0, ub = lane ? u0 : u1;
      // outer side (bit 1) is always walled; the inner side, toward the
      // bays, is open where the ramp is level with a floor so you can turn on
      const fo = Math.min(0.45, 0.5 / hL);
      const ob = bitSide(lane ? -1 : 1, lane ? 1 : -1);
      strip(ua, ub, v, Y(k), Y(k + 1), LANE - 0.4, (f) => (f > fo && f < 1 - fo ? 3 : ob));
      slab(gd, ua, ub, v, LANE - 0.4, Y(k), Y(k + 1));
      const vo = lane ? 1 : -1;
      wall(gy, ua, ub, v + vo * (LANE / 2 - 0.1), Y(k), Y(k + 1), 0.45, 0.2);
      const ia = ua + (ub - ua) * fo, ib = ua + (ub - ua) * (1 - fo);
      wall(gy, ia, ib, v - vo * (LANE / 2 - 0.1), Y(k) + hL * fo, Y(k) + hL * (1 - fo), 0.45, 0.2);
      // nothing drives under a ramp where it is low
      const low = (k === 0);
      if (low) {
        // from where the ramp is high enough to clear a car's roof
        const f0 = Math.min(0.9, 1.4 / hL), len = ramp * (1 - f0);
        const um = lane ? u0 + len / 2 : u1 - len / 2, [ox, oz] = W(um, v);
        obstacles.push({ x: ox, z: oz, w: len, d: LANE, yaw: Math.atan2(-uz, ux), h: Y(1), top: Y(0) + 1.0 });
      }
      // arrows painted on the ramp
      for (let q = 1; q < 4; q++) {
        const f = q / 4, u = ua + (ub - ua) * f, [px, pz] = W(u, v), y = Y(k) + hL * f;
        gp.box(px, y + 0.02, pz, 0.25, 0.02, 1.4, lane ? yawU + Math.PI : yawU);
      }
    }
    // ---- columns on the perimeter, every ~8 m, ground to the top deck
    const cols = [];
    const nu = Math.max(2, Math.round(A / 8)), nv = Math.max(1, Math.round(B / 8));
    for (let q = 0; q <= nu; q++) for (const vv of [-B / 2 + 0.3, B / 2 - 0.3]) cols.push([-A / 2 + 0.35 + (A - 0.7) * q / nu, vv]);
    for (let q = 1; q < nv; q++) for (const uu of [-A / 2 + 0.35, A / 2 - 0.35]) cols.push([uu, -B / 2 + (B * q) / nv]);
    for (const [u, v] of cols) {
      const [px, pz] = W(u, v);
      g.box(px, (base + Y(L)) / 2 - 0.2, pz, 0.45, Y(L) - base - 0.4, 0.45, yawU);
      for (let m = 0; m < L; m++) obstacles.push({ x: px, z: pz, r: 0.3, y0: Y(m) });
    }
    // a lamp mast on the roof and a sign on the long side
    const [lx, lz] = W(0, 0);
    g.box(lx, Y(L) + 3, lz, 0.2, 6, 0.2, yawU);
    const [sx, sz] = W(0, -B / 2 - 0.05);
    gy.box(sx, Y(1) + 1.8, sz, 7, 1.2, 0.08, yawU + Math.PI / 2);

    const grp = new THREE.Group();
    grp.userData.center = new THREE.Vector2(x, z);
    grp.userData.half = Math.max(A, B);
    grp.userData.range = 1300;
    for (const [b, mat] of [[g, conc], [gd, deckM], [gp, paintM], [gy, yellowM]]) {
      if (!b.count) continue;
      const m = new THREE.Mesh(b.build(true), mat);
      m.castShadow = mat !== paintM; m.receiveShadow = true;
      grp.add(m);
    }
    group.add(grp); chunks.push(grp);
    P.built = true;
    if (!again) seen.set(pkKey, P.pick);
    if (!again) (net.carParks || (net.carParks = [])).push({ x, z, ux, uz, vx, vz, A, B, L, hL, base, u0, u1, s1, s2 });
    n++;
  }
  console.log(`car parks: ${n} drivable`);
  return n;
}

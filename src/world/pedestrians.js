import * as THREE from 'three';

// People walking the pavements. Each walker keeps to the built pavement on
// one side of a street (turning back where it ends), steps back from the
// kerb when a car comes at it and is knocked down if hit. All of them are
// drawn with a handful of instanced body parts (torso, head, hair, two arms,
// two legs), posed every frame for a simple walk cycle. Walkers are only
// recycled (moved near you again) where the camera can't see them.

const SKIN = ['#8d5a3b', '#a8714a', '#c48a5f', '#e0b48a', '#6b4329', '#d9a27a'];
const SHIRT = ['#e8e4da', '#1f2933', '#c8312b', '#1d5fa8', '#2d8a4b', '#f2c230', '#7b2cbf', '#e8732a', '#13a8c4', '#ffffff', '#6b7280', '#d97ab0'];
const PANTS = ['#1f2a3a', '#2b2b2b', '#3b4a5c', '#6b5a43', '#d9d4c7', '#22324a', '#5a3d2b'];
const HAIR = ['#120d0a', '#1f1610', '#2e2018', '#5a3d2b', '#0b0b0b'];

const KEEP = 230, KEEP_SEEN = 340; // recycle beyond KEEP when out of view, always beyond KEEP_SEEN

// When (within T s) and how close (sideways) car c's path comes to (x, z):
// the car's footprint swept along its current speed and turn rate.
// null when it never comes within its own length of the spot.
function pathMiss(c, x, z, T, hl, hw) {
  const d = c.dyn, u = d.u || 0, v = d.v || 0, r = d.r || 0;
  let cx = c.x, cz = c.z, h = c.heading, best = null;
  const dt = 0.05;
  for (let t = 0; t <= T; t += dt) {
    const fx = Math.sin(h), fz = Math.cos(h);
    const dx = x - cx, dz = z - cz;
    const along = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
    if (Math.abs(along) < hl + 0.4) { if (!best || lat < best.lat) best = { t, lat }; if (lat < hw) return best; }
    // move: forward speed u along the heading, side slip v, turning at r
    cx += (fx * u + fz * v) * dt; cz += (fz * u - fx * v) * dt;
    h += r * dt;
  }
  return best;
}

// set by the game: gives a person a physics ragdoll when a car hits them
export const hooks = { ragdoll: null };

export class Pedestrians {
  constructor(scene, net, count = 90) {
    this.net = net;
    this.scene = scene;
    this.N = count;
    this.n = 0;
    this.R = net.roadY;
    const bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const parts = {
      torso: bx(0.36, 0.64, 0.24).translate(0, 0.02, 0),
      head: bx(0.23, 0.23, 0.23),
      hair: bx(0.25, 0.1, 0.25).translate(0, 0.085, -0.005),
      arm: bx(0.1, 0.56, 0.1).translate(0, -0.29, 0), // pivot at the shoulder
      leg: bx(0.14, 0.8, 0.15).translate(0, -0.42, 0), // pivot at the hip
    };
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const mk = (geo, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true; m.receiveShadow = true;
      m.count = 0;
      m.setColorAt(0, new THREE.Color());
      scene.add(m);
      return m;
    };
    const N = count;
    this.m = { torso: mk(parts.torso, N), head: mk(parts.head, N), hair: mk(parts.hair, N), arm: mk(parts.arm, N * 2), leg: mk(parts.leg, N * 2) };
    this.peds = [];
    const C = (a) => new THREE.Color(a[Math.floor(Math.random() * a.length)]);
    for (let k = 0; k < N; k++) {
      this.peds.push({
        rd: null, s: 0, dir: 1, side: 1, off: 0, speed: 1.3, phase: Math.random() * 6.3, scale: 0.9 + Math.random() * 0.17,
        x: 0, y: 0, z: 0, heading: 0, wait: 0,
        back: 0, alert: 0, maxB: null, facing: false, startle: 0, // stepped back from the kerb (m), time left on alert
        down: 0, lie: 0, kx: 0, kz: 0, dx: 0, dz: 0, // knocked down: timer, pose, slide velocity, offset from the pavement
        dive: 0, divx: 0, divz: 0, hop: 0, // diving out of a car's way
        flee: 0, fx0: 0, fz0: 0, // running from a crash at (fx0, fz0)
        visit: null, lastStall: -1, look: 0, // standing at a food cart
        talk: 0, tlx: 0, tlz: 0, // stopped to chat with you (seconds left, where you are)
        skin: C(SKIN), shirt: C(SHIRT), pants: C(PANTS), hair: C(HAIR), isPed: true, dims: { L: 0.5, W: 0.5 },
      });
    }
    this.active = false;
    this.cam = null;
    this.stalls = null; // street food spots (set by the game)
    this.world = null; // for obstacles (set by the game)
    this._nearStalls = []; this._stallT = 0;
  }

  // something loud happened at (x, z): a crash, someone hit. People nearby
  // run away from it; power 0..1 scales the radius
  panic(x, z, power = 1) {
    if (!this.active) return;
    const R = 14 + power * 20;
    for (let q = 0; q < this.n; q++) {
      const p = this.peds[q];
      if (!p.rd || p.down > 0 || p.dive > 0) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > R) continue;
      // the closest react at once, the rest a beat later
      p.flee = Math.max(p.flee, 4 + Math.random() * 3 + (1 - d / R) * 2);
      p.fx0 = x; p.fz0 = z;
      p.fleeDelay = Math.min(0.6, d / 40) * Math.random();
      if (p.visit) this._endVisit(p);
    }
  }

  // the nearest person you could talk to / hit: within reach, in front of (fx, fz)
  near(x, z, reach, fx = 0, fz = 0) {
    if (!this.active) return null;
    let best = null, bd = reach;
    for (let q = 0; q < this.n; q++) {
      const p = this.peds[q];
      if (!p.rd || p.down > 0 || p.dive > 0 || p.lie > 0.3) continue;
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
      if (d > bd) continue;
      if ((fx || fz) && d > 0.3 && (dx * fx + dz * fz) / d < 0.35) continue; // behind you
      bd = d; best = p;
    }
    return best;
  }

  // stop and chat with you (standing at x, z) for a few seconds
  talkTo(p, x, z) {
    if (p.flee > 0) return false;
    if (p.visit) this._endVisit(p);
    p.talk = 4; p.tlx = x; p.tlz = z; p.alert = 0;
    return true;
  }

  // punched / shoved from (x, z) toward (fx, fz): knocked over, then runs off
  hit(p, x, z, fx, fz, power = 1) {
    if (p.visit) this._endVisit(p);
    p.talk = 0; p.dive = 0; p.hop = 0; p.alert = 0;
    const k = 3.2 + power * 1.6;
    p.kx = fx * k; p.kz = fz * k;
    p.heading = Math.atan2(-fx, -fz); // falls backwards, facing you
    p.down = 1.1 + Math.random() * 0.8;
    this.panic(x, z, 0.25);
    p.flee = 5 + Math.random() * 3; p.fx0 = x; p.fz0 = z; p.fleeDelay = 0;
  }

  _endVisit(p) {
    if (p.visit) { p.visit.stall._crowd = Math.max(0, (p.visit.stall._crowd || 1) - 1); p.lastStall = p.visit.stall.id; }
    p.visit = null;
  }

  _solid(x, z) {
    if (!this.world) return false;
    for (const o of this.world.obstaclesNear(x, z)) {
      if (o.top !== undefined) continue;
      if (o.r) { if (Math.hypot(x - o.x, z - o.z) < o.r + 0.3) return true; continue; }
      const c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0), dx = x - o.x, dz = z - o.z;
      if (Math.abs(dx * c - dz * s) < o.w / 2 + 0.3 && Math.abs(dx * s + dz * c) < o.d / 2 + 0.3) return true;
    }
    return false;
  }

  // a spot around a food cart for visitor k (cart frame: f toward the
  // street, t along the pavement); the middle front is left for you
  _slot(st, k) {
    const maxF = Math.max(1.2, (st.walk || 3) - 1.05);
    const S = [[0.25, -1.55], [0.25, 1.55], [Math.min(1.95, maxF), -0.6], [Math.min(1.95, maxF), 0.6], [Math.min(1.95, maxF), -1.7], [Math.min(1.95, maxF), 1.7]];
    const [f, t] = S[k % S.length];
    return { x: st.x + st.fx * f + st.tx * t, z: st.z + st.fz * f + st.tz * t };
  }

  dispose() {
    for (const m of Object.values(this.m)) { this.scene.remove(m); m.dispose?.(); }
  }

  start(focus, n = this.N) {
    this.active = true;
    this.n = Math.min(n, this.N);
    for (let k = 0; k < this.n; k++) this._place(this.peds[k], focus, 5, 190, false);
  }
  stop() {
    this.active = false;
    for (const m of Object.values(this.m)) m.count = 0;
  }

  // is (x, z) in front of the camera (roughly in view)?
  _seen(x, z) {
    const c = this._cv;
    if (!c) return false;
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    return d < 700 && dx * c.fx + dz * c.fz > d * 0.45 - 6;
  }

  _hasWalk(rd, i, side) {
    return !!(rd.kerb && rd.kerb[Math.max(0, Math.min(rd.N - 1, i))] & (side < 0 ? 1 : 2));
  }

  _place(p, f, r0, r1, hidden = true) {
    const net = this.net;
    for (let tries = 0; tries < 50; tries++) {
      const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0);
      const n = net.nearest(f.x + Math.cos(a) * r, f.z + Math.sin(a) * r, 2, -1, {}, true);
      if (!n || n.dist > 40) continue;
      const rd = n.road;
      if (!(rd.walk > 0) || rd.elevated || rd.waterBridge || rd.py[n.i] > this.R + 0.3) continue;
      // busier on the avenues
      if (rd.cls >= 4 && tries < 30 && Math.random() < 0.6) continue;
      let side = Math.random() < 0.5 ? 1 : -1;
      if (!this._hasWalk(rd, n.i, side)) side = -side;
      if (!this._hasWalk(rd, n.i, side) || !this._hasWalk(rd, n.i - 2, side) || !this._hasWalk(rd, n.i + 2, side)) continue;
      p.rd = rd; p.s = rd.s[n.i]; p.side = side; p.dir = Math.random() < 0.5 ? 1 : -1;
      p.off = 0.45 + Math.random() * Math.max(0.05, rd.walk - 1.5); // room behind to step back
      p.speed = 1.05 + Math.random() * 0.6;
      p.back = 0; p.alert = 0; p.maxB = null; p.startle = 0; p.down = 0; p.lie = 0; p.dx = p.dz = p.kx = p.kz = 0; p.wait = 0; if (p.rag) { p.rag.remove(); p.rag = null; }
      p.dive = 0; p.hop = 0; p.flee = 0; p.fdir = 0; p.running = 0; p.visit = null; p.lastStall = -1; p.talk = 0;
      this._spot(p, _v);
      // new arrivals appear out of sight (when possible)
      if (hidden && tries < 40 && this._seen(_v.x, _v.z)) continue;
      if (net.roadNear(_v.x, _v.z, 1.2, rd.id)) continue; // a pavement squeezed against another street
      p.x = _v.x; p.z = _v.z; p.y = _v.y;
      p.heading = Math.atan2(rd.tx[n.i] * p.dir, rd.tz[n.i] * p.dir);
      return true;
    }
    p.rd = null;
    return false;
  }

  // the point on the pavement for (road, s, side, offset + step back) plus any knock offset
  _spot(p, out) {
    const rd = p.rd, f = Math.max(0, Math.min(rd.N - 1.001, p.s / rd.step));
    const i = Math.floor(f), j = Math.min(rd.N - 1, i + 1), u = f - i;
    const lat = (rd.width[i] * 0.5 + p.off + p.back) * p.side;
    out.x = rd.px[i] + (rd.px[j] - rd.px[i]) * u + rd.rx[i] * lat + p.dx;
    out.z = rd.pz[i] + (rd.pz[j] - rd.pz[i]) * u + rd.rz[i] * lat + p.dz;
    out.y = rd.py[i] + 0.2;
    out.i = i;
    return out;
  }

  update(dt, focus, cars, walker = null, cam = null) {
    if (!this.active) return;
    if (cam) {
      const e = cam.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1;
      this._cv = { x: cam.position.x, z: cam.position.z, fx: -e[8] / l, fz: -e[10] / l };
    } else this._cv = null;
    const T = this.m;
    if (this.stalls && (this._stallT -= dt) <= 0) {
      this._stallT = 1;
      this._nearStalls = this.stalls.filter((st) => Math.abs(st.x - focus.x) < 240 && Math.abs(st.z - focus.z) < 240);
    }
    let n = 0;
    for (let q = 0; q < this.n; q++) {
      const p = this.peds[q];
      if (p.rd) {
        const d = Math.hypot(p.x - focus.x, p.z - focus.z);
        if (d > KEEP_SEEN || (d > KEEP && !this._seen(p.x, p.z))) { this._endVisit(p); p.rd = null; p.flee = 0; p.dive = 0; }
      }
      if (!p.rd) { this._place(p, focus, 120, 210); if (!p.rd) continue; }
      this._step(p, dt, cars, walker);
      this._draw(p, n++);
    }
    for (const k of Object.keys(T)) {
      const m = T[k];
      m.count = k === 'arm' || k === 'leg' ? n * 2 : n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  // how far back from the kerb we can step: a couple of paces, at most just
  // past the pavement's back edge, and never onto another street
  _backRoom(p) {
    const rd = p.rd, pave = Math.max(0, rd.walk - 0.3 - p.off), want = Math.min(Math.max(pave, 0.9), pave + 0.2);
    if (want <= pave) return pave;
    const keep = p.back;
    p.back = want; this._spot(p, _w); p.back = keep;
    return this.net.roadNear(_w.x, _w.z, 1.0, rd.id) ? pave : want;
  }

  _step(p, dt, cars, walker) {
    const rd = p.rd, ox = p.x, oz = p.z;
    if (p.rag && p.down <= 0) { const r = p.rag.pos(); p.dx += r.x - p.x; p.dz += r.z - p.z; p.rag.remove(); p.rag = null; }
    // cars: one coming at us (step back from the kerb); one hitting us (knocked down)
    let threat = 0;
    if (p.down <= 0 && p.dive <= 0) for (const c of cars) {
      if (!c || !c.dyn) continue;
      const ddx = p.x - c.x, ddz = p.z - c.z;
      if (ddx * ddx + ddz * ddz > 400) continue;
      const sp = c.dyn.u || 0;
      if (Math.abs(sp) < 1.5) continue;
      const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      const ahead = (ddx * fx + ddz * fz) * Math.sign(sp), lat = ddx * fz - ddz * fx;
      const hw = (c.dims ? c.dims.W : 1.9) / 2, hl = (c.dims ? c.dims.L : 4.6) / 2;
      if (Math.abs(ahead) < hl + 0.3 && Math.abs(lat) < hw + 0.3 && Math.abs(sp) > 3) {
        // hit: thrown along with the car, a little to the side
        const k = Math.min(9, Math.abs(sp) * 0.55), sl = lat >= 0 ? 1 : -1;
        p.kx = fx * Math.sign(sp) * k + fz * sl * k * 0.35;
        p.kz = fz * Math.sign(sp) * k - fx * sl * k * 0.35;
        p.down = 2.6 + Math.random();
        p.heading = Math.atan2(p.kx, p.kz);
        if (hooks.ragdoll && !p.rag) p.rag = hooks.ragdoll(p, fx * Math.sign(sp) * k * 1.4, fz * Math.sign(sp) * k * 1.4);
        p.dive = 0; p.hop = 0;
        if (p.visit) this._endVisit(p);
        this.panic(p.x, p.z, 0.8);
        p.flee = 0;
        threat = 0;
        break;
      }
      // where the car will really be (following its steering, not just its
      // nose): only someone actually in its path reacts
      const path = Math.abs(sp) > 3 && ahead > -hl ? pathMiss(c, p.x, p.z, 1.5, hl, hw) : null;
      // about to be hit, fast: jump clear (most people manage it)
      if (Math.abs(sp) > 5 && path && path.t < 0.7 && path.lat < hw + 0.35 && p.lie <= 0) {
        if (p.noDive === undefined) p.noDive = Math.random() < 0.12; // frozen to the spot
        if (!p.noDive) {
          let sd = Math.abs(lat) > 0.25 ? Math.sign(lat) : (Math.random() < 0.5 ? 1 : -1);
          const tx = p.x + fz * sd * 2.6, tz = p.z - fx * sd * 2.6;
          if (this._solid(tx, tz)) sd = -sd;
          const v = 6.2 + Math.random() * 1.2;
          p.divx = fz * sd * v; p.divz = -fx * sd * v;
          p.dive = 0.42; p.heading = Math.atan2(p.divx, p.divz);
          if (p.visit) this._endVisit(p);
          threat = 0;
          break;
        }
      }
      // its path passes close by: step back from the kerb
      if (!path || path.lat > hw + 0.9) continue;
      threat = 1;
    }
    if (!threat) p.noDive = undefined;
    let moving = false;
    p.hop = 0;
    if (p.dive > 0) {
      // the leap: sideways off the car's line, landing flat on the ground
      p.dive -= dt;
      const f = 1 - Math.max(0, p.dive) / 0.42;
      p.dx += p.divx * dt; p.dz += p.divz * dt;
      p.hop = Math.sin(Math.min(1, f) * Math.PI) * 0.55;
      p.lie = Math.min(1, f * 1.15);
      if (p.dive <= 0) { p.down = 0.9 + Math.random() * 0.9; p.kx = p.divx * 0.15; p.kz = p.divz * 0.15; p.flee = 3 + Math.random() * 2; p.fx0 = p.x - p.divx; p.fz0 = p.z - p.divz; }
    } else if (p.down > 0) {
      // knocked down: slide to a stop, lie there, get up
      p.down -= dt;
      p.lie = Math.min(1, p.lie + dt * 5);
      p.dx += p.kx * dt; p.dz += p.kz * dt;
      const fr = Math.max(0, 1 - dt * 3.2);
      p.kx *= fr; p.kz *= fr;
    } else if (p.lie > 0) {
      p.lie = Math.max(0, p.lie - dt * 1.6); // getting up
    } else if (p.talk > 0 && p.flee <= 0 && !threat) {
      // chatting with you: stand still, facing you
      p.talk -= dt;
      p.look += dt;
    } else if (p.visit && p.flee <= 0 && !threat) {
      // at a food cart: walk up to our spot, wait around, then carry on
      const V = p.visit, keep = [p.dx, p.dz];
      p.dx = p.dz = 0; this._spot(p, _w); p.dx = keep[0]; p.dz = keep[1];
      const wx = V.x - _w.x - p.dx, wz = V.z - _w.z - p.dz, wl = Math.hypot(wx, wz);
      if (wl > 0.08) { const st = Math.min(wl, 1.25 * dt); p.dx += wx / wl * st; p.dz += wz / wl * st; moving = true; }
      else {
        V.t -= dt;
        p.look += dt;
        if (V.t <= 0) this._endVisit(p);
      }
    } else if (Math.hypot(p.dx, p.dz) > 0.05 && p.flee <= 0) {
      // back onto the pavement after a fall (or a shove), walking
      const dl = Math.hypot(p.dx, p.dz), st = Math.min(dl, 1.4 * dt);
      p.dx -= p.dx / dl * st; p.dz -= p.dz / dl * st;
      moving = true;
    } else {
      if (p.flee <= 0) { p.dx = p.dz = 0; }
      if (threat && p.flee <= 0) p.alert = 1.6;
      if (p.flee > 0) {
        // running from a crash along the pavement, away from it
        if (p.fleeDelay > 0) p.fleeDelay -= dt;
        else {
          p.flee -= dt;
          p.alert = 0; p.maxB = null;
          if (p.back > 0) p.back = Math.max(0, p.back - 1.5 * dt);
          const i = Math.max(0, Math.min(rd.N - 1, Math.round(p.s / rd.step)));
          const away = (p.x - p.fx0) * rd.tx[i] + (p.z - p.fz0) * rd.tz[i];
          if (Math.abs(away) > 0.5 || !p.fdir) p.fdir = away >= 0 ? 1 : -1;
          p.dir = p.fdir;
          const run = 3.8 + p.speed * 0.6;
          const ns = p.s + p.dir * run * dt;
          const ni = Math.round(ns / rd.step + p.dir * 0.6);
          if (ns < 1 || ns > rd.length - 1 || !this._hasWalk(rd, ni, p.side)) { p.alert = 0.5; } // cornered: cower
          else { p.s = ns; moving = true; }
          // drift back from a dive onto the pavement while running
          const dl = Math.hypot(p.dx, p.dz);
          if (dl > 0.05) { const st = Math.min(dl, 1.6 * dt); p.dx -= p.dx / dl * st; p.dz -= p.dz / dl * st; }
          if (p.flee <= 0) p.fdir = 0;
        }
      } else if (p.alert > 0) {
        // turn to face the street, then take a few steps backwards toward
        // the buildings and wait for the car to pass
        p.alert -= dt;
        if (p.maxB == null) p.maxB = this._backRoom(p);
        if (p.facing && p.back < p.maxB - 0.02) { p.back = Math.min(p.maxB, p.back + 1.25 * dt); moving = true; }
      } else {
        p.maxB = null;
        // passing a food cart: some stop to buy or hang around
        if (this._nearStalls.length && Math.random() < dt * 2) {
          for (const st of this._nearStalls) {
            if (st.id === p.lastStall || Math.abs(st.x - p.x) > 30 || Math.abs(st.z - p.z) > 30) continue;
            // anyone close by, or further along the same pavement (walking there keeps to it)
            const d = Math.hypot(st.x - p.x, st.z - p.z);
            if (d > 8 && !(st.rd === rd.id && st.side === p.side && d < 30)) continue;
            if ((st._crowd || 0) >= 6) { p.lastStall = st.id; break; }
            if (Math.random() < 0.7) {
              const k = st._crowd || 0;
              const sl = this._slot(st, (k + st.id) % 6);
              p.visit = { stall: st, x: sl.x, z: sl.z, t: 6 + Math.random() * 16 };
              st._crowd = k + 1; p.look = 0;
            } else p.lastStall = st.id;
            break;
          }
        }
        if (p.visit) { /* starts next frame */ } else if (p.wait > 0) p.wait -= dt;
        else {
          const ns = p.s + p.dir * p.speed * dt;
          const ni = Math.round(ns / rd.step + p.dir * 0.6);
          if (ns < 1 || ns > rd.length - 1 || !this._hasWalk(rd, ni, p.side)) { p.dir = -p.dir; p.wait = 0.4 + Math.random() * 1.6; }
          else { p.s = ns; moving = true; }
        }
        if (p.back > 0) { p.back = Math.max(0, p.back - 0.5 * dt); moving = true; }
      }
    }
    // a walker (you, on foot) bumping into us: shuffle aside
    if (walker && p.down <= 0) {
      const wx = p.x - walker.x, wz = p.z - walker.z, wd = Math.hypot(wx, wz);
      if (wd < 0.7 && wd > 1e-3) { const k = (0.7 - wd) / wd; p.dx += wx * k; p.dz += wz * k; }
    }
    this._spot(p, _v);
    p.x = _v.x; p.y = _v.y; p.z = _v.z;
    // face where we're going; when waiting for a car, face the street
    const vx = p.x - ox, vz = p.z - oz, sp = Math.hypot(vx, vz) / Math.max(dt, 1e-4);
    p.facing = false;
    if (p.down <= 0 && p.lie <= 0) {
      let want = null;
      if (p.alert > 0) want = Math.atan2(-rd.rx[_v.i] * p.side, -rd.rz[_v.i] * p.side); // facing the street (stepping back)
      else if (moving && sp > 0.2) want = Math.atan2(vx, vz);
      else if (p.talk > 0) want = Math.atan2(p.tlx - p.x, p.tlz - p.z);
      else if (p.visit) want = Math.atan2(p.visit.stall.x - p.x, p.visit.stall.z - p.z) + Math.sin(p.look * 0.4 + p.phase) * 0.35;
      if (want !== null) {
        let dh = want - p.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        const rate = p.alert > 0 ? 9 : 7;
        p.heading += Math.max(-dt * rate, Math.min(dt * rate, dh));
        p.facing = Math.abs(dh) < 0.5;
      }
    }
    p.startle += ((p.alert > 0 && p.down <= 0 ? 1 : 0) - p.startle) * Math.min(1, dt * 8);
    p.running = p.flee > 0 && moving ? Math.min(1, (p.running || 0) + dt * 6) : Math.max(0, (p.running || 0) - dt * 3);
    // walk cycle from how fast we actually move (backwards when stepping back)
    if (moving && p.down <= 0 && p.lie <= 0) p.phase += dt * Math.max(1.1, Math.min(p.flee > 0 ? 5 : 3, sp)) * (p.flee > 0 ? 3.2 : 4.2) * (p.alert > 0 ? -1 : 1);
    else p.phase += (Math.round(p.phase / Math.PI) * Math.PI - p.phase) * Math.min(1, dt * 6); // ease to standing
  }

  _draw(p, k) {
    if (p.rag) { // the physics ragdoll stands in for the instanced body
      _m.makeScale(0, 0, 0);
      for (const n of ['torso', 'head', 'hair']) this.m[n].setMatrixAt(k, _m);
      for (const n of ['arm', 'leg']) { this.m[n].setMatrixAt(k * 2, _m); this.m[n].setMatrixAt(k * 2 + 1, _m); }
      return;
    }
    const T = this.m, sw = Math.sin(p.phase), s = p.scale, lie = p.lie;
    const bob = lie > 0 ? 0 : Math.abs(Math.cos(p.phase)) * 0.035 * s;
    _base.makeRotationY(p.heading).setPosition(p.x, p.y + bob + lie * 0.12 + p.hop, p.z);
    if (lie > 0) _base.multiply(_r.makeRotationX(lie * Math.PI * 0.48)); // fall forward, pivot at the feet
    _sc.makeScale(s, s, s);
    _base.multiply(_sc);
    const run = p.running || 0;
    const lean = lie > 0 ? 0 : p.alert > 0 ? -0.08 : 0.04 + run * 0.22;
    _m.copy(_base).multiply(_t.makeTranslation(0, 1.18, 0)).multiply(_r.makeRotationX(lean));
    T.torso.setMatrixAt(k, _m); T.torso.setColorAt(k, p.shirt);
    _m.copy(_base).multiply(_t.makeTranslation(0, 1.62, 0.02 + lean * 0.4));
    T.head.setMatrixAt(k, _m); T.head.setColorAt(k, p.skin);
    T.hair.setMatrixAt(k, _m); T.hair.setColorAt(k, p.hair);
    const spread = lie > 0 ? 0.6 * lie : 0;
    for (const side of [-1, 1]) {
      const j = k * 2 + (side > 0 ? 1 : 0);
      const st = p.startle * (1 - lie);
      // running: arms bent and pumping harder; diving: thrown forward over the head
      const reach = p.dive > 0 ? 2.6 : 0;
      _m.copy(_base).multiply(_t.makeTranslation(side * 0.25, 1.43, 0)).multiply(_r.makeRotationX(-sw * side * (0.5 + run * 0.5) * (1 - st * 0.6) - spread * 1.6 * (reach ? 0 : 1) - st * 0.75 - run * 0.35 - reach)).multiply(_r2.makeRotationZ(side * (0.08 + spread * (reach ? 0.2 : 1) + st * 0.25)));
      T.arm.setMatrixAt(j, _m); T.arm.setColorAt(j, p.shirt);
      _m.copy(_base).multiply(_t.makeTranslation(side * 0.1, 0.92, 0)).multiply(_r.makeRotationX(sw * side * (0.55 + run * 0.35))).multiply(_r2.makeRotationZ(side * spread * 0.3));
      T.leg.setMatrixAt(j, _m); T.leg.setColorAt(j, p.pants);
    }
  }
}

const _v = { x: 0, y: 0, z: 0, i: 0 }, _w = { x: 0, y: 0, z: 0, i: 0 };
const _base = new THREE.Matrix4(), _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _r = new THREE.Matrix4(), _r2 = new THREE.Matrix4(), _sc = new THREE.Matrix4();

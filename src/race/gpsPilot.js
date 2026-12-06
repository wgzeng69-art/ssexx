// Autopilot: the car drives itself along the GPS route, in the keep-right
// lane, slowing for corners, keeping its distance from the cars and people
// ahead and stopping at red lights. Steering, throttle or brake from the
// player takes back control.
const _p = { x: 0, z: 0 };
// top speed by road class (expressway, trunk, primary, secondary, tertiary,
// residential, service), m/s: 209 km/h on the expressways; about 160, 130, 97, 68, 47, 50 on the rest
const TOP = [58, 45, 36, 27, 19, 13, 14];
const LAT = 7; // sideways grip used in bends, m/s²

export class GPSPilot {
  constructor(game) {
    this.game = game;
    this.active = false;
    this.k = 0; // index (in points) along gps.lane we're at
    this.off = 0; this.passCar = null; this.passT = 0; this.passOff = 0; this.blockT = 0;
    this._lane = null;
    this.stuck = 0;
  }

  toggle() {
    if (this.active) { this.stop('Autopilot off'); return; }
    const g = this.game, gps = g.gps;
    if (!g.session || g.session.cfg.mode !== 'freeroam' || g.onFoot.active) return;
    if (!gps.dest) { g.hud.hint('Set a destination first: open the map and tap where to go', 2.5); return; }
    if (!gps.lane) { g.hud.hint('No route to drive yet', 1.6); return; }
    this.active = true; this._lane = null; this.stuck = 0;
    this.off = 0; this.passCar = null; this.blockT = 0;
    g.hud.hint('Autopilot on · steer, brake or accelerate to take over', 2.5);
  }

  stop(msg) {
    if (!this.active) return;
    this.active = false;
    const p = this.game.session?.player;
    if (p) { p.input.throttle = 0; p.input.steer = 0; }
    if (msg) this.game.hud.hint(msg, 1.6);
  }

  // the player touched the controls
  overridden(ctl) {
    return Math.abs(ctl.steer) > 0.25 || ctl.throttle > 0.3 || ctl.brake > 0.3 || ctl.handbrake;
  }

  // a point la metres ahead along the lane path, from index k
  _ahead(L, k, la, out) {
    let x = L[k * 2], z = L[k * 2 + 1];
    for (let q = k + 1; q < L.length / 2; q++) {
      const nx = L[q * 2], nz = L[q * 2 + 1], d = Math.hypot(nx - x, nz - z);
      if (d >= la) { const f = la / d; out.x = x + (nx - x) * f; out.z = z + (nz - z) * f; return out; }
      la -= d; x = nx; z = nz;
    }
    out.x = x; out.z = z;
    return out;
  }

  update(dt) {
    const g = this.game, s = g.session, p = s.player, gps = g.gps, net = g.world.track.net;
    if (!gps.dest) { this.stop('Autopilot: you have arrived'); return; }
    const L = gps.lane;
    const inp = p.input;
    if (!L || L.length < 4) { inp.throttle = 0; inp.brake = 0.5; inp.steer = 0; return; }
    const n = L.length / 2;
    // where we are along the path (search a window ahead; anywhere after a re-route)
    if (L !== this._lane) {
      this._lane = L;
      let bi = 0, bd = 1e18;
      for (let q = 0; q < n; q++) { const d = (L[q * 2] - p.x) ** 2 + (L[q * 2 + 1] - p.z) ** 2; if (d < bd) { bd = d; bi = q; } }
      this.k = bi;
    } else {
      let bi = this.k, bd = 1e18;
      for (let q = this.k; q < Math.min(n, this.k + 60); q++) { const d = (L[q * 2] - p.x) ** 2 + (L[q * 2 + 1] - p.z) ** 2; if (d < bd) { bd = d; bi = q; } }
      this.k = bi;
    }
    const speed = p.dyn.u;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    // steer at a point ahead (pure pursuit, as the traffic does)
    this._ahead(L, this.k, 5 + Math.max(0, speed) * 0.45, _p);
    if (Math.abs(this.off) > 0.02) {
      const bx = _p.x - L[this.k * 2], bz = _p.z - L[this.k * 2 + 1], bl = Math.hypot(bx, bz) || 1;
      _p.x += (bz / bl) * this.off; _p.z += (-bx / bl) * this.off;
    }
    const dx = _p.x - p.x, dz = _p.z - p.z;
    const fwd = dx * fx + dz * fz, left = dx * fz - dz * fx;
    const ang = Math.atan2(left, Math.max(0.1, fwd));
    inp.steer = Math.max(-1, Math.min(1, -ang * 2.2 + p.dyn.r * 0.05));

    // target speed: as fast as the road allows when it's clear, slowing in
    // time for bends, the end of the route, traffic and red lights
    const AB = 5; // comfortable braking, m/s²
    const look = Math.min(460, 45 + speed * speed / (2 * AB) * 1.3);
    const nr = net.nearest(p.x, p.z, 1, -1, {}, true);
    const cls = nr && nr.road.cls !== undefined ? nr.road.cls : 3;
    let vt = TOP[cls] ?? 20;
    {
      // the path ahead in ~4 m chords: the bend's radius from the heading
      // change over three chords, the speed that takes it, and the speed
      // now that still brakes down to that in time
      let x = L[this.k * 2], z = L[this.k * 2 + 1], dist = 0, q = this.k + 1;
      const hs = [], ds = [];
      let cx = x, cz = z, acc = 0;
      for (; q < n && dist < look; q++) {
        const nx = L[q * 2], nz = L[q * 2 + 1], d = Math.hypot(nx - cx, nz - cz);
        if (d < 4 && q < n - 1) continue;
        if (d < 0.01) continue;
        dist += d;
        hs.push(Math.atan2(nx - cx, nz - cz)); ds.push(dist);
        cx = nx; cz = nz;
      }
      for (let j = 1; j < hs.length; j++) {
        let a1 = hs[j] - hs[j - 1]; a1 = Math.abs(Math.atan2(Math.sin(a1), Math.cos(a1)));
        acc += a1;
        if (j >= 3) { let a0 = hs[j - 2] - hs[j - 3]; acc -= Math.abs(Math.atan2(Math.sin(a0), Math.cos(a0))); }
        const span = ds[j] - ds[Math.max(0, j - 3)];
        if (acc < 0.05) continue;
        const R = span / acc;
        const vCurve = Math.max(4, Math.sqrt(LAT * R));
        vt = Math.min(vt, Math.sqrt(vCurve * vCurve + 2 * AB * Math.max(0, ds[Math.max(0, j - 2)] - 4)));
      }
      // the end of the route: stop at the destination
      if (q >= n) vt = Math.min(vt, Math.sqrt(2 * 3 * Math.max(0, dist - 4)));
    }
    // cars and people on the path ahead (measured along the route, so a
    // bend or someone on the pavement beside the road doesn't count)
    let gap = 1e9, gapSpeed = 0, gapObj = null, gapLat = 0;
    const seg = this._seg || (this._seg = []);
    seg.length = 0;
    {
      let px = p.x, pz = p.z, sAt = 0;
      for (let q = this.k + 1; q < n && sAt < look; q++) {
        const nx = L[q * 2], nz = L[q * 2 + 1], d = Math.hypot(nx - px, nz - pz);
        if (d < 0.01) continue;
        seg.push(px, pz, nx, nz, sAt, d);
        sAt += d; px = nx; pz = nz;
      }
    }
    let _lat = 0;
    const onPath = (x, z, r) => {
      for (let j = 0; j < seg.length; j += 6) {
        const ax = seg[j], az = seg[j + 1], bx = seg[j + 2], bz = seg[j + 3], d = seg[j + 5];
        const tx = (bx - ax) / d, tz = (bz - az) / d;
        const a = (x - ax) * tx + (z - az) * tz;
        if (a < -0.5 || a > d + 0.5) continue;
        const lat = (x - ax) * tz - (z - az) * tx;
        if (Math.abs(lat - this.off) < r) { _lat = lat; return seg[j + 4] + a; }
      }
      return -1;
    };
    const half = p.dims.L * 0.5;
    const consider = (o) => {
      if (o === p || o.down > 0 || o.dive > 0 || o === this.passCar) return;
      const ox = o.x - p.x, oz = o.z - p.z;
      if (ox * ox + oz * oz > (look + 10) * (look + 10)) return;
      const s = onPath(o.x, o.z, o.isPed ? 1.5 : 2.0);
      if (s < 0) return;
      const room = s - half - (o.isPed ? 0.4 : (o.dims ? o.dims.L * 0.5 : 2.3));
      if (room < gap) {
        gap = room;
        gapSpeed = o.isPed ? 0 : (o.dyn?.u || 0) * (Math.sin(o.heading) * fx + Math.cos(o.heading) * fz);
        gapObj = o; gapLat = _lat;
      }
    };
    for (const o of g.traffic.cars) consider(o);
    if (g.peds?.active) for (let q = 0; q < g.peds.n; q++) consider(g.peds.peds[q]);
    const vFree = vt;
    // stop ~2.5 m short of whatever's ahead, following at its speed
    if (gap < look) {
      const gs = Math.max(0, gapSpeed);
      vt = Math.min(vt, Math.sqrt(gs * gs + 2 * AB * Math.max(0, gap - 3)), gs + Math.max(0, gap - 2.5) * 1.2);
    }
    let red = false;
    // traffic lights on the street we're on
    if (nr && nr.road.stops && net.sigState) {
      const rd = nr.road, i = nr.i;
      const dir = rd.tx[i] * fx + rd.tz[i] * fz >= 0 ? 1 : -1;
      const along = ((p.x - rd.px[i]) * rd.tx[i] + (p.z - rd.pz[i]) * rd.tz[i]) * dir;
      let best = null, bd = 1e9;
      for (const st of rd.stops) {
        if (st.dir !== dir) continue;
        const d = (rd.s[st.i] - rd.s[i]) * dir - along - p.dims.L * 0.5;
        if (d > -2.5 && d < look && d < bd) { bd = d; best = st; }
      }
      if (best) {
        const sg = net.sigState(best.sig, best.ph);
        const brakeD = speed * speed / (2 * 4.5);
        if (sg === 1 && bd <= brakeD + 2 && speed > 3) this.commit = best;
        if (sg === 0) this.commit = null;
        if (best !== this.commit && (sg === 2 ? bd > (speed < 2 ? -2.5 : -0.2) : sg === 1 && bd > brakeD + 2)) {
          red = true;
          const room = Math.max(0, bd - 0.9);
          vt = Math.min(vt, Math.sqrt(2 * 4 * room), room * 1.1);
        }
      }
    }
    vt = Math.max(0, vt);
    // stuck behind a car that isn't going anywhere (not queueing at a red
    // light): pull out and go around it, then back into the lane
    const hwP = p.dims.W * 0.5;
    if (!this.passCar && gapObj && !gapObj.isPed && gap < 7 && Math.abs(gapObj.dyn?.u || 0) < 0.5 && speed < 1 && !red) this.blockT += dt;
    else if (!this.passCar) this.blockT = 0;
    if (this.blockT > 2.5) {
      // out to the left (the middle of the road: we keep right), never onto the pavement
      const off = Math.max(0, gapLat) + (gapObj.dims ? gapObj.dims.W * 0.5 : 1) + hwP + 0.7;
      // only when nothing's coming the other way in that lane
      const keep = this.off; this.off = off;
      let clear = true;
      for (const o of g.traffic.cars) {
        if (o === gapObj || o === p) continue;
        const s2 = onPath(o.x, o.z, 2.2);
        if (s2 >= 0 && s2 < 60 && (Math.sin(o.heading) * fx + Math.cos(o.heading) * fz) < 0.3) { clear = false; break; }
        if (s2 >= 0 && s2 < 12) { clear = false; break; }
      }
      this.off = keep;
      if (clear) {
        this.blockT = 0; this.passT = 0;
        this.passCar = gapObj; this.passOff = off; this.passMoving = false;
      } else this.blockT = 2;
    }
    // stuck behind a slower car on a road with more than one lane our way:
    // move over a lane and overtake it
    if (!this.passCar && gapObj && !gapObj.isPed && !red && gap < 45 && speed > 7 && nr) {
      const gs = gapObj.dyn?.u || 0;
      const rd = nr.road, w = rd.width[nr.i];
      const n = rd.oneway ? Math.round(w / 3.4) : Math.round(w / 2 / 3.4);
      if (n >= 2 && gs > 1 && gs < vFree - 4) {
        this.slowT = (this.slowT || 0) + dt;
        if (this.slowT > 0.8) {
          this.slowT = 0;
          const lw = rd.oneway ? w / n : w / 2 / n;
          // two-way: we keep to the inside lane, so the free lane is to the right
          for (const off of rd.oneway ? [lw, -lw] : [-lw]) {
            let clear = true;
            for (const o of g.traffic.cars) {
              if (o === gapObj || o === p) continue;
              const rx = o.x - p.x, rz = o.z - p.z, ds = rx * fx + rz * fz, dl = rx * fz - rz * fx;
              if (Math.abs(dl - off) > 2.4) continue;
              const ou = (o.dyn?.u || 0) * (Math.sin(o.heading) * fx + Math.cos(o.heading) * fz);
              if ((ds > -16 && ds < 25) || (ds >= 25 && ds < 70 && ou < vFree - 3) || (ds <= -16 && ds > -50 && ou > speed + 3)) { clear = false; break; }
            }
            if (clear) { this.passCar = gapObj; this.passOff = off; this.passT = 0; this.passMoving = true; break; }
          }
        }
      } else this.slowT = 0;
    }
    let offT = 0;
    if (this.passCar) {
      this.passT += dt;
      const c = this.passCar, behind = (c.x - p.x) * fx + (c.z - p.z) * fz < -(p.dims.L * 0.5 + (c.dims ? c.dims.L * 0.5 : 2.3) + 2);
      if (behind || this.passT > (this.passMoving ? 25 : 14) || !g.traffic.cars.includes(c)) this.passCar = null;
      else { offT = this.passOff; if (!this.passMoving) vt = Math.min(vt, 6); }
    }
    this.off += (offT - this.off) * Math.min(1, dt * 1.6);
    const err = vt - speed;
    inp.throttle = err > 0 ? Math.min(1, err * 0.25) : 0;
    inp.brake = err < -0.6 ? Math.max(Math.min(1, -err * 0.25), vt < 0.3 ? 0.7 : 0) : 0;
    inp.handbrake = false; inp.nitro = false;
    this.dbg = { vt: +vt.toFixed(1), vFree: +vFree.toFixed(1), gap: +gap.toFixed(1), gobj: gapObj ? (gapObj.isPed ? 'ped' : 'car u' + (gapObj.dyn?.u || 0).toFixed(1) + (gapObj.driver?.ut ? ' UTURN' : '')) : '', red, pass: !!this.passCar, pm: this.passMoving, off: +this.off.toFixed(1), thr: +inp.throttle.toFixed(2), brk: +inp.brake.toFixed(2), back: +(this.backT||0).toFixed(1), steer: +inp.steer.toFixed(2), cls, k: this.k, n, road: nr ? nr.road.id + ' w' + nr.road.width[nr.i].toFixed(1) : '' };
    // waiting at a standstill: hold it on the handbrake (the brake pedal
    // held at a standstill would put it in reverse)
    if (vt < 0.3 && Math.abs(speed) < 1.2) { inp.brake = 0; inp.throttle = 0; inp.handbrake = true; }
    // pushing at full throttle and not moving (wedged on a car or a kerb in a
    // turn): back up a couple of metres, then try again
    if (this.backT > 0) {
      this.backT -= dt;
      inp.throttle = 0; inp.brake = 1; inp.handbrake = false; inp.steer = -this.backSteer;
      if (this.backT <= 0) inp.brake = 0;
    } else if (inp.throttle > 0.5 && Math.abs(speed) < 0.4) {
      this.wedgeT = (this.wedgeT || 0) + dt;
      if (this.wedgeT > 1.2) { this.wedgeT = 0; this.backT = 1.6; this.backSteer = inp.steer; this.stuck = Math.max(0, this.stuck - 2); }
    } else this.wedgeT = 0;
    // wedged against something for a while: hand back control
    if (speed < 0.5 && (vt > 3 || this.passCar)) this.stuck += dt; else this.stuck = 0;
    if (this.stuck > 7) this.stop('Autopilot stuck: take the wheel');
  }
}

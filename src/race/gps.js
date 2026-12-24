import * as THREE from 'three';

// Satnav over the street graph: set a destination on the big map, and the
// shortest legal route (one-way streets respected) is drawn on the minimap,
// the big map and as a beacon in the world. Re-routes when you stray.
export class GPS {
  constructor(game) {
    this.game = game;
    this.dest = null; // { x, z }
    this.route = null; // flat [x, z, x, z, ...]
    this.dist = 0;
    this._t = 0;
    this._graphFor = null;
    // a light pillar marking the destination
    const g = new THREE.CylinderGeometry(1.6, 1.6, 120, 16, 1, true);
    g.translate(0, 60, 0);
    const m = new THREE.MeshBasicMaterial({ color: '#c46bff', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.beacon = new THREE.Mesh(g, m);
    this.beacon.visible = false;
    this.beacon.renderOrder = 3;
  }

  attach(scene) { if (this.beacon.parent !== scene) scene.add(this.beacon); }

  // graph nodes: every junction sample and road end; edges along roads and
  // across junction links
  _graph(net) {
    if (this._graphFor === net) return this._G;
    const key = (r, i) => r * 65536 + i;
    const adj = new Map(), rev = new Map(), pos = new Map();
    const put = (m, a, b, w) => { let l = m.get(a); if (!l) m.set(a, (l = [])); l.push(b, w); };
    const add = (a, b, w) => put(adj, a, b, w);
    for (const rd of net.roads) {
      if (rd.carpark) continue;
      const pts = new Set([0, rd.N - 1]);
      for (const l of rd.links) pts.add(l.i);
      const s = [...pts].sort((a, b) => a - b);
      for (const i of s) pos.set(key(rd.id, i), [rd.px[i], rd.pz[i]]);
      for (let q = 0; q < s.length - 1; q++) {
        const a = key(rd.id, s[q]), b = key(rd.id, s[q + 1]);
        const w = (rd.s[s[q + 1]] - rd.s[s[q]]) * (rd.cls <= 2 ? 0.8 : rd.cls >= 5 ? 1.3 : 1);
        add(a, b, w);
        if (!rd.oneway) add(b, a, w);
        else put(rev, b, a, w * 3); // wrong way: only when there's no other way
      }
      rd._gpsPts = s;
      for (const l of rd.links) add(key(rd.id, l.i), key(l.b, l.j), 1);
    }
    this._graphFor = net;
    this._G = { adj, rev, pos, key };
    return this._G;
  }

  // anywhere on the map: a spot away from the streets (the bay, a hillside,
  // the middle of a block) is moved to the nearest street that reaches it
  setDest(x, z) {
    const net = this.game.world.track.net;
    let to = { x, z };
    if (net && net.city) {
      let n = null;
      for (const ring of [3, 8, 20, 50, 120]) { n = net.nearest(x, z, ring, -1, {}, true); if (n) break; }
      // further out than that (far out in the bay, deep in the hills): the nearest street anywhere
      if (!n) {
        let bd = Infinity;
        for (const rd of net.roads) {
          if (rd.elevated) continue;
          for (let i = 0; i < rd.N; i += 2) { const d = (rd.px[i] - x) ** 2 + (rd.pz[i] - z) ** 2; if (d < bd) { bd = d; n = { road: rd, i }; } }
        }
      }
      if (n) {
        const rd = n.road;
        to = { x: rd.px[n.i], z: rd.pz[n.i] };
        const off = Math.hypot(to.x - x, to.z - z);
        if (off > 60) this.game.hud?.hint(`No road there: heading to the nearest street (${off >= 1000 ? (off / 1000).toFixed(1) + ' km' : Math.round(off) + ' m'} from the pin)`, 3);
      }
    }
    this.dest = to;
    this.route = null; this.lane = null;
    this._t = 0;
    this.update(0, true);
    if (!this.route && this.dest) this.game.hud?.hint('No route found to there', 2.5);
  }

  clear() { this.dest = null; this.route = null; this.lane = null; this.beacon.visible = false; }

  _me() {
    const g = this.game, f = g.onFoot;
    if (f.active) return { x: f.x, z: f.z, heading: f.heading || 0, foot: true };
    const p = g.session.player;
    return { x: p.x, z: p.z, heading: p.heading, foot: false, road: p.nav && p.nav.road };
  }

  update(dt, force = false) {
    if (!this.dest) return;
    const g = this.game, net = g.world.track.net;
    if (!net || !net.city || !g.session) return;
    const me = this._me();
    this.beacon.visible = true;
    const yb = net.roadY - 1;
    this.beacon.position.set(this.dest.x, yb, this.dest.z);
    this.beacon.material.opacity = 0.28 + Math.sin(performance.now() * 0.004) * 0.08;
    const dd = Math.hypot(me.x - this.dest.x, me.z - this.dest.z);
    if (dd < 25) { this.clear(); g.hud.hint('You have arrived', 2.5); return; }
    this._t -= dt;
    // off the route by more than 30 m: plan again
    if (!force && this.route && this._t > 0) { this._trim(me); return; }
    if (!force && this.route && this._off(me) < 30) { this._t = 1; this._trim(me); return; }
    this._t = 1;
    // a legal route; failing that (one-way streets leading nowhere near),
    // one that may go the wrong way down a one-way street
    const r = this._plan(net, me, false) || this._plan(net, me, true);
    this.route = r ? r.route : null;
    this.lane = r ? r.lane : null;
    if (this.route) this._trim(me);
  }

  _off(me) {
    const r = this.route;
    let best = 1e18;
    for (let k = 0; k < Math.min(r.length, 80); k += 2) best = Math.min(best, (r[k] - me.x) ** 2 + (r[k + 1] - me.z) ** 2);
    return Math.sqrt(best);
  }

  // drop the route points already behind us
  _trim(me) {
    const r = this.route;
    let bi = 0, bd = 1e18;
    for (let k = 0; k < Math.min(r.length, 60); k += 2) {
      const d = (r[k] - me.x) ** 2 + (r[k + 1] - me.z) ** 2;
      if (d < bd) { bd = d; bi = k; }
    }
    if (bi > 0) r.splice(0, bi);
    let L = Math.hypot(r[0] - me.x, r[1] - me.z);
    for (let k = 2; k < r.length; k += 2) L += Math.hypot(r[k] - r[k - 2], r[k + 1] - r[k - 1]);
    this.dist = L;
  }

  _plan(net, me, relaxed) {
    const G = this._graph(net), { adj, pos, key } = G;
    const rev = relaxed ? G.rev : null;
    const a = net.nearest(me.x, me.z, 3, -1, {}, true) || net.nearest(me.x, me.z, 3);
    const b = net.nearest(this.dest.x, this.dest.z, 4, -1, {}, true) || net.nearest(this.dest.x, this.dest.z, 4);
    if (!a || !b) return null;
    // start: the graph points either side of us on our road (only ahead on a one-way)
    const starts = this._around(a.road, a.i, true, relaxed);
    const goals = this._around(b.road, b.i, false, relaxed);
    const goalSet = new Map(goals.map(([k, c]) => [k, c]));
    const gx = this.dest.x, gz = this.dest.z;
    const h = (k) => { const p = pos.get(k); return Math.hypot(p[0] - gx, p[1] - gz) * 0.8; };
    const dist = new Map(), prev = new Map();
    const heap = new Heap();
    for (const [k, c] of starts) { dist.set(k, c); prev.set(k, -1); heap.push(k, c + h(k)); }
    let found = -1, n = 0;
    while (heap.size && n++ < 900000) {
      const k = heap.pop();
      if (goalSet.has(k)) { found = k; break; }
      const dk = dist.get(k);
      for (const l of [adj.get(k), rev && rev.get(k)]) {
        if (!l) continue;
        for (let q = 0; q < l.length; q += 2) {
          const m = l[q], nd = dk + l[q + 1];
          if (nd < (dist.get(m) ?? Infinity)) { dist.set(m, nd); prev.set(m, k); heap.push(m, nd + h(m)); }
        }
      }
    }
    if (found < 0) return null;
    const chain = [];
    for (let k = found; k !== -1; k = prev.get(k)) chain.push(k);
    chain.reverse();
    // expand to road samples; lane: the same path in the keep-right lane
    // (for the autopilot)
    const out = [me.x, me.z], lane = [];
    const push = (x, z) => { const n = out.length; if (n && Math.abs(out[n - 2] - x) + Math.abs(out[n - 1] - z) < 0.5) return; out.push(x, z); };
    const laneLat = (rd, q, st) => {
      const w = rd.width[q];
      if (rd.oneway) { const n = Math.max(1, Math.round(w / 3.4)), k = Math.floor(n / 2); return (-0.5 + (k + 0.5) / n) * w * 0.94 * st; }
      const n = Math.max(1, Math.round(w / 2 / 3.4));
      return (0.5 / n) * w * 0.5 * 0.95 * st;
    };
    const seg = (rd, i, j) => {
      const st = i < j ? 1 : -1;
      for (let q = i; q !== j + st; q += st) {
        if (q === i || q === j || (q - i) % 3 === 0) push(rd.px[q], rd.pz[q]);
        const lt = laneLat(rd, q, st);
        lane.push(rd.px[q] + rd.rx[q] * lt, rd.pz[q] + rd.rz[q] * lt);
      }
    };
    const first = chain[0];
    seg(a.road, a.i, first % 65536);
    for (let q = 0; q < chain.length - 1; q++) {
      const r1 = Math.floor(chain[q] / 65536), r2 = Math.floor(chain[q + 1] / 65536);
      if (r1 === r2) seg(net.roads[r1], chain[q] % 65536, chain[q + 1] % 65536);
      else { const p = pos.get(chain[q + 1]); push(p[0], p[1]); }
    }
    seg(b.road, found % 65536, b.i);
    push(gx, gz);
    return { route: out, lane };
  }

  // graph points around sample i on rd: [key, cost to reach]
  _around(rd, i, fromHere, relaxed = false) {
    const key = (r, k) => r * 65536 + k;
    this._graph(this.game.world.track.net);
    const s = rd._gpsPts;
    let lo = s[0], hi = s[s.length - 1];
    for (const k of s) { if (k <= i) lo = k; if (k >= i) { hi = k; break; } }
    const out = [];
    const d = (k) => Math.abs(rd.s[k] - rd.s[i]);
    // starting: may drive toward hi always, toward lo only on two-way roads
    // arriving: may come from lo always, from hi only on two-way roads
    const both = !rd.oneway || relaxed;
    if (fromHere) { out.push([key(rd.id, hi), d(hi)]); if (both) out.push([key(rd.id, lo), d(lo)]); }
    else { out.push([key(rd.id, lo), d(lo)]); if (both) out.push([key(rd.id, hi), d(hi)]); }
    return out;
  }

  // the route as a canvas path in world coordinates
  path() {
    if (!this.route) return null;
    if (this._pathFor === this.route && this._pathLen === this.route.length) return this._path;
    const p = new Path2D(), r = this.route;
    p.moveTo(r[0], r[1]);
    for (let k = 2; k < r.length; k += 2) p.lineTo(r[k], r[k + 1]);
    this._path = p; this._pathFor = r; this._pathLen = r.length;
    return p;
  }

  // next turn instruction: "Turn left · 120 m"
  nextTurn() {
    const r = this.route;
    if (!r || r.length < 6) return null;
    let along = 0;
    for (let k = 2; k < r.length - 2; k += 2) {
      const ax = r[k] - r[k - 2], az = r[k + 1] - r[k - 1];
      along += Math.hypot(ax, az);
      // heading change over the next ~12 m
      let bx = 0, bz = 0, m = k;
      while (m < r.length - 2 && Math.hypot(r[m] - r[k], r[m + 1] - r[k + 1]) < 12) m += 2;
      bx = r[m] - r[k]; bz = r[m + 1] - r[k + 1];
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la < 0.1 || lb < 0.1) continue;
      const cr = (ax * bz - az * bx) / (la * lb), dot = (ax * bx + az * bz) / (la * lb);
      if (dot < 0.6 && along > 2) return { side: cr > 0 ? 'right' : 'left', d: along };
      if (along > 900) break;
    }
    return null;
  }
}

class Heap {
  constructor() { this.k = []; this.p = []; }
  get size() { return this.k.length; }
  push(k, p) {
    const K = this.k, P = this.p;
    let i = K.length; K.push(k); P.push(p);
    while (i > 0) { const j = (i - 1) >> 1; if (P[j] <= p) break; K[i] = K[j]; P[i] = P[j]; i = j; }
    K[i] = k; P[i] = p;
  }
  pop() {
    const K = this.k, P = this.p, top = K[0], lk = K.pop(), lp = P.pop();
    if (K.length) {
      let i = 0; const n = K.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && P[c + 1] < P[c]) c++;
        if (P[c] >= lp) break;
        K[i] = K[c]; P[i] = P[c]; i = c;
      }
      K[i] = lk; P[i] = lp;
    }
    return top;
  }
}

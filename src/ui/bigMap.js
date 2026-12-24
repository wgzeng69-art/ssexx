import { drawOverview, drawLand, drawCoastLine, MAP_SEA, ALL_LABELS } from './overview.js';
import { MAP } from '../world/trackData.js';
import { roadLayer, outerLayer } from './mapRoads.js';
import { drawIcons, drawLegend } from './mapIcons.js';

// Full-screen street map, opened by tapping the minimap (or G). North up;
// drag to pan, pinch / wheel to zoom, double-tap to centre on you. The
// game is paused while it is open.
export class BigMap {
  constructor(root, game) {
    this.game = game;
    const el = (this.el = document.createElement('div'));
    el.className = 'bigmap';
    el.innerHTML = `
      <canvas></canvas>
      <div class="bm-top"><b>MAP</b><span class="bm-where"></span></div>
      <div class="bm-btns"><button class="btn bm-clear">Clear route</button><button class="btn bm-me">Centre</button><button class="btn bm-close">Close ✕</button></div>
      <div class="bm-hint">Tap a street to set a GPS route</div>
      <div class="bm-zoom"><button class="btn bm-in">+</button><button class="btn bm-out">−</button></div>`;
    root.appendChild(el);
    this.cv = el.querySelector('canvas');
    this.c = this.cv.getContext('2d');
    this.where = el.querySelector('.bm-where');
    this.open = false;
    this.view = { x: 0, z: 0, s: 0.2 };
    const stop = (e) => { e.stopPropagation(); };
    el.querySelector('.bm-close').addEventListener('click', (e) => { stop(e); game.closeMap(); });
    this.clearBtn = el.querySelector('.bm-clear');
    this.clearBtn.addEventListener('click', (e) => { stop(e); game.gps.clear(); this.draw(); });
    el.querySelector('.bm-me').addEventListener('click', (e) => { stop(e); this._centre(); });
    el.querySelector('.bm-in').addEventListener('click', (e) => { stop(e); this._zoom(1.5); });
    el.querySelector('.bm-out').addEventListener('click', (e) => { stop(e); this._zoom(1 / 1.5); });
    // pan / pinch with pointers
    const pts = new Map();
    let lastTap = 0, pinch = 0;
    this.cv.addEventListener('pointerdown', (e) => {
      this.cv.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      this._down = pts.size === 1 ? [e.clientX, e.clientY, performance.now(), 0] : null;
      if (pts.size === 1) {
        const now = performance.now();
        if (now - lastTap < 300) this._centre();
        lastTap = now;
      }
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    });
    this.cv.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (this._down) this._down[3] = Math.max(this._down[3], Math.hypot(e.clientX - this._down[0], e.clientY - this._down[1]));
      if (pts.size === 1) {
        this.view.x -= (e.clientX - p[0]) / this.view.s;
        this.view.z -= (e.clientY - p[1]) / this.view.s;
      }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch > 0) this._zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        pinch = d;
      }
      this.draw();
    });
    const up = (e) => {
      // a short tap without dragging sets the destination
      const d = this._down;
      if (d && e.type === 'pointerup' && d[3] < 8 && performance.now() - d[2] < 350) {
        clearTimeout(this._tapT);
        const v = this.view, W = window.innerWidth, H = window.innerHeight;
        const wx = v.x + (e.clientX - W / 2) / v.s, wz = v.z + (e.clientY - H / 2) / v.s;
        // wait out a double tap (that centres the map instead)
        this._tapT = setTimeout(() => { if (performance.now() - lastTap >= 290) { game.gps.setDest(wx, wz); this.draw(); } }, 300);
      }
      this._down = null;
      pts.delete(e.pointerId); pinch = 0;
    };
    this.cv.addEventListener('pointerup', up);
    this.cv.addEventListener('pointercancel', up);
    this.cv.addEventListener('wheel', (e) => { e.preventDefault(); this._zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyG' && !e.repeat) { if (this.open) game.closeMap(); else game.openMap(); }
      else if (this.open && e.code === 'Escape') game.closeMap();
    });
    window.addEventListener('resize', () => { if (this.open) this.draw(); });
  }

  show(on) {
    this.open = on;
    this.el.classList.toggle('on', on);
    if (on) { this._centre(true); }
  }

  _me() {
    const s = this.game.session, foot = this.game.onFoot.active ? this.game.onFoot : null;
    const car = s.player;
    return { p: foot ? foot.pos || foot : car, car, foot };
  }

  _centre(resetZoom = false) {
    const { p } = this._me();
    this.view.x = p.x; this.view.z = p.z;
    if (resetZoom) this.view.s = Math.min(window.innerWidth, window.innerHeight) / 1600;
    this.draw();
  }

  _zoom(f, sx = window.innerWidth / 2, sy = window.innerHeight / 2) {
    const v = this.view, W = window.innerWidth, H = window.innerHeight;
    // keep the point under the fingers fixed
    const wx = v.x + (sx - W / 2) / v.s, wz = v.z + (sy - H / 2) / v.s;
    v.s = Math.max(0.02, Math.min(2.5, v.s * f));
    v.x = wx - (sx - W / 2) / v.s; v.z = wz - (sy - H / 2) / v.s;
    this.draw();
  }

  draw() {
    if (!this.open) return;
    const game = this.game, s = game.session;
    if (!s) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    if (this.cv.width !== Math.round(W * dpr) || this.cv.height !== Math.round(H * dpr)) { this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr); }
    const c = this.c, v = this.view;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = MAP.edge && game.world.city ? MAP_SEA : '#0b1016'; // open sea all round the metro
    c.fillRect(0, 0, W, H);
    c.save();
    c.translate(W / 2, H / 2); c.scale(v.s, v.s); c.translate(-v.x, -v.z);
    const net = game.world.track.net;
    if (game.world.city && net) {
      if (MAP.edge) drawLand(c); else drawOverview(c);
      // zoomed in: sharp vector streets; zoomed out: the whole city from its picture, plus the outer roads
      const sharp = v.s >= 0.12, R = Math.hypot(W, H) / 2 / v.s;
      const img = game.hud._cityMap(net, !sharp);
      const [x0, z0, x1, z1] = MAP.bounds;
      c.imageSmoothingEnabled = true;
      c.drawImage(img, x0, z0, x1 - x0, z1 - z0);
      if (sharp) roadLayer(net).draw(c, v.x, v.z, R, v.s);
      else roadLayer(net).draw(c, v.x, v.z, R, v.s, true, outerLayer());
      if (MAP.edge) drawCoastLine(c, v.s);
      // malls, the airport and the tuning shops always; schools and stores once zoomed in
      const pl = s.player;
      drawIcons(c, v.x, v.z, R, { r: v.s < 0.03 ? 8 : 12, minor: v.s >= 0.25, tune: game.tune?.list, gas: game.hud.lowFuelStation(pl), scale: dpr, labels: true });
    }
    c.restore();
    if (game.world.city) drawLegend(c, 14, H - 14);
    const toS = (x, z) => [W / 2 + (x - v.x) * v.s, H / 2 + (z - v.z) * v.s];
    // road names (zoomed in) and district names
    c.textAlign = 'center'; c.textBaseline = 'middle';
    if (net && v.s > 0.35) {
      const placed = [];
      c.font = '600 12px system-ui, sans-serif';
      for (const [name, x, z, ang] of this._roadLabels(net)) {
        const [sx, sy] = toS(x, z);
        if (sx < -50 || sy < -20 || sx > W + 50 || sy > H + 20) continue;
        const w = c.measureText(name).width + 10;
        if (placed.some(([px, py, pw]) => Math.abs(px - sx) < (pw + w) / 2 && Math.abs(py - sy) < 18)) continue;
        placed.push([sx, sy, w]);
        c.save(); c.translate(sx, sy); c.rotate(ang);
        c.lineWidth = 3; c.strokeStyle = 'rgba(8,12,18,0.85)'; c.strokeText(name, 0, 0);
        c.fillStyle = 'rgba(235,238,245,0.95)'; c.fillText(name, 0, 0);
        c.restore();
      }
    }
    c.font = `700 ${v.s > 0.35 ? 22 : 16}px system-ui, sans-serif`;
    for (const [n, x, z] of game.world.city ? ALL_LABELS : MAP.districtLabels || []) {
      const [sx, sy] = toS(x, z);
      c.lineWidth = 4; c.strokeStyle = 'rgba(8,12,18,0.8)'; c.strokeText(n.toUpperCase(), sx, sy);
      c.fillStyle = 'rgba(255,210,120,0.75)'; c.fillText(n.toUpperCase(), sx, sy);
    }
    // parked car, you
    // satnav route
    const gps = game.gps;
    this.clearBtn.style.display = gps.dest ? '' : 'none';
    if (gps.dest) {
      const path = gps.path();
      if (path) {
        c.save();
        c.translate(W / 2, H / 2); c.scale(v.s, v.s); c.translate(-v.x, -v.z);
        c.lineCap = 'round'; c.lineJoin = 'round';
        c.strokeStyle = 'rgba(40,10,60,0.85)'; c.lineWidth = Math.max(9, 12 / v.s * 0.6) ; c.stroke(path);
        c.strokeStyle = '#c46bff'; c.lineWidth = Math.max(5, 7 / v.s * 0.6); c.stroke(path);
        c.restore();
      }
      const [dx, dy] = toS(gps.dest.x, gps.dest.z);
      c.fillStyle = '#c46bff'; c.beginPath(); c.arc(dx, dy - 16, 11, Math.PI * 0.15, Math.PI * 0.85, true); c.lineTo(dx, dy); c.closePath(); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(dx, dy - 16, 4.5, 0, Math.PI * 2); c.fill();
    }
    const { car, foot } = this._me();
    if (foot && !car.gone) {
      const [sx, sy] = toS(car.x, car.z);
      c.fillStyle = '#29d3ff'; c.beginPath(); c.arc(sx, sy, 6, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.font = '600 11px system-ui, sans-serif'; c.fillText('CAR', sx, sy - 13);
    }
    const p = foot ? (foot.pos || foot) : car;
    const hd = foot ? (foot.camYaw ?? 0) + Math.PI : car.heading;
    const [px, py] = toS(p.x, p.z);
    c.save(); c.translate(px, py); c.rotate(Math.PI - hd);
    c.fillStyle = '#29d3ff'; c.shadowColor = '#29d3ff'; c.shadowBlur = 12;
    c.beginPath(); c.moveTo(0, -13); c.lineTo(9, 10); c.lineTo(0, 5); c.lineTo(-9, 10); c.closePath(); c.fill();
    c.restore();
    const g = game.session.player.ground;
    this.where.textContent = [g && g.name, MAP.districtAt ? MAP.districtAt(p.x, p.z) : ''].filter(Boolean).join(' · ');
  }

  // one label per named major road: the middle of its longest piece
  _roadLabels(net) {
    if (this._rlFor === net) return this._rl;
    const best = new Map();
    for (const rd of net.roads) {
      if (!rd.name || rd.cls > 3 || rd.length < 150) continue;
      const b = best.get(rd.name);
      if (!b || rd.length > b.length) best.set(rd.name, rd);
    }
    const out = [];
    for (const [name, rd] of best) {
      const i = rd.N >> 1;
      let ang = Math.atan2(rd.tz[i], rd.tx[i]);
      if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
      out.push([name, rd.px[i], rd.pz[i], ang, rd.cls]);
    }
    out.sort((a, b) => a[4] - b[4]);
    this._rlFor = net; this._rl = out;
    return out;
  }
}

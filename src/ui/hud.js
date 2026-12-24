import { drawOverview, drawLand, drawCoastLine, MAP_SEA } from './overview.js';
import { fmtTime, ordinal } from '../race/session.js';
import { MAP } from '../world/trackData.js';
import { roadLayer, loadOuterRoads } from './mapRoads.js';
import { drawIcons, loadIcons } from './mapIcons.js';
import { drawAirport } from '../world/airportData.js';

// In-race heads-up display: tachometer/speed cluster, minimap, timing tower,
// event-specific panels (drift, rush hour), messages, countdown.
export class HUD {
  constructor(root, game) {
    loadOuterRoads(); // map-only streets beyond the drivable network
    loadIcons();
    this.game = game;
    // every gain and spend pops up under the wallet
    game.save.onMoney = (d) => this.cashPop(d);
    this.el = document.createElement('div');
    this.el.id = 'hud';
    this.el.innerHTML = `
      <div class="hud-tl">
        <div class="hud-pos"><span class="pos-n">1</span><span class="pos-of">/8</span></div>
        <div class="hud-rows">
          <div class="hud-row lap-row"><label>LAP</label><b class="lap">1/2</b></div>
          <div class="hud-row"><label>TIME</label><b class="time">0:00.000</b></div>
          <div class="hud-row best-row"><label>BEST</label><b class="best">--:--.---</b></div>
          <div class="hud-row rec-row"><label>RECORD</label><b class="rec">--:--.---</b></div>
        </div>
      </div>
      <div class="hud-board"></div>
      <div class="hud-mode"></div>
      <div class="hud-tr"><canvas class="minimap" width="220" height="220"></canvas><div class="zone-name"></div></div>
      <div class="hud-center"><div class="countdown"></div><div class="msgs"></div><div class="wrongway">WRONG WAY</div></div>
      <div class="hud-br"><div class="nitro"><span>NITRO</span><i></i></div><canvas class="tacho" width="300" height="300"></canvas></div>
      <div class="hud-hint"></div>
    `;
    root.appendChild(this.el);
    this.q = (s) => this.el.querySelector(s);
    this.tacho = this.q('.tacho');
    this.tctx = this.tacho.getContext('2d');
    this.mini = this.q('.minimap');
    this.mctx = this.mini.getContext('2d');
    // tap the minimap for the full map
    this.mini.title = 'Open map (G)';
    this.mini.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); game.openMap(); });
    this.mini.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    this.msgs = this.q('.msgs');
    this.lastZone = -1;
    this.zoneT = 0;
    this._msgKeys = new Map();
    this.hintT = 0;
  }

  show(v) { this.el.style.display = v ? 'block' : 'none'; }

  hint(text, dur = 3) {
    const h = this.q('.hud-hint');
    h.textContent = text;
    h.classList.add('on');
    clearTimeout(this._hintTO);
    this._hintTO = setTimeout(() => h.classList.remove('on'), dur * 1000);
  }

  update(dt, session) {
    const p = session.player;
    const nb = this.q('.nitro');
    if (nb) { nb.firstElementChild.nextElementSibling.style.width = (p.dyn.nitro * 100).toFixed(0) + '%'; nb.classList.toggle('on', !!p.dyn.nitroOn); nb.classList.toggle('low', p.dyn.nitro < 0.99 && !p.dyn.nitroOn); }
    const r = p.race;
    const mode = session.cfg.mode;
    const solo = session.mode.solo;
    const units = this.game.save.settings.units;

    // timing tower
    const tl = this.q('.hud-tl');
    tl.style.display = mode === 'freeroam' || session.attract ? 'none' : '';
    this.q('.hud-pos').style.display = solo ? 'none' : '';
    this.q('.pos-n').textContent = r.position;
    this.q('.pos-of').textContent = `/${session.cars.length}`;
    const laps = session.cfg.laps ?? session.mode.laps;
    this.q('.lap-row').style.display = laps > 0 && !session.mode.sprint ? '' : 'none';
    this.q('.lap').textContent = `${Math.min(laps, r.lap + 1)}/${laps}`;
    this.q('.time').textContent = fmtTime(session.state === 'countdown' ? 0 : r.finished ? r.finishTime : session.time);
    this.q('.best-row').style.display = laps > 0 && !session.mode.sprint ? '' : 'none';
    this.q('.best').textContent = fmtTime(r.bestLap);
    const rec = session.game.save.data.records[MAP.recordKey || 'timeattack'];
    this.q('.rec-row').style.display = mode === 'timeattack' ? '' : 'none';
    this.q('.rec').textContent = fmtTime(rec);

    // mini leaderboard
    const board = this.q('.hud-board');
    if (!solo && session.order && !session.attract) {
      board.style.display = '';
      const me = session.order.indexOf(p);
      let html = '';
      session.order.forEach((c, i) => {
        if (Math.abs(i - me) > 2 && i !== 0) return;
        const gap = i === 0 ? 'Leader' : `${((session.order[0].race.dist - c.race.dist) / Math.max(10, session.order[0].dyn.speed || 30)).toFixed(1)}s`;
        html += `<div class="brow ${c === p ? 'me' : ''}"><span class="bp">${i + 1}</span><span class="bn">${c.race.name}</span><span class="bg">${c.race.finished ? 'FIN' : gap}</span></div>`;
      });
      if (board._h !== html) { board.innerHTML = html; board._h = html; }
    } else board.style.display = 'none';

    // mode panel
    const mp = this.q('.hud-mode');
    let mhtml = '';
    if (mode === 'drift') {
      const d = session.drift;
      mhtml = `<div class="mode-k">DRIFT SCORE</div><div class="mode-v">${Math.round(d.total).toLocaleString()}</div>
        <div class="chain ${d.active ? 'on' : ''}"><span>${Math.round(d.chain).toLocaleString()}</span><em>x${d.mult}</em></div>
        <div class="mode-sub">Targets ${session.mode.targets.map((t) => (t / 1000) + 'k').join(' · ')}</div>`;
    } else if (mode === 'traffic') {
      const t = session.trafficScore;
      mhtml = `<div class="mode-k">TIME</div><div class="mode-v ${t.timer < 10 ? 'warn' : ''}">${t.timer.toFixed(1)}</div>
        <div class="mode-k">SCORE</div><div class="mode-v small">${Math.round(t.speedPts + t.nearMissPts).toLocaleString()}</div>
        <div class="chain ${t.combo > 0 ? 'on' : ''}"><span>NEAR MISS</span><em>x${t.combo}</em></div>`;
    } else if (mode === 'freeroam' && !session.attract) {
      const env = this.game.env;
      const hh = Math.floor(env.time), mm = Math.floor((env.time - hh) * 60);
      mhtml = `<div class="mode-k">FREE ROAM</div><div class="mode-sub">${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${env.weather.toUpperCase()}</div>
        <div class="mode-sub cash">₱${this.game.save.data.credits.toLocaleString()}</div>
        ${this._needsBars()}${this._jobLine()}
        ${p.gone ? '' : `<div class="mode-sub">Odometer ${(this.game.save.data.stats.distance / 1000).toFixed(1)} km</div>`}${this._footPrompt(p)}`;
    }
    mp.style.display = mhtml ? '' : 'none';
    if (mp._h !== mhtml) { mp.innerHTML = mhtml; mp._h = mhtml; }

    // countdown
    const cd = this.q('.countdown');
    if (session.state === 'countdown') {
      const n = Math.ceil(session.countdown);
      const txt = n > 3 ? '' : String(n);
      if (cd.textContent !== txt) { cd.textContent = txt; cd.classList.remove('pop'); void cd.offsetWidth; cd.classList.add('pop'); }
      cd.style.display = '';
    } else cd.style.display = 'none';

    // messages
    for (const m of session.messages) {
      if (!this._msgKeys.has(m)) {
        const d = document.createElement('div');
        d.className = `msg ${m.kind}`;
        d.textContent = m.text;
        this.msgs.appendChild(d);
        this._msgKeys.set(m, d);
      }
    }
    for (const [m, d] of this._msgKeys) {
      if (!session.messages.includes(m)) { d.remove(); this._msgKeys.delete(m); }
      else d.style.opacity = Math.min(1, (m.dur - m.t) * 3);
    }
    while (this.msgs.children.length > 4) this.msgs.firstChild.remove();

    this.q('.wrongway').style.display = r.wrongWay > 1.2 && mode !== 'freeroam' ? '' : 'none';

    // zone toast
    const foot = this.game.onFoot.active ? this.game.onFoot : null;
    const trk = session.game.world.track;
    // on a side street: its name; elsewhere the loop's place name
    let street = !foot && p.free && p.ground.name;
    if (session.game.world.city) {
      // a real city: the street, and the city it's in
      const q = foot || p, d = MAP.districtAt(q.x, q.z);
      street = street ? `${d} · ${street}` : d;
    }
    const z = street || trk.label[(foot || p).track.index];
    if (z !== this.lastZone || trk !== this.lastTrack) {
      this.lastZone = z; this.lastTrack = trk;
      const zn = this.q('.zone-name');
      zn.textContent = street || trk.placeName((foot || p).track.index);
      zn.classList.remove('show'); void zn.offsetWidth; zn.classList.add('show');
    }

    if (!foot) this._drawTacho(p, units);
    this._drawMinimap(session, foot);
    this._gpsLine(session);
    this.q('.hud-br').style.display = session.attract || foot ? 'none' : '';
  }

  _drawTacho(p, units) {
    const c = this.tctx, W = 300, cx = 150, cy = 158, R = 118;
    c.clearRect(0, 0, W, W);
    const d = p.dyn;
    const red = d.redline;
    const maxR = Math.ceil(red / 1000 + 1) * 1000;
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    const ang = (rpm) => a0 + (a1 - a0) * (rpm / maxR);
    // backdrop
    const g = c.createRadialGradient(cx, cy, 20, cx, cy, R + 24);
    g.addColorStop(0, 'rgba(8,10,14,0.78)');
    g.addColorStop(1, 'rgba(8,10,14,0.0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(cx, cy, R + 24, 0, Math.PI * 2); c.fill();
    // track
    c.lineWidth = 10;
    c.strokeStyle = 'rgba(255,255,255,0.12)';
    c.beginPath(); c.arc(cx, cy, R, a0, a1); c.stroke();
    c.strokeStyle = 'rgba(255,59,48,0.55)';
    c.beginPath(); c.arc(cx, cy, R, ang(red), a1); c.stroke();
    // fill
    const rpm = Math.min(maxR, d.rpm);
    const grad = c.createLinearGradient(cx - R, cy, cx + R, cy);
    grad.addColorStop(0, '#29d3ff');
    grad.addColorStop(0.7, '#ffffff');
    grad.addColorStop(1, '#ff3b30');
    c.strokeStyle = d.limiter ? '#ff3b30' : grad;
    c.shadowColor = d.limiter ? '#ff3b30' : '#29d3ff';
    c.shadowBlur = 12;
    c.beginPath(); c.arc(cx, cy, R, a0, ang(rpm)); c.stroke();
    c.shadowBlur = 0;
    // ticks & numbers
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.font = '600 13px "Chakra Petch", sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let k = 0; k <= maxR / 1000; k++) {
      const a = ang(k * 1000);
      c.strokeStyle = k * 1000 >= red ? '#ff5a4f' : 'rgba(255,255,255,0.7)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * (R - 14), cy + Math.sin(a) * (R - 14));
      c.lineTo(cx + Math.cos(a) * (R - 24), cy + Math.sin(a) * (R - 24));
      c.stroke();
      c.fillText(String(k), cx + Math.cos(a) * (R - 36), cy + Math.sin(a) * (R - 36));
    }
    // speed
    const sp = Math.abs(d.u) * (units === 'mph' ? 2.23694 : 3.6);
    c.fillStyle = '#fff';
    c.font = 'italic 700 64px "Chakra Petch", sans-serif';
    c.fillText(String(Math.round(sp)), cx, cy - 4);
    c.font = '600 13px "Chakra Petch", sans-serif';
    c.fillStyle = 'rgba(255,255,255,0.6)';
    c.fillText(units === 'mph' ? 'MPH' : 'KM/H', cx, cy + 30);
    // gear
    const gear = d.gear === -1 ? 'R' : d.gear === 0 ? 'N' : String(d.gear);
    c.font = 'italic 700 34px "Chakra Petch", sans-serif';
    const shiftNow = d.rpm > red * 0.9 && d.gear > 0;
    c.fillStyle = shiftNow ? '#ff3b30' : '#29d3ff';
    c.fillText(gear, cx, cy + 66);
    c.font = '600 10px "Chakra Petch", sans-serif';
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillText(d.manual ? 'MANUAL' : 'AUTO', cx, cy + 90);
    // boost gauge
    if (d.turbo) {
      c.strokeStyle = 'rgba(255,255,255,0.12)';
      c.lineWidth = 5;
      c.beginPath(); c.arc(cx, cy, R - 52, Math.PI * 0.2, Math.PI * 0.8); c.stroke();
      c.strokeStyle = '#ffcc00';
      c.beginPath(); c.arc(cx, cy, R - 52, Math.PI * 0.8 - Math.PI * 0.6 * d.boost, Math.PI * 0.8); c.stroke();
    }
  }

  _footPrompt(car) {
    const f = this.game.onFoot;
    const touch = this.game.touchEnabled;
    if (!f.active) return '';
    const d = f.distTo(car);
    const it = this.game._interactTarget();
    this.game.touch?.setInteract(it ? it.btn : 'INTERACT');
    if (it && it.kind !== 'sit') return `<div class="foot-prompt">${touch ? 'Tap ' + it.btn : '<b>E</b>'} · ${it.label}</div>`;
    if (car.gone) return '';
    return `<div class="mode-sub">Car ${Math.round(d)} m away · ${touch ? 'CALL' : '<b>R</b>'} to call it</div>`;
  }

  // satnav instruction under the minimap
  _gpsLine(session) {
    const gps = session.game.gps;
    let el = this._gpsEl;
    if (!el) { el = this._gpsEl = document.createElement('div'); el.className = 'gps-line'; this.q('.hud-tr').appendChild(el); }
    if (!gps || !gps.dest || !gps.route) { if (el.style.display !== 'none') el.style.display = 'none'; return; }
    const units = this.game.save.settings.units;
    const fmt = (m) => units === 'mph' ? (m > 300 ? `${(m / 1609).toFixed(1)} mi` : `${Math.round(m * 3.28 / 10) * 10} ft`) : m > 950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
    const t = gps.nextTurn();
    const txt = (session.game.gpsPilot?.active ? '<i class="gps-auto">AUTOPILOT</i>' : '') + (t ? `<b>${t.side === 'left' ? '↰' : '↱'} ${fmt(t.d)}</b>` : '<b>↑</b>') + `<span>${fmt(gps.dist)} to go</span>`;
    if (txt !== this._gpsTxt) { el.innerHTML = txt; this._gpsTxt = txt; }
    el.style.display = '';
  }

  _jobLine() {
    const j = this.game.job;
    if (!j) return '';
    const left = Math.max(0, Math.ceil(j.limit - j.t));
    return `<div class="mode-sub job">JOB · ${j.place} · ₱${j.pay.toLocaleString()}${left ? ` · bonus ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''}</div>`;
  }

  _needsBars() {
    const nd = this.game.save.data.needs;
    if (!nd) return '';
    const bar = (v, cls, label) => `<div class="need ${cls}${v < 0.2 ? ' low' : ''}"><span>${label}</span><i><b style="width:${Math.round(v * 100)}%"></b></i></div>`;
    const fu = this.game.save.data.fuel ?? 1;
    return `<div class="needs">${bar(nd.hunger, 'food', 'FOOD')}${bar(nd.energy, 'nrg', 'ENERGY')}${this.game.session?.player.gone ? '' : bar(fu, 'gas', 'FUEL')}</div>`;
  }

  cashPop(d) {
    if (!d) return;
    const el = document.createElement('div');
    el.className = 'cash-pop ' + (d > 0 ? 'up' : 'down');
    el.textContent = (d > 0 ? '+' : '−') + '₱' + Math.abs(d).toLocaleString();
    this.el.appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }

  // the nearest gas station while the tank is low (shown on the maps), else null
  lowFuelStation(p) {
    const f = this.game.fuel;
    if (!f || !p || (this.game.save.data.fuel ?? 1) > 0.2) return null;
    const n = f.nearest(p.x, p.z);
    return n ? n.s : null;
  }

  _drawMinimap(session, foot = null) {
    const c = this.mctx, W = 220, H = 220;
    const tr = session.game.world.track;
    const car = session.player;
    const p = foot || car;
    c.clearRect(0, 0, W, H);
    c.save();
    c.beginPath(); c.arc(W / 2, H / 2, W / 2 - 4, 0, Math.PI * 2); c.clip();
    c.fillStyle = 'rgba(8,12,18,0.72)';
    c.fillRect(0, 0, W, H);
    const city = session.game.world.city;
    const scale = city ? 0.3 : 0.16;
    c.translate(W / 2, H / 2 + 30);
    c.rotate((foot ? foot.camYaw : p.heading) + Math.PI);
    c.scale(scale, scale);
    c.translate(-p.x, -p.z);
    // water hint
    c.fillStyle = 'rgba(30,90,130,0.35)';
    for (const [x, z, w, h] of MAP.water.rects) c.fillRect(x, z, w, h);
    c.strokeStyle = 'rgba(30,90,130,0.35)'; c.lineCap = 'round'; c.lineJoin = 'round';
    for (const r of MAP.water.rivers) {
      c.lineWidth = r.hw * 2;
      c.beginPath(); r.pts.forEach(([x, z], k) => (k ? c.lineTo(x, z) : c.moveTo(x, z))); c.stroke();
    }
    // track
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (city) {
      if (MAP.edge) {
        c.save(); c.resetTransform(); c.fillStyle = MAP_SEA; c.fillRect(0, 0, W, H); c.restore();
        drawLand(c);
      } else drawOverview(c);
      const img = this._cityMap(tr.net, false);
      const [x0, z0, x1, z1] = MAP.bounds;
      c.drawImage(img, x0, z0, x1 - x0, z1 - z0);
      roadLayer(tr.net).draw(c, p.x, p.z, (W / 2 + 40) / scale, scale);
      if (MAP.edge) drawCoastLine(c, scale);
      drawIcons(c, p.x, p.z, (W / 2 + 40) / scale, { r: 9, minor: true, tune: this.game.tune?.list, gas: this.lowFuelStation(p), clip: [W / 2, H / 2, W / 2 - 4] });
    } else if (tr.net) {
      if (this._netFor !== tr.net) {
        this._netFor = tr.net;
        this._netPath = new Path2D();
        for (const r of tr.net.roads) {
          if (r.loop) continue;
          for (let i = 0; i < r.N; i += 3) (i ? this._netPath.lineTo(r.px[i], r.pz[i]) : this._netPath.moveTo(r.px[i], r.pz[i]));
          this._netPath.lineTo(r.px[r.N - 1], r.pz[r.N - 1]);
        }
      }
      c.strokeStyle = 'rgba(200,206,216,0.55)';
      c.lineWidth = 13;
      c.stroke(this._netPath);
    }
    if (!city) {
      const path = this._path(tr);
      c.strokeStyle = 'rgba(255,255,255,0.18)';
      c.lineWidth = 40;
      c.stroke(path);
      c.strokeStyle = 'rgba(230,235,245,0.9)';
      c.lineWidth = 16;
      c.stroke(path);
    }
    // sprint segment / finish
    const mode = session.mode;
    if (!city && (!mode.solo || mode.id === 'timeattack' || mode.id === 'drift' || mode.id === 'traffic')) {
      const fs = mode.sprint ? mode.sprint[1] * tr.length : 0;
      const fp = tr.pointAt(fs, 0, {});
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(fp.x, fp.z, 40, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#111';
      c.beginPath(); c.arc(fp.x, fp.z, 22, 0, Math.PI * 2); c.fill();
    }
    // satnav route and destination
    const gps = session.game.gps;
    if (gps && gps.dest) {
      const path = gps.path();
      if (path) {
        c.strokeStyle = 'rgba(40,10,60,0.8)'; c.lineWidth = 34; c.stroke(path);
        c.strokeStyle = '#c46bff'; c.lineWidth = 20; c.stroke(path);
      }
      c.fillStyle = '#c46bff';
      c.beginPath(); c.arc(gps.dest.x, gps.dest.z, 34, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(gps.dest.x, gps.dest.z, 14, 0, Math.PI * 2); c.fill();
    }
    // only you (and your parked car when on foot) on the minimap
    if (foot && !car.gone) { c.fillStyle = '#29d3ff'; c.beginPath(); c.arc(car.x, car.z, 30, 0, Math.PI * 2); c.fill(); }
    for (const o of session.cars) {
      if (o === p || o === car) continue;
      c.fillStyle = o.parkedCar ? 'rgba(41,211,255,0.6)' : '#ff3d2e';
      c.beginPath(); c.arc(o.x, o.z, 24, 0, Math.PI * 2); c.fill();
    }
    c.restore();
    // player arrow (fixed)
    c.save();
    c.translate(W / 2, H / 2 + 30);
    c.fillStyle = '#29d3ff';
    c.shadowColor = '#29d3ff'; c.shadowBlur = 10;
    c.beginPath(); c.moveTo(0, -11); c.lineTo(8, 9); c.lineTo(0, 5); c.lineTo(-8, 9); c.closePath(); c.fill();
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.25)';
    c.lineWidth = 2;
    c.beginPath(); c.arc(W / 2, H / 2, W / 2 - 4, 0, Math.PI * 2); c.stroke();
  }

  // the whole street map drawn once (rivers, parks, streets by class)
  _cityMap(net, roads = true) {
    if (!roads) {
      if (this._cbFor !== net) { this._cbFor = net; this._cb = this._cityImage(net, false); }
      return this._cb;
    }
    if (this._cmFor === net) return this._cm;
    this._cmFor = net; this._cm = this._cityImage(net, true);
    return this._cm;
  }

  _cityImage(net, roads) {
    const [x0, z0, x1, z1] = MAP.bounds;
    const S = 2048, k = S / Math.max(x1 - x0, z1 - z0);
    const cv = document.createElement('canvas');
    cv.width = Math.ceil((x1 - x0) * k); cv.height = Math.ceil((z1 - z0) * k);
    const g = cv.getContext('2d');
    g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (MAP.edge) { const E = MAP.edge; g.imageSmoothingEnabled = true; g.drawImage(E.mapImage(), E.x0, E.z0, E.W * E.R, E.H * E.R); }
    g.fillStyle = 'rgba(60,110,60,0.35)';
    for (const pk of MAP.data.parks) {
      g.beginPath();
      for (let i = 0; i < pk.p.length; i += 2) (i ? g.lineTo(pk.p[i], pk.p[i + 1]) : g.moveTo(pk.p[i], pk.p[i + 1]));
      g.closePath(); g.fill();
    }
    if (MAP.edge) drawAirport(g);
    g.strokeStyle = MAP_SEA; // opaque, so overlapping river pieces don't show as blotches
    for (const r of MAP.water.rivers) {
      g.lineWidth = r.hw * 2;
      g.beginPath(); r.pts.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); g.stroke();
    }
    const style = [['rgba(255,190,90,0.95)', 1.6], ['rgba(245,236,200,0.95)', 1.4], ['rgba(230,230,235,0.9)', 1.3], ['rgba(210,212,220,0.85)', 1.2], ['rgba(170,174,184,0.7)', 1.0], ['rgba(170,174,184,0.7)', 1.0], ['rgba(255,190,90,0.8)', 1.0]];
    for (const cls of roads ? [5, 4, 3, 2, 6, 1, 0] : []) {
      g.strokeStyle = style[cls][0];
      g.beginPath();
      for (const r of net.roads) {
        if (r.cls !== cls || r.carpark) continue;
        g.moveTo(r.px[0], r.pz[0]);
        for (let i = 1; i < r.N; i++) if (r.keep[i]) g.lineTo(r.px[i], r.pz[i]);
      }
      g.lineWidth = Math.max(4, 0) * style[cls][1] + (cls <= 1 ? 6 : cls <= 3 ? 3 : 0);
      g.stroke();
    }
    return cv;
  }

  _path(tr) {
    if (!this._p2d || this._p2dTrack !== tr) {
      this._p2dTrack = tr;
      const path = new Path2D();
      for (let i = 0; i <= tr.N; i += 3) {
        const k = i % tr.N;
        if (i === 0) path.moveTo(tr.px[k], tr.pz[k]); else path.lineTo(tr.px[k], tr.pz[k]);
      }
      path.closePath();
      this._p2d = path;
    }
    return this._p2d;
  }
}

export { ordinal };

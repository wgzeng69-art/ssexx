import { MAP } from '../world/trackData.js';
import { CARS, CLASSES, PAINTS, FINISHES, WHEEL_STYLES, RIM_COLORS, UPGRADES, STYLE, STRIPE_COLORS, styleKey, carById, effectiveSpec, perfIndex, perfClass } from '../vehicles/carData.js';
import { VehicleDynamics } from '../vehicles/vehiclePhysics.js';
import { MAPS, MAP_LIST, MAP_STUBS } from '../world/trackData.js';
import { MODES, CHAMPIONSHIP, DIFFICULTY, TIMES, CHAMP_POINTS } from '../race/modes.js';
import { fmtTime, ordinal } from '../race/session.js';
import { ACTIONS, keyName } from '../core/bindings.js';

const $ = (sel, el = document) => el.querySelector(sel);
const fmtCr = (n) => `CR ${Math.round(n).toLocaleString()}`;

// Measured performance: run the actual physics model in a straight line.
const perfCache = new Map();
export function measurePerf(def, spec) {
  const key = def.id + JSON.stringify(spec);
  if (perfCache.has(key)) return perfCache.get(key);
  const dims = { wb: def.shape.wb, R: def.shape.R, W: def.shape.W };
  const d = new VehicleDynamics(spec, dims, 'arcade');
  const inp = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  let t = 0, t100 = null, vmax = 0;
  const h = 1 / 120;
  for (let i = 0; i < 120 * 70; i++) {
    d.step(h, inp, 0, 1);
    t += h;
    if (t100 == null && d.u * 3.6 >= 100) t100 = t;
    vmax = Math.max(vmax, d.u);
  }
  const res = { t100: t100 ?? 99, vmax: vmax * 3.6 };
  perfCache.set(key, res);
  return res;
}

export class UI {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.screen = null;
    this.layer = document.createElement('div');
    this.layer.className = 'screens';
    root.appendChild(this.layer);
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toasts';
    root.appendChild(this.toastEl);
    this.eventCfg = { mode: 'circuit', laps: 2, opponents: 7, difficulty: game.save.settings.difficulty, time: 'day', weather: 'clear' };
    this.garageTab = 'perf';
    this.garageCar = game.save.data.selected;
    root.addEventListener('mouseover', (e) => { if (e.target.closest('.btn,.card,.carcard,.opt button,.swatch')) this.game.audio.ui('hover'); });
  }

  sfx(k) { this.game.audio.ui(k); }

  toast(text, kind = '') {
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.textContent = text;
    this.toastEl.appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3100);
  }

  clear() { this.layer.innerHTML = ''; this.screen = null; }

  mount(name, html, cls = '') {
    this.layer.innerHTML = `<section class="screen ${name} ${cls}">${html}</section>`;
    this.screen = name;
    const el = $('.screen', this.layer);
    requestAnimationFrame(() => el.classList.add('in'));
    return el;
  }

  topbar(title) {
    const d = this.game.save.data;
    const car = carById(d.selected);
    return `<header class="topbar">
      <div class="brand"><span class="logo-mark"></span><span class="logo-txt">APEX<b>HORIZON</b></span>${title ? `<span class="crumb">${title}</span>` : ''}</div>
      <div class="wallet"><span class="car-chip">${car.make} ${car.model}</span><span class="credits">${fmtCr(d.credits)}</span></div>
    </header>`;
  }

  // ---------------------------------------------------------------- loading
  loading(p, text) {
    let el = $('.screen.loading', this.layer);
    if (!el) {
      el = this.mount('loading', `
        <div class="load-wrap">
          <div class="big-logo"><span>APEX</span><b>HORIZON</b></div>
          <div class="load-bar"><i></i></div>
          <div class="load-txt"></div>
        </div>`);
    }
    $('.load-bar i', el).style.width = `${Math.round(p * 100)}%`;
    $('.load-txt', el).textContent = text;
  }

  // ---------------------------------------------------------------- main menu
  mainMenu() {
    const g = this.game;
    const d = g.save.data;
    const champ = d.championship;
    let items = [
      ['career', 'Championship', champ ? `Round ${champ.round + 1} of ${CHAMPIONSHIP.length}` : 'Four rounds · biggest payout'],
      ['quick', 'Quick Race', 'Circuit · Sprint · Time Attack · Drift · Rush Hour'],
      ['freeroam', 'Free Roam', `Explore ${MAP.name} with live traffic`],
      ['map', `Map · ${MAP.name}`, MAP.blurb],
      ['shop', 'Shop', 'Dealership, paint, wheels and style parts'],
      ['garage', 'Garage', 'Your cars: upgrade and tune'],
      ['settings', 'Settings', 'Graphics, handling, audio'],
      ['controls', 'Controls', 'Keyboard · gamepad · touch'],
    ];
    // a real city is open world only: races run on the island map
    if (MAP.city) items = items.filter(([k]) => k !== 'career' && k !== 'quick');
    const el = this.mount('main', `
      ${this.topbar()}
      <div class="main-left">
        <div class="hero-title"><span>APEX</span><b>HORIZON</b><em>${MAP.city ? 'Open world' : 'Open-world racing'} · ${MAP.name}</em></div>
        <nav class="menu">
          ${items.map(([k, t, s], i) => `<button class="menu-item" data-k="${k}" style="--i:${i}"><span class="mi-t">${t}</span><span class="mi-s">${s}</span></button>`).join('')}
        </nav>
        ${MAP.city ? '<div style="margin-top:14px;font-size:11px;opacity:.6">Map data © OpenStreetMap contributors (ODbL)</div>' : ''}
      </div>
      <div class="main-stats">
        <div><label>Races</label><b>${d.stats.races}</b></div>
        <div><label>Wins</label><b>${d.stats.wins}</b></div>
        <div><label>Titles</label><b>${d.champWins}</b></div>
        <div><label>Distance</label><b>${(d.stats.distance / 1000).toFixed(0)} km</b></div>
      </div>
      <div class="press-hint">↑ ↓ to navigate · Enter to select</div>
    `);
    this._menuNav(el, '.menu-item', (b) => {
      const k = b.dataset.k;
      this.sfx('click');
      if (k === 'career') this.championship();
      else if (k === 'quick') this.events();
      else if (k === 'freeroam') g.startEvent({ mode: 'freeroam', time: 'day', weather: 'clear' });
      else if (k === 'map') this.maps();
      else if (k === 'shop') g.openGarage(null, { shop: true });
      else if (k === 'garage') g.openGarage();
      else if (k === 'settings') this.settings(() => this.mainMenu());
      else if (k === 'controls') this.controls(() => this.mainMenu());
    });
  }

  _menuNav(el, sel, onPick) {
    const items = [...el.querySelectorAll(sel)];
    let idx = 0;
    const focus = (i) => { idx = (i + items.length) % items.length; items.forEach((b, k) => b.classList.toggle('focus', k === idx)); };
    focus(0);
    items.forEach((b, i) => {
      b.addEventListener('mouseenter', () => focus(i));
      b.addEventListener('click', () => onPick(b));
    });
    this._keyHandler = (code) => {
      if (code === 'ArrowDown' || code === 'KeyS' || code === 'GP_DOWN') { focus(idx + 1); this.sfx('hover'); }
      else if (code === 'ArrowUp' || code === 'KeyW' || code === 'GP_UP') { focus(idx - 1); this.sfx('hover'); }
      else if (code === 'Enter' || code === 'GP_A') onPick(items[idx]);
    };
  }

  handleKey(code) {
    if (code === 'Escape' || code === 'GP_B') {
      const back = $('[data-back]', this.layer);
      if (back) { back.click(); return true; }
    }
    if (this._keyHandler) this._keyHandler(code);
    return false;
  }

  // ---------------------------------------------------------------- maps
  maps() {
    const g = this.game;
    const icons = { meridian: '⛰', manila: '▦', metro: '∞' };
    const el = this.mount('events', `
      ${this.topbar('Choose Map')}
      <div class="ev-grid">
        ${MAP_LIST.map((k, i) => { const m = MAPS[k] || MAP_STUBS[k]; return `
          <button class="card ${MAP.id === k ? 'sel' : ''}" data-map="${k}" style="--i:${i}">
            <span class="card-tag">${MAP.id === k ? 'CURRENT' : 'MAP'}</span>
            <span class="card-icon">${icons[k] || '◎'}</span>
            <span class="card-title">${m.name}</span>
            <span class="card-desc">${m.blurb}</span>
          </button>`; }).join('')}
      </div>
      <aside class="ev-panel">
        <h2>${MAP.name}</h2>
        <p class="muted">Meridian Island hosts the races and championship; Metro Manila is open-world free roam at real scale. Switching rebuilds the world, which takes a few seconds.</p>
        <div class="btn-row"><button class="btn ghost" data-back>Back</button></div>
      </aside>`);
    this._menuNav(el, '.card', (b) => {
      this.sfx('click');
      const id = b.dataset.map;
      if (id === MAP.id) this.mainMenu();
      else g.switchMap(id);
    });
    $('[data-back]', el).addEventListener('click', () => { this.sfx('back'); this.mainMenu(); });
  }

  // ---------------------------------------------------------------- quick race
  events() {
    const g = this.game;
    const cfg = this.eventCfg;
    const modes = ['circuit', 'sprint', 'timeattack', 'drift', 'traffic', 'freeroam'];
    const render = () => {
      const m = MODES[cfg.mode];
      const hasLaps = cfg.mode === 'circuit' || cfg.mode === 'timeattack';
      const hasOpp = !m.solo;
      const rec = g.save.data.records[MAP.recordKey || 'timeattack'];
      const optRow = (label, key, options, fmt = (x) => x) => `
        <div class="opt"><label>${label}</label><div class="seg">${options.map((o) => `<button data-opt="${key}" data-v="${o}" class="${String(cfg[key]) === String(o) ? 'on' : ''}">${fmt(o)}</button>`).join('')}</div></div>`;
      const el = this.mount('events', `
        ${this.topbar('Quick Race')}
        <div class="ev-grid">
          ${modes.map((k, i) => { const mm = MODES[k]; return `
            <button class="card ${cfg.mode === k ? 'sel' : ''}" data-mode="${k}" style="--i:${i}">
              <span class="card-tag">${mm.tag}</span>
              <span class="card-icon">${mm.icon}</span>
              <span class="card-title">${mm.title}</span>
              <span class="card-desc">${mm.desc}</span>
            </button>`; }).join('')}
        </div>
        <aside class="ev-panel">
          <h2>${m.title}</h2>
          <p class="muted">${m.desc}</p>
          ${hasLaps ? optRow('Laps', 'laps', [1, 2, 3, 4, 5]) : ''}
          ${hasOpp ? optRow('Opponents', 'opponents', [3, 5, 7]) : ''}
          ${hasOpp ? optRow('Difficulty', 'difficulty', Object.keys(DIFFICULTY), (k) => DIFFICULTY[k].label) : ''}
          ${optRow('Time', 'time', Object.keys(TIMES), (k) => k[0].toUpperCase() + k.slice(1))}
          ${optRow('Weather', 'weather', ['clear', 'cloudy', 'rain', 'fog'], (k) => k[0].toUpperCase() + k.slice(1))}
          ${cfg.mode === 'timeattack' ? `<div class="info-line">Record <b>${fmtTime(rec)}</b></div>` : ''}
          ${m.targets ? `<div class="info-line">Medals <b>${m.targets.map((t) => t.toLocaleString()).join(' / ')}</b></div>` : ''}
          ${m.reward ? `<div class="info-line">Winner earns <b>${fmtCr((m.reward + 1500) * (hasOpp ? DIFFICULTY[cfg.difficulty].mult : 1))}</b></div>` : ''}
          <div class="info-line">Your car <b>${carById(g.save.data.selected).make} ${carById(g.save.data.selected).model}</b> <a class="link" data-go="garage">change</a></div>
          <div class="btn-row">
            <button class="btn ghost" data-back>Back</button>
            <button class="btn primary" data-start>Start Event</button>
          </div>
        </aside>
      `);
      el.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { cfg.mode = b.dataset.mode; this.sfx('click'); render(); }));
      el.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => {
        const v = b.dataset.v;
        cfg[b.dataset.opt] = isNaN(+v) ? v : +v;
        if (b.dataset.opt === 'difficulty') { g.save.settings.difficulty = v; g.save.save(); }
        this.sfx('click'); render();
      }));
      $('[data-back]', el).addEventListener('click', () => { this.sfx('back'); this.mainMenu(); });
      $('[data-go]', el).addEventListener('click', () => g.openGarage(() => this.events()));
      $('[data-start]', el).addEventListener('click', () => { this.sfx('click'); g.startEvent({ ...cfg }); });
      this._keyHandler = (code) => {
        const i = modes.indexOf(cfg.mode);
        if (code === 'ArrowRight' || code === 'GP_RIGHT') { cfg.mode = modes[(i + 1) % modes.length]; render(); }
        else if (code === 'ArrowLeft' || code === 'GP_LEFT') { cfg.mode = modes[(i - 1 + modes.length) % modes.length]; render(); }
        else if (code === 'Enter' || code === 'GP_A') g.startEvent({ ...cfg });
      };
    };
    render();
  }

  // ---------------------------------------------------------------- championship
  championship() {
    const g = this.game;
    const d = g.save.data;
    const ch = d.championship;
    const diffSel = this.eventCfg.difficulty;
    const standings = ch ? Object.entries(ch.points).sort((a, b) => b[1] - a[1]) : [];
    const el = this.mount('champ', `
      ${this.topbar('Championship')}
      <div class="champ-wrap">
        <div class="champ-rounds">
          <h2>Horizon Championship</h2>
          <p class="muted">${MODES.championship.desc}</p>
          ${CHAMPIONSHIP.map((r, i) => {
            const status = !ch ? '' : i < ch.round ? 'done' : i === ch.round ? 'next' : '';
            const res = ch && ch.results[i] != null ? `${ordinal(ch.results[i])}` : '';
            return `<div class="round ${status}"><span class="rn">${i + 1}</span><span class="rt">${r.title}<em>${MODES[r.mode].title}${r.laps ? ` · ${r.laps} lap${r.laps > 1 ? 's' : ''}` : ''} · ${r.weather}</em></span><span class="rr">${res}</span></div>`;
          }).join('')}
          ${!ch ? `<div class="opt"><label>Difficulty</label><div class="seg">${Object.keys(DIFFICULTY).map((k) => `<button data-diff="${k}" class="${diffSel === k ? 'on' : ''}">${DIFFICULTY[k].label}</button>`).join('')}</div></div>` : ''}
          <div class="btn-row">
            <button class="btn ghost" data-back>Back</button>
            ${ch ? '<button class="btn ghost" data-abandon>Abandon</button>' : ''}
            <button class="btn primary" data-go>${ch ? `Start Round ${ch.round + 1}` : 'Begin Championship'}</button>
          </div>
        </div>
        <div class="champ-stand">
          <h3>Standings</h3>
          ${ch ? `<table class="tbl">${standings.map(([n, p], i) => `<tr class="${n === 'You' ? 'me' : ''}"><td>${i + 1}</td><td>${n}</td><td>${p} pts</td></tr>`).join('')}</table>` : '<p class="muted">Points: ' + CHAMP_POINTS.join(' · ') + '</p><p class="muted">Title prize: <b>CR 60,000</b></p>'}
        </div>
      </div>
    `);
    el.querySelectorAll('[data-diff]').forEach((b) => b.addEventListener('click', () => { this.eventCfg.difficulty = b.dataset.diff; this.sfx('click'); this.championship(); }));
    $('[data-back]', el).addEventListener('click', () => { this.sfx('back'); this.mainMenu(); });
    const ab = $('[data-abandon]', el);
    if (ab) ab.addEventListener('click', () => { d.championship = null; g.save.save(); this.sfx('back'); this.championship(); });
    $('[data-go]', el).addEventListener('click', () => { this.sfx('click'); g.startChampionshipRound(this.eventCfg.difficulty); });
    this._keyHandler = (code) => { if (code === 'Enter' || code === 'GP_A') $('[data-go]', el).click(); };
  }

  // ---------------------------------------------------------------- garage
  garage(onBack) {
    const g = this.game;
    const d = g.save.data;
    this._garageBack = onBack || this._garageBack || (() => this.mainMenu());
    const id = this.garageCar;
    const def = carById(id);
    const st = d.cars[id];
    const spec = effectiveSpec(def, st.upgrades);
    const pi = perfIndex(spec);
    const perf = measurePerf(def, spec);
    const owned = st.owned;
    const selected = d.selected === id;
    const bar = (v) => `<span class="bar"><i style="width:${Math.max(4, Math.min(100, v * 100))}%"></i></span>`;
    const tab = this.garageTab;
    let tabHtml = '';
    if (tab === 'perf') {
      tabHtml = `
        <div class="stat"><label>Top Speed</label>${bar((perf.vmax - 180) / 240)}<b>${Math.round(perf.vmax)} km/h</b></div>
        <div class="stat"><label>Acceleration</label>${bar((7 - perf.t100) / 5)}<b>${perf.t100.toFixed(1)} s</b></div>
        <div class="stat"><label>Handling</label>${bar((spec.mu * (1 + spec.cl * 0.25) - 0.95) / 0.65)}<b>${(spec.mu * (1 + spec.cl * 0.25)).toFixed(2)} g</b></div>
        <div class="stat"><label>Braking</label>${bar((spec.brake - 0.8) / 0.9)}<b>${spec.brake.toFixed(2)}</b></div>
        <div class="specs">
          <div><label>Power</label><b>${Math.round(spec.hp)} hp</b></div>
          <div><label>Weight</label><b>${Math.round(spec.mass)} kg</b></div>
          <div><label>Drive</label><b>${spec.drive}</b></div>
          <div><label>Gears</label><b>${spec.gears}-speed</b></div>
          <div><label>0-100</label><b>${perf.t100.toFixed(2)} s</b></div>
          <div><label>Balance</label><b>${Math.round(spec.frontW * 100)}/${Math.round(100 - spec.frontW * 100)}</b></div>
        </div>
        <p class="muted small">${def.desc}</p>`;
    } else if (tab === 'up') {
      tabHtml = Object.entries(UPGRADES).map(([k, u]) => {
        const lv = st.upgrades[k] || 0;
        const next = u.levels[lv + 1];
        const scale = { street: 0.8, sports: 0.9, muscle: 1, classic: 1, suv: 1.1, super: 1.4, hyper: 1.9 }[def.cls] ?? 1;
        const price = next != null ? Math.round(next * scale / 100) * 100 : null;
        return `<div class="upg"><div class="upg-h"><b>${u.label}</b><span class="pips">${[1, 2, 3].map((i) => `<i class="${i <= lv ? 'on' : ''}"></i>`).join('')}</span></div>
          <div class="upg-d">${u.desc}</div>
          ${owned ? (price != null ? `<button class="btn small ${d.credits >= price ? '' : 'disabled'}" data-up="${k}" data-price="${price}">Stage ${lv + 1} · ${fmtCr(price)}</button>` : '<span class="maxed">MAXED</span>') : ''}</div>`;
      }).join('') + (owned ? '' : '<p class="muted">Buy this car to install upgrades.</p>');
    } else if (tab === 'paint') {
      tabHtml = `<div class="sub-h">Colour</div><div class="swatches">${PAINTS.map((c) => `<button class="swatch ${st.paint === c ? 'on' : ''}" data-paint="${c}" style="--c:${c}"></button>`).join('')}
        <label class="swatch custom" title="Custom colour"><input type="color" data-custom value="${st.paint}"></label></div>
        <div class="sub-h">Finish</div><div class="seg wide">${FINISHES.map((f) => `<button data-finish="${f}" class="${st.finish === f ? 'on' : ''}">${f}</button>`).join('')}</div>
        <p class="muted small">Paint changes are free for owned cars.</p>`;
    } else if (tab === 'wheels') {
      tabHtml = `<div class="sub-h">Style</div><div class="seg wide">${WHEEL_STYLES.map((w) => `<button data-wheel="${w}" class="${st.wheel === w ? 'on' : ''}">${w}</button>`).join('')}</div>
        <div class="sub-h">Rim Colour</div><div class="swatches">${RIM_COLORS.map((c) => `<button class="swatch ${st.rim === c ? 'on' : ''}" data-rim="${c}" style="--c:${c}"></button>`).join('')}</div>
        <p class="muted small">Wheel changes cost ${fmtCr(1000)}.</p>`;
    }
    if (tab === 'style') {
      const dot = (id) => (id[0] === '#' ? `<span class="dot" style="--c:${id}"></span>` : '');
      tabHtml = Object.entries(STYLE).map(([cat, c]) => {
        const cur = st.style[cat];
        const btns = c.items.map(([iid, name, price]) => {
          const unlocked = price === 0 || d.unlocks[styleKey(cat, iid)];
          return `<button class="chip ${cur === iid ? 'on' : ''} ${unlocked ? '' : 'lock'}" data-style="${cat}:${iid}" data-price="${price}">${dot(iid)}${name}${unlocked ? '' : `<i>${fmtCr(price)}</i>`}</button>`;
        }).join('');
        const extra = cat === 'stripe' && cur !== 'none' ? `<div class="swatches small">${STRIPE_COLORS.map((col) => `<button class="swatch ${st.style.stripeColor === col ? 'on' : ''}" data-stripec="${col}" style="--c:${col}"></button>`).join('')}</div>` : '';
        return `<div class="sub-h">${c.label}</div><div class="chips">${btns}</div>${extra}`;
      }).join('') + `<p class="muted small">Parts are bought once and can be fitted to any car you own.${owned ? '' : ' Buy this car first.'}</p>`;
    }
    const shop = this.shopMode;
    const sellPrice = Math.round(def.price * 0.6 / 100) * 100;
    const canSell = owned && def.price > 0 && !selected && CARS.filter((c) => d.cars[c.id].owned).length > 1;
    const list = CARS.filter((c) => !shop || this.shopFilter === 'all' || (this.shopFilter === 'owned' ? d.cars[c.id].owned : !d.cars[c.id].owned) || c.id === id);
    const el = this.mount('garage', `
      ${this.topbar(shop ? 'Shop' : 'Garage')}
      <aside class="car-list">
        ${shop ? `<div class="shop-filter">${[['sale', 'For sale'], ['owned', 'Owned'], ['all', 'All']].map(([k, t]) => `<button data-filter="${k}" class="${this.shopFilter === k ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
        ${list.map((c) => {
          const s2 = d.cars[c.id];
          const p2 = perfIndex(effectiveSpec(c, s2.upgrades));
          return `<button class="carcard ${c.id === id ? 'sel' : ''} ${s2.owned ? '' : 'locked'}" data-car="${c.id}">
            <span class="cc-cls" style="--cc:${CLASSES[c.cls].color}">${CLASSES[c.cls].label}</span>
            <span class="cc-name">${c.make} <b>${c.model}</b></span>
            <span class="cc-meta"><span class="pi" data-c="${perfClass(p2)}">${perfClass(p2)} ${p2}</span>${s2.owned ? (d.selected === c.id ? '<em class="cur">DRIVING</em>' : '<em>OWNED</em>') : `<em class="price">${fmtCr(c.price)}</em>`}</span>
          </button>`;
        }).join('')}
      </aside>
      <div class="garage-title">
        <div class="gt-cls" style="--cc:${CLASSES[def.cls].color}">${CLASSES[def.cls].label} · ${def.year}</div>
        <div class="gt-name">${def.make} <b>${def.model}</b></div>
        <div class="gt-pi"><span class="pi big" data-c="${perfClass(pi)}">${perfClass(pi)} ${pi}</span></div>
      </div>
      <aside class="garage-panel">
        <div class="tabs">${[['perf', 'Specs'], ['up', 'Upgrades'], ['paint', 'Paint'], ['wheels', 'Wheels'], ['style', 'Style']].map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${t}</button>`).join('')}</div>
        <div class="tab-body">${tabHtml}</div>
      </aside>
      <div class="garage-actions">
        <button class="btn ghost" data-back>Back</button>
        ${canSell ? `<button class="btn ghost danger" data-sell>Sell · +${fmtCr(sellPrice)}</button>` : ''}
        ${owned ? `<button class="btn primary ${selected ? 'disabled' : ''}" data-select>${selected ? 'Selected' : 'Drive This Car'}</button>`
          : `<button class="btn primary ${d.credits >= def.price ? '' : 'disabled'}" data-buy>Buy · ${fmtCr(def.price)}</button>`}
      </div>
      <div class="drag-hint">Drag to rotate · scroll to zoom</div>
    `, 'transparent');
    g.showGarageCar(id);
    el.querySelectorAll('[data-car]').forEach((b) => b.addEventListener('click', () => { this.garageCar = b.dataset.car; this.sfx('click'); this.garage(); }));
    el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { this.garageTab = b.dataset.tab; this.sfx('click'); this.garage(); }));
    $('[data-back]', el).addEventListener('click', () => { this.sfx('back'); g.closeGarage(); this._garageBack(); });
    el.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { this.shopFilter = b.dataset.filter; this.sfx('click'); this.garage(); }));
    const sell = $('[data-sell]', el);
    if (sell) sell.addEventListener('click', () => {
      if (!sell.dataset.confirm) { sell.dataset.confirm = '1'; sell.textContent = 'Tap again to sell'; return; }
      st.owned = false; st.upgrades = {}; st.paint = def.paint; st.finish = def.finish; st.wheel = def.wheel; st.rim = def.rim; st.style = { ...st.style, stripe: 'none', wing: 'stock', tint: 'stock', glow: 'none' };
      g.save.addCredits(sellPrice); this.sfx('buy'); this.toast(`Sold the ${def.make} ${def.model} for ${fmtCr(sellPrice)}`, 'good'); this.garage();
    });
    el.querySelectorAll('[data-style]').forEach((b) => b.addEventListener('click', () => {
      if (!owned) { this.sfx('error'); this.toast('Buy the car first', 'bad'); return; }
      const raw = b.dataset.style, k = raw.indexOf(':'), cat = raw.slice(0, k), iid = raw.slice(k + 1), price = +b.dataset.price;
      const key = styleKey(cat, iid);
      if (price > 0 && !d.unlocks[key]) {
        if (!g.save.spend(price)) { this.sfx('error'); this.toast('Not enough credits', 'bad'); return; }
        d.unlocks[key] = true; this.sfx('buy'); this.toast('Part installed', 'good');
      } else this.sfx('click');
      st.style[cat] = iid; g.save.save(); g.refreshGarageCar(id); this.garage();
    }));
    el.querySelectorAll('[data-stripec]').forEach((b) => b.addEventListener('click', () => { st.style.stripeColor = b.dataset.stripec; g.save.save(); this.sfx('click'); g.refreshGarageCar(id); this.garage(); }));
    const sel = $('[data-select]', el);
    if (sel) sel.addEventListener('click', () => { if (selected) return; d.selected = id; g.save.save(); this.sfx('buy'); this.toast(`Now driving the ${def.make} ${def.model}`); this.garage(); });
    const buy = $('[data-buy]', el);
    if (buy) buy.addEventListener('click', () => {
      if (!g.save.spend(def.price)) { this.sfx('error'); this.toast('Not enough credits', 'bad'); return; }
      st.owned = true; d.selected = id; g.save.save();
      this.sfx('buy'); this.toast(`Purchased ${def.make} ${def.model}!`, 'good');
      this.garage();
    });
    el.querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.up, price = +b.dataset.price;
      if (!g.save.spend(price)) { this.sfx('error'); this.toast('Not enough credits', 'bad'); return; }
      st.upgrades[k] = (st.upgrades[k] || 0) + 1; g.save.save();
      this.sfx('buy'); this.toast(`${UPGRADES[k].label} stage ${st.upgrades[k]} installed`, 'good');
      this.garage();
    }));
    const needOwn = () => { if (!owned) { this.sfx('error'); this.toast('Buy the car first', 'bad'); return false; } return true; };
    el.querySelectorAll('[data-paint]').forEach((b) => b.addEventListener('click', () => { if (!needOwn()) return; st.paint = b.dataset.paint; g.save.save(); this.sfx('click'); g.refreshGarageCar(id); this.garage(); }));
    const custom = $('[data-custom]', el);
    if (custom) custom.addEventListener('change', () => { if (!needOwn()) return; st.paint = custom.value; g.save.save(); g.refreshGarageCar(id); this.garage(); });
    el.querySelectorAll('[data-finish]').forEach((b) => b.addEventListener('click', () => { if (!needOwn()) return; st.finish = b.dataset.finish; g.save.save(); this.sfx('click'); g.refreshGarageCar(id); this.garage(); }));
    el.querySelectorAll('[data-wheel]').forEach((b) => b.addEventListener('click', () => {
      if (!needOwn() || st.wheel === b.dataset.wheel) return;
      if (!g.save.spend(1000)) { this.sfx('error'); this.toast('Not enough credits', 'bad'); return; }
      st.wheel = b.dataset.wheel; g.save.save(); this.sfx('buy'); g.refreshGarageCar(id); this.garage();
    }));
    el.querySelectorAll('[data-rim]').forEach((b) => b.addEventListener('click', () => { if (!needOwn()) return; st.rim = b.dataset.rim; g.save.save(); this.sfx('click'); g.refreshGarageCar(id); this.garage(); }));
    this._keyHandler = (code) => {
      const i = CARS.findIndex((c) => c.id === id);
      if (code === 'ArrowDown' || code === 'GP_DOWN') { this.garageCar = CARS[(i + 1) % CARS.length].id; this.garage(); }
      if (code === 'ArrowUp' || code === 'GP_UP') { this.garageCar = CARS[(i - 1 + CARS.length) % CARS.length].id; this.garage(); }
    };
  }

  // ---------------------------------------------------------------- settings
  settings(onBack) {
    const g = this.game;
    const s = g.save.settings;
    const seg = (label, key, opts, fmt = (x) => x) => `<div class="opt"><label>${label}</label><div class="seg">${opts.map((o) => `<button data-set="${key}" data-v="${o}" class="${String(s[key]) === String(o) ? 'on' : ''}">${fmt(o)}</button>`).join('')}</div></div>`;
    const slider = (label, key, min, max, step) => `<div class="opt"><label>${label}</label><input type="range" data-slide="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}"></div>`;
    const cap = (x) => String(x)[0].toUpperCase() + String(x).slice(1);
    const onoff = (v) => (v === true || v === 'on' ? 'On' : v === false || v === 'off' ? 'Off' : cap(v));
    const el = this.mount('settings', `
      ${this.topbar('Settings')}
      <div class="settings-wrap">
        <div class="set-col">
          <h3>Graphics</h3>
          ${seg('Quality', 'quality', ['auto', 'low', 'medium', 'high', 'ultra'], cap)}
          ${seg('Target 60 FPS', 'fps60', [true, false], onoff)}
          ${seg('Show FPS', 'showFps', [true, false], onoff)}
          <p class="muted small help">Target 60 FPS lowers the render resolution (and detail on Auto) whenever frames run slow, and raises it again when there's room.</p>
          ${seg('Motion Blur', 'blur', [true, false], onoff)}
          ${slider('Camera Shake', 'shake', 0, 1.5, 0.1)}
          <h3>Driving</h3>
          ${seg('Handling', 'handling', ['casual', 'arcade', 'sim'], (v) => (v === 'sim' ? 'Simulation' : v === 'arcade' ? 'Drift' : 'Regular'))}
          ${seg('Transmission', 'transmission', ['auto', 'manual'], cap)}
          ${seg('Units', 'units', ['kmh', 'mph'], (v) => (v === 'kmh' ? 'km/h' : 'mph'))}
          ${seg('Racing line hint', 'lineHint', [true, false], onoff)}
          <h3>Driver Aids</h3>
          ${seg('Traction control', 'tc', ['auto', 'on', 'off'], onoff)}
          ${seg('Anti-lock brakes', 'abs', ['auto', 'on', 'off'], onoff)}
          ${seg('Stability assist', 'stability', ['auto', 'on', 'off'], onoff)}
          <p class="muted small help">Auto follows the handling mode: on in Regular and Drift, off in Simulation. Regular keeps the car gripped where you steer; Drift lets the tail slide.</p>
        </div>
        <div class="set-col">
          <h3>Input</h3>
          ${slider('Steering sensitivity', 'steerSens', 0.5, 1.5, 0.05)}
          ${slider('Gamepad dead zone', 'deadzone', 0, 0.3, 0.01)}
          ${seg('Controller rumble', 'rumble', [true, false], onoff)}
          <h3>Touch</h3>
          ${seg('Touch Controls', 'touch', ['auto', 'on', 'off'], cap)}
          ${seg('Fingers', 'touchLayout', ['2', '4', '6'], (v) => `${v} fingers`)}
          ${seg('Hand', 'touchLeft', [false, true], (v) => (v ? 'Left-handed' : 'Standard'))}
          ${slider('Button size', 'touchScale', 0.7, 1.4, 0.05)}
          ${seg('Tilt steering', 'tilt', [false, true], onoff)}
          ${seg('Invert tilt', 'tiltInvert', [false, true], onoff)}
          <p class="muted small help">Tilt steers by turning the device like a wheel. It needs motion access; some viewers block it.</p>
        </div>
        <div class="set-col">
          <h3>Audio</h3>
          ${slider('Master', 'master', 0, 1, 0.05)}
          ${slider('Music', 'music', 0, 1, 0.05)}
          ${slider('Engine', 'engine', 0, 1, 0.05)}
          ${slider('Effects', 'sfx', 0, 1, 0.05)}
          <h3>Progress</h3>
          <p class="muted small">Progress is saved automatically in this browser.</p>
          <button class="btn ghost danger" data-reset>Reset all progress</button>
          <p class="muted small help">
            <b>Arcade</b>: stability and counter-steer assists, traction control, extra grip.<br>
            <b>Simulation</b>: raw tyre model, wheelspin and lock-ups are yours to manage.
          </p>
        </div>
      </div>
      <div class="btn-row bottom"><button class="btn primary" data-back>Done</button></div>
    `);
    el.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => {
      let v = b.dataset.v;
      if (v === 'true') v = true; else if (v === 'false') v = false;
      s[b.dataset.set] = v;
      g.save.save(); g.applySettings(); this.sfx('click');
      this.settings(onBack);
    }));
    el.querySelectorAll('[data-slide]').forEach((r) => r.addEventListener('input', () => { s[r.dataset.slide] = +r.value; g.save.save(); g.applySettings(); }));
    $('[data-reset]', el).addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (!b.dataset.confirm) { b.dataset.confirm = '1'; b.textContent = 'Click again to confirm'; return; }
      g.save.reset(); g.applySettings(); this.toast('Progress reset'); this.settings(onBack);
    });
    $('[data-back]', el).addEventListener('click', () => { this.sfx('back'); onBack(); });
    this._keyHandler = null;
  }

  controls(onBack) {
    const g = this.game;
    const bind = g.input.bind;
    const render = (listening = null) => {
      const rows = ACTIONS.map((a) => {
        const sl = bind.slots(a.id);
        const cell = (i) => `<button class="keycap ${listening && listening[0] === a.id && listening[1] === i ? 'listen' : ''}" data-a="${a.id}" data-i="${i}">${listening && listening[0] === a.id && listening[1] === i ? 'press a key…' : keyName(sl[i])}</button>`;
        return `<tr><td>${a.label}</td><td>${cell(0)}</td><td>${cell(1)}</td><td class="pad">${a.pad}</td></tr>`;
      }).join('');
      const el = this.mount('controls', `
        ${this.topbar('Controls')}
        <div class="ctrl-wrap">
          <div class="ctrl-tbl"><table class="tbl ctrl"><tr><th>Action</th><th>Key</th><th>Alt key</th><th>Gamepad</th></tr>${rows}</table></div>
          <div class="ctrl-notes">
            <h3>Rebind keys</h3>
            <p>Click a key box, then press the key you want. Esc cancels. A key can only drive one action.</p>
            <button class="btn ghost" data-defaults>Restore defaults</button>
            <h3>Driving tips</h3>
            <p>Brake in a straight line before corners, then roll on the throttle from the apex.</p>
            <p>Tap the handbrake to rotate the car into hairpins, then catch it with throttle and counter-steer.</p>
            <p>Nitro gives a short burst of power and recharges while you are off it. Hold Rewind in Free Roam, Time Attack or Drift to undo a mistake.</p>
            <p>On a tablet, the on-screen buttons cover everything on this list. Gamepad rumble and steering tilt are in Settings.</p>
          </div>
        </div>
        <div class="btn-row bottom"><button class="btn primary" data-back>Back</button></div>
      `);
      el.querySelectorAll('.keycap').forEach((b) => b.addEventListener('click', () => {
        this.sfx('click');
        const id = b.dataset.a, i = +b.dataset.i;
        render([id, i]);
        g.input.capture = (code) => {
          if (code !== 'Escape') { bind.set(id, i, code); g.save.save(); }
          render();
        };
      }));
      $('[data-defaults]', el).addEventListener('click', () => { bind.resetAll(); g.save.save(); this.sfx('click'); this.toast('Key bindings restored'); render(); });
      $('[data-back]', el).addEventListener('click', () => { g.input.capture = null; this.sfx('back'); onBack(); });
      this._keyHandler = null;
    };
    render();
  }

  // ---------------------------------------------------------------- pause
  pause() {
    const g = this.game;
    const sess = g.session;
    const el = this.mount('pause', `
      <div class="pause-box">
        <h2>PAUSED</h2>
        <div class="pause-sub">${MODES[sess.cfg.mode].title}</div>
        <nav class="menu small">
          <button class="menu-item" data-k="resume"><span class="mi-t">Resume</span></button>
          ${sess.cfg.mode !== 'freeroam' ? '<button class="menu-item" data-k="restart"><span class="mi-t">Restart</span></button>' : ''}
          <button class="menu-item" data-k="camera"><span class="mi-t">Camera · ${g.cam.label}</span></button>
          ${sess.cfg.mode === 'freeroam' ? `<button class="menu-item" data-k="weather"><span class="mi-t">Weather · ${g.env.weather}</span></button><button class="menu-item" data-k="time"><span class="mi-t">Time · skip 3h</span></button>` : ''}
          <button class="menu-item" data-k="photo"><span class="mi-t">Photo Mode</span></button>
          <button class="menu-item" data-k="settings"><span class="mi-t">Settings</span></button>
          <button class="menu-item" data-k="controls"><span class="mi-t">Controls</span></button>
          ${sess.cfg.mode === 'freeroam' ? '<button class="menu-item" data-k="garage"><span class="mi-t">Garage</span></button><button class="menu-item" data-k="shop"><span class="mi-t">Shop</span></button>' : ''}
          <button class="menu-item" data-k="quit"><span class="mi-t">${sess.cfg.mode === 'freeroam' ? 'Main Menu' : 'Quit Race'}</span></button>
        </nav>
      </div>`, 'dim');
    this._menuNav(el, '.menu-item', (b) => {
      const k = b.dataset.k;
      this.sfx('click');
      if (k === 'resume') g.resume();
      else if (k === 'restart') g.restartEvent();
      else if (k === 'camera') { g.cam.next(); g.save.settings.camera = g.cam.mode; g.save.save(); this.pause(); }
      else if (k === 'weather') { const w = ['clear', 'cloudy', 'rain', 'fog']; g.env.setWeather(w[(w.indexOf(g.env.weather) + 1) % 4]); this.pause(); }
      else if (k === 'time') { g.env.setTime(g.env.time + 3); this.pause(); }
      else if (k === 'photo') { g.resume(); g.enterPhoto(); }
      else if (k === 'settings') this.settings(() => this.pause());
      else if (k === 'controls') this.controls(() => this.pause());
      else if (k === 'garage' || k === 'shop') { const pose = g._pose(); g.openGarage(() => g.toWorld(pose), { shop: k === 'shop' }); }
      else if (k === 'quit') { if (sess.cfg.mode === 'freeroam') g.quitToMenu(); else { g._endSession(); g.toWorld(); } }
    });
  }

  // ---------------------------------------------------------------- results
  results(res, champInfo) {
    const g = this.game;
    const isChamp = !!champInfo;
    const rowsHtml = res.rows.map((r) => `<tr class="${r.player ? 'me' : ''}">
      <td>${r.pos}</td><td>${r.name}${r.car ? `<em>${r.car}</em>` : ''}</td>
      <td>${r.score != null ? Math.round(r.score).toLocaleString() : r.time != null ? fmtTime(r.time) + (r.est ? '*' : '') : ''}</td>
      <td>${r.best ? fmtTime(r.best) : ''}</td></tr>`).join('');
    const el = this.mount('results', `
      <div class="res-box">
        <div class="res-title ${res.medal || ''}">${res.title}</div>
        ${!res.solo ? `<div class="res-pos">${ordinal(res.position)}</div>` : ''}
        <table class="tbl res">${!res.solo ? '<tr><th>#</th><th>Driver</th><th>Time</th><th>Best lap</th></tr>' : ''}${rowsHtml}</table>
        <div class="rewards">
          ${res.lines.map(([t, v], i) => `<div class="rw" style="--i:${i}"><span>${t}</span><b>+${fmtCr(v)}</b></div>`).join('')}
          <div class="rw total"><span>Total</span><b class="count" data-to="${res.credits}">CR 0</b></div>
        </div>
        ${isChamp ? `<div class="champ-mini"><h3>${champInfo.final ? 'Final Standings' : 'Championship Standings'}</h3>
          <table class="tbl">${champInfo.standings.map(([n, p], i) => `<tr class="${n === 'You' ? 'me' : ''}"><td>${i + 1}</td><td>${n}</td><td>+${champInfo.gained[n] || 0}</td><td>${p} pts</td></tr>`).join('')}</table>
          ${champInfo.final ? `<div class="rw total champ"><span>Championship prize</span><b>+${fmtCr(champInfo.prize)}</b></div>` : ''}</div>` : ''}
        <div class="btn-row">
          ${!isChamp ? '<button class="btn ghost" data-retry>Retry</button>' : ''}
          <button class="btn primary" data-cont>Continue</button>
        </div>
      </div>`, 'dim');
    // count-up animation
    const cnt = $('.count', el);
    const to = +cnt.dataset.to;
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / 1400);
      cnt.textContent = fmtCr(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1 && cnt.isConnected) requestAnimationFrame(tick);
    };
    setTimeout(tick, 500);
    g.audio.reward();
    const retry = $('[data-retry]', el);
    if (retry) retry.addEventListener('click', () => { this.sfx('click'); g.restartEvent(); });
    $('[data-cont]', el).addEventListener('click', () => { this.sfx('click'); g.afterResults(); });
    this._keyHandler = (code) => { if (code === 'Enter' || code === 'GP_A') $('[data-cont]', el).click(); };
  }
}

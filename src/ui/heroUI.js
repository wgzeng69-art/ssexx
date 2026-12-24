// Hero mode's screen bits: the HERO button and its menu, health and energy,
// the power buttons and UP / DOWN while flying.
import { POWERS, power, PASSIVES, SIDES, MAX_RANK, MAX_PASSIVE, xpFor } from '../hero/powers.js';

const el = (tag, cls, parent, text) => { const d = document.createElement(tag); if (cls) d.className = cls; if (text !== undefined) d.textContent = text; parent?.appendChild(d); return d; };

export class HeroUI {
  constructor(root, hero) {
    this.hero = hero; this.open = false;
    this.wrap = el('div', 'hero-ui', root);
    this.btn = el('button', 'hero-btn', this.wrap, 'HERO');
    this.bars = el('div', 'hero-bars', this.wrap);
    this.lv = el('div', 'hero-lv', this.bars);
    const bar = (cls) => el('i', '', el('div', 'hero-bar ' + cls, this.bars));
    this.hp = bar('hp'); this.en = bar('en'); this.xp = bar('xp');
    this.slots = el('div', 'hero-slots', this.wrap);
    this.lift = el('div', 'hero-lift', this.wrap);
    this.menu = el('div', 'hero-menu', this.wrap); this.menu.style.display = 'none';
    this.hurtEl = el('div', 'hero-hurt', this.wrap);
    this.slotBtns = [0, 1, 2, 3].map((i) => this._press(el('button', '', this.slots), () => hero.use(i)));
    for (const [label, key] of [['UP', 'flyUp'], ['DOWN', 'flyDown']]) {
      const b = el('button', '', this.lift, label), set = (v) => (e) => { e.preventDefault(); e.stopPropagation(); const f = hero.game.onFoot; if (f) f[key] = v; };
      b.addEventListener('pointerdown', set(true)); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, set(false));
    }
    this._press(this.btn, () => this.toggle());
    this.menu.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.menu.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    this.menu.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b?.act) { b.act(); if (this.open) this.render(); } });
    window.addEventListener('keydown', (e) => {
      if (e.repeat || hero.game.state !== 'race') return;
      if (e.code === 'KeyG') this.toggle();
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
      if (i >= 0 && !hero.game.schools?.crowd?.chat) hero.use(i);
    });
  }
  _press(b, fn) { b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); }); return b; }

  toggle(on = !this.open) {
    this.open = on;
    this.menu.style.display = on ? '' : 'none';
    if (on) this.render();
  }
  flash() { this.hurtEl.classList.remove('on'); void this.hurtEl.offsetWidth; this.hurtEl.classList.add('on'); }

  render() {
    const h = this.hero, s = h.s, m = this.menu;
    const scroll = m.scrollTop;
    m.textContent = '';
    const button = (to, text, act, cls = '', off = false) => { const b = el('button', cls, to, text); b.act = act; b.disabled = off; return b; };
    const head = el('div', 'hero-row hero-head', m);
    el('b', '', head, s.side ? `${SIDES[s.side].name} · Level ${s.level} · ${s.points} skill point${s.points === 1 ? '' : 's'}` : 'Choose your side');
    button(head, 'Close', () => this.toggle(false));
    const sides = el('div', 'hero-row', m);
    for (const k of ['hero', 'villain']) button(sides, k === 'hero' ? 'Be a Hero' : 'Be a Villain', () => h.choose(k), s.side === k ? 'sel' : '');
    if (s.side) button(sides, 'Turn off', () => h.choose(null));
    if (!s.side) { el('p', '', m, 'Fight rivals from the other side, level up and unlock powers. School campuses are safe zones.'); return; }
    el('h4', '', m, 'Costume');
    const c = el('div', 'hero-row', m);
    SIDES[s.side].suits.forEach(([top], i) => { const b = button(c, ' ', () => { s.suit = i; h.costume(); h.save(); }, 'hero-swatch' + (s.suit === i ? ' sel' : '')); b.style.background = top; });
    button(c, s.mask ? 'Mask on' : 'Mask off', () => { s.mask = !s.mask; h.costume(); h.save(); }, s.mask ? 'sel' : '');
    button(c, s.cape ? 'Cape on' : 'Cape off', () => { s.cape = !s.cape; h.costume(); h.save(); }, s.cape ? 'sel' : '');
    el('h4', '', m, `Powers (${h.slotCount()} slots)`);
    for (const p of POWERS) {
      const rank = s.ranks[p.id] || 0, row = el('div', 'hero-power', m), text = el('div', '', row);
      el('b', '', text, `${p.name}${rank ? ` · ${rank}/${MAX_RANK}` : ''}`); el('span', '', text, p.info);
      button(row, rank ? 'Upgrade' : 'Unlock', () => h.unlock(p.id), '', s.points < 1 || rank >= MAX_RANK);
      const eq = el('div', 'hero-eq', row);
      for (let i = 0; i < h.slotCount(); i++) button(eq, String(i + 1), () => h.equip(p.id, i), s.slots[i] === p.id ? 'sel' : '', !rank);
    }
    el('h4', '', m, 'Passives');
    for (const p of PASSIVES) {
      const row = el('div', 'hero-power', m), text = el('div', '', row);
      el('b', '', text, `${p.name} · ${s.passives[p.id]}`); el('span', '', text, p.info);
      button(row, '+1', () => h.train(p.id), '', s.points < 1 || s.passives[p.id] >= MAX_PASSIVE);
    }
    m.scrollTop = scroll;
  }

  update() {
    const h = this.hero, s = h.s, g = h.game, f = g.onFoot;
    const playing = g.state === 'race' && g.session && !g.session.attract;
    this.wrap.style.display = playing ? '' : 'none';
    this.btn.textContent = h.active && s.points ? `HERO +${s.points}` : 'HERO';
    this.bars.style.display = h.active ? '' : 'none';
    const combat = h.active && f.active;
    this.slots.style.display = combat ? '' : 'none';
    this.lift.style.display = combat && f.flying ? '' : 'none';
    if (!f.flying) f.flyUp = f.flyDown = false;
    if (!h.active) return;
    this.lv.textContent = `Lv ${s.level} ${SIDES[s.side].name}`;
    this.hp.style.width = `${100 * Math.max(0, h.hp) / h.maxHp()}%`;
    this.en.style.width = `${100 * h.en / h.maxEn()}%`;
    this.xp.style.width = `${100 * s.xp / xpFor(s.level)}%`;
    this.slotBtns.forEach((b, i) => {
      const id = s.slots[i], p = id && power(id), show = i < h.slotCount();
      b.style.display = show ? '' : 'none';
      if (!show) return;
      const wait = p && h.cool[id] > 0 ? Math.ceil(h.cool[id]) : 0, text = !p ? '+' : wait > 0 ? String(wait) : p.btn;
      if (b.textContent !== text) b.textContent = text;
      b.classList.toggle('on', !!(id && (h.on[id] || (id === 'bubble' && h.ward > 0))));
    });
  }
}

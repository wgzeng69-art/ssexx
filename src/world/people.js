// Students (and a couple of teachers) standing about each campus in small
// groups, chatting. Walk up and INTERACT to join in: they turn to you and you
// pick what to say.
import * as THREE from 'three';
import { Character } from '../onfoot/character.js';
import { TOPICS } from './chats.js';
import { ChatPanel } from '../ui/chat.js';

const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const GROUPS = 6, SEE = 60, BUBBLE = 13, JOIN = 2.6, LEAVE = 4.2;
const NAMES = { m: ['Jolo', 'Marco', 'Enzo', 'Gab', 'Paolo', 'Rafa', 'Migs', 'Andre', 'Kiko'], f: ['Mika', 'Bea', 'Trisha', 'Janna', 'Nikki', 'Kyla', 'Sam', 'Pia', 'Ella'] };
const turn = (from, to, k) => { let a = to - from; while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return from + a * Math.min(1, k); };

export class CampusPeople {
  constructor(schools) {
    this.schools = schools; this.game = schools.game;
    this.pool = { m: [], f: [] }; this.groups = []; this.chat = null; this.t = 0;
    this.panel = new ChatPanel(this.game.uiRoot, (i) => this._reply(i), () => this.leave());
  }

  _person(g, i) {
    let c = this.pool[g][i];
    if (!c) {
      c = this.pool[g][i] = new Character({ real: true, female: g === 'f', jacket: '#f4f4ef', pants: '#1d2433', shoes: '#15161a' });
      c.root.visible = false; this.game.scene.add(c.root);
    }
    return c;
  }

  // groups on open ground, spread about, the first one near the main gate
  place(s, b) {
    this.hide();
    const P = b.P, R = rng(s.id + 7), used = { m: 0, f: 0 };
    const clear = (x, z) => !this.schools._solidAt(x, z, P.yb);
    const G0 = P.G(P.doorA || 0, 12);
    const spots = P.spots.map((q) => ({ q, k: Math.hypot(q[0] - G0[0], q[1] - G0[1]) + R() * 4 })).sort((a, c) => a.k - c.k).map((o) => o.q);
    const order = [spots[0], ...spots.slice(1).map((q) => [R(), q]).sort((a, c) => a[0] - c[0]).map((x) => x[1])];
    const topics = TOPICS.map((t) => [R(), t]).sort((a, c) => a[0] - c[0]).map((x) => x[1]).filter((t) => !t.teacher);
    const teacher = TOPICS.filter((t) => t.teacher);
    this.groups = [];
    // roomy spots first; a small campus then takes tighter ones
    for (const [q, room, gap] of [[2.4, 11], [1.5, 7], [1.1, 4.5]].flatMap(([room, gap]) => order.map((q) => [q, room, gap]))) {
      if (!q || this.groups.length >= (room < 2 ? 4 : GROUPS)) continue;
      const [x, z] = P.toW(q[0], q[1]);
      // room around the group, so you can walk up and the camera isn't in a wall or a tree
      const roomy = [0, 1, 2, 3, 4, 5, 6, 7].every((d) => clear(x + Math.sin(d * Math.PI / 4) * room, z + Math.cos(d * Math.PI / 4) * room));
      if (this.groups.some((o) => Math.hypot(o.x - x, o.z - z) < gap) || !clear(x, z) || !roomy) continue;
      const k = this.groups.length, teach = k === 4 && teacher.length;
      const topic = teach ? teacher[Math.floor(R() * teacher.length)] : topics[k % topics.length];
      const n = topic.size || 3, a0 = R() * 6.28, members = [];
      for (let i = 0; i < n; i++) {
        const a = a0 + i / n * Math.PI * 2 * (n === 2 ? 1 : 0.85);
        const px = x + Math.sin(a) * 0.78, pz = z + Math.cos(a) * 0.78;
        if (!clear(px, pz)) continue;
        const g = (k + i + (R() < 0.3 ? 1 : 0)) % 2 ? 'f' : 'm';
        const c = this._person(g, used[g]++);
        const isT = teach && i === 0;
        c.outfit(isT ? '#7a2f3a' : '#f4f4ef', isT ? '#2a2a2e' : P.pal[1]);
        c.root.scale.setScalar(isT ? 1 : 0.9 + R() * 0.08);
        const h = Math.atan2(x - px, z - pz);
        let name = isT ? (g === 'f' ? 'Ms. Reyes' : 'Sir Santos') : NAMES[g][Math.floor(R() * NAMES[g].length)];
        while (members.some((m) => m.name === name)) name = NAMES[g][(NAMES[g].indexOf(name) + 1) % NAMES[g].length];
        members.push({ c, x: px, z: pz, h, home: h, name, phase: R() * 9 });
      }
      if (members.length < 2) continue;
      for (const m of members) { m.y = this.schools.floorAt(m.x, m.z, P.yb + 0.3); if (!(m.y > -1e8)) m.y = P.yb; }
      this.groups.push({ x, z, y: members[0].y, members, topic, line: 0, next: 1 + R() * 2, bubble: null });
    }
  }

  hide() {
    this.leave();
    for (const g of this.groups) { this._unbubble(g); for (const m of g.members) m.c.root.visible = false; }
    this.groups = [];
  }

  // ---- speech bubble over whoever is talking
  _unbubble(g) {
    if (!g.bubble) return;
    this.game.scene.remove(g.bubble); g.bubble.material.map.dispose(); g.bubble.material.dispose(); g.bubble = null;
  }
  _say(g, who, text) {
    this._unbubble(g);
    const cv = document.createElement('canvas'), c = cv.getContext('2d');
    const font = '600 30px system-ui, sans-serif'; c.font = font;
    const words = text.split(' '), lines = [''];
    for (const w of words) { const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w; if (c.measureText(t).width > 440 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = t; }
    const W = Math.ceil(Math.max(...lines.map((l) => c.measureText(l).width))) + 36, H = lines.length * 36 + 26;
    cv.width = W; cv.height = H;
    c.fillStyle = 'rgba(255,255,255,0.94)'; c.beginPath(); c.roundRect(0, 0, W, H - 10, 18); c.fill();
    c.beginPath(); c.moveTo(W / 2 - 10, H - 11); c.lineTo(W / 2, H); c.lineTo(W / 2 + 10, H - 11); c.fill();
    c.fillStyle = '#15181d'; c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle';
    lines.forEach((l, i) => c.fillText(l, W / 2, 24 + i * 36));
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    const m = g.members[who % g.members.length];
    sp.scale.set(W / 250, H / 250, 1); sp.center.set(0.5, 0);
    sp.position.set(m.x, m.y + 1.85, m.z); sp.renderOrder = 5;
    this.game.scene.add(sp); g.bubble = sp; g.speaker = who % g.members.length;
  }

  // ---- what INTERACT does near a group
  target(f) {
    if (this.chat) return { kind: 'school', pri: 'high', label: 'Leave the conversation', btn: 'BYE', act: () => this.leave() };
    let best = null, bd = JOIN;
    for (const g of this.groups) { const d = Math.hypot(g.x - f.x, g.z - f.z); if (d < bd && Math.abs(f.y - g.y) < 1.5) { bd = d; best = g; } }
    if (!best) return null;
    return { kind: 'school', pri: 'high', label: 'Join the conversation', btn: 'JOIN CHAT', act: () => this.join(best) };
  }

  join(g) {
    this.leave();
    const f = this.game.onFoot;
    f.heading = Math.atan2(g.x - f.x, g.z - f.z);
    this.chat = { g, step: -1, log: [], queue: [], wait: 0 };
    this._unbubble(g);
    for (const [who, text] of g.topic.open) this._line(who, text);
    this._ask(0);
  }

  _line(who, text) {
    const c = this.chat;
    if (who === 'you') c.log.push({ name: 'You', text, you: true });
    else c.log.push({ name: c.g.members[who % c.g.members.length].name, text, who: who % c.g.members.length });
    if (c.log.length > 4) c.log.shift();
  }

  _ask(step) {
    const c = this.chat, t = c.g.topic.turns[step];
    c.step = step;
    if (t) { for (const [who, text] of t.say || []) this._line(who, text); this.panel.show(c.log, t.you.map((o) => o[0])); }
    else this.panel.show(c.log, []);
    const last = [...c.log].reverse().find((l) => !l.you);
    if (last) this._say(c.g, last.who, last.text);
  }

  _reply(i) {
    const c = this.chat, o = c && c.g.topic.turns[c.step]?.you[i];
    if (!o) return;
    this._line('you', o[0]);
    for (const [who, text] of o.slice(1)) this._line(who, text);
    this.game.audio.tone?.(660, 0.05, 0.03, 'sine');
    this._ask(c.step + 1);
  }

  leave() {
    if (!this.chat) return;
    const g = this.chat.g;
    this.chat = null;
    this.panel.hide();
    this._say(g, 0, 'Sige, see you!');
    g.next = 3; g.line = 0;
  }

  update(dt, b, you) {
    this.t += dt;
    const f = this.game.onFoot;
    if (this.chat && (!f.active || this.game.state !== 'race' || Math.hypot(this.chat.g.x - f.x, this.chat.g.z - f.z) > LEAVE)) this.leave();
    for (const g of this.groups) {
      const d = Math.hypot(g.x - you.x, g.z - you.z), seen = d < SEE, joined = this.chat?.g === g;
      for (const m of g.members) m.c.root.visible = seen;
      if (!seen) { this._unbubble(g); continue; }
      // chatter overhead while you are within earshot
      if (!joined) {
        if (d > BUBBLE) this._unbubble(g);
        else if ((g.next -= dt) <= 0) {
          const lines = g.topic.open.concat(g.topic.idle || []), [who, text] = lines[g.line++ % lines.length];
          this._say(g, who, text); g.next = 3.2;
        }
      }
      g.members.forEach((m, i) => {
        const near = joined && f.active;
        m.h = turn(m.h, near ? Math.atan2(f.x - m.x, f.z - m.z) : m.home, dt * 4);
        const r = m.c.root;
        r.position.set(m.x, m.y, m.z); r.rotation.y = m.h;
        m.c.mesh && (m.c.mesh.castShadow = d < 25);
        m.c.animate(dt, 0, false, this.t + m.phase);
        if (g.bubble && g.speaker === i) { // talking with their hands
          const w = Math.sin(this.t * 4.5 + m.phase);
          m.c.armR.up.rotation.set(-0.3 - w * 0.1, 0, -0.18); m.c.armR.lo.rotation.set(-1.25 - w * 0.35, 0, 0);
          m.c.head.rotation.x = 0.05 + Math.sin(this.t * 7 + m.phase) * 0.06;
        }
      });
    }
  }
}

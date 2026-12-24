// Artist-made effects (Effekseer's CC0 samples), drawn by the Effekseer web
// runtime into the same frame as the world. Files live in public/efk/. If any
// of it fails to start, play() does nothing and the game's own effects remain.
import * as THREE from 'three';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';

// name -> size in the world, playback speed, seconds after which it is cut off
export const EFK = {
  power: { scale: 0.55, life: 2.5 }, light: { scale: 0.3, life: 2 }, thunder: { scale: 0.35, life: 2 }, dark: { scale: 0.4, life: 3 }, fire: { scale: 0.3, life: 1.6, speed: 1.4 },
  meteo: { scale: 0.35, life: 1.8, speed: 1.6 }, boom: { scale: 0.22, life: 1.5 }, blow3: { scale: 0.22, life: 1, speed: 1.3 }, blow6: { scale: 0.22, life: 1, speed: 1.3 }, gun: { scale: 0.22, life: 1 },
};

const script = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(src)); document.head.appendChild(s); });

class EfkPass extends Pass {
  constructor(owner) { super(); this.owner = owner; this.needsSwap = false; this.empty = new THREE.Scene(); }
  render(renderer, writeBuffer, readBuffer) {
    const o = this.owner, cam = o.camera;
    if (!o.live.length) return;
    const clear = renderer.autoClear; renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    o.ctx.setProjectionMatrix(cam.projectionMatrix.elements);
    o.ctx.setCameraMatrix(cam.matrixWorldInverse.elements);
    o.ctx.draw();
    renderer.resetState();
    // an empty render makes three resolve the anti-aliased buffer we drew into
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.render(this.empty, cam);
    renderer.autoClear = clear;
  }
}

export class Efk {
  constructor(game) { this.game = game; this.camera = game.renderer.camera; this.live = []; this.effects = {}; this.pending = 0; this.ctx = null; this.started = null; }

  start(base = 'efk/') {
    return (this.started ||= (async () => {
      const R = this.game.renderer;
      if (!window.effekseer) await script(base + 'effekseer.min.js');
      await new Promise((ok, no) => window.effekseer.initRuntime(base + 'effekseer.wasm', ok, no));
      const ctx = window.effekseer.createContext();
      ctx.init(R.r.getContext(), { instanceMaxCount: 1600, squareMaxCount: 4000 });
      ctx.setRestorationOfStatesFlag(false);
      R.r.resetState();
      this.files = await fetch(base + 'files.json').then((r) => r.json());
      this.ctx = ctx;
      R.composer.insertPass(new EfkPass(this), 1); // after the scene, before the bloom
      for (const name in EFK) this.load(name, base);
    })().catch((e) => console.warn('effekseer unavailable', e)));
  }
  load(name, base = 'efk/') {
    return new Promise((done) => {
      // textures are asked for by id: point each at the file it was saved as
      this.pending++;
      const settle = (ok) => { this.pending--; this.game.renderer.r.resetState(); done(ok); };
      const files = this.files[name] || {}, redirect = (path) => { const id = path.slice(path.lastIndexOf('/') + 1); return files[id] ? `${base}${name}/${files[id]}` : path; };
      const fx = this.ctx.loadEffect(`${base}${name}/effect.bin`, EFK[name]?.scale || 1, () => { this.effects[name] = fx; settle(true); }, (why, path) => { console.warn('effect', name, why, path); settle(false); }, redirect);
    });
  }
  // at: a point, or a function returning one for an effect that follows something
  play(name, at, { heading = 0, scale = 1 } = {}) {
    const effect = this.effects[name], def = EFK[name];
    if (!effect || !def || this.live.length > 24) return null;
    const p = typeof at === 'function' ? at() : at, h = this.ctx.play(effect, p.x, p.y, p.z);
    if (heading) h.setRotation(0, heading, 0);
    if (scale !== 1) h.setScale(scale, scale, scale);
    if (def.speed) h.setSpeed(def.speed);
    const it = { h, t: def.life || 4, follow: typeof at === 'function' ? at : null };
    this.live.push(it);
    return it;
  }
  update(dt) {
    if (!this.ctx) return;
    if (this.pending > 0) this.game.renderer.r.resetState(); // loading touches GL behind three's back
    for (let i = this.live.length - 1; i >= 0; i--) {
      const it = this.live[i];
      if (it.follow) { const p = it.follow(); if (p) it.h.setLocation(p.x, p.y, p.z); else it.t = 0; }
      if ((it.t -= dt) <= 0 || !it.h.exists) { it.h.stop(); this.live.splice(i, 1); }
    }
    this.ctx.update(dt * 60);
  }
  clear() { if (this.ctx) { this.ctx.stopAll(); this.live = []; } }
}

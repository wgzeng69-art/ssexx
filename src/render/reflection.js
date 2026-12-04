import * as THREE from 'three';

// Live reflections for the player's car: a small cube map captured around the
// car, one face per frame, so the paint and glass reflect the actual road,
// buildings and trees instead of only the sky. Off on low/medium quality.
const SIZE = 128;

export class CarReflections {
  constructor(renderer, scene) {
    this.r = renderer;
    this.scene = scene;
    // 8-bit sRGB: clamps the odd sun glint that would overflow a half-float target to
    // Inf and then smear NaN through the blur, bloom and the whole frame
    this.rt = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cube = new THREE.CubeCamera(0.4, 300, this.rt);
    this.hide = []; // objects left out of the capture (grass)
    this._tick = 0;
    this.enabled = false;
    this.face = 0;
    this.ready = false;
    this._model = null;
    this._paint = null;
  }

  setEnabled(on) {
    if (this.enabled === on) return;
    this.enabled = on;
    this.ready = false;
    this.face = 0;
    if (this._model) this._apply(this._model, on);
  }

  // materials that should mirror the surroundings
  _mats(model) {
    const out = [model.mats.paint];
    if (model.glassMesh) out.push(model.glassMesh.material);
    model.root.traverse((o) => {
      const m = o.material;
      if (!m || Array.isArray(m) || out.includes(m)) return;
      if (m.metalness > 0.7) out.push(m); // chrome trim, rims
    });
    return out;
  }

  _apply(model, on) {
    for (const m of this._mats(model)) {
      const want = on && this.ready ? this.rt.texture : null;
      if (m.envMap !== want) { m.envMap = want; m.needsUpdate = true; }
    }
  }

  // model: the player's car model (or null on foot); pos: probe position
  update(model, pos) {
    if (model !== this._model || (model && model.mats.paint !== this._paint)) {
      if (this._model && this._model !== model) this._apply(this._model, false);
      this._model = model;
      this._paint = model ? model.mats.paint : null;
      if (model) this._apply(model, this.enabled);
    }
    if (!this.enabled || !model) return;
    // one face every other frame once the first full capture exists
    if (this.ready && (this._tick++ & 1)) return;
    const r = this.r;
    const cube = this.cube;
    cube.position.copy(pos);
    cube.updateMatrixWorld();
    if (cube.coordinateSystem !== r.coordinateSystem) {
      cube.coordinateSystem = r.coordinateSystem;
      cube.updateCoordinateSystem();
    }
    // don't re-render the sun's shadow map for the probe, and keep the car out of its own reflection
    const sm = r.shadowMap, auto = sm.autoUpdate, need = sm.needsUpdate;
    sm.autoUpdate = false; sm.needsUpdate = false;
    const vis = model.root.visible;
    model.root.visible = false;
    const hidden = this.hide.map((o) => o.visible);
    for (const o of this.hide) o.visible = false;
    const prevRT = r.getRenderTarget(), prevXR = r.xr.enabled;
    r.xr.enabled = false;
    const tex = this.rt.texture;
    const faces = this.ready ? 1 : 6;
    for (let n = 0; n < faces; n++) {
      const f = this.face;
      tex.generateMipmaps = false;
      if (f === 5) tex.generateMipmaps = true;
      r.setRenderTarget(this.rt, f);
      r.render(this.scene, cube.children[f]);
      this.face = (f + 1) % 6;
      if (f === 5) tex.needsPMREMUpdate = true;
    }
    r.setRenderTarget(prevRT);
    r.xr.enabled = prevXR;
    model.root.visible = vis;
    this.hide.forEach((o, i) => { o.visible = hidden[i]; });
    sm.autoUpdate = auto; sm.needsUpdate = need;
    if (!this.ready) { this.ready = true; this._apply(model, true); }
  }
}

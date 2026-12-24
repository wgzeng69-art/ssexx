import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import heroUrl from '../assets/blocky_hero.glb?url';

// On-foot character built from the CC0 "Blocky" hero model (Vuena, public domain).
// Keeps the same interface the game used from the procedural Character:
// root, phase, tumble, sit and animate(dt, speed, air, t).
const FADE = 0.2;
const BONES = ['Hips', 'Spine', 'Neck', 'Head', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class HeroCharacter {
  constructor() {
    this.root = new THREE.Group();
    this.model = new THREE.Group();
    this.root.add(this.model);
    this.phase = 0;
    this.tumble = 0;
    this.sit = 0;
    this.ready = false;
    this.actions = {};
    this.cur = null;
    this.bones = {};
    const loader = new GLTFLoader();
    const fail = (e) => console.warn('hero model failed to load', e);
    if (heroUrl.startsWith('data:')) {
      // the single-file build inlines the model as a data: URL; decode it here
      // because a fetch() of it is blocked on the artifact page (invisible hero)
      const bin = atob(heroUrl.slice(heroUrl.indexOf(',') + 1));
      const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      loader.parse(buf.buffer, '', (g) => this._setup(g), fail);
    } else loader.load(heroUrl, (g) => this._setup(g), undefined, fail);
  }

  _setup(gltf) {
    const scene = gltf.scene;
    scene.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
      if (o.isBone) {
        const n = o.name.replace('mixamorig:', '');
        if (BONES.includes(n)) this.bones[n] = o;
      }
    });
    this.model.add(scene);
    this.mixer = new THREE.AnimationMixer(scene);
    for (const c of gltf.animations) this.actions[c.name] = this.mixer.clipAction(c);
    this.cur = this.actions.idle;
    if (this.cur) this.cur.play();
    this.ready = true;
  }

  _play(name, timeScale) {
    const a = this.actions[name];
    if (!a) return;
    if (this.cur !== a) {
      a.reset().setEffectiveWeight(1).fadeIn(FADE).play();
      if (this.cur) this.cur.fadeOut(FADE);
      this.cur = a;
    }
    a.timeScale = timeScale;
  }

  // speed m/s, airborne, dt; t = seconds (unused, kept for the same signature)
  animate(dt, speed, air, t) {
    dt = Math.min(dt, 0.1);
    this.phase += dt * (speed > 0.2 ? 4 + speed * 1.45 : 0);
    if (!this.ready) return;

    if (air) this._play('fall', 1);
    else if (speed > 4.2) this._play('run', clamp(speed / 5.5, 0.7, 1.6));
    else if (speed > 0.6) this._play('walk', clamp(speed / 1.5, 0.5, 1.8));
    else this._play('idle', 1);
    this.mixer.update(dt);

    // seated in a car: thighs forward, knees bent, arms reaching forward
    const k = this.sit, b = this.bones;
    if (k > 0.001 && b.LeftUpLeg) {
      const mix = (o, v) => { if (o) o.rotation.x += (v - o.rotation.x) * k; };
      mix(b.LeftUpLeg, -1.45); mix(b.RightUpLeg, -1.45);
      mix(b.LeftLeg, 1.45); mix(b.RightLeg, 1.45);
      mix(b.LeftArm, -1.0); mix(b.RightArm, -1.0);
      mix(b.LeftForeArm, -0.7); mix(b.RightForeArm, -0.7);
    }
    // tumbling (knocked over): pitch the whole model back and lower it
    this.model.rotation.x = -this.tumble * 1.45;
    this.model.position.y = -0.7 * this.tumble - 0.45 * k;
  }
}

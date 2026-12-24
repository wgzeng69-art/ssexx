import * as THREE from 'three';
import { Vehicle } from './vehicles/vehicle.js';
import { CARS, effectiveSpec } from './vehicles/carData.js';
import { repairCar } from './vehicles/damage.js';

// Car test ground: a flat arena, the real car model + dynamics, a chase camera
// and on-screen controls. Everything else from the old game was removed.

// stand-in for the old track object: flat ground, no walls
const flat = {
  net: null,
  project(x, z, i, t) {
    t.y = 0; t.grade = 0; t.lat = 0; t.halfW = 1e6; t.tx = 0; t.tz = 1; t.rx = 1; t.rz = 0; t.index = 0;
  },
  nearestIndex() { return { index: -1 }; },
};

export class Sandbox {
  constructor(canvas, ui) {
    this.canvas = canvas; this.ui = ui;
    this.keys = new Set();
    this.touch = { left: 0, right: 0, gas: 0, brake: 0, hand: 0, nitro: 0 };
    this.carIx = 0;
    this.camYaw = 0;
  }

  async start() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color('#9ec9f0');
    s.fog = new THREE.Fog('#9ec9f0', 150, 520);
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 900);
    s.add(new THREE.HemisphereLight('#dff0ff', '#4a5a3c', 1.1));
    const sun = this.sun = new THREE.DirectionalLight('#fff2d6', 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 200 });
    s.add(sun, sun.target);
    this.buildGround();
    this.spawnCar(0);
    this.buildUI();
    this.bindKeys();
    addEventListener('resize', () => this.resize());
    this.resize();
    this.last = performance.now();
    r.setAnimationLoop(() => this.frame());
  }

  buildGround() {
    const s = this.scene;
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#58803f'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#4f7638'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(250, 250);
    tex.magFilter = THREE.NearestFilter;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    s.add(ground);
    // a tarmac pad with a painted oval, plus some cones to weave through
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshStandardMaterial({ color: '#3b3f46', roughness: 0.95 }));
    pad.rotation.x = -Math.PI / 2; pad.position.y = 0.02; pad.receiveShadow = true;
    s.add(pad);
    const line = new THREE.MeshBasicMaterial({ color: '#e8e8e8' });
    for (let i = -6; i <= 6; i++) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 6), line);
      dash.rotation.x = -Math.PI / 2; dash.position.set(0, 0.04, i * 14);
      s.add(dash);
    }
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1, 4), new THREE.MeshStandardMaterial({ color: '#ff6a1a', flatShading: true }));
    for (let i = 0; i < 12; i++) {
      const m = cone.clone(); m.position.set((i % 2 ? 4 : -4), 0.5, 30 + i * 12); m.castShadow = true; s.add(m);
    }
  }

  spawnCar(ix) {
    if (this.car) this.scene.remove(this.car.root);
    this.carIx = (ix + CARS.length) % CARS.length;
    const d = CARS[this.carIx];
    const car = this.car = new Vehicle({ shape: d.shape, spec: effectiveSpec(d), paint: d.paint, finish: d.finish, wheel: d.wheel, rim: d.rim, name: d.model, isPlayer: true, def: d });
    car.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    car.placeFree(flat, 0, 0, 0, 0);
    this.scene.add(car.root);
    this.camYaw = 0;
    if (this.nameEl) this.nameEl.textContent = `${d.make} ${d.model}`;
  }

  buildUI() {
    this.ui.innerHTML = `
      <style>
        #ui{position:fixed;inset:0;pointer-events:none;font:600 14px system-ui,sans-serif;color:#fff;user-select:none;-webkit-user-select:none}
        #ui .b{position:absolute;pointer-events:auto;touch-action:none;background:#0008;border:2px solid #fff6;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:15px}
        #ui .b.on{background:#3fb6ffcc}
        #spd{position:absolute;right:20px;top:14px;font-size:34px;text-shadow:0 2px 4px #000a}
        #spd small{font-size:14px;opacity:.8}
        #top{position:absolute;left:14px;top:12px;display:flex;gap:8px;align-items:center;pointer-events:auto}
        #top .b{position:static;padding:8px 12px}
      </style>
      <div id="spd">0 <small>km/h</small></div>
      <div id="top"><div class="b" data-a="prev">&#9664;</div><span id="nm" style="text-shadow:0 2px 4px #000a"></span><div class="b" data-a="next">&#9654;</div><div class="b" data-a="reset" style="margin-left:10px">Reset</div></div>
      <div class="b" data-t="left"  style="left:22px;bottom:26px;width:86px;height:86px">&#9664;</div>
      <div class="b" data-t="right" style="left:122px;bottom:26px;width:86px;height:86px">&#9654;</div>
      <div class="b" data-t="brake" style="right:122px;bottom:26px;width:86px;height:86px">Brake</div>
      <div class="b" data-t="gas"   style="right:22px;bottom:26px;width:86px;height:140px">Gas</div>
      <div class="b" data-t="hand"  style="right:122px;bottom:122px;width:86px;height:56px">Drift</div>
      <div class="b" data-t="nitro" style="right:22px;bottom:180px;width:86px;height:56px">Nitro</div>`;
    this.nameEl = this.ui.querySelector('#nm');
    this.spdEl = this.ui.querySelector('#spd');
    this.nameEl.textContent = `${CARS[this.carIx].make} ${CARS[this.carIx].model}`;
    for (const el of this.ui.querySelectorAll('[data-t]')) {
      const k = el.dataset.t;
      const set = (v) => { this.touch[k] = v; el.classList.toggle('on', !!v); };
      el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); set(1); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, () => set(0));
    }
    for (const el of this.ui.querySelectorAll('[data-a]')) {
      el.addEventListener('pointerdown', () => {
        const a = el.dataset.a;
        if (a === 'next') this.spawnCar(this.carIx + 1);
        else if (a === 'prev') this.spawnCar(this.carIx - 1);
        else this.resetCar();
      });
    }
  }

  resetCar() { repairCar(this.car); this.car.placeFree(flat, 0, 0, 0, 0); }

  bindKeys() {
    addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'KeyR') this.resetCar();
      if (e.code === 'KeyE') this.spawnCar(this.carIx + 1);
      if (e.code === 'KeyQ') this.spawnCar(this.carIx - 1);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    const k = this.keys, t = this.touch, car = this.car;
    const down = (...c) => c.some((x) => k.has(x));
    const want = (down('ArrowRight', 'KeyD') || t.right ? 1 : 0) - (down('ArrowLeft', 'KeyA') || t.left ? 1 : 0);
    const sk = this.steerKey || 0, rate = (want === 0 ? 7 : 4.5) * dt;
    this.steerKey = sk + Math.max(-rate, Math.min(rate, want - sk));
    car.input.steer = this.steerKey;
    car.input.throttle = down('ArrowUp', 'KeyW') || t.gas ? 1 : 0;
    car.input.brake = down('ArrowDown', 'KeyS') || t.brake ? 1 : 0;
    car.input.handbrake = down('Space') || !!t.hand;
    car.input.nitro = down('ShiftLeft', 'ShiftRight') || !!t.nitro;
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    for (let i = 0; i < n; i++) car.physicsStep(dt / n, flat);
    car.syncVisual(dt);
    // chase camera
    const back = 9 + Math.min(6, car.speed * 0.12);
    const dy = ((car.heading - this.camYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.camYaw += dy * Math.min(1, dt * 4);
    const cx = car.x - Math.sin(this.camYaw) * back, cz = car.z - Math.cos(this.camYaw) * back;
    this.camera.position.set(cx, car.y + 3.6, cz);
    this.camera.lookAt(car.x, car.y + 1.1, car.z);
    this.sun.position.set(car.x + 40, 70, car.z + 25); this.sun.target.position.set(car.x, 0, car.z);
    this.spdEl.firstChild.textContent = Math.round(car.speed * 3.6) + ' ';
    this.renderer.render(this.scene, this.camera);
  }
}

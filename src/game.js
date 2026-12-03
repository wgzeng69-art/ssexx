import * as THREE from 'three';
import { Renderer } from './render/renderer.js';
import { Environment } from './render/environment.js';
import { CameraRig } from './render/cameraRig.js';
import { World } from './world/world.js';
import { Effects } from './fx/particles.js';
import { AudioSystem } from './audio/audio.js';
import { Input } from './core/input.js';
import { SaveSystem } from './core/save.js';
import { Vehicle } from './vehicles/vehicle.js';
import { carById, effectiveSpec } from './vehicles/carData.js';
import { TrafficSystem } from './race/traffic.js';
import { RaceSession } from './race/session.js';
import { AIDriver, DRIVER_NAMES } from './race/ai.js';
import { MODES, CHAMPIONSHIP, CHAMP_POINTS, CHAMP_REWARD, DIFFICULTY, TIMES } from './race/modes.js';
import { UI } from './ui/ui.js';
import { HUD } from './ui/hud.js';
import { TouchControls } from './ui/touch.js';
import { GarageScene } from './ui/garageScene.js';

const CYL = { kestrel: 6, vanta: 4, bruiser: 8, ronin: 6, strada: 10, falcata: 12, aether: 8, spectre: 8 };
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _vel = { x: 0, z: 0 };

const _tp = { x: 0, y: 0, z: 0, heading: 0, index: 0 };
export class Game {
  constructor(canvas, uiRoot) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.save = new SaveSystem();
    this.audio = new AudioSystem();
    this.input = new Input();
    this.ui = new UI(uiRoot, this);
    this.state = 'loading';
    this.session = null;
    this.mats = {};
    this.fpsSamples = [];
    this.qualityStep = 0;
    this.onCarHit = (a, b, vn, x, y, z) => this._carHit(a, b, vn, x, y, z);
  }

  async init() {
    const tick = () => new Promise((r) => setTimeout(r, 0));
    this.ui.loading(0.02, 'Starting engine');
    await tick();
    this.renderer = new Renderer(this.canvas);
    this.scene = this.renderer.scene;
    this.env = new Environment(this.renderer.r, this.scene, this.mats);
    this.env.onLightning = () => setTimeout(() => this.audio.thunder(), 600 + Math.random() * 1500);
    const progress = async (p, t) => { this.ui.loading(0.05 + p * 0.85, t); await tick(); };
    await progress(0.05, 'Surveying the island');
    this.world = new World(this.scene, this.mats, (p, t) => this.ui.loading(0.05 + p * 0.85, t));
    await progress(0.92, 'Preparing traffic');
    this.traffic = new TrafficSystem(this.scene, this.world.track);
    this.effects = new Effects(this.scene);
    this.cam = new CameraRig(this.renderer.camera);
    this.hud = new HUD(this.uiRoot, this);
    this.hud.show(false);
    this.touch = new TouchControls(this.uiRoot, this.input, this);
    this.garage = new GarageScene(this.renderer.r);
    this._setupHeadlights();
    this._setupGarageInput();
    this.applySettings();
    await progress(0.98, 'Warming up shaders');
    // first compile so the menu appears smoothly
    this.startAttract();
    this.renderer.r.compile(this.scene, this.renderer.camera);
    this.ui.loading(1, 'Ready');
    await tick();
    this.toMenu();
    // audio needs a user gesture
    const unlock = () => { this.audio.init(); this.audio.setVolumes({ master: this.save.settings.master, engine: this.save.settings.engine, sfx: this.save.settings.sfx }); };
    window.addEventListener('pointerdown', unlock, { once: false });
    window.addEventListener('keydown', unlock, { once: false });
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------------ setup
  _setupHeadlights() {
    this.headlights = [];
    for (let i = 0; i < 2; i++) {
      const s = new THREE.SpotLight('#fff3e0', 0, 90, 0.42, 0.55, 1.2);
      s.castShadow = false;
      this.scene.add(s, s.target);
      this.headlights.push(s);
    }
    this.lightsMode = 'auto';
  }

  _setupGarageInput() {
    let down = false, lx = 0;
    this.canvas.addEventListener('pointerdown', (e) => { if (this.state === 'garage') { down = true; lx = e.clientX; this.garage.dragging = true; } });
    window.addEventListener('pointerup', () => { down = false; this.garage.dragging = false; });
    window.addEventListener('pointermove', (e) => {
      if (!down || this.state !== 'garage') return;
      this.garage.yaw += (e.clientX - lx) * 0.01;
      lx = e.clientX;
    });
    this.canvas.addEventListener('wheel', (e) => {
      if (this.state !== 'garage') return;
      this.garage.zoom = Math.max(0.7, Math.min(1.5, this.garage.zoom + e.deltaY * 0.001));
    }, { passive: true });
  }

  applySettings() {
    const s = this.save.settings;
    const q = s.quality === 'auto' ? (['high', 'medium', 'low'][this.qualityStep] || 'low') : s.quality;
    this.renderer.setQuality(q, this.env);
    this.world.drawDistance = this.renderer.drawDistance;
    this.renderer.camera.far = Math.max(3000, this.renderer.drawDistance * 2.6);
    this.renderer.camera.updateProjectionMatrix();
    this.cam.shakeScale = s.shake;
    this.audio.setVolumes({ master: s.master, engine: s.engine, sfx: s.sfx });
    const touchOn = s.touch === 'on' || (s.touch === 'auto' && TouchControls.isTouchDevice());
    this.touchEnabled = touchOn;
    if (this.session && this.session.player && !this.session.attract) {
      this.session.player.dyn.handling = s.handling;
      this.session.player.dyn.manual = s.transmission === 'manual';
    }
  }

  // ------------------------------------------------------------------ vehicles
  makeVehicle(def, cos, spec, handling, name, detail = 1) {
    const v = new Vehicle({ shape: def.shape, spec, paint: cos.paint, finish: cos.finish, wheel: cos.wheel, rim: cos.rim, handling, detail, name, def });
    v.cyl = CYL[def.id] || 6;
    this.scene.add(v.root);
    return v;
  }
  getPlayerVehicle(def, st, spec, handling) {
    const v = this.makeVehicle(def, st, spec, handling, 'You');
    v.dyn.manual = this.save.settings.transmission === 'manual';
    return v;
  }
  disposeVehicle(v) {
    if (!v) return;
    v.root.parent?.remove(v.root);
    v.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }

  // ------------------------------------------------------------------ flow
  _endSession() {
    if (!this.session) return;
    this.session.dispose();
    this.disposeVehicle(this.session.player);
    this.session = null;
    this.traffic.stop();
    this.effects.clear();
  }

  startAttract() {
    this._endSession();
    const startS = this.world.track.length * (0.08 + Math.random() * 0.5);
    this.session = new RaceSession(this, { mode: 'freeroam', startS });
    this.session.attract = true;
    const p = this.session.player;
    this.attractAI = new AIDriver(p, 0.9);
    p.dyn.handling = 'arcade';
    this.traffic.start(10, p.track.s);
    const hours = [7.2, 10, 13, 16.5, 18.9, 21.5];
    this.env.setTime(hours[Math.floor(Math.random() * hours.length)]);
    this.env.setWeather(Math.random() < 0.2 ? 'cloudy' : 'clear', true);
    this.env.timeSpeed = 0.01;
    this.env.dynamicWeather = false;
    this.attractT = 0;
    this.cam.snap = true;
  }

  toMenu() {
    this.state = 'menu';
    this.hud.show(false);
    this.touch.show(false);
    if (!this.session || !this.session.attract) this.startAttract();
    this.ui.mainMenu();
  }

  startEvent(cfg) {
    this.audio.init();
    this._endSession();
    this.attractAI = null;
    this.lastCfg = cfg;
    const mode = MODES[cfg.mode];
    this.session = new RaceSession(this, cfg);
    const p = this.session.player;
    p.dyn.handling = this.save.settings.handling;
    const tName = cfg.time || 'day';
    this.env.setTime(typeof tName === 'number' ? tName : TIMES[tName] ?? 13);
    this.env.setWeather(cfg.weather || 'clear', true);
    this.env.timeSpeed = cfg.mode === 'freeroam' ? 1 / 30 : 0; // 1 game hour per 30 s in free roam
    this.env.dynamicWeather = cfg.mode === 'freeroam';
    const trafficN = cfg.mode === 'freeroam' ? 14 : cfg.mode === 'traffic' ? 22 : 0;
    if (trafficN) this.traffic.start(trafficN, p.track.s);
    this.cam.mode = this.save.settings.camera || 'chase';
    this.cam.snap = true;
    this.state = 'race';
    this.ui.clear();
    this.hud.show(true);
    this.hud._msgKeys.forEach((d) => d.remove());
    this.hud._msgKeys.clear();
    this.hud.lastZone = -1;
    this.touch.show(this.touchEnabled);
    this.resultsShown = false;
    this.autopilot = null;
    if (cfg.mode === 'freeroam') this.hud.hint('Explore freely · Esc for weather, time and camera options', 5);
    else this.hud.hint(`${mode.title} · R resets your car · C changes camera`, 4);
  }

  restartEvent() { if (this.lastCfg) this.startEvent({ ...this.lastCfg }); }

  quitToMenu() {
    this.save.save();
    this._endSession();
    this.toMenu();
  }

  pause() {
    if (this.state !== 'race') return;
    this.state = 'pause';
    this.ui.pause();
    this.touch.show(false);
  }
  resume() {
    this.state = 'race';
    this.ui.clear();
    this.touch.show(this.touchEnabled);
    this.last = performance.now();
  }

  startChampionshipRound(difficulty) {
    const d = this.save.data;
    if (!d.championship) {
      const diff = DIFFICULTY[difficulty] || DIFFICULTY.medium;
      const names = [...DRIVER_NAMES].sort(() => Math.random() - 0.5).slice(0, 7);
      const pool = ['kestrel', 'vanta', 'bruiser', 'ronin', 'strada', 'falcata', 'aether', 'spectre'].filter((c) => c !== d.selected);
      const roster = names.map((n, i) => ({ name: n, carId: pool[i % pool.length], skill: diff.skill + (Math.random() - 0.5) * diff.spread * 2 }));
      const points = { You: 0 };
      for (const r of roster) points[r.name] = 0;
      d.championship = { round: 0, difficulty, roster, points, results: [] };
      this.save.save();
    }
    const ch = d.championship;
    const r = CHAMPIONSHIP[ch.round];
    this.startEvent({ mode: r.mode, laps: r.laps, time: r.time, weather: r.weather, difficulty: ch.difficulty, opponents: 7, roster: ch.roster, champ: true });
  }

  _finishResults() {
    const s = this.session;
    const res = s.results();
    this.save.addCredits(res.credits);
    let champInfo = null;
    if (s.cfg.champ && this.save.data.championship) {
      const ch = this.save.data.championship;
      const gained = {};
      const order = [...s.cars].sort((a, b) => a.race.position - b.race.position);
      order.forEach((c, i) => { const pts = CHAMP_POINTS[i] || 0; ch.points[c.race.name] = (ch.points[c.race.name] || 0) + pts; gained[c.race.name] = pts; });
      ch.results[ch.round] = s.player.race.position;
      ch.round++;
      const standings = Object.entries(ch.points).sort((a, b) => b[1] - a[1]);
      const final = ch.round >= CHAMPIONSHIP.length;
      let prize = 0;
      if (final) {
        const place = standings.findIndex(([n]) => n === 'You');
        prize = Math.round(CHAMP_REWARD[place] * (DIFFICULTY[ch.difficulty]?.mult || 1));
        this.save.addCredits(prize);
        if (place === 0) this.save.data.champWins++;
        this.save.data.championship = null;
      }
      champInfo = { standings, gained, final, prize };
    }
    this.save.save();
    this.state = 'results';
    this.hud.show(false);
    this.touch.show(false);
    this.ui.results(res, champInfo);
  }

  afterResults() {
    const wasChamp = this.session?.cfg.champ;
    this._endSession();
    if (wasChamp) { this.toMenu(); this.ui.championship(); }
    else { this.toMenu(); this.ui.events(); }
  }

  openGarage(back) {
    this.state = 'garage';
    this.hud.show(false);
    this.touch.show(false);
    this.ui.garageCar = this.save.data.selected;
    this.ui.garage(back || (() => this.ui.mainMenu()));
  }
  closeGarage() {
    this.state = 'menu';
    this.garage.setCar(null);
    if (this.garageCar) { this.disposeVehicle(this.garageCar); this.garageCar = null; }
    this.renderer.renderPass.scene = this.scene;
    this.renderer.renderPass.camera = this.renderer.camera;
  }
  showGarageCar(id, force = false) {
    if (this.garageCarId === id && this.garageCar && !force) return;
    if (this.garageCar) { this.garage.setCar(null); this.disposeVehicle(this.garageCar); }
    const def = carById(id);
    const st = this.save.data.cars[id];
    const v = new Vehicle({ shape: def.shape, spec: effectiveSpec(def, st.upgrades), paint: st.paint, finish: st.finish, wheel: st.wheel, rim: st.rim, detail: 1, def });
    this.garageCar = v;
    this.garageCarId = id;
    this.garage.setCar(v);
  }
  refreshGarageCar(id) { this.showGarageCar(id, true); }

  // ------------------------------------------------------------------ events
  _carHit(a, b, vn, x, y, z) {
    if (vn < 1.5) return;
    const p = this.session?.player;
    _v.set(x, y, z);
    const av = a.worldVel({});
    this.effects.sparkBurst(_v, av, Math.min(25, Math.floor(vn * 2)), Math.min(1.5, vn / 8));
    if (p && (a === p || b === p) && !this.session.attract) {
      if (vn > 2) this.audio.impact(vn / 14);
      this.cam.bump(Math.min(1, vn / 12));
    }
  }

  _handleGlobalKeys() {
    const inp = this.input;
    const codes = [...inp.pressed];
    if (this.state === 'race') {
      const p = this.session.player;
      if (inp.hit('Escape', 'KeyP', 'GP_START')) { this.pause(); return; }
      if (inp.hit('KeyC', 'GP_BACK')) { const l = this.cam.next(); this.hud.hint(l, 1.2); this.save.settings.camera = this.cam.mode; }
      if (inp.hit('KeyR', 'GP_Y')) { this.session.resetPlayer(); this.cam.snap = true; this.hud.hint('Car reset', 1); }
      if (inp.hit('ShiftLeft', 'ShiftRight', 'GP_RB')) { if (this.save.settings.transmission !== 'manual') p.dyn.manual = false; p.dyn.shiftUp(); }
      if (inp.hit('ControlLeft', 'ControlRight', 'GP_LB')) { p.dyn.shiftDown(); }
      if (inp.hit('KeyL')) {
        this.lightsMode = this.lightsMode === 'auto' ? 'on' : this.lightsMode === 'on' ? 'off' : 'auto';
        this.hud.hint(`Headlights: ${this.lightsMode}`, 1.2);
      }
    } else if (this.state === 'pause') {
      if (inp.hit('Escape', 'GP_START') && this.ui.screen === 'pause') { this.resume(); return; }
      for (const c of codes) this.ui.handleKey(c);
    } else {
      for (const c of codes) this.ui.handleKey(c);
    }
  }

  // ------------------------------------------------------------------ loop
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 1 / 60;
    dt = Math.min(dt, 1 / 20);
    this._adaptQuality(dt);
    this.input.update(dt);
    this._handleGlobalKeys();

    if (this.state === 'garage') {
      this.garage.update(dt, window.innerWidth / window.innerHeight);
      if (this.garageCar) { this.garageCar.syncVisual(dt, 0); this.garageCar.root.position.set(0, 0, 0); this.garageCar.root.rotation.set(0, 0, 0); }
      this.renderer.renderPass.scene = this.garage.scene;
      this.renderer.renderPass.camera = this.garage.camera;
      this.renderer.final.uniforms.uBlur.value = 0;
      this.renderer.final.uniforms.uVignette.value = 0.5;
      this.renderer.render();
      this.audio.updateDriving({ player: null });
      this.input.endFrame();
      return;
    }
    this.renderer.renderPass.scene = this.scene;
    this.renderer.renderPass.camera = this.renderer.camera;

    const s = this.session;
    const running = s && (this.state === 'race' || this.state === 'menu' || this.state === 'results');
    if (running) this._updateSession(dt);
    if (s) this._updateWorldAndRender(dt, this.state === 'pause');
    this.input.endFrame();
  }

  _updateSession(dt) {
    const s = this.session;
    const p = s.player;
    let controls = this.input.state;
    if (s.attract || this.autopilot) {
      (this.attractAI || this.autopilot).update(dt, { track: this.world.track, cars: [...s.cars, ...this.traffic.cars], time: s.clock, racing: true, countdown: false });
      controls = { ...p.input };
      if (s.attract) { this.attractT += dt; }
    }
    s.update(dt, controls);
    if (s.cfg.mode === 'traffic' || s.cfg.mode === 'freeroam') {
      this.traffic.checkNearMiss(p, () => {
        if (s.cfg.mode === 'traffic') s.onNearMiss();
        else if (!s.attract) s.msg('NEAR MISS', 'near', 1);
        if (!s.attract) this.audio.whoosh(0.3);
      });
    }
    // gear-shift audio
    if (p.dyn.lastShift) { if (!s.attract) this.audio.shift(p.dyn.lastShift > 0); p.dyn.lastShift = 0; }
    // finished → autopilot & results
    if ((s.state === 'finished') && !s.attract && !this.resultsShown) {
      if (!this.autopilot) { this.autopilot = new AIDriver(p, 0.85); }
      if (s.clock - s.finishClock > 2.6) { this.resultsShown = true; this._finishResults(); }
    }
    if (this.state === 'race' && !s.attract) this.hud.update(dt, s);
  }

  _updateWorldAndRender(dt, paused) {
    const s = this.session;
    const p = s.player;
    const env = this.env;
    // camera
    if (s.attract || this.state === 'results') this._attractCamera(dt, p);
    else if (!paused) this.cam.update(dt, p);
    const camPos = this.renderer.camera.position;
    if (!paused) {
      env.update(dt, camPos, _v.set(p.x, p.y, p.z));
      this.world.update(dt, camPos);
      this._carEffects(dt);
      this.effects.update(dt, this.scene.fog, window.innerHeight * this.renderer.r.getPixelRatio());
    }
    // visuals
    const inTunnel = this.world.inTunnel(p.track.index);
    const dark = Math.max(env.darkness, inTunnel ? 0.7 : 0);
    const all = [...s.cars, ...this.traffic.cars];
    for (const c of all) {
      const night = dark > 0.45 || env.fogAmt > 0.6 || env.rain > 0.6;
      c.headlightsOn = c === p ? (this.lightsMode === 'on' || (this.lightsMode === 'auto' && night)) : night;
      c.syncVisual(paused ? 0 : dt, dark);
    }
    // interior cameras: don't let our own headlight lenses bloom into view
    if ((this.cam.mode === 'hood' || this.cam.mode === 'cockpit') && !s.attract && this.state === 'race') p.model.mats.headMat.emissiveIntensity = 0.3;
    this._updateHeadlights(p);
    this._updateTunnelLights(p, inTunnel);
    // post fx
    const fin = this.renderer.final.uniforms;
    const sp = p.dyn.speed;
    fin.uBlur.value = this.renderer.blurEnabled && this.save.settings.blur && !s.attract && this.state === 'race' ? Math.max(0, (sp - 28) / 60) * (this.cam.mode === 'cockpit' ? 0.6 : 1) : 0;
    fin.uVignette.value = this.state === 'race' ? 0.35 + Math.min(0.3, sp / 300) : 0.5;
    fin.uFlash.value = env.lightning * 0.08;
    this.renderer.r.toneMappingExposure = 1.0 + env.darkness * 0.25;
    this.renderer.render();

    // audio
    const other = this._nearestOpponent(p);
    this.audio.updateDriving({
      paused: paused || this.state === 'results',
      player: s.attract ? null : {
        rpm: p.dyn.rpm, throttle: p.dyn.throttle ?? 0, cyl: p.cyl, limiter: p.dyn.limiter, turbo: p.dyn.turbo, boost: p.dyn.boost,
        skid: this._playerSkid || 0, speed: sp, scrape: p.wallHit > 0 ? 1 : 0,
      },
      other: other && !s.attract ? { rpm: other.c.dyn.rpm, throttle: other.c.dyn.throttle ?? 0.5, cyl: other.c.cyl || 6, dist: other.d } : null,
      rain: env.rain,
    });
    for (const c of all) c.wallHit = 0;
  }

  _nearestOpponent(p) {
    let best = null, bd = 60;
    for (const c of this.session.cars) {
      if (c === p) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bd) { bd = d; best = c; }
    }
    return best ? { c: best, d: bd } : null;
  }

  _attractCamera(dt, car) {
    this.attractT = (this.attractT || 0) + dt;
    const t = this.attractT;
    const shot = Math.floor(t / 8) % 3;
    const cam = this.renderer.camera;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    let tx, ty, tz;
    if (shot === 0) { // low sweeping orbit
      const a = t * 0.25;
      tx = car.x + Math.sin(a) * 9; tz = car.z + Math.cos(a) * 9; ty = car.y + 1.4;
    } else if (shot === 1) { // front tracking, low
      tx = car.x + fx * 8 + fz * 2.5; tz = car.z + fz * 8 - fx * 2.5; ty = car.y + 0.9;
    } else { // high chase
      tx = car.x - fx * 11; tz = car.z - fz * 11; ty = car.y + 4.2;
    }
    if (this.cam.snap || !this._attractPos) { this._attractPos = new THREE.Vector3(tx, ty, tz); this.cam.snap = false; }
    const k = Math.min(1, dt * 3);
    this._attractPos.x += (tx - this._attractPos.x) * k;
    this._attractPos.y += (ty - this._attractPos.y) * k;
    this._attractPos.z += (tz - this._attractPos.z) * k;
    cam.position.copy(this._attractPos);
    cam.lookAt(car.x, car.y + 0.8, car.z);
    cam.fov += (50 - cam.fov) * Math.min(1, dt * 2);
    cam.updateProjectionMatrix();
  }

  // Warm ceiling lamps that travel with the player through tunnels (cheap: 3 point lights).
  _updateTunnelLights(p, inTunnel) {
    if (!this._tunnelLights) {
      this._tunnelLights = [0, 1, 2].map(() => { const l = new THREE.PointLight('#ffc983', 0, 46, 1.6); l.visible = false; this.scene.add(l); return l; });
    }
    const tr = this.world.track;
    const on = inTunnel && this.state === 'race' || (inTunnel && this.state === 'menu');
    this._tunnelLights.forEach((l, k) => {
      l.visible = on;
      if (!on) return;
      tr.pointAt(p.track.s + (k - 0.5) * 24, 0, _tp);
      l.position.set(_tp.x, _tp.y + 6.2, _tp.z);
      l.intensity = 260;
    });
    if (on) this.env.hemi.intensity = Math.max(this.env.hemi.intensity, 1.1);
  }

  _updateHeadlights(p) {
    const on = p.headlightsOn && !this.session.attract || (this.session.attract && p.headlightsOn);
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const rx = -fz, rz = fx;
    this.headlights.forEach((h, i) => {
      const side = i ? 1 : -1;
      h.intensity = on ? 70 : 0;
      h.visible = on;
      const off = p.dims.halfF * 0.66 * side;
      h.position.set(p.x + fx * p.dims.headZ + rx * off, p.y + p.dims.headY, p.z + fz * p.dims.headZ + rz * off);
      h.target.position.set(p.x + fx * (p.dims.headZ + 30) + rx * off * 2, p.y - 1.5, p.z + fz * (p.dims.headZ + 30) + rz * off * 2);
    });
  }

  _carEffects(dt) {
    const s = this.session;
    const env = this.env;
    const camPos = this.renderer.camera.position;
    const all = [...s.cars, ...this.traffic.cars];
    this._playerSkid = 0;
    const wet = env.wetness > 0.4;
    for (const c of all) {
      if (Math.abs(c.x - camPos.x) > 220 || Math.abs(c.z - camPos.z) > 220) continue;
      const d = c.dyn;
      const sp = d.speed;
      const latSlip = Math.max(0, Math.abs(d.slipR) - 0.13) * 3.2;
      const spin = c.dims && (d.drive === 'FWD' ? d.spinF : d.spinR);
      let rear = sp > 2.5 ? Math.min(1, latSlip + spin * 0.9 + d.lockR * 0.8) : spin > 0.3 && Math.abs(d.u) < 3 && (d.throttle || 0) > 0.5 ? 0.7 : 0;
      const frontSlip = Math.max(0, Math.abs(d.slipF) - 0.2) * 2;
      let front = sp > 2.5 ? Math.min(1, d.lockF * 0.8 + frontSlip * 0.5 + (d.drive === 'FWD' ? d.spinF * 0.8 : 0)) : 0;
      if (c === s.player) this._playerSkid = Math.max(rear, front * 0.8);
      c.worldVel(_vel);
      for (let w = 0; w < 4; w++) {
        const isRear = w >= 2;
        const inten = isRear ? rear : front;
        c.wheelContact(w, _w);
        this.effects.skids.mark((c._sk ||= [{}, {}, {}, {}])[w], _w, -Math.cos(c.heading), Math.sin(c.heading), c.shape.tw, inten * (wet ? 0.4 : 1));
        if (inten > 0.25) this.effects.tireSmoke(_w, _vel, inten * (wet ? 0.6 : 1), wet, env.darkness);
      }
      // wall impacts
      if (c.wallHit > 0.5) {
        const strong = c.wallHit > 3;
        if (strong || Math.random() < 0.4) this.effects.sparkBurst(c.wallPoint, _vel, strong ? Math.min(30, Math.floor(c.wallHit * 3)) : 2, strong ? 1 : 0.4);
        if (c === s.player && !s.attract && c.wallCooldown <= 0 && strong) {
          this.audio.impact(c.wallHit / 14);
          this.cam.bump(Math.min(1, c.wallHit / 12));
          c.wallCooldown = 0.25;
        }
      }
      // wet spray behind fast cars
      if (env.wetness > 0.3 && sp > 18 && Math.random() < env.wetness * 0.6) {
        c.wheelContact(2 + (Math.random() < 0.5 ? 0 : 1), _w);
        this.effects.tireSmoke(_w, _vel, 0.4, true, env.darkness);
      }
    }
  }

  _adaptQuality(dt) {
    if (this.save.settings.quality !== 'auto' || this.state === 'loading') return;
    this.fpsSamples.push(dt);
    if (this.fpsSamples.length < 180) return;
    const avg = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;
    this.fpsSamples.length = 0;
    const fps = 1 / avg;
    if (fps < 42 && this.qualityStep < 2) {
      this.qualityStep++;
      this.applySettings();
    } else if (fps < 42 && this.renderer.dprScale > 0.6) {
      this.renderer.dprScale -= 0.15;
      this.renderer.resize();
    }
  }
}

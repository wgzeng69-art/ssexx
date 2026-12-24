import * as THREE from 'three';
import { Renderer } from './render/renderer.js';
import { Environment } from './render/environment.js';
import { FrameGovernor } from './render/governor.js';
import { CameraRig } from './render/cameraRig.js';
import { World } from './world/world.js';
import { setMap, MAP, ensureMap, prefetchMap, regionAt, regionsNear, forgetMaps } from './world/trackData.js';
import { applyMapText } from './race/modes.js';
import { Effects } from './fx/particles.js';
import { AudioSystem } from './audio/audio.js';
import { Input } from './core/input.js';
import { SaveSystem } from './core/save.js';
import { Vehicle } from './vehicles/vehicle.js';
import { carById, effectiveSpec, CARS } from './vehicles/carData.js';
import { TrafficSystem } from './race/traffic.js';
import { NetTraffic } from './race/netTraffic.js';
import { RaceSession } from './race/session.js';
import { AIDriver, DRIVER_NAMES } from './race/ai.js';
import { MODES, CHAMPIONSHIP, CHAMP_POINTS, CHAMP_REWARD, DIFFICULTY, TIMES } from './race/modes.js';
import { UI } from './ui/ui.js';
import { HUD } from './ui/hud.js';
import { TouchControls } from './ui/touch.js';
import { BigMap } from './ui/bigMap.js';
import { GPS } from './race/gps.js';
import { GPSPilot } from './race/gpsPilot.js';
import { Vendors } from './world/vendors.js';
import { damageCar, repairCar } from './vehicles/damage.js';
import { FuelStations, TuneShops } from './world/fuel.js';
import { Wildlife } from './world/wildlife.js';
import { Schools } from './world/schools.js';
import { HeroSystem } from './hero/hero.js';
import { loadSchools } from './world/schoolsData.js';
import { loadAirport } from './world/airportData.js';
import { Airport } from './world/airport.js';
import { Physics } from './physics/jolt.js';
import { FlorenceInside } from './world/florenceInterior.js';
import { GarageScene } from './ui/garageScene.js';
import { Music } from './audio/music.js';
import { LineHint } from './fx/lineHint.js';
import { OnFoot } from './onfoot/onFoot.js';
import { Pedestrians, hooks as pedHooks } from './world/pedestrians.js';
import { Grass } from './fx/grass.js';
import { CarReflections } from './render/reflection.js';
import { WIND } from './world/props.js';
import { Collectibles, TOKEN_REWARD, TOKEN_BONUS } from './world/collectibles.js';

const CYL = { kestrel: 6, vanta: 4, bruiser: 8, ronin: 6, strada: 10, falcata: 12, aether: 8, spectre: 8 };
const _v = new THREE.Vector3(), _vr = new THREE.Vector3(), _w = new THREE.Vector3(), _vel = { x: 0, z: 0 };

const _tp = { x: 0, y: 0, z: 0, heading: 0, index: 0 };
// where a new game starts: the street outside Xavier School's Gate 1
const XAVIER = { x: -601.1, z: -3659.4, h: 1.01 };

export class Game {
  constructor(canvas, uiRoot) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.save = new SaveSystem();
    this.audio = new AudioSystem();
    this.input = new Input(() => this.save.settings);
    this.music = new Music(this.audio);
    this.rewindBuf = [];
    this._recT = 0;
    this.photo = null;
    this.ui = new UI(uiRoot, this);
    this.state = 'loading';
    this.session = null;
    this.mats = {};
    this.fpsSamples = [];
    // touch devices (iPad) start one detail level lower; the governor raises it if there's room
    this.qualityStep = TouchControls.isTouchDevice() ? 1 : 0;
    this.gov = new FrameGovernor(this);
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
    let mapId = this.save.settings.map;
    try { await ensureMap(mapId); } catch (e) { console.warn(e); mapId = this.save.settings.map = 'manila'; }
    applyMapText(setMap(mapId));
    await progress(0.05, MAP.loading);
    await Promise.all([loadSchools(), loadAirport()]);
    this.world = new World(this.scene, this.mats, (p, t) => this.ui.loading(0.05 + p * 0.85, t));
    await progress(0.92, 'Preparing traffic');
    this.traffic = this._makeTraffic();
    this.peds = this._makePeds();
    this.vendors = null; // no street vendors (NPCs removed)
    this._linkPeds();
    this.effects = new Effects(this.scene);
    this.lineHint = new LineHint(this.scene);
    this.grass = new Grass(this.scene, this.world);
    this.carReflect = new CarReflections(this.renderer.r, this.scene);
    this.carReflect.hide.push(this.grass.mesh);
    this.cam = new CameraRig(this.renderer.camera);
    this.onFoot = new OnFoot(this);
    this.tokens = new Collectibles(this.scene, this.world);
    this.hud = new HUD(this.uiRoot, this);
    this.fuel = new FuelStations(this);
    this.tune = new TuneShops(this);
    this.wildlife = new Wildlife(this);
    this.schools = new Schools(this);
    this.airport = new Airport(this);
    this.florence = new FlorenceInside(this);
    this.hero = new HeroSystem(this);
    this._startPhysics();
    this.bigMap = new BigMap(this.uiRoot, this);
    this.gps = new GPS(this);
    this.gpsPilot = new GPSPilot(this);
    this.gps.attach(this.scene);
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
    this.toWorld();
    // audio needs a user gesture
    // iOS only allows audio to start from touchend / click / keydown, so listen to all of them
    // and keep trying until the audio context is really running.
    const unlock = () => {
      this.audio.init();
      const st = this.save.settings;
      this.audio.setVolumes({ master: st.master, engine: st.engine, sfx: st.sfx });
      this.music.init();
      this.music.setVolume(st.music ?? 0.45);
      if (this.audio.ctx && this.audio.ctx.state === 'running') {
        for (const e of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.removeEventListener(e, unlock, true);
        this._audioUnlocked = true;
      }
    };
    for (const e of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(e, unlock, true);
    setTimeout(() => { if (!this._audioUnlocked) this.ui.toast('Tap the screen to turn on sound (and check your iPad is not on silent)'); }, 9000);
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  // Swap the whole world for another map, in place (no page reload).
  // `pose` (a region crossing) keeps the car where it is, moving.
  async switchMap(id, pose) {
    if (id === MAP.id || this._switching) return;
    this._switching = true;
    this.gpsPilot?.stop();
    const tick = () => new Promise((r) => setTimeout(r, 30));
    const prev = this.state;
    this.state = 'loading';
    this.hud.show(false);
    this.touch.show(false);
    this.ui.loading(0.02, 'Loading the map data');
    await tick();
    try { await ensureMap(id); } catch (e) {
      console.warn(e);
      this._switching = false;
      this.state = prev;
      this.ui.loading(1, 'Ready');
      this.hud.show(true); this.touch.show?.(true);
      this.ui.toast("Couldn't load that area. Check your connection and drive back over the line to try again.");
      this._rgBlock = performance.now() + 15000;
      return;
    }
    this.ui.loading(0.04, 'Clearing the old map');
    await tick();
    this._endSession();
    this.world.dispose();
    this.scene.remove(this.grass.mesh);
    this.grass.mesh.geometry.dispose(); this.grass.mesh.material.dispose();
    this.scene.remove(this.tokens.group);
    this.save.settings.map = id;
    this.save.save();
    applyMapText(setMap(id));
    this.ui.loading(0.05, MAP.loading);
    await tick();
    this.world = new World(this.scene, this.mats, (p, t) => this.ui.loading(0.05 + p * 0.85, t));
    this.ui.loading(0.92, 'Preparing traffic');
    await tick();
    this.traffic.dispose?.();
    if (!this.traffic.dispose) for (const c of this.traffic.pool) this.scene.remove(c.root);
    this.traffic = this._makeTraffic();
    this.peds?.dispose();
    this.peds = this._makePeds();
    this.vendors?.dispose();
    this.vendors = null; // no street vendors (NPCs removed)
    this.schools?.dispose();
    this.schools = new Schools(this);
    this.airport?.dispose();
    this.airport = new Airport(this);
    this.florence = new FlorenceInside(this);
    this._linkPeds();
    const hide = this.carReflect.hide;
    hide.splice(hide.indexOf(this.grass.mesh), 1);
    this.grass = new Grass(this.scene, this.world);
    hide.push(this.grass.mesh);
    this.tokens = new Collectibles(this.scene, this.world);
    this.hud.lastZone = -1;
    this.applySettings();
    this.ui.loading(0.98, 'Warming up shaders');
    await tick();
    this.startAttract();
    this.renderer.r.compile(this.scene, this.renderer.camera);
    this.ui.loading(1, 'Ready');
    await tick();
    this.toWorld(pose);
    if (pose && pose.speed && this.session) this.session.player.dyn.u = pose.speed;
    this._switching = false;
    if (pose) forgetMaps(regionsNear(pose.x, pose.z, 700));
    else forgetMaps([]);
    if (pose) this.ui.toast(`${MAP.name} · ${MAP.blurb}`);
  }

  // Free roam: drive past the edge of this region's core and the next
  // region loads with the car where it was, at the same speed. Neighbours
  // start downloading while you are still 700 m away.
  _regionCheck(dt) {
    if ((this._rgT = (this._rgT || 0) - dt) > 0) return;
    this._rgT = 0.4;
    const s = this.session;
    if (!MAP.core || this._switching || this.state !== 'race' || !s || s.attract || !s.player.free || this.onFoot.active) return;
    if (this._rgBlock && performance.now() < this._rgBlock) return;
    const p = s.player;
    for (const id of regionsNear(p.x, p.z, 700)) if (id !== MAP.id) prefetchMap(id);
    const [x0, z0, x1, z1] = MAP.core;
    if (Math.max(x0 - p.x, p.x - x1, z0 - p.z, p.z - z1) < 30) return;
    const id = regionAt(p.x, p.z);
    if (!id || id === MAP.id) return;
    const pose = this._pose();
    pose.speed = p.dyn.u;
    this.switchMap(id, pose);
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
    // drag with the mouse to look around while driving (double-click snaps back)
    let carDrag = null;
    const driving = () => this.state === 'race' && !this.onFoot.active && this.session && !this.session.attract;
    this.canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && driving()) carDrag = [e.clientX, e.clientY]; });
    window.addEventListener('pointermove', (e) => {
      if (!carDrag || !driving()) return;
      this.cam.addLook(e.clientX - carDrag[0], e.clientY - carDrag[1]);
      carDrag = [e.clientX, e.clientY];
    });
    window.addEventListener('pointerup', () => { carDrag = null; });
    this.canvas.addEventListener('dblclick', () => { if (driving()) this.cam.resetLook(); });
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

  _applyAids(p) {
    const s = this.save.settings;
    p.dyn.assists = { tc: s.tc || 'auto', abs: s.abs || 'auto', stability: s.stability || 'auto' };
  }

  applySettings() {
    const s = this.save.settings;
    this.gov.enabled = s.fps60 !== false;
    const q = s.quality === 'auto' ? (['high', 'medium', 'low'][this.qualityStep] || 'low') : s.quality;
    this.renderer.setQuality(q, this.env);
    this.world.drawDistance = this.renderer.drawDistance;
    // seamless map: how far around you the streets are built
    if (this.world.roadStream) this.world.roadStream.range = { low: 1000, medium: 1300, high: 1600, ultra: 2000 }[this.renderer.quality] ?? 1300;
    if (this.world.cityStream) this.world.cityStream.range = { low: 800, medium: 1000, high: 1250, ultra: 1600 }[this.renderer.quality] ?? 1000;
    if (this.grass) this.grass.setDensity(this.renderer.grassDensity);
    if (this.carReflect) this.carReflect.setEnabled(this.renderer.reflections);
    this.renderer.camera.far = Math.max(3000, this.renderer.drawDistance * 2.6);
    this.renderer.camera.updateProjectionMatrix();
    this.cam.shakeScale = s.shake;
    this.audio.setVolumes({ master: s.master, engine: s.engine, sfx: s.sfx });
    const touchOn = s.touch === 'on' || (s.touch === 'auto' && TouchControls.isTouchDevice());
    this.touchEnabled = touchOn;
    this.uiRoot.classList.toggle('touchmode', touchOn);
    this.music.setVolume(s.music ?? 0.45);
    this.input.setTilt(!!s.tilt && touchOn);
    if (this.touch) this.touch.applyLayout(s);
    if (this.session && this.session.player && !this.session.attract) {
      this.session.player.dyn.handling = s.handling;
      this.session.player.dyn.manual = s.transmission === 'manual';
      this._applyAids(this.session.player);
    }
  }

  // ------------------------------------------------------------------ vehicles
  makeVehicle(def, cos, spec, handling, name, detail = 1) {
    const v = new Vehicle({ shape: def.shape, spec, paint: cos.paint, finish: cos.finish, wheel: cos.wheel, rim: cos.rim, style: cos.style, handling, detail, name, def });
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
    this.gps.clear();
    if (!this.session) return;
    this.onFoot.hide();
    this.tokens.group.visible = false;
    this.session.dispose();
    this.disposeVehicle(this.session.ownCar || this.session.player);
    this.session = null;
    this.traffic.stop();
    this.peds?.stop();
    this.effects.clear();
  }

  // cities with a street map get traffic (and jeepneys) on every street
  _makeTraffic() {
    const t = this.world.net ? new NetTraffic(this.scene, this.world.track) : new TrafficSystem(this.scene, this.world.track);
    t.start = () => {}; // no traffic cars (NPCs removed)
    t.cam = this.renderer.camera; // stuck cars are only cleared away out of sight
    return t;
  }

  // pedestrians know the food carts (to crowd round), the obstacles (to
  // dive clear of a car without diving into a wall) and hear crashes
  _linkPeds() {
    if (!this.peds) return;
    this.peds.stalls = this.vendors ? this.vendors.spots : null;
    this.peds.world = this.world;
    Vehicle.onImpact = (car, vn, x, z) => { this.physics?.burst(x, car.y + 0.5, z, Math.sin(car.heading) * car.dyn.u * -0.3, Math.cos(car.heading) * car.dyn.u * -0.3, car.model?.mats?.paint?.color, vn); if (this.peds && this.session && !this.session.attract) this.peds.panic(x, z, Math.min(1, vn / 16)); };
  }

  // people on the pavements of city maps
  _makePeds() {
    return null; // no pedestrians for now
    if (!this.world.net) return null;
    return new Pedestrians(this.scene, this.world.net, 150);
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

  // no title screen: the game opens in free roam. `pose` puts the car back
  // where it was (coming back from the garage or shop)
  toWorld(pose) {
    this.startEvent({ mode: 'freeroam', time: pose ? pose.time : 'day', weather: pose ? pose.weather : 'clear', pose });
  }

  _pose() {
    const p = this.session && this.session.player;
    if (!p || this.session.attract) return null;
    return { x: p.x, z: p.z, heading: p.heading, time: this.env.time, weather: this.env.weather };
  }

  toMenu() {
    this.state = 'menu';
    this.hud.show(false);
    this.touch.show(false);
    if (!this.session || !this.session.attract) this.startAttract();
    this.ui.mainMenu();
  }

  startEvent(cfg) {
    this.gpsPilot?.stop();
    this.audio.init();
    this._endSession();
    this.attractAI = null;
    this.lastCfg = cfg;
    const mode = MODES[cfg.mode];
    this.session = new RaceSession(this, cfg);
    const p = this.session.player;
    repairCar(p);
    // drift events need the sliding model even when Regular handling is chosen
    p.dyn.handling = cfg.mode === 'drift' && this.save.settings.handling === 'casual' ? 'arcade' : this.save.settings.handling;
    // free roam on a city map: leave the race loop and drive any street
    p.free = cfg.mode === 'freeroam' && !!this.world.net;
    if (this.world.city) this._citySpawn(p);
    if (cfg.pose && p.free) {
      const q = this.world.nearestRoadPose(cfg.pose.x, cfg.pose.z, cfg.pose.heading, 400);
      if (q) p.placeFree(this.world.track, q.x, q.z, q.y, q.heading);
    }
    // seamless map: pave the streets around the start before the first frame
    this.world.roadStream?.fill(p.x, p.z);
    this.world.cityStream?.fill(p.x, p.z);
    this._applyAids(p);
    this.rewindBuf.length = 0;
    this.cam.lookBack = false;
    const tName = cfg.time || 'day';
    this.env.setTime(typeof tName === 'number' ? tName : TIMES[tName] ?? 13);
    this.env.setWeather(cfg.weather || 'clear', true);
    this.env.timeSpeed = cfg.mode === 'freeroam' ? 1 / 30 : 0; // 1 game hour per 30 s in free roam
    this.env.dynamicWeather = cfg.mode === 'freeroam';
    const trafficN = cfg.mode === 'freeroam' ? 14 : cfg.mode === 'traffic' ? 22 : 0;
    // free roam in a city: busy streets, mostly as lightweight far cars
    const farN = p.free ? ({ low: 45, medium: 75, high: 100, ultra: 130 }[this.renderer.quality] ?? 60) : 0;
    if (trafficN) this.traffic.start(p.free ? 26 : trafficN, p.track.s, p.free ? p : null, farN);
    if (p.free && this.peds) this.peds.start(p, { low: 50, medium: 80, high: 120, ultra: 150 }[this.renderer.quality] ?? 80);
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
    this.tokens.group.visible = false; // tokens removed from the game
    this.tokens.sync(this.save.data.collected);
    this._footUI(false);
    if (cfg.mode === 'freeroam') this._removeCar();
    else this.hud.hint(`${mode.title} · R resets your car · C changes camera`, 4);
  }

  // free roam is on foot only: the player steps out where the car would have
  // been, and the car leaves the world
  _removeCar() {
    const p = this.session.player, f = this.onFoot;
    f.exitCar(p);
    f.seq = null; f._setDoor(p, 0); f.char.ov = null; f.char.sit = 0;
    f.camYaw = f.heading; f.camPitch = 0.25; f._cam = null;
    p.gone = true;
    p.root.parent?.remove(p.root);
    this._footUI(true);
    this.hud.hint(this.touchEnabled ? 'Joystick to walk · RUN to run · INTERACT to talk, buy, sit or go into a shop' : 'WASD walk · Shift run · Space jump · Q punch · drag mouse to look · E to talk, buy, sit or go in', 5);
  }

  // a real city has no start line: begin on one of its well-known streets
  _citySpawn(p) {
    // the metro map: on the street in front of Xavier School's main entrance
    if (this.world.cityStream) {
      const q = this.world.nearestRoadPose(XAVIER.x, XAVIER.z, XAVIER.h, 80);
      if (q) { p.placeFree(this.world.track, q.x, q.z, q.y, q.heading); return; }
    }
    const spots = [[-2380, 1470], [-2620, 1700], [-60, 520], [1180, -1500], [430, 2000], [960, -1050], [-1060, 520], [1560, -300]];
    const [x, z] = spots[Math.floor(Math.random() * spots.length)];
    const q = this.world.nearestRoadPose(x, z, Math.random() * Math.PI * 2, 400);
    if (q) p.placeFree(this.world.track, q.x, q.z, q.y, q.heading);
  }

  restartEvent() { if (this.lastCfg) this.startEvent({ ...this.lastCfg }); }

  quitToMenu() {
    this.save.save();
    this._endSession();
    this.toMenu();
  }

  // full-screen map (tap the minimap): the world holds still meanwhile
  openMap() {
    if (this.state !== 'race' || !this.session || this.session.attract) return;
    this.state = 'map';
    this.touch.show(false);
    this.input.state.throttle = this.input.state.brake = this.input.state.steer = 0;
    this.bigMap.show(true);
  }
  closeMap() {
    if (this.state !== 'map') return;
    this.bigMap.show(false);
    this.state = 'race';
    this.input.pressed.clear(); // the key that closed the map must not also pause
    this.touch.show(this.touchEnabled);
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

  openGarage(back, opts = {}) {
    this.state = 'garage';
    this.hud.show(false);
    this.touch.show(false);
    const d = this.save.data;
    this.ui.shopMode = !!opts.shop;
    this.ui.shopFilter = 'sale';
    this.ui.garageCar = opts.shop ? (CARS.find((c) => !d.cars[c.id].owned)?.id || d.selected) : d.selected;
    if (opts.shop) this.ui.garageTab = 'perf';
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
    const v = new Vehicle({ shape: def.shape, spec: effectiveSpec(def, st.upgrades), paint: st.paint, finish: st.finish, wheel: st.wheel, rim: st.rim, style: st.style, detail: 1, def });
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
    damageCar(a, x, y, z, vn); damageCar(b, x, y, z, vn);
    if (vn > 6) { const w = a.worldVel({}); this.physics?.burst(x, y, z, w.x * 0.3, w.z * 0.3, (b.isPlayer ? b : a).model?.mats?.paint?.color, vn); }
    if (vn > 5 && this.peds && !this.session?.attract) this.peds.panic(x, z, Math.min(1, vn / 14));
    if (p && (a === p || b === p) && !this.session.attract) {
      if (vn > 2) this.audio.impact(vn / 14);
      this.cam.bump(Math.min(1, vn / 12));
    }
  }

  _handleGlobalKeys() {
    const inp = this.input;
    const codes = [...inp.pressed];
    if (inp.capture) return; // rebinding a key: ignore everything else
    if (this.state !== 'loading') {
      if (inp.act('music')) this.toggleMusic();
      if (inp.act('fullscreen') && this.state !== 'pause') this.toggleFullscreen();
    }
    if (this.state === 'race') {
      const p = this.session.player;
      if (inp.act('pause')) { this.pause(); return; }
      if (inp.act('enterExit') && !this.session.attract) this.toggleOnFoot();
      if (inp.act('autopilot') && !this.session.attract && !this.onFoot.active) this.gpsPilot.toggle();
      if (this.onFoot.active) {
        if (inp.act('punch')) this._punch();
        if (inp.act('reset') && !this.onFoot.busy && !this.session.player.gone) this.callCar();
        if (inp.act('photo')) this.enterPhoto();
        if (inp.act('lights')) { this.lightsMode = this.lightsMode === 'auto' ? 'on' : this.lightsMode === 'on' ? 'off' : 'auto'; this.hud.hint(`Headlights: ${this.lightsMode}`, 1.2); }
        return;
      }
      if (inp.act('camera')) { const l = this.cam.next(); this.hud.hint(l, 1.2); this.save.settings.camera = this.cam.mode; }
      if (inp.act('reset')) { this.session.resetPlayer(); repairCar(this.session.player); this.rewindBuf.length = 0; this.cam.snap = true; this.hud.hint('Car reset & repaired', 1); }
      if (inp.act('shiftUp')) { if (this.save.settings.transmission !== 'manual') p.dyn.manual = false; p.dyn.shiftUp(); }
      if (inp.act('shiftDown')) { p.dyn.shiftDown(); }
      if (inp.act('lights')) {
        this.lightsMode = this.lightsMode === 'auto' ? 'on' : this.lightsMode === 'on' ? 'off' : 'auto';
        this.hud.hint(`Headlights: ${this.lightsMode}`, 1.2);
      }
      if (inp.act('photo') && !this.session.attract) this.enterPhoto();
    } else if (this.state === 'photo') {
      if (inp.act('photo') || inp.hit('Escape', 'GP_START', 'GP_B')) this.exitPhoto();
    } else if (this.state === 'pause') {
      if (inp.hit('Escape', 'GP_START') && this.ui.screen === 'pause') { this.resume(); return; }
      for (const c of codes) this.ui.handleKey(c);
    } else {
      for (const c of codes) this.ui.handleKey(c);
    }
  }

  toggleMusic() {
    const s = this.save.settings;
    s.music = (s.music ?? 0.45) > 0.001 ? 0 : 0.45;
    this._musicWas = s.music;
    this.save.save();
    this.music.setVolume(s.music);
    this.ui.toast(s.music > 0 ? 'Music on' : 'Music off');
  }

  toggleFullscreen() {
    const d = document, el = d.documentElement;
    try {
      if (d.fullscreenElement || d.webkitFullscreenElement) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
      const f = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!f) { this.ui.toast('Fullscreen is not supported in this browser'); return; }
      const r = f.call(el);
      if (r && r.catch) r.catch(() => this.ui.toast('Fullscreen was blocked here. On iPad use Share, then Add to Home Screen'));
    } catch (e) { this.ui.toast('Fullscreen is not available'); }
  }

  // ------------------------------------------------------------------ photo mode
  enterPhoto() {
    if (this.state !== 'race' || !this.session || this.session.attract) return;
    const p = this.session.player;
    this.state = 'photo';
    this.hud.show(false);
    this.touch.show(false);
    const f = this.onFoot.active ? this.onFoot : null;
    this.photo = f ? { az: f.heading + 0.6, el: 0.15, dist: 3.2, fov: 45, tx: f.x, ty: f.y + 1.0, tz: f.z, drag: null }
      : { az: p.heading + Math.PI + 0.5, el: 0.2, dist: 6.5 + p.dims.L * 0.4, fov: 45, tx: p.x, ty: p.y + 0.7, tz: p.z, drag: null };
    const root = document.createElement('div');
    root.id = 'photo';
    root.innerHTML = `<div class="ph-bar"><span>PHOTO MODE</span><label>FOV <input type="range" id="ph-fov" min="20" max="90" value="45"></label>
      <button data-a="time">Time +3h</button><button data-a="weather">Weather</button><button data-a="exit">Exit</button></div>
      <div class="ph-hint">Drag to orbit · scroll or pinch to zoom · arrow keys to nudge</div>`;
    this.uiRoot.appendChild(root);
    this._photoEl = root;
    const ph = this.photo;
    const pts = new Map();
    let pinch = 0;
    root.addEventListener('pointerdown', (e) => { if (e.target.closest('.ph-bar')) return; pts.set(e.pointerId, [e.clientX, e.clientY]); root.setPointerCapture?.(e.pointerId); pinch = 0; });
    root.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId);
      if (pts.size === 1) { ph.az -= (e.clientX - prev[0]) * 0.007; ph.el = Math.max(-0.05, Math.min(1.3, ph.el + (e.clientY - prev[1]) * 0.005)); }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) ph.dist = Math.max(2.2, Math.min(30, ph.dist * (pinch / d)));
        pinch = d;
      }
    });
    const up = (e) => { pts.delete(e.pointerId); pinch = 0; };
    root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
    root.addEventListener('wheel', (e) => { ph.dist = Math.max(2.2, Math.min(30, ph.dist * (1 + e.deltaY * 0.001))); e.preventDefault(); }, { passive: false });
    root.querySelector('#ph-fov').addEventListener('input', (e) => { ph.fov = +e.target.value; });
    root.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.a;
      if (a === 'exit') this.exitPhoto();
      else if (a === 'time') this.env.setTime(this.env.time + 3);
      else if (a === 'weather') { const w = ['clear', 'cloudy', 'rain', 'fog', 'typhoon']; this.env.setWeather(w[(w.indexOf(this.env.weather) + 1) % w.length], true); }
    }));
  }

  exitPhoto() {
    if (this.state !== 'photo') return;
    this.state = 'race';
    this._photoEl?.remove(); this._photoEl = null;
    this.hud.show(true);
    this.touch.show(this.touchEnabled);
    this.cam.snap = true;
    this.last = performance.now();
  }

  // ------------------------------------------------------------------ on foot (free roam)
  _footUI(on) {
    this.uiRoot.classList.toggle('onfoot', on);
    this.touch.setMode(on ? 'foot' : this.session && this.session.cfg.mode === 'freeroam' ? 'freeroam' : 'race');
  }

  toggleOnFoot() {
    const s = this.session, p = s && s.player;
    if (!s || s.cfg.mode !== 'freeroam' || this.state !== 'race') return;
    const f = this.onFoot;
    if (f.busy) return;
    if (!f.active) {
      if (p.dyn.speed > 4.5) { this.hud.hint('Slow down to get out', 1.2); return; }
      p.dyn.u = 0; p.dyn.v = 0; p.dyn.r = 0;
      f.exitCar(p);
      if (this._hornOn) { this._hornOn = false; this.audio.horn(false); }
      this.cam.lookBack = false;
      this._footUI(true);
      this.audio.doorSound?.(true);
      this.hud.hint(`${this.touchEnabled ? 'Joystick to walk · RUN to run · INTERACT' : 'WASD walk · Shift run · Space jump · Q punch · drag mouse to look · E'} to get in, buy, talk, sit or go into a shop`, 4);
    } else {
      // on foot: whatever's at hand (see _interactTarget)
      const it = this._interactTarget();
      if (!it) return;
      if (it.kind === 'stand') { f.sit(false); return; }
      if (it.kind === 'buy') { this.vendors.buy(it.stall); return; }
      if (it.kind === 'school') { it.act(); return; }
      if (it.kind === 'shop') { this._shopDoor(it); return; }
      if (it.kind === 'talk') { this._talk(it.ped); return; }
      if (it.kind === 'sit') { if (f.sit(true)) this.hud.hint(`Sitting down · ${this.touchEnabled ? 'move the joystick' : 'move'} to get up`, 1.6); return; }
      const tgt = it.tgt;
      const car = tgt.car;
      const done = () => {
        f.hide();
        if (car !== s.player) s.swapPlayer(car);
        if (!tgt.jack) { car.dyn.u = 0; car.dyn.v = 0; car.dyn.r = 0; }
        this.cam.snap = true;
        this._footUI(false);
      };
      if (tgt.jack) {
        if (!this.traffic.claim?.(car)) return;
        s.addParked(car);
        f.startJack(car, done);
      } else {
        f.startEnter(car, done);
        this.audio.doorSound?.(false);
      }
    }
  }

  // what INTERACT does right now, on foot: get up; buy food; get in or take
  // a car; go into / out of a shop; talk to someone; sit down
  _interactTarget() {
    const f = this.onFoot;
    if (!f.active || f.busy || f.air || f.knock > 0) return null;
    if (f.sitting) return { kind: 'stand', label: 'Stand up', btn: 'STAND' };
    const stall = this.vendors?.at(f.x, f.z);
    if (stall && !(f.eatT > 0)) return { kind: 'buy', stall, label: `Buy ${stall.label} ₱${stall.price}`, btn: 'BUY FOOD' };
    const sch = this.schools?.target(f) || this.airport?.target(f) || this.florence?.target(f); // a school's uniform stall or canteen, climbing its wall; airport counters
    if (sch && sch.pri === 'high') return sch;
    const tgt = this._carToEnter();
    if (tgt) return { kind: 'car', tgt, label: tgt.jack ? 'Take this car' : 'Get in', btn: tgt.jack ? 'STEAL CAR' : 'GET IN' };
    const shop = this._nearShop();
    if (shop) return { kind: 'shop', ...shop, label: shop.inside ? 'Leave the shop' : 'Go into the shop', btn: shop.inside ? 'EXIT SHOP' : 'ENTER SHOP' };
    const fx = Math.sin(f.heading), fz = Math.cos(f.heading);
    const ped = this.peds?.near(f.x, f.z, 2.4, fx, fz) || this.peds?.near(f.x, f.z, 1.3);
    if (ped && !(ped.flee > 0)) return { kind: 'talk', ped, label: 'Talk', btn: 'TALK' };
    if (sch) return sch;
    return { kind: 'sit', label: 'Sit down', btn: 'SIT' };
  }

  // a walk-in shop whose door you're at (outside), or whose room you're in.
  // In the building's frame: t along the glass front, n outward from the middle.
  _nearShop() {
    const f = this.onFoot;
    let best = null, bd = 1e9;
    for (const o of this.world.obstaclesNear(f.x, f.z)) {
      const H = o.hollow;
      if (!H || f.y > H.top - 0.5) continue;
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw), dx = f.x - o.x, dz = f.z - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const t = H.a ? lz : lx, n = H.a ? lx * H.a : lz * H.b;
      const inside = Math.abs(t) < H.along && n < H.half && n > H.nB;
      const d = Math.hypot(t - H.doorT, n - H.half);
      if (inside ? d < bd + 50 : d < 3.2 && d < bd) {
        bd = inside ? -1 : d;
        best = { o, inside };
      }
    }
    return best;
  }

  // through the shop door: in (just inside, facing the room) or out (onto the pavement)
  _shopDoor(it) {
    const f = this.onFoot, o = it.o, H = o.hollow;
    const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
    const W = (T, N) => { const [nlx, nlz] = H.a ? [N * H.a, T] : [T, N * H.b]; return [o.x + nlx * c + nlz * s, o.z - nlx * s + nlz * c]; };
    const N = it.inside ? H.half + 1.1 : Math.max(H.nB + 0.8, H.half - 1.3);
    const [x, z] = W(H.doorT, N), [x2, z2] = W(H.doorT, it.inside ? N + 1 : N - 1);
    f.x = x; f.z = z; f._px = x; f._pz = z;
    f.vx = f.vz = 0;
    f.heading = Math.atan2(x2 - x, z2 - z);
    f.y = this.world.groundAt(x, z, {}, f.y + 0.5);
    this.hud.hint(it.inside ? 'Back on the street' : 'Inside the shop · INTERACT at the door to leave', 1.6);
  }

  _talk(ped) {
    const f = this.onFoot;
    if (!this.peds.talkTo(ped, f.x, f.z)) return;
    f.heading = Math.atan2(ped.x - f.x, ped.z - f.z);
    const lines = [
      'Uy, kumusta? Ingat ka sa kalsada, boss!', 'Traffic na naman sa EDSA, grabe.', 'May fishball sa kanto, masarap!',
      'Saan ka papunta? Malayo pa \'yan.', 'Ang init ngayon, \'no?', 'Wala akong barya, pasensya na.',
      'Sana hindi umulan mamaya.', 'Bili ka na ng taho habang mainit pa!', 'Nakita mo ba \'yung jeep papuntang Cubao?',
      'Ayos ang kotse mo, pre!', 'Huwag kang magmadali, mahaba pa ang araw.', 'Mag-ingat ka sa mga nagmamaneho dito.',
    ];
    // about half the people you talk to have a paid delivery for you
    if (!this.job && Math.random() < 0.5 && this._offerJob()) return;
    const k = (this._talkK = ((this._talkK ?? Math.floor(Math.random() * lines.length)) + 1 + Math.floor(Math.random() * 3)) % lines.length);
    this.hud.hint(`“${lines[k]}”`, 3.2);
  }

  // ---- delivery jobs: take a package across town, paid on arrival (bonus if quick)
  _offerJob() {
    const f = this.onFoot, net = this.world.track.net;
    if (!net?.roads?.length) return false;
    for (let tries = 0; tries < 30; tries++) {
      const rd = net.roads[Math.floor(Math.random() * net.roads.length)];
      if (rd.elevated || rd.carpark || rd.cls > 4) continue;
      const i = Math.floor(Math.random() * rd.N), x = rd.px[i], z = rd.pz[i];
      const d = Math.hypot(x - f.x, z - f.z);
      if (d < 1200 || d > 6000) continue;
      const what = ['a box of ensaymada', 'a sack of rice', 'some documents', 'a lechon order', 'a cellphone repair', 'balikbayan box', 'a birthday cake', 'medicine'][Math.floor(Math.random() * 8)];
      const place = MAP.districtAt?.(x, z) || 'across town';
      const pay = Math.round((250 + d * 0.32) / 10) * 10;
      const limit = Math.round(60 + d / 9); // seconds for the quick bonus
      this.job = { x, z, d, pay, limit, t: 0, what, place };
      this.gps.setDest(x, z);
      this.hud.hint(`“Pwede mo bang ihatid ${what} sa ${place}?” Delivery job: ${(d / 1000).toFixed(1)} km, ₱${pay.toLocaleString()} (bonus if under ${Math.floor(limit / 60)}:${String(limit % 60).padStart(2, '0')}). Follow the GPS`, 5);
      this.audio.reward?.();
      return true;
    }
    return false;
  }

  _updateJob(dt) {
    const j = this.job, s = this.session;
    if (!j || !s || s.attract) return;
    j.t += dt;
    const me = this.onFoot.active ? this.onFoot : s.player;
    if (Math.hypot(me.x - j.x, me.z - j.z) < 30) {
      const quick = j.t <= j.limit, bonus = quick ? Math.round(j.pay * 0.5 / 10) * 10 : 0;
      this.save.addCredits(j.pay + bonus);
      s.msg(`DELIVERED  +₱${(j.pay + bonus).toLocaleString()}${quick ? '  (QUICK BONUS)' : ''}`, 'go', 3);
      this.audio.reward?.();
      this.job = null; this.gps.clear();
    } else if (this.gps.dest && Math.hypot(this.gps.dest.x - j.x, this.gps.dest.z - j.z) > 50) {
      // you set another destination: the job's off
      this.hud.hint('Delivery cancelled', 2); this.job = null;
    }
  }

  // punch (or shove, when running) whoever is right in front of you
  _punch() {
    const f = this.onFoot;
    // hero mode has its own combo
    if (this.hero?.active && f.active && !f.busy && !f.knock && !f.swimming && !f.sitting && !this.hero.safe(f.x, f.z)) {
      if (this.hero.t - (this.hero.lastPunch || -9) > 0.24) this.hero.punch(Math.sin(f.heading), Math.cos(f.heading), Math.hypot(f.vx, f.vz) > 4);
      return;
    }
    if (!f.active || !f.startPunch()) return;
    const fx = Math.sin(f.heading), fz = Math.cos(f.heading);
    const run = Math.hypot(f.vx, f.vz) > 4;
    setTimeout(() => {
      if (!f.active || !this.peds) return;
      const ped = this.peds.near(f.x + fx * 0.3, f.z + fz * 0.3, run ? 1.6 : 1.3, fx, fz);
      if (!ped) { this.audio.whoosh?.(0.08); return; }
      this.peds.hit(ped, f.x, f.z, fx, fz, run ? 1.4 : 1);
      this.audio.impact?.(0.2);
    }, 140);
  }

  // the car to get into from on foot: yours, one you left parked, or one
  // from traffic (taken from its driver); jeepneys can't be taken
  _carToEnter() {
    const f = this.onFoot, s = this.session;
    let best = null, bd = 1e9;
    const consider = (c, jack) => {
      if (!c || !c.dims) return;
      const d = f.distTo(c);
      if (d > c.dims.L / 2 + 3 || Math.abs(f.y - c.y) > 2.5 || d >= bd) return;
      if (jack && (c.isJeepney || c.dyn.u > 9)) return;
      if (c.sink > 0.3) return; // under water
      bd = d; best = { car: c, jack };
    };
    for (const c of s.cars) if (!c.gone) consider(c, false);
    if (s.cfg.mode === 'freeroam' && this.world.city) for (const c of this.traffic.cars || []) consider(c, true);
    return best;
  }

  // bring the parked car to the road next to the walker
  callCar() {
    const f = this.onFoot, s = this.session, p = s.player, tr = this.world.track;
    if (p.free) {
      const q = this.world.nearestRoadPose(f.x, f.z, f.heading || 0, 70);
      if (!q) { this.hud.hint('Too far from any road to call your car', 1.6); return; }
      p.placeFree(tr, q.x, q.z, q.y, q.heading);
      if (f.distTo(p) < 2.6) p.placeFree(tr, q.x + Math.sin(q.heading) * 7, q.z + Math.cos(q.heading) * 7, q.y, q.heading);
      this.rewindBuf.length = 0;
      this.hud.hint('Your car is waiting on the road', 1.6);
      return;
    }
    const near = tr.nearestIndex(f.x, f.z, 8);
    if (near.index < 0) { this.hud.hint('Too far from any road to call your car', 1.6); return; }
    const pr = tr.project(f.x, f.z, near.index, {});
    if (Math.abs(pr.lat) > pr.halfW + 60) { this.hud.hint('Too far from the road to call your car', 1.6); return; }
    const lat = Math.max(-pr.halfW + 1.6, Math.min(pr.halfW - 1.6, pr.lat));
    p.placeAt(tr, pr.s, lat);
    if (f.distTo(p) < 2.6) p.placeAt(tr, pr.s + 6, lat);
    p.dyn.u = 0; p.dyn.v = 0; p.dyn.r = 0;
    this.rewindBuf.length = 0;
    this.hud.hint('Your car is waiting on the road', 1.6);
  }

  // typhoon gusts shove the car (more when it's slow and light) and you on foot
  _updateWind(dt) {
    const s = this.session, env = this.env;
    if (!s || s.attract || s.cfg.mode !== 'freeroam' || env.wind < 0.05) return;
    const wx = env.windX, wz = env.windZ, w = Math.hypot(wx, wz);
    if (w < 1) return;
    if (this.onFoot.active) {
      const f = this.onFoot;
      if (!f.swimming && !f.sitting) { const k = 0.035 * dt; f.x += wx * k; f.z += wz * k; }
      if (env.wind > 0.6 && !this._windHint) { this._windHint = true; this.hud.hint('Typhoon! The wind is pushing you around', 3); }
      return;
    }
    const p = s.player;
    if (!p || p.sunk) return;
    const sp = Math.abs(p.dyn.u);
    const k = 0.025 * dt / (1 + sp / 40);
    p.x += wx * k; p.z += wz * k;
    if (env.wind > 0.6 && !this._windHint) { this._windHint = true; this.hud.hint('Typhoon warning: strong crosswinds', 3); }
  }

  // hunger and energy: both run down over time (faster when you run or
  // swim); food from the carts fills you up, sitting down or a parked car
  // lets you rest
  _updateNeeds(dt) {
    const s = this.session;
    if (!s || s.attract || s.cfg.mode !== 'freeroam') return;
    const nd = this.save.data.needs;
    const f = this.onFoot, foot = f.active;
    const busy = foot && (f.swimming || f._sprinting);
    nd.hunger = Math.max(0, nd.hunger - dt / (busy ? 900 : 1800)); // ~30 min to starving
    let rest = 0;
    if (foot && f.sitting) rest = 1 / 60;
    else if (!foot && s.player && Math.abs(s.player.dyn.u) < 0.5) rest = 1 / 150;
    nd.energy = rest ? Math.min(1, nd.energy + dt * rest) : Math.max(0, nd.energy - dt / (busy ? 700 : 2400));
    // warnings once per dip
    const warn = (k, low, msg) => {
      if (nd[k] < low && !this['_warn_' + k]) { this['_warn_' + k] = true; this.hud.hint(msg, 4); }
      if (nd[k] > low + 0.1) this['_warn_' + k] = false;
    };
    warn('hunger', 0.2, 'You are getting hungry. Find a food cart (fishballs, taho, mais...)');
    warn('energy', 0.2, 'You are getting tired. Sit on a bench, or park up and rest');
    this._needsSave = (this._needsSave || 0) + dt;
    if (this._needsSave > 10) { this._needsSave = 0; this.save.save(); }
  }

  _updateTokens(dt) {
    const s = this.session;
    if (!s || s.attract || s.cfg.mode !== 'freeroam') return;
    const col = this.save.data.collected;
    const got = this.tokens.update(dt, performance.now() / 1000, this.onFoot.active ? this.onFoot : null, col);
    if (got) {
      this.audio.reward();
      this.save.addCredits(TOKEN_REWARD);
      const left = this.tokens.remaining(col);
      s.msg(`TOKEN ${this.tokens.items.length - left}/${this.tokens.items.length}  +₱${TOKEN_REWARD.toLocaleString()}`, 'go', 2);
      if (left === 0) { this.save.addCredits(TOKEN_BONUS); s.msg(`ALL TOKENS FOUND  +₱${TOKEN_BONUS.toLocaleString()}`, 'go', 4); }
      this.save.save();
    }
  }

  _photoCamera(dt) {
    const ph = this.photo, k = this.input;
    const nudge = dt * 1.6;
    if (k.down('ArrowLeft', 'KeyA')) ph.az += nudge;
    if (k.down('ArrowRight', 'KeyD')) ph.az -= nudge;
    if (k.down('ArrowUp', 'KeyW')) ph.el = Math.min(1.3, ph.el + nudge * 0.6);
    if (k.down('ArrowDown', 'KeyS')) ph.el = Math.max(-0.05, ph.el - nudge * 0.6);
    const pad = this.input.pad;
    if (pad) { ph.az -= (pad.axes[0] || 0) * dt * 2; ph.el = Math.max(-0.05, Math.min(1.3, ph.el + (pad.axes[1] || 0) * dt)); }
    const cam = this.renderer.camera;
    const ce = Math.cos(ph.el);
    cam.position.set(ph.tx + Math.sin(ph.az) * ce * ph.dist, Math.max(ph.ty + Math.sin(ph.el) * ph.dist, ph.ty - 0.3), ph.tz + Math.cos(ph.az) * ce * ph.dist);
    cam.lookAt(ph.tx, ph.ty, ph.tz);
    cam.fov = ph.fov; cam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ held actions (nitro, horn, rewind...)
  // Jolt Physics loads in the background; the game plays on without it until it is ready
  _startPhysics() {
    if (this._physStarting) return;
    this._physStarting = true;
    pedHooks.ragdoll = (p, vx, vz) => this.physics?.ragdoll(p.x, p.y, p.z, p.heading, vx, vz, { shirt: p.shirt, skin: p.skin, pants: p.pants }) || null;
    Physics.create(this).then((ph) => { this.physics = ph; }).catch((e) => console.warn('Jolt failed to start', e));
  }

  _heldActions(dt) {
    const s = this.session, p = s.player, inp = this.input;
    if (this.state !== 'race' || s.attract) return;
    if (this.onFoot.active) {
      this.onFoot.update(dt, inp, [...s.cars, ...this.traffic.cars]);
      this.cam.nitro = 0; this.flashing = false;
      return;
    }
    // driven into the water: out through the window and swim for it
    if (p.sink > 0.5 && s.cfg.mode === 'freeroam') {
      this.gpsPilot?.stop?.();
      if (this._hornOn) { this._hornOn = false; this.audio.horn(false); }
      this.cam.lookBack = false;
      this.onFoot.bailOut(p);
      this._footUI(true);
      this.hud.hint(`Your car is sinking! Swim to shore · ${this.touchEnabled ? 'RUN' : 'Shift'} to swim faster (tires you out) · call your car back from land`, 4);
      return;
    }
    this.cam.lookBack = inp.held('lookBack');
    const pad = inp.pad;
    if (pad) {
      const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0;
      if (Math.abs(rx) > 0.15 || Math.abs(ry) > 0.15) this.cam.addLook(Math.abs(rx) > 0.15 ? rx * dt * 370 : 0, Math.abs(ry) > 0.15 ? ry * dt * 320 : 0);
    }
    const horn = inp.held('horn');
    if (horn !== this._hornOn) { this._hornOn = horn; this.audio.horn(horn); }
    this.flashing = inp.held('flash');
    if (p.dyn.nitroOn && !this._nitroPrev) this.audio.nitro();
    this._nitroPrev = p.dyn.nitroOn;
    if (!this._nitroPrev || !p.dyn.nitroOn) this.cam.nitro = Math.max(0, (this.cam.nitro || 0) - dt * 3);
    else this.cam.nitro = Math.min(1, (this.cam.nitro || 0) + dt * 4);
    // rewind: only in solo / free modes so races stay fair
    const canRewind = ['freeroam', 'timeattack', 'drift'].includes(s.cfg.mode) && s.state === 'running';
    const buf = this.rewindBuf;
    if (canRewind && inp.held('rewind')) {
      if (buf.length > 2) {
        const n = Math.max(1, Math.round(dt / 0.05 * 2));
        let q = null;
        for (let i = 0; i < n && buf.length > 1; i++) q = buf.pop();
        if (q) {
          this._lastQ = q;
          p.x = q.x; p.y = q.y; p.z = q.z; p.heading = q.h; p._inside = undefined;
          p.dyn.u = q.u; p.dyn.v = q.v; p.dyn.r = q.r; p.dyn.steerAngle = q.st; p.dyn.gear = q.g; p.dyn.rpm = q.rpm;
          const ni = p.free ? this.world.track.nearestIndex(p.x, p.z, 3).index : -1;
          this.world.track.project(p.x, p.z, ni >= 0 ? ni : p.track.index, p.track);
        }
        p.frozen = true; this._rewinding = true; this.cam.snap = true;
        this.hud.hint('⏪ Rewinding', 0.25);
      } else if (this._rewinding) { p.frozen = true; }
    } else {
      if (this._rewinding) { p.frozen = false; this._rewinding = false; this.cam.snap = true; const q = this._lastQ; if (q) { p.dyn.u = q.u; p.dyn.v = q.v; p.dyn.r = q.r; } }
      if (canRewind) {
        this._recT += dt;
        if (this._recT >= 0.05) {
          this._recT = 0;
          buf.push({ x: p.x, y: p.y, z: p.z, h: p.heading, u: p.dyn.u, v: p.dyn.v, r: p.dyn.r, st: p.dyn.steerAngle, g: p.dyn.gear, rpm: p.dyn.rpm });
          if (buf.length > 400) buf.shift();
        }
      } else buf.length = 0;
    }
  }

  // ------------------------------------------------------------------ loop
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    if (!this.gov.shouldRender(now)) return; // 60 fps cap on 120 Hz screens
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 1 / 60;
    dt = Math.min(dt, 1 / 20);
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
    this.music.setMood(this.state === 'race' && s && !s.attract ? 'race' : 'menu');
    this.music.setEnergy(s && !s.attract && this.state === 'race' && !this.onFoot.active ? s.player.dyn.speed / 70 : 0.1);
    if (running) this._updateSession(dt);
    if (running) this._regionCheck(dt);
    if (s && this.state === 'race') { this._updateWind(dt); this._updateNeeds(dt); this.fuel?.update(dt); this.tune?.update(dt); this._updateJob(dt); this.wildlife?.update(dt); this.schools?.update(dt); this.airport?.update(dt); this.hero?.update(dt); }
    if (s) this._updateWorldAndRender(dt, this.state === 'pause' || this.state === 'photo' || this.state === 'map');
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
    } else if (this.gpsPilot.active) {
      if (this.onFoot.active || this.state !== 'race') this.gpsPilot.stop();
      else if (this.gpsPilot.overridden(this.input.state)) this.gpsPilot.stop('Autopilot off: you have control');
      else { this.gpsPilot.update(dt); if (this.gpsPilot.active) controls = { ...p.input }; }
    }
    this.touch?.setAuto(this.gpsPilot.active);
    this._heldActions(dt);
    s.update(dt, controls);
    this.physics?.update(dt, [p, ...s.cars.filter((c) => c !== p), ...this.traffic.cars].filter((c) => !c.gone), this.onFoot.active ? this.onFoot : null);
    if (this.peds?.active) {
      const foot = this.onFoot.active ? this.onFoot : null;
      this.peds.update(dt, foot || p, foot ? this.traffic.cars : [p, ...this.traffic.cars], foot, this.renderer.camera);
    }
    if (!s.attract && this.state === 'race') {
      if (p.wallHit > 3) this.input.rumble(1, 0.7, 220);
      else if (p.dyn.nitroOn) this.input.rumble(0.25, 0.5, 100);
      else if ((this._playerSkid || 0) > 0.35) this.input.rumble(0.1, 0.35, 100);
    }
    if ((s.cfg.mode === 'traffic' || s.cfg.mode === 'freeroam') && !this.onFoot.active) {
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
    if (this.state === 'race' && !s.attract) { if (s.cfg.mode === 'freeroam') { this.gps.update(dt); this.onFoot.updateVictim(dt); this.vendors?.update(dt, this.onFoot.active ? this.onFoot : s.player); } this.hud.update(dt, s); }
  }

  _updateWorldAndRender(dt, paused) {
    const s = this.session;
    const p = s.player;
    const env = this.env;
    // camera
    if (s.attract || this.state === 'results') this._attractCamera(dt, p);
    else if (this.state === 'photo') this._photoCamera(dt);
    else if (!paused && this.onFoot.active) { this.onFoot.updateCamera(dt, this.renderer.camera, this.cam.snap); this.cam.snap = false; }
    else if (!paused) this.cam.update(dt, p);
    const camPos = this.renderer.camera.position;
    const foot = this.onFoot.active ? this.onFoot : null;
    if (!paused) {
      env.update(dt, camPos, foot ? _v.set(foot.x, foot.y, foot.z) : _v.set(p.x, p.y, p.z));
      this.world.update(dt, camPos);
      this.grass.update(dt, camPos);
      WIND.uWindT.value += dt;
      this._carEffects(dt);
      this.effects.update(dt, this.scene.fog, window.innerHeight * this.renderer.r.getPixelRatio());
    }
    // visuals
    const inTunnel = this.world.inTunnel((foot || p).track.index) && (!foot || Math.abs(foot.track.lat) < foot.track.halfW + 3);
    const dark = Math.max(env.darkness, inTunnel ? 0.7 : 0);
    const all = [...s.cars, ...this.traffic.cars];
    for (const c of all) {
      const night = dark > 0.45 || env.fogAmt > 0.6 || env.rain > 0.6;
      c.headlightsOn = c === p ? (this.lightsMode === 'on' || (this.lightsMode === 'auto' && night) || !!this.flashing) : night;
      c.syncVisual(paused ? 0 : dt, dark);
    }
    // interior cameras: don't let our own headlight lenses bloom into view
    if ((this.cam.mode === 'hood' || this.cam.mode === 'cockpit') && !s.attract && this.state === 'race' && !foot) p.model.mats.headMat.emissiveIntensity = 0.3;
    this._updateHeadlights(p);
    this.lineHint.update(!!this.save.settings.lineHint && this.state === 'race' && !s.attract && s.state !== 'countdown', this.world.track, p);
    this._updateTunnelLights(foot || p, inTunnel);
    // post fx
    const fin = this.renderer.final.uniforms;
    const sp = foot ? 0 : p.dyn.speed;
    fin.uBlur.value = this.renderer.blurEnabled && this.save.settings.blur && !s.attract && this.state === 'race' ? Math.max(0, (sp - 28) / 60 + (this.cam.nitro || 0) * 0.35) * (this.cam.mode === 'cockpit' ? 0.6 : 1) : 0;
    fin.uVignette.value = this.state === 'race' ? 0.35 + Math.min(0.3, sp / 300) : 0.5;
    fin.uFlash.value = env.lightning * 0.08;
    this.renderer.r.toneMappingExposure = 1.0 + env.darkness * 0.25;
    this.carReflect.update(foot || !p ? null : p.model, _vr.set(p.x, p.y + 1.1, p.z));
    this.renderer.render();

    // audio
    const other = this._nearestOpponent(p);
    this.audio.updateDriving({
      paused: paused || this.state === 'results',
      player: s.attract || foot ? null : {
        rpm: p.dyn.rpm || 900, throttle: p.dyn.throttle ?? 0, cyl: p.cyl || 4, limiter: p.dyn.limiter, turbo: p.dyn.turbo, boost: p.dyn.boost,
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
      if (p.model.headColor) h.color.copy(p.model.headColor);
      const side = i ? 1 : -1;
      h.intensity = on ? (this.flashing ? 140 : 70) : 0;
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
      // a wrecked engine smokes (white, then black)
      if (c.damage > 0.45 && Math.random() < (c.damage - 0.35) * 1.4) {
        const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
        _v.set(c.x + fx * c.dims.L * 0.32, c.y + 0.95, c.z + fz * c.dims.L * 0.32);
        const k = c.damage > 0.8 ? 0.18 : 0.75;
        const col = (this._dmgCol ||= new THREE.Color()).setScalar(k * (1 - env.darkness * 0.6));
        this.effects.smoke.emit(_v.x, _v.y, _v.z, _vel.x * 0.4 + (Math.random() - 0.5), 1.2 + Math.random(), _vel.z * 0.4 + (Math.random() - 0.5), 1.6 + Math.random(), 0.6, 2.2, 0.35, 1.2, -0.4, col);
      }
      if (d.nitroOn) {
        const bx = c.x - Math.sin(c.heading) * (c.dims.L * 0.5 + 0.3), bz = c.z - Math.cos(c.heading) * (c.dims.L * 0.5 + 0.3);
        _v.set(bx, c.y + 0.35, bz);
        this.effects.nitroFlame(_v, _vel);
      }
      // wet spray behind fast cars
      if (env.wetness > 0.3 && sp > 18 && Math.random() < env.wetness * 0.6) {
        c.wheelContact(2 + (Math.random() < 0.5 ? 0 : 1), _w);
        this.effects.tireSmoke(_w, _vel, 0.4, true, env.darkness);
      }
    }
  }

}

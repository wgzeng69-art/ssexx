import * as THREE from 'three';

export const CAMERA_MODES = ['chase', 'far', 'hood', 'cockpit'];
const LABELS = { chase: 'Chase Cam', far: 'Far Chase', hood: 'Hood Cam', cockpit: 'Cockpit' };

// Cinematic but readable follow camera. Looks along a blend of the car's
// heading and its velocity so drifts read clearly; FOV widens with speed;
// shake from speed, impacts and rumble.
export class CameraRig {
  constructor(camera) {
    this.cam = camera;
    this.mode = 'chase';
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.yaw = 0;
    this.shake = 0;
    this.impact = 0;
    this.fovBase = 62;
    this.shakeScale = 1;
    this._t = 0;
    this.orbit = 0; // for menus/garage
    // free look while driving: drag / right stick orbits the chase camera or turns
    // your head in the cockpit; it eases back behind the car after you let go
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.lookIdle = 99;
  }
  get label() { return LABELS[this.mode]; }
  next() {
    const i = CAMERA_MODES.indexOf(this.mode);
    this.mode = CAMERA_MODES[(i + 1) % CAMERA_MODES.length];
    this.snap = true;
    return this.label;
  }
  bump(amount) { this.impact = Math.min(1.2, this.impact + amount); }
  addLook(dx, dy) {
    this.lookYaw -= dx * 0.007;
    while (this.lookYaw > Math.PI) this.lookYaw -= Math.PI * 2;
    while (this.lookYaw < -Math.PI) this.lookYaw += Math.PI * 2;
    this.lookPitch = Math.max(-0.35, Math.min(1.0, this.lookPitch + dy * 0.005));
    this.lookIdle = 0;
  }
  resetLook() { this.lookYaw = 0; this.lookPitch = 0; this.lookIdle = 99; }

  update(dt, car, snap = false) {
    this._t += dt;
    const sp = car.dyn.speed;
    const heading = car.heading;
    // velocity heading (when moving)
    const vx = Math.sin(heading) * car.dyn.u + Math.cos(heading) * car.dyn.v;
    const vz = Math.cos(heading) * car.dyn.u - Math.sin(heading) * car.dyn.v;
    let velYaw = sp > 3 ? Math.atan2(vx, vz) : heading;
    if (car.dyn.u < -1) velYaw = heading; // reversing: keep behind car
    let diff = velYaw - heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const targetYaw = heading + diff * 0.45 + (this.lookBack ? Math.PI : 0);
    if (snap || this.snap) { this.yaw = targetYaw; this.resetLook(); }
    // ease the free look back behind the car once you stop dragging
    this.lookIdle += dt;
    if (this.lookIdle > 1.6 && (sp > 3 || this.lookIdle > 6)) {
      const k = Math.min(1, dt * (sp > 3 ? 1.8 : 1.2));
      this.lookYaw -= this.lookYaw * k;
      this.lookPitch -= this.lookPitch * k;
    }
    let dy = targetYaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * Math.min(1, dt * 5.5);

    const d = car.dims;
    const yawV = this.yaw + this.lookYaw;
    const fwdX = Math.sin(yawV), fwdZ = Math.cos(yawV);
    const cam = this.cam;
    let fov = this.fovBase;
    if (this.mode === 'chase' || this.mode === 'far') {
      const far = this.mode === 'far';
      const dist0 = (far ? 9.5 : 6.2) + d.L * 0.35 + Math.min(sp, 80) * (far ? 0.03 : 0.02);
      const height0 = (far ? 3.4 : 2.0) + d.H * 0.35;
      // orbit: raise / lower the camera around the car while keeping its distance
      const R = Math.hypot(dist0, height0), el = Math.max(0.02, Math.min(1.35, Math.atan2(height0, dist0) + this.lookPitch));
      // Swing around the car on the orbit (angles are smoothed, the radius
      // is not) so looking around never pulls the camera in or out; only the
      // point it orbits lags the car a little for a sense of speed.
      if (!this.anchor || snap || this.snap) {
        this.anchor = new THREE.Vector3(car.x, car.y, car.z);
        this.oYaw = yawV; this.oEl = el;
      }
      const ka = Math.min(1, dt * 9);
      this.anchor.x += (car.x - this.anchor.x) * ka;
      this.anchor.z += (car.z - this.anchor.z) * ka;
      this.anchor.y += (car.y - this.anchor.y) * Math.min(1, dt * 5);
      // keep the lag bounded so a fast car never drifts out of frame
      const lx = car.x - this.anchor.x, lz = car.z - this.anchor.z, ll = Math.hypot(lx, lz);
      if (ll > 3) { this.anchor.x = car.x - lx / ll * 3; this.anchor.z = car.z - lz / ll * 3; }
      let dYaw = yawV - this.oYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const ko = Math.min(1, dt * (this.lookIdle < 0.3 ? 14 : 9));
      this.oYaw += dYaw * ko;
      this.oEl += (el - this.oEl) * ko;
      const oDist = R * Math.cos(this.oEl), oH = R * Math.sin(this.oEl);
      const oX = Math.sin(this.oYaw), oZ = Math.cos(this.oYaw);
      this.pos.set(this.anchor.x - oX * oDist, this.anchor.y + oH, this.anchor.z - oZ * oDist);
      this.look.set(car.x + oX * 4, car.y + 1.0 + d.H * 0.2, car.z + oZ * 4);
      cam.position.copy(this.pos);
      fov = this.fovBase + Math.min(22, sp * 0.24);
    } else {
      const local = this.mode === 'hood'
        ? new THREE.Vector3(0, d.hoodY + 0.25, d.hoodZ - 0.2)
        : new THREE.Vector3(0.36, d.eyeY - 0.05, d.eyeZ + 0.05);
      local.applyEuler(new THREE.Euler(car.root.rotation.x + car.pitch, car.heading, car.roll * 0.6, 'YXZ'));
      cam.position.set(car.x + local.x, car.y + local.y, car.z + local.z);
      const lk = new THREE.Vector3(0, -0.05, 30).applyEuler(new THREE.Euler(car.root.rotation.x + car.pitch * 0.5 + this.lookPitch * 0.8, car.heading + diff * 0.15 + (this.lookBack ? Math.PI : 0) + this.lookYaw, 0, 'YXZ'));
      this.look.copy(cam.position).add(lk);
      this.pos.copy(cam.position);
      fov = (this.mode === 'cockpit' ? 70 : 66) + Math.min(14, sp * 0.15);
    }
    this.snap = false;
    fov += (this.nitro || 0) * 9;

    // shake
    const speedShake = Math.max(0, sp - 35) * 0.0009;
    this.impact = Math.max(0, this.impact - dt * 2.2);
    const amp = (speedShake + this.impact * 0.12 + (car.dyn.limiter ? 0.004 : 0)) * this.shakeScale;
    const t = this._t;
    const sx = (Math.sin(t * 37.1) + Math.sin(t * 23.7)) * amp;
    const sy = (Math.sin(t * 41.3) + Math.sin(t * 29.9)) * amp;
    cam.position.x += sx; cam.position.y += sy;
    cam.lookAt(this.look);
    // slight roll into corners for drama (chase only)
    if (this.mode === 'chase') cam.rotateZ(-car.dyn.r * 0.02);
    cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
    cam.updateProjectionMatrix();
  }

  // Slow orbit for menus / results.
  orbitAround(dt, target, radius = 7, height = 2.2) {
    this.orbit += dt * 0.18;
    this.cam.position.set(target.x + Math.sin(this.orbit) * radius, target.y + height, target.z + Math.cos(this.orbit) * radius);
    this.cam.lookAt(target.x, target.y + 0.6, target.z);
    this.cam.fov = 45;
    this.cam.updateProjectionMatrix();
  }
}

import * as THREE from 'three';

// Low-poly procedural driver: jointed limbs so we can animate walk, run,
// jump, idle and a tumble when hit by a car.
const cap = (r, len, mat) => {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
  m.position.y = -(len / 2 + r * 0.6);
  m.castShadow = true;
  return m;
};

export class Character {
  constructor(opts = {}) {
    const jacket = new THREE.MeshStandardMaterial({ color: opts.jacket || '#d7263d', roughness: 0.6 });
    const pants = new THREE.MeshStandardMaterial({ color: opts.pants || '#22262e', roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: opts.skin || '#c99a76', roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: '#15171b', roughness: 0.7 });
    const white = new THREE.MeshStandardMaterial({ color: '#e9e9e9', roughness: 0.6 });
    this.root = new THREE.Group();
    const body = new THREE.Group(); // lean / tumble pivot at hips
    body.position.y = 0.95;
    this.root.add(body);
    this.body = body;
    // torso
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.36, 4, 12), jacket);
    torso.position.y = 0.33; torso.scale.set(1.15, 1, 0.75); torso.castShadow = true;
    body.add(torso);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.01), white);
    stripe.position.set(0.09, 0.36, 0.13); body.add(stripe);
    // head
    const neck = new THREE.Group(); neck.position.y = 0.62; body.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), skin);
    head.position.y = 0.1; head.scale.set(1, 1.12, 1.05); head.castShadow = true;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.122, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), dark);
    hair.position.y = 0.115; hair.rotation.x = -0.25;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.04), dark);
    visor.position.set(0, 0.12, 0.1);
    neck.add(head, hair, visor);
    this.neck = neck;
    // limbs: each limb = pivot group (upper) -> child pivot (lower)
    const limb = (parent, x, y, rU, lU, rL, lL, matU, matL, end) => {
      const up = new THREE.Group(); up.position.set(x, y, 0); parent.add(up);
      up.add(cap(rU, lU, matU));
      const lo = new THREE.Group(); lo.position.y = -(lU + rU * 1.2); up.add(lo);
      lo.add(cap(rL, lL, matL));
      if (end) { end.position.y = -(lL + rL * 1.4); lo.add(end); }
      return { up, lo };
    };
    const shoe = () => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.24), white); m.position.z = 0.05; m.castShadow = true; return m; };
    const hand = () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), skin); return m; };
    this.legL = limb(body, 0.1, 0, 0.075, 0.32, 0.06, 0.34, pants, pants, shoe());
    this.legR = limb(body, -0.1, 0, 0.075, 0.32, 0.06, 0.34, pants, pants, shoe());
    this.armL = limb(body, 0.24, 0.52, 0.055, 0.22, 0.045, 0.2, jacket, skin, hand());
    this.armR = limb(body, -0.24, 0.52, 0.055, 0.22, 0.045, 0.2, jacket, skin, hand());
    this.phase = 0;
    this.tumble = 0;
    this.sit = 0; // 0 standing .. 1 seated in a car
  }

  // speed m/s, airborne, dt; tumble 0..1 lying down
  animate(dt, speed, air, t) {
    const run = Math.min(1, Math.max(0, (speed - 2.5) / 3));
    const moving = Math.min(1, speed / 1.2);
    this.phase += dt * (speed > 0.2 ? 4 + speed * 1.45 : 0);
    const ph = this.phase;
    const amp = (0.45 + run * 0.45) * moving;
    const s = Math.sin(ph), c = Math.cos(ph);
    let lT = s * amp, rT = -s * amp;
    let lK = Math.max(0, -c) * (0.5 + run * 0.9) * moving + 0.05, rK = Math.max(0, c) * (0.5 + run * 0.9) * moving + 0.05;
    let aL = -s * amp * 0.9, aR = s * amp * 0.9;
    let elbow = 0.25 + run * 1.1;
    let lean = run * 0.22 * moving;
    const breathe = Math.sin(t * 1.8) * 0.015 * (1 - moving);
    if (air) { lT = -0.5; rT = 0.25; lK = 1.1; rK = 0.5; aL = -1.2; aR = -1.0; elbow = 0.6; lean = 0.05; }
    this.legL.up.rotation.x = -lT; this.legR.up.rotation.x = -rT;
    this.legL.lo.rotation.x = lK; this.legR.lo.rotation.x = rK;
    this.armL.up.rotation.x = -aL; this.armR.up.rotation.x = -aR;
    this.armL.up.rotation.z = 0.08; this.armR.up.rotation.z = -0.08;
    this.armL.lo.rotation.x = -elbow; this.armR.lo.rotation.x = -elbow;
    this.body.rotation.x = lean + this.tumble * -1.45;
    this.body.position.y = 0.95 - this.tumble * 0.75 + Math.abs(s) * 0.04 * moving * (1 + run) + breathe;
    if (this.tumble > 0.01) { // sprawled
      const k = this.tumble;
      this.armL.up.rotation.z = 0.08 + k * 1.2; this.armR.up.rotation.z = -0.08 - k * 1.2;
      this.legL.up.rotation.z = k * 0.3; this.legR.up.rotation.z = -k * 0.3;
    } else { this.legL.up.rotation.z = 0; this.legR.up.rotation.z = 0; }
    this.neck.rotation.x = -lean * 0.6;
    // seated (getting in / out of the car): thighs forward, knees bent, hands on the wheel
    const k = this.sit;
    if (k > 0.001) {
      const mix = (o, p, v) => { o.rotation.x += (v - o.rotation.x) * k; };
      mix(this.legL.up, 0, -1.45); mix(this.legR.up, 0, -1.45);
      mix(this.legL.lo, 0, 1.45); mix(this.legR.lo, 0, 1.45);
      mix(this.armL.up, 0, -1.0); mix(this.armR.up, 0, -1.0);
      mix(this.armL.lo, 0, -0.7); mix(this.armR.lo, 0, -0.7);
      this.body.rotation.x += (-0.12 - this.body.rotation.x) * k;
      this.body.position.y += (0.5 - this.body.position.y) * k;
    }
  }
}

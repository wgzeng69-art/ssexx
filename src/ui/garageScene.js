import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Showroom: glossy floor, turntable, softbox lights, studio reflections.
export class GarageScene {
  constructor(renderer) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b0d12');
    this.scene.fog = new THREE.Fog('#0b0d12', 14, 34);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.32;

    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#101317', roughness: 0.7, metalness: 0.1, envMapIntensity: 0.3 }));
    floor.receiveShadow = true;
    this.scene.add(floor);
    const table = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.7, 0.08, 72),
      new THREE.MeshStandardMaterial({ color: '#23272f', roughness: 0.35, metalness: 0.7 }));
    table.position.y = 0.04;
    table.receiveShadow = true;
    this.scene.add(table);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.65, 0.025, 8, 96).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#ff3d2e', emissive: '#ff3d2e', emissiveIntensity: 2 }));
    ring.position.y = 0.08;
    this.scene.add(ring);
    this.table = new THREE.Group();
    this.table.position.y = 0.08;
    this.scene.add(this.table);

    const key = new THREE.SpotLight('#ffffff', 45, 30, 0.6, 0.6, 1.2);
    key.position.set(4, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0005;
    this.scene.add(key);
    const rim = new THREE.SpotLight('#9fc3ff', 30, 30, 0.7, 0.8, 1.2);
    rim.position.set(-6, 5, -6);
    this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight('#c8d4ff', '#16181d', 0.5));
    // overhead light strips (visible reflections in paint)
    const stripMat = new THREE.MeshBasicMaterial({ color: '#9aa3b0' });
    for (let i = -1; i <= 1; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.05, 9), stripMat);
      s.position.set(i * 2.2, 6.5, 0);
      this.scene.add(s);
    }
    this.yaw = 0.6;
    this.dragging = false;
    this.zoom = 1;
    this.car = null;
  }

  setCar(car) {
    if (this.car) this.table.remove(this.car.root);
    this.car = car;
    if (car) {
      car.root.position.set(0, 0, 0);
      car.root.rotation.set(0, 0, 0);
      car.model.body.rotation.set(0, 0, 0);
      car.headlightsOn = false;
      this.table.add(car.root);
      this.dims = car.dims;
    }
  }

  update(dt, aspect) {
    if (!this.dragging) this.yaw += dt * 0.22;
    this.table.rotation.y = this.yaw;
    const L = this.dims ? this.dims.L : 4.5;
    const dist = (L * 1.45 + 2.2) * this.zoom;
    const narrow = aspect < 1 ? 1.5 : 1;
    this.camera.position.set(dist * 0.82 * narrow, 1.35 + (narrow - 1) * 1.5, dist * 0.62 * narrow);
    this.camera.lookAt(0, 0.55, 0);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (this.car) {
      for (const w of this.car.model.wheels) w.userData.spin.rotation.x += dt * 0.0;
      this.car.model.mats.headMat.emissiveIntensity = 0.45;
      this.car.model.mats.tailMat.emissiveIntensity = 1.0;
    }
  }
}

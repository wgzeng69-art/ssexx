import * as THREE from 'three';

// The game's look: chunky low-poly. Every standard material is flat shaded
// (each facet its own colour, no smooth gradients) and canvas textures use
// nearest-neighbour sampling when magnified, so windows and signs read as
// big crisp pixels. Imported first so it applies to everything built after.
Object.defineProperty(THREE.MeshStandardMaterial.prototype, 'flatShading', { get() { return true; }, set() {}, configurable: true });
Object.defineProperty(THREE.CanvasTexture.prototype, 'magFilter', { get() { return THREE.NearestFilter; }, set() {}, configurable: true });

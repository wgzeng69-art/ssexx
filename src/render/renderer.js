import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// Final-stage shader: radial speed blur (motion blur approximation),
// vignette, subtle chromatic fringe at speed, rain-on-lens tint, flash.
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBlur: { value: 0 },
    uVignette: { value: 0.35 },
    uFlash: { value: 0 },
    uDamage: { value: 0 },
    uSat: { value: 1.03 },
    uContrast: { value: 1.07 },
    uGrade: { value: 1.0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uBlur; uniform float uVignette; uniform float uFlash; uniform float uDamage; uniform float uSat; uniform float uContrast; uniform float uGrade;
    varying vec2 vUv;
    void main(){
      vec2 c = vec2(0.5, 0.52);
      vec2 d = vUv - c;
      float r = length(d);
      vec4 col = texture2D(tDiffuse, vUv);
      if (uBlur > 0.001) {
        float amt = uBlur * smoothstep(0.12, 0.7, r);
        vec4 acc = col;
        for (int i = 1; i < 8; i++) {
          float f = float(i) / 8.0;
          acc += texture2D(tDiffuse, vUv - d * amt * f * 0.12);
        }
        col = acc / 8.0;
        // fringe
        col.r = mix(col.r, texture2D(tDiffuse, vUv - d * amt * 0.012).r, 0.6);
        col.b = mix(col.b, texture2D(tDiffuse, vUv + d * amt * 0.012).b, 0.6);
      }
      float l = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
      col.rgb = mix(vec3(l), col.rgb, uSat);
      // cinematic grade (scene-linear, before tone mapping): gentle contrast around mid-grey,
      // cool shadows / warm highlights
      col.rgb = 0.18 * pow(max(col.rgb, vec3(0.0)) / 0.18, vec3(uContrast));
      float sh = 1.0 - smoothstep(0.0, 0.25, l), hi = smoothstep(0.35, 1.6, l);
      col.rgb *= mix(vec3(1.0), vec3(0.94, 0.98, 1.06), sh * uGrade);
      col.rgb *= mix(vec3(1.0), vec3(1.05, 1.01, 0.95), hi * uGrade);
      float vig = smoothstep(0.85, 0.2, r * (1.0 + uVignette));
      col.rgb *= mix(1.0, vig, 0.85);
      col.rgb += uFlash;
      col.rgb = mix(col.rgb, vec3(0.6, 0.05, 0.02), uDamage * smoothstep(0.3, 0.8, r));
      gl_FragColor = col;
    }`,
};

export const QUALITY = {
  low: { dpr: 0.75, shadow: 1024, bloom: false, blur: false, draw: 1400, shadows: true, msaa: 0, grass: 0, reflect: false },
  medium: { dpr: 1, shadow: 2048, bloom: true, blur: true, draw: 2200, shadows: true, msaa: 2, grass: 0.55, reflect: false },
  high: { dpr: 1.25, shadow: 2048, bloom: true, blur: true, draw: 3200, shadows: true, msaa: 4, grass: 1, reflect: true },
  ultra: { dpr: 2, shadow: 4096, bloom: true, blur: true, draw: 4200, shadows: true, msaa: 4, grass: 1.4, reflect: true },
};

export class Renderer {
  constructor(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.r = r;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 9000);
    // HDR render target with MSAA: without it the post-processing chain loses the canvas anti-aliasing
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4 }));
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.35, 0.5, 0.88);
    this.final = new ShaderPass(FinalShader);
    this.output = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.final);
    this.composer.addPass(this.output);
    this.quality = 'high';
    this.dprScale = 1;
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(q, env) {
    this.quality = q;
    const Q = QUALITY[q];
    this.bloom.enabled = Q.bloom;
    this.blurEnabled = Q.blur;
    this.drawDistance = Q.draw;
    this.grassDensity = Q.grass;
    this.reflections = Q.reflect;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== Q.msaa) { rt.samples = Q.msaa; rt.dispose(); }
    }
    if (env) {
      env.sun.shadow.mapSize.set(Q.shadow, Q.shadow);
      if (env.sun.shadow.map) { env.sun.shadow.map.dispose(); env.sun.shadow.map = null; }
    }
    this.r.shadowMap.enabled = Q.shadows;
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const Q = QUALITY[this.quality];
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * Q.dpr * this.dprScale;
    this.r.setPixelRatio(Math.max(0.5, Math.min(dpr, 2)));
    this.r.setSize(w, h, false);
    this.composer.setPixelRatio(this.r.getPixelRatio());
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.composer.render();
  }
}

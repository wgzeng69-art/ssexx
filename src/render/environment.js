import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { makeGroundNoise } from './textures.js';
import { smoothstep, lerp, clamp } from '../core/noise.js';
import { MAP } from '../world/trackData.js';

// Time of day, sun/moon lighting, sky, clouds, fog, rain and the
// reflection environment map. `wetness` and `darkness` are read by other
// systems (road material, lamps, headlights, audio).
const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
export const WEATHERS = ['clear', 'cloudy', 'rain', 'fog', 'typhoon'];

export class Environment {
  constructor(renderer, scene, mats) {
    this.renderer = renderer;
    this.scene = scene;
    this.mats = mats;
    this.time = 14; // hours
    this.timeSpeed = 0; // game hours per real second
    this.weather = 'clear';
    this.target = { cloud: 0.2, rain: 0, fog: 0 };
    this.cloud = 0.2; this.rain = 0; this.fogAmt = 0;
    this.wind = 0; this.gust = 0; this._windA = Math.random() * 6.28; // typhoon wind, 0..1
    this.windX = 0; this.windZ = 0; // world wind velocity (m/s), gusts included
    this.wetness = 0;
    this.darkness = 0;
    this.dynamicWeather = false;
    this._weatherTimer = 60;

    // sky dome
    this.sky = new Sky();
    this.sky.scale.setScalar(9000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 6;
    u.rayleigh.value = 1.6;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;
    scene.add(this.sky);
    // the stock sky shader outputs gamma-curved colour; convert it back to linear light so
    // tone mapping keeps a deep blue instead of washing the sky out to white
    const fixSky = (m) => {
      m.fragmentShader = m.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( min( pow( retColor, vec3( 2.0 ) ) * 0.2, vec3( 300.0 ) ), 1.0 );');
      m.needsUpdate = true;
    };
    fixSky(this.sky.material);

    // separate scene for env-map capture
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);
    fixSky(this.envSky.material);
    this.envGround = new THREE.Mesh(new THREE.CircleGeometry(900, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#3b4032' }));
    this.envGround.position.y = -20;
    this.envScene.add(this.envGround);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this._envRT = null;
    this._envTimer = 0;

    // lights
    this.sun = new THREE.DirectionalLight('#fff1dc', 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 1; sc.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight('#bcd8ff', '#4a4236', 0.8);
    scene.add(this.hemi);

    scene.fog = new THREE.FogExp2('#c8d6e2', 0.0006);

    // clouds: procedural cumulus on a dome. Noise is projected onto a flat
    // cloud layer, lit from the sun side with dark bases and bright rims.
    this.cloudU = {
      uNoise: { value: makeGroundNoise() }, uCover: { value: 0.2 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uOff: { value: new THREE.Vector2() }, uOpacity: { value: 1 },
    };
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: this.cloudU, transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
      // drawn at the far plane like the sky, so a short view distance (low
      // quality) never clips a disc out of the dome
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
      fragmentShader: `
        uniform sampler2D uNoise; uniform float uCover; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmb; uniform vec2 uOff; uniform float uOpacity;
        varying vec3 vDir;
        float field(vec2 p) {
          vec2 w = texture2D(uNoise, p * 0.11 + 0.3).gb - 0.5;
          p += w * 0.25;
          return texture2D(uNoise, p * 0.13).b * 0.68 + texture2D(uNoise, p * 0.37).g * 0.24 + texture2D(uNoise, p * 1.1).r * 0.08;
        }
        void main() {
          vec3 d = normalize(vDir);
          if (d.y < 0.0) discard;
          vec2 p = d.xz / (d.y + 0.12) * 0.32 + uOff;
          p = floor(p * 14.0) / 14.0; // blocky pixel clouds
          float n = field(p);
          float th = mix(0.6, 0.3, uCover);
          float dens = smoothstep(th, th + mix(0.12, 0.32, uCover), n);
          dens = floor(dens * 3.0 + 0.5) / 3.0;
          if (dens < 0.003) discard;
          // light: march a little toward the sun across the layer
          vec2 sd = normalize(uSunDir.xz + 1e-4) * 0.06;
          float occ = 0.0;
          occ += smoothstep(th, th + 0.2, field(p + sd));
          occ += smoothstep(th, th + 0.2, field(p + sd * 2.2));
          float lit = exp(-occ * 0.9 - dens * 0.6);
          vec3 col = uAmb * (0.7 + 0.3 * d.y) + uSunCol * lit;
          // silver lining toward the sun
          float mu = max(dot(d, uSunDir), 0.0);
          col += uSunCol * pow(mu, 12.0) * (1.0 - dens) * 1.6;
          col *= mix(1.0, 0.8, uCover * dens);
          float a = dens * smoothstep(0.0, 0.2, d.y) * uOpacity;
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), this.cloudMat);
    this.clouds.renderOrder = -1;
    this.clouds.frustumCulled = false;
    scene.add(this.clouds);

    // stars
    const starGeo = new THREE.BufferGeometry();
    const sp = [];
    for (let i = 0; i < 2500; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 0.95);
      sp.push(Math.sin(ph) * Math.cos(th) * 2600, Math.cos(ph) * 2600, Math.sin(ph) * Math.sin(th) * 2600);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.starMat = new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
    this.stars = new THREE.Points(starGeo, this.starMat);
    scene.add(this.stars);

    // moon
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(43, 16, 12), new THREE.MeshBasicMaterial({ color: '#e8ecf5', fog: false, transparent: true }));
    scene.add(this.moon);

    // rain streaks around camera
    const RN = 6000;
    const rg = new THREE.BufferGeometry();
    const rpos = new Float32Array(RN * 6);
    for (let i = 0; i < RN; i++) {
      const x = (Math.random() - 0.5) * 80, y = Math.random() * 40, z = (Math.random() - 0.5) * 80;
      rpos.set([x, y, z, x, y - 0.9, z], i * 6);
    }
    rg.setAttribute('position', new THREE.BufferAttribute(rpos, 3));
    this.rainMat = new THREE.LineBasicMaterial({ color: '#aab8c8', transparent: true, opacity: 0, depthWrite: false });
    this.rainLines = new THREE.LineSegments(rg, this.rainMat);
    this.rainLines.frustumCulled = false;
    scene.add(this.rainLines);
    this._rainPos = rpos;

    // low fog banks drifting over the bay (thickest at dawn and in bad weather)
    const fc = document.createElement('canvas'); fc.width = fc.height = 128;
    const fg = fc.getContext('2d'), gr = fg.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    fg.fillStyle = gr; fg.fillRect(0, 0, 128, 128);
    const fogTex = new THREE.CanvasTexture(fc);
    this.bayFog = [];
    this.bayFogGroup = new THREE.Group();
    for (let i = 0; i < 46; i++) {
      const m = new THREE.SpriteMaterial({ map: fogTex, transparent: true, opacity: 0, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(m);
      sp.userData = { a: 0, life: 0 };
      sp.visible = false;
      this.bayFog.push(sp); this.bayFogGroup.add(sp);
    }
    scene.add(this.bayFogGroup);
    this.bayFogAmt = 0;

    this.sunDir = new THREE.Vector3();
    this._lightningT = 10;
    this.lightning = 0;
  }

  _updateBayFog(dt, cam) {
    const E = MAP.edge;
    if (!E || !cam) { this.bayFogGroup.visible = false; return; }
    const h = this.time;
    const dawn = smoothstep(4.5, 6, h) * (1 - smoothstep(8, 10, h));
    const want = clamp(0.18 + dawn * 0.75 + this.fogAmt * 0.7 + Math.min(1, this.rain) * 0.35, 0, 1);
    this.bayFogAmt = lerp(this.bayFogAmt, want, 1 - Math.exp(-dt * 0.3));
    this.bayFogGroup.visible = this.bayFogAmt > 0.02;
    if (!this.bayFogGroup.visible) return;
    const col = this.scene.fog.color;
    for (const sp of this.bayFog) {
      const u = sp.userData;
      u.life -= dt;
      const far = Math.hypot(sp.position.x - cam.x, sp.position.z - cam.z);
      if (u.life <= 0 || far > 4200) {
        // fade out, then reappear over open water somewhere near
        u.a -= dt * 0.25;
        if (u.a <= 0) {
          u.a = 0; sp.visible = false;
          const r = 300 + Math.random() * 3200, t = Math.random() * Math.PI * 2;
          const x = cam.x + Math.cos(t) * r, z = cam.z + Math.sin(t) * r;
          if (E.isSea(x, z) && E.shore(x, z) < -60) {
            const w = 260 + Math.random() * 520;
            sp.position.set(x, 10 + Math.random() * 16, z);
            sp.scale.set(w, w * (0.16 + Math.random() * 0.1), 1);
            u.life = 25 + Math.random() * 50; sp.visible = true;
          } else u.life = 0;
        }
      } else u.a = Math.min(1, u.a + dt * 0.12);
      // drift with the wind (a gentle sea breeze when calm)
      sp.position.x += (this.windX * 0.3 + 1.2) * dt; sp.position.z += (this.windZ * 0.3 + 0.4) * dt;
      sp.material.opacity = u.a * this.bayFogAmt * 0.8;
      sp.material.color.copy(col).lerp(this.sunCol || col, 0.1);
    }
  }

  setWeather(w, immediate = false) {
    this.weather = w;
    const t = { clear: { cloud: 0.15, rain: 0, fog: 0, wind: 0 }, cloudy: { cloud: 0.85, rain: 0, fog: 0.1, wind: 0.05 }, rain: { cloud: 1, rain: 1, fog: 0.18, wind: 0.15 }, fog: { cloud: 0.6, rain: 0, fog: 1, wind: 0 }, typhoon: { cloud: 1, rain: 1.6, fog: 0.4, wind: 1 } }[w] || { cloud: 0.15, rain: 0, fog: 0, wind: 0 };
    this.target = t;
    if (immediate) {
      this.cloud = t.cloud; this.rain = t.rain; this.fogAmt = t.fog; this.wind = t.wind;
      this.wetness = Math.min(1, t.rain);
    }
  }

  setTime(h) { this.time = ((h % 24) + 24) % 24; this._envTimer = 0; }

  update(dt, camPos, focusPos) {
    this.time = (this.time + dt * this.timeSpeed) % 24;
    if (this.dynamicWeather) {
      this._weatherTimer -= dt;
      if (this._weatherTimer <= 0) {
        this._weatherTimer = 90 + Math.random() * 120;
        const opts = ['clear', 'clear', 'cloudy', 'rain', 'rain', 'fog', 'typhoon'];
        this.setWeather(opts[Math.floor(Math.random() * opts.length)]);
      }
    }
    const k = 1 - Math.exp(-dt * 0.25);
    this.cloud = lerp(this.cloud, this.target.cloud, k);
    this.rain = lerp(this.rain, this.target.rain, k);
    this.fogAmt = lerp(this.fogAmt, this.target.fog, k);
    this.wind = lerp(this.wind, this.target.wind || 0, k);
    // a typhoon's wind swings round slowly and comes in gusts
    this._windA += dt * 0.02;
    const tt = performance.now() / 1000;
    this.gust = clamp(0.55 + 0.3 * Math.sin(tt * 0.7) + 0.25 * Math.sin(tt * 1.9 + 1.3) + 0.15 * Math.sin(tt * 4.3), 0, 1.2);
    const ws = this.wind * (18 + 26 * this.gust); // up to ~50 m/s in the gusts
    this.windX = Math.sin(this._windA) * ws; this.windZ = Math.cos(this._windA) * ws;
    // roads get wet quickly, dry slowly
    const rainW = Math.min(1, this.rain);
    const wk = rainW > this.wetness ? 0.12 : 0.02;
    this.wetness = clamp(this.wetness + (rainW - this.wetness) * wk * dt * 3, 0, 1);

    // sun position: sunrise 6, sunset 19.5
    const dayFrac = (this.time - 6) / 13.5;
    const elev = Math.sin(dayFrac * Math.PI) * 62 * Math.PI / 180;
    const azim = lerp(-1.9, 1.9, dayFrac) + Math.PI;
    this.sunDir.set(Math.cos(elev) * Math.sin(azim), Math.sin(elev), Math.cos(elev) * Math.cos(azim)).normalize();
    const sunUp = this.sunDir.y;
    const day = smoothstep(-0.08, 0.15, sunUp);
    this.darkness = 1 - day;
    const golden = smoothstep(0.35, 0.05, sunUp) * day;

    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(this.sunDir);
    u.turbidity.value = lerp(2.4, 13, this.cloud);
    u.rayleigh.value = lerp(2.1, 3, golden) * lerp(1, 0.4, this.cloud * 0.7);
    u.mieCoefficient.value = lerp(0.0028, 0.006, this.cloud);
    const eu = this.envSky.material.uniforms;
    for (const key of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) eu[key].value = u[key].value;
    eu.sunPosition.value.copy(this.sunDir);

    // sun light
    const overcast = this.cloud * 0.75 + this.rain * 0.15;
    const sunColor = new THREE.Color('#fff4e3').lerp(new THREE.Color('#ff9a4d'), golden);
    this.sun.color.copy(sunColor);
    this.sun.intensity = day * lerp(3.2, 0.7, overcast);
    // moon light at night (reuse directional, cool and dim)
    if (day < 0.05) {
      this.sun.color.set('#9db4e6');
      this.sun.intensity = 0.9 * (1 - this.cloud * 0.5);
    }
    const lightDir = day < 0.05 ? this.sunDir.clone().multiplyScalar(-1).setY(Math.abs(this.sunDir.y) + 0.4).normalize() : this.sunDir;
    // snap the shadow camera to whole shadow-map texels so shadows don't shimmer while driving
    const sc = this.sun.shadow.camera;
    const texel = (sc.right - sc.left) / this.sun.shadow.mapSize.x;
    const L = lightDir, R = _r.set(L.z, 0, -L.x).normalize(), U = _u.crossVectors(R, L).normalize();
    const fr = Math.round(focusPos.dot(R) / texel) * texel, fu = Math.round(focusPos.dot(U) / texel) * texel, fl = focusPos.dot(L);
    _f.copy(R).multiplyScalar(fr).addScaledVector(U, fu).addScaledVector(L, fl);
    this.sun.position.copy(_f).addScaledVector(lightDir, 300);
    this.sun.target.position.copy(_f);
    this.sun.castShadow = this.sun.intensity > 0.2;

    this.hemi.intensity = lerp(0.45, 1.0, day) * lerp(1, 0.8, this.cloud);
    this.hemi.color.set(day > 0.3 ? '#bcd8ff' : '#5a6c9a');
    this.hemi.groundColor.set(day > 0.3 ? '#4a4236' : '#20222a');

    // fog
    const fogCol = new THREE.Color('#adc4dc');
    fogCol.lerp(new THREE.Color('#e8b48a'), golden * 0.6);
    fogCol.lerp(new THREE.Color('#8e979f'), this.cloud * 0.6);
    fogCol.multiplyScalar(lerp(0.09, 1, day));
    this.scene.fog.color.copy(fogCol);
    this.scene.fog.density = 0.00032 + this.fogAmt * 0.0075 + this.rain * 0.0008;
    this.fogColor = fogCol;

    // clouds/stars/moon
    this.clouds.position.copy(camPos).setY(camPos.y - 200);
    const cu = this.cloudU;
    cu.uOff.value.x += dt * 0.0012; cu.uOff.value.y += dt * 0.0005;
    cu.uCover.value = this.cloud;
    cu.uSunDir.value.copy(day < 0.05 ? lightDir : this.sunDir);
    cu.uSunCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.5 * lerp(0.12, 1, day));
    cu.uAmb.value.set('#c4d2e4').lerp(new THREE.Color('#ffb37a'), golden * 0.3).multiplyScalar(lerp(0.015, 0.75, day) * lerp(1, 1.35, this.cloud) * lerp(1, 0.7, this.rain));
    cu.uOpacity.value = lerp(0.85, 1, this.cloud);
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.sky.visible = true;
    // the dome goes where you go (a metro-sized map runs far past its edge)
    this.sky.position.copy(camPos);
    this.starMat.opacity = smoothstep(0.6, 1, this.darkness) * (1 - this.cloud * 0.9);
    this.stars.position.copy(camPos);
    this.moon.position.copy(camPos).addScaledVector(this.sunDir, -2600);
    this.moon.material.opacity = smoothstep(0.4, 1, this.darkness) * (1 - this.cloud * 0.8);
    this.moon.visible = this.moon.material.opacity > 0.01;

    // rain
    this.rainMat.opacity = Math.min(0.75, this.rain * 0.42);
    this.rainLines.visible = this.rain > 0.02;
    if (this.rainLines.visible) {
      const p = this._rainPos;
      const fall = dt * (22 + this.wind * 10);
      // drops lean with the wind (each streak points along its own fall)
      const sx = this.windX / 24, sz = this.windZ / 24, len = 0.9 + this.wind * 0.8;
      const dx = this.windX * dt, dz = this.windZ * dt;
      for (let i = 0; i < p.length; i += 6) {
        p[i + 1] -= fall; p[i + 4] -= fall;
        p[i] += dx; p[i + 2] += dz; p[i + 3] += dx; p[i + 5] += dz;
        if (p[i + 4] < -2 || Math.abs(p[i]) > 45 || Math.abs(p[i + 2]) > 45) {
          const x = (Math.random() - 0.5) * 80 - sx * 20, z = (Math.random() - 0.5) * 80 - sz * 20, y = 30 + Math.random() * 10;
          p[i] = x; p[i + 1] = y; p[i + 2] = z; p[i + 3] = x - sx * len; p[i + 4] = y - len; p[i + 5] = z - sz * len;
        }
      }
      this.rainLines.geometry.attributes.position.needsUpdate = true;
      this.rainLines.position.copy(camPos).setY(camPos.y - 10);
      // occasional lightning
      this._lightningT -= dt;
      if (this._lightningT < 0 && this.rain > 0.8) {
        this._lightningT = (this.wind > 0.5 ? 3 : 8) + Math.random() * (this.wind > 0.5 ? 8 : 20);
        this.lightning = 1;
        this.onLightning?.();
      }
    }
    this.lightning = Math.max(0, this.lightning - dt * 3);
    if (this.lightning > 0) this.hemi.intensity += this.lightning * (0.5 + Math.random() * 1.2);

    this._updateBayFog(dt, camPos);

    // materials responding to darkness & wetness
    const m = this.mats;
    const night = smoothstep(0.3, 0.8, this.darkness);
    if (m.road) {
      m.road.color.setScalar(lerp(1, 0.55, this.wetness));
      m.road.roughness = lerp(1, 0.32, this.wetness);
      m.road.envMapIntensity = lerp(0.6, 1.8, this.wetness);
      if (m.road.userData.uWet) m.road.userData.uWet.value = this.wetness;
    }
    if (m.facades) for (const f of m.facades) f.emissiveIntensity = night * 1.4 + this.darkness * 0.2;
    if (m.lampHead) m.lampHead.emissiveIntensity = night * 6;
    if (m.townGlow) for (const [mat, day, nightI] of m.townGlow) mat.emissiveIntensity = day + night * nightI;
    if (m.lightPool) m.lightPool.opacity = night * 0.9;
    if (m.lighthouse) m.lighthouse.emissiveIntensity = 0.5 + night * 6;
    if (m.tunnelLight) m.tunnelLight.emissiveIntensity = 3;

    // environment map refresh (cheap PMREM of the sky)
    this._envTimer -= dt;
    if (this._envTimer <= 0) {
      this._envTimer = 2.5;
      this.envGround.material.color.set('#3b4032').multiplyScalar(lerp(0.05, 1, day));
      const rt = this.pmrem.fromScene(this.envScene, 0, 1, 2000);
      if (this._envRT) this._envRT.dispose();
      this._envRT = rt;
      this.scene.environment = rt.texture;
      // scale environment strength at night (keeps paint reflections plausible)
      this.scene.environmentIntensity = lerp(0.3, 1.35, day) * lerp(1, 0.7, this.cloud);
    }
  }
}

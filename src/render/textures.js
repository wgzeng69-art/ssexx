import * as THREE from 'three';

// All textures are generated on canvases at startup so the game ships with no
// binary assets and never references missing files.

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function toTex(c, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function speckle(ctx, w, h, n, colors, rmin, rmax, r) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)];
    const s = rmin + r() * (rmax - rmin);
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

// Road surface with lane markings. u spans road width, v runs along road.
export function makeRoadTexture() {
  const W = 512, H = 1024;
  const [c, ctx] = canvas(W, H);
  const r = rng(7);
  ctx.fillStyle = '#3a3b3e';
  ctx.fillRect(0, 0, W, H);
  speckle(ctx, W, H, 60000, ['#2c2d30', '#46474a', '#505154', '#333438', '#3e3c3a'], 1, 2.4, r);
  // tyre wear bands (darker, smoother) in each lane
  const lanes = [0.125, 0.375, 0.625, 0.875];
  for (const l of lanes) {
    for (const o of [-0.045, 0.045]) {
      const g = ctx.createLinearGradient((l + o - 0.03) * W, 0, (l + o + 0.03) * W, 0);
      g.addColorStop(0, 'rgba(20,20,22,0)');
      g.addColorStop(0.5, 'rgba(20,20,22,0.28)');
      g.addColorStop(1, 'rgba(20,20,22,0)');
      ctx.fillStyle = g;
      ctx.fillRect((l + o - 0.03) * W, 0, 0.06 * W, H);
    }
  }
  // cracks / patches
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(30,30,33,${0.25 + r() * 0.3})`;
    const pw = 30 + r() * 90, ph = 40 + r() * 200;
    ctx.fillRect(r() * W, r() * H, pw, ph);
  }
  ctx.strokeStyle = 'rgba(20,20,20,0.5)';
  for (let i = 0; i < 18; i++) {
    ctx.lineWidth = 0.6 + r();
    ctx.beginPath();
    let x = r() * W, y = r() * H;
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 40; y += r() * 30; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // markings
  const paint = (x, y, w, h, col) => {
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let i = 0; i < w * h / 30; i++) ctx.fillRect(x + r() * w, y + r() * h, 1.5, 1.5);
  };
  paint(0.03 * W, 0, 7, H, '#e9e7e0');
  paint(0.97 * W - 7, 0, 7, H, '#e9e7e0');
  paint(0.5 * W - 10, 0, 6, H, '#e2b53a');
  paint(0.5 * W + 4, 0, 6, H, '#e2b53a');
  for (const l of [0.25, 0.75]) {
    for (let y = 0; y < H; y += 256) paint(l * W - 3, y + 20, 6, 120, '#e4e2dc');
  }
  const map = toTex(c);
  // roughness: markings slightly smoother, asphalt rough
  const [rc, rctx] = canvas(256, 512);
  rctx.fillStyle = '#d8d8d8';
  rctx.fillRect(0, 0, 256, 512);
  speckle(rctx, 256, 512, 12000, ['#bbbbbb', '#eeeeee', '#c8c8c8'], 1, 2, r);
  for (const l of lanes) {
    rctx.fillStyle = 'rgba(120,120,120,0.35)';
    rctx.fillRect((l - 0.07) * 256, 0, 0.14 * 256, 512);
  }
  const rough = toTex(rc, { srgb: false });
  return { map, rough };
}

export function makeNoiseTexture(seed, base, colors, n = 30000, size = 512) {
  const [c, ctx] = canvas(size, size);
  const r = rng(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  // low frequency blotches
  for (let i = 0; i < 120; i++) {
    const x = r() * size, y = r() * size, rad = 20 + r() * 80;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const col = colors[Math.floor(r() * colors.length)];
    g.addColorStop(0, col + '55');
    g.addColorStop(1, col + '00');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  speckle(ctx, size, size, n, colors, 1, 3, r);
  return toTex(c);
}

// Tileable multi-octave value noise packed in RGB: R fine grain, G medium
// blotches, B large soft clouds. Linear (not sRGB) data for shaders.
export function makeGroundNoise(size = 256) {
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  const r = rng(77);
  const lattice = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
  const octave = (n) => {
    const L = lattice(n);
    return (x, y) => {
      const fx = x * n / size, fy = y * n / size;
      const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const g = (i, j) => L[((j % n + n) % n) * n + ((i % n + n) % n)];
      const a = g(ix, iy) + (g(ix + 1, iy) - g(ix, iy)) * sx;
      const b = g(ix, iy + 1) + (g(ix + 1, iy + 1) - g(ix, iy + 1)) * sx;
      return a + (b - a) * sy;
    };
  };
  const chan = [[64, 128, 32], [8, 16, 32], [4, 8]].map((ns) => ns.map(octave));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = (y * size + x) * 4;
    for (let ch = 0; ch < 3; ch++) {
      const os = chan[ch];
      let v = 0, w = 0, amp = 1;
      for (const o of os) { v += o(x, y) * amp; w += amp; amp *= 0.5; }
      img.data[k + ch] = Math.max(0, Math.min(255, (v / w) * 255));
    }
    img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTex(c, { srgb: false });
}

export function makeGroundDetail() {
  // grayscale-ish detail that multiplies vertex colours
  return makeNoiseTexture(11, '#d0d0d0', ['#b8b8b8', '#e8e8e8', '#a8a8a8', '#f4f4f4', '#c4c4c4'], 50000, 512);
}

export function makeConcreteTexture() {
  return makeNoiseTexture(23, '#9a9893', ['#8c8a85', '#a8a6a0', '#7e7c78', '#b0aea8'], 25000, 256);
}

export function makeSidewalkTexture() {
  const [c, ctx] = canvas(256, 256);
  const r = rng(31);
  ctx.fillStyle = '#8f8c86';
  ctx.fillRect(0, 0, 256, 256);
  speckle(ctx, 256, 256, 9000, ['#85827c', '#9b9892', '#7a7772'], 1, 2, r);
  ctx.strokeStyle = 'rgba(40,40,40,0.45)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
  }
  return toTex(c);
}

export function makeCurbTexture() {
  const [c, ctx] = canvas(64, 256);
  for (let y = 0; y < 256; y += 64) {
    ctx.fillStyle = '#c8202a'; ctx.fillRect(0, y, 64, 32);
    ctx.fillStyle = '#f2f2f2'; ctx.fillRect(0, y + 32, 64, 32);
  }
  return toTex(c);
}

// Building facade: grid of windows. Returns colour map + emissive map
// (lit windows at night).
export function makeFacadeTextures(seed, style) {
  const W = 256, H = 512;
  const [c, ctx] = canvas(W, H);
  const [e, ectx] = canvas(W, H);
  const [m, mctx] = canvas(W, H);
  // roughness (G) / metalness (B): rough walls, glossy reflective glass
  mctx.fillStyle = 'rgb(0,220,10)';
  mctx.fillRect(0, 0, W, H);
  const r = rng(seed);
  const wall = style.wall;
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H);
  speckle(ctx, W, H, 4000, style.wallNoise, 1, 2, r);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);
  const cols = style.cols, rows = style.rows;
  const cw = W / cols, rh = H / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = x * cw + cw * style.mx, py = y * rh + rh * style.my;
      const w = cw * (1 - 2 * style.mx), h = rh * (1 - 2 * style.my);
      // reveal shadow + sill: windows sit in the wall instead of being painted on
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(px - 1, py - 1, w + 2, h + 2);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(px - 2, py + h + 1, w + 4, Math.max(1.5, rh * 0.03));
      const g = ctx.createLinearGradient(px, py, px + w * 0.4, py + h);
      g.addColorStop(0, style.glassA);
      g.addColorStop(1, style.glassB);
      ctx.fillStyle = g;
      ctx.fillRect(px, py, w, h);
      // what's behind the glass: blinds pulled to different heights, curtains, darker rooms
      const room = r();
      if (room < 0.35) {
        const bh = h * (0.15 + r() * 0.75);
        ctx.fillStyle = `rgba(${200 + r() * 40 | 0},${195 + r() * 40 | 0},${180 + r() * 40 | 0},0.38)`;
        ctx.fillRect(px, py, w, bh);
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        for (let yy = py + 2; yy < py + bh; yy += 2.5) ctx.fillRect(px, yy, w, 0.8);
      } else if (room < 0.5) {
        ctx.fillStyle = `rgba(${150 + r() * 80 | 0},${130 + r() * 60 | 0},${110 + r() * 50 | 0},0.3)`;
        ctx.fillRect(px, py, w * (0.2 + r() * 0.25), h);
        ctx.fillRect(px + w * (0.75 - r() * 0.2), py, w * 0.3, h);
      } else {
        ctx.fillStyle = `rgba(0,0,0,${r() * 0.3})`;
        ctx.fillRect(px, py, w, h);
      }
      // frame + mullion
      ctx.strokeStyle = 'rgba(30,32,35,0.65)';
      ctx.lineWidth = Math.max(1, cw * 0.035);
      ctx.strokeRect(px + 0.5, py + 0.5, w - 1, h - 1);
      if (w > 14) { ctx.beginPath(); ctx.moveTo(px + w * 0.5, py); ctx.lineTo(px + w * 0.5, py + h); ctx.stroke(); }
      const gm = (20 + r() * 50) | 0;
      mctx.fillStyle = `rgb(0,${gm},${150 + (r() * 90) | 0})`;
      mctx.fillRect(px, py, w, h);
      mctx.fillStyle = 'rgb(0,150,200)';
      mctx.fillRect(px, py, w, Math.max(1, cw * 0.035)); mctx.fillRect(px, py + h - 1, w, 1);
      if (r() < 0.38) {
        const warm = r() < 0.7;
        const a = 0.55 + r() * 0.45;
        ectx.fillStyle = warm ? `rgba(255,${190 + r() * 40 | 0},${120 + r() * 50 | 0},${a})` : `rgba(170,210,255,${a})`;
        ectx.fillRect(px, py, w, h);
      }
    }
  }
  // weathering: rain streaks below sills, grime toward the ground
  for (let i = 0; i < cols * 3; i++) {
    const x = r() * W, y0 = r() * H, len = 20 + r() * 90;
    const g2 = ctx.createLinearGradient(0, y0, 0, y0 + len);
    g2.addColorStop(0, 'rgba(20,18,15,0.14)'); g2.addColorStop(1, 'rgba(20,18,15,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(x, y0, 2 + r() * 4, len);
  }
  if (style.bands) {
    ctx.fillStyle = style.bands;
    for (let y = 0; y < rows; y++) ctx.fillRect(0, y * rh, W, rh * style.my * 0.8);
  }
  return { map: toTex(c), emissive: toTex(e), rm: toTex(m, { srgb: false }) };
}

export function makeWaterNormal() {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const img = ctx.createImageData(S, S);
  const h = new Float32Array(S * S);
  const r = rng(91);
  const waves = [];
  for (let i = 0; i < 14; i++) {
    const kx = Math.round((r() - 0.5) * 16), ky = Math.round((r() - 0.5) * 16);
    waves.push([kx, ky, r() * Math.PI * 2, 1 / (1 + Math.hypot(kx, ky))]);
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0;
    for (const [kx, ky, p, a] of waves) v += Math.sin((kx * x + ky * y) / S * Math.PI * 2 + p) * a;
    h[y * S + x] = v;
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const hx = h[y * S + ((x + 1) % S)] - h[y * S + ((x - 1 + S) % S)];
    const hy = h[((y + 1) % S) * S + x] - h[((y - 1 + S) % S) * S + x];
    let nx = -hx * 2, ny = -hy * 2, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const o = (y * S + x) * 4;
    img.data[o] = (nx / l * 0.5 + 0.5) * 255;
    img.data[o + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[o + 2] = (nz / l * 0.5 + 0.5) * 255;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTex(c, { srgb: false });
}

export function makeCloudTexture() {
  const W = 1024, H = 512;
  const [c, ctx] = canvas(W, H);
  const r = rng(55);
  ctx.clearRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {
    const x = r() * W, y = H * 0.25 + r() * H * 0.55, rad = 20 + r() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const a = 0.08 + r() * 0.16;
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    for (const dx of [-W, 0, W]) ctx.fillRect(x - rad + dx, y - rad, rad * 2, rad * 2);
  }
  const t = toTex(c);
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function makeRadialSprite(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 64) {
  const [c, ctx] = canvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return toTex(c, { repeat: false });
}

export function makeSmokeSprite() {
  const S = 128;
  const [c, ctx] = canvas(S, S);
  const r = rng(77);
  for (let i = 0; i < 40; i++) {
    const x = S / 2 + (r() - 0.5) * S * 0.4, y = S / 2 + (r() - 0.5) * S * 0.4, rad = S * (0.15 + r() * 0.25);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  }
  return toTex(c, { repeat: false });
}

export function makeSignTexture(lines, bg = '#1d6b3a', fg = '#ffffff') {
  const [c, ctx] = canvas(512, 256);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, 488, 232);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const n = lines.length;
  lines.forEach((l, i) => {
    ctx.font = `bold ${n > 1 ? 58 : 72}px "Segoe UI", Arial, sans-serif`;
    ctx.fillText(l, 256, 128 + (i - (n - 1) / 2) * 76);
  });
  return toTex(c, { repeat: false });
}

export function makeBannerTexture(text, bg = '#0b0d12', fg = '#ff3b30') {
  const [c, ctx] = canvas(1024, 128);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = fg;
  ctx.font = 'italic 900 84px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 68);
  return toTex(c, { repeat: true });
}

export function makeTireTexture() {
  const [c, ctx] = canvas(256, 64);
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#111';
  for (let x = 0; x < 256; x += 8) {
    ctx.fillRect(x, 6, 3, 22);
    ctx.fillRect(x + 4, 36, 3, 22);
  }
  return toTex(c);
}

export function makeLightPoolTexture() {
  return makeRadialSprite('rgba(255,220,160,0.55)', 'rgba(255,200,120,0)', 128);
}


// Street-level shop fronts, 3 bays per tile (12 m x 3.6 m): roll-up
// shutters half open over lit interiors, glass doors, a sign band.
export function makeShopfrontTexture(seed) {
  const W = 512, H = 160;
  const [c, ctx] = canvas(W, H);
  const [e, ectx] = canvas(W, H);
  const r = rng(seed);
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#8d8a84'; ctx.fillRect(0, 0, W, H);
  const bays = 3, bw = W / bays;
  const bands = ['#c8312b', '#f2c230', '#1d5fa8', '#2d8a4b', '#e8732a', '#f4f1ea', '#7a2f8c', '#16324f', '#d94f8a'];
  for (let k = 0; k < bays; k++) {
    const x0 = k * bw;
    // pillar
    ctx.fillStyle = '#b7b1a6'; ctx.fillRect(x0, 0, 10, H);
    // sign band (top 26 %) with blocky "lettering"
    const band = bands[Math.floor(r() * bands.length)];
    ctx.fillStyle = band; ctx.fillRect(x0 + 10, 0, bw - 10, H * 0.26);
    ctx.fillStyle = band === '#f4f1ea' || band === '#f2c230' ? '#2a2a2a' : '#ffffff';
    let lx = x0 + 22 + r() * 20;
    const ly = H * 0.08, lh = H * 0.1;
    while (lx < x0 + bw - 30) { const lw = 6 + r() * 12; ctx.fillRect(lx, ly, lw, lh); lx += lw + 3 + (r() < 0.2 ? 10 : 0); }
    ectx.fillStyle = 'rgba(255,240,210,0.55)'; ectx.fillRect(x0 + 10, 0, bw - 10, H * 0.26);
    // opening
    const oy = H * 0.3, oh = H - oy;
    const open = r();
    const g = ctx.createLinearGradient(0, oy, 0, H);
    g.addColorStop(0, '#d9d2c2'); g.addColorStop(1, '#6d6658');
    ctx.fillStyle = g; ctx.fillRect(x0 + 16, oy, bw - 22, oh);
    // shelves / goods inside
    // shelves with goods, counter, a person-shaped shadow now and then
    ctx.fillStyle = 'rgba(60,50,40,0.35)';
    for (let y = oy + 14; y < H - 10; y += 18) ctx.fillRect(x0 + 18, y + 8, bw - 26, 2);
    for (let y = oy + 12; y < H - 12; y += 18) {
      for (let x = x0 + 20; x < x0 + bw - 12; x += 4 + r() * 4) {
        ctx.fillStyle = `hsla(${r() * 360},${20 + r() * 30}%,${40 + r() * 25}%,0.8)`;
        ctx.fillRect(x, y, 2 + r() * 3, 5 + r() * 3);
      }
    }
    ctx.fillStyle = 'rgba(70,60,50,0.55)'; ctx.fillRect(x0 + 18, H - 22, bw - 26, 22);
    ectx.fillStyle = 'rgba(255,225,170,0.85)'; ectx.fillRect(x0 + 16, oy, bw - 22, oh);
    // roll-up shutter pulled part way down (or all the way: closed shop)
    const sh = open < 0.15 ? oh : oh * (0.05 + r() * 0.3);
    ctx.fillStyle = '#9ea3a6'; ctx.fillRect(x0 + 14, oy, bw - 18, sh);
    ectx.fillStyle = '#000'; ectx.fillRect(x0 + 14, oy, bw - 18, sh);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = oy; y < oy + sh; y += 4) ctx.fillRect(x0 + 14, y, bw - 18, 1.2);
    // glass door frame
    if (open > 0.5) { ctx.strokeStyle = 'rgba(40,40,40,0.8)'; ctx.lineWidth = 3; ctx.strokeRect(x0 + bw * 0.35, oy + sh, bw * 0.3, oh - sh); }
  }
  speckle(ctx, W, H, 1200, ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.08)'], 1, 3, r);
  return { map: toTex(c), emissive: toTex(e) };
}

// Corrugated galvanised-iron roofing (greyscale: tinted per roof)
export function makeRoofTexture() {
  const W = 128, H = 128;
  const [c, ctx] = canvas(W, H);
  const r = rng(91);
  for (let x = 0; x < W; x++) {
    const v = 175 + Math.sin(x / W * Math.PI * 2 * 16) * 45;
    ctx.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`; ctx.fillRect(x, 0, 1, H);
  }
  speckle(ctx, W, H, 500, ['rgba(90,60,40,0.25)', 'rgba(0,0,0,0.15)', 'rgba(255,255,255,0.15)'], 1, 4, r);
  return toTex(c);
}

export { rng };

// Foliage atlas (1024²), RGBA with leaf colour bled into transparent texels so
// mipmaps don't grow dark halos. Regions in uv (v = canvas row / H, i.e. v=0 at
// the canvas top, because the pixels are copied as-is into a DataTexture):
//   broadleaf cluster  u 0..0.5,  v 0..0.5
//   second cluster     u 0.5..1,  v 0..0.5
//   pine branch        u 0..0.5,  v 0.5..1   (stem at v=0.5+, tip at v=1)
//   palm frond         u 0.5..1,  v 0.5..1   (rib along u=0.75, base at v=0.5)
export function makeFoliageAtlas() {
  const S = 1024, H = S / 2;
  const [c, ctx] = canvas(S, S);
  const r = rng(31);
  const leafCol = (l, sat = 1) => {
    const h = 78 + r() * 34, s = (30 + r() * 25) * sat, li = l * (0.75 + r() * 0.5);
    return `hsl(${h},${s}%,${li}%)`;
  };
  const leaf = (x, y, len, wid, a, col) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.5, -wid, len, 0);
    ctx.quadraticCurveTo(len * 0.5, wid, 0, 0);
    ctx.fill(); ctx.restore();
  };
  // broadleaf clusters: twigs, then leaves from dark (inside) to light (outer)
  for (const [ox, seedShift] of [[0, 0], [H, 1]]) {
    const cx = ox + H / 2, cy = H / 2;
    ctx.strokeStyle = '#3b2e20'; ctx.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2;
      ctx.lineWidth = 3 + r() * 3;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(cx + Math.cos(a + 0.4) * 90, cy + Math.sin(a + 0.4) * 90, cx + Math.cos(a) * 190, cy + Math.sin(a) * 190);
      ctx.stroke();
    }
    const n = 820 + seedShift * 100;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const a = r() * Math.PI * 2, rr = Math.pow(r(), 0.7) * (200 + fbmCanvas(a * 3 + seedShift) * 40);
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * 0.92;
      leaf(x, y, 18 + r() * 14, 6 + r() * 4, r() * Math.PI * 2, leafCol(18 + t * 26 + (1 - rr / 240) * 6, 1.05));
    }
  }
  // pine branch: stem along v, needles angled toward the tip
  {
    const x0 = H / 2, y0 = H + 10, y1 = S - 12;
    for (let k = 0; k < 3; k++) {
      // side twigs
      for (let j = 0; j < 14; j++) {
        const y = y0 + (j + r()) / 14 * (y1 - y0) * 0.92;
        const len = (1 - (y - y0) / (y1 - y0)) * 160 + 40;
        for (const sd of [-1, 1]) {
          const ex = x0 + sd * len * (0.8 + r() * 0.3), ey = y + len * 0.55;
          for (let q = 0; q < 26; q++) {
            const f = q / 26, px = x0 + (ex - x0) * f, py = y + (ey - y) * f;
            ctx.strokeStyle = `hsl(${105 + r() * 25},${28 + r() * 15}%,${12 + r() * 14 + k * 3}%)`;
            ctx.lineWidth = 1.6 + r();
            for (const s2 of [-1, 1]) {
              const na = Math.atan2(ey - y, ex - x0) + s2 * (0.6 + r() * 0.4);
              ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(na) * (14 + r() * 8), py + Math.sin(na) * (14 + r() * 8)); ctx.stroke();
            }
          }
        }
      }
    }
    ctx.strokeStyle = '#4a3a28'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); ctx.stroke();
  }
  // palm frond: rib with long drooping leaflets
  {
    const x0 = H + H / 2, y0 = H + 6, y1 = S - 6;
    for (let j = 0; j < 78; j++) {
      const f = j / 78, y = y0 + f * (y1 - y0);
      const len = Math.sin(Math.min(1, f * 1.15) * Math.PI) * 170 + 25;
      for (const sd of [-1, 1]) {
        ctx.strokeStyle = `hsl(${72 + r() * 22},${30 + r() * 16}%,${20 + r() * 12}%)`;
        ctx.lineWidth = 3.2 + r() * 1.6 - f * 1.2;
        ctx.beginPath(); ctx.moveTo(x0, y);
        ctx.quadraticCurveTo(x0 + sd * len * 0.6, y + 10, x0 + sd * len, y + len * 0.45 + r() * 10);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = '#8a7a4a'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); ctx.stroke();
  }
  // bleed colour into transparent texels (several dilation passes, then a flat fill)
  const img = ctx.getImageData(0, 0, S, S), d = img.data;
  const out = new Uint8Array(d.length);
  out.set(d);
  const filled = new Uint8Array(S * S);
  for (let i = 0; i < S * S; i++) filled[i] = d[i * 4 + 3] > 0 ? 1 : 0;
  for (let pass = 0; pass < 6; pass++) {
    const nf = filled.slice();
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      if (filled[i]) continue;
      let R = 0, G = 0, B = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= S || yy >= S) continue;
        const j = yy * S + xx;
        if (filled[j]) { R += out[j * 4]; G += out[j * 4 + 1]; B += out[j * 4 + 2]; n++; }
      }
      if (n) { out[i * 4] = R / n; out[i * 4 + 1] = G / n; out[i * 4 + 2] = B / n; out[i * 4 + 3] = 0; nf[i] = 1; }
    }
    filled.set(nf);
  }
  for (let i = 0; i < S * S; i++) if (!filled[i]) { out[i * 4] = 52; out[i * 4 + 1] = 66; out[i * 4 + 2] = 34; out[i * 4 + 3] = 0; }
  const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

function fbmCanvas(x) { return Math.sin(x) * 0.5 + Math.sin(x * 2.3 + 1.7) * 0.3 + Math.sin(x * 5.1 + 0.3) * 0.2; }

// Bark: vertical fissures (broadleaf / pine) or stacked leaf-scar rings (palm).
export function makeBarkTexture(palm = false) {
  const [c, ctx] = canvas(128, 256);
  const r = rng(palm ? 91 : 92);
  ctx.fillStyle = palm ? '#8a7a62' : '#5a4a3a';
  ctx.fillRect(0, 0, 128, 256);
  if (palm) {
    for (let y = 0; y < 256; y += 10 + r() * 4) {
      ctx.fillStyle = `rgba(40,30,20,${0.35 + r() * 0.25})`;
      ctx.fillRect(0, y, 128, 2 + r() * 2);
      ctx.fillStyle = 'rgba(200,185,150,0.18)';
      ctx.fillRect(0, y + 3, 128, 3);
    }
  } else {
    for (let i = 0; i < 70; i++) {
      ctx.strokeStyle = r() < 0.6 ? `rgba(25,18,12,${0.4 + r() * 0.4})` : `rgba(150,130,110,${0.2 + r() * 0.2})`;
      ctx.lineWidth = 1 + r() * 3;
      let x = r() * 128, y = r() * 256;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 8; y += 10 + r() * 20; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }
  speckle(ctx, 128, 256, 3000, ['rgba(0,0,0,0.15)', 'rgba(255,255,255,0.08)'], 1, 2, r);
  return toTex(c, { aniso: 4 });
}

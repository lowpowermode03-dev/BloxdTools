// Shader Studio world preview.
//
// A tiny textured Bloxd world drawn with the real default-pack PNGs: grass,
// soil, sand, stone, snow, logs, leaves, water, magma and flowers. The camera is
// an orbitable orthographic camera (drag to spin, scroll to zoom) and the light
// follows the preview time of day.
//
// The studio cannot compile WGSL in the page, so a recipe is applied here in
// JavaScript with the same maths the generator writes: brightness/saturation,
// per-material tints, extra glow, sun tint, shadows, fog and water waves. It is
// an approximation for feedback, not Bloxd's renderer.

import { sanitizeRecipe, DEFAULT_RECIPE, hexToRgb } from './model.js';
import { getTexture, preloadTextures } from '../../assets/textures.js';

// Default-pack block ids used by the scene.
const BLOCKS = {
  grass: { id: 4, flags: ['vegetation', 'dirt'] },
  dirt: { id: 2, flags: ['dirt'] },
  sand: { id: 5, flags: ['sand'] },
  stone: { id: 28, flags: ['rock'] },
  snow: { id: 8, flags: ['rock'] },
  log: { id: 9, flags: [] },
  leaves: { id: 102, flags: ['vegetation'] },
  water: { id: 126, flags: [], water: true },
  magma: { id: 471, flags: ['rock'], emissive: true },
  coal: { id: 40, flags: ['rock'] },
};
const PLANTS = [152, 151, 153, 161, 314]; // poppy, dandelion, tulip, azure bluet, wheat

const SIZE = 13;
const BAKE = 64;

export const TIMES = [
  { id: 'dawn', label: 'Dawn', elevation: 15, azimuth: 105, sun: '#ffb18a', sky: ['#2b3350', '#8d6f8f'], ambient: 0.55, strength: 1 },
  { id: 'midday', label: 'Midday', elevation: 68, azimuth: 150, sun: '#fff6e2', sky: ['#26384f', '#6f96b5'], ambient: 0.62, strength: 1.2 },
  { id: 'sunset', label: 'Sunset', elevation: 12, azimuth: 245, sun: '#ff9a63', sky: ['#2b2340', '#b0685f'], ambient: 0.47, strength: 1 },
  { id: 'night', label: 'Night', elevation: -38, azimuth: 300, sun: '#9fc4ff', sky: ['#070a13', '#1b2740'], ambient: 0.36, strength: 0.7 },
];

const FACE_SHADE = { top: 1, north: 0.8, south: 0.66, east: 0.72, west: 0.6, bottom: 0.45 };
const FACE_CORNERS = {
  top: [[0, 1, 0], [1, 1, 0], [0, 1, 1]],
  bottom: [[0, 0, 0], [1, 0, 0], [0, 0, 1]],
  north: [[0, 1, 0], [1, 1, 0], [0, 0, 0]],
  south: [[0, 1, 1], [1, 1, 1], [0, 0, 1]],
  east: [[1, 1, 0], [1, 1, 1], [1, 0, 0]],
  west: [[0, 1, 1], [0, 1, 0], [0, 0, 1]],
};
const FACE_NORMAL = {
  top: [0, 1, 0], bottom: [0, -1, 0],
  north: [0, 0, -1], south: [0, 0, 1],
  east: [1, 0, 0], west: [-1, 0, 0],
};

// ---------------------------------------------------------------- the world

function buildWorld() {
  const blocks = new Map();
  const put = (x, y, z, kind) => {
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE || y < 0) return;
    blocks.set(`${x},${y},${z}`, { x, y, z, kind });
  };
  const heights = [];
  let seed = 11;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

  for (let x = 0; x < SIZE; x++) {
    heights[x] = [];
    for (let z = 0; z < SIZE; z++) {
      const hill = Math.max(0, 3.6 - Math.hypot(x - 3.2, z - 3.2) * 0.66);
      const ridge = Math.sin(x * 0.85) * 0.55 + Math.cos(z * 0.7) * 0.5;
      const edge = Math.min(x, z, SIZE - 1 - x, SIZE - 1 - z);
      let h = 2 + Math.round(hill + ridge + rand() * 0.7 - (edge === 0 ? 1.4 : 0));
      heights[x][z] = Math.max(1, Math.min(6, h));
    }
  }
  // A pond in the far corner, one block deep and flush with its sandy shore.
  for (let x = SIZE - 5; x < SIZE - 1; x++) {
    for (let z = SIZE - 5; z < SIZE - 1; z++) heights[x][z] = 2;
  }

  for (let x = 0; x < SIZE; x++) {
    for (let z = 0; z < SIZE; z++) {
      const h = heights[x][z];
      const pond = x > SIZE - 5 && z > SIZE - 5 && x < SIZE - 1 && z < SIZE - 1;
      for (let y = 0; y < h; y++) {
        const top = y === h - 1;
        let kind;
        if (pond && top) { put(x, y, z, 'water'); continue; }
        if (y < h - 2) kind = 'stone';
        else if (top && pond) kind = 'sand';
        else if (top && h >= 6) kind = 'snow';
        else if (top && h >= 5) kind = 'stone';
        else if (top) kind = h <= 2 ? 'sand' : 'grass';
        else kind = 'dirt';
        put(x, y, z, kind);
      }
      if (!pond && h >= 4 && rand() > 0.74) put(x, h - 1, z, 'magma');
      if (!pond && h >= 4 && rand() > 0.88) put(x, h - 2, z, 'coal');
    }
  }

  // Two maple trees.
  for (const [tx, tz] of [[2, 9], [8, 2]]) {
    const base = heights[tx][tz];
    for (let i = 0; i < 3; i++) put(tx, base + i, tz, 'log');
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0) continue;
        put(tx + dx, base + 2, tz + dz, 'leaves');
        put(tx + dx, base + 3, tz + dz, 'leaves');
      }
    }
    put(tx, base + 4, tz, 'leaves');
    put(tx, base + 3, tz, 'leaves');
  }

  const plants = [];
  for (let x = 0; x < SIZE; x++) {
    for (let z = 0; z < SIZE; z++) {
      const top = blocks.get(`${x},${heights[x][z] - 1},${z}`);
      if (!top || top.kind !== 'grass' || blocks.get(`${x},${heights[x][z]},${z}`)) continue;
      if (rand() > 0.6) plants.push({ x, z, y: heights[x][z], id: PLANTS[Math.floor(rand() * PLANTS.length)] });
    }
  }
  const list = [...blocks.values()];
  return { blocks: list, plants, kinds: new Map(list.map((b) => [`${b.x},${b.y},${b.z}`, b.kind])) };
}

const WORLD = buildWorld();

// ---------------------------------------------------------------- helpers

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const css = (c, a = 1) => `rgba(${c.map((v) => Math.round(clamp01(v) * 255)).join(',')},${a})`;
const mixC = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// ---------------------------------------------------------------- renderer

export class ShaderPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.recipe = sanitizeRecipe(DEFAULT_RECIPE);
    this.vanilla = sanitizeRecipe(DEFAULT_RECIPE);
    this.compare = false;
    this.clock = 0;
    this.last = 0;
    this.raf = 0;
    this.running = false;
    this.motion = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.yaw = 0.86;
    this.pitch = 0.55;
    this.zoom = 1;
    this.timeId = 'midday';
    this.baked = new Map();
    this.bakeVersion = 0;
    this.shadowCache = new Map();
    this.width = 640;
    this.height = 420;
    this.dpr = 1;
    this.onReady = null;

    this.resize();
    this.bindInput();
    preloadTextures([...Object.values(BLOCKS).map((b) => b.id), ...PLANTS], { sides: true })
      .then(() => {
        this.baked.clear();
        this.draw();
        this.onReady?.();
      });
  }

  // ------------------------------------------------------------ public API

  setRecipe(recipe) {
    this.recipe = sanitizeRecipe(recipe);
    this.baked.clear();
    this.bakeVersion++;
    this.shadowCache.clear();
    this.draw();
  }

  setCompare(on) { this.compare = !!on; this.draw(); }

  setTimeOfDay(id) {
    if (!TIMES.some((t) => t.id === id) || id === this.timeId) return;
    this.timeId = id;
    this.draw();
  }

  resetView() {
    this.yaw = 0.86;
    this.pitch = 0.55;
    this.zoom = 1;
    this.draw();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(220, Math.round(rect.width || 640));
    this.height = Math.max(190, Math.round(rect.height || 420));
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    this.draw();
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = (ts) => {
      if (!this.running) return;
      const dt = this.last ? Math.min((ts - this.last) / 1000, 0.08) : 0;
      this.last = ts;
      this.clock += dt;
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    this.last = 0;
    cancelAnimationFrame(this.raf);
  }

  // ------------------------------------------------------------ interaction

  bindInput() {
    const canvas = this.canvas;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    canvas.addEventListener('pointerdown', (event) => {
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.setPointerCapture?.(event.pointerId);
      canvas.classList.add('is-dragging');
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      this.yaw += (event.clientX - lastX) * 0.012;
      this.pitch = Math.min(1.1, Math.max(0.16, this.pitch + (event.clientY - lastY) * 0.006));
      lastX = event.clientX;
      lastY = event.clientY;
      this.draw();
    });
    const end = (event) => {
      dragging = false;
      canvas.releasePointerCapture?.(event.pointerId);
      canvas.classList.remove('is-dragging');
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.zoom = Math.min(2, Math.max(0.55, this.zoom * (event.deltaY > 0 ? 0.92 : 1.08)));
      this.draw();
    }, { passive: false });
    canvas.addEventListener('dblclick', () => this.resetView());
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(canvas.parentElement || canvas);
    } else {
      window.addEventListener('resize', () => this.resize());
    }
  }

  // ------------------------------------------------------------ camera

  time() {
    return TIMES.find((t) => t.id === this.timeId) || TIMES[1];
  }

  camera() {
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const scale = Math.min(this.width / (SIZE * 1.55), this.height / (SIZE * 0.9)) * this.zoom;
    return {
      scale,
      project: (x, y, z) => {
        const px = x - SIZE / 2;
        const pz = z - SIZE / 2;
        const x1 = px * cy + pz * sy;
        const z1 = -px * sy + pz * cy;
        // Camera above and in front of the island, tilted down by `pitch`.
        const y2 = y * cp + z1 * sp;
        const depth = -y * sp + z1 * cp;
        return { x: this.width / 2 + x1 * scale, y: this.height * 0.66 - y2 * scale, depth };
      },
      normal: (nx, ny, nz) => {
        const x1 = nx * cy + nz * sy;
        const z1 = -nx * sy + nz * cy;
        return { x: x1, y: ny * cp + z1 * sp, z: -ny * sp + z1 * cp };
      },
    };
  }

  // ------------------------------------------------------------ baking

  bake(image, r, flags, id, light, glow, emissive, extra = null) {
    const key = `${id}|${this.bakeVersion}|${light.toFixed(2)}|${glow.toFixed(2)}|${r === this.vanilla ? 'v' : 'p'}`;
    const hit = this.baked.get(key);
    if (hit) return hit;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = BAKE;
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    const bright = Math.min(2.3, r.brightness * light + (emissive ? glow * 0.3 : 0));
    g.filter = `brightness(${bright.toFixed(3)}) saturate(${r.saturation.toFixed(3)})`;
    g.drawImage(image, 0, 0, BAKE, BAKE);
    g.filter = 'none';

    // source-atop keeps cut-out textures (flowers, grass tufts) transparent.
    const tint = (colour, strength) => {
      if (!strength) return;
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = clamp01(strength) * 0.85;
      g.fillStyle = colour;
      g.fillRect(0, 0, BAKE, BAKE);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    };
    tint(r.tintColour, r.tintStrength);
    for (const flag of ['vegetation', 'dirt', 'sand', 'rock']) {
      if (flags.includes(flag)) tint(r[flag + 'Tint'], r[flag + 'Strength']);
    }
    if (extra) tint(extra[0], extra[1]);
    const shade = Math.min(1, light);
    if (shade < 0.995) {
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = 1 - shade;
      g.fillStyle = '#000';
      g.fillRect(0, 0, BAKE, BAKE);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    if (emissive && glow > 0) {
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = Math.min(0.5, glow * 0.22);
      g.fillStyle = css([1, 0.78, 0.45]);
      g.fillRect(0, 0, BAKE, BAKE);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    this.baked.set(key, canvas);
    return canvas;
  }

  blockTexture(r, kind, face, light, glow) {
    const spec = BLOCKS[kind];
    const image = getTexture(spec.id, face === 'top' || face === 'bottom' ? 'top' : 'side');
    if (!image) return null;
    const extra = spec.water ? ['#3fa9f5', 0.5] : null;
    if (spec.water && r.waterStrength > 0) extra[1] = Math.min(0.9, extra[1] + r.waterStrength * 0.5);
    return this.bake(image, r, spec.flags, spec.id, light, glow, !!spec.emissive, extra);
  }

  plantTexture(r, id, light) {
    const image = getTexture(id, 'top');
    if (!image) return null;
    return this.bake(image, r, ['vegetation'], `plant${id}`, light, 0, false);
  }

  // ------------------------------------------------------------ lighting

  sunState() {
    const t = this.time();
    const elevation = (t.elevation * Math.PI) / 180;
    const azimuth = (t.azimuth * Math.PI) / 180;
    return {
      time: t,
      dir: [Math.cos(elevation) * Math.cos(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.sin(azimuth)],
    };
  }

  shadeFor(r, face, sunDir, shadowed) {
    const normal = FACE_NORMAL[face];
    const lambert = Math.max(0, normal[0] * sunDir[0] + normal[1] * sunDir[1] + normal[2] * sunDir[2]);
    const t = this.time();
    let light = t.ambient + lambert * t.strength * 0.9;
    if (shadowed) light *= 1 - Math.min(0.7, r.shadowStrength * 0.9);
    return Math.max(0.22, Math.min(1.25, light)) * FACE_SHADE[face];
  }

  /** Top faces the sun cannot reach, for this recipe's shadow strength. */
  shadowsFor(r, sunDir) {
    const key = `${this.timeId}|${r.shadowStrength.toFixed(2)}|${r === this.vanilla ? 'v' : 'p'}`;
    const hit = this.shadowCache.get(key);
    if (hit) return hit;
    const set = new Set();
    if (sunDir[1] > 0.06 && r.shadowStrength > 0) {
      for (const block of WORLD.blocks) {
        if (WORLD.kinds.get(`${block.x},${block.y + 1},${block.z}`)) continue;
        if (block.kind === 'water') continue;
        for (let t = 0.8; t < 7; t += 0.7) {
          const sx = Math.round(block.x + 0.5 + sunDir[0] * t);
          const sy = Math.round(block.y + 1.2 + sunDir[1] * t);
          const sz = Math.round(block.z + 0.5 + sunDir[2] * t);
          if (sy <= block.y + 1) continue;
          const kind = WORLD.kinds.get(`${sx},${sy},${sz}`);
          if (kind && kind !== 'water') { set.add(`${block.x},${block.y},${block.z}`); break; }
        }
      }
    }
    this.shadowCache.set(key, set);
    return set;
  }

  // ------------------------------------------------------------ drawing

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = this.time();
    const sun = this.sunState();
    let sunColour = mixC(hexToRgb(t.sun), hexToRgb(this.recipe.sunTintColour), this.recipe.sunTintStrength);
    if (this.compare) sunColour = mixC(hexToRgb(t.sun), hexToRgb(this.vanilla.sunTintColour), this.vanilla.sunTintStrength);

    const fog = hexToRgb(this.recipe.fogTintColour);
    const skyTop = mixC(hexToRgb(t.sky[0]), fog, this.recipe.fogTintStrength * 0.3);
    const skyLow = mixC(hexToRgb(t.sky[1]), fog, this.recipe.fogTintStrength * 0.5);
    const sky = ctx.createLinearGradient(0, 0, 0, this.height);
    sky.addColorStop(0, css(skyTop));
    sky.addColorStop(1, css(skyLow));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.width, this.height);

    // Sun or moon with a soft bloom.
    const sunX = this.width * 0.76;
    const sunY = this.height * 0.24 - (t.elevation / 90) * this.height * 0.1;
    const radius = Math.max(this.width, this.height) * 0.55;
    const bloom = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, radius);
    bloom.addColorStop(0, css(sunColour, t.id === 'night' ? 0.28 : 0.5));
    bloom.addColorStop(0.3, css(sunColour, t.id === 'night' ? 0.07 : 0.14));
    bloom.addColorStop(1, css(sunColour, 0));
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.fillStyle = css(t.id === 'night' ? hexToRgb('#e4edff') : sunColour, 0.92);
    ctx.beginPath();
    ctx.arc(sunX, sunY, Math.max(6, this.width * 0.012), 0, Math.PI * 2);
    ctx.fill();

    if (this.compare) {
      const half = Math.floor(this.width / 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, half, this.height);
      ctx.clip();
      this.drawWorld(this.vanilla, sun.dir);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(half, 0, this.width, this.height);
      ctx.clip();
      this.drawWorld(this.recipe, sun.dir);
      ctx.restore();
      ctx.strokeStyle = 'rgba(139,232,218,.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(half + 0.5, 0);
      ctx.lineTo(half + 0.5, this.height);
      ctx.stroke();
      this.label('VANILLA', 12, 20, ctx);
      this.label('YOUR PACK', this.width - 12, 20, ctx, 'right');
    } else {
      this.drawWorld(this.recipe, sun.dir);
    }

    if (this.recipe.shaftStrength > 0) {
      const haze = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, radius * 1.3);
      haze.addColorStop(0, css(sunColour, 0.15 * this.recipe.shaftStrength));
      haze.addColorStop(1, css(sunColour, 0));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }
  }

  drawWorld(r, sunDir) {
    const ctx = this.ctx;
    const cam = this.camera();
    const shadows = this.shadowsFor(r, sunDir);
    const glow = r.glowStrength + (r.pulseAmount ? r.pulseAmount * (0.5 + 0.5 * Math.sin(this.clock * r.pulseSpeed * 2)) : 0);
    const fogColour = mixC(hexToRgb(r.fogTintColour), hexToRgb(this.time().sky[1]), 0.4);
    const items = [];

    for (const block of WORLD.blocks) {
      for (const face of Object.keys(FACE_CORNERS)) {
        const n = FACE_NORMAL[face];
        const view = cam.normal(n[0], n[1], n[2]);
        if (view.z >= -0.02) continue;
        const neighbour = WORLD.kinds.get(`${block.x + n[0]},${block.y + n[1]},${block.z + n[2]}`);
        if (neighbour && neighbour !== 'water') continue;
        if (neighbour === 'water' && face !== 'top') continue;
        const pts = FACE_CORNERS[face].map((c) => cam.project(block.x + c[0], block.y + c[1], block.z + c[2]));
        items.push({
          type: 'face',
          depth: (pts[0].depth + pts[1].depth + pts[2].depth) / 3,
          pts,
          block,
          face,
          shadowed: face === 'top' && shadows.has(`${block.x},${block.y},${block.z}`),
        });
      }
    }

    for (const plant of WORLD.plants) {
      const base = cam.project(plant.x + 0.5, plant.y, plant.z + 0.5);
      const top = cam.project(plant.x + 0.5, plant.y + 1.15, plant.z + 0.5);
      items.push({ type: 'plant', depth: base.depth, base, top, plant });
    }

    items.sort((a, b) => b.depth - a.depth);
    const scale = cam.scale;

    for (const item of items) {
      if (item.type === 'plant') {
        const image = this.plantTexture(r, item.plant.id, 0.9 + (this.time().ambient - 0.5) * 0.5);
        if (!image) continue;
        const w = scale * 0.7;
        const h = Math.min(scale * 0.95, Math.max(scale * 0.45, item.base.y - item.top.y));
        const sway = r.plantSway
          ? Math.sin(this.clock * r.swaySpeed * 2 + item.plant.x * 0.7 + item.plant.z * 0.9) * r.plantSway * scale * 3
          : 0;
        ctx.save();
        ctx.globalAlpha = 0.97;
        ctx.drawImage(image, item.base.x - w / 2 + sway, item.base.y - h, w, h);
        ctx.restore();
        continue;
      }

      const { block, face, pts } = item;
      const light = this.shadeFor(r, face, sunDir, item.shadowed);
      const spec = BLOCKS[block.kind];
      const image = this.blockTexture(r, block.kind, face, light, spec.emissive ? glow : 0);
      if (!image) continue;

      const [p0, p1, p3] = pts;
      const wave = block.kind === 'water' && r.waterHeight
        ? Math.sin(this.clock * r.waveSpeed * 1.7 + block.x * 0.9 + block.z * 0.6) * r.waterHeight * scale
        : 0;
      const ax = p0.x, ay = p0.y + wave;
      const bx = p1.x, by = p1.y + wave;
      const cx = p3.x, cy = p3.y + wave;
      const ux = bx - ax, uy = by - ay, vx = cx - ax, vy = cy - ay;
      const lu = Math.hypot(ux, uy) || 1;
      const lv = Math.hypot(vx, vy) || 1;
      // A hair of overlap so neighbouring textures never show background seams.
      const eu = 1 + 0.9 / lu, ev = 1 + 0.9 / lv;
      const ox = -(ux / lu) * 0.45 - (vx / lv) * 0.45;
      const oy = -(uy / lu) * 0.45 - (vy / lv) * 0.45;

      ctx.save();
      ctx.globalAlpha = block.kind === 'water' ? 0.93 : 1;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.transform((ux * eu) / BAKE, (uy * eu) / BAKE, (vx * ev) / BAKE, (vy * ev) / BAKE, ax + ox, ay + oy);
      ctx.drawImage(image, 0, 0, BAKE, BAKE);
      ctx.restore();

      if (block.kind === 'water' && face === 'top') {
        const sheen = 0.02 + 0.02 * Math.sin(this.clock * 1.6 + block.x * 0.8 + block.z * 0.5);
        ctx.save();
        ctx.globalAlpha = Math.max(0, sheen + r.waterStrength * 0.04);
        ctx.fillStyle = '#cdefff';
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx + vx, by + vy);
        ctx.lineTo(cx, cy);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Fog over the face, in screen space.
      const fogT = this.fogFor(r, item.depth);
      if (fogT > 0.02) {
        ctx.save();
        // Water already reads as distance, so it takes less fog than the land.
        ctx.globalAlpha = Math.min(0.7, fogT * (block.kind === 'water' ? 0.45 : 1));
        ctx.fillStyle = css(fogColour);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx + vx, by + vy);
        ctx.lineTo(cx, cy);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (spec.emissive && glow > 0.15) {
        const mx = (ax + bx + bx + vx + cx) / 4;
        const my = (ay + by + by + vy + cy) / 4;
        const rad = scale * 1.6;
        const halo = ctx.createRadialGradient(mx, my, 0, mx, my, rad);
        halo.addColorStop(0, css([1, 0.7, 0.32], Math.min(0.4, 0.1 + glow * 0.12)));
        halo.addColorStop(1, css([1, 0.7, 0.32], 0));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = halo;
        ctx.fillRect(mx - rad, my - rad, rad * 2, rad * 2);
        ctx.restore();
      }
    }
  }

  fogFor(r, depth) {
    // Depth runs roughly -SIZE..SIZE; only the far half picks up haze, and the
    // fog control scales it rather than flattening the whole island.
    const norm = Math.min(1, Math.max(0, (depth + SIZE * 0.25) / (SIZE * 1.1)));
    return Math.pow(norm, 1.7) * Math.min(0.55, 0.08 + r.fogStrength * 0.3);
  }

  label(text, x, y, ctx, align = 'left') {
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = align;
    ctx.fillStyle = 'rgba(232,237,245,.62)';
    ctx.fillText(text, x, y);
    ctx.restore();
  }
}

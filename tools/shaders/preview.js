// Shader Studio world preview.
//
// A small software renderer for a Bloxd island: real default-pack block
// textures, a perspective camera you can orbit, a sky that follows the time of
// day, soft cast shadows probed from the sun direction, glowing blocks, water
// that moves, and a before/after split against plain Bloxd.
//
// Everything is Canvas 2D so the page needs no WebGPU and no dependencies, and
// the same recipe that paints this world is what the generator writes to WGSL.
import {getTexture, preloadTextures} from '../../assets/textures.js';
import {DEFAULT_RECIPE} from './model.js';

const SIZE = 19;
const MID = (SIZE - 1) / 2;
const WATER_LEVEL = 3;
const BAKE = 64;

const GRASS = 4, DIRT = 2, SAND = 5, STONE = 28, SNOW = 8, LOG = 9, LEAVES = 102;
const WATER = 126, COAL = 40, MAGMA = 471, GRAVEL = 7;
const PLANTS = [152, 151, 153, 161, 314];

export const TIMES = [
  {
    id: 'dawn', label: 'Dawn', elevation: 13, azimuth: 104, colour: '#ffb285',
    ambient: 0.3, strength: 0.5, exposure: 1.0, stars: 0.18,
    blockTint: {colour: '#a1799b', amount: 0.3},
    sky: {top: '#101c33', mid: '#5f4a66', low: '#f2a177', cloud: '#bb7a86'},
  },
  {
    id: 'midday', label: 'Midday', elevation: 61, azimuth: 152, colour: '#fff4dd',
    ambient: 0.44, strength: 0.58, exposure: 1.0, stars: 0,
    sky: {top: '#2a6cae', mid: '#79abd6', low: '#d3e6f1', cloud: '#f4f9ff'},
  },
  {
    id: 'sunset', label: 'Sunset', elevation: 9, azimuth: 251, colour: '#ff9350',
    ambient: 0.3, strength: 0.55, exposure: 1.02, stars: 0.3,
    blockTint: {colour: '#c9784b', amount: 0.42},
    sky: {top: '#191a3a', mid: '#8a3d5a', low: '#ffa15e', cloud: '#c4685f'},
  },
  {
    id: 'night', label: 'Night', elevation: -32, azimuth: 298, colour: '#a8c6ff',
    ambient: 0.18, strength: 0.13, exposure: 1.0, stars: 1,
    blockTint: {colour: '#4a6ba8', amount: 0.42},
    sky: {top: '#040711', mid: '#0b1529', low: '#1b2d4d', cloud: '#2a3a58'},
  },
];

export const timeById = (id) => TIMES.find((t) => t.id === id) || TIMES[1];

/* ------------------------------------------------------------------ maths */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => clamp(v, 0, 1);
const mix = (a, b, t) => a + (b - a) * t;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function hexToRgb(hex) {
  const h = /^#?([\da-f]{6})$/i.exec(hex || '') ? hex.replace('#', '') : 'ffffff';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
const rgba = (rgb, a = 1) => `rgba(${rgb.map((v) => Math.round(clamp(v, 0, 255))).join(',')},${a})`;
const mixRgb = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** Stable pseudo-random numbers, so the island and the stars never change. */
function rnd(x, z, s = 0) {
  let h = Math.imul((x | 0) + 971, 374761393) ^ Math.imul((z | 0) + 5711, 668265263) ^ Math.imul(s + 13, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise2(x, z, s = 0) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const fx = x - xi, fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = rnd(xi, zi, s), b = rnd(xi + 1, zi, s);
  const c = rnd(xi, zi + 1, s), d = rnd(xi + 1, zi + 1, s);
  return mix(mix(a, b, sx), mix(c, d, sx), sz);
}

/* ------------------------------------------------------------------ world */

// Six faces of a unit block: corners go top-left, top-right, bottom-right,
// bottom-left as seen from outside, so the texture lands the right way up.
const FACES = {
  top:    {n: [0, 1, 0],  c: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]], shade: 1, i: 0},
  south:  {n: [0, 0, 1],  c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.9, i: 1},
  north:  {n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.94, i: 2},
  east:   {n: [1, 0, 0],  c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.84, i: 3},
  west:   {n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.8, i: 4},
  bottom: {n: [0, -1, 0], c: [[0, 0, 1], [1, 0, 1], [1, 0, 0], [0, 0, 0]], shade: 0.5, i: 5},
};
const FACE_LIST = Object.values(FACES);
const DIRS = FACE_LIST.map((f) => f.n);
const key = (x, y, z) => `${x},${y},${z}`;

const LAKE = {x: 12.7, z: 12.3, r: 2.85};
const PEAK = {x: 6.4, z: 5.2, r: 5.0};

function columnAt(x, z) {
  const dx = x - MID, dz = z - MID;
  const r = Math.hypot(dx, dz);
  if (r > 9.15) return null;
  const edge = clamp01((9.15 - r) / 2.6);
  let h = 4 + (noise2(x * 0.5, z * 0.5, 3) - 0.5) * 1.5;
  h = 2.6 + (h - 2.6) * (0.45 + edge * 0.55);
  const mp = Math.hypot(x - PEAK.x, z - PEAK.z) / PEAK.r;
  if (mp < 1) h += Math.pow(1 - mp, 1.15) * 7.8;
  const lp = Math.hypot(x - LAKE.x, z - LAKE.z) / LAKE.r;
  if (lp < 1.18) h -= Math.pow(Math.max(0, 1.18 - lp), 1.1) * 7.4;
  // Keep the ground whole: only the lake basin and the very rim dip down.
  if (lp > 1.2) h = Math.max(h, r < 7.6 ? 3 : 2);
  return {h: Math.max(0, Math.round(h)), lake: lp};
}

export function buildWorld() {
  const blocks = [];
  const solids = new Set();
  const trees = [];
  const columns = new Map();

  for (let z = 0; z < SIZE; z++) {
    for (let x = 0; x < SIZE; x++) {
      const col = columnAt(x, z);
      if (!col || col.h <= 0) {
        if (col && col.lake < 1) columns.set(key(x, 0, z), {water: true, h: 0, lake: col.lake});
        continue;
      }
      columns.set(key(x, 0, z), col);
    }
  }

  const topId = (h, lake) => {
    if (h >= 10) return SNOW;
    if (h >= 7) return STONE;
    if (lake < 1.28 && h <= 3) return SAND;
    if (h <= 2) return SAND;
    return GRASS;
  };

  for (const [k, col] of columns) {
    const [x] = k.split(',').map(Number);
    const z = Number(k.split(',')[2]);
    if (col.water) {
      for (let y = 0; y < WATER_LEVEL; y++) {
        const b = {x, y, z, id: WATER, kind: 'water', water: true};
        blocks.push(b);
      }
      continue;
    }
    const h = col.h;
    const id = topId(h, col.lake);
    const sandy = id === SAND;
    for (let y = 0; y < h; y++) {
      let bid = id;
      if (y < h - 1) {
        if (h >= 9) bid = y >= h - 2 ? GRAVEL : STONE;
        else if (sandy) bid = SAND;
        else bid = y === h - 2 ? DIRT : (h >= 7 ? STONE : DIRT);
      }
      // A seam of ore in the mountain sides, and magma down in the cracks.
      if (bid === STONE && y < h - 2) {
        const r = rnd(x * 7 + y, z * 13 + y, 5);
        if (r > 0.93) bid = COAL;
        else if (r < 0.02 && y < h - 3 && h >= 9) bid = MAGMA;
      }
      const b = {x, y, z, id: bid, kind: 'cube'};
      blocks.push(b);
      solids.add(key(x, y, z));
      if (bid === GRASS && y === h - 1) trees.push({x, z, h});
    }
  }

  // Trees: a trunk and a two-tier canopy, placed by hand so nothing floats.
  const TREE_SPOTS = [[4, 11], [12, 8], [9, 13]];
  for (const [tx, tz] of TREE_SPOTS) {
    const col = columns.get(key(tx, 0, tz));
    if (!col || col.water || col.h < 4) continue;
    const top = col.h;
    const trunk = 3 + Math.round(rnd(tx, tz, 9) * 1.4);
    for (let i = 0; i < trunk; i++) {
      const y = top + i;
      if (solids.has(key(tx, y, tz))) continue;
      blocks.push({x: tx, y, z: tz, id: LOG, kind: 'cube'});
      solids.add(key(tx, y, tz));
    }
    const cy = top + trunk;
    for (let ly = -1; ly <= 2; ly++) {
      const rad = ly === 2 ? 0 : 1;
      for (let lz = -rad; lz <= rad; lz++) {
        for (let lx = -rad; lx <= rad; lx++) {
          if (Math.abs(lx) === rad && Math.abs(lz) === rad && ly !== -1) continue;

          const bx = tx + lx, by = cy + ly, bz = tz + lz;
          if (solids.has(key(bx, by, bz))) continue;
          blocks.push({x: bx, y: by, z: bz, id: LEAVES, kind: 'leaves'});
          solids.add(key(bx, by, bz));
        }
      }
    }
  }

  // Plants stand on grass, not on the sand or the stone.
  for (const b of blocks) {
    if (b.kind !== 'cube' || b.id !== GRASS) continue;
    if (solids.has(key(b.x, b.y + 1, b.z))) continue;
    const r = rnd(b.x, b.z, 21);
    if (r > 0.74) {
      b.plant = PLANTS[Math.floor(rnd(b.x, b.z, 33) * PLANTS.length)];
      b.sway = rnd(b.x, b.z, 7) * 6.28;
    }
  }

  // Where a face can be seen: a neighbour of the same cell hides it.
  for (const b of blocks) {
    let open = 0;
    for (let i = 0; i < DIRS.length; i++) {
      const d = DIRS[i];
      const nb = key(b.x + d[0], b.y + d[1], b.z + d[2]);
      if (!solids.has(nb)) open |= 1 << i;
    }
    b.open = open;
    b.colour = b.id;
  }

  const tops = new Map();
  for (const b of blocks) {
    if (b.kind !== 'cube') continue;
    const k = `${b.x},${b.z}`;
    tops.set(k, Math.max(tops.get(k) ?? -1, b.y));
  }
  return {blocks, solids, tops, centre: [MID + 0.5, 3.2, MID + 0.5]};
}

export const WORLD = buildWorld();

/* ------------------------------------------------------------- materials */

const MATERIAL = [
  {match: [LEAVES, GRASS], tint: 'vegetationTint', strength: 'vegetationStrength'},
  {match: [DIRT], tint: 'dirtTint', strength: 'dirtStrength'},
  {match: [SAND], tint: 'sandTint', strength: 'sandStrength'},
  {match: [STONE, SNOW, COAL, GRAVEL, MAGMA], tint: 'rockTint', strength: 'rockStrength'},
];
const EMISSIVE = new Set([MAGMA]);

function recipeRgb(recipe, id) {
  return hexToRgb(recipe[id] || '#ffffff');
}

/* ------------------------------------------------------------- the studio */

export class ShaderPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', {alpha: false});
    this.recipe = DEFAULT_RECIPE;
    this.vanillaRecipe = DEFAULT_RECIPE;
    this.compare = 'off';
    this.split = 0.56;
    this.timeId = 'midday';
    this.yaw = 0.9;
    this.pitch = 0.62;
    this.zoom = 1;
    this.targetYaw = this.yaw;
    this.targetPitch = this.pitch;
    this.targetZoom = 1;
    this.clock = 0;
    this.running = false;
    this.ready = false;
    this.bakes = new Map();
    this.shadows = new Map();
    this.vanilla = null;
    this.vanillaKey = '';
    this.stats = {faces: 0, fps: 0};
    this.onReady = null;
    this.pointer = null;
    this.frame = 0;
    this.lastTime = 0;
    this.fps = 60;
    this._tick = this._tick.bind(this);
    this.resize();
    this.bindInput();
  }

  /* -- lifecycle -------------------------------------------------------- */

  async load() {
    const ids = new Set([GRASS, DIRT, SAND, STONE, SNOW, LOG, LEAVES, WATER, COAL, MAGMA, GRAVEL, ...PLANTS]);
    await preloadTextures([...ids], {sides: true});
    this.ready = true;
    if (this.onReady) this.onReady();
    this.draw();
    return this;
  }

  setRecipe(recipe) {
    this.recipe = recipe;
    this.draw();
  }

  setVanilla(recipe) {
    this.vanillaRecipe = recipe;
    this.vanillaKey = '';
    this.draw();
  }

  setCompare(on) {
    this.compare = on ? 'split' : 'off';
    this.draw();
  }

  setSplit(v) {
    this.split = clamp(v, 0.08, 0.92);
    this.draw();
  }

  setTimeOfDay(id) {
    this.timeId = timeById(id).id;
    this.shadows.clear();
    this.vanillaKey = '';
    this.draw();
  }

  resetView() {
    this.targetYaw = 0.9;
    this.targetPitch = 0.6;
    this.targetZoom = 1;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.vanillaKey = '';
    }
    this.dpr = dpr;
    this.width = w;
    this.height = h;
    this.draw();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.frame);
  }

  _tick(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.clock += dt;
    this.fps = mix(this.fps, 1 / dt, 0.08);
    this.stats.fps = Math.round(this.fps);
    const ease = 1 - Math.pow(0.001, dt);
    this.yaw = mix(this.yaw, this.targetYaw, ease);
    this.pitch = mix(this.pitch, this.targetPitch, ease);
    this.zoom = mix(this.zoom, this.targetZoom, ease);
    this.draw();
    this.frame = requestAnimationFrame(this._tick);
  }

  /* -- input ------------------------------------------------------------ */

  bindInput() {
    const c = this.canvas;
    const points = new Map();
    let pinch = 0;

    const down = (e) => {
      c.setPointerCapture?.(e.pointerId);
      points.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (points.size === 2) {
        const [a, b] = [...points.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
      this.pointer = {x: e.clientX, y: e.clientY, moved: false};
    };
    const move = (e) => {
      if (!points.has(e.pointerId)) return;
      points.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (points.size === 2) {
        const [a, b] = [...points.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.targetZoom = clamp(this.targetZoom * (pinch / d), 0.55, 2.2);
        pinch = d;
        return;
      }
      if (!this.pointer) return;
      const dx = e.clientX - this.pointer.x;
      const dy = e.clientY - this.pointer.y;
      this.pointer = {x: e.clientX, y: e.clientY, moved: true};
      this.targetYaw -= dx * 0.008;
      this.targetPitch = clamp(this.targetPitch + dy * 0.006, 0.12, 1.24);
    };
    const up = (e) => {
      points.delete(e.pointerId);
      if (points.size < 2) pinch = 0;
      this.pointer = null;
    };
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.targetZoom = clamp(this.targetZoom * (1 + Math.sign(e.deltaY) * 0.09), 0.55, 2.2);
    }, {passive: false});
    c.addEventListener('dblclick', () => this.resetView());
  }

  /* -- camera ----------------------------------------------------------- */

  camera() {
    const dist = SIZE * 1.72 * this.zoom;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const target = [MID + 0.5, WATER_LEVEL + 2.2, MID + 0.5];
    const offset = [Math.sin(this.yaw) * cp * dist, sp * dist, Math.cos(this.yaw) * cp * dist];
    const eye = add(target, offset);
    const forward = norm(sub(target, eye));
    const right = norm(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const focal = (this.height * 0.5) / Math.tan(0.34);
    return {eye, forward, right, up, focal, target};
  }

  project(p, cam) {
    const v = sub(p, cam.eye);
    const z = dot(v, cam.forward);
    if (z < 0.2) return null;
    return [
      this.width * 0.5 + (dot(v, cam.right) * cam.focal) / z,
      this.height * 0.5 - (dot(v, cam.up) * cam.focal) / z,
      z,
    ];
  }

  sunState() {
    const t = timeById(this.timeId);
    const el = (t.elevation * Math.PI) / 180;
    const az = (t.azimuth * Math.PI) / 180;
    const dir = norm([Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)]);
    const light = t.elevation > 0 ? dir : mul(dir, -1);
    return {time: t, dir: light, sunDir: dir, below: t.elevation <= 0};
  }

  /* -- shadows ---------------------------------------------------------- */

  shadowsFor(sun) {
    const cacheKey = `${this.timeId}|${sun.dir.map((v) => v.toFixed(2)).join()}`;
    if (this.shadows.has(cacheKey)) return this.shadows.get(cacheKey);
    const {solids} = WORLD;
    const set = new Map();
    const jitter = [[0, 0, 0], [0.34, 0, 0.22], [-0.3, 0, -0.26]];
    for (const b of WORLD.blocks) {
      if (b.kind === 'water') continue;
      let blocked = 0;
      for (const j of jitter) {
        let hit = false;
        for (let s = 1; s <= 22 && !hit; s++) {
          const p = [
            b.x + 0.5 + j[0] + sun.dir[0] * s * 0.62,
            b.y + 0.92 + j[1] + sun.dir[1] * s * 0.62,
            b.z + 0.5 + j[2] + sun.dir[2] * s * 0.62,
          ];
          const k = `${Math.floor(p[0])},${Math.floor(p[1])},${Math.floor(p[2])}`;
          if (solids.has(k)) hit = true;
        }
        if (hit) blocked++;
      }
      set.set(key(b.x, b.y, b.z), blocked / jitter.length);
    }
    this.shadows.set(cacheKey, set);
    return set;
  }

  /* -- texture baking --------------------------------------------------- */

  bake(id, face, opts) {
    const {sat, bright, tint, tintAmt, tone, glow, fog, fogAmt} = opts;
    const k = `${id}|${face}|${sat.toFixed(2)}|${bright.toFixed(2)}|${tint}|${tintAmt.toFixed(2)}|${tone.toFixed(3)}|${glow.toFixed(2)}|${fog}|${fogAmt.toFixed(2)}`;
    const cached = this.bakes.get(k);
    if (cached !== undefined) return cached;
    const img = getTexture(id, face);
    if (!img) return null;
    const cv = document.createElement('canvas');
    cv.width = BAKE;
    cv.height = BAKE;
    const g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.filter = `saturate(${sat.toFixed(2)}) brightness(${bright.toFixed(2)})`;
    g.drawImage(img, 0, 0, BAKE, BAKE);
    g.filter = 'none';
    g.globalCompositeOperation = 'source-atop';
    if (tintAmt > 0.004) {
      g.globalAlpha = clamp01(tintAmt);
      g.fillStyle = tint;
      g.fillRect(0, 0, BAKE, BAKE);
    }
    if (fogAmt > 0.004) {
      g.globalAlpha = clamp01(fogAmt);
      g.fillStyle = fog;
      g.fillRect(0, 0, BAKE, BAKE);
    }
    if (tone < 0.999) {
      g.globalAlpha = 1 - tone;
      g.fillStyle = '#000';
      g.fillRect(0, 0, BAKE, BAKE);
    } else if (tone > 1.001) {
      g.globalAlpha = Math.min(0.55, tone - 1);
      g.fillStyle = '#fff';
      g.fillRect(0, 0, BAKE, BAKE);
    }
    if (glow > 0.001) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = clamp01(glow) * 0.55;
      g.fillStyle = '#ffc063';
      g.fillRect(0, 0, BAKE, BAKE);
    }
    if (this.bakes.size > 1400) this.bakes.clear();
    this.bakes.set(k, cv);
    return cv;
  }

  /* -- drawing ---------------------------------------------------------- */

  draw() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const W = this.width, H = this.height;
    if (!W || !H) return;
    this.clock = this.clock || 0;
    if (this.compare === 'split') {
      this.renderVanilla();
      this.render(ctx, this.recipe, W, H);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W * this.split, H);
      ctx.clip();
      ctx.drawImage(this.vanilla, 0, 0, W, H);
      ctx.restore();
      this.drawSplit(ctx, W, H);
    } else {
      this.render(ctx, this.recipe, W, H);
    }
  }

  renderVanilla() {
    const k = `${this.timeId}|${this.yaw.toFixed(2)}|${this.pitch.toFixed(2)}|${this.zoom.toFixed(2)}|${this.width}x${this.height}`;
    if (this.vanillaKey === k && this.vanilla) return;
    if (!this.vanilla || this.vanilla.width !== this.width || this.vanilla.height !== this.height) {
      this.vanilla = document.createElement('canvas');
      this.vanilla.width = this.width;
      this.vanilla.height = this.height;
    }
    const g = this.vanilla.getContext('2d');
    this.render(g, this.vanillaRecipe, this.width, this.height);
    this.vanillaKey = k;
  }

  drawSplit(ctx, W, H) {
    const x = W * this.split;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = Math.max(1, this.dpr);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
    const r = 15 * this.dpr;
    ctx.beginPath();
    ctx.arc(x, H * 0.5, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(11,14,19,.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.8)';
    ctx.stroke();
    ctx.fillStyle = '#eaf2ff';
    ctx.font = `${Math.round(11 * this.dpr)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('◀ ▶', x, H * 0.5);
    ctx.restore();
  }

  render(ctx, recipe, W, H) {
    const cam = this.camera();
    const sun = this.sunState();
    const t = timeById(this.timeId);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    this.paintSky(ctx, W, H, cam, sun, t);
    const faces = this.collect(cam, recipe, sun);
    this.stats.faces = faces.length;
    this.paintFaces(ctx, faces, cam, recipe, t);
    this.paintBloom(ctx, faces, recipe);
    this.paintPost(ctx, W, H, recipe, t);
  }

  paintSky(ctx, W, H, cam, sun, t) {
    const sky = t.sky;
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.92);
    g.addColorStop(0, sky.top);
    g.addColorStop(0.52, sky.mid);
    g.addColorStop(0.86, sky.low);
    g.addColorStop(1, sky.low);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Stars are laid out in screen space with a yaw offset, so orbiting slides
    // them across the sky instead of losing them above the frame.
    if (t.stars > 0.02) {
      const wrap = (v, m) => ((v % m) + m) % m;
      for (let i = 0; i < 180; i++) {
        const sx = wrap(rnd(i, 3, 1) * W + this.yaw * 90 * this.dpr, W);
        const sy = Math.pow(rnd(i, 7, 2), 1.5) * H * 0.72;
        const twinkle = 0.55 + 0.45 * Math.sin(this.clock * 1.7 + i * 2.1);
        const size = (0.7 + rnd(i, 11, 3) * 1.6) * this.dpr;
        ctx.globalAlpha = t.stars * twinkle * 0.95;
        ctx.fillStyle = i % 6 === 0 ? '#cddfff' : '#ffffff';
        ctx.beginPath();
        ctx.arc(sx, sy, size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // The sun, or the moon opposite it, rides across the top of the sky with the
    // camera yaw so the light source always has something to point at.
    const azRad = (t.azimuth * Math.PI) / 180;
    const azRel = Math.atan2(Math.sin(azRad - this.yaw), Math.cos(azRad - this.yaw));
    if (sun.below || Math.abs(azRel) < 1.55) {
      const r = (sun.below ? 15 : 20) * this.dpr;
      const dx = sun.below ? W * (0.76 + Math.sin(this.yaw) * 0.06) : W * (0.5 + Math.sin(azRel) * 0.44);
      const dy = H * (sun.below ? 0.12 : 0.11);
      const halo = ctx.createRadialGradient(dx, dy, r * 0.4, dx, dy, r * 9);
      halo.addColorStop(0, rgba(hexToRgb(t.colour), sun.below ? 0.3 : 0.55));
      halo.addColorStop(0.35, rgba(hexToRgb(t.colour), 0.13));
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(dx - r * 9, dy - r * 9, r * 18, r * 18);
      ctx.beginPath();
      ctx.arc(dx, dy, r, 0, Math.PI * 2);
      ctx.fillStyle = sun.below ? '#e8f0ff' : '#fff8e6';
      ctx.fill();
      if (sun.below) {
        ctx.globalAlpha = 0.32;
        ctx.beginPath();
        ctx.arc(dx - r * 0.35, dy - r * 0.3, r * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(dx + r * 0.4, dy + r * 0.15, r * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c9d8f0';
        ctx.globalAlpha = 1;
      }
    }

    // Slow clouds: soft ellipses that drift and never repeat within a minute.
    const cloudRgb = hexToRgb(sky.cloud);
    for (let i = 0; i < 7; i++) {
      const base = rnd(i, 5, 4);
      const y = H * (0.08 + base * 0.36);
      const drift = (this.clock * (6 + base * 10) * this.dpr) % (W + 600) - 300;
      const x = (W * (0.08 + rnd(i, 9, 5) * 0.9) + drift) % (W + 400) - 200;
      const rx = (90 + base * 150) * this.dpr;
      const ry = rx * (0.16 + base * 0.08);
      const cg = ctx.createRadialGradient(x, y, 0, x, y, rx);
      cg.addColorStop(0, rgba(cloudRgb, 0.16 * (0.4 + base)));
      cg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cg;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // A band of haze where the sky meets the horizon.
    const haze = ctx.createLinearGradient(0, H * 0.58, 0, H);
    haze.addColorStop(0, rgba(hexToRgb(sky.low), 0));
    haze.addColorStop(1, rgba(hexToRgb(sky.low), 0.55));
    ctx.fillStyle = haze;
    ctx.fillRect(0, H * 0.58, W, H * 0.42);

    // The island floats: a soft shadow far below it grounds the picture.
    const ground = this.project([MID + 0.5, -2.4, MID + 0.5], cam);
    if (ground) {
      const rx = W * 0.42;
      const rg = ctx.createRadialGradient(ground[0], ground[1], 0, ground[0], ground[1], rx);
      rg.addColorStop(0, 'rgba(6,9,16,.34)');
      rg.addColorStop(1, 'rgba(6,9,16,0)');
      ctx.fillStyle = rg;
      ctx.save();
      ctx.translate(ground[0], ground[1]);
      ctx.scale(1, 0.22);
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /** Every visible face, sprite and water surface, sorted back to front. */
  collect(cam, recipe, sun) {
    const out = [];
    const shadow = this.shadowsFor(sun);
    const t = timeById(this.timeId);
    const veg = recipeRgb(recipe, 'vegetationTint');
    const tintCol = recipeRgb(recipe, 'tintColour');
    const tintAmt = recipe.tintStrength;
    const exposure = t.exposure + (recipe.brightness - 1) * 0.55;
    const sat = recipe.saturation;
    const fogRgb = hexToRgb(recipe.fogTintStrength > 0.01 ? recipe.fogTintColour : t.sky.low);
    const fogHex = `#${fogRgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
    const glowStrength = recipe.glowStrength;
    const pulse = recipe.pulseAmount > 0
      ? 1 + Math.sin(this.clock * recipe.pulseSpeed * 2.2) * recipe.pulseAmount * 0.45
      : 1;
    const shadowStrength = recipe.shadowStrength;
    const centre = WORLD.centre;
    const fogScale = 0.5 * recipe.fogStrength;

    for (const b of WORLD.blocks) {
      const base = key(b.x, b.y, b.z);
      const rim = clamp01((Math.hypot(b.x - centre[0] + 0.5, b.z - centre[2] + 0.5) - SIZE * 0.2) / (SIZE * 0.34));
      const fogAmt = b.kind === 'water' ? 0 : Math.pow(rim, 2.6) * fogScale;
      const shade = shadow.get(base) ?? 0;
      const occl = clamp01(1 - (WORLD.tops.get(`${b.x},${b.z}`) - b.y) * 0.035);

      if (b.kind === 'water') {
        const topOpen = (b.open & 1) !== 0;
        if (!topOpen && b.y < WATER_LEVEL - 1) continue;
        const quad = (b.y + 1 >= WATER_LEVEL || topOpen) ? FACES.top : null;
        if (!quad) continue;
        const pts = quad.c.map((c) => this.project([b.x + c[0], b.y + c[1], b.z + c[2]], cam));
        if (pts.some((p) => !p)) continue;
        const depth = (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) / 4;
        out.push({
          kind: 'water', pts, depth, face: 'top', id: b.id,
          tone: clamp(0.06 + t.ambient * 1.15 + t.strength * 0.8 * Math.max(0, dot(quad.n, sun.dir)), 0.18, 1.25) * exposure,
        });
        continue;
      }

      if (b.plant) {
        // Plants are upright billboards standing on top of their own block.
        const cx = b.x + 0.5;
        const cz = b.z + 0.5;
        const footY = b.y + 1;
        const foot = this.project([cx, footY, cz], cam);
        const tip = this.project([cx, footY + 1, cz], cam);
        if (foot && tip) {
          const height = foot[1] - tip[1];
          const lightHere = Math.max(0, dot([0.35, 0.9, 0.25], sun.dir));
          const tone = clamp(
            (t.ambient + t.strength * lightHere) * (1 - shade * shadowStrength * 0.8) * occl, 0.2, 1.35,
          ) * exposure;
          out.push({
            kind: 'plant', x: foot[0], y: foot[1], w: height * 0.74, h: height,
            depth: foot[2] - 0.6, id: b.plant, face: 'top', tone,
            sat: recipe.saturation,
            sway: (b.sway || 0) + this.clock * 0.8,
            swayAmt: recipe.plantSway * 90 * this.dpr,
            tint: veg, tintAmt: recipe.vegetationStrength,
          });
        }
      }

      for (const f of FACE_LIST) {
        if (!(b.open & (1 << f.i))) continue;
        const nrm = f.n;
        const centreP = [b.x + 0.5 + nrm[0] * 0.5, b.y + 0.5 + nrm[1] * 0.5, b.z + 0.5 + nrm[2] * 0.5];
        const toCam = sub(cam.eye, centreP);
        if (dot(nrm, toCam) <= 0.001) continue;
        const pts = f.c.map((c) => this.project([b.x + c[0], b.y + c[1], b.z + c[2]], cam));
        if (pts.some((p) => !p)) continue;
        const depth = (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) / 4;
        const lambert = Math.max(0, dot(nrm, sun.dir));
        let light = t.ambient + t.strength * lambert + (f.i === 0 ? 0.06 : 0) + (f.i === 5 ? 0 : 0);
        light *= 1 - shade * shadowStrength * 0.78;
        light *= occl;
        let tint = tintCol;
        let tintAmt2 = tintAmt;
        for (const m of MATERIAL) {
          if (m.match.includes(b.id)) {
            const s = recipe[m.strength] || 0;
            if (s > 0.001) {
              tint = hexToRgb(recipe[m.tint]);
              tintAmt2 = s;
            }
            break;
          }
        }
        if (t.blockTint) {
          tint = mixRgb(tint, hexToRgb(t.blockTint.colour), t.blockTint.amount);
          tintAmt2 = Math.max(tintAmt2, t.blockTint.amount * 0.85);
        }
        const emissive = EMISSIVE.has(b.id);
        const glow = emissive ? clamp01(0.35 + glowStrength * 0.3) * pulse : glowStrength * (emissive ? 0.5 : 0);
        out.push({
          kind: 'cube', pts, depth, id: b.id, face: f.i === 0 ? 'top' : 'side',
          tone: clamp(light, 0.18, 1.18) * exposure,
          tint, tintAmt: tintAmt2, sat, bright: 1, glow,
          fog: fogHex, fogAmt, emissive,
        });
      }
    }
    out.sort((a, b) => b.depth - a.depth);
    return out;
  }

  paintFaces(ctx, faces, cam, recipe, t) {
    const W = this.width, H = this.height;
    const fogRgb = hexToRgb(t.sky.low);
    const waterSheen = this.sheen(t, recipe);

    for (const item of faces) {
      if (item.kind === 'water') {
        this.paintWater(ctx, item, t, recipe, waterSheen);
        continue;
      }
      if (item.kind === 'plant' || item.kind === 'leaf') {
        const img = this.bake(item.id, 'top', {
          sat: item.sat, bright: 1, tint: rgba(item.tint, 1), tintAmt: item.tintAmt || 0,
          tone: item.tone, glow: 0, fog: '#ffffff', fogAmt: 0,
        });
        if (!img) continue;
        const sway = Math.sin(item.sway) * item.swayAmt;
        ctx.save();
        ctx.translate(item.x, item.y);
        ctx.transform(1, 0, sway / item.h, 1, 0, 0);
        ctx.drawImage(img, -item.w / 2, -item.h, item.w, item.h);
        ctx.restore();
        continue;
      }
      const bake = this.bake(item.id, item.face, {
        sat: item.sat, bright: item.bright, tint: rgba(item.tint, 1), tintAmt: item.tintAmt,
        tone: item.tone, glow: item.glow, fog: item.fog, fogAmt: item.fogAmt,
      });
      if (!bake) continue;
      const [p0, p1, p2, p3] = item.pts;
      // Nudge the corners out a hair so neighbouring faces do not show seams.
      const cx = (p0[0] + p1[0] + p2[0] + p3[0]) / 4;
      const cy = (p0[1] + p1[1] + p2[1] + p3[1]) / 4;
      const grow = 0.55 * this.dpr;
      const push = (p) => {
        const dx = p[0] - cx, dy = p[1] - cy;
        const l = Math.hypot(dx, dy) || 1;
        return [p[0] + (dx / l) * grow, p[1] + (dy / l) * grow];
      };
      const a = push(p0), b2 = push(p1), c = push(p3);
      const sx = (b2[0] - a[0]) / BAKE, sy = (b2[1] - a[1]) / BAKE;
      const ux = (c[0] - a[0]) / BAKE, uy = (c[1] - a[1]) / BAKE;
      ctx.save();
      ctx.setTransform(sx, sy, ux, uy, a[0], a[1]);
      ctx.drawImage(bake, 0, 0, BAKE - 0.2, BAKE - 0.2);
      ctx.restore();
    }
    // Fog-ish rim light along the far edge keeps the island from looking pasted on.
    const g = ctx.createLinearGradient(0, H * 0.55, 0, H);
    g.addColorStop(0, rgba(fogRgb, 0));
    g.addColorStop(1, rgba(fogRgb, 0.06 * recipe.fogStrength));
    ctx.fillStyle = g;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);
  }

  paintWater(ctx, item, t, recipe, sheen) {
    const [p0, p1, p2, p3] = item.pts;
    const cx = (p0[0] + p1[0] + p2[0] + p3[0]) / 4;
    const cy = (p0[1] + p1[1] + p2[1] + p3[1]) / 4;
    const push = (p) => {
      const dx = p[0] - cx, dy = p[1] - cy;
      const l = Math.hypot(dx, dy) || 1;
      return [p[0] + (dx / l) * 0.5 * this.dpr, p[1] + (dy / l) * 0.5 * this.dpr];
    };
    const a = push(p0), b2 = push(p1), c = push(p3);
    const sx = (b2[0] - a[0]) / BAKE, sy = (b2[1] - a[1]) / BAKE;
    const ux = (c[0] - a[0]) / BAKE, uy = (c[1] - a[1]) / BAKE;
    const baseTint = hexToRgb(recipe.waterStrength > 0.01 ? recipe.waterTint : '#3fa2d8');
    const dusk = clamp01((0.7 - t.strength) / 0.3) * 0.85;
    const tint = rgba(mixRgb(baseTint, hexToRgb(t.sky.mid), dusk), 1);
    const bake = this.bake(item.id, 'top', {
      sat: 1 + recipe.waterStrength * 0.4, bright: 0.92, tint, tintAmt: 0.62 + recipe.waterStrength * 0.4,
      tone: item.tone, glow: 0, fog: '#ffffff', fogAmt: 0,
    });
    if (!bake) return;
    ctx.save();
    ctx.globalAlpha = 0.94;
    ctx.setTransform(sx, sy, ux, uy, a[0], a[1]);
    ctx.drawImage(bake, 0, 0, BAKE, BAKE);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.06 + recipe.waveHeight * 1.2;
    const drift = (this.clock * (0.6 + recipe.waveSpeed * 0.5)) % 1;
    ctx.translate(0, drift * BAKE * 0.5);
    ctx.drawImage(sheen, 0, 0, BAKE, BAKE);
    ctx.restore();

    // Sun glint on the water.
    const glint = 0.04 + 0.22 * clamp01(Math.sin((t.elevation * Math.PI) / 180) / 0.8);
    if (glint > 0.05) {
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(24, Math.abs(b2[0] - a[0]) * 1.4));
      rg.addColorStop(0, rgba(hexToRgb(t.colour), glint));
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rg;
      ctx.fillRect(cx - 200, cy - 200, 400, 400);
      ctx.restore();
    }
  }

  /** A small canvas of moving highlights that is redrawn a few times a second. */
  sheen(t, recipe) {
    const stamp = Math.floor(this.clock * 6);
    if (this._sheenStamp === stamp && this._sheen) return this._sheen;
    if (!this._sheen) {
      this._sheen = document.createElement('canvas');
      this._sheen.width = BAKE;
      this._sheen.height = BAKE;
    }
    const g = this._sheen.getContext('2d');
    g.clearRect(0, 0, BAKE, BAKE);
    const phase = this.clock * (0.6 + recipe.waveSpeed * 0.7);
    for (let i = 0; i < 9; i++) {
      const y = ((i * 9 + phase * 14) % BAKE + BAKE) % BAKE;
      const a = 0.1 + 0.12 * Math.sin(phase * 1.3 + i);
      g.fillStyle = `rgba(255,255,255,${Math.max(0, a)})`;
      g.fillRect(0, y, BAKE, 1.4);
    }
    this._sheenStamp = stamp;
    return this._sheen;
  }

  paintBloom(ctx, faces, recipe) {
    const glows = [];
    for (const f of faces) {
      if (f.kind !== 'cube' || !f.emissive) continue;
      const cx = (f.pts[0][0] + f.pts[2][0]) / 2;
      const cy = (f.pts[0][1] + f.pts[2][1]) / 2;
      const w = Math.abs(f.pts[1][0] - f.pts[0][0]) + Math.abs(f.pts[3][1] - f.pts[0][1]);
      glows.push([cx, cy, Math.max(18 * this.dpr, w * 1.8)]);
    }
    if (!glows.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const amount = 0.18 + recipe.glowStrength * 0.22;
    for (const [x, y, r] of glows) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,170,80,${clamp01(amount)})`);
      g.addColorStop(0.4, `rgba(255,120,40,${clamp01(amount) * 0.35})`);
      g.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  paintPost(ctx, W, H, recipe, t) {
    // Vignette.
    const vg = ctx.createRadialGradient(W * 0.52, H * 0.48, Math.min(W, H) * 0.32, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(3,6,12,.42)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    // A soft sun wash over the whole frame, so the light colour reaches the page.
    if (t.elevation > -10) {
      const wash = ctx.createLinearGradient(0, 0, W, H);
      wash.addColorStop(0, rgba(hexToRgb(t.colour), 0.05));
      wash.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, W, H);
    }
    if (recipe.pulseAmount > 0.001 && recipe.glowStrength > 0.01) {
      const pulse = 0.02 + recipe.pulseAmount * 0.03 * (0.5 + 0.5 * Math.sin(this.clock * recipe.pulseSpeed * 2.2));
      ctx.fillStyle = `rgba(255,150,70,${pulse.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }
}

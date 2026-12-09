// Canvas preview for Shader Studio.
//
// The studio never compiles WGSL in the browser, so this renders a small
// isometric island with the same recipe applied in JavaScript: the same grade,
// material tints, glow, shadow, fog and water maths the generated shader uses.
// It is an approximation for feedback, not a Bloxd renderer.

import { sanitizeRecipe, hexToRgb, DEFAULT_RECIPE } from './model.js';

const N = 9;            // island size in blocks
const LEVELS = 4;       // tallest column
const DEPTH = 3;        // blocks drawn below the surface

const PALETTE = {
  grass: { top: '#6fbf4a', side: '#7d5b3c', bottom: '#7a5636', flags: ['vegetation', 'dirt'], plant: true },
  dirt: { top: '#8a6a44', side: '#775935', bottom: '#6d5130', flags: ['dirt'] },
  stone: { top: '#8f96a3', side: '#7b828f', bottom: '#6d7481', flags: ['rock'] },
  sand: { top: '#e3d5a1', side: '#d4c48e', bottom: '#c7b782', flags: ['sand'] },
  water: { top: '#3f7fd0', side: '#356fb8', bottom: '#2f64a5', flags: [] },
  glow: { top: '#ff9a45', side: '#e0742c', bottom: '#c46322', flags: ['rock'], emissive: true },
  ore: { top: '#7a6bff', side: '#6557e0', bottom: '#5749c4', flags: ['rock'], emissive: true },
};

// A fixed little island: water in one corner, sand ring, a stone ridge and a
// couple of glowing blocks so every control has something to act on.
function buildScene() {
  const blocks = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let x = 0; x < N; x++) {
    for (let z = 0; z < N; z++) {
      const edge = Math.min(x, z, N - 1 - x, N - 1 - z);
      const ridge = Math.sin(x * 0.9) * 1.1 + Math.cos(z * 0.8) * 0.9 + rand() * 0.8;
      let height = Math.max(0, Math.round(ridge + (edge === 0 ? -1 : 0.6)));
      height = Math.min(height, LEVELS);
      const nearWater = x < 3 && z > N - 4;
      if (nearWater) height = 0;
      let kind;
      if (height === 0) kind = nearWater ? 'water' : 'sand';
      else if (height >= 3) kind = 'stone';
      else if (edge <= 1 && rand() > 0.6) kind = 'sand';
      else kind = 'grass';
      if (kind !== 'water' && rand() > 0.9) kind = 'ore';
      if (kind === 'stone' && rand() > 0.82) kind = 'glow';
      blocks.push({ x, z, height: Math.max(height, 1), kind, plant: kind === 'grass' && rand() > 0.55 });
    }
  }
  return blocks;
}

const SCENE = buildScene();
const SORTED = [...SCENE].sort((a, b) => (a.x + a.z) - (b.x + b.z) || a.x - b.x);

function grade(rgb, r) {
  let c = rgb.map((v) => v * r.brightness);
  const grey = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  c = c.map((v) => grey + (v - grey) * r.saturation);
  const tint = hexToRgb(r.tintColour);
  c = c.map((v, i) => v + (tint[i] - v) * r.tintStrength);
  return c;
}

function material(rgb, flags, r) {
  let c = grade(rgb, r);
  for (const flag of ['vegetation', 'dirt', 'sand', 'rock']) {
    const strength = r[flag + 'Strength'];
    if (!strength || !flags.includes(flag)) continue;
    const tint = hexToRgb(r[flag + 'Tint']);
    c = c.map((v, i) => v + (tint[i] - v) * strength);
  }
  return c;
}

const css = (c, alpha = 1) => `rgba(${c.map((v) => Math.round(Math.min(255, Math.max(0, v * 255)))).join(',')},${alpha})`;
const mixC = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export class ShaderPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.recipe = sanitizeRecipe(DEFAULT_RECIPE);
    this.compare = false;
    this.time = 0;
    this.last = 0;
    this.raf = 0;
    this.running = false;
    this.motion = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this._onResize = () => this.resize();
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(this._onResize);
      this.observer.observe(canvas.parentElement || canvas);
    } else {
      window.addEventListener('resize', this._onResize);
    }
    this.resize();
    this.draw();
  }

  setRecipe(recipe) { this.recipe = sanitizeRecipe(recipe); this.draw(); }
  setCompare(on) { this.compare = !!on; this.draw(); }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, Math.round(rect.width || 480));
    const h = Math.max(200, Math.round(rect.height || 320));
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = w;
    this.height = h;
    this.draw();
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = (ts) => {
      if (!this.running) return;
      const dt = this.last ? Math.min((ts - this.last) / 1000, 0.08) : 0;
      this.last = ts;
      this.time += dt;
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

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    const r = this.recipe;
    ctx.clearRect(0, 0, this.width, this.height);

    // Backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, this.height);
    const fog = hexToRgb(r.fogTintColour);
    const fogMix = r.fogTintStrength * 0.5 + 0.12;
    sky.addColorStop(0, css(mixC([0.055, 0.07, 0.1], fog, 0.12)));
    sky.addColorStop(1, css(mixC([0.02, 0.03, 0.045], fog, fogMix * 0.55)));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.width, this.height);

    const rect = { x: 0, y: 0, w: this.width, h: this.height };
    if (this.compare) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, Math.floor(this.width / 2), this.height);
      ctx.clip();
      this.drawScene(rect, sanitizeRecipe(DEFAULT_RECIPE));
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(Math.floor(this.width / 2), 0, this.width, this.height);
      ctx.clip();
      this.drawScene(rect, r);
      ctx.restore();
      ctx.strokeStyle = 'rgba(139,232,218,.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.floor(this.width / 2) + 0.5, 0);
      ctx.lineTo(Math.floor(this.width / 2) + 0.5, this.height);
      ctx.stroke();
      this.label('VANILLA', 12, 20, ctx);
      this.label('YOUR PACK', this.width - 12, 20, ctx, 'right');
    } else {
      this.drawScene(rect, r);
    }
  }

  label(text, x, y, ctx, align = 'left') {
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = align;
    ctx.letterSpacing = '1px';
    ctx.fillStyle = 'rgba(232,237,245,.55)';
    ctx.fillText(text, x, y);
  }

  drawScene(rect, r) {
    const ctx = this.ctx;
    const tileW = Math.min((rect.w * 0.94) / N, (rect.h * 0.9) / (N / 2 + LEVELS * 0.6));
    const tileH = tileW / 2;
    const blockH = tileW * 0.58;
    const originX = rect.w / 2;
    const originY = rect.h / 2 - (N * tileH) / 2 + blockH * 1.1;
    const shadow = r.shadowStrength;
    const pulse = r.pulseAmount
      ? r.pulseAmount * (0.5 + 0.5 * Math.sin(this.time * r.pulseSpeed * 2.1))
      : 0;
    const glow = r.glowStrength + pulse;
    const fogColour = mixC(hexToRgb(r.fogTintColour), hexToRgb('#0b0e13'), 1 - r.fogTintStrength);
    const sunTint = mixC([1, 1, 1], hexToRgb(r.sunTintColour), r.sunTintStrength);
    const sunTintGain = 1 + (sunTint[0] - 1) * 0.35;

    // Soft contact shadow so the island sits in the sky.
    const centreX = originX, centreY = originY + (N * tileH) / 2;
    const pool = ctx.createRadialGradient(centreX, centreY, tileW * 0.4, centreX, centreY, tileW * N * 0.62);
    pool.addColorStop(0, 'rgba(0,0,0,.42)');
    pool.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(centreX, centreY);
    ctx.scale(1, 0.5);
    ctx.translate(-centreX, -centreY);
    ctx.fillStyle = pool;
    ctx.fillRect(centreX - tileW * N, centreY - tileW * N, tileW * N * 2, tileW * N * 2);
    ctx.restore();

    const project = (x, y, z) => ({
      px: originX + (x - z) * tileW / 2,
      py: originY + (x + z) * tileH / 2 - y * blockH,
    });

    const faceShade = { top: 1, left: 0.74, right: 0.55 };

    const paint = (kind, face, emissiveBoost = 0) => {
      const spec = PALETTE[kind];
      let c = material(hexToRgb(spec[face]), spec.flags, r);
      let light = faceShade[face] * sunTintGain;
      if (face !== 'top') light *= 1 - shadow * 0.25;
      c = c.map((v) => v * light);
      if (emissiveBoost) c = c.map((v) => Math.min(1.05, v + emissiveBoost * 0.3));
      return c;
    };

    const glows = [];
    for (const col of SORTED) {
      const depth = (col.x + col.z) / (2 * N);
      const fogT = Math.min(1, (1 - depth) * 0.9) * r.fogStrength * 0.55;
      const applyFog = (c) => mixC(c, fogColour, fogT);
      const isWater = col.kind === 'water';
      const wave = isWater && r.waveHeight
        ? Math.sin(this.time * r.waveSpeed * 1.6 + col.x * 0.8 + col.z * 0.5) * r.waveHeight * blockH
        : 0;

      // Level 0 is the surface layer; -1 is a stone base so the island reads
      // as a slab rather than a paper-thin sheet.
      const topLevel = isWater ? 0 : col.height - 1;
      for (let level = -1; level <= topLevel; level++) {
        const isTop = level === topLevel;
        const kind = isTop ? col.kind : (level < 0 ? 'stone' : 'dirt');
        const { px, py } = project(col.x, level, col.z);
        const top = py - blockH + wave;
        const emissive = PALETTE[col.kind].emissive && isTop;
        const boost = emissive ? glow : 0;
        if (emissive) glows.push({ x: px, y: top + tileH / 2, colour: applyFog(material(hexToRgb(PALETTE[col.kind].top), PALETTE[col.kind].flags, r)), radius: tileW * 1.7 });

        // left face (towards -x)
        ctx.fillStyle = css(applyFog(paint(kind === 'water' ? 'water' : kind, 'left', boost)), 0.97);
        ctx.beginPath();
        ctx.moveTo(px - tileW / 2, top + tileH / 2);
        ctx.lineTo(px, top + tileH);
        ctx.lineTo(px, top + tileH + blockH);
        ctx.lineTo(px - tileW / 2, top + tileH / 2 + blockH);
        ctx.closePath();
        ctx.fill();

        // right face (towards -z)
        ctx.fillStyle = css(applyFog(paint(kind === 'water' ? 'water' : kind, 'right', boost)), 0.97);
        ctx.beginPath();
        ctx.moveTo(px + tileW / 2, top + tileH / 2);
        ctx.lineTo(px, top + tileH);
        ctx.lineTo(px, top + tileH + blockH);
        ctx.lineTo(px + tileW / 2, top + tileH / 2 + blockH);
        ctx.closePath();
        ctx.fill();

        // top face, with a little per-block variation so it reads as terrain
        let topColour = applyFog(paint(kind === 'water' ? 'water' : kind, 'top', boost));
        if (isTop && !isWater) {
          const speck = 0.94 + (((col.x * 73856093) ^ (col.z * 19349663)) % 13) / 13 * 0.12;
          topColour = topColour.map((v) => v * speck);
        }
        ctx.fillStyle = css(topColour, isWater ? 0.94 : 0.99);
        ctx.beginPath();
        ctx.moveTo(px, top);
        ctx.lineTo(px + tileW / 2, top + tileH / 2);
        ctx.lineTo(px, top + tileH);
        ctx.lineTo(px - tileW / 2, top + tileH / 2);
        ctx.closePath();
        ctx.fill();
        if (isWater) {
          ctx.strokeStyle = css(mixC(topColour, [1, 1, 1], 0.35), 0.35);
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      // plants: sway with the same sine the model hook uses
      if (col.plant && !isWater) {
        const { px, py } = project(col.x, col.height, col.z);
        const sway = r.plantSway
          ? Math.sin(this.time * r.swaySpeed * 2 + col.x * 0.7 + col.z * 0.9) * r.plantSway * blockH * 3
          : 0;
        const baseY = py - blockH + tileH / 2;
        const depth = (col.x + col.z) / (2 * N);
        const fogT = Math.min(1, (1 - depth) * 0.9) * r.fogStrength * 0.45;
        const plantColour = mixC(material(hexToRgb('#5aa83f'), ['vegetation'], r), fogColour, fogT);
        ctx.strokeStyle = css(plantColour);
        ctx.lineWidth = Math.max(1.4, tileW * 0.075);
        ctx.lineCap = 'round';
        for (const offset of [-0.16, 0.02, 0.19]) {
          const bx = px + offset * tileW;
          const hgt = blockH * (0.72 + Math.abs(offset) * 0.34);
          ctx.beginPath();
          ctx.moveTo(bx, baseY);
          ctx.quadraticCurveTo(bx + sway * 0.4, baseY - hgt * 0.55, bx + sway + offset * tileW * 0.4, baseY - hgt);
          ctx.stroke();
        }
        ctx.lineCap = 'butt';
      }
    }

    // Glow feedback: emissive tops light the air around them.
    if (glow > 0 || r.pulseAmount > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const g of glows) {
        const alpha = Math.min(0.42, 0.1 + glow * 0.14);
        const halo = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, g.radius);
        halo.addColorStop(0, css(g.colour, alpha));
        halo.addColorStop(1, css(g.colour, 0));
        ctx.fillStyle = halo;
        ctx.fillRect(g.x - g.radius, g.y - g.radius, g.radius * 2, g.radius * 2);
      }
      ctx.restore();
    }

    // Sun haze: a soft glow from the sun corner, fainter through thick fog.
    if (r.shaftStrength > 0) {
      const alpha = r.shaftStrength * 0.2 * (1 - r.fogStrength * 0.25);
      const haze = ctx.createRadialGradient(rect.w * 0.74, rect.h * 0.04, 0, rect.w * 0.74, rect.h * 0.04, rect.h);
      haze.addColorStop(0, css(hexToRgb(r.sunTintColour), alpha));
      haze.addColorStop(1, css(hexToRgb(r.sunTintColour), 0));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, rect.w, rect.h);
      ctx.restore();
    }

    // Vignette keeps the panel calm.
    const vignette = ctx.createRadialGradient(rect.w / 2, rect.h / 2, rect.h * 0.25, rect.w / 2, rect.h / 2, rect.h * 0.85);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,.38)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, rect.w, rect.h);
  }
}

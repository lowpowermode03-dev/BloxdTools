/* Shared helpers for the small lab tools. Plain modules, no framework.
 * Everything here is deterministic and DOM-safe so the pages stay tiny. */

import { PALETTE } from './palette.js';
import { BLOCK_NAMES, BLOCK_ENTRIES } from './block-names.js';
import { textureUrl } from './textures.js';
import { flatChunks } from '../tools/img2schem/convert.js';
import { writeBloxdschem } from '../tools/lib/schem.js';

export { PALETTE, BLOCK_NAMES, BLOCK_ENTRIES, textureUrl };

/* — DOM — */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const on = (el, type, fn, opts) => el && el.addEventListener(type, fn, opts);

/* — numbers — */
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const num = (value, fallback = 0) => {
  const n = Number.parseFloat(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : fallback;
};
export const int = (value, fallback = 0) => Math.round(num(value, fallback));
export const fmt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—');
export const plural = (n, one, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`;

/* — colour — */
export function hexToRgb(hex) {
  const h = String(hex).replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const rgbToHex = (rgb) =>
  '#' + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

export const mix = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Weighted RGB distance — cheap and close enough to human judgement. */
export function colourDistance(a, b) {
  const rmean = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt((2 + rmean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rmean) / 256) * db * db);
}

/** Closest real Bloxd block for an RGB triple. */
export function nearestBlock(rgb, palette = PALETTE) {
  let best = palette[0];
  let bestD = Infinity;
  for (const entry of palette) {
    const d = colourDistance(rgb, entry.rgb);
    if (d < bestD) { bestD = d; best = entry; }
  }
  return { ...best, distance: bestD };
}

export const blockName = (id) => BLOCK_NAMES[id] || `Block ${id}`;

export function swatchHtml(id, cls = 'swatch') {
  const url = textureUrl(id);
  const style = url
    ? `background-image:url('${url}')`
    : `background:${rgbToHex(PALETTE.find((p) => p.id === id)?.rgb || [60, 72, 88])}`;
  return `<span class="${cls}" style="${style}"></span>`;
}

/* — seeded randomness (mulberry32 from a string seed) — */
export function hashSeed(text) {
  let h = 2166136261 >>> 0;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function rng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = (list, random) => list[Math.floor(random() * list.length) % list.length];

export function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* — files — */
export function download(bytes, name, type = 'application/octet-stream') {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const downloadText = (text, name, type = 'text/plain;charset=utf-8') => download(text, name, type);

export const downloadJSON = (value, name) =>
  downloadText(JSON.stringify(value, null, 2), name, 'application/json');

export function downloadCanvas(canvas, name) {
  canvas.toBlob((blob) => blob && download(blob, name, 'image/png'), 'image/png');
}

export async function readFileBytes(file) {
  return new Uint8Array(await file.arrayBuffer());
}

export const saveLocal = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
};

export function loadLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/* — clipboard + toast — */
let toastTimer = 0;
export function toast(message) {
  let el = $('.lab-toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'lab-toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = message;
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1700);
}

export async function copy(text, message = 'Copied') {
  const value = String(text);
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(message);
}

/* — block art → schematic — */
/**
 * Turn a flat w×h grid of block ids (row-major, y = depth) into .bloxdschem bytes.
 * Air (0) is skipped, so the file stays small.
 */
export function schematicFromGrid(ids, w, h, name = 'art') {
  const chunks = flatChunks(ids, w, h);
  if (!chunks.length) chunks.push({ pos: [0, 0, 0], blocks: new Uint32Array(32768) });
  return writeBloxdschem({ name, size: [w, 1, h], chunks });
}

/* — canvas painting — */
export const paletteRgb = (id) => PALETTE.find((p) => p.id === id)?.rgb || [40, 48, 62];

/**
 * Paint a grid of block ids onto a canvas at `cell` pixels per block.
 * Textures are not decoded here — the palette colour keeps redraws instant.
 */
export function paintGrid(canvas, ids, w, h, { cell = 8, grid = false, background = '#0b0e13' } = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(w * cell * dpr));
  canvas.height = Math.max(1, Math.round(h * cell * dpr));
  canvas.style.width = `${w * cell}px`;
  canvas.style.height = `${h * cell}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w * cell, h * cell);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const id = ids[y * w + x];
      if (!id) continue;
      const [r, g, b] = paletteRgb(id);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  if (grid && cell >= 6) {
    ctx.strokeStyle = 'rgba(255,255,255,.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < w; x++) { ctx.moveTo(x * cell + 0.5, 0); ctx.lineTo(x * cell + 0.5, h * cell); }
    for (let y = 1; y < h; y++) { ctx.moveTo(0, y * cell + 0.5); ctx.lineTo(w * cell, y * cell + 0.5); }
    ctx.stroke();
  }
  return canvas;
}

/** Count blocks per id in a grid: [{id, name, count}] sorted by count. */
export function countGrid(ids) {
  const counts = new Map();
  for (const id of ids) if (id) counts.set(id, (counts.get(id) || 0) + 1);
  return [...counts.entries()]
    .map(([id, count]) => ({ id, name: blockName(id), count }))
    .sort((a, b) => b.count - a.count || a.id - b.id);
}

/** Load an image file into a canvas and hand back its pixel data. */
export function imagePixels(image, maxSide = 512) {
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const w = Math.max(1, Math.round(image.naturalWidth * scale));
  const h = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, w, h);
  return { canvas, ctx, w, h, data: ctx.getImageData(0, 0, w, h).data };
}

export function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image this browser can read.')); };
    image.src = url;
  });
}

export const escapeHtml = (value) =>
  String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const slug = (text) =>
  String(text).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'file';

/**
 * Character maps are grids of blocks, so they are drawn as one square per cell
 * instead of being set as text — monospace glyphs are taller than they are wide
 * and a circle set as text always comes out an oval.
 */
export function drawBlockmap(canvas, text, { max = 24, color = '#8be8da', gap = 1 } = {}) {
  if (!canvas) return;
  canvas.dataset.map = text;
  const paint = () => {
    const lines = (canvas.dataset.map || '').split('\n');
    const cols = Math.max(1, ...lines.map((line) => line.length));
    const rows = Math.max(1, lines.length);
    const board = canvas.closest('.maps, .board') || canvas.parentElement;
    const availW = Math.max(80, (board ? board.clientWidth || 0 : 600) - 44);
    const availH = Math.max(120, Math.min(520, (window.innerHeight || 800) * 0.52));
    let cell = Math.floor(Math.min(availW / cols, availH / rows, max));
    cell = Math.max(4, cell);
    const step = cell >= 8 ? gap : 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cols * cell;
    const h = rows * cell;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = canvas.dataset.color || color;
    lines.forEach((line, y) => {
      for (let x = 0; x < line.length; x++) {
        const ch = line[x];
        if (ch === ' ' || ch === '.' || ch === '\u00b7') continue;
        ctx.fillRect(x * cell, y * cell, cell - step, cell - step);
      }
    });
  };
  paint();
  if (!canvas.dataset.mapBound) {
    canvas.dataset.mapBound = '1';
    let frame = 0;
    window.addEventListener('resize', () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
    });
  }
}

/* Heightmap Planner — paint columns, count the ground they need. */

import { $, on, int, fmt, downloadJSON, downloadCanvas, toast } from '../../assets/lab.js';

const MAX_H = 16;

/** Heat colours from sea level (0) to peak (16). */
const STOPS = [
  [0, [18, 50, 74]],
  [4, [31, 107, 106]],
  [8, [139, 232, 218]],
  [12, [240, 196, 129]],
  [16, [247, 217, 196]],
];

export function heatColour(h) {
  const value = Math.max(0, Math.min(MAX_H, h));
  let i = 0;
  while (i < STOPS.length - 2 && value > STOPS[i + 1][0]) i++;
  const [a, ca] = STOPS[i];
  const [b, cb] = STOPS[i + 1];
  const t = (value - a) / (b - a || 1);
  const rgb = ca.map((v, k) => Math.round(v + (cb[k] - v) * t));
  return `rgb(${rgb.join(',')})`;
}

/** Totals for a height array. */
export function heightTotals(heights) {
  let blocks = 0, grass = 0, columns = 0;
  const hist = new Array(MAX_H + 1).fill(0);
  for (const h of heights) {
    const v = Math.max(0, Math.min(MAX_H, h | 0));
    hist[v]++;
    if (v > 0) { columns++; grass++; blocks += v; }
  }
  return { blocks, grass, dirt: blocks - grass, columns, hist };
}

/** Encode heights as PNG bytes (one pixel per column, scaled). */
export function heightsToCanvas(canvas, heights, size, scale = 8) {
  canvas.width = size * scale;
  canvas.height = size * scale;
  const ctx = canvas.getContext('2d');
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      ctx.fillStyle = heatColour(heights[z * size + x] || 0);
      ctx.fillRect(x * scale, z * scale, scale, scale);
    }
  }
  return canvas;
}

function init() {
  const canvas = $('#board');
  const ctx = canvas.getContext('2d');
  const brushEl = $('#brush');
  const sizeEl = $('#size');

  let size = 32;
  let heights = new Uint8Array(size * size);
  let painting = false;
  let erase = false;
  let logical = 512;

  function resize() {
    const wrap = Math.min(640, ($('#boardWrap').clientWidth || 640) - 30);
    const side = Math.max(220, Math.floor(wrap));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = side * dpr;
    canvas.height = side * dpr;
    canvas.style.width = `${side}px`;
    canvas.style.height = `${side}px`;
    logical = side;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function draw() {
    const unit = logical / size;
    ctx.clearRect(0, 0, logical, logical);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        ctx.fillStyle = heatColour(heights[z * size + x]);
        ctx.fillRect(x * unit, z * unit, Math.ceil(unit), Math.ceil(unit));
      }
    }
    if (unit >= 8) {
      ctx.strokeStyle = 'rgba(6,10,15,.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < size; i++) {
        ctx.moveTo(Math.round(i * unit) + 0.5, 0);
        ctx.lineTo(Math.round(i * unit) + 0.5, logical);
        ctx.moveTo(0, Math.round(i * unit) + 0.5);
        ctx.lineTo(logical, Math.round(i * unit) + 0.5);
      }
      ctx.stroke();
    }
  }

  function renderStats() {
    const t = heightTotals(heights);
    $('#outBlocks').textContent = fmt(t.blocks);
    $('#outGrass').textContent = fmt(t.grass);
    $('#outDirt').textContent = fmt(t.dirt);
    $('#gridTag').textContent = `${size} × ${size}`;
    const top = Math.max(1, ...t.hist);
    $('#hist').innerHTML = t.hist.map((count, h) => count
      ? `<tr><td class="dim">${h}</td><td class="num">${fmt(count)}</td>
         <td><span style="display:inline-block;height:7px;width:${Math.round((count / top) * 90)}px;min-width:2px;background:${heatColour(h)};border-radius:2px"></span></td></tr>`
      : '').join('') || '<tr><td colspan="3" class="dim">Nothing painted.</td></tr>';
    const peak = t.hist.reduce((best, count, h) => (count > t.hist[best] ? h : best), 0);
    $('#heightNote').textContent = t.columns
      ? `Tallest column is ${peak} high. ${fmt(t.blocks)} blocks to place, ${fmt(t.grass)} of them grass tops.`
      : 'Every column at least one high gets a grass block on top; everything under it is dirt.';
  }

  function paintAt(event) {
    const rect = canvas.getBoundingClientRect();
    const unit = rect.width / size;
    const x = Math.floor((event.clientX - rect.left) / unit);
    const z = Math.floor((event.clientY - rect.top) / unit);
    if (x < 0 || z < 0 || x >= size || z >= size) return;
    const value = erase ? 0 : int(brushEl.value, 1);
    const index = z * size + x;
    if (heights[index] === value) return;
    heights[index] = value;
    draw();
    renderStats();
  }

  on(canvas, 'pointerdown', (event) => {
    painting = true;
    erase = event.shiftKey || event.button === 2;
    canvas.setPointerCapture(event.pointerId);
    paintAt(event);
  });

  on(canvas, 'pointermove', (event) => {
    if (painting) paintAt(event);
  });

  on(window, 'pointerup', () => { painting = false; });
  on(canvas, 'contextmenu', (event) => event.preventDefault());

  on(brushEl, 'input', () => { $('#brushLabel').textContent = brushEl.value; });

  document.querySelectorAll('[data-quick]').forEach((btn) => on(btn, 'click', () => {
    heights.fill(int(btn.dataset.quick, 0));
    draw();
    renderStats();
    toast(`Every column set to ${btn.dataset.quick}`);
  }));

  on(sizeEl, 'change', () => {
    const next = int(sizeEl.value, 32);
    const old = { size, heights };
    size = next;
    heights = new Uint8Array(size * size);
    // Carry the old map over where it fits.
    for (let z = 0; z < Math.min(size, old.size); z++) {
      for (let x = 0; x < Math.min(size, old.size); x++) {
        heights[z * size + x] = old.heights[z * old.size + x];
      }
    }
    resize();
    renderStats();
  });

  on($('#pngBtn'), 'click', () => {
    const out = document.createElement('canvas');
    heightsToCanvas(out, heights, size, Math.max(4, Math.round(640 / size)));
    downloadCanvas(out, 'heightmap.png');
    toast('Heightmap saved');
  });

  on($('#jsonBtn'), 'click', () => {
    downloadJSON({ version: 1, size, heights: Array.from(heights) }, 'heightmap.json');
    toast('Heightmap exported');
  });

  on(window, 'resize', resize);
  resize();
  renderStats();
}

if (typeof document !== 'undefined') init();

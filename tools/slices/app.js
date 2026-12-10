/* Layer Slicer — one PNG per horizontal layer of a bloxd schematic. */

import {
  $, on, fmt, blockName, paletteRgb, downloadCanvas, escapeHtml, toast,
} from '../../assets/lab.js';
import { parseBloxdschem } from '../m2b/js/bloxd.js';

const CHUNK = 32;

/**
 * Pull one horizontal layer out of a parsed schematic.
 * @returns {{width:number, depth:number, ids:Uint16Array, count:number}}
 */
export function layerGrid(parsed, y) {
  const [sx, sy, sz] = parsed.size;
  const width = Math.max(1, sx);
  const depth = Math.max(1, sz);
  const ids = new Uint16Array(width * depth);
  const cy = Math.floor(y / CHUNK);
  const ly = y - cy * CHUNK;
  let count = 0;

  for (const chunk of parsed.chunks) {
    if ((chunk.pos[1] | 0) !== cy) continue;
    const bx = chunk.pos[0] * CHUNK;
    const bz = chunk.pos[2] * CHUNK;
    for (let lx = 0; lx < CHUNK; lx++) {
      const gx = bx + lx;
      if (gx < 0 || gx >= width) continue;
      for (let lz = 0; lz < CHUNK; lz++) {
        const gz = bz + lz;
        if (gz < 0 || gz >= depth) continue;
        const id = chunk.blocks[lx * 1024 + ly * 32 + lz] | 0;
        if (!id) continue;
        ids[gz * width + gx] = id;
        count++;
      }
    }
  }

  void sy;
  return { width, depth, ids, count };
}

/** Count non-air ids in a layer. */
export function layerCounts(ids) {
  const map = new Map();
  for (const id of ids) if (id) map.set(id, (map.get(id) || 0) + 1);
  return [...map.entries()].map(([id, count]) => ({ id, name: blockName(id), count })).sort((a, b) => b.count - a.count);
}

function paint(canvas, layer, cell) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = layer.width * cell;
  const h = layer.depth * cell;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b0e13';
  ctx.fillRect(0, 0, w, h);
  for (let z = 0; z < layer.depth; z++) {
    for (let x = 0; x < layer.width; x++) {
      const id = layer.ids[z * layer.width + x];
      if (!id) continue;
      const [r, g, b] = paletteRgb(id);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x * cell, z * cell, cell, cell);
    }
  }
  return canvas;
}

function init() {
  const canvas = $('#board');
  let parsed = null;
  let layers = [];
  let fileName = 'layer';

  const status = (msg, err = false) => {
    const el = $('#status');
    el.textContent = msg;
    el.classList.toggle('err', err);
  };

  function cellSize() {
    const box = Math.min(560, ($('#boardWrap').clientWidth || 560) - 30);
    return Math.max(2, Math.floor(box / Math.max(1, Math.max(parsed.size[0], parsed.size[2]))));
  }

  function show(y) {
    const layer = layerGrid(parsed, y);
    paint(canvas, layer, cellSize());
    const counts = layerCounts(layer.ids);
    $('#layerTag').textContent = `y ${y} of ${parsed.size[1] - 1}`;
    $('#outBlocks').textContent = fmt(layer.count);
    $('#outKinds').textContent = fmt(counts.length);
    $('#outSize').textContent = `${layer.width} × ${layer.depth}`;
    $('#rows').innerHTML = counts.length
      ? counts.slice(0, 40).map((row) => `<tr>
          <td>${escapeHtml(blockName(row.id))}</td>
          <td class="dim">${row.id}</td>
          <td class="num">${fmt(row.count)}</td>
        </tr>`).join('')
      : '<tr><td colspan="3" class="dim">Empty layer.</td></tr>';
    $('#layerRows').querySelectorAll('tr').forEach((tr) => {
      tr.style.background = Number(tr.dataset.y) === y ? '#16211f' : '';
    });
    $('#pngBtn').disabled = false;
  }

  on($('#file'), 'change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      parsed = parseBloxdschem(new Uint8Array(await file.arrayBuffer()));
      fileName = file.name.replace(/\.bloxdschem$/i, '');
      layers = [];
      for (let y = 0; y < parsed.size[1]; y++) layers.push(layerGrid(parsed, y).count);
      const peak = Math.max(1, ...layers);
      $('#layerRows').innerHTML = layers.map((count, y) => `<tr data-y="${y}">
        <td class="num">${y}</td>
        <td class="num">${fmt(count)}</td>
        <td><span style="display:inline-block;height:7px;width:${Math.round((count / peak) * 90)}px;min-width:2px;background:#8be8da;border-radius:2px;opacity:${count ? 1 : .2}"></span></td>
      </tr>`).join('');
      $('#countTag').textContent = `${parsed.size[1]} layers`;
      $('#layer').max = String(Math.max(0, parsed.size[1] - 1));
      const firstFilled = layers.findIndex((n) => n > 0);
      $('#layer').value = String(Math.max(0, firstFilled));
      $('#work').hidden = false;
      $('#intro').hidden = true;
      $('#fileTag').textContent = file.name;
      show(Math.max(0, firstFilled));
      status(`Loaded ${file.name} — ${parsed.size.join(' × ')}.`);
    } catch (error) {
      $('#work').hidden = true;
      $('#intro').hidden = false;
      status(error?.message || 'That file is not a bloxd schematic.', true);
    }
  });

  on($('#layer'), 'input', () => { if (parsed) show(Number($('#layer').value)); });
  on($('#upBtn'), 'click', () => {
    if (!parsed) return;
    const next = Math.min(parsed.size[1] - 1, Number($('#layer').value) + 1);
    $('#layer').value = String(next);
    show(next);
  });
  on($('#downBtn'), 'click', () => {
    if (!parsed) return;
    const next = Math.max(0, Number($('#layer').value) - 1);
    $('#layer').value = String(next);
    show(next);
  });

  const saveLayer = () => {
    if (!parsed) return;
    const y = Number($('#layer').value);
    const copy = document.createElement('canvas');
    paint(copy, layerGrid(parsed, y), Math.max(4, Math.min(16, Math.floor(1024 / parsed.size[0]))));
    downloadCanvas(copy, `${fileName}-y${y}.png`);
    toast(`Layer ${y} saved`);
  };
  on($('#pngBtn'), 'click', saveLayer);

  on(window, 'resize', () => { if (parsed) show(Number($('#layer').value)); });
}

if (typeof document !== 'undefined') init();

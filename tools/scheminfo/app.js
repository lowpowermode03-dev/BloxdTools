/* Schematic Inspector — parse a schematic and count what is in it. */

import {
  $, on, fmt, downloadText, blockName, swatchHtml, escapeHtml, toast,
} from '../../assets/lab.js';
import { parseBloxdschem } from '../m2b/js/bloxd.js';
import { parseSchem, parseLitematic, parseSchematic } from '../m2b/js/minecraft.js';

/** Count block ids across bloxd chunks. Returns Map id → count (air skipped). */
export function countChunks(chunks, airId = 0) {
  const counts = new Map();
  let air = 0;
  for (const chunk of chunks) {
    const blocks = chunk.blocks;
    for (let i = 0; i < blocks.length; i++) {
      const id = blocks[i] | 0;
      if (id === airId) { air++; continue; }
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return { counts, air };
}

/** Count palette indices across minecraft blocks. */
export function countIndices(indices, palette) {
  const counts = new Map();
  for (const index of indices) {
    const name = palette[index] || `palette ${index}`;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return counts;
}

function status(msg, err = false) {
  const el = $('#status');
  el.textContent = msg;
  el.classList.toggle('err', err);
}

function renderBloxd(bytes, fileName) {
  const parsed = parseBloxdschem(bytes);
  const { counts, air } = countChunks(parsed.chunks);
  const total = [...counts.values()].reduce((n, c) => n + c, 0);
  const volume = parsed.size[0] * parsed.size[1] * parsed.size[2];

  const rows = [...counts.entries()]
    .map(([id, count]) => ({ id, name: blockName(id), count }))
    .sort((a, b) => b.count - a.count || a.id - b.id);

  fill({
    name: parsed.name || fileName,
    fileName,
    bytes: bytes.length,
    size: parsed.size,
    chunks: parsed.chunks.length,
    placed: total,
    air,
    volume,
    kinds: rows.length,
    rows,
  });
}

async function renderMinecraft(bytes, fileName, kind) {
  let parsed;
  if (kind === 'litematic') parsed = await parseLitematic(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  else if (kind === 'schematic') parsed = await parseSchematic(bytes);
  else parsed = await parseSchem(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

  const counts = countIndices(parsed.blocks, parsed.palette);
  let placed = 0;
  for (const [name, count] of counts) {
    if (name.includes('air')) continue;
    placed += count;
  }
  const volume = parsed.size[0] * parsed.size[1] * parsed.size[2];

  const rows = [...counts.entries()]
    .filter(([name]) => !name.includes('air'))
    .map(([name, count]) => ({ id: null, name: name.replace(/^minecraft:/, ''), count }))
    .sort((a, b) => b.count - a.count);

  fill({
    name: fileName.replace(/\.[^.]+$/, ''),
    fileName,
    bytes: bytes.length,
    size: parsed.size,
    chunks: Math.ceil(parsed.size[0] / 32) * Math.ceil(parsed.size[1] / 32) * Math.ceil(parsed.size[2] / 32),
    placed,
    air: volume - placed,
    volume,
    kinds: rows.length,
    rows,
  });
}

let currentRows = [];
let currentName = 'palette';

function fill(info) {
  currentRows = info.rows;
  currentName = info.name;
  $('#result').hidden = false;
  $('#fileTag').textContent = info.fileName;
  $('#outBlocks').textContent = fmt(info.placed);
  $('#outSize').textContent = info.size.join(' × ');
  $('#outChunks').textContent = fmt(info.chunks);
  $('#outFill').textContent = info.volume ? `${Math.round((info.placed / info.volume) * 100)}%` : '—';
  $('#outFile').textContent = info.name.slice(0, 28);
  $('#outBytes').textContent = `${fmt(info.bytes)} B`;
  $('#outAir').textContent = fmt(info.air);
  $('#outKinds').textContent = fmt(info.kinds);
  $('#palTag').textContent = `${info.kinds} kind${info.kinds === 1 ? '' : 's'}`;

  $('#palRows').innerHTML = info.rows.length
    ? info.rows.map((row) => {
      const share = info.placed ? ((row.count / info.placed) * 100).toFixed(1) : '0';
      return `<tr>
        <td>${row.id == null ? '<span class="swatch" style="background:#39485b"></span>' : swatchHtml(row.id)}</td>
        <td>${escapeHtml(row.name)}</td>
        <td class="num">${fmt(row.count)}</td>
        <td class="num">${share}%</td>
      </tr>`;
    }).join('')
    : '<tr><td colspan="4" class="dim">The schematic is empty.</td></tr>';

  $('#csvBtn').disabled = !info.rows.length;
}

function init() {
  const input = $('#file');

  on(input, 'change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    status(`Reading ${file.name}…`);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (ext === 'bloxdschem' || bytes[0] === 5) renderBloxd(bytes, file.name);
      else if (ext === 'litematic') await renderMinecraft(bytes, file.name, 'litematic');
      else if (ext === 'schematic') await renderMinecraft(bytes, file.name, 'schematic');
      else await renderMinecraft(bytes, file.name, 'schem');
      status(`Loaded ${file.name} (${fmt(bytes.length)} bytes).`);
    } catch (error) {
      $('#result').hidden = true;
      status(error?.message || 'That file could not be parsed as a schematic.', true);
    }
  });

  on($('#csvBtn'), 'click', () => {
    if (!currentRows.length) return;
    const csv = ['block,count', ...currentRows.map((r) => `"${String(r.name).replace(/"/g, '""')}",${r.count}`)].join('\n');
    downloadText(csv, `${currentName}-palette.csv`, 'text/csv;charset=utf-8');
    toast('Palette exported');
  });

  // Drag and drop anywhere on the page.
  on(window, 'dragover', (event) => { event.preventDefault(); });
  on(window, 'drop', async (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    input.files = event.dataTransfer.files;
    input.dispatchEvent(new Event('change'));
  });
}

if (typeof document !== 'undefined') init();

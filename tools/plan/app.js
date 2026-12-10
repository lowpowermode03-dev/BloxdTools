/* Footprint Planner — drag rectangles on a site grid. */

import { $, on, int, fmt, downloadJSON, saveLocal, loadLocal, escapeHtml, toast } from '../../assets/lab.js';

const KEY = 'bloxdtools.footprint.v1';
const COLOURS = ['#8be8da', '#f0c481', '#a8b8ff', '#f79c8a', '#9fe08b', '#e0a7ff'];

export const rectArea = (r) => Math.max(0, r.w) * Math.max(0, r.h);

export function planStats(rects, site) {
  const area = rects.reduce((n, r) => n + rectArea(r), 0);
  return {
    area,
    count: rects.length,
    cover: site ? Math.min(100, Math.round((area / (site * site)) * 100)) : 0,
    largest: rects.reduce((n, r) => Math.max(n, rectArea(r)), 0),
  };
}

/** Normalise a drag into a positive w/h rectangle. */
export function dragRect(a, b) {
  return {
    x: Math.min(a.x, b.x),
    z: Math.min(a.z, b.z),
    w: Math.abs(a.x - b.x) + 1,
    h: Math.abs(a.z - b.z) + 1,
  };
}

function init() {
  const canvas = $('#board');
  const ctx = canvas.getContext('2d');
  const sizeEl = $('#size');

  let site = 64;
  let rects = loadLocal(KEY, []);
  if (!Array.isArray(rects)) rects = [];
  let selected = null;
  let drag = null;
  let nextName = rects.length + 1;
  let logical = 576;

  function resizeCanvas() {
    const wrapWidth = Math.min(660, $('#boardWrap').clientWidth - 30 || 576);
    const side = Math.max(240, Math.floor(wrapWidth));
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
    const side = logical;
    const unit = side / site;

    ctx.clearRect(0, 0, side, side);
    ctx.fillStyle = '#0a0f16';
    ctx.fillRect(0, 0, side, side);

    // grid
    ctx.strokeStyle = '#1b2733';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < site; i++) {
      ctx.moveTo(Math.round(i * unit) + 0.5, 0);
      ctx.lineTo(Math.round(i * unit) + 0.5, side);
      ctx.moveTo(0, Math.round(i * unit) + 0.5);
      ctx.lineTo(side, Math.round(i * unit) + 0.5);
    }
    ctx.stroke();

    // 8-block guides
    ctx.strokeStyle = '#34506c';
    ctx.beginPath();
    for (let i = 8; i < site; i += 8) {
      ctx.moveTo(Math.round(i * unit) + 0.5, 0);
      ctx.lineTo(Math.round(i * unit) + 0.5, side);
      ctx.moveTo(0, Math.round(i * unit) + 0.5);
      ctx.lineTo(side, Math.round(i * unit) + 0.5);
    }
    ctx.stroke();

    const paint = (r, colour, active) => {
      const x = r.x * unit;
      const y = r.z * unit;
      const w = r.w * unit;
      const h = r.h * unit;
      ctx.fillStyle = `${colour}${active ? '33' : '22'}`;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = colour;
      ctx.lineWidth = active ? 2 : 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      if (w > 34 && h > 18) {
        ctx.fillStyle = '#dbe8f5';
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillText(`${r.w}×${r.h}`, x + 5, y + 13);
      }
    };

    rects.forEach((r, i) => paint(r, r.colour || COLOURS[i % COLOURS.length], r === selected));
    if (drag && drag.rect) paint(drag.rect, '#ffffff', true);

    // origin marker
    ctx.fillStyle = '#8be8da';
    ctx.fillRect(0, 0, 4, 4);
  }

  function render() {
    const stats = planStats(rects, site);
    $('#siteTag').textContent = `${site} × ${site}`;
    $('#outArea').textContent = fmt(stats.area);
    $('#outPieces').textContent = fmt(stats.count);
    $('#outCover').textContent = `${stats.cover}%`;
    $('#countTag').textContent = rects.length ? `${rects.length} planned` : 'empty';
    $('#planNote').textContent = rects.length
      ? `${fmt(stats.area)} blocks of floor, largest building ${fmt(stats.largest)}. Leave gaps for paths — 2–3 blocks reads well at ground level.`
      : 'Drag on the grid to outline your first building.';
    $('#rows').innerHTML = rects.length
      ? rects.map((r, i) => `<tr data-select="${i}" style="cursor:pointer${r === selected ? ';background:#16211f' : ''}">
          <td class="dim">${i + 1}</td>
          <td>${escapeHtml(r.name || `Building ${i + 1}`)}</td>
          <td class="num">${r.w} × ${r.h}</td>
          <td class="num">${fmt(rectArea(r))}</td>
        </tr>`).join('')
      : '<tr><td colspan="4" class="dim">Nothing drawn yet.</td></tr>';
    $('#deleteBtn').disabled = !selected;
    draw();
  }

  function cellFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const unit = rect.width / site;
    const x = Math.floor((event.clientX - rect.left) / unit);
    const z = Math.floor((event.clientY - rect.top) / unit);
    return { x: Math.max(0, Math.min(site - 1, x)), z: Math.max(0, Math.min(site - 1, z)) };
  }

  function hitTest(point) {
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i];
      if (point.x >= r.x && point.x < r.x + r.w && point.z >= r.z && point.z < r.z + r.h) return r;
    }
    return null;
  }

  on(canvas, 'pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    const cell = cellFromEvent(event);
    const hit = hitTest(cell);
    if (hit) {
      selected = hit;
      render();
      return;
    }
    selected = null;
    drag = { start: cell, rect: null };
    render();
  });

  on(canvas, 'pointermove', (event) => {
    if (!drag) return;
    drag.rect = dragRect(drag.start, cellFromEvent(event));
    draw();
  });

  on(canvas, 'pointerup', (event) => {
    if (!drag) return;
    const end = cellFromEvent(event);
    const rect = dragRect(drag.start, end);
    drag = null;
    if (rect.w * rect.h >= 1) {
      const piece = {
        ...rect,
        name: `Building ${nextName++}`,
        colour: COLOURS[rects.length % COLOURS.length],
      };
      rects.push(piece);
      selected = piece;
      saveLocal(KEY, rects);
      toast(`Added ${piece.w} × ${piece.h}`);
    }
    render();
  });

  on($('#rows'), 'click', (event) => {
    const row = event.target.closest('[data-select]');
    if (!row) return;
    selected = rects[Number(row.dataset.select)] || null;
    render();
  });

  const removeSelected = () => {
    if (!selected) return;
    rects = rects.filter((r) => r !== selected);
    selected = null;
    saveLocal(KEY, rects);
    render();
  };

  on($('#deleteBtn'), 'click', removeSelected);
  on(window, 'keydown', (event) => {
    if ((event.key === 'Delete' || event.key === 'Backspace') && selected
      && !/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) {
      event.preventDefault();
      removeSelected();
    }
  });

  on($('#undoBtn'), 'click', () => {
    if (!rects.length) return;
    rects.pop();
    selected = null;
    saveLocal(KEY, rects);
    render();
  });

  on($('#clearBtn'), 'click', () => {
    if (!rects.length) return;
    rects = [];
    selected = null;
    saveLocal(KEY, rects);
    render();
  });

  on(sizeEl, 'change', () => {
    const next = int(sizeEl.value, 64);
    site = next;
    rects = rects.filter((r) => r.x < site && r.z < site);
    saveLocal(KEY, rects);
    resizeCanvas();
    render();
  });

  on($('#exportBtn'), 'click', () => {
    downloadJSON({ version: 1, site, rects }, 'footprint.json');
    toast('Plan exported');
  });

  on(window, 'resize', resizeCanvas);
  resizeCanvas();
  render();
}

if (typeof document !== 'undefined') init();

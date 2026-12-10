/* Build Volume — count the blocks a cuboid needs in each fill mode. */

import { $, $$, on, int, clamp, fmt } from '../../assets/lab.js';

const STACK = 999;

/** Block count for one fill mode. Pure so it can be tested in Node. */
export function shapeBlocks(w, h, d, mode) {
  const W = Math.max(0, w), H = Math.max(0, h), D = Math.max(0, d);
  if (!W || !H || !D) return 0;
  const solid = W * H * D;
  switch (mode) {
    case 'shell': {
      const inner = Math.max(0, W - 2) * Math.max(0, H - 2) * Math.max(0, D - 2);
      return solid - inner;
    }
    case 'walls': {
      if (W < 3 || D < 3) return solid;
      return (2 * W + 2 * D - 4) * H;
    }
    case 'floor':
      return W * D;
    case 'frame': {
      // Twelve edges of a box, corners shared once.
      if (W < 2 || H < 2 || D < 2) return solid;
      return 4 * (W + H + D) - 8;
    }
    default:
      return solid;
  }
}

export function stackCount(blocks) {
  return Math.ceil(blocks / STACK);
}

export function buildMinutes(blocks, rate) {
  return rate > 0 ? blocks / rate : 0;
}

export function humanMinutes(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return '—';
  if (minutes < 1) return `${Math.round(minutes * 60)}s`;
  if (minutes < 90) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  if (hours < 48) return `${hours < 10 ? hours.toFixed(1) : Math.round(hours)} h`;
  return `${Math.round(hours / 24)} days`;
}

export function surfaceArea(w, h, d) {
  if (!w || !h || !d) return 0;
  return 2 * (w * h + w * d + h * d);
}

const MODES = [
  ['solid', 'Solid box'],
  ['shell', 'Hollow shell'],
  ['walls', 'Walls only'],
  ['floor', 'Floor only'],
  ['frame', 'Frame only'],
];

function init() {
  const wEl = $('#w'), hEl = $('#h'), dEl = $('#d');
  const modeEl = $('#mode'), wasteEl = $('#waste'), rateEl = $('#rate');

  const read = () => ({
    w: clamp(int(wEl.value, 16), 1, 512),
    h: clamp(int(hEl.value, 8), 1, 512),
    d: clamp(int(dEl.value, 16), 1, 512),
    mode: modeEl.value,
    waste: clamp(int(wasteEl.value, 0), 0, 100),
    rate: clamp(int(rateEl.value, 60), 1, 2000),
  });

  function render() {
    const s = read();
    const base = shapeBlocks(s.w, s.h, s.d, s.mode);
    const blocks = Math.ceil(base * (1 + s.waste / 100));
    const minutes = buildMinutes(blocks, s.rate);

    $('#sizeTag').textContent = `${s.w} × ${s.h} × ${s.d}`;
    $('#outBlocks').textContent = fmt(blocks);
    $('#outStacks').textContent = fmt(stackCount(blocks));
    $('#outTime').textContent = humanMinutes(minutes);
    $('#outWaste').textContent = s.waste ? `+${fmt(blocks - base)} (${s.waste}%)` : 'none';
    $('#outChunks').textContent = fmt(Math.ceil(s.w / 32) * Math.ceil(s.d / 32) * Math.ceil(s.h / 32));
    $('#outSurface').textContent = `${fmt(surfaceArea(s.w, s.h, s.d))} faces`;
    $('#outFill').textContent = base ? `${Math.round((base / (s.w * s.h * s.d)) * 100)}%` : '0%';

    const solid = s.w * s.h * s.d;
    $('#cmpTag').textContent = `${s.w} × ${s.h} × ${s.d} = ${fmt(solid)} cells`;
    $('#cmpRows').innerHTML = MODES.map(([key, label]) => {
      const n = shapeBlocks(s.w, s.h, s.d, key);
      const share = solid ? Math.round((n / solid) * 100) : 0;
      return `<tr${key === s.mode ? ' style="background:#16211f"' : ''}>
        <td>${label}${key === s.mode ? ' <span class="dim">· current</span>' : ''}</td>
        <td class="num">${fmt(n)}</td>
        <td class="num">${fmt(stackCount(n))}</td>
        <td class="num">${share}%</td>
        <td class="num">${humanMinutes(buildMinutes(n, s.rate))}</td>
      </tr>`;
    }).join('');
  }

  for (const el of [wEl, hEl, dEl, wasteEl, rateEl]) on(el, 'input', render);
  on(modeEl, 'change', render);

  $$('[data-preset]').forEach((btn) => on(btn, 'click', () => {
    const [w, h, d] = btn.dataset.preset.split(',').map(Number);
    wEl.value = w; hEl.value = h; dEl.value = d;
    render();
  }));

  on($('#resetBtn'), 'click', () => {
    wEl.value = 16; hEl.value = 8; dEl.value = 16;
    modeEl.value = 'solid'; wasteEl.value = 0; rateEl.value = 60;
    render();
  });

  render();
}

if (typeof document !== 'undefined') init();

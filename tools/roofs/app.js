/* Roof Planner — rows, widths and block counts for four roof shapes. */

import { $, on, int, clamp, fmt, copy, drawBlockmap } from '../../assets/lab.js';

/**
 * @returns {{rows:Array<{y:number,width:number,depth:number,blocks:number}>,
 *            total:number, height:number, cover:[number,number], angle:number, gableEnds:number}}
 */
export function planRoof(type, span, length, pitch = 1, overhang = 0) {
  const w = Math.max(1, Math.round(span) + overhang * 2);
  const l = Math.max(1, Math.round(length) + overhang * 2);
  const p = clamp(Math.round(pitch), 1, 4);
  const rows = [];

  if (type === 'flat') {
    rows.push({ y: 1, width: w, depth: l, blocks: w * l });
  } else if (type === 'shed') {
    const steps = Math.ceil(w / p);
    for (let i = 0; i < steps; i++) {
      const width = Math.min(p, w - i * p);
      rows.push({ y: i + 1, x: i * p, width, depth: l, blocks: width * l });
    }
  } else {
    const half = Math.ceil(w / 2);
    for (let i = 0; i < half; i++) {
      const width = Math.max(1, w - 2 * i);
      const depth = type === 'hip' ? Math.max(1, l - 2 * i) : l;
      rows.push({ y: 1 + i * p, width, depth, blocks: width * depth });
      if (rows[rows.length - 1].width === 1) break;
    }
  }

  const total = rows.reduce((n, r) => n + r.blocks, 0);
  const height = rows.length ? rows[rows.length - 1].y : 0;
  const halfWidth = w / 2;
  const angle = type === 'flat' ? 0 : Math.round((Math.atan2(1, halfWidth / Math.max(1, rows.length))) * 180 / Math.PI);

  // The triangular wall under a gable, counted once per end.
  const gableEnds = type === 'gable'
    ? rows.reduce((n, r) => n + r.width, 0) * 2
    : 0;

  return { rows, total, height, cover: [w, l], angle, gableEnds };
}

export function sideView(type, span, length, pitch, overhang) {
  const plan = planRoof(type, span, length, pitch, overhang);
  const w = plan.cover[0];
  const h = Math.max(1, plan.height);
  const grid = Array.from({ length: h }, () => new Array(w).fill(' '));

  plan.rows.forEach((row) => {
    const y = h - row.y;
    if (y < 0 || y >= h) return;
    if (type === 'shed') {
      for (let k = 0; k < row.width; k++) {
        const x = (row.x || 0) + k;
        if (x < w) grid[y][x] = '#';
      }
      return;
    }
    const inner = Math.max(1, row.width);
    const left = Math.floor((w - inner) / 2);
    for (let x = left; x < left + inner && x < w; x++) grid[y][x] = '#';
  });

  return grid.map((row) => row.join('')).join('\n');
}

function init() {
  const els = {
    type: $('#type'), span: $('#span'), length: $('#length'),
    pitch: $('#pitch'), overhang: $('#overhang'), stair: $('#stair'),
  };

  const read = () => ({
    type: els.type.value,
    span: clamp(int(els.span.value, 15), 3, 96),
    length: clamp(int(els.length.value, 21), 3, 96),
    pitch: clamp(int(els.pitch.value, 1), 1, 4),
    overhang: clamp(int(els.overhang.value, 1), 0, 6),
  });

  let lastPlan = null;
  let lastSpec = null;

  function render() {
    const s = read();
    lastSpec = s;
    els.length.disabled = s.type === 'flat';
    els.length.style.opacity = s.type === 'flat' ? '.45' : '1';
    els.pitch.disabled = s.type === 'flat';
    els.pitch.style.opacity = s.type === 'flat' ? '.45' : '1';

    const plan = planRoof(s.type, s.span, s.length, s.pitch, s.overhang);
    lastPlan = plan;

    $('#roofTag').textContent = `${s.type} ${plan.cover[0]} × ${plan.cover[1]}`;
    $('#outBlocks').textContent = fmt(plan.total);
    $('#outRows').textContent = fmt(plan.rows.length);
    $('#outHeight').textContent = `${fmt(plan.height)} y`;
    $('#outStacks').textContent = fmt(Math.ceil(plan.total / 999));
    $('#outCover').textContent = `${fmt(plan.cover[0] * plan.cover[1])} cells`;
    $('#outAngle').textContent = `${plan.angle}°`;
    $('#outGable').textContent = plan.gableEnds ? `${fmt(plan.gableEnds)} blocks` : 'none';

    drawBlockmap($('#side'), sideView(s.type, s.span, s.length, s.pitch, s.overhang), { max: 22, color: '#93aec4' });

    let running = 0;
    $('#rows').innerHTML = plan.rows.map((row, i) => {
      running += row.blocks;
      return `<tr>
        <td class="dim">${i + 1}</td>
        <td class="num">${row.y}</td>
        <td class="num">${row.width}</td>
        <td class="num">${row.depth}</td>
        <td class="num">${fmt(row.blocks)}</td>
        <td class="num">${fmt(running)}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="6" class="dim">Nothing to place.</td></tr>';
    $('#rowTag').textContent = `${plan.rows.length} row${plan.rows.length === 1 ? '' : 's'}`;
  }

  for (const el of Object.values(els)) on(el, el.tagName === 'SELECT' ? 'change' : 'input', render);

  on($('#copyBtn'), 'click', () => {
    if (!lastPlan) return;
    const lines = [
      `${lastSpec.type} roof — ${lastSpec.span} span, ${lastSpec.length} long, rise ${lastSpec.pitch}/step, ${lastSpec.overhang} overhang`,
      `Total ${fmt(lastPlan.total)} blocks in ${lastPlan.rows.length} rows, ridge at y=${lastPlan.height}`,
      '',
      ...lastPlan.rows.map((r, i) => `row ${i + 1}: y${r.y}  ${r.width} x ${r.depth} = ${r.blocks} blocks`),
    ];
    copy(lines.join('\n'), 'Roof plan copied');
  });

  render();
}

if (typeof document !== 'undefined') init();

/* Waypoints — a small saved list of coordinates with leg distances. */

import { $, on, num, fmt, copy, downloadJSON, saveLocal, loadLocal, escapeHtml, toast } from '../../assets/lab.js';

const KEY = 'bloxdtools.waypoints.v1';

/** Straight-line distance between two points. */
export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Running totals for a list of points: [{leg, total}] aligned to the list. */
export function walkTotals(points) {
  let total = 0;
  return points.map((point, i) => {
    const leg = i === 0 ? 0 : distance(points[i - 1], point);
    total += leg;
    return { leg, total };
  });
}

export function boundingBox(points) {
  if (!points.length) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const zs = points.map((p) => p.z);
  return {
    size: [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)],
    min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)],
    max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)],
  };
}

function init() {
  let points = loadLocal(KEY, []);
  if (!Array.isArray(points)) points = [];

  const status = (msg, err = false) => {
    const el = $('#status');
    el.textContent = msg;
    el.classList.toggle('err', err);
  };

  const persist = () => saveLocal(KEY, points);

  function listText() {
    return points.map((p, i) => `${i + 1}. ${p.name} — x ${p.x}, y ${p.y}, z ${p.z}`).join('\n');
  }

  function render() {
    const totals = walkTotals(points);
    $('#list').innerHTML = points.length
      ? points.map((p, i) => `<tr>
          <td class="dim">${i + 1}</td>
          <td>${escapeHtml(p.name)}</td>
          <td class="num">${fmt(p.x)}</td>
          <td class="num">${fmt(p.y)}</td>
          <td class="num">${fmt(p.z)}</td>
          <td class="num">${i ? fmt(totals[i].leg) : '—'}</td>
          <td class="num">${fmt(totals[i].total)}</td>
          <td class="num"><button class="btn icon quiet" type="button" data-remove="${i}" aria-label="Remove ${escapeHtml(p.name)}">×</button></td>
        </tr>`).join('')
      : '<tr><td colspan="8" class="dim">No waypoints yet — add one on the left.</td></tr>';

    const walk = totals.length ? totals[totals.length - 1].total : 0;
    const box = boundingBox(points);
    const longest = totals.reduce((n, t) => Math.max(n, t.leg), 0);
    $('#walkTag').textContent = `${points.length} stop${points.length === 1 ? '' : 's'}`;
    $('#outLength').textContent = fmt(walk);
    $('#outLong').textContent = points.length > 1 ? `${fmt(longest)} blocks` : '—';
    $('#outSpread').textContent = box ? box.size.map((n) => fmt(n)).join(' × ') : '—';
    $('#outMinutes').textContent = walk ? `${Math.max(1, Math.round(walk / 4.3 / 60))} min` : '—';
  }

  function add() {
    const name = $('#name').value.trim() || `Stop ${points.length + 1}`;
    const point = {
      name,
      x: Math.round(num($('#x').value, 0)),
      y: Math.round(num($('#y').value, 0)),
      z: Math.round(num($('#z').value, 0)),
    };
    points.push(point);
    persist();
    $('#name').value = '';
    render();
    toast(`Added ${name}`);
  }

  on($('#addBtn'), 'click', add);
  on($('#name'), 'keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } });

  on($('#list'), 'click', (event) => {
    const btn = event.target.closest('[data-remove]');
    if (!btn) return;
    points.splice(Number(btn.dataset.remove), 1);
    persist();
    render();
  });

  on($('#clearBtn'), 'click', () => {
    if (!points.length) return;
    points = [];
    persist();
    render();
    status('Cleared.');
  });

  on($('#copyBtn'), 'click', () => {
    if (!points.length) { status('Nothing to copy yet.', true); return; }
    copy(listText(), 'Waypoints copied');
  });

  on($('#exportBtn'), 'click', () => {
    if (!points.length) { status('Nothing to export yet.', true); return; }
    downloadJSON({ version: 1, points }, 'waypoints.json');
    status(`Exported ${points.length} waypoints.`);
  });

  on($('#file'), 'change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const list = Array.isArray(data) ? data : data.points;
      if (!Array.isArray(list)) throw new Error('No points array');
      points = list
        .filter((p) => p && Number.isFinite(Number(p.x)))
        .map((p, i) => ({
          name: String(p.name || `Stop ${i + 1}`).slice(0, 40),
          x: Math.round(Number(p.x) || 0),
          y: Math.round(Number(p.y) || 0),
          z: Math.round(Number(p.z) || 0),
        }));
      persist();
      render();
      status(`Loaded ${points.length} waypoints.`);
    } catch {
      status('That file is not a waypoint list.', true);
    }
  });

  render();
}

if (typeof document !== 'undefined') init();

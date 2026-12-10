/* Texture Browser — the site's block textures, searchable. */

import { $, on, BLOCK_ENTRIES, textureUrl, copy, escapeHtml, toast } from '../../assets/lab.js';

function init() {
  const entries = [...BLOCK_ENTRIES].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  const grid = $('#grid');
  const qEl = $('#q');
  const zoomEl = $('#zoom');

  function render() {
    const q = qEl.value.trim().toLowerCase();
    const list = q
      ? entries.filter((e) => e.name.toLowerCase().includes(q) || String(e.id).includes(q))
      : entries;

    grid.style.gridTemplateColumns = `repeat(auto-fill, minmax(${Number(zoomEl.value)}px, 1fr))`;
    $('#count').textContent = `${list.length} / ${entries.length}`;
    $('#empty').hidden = list.length > 0;

    grid.innerHTML = list.slice(0, 600).map((entry) => {
      const url = textureUrl(entry.id);
      return `<div class="tex-card" data-id="${entry.id}" data-name="${escapeHtml(entry.name)}">
        ${url ? `<img src="${url}" alt="" loading="lazy" width="64" height="64">` : '<div class="swatch lg" style="background:#39485b;width:100%;height:auto;aspect-ratio:1"></div>'}
        <b title="${escapeHtml(entry.name)}">${escapeHtml(entry.name)}</b>
        <span>id ${entry.id}${url ? '' : ' · no texture'}</span>
      </div>`;
    }).join('') || '';
  }

  on(qEl, 'input', render);
  on(zoomEl, 'change', render);

  on(grid, 'click', (event) => {
    const card = event.target.closest('.tex-card');
    if (!card) return;
    copy(card.dataset.id, `${card.dataset.name} — id ${card.dataset.id}`);
  });

  on(grid, 'dblclick', (event) => {
    const card = event.target.closest('.tex-card');
    if (!card) return;
    const url = textureUrl(Number(card.dataset.id));
    if (!url) { toast('No texture for that block'); return; }
    const a = document.createElement('a');
    a.href = url;
    a.download = `${card.dataset.name.replace(/\s+/g, '-').toLowerCase()}.png`;
    document.body.append(a);
    a.click();
    a.remove();
    toast('Texture saved');
  });

  render();
}

if (typeof document !== 'undefined') init();

// Mesh Studio and Animation Studio: the same build tool with two front doors.
//
// Left: what goes into the model (colour boxes, any textured block, people,
// groups). Middle: the 3D view with move / turn / resize handles and the
// timeline. Right: the inspector for whatever is selected. The model, the
// view and the timeline all read one scene object, so a drag in the view, a
// number typed in the inspector and a key on the timeline are the same edit.
import {MeshView, useBlockNames} from './mesh3d.js';
import {BLOCK_NAMES} from './block-names.js';
import {
  newScene, newPart, newGroup, cloneScene, setKey, hasKey, removeKey, poseAt,
  sceneEnd, resolve, generateCode, PRESETS, EASES, POSES, LIMITS, PRECISIONS,
  quatRotate,
} from './mesh-core.js';

const STUDIO = document.body.dataset.studio === 'animation' ? 'Animation Studio' : 'Mesh Studio';
const AUTOSAVE = 'bloxdtools.mesh.autosave';
const EASE_OPTIONS = EASES;

useBlockNames(BLOCK_NAMES);

/* ------------------------------------------------------------------ state */

let idCounter = 0;
const nextId = (p) => { idCounter += 1; return `${p}${idCounter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`; };

const state = {
  scene: newScene({ name: STUDIO === 'Animation Studio' ? 'Untitled animation' : 'Untitled model' }),
  selected: null,
  time: 0,
  playing: false,
  loop: true,
  mode: 'translate',
  snap: false,
  px: 110,
  history: [],
  future: [],
  snapshot: null,
  folded: { add: false, model: false, look: false, shape: false, place: false, keys: false },
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const nodeById = (id) => state.scene.nodes.find((n) => n.id === id);
const selectedNode = () => nodeById(state.selected);
const partsOf = () => state.scene.nodes.filter((n) => n.kind === 'part');
const duration = () => Math.max(1, Math.round(sceneEnd(state.scene) * 100) / 100);

/* -------------------------------------------------------------- history */

function snapshot() {
  if (state.snapshot === null) state.snapshot = JSON.stringify(state.scene);
}
function commit() {
  if (state.snapshot !== null) {
    const now = JSON.stringify(state.scene);
    if (now !== state.snapshot) {
      state.history.push(state.snapshot);
      if (state.history.length > 80) state.history.shift();
      state.future.length = 0;
    }
    state.snapshot = null;
  }
  autosave();
  refresh();
}
function mutate(fn) {
  snapshot();
  fn();
  commit();
}
function undo() {
  if (!state.history.length) return;
  state.future.push(JSON.stringify(state.scene));
  state.scene = JSON.parse(state.history.pop());
  if (!nodeById(state.selected)) state.selected = null;
  autosave();
  refresh();
}
function redo() {
  if (!state.future.length) return;
  state.history.push(JSON.stringify(state.scene));
  state.scene = JSON.parse(state.future.pop());
  if (!nodeById(state.selected)) state.selected = null;
  autosave();
  refresh();
}

function autosave() {
  try { localStorage.setItem(AUTOSAVE, JSON.stringify(state.scene)); } catch { /* private mode */ }
}

/* ----------------------------------------------------------------- view */

const view = new MeshView($('#view'), {
  onSelect: (id) => { state.selected = id; refresh(); },
  onDragStart: () => snapshot(),
  onChange: () => { paintInspectorValues(); paintTimeline(); },
  onCommit: (kind) => { commit(); flash(kind === 'move' ? 'Moved' : kind === 'rotate' ? 'Turned' : 'Resized'); },
});
view.observeSize();

/* ------------------------------------------------------------ selection */

function select(id, { reveal = true } = {}) {
  state.selected = id;
  view.setSelected(id);
  if (reveal) {
    const row = $(`.model-row[data-id="${id}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }
  paintModel();
  paintInspector();
  paintTimeline();
}

/* --------------------------------------------------------------- scene */

function addPart(part, { name } = {}) {
  mutate(() => {
    state.scene.nodes.push(part);
    if (name) part.name = name;
  });
  select(part.id);
  return part;
}

function addBox() {
  const p = newPart({
    id: nextId('p'), name: `Box ${partsOf().length + 1}`, type: 'Box',
    pos: [0, 1, 0], size: [1, 1, 1], colour: '#8be8da',
  });
  addPart(p);
  flash('Colour box added');
}

function addBlock(name) {
  const p = newPart({
    id: nextId('p'), name, type: 'BloxdBlock', blockName: name,
    pos: [0, 1, 0], size: [1, 1, 1], colour: '#8b98a8',
  });
  addPart(p);
  flash(`${name} added`);
}

function addPerson() {
  const p = newPart({
    id: nextId('p'), name: `Person ${partsOf().length + 1}`, type: 'Person',
    pos: [0, 1, 0], size: [1, 2, 0.5], pose: 'standing', skin: 'default',
  });
  addPart(p);
  flash('Person added');
}

function addGroup() {
  const g = newGroup({ id: nextId('g'), name: `Group ${state.scene.nodes.filter((n) => n.kind === 'group').length + 1}`, pos: [0, 0, 0] });
  mutate(() => state.scene.nodes.push(g));
  select(g.id);
}

function descendants(id) {
  const out = [];
  const walk = (parent) => {
    for (const n of state.scene.nodes) if (n.parent === parent) { out.push(n); walk(n.id); }
  };
  walk(id);
  return out;
}

function deleteSelected() {
  const node = selectedNode();
  if (!node) return;
  const ids = new Set([node.id, ...descendants(node.id).map((n) => n.id)]);
  mutate(() => { state.scene.nodes = state.scene.nodes.filter((n) => !ids.has(n.id)); });
  state.selected = null;
  view.setSelected(null);
  refresh();
  flash('Deleted');
}

function duplicateSelected() {
  const node = selectedNode();
  if (!node) return;
  const copies = [];
  const ids = new Map();
  const cloneOne = (n, parent) => {
    const copy = JSON.parse(JSON.stringify(n));
    copy.id = nextId(n.kind === 'group' ? 'g' : 'p');
    copy.parent = parent;
    copy.name = `${n.name} copy`;
    if (copy.pos) copy.pos = [copy.pos[0] + 0.4, copy.pos[1], copy.pos[2] + 0.4];
    ids.set(n.id, copy.id);
    copies.push(copy);
    for (const child of state.scene.nodes.filter((x) => x.parent === n.id)) cloneOne(child, copy.id);
  };
  cloneOne(node, node.parent);
  mutate(() => state.scene.nodes.push(...copies));
  select(copies[0].id);
  flash('Duplicated');
}

/* ------------------------------------------------------- pose editing */

function writesToKey(node) {
  return !!(node.keys && node.keys.length);
}

function editPose(node, patch) {
  snapshot();
  const hasKey = (node.keys || []).find((k) => Math.abs(k.t - state.time) < 0.004);
  if (hasKey) {
    Object.assign(hasKey, patch);
  } else if (writesToKey(node)) {
    const base = poseAt(node, state.time);
    setKey(state.scene, node, state.time, { ...base, ...patch });
  } else {
    Object.assign(node, patch);
  }
}

/* ----------------------------------------------------------- add panel */

function paintBlocks(filter = '') {
  const list = $('#blockList');
  const needle = filter.trim().toLowerCase();
  const entries = Object.entries(BLOCK_NAMES)
    .map(([id, name]) => ({ id: Number(id), name }))
    .filter((b) => !needle || b.name.toLowerCase().includes(needle));
  list.innerHTML = entries.map((b) => `
    <button type="button" class="block-chip" data-block="${escapeAttr(b.name)}" title="Add ${escapeAttr(b.name)}">
      <span class="block-swatch" style="background-image:url('../../assets/textures/${textureName(b.id)}.png')"></span>
      <span>${escapeHtml(b.name)}</span>
    </button>`).join('');
  $('#blockCount').textContent = `${entries.length} blocks`;
}

let textureMap = null;
function textureName(id) {
  if (!textureMap) textureMap = TEXTURES;
  return textureMap[String(id)]?.top || 'stone';
}

/* --------------------------------------------------------- model list */

function paintModel() {
  const list = $('#modelList');
  const depthOf = (node) => {
    let d = 0;
    let p = node.parent;
    while (p) { d += 1; p = nodeById(p)?.parent; }
    return d;
  };
  list.innerHTML = state.scene.nodes.map((n) => `
    <div class="model-row${n.id === state.selected ? ' is-selected' : ''}" data-id="${n.id}" style="--depth:${depthOf(n)}">
      <button type="button" class="model-name" data-select="${n.id}">
        <span class="model-dot ${n.kind === 'group' ? 'is-group' : ''}" style="background:${n.kind === 'group' ? 'transparent' : n.type === 'Person' ? '#7fb7e8' : n.type === 'BloxdBlock' ? '#9ec3a1' : (n.colour || '#8be8da')}"></span>
        <span class="model-text">${escapeHtml(n.name)}</span>
        <span class="model-kind">${n.kind === 'group' ? 'group' : n.type === 'Person' ? 'person' : n.type === 'BloxdBlock' ? 'block' : 'box'}</span>
      </button>
      <button type="button" class="model-del" data-delete="${n.id}" title="Delete ${escapeAttr(n.name)}" aria-label="Delete ${escapeAttr(n.name)}">×</button>
    </div>`).join('') || '<p class="empty-note">Nothing yet — add a box, a block or a person.</p>';
  $('#modelSum').textContent = `${state.scene.nodes.length} node${state.scene.nodes.length === 1 ? '' : 's'}`;
  $('#stageCount').textContent = `${partsOf().length} part${partsOf().length === 1 ? '' : 's'}`;
  $('#stageEmpty')?.toggleAttribute('hidden', partsOf().length > 0);
  const sel = selectedNode();
  $('#inspectorTitle').textContent = sel ? sel.name : 'Nothing selected';
}

/* --------------------------------------------------------- inspector */

function fieldRow(label, inner, hint = '') {
  return `<label class="field"><span class="field-label">${label}</span>${inner}${hint ? `<span class="field-hint">${hint}</span>` : ''}</label>`;
}

function numberTriple(node, key, step = 0.05) {
  const value = node[key] || [0, 0, 0];
  return `<span class="triple">${['x', 'y', 'z'].map((axis, i) => `
    <label class="mini"><span>${axis}</span><input type="number" step="${step}" data-pose="${key}" data-axis="${i}" value="${round(value[i])}"></label>`).join('')}</span>`;
}

const round = (v) => Math.round(v * 1000) / 1000;

function paintInspector() {
  const node = selectedNode();
  const title = $('#inspectorTitle');
  if (title) title.textContent = node ? 'Inspector' : 'Nothing selected';
  const box = $('#inspector');
  if (!node) {
    box.innerHTML = `
      <section class="mcard inspector-card">
        <h2 class="inspector-head">What is in the model</h2>
        <p class="empty-note">Pick a part in the view or in the list. Drag the coloured handles in the view to move, turn or resize it.</p>
        <div class="stat-grid">
          <div><b>${partsOf().length}</b><span>parts</span></div>
          <div><b>${state.scene.nodes.filter((n) => n.kind === 'group').length}</b><span>groups</span></div>
          <div><b>${state.scene.nodes.reduce((n, x) => n + (x.keys?.length || 0), 0)}</b><span>keys</span></div>
          <div><b>${duration()}s</b><span>length</span></div>
        </div>
      </section>`;
    return;
  }
  const isGroup = node.kind === 'group';
  const isPerson = node.type === 'Person';
  const isBlock = node.type === 'BloxdBlock';
  const blockOptions = isBlock
    ? Object.entries(BLOCK_NAMES).map(([id, name]) => `<option value="${escapeAttr(name)}"${name === node.blockName ? ' selected' : ''}>${escapeHtml(name)}</option>`).join('')
    : '';

  box.innerHTML = `
    <section class="mcard inspector-card">
      <h2 class="inspector-head">${escapeHtml(node.name)}</h2>
      <div class="inspector-tabs" role="tablist">
        ${['look', 'shape', 'place', 'keys'].map((t) => `<button type="button" class="itab${state.folded[t] ? ' is-off' : ''}" data-tab="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
      </div>

      <div class="inspector-group${state.folded.look ? ' is-folded' : ''}" data-group="look">
        <h3>Look</h3>
        ${fieldRow('Name', `<input type="text" data-prop="name" value="${escapeAttr(node.name)}">`)}
        ${!isBlock && !isPerson && !isGroup ? fieldRow('Colour', `<input type="color" data-prop="colour" value="${escapeAttr(node.colour || '#8be8da')}">`) : ''}
        ${!isBlock && !isPerson && !isGroup ? fieldRow('Glow', `<input type="checkbox" data-prop="emissive"${node.emissive ? ' checked' : ''}>`, 'Draw the part bright, as if it lit the world.') : ''}
        ${isBlock ? fieldRow('Block', `<select data-prop="blockName">${blockOptions}</select>`) : ''}
        ${isPerson ? fieldRow('Pose', `<select data-prop="pose">${POSES.map((p) => `<option value="${p}"${p === node.pose ? ' selected' : ''}>${p}</option>`).join('')}</select>`) : ''}
        ${isPerson ? fieldRow('Skin', `<select data-prop="skin">${['default', 'cyan', 'builder'].map((s) => `<option value="${s}"${s === node.skin ? ' selected' : ''}>${s}</option>`).join('')}</select>`) : ''}
        ${node.kind === 'group' ? '<p class="field-hint">A group is moved, turned and resized with everything inside it.</p>' : ''}
      </div>

      <div class="inspector-group${state.folded.shape ? ' is-folded' : ''}" data-group="shape">
        <h3>Shape</h3>
        ${fieldRow('Size', numberTriple(node, 'size'))}
        <button type="button" class="btn tiny" data-size="1">Cube (1 × 1 × 1)</button>
      </div>

      <div class="inspector-group${state.folded.place ? ' is-folded' : ''}" data-group="place">
        <h3>Place</h3>
        ${fieldRow('Position', numberTriple(node, 'pos'))}
        ${fieldRow('Rotation', numberTriple(node, 'rot', 5))}
        <div class="row-buttons">
          <button type="button" class="btn tiny" data-place="floor">On the floor</button>
          <button type="button" class="btn tiny" data-place="centre">Centre</button>
        </div>
      </div>

      <div class="inspector-group${state.folded.keys ? ' is-folded' : ''}" data-group="keys">
        <h3>Keys at this time</h3>
        ${keysHtml(node)}
      </div>
    </section>`;
}

function keysHtml(node) {
  const keys = [...(node.keys || [])].sort((a, b) => a.t - b.t);
  if (!keys.length) return `<p class="empty-note">No keys yet. Move the part, then press <b>+ Key</b> (or K) and it stays where you put it.</p>`;
  return `<ul class="key-list">${keys.map((k) => `
    <li${Math.abs(k.t - state.time) < 0.004 ? ' class="is-here"' : ''}>
      <button type="button" class="key-time" data-goto="${k.t}">${k.t.toFixed(2)}s</button>
      <span class="key-ease">${EASES.find((e) => e.id === k.ease)?.label || k.ease}</span>
      <button type="button" class="key-del" data-keydel="${k.t}" aria-label="Delete key at ${k.t}s">×</button>
    </li>`).join('')}</ul>`;
}

function paintInspectorValues() {
  const node = selectedNode();
  if (!node) return;
  const key = (node.keys || []).find((k) => Math.abs(k.t - state.time) < 0.004);
  const src = key || node;
  $$('[data-pose]').forEach((input) => {
    const kind = input.dataset.pose;
    const axis = Number(input.dataset.axis);
    const value = src[kind]?.[axis];
    if (value === undefined) return;
    if (document.activeElement !== input) input.value = round(value);
  });
}

/* --------------------------------------------------------- timeline */

function paintTimeline() {
  const total = Math.max(duration(), state.time, 1);
  const rows = $('#tlRows');
  const px = state.px;
  const width = Math.max(320, total * px + 32);
  $('#tlTotal').textContent = `/ ${duration()}s`;
  const ruler = Array.from({ length: Math.floor(total) + 1 }, (_, i) => `<span class="tl-tick" style="left:${i * px}px">${i}s</span>`).join('');
  const nodes = state.scene.nodes;
  const body = nodes.map((n) => {
    const keys = (n.keys || []).map((k) => `
      <button type="button" class="tl-key${Math.abs(k.t - state.time) < 0.004 ? ' is-here' : ''}" data-key="${n.id}" data-t="${k.t}" data-ease="${k.ease}" style="left:${k.t * px}px" title="${n.name} at ${k.t}s (${k.ease})"></button>`).join('');
    return `<div class="tl-row${n.id === state.selected ? ' is-selected' : ''}" data-row="${n.id}">
      <button type="button" class="tl-label" data-select="${n.id}">${escapeHtml(n.name)}</button>
      <div class="tl-track" data-track="${n.id}" style="width:${width}px">${keys}</div>
    </div>`;
  }).join('') || '<p class="empty-note tl-empty">Add a part to see its keys here.</p>';

  rows.innerHTML = `<div class="tl-row tl-ruler-row"><span class="tl-label tl-ruler-label">Time</span><div class="tl-track tl-ruler" style="width:${width}px">${ruler}</div></div>${body}
    <div class="tl-playhead" style="left:calc(var(--label-width) + ${state.time * px}px)"></div>`;
  rows.style.setProperty('--tl-width', `${width + 132}px`);
}

function seek(t, { clampTo = true } = {}) {
  state.time = Math.max(0, clampTo ? Math.min(t, Math.max(duration(), 0.1)) : t);
  state.time = Math.round(state.time * 1000) / 1000;
  const input = $('#timeInput');
  if (document.activeElement !== input) input.value = state.time.toFixed(2);
  view.setTime(state.time);
  paintTimeline();
  paintInspectorValues();
  paintBlockAtTime();
  syncEase();
}

function paintBlockAtTime() {
  // Kept for the animation variant: the play button says what is happening.
  const btn = $('#playBtn');
  if (!btn) return;
  const use = btn.querySelector('use');
  if (use) use.setAttribute('href', `../../assets/icons.svg#${state.playing ? 'pause' : 'play'}`);
  btn.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
  btn.dataset.tip = state.playing ? 'Pause · Space' : 'Play · Space';
}

function syncEase() {
  const sel = $('#easeSel');
  const node = selectedNode();
  if (!sel) return;
  const key = node && (node.keys || []).find((k) => Math.abs(k.t - state.time) < 0.02);
  sel.value = key ? key.ease : sel.value || 'smooth';
  sel.title = key ? 'How this key is reached' : 'The easing used for the next key';
}

/* ----------------------------------------------------- playing back */

let playRaf = 0;
let playLast = 0;
function togglePlay() {
  state.playing = !state.playing;
  if (state.playing) {
    playLast = performance.now();
    const step = (now) => {
      if (!state.playing) return;
      const dt = Math.min(0.05, (now - playLast) / 1000);
      playLast = now;
      let t = state.time + dt;
      if (t > duration()) {
        if (state.loop) t = 0;
        else { t = duration(); state.playing = false; }
      }
      seek(t);
      playRaf = requestAnimationFrame(step);
    };
    playRaf = requestAnimationFrame(step);
  } else {
    cancelAnimationFrame(playRaf);
  }
  paintBlockAtTime();
}

/* ------------------------------------------------------------- export */

let codeOut = '';
function openExport() {
  const dlg = $('#exportDialog');
  if (!dlg) return;
  updateExport();
  dlg.showModal();
}

function updateExport() {
  const target = $('#exTarget').value;
  const precision = Number($('#exPrecision').value);
  const out = generateCode(state.scene, { target, precision, loop: state.loop });
  codeOut = out.code;
  $('#exCode').textContent = out.code;
  const pct = Math.round((out.chars / LIMITS.chars) * 100);
  $('#exMeter').style.width = `${Math.min(100, pct)}%`;
  $('#exMeter').classList.toggle('is-over', out.over);
  $('#exChars').textContent = `${out.chars.toLocaleString()} / ${LIMITS.chars.toLocaleString()} characters`;
  $('#exLines').textContent = `${out.lines} / ${LIMITS.lines} lines`;
  $('#exWarn').hidden = !out.over;
  $('#exPlaceRow').hidden = target !== 'world';
}

/* -------------------------------------------------------------- events */

function bind() {
  $('#addBox').addEventListener('click', addBox);
  $('#addPerson').addEventListener('click', addPerson);
  $('#addGroup').addEventListener('click', addGroup);
  $('#blockSearch').addEventListener('input', (e) => paintBlocks(e.target.value));
  $('#blockList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-block]');
    if (btn) addBlock(btn.dataset.block);
  });

  let lastRowClick = {id: null, t: 0};
  $('#modelList').addEventListener('click', (e) => {
    const del = e.target.closest('[data-delete]');
    if (del) {
      const node = nodeById(del.dataset.delete);
      if (!node) return;
      const ids = new Set([node.id, ...descendants(node.id).map((n) => n.id)]);
      mutate(() => { state.scene.nodes = state.scene.nodes.filter((n) => !ids.has(n.id)); });
      if (ids.has(state.selected)) { state.selected = null; view.setSelected(null); }
      refresh();
      return;
    }
    const sel = e.target.closest('[data-select]');
    if (!sel) return;
    // Two clicks on the same row inside half a second centre that node. The
    // list re-renders on every click, so the timing is kept by hand.
    const id = sel.dataset.select;
    const now = performance.now();
    const twice = lastRowClick.id === id && now - lastRowClick.t < 420;
    lastRowClick = {id, t: now};
    select(id);
    if (twice) view.frame(id);
  });



  $$('.mcard-head').forEach((head) => {
    head.addEventListener('click', () => {
      const card = head.closest('.mcard');
      const body = card.querySelector('.mcard-body');
      const folded = body.classList.toggle('is-collapsed');
      head.setAttribute('aria-expanded', String(!folded));
    });
  });

  $$('[data-dup]').forEach((b) => b.addEventListener('click', duplicateSelected));
  $$('[data-del]').forEach((b) => b.addEventListener('click', deleteSelected));
  $('#easeSel').innerHTML = EASE_OPTIONS.map((e) => `<option value="${e.id}">${e.label}</option>`).join('');

  $('#modeSeg').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    setMode(btn.dataset.mode);
  });
  $('#snapBox').addEventListener('change', (e) => { state.snap = e.target.checked; view.setSnap(state.snap); });
  $('#frameBtn').addEventListener('click', () => view.frame());
  $('#gridBtn')?.addEventListener('click', (e) => {
    const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', String(on));
    view.setGrid(on);
  });
  $('#zenBtn')?.addEventListener('click', (e) => {
    const on = !document.body.classList.contains('is-zen');
    document.body.classList.toggle('is-zen', on);
    e.currentTarget.setAttribute('aria-pressed', String(on));
    requestAnimationFrame(() => { view.resize(); });
  });
  // The hint chips have done their job once the view has been touched.
  const hints = $('#stageHints');
  const dropHints = () => hints?.classList.add('is-gone');
  $('#view')?.addEventListener('pointerdown', dropHints, {once: true});
  $('#view')?.addEventListener('wheel', dropHints, {once: true, passive: true});

  $('#playBtn').addEventListener('click', togglePlay);
  $('#loopBox').addEventListener('change', (e) => { state.loop = e.target.checked; });
  $('#timeInput').addEventListener('change', (e) => seek(Number(e.target.value) || 0));
  $('#addKeyBtn').addEventListener('click', () => addKey());
  $('#delKeyBtn').addEventListener('click', () => removeKeyAt());
  $('#easeSel').addEventListener('change', (e) => {
    const node = selectedNode();
    if (!node) return;
    const key = (node.keys || []).find((k) => Math.abs(k.t - state.time) < 0.02);
    if (!key) { flash('No key here — the easing is used for the next key'); return; }
    mutate(() => { key.ease = e.target.value; });
    flash('Easing changed');
  });

  $('#zoomIn').addEventListener('click', () => { state.px = clamp(state.px * 1.3, 30, 420); paintTimeline(); });
  $('#zoomOut').addEventListener('click', () => { state.px = clamp(state.px / 1.3, 30, 420); paintTimeline(); });

  $('#tlRows').addEventListener('click', (e) => {
    const key = e.target.closest('.tl-key');
    if (key) { seek(Number(key.dataset.t)); select(key.dataset.key); return; }
    const sel = e.target.closest('[data-select]');
    if (sel) { select(sel.dataset.select); return; }
    const track = e.target.closest('[data-track]');
    if (track) {
      const rect = track.getBoundingClientRect();
      seek((e.clientX - rect.left) / state.px);
    }
  });

  $('#tlRows').addEventListener('pointerdown', (e) => {
    const key = e.target.closest('.tl-key');
    if (!key) return;
    const node = nodeById(key.dataset.key);
    const from = Number(key.dataset.t);
    const start = e.clientX;
    key.setPointerCapture?.(e.pointerId);
    snapshot();
    const move = (ev) => {
      const dt = (ev.clientX - start) / state.px;
      let t = Math.max(0, Math.round((from + dt) * 100) / 100);
      const k = node.keys.find((x) => Math.abs(x.t - from) < 0.004);
      if (!k) return;
      k.t = t;
      paintTimeline();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      node.keys.sort((a, b) => a.t - b.t);
      commit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  // Inspector: any change is one undo step.
  $('#inspector').addEventListener('focusin', (e) => {
    if (e.target.matches('input,select')) snapshot();
  });
  $('#inspector').addEventListener('input', (e) => {
    const el = e.target;
    const node = selectedNode();
    if (!node) return;
    if (el.dataset.pose) {
      const kind = el.dataset.pose;
      const axis = Number(el.dataset.axis);
      const pose = poseAt(node, state.time);
      const next = { pos: [...pose.pos], rot: [...pose.rot], size: [...pose.size] };
      next[kind][axis] = Number(el.value) || 0;
      editPose(node, next);
      view.setScene(state.scene);
      paintTimeline();
      return;
    }
    const prop = el.dataset.prop;
    if (!prop) return;
    if (el.type === 'checkbox') node[prop] = el.checked;
    else node[prop] = el.value;
    if (prop === 'name') { paintModel(); $('#inspectorTitle').textContent = node.name; }
    view.setScene(state.scene);
    paintTimeline();
  });
  $('#inspector').addEventListener('change', () => commit());
  $('#inspector').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (tab) {
      const group = $(`[data-group="${tab.dataset.tab}"]`);
      group?.classList.toggle('is-folded');
      tab.classList.toggle('is-off');
      return;
    }
    const gotoBtn = e.target.closest('[data-goto]');
    if (gotoBtn) { seek(Number(gotoBtn.dataset.goto)); return; }
    const del = e.target.closest('[data-keydel]');
    if (del) { removeKeyAt(Number(del.dataset.keydel)); return; }
    const sizeBtn = e.target.closest('[data-size]');
    if (sizeBtn) {
      const node = selectedNode();
      if (!node) return;
      mutate(() => { node.size = [1, 1, 1]; });
      return;
    }
    const place = e.target.closest('[data-place]');
    if (place) {
      const node = selectedNode();
      if (!node) return;
      mutate(() => {
        const world = resolve(state.scene, state.time).get(node.id);
        if (place.dataset.place === 'floor') node.pos = [node.pos[0], node.pos[1] - (world.pos[1] - world.size[1] / 2), node.pos[2]];
        else node.pos = [0, node.size[1] / 2, 0];
      });
    }
  });

  $$('[data-open]').forEach((btn) => btn.addEventListener('click', () => {
    const dlg = $(btn.dataset.open);
    if (!dlg) return;
    if (dlg.id === 'exportDialog') updateExport();
    dlg.showModal();
  }));
  $$('[data-close]').forEach((btn) => btn.addEventListener('click', () => btn.closest('dialog')?.close()));

  $('#exportDialog')?.addEventListener('change', (e) => { if (e.target.matches('select,input')) updateExport(); });
  $('#exCopy')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(codeOut); flash('Code copied'); } catch { flash('Copy failed — select the code'); }
  });
  $('#exDownload')?.addEventListener('click', () => download(`${slug(state.scene.name)}.js`, codeOut, 'text/javascript'));

  $('#newModel')?.addEventListener('click', () => {
    mutate(() => { state.scene = newScene({ name: 'Untitled model' }); state.selected = null; });
    view.frame();
    flash('New model');
  });
  $('#saveModel')?.addEventListener('click', saveModel);
  $('#libraryBtn')?.addEventListener('click', () => { paintLibrary(); $('#libraryDialog')?.showModal(); });
  $('#libraryList')?.addEventListener('click', onLibraryClick);
  $('#openModelFile')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const scene = JSON.parse(await file.text());
      if (!scene || !Array.isArray(scene.nodes)) throw new Error('not a model');
      mutate(() => { state.scene = scene; state.selected = null; });
      view.frame();
      flash('Model opened');
    } catch { flash('That file is not a model'); }
    e.target.value = '';
  });
  $('#shareBtn')?.addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}#${encodeScene(state.scene)}`;
    try { await navigator.clipboard.writeText(url); flash('Link copied'); } catch { flash('Could not copy the link'); }
    history.replaceState(null, '', url);
  });
  $('#undoBtn')?.addEventListener('click', undo);
  $('#redoBtn')?.addEventListener('click', redo);

  buildExamples();

  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => { view.resize(); paintTimeline(); });
}


/* --------------------------------------------------------- model library */

const LIBRARY = 'bloxdtools.mesh.library.v1';

const readLibrary = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(LIBRARY) || '[]');
    return Array.isArray(raw) ? raw.filter((m) => m && m.scene && m.scene.nodes) : [];
  } catch { return []; }
};

const writeLibrary = (list) => {
  try { localStorage.setItem(LIBRARY, JSON.stringify(list.slice(0, 24))); } catch { /* full or private */ }
};

function saveModel() {
  const scene = state.scene;
  const list = readLibrary();
  const entry = {id: `m${Date.now().toString(36)}`, name: scene.name || 'Untitled model', at: Date.now(), scene};
  const named = list.findIndex((m) => m.name === entry.name);
  if (named >= 0) list[named] = {...entry, id: list[named].id};
  else list.unshift(entry);
  writeLibrary(list);
  download(`${slug(scene.name)}.json`, JSON.stringify(scene, null, 2), 'application/json');
  flash('Saved to this browser and downloaded');
  paintLibrary();
}

function paintLibrary() {
  const list = $('#libraryList');
  if (!list) return;
  const models = readLibrary();
  list.classList.toggle('is-empty', !models.length);
  if (!models.length) {
    list.innerHTML = '<p class="empty-note">Nothing saved yet. <b>Save</b> puts the model you are working on here.</p>';
    return;
  }
  list.innerHTML = '';
  for (const model of models) {
    const card = document.createElement('div');
    card.className = 'example-card library-card';
    card.dataset.model = model.id;
    const canvas = document.createElement('canvas');
    canvas.className = 'example-thumb';
    canvas.width = 168;
    canvas.height = 105;
    try { drawSceneThumb(canvas, model.scene); } catch { /* a broken entry must not break the dialog */ }
    const b = document.createElement('b');
    b.textContent = model.name;
    const meta = document.createElement('span');
    meta.textContent = `${model.scene.nodes.length} node${model.scene.nodes.length === 1 ? '' : 's'} · ${new Date(model.at).toLocaleDateString()}`;
    const row = document.createElement('div');
    row.className = 'library-actions';
    row.innerHTML = '<button type="button" class="tb" data-open-model>Open</button><button type="button" class="tb danger" data-drop-model>Delete</button>';
    card.append(canvas, b, meta, row);
    list.append(card);
  }
}

function onLibraryClick(event) {
  const card = event.target.closest('[data-model]');
  if (!card) return;
  const models = readLibrary();
  const model = models.find((m) => m.id === card.dataset.model);
  if (!model) return;
  if (event.target.closest('[data-drop-model]')) {
    writeLibrary(models.filter((m) => m.id !== model.id));
    paintLibrary();
    flash('Model removed');
    return;
  }
  if (event.target.closest('[data-open-model]') || event.target === card || event.target.tagName === 'CANVAS') {
    mutate(() => { state.scene = JSON.parse(JSON.stringify(model.scene)); state.selected = null; });
    seek(0);
    view.frame();
    $('#libraryDialog')?.close();
    flash(`${model.name} opened`);
  }
}

/** The same isometric sketch the examples use, for a whole scene. */
function drawSceneThumb(canvas, scene) {
  const parts = (scene.nodes || []).filter((n) => n.kind !== 'group');
  const body = parts.find((n) => n.colour && !/ribbon|bow/i.test(n.name)) || parts.find((n) => n.colour) || {colour: '#7fe7d6'};
  drawExampleThumb(canvas, {build: () => scene}, body.colour);
}

/* ------------------------------------------------------- examples */

const mixHex = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(k < 1 ? v * k : v + (255 - v) * (k - 1)))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

/** A tiny isometric cube in the preset's own colour, so cards read at a glance. */
function drawExampleThumb(canvas, preset, override) {
  const scene = preset.build();
  const parts = scene.nodes.filter((n) => n.type !== 'Group');
  const body = override ? {colour: override} : parts.find((n) => n.colour && !/ribbon|bow/i.test(n.name)) || {colour: '#59c9b4'};
  const ribbon = parts.find((n) => /ribbon|bow/i.test(n.name));
  const c = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  c.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h * 0.58, s = Math.min(w, h) * 0.3;
  const colour = body.colour || '#59c9b4';
  const poly = (pts, fill) => {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  };
  const top = [[cx, cy - s * 0.95], [cx + s, cy - s * 0.5], [cx, cy - s * 0.05], [cx - s, cy - s * 0.5]];
  const left = [[cx - s, cy - s * 0.5], [cx, cy - s * 0.05], [cx, cy + s * 0.9], [cx - s, cy + s * 0.45]];
  const right = [[cx + s, cy - s * 0.5], [cx, cy - s * 0.05], [cx, cy + s * 0.9], [cx + s, cy + s * 0.45]];
  poly(left, mixHex(colour, 0.72));
  poly(right, mixHex(colour, 0.9));
  poly(top, mixHex(colour, 1.16));
  if (ribbon) {
    const rc = ribbon.colour || '#f5e2a8';
    const b = s * 0.16;
    c.strokeStyle = rc;
    c.lineWidth = Math.max(2, b * 0.5);
    c.beginPath();
    c.moveTo(cx - b, cy - s * 0.62);
    c.lineTo(cx + b, cy - s * 0.36);
    c.stroke();
    c.beginPath();
    c.moveTo(cx + s * 0.5, cy - s * 0.28);
    c.lineTo(cx + s * 0.5, cy + s * 0.62);
    c.stroke();
  }
}

function buildExamples() {
  const list = $('#examplesList');
  if (!list) return;
  list.innerHTML = '';
  for (const preset of PRESETS) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'example-card';
    card.dataset.example = preset.id;
    const canvas = document.createElement('canvas');
    canvas.className = 'example-thumb';
    canvas.width = 84; canvas.height = 84;
    try { drawExampleThumb(canvas, preset); } catch { /* a broken preset must not break the dialog */ }
    const b = document.createElement('b');
    b.textContent = preset.label;
    const span = document.createElement('span');
    span.textContent = preset.hint;
    card.append(canvas, b, span);
    card.addEventListener('click', () => {
      mutate(() => { state.scene = preset.build(); state.selected = null; });
      $('#examplesDialog')?.close();
      view.frame();
      seek(0);
      flash(`${preset.label} loaded`);
    });
    list.append(card);
  }
}

function setMode(mode) {
  state.mode = mode;
  view.setMode(mode);
  $$('#modeSeg [data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
}

function addKey() {
  const node = selectedNode();
  if (!node) { flash('Pick a part first'); return; }
  mutate(() => {
    const pose = poseAt(node, state.time);
    setKey(state.scene, node, state.time, pose, $('#easeSel')?.value || 'smooth');
  });
  flash(`Key at ${state.time.toFixed(2)}s`);
}

function removeKeyAt(t = state.time) {
  const node = selectedNode();
  if (!node) return;
  const key = (node.keys || []).find((k) => Math.abs(k.t - t) < 0.02);
  if (!key) { flash('No key here'); return; }
  mutate(() => removeKey(node, key.t));
  flash('Key removed');
}

function onKey(e) {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (e.key === 'Escape') { document.querySelector('dialog[open]')?.close(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveModel(); return; }
  if (typing) return;
  if (e.key === '?' || (e.shiftKey && e.key === '/')) { e.preventDefault(); $('#shortcutsDialog')?.showModal(); return; }
  if (e.key === 'Escape') { state.selected = null; refresh(); return; }
  if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    if (e.shiftKey) removeKeyAt(); else deleteSelected();
  } else if (e.key.toLowerCase() === 'k') addKey();
  else if (e.key.toLowerCase() === 'w') setMode('translate');
  else if (e.key.toLowerCase() === 'e') setMode('rotate');
  else if (e.key.toLowerCase() === 'r') setMode('scale');
  else if (e.key.toLowerCase() === 'f') view.frame(state.selected || undefined);
  else if (e.key === 'ArrowLeft') { e.preventDefault(); seek(state.time - (e.shiftKey ? 0.5 : 0.05)); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); seek(state.time + (e.shiftKey ? 0.5 : 0.05)); }
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const node = selectedNode();
    if (!node) return;
    e.preventDefault();
    const d = e.key === 'ArrowUp' ? 0.25 : -0.25;
    mutate(() => editPose(node, { pos: [node.pos[0], (poseAt(node, state.time).pos[1]) + d, node.pos[2]] }));
  }
}

/* ------------------------------------------------------------- helpers */

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const escapeAttr = escapeHtml;

function slug(name) {
  return String(name || 'model').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'model';
}

function download(name, text, type) {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

let flashTimer = 0;
function flash(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-on');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => el.classList.remove('is-on'), 1600);
}

function encodeScene(scene) {
  const json = JSON.stringify(scene);
  return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeScene(hash) {
  try {
    const b64 = hash.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(b64))));
  } catch { return null; }
}

/* ---------------------------------------------------------------- boot */

function refresh() {
  view.setScene(state.scene);
  view.setSelected(state.selected);
  paintModel();
  paintInspector();
  paintTimeline();
  paintBlockAtTime();
  syncEase();
  $('#undoBtn')?.toggleAttribute('disabled', !state.history.length);
  $('#redoBtn')?.toggleAttribute('disabled', !state.future.length);
}

function init() {
  // The texture manifest imports once so the block chips can show real textures.
  bind();
  setMode('translate');
  const shared = location.hash ? decodeScene(location.hash.slice(1)) : null;
  let scene = shared;
  if (!scene) {
    try {
      const saved = localStorage.getItem(AUTOSAVE);
      if (saved) scene = JSON.parse(saved);
    } catch { /* ignore */ }
  }
  if (scene && Array.isArray(scene.nodes)) state.scene = scene;
  else state.scene = PRESETS[0].build();
  state.scene.nodes.forEach((n) => {
    // Keep generated ids unique against restored scenes.
    if (typeof n.id === 'string' && /^[pg][0-9a-z]+$/.test(n.id)) {
      const base = parseInt(n.id.slice(1), 36);
      if (Number.isFinite(base)) idCounter = Math.max(idCounter, Math.min(base, 9999));
    }
  });
  paintBlocks('');
  refresh();
  seek(0);
  requestAnimationFrame(() => { view.resize(); view.frame(); });
  if (STUDIO === 'Animation Studio') {
    state.folded.keys = false;
    togglePlay();
  }
}

init();

window.meshStudio = {
  get scene() { return state.scene; },
  get selected() { return state.selected; },
  get time() { return state.time; },
  state,
  select,
  seek,
  addBox,
  addBlock,
  addPerson,
  addGroup,
  addKey,
  removeKeyAt,
  deleteSelected,
  duplicateSelected,
  setMode,
  undo,
  redo,
  exportCode: (options = {}) => generateCode(state.scene, options),
  code: () => generateCode(state.scene, { target: 'world' }).code,
  refresh,
  view,
};

// The texture map used by the block chips: same manifest the preview reads.
import {BLOCK_TEXTURES as TEXTURES} from './texture-manifest.js';
import {preloadTextures} from './textures.js';

const ALL_BLOCK_IDS = Object.keys(BLOCK_NAMES).map(Number);
preloadTextures(ALL_BLOCK_IDS, {sides: true}).then(() => view.invalidate()).catch(() => {});

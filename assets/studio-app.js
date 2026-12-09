// The editor behind Mesh Studio and Animation Studio.
//
// One controller, two tools: Mesh Studio is the building desk (parts, groups,
// materials, first pose), Animation Studio is the timeline desk (keys, easing,
// playback, loop). Both use the same model, the same 3D view and the same Bloxd
// exporter, so a model made in one opens in the other.
import {
  BLOCKS, EASES, MESH_TYPES, POSES, PRESETS, LIMITS, PRECISIONS,
  cloneScene, easeCode, generateCode, hasKey, newGroup, newPart, newScene,
  orderedNodes, poseAt, removeKey, sceneEnd, setKey,
} from './mesh-core.js';
import {MeshView} from './mesh3d.js';

const $ = (id) => document.getElementById(id);
const mode = document.body.dataset.studio === 'anim' ? 'anim' : 'mesh';
const STORE = mode === 'anim' ? 'bloxdtools.anim.scene.v1' : 'bloxdtools.mesh.scene.v1';
const fmt = (n, d = 2) => (Math.round(n * 100) / 100).toFixed(d).replace(/\.?0+$/, '') || '0';

let scene = null;
let selected = null;
let time = 0;
let playing = false;
let target = 'world';
let codeFile = 'world';
let history = [];
let future = [];
let view = null;

/* ------------------------------------------------------------------ state */

let lastSnap = 0;
function snapshotThrottled() {
  if (performance.now() - lastSnap < 700) return;
  lastSnap = performance.now();
  snapshot();
}

function snapshot() {
  history.push(JSON.stringify(scene));
  if (history.length > 40) history.shift();
  future = [];
}

function undo() {
  if (!history.length) return;
  future.push(JSON.stringify(scene));
  scene = JSON.parse(history.pop());
  selected = scene.nodes.some((n) => n.id === selected) ? selected : scene.nodes[0]?.id || null;
  refresh('Undone.');
}

function redo() {
  if (!future.length) return;
  history.push(JSON.stringify(scene));
  scene = JSON.parse(future.pop());
  refresh('Redone.');
}

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(scene));
  } catch {
    /* private mode: the model still works, it just is not remembered */
  }
}

function restore() {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.nodes?.length ? parsed : null;
  } catch {
    return null;
  }
}

const nodeById = (id) => scene.nodes.find((n) => n.id === id);
const selectedNode = () => nodeById(selected);

/* ------------------------------------------------------------------- view */

function initView() {
  view = new MeshView($('view'), {
    onSelect: (id) => {
      selected = id;
      buildTree();
      buildInspector();
      buildTimeline();
      view.setSelected(id);
    },
    onBackground: () => {
      selected = null;
      buildTree();
      buildInspector();
      buildTimeline();
      view.setSelected(null);
    },
    onDrag: (id, dx, dy, shift) => {
      const node = nodeById(id);
      if (!node) return;
      snapshotThrottled();
      const scale = (0.0045 * view.dist) / 9;
      const yaw = view.yaw;
      if (shift) {
        node.pos[1] = Math.max(-2, node.pos[1] - dy * scale);
      } else {
        node.pos[0] += (dx * Math.cos(yaw) - dy * Math.sin(yaw)) * scale;
        node.pos[2] += (dx * Math.sin(yaw) + dy * Math.cos(yaw)) * scale;
      }
      node.pos = node.pos.map((v) => Math.round(v * 100) / 100);
      buildInspector();
      save();
      view.setScene(scene);
    },
  });
  view.setScene(scene);
  view.start();
}

/* ------------------------------------------------------------------- tree */

function treeRows() {
  const rows = [];
  const walk = (parent, depth) => {
    for (const node of scene.nodes.filter((n) => n.parent === parent)) {
      rows.push({node, depth});
      if (node.kind === 'group') walk(node.id, depth + 1);
    }
  };
  walk(null, 0);
  for (const node of scene.nodes) if (!rows.some((r) => r.node === node)) rows.push({node, depth: 0});
  return rows;
}

function buildTree() {
  const tree = $('tree');
  tree.innerHTML = '';
  for (const {node, depth} of treeRows()) {
    const row = document.createElement('div');
    row.className = 'tree-row' + (depth ? ' child' : '');
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    row.setAttribute('aria-selected', String(node.id === selected));
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = node.kind === 'group' ? '#3a4a5e' : node.type === 'BloxdBlock' ? '#6f8fb0' : node.colour;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = node.name;
    const kind = document.createElement('span');
    kind.className = 'kind';
    kind.textContent = node.kind === 'group' ? 'GROUP' : node.type === 'BloxdBlock' ? 'BLOCK' : node.type === 'Person' ? 'PERSON' : 'BOX';
    row.append(swatch, name, kind);
    if (node.kind === 'part' || node.kind === 'group') {
      const x = document.createElement('button');
      x.className = 'x';
      x.type = 'button';
      x.title = 'Delete';
      x.textContent = '×';
      x.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteNode(node.id);
      });
      row.append(x);
    }
    row.addEventListener('click', () => {
      selected = node.id;
      buildTree();
      buildInspector();
      buildTimeline();
      view.setSelected(node.id);
    });
    tree.append(row);
  }
  $('viewStats').textContent = `${scene.nodes.filter((n) => n.kind === 'part').length} parts · ${scene.nodes.filter((n) => n.kind === 'group').length} groups`;
}

/* -------------------------------------------------------------- inspector */

function field(label, input, valueId) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.textContent = label;
  if (valueId) {
    const val = document.createElement('span');
    val.className = 'val';
    val.id = valueId;
    lab.append(val);
  }
  wrap.append(lab);
  const holder = document.createElement('div');
  holder.append(input);
  wrap.append(holder);
  return wrap;
}

function numberRow(node, axis, prop, step = 0.05, min = -12, max = 12) {
  const row = document.createElement('div');
  row.className = 'row';
  axis.forEach((ax, i) => {
    const input = document.createElement('input');
    input.type = 'number';
    input.step = String(step);
    input.min = String(min);
    input.max = String(max);
    input.value = fmt(node[prop][i]);
    input.setAttribute('aria-label', `${prop} ${ax}`);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      if (!Number.isFinite(v)) return;
      snapshot();
      node[prop][i] = v;
      save();
      view.setScene(scene);
      if (prop === 'size') view.setScene(scene);
    });
    row.append(input);
  });
  return row;
}

function buildInspector() {
  const body = $('inspectorBody');
  const title = $('inspectorTitle');
  body.innerHTML = '';
  const node = selectedNode();
  if (!node) {
    title.textContent = 'Nothing picked';
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'Pick a part in the list or click it in the view. Add a box to start.';
    body.append(p);
    return;
  }
  title.textContent = node.name;

  // Name.
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.value = node.name;
  nameInput.maxLength = 28;
  nameInput.addEventListener('input', () => {
    node.name = nameInput.value.slice(0, 28);
    title.textContent = node.name;
    buildTree();
    save();
  });
  body.append(field('Name', nameInput));

  if (node.kind === 'part') {
    const type = document.createElement('select');
    for (const t of MESH_TYPES) {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.label;
      o.selected = t.id === node.type;
      type.append(o);
    }
    type.addEventListener('change', () => {
      snapshot();
      node.type = type.value;
      node.name = node.name || type.value;
      save();
      buildInspector();
      buildTree();
      view.setScene(scene);
    });
    body.append(field('Part type', type));
  }

  const posField = document.createElement('div');
  posField.className = 'field';
  const posLabel = document.createElement('label');
  posLabel.textContent = 'Position (blocks)';
  posField.append(posLabel, numberRow(node, ['X', 'Y', 'Z'], 'pos'));
  body.append(posField);

  const rotField = document.createElement('div');
  rotField.className = 'field';
  const rotLabel = document.createElement('label');
  rotLabel.textContent = 'Turn (degrees)';
  rotField.append(rotLabel, numberRow(node, ['X', 'Y', 'Z'], 'rot', 5, -360, 360));
  body.append(rotField);

  if (node.kind === 'part' && node.type !== 'Person') {
    const sizeField = document.createElement('div');
    sizeField.className = 'field';
    const sizeLabel = document.createElement('label');
    sizeLabel.textContent = 'Size (blocks)';
    sizeField.append(sizeLabel, numberRow(node, ['W', 'H', 'D'], 'size', 0.05, 0.05, 12));
    body.append(sizeField);
  }
  if (node.kind === 'part' && node.type === 'Person') {
    const scale = document.createElement('input');
    scale.type = 'number';
    scale.min = '0.2';
    scale.max = '4';
    scale.step = '0.05';
    scale.value = fmt(node.size[0]);
    scale.addEventListener('input', () => {
      const v = Number(scale.value);
      if (!Number.isFinite(v)) return;
      snapshot();
      node.size = [v, v, v];
      save();
      view.setScene(scene);
    });
    body.append(field('Person scale', scale));
    const pose = document.createElement('select');
    for (const p of POSES) {
      const o = document.createElement('option');
      o.value = p;
      o.textContent = p;
      o.selected = p === node.pose;
      pose.append(o);
    }
    pose.addEventListener('change', () => {
      snapshot();
      node.pose = pose.value;
      save();
      view.setScene(scene);
    });
    body.append(field('Pose', pose));
  }

  if (node.kind === 'part' && node.type === 'Box') {
    const colour = document.createElement('input');
    colour.type = 'color';
    colour.value = node.colour;
    colour.addEventListener('input', () => {
      node.colour = colour.value;
      save();
      buildTree();
      view.setScene(scene);
    });
    body.append(field('Colour', colour));
    const em = document.createElement('label');
    em.className = 'chip';
    em.style.display = 'inline-flex';
    em.style.gap = '7px';
    em.style.alignItems = 'center';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !!node.emissive;
    box.addEventListener('change', () => {
      node.emissive = box.checked;
      save();
      view.setScene(scene);
    });
    em.append(box, document.createTextNode('Glows in the dark'));
    const holder = document.createElement('div');
    holder.className = 'field';
    holder.append(em);
    body.append(holder);
  }

  if (node.kind === 'part' && node.type === 'BloxdBlock') {
    const sel = document.createElement('select');
    for (const b of BLOCKS) {
      const o = document.createElement('option');
      o.value = b.name;
      o.textContent = b.name;
      o.selected = b.name === node.blockName;
      sel.append(o);
    }
    sel.addEventListener('change', () => {
      snapshot();
      node.blockName = sel.value;
      save();
      view.setScene(scene);
    });
    body.append(field('Block', sel));
  }

  // Keyframes at the playhead.
  const keyField = document.createElement('div');
  keyField.className = 'field';
  const keyLabel = document.createElement('label');
  keyLabel.textContent = `Keyframe at ${time.toFixed(2)}s`;
  keyField.append(keyLabel);
  const keyRow = document.createElement('div');
  keyRow.className = 'row';
  const keyBtn = document.createElement('button');
  keyBtn.type = 'button';
  keyBtn.className = 'btn small';
  keyBtn.textContent = hasKey(node, time) ? 'Update key' : 'Add key';
  keyBtn.addEventListener('click', () => {
    snapshot();
    setKey(scene, node, time, null, 'smooth');
    save();
    buildTimeline();
    buildInspector();
  });
  keyRow.append(keyBtn);
  if (hasKey(node, time)) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn small ghost';
    del.textContent = 'Remove key';
    del.addEventListener('click', () => {
      snapshot();
      removeKey(node, time);
      save();
      buildTimeline();
      buildInspector();
    });
    keyRow.append(del);
  }
  keyField.append(keyRow);
  body.append(keyField);

  if (node.keys?.length) {
    const ease = document.createElement('select');
    for (const e of EASES) {
      const o = document.createElement('option');
      o.value = e.id;
      o.textContent = e.label;
      const current = node.keys.find((k) => Math.abs(k.t - time) < 0.02);
      o.selected = e.id === (current?.ease || 'smooth');
      ease.append(o);
    }
    ease.addEventListener('change', () => {
      const k = node.keys.find((x) => Math.abs(x.t - time) < 0.02);
      if (!k) return;
      snapshot();
      k.ease = ease.value;
      save();
      buildTimeline();
    });
    body.append(field('Easing into this key', ease));
    const count = document.createElement('p');
    count.className = 'hint';
    count.textContent = `${node.keys.length} key${node.keys.length === 1 ? '' : 's'} on this part.`;
    body.append(count);
  }

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'btn ghost small full';
  del.textContent = 'Delete this part';
  del.addEventListener('click', () => deleteNode(node.id));
  body.append(del);
}

function deleteNode(id) {
  const node = nodeById(id);
  if (!node) return;
  snapshot();
  const doomed = new Set([id]);
  if (node.kind === 'group') {
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of scene.nodes) {
        if (n.parent && doomed.has(n.parent) && !doomed.has(n.id)) {
          doomed.add(n.id);
          grew = true;
        }
      }
    }
  }
  scene.nodes = scene.nodes.filter((n) => !doomed.has(n.id));
  selected = scene.nodes[0]?.id || null;
  save();
  refresh('Part removed.');
}

/* --------------------------------------------------------------- timeline */

const TIMELINE_KEYS = () => ['ruler', 'rows', 'playhead'];

function buildTimeline() {
  const card = $('timelineCard');
  if (!card) return;
  const dur = Math.round(timelineLength() * 20) / 20;
  const lanes = orderedNodes(scene).filter((n) => n.kind === 'part' || n.kind === 'group');
  const rows = $('rows');
  rows.innerHTML = '';
  const pct = (t) => `${(t / dur) * 100}%`;

  const ruler = $('ruler');
  ruler.innerHTML = '';
  for (let t = 0; t <= dur + 0.001; t += Math.max(0.25, dur / 12)) {
    const s = document.createElement('span');
    s.style.left = pct(t);
    s.textContent = `${t.toFixed(t % 1 ? 2 : 0)}s`;
    ruler.append(s);
  }
  ruler.onpointerdown = (e) => {
    const rect = ruler.getBoundingClientRect();
    const move = (ev) => {
      const x = Math.min(rect.width, Math.max(0, ev.clientX - rect.left));
      setTime((x / rect.width) * dur);
    };
    move(e);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  for (const node of lanes) {
    const row = document.createElement('div');
    row.className = 'row' + (node.id === selected ? ' selected' : '');
    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = node.name;
    label.title = node.name;
    const lane = document.createElement('div');
    lane.className = 'lane';
    lane.addEventListener('dblclick', (e) => {
      const rect = lane.getBoundingClientRect();
      const t = ((e.clientX - rect.left) / rect.width) * dur;
      snapshot();
      setTime(t);
      setKey(scene, node, t, poseAt(node, t), 'smooth');
      save();
      buildTimeline();
      buildInspector();
    });
    for (const key of node.keys || []) {
      const k = document.createElement('button');
      k.type = 'button';
      k.className = 'key';
      k.style.left = pct(key.t);
      k.title = `${key.t}s · ${key.ease}`;
      k.setAttribute('aria-current', String(Math.abs(key.t - time) < 0.02));
      k.setAttribute('aria-label', `Key at ${key.t} seconds`);
      k.addEventListener('click', (e) => {
        e.stopPropagation();
        selected = node.id;
        setTime(key.t);
        buildTree();
        buildInspector();
        view.setSelected(node.id);
      });
      lane.append(k);
    }
    lane.addEventListener('click', () => {
      selected = node.id;
      buildTree();
      buildInspector();
      view.setSelected(node.id);
    });
    row.append(label, lane);
    rows.append(row);
  }

  $('duration').value = fmt(scene.duration || dur);
  $('timeReadout').textContent = `${time.toFixed(2)}s / ${dur.toFixed(2)}s`;
  placePlayhead();
}

const timelineLength = () => Math.max(0.25, Number(scene.duration) || 0, sceneEnd(scene));

function setTime(t) {
  time = Math.max(0, Math.min(t, timelineLength()));
  view.setTime(time);
  $('timeReadout').textContent = `${time.toFixed(2)}s / ${timelineLength().toFixed(2)}s`;
  for (const k of document.querySelectorAll('.timeline .key')) k.setAttribute('aria-current', 'false');
  placePlayhead();
}

/** The playhead lives over the lanes, not over the name column. */
function placePlayhead() {
  const head = $('playhead');
  const ruler = $('ruler');
  const timeline = ruler?.parentElement;
  if (!head || !ruler || !timeline) return;
  const r = ruler.getBoundingClientRect();
  const box = timeline.getBoundingClientRect();
  if (!r.width) return;
  head.style.left = `${r.left - box.left + (time / timelineLength()) * r.width}px`;
}

/* ------------------------------------------------------------------- code */

function buildCode() {
  const result = generateCode(scene, {
    target,
    loop: scene.loop,
    duration: Number(scene.duration) || 0,
    precision: Number($('precision')?.value || 100),
    studio: mode === 'anim' ? 'Animation Studio' : 'Mesh Studio',
  });
  $('codeOut').textContent = result.code;
  $('codeSize').textContent = `${result.chars.toLocaleString()} / 16,000 characters`;
  $('codeLines').textContent = `${result.lines} lines`;
  const size = $('codeSize');
  size.className = 'pill' + (result.over ? ' bad' : result.chars > LIMITS.chars * 0.8 ? ' warn' : ' ok');
  const warnings = $('codeWarnings');
  warnings.innerHTML = '';
  const warn = (text) => {
    const row = document.createElement('div');
    row.className = 'warn-item';
    row.innerHTML = `<span>▲</span><span>${text}</span>`;
    warnings.append(row);
  };
  if (result.over) warn('This model is longer than Bloxd accepts: 16,000 characters and 500 lines. Delete a few keys or use the smallest precision.');
  if (target === 'block') warn('A code block has no timer, so the model appears once in its first pose. Use World Code when it should move.');
  if (!result.parts) warn('The model has no parts yet. Add a box, a block or a person first.');
  if (result.parts > 80) warn('Bloxd allows 400 mesh entities in a world and shows the nearest 100 of one kind. This model is big.');
  save();
}

/* ------------------------------------------------------------------- code */

function addPart(type) {
  snapshot();
  const node = newPart({
    type,
    pos: [0, type === 'Person' ? 0 : 0.6, 0],
    size: type === 'BloxdBlock' ? [1, 1, 1] : type === 'Person' ? [1, 1, 1] : [0.6, 0.6, 0.6],
    colour: ['#8be8da', '#ffb36b', '#c58bff', '#7fb2ff'][scene.nodes.length % 4],
  });
  if (type === 'BloxdBlock') node.name = 'Block';
  const parent = selectedNode()?.kind === 'group' ? selected : null;
  node.parent = parent;
  scene.nodes.push(node);
  selected = node.id;
  save();
  refresh(`${node.name} added.`);
  view.setScene(scene);
}

function addGroup() {
  snapshot();
  const node = newGroup({parent: selectedNode()?.kind === 'group' ? selected : null});
  scene.nodes.push(node);
  selected = node.id;
  save();
  refresh('Group added.');
  view.setScene(scene);
}

function loadPreset(preset) {
  snapshot();
  scene = preset.build();
  selected = scene.nodes[0]?.id || null;
  time = 0;
  save();
  refresh(`${preset.label} loaded.`);
  view.setScene(scene);
  view.frameAll();
  refreshAll();
}

/* ------------------------------------------------------------------- boot */

function refresh(message) {
  buildTree();
  buildInspector();
  buildTimeline();
  buildCode();
  view.setScene(scene);
  view.setSelected(selected);
  if (message) setStatus(message);
}

function refreshAll() {
  buildTree();
  buildInspector();
  buildTimeline();
  buildCode();
  view.setScene(scene);
  view.setSelected(selected);
}

function setStatus(text, kind = '') {
  const s = $('status');
  s.textContent = text;
  s.className = `status ${kind}`;
}

function wire() {
  $('addBox').addEventListener('click', () => addPart('Box'));
  $('addBlock').addEventListener('click', () => addPart('BloxdBlock'));
  $('addPerson').addEventListener('click', () => addPart('Person'));
  $('addGroup').addEventListener('click', addGroup);
  $('frameView').addEventListener('click', () => view.frameAll());

  $('play').addEventListener('click', () => {
    playing = !playing;
    $('play').textContent = playing ? 'Pause' : 'Play';
    $('play').classList.toggle('on', playing);
    if (playing) {
      const start = performance.now() - time * 1000;
      const end = sceneEnd(scene);
      const step = () => {
        if (!playing) return;
        const t = (performance.now() - start) / 1000;
        if (!scene.loop && t >= end) {
          playing = false;
          $('play').textContent = 'Play';
          $('play').classList.remove('on');
          setTime(end);
          return;
        }
        setTime(t % Math.max(0.2, end));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  });
  $('duration').addEventListener('change', () => {
    const v = Number($('duration').value);
    if (!Number.isFinite(v) || v <= 0) return;
    snapshot();
    scene.duration = Math.min(60, Math.max(0.25, v));
    save();
    buildTimeline();
    buildCode();
  });
  $('loop').addEventListener('change', () => {
    scene.loop = $('loop').checked;
    save();
    buildCode();
  });
  $('precision').addEventListener('change', () => buildCode());

  $('copyCode').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('codeOut').textContent);
      setStatus('Code copied.', 'ok');
    } catch {
      setStatus('Copy from the code box instead.', 'bad');
    }
  });
  $('downloadCode').addEventListener('click', () => {
    const blob = new Blob([$('codeOut').textContent], {type: 'text/javascript'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(scene.name || 'model').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${target}.js`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    setStatus('Code downloaded. Paste it into a .js file in your world code.');
  });
  $('saveModel').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(scene, null, 2)], {type: 'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(scene.name || 'model').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    setStatus('Model saved.');
  });
  $('openModel').addEventListener('click', () => $('modelFile').click());
  $('modelFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!Array.isArray(parsed.nodes)) throw new Error('That file is not a model.');
      snapshot();
      scene = parsed;
      selected = scene.nodes[0]?.id || null;
      time = 0;
      save();
      refreshAll();
      setStatus(`Opened ${file.name}.`, 'ok');
    } catch (error) {
      setStatus(error.message || 'That file could not be read.', 'bad');
    }
  });
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);

  for (const tab of document.querySelectorAll('#codeTabs button')) {
    tab.addEventListener('click', () => {
      target = tab.dataset.target;
      for (const b of document.querySelectorAll('#codeTabs button')) b.setAttribute('aria-selected', String(b === tab));
      buildCode();
    });
  }
  document.querySelectorAll('#codeTabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.target === target)));

  document.addEventListener('keydown', (e) => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
    if (typing) return;
    if (e.code === 'Space') {
      e.preventDefault();
      $('play').click();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!selected) return;
      e.preventDefault();
      if (e.shiftKey) {
        const node = selectedNode();
        if (node) {
          snapshot();
          removeKey(node, time);
          save();
          buildTimeline();
          buildInspector();
        }
      } else {
        deleteNode(selected);
      }
    } else if (e.key === 'k' || e.key === 'K') {
      const node = selectedNode();
      if (!node) return;
      snapshot();
      setKey(scene, node, time, null, 'smooth');
      save();
      buildTimeline();
      buildInspector();
    } else if (e.key === 'ArrowRight') {
      setTime(time + (e.shiftKey ? 0.1 : 0.02));
    } else if (e.key === 'ArrowLeft') {
      setTime(time - (e.shiftKey ? 0.1 : 0.02));
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
    } else if (e.key === 'f' || e.key === 'F') {
      view.frameAll();
    }
  });

  window.addEventListener('resize', () => { view.resize(); placePlayhead(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) view.stop(); else view.start();
  });
}

function buildPresets() {
  const list = $('presetList');
  list.innerHTML = '';
  for (const preset of PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset';
    b.innerHTML = `<strong>${preset.label}</strong><small>${preset.hint}</small>`;
    b.addEventListener('click', () => {
      for (const p of list.children) p.setAttribute('aria-pressed', String(p === b));
      loadPreset(preset);
    });
    list.append(b);
  }
}

function boot() {
  scene = restore() || (PRESETS.find((p) => p.id === (mode === 'anim' ? 'robot' : 'sword')) || PRESETS[0]).build();
  selected = scene.nodes[0]?.id || null;
  $('modelName').textContent = scene.name;
  $('loop').checked = scene.loop !== false;
  initView();
  buildPresets();
  wire();
  refreshAll();
  setTime(0);
  setStatus(mode === 'anim'
    ? 'Scrub the timeline, press K on a part to key its pose, then export.'
    : 'Click a part in the view to pick it up, drag to move it, then add keys when it should move.');
  view.frameAll();
}

window.meshStudio = {
  get scene() { return scene; },
  get view() { return view; },
  get mode() { return mode; },
  load: (presetId) => {
    const p = PRESETS.find((x) => x.id === presetId);
    if (p) loadPreset(p);
  },
  code: () => generateCode(scene, {target, loop: scene.loop, duration: scene.duration}),
};

boot();

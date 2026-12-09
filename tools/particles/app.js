// Particle Studio: the editor and the preview.
import {PRESETS, SHAPES, TEXTURES, clamp, emitter, generateCode, launch} from './particles.js';

const $ = (id) => document.getElementById(id);
const fmt = (n, d = 2) => {
  const v = Math.round(n * 10 ** d) / 10 ** d;
  return String(v);
};

let emitters = [];
let selected = null;
let target = 'block';
let pool = [];
let acc = new Map();
let sceneTime = 0;
let playing = true;

/* ----------------------------------------------------------------- camera */

const cam = {yaw: 0.7, pitch: 0.42, dist: 5.6, tyaw: 0.7, tpitch: 0.36, tdist: 5.6, target: [0, 0.9, 0]};

function camera() {
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const eye = [cam.target[0] + Math.sin(cam.yaw) * cp * cam.dist, cam.target[1] + sp * cam.dist, cam.target[2] + Math.cos(cam.yaw) * cp * cam.dist];
  const forward = norm(sub(cam.target, eye));
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  return {eye, forward, right, up, focal: (canvas.height * 0.5) / Math.tan(0.42)};
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

let canvas;
let ctx;

function project(p, c) {
  const v = sub(p, c.eye);
  const z = dot(v, c.forward);
  if (z < 0.05) return null;
  return [canvas.width * 0.5 + (dot(v, c.right) * c.focal) / z, canvas.height * 0.5 - (dot(v, c.up) * c.focal) / z, z];
}

/* ------------------------------------------------------------------- draw */

const hex = (h) => {
  const s = (h || '#ffffff').replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
};
const mixHex = (a, b, t) => {
  const A = hex(a), B = hex(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
};

function draw() {
  if (!canvas) return;
  const c = camera();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bg = ctx.createRadialGradient(canvas.width * 0.5, canvas.height * 0.35, 0, canvas.width * 0.5, canvas.height * 0.5, Math.max(canvas.width, canvas.height) * 0.8);
  bg.addColorStop(0, '#141d28');
  bg.addColorStop(1, '#080c12');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Floor grid.
  ctx.strokeStyle = 'rgba(120,150,180,.12)';
  ctx.lineWidth = Math.max(1, dpr * 0.7);
  for (let i = -6; i <= 6; i++) {
    const a = project([i, 0, -6], c), b = project([i, 0, 6], c);
    const d = project([-6, 0, i], c), e = project([6, 0, i], c);
    if (a && b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    if (d && e) { ctx.beginPath(); ctx.moveTo(d[0], d[1]); ctx.lineTo(e[0], e[1]); ctx.stroke(); }
  }

  // Emitter rings, so you can see where each one sits.
  for (const e of emitters) {
    const ring = [];
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const p = project([e.x + Math.cos(a) * Math.max(0.22, e.radius), e.y, e.z + Math.sin(a) * Math.max(0.22, e.radius)], c);
      if (p) ring.push(p);
    }
    if (ring.length > 2) {
      ctx.beginPath();
      ctx.strokeStyle = e.id === selected ? 'rgba(139,232,218,.9)' : 'rgba(139,232,218,.28)';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.moveTo(ring[0][0], ring[0][1]);
      for (const p of ring.slice(1)) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
    }
    const label = project([e.x, e.y + 0.05, e.z], c);
    if (label && e.id === selected) {
      ctx.fillStyle = 'rgba(139,232,218,.9)';
      ctx.beginPath();
      ctx.arc(label[0], label[1], 3 * dpr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Particles, far to near, added together like the game's glowing blend.
  const items = [];
  for (const p of pool) {
    const e = emitters.find((x) => x.id === p.emitter);
    if (!e) continue;
    const proj = project(p.pos, c);
    if (!proj) continue;
    const t = clamp(p.age / p.life, 0, 1);
    const fade = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5) * (1 - t * t);
    items.push({proj, size: p.size * (0.55 + 0.75 * (1 - t)), colour: mixHex(e.colours[0], e.colours[1], t), alpha: fade, blend: e.blend, life: t});
  }
  items.sort((a, b) => b.proj[2] - a.proj[2]);
  for (const it of items) {
    const r = Math.min(canvas.height * 0.07, Math.max(1.6 * dpr, (it.size * 0.9 * c.focal) / it.proj[2]));
    ctx.globalCompositeOperation = it.blend ? 'lighter' : 'source-over';
    const g = ctx.createRadialGradient(it.proj[0], it.proj[1], 0, it.proj[0], it.proj[1], r);
    const rgb = it.colour;
    g.addColorStop(0, `${rgb.replace('rgb', 'rgba').replace(')', `,${(it.alpha * 0.95).toFixed(3)})`)}`);
    g.addColorStop(0.5, `${rgb.replace('rgb', 'rgba').replace(')', `,${(it.alpha * 0.45).toFixed(3)})`)}`);
    g.addColorStop(1, `${rgb.replace('rgb', 'rgba').replace(')', ',0)')}`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(it.proj[0], it.proj[1], r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  $('viewStats').textContent = `${pool.length} particles · ${emitters.length} emitter${emitters.length === 1 ? '' : 's'}`;
}

/* ---------------------------------------------------------------- the loop */

let last = 0;
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  if (playing) {
    sceneTime += dt;
    for (const e of emitters) {
      const rate = clamp(e.rate, 0, 120);
      acc.set(e.id, (acc.get(e.id) || 0) + rate * dt);
      let budget = 40;
      while ((acc.get(e.id) || 0) >= 1 && budget-- > 0) {
        acc.set(e.id, acc.get(e.id) - 1);
        if (pool.length < 1200) pool.push({...launch(e), emitter: e.id, gravity: e.gravity});
      }
    }
    // Every particle keeps the gravity of the emitter that made it.
    for (const p of pool) {
      p.age += dt;
      p.vel[1] -= p.gravity * dt;
      p.vel[0] *= 1 - 0.8 * dt;
      p.vel[2] *= 1 - 0.8 * dt;
      p.pos[0] += p.vel[0] * dt;
      p.pos[1] += p.vel[1] * dt;
      p.pos[2] += p.vel[2] * dt;
    }
    pool = pool.filter((p) => p.age < p.life);
  }
  cam.yaw += (cam.tyaw - cam.yaw) * 0.2;
  cam.pitch += (cam.tpitch - cam.pitch) * 0.2;
  cam.dist += (cam.tdist - cam.dist) * 0.2;
  draw();
  requestAnimationFrame(tick);
}

function resetPool() {
  pool = [];
  acc = new Map();
  sceneTime = 0;
}

/* ------------------------------------------------------------------- list */

function buildList() {
  const list = $('list');
  list.innerHTML = '';
  for (const e of emitters) {
    const row = document.createElement('div');
    row.className = 'tree-row';
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    row.setAttribute('aria-selected', String(e.id === selected));
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = `linear-gradient(135deg, ${e.colours[0]}, ${e.colours[1]})`;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = e.name;
    const kind = document.createElement('span');
    kind.className = 'kind';
    kind.textContent = e.shape.toUpperCase();
    const x = document.createElement('button');
    x.className = 'x';
    x.type = 'button';
    x.textContent = '×';
    x.title = 'Delete emitter';
    x.addEventListener('click', (ev) => {
      ev.stopPropagation();
      emitters = emitters.filter((n) => n.id !== e.id);
      if (selected === e.id) selected = emitters[0]?.id || null;
      resetPool();
      refresh('Emitter removed.');
    });
    row.append(sw, name, kind, x);
    row.addEventListener('click', () => {
      selected = e.id;
      buildList();
      buildInspector();
    });
    list.append(row);
  }
  if (!emitters.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'No emitters. Add one to start.';
    list.append(p);
  }
}

/* -------------------------------------------------------------- inspector */

function slider(label, min, max, step, value, onInput, suffix = '') {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.innerHTML = `${label}<span class="val">${fmt(value)}${suffix}</span>`;
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.addEventListener('input', () => {
    lab.querySelector('.val').textContent = `${fmt(Number(input.value))}${suffix}`;
    onInput(Number(input.value));
    buildCode();
  });
  wrap.append(lab, input);
  return wrap;
}

function number(label, value, onInput, step = 0.1) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.textContent = label;
  const input = document.createElement('input');
  input.type = 'number';
  input.step = String(step);
  input.value = String(value);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    if (!Number.isFinite(v)) return;
    onInput(v);
    buildCode();
  });
  wrap.append(lab, input);
  return wrap;
}

function buildInspector() {
  const body = $('inspectorBody');
  const title = $('inspectorTitle');
  body.innerHTML = '';
  const e = emitters.find((x) => x.id === selected);
  if (!e) {
    title.textContent = 'Nothing picked';
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'Pick an emitter in the list.';
    body.append(p);
    return;
  }
  title.textContent = e.name;

  const name = document.createElement('input');
  name.type = 'text';
  name.value = e.name;
  name.maxLength = 24;
  name.addEventListener('input', () => {
    e.name = name.value.slice(0, 24);
    title.textContent = e.name;
    buildList();
  });
  const nameField = document.createElement('div');
  nameField.className = 'field';
  const nameLabel = document.createElement('label');
  nameLabel.textContent = 'Name';
  nameField.append(nameLabel, name);
  body.append(nameField);

  const shape = document.createElement('select');
  for (const s of SHAPES) {
    const o = document.createElement('option');
    o.value = s.id;
    o.textContent = s.label;
    o.selected = s.id === e.shape;
    shape.append(o);
  }
  shape.addEventListener('change', () => {
    e.shape = shape.value;
    resetPool();
    buildList();
    buildInspector();
    buildCode();
  });
  const shapeField = document.createElement('div');
  shapeField.className = 'field';
  const shapeLabel = document.createElement('label');
  shapeLabel.textContent = 'Shape';
  shapeField.append(shapeLabel, shape);
  body.append(shapeField);

  const tex = document.createElement('select');
  for (const t of TEXTURES) {
    const o = document.createElement('option');
    o.value = t.name;
    o.textContent = t.label;
    o.selected = t.name === e.texture;
    tex.append(o);
  }
  tex.addEventListener('change', () => {
    e.texture = tex.value;
    buildCode();
  });
  const texField = document.createElement('div');
  texField.className = 'field';
  const texLabel = document.createElement('label');
  texLabel.textContent = 'Particle texture';
  texField.append(texLabel, tex);
  body.append(texField);

  body.append(slider('Particles per burst', 1, 120, 1, e.count, (v) => { e.count = v; }, ''));
  body.append(slider('Bursts per second', 0, 60, 1, e.rate, (v) => { e.rate = v; }, '/s'));
  body.append(slider('Shape size', 0, 3, 0.05, e.radius, (v) => { e.radius = v; resetPool(); }, ' blocks'));
  body.append(slider('Lifetime low', 0.1, 5, 0.05, e.life[0], (v) => { e.life[0] = Math.min(v, e.life[1]); resetPool(); }, 's'));
  body.append(slider('Lifetime high', 0.1, 6, 0.05, e.life[1], (v) => { e.life[1] = Math.max(v, e.life[0]); resetPool(); }, 's'));
  body.append(slider('Speed low', 0, 8, 0.05, e.speed[0], (v) => { e.speed[0] = Math.min(v, e.speed[1]); resetPool(); }, ''));
  body.append(slider('Speed high', 0, 10, 0.05, e.speed[1], (v) => { e.speed[1] = Math.max(v, e.speed[0]); resetPool(); }, ''));
  body.append(slider('Size low', 0.02, 2, 0.02, e.size[0], (v) => { e.size[0] = Math.min(v, e.size[1]); }, ''));
  body.append(slider('Size high', 0.02, 3, 0.02, e.size[1], (v) => { e.size[1] = Math.max(v, e.size[0]); }, ''));
  body.append(slider('Gravity', -6, 12, 0.1, e.gravity, (v) => { e.gravity = v; }, ''));
  body.append(slider('Spread', 0, 2, 0.02, e.spread, (v) => { e.spread = v; }, ''));
  body.append(slider('Lift', -1, 3, 0.05, e.lift, (v) => { e.lift = v; }, ''));

  const colours = document.createElement('div');
  colours.className = 'field';
  const cl = document.createElement('label');
  cl.textContent = 'Colour ramp';
  const row = document.createElement('div');
  row.className = 'row';
  for (const i of [0, 1]) {
    const input = document.createElement('input');
    input.type = 'color';
    input.value = e.colours[i];
    input.addEventListener('input', () => {
      e.colours[i] = input.value;
      buildList();
      buildCode();
    });
    row.append(input);
  }
  colours.append(cl, row);
  body.append(colours);

  const blend = document.createElement('label');
  blend.className = 'chip';
  blend.style.cssText = 'display:inline-flex;align-items:center;gap:6px;padding:6px 10px;margin-bottom:10px';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = !!e.blend;
  box.addEventListener('change', () => {
    e.blend = box.checked ? 1 : 0;
    buildCode();
  });
  blend.append(box, document.createTextNode('Additive glow'));
  body.append(blend);

  const pos = document.createElement('div');
  pos.className = 'grid-3';
  for (const axis of ['x', 'y', 'z']) {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    wrap.style.margin = '0';
    const lab = document.createElement('label');
    lab.textContent = axis.toUpperCase();
    const input = document.createElement('input');
    input.type = 'number';
    input.step = '0.1';
    input.value = String(e[axis]);
    input.addEventListener('input', () => {
      e[axis] = Number(input.value) || 0;
      buildCode();
    });
    wrap.append(lab, input);
    pos.append(wrap);
  }
  body.append(pos);
}

/* ------------------------------------------------------------------- code */

function buildCode() {
  const result = generateCode(emitters, {target, duration: 1.6, loop: true});
  $('codeOut').textContent = result.code;
  $('codeSize').textContent = `${result.chars.toLocaleString()} / 16,000 characters`;
  $('codeLines').textContent = `${result.lines} lines`;
  $('codeSize').className = 'pill' + (result.over ? ' bad' : result.chars > 12800 ? ' warn' : ' ok');
  const warnings = $('codeWarnings');
  warnings.innerHTML = '';
  const warn = (text) => {
    const row = document.createElement('div');
    row.className = 'warn-item';
    row.innerHTML = `<span>▲</span><span>${text}</span>`;
    warnings.append(row);
  };
  if (!emitters.length) warn('There are no emitters yet, so the code plays nothing.');
  if (result.over) warn('This effect is longer than a code block accepts. Lower the burst rate or use fewer particles.');
  if (emitters.some((e) => e.rate > 40)) warn('A high burst rate makes hundreds of particles a second. The game will drop the oldest ones.');
}

/* ------------------------------------------------------------------- boot */

function setStatus(text, kind = '') {
  const s = $('status');
  s.textContent = text;
  s.className = `status ${kind}`;
}

function refresh(message) {
  buildList();
  buildInspector();
  buildCode();
  if (message) setStatus(message);
}

function loadPreset(preset) {
  emitters = preset.build();
  selected = emitters[0]?.id || null;
  $('sceneName').textContent = preset.label;
  resetPool();
  refresh(`${preset.label} loaded.`);
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  draw();
}

function boot() {
  canvas = $('view');
  ctx = canvas.getContext('2d');

  const list = $('presetList');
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

  $('addEmitter').addEventListener('click', () => {
    const e = emitter({name: `Emitter ${emitters.length + 1}`});
    emitters.push(e);
    selected = e.id;
    refresh('Emitter added.');
  });
  $('replay').addEventListener('click', () => {
    resetPool();
    playing = true;
  });
  $('frameView').addEventListener('click', () => {
    cam.tyaw = 0.7;
    cam.tpitch = 0.42;
    cam.tdist = 5.6;
  });
  $('saveScene').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({name: $('sceneName').textContent, emitters}, null, 2)], {type: 'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'bloxd-particle-effect.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    setStatus('Effect saved.');
  });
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
    a.download = 'bloxd-particle-effect.js';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });
  for (const tab of document.querySelectorAll('#codeTabs button')) {
    tab.addEventListener('click', () => {
      target = tab.dataset.target;
      for (const b of document.querySelectorAll('#codeTabs button')) b.setAttribute('aria-selected', String(b === tab));
      buildCode();
    });
  }

  // Orbit, zoom and drag an emitter on the floor.
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    const c = camera();
    let hit = null;
    for (const em of emitters) {
      const p = project([em.x, em.y, em.z], c);
      if (!p) continue;
      if (Math.hypot(p[0] - (e.clientX - canvas.getBoundingClientRect().left) * (canvas.width / canvas.getBoundingClientRect().width), p[1] - (e.clientY - canvas.getBoundingClientRect().top) * (canvas.height / canvas.getBoundingClientRect().height)) < 26 * (canvas.width / canvas.getBoundingClientRect().width)) hit = em;
    }
    canvas.setPointerCapture?.(e.pointerId);
    if (hit) {
      selected = hit.id;
      buildList();
      buildInspector();
      drag = {emitter: hit, x: e.clientX, y: e.clientY};
    } else {
      drag = {orbit: true, x: e.clientX, y: e.clientY};
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.orbit) {
      cam.tyaw -= dx * 0.01;
      cam.tpitch = clamp(cam.tpitch + dy * 0.008, -0.1, 1.3);
    } else if (drag.emitter) {
      const s = 0.012 * (cam.dist / 9);
      drag.emitter.x = Math.round((drag.emitter.x + (dx * Math.cos(cam.yaw) - dy * Math.sin(cam.yaw)) * s) * 100) / 100;
      drag.emitter.z = Math.round((drag.emitter.z + (dx * Math.sin(cam.yaw) + dy * Math.cos(cam.yaw)) * s) * 100) / 100;
      resetPool();
      buildInspector();
    }
  });
  const end = () => { drag = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.tdist = clamp(cam.tdist * (1 + Math.sign(e.deltaY) * 0.08), 2.5, 24);
  }, {passive: false});
  window.addEventListener('resize', resize);

  loadPreset(PRESETS[0]);
  resize();
  requestAnimationFrame(tick);
}

window.particleStudio = {
  get emitters() { return emitters; },
  get pool() { return pool; },
  load: (id) => {
    const p = PRESETS.find((x) => x.id === id);
    if (p) loadPreset(p);
  },
  code: () => generateCode(emitters, {target}),
};

boot();

// Shader Studio: bind the recipe model, the WGSL generator and the preview.
// All processing happens in the page; nothing is uploaded.

import {
  KNOBS, KNOB_BY_ID, PRESETS, DEFAULT_RECIPE,
  sanitizeRecipe, sanitizeText, applyPreset, normaliseHex, recipeToJson, recipeFromJson,
  changedKnobs,
} from './model.js';
import { packFiles, packZip, zipFileName, requiredHooks } from './generator.js';
import { ShaderPreview, TIMES } from './preview.js';
import { downloadBlob } from '../m2b/js/util.js';

const STORAGE_KEY = 'bloxdtools.shader.recipe.v1';
const $ = (id) => document.getElementById(id);
const GROUP_ORDER = ['Colour', 'Materials', 'Glow', 'Light & shadows', 'Fog', 'Water', 'Models'];

let recipe = sanitizeRecipe(DEFAULT_RECIPE);
let activeFile = 'terrain.wgsl';
let activeGroup = 'Colour';
let preview;

const GROUP_INFO = {
  Colour: 'Grade the whole world: brightness, saturation and an overall tint.',
  Materials: 'Tint leaves, soil, sand and stone separately, using block flags.',
  Glow: 'Add light to glowing blocks such as lava, lamps and glowing ore.',
  Light: 'Sun or moon shadows, light shafts, and the colour of daylight.',
  Fog: 'Scale the game fog and warm or cool its colour.',
  Water: 'Colour water and let its surface swell. Terrain hooks never touch it.',
  Motion: 'Lean plants and crops in the wind. Strict games keep them still.',
};

// ---------------------------------------------------------------- markup

const escapeHtml = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function highlight(source) {
  const re = /(\/\/[^\n]*)|(#[a-z]+)|\b(fn|let|var|const|return|if|else|struct|loop|for|while|switch|case|break|continue|discard|true|false)\b|\b(bloxd[A-Za-z0-9_]*|st[A-Za-z0-9_]*)\b|\b(vec[234][fi]?|f32|u32|i32|bool|saturate|mix|clamp|sin|cos|dot|length|distance|min|max|smoothstep|pow|abs|floor|fract|exp|log|sign|select)\b|(\b\d+(?:\.\d+)?\b)/g;
  return escapeHtml(source).replace(re, (match, comment, directive, keyword, custom, builtin, number) => {
    if (comment) return `<span class="c">${comment}</span>`;
    if (directive) return `<span class="d">${directive}</span>`;
    if (keyword) return `<span class="k">${keyword}</span>`;
    if (custom) return `<span class="f">${custom}</span>`;
    if (builtin) return `<span class="d">${builtin}</span>`;
    return `<span class="n">${number}</span>`;
  });
}

function formatValue(knob, value) {
  if (knob.type === 'colour') return value;
  const digits = knob.step >= 1 ? 0 : knob.step >= 0.1 ? 1 : knob.step >= 0.01 ? 2 : 3;
  return Number(value).toFixed(digits);
}

function buildControls() {
  const host = $('controls');
  const tabs = $('inspectorTabs');
  const groups = new Map(GROUP_ORDER.map((g) => [g, []]));
  for (const knob of KNOBS) groups.get(knob.group).push(knob);

  for (const [group, knobs] of groups) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.id = 'tab-' + group.replace(/\W+/g, '-').toLowerCase();
    button.dataset.group = group;
    button.textContent = group === 'Light & shadows' ? 'Light' : group;
    button.setAttribute('aria-selected', String(group === activeGroup));
    button.addEventListener('click', () => selectGroup(group));
    tabs.appendChild(button);

    const panel = document.createElement('section');
    panel.className = 'knob-group';
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    panel.dataset.group = group;
    panel.hidden = group !== activeGroup;
    const note = document.createElement('p');
    note.textContent = GROUP_INFO[group] || '';
    panel.appendChild(note);
    for (const knob of knobs) panel.appendChild(knobRow(knob));
    host.appendChild(panel);
  }
}

function selectGroup(group) {
  activeGroup = group;
  for (const button of $('inspectorTabs').children) {
    button.setAttribute('aria-selected', String(button.dataset.group === group));
  }
  for (const panel of $('controls').children) {
    panel.hidden = panel.dataset.group !== group;
  }
}

function knobRow(knob) {
  const row = document.createElement('div');
  row.className = 'knob';
  row.dataset.knob = knob.id;
  if (knob.type === 'colour') {
    row.innerHTML = `
      <div class="knob-head"><label for="k-${knob.id}">${knob.label}</label><code id="v-${knob.id}">${recipe[knob.id]}</code></div>
      <div class="knob-colour-row">
        <span class="swatch-field">
          <span class="swatch" id="sw-${knob.id}" style="background:${recipe[knob.id]}" aria-hidden="true"></span>
          <input type="color" id="k-${knob.id}" value="${recipe[knob.id]}" aria-label="${knob.label} colour">
        </span>
        <input type="text" class="hex-input" id="h-${knob.id}" value="${recipe[knob.id]}" maxlength="7" spellcheck="false" aria-label="${knob.label} hex value">
      </div>
      ${knob.hint ? `<p class="knob-hint">${knob.hint}</p>` : ''}`;
  } else {
    row.innerHTML = `
      <div class="knob-head"><label for="k-${knob.id}">${knob.label}</label><output id="v-${knob.id}" for="k-${knob.id}">${formatValue(knob, recipe[knob.id])}${knob.unit ? ' ' + knob.unit : ''}</output></div>
      <input type="range" id="k-${knob.id}" min="${knob.min}" max="${knob.max}" step="${knob.step}" value="${recipe[knob.id]}">
      ${knob.hint ? `<p class="knob-hint">${knob.hint}</p>` : ''}`;
  }
  return row;
}

// ---------------------------------------------------------------- render

function setStatus(text, tone = '') {
  const el = $('status');
  el.textContent = text;
  if (tone) el.dataset.tone = tone; else delete el.dataset.tone;
}

function syncInputs() {
  $('packName').value = recipe.packName;
  $('packAuthor').value = recipe.author;
  for (const knob of KNOBS) {
    const value = recipe[knob.id];
    const input = $('k-' + knob.id);
    const output = $('v-' + knob.id);
    if (knob.type === 'colour') {
      if (input.value.toLowerCase() !== value) input.value = value;
      const hex = $('h-' + knob.id);
      if (document.activeElement !== hex) hex.value = value;
      const swatch = $('sw-' + knob.id);
      if (swatch) swatch.style.background = value;
      output.textContent = value;
    } else {
      input.value = value;
      output.textContent = formatValue(knob, value) + (knob.unit ? ' ' + knob.unit : '');
    }
    const strengthId = knob.id.endsWith('Tint') ? knob.id.replace(/Colour$|Tint$/, '') + 'Strength' : null;
    const row = input.closest('.knob');
    if (strengthId && KNOB_BY_ID[strengthId]) row.classList.toggle('is-idle', recipe[strengthId] === 0);
    if (knob.id.endsWith('Strength') && knob.group === 'Materials') {
      const colourId = knob.id.replace('Strength', 'Tint');
      const colourRow = document.querySelector(`.knob[data-knob="${colourId}"]`);
      if (colourRow) colourRow.classList.toggle('is-idle', value === 0);
    }
  }
  preview?.setRecipe(recipe);
  renderPresetState();
  renderOutput();
  renderMeta();
  persist();
}

function renderPresetState() {
  for (const button of $('presetList').querySelectorAll('.preset')) {
    const preset = PRESETS.find((p) => p.id === button.dataset.preset);
    const target = sanitizeRecipe({ packName: recipe.packName, author: recipe.author, ...(preset?.values || {}) });
    const match = KNOBS.every((k) => target[k.id] === recipe[k.id]);
    button.setAttribute('aria-pressed', String(match));
  }
}

function renderOutput() {
  const files = packFiles(recipe);
  if (!files.some((f) => f.name === activeFile)) activeFile = files[0].name;
  const tabs = $('codeTabs');
  tabs.textContent = '';
  for (const file of files) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.dataset.file = file.name;
    button.textContent = file.name;
    button.setAttribute('aria-selected', String(file.name === activeFile));
    button.addEventListener('click', () => { activeFile = file.name; renderOutput(); });
    tabs.appendChild(button);
  }
  const current = files.find((f) => f.name === activeFile) || files[0];
  $('codeOut').innerHTML = highlight(current.text);
  return files;
}

function renderMeta() {
  const files = packFiles(recipe);
  const bytes = files.reduce((n, f) => n + new TextEncoder().encode(f.text).length, 0);
  const kb = bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
  $('packInfo').textContent = `${files.length} file${files.length === 1 ? '' : 's'} · ${kb} · apiVersion 5`;

  const need = requiredHooks(recipe);
  const hooks = [];
  if (need.surface) hooks.push('bloxdTerrainSurface');
  if (need.light) hooks.push('bloxdTerrainLight');
  if (need.liquid) hooks.push('bloxdLiquidSurface');
  if (need.wave) hooks.push('bloxdLiquidVertex');
  if (need.sway) hooks.push('bloxdModelVertex');
  const list = $('hookList');
  list.textContent = '';
  const note = $('hookNote');
  if (!hooks.length) {
    const span = document.createElement('span');
    span.className = 'none';
    span.textContent = 'vanilla';
    list.appendChild(span);
    note.textContent = 'no hooks overridden — the world as Bloxd ships it';
  } else {
    note.textContent = `${hooks.length} hook${hooks.length === 1 ? '' : 's'} overridden`;
    for (const hook of hooks) {
      const span = document.createElement('span');
      span.textContent = hook;
      list.appendChild(span);
    }
  }

  const warnings = [];
  if (need.wave) warnings.push('Water waves need a game that lets terrain move. Strict or competitive games keep it still — colours still change.');
  if (need.sway) warnings.push('Plant sway is frozen in strict games for the same reason. The rest of the pack still applies.');
  if (recipe.shaftStrength > 0) warnings.push('Light shafts read the shadow map through bloxdAirShadow, so they need Bloxd’s WebGPU renderer with shadows on.');
  if (recipe.glowStrength > 1.6) warnings.push('Glow above 1.6 is added on top of the engine’s own emissive light and can blow out bright blocks.');
  if (!changedKnobs(recipe).length) warnings.push('This pack is vanilla: it loads fine, but nothing will look different until you move a control.');
  if (bytes > 256 * 1024) warnings.push('The WGSL is over Bloxd’s 256 KB limit. Lower the glow and tint counts to shrink it.');

  const host = $('warnings');
  host.textContent = '';
  for (const text of warnings) {
    const p = document.createElement('p');
    p.className = 'warning';
    p.textContent = text;
    host.appendChild(p);
  }
}

// ---------------------------------------------------------------- storage

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ recipe, activeFile }));
  } catch { /* private mode: never block the studio */ }
}

function restore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data && data.recipe) {
      recipe = sanitizeRecipe(data.recipe);
      if (typeof data.activeFile === 'string') activeFile = data.activeFile;
    }
  } catch { /* ignore a corrupt saved recipe */ }
}

// ---------------------------------------------------------------- actions

function buildPresets() {
  const host = $('presetList');
  for (const preset of PRESETS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'preset';
    button.dataset.preset = preset.id;
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = `<b>${escapeHtml(preset.name)}</b><small>${escapeHtml(preset.tagline)}</small>`;
    button.addEventListener('click', () => {
      recipe = applyPreset(preset, recipe);
      syncInputs();
      setStatus(`Loaded “${preset.name}”. ${preset.tagline}`, 'ok');
    });
    host.appendChild(button);
  }
}

function shuffle() {
  const pick = (min, max) => Math.round((min + Math.random() * (max - min)) * 100) / 100;
  const hue = () => {
    const h = Math.random();
    const f = (n) => {
      const k = (n + h * 12) % 12;
      const a = 0.5 * Math.min(Math.max(Math.min(k - 3, 9 - k), -1), 1);
      return Math.round(255 * (0.55 + a));
    };
    return '#' + [0, 4, 8].map((n) => f(n).toString(16).padStart(2, '0')).join('');
  };
  const warm = () => {
    const h = 30 + Math.random() * 30;
    const s = 60 + Math.random() * 25;
    const l = 72 + Math.random() * 12;
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const f = (n) => {
      const k = (n + h / 30) % 12;
      const v = l / 100 - a * Math.max(-1, Math.min(Math.min(k - 3, 9 - k), 1));
      return Math.round(255 * v).toString(16).padStart(2, '0');
    };
    return '#' + [0, 8, 4].map(f).join('');
  };
  const next = {
    packName: recipe.packName,
    author: recipe.author,
    brightness: pick(0.96, 1.18),
    saturation: pick(0.92, 1.45),
    tintColour: Math.random() > 0.5 ? hue() : warm(),
    tintStrength: pick(0.05, 0.35),
    vegetationTint: hue(), vegetationStrength: Math.random() > 0.45 ? pick(0.15, 0.7) : 0,
    dirtTint: warm(), dirtStrength: Math.random() > 0.7 ? pick(0.1, 0.4) : 0,
    sandTint: warm(), sandStrength: Math.random() > 0.75 ? pick(0.1, 0.5) : 0,
    rockTint: hue(), rockStrength: Math.random() > 0.6 ? pick(0.1, 0.5) : 0,
    glowStrength: pick(0.8, 2.2),
    pulseAmount: Math.random() > 0.55 ? pick(0.1, 0.5) : 0,
    pulseSpeed: pick(0.6, 2.4),
    shadowStrength: pick(0, 0.55),
    shaftStrength: Math.random() > 0.5 ? pick(0.1, 0.45) : 0,
    shaftRange: pick(32, 128),
    sunTintColour: warm(),
    sunTintStrength: pick(0, 0.4),
    fogStrength: pick(0.7, 1.5),
    fogTintColour: Math.random() > 0.5 ? hue() : warm(),
    fogTintStrength: pick(0, 0.45),
    waterTint: hue(), waterStrength: Math.random() > 0.35 ? pick(0.2, 0.65) : 0,
    waveHeight: Math.random() > 0.5 ? pick(0.03, 0.14) : 0,
    waveSpeed: pick(0.6, 2),
    plantSway: Math.random() > 0.5 ? pick(0.01, 0.07) : 0,
    swaySpeed: pick(0.8, 2.4),
  };
  recipe = sanitizeRecipe(next);
  syncInputs();
  setStatus('Rolled a new look. Keep it or roll again.', 'ok');
}

function onDownloadZip() {
  const files = packFiles(recipe);
  const blob = packZip(recipe);
  const name = zipFileName(recipe);
  downloadBlob(blob, name);
  setStatus(`Saved ${name} — ${files.length} file${files.length === 1 ? '' : 's'}, ready for Settings → Shader Pack.`, 'ok');
}

function onDownloadRecipe() {
  const name = (recipe.packName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'shader') + '.recipe.json';
  downloadBlob(new Blob([recipeToJson(recipe)], { type: 'application/json' }), name);
  setStatus(`Saved ${name}. Load it later with “Load recipe”.`, 'ok');
}

function onDownloadFile() {
  const files = packFiles(recipe);
  const file = files.find((f) => f.name === activeFile) || files[0];
  downloadBlob(new Blob([file.text], { type: 'text/plain' }), file.name);
  setStatus(`Saved ${file.name}.`, 'ok');
}

async function copyCode() {
  const text = $('codeOut').textContent;
  try {
    await navigator.clipboard.writeText(text);
    setStatus(`Copied ${activeFile} to the clipboard.`, 'ok');
  } catch {
    const range = document.createRange();
    range.selectNodeContents($('codeOut'));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    setStatus('Select-all is ready — press Ctrl/Cmd + C to copy.', 'ok');
  }
}

function wireActions() {
  $('packName').addEventListener('input', (e) => {
    recipe = sanitizeRecipe({ ...recipe, packName: e.target.value });
    if (!e.target.value.trim()) setStatus('Give the pack a name before downloading.', 'bad');
    else setStatus('Ready — the zip holds pack.json and your WGSL passes.');
    $('worldPackName').textContent = recipe.packName;
    renderPresetState(); renderOutput(); renderMeta(); persist(); preview?.setRecipe(recipe);
  });
  $('packAuthor').addEventListener('input', (e) => {
    recipe = sanitizeRecipe({ ...recipe, author: sanitizeText(e.target.value, 48) });
    renderOutput(); renderMeta(); persist(); preview?.setRecipe(recipe);
  });
  $('packAuthor').addEventListener('blur', (e) => { e.target.value = recipe.author; });
  $('packName').addEventListener('blur', (e) => { e.target.value = recipe.packName; });

  for (const knob of KNOBS) {
    const input = $('k-' + knob.id);
    input.addEventListener('input', (e) => {
      if (knob.type === 'colour') {
        recipe = sanitizeRecipe({ ...recipe, [knob.id]: normaliseHex(e.target.value, knob.def) });
      } else {
        recipe = sanitizeRecipe({ ...recipe, [knob.id]: Number(e.target.value) });
      }
      syncInputs();
    });
    if (knob.type === 'colour') {
      const hex = $('h-' + knob.id);
      const commit = () => {
        const next = normaliseHex(hex.value.startsWith('#') ? hex.value : '#' + hex.value, recipe[knob.id]);
        recipe = sanitizeRecipe({ ...recipe, [knob.id]: next });
        syncInputs();
      };
      hex.addEventListener('input', () => {
        if (/^#?[0-9a-f]{6}$/i.test(hex.value.trim())) commit();
        else if (/^#?[0-9a-f]{3}$/i.test(hex.value.trim())) commit();
      });
      hex.addEventListener('blur', () => { hex.value = recipe[knob.id]; });
    }
  }

  for (const time of TIMES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.time = time.id;
    button.textContent = time.label;
    button.setAttribute('aria-pressed', String(time.id === 'midday'));
    button.addEventListener('click', () => {
      preview?.setTimeOfDay(time.id);
      for (const chip of $('timeChips').children) chip.setAttribute('aria-pressed', String(chip === button));
    });
    $('timeChips').appendChild(button);
  }
  $('resetView').addEventListener('click', () => preview?.resetView());
  $('compare').addEventListener('change', (e) => {
    preview?.setCompare(e.target.checked);
    setStatus(e.target.checked ? 'Comparing against vanilla on the left.' : 'Showing your pack alone.');
  });
  $('downloadZip').addEventListener('click', onDownloadZip);
  $('downloadRecipe').addEventListener('click', onDownloadRecipe);
  $('downloadFile').addEventListener('click', onDownloadFile);
  $('copyCode').addEventListener('click', copyCode);
  $('shuffle').addEventListener('click', shuffle);
  $('reset').addEventListener('click', () => {
    recipe = sanitizeRecipe(DEFAULT_RECIPE);
    syncInputs();
    setStatus('Back to vanilla. Move a control to start again.');
  });
  $('importRecipe').addEventListener('click', () => $('recipeFile').click());
  $('recipeFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      recipe = recipeFromJson(await file.text());
      syncInputs();
      setStatus(`Loaded ${file.name}.`, 'ok');
    } catch (error) {
      setStatus(error.message || 'That file could not be read.', 'bad');
    }
  });

}

// ---------------------------------------------------------------- boot

buildControls();
buildPresets();
restore();
wireActions();
preview = new ShaderPreview($('previewCanvas'));
preview.onReady = () => {
  const note = $('loadingNote');
  if (note) note.hidden = true;
  preview.setRecipe(recipe);
  preview.start();
};
preview.setRecipe(recipe);
preview.load();
$('worldPackName').textContent = recipe.packName;
syncInputs();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) preview.stop(); else preview.start();
});
window.addEventListener('resize', () => {
  preview.resize();
  if (preview.compare !== 'off') preview.vanillaKey = '';
});

// Expose the current state for the browser smoke tests and for anyone who
// wants to regenerate a pack from the console.
window.shaderStudio = {
  get recipe() { return recipe; },
  get preview() { return preview; },
  applyPreset: (id) => { recipe = applyPreset(id, recipe); syncInputs(); },
  packFiles: () => packFiles(recipe),
};

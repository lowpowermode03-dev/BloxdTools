// Shader Studio recipe model.
//
// A recipe is a plain object of named knobs. It is deliberately free of any
// code: the studio turns it into WGSL, so a recipe can be shared as JSON and
// regenerated later. Everything here is pure and testable in Node and the
// browser.

export const API_VERSION = 5;
export const MAX_NAME = 64;
export const MAX_AUTHOR = 48;

// Each knob drives one part of the generated shader. `group` is the UI section.
export const KNOBS = [
  { id: 'brightness', group: 'Colour', label: 'Brightness', min: 0.5, max: 1.6, step: 0.01, def: 1, hint: 'Multiplies every block colour before lighting.' },
  { id: 'saturation', group: 'Colour', label: 'Saturation', min: 0, max: 2, step: 0.01, def: 1, hint: '0 is grey, 1 is unchanged, 2 is vivid.' },
  { id: 'tintColour', group: 'Colour', label: 'Overall tint', type: 'colour', def: '#ffffff', hint: 'Colour mixed into every block.' },
  { id: 'tintStrength', group: 'Colour', label: 'Tint strength', min: 0, max: 1, step: 0.01, def: 0, hint: 'How far colours move towards the tint.' },

  { id: 'vegetationTint', group: 'Materials', label: 'Leaves & grass', type: 'colour', def: '#b6f0c0', flags: 'vegetation' },
  { id: 'vegetationStrength', group: 'Materials', label: 'Leaves & grass strength', min: 0, max: 1, step: 0.01, def: 0, flags: 'vegetation' },
  { id: 'dirtTint', group: 'Materials', label: 'Soil & dirt', type: 'colour', def: '#e0b483', flags: 'dirt' },
  { id: 'dirtStrength', group: 'Materials', label: 'Soil & dirt strength', min: 0, max: 1, step: 0.01, def: 0, flags: 'dirt' },
  { id: 'sandTint', group: 'Materials', label: 'Sand & sandstone', type: 'colour', def: '#ffe0a3', flags: 'sand' },
  { id: 'sandStrength', group: 'Materials', label: 'Sand strength', min: 0, max: 1, step: 0.01, def: 0, flags: 'sand' },
  { id: 'rockTint', group: 'Materials', label: 'Stone & ore', type: 'colour', def: '#c3ccdb', flags: 'rock' },
  { id: 'rockStrength', group: 'Materials', label: 'Stone strength', min: 0, max: 1, step: 0.01, def: 0, flags: 'rock' },

  { id: 'glowStrength', group: 'Glow', label: 'Extra glow', min: 0, max: 3, step: 0.01, def: 0, hint: 'Adds light to glowing blocks (lava, lamps, glowing ore). 0 keeps the engine glow.' },
  { id: 'pulseAmount', group: 'Glow', label: 'Glow pulse', min: 0, max: 1, step: 0.01, def: 0, hint: 'Makes glowing blocks breathe in and out.' },
  { id: 'pulseSpeed', group: 'Glow', label: 'Pulse speed', min: 0.1, max: 4, step: 0.1, def: 1.2 },

  { id: 'shadowStrength', group: 'Light & shadows', label: 'Shadow strength', min: 0, max: 0.9, step: 0.01, def: 0, hint: 'Darkens sky light where the sun or moon is blocked. Torches keep working.' },
  { id: 'shaftStrength', group: 'Light & shadows', label: 'Light shafts', min: 0, max: 1, step: 0.01, def: 0, hint: 'Glow in the air between you and sunlit blocks.' },
  { id: 'shaftRange', group: 'Light & shadows', label: 'Shaft range', min: 8, max: 256, step: 1, def: 64, unit: 'blocks' },
  { id: 'sunTintColour', group: 'Light & shadows', label: 'Light colour', type: 'colour', def: '#fff2d6' },
  { id: 'sunTintStrength', group: 'Light & shadows', label: 'Light tint strength', min: 0, max: 1, step: 0.01, def: 0 },

  { id: 'fogStrength', group: 'Fog', label: 'Fog density', min: 0, max: 2, step: 0.01, def: 1, hint: 'Scales how thick the game fog already is.' },
  { id: 'fogTintColour', group: 'Fog', label: 'Fog colour', type: 'colour', def: '#ffd9a8' },
  { id: 'fogTintStrength', group: 'Fog', label: 'Fog colour strength', min: 0, max: 1, step: 0.01, def: 0 },

  { id: 'waterTint', group: 'Water', label: 'Water colour', type: 'colour', def: '#7fd6ff', hint: 'Colours water and other liquids. Terrain hooks never touch water.' },
  { id: 'waterStrength', group: 'Water', label: 'Water colour strength', min: 0, max: 1, step: 0.01, def: 0 },
  { id: 'waveHeight', group: 'Water', label: 'Wave height', min: 0, max: 0.4, step: 0.01, def: 0, hint: 'Moves water surfaces up and down. Strict games keep them still.' },
  { id: 'waveSpeed', group: 'Water', label: 'Wave speed', min: 0, max: 4, step: 0.1, def: 1 },

  { id: 'plantSway', group: 'Models', label: 'Plant sway', min: 0, max: 0.15, step: 0.005, def: 0, hint: 'Leans plants, crops and flowers in the wind. Strict games keep them still.' },
  { id: 'swaySpeed', group: 'Models', label: 'Sway speed', min: 0, max: 4, step: 0.1, def: 1.2 },
];

export const KNOB_BY_ID = Object.fromEntries(KNOBS.map((k) => [k.id, k]));

export const DEFAULT_RECIPE = {
  packName: 'My Bloxd shader',
  author: '',
  ...Object.fromEntries(KNOBS.map((k) => [k.id, k.def])),
};

export const PRESETS = [
  {
    id: 'vanilla',
    name: 'Vanilla',
    tagline: 'The engine exactly as it ships. Nothing is changed.',
    values: {},
  },
  {
    id: 'golden',
    name: 'Golden hour',
    tagline: 'Warm light, soft shadows and sunlit haze.',
    values: {
      brightness: 1.06, saturation: 1.14,
      tintColour: '#ffe6bd', tintStrength: 0.28,
      sunTintColour: '#ffd29a', sunTintStrength: 0.3,
      shadowStrength: 0.4, shaftStrength: 0.32, shaftRange: 72,
      fogTintColour: '#ffd7a6', fogTintStrength: 0.45,
    },
  },
  {
    id: 'neon',
    name: 'Neon world',
    tagline: 'Electric greens, violet stone and pulsing glow.',
    values: {
      saturation: 1.35, brightness: 1.04,
      vegetationTint: '#8dffd8', vegetationStrength: 0.65,
      rockTint: '#b7a2ff', rockStrength: 0.45,
      sandTint: '#ff9edb', sandStrength: 0.3,
      glowStrength: 1.9, pulseAmount: 0.45, pulseSpeed: 1.8,
      fogTintColour: '#3b2a6b', fogTintStrength: 0.35,
    },
  },
  {
    id: 'crystal',
    name: 'Crystal water',
    tagline: 'Clear cyan water with a slow swell.',
    values: {
      saturation: 1.1, brightness: 1.03,
      waterTint: '#7ff3ff', waterStrength: 0.55,
      waveHeight: 0.12, waveSpeed: 1.1,
      glowStrength: 1.3, shaftStrength: 0.18,
    },
  },
  {
    id: 'dreamy',
    name: 'Dreamy',
    tagline: 'Soft lavender fog and swaying plants.',
    values: {
      brightness: 1.1, saturation: 1.2,
      tintColour: '#e6dcff', tintStrength: 0.22,
      vegetationTint: '#c9ffd6', vegetationStrength: 0.35,
      shadowStrength: 0.22,
      fogTintColour: '#c9b8ff', fogTintStrength: 0.4,
      plantSway: 0.05, swaySpeed: 1.4,
      pulseAmount: 0.2, pulseSpeed: 0.9,
    },
  },
  {
    id: 'desert',
    name: 'Desert heat',
    tagline: 'Bleached sand, dusty air and hard sun.',
    values: {
      brightness: 1.12, saturation: 1.08,
      sandTint: '#ffe9b0', sandStrength: 0.55,
      dirtTint: '#e8b677', dirtStrength: 0.3,
      rockTint: '#d8c8a8', rockStrength: 0.25,
      sunTintColour: '#ffdca0', sunTintStrength: 0.4,
      shadowStrength: 0.5, shaftStrength: 0.22,
      fogTintColour: '#f0d3a0', fogTintStrength: 0.3,
    },
  },
];

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));
}

export function normaliseHex(value, fallback = '#ffffff') {
  if (typeof value !== 'string') return fallback;
  let hex = value.trim().toLowerCase();
  if (/^#?[0-9a-f]{3}$/.test(hex)) hex = '#' + hex.slice(-3).split('').map((c) => c + c).join('');
  if (!/^#[0-9a-f]{6}$/.test(hex)) return fallback;
  return hex;
}

export function hexToRgb(hex) {
  const h = normaliseHex(hex);
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

export function sanitizeText(value, max, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const clean = value.replace(/[\r\n\t]+/g, ' ').replace(/[<>]/g, '').trim().slice(0, max);
  return clean || fallback;
}

/** Clamp numbers, repair colours and trim text so a recipe is always safe to emit. */
export function sanitizeRecipe(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const recipe = {
    packName: sanitizeText(src.packName, MAX_NAME, DEFAULT_RECIPE.packName),
    author: sanitizeText(src.author, MAX_AUTHOR, ''),
  };
  for (const knob of KNOBS) {
    const value = src[knob.id];
    recipe[knob.id] = knob.type === 'colour'
      ? normaliseHex(value, knob.def)
      : clamp(Number(value ?? knob.def), knob.min, knob.max);
  }
  return recipe;
}

export function applyPreset(preset, base = DEFAULT_RECIPE) {
  const p = typeof preset === 'string' ? PRESETS.find((x) => x.id === preset) : preset;
  if (!p) return sanitizeRecipe(base);
  return sanitizeRecipe({ packName: base.packName, author: base.author, ...p.values });
}

export function recipeToJson(recipe) {
  return JSON.stringify({ tool: 'BloxdTools Shader Studio', apiVersion: API_VERSION, recipe: sanitizeRecipe(recipe) }, null, 2) + '\n';
}

/** Accepts a saved recipe file (ours or a bare recipe object). Throws on nonsense. */
export function recipeFromJson(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('That file does not contain a shader recipe.');
  const src = data.recipe && typeof data.recipe === 'object' ? data.recipe : data;
  if (!('packName' in src) && !KNOBS.some((k) => k.id in src)) throw new Error('That JSON has no shader settings in it.');
  return sanitizeRecipe(src);
}

/** Which knobs differ from a preset/vanilla, for the “changed” summary. */
export function changedKnobs(recipe, base = DEFAULT_RECIPE) {
  const r = sanitizeRecipe(recipe), b = sanitizeRecipe(base);
  return KNOBS.filter((k) => r[k.id] !== b[k.id]).map((k) => k.id);
}

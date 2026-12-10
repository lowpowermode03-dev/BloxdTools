/*
 * Static checks for Bloxd world code, driven by the real API data in
 * assets/bloxd-api.js (252 api methods, 84 callbacks, 443 sounds, 13 particle
 * textures, 96 ingame icons). Everything here is advisory: it never edits the
 * script, it only points at the line that will fail in game.
 */

import {
  API, API_BY_NAME, CALLBACK_BY_NAME, CALLBACK_NAMES,
  SOUNDS, PARTICLE_TEXTURES, INGAME_ICONS,
} from '../../assets/bloxd-api.js';
import { BLOCKS, ITEMS, BLOCK_SET, ITEM_SET } from '../../assets/bloxd-names.js';
import { tokenize } from './transpile.js';

const GLOBALS = new Set([
  'api', 'console', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean', 'Date',
  'Promise', 'Map', 'Set', 'WeakMap', 'WeakSet', 'RegExp', 'Error', 'TypeError', 'Symbol', 'BigInt',
  'Infinity', 'NaN', 'undefined', 'null', 'true', 'false', 'this', 'arguments',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'setTimeout', 'setInterval', 'clearTimeout',
  'clearInterval', 'encodeURIComponent', 'decodeURIComponent', 'structuredClone', 'window',
  'globalThis', 'performance', 'Uint8Array', 'Uint16Array', 'Int32Array', 'Float32Array',
  'Uint8ClampedArray', 'ArrayBuffer', 'TextDecoder', 'TextEncoder', 'alert',
]);

const SOUND_SET = new Set(SOUNDS);
// the docs let you pass a prefix ("grass") and get a random matching sound
const SOUND_PREFIXES = new Set();
for (const sound of SOUNDS) {
  for (let end = 3; end <= sound.length; end += 1) SOUND_PREFIXES.add(sound.slice(0, end));
}
const PARTICLE_SET = new Set(PARTICLE_TEXTURES);
const ICON_SET = new Set(INGAME_ICONS);

/**
 * Which string arguments name a sound, an item or a block, taken straight from
 * the documented parameter names/types so new API methods are covered too.
 */
const LITERAL_CHECKS = new Map();
for (const method of API) {
  const checks = [];
  (method.params || []).forEach((param, index) => {
    const name = param.name || '';
    const type = param.type || '';
    if (name === 'soundName' || type === 'SoundName') checks.push({ index, kind: 'sound' });
    else if (/item/i.test(name) && /(itemName|ItemName)/.test(`${name} ${type}`)) checks.push({ index, kind: 'item' });
    else if (/block/i.test(name) && /(blockName|BlockName)/.test(`${name} ${type}`)) checks.push({ index, kind: 'block' });
  });
  if (checks.length) LITERAL_CHECKS.set(method.name, checks);
}

const NAMES = {
  sound: { label: 'sound', set: SOUND_SET, list: SOUNDS, hint: 'open the sound list in the World Code Reference' },
  item: { label: 'item', set: ITEM_SET, list: ITEMS, hint: 'item names are case sensitive, e.g. "Gold Coin"' },
  block: { label: 'block', set: BLOCK_SET, list: BLOCKS, hint: 'block names are case sensitive, e.g. "Block of Gold"' },
};

/** Blocks may carry a meta suffix: "Wheat [2]" - the root name is what ships. */
function knownName(kind, value) {
  if (NAMES[kind].set.has(value)) return true;
  const root = value.split(' [')[0].split(':')[0].trim();
  return NAMES[kind].set.has(root);
}

/**
 * Names the game supplies. In a code block or board the running player is `myId`
 * and the block's own position is `thisPos`; world code gets neither and has to
 * take the id a callback hands it.
 */
const BLOCK_GLOBALS = new Set(['myId', 'thisPos', 'myPos', 'mobId', 'boardPos', 'thisBlock']);

const isId = (token) => token && token.type === 'id';
const isPunct = (token, value) => token && token.type === 'punct' && token.value === value;
const OPEN = { '(': ')', '[': ']', '{': '}' };

/** Line and column for every offset in the source, computed once per file. */
function makeLocator(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) if (source[i] === '\n') starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return { line: low + 1, col: offset - starts[low] + 1 };
  };
}

function significantFrom(tokens, index, step) {
  let j = index + step;
  while (j >= 0 && j < tokens.length && (tokens[j].type === 'ws' || tokens[j].type === 'comment')) j += step;
  return j;
}

function matchBracket(tokens, index) {
  const close = OPEN[tokens[index].value];
  let depth = 0;
  for (let j = index; j < tokens.length; j += 1) {
    if (tokens[j].type !== 'punct') continue;
    if (tokens[j].value === tokens[index].value) depth += 1;
    else if (tokens[j].value === close) {
      depth -= 1;
      if (depth === 0) return j;
    }
  }
  return tokens.length - 1;
}

/** Split the arguments of the call whose `(` is at `openIndex`. */
function callArguments(tokens, openIndex) {
  const closeIndex = matchBracket(tokens, openIndex);
  const args = [];
  let current = [];
  let depth = 0;
  for (let j = openIndex + 1; j < closeIndex; j += 1) {
    const token = tokens[j];
    if (token.type === 'punct') {
      if (OPEN[token.value]) depth += 1;
      else if (token.value === ')' || token.value === ']' || token.value === '}') depth -= 1;
      else if (token.value === ',' && depth === 0) {
        args.push(current);
        current = [];
        continue;
      }
    }
    current.push(token);
  }
  if (current.some((token) => token.type !== 'ws' && token.type !== 'comment')) args.push(current);
  return { closeIndex, args };
}

const bare = (arg) => arg.filter((token) => token.type !== 'ws' && token.type !== 'comment');
const literalString = (arg) => {
  const tokens = bare(arg);
  if (tokens.length !== 1 || tokens[0].type !== 'string') return null;
  return tokens[0].value.slice(1, -1);
};

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

function closest(name, candidates, limit = 3) {
  return [...candidates]
    .map((candidate) => ({ candidate, distance: editDistance(name, candidate) }))
    .filter((row) => row.distance <= Math.max(2, Math.ceil(name.length * 0.4)))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit)
    .map((row) => row.candidate);
}

/** Names declared anywhere in the script, so a bare identifier can be judged. */
function collectDeclarations(tokens) {
  const declared = new Set();
  const addParams = (fromIndex, toIndex) => {
    for (let j = fromIndex; j < toIndex; j += 1) {
      const token = tokens[j];
      if (!isId(token)) continue;
      const prev = tokens[significantFrom(tokens, j, -1)];
      if (isPunct(prev, '.') || prev === undefined) continue;
      const next = tokens[significantFrom(tokens, j, 1)];
      if (isPunct(next, ':') || isPunct(next, ',') || isPunct(next, ')') || isPunct(next, '=') || isPunct(next, '?') || isPunct(next, '{')) {
        declared.add(token.value);
      }
    }
  };

  tokens.forEach((token, index) => {
    if (!isId(token)) return;
    const next = tokens[significantFrom(tokens, index, 1)];
    if (token.value === 'let' || token.value === 'const' || token.value === 'var') {
      let j = significantFrom(tokens, index, 1);
      if (tokens[j] && (isPunct(tokens[j], '{') || isPunct(tokens[j], '['))) {
        const end = matchBracket(tokens, j);
        for (let k = j; k < end; k += 1) if (isId(tokens[k])) declared.add(tokens[k].value);
      } else if (isId(tokens[j])) {
        declared.add(tokens[j].value);
      }
    }
    if (token.value === 'function') {
      let j = significantFrom(tokens, index, 1);
      if (isId(tokens[j])) { declared.add(tokens[j].value); j = significantFrom(tokens, j, 1); }
      if (isPunct(tokens[j], '(')) addParams(j + 1, matchBracket(tokens, j));
    }
    if (token.value === 'catch' && isPunct(next, '(')) addParams(index + 2, matchBracket(tokens, significantFrom(tokens, index, 1)));
  });

  // arrow and inline function parameters: ( ... ) =>
  for (let i = 0; i < tokens.length; i += 1) {
    if (!isPunct(tokens[i], '(')) continue;
    const close = matchBracket(tokens, i);
    let after = significantFrom(tokens, close, 1);
    if (isPunct(tokens[after], ':')) {
      // typed arrow: (a: T): R => ...
      let j = after + 1;
      while (j < tokens.length && !isPunct(tokens[j], '=>') && !isPunct(tokens[j], '{') && !isPunct(tokens[j], ';')) j += 1;
      after = j;
    }
    if (isPunct(tokens[after], '=>')) addParams(i + 1, close);
  }
  // single identifier arrow: x => ...
  for (let i = 1; i < tokens.length; i += 1) {
    if (isPunct(tokens[i], '=>') && isId(tokens[significantFrom(tokens, i, -1)])) {
      declared.add(tokens[significantFrom(tokens, i, -1)].value);
    }
  }
  return declared;
}

export function analyze(source, { context = 'world' } = {}) {
  const known = context === 'block' ? new Set([...GLOBALS, ...BLOCK_GLOBALS]) : GLOBALS;
  const tokens = tokenize(source);
  const locate = makeLocator(source);
  const issues = [];
  const declared = collectDeclarations(tokens);
  const report = (offset, severity, message, hint) => {
    const { line, col } = locate(offset);
    issues.push({ offset, line, col, severity, message, hint });
  };

  const stats = { apiCalls: 0, callbacks: new Set(), unknownMethods: 0 };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!isId(token)) continue;
    const nextIndex = significantFrom(tokens, i, 1);
    const next = tokens[nextIndex];

    // api.<method>(...)
    if (token.value === 'api' && isPunct(next, '.')) {
      const methodIndex = significantFrom(tokens, nextIndex, 1);
      const method = tokens[methodIndex];
      if (!isId(method)) continue;
      const doc = API_BY_NAME.get(method.value);
      if (!doc) {
        stats.unknownMethods += 1;
        const guess = closest(method.value, API_BY_NAME.keys());
        report(method.start, 'error', `api.${method.value} is not a Bloxd API method`,
          guess.length ? `did you mean api.${guess.join(' / api.')}?` : 'check the API reference for the exact name');
        continue;
      }
      const openIndex = significantFrom(tokens, methodIndex, 1);
      if (!isPunct(tokens[openIndex], '(')) continue;
      stats.apiCalls += 1;
      const { args } = callArguments(tokens, openIndex);
      const params = doc.params || [];
      const rest = params.some((param) => /\.\.\./.test(param.type || ''));
      if (!rest && args.length > params.length) {
        report(method.start, 'error',
          `api.${method.value} takes ${params.length === 0 ? 'no arguments' : `${params.length} argument${params.length === 1 ? '' : 's'}`}, got ${args.length}`,
          params.length ? `signature: ${method.value}(${params.map((param) => param.name).join(', ')})` : 'call it with no arguments');
      }

      // enum-ish literals we can verify from the shipped data
      for (const check of LITERAL_CHECKS.get(method.value) || []) {
        const arg = args[check.index];
        if (!arg) continue;
        const literal = literalString(arg);
        if (literal === null) continue;
        // sound names may be shortened to a prefix (the docs recommend it)
        if (check.kind === 'sound' && (SOUND_SET.has(literal.replace(/\d+$/, '')) || SOUND_PREFIXES.has(literal))) continue;
        if (knownName(check.kind, literal)) continue;
        const table = NAMES[check.kind];
        const guess = closest(literal, table.list);
        report(bare(arg)[0].start, 'error',
          `"${literal}" is not a Bloxd ${table.label} name`,
          guess.length ? `did you mean "${guess[0]}"?` : table.hint);
      }

      if (method.value === 'playParticleEffect' && args[0]) {
        const argTokens = bare(args[0]);
        for (let k = 0; k < argTokens.length; k += 1) {
          const property = argTokens[k];
          if (!isId(property) || property.value !== 'texture') continue;
          const value = argTokens[k + 2];
          if (!value) continue;
          if (value.type === 'string') {
            const name = value.value.slice(1, -1);
            if (!PARTICLE_SET.has(name)) {
              const guess = closest(name, PARTICLE_TEXTURES);
              report(value.start, 'error', `"${name}" is not a particle texture`,
                `valid textures: ${PARTICLE_TEXTURES.join(', ')}${guess.length ? ` (did you mean "${guess[0]}"?)` : ''}`);
            }
          } else if (!isId(value)) {
            report(value.start, 'warn', 'texture should be a string literal so it can be checked', `one of: ${PARTICLE_TEXTURES.join(', ')}`);
          }
        }
      }

      if (method.value === 'sendMessage' || method.value === 'sendMessageAll') {
        const argTokens = bare(args[1] || []);
        for (let k = 0; k < argTokens.length; k += 1) {
          const property = argTokens[k];
          if (!isId(property) || property.value !== 'icon') continue;
          const value = argTokens[k + 2];
          if (value && value.type === 'string') {
            const name = value.value.slice(1, -1);
            if (!ICON_SET.has(name) && !name.startsWith('fa-')) {
              report(value.start, 'warn', `"${name}" is not an ingame icon or a Font Awesome class`,
                `ingame icons: ${INGAME_ICONS.slice(0, 6).join(', ')} ... (${INGAME_ICONS.length} in the reference)`);
            }
          }
        }
      }

      // bare identifier arguments that were never declared in this script
      args.forEach((arg, argIndex) => {
        const argTokens = bare(arg);
        if (argTokens.length !== 1 || argTokens[0].type !== 'id') return;
        const name = argTokens[0].value;
        if (known.has(name) || declared.has(name) || CALLBACK_NAMES.has(name)) return;
        const paramName = params[argIndex] ? `"${params[argIndex].name}"` : `argument ${argIndex + 1}`;
        report(argTokens[0].start, 'warn', `${name} is used as ${paramName} but is never defined in this script`,
          name === 'myId'
            ? 'myId only exists in a code block or board - in world code use the id a callback gives you'
            : 'copy-pasted snippets often reference an id from the post that the callback still has to supply');
      });
      continue;
    }

    // callback handlers: onPlayerJoin = ... / function onPlayerJoin(...)
    if (token.value.startsWith('on') && token.value.length > 2 && /[A-Z]/.test(token.value[2])) {
      const afterAssign = isPunct(next, '=') || isPunct(next, '(');
      if (!afterAssign) continue;
      if (CALLBACK_NAMES.has(token.value)) {
        stats.callbacks.add(token.value);
        continue;
      }
      const guess = closest(token.value, CALLBACK_NAMES);
      report(token.start, 'error', `${token.value} is not a Bloxd callback`,
        guess.length ? `did you mean ${guess.join(' / ')}?` : 'callbacks are the function names you assign, e.g. tick = () => {}');
    }
  }

  const order = { error: 0, warn: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || a.offset - b.offset);
  return {
    issues,
    stats: {
      apiCalls: stats.apiCalls,
      unknownMethods: stats.unknownMethods,
      callbacks: [...stats.callbacks],
      errors: issues.filter((issue) => issue.severity === 'error').length,
      warnings: issues.filter((issue) => issue.severity === 'warn').length,
    },
  };
}

/** Docs for the symbol under the caret, used by the hover card. */
export function describeAt(source, offset) {
  const tokens = tokenize(source);
  let index = -1;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (offset >= token.start && offset < token.end) { index = i; break; }
    if (token.start > offset) { index = i - 1; break; }
    index = i;
  }
  if (index < 0) return null;
  while (index > 0 && (tokens[index].type === 'ws' || tokens[index].type === 'comment')) index -= 1;
  let token = tokens[index];
  if (!token) return null;
  // `api.playSound` - either half should resolve
  if (token.value === 'api') {
    const dot = significantFrom(tokens, index, 1);
    if (isPunct(tokens[dot], '.')) {
      const method = tokens[significantFrom(tokens, dot, 1)];
      if (isId(method)) {
        const doc = API_BY_NAME.get(method.value);
        return doc ? { kind: 'api', ...doc } : { kind: 'unknown', name: method.value };
      }
    }
  }
  const prev = tokens[significantFrom(tokens, index, -1)];
  const prevPrev = prev ? tokens[significantFrom(tokens, significantFrom(tokens, index, -1), -1)] : null;
  const isApiMember = isId(token) && isPunct(prev, '.') && isId(prevPrev) && prevPrev.value === 'api';
  if (isApiMember) {
    const doc = API_BY_NAME.get(token.value);
    return doc ? { kind: 'api', ...doc } : { kind: 'unknown', name: token.value };
  }
  if (isId(token)) {
    const doc = CALLBACK_BY_NAME.get(token.value);
    if (doc) return { kind: 'callback', ...doc };
    if (token.value === 'api') {
      return {
        kind: 'api-root',
        name: 'api',
        summary: `The Bloxd world-code API object: ${API.length} methods in this build's reference. Type api. and put the caret on a method to read its docs.`,
        params: [],
      };
    }
  }
  return null;
}

export const SUMMARY = {
  api: API.length,
  callbacks: CALLBACK_BY_NAME.size,
  sounds: SOUNDS.length,
  particles: PARTICLE_TEXTURES.length,
  icons: INGAME_ICONS.length,
};

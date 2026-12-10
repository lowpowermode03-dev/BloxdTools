/*
 * A small, honest TypeScript-to-JavaScript pass for Bloxd world code.
 *
 * It is a type stripper, not a compiler: interfaces, type aliases, annotations,
 * generics on declarations and `as` casts are removed; object literals, ternaries
 * and everything else is left exactly as written. The ES5 pass then lowers the
 * handful of ES2015 features that world code tends to use and reports the ones it
 * will not touch, so nobody ships code they think was transpiled when it was not.
 */

const ID_START = /[A-Za-z_$]/;
const ID_PART = /[\w$]/;

export function tokenize(src) {
  const out = [];
  let i = 0;
  const push = (type, start, end) => out.push({ type, value: src.slice(start, end), start, end });

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '/' && next === '/') {
      let end = src.indexOf('\n', i);
      if (end < 0) end = src.length;
      push('comment', i, end);
      i = end;
      continue;
    }
    if (ch === '/' && next === '*') {
      let end = src.indexOf('*/', i + 2);
      end = end < 0 ? src.length : end + 2;
      push('comment', i, end);
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      let end = i + 1;
      while (end < src.length) {
        if (src[end] === '\\') { end += 2; continue; }
        if (src[end] === ch) { end += 1; break; }
        end += 1;
      }
      push(ch === '`' ? 'template' : 'string', i, end);
      i = end;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      let end = i;
      while (end < src.length && /[\s]/.test(src[end])) end += 1;
      push('ws', i, end);
      i = end;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(next || ''))) {
      let end = i;
      while (end < src.length && /[0-9a-fx._eE+-]/i.test(src[end])) {
        if ((src[end] === '+' || src[end] === '-') && !/[eE]/.test(src[end - 1])) break;
        end += 1;
      }
      push('number', i, end);
      i = end;
      continue;
    }
    if (ID_START.test(ch)) {
      let end = i;
      while (end < src.length && ID_PART.test(src[end])) end += 1;
      push('id', i, end);
      i = end;
      continue;
    }
    // multi-character punctuators that matter to the stripper
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    if (three === '...' || two === '=>' || two === '?.') {
      push('punct', i, i + (three === '...' ? 3 : 2));
      i += three === '...' ? 3 : 2;
      continue;
    }
    push('punct', i, i + 1);
    i += 1;
  }
  return out;
}

const OPEN = { '(': ')', '[': ']', '{': '}' };

/** Index just past the bracket group that starts at `i`. */
function skipGroup(tokens, i) {
  const close = OPEN[tokens[i].value];
  let depth = 0;
  for (let j = i; j < tokens.length; j++) {
    const t = tokens[j];
    if (t.type !== 'punct') continue;
    if (t.value === tokens[i].value) depth += 1;
    else if (t.value === close) {
      depth -= 1;
      if (depth === 0) return j + 1;
    }
  }
  return tokens.length;
}

const significant = (tokens, i, step = 1) => {
  let j = i + step;
  while (j >= 0 && j < tokens.length && (tokens[j].type === 'ws' || tokens[j].type === 'comment')) j += step;
  return j;
};

const TYPE_STOP = new Set(['=', ',', ')', ';', ']', '}', '=>', ':', '?']);

/**
 * Consume a type expression starting at token `i`; returns the index after it.
 * `allowObject` is false for return types, where a `{` is the function body.
 */
function skipType(tokens, i, allowObject = true) {
  let j = i;
  while (j < tokens.length) {
    const t = tokens[j];
    if (t.type === 'ws') {
      if (/\n/.test(t.value)) return j;
      j += 1;
      continue;
    }
    if (t.type === 'comment') { j += 1; continue; }
    if (t.type === 'punct') {
      if (t.value === '{') {
        if (!allowObject) return j;
        j = skipGroup(tokens, j);
        continue;
      }
      if (t.value === '[') { j = skipGroup(tokens, j); continue; }
      if (TYPE_STOP.has(t.value) && t.value !== '?' && t.value !== ':') return j;
      if (t.value === ':') return j;
      j += 1;
      continue;
    }
    j += 1;
  }
  return j;
}

/** Kill tokens [from, to) but leave any whitespace that ends the range in place. */
function killTrimmed(tokens, from, to, kill) {
  let end = to;
  while (end > from && tokens[end - 1].type === 'ws') end -= 1;
  kill(from, end);
  return end;
}

/** Strip TypeScript-only syntax. Returns { code, changes, notes }. */
export function stripTypes(src) {
  const tokens = tokenize(src);
  const drop = new Set();
  const notes = [];
  let changes = 0;

  const kill = (from, to) => {
    for (let k = from; k < to; k++) if (!drop.has(k)) { drop.add(k); changes += 1; }
  };

  for (let i = 0; i < tokens.length; i++) {
    if (drop.has(i)) continue;
    const t = tokens[i];
    if (t.type !== 'id') {
      if (t.type === 'punct' && t.value === '<') {
        // generic parameter list on a function declaration
        const prev = significant(tokens, i, -1);
        const prevTok = tokens[prev];
        const beforePrev = prev >= 0 ? tokens[significant(tokens, prev, -1)] : null;
        if (prevTok && prevTok.value === ')' === false && beforePrev && beforePrev.type === 'id') {
          // handled with function below
        }
      }
      continue;
    }

    const value = t.value;

    if (value === 'interface' || value === 'type' || value === 'declare') {
      const next = significant(tokens, i);
      const nextTok = tokens[next];
      const startsType = value === 'declare'
        || (nextTok && nextTok.type === 'id' && value !== 'type')
        || value === 'type';
      if (startsType) {
        // remove up to the matching brace or the terminating semicolon
        let j = next;
        while (j < tokens.length && tokens[j].type !== 'punct') j += 1;
        if (value === 'declare') {
          // `declare const x: T;` - just drop the keyword
          kill(i, next);
          changes += 0;
          continue;
        }
        if (tokens[j] && tokens[j].value === '{') {
          const end = skipGroup(tokens, j);
          kill(i, end);
          i = end - 1;
          continue;
        }
        // type alias: walk to the semicolon or the end of the line
        let k = next;
        let depth = 0;
        while (k < tokens.length) {
          const tk = tokens[k];
          if (tk.type === 'punct') {
            if (tk.value === '<' || tk.value === '(' || tk.value === '[' || tk.value === '{') depth += 1;
            else if (tk.value === '>' || tk.value === ')' || tk.value === ']' || tk.value === '}') depth -= 1;
            else if (tk.value === ';' && depth <= 0) { k += 1; break; }
          }
          if (tk.type === 'ws' && /\n/.test(tk.value) && depth <= 0) break;
          k += 1;
        }
        kill(i, k);
        i = k - 1;
        continue;
      }
    }

    if (value === 'as' || value === 'satisfies') {
      const next = significant(tokens, i);
      const after = skipType(tokens, next);
      kill(i, after);
      i = after - 1;
      continue;
    }

    if (value === 'let' || value === 'const' || value === 'var') {
      let j = significant(tokens, i);
      if (tokens[j] && (tokens[j].value === '{' || tokens[j].value === '[')) j = skipGroup(tokens, j);
      else if (tokens[j] && tokens[j].type === 'id') j = significant(tokens, j);
      if (tokens[j] && tokens[j].value === '!') j = significant(tokens, j);
      if (tokens[j] && tokens[j].value === ':') {
        const end = skipType(tokens, significant(tokens, j));
        killTrimmed(tokens, j, end, kill);
      }
      continue;
    }

    if (value === 'function') {
      let j = significant(tokens, i);
      if (tokens[j] && tokens[j].value === '*') j = significant(tokens, j);
      if (tokens[j] && tokens[j].type === 'id') j = significant(tokens, j);
      if (tokens[j] && tokens[j].value === '<') {
        // generic list
        let depth = 0;
        let k = j;
        for (; k < tokens.length; k++) {
          if (tokens[k].value === '<') depth += 1;
          else if (tokens[k].value === '>') { depth -= 1; if (depth === 0) { k += 1; break; } }
        }
        kill(j, k);
        j = k;
        while (j < tokens.length && tokens[j].type === 'ws') j += 1;
      }
      if (tokens[j] && tokens[j].value === '(') {
        stripParams(tokens, j, kill);
        const close = skipGroup(tokens, j) - 1;
        const after = significant(tokens, close);
        if (tokens[after] && tokens[after].value === ':') {
          const end = skipType(tokens, significant(tokens, after), false);
          killTrimmed(tokens, after, end, kill);
        }
      }
      continue;
    }
  }

  // arrow functions with a typed parameter list: (a: T) => ...
  for (let i = 0; i < tokens.length; i++) {
    if (drop.has(i) || tokens[i].value !== '(') continue;
    const close = skipGroup(tokens, i) - 1;
    let after = significant(tokens, close);
    if (tokens[after] && tokens[after].value === ':') {
      const end = skipType(tokens, significant(tokens, after), false);
      const arrow = significant(tokens, end - 1);
      if (tokens[arrow] && tokens[arrow].value === '=>') {
        killTrimmed(tokens, after, end, kill);
        stripParams(tokens, i, kill);
      }
      continue;
    }
    if (tokens[after] && tokens[after].value === '=>') stripParams(tokens, i, kill);
  }

  // non-null assertions: value!.prop
  for (let i = 0; i < tokens.length; i++) {
    if (drop.has(i) || tokens[i].value !== '!') continue;
    const display = tokens[significant(tokens, i, -1)];
    const next = significant(tokens, i);
    if (display && display.type === 'id' && tokens[next] && tokens[next].type === 'punct'
      && ['.', '(', ')', ';', ','].includes(tokens[next].value)) {
      drop.add(i);
    }
  }

  const code = tokens.filter((_, k) => !drop.has(k)).map((t) => t.value).join('');
  if (changes) notes.push(`${changes} type token${changes === 1 ? '' : 's'} removed`);
  if (/\benum\b/.test(src)) notes.push('enum declarations are not converted - write them as plain objects');
  if (/\bnamespace\b/.test(src)) notes.push('namespace blocks are not converted');
  return { code: tidy(code), changes, notes };
}

function stripParams(tokens, openIndex, kill) {
  const end = skipGroup(tokens, openIndex);
  for (let i = openIndex + 1; i < end - 1; i++) {
    const t = tokens[i];
    if (t.type !== 'id') continue;
    let j = significant(tokens, i);
    if (tokens[j] && tokens[j].value === '?') {
      const mark = j;
      j = significant(tokens, j);
      if (tokens[j] && tokens[j].value === ':') kill(mark, mark + 1);
    }
    if (tokens[j] && tokens[j].value === ':') {
      const stop = skipType(tokens, significant(tokens, j));
      killTrimmed(tokens, j, stop, kill);
      i = stop - 1;
    }
  }
}

/** Remove blank runs left behind by removed declarations and normalise spacing. */
function tidy(code) {
  return code
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\s*\n/, '')
    .replace(/[ \t]{2,}/g, (match) => (/\n/.test(match) ? match : ' '));
}

/**
 * Lower the ES2015 features world code actually uses. Returns the code plus the
 * constructs it refused to touch, so the page can warn instead of pretending.
 */
export function toES5(src) {
  const unsupported = new Set();
  if (/\bclass\s+[A-Za-z_$]/.test(src)) unsupported.add('class declarations');
  if (/\basync\b|\bawait\b/.test(src)) unsupported.add('async / await');
  if (/\.\.\./.test(src)) unsupported.add('spread / rest');
  if (/(?:const|let)\s*[{[][^}\]]*[}\]]\s*=/.test(src)) unsupported.add('destructuring declarations');
  if (/\bfor\s*\([^)]*\bof\b/.test(src)) unsupported.add('for...of loops');

  let code = lowerTemplates(src);
  code = lowerArrows(code);
  code = replaceTokens(code, (t) => (t.type === 'id' && (t.value === 'const' || t.value === 'let') ? 'var' : null));
  return { code: tidy(code), unsupported: [...unsupported] };
}

/** Replace every token for which `pick(token)` returns a string. */
function replaceTokens(code, pick) {
  const tokens = tokenize(code);
  const edits = [];
  for (const token of tokens) {
    const replacement = pick(token);
    if (typeof replacement === 'string' && replacement !== token.value) {
      edits.push({ start: token.start, end: token.end, text: replacement });
    }
  }
  return applyEdits(code, edits);
}

function applyEdits(code, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let out = code;
  for (const edit of sorted) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  return out;
}

const templateExpr = (expr) => `(${expr})`;

function lowerTemplates(code) {
  const edits = [];
  for (const token of tokenize(code)) {
    if (token.type !== 'template') continue;
    const body = token.value.slice(1, -1);
    const parts = [];
    let literal = '';
    let rest = body;
    while (rest.length) {
      const at = rest.indexOf('${');
      if (at < 0) { literal += rest; break; }
      literal += rest.slice(0, at);
      let depth = 1;
      let i = at + 2;
      while (i < rest.length && depth > 0) {
        if (rest[i] === '{') depth += 1;
        else if (rest[i] === '}') depth -= 1;
        i += 1;
      }
      if (literal) parts.push(JSON.stringify(literal));
      parts.push(templateExpr(rest.slice(at + 2, i - 1)));
      literal = '';
      rest = rest.slice(i);
    }
    if (literal) parts.push(JSON.stringify(literal));
    edits.push({ start: token.start, end: token.end, text: parts.length ? parts.join(' + ') : '""' });
  }
  return applyEdits(code, edits);
}

/** Bracket pair lookup for a token list. */
function bracketPairs(tokens) {
  const pairs = new Map();
  const stack = [];
  tokens.forEach((token, index) => {
    if (token.type !== 'punct') return;
    if (OPEN[token.value]) stack.push(index);
    else if (token.value === ')' || token.value === ']' || token.value === '}') {
      const open = stack.pop();
      if (open !== undefined) {
        pairs.set(open, index);
        pairs.set(index, open);
      }
    }
  });
  return pairs;
}

/** Rewrite one arrow function, rightmost first, until none are left. */
function lowerArrows(code) {
  for (let guard = 0; guard < 500; guard += 1) {
    const tokens = tokenize(code);
    let arrowIndex = -1;
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      if (tokens[i].value === '=>' && tokens[i].type === 'punct') { arrowIndex = i; break; }
    }
    if (arrowIndex < 0) return code;

    const pairs = bracketPairs(tokens);
    const prev = significant(tokens, arrowIndex, -1);
    const after = significant(tokens, arrowIndex);
    if (prev < 0 || after >= tokens.length) return code;
    const prevToken = tokens[prev];
    const isAsync = (() => {
      const before = significant(tokens, prev, -1);
      return before >= 0 && tokens[before].value === 'async';
    })();

    let paramStart;
    let params;
    if (prevToken.value === ')') {
      paramStart = pairs.get(prev) ?? prev;
      params = code.slice(tokens[paramStart].start, prevToken.end);
    } else if (prevToken.type === 'id') {
      paramStart = prev;
      params = `(${prevToken.value})`;
    } else {
      return code;
    }
    const head = isAsync ? `function ${params} ` : `function ${params} `;

    if (tokens[after].value === '{') {
      const edit = { start: tokens[paramStart].start, end: tokens[arrowIndex].end, text: head.trimEnd() + ' ' };
      code = applyEdits(code, [edit]);
      continue;
    }

    // expression body: find where it ends at depth 0
    let depth = 0;
    let end = after;
    for (let j = after; j < tokens.length; j += 1) {
      const token = tokens[j];
      if (token.type === 'punct') {
        if (OPEN[token.value]) depth += 1;
        else if (token.value === ')' || token.value === ']' || token.value === '}') {
          if (depth === 0) { end = j; break; }
          depth -= 1;
        } else if ((token.value === ';' || token.value === ',') && depth === 0) { end = j; break; }
      }
      end = j + 1;
    }
    let stop = tokens[Math.min(end, tokens.length - 1)].start;
    let bodyEnd = stop;
    while (bodyEnd > tokens[after].start && /\s/.test(code[bodyEnd - 1])) bodyEnd -= 1;
    const bodyText = code.slice(tokens[after].start, bodyEnd);
    const edit = {
      start: tokens[paramStart].start,
      end: bodyEnd,
      text: `${head.trimEnd()} { return ${bodyText}; }`,
    };
    code = applyEdits(code, [edit]);
  }
  return code;
}

/** Everything the playground needs in one call. Exported for the tests. */
export function compile(source, { target = 'es2020', typescript = true } = {}) {
  const stripped = typescript ? stripTypes(source) : { code: source, notes: [], changes: 0 };
  let code = stripped.code;
  const notes = [...stripped.notes];
  if (target === 'es5') {
    const lowered = toES5(code);
    code = lowered.code;
    if (lowered.unsupported.length) notes.push(`left as ES2015: ${lowered.unsupported.join(', ')}`);
  }
  const lines = code.split('\n');
  return {
    code,
    notes,
    changes: stripped.changes,
    chars: code.length,
    lines: lines.length,
    overBudget: code.length > 16000 || lines.length > 500,
  };
}

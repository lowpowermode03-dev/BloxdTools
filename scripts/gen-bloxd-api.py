#!/usr/bin/env python3
"""Regenerate the Bloxd world-code data that ships with the tools.

The source of truth is the Bloxdy/code-api reference (MIT). Download the markdown
files into a directory, then:

    python3 scripts/gen-bloxd-api.py /path/to/code-api

Writes assets/bloxd-api.js (252 methods, 84 callbacks, sounds, particle textures
and presets, ingame icons) and assets/bloxd-names.js (block and item names).
Nothing here talks to the network and nothing is fetched at page runtime.
"""

import sys
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else 'code-api')
DOCS = str(ROOT) + '/'
OUT = Path(__file__).resolve().parent.parent / 'assets'

import re, json

def split_row(row):
    row = row.strip()
    if not row.startswith('|'):
        return None
    # protect escaped pipes inside code spans
    safe = row.replace('\\|', '\x00')
    cells = [c.strip() for c in safe.strip('|').split('|')]
    cells = [c.replace('\x00', '|') for c in cells]
    if len(cells) < 2:
        return None
    if cells[0].lower().startswith('parameter'):
        return None
    if set(cells[0]) <= set('-: '):
        return None
    return cells

def clean_type(t):
    t = t.strip()
    while t.startswith('`'):
        t = t[1:]
    while t.endswith('`'):
        t = t[:-1]
    return t.strip()

def parse_md(path):
    text = open(path, encoding='utf-8').read()
    parts = re.split(r'^## ', text, flags=re.M)
    out = []
    for part in parts[1:]:
        lines = part.split('\n')
        name = lines[0].strip()
        if not re.fullmatch(r'[A-Za-z_$][\w$]*', name):
            continue
        body = '\n'.join(lines[1:])
        summary_block = re.split(r'^### ', body, flags=re.M)[0]
        summary_lines = []
        for line in summary_block.strip().split('\n'):
            if line.strip().startswith('```'):
                break
            summary_lines.append(line.strip())
        summary = ' '.join(l for l in summary_lines if l).strip()
        summary = re.sub(r'\s+', ' ', summary)
        params = []
        m = re.search(r'^### Parameters:\s*$\n(.*?)(?=^### |^## |\Z)', body, flags=re.M | re.S)
        if m:
            for row in m.group(1).split('\n'):
                cells = split_row(row)
                if not cells:
                    continue
                params.append({
                    'name': cells[0].strip('` ').strip(),
                    'type': clean_type(cells[1])[:120],
                    'desc': (cells[2] if len(cells) > 2 else '')[:200],
                })
        ret = None
        r = re.search(r'^### Returns:\s*$\n(.*?)(?=^### |^## |\Z)', body, flags=re.M | re.S)
        if r:
            block = [l.strip() for l in r.group(1).strip().split('\n')]
            rtype = ''
            first = block[0] if block else ''
            mm = re.match(r'`([^`]+)`', first)
            if mm:
                rtype = mm.group(1)
            elif first:
                rtype = clean_type(first)
            desc = ' '.join(l for l in block[1:] if l)
            ret = {'type': rtype[:120], 'desc': re.sub(r'\s+', ' ', desc)[:200]}
        if summary or params:
            out.append({'name': name, 'summary': summary[:280], 'params': params,
                        **({'returns': ret} if ret else {})})
    return out

api = parse_md(DOCS + 'API_REFERENCE.md')
cbs = parse_md(DOCS + 'CALLBACKS.md')

# sounds: `name` backticks after "#### group" headings, only in the Sound Effects half
sound_text = open(DOCS + 'SOUNDS_AND_MUSIC.md', encoding='utf-8').read()
sound_head, _, song_part = sound_text.partition('## Songs')
sounds = re.findall(r'^`([A-Za-z0-9_\-]+)`\s*$', sound_head, flags=re.M)
sounds = sorted(set(sounds))

particle_text = open(DOCS + 'PARTICLES.md', encoding='utf-8').read()
particle_head = particle_text.split('```')[0]
particles = re.findall(r'^`([A-Za-z0-9_\-]+)`\s*$', particle_head, flags=re.M)
preset_block = particle_text.split('presetIds you can use:')[1] if 'presetIds you can use:' in particle_text else ''
presets = re.findall(r'^`([A-Za-z0-9_\-]+)`\s*$', preset_block, flags=re.M)
particles = sorted(set(particles))

icons_text = open(DOCS + 'ICONS.md', encoding='utf-8').read()
block = re.search(r'## Ingame Icons.*?```\n(.*?)```', icons_text, flags=re.S)
icons = [l.strip() for l in block.group(1).split('\n') if l.strip()] if block else []

def name_list(path):
    out = []
    for line in open(path, encoding='utf-8'):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        root = line.split(' [')[0].strip()
        if root:
            out.append(root)
    return sorted(set(out))

blocks = name_list(DOCS + 'BLOCK_NAMES.txt')
items = name_list(DOCS + 'ITEM_NAMES.txt')
print('blocks', len(blocks), 'items', len(items))

print('api', len(api), 'cb', len(cbs), 'sounds', len(sounds), 'particles', len(particles), 'presets', len(presets), 'icons', len(icons))

header = '''/*
 * Bloxd World Code API data.
 *
 * Source: the Bloxdy/code-api reference (MIT), snapshot of 2026-11-20:
 *   API_REFERENCE.md, CALLBACKS.md, SOUNDS_AND_MUSIC.md, PARTICLES.md, ICONS.md.
 * Regenerate rather than hand-editing. `api.*` entries keep the documented
 * parameter names, types and one-line summaries so the playground can show real
 * docs instead of guesses.
 */

'''

def emit(name, value):
    return f'export const {name} = ' + json.dumps(value, ensure_ascii=False, separators=(',', ':')) + ';\n'

body = emit('API', api) + emit('CALLBACKS', cbs) + emit('SOUNDS', sounds) + \
       emit('PARTICLE_TEXTURES', particles) + emit('PARTICLE_PRESETS', presets) + emit('INGAME_ICONS', icons)
body += '''
export const API_BY_NAME = new Map(API.map((method) => [method.name, method]));
export const CALLBACK_BY_NAME = new Map(CALLBACKS.map((callback) => [callback.name, callback]));
export const CALLBACK_NAMES = new Set(CALLBACKS.map((callback) => callback.name));

/** One-line signature, e.g. `playSound(playerId, soundName, volume, rate)`. */
export function signature(method) {
  return `${method.name}(${method.params.map((param) => param.name).join(', ')})`;
}
'''
open(OUT / 'bloxd-api.js', 'w', encoding='utf-8').write(header + body)

names_header = '''/*
 * Bloxd block and item names (the exact strings setBlock / giveItem accept).
 * Source: Bloxdy/code-api BLOCK_NAMES.txt and ITEM_NAMES.txt (MIT), 2026-11-20.
 * Block entries are root names: variants listed as "[0-3]" in the source are
 * reachable by appending that suffix, so only the root is stored here.
 */

'''
names = emit('BLOCKS', blocks) + emit('ITEMS', items)
names += '''
export const BLOCK_SET = new Set(BLOCKS);
export const ITEM_SET = new Set(ITEMS);
'''
open(OUT / 'bloxd-names.js', 'w', encoding='utf-8').write(names_header + names)
print('bytes', len(header + body))

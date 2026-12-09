import { footprint } from './footprint.js';
import { setupVideo } from './video.js';

import { makeZip } from '../m2b/js/util.js';

/* ============ state ============ */
let fileName = '';
let loadVersion = 0;
let replay = null;
let terrain = [];          // [{ x, y, z, blocks: Uint8Array, data: Map }]
let parsed = null;
let editsApplied = 0;
let editsSkipped = 0;

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round = (n, p = 6) => (Number.isFinite(n) ? +n.toFixed(p) : n);
const deg = (rad) => {
    let d = (rad * 180) / Math.PI;
    d %= 360;
    if (d < 0) d += 360;
    return round(d, 3);
};
const isVec3 = (v) => Array.isArray(v) && v.length >= 3 &&
    v.slice(0, 3).every((n) => Number.isFinite(n) && Math.abs(n) < 1e9);
const floorPos = (p) => p.map(Math.floor);

/* ============ chunk RLE (varint run pairs summing to 32768) ============ */

function readVarint(buf, off) {
    let value = 0;
    let mul = 1;
    let i = off;
    while (i < buf.length) {
        const b = buf[i++];
        value += (b & 0x7f) * mul;
        if (b < 0x80) return { value, next: i };
        mul *= 128;
        if (mul > 2 ** 42) throw new Error('varint too large');
    }
    throw new Error('truncated varint');
}

function readRuns(buf) {
    const runs = [];
    let p = 0;
    let total = 0;
    while (p < buf.length) {
        const len = readVarint(buf, p);
        p = len.next;
        const id = readVarint(buf, p);
        p = id.next;
        runs.push([len.value, id.value]);
        total += len.value;
    }
    if (total !== 32768) throw new Error('Invalid chunk size');
    return runs;
}

function unpackChunk(buf) {
    const cells = new Uint32Array(32768);
    let p = 0;
    for (const [n, id] of readRuns(buf)) {
        cells.fill(id, p, p + n);
        p += n;
    }
    return cells;
}

function varintBytes(v) {
    const out = [];
    do {
        const c = v % 128;
        v = Math.floor(v / 128);
        out.push(c | (v ? 128 : 0));
    } while (v);
    return out;
}

function packChunk(cells) {
    const out = [];
    let run = 1;
    for (let i = 1; i <= cells.length; i++) {
        if (i < cells.length && cells[i] === cells[i - 1]) {
            run++;
        } else {
            out.push(...varintBytes(run), ...varintBytes(cells[i - 1]));
            run = 1;
        }
    }
    return new Uint8Array(out);
}

function chunkIsEmpty(buf) {
    for (const [, id] of readRuns(buf)) if (id !== 0) return false;
    return true;
}

/* ============ board (code board) text repair ============ */

// Bloxd saves board text twice; replays only record the censored copy, and
// in-game display requires the ownership fields — this world owner id is
// what the game used for boards the recorder didn't own.
const BOARD_OWNER_ID = 'fQVssL_RzkwXNGDSveJ1y';

function repairBoardText(str) {
    const data = JSON.parse(str);
    const shared = data?.persisted?.shared;
    if (typeof shared?.text !== 'string') return str;
    shared.uncensoredText ??= shared.text;
    data.persisted.author ??= BOARD_OWNER_ID;
    data.persisted.builder ??= BOARD_OWNER_ID;
    data.persisted.builderCanEditCode ??= true;
    return JSON.stringify(data);
}

/* ============ terrain reconstruction ============ */

function buildTerrain(r) {
    const chunks = new Map(); // "cx,cy,cz" -> { p, rle, data }
    editsApplied = 0;
    editsSkipped = 0;

    const loadChunk = (pos, rle, shared) => {
        readRuns(rle);
        const data = new Map();
        for (const e of JSON.parse(shared || '[]')) data.set(e.pos.join(','), JSON.stringify(e.data));
        chunks.set(pos.join(','), { p: pos, rle, data });
    };
    const localOf = (p) => p.map((v) => ((v % 32) + 32) % 32);
    const chunkAt = (p) => chunks.get(p.map((v) => Math.floor(v / 32)).join(','));
    const writeData = (chunk, pos, value) => {
        // edit events wrap block text as { string: "..." }
        const str = typeof value === 'string' ? value : value?.string;
        const key = localOf(pos).join(',');
        if (str) chunk.data.set(key, str);
        else chunk.data.delete(key);
    };

    for (const c of r.initialChunks) loadChunk(c.chunkPos, c.rle, c.sharedBlockData);

    for (const tick of r.ticks) {
        for (const ev of tick.structuralEvents) {
            const added = ev.chunkAdded || ev.chunkRemoved;
            if (added) loadChunk([added.chunkX, added.chunkY, added.chunkZ], added.rle, added.sharedBlockData);

            if (ev.wL) {
                const pos = ev.wL.pos;
                const chunk = chunkAt(pos);
                if (!chunk) { editsSkipped++; continue; }
                const cells = unpackChunk(chunk.rle);
                const l = localOf(pos);
                cells[l[0] * 1024 + l[1] * 32 + l[2]] = ev.wL.toBlockId;
                chunk.rle = packChunk(cells);
                if (ev.wL.toBlockData || ev.wL.fromBlockId !== ev.wL.toBlockId) {
                    writeData(chunk, pos, ev.wL.toBlockData);
                }
                editsApplied++;
            }

            if (ev.setBlockData) {
                const chunk = chunkAt(ev.setBlockData.pos);
                if (chunk) writeData(chunk, ev.setBlockData.pos, ev.setBlockData.toBlockData);
            }
        }
    }

    const out = [];
    for (const { p, rle, data } of chunks.values()) {
        if (chunkIsEmpty(rle)) continue;
        out.push({ x: p[0], y: p[1], z: p[2], blocks: rle, data });
    }
    return out.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
}

function tallyBlocks(chunks) {
    const counts = {};
    for (const chunk of chunks) {
        const buf = chunk.blocks;
        let p = 0;
        while (p < buf.length) {
            const len = readVarint(buf, p);
            p = len.next;
            const id = readVarint(buf, p);
            p = id.next;
            counts[id.value] = (counts[id.value] || 0) + len.value;
        }
    }
    return counts;
}

/* ============ entity extraction ============ */

const MOB_TYPES = new Set([
    '67', 'Pig', 'Cow', 'Sheep', 'Horse', 'Cave Golem', 'Draugr Zombie', 'Draugr Skeleton',
    'Frost Golem', 'Frost Zombie', 'Frost Skeleton', 'Draugr Knight', 'Wolf', 'Bear', 'Deer',
    'Stag', 'Gold Watermelon Stag', 'Gorilla', 'Wildcat', 'Magma Golem', 'Draugr Huntress',
    'Spirit Golem', 'Spirit Wolf', 'Spirit Bear', 'Spirit Stag', 'Spirit Gorilla', 'Draugr Warper',
    'Frost Wraith', 'Draugr Reaver', 'NPC', 'Bobino Musculino', 'Capitano Explovissimo',
]);

// Entity delta field slots (the game tags each changed field with index * 2)
const FIELD = {
    TYPE: 0, NAME: 1, POS: 2, ROT: 3, SCALE: 4, SPEED: 5,
    PITCH: 8, HELD: 10, HELD_TIER: 11, POSE: 12, VARIATION: 21,
};

function foldEntityDeltas(r) {
    const byId = new Map();
    for (const tick of r.ticks) {
        for (const id in tick.entities) {
            let ent = byId.get(id);
            if (!ent) {
                ent = { id, vals: {}, first: {}, armour: {}, cosmetics: {} };
                byId.set(id, ent);
            }
            for (const d of tick.entities[id]) {
                if (d.v === null) continue;
                const kind = Object.keys(d.v)[0];
                const value = d.v[kind].x;
                if (kind === 'EV_armour') { Object.assign(ent.armour, value); continue; }
                if (kind === 'EV_cosmetics') { Object.assign(ent.cosmetics, value); continue; }
                if (kind === 'EV_other') continue;
                ent.vals[d.i] = value;
                if (!(d.i in ent.first)) ent.first[d.i] = value;
            }
        }
    }
    return byId;
}

function cosmeticSummary(ent) {
    const info = {
        helmet: 'None', chestplate: 'None', gauntlets: 'None', leggings: 'None', boots: 'None',
        nameBgColor: 'None', subtitle: 'None', skin: 'None', cape: 'None', nameColor: 'None',
        profileEffect: 'None', emotes: 'None',
    };
    const clean = (v) =>
        (!v || v === 'none' || v === 'hat_none' || v === 'back_none' || v === 'profileEffect_none')
            ? 'None' : v;

    for (const [slot, piece] of Object.entries(ent.armour)) {
        const label = piece.itemName + (piece.enchantmentTier ? ' ' + piece.enchantmentTier : '');
        const k = slot.toLowerCase();
        if (k.includes('helmet')) info.helmet = label;
        else if (k.includes('chest')) info.chestplate = label;
        else if (k.includes('gaunt')) info.gauntlets = label;
        else if (k.includes('legg')) info.leggings = label;
        else if (k.includes('boot')) info.boots = label;
    }

    const extras = [];
    for (const [key, val] of Object.entries(ent.cosmetics)) {
        const k = key.toLowerCase();
        if (typeof val === 'string' && val.startsWith('{') && val.includes('backgroundColor')) {
            try {
                const json = JSON.parse(val);
                info.nameBgColor = clean(json.backgroundColor);
                if (Array.isArray(json.subtitle)) {
                    info.subtitle = json.subtitle.map((s) => s.str).join('').trim() || 'None';
                }
            } catch { /* not the name-plate payload */ }
        } else if (k.includes('cape')) info.cape = clean(val);
        else if (k.includes('namecolo')) info.nameColor = clean(val);
        else if (k.includes('profileeffect')) info.profileEffect = clean(val);
        else if (k.includes('emote')) info.emotes = clean(String(val).replace(/^emote>/, '').split(',').join(', '));
        else extras.push(`${key}: ${val}`);
    }
    if (extras.length) info.skin = extras.join(', ');
    return info;
}

function meshDescriptor(type) {
    // format: Mesh|<kind>|<json options>
    const a = type.indexOf('|');
    const b = type.indexOf('|', a + 1);
    if (a < 0 || b < 0) return { kind: 'Mesh', opts: null };
    let opts = null;
    try { opts = JSON.parse(type.slice(b + 1)); } catch { /* non-JSON options */ }
    return { kind: type.slice(a + 1, b), opts };
}

function extractEntities(r) {
    const entities = foldEntityDeltas(r);
    const players = new Map();
    const mobs = [];
    const meshes = [];
    const spawners = new Map();
    const chests = new Map();

    for (const ent of entities.values()) {
        const type = ent.vals[FIELD.TYPE] ?? ent.first[FIELD.TYPE];
        if (typeof type !== 'string') continue;

        if (type === 'Player') {
            const name = ent.vals[FIELD.NAME];
            if (typeof name !== 'string' || players.has(name) || !isVec3(ent.vals[FIELD.POS])) continue;
            const rot = isVec3(ent.vals[FIELD.ROT]) ? ent.vals[FIELD.ROT] : [0, 0, 0];
            const pitch = ent.vals[FIELD.PITCH];
            const speed = ent.vals[FIELD.SPEED];
            players.set(name, {
                name,
                position: ent.vals[FIELD.POS].slice(0, 3).map((x) => round(x, 4)),
                yaw: deg(rot[1]),
                pitch: typeof pitch === 'number' ? round((pitch * 180) / Math.PI, 3) : null,
                speed: typeof speed === 'number' ? round(speed, 6) : null,
                held: ent.vals[FIELD.HELD] ?? null,
                pose: ent.vals[FIELD.POSE] ?? null,
                details: cosmeticSummary(ent),
            });
            continue;
        }

        if (type.startsWith('Mesh|')) {
            const pos = ent.first[FIELD.POS];
            if (!isVec3(pos)) continue;
            const { kind, opts } = meshDescriptor(type);
            const mesh = { kind, opts, descriptor: type, position: pos.slice(0, 3).map((x) => round(x, 4)) };
            meshes.push(mesh);

            const blockName = opts?.blockName;
            if (kind === 'BloxdBlock' && typeof blockName === 'string' && blockName.endsWith('Spawn Orb')) {
                const p = floorPos(mesh.position);
                const key = p.join(',');
                if (!spawners.has(key)) {
                    spawners.set(key, { type: blockName.replace(/ Spawn Orb$/, ''), position: p, meshPosition: mesh.position });
                }
            }
            const looksLikeChest = kind === 'Box' && opts &&
                opts.width === 0.99 && opts.height === 0.99 && opts.depth === 0.99 &&
                JSON.stringify(opts.diffuseColor) === '[224,225,255]';
            if (looksLikeChest) {
                const p = floorPos(mesh.position);
                const key = p.join(',');
                if (!chests.has(key)) chests.set(key, { position: p, meshPosition: mesh.position });
            }
            continue;
        }

        if (MOB_TYPES.has(type) && isVec3(ent.vals[FIELD.POS])) {
            const rot = isVec3(ent.vals[FIELD.ROT]) ? ent.vals[FIELD.ROT] : [0, 0, 0];
            const scale = ent.vals[FIELD.SCALE];
            const speed = ent.vals[FIELD.SPEED];
            if (typeof scale === 'number' && scale > 0 && scale < 20) {
                mobs.push({
                    type,
                    variation: typeof ent.vals[FIELD.VARIATION] === 'string' ? ent.vals[FIELD.VARIATION] : null,
                    position: ent.vals[FIELD.POS].slice(0, 3).map((x) => round(x, 4)),
                    yaw: deg(rot[1]),
                    speed: typeof speed === 'number' ? round(speed, 6) : null,
                    scale: round(scale, 4),
                });
            }
        }
    }

    return {
        players: [...players.values()],
        meshes,
        spawners: [...spawners.values()],
        chests: [...chests.values()],
        mobs,
    };
}

/* ============ schematic part export ============ */

function zigzag32(n) {
    let zz = ((n << 1) ^ (n >> 31)) >>> 0;
    const out = [];
    while (zz >= 0x80) {
        out.push((zz & 0x7f) | 0x80);
        zz >>>= 7;
    }
    out.push(zz & 0x7f);
    return new Uint8Array(out);
}

function concat(parts) {
    const total = parts.reduce((n, b) => n + b.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const b of parts) {
        out.set(b, off);
        off += b.length;
    }
    return out;
}

// number of chunks the bounding box of a group occupies, air included
function boxVolume(group) {
    let vol = 1;
    for (const axis of ['x', 'y', 'z']) {
        const vals = group.map((c) => c[axis]);
        vol *= Math.max(...vals) - Math.min(...vals) + 1;
    }
    return vol;
}

// Cut a chunk set into groups of at most `limit` box chunks, slicing
// along X first, then Z, then Y.
function splitIntoGroups(group, limit, axes = ['x', 'z', 'y']) {
    if (boxVolume(group) <= limit) return [group];
    const [axis, ...rest] = axes;
    const slices = new Map();
    for (const c of group) {
        if (!slices.has(c[axis])) slices.set(c[axis], []);
        slices.get(c[axis]).push(c);
    }
    const groups = [];
    let current = [];
    for (const key of [...slices.keys()].sort((a, b) => a - b)) {
        const slice = slices.get(key);
        if (current.length && boxVolume([...current, ...slice]) > limit) {
            groups.push(current);
            current = [];
        }
        if (boxVolume(slice) > limit) groups.push(...splitIntoGroups(slice, limit, rest));
        else current.push(...slice);
    }
    if (current.length) groups.push(current);
    return groups;
}

function buildPart(group, partIndex, totalParts, origin) {
    const min = ['x', 'y', 'z'].map((k) => Math.min(...group.map((c) => c[k])));
    const max = ['x', 'y', 'z'].map((k) => Math.max(...group.map((c) => c[k])));
    const offset = [0, 1, 2].map((i) => (min[i] - origin[i]) * 32);

    // bloxd.io rejects schematics whose chunk grid has holes (400), so pad
    // every missing chunk with air
    const byPos = new Map(group.map((c) => [`${c.x},${c.y},${c.z}`, c.blocks]));
    const air = packChunk(new Uint32Array(32768));
    const filled = [];
    for (let x = min[0]; x <= max[0]; x++)
        for (let y = min[1]; y <= max[1]; y++)
            for (let z = min[2]; z <= max[2]; z++)
                filled.push({
                    x: x - min[0], y: y - min[1], z: z - min[2],
                    blocks: byPos.get(`${x},${y},${z}`) ?? air,
                });

    const size = [0, 1, 2].map((i) => (max[i] - min[i] + 1) * 32);
    const base = fileName.replace(/\.bloxdreplay$/i, '');
    const name = totalParts > 1
        ? `part${partIndex + 1}_offset[X${offset[0]}_Y${offset[1]}_Z${offset[2]}]`
        : base;

    const out = [new Uint8Array([5, 0, 0, 0])];
    const nameBytes = new TextEncoder().encode(name);
    out.push(zigzag32(nameBytes.length), nameBytes);
    out.push(zigzag32(0), zigzag32(0), zigzag32(0));                       // schematic position
    out.push(zigzag32(size[0]), zigzag32(size[1]), zigzag32(size[2]));     // size
    out.push(zigzag32(filled.length));                                     // chunk array
    for (const c of filled) {
        out.push(zigzag32(c.x), zigzag32(c.y), zigzag32(c.z));
        out.push(zigzag32(c.blocks.length), c.blocks);
    }
    out.push(zigzag32(0));                                                 // chunk array end

    // per-block text data (code boards etc.), repositioned to part-local coords
    const blockData = [];
    for (const c of group) {
        for (const [key, str] of c.data) {
            const [x, y, z] = key.split(',').map(Number);
            blockData.push([(c.x - min[0]) * 32 + x, (c.y - min[1]) * 32 + y, (c.z - min[2]) * 32 + z, str]);
        }
    }
    if (blockData.length) {
        out.push(zigzag32(blockData.length));
        for (const [x, y, z, str] of blockData) {
            const bytes = new TextEncoder().encode(repairBoardText(str));
            out.push(zigzag32(x), zigzag32(y), zigzag32(z), zigzag32(bytes.length), bytes);
        }
    }
    // tail: block-data end, global offset, two empty lists
    for (let i = 0; i < 6; i++) out.push(zigzag32(0));

    return { bytes: concat(out), name };
}

async function exportSchematics() {
    if (!terrain.length) {
        alert('No terrain chunks to export.');
        return;
    }
    const btn = $('btnSchem');
    btn.disabled = true;
    btn.textContent = 'Building ZIP…';
    try {
        const origin = ['x', 'y', 'z'].map(k=>terrain.reduce((min,c)=>Math.min(min,c[k]),Infinity));
        const raw = parseInt($('maxChunks').value, 10);
        const limit = Number.isFinite(raw) ? Math.max(1,Math.min(200,raw)) : 200;
        $('maxChunks').value=limit;

        const groups = splitIntoGroups(terrain, limit);
        const entries = groups.map((group, i) => {
            const part = buildPart(group, i, groups.length, origin);
            return { name: `${part.name}.bloxdschem`, data: part.bytes };
        });

        const zipBytes = makeZip(entries);
        const blob = new Blob([zipBytes], { type: 'application/zip' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName.replace(/\.bloxdreplay$/i, '') + '_schematics.zip';
        document.body.append(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(a.href),10000);
    } catch(err){
        $('loadState').dataset.state='error';$('loadState').textContent='Export failed: '+err.message;
    } finally {
        btn.disabled = false;
        btn.textContent = 'Export schematics ↗';
    }
}

function exportJson() {
    const status = $('jsonStatus');
    status.textContent = 'Building JSON…';
    setTimeout(() => {
        try {
            const json = JSON.stringify(replay, (key, v) =>
                v instanceof Uint8Array ? { bytes: v.length } : v);
            const blob = new Blob([json], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = fileName.replace(/\.bloxdreplay$/i, '') + '.json';
            document.body.append(a);a.click();a.remove();
            setTimeout(()=>URL.revokeObjectURL(a.href),10000);
            status.textContent = 'Done';
        } catch (e) {
            status.textContent = 'Failed: ' + e.message;
        }
    }, 20);
}

/* ============ rendering ============ */

function fillTable(tableId, rows) {
    const tbody = $(tableId).querySelector('tbody');
    tbody.innerHTML = rows;
}

function renderAll() {
    updateWorkspace();
    videoExporter.setTerrain(terrain);
    $('btnSchem').disabled = !terrain.length;
    $('btnJson').disabled = false;

    const meta = replay.meta;
    $('terrainInfo').innerHTML =
        `<p class="stat">Found <b>${terrain.length}</b> non-empty 32×32×32 chunks ` +
        `(${replay.initialChunks.length} initial, ${editsApplied} block edits applied` +
        `${editsSkipped ? `, ${editsSkipped} skipped with no recorded chunk` : ''}).</p>` +
        `<p class="muted" style="margin-top:.4rem">${esc(meta.gameNameWithVariation)} — recorded ` +
        `${esc(meta.recordedAt)} — ${replay.ticks.length} ticks</p>`;

    const tally = Object.entries(tallyBlocks(terrain)).sort((a, b) => b[1] - a[1]);
    $('blockTypesCount').textContent = tally.length;
    fillTable('blocksTable', tally.length
        ? tally.map(([id, count]) =>
            `<tr><td><b>${esc(id)}</b></td><td>${esc(BLOCK_IDS[id] || 'Unknown block')}</td><td>${count}</td></tr>`).join('')
        : '<tr><td colspan="3" class="empty-note">No terrain loaded yet.</td></tr>');

    $('playerCount').textContent = parsed.players.length;
    const playersBody = $('playersTable').querySelector('tbody');
    playersBody.innerHTML = '';
    parsed.players.forEach((p, idx) => {
        const main = document.createElement('tr');
        main.className = 'clickable';
        main.tabIndex = 0; main.setAttribute('aria-expanded', 'false');
        main.setAttribute('aria-controls', `pdetails-${idx}`);
        main.onclick = () => { const open=$(`pdetails-${idx}`)?.classList.toggle('open'); main.setAttribute('aria-expanded',String(!!open)); };
        main.onkeydown = e => {if(e.key==='Enter'||e.key===' '){e.preventDefault();main.click();}};
        main.innerHTML =
            `<td><b>${esc(p.name)}</b></td>` +
            `<td>[${p.position.join(', ')}]</td>` +
            `<td>${p.yaw}° / ${p.pitch ?? 0}°</td>` +
            `<td>${p.speed ?? '-'}</td>` +
            `<td>${esc(p.held ?? '-')}</td>` +
            `<td>${esc(p.pose ?? '-')}</td>`;

        const d = p.details;
        const detailRows = [
            ['Helmet', d.helmet], ['Chestplate', d.chestplate], ['Gauntlets', d.gauntlets],
            ['Leggings', d.leggings], ['Boots', d.boots], ['Name plate background', d.nameBgColor],
            ['Name plate subtitle', d.subtitle], ['Skin & cosmetics', d.skin], ['Cape', d.cape],
            ['Name colour', d.nameColor], ['Profile effect', d.profileEffect], ['Emotes', d.emotes],
        ];
        const sub = document.createElement('tr');
        sub.id = `pdetails-${idx}`;
        sub.className = 'sub-row';
        sub.innerHTML = `<td colspan="6"><div class="sub-wrap"><table class="sub-table">` +
            detailRows.map(([label, value]) =>
                `<tr><td class="sub-label">${label}</td><td>${esc(value)}</td></tr>`).join('') +
            `</table></div></td>`;

        playersBody.appendChild(main);
        playersBody.appendChild(sub);
    });

    $('meshCount').textContent = parsed.meshes.length;
    fillTable('meshTable', parsed.meshes.length
        ? parsed.meshes.map((m) =>
            `<tr><td><b>${esc(m.kind)}</b></td><td>[${m.position.join(', ')}]</td><td>${esc(m.descriptor)}</td></tr>`).join('')
        : '<tr><td colspan="3" class="empty-note">None recorded.</td></tr>');

    $('spawnerCount').textContent = parsed.spawners.length;
    fillTable('spawnersTable', parsed.spawners.length
        ? parsed.spawners.map((s) =>
            `<tr><td><b>${esc(s.type)}</b></td><td>[${s.position.join(', ')}]</td><td>[${s.meshPosition.join(', ')}]</td></tr>`).join('')
        : '<tr><td colspan="3" class="empty-note">None recorded.</td></tr>');

    $('chestCount').textContent = parsed.chests.length;
    fillTable('chestsTable', parsed.chests.length
        ? parsed.chests.map((c) =>
            `<tr><td>[${c.position.join(', ')}]</td><td>[${c.meshPosition.join(', ')}]</td></tr>`).join('')
        : '<tr><td colspan="2" class="empty-note">None recorded.</td></tr>');

    $('mobCount').textContent = parsed.mobs.length;
    fillTable('mobsTable', parsed.mobs.length
        ? parsed.mobs.map((m) =>
            `<tr><td><b>${esc(m.type)}</b></td><td>${esc(m.variation ?? '-')}</td>` +
            `<td>[${m.position.join(', ')}]</td><td>${m.yaw}°</td>` +
            `<td>${m.speed ?? '-'}</td><td>${m.scale ?? '-'}</td></tr>`).join('')
        : '<tr><td colspan="6" class="empty-note">None recorded.</td></tr>');
}

/* ============ file loading ============ */

async function loadFile(file) {
    if(!file) return;
    const version = ++loadVersion;
    const state=$('loadState'); state.dataset.state='loading'; state.textContent='Decoding recording…';
    $('btnSchem').disabled=true; $('btnJson').disabled=true;
    $('dropTitle').textContent=`Opening ${file.name}`;
    $('dropSub').textContent=`${(file.size/1024/1024).toFixed(2)} MB · processed on your device`;
    try {
        if(!/\.bloxdreplay$/i.test(file.name)) throw new Error('Choose a .bloxdreplay recording.');
        const buf=await file.arrayBuffer();
        const next=await window.ReplayDecoder.decodeReplay(new Uint8Array(buf));
        if(version!==loadVersion)return;
        replay=next; fileName=file.name;
        terrain=buildTerrain(replay); parsed=extractEntities(replay);
        renderAll(); filterRecords();
        $('dropTitle').textContent=fileName;
        $('dropSub').textContent=`${(file.size/1024/1024).toFixed(2)} MB · click to replace recording`;
        $('drop').classList.add('loaded');
        $('replayFile').textContent=fileName;
        state.dataset.state='ready';state.textContent='Recording decoded';
    } catch(err) {
        if(version!==loadVersion)return;
        replay=null;parsed=null;terrain=[];updateWorkspace();videoExporter.setTerrain([]);
        $('btnSchem').disabled=true;$('btnJson').disabled=true;
        $('dropTitle').textContent='Could not open recording';
        $('dropSub').textContent=err.message;
        $('replayFile').textContent='No recording loaded';
        $('terrainInfo').textContent='Choose a supported version 9 replay to try again.';
        document.querySelectorAll('.panel table>tbody').forEach(body=>body.replaceChildren());
        for(const id of ['playerCount','meshCount','spawnerCount','chestCount','mobCount','blockTypesCount'])$(id).textContent='0';
        state.dataset.state='error';state.textContent='Unable to decode this file';
        filterRecords();
    }
}

function drawMap(){
    const canvas=$('chunkMap'),rect=canvas.getBoundingClientRect(),dpr=window.devicePixelRatio||1;
    if(!rect.width)return;
    canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);
    const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);ctx.clearRect(0,0,rect.width,rect.height);
    const data=footprint(terrain);$('mapEmpty').hidden=!!data;
    if(!data){$('mapBounds').textContent='Waiting for a recording';return;}
    const w=data.maxX-data.minX+1,h=data.maxZ-data.minZ+1;
    const scale=Math.min((rect.width-56)/w,(rect.height-56)/h);
    const ox=(rect.width-w*scale)/2,oz=(rect.height-h*scale)/2;
    for(const c of data.columns){
        const px=ox+(c.x-data.minX)*scale,pz=oz+(c.z-data.minZ)*scale;
        ctx.fillStyle='#8be8da55';ctx.fillRect(px,pz,Math.max(.8,scale-1),Math.max(.8,scale-1));
        if(scale>4){ctx.strokeStyle='#8be8da99';ctx.lineWidth=.7;ctx.strokeRect(px+.4,pz+.4,scale-1.8,scale-1.8);}
    }
    $('mapBounds').textContent=`${w} × ${h} chunk footprint`;
}
function updateWorkspace(){
    $('metricChunks').textContent=replay?terrain.length.toLocaleString():'—';
    $('metricPlayers').textContent=parsed?parsed.players.length.toLocaleString():'—';
    $('metricEntities').textContent=parsed?(parsed.meshes.length+parsed.mobs.length).toLocaleString():'—';
    $('metricTicks').textContent=replay?replay.ticks.length.toLocaleString():'—';
    drawMap();
}
function filterRecords(){
    const panel=document.querySelector('.panel.active'),table=panel?.querySelector('table');
    $('recordSearch').hidden=!table;
    if(!table)return;
    const query=$('searchRecords').value.trim().toLowerCase();let visible=0,total=0;
    for(const row of table.tBodies[0].children){
        if(row.classList.contains('sub-row'))continue;
        if(row.querySelector('.empty-note'))continue;
        total++;
        const detail=row.nextElementSibling?.classList.contains('sub-row')?row.nextElementSibling:null;
        const match=(row.textContent+(detail?.textContent||'')).toLowerCase().includes(query);
        row.hidden=!match;if(detail)detail.hidden=!match;if(match)visible++;
    }
    $('searchCount').textContent=`${visible} / ${total} records`;
}
/* ============ wiring ============ */

$('file').addEventListener('change', (e) => {
    if (e.target.files[0]) loadFile(e.target.files[0]);
    e.target.value='';
});
const drop = $('drop');
drop.addEventListener('dragover', e => {e.preventDefault();drop.classList.add('over');});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => {e.preventDefault();drop.classList.remove('over');loadFile(e.dataTransfer.files[0]);});
$('openReplay').onclick=()=>$('file').click();
$('searchRecords').addEventListener('input',filterRecords);
new ResizeObserver(drawMap).observe($('chunkMap'));
document.querySelectorAll('.panel').forEach(p=>{p.setAttribute('role','tabpanel');p.setAttribute('aria-labelledby','tab-'+p.id.replace('panel-',''));});

const videoExporter=setupVideo({unpackChunk});
$('btnSchem').addEventListener('click', exportSchematics);
$('btnJson').addEventListener('click', exportJson);

document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((b) => {b.classList.remove('active');b.setAttribute('aria-selected','false');b.tabIndex=-1;});
        document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');btn.setAttribute('aria-selected','true');btn.tabIndex=0;
        $(`panel-${btn.dataset.tab}`).classList.add('active');
        const titles={terrain:'Terrain overview',video:'Replay video',players:'Player records',mesh:'Mesh records',spawners:'Recorded spawners',chests:'Loot chest records',mobs:'Mob records',blocks:'Block inventory',json:'Decoded replay'};
        $('viewTitle').textContent=titles[btn.dataset.tab];filterRecords();drawMap();
    });
});

const tabButtons=[...document.querySelectorAll('.tab')];
tabButtons.forEach((btn,i)=>{
    btn.tabIndex=i===0?0:-1;
    btn.addEventListener('keydown',e=>{let next;if(['ArrowDown','ArrowRight'].includes(e.key))next=(i+1)%tabButtons.length;else if(['ArrowUp','ArrowLeft'].includes(e.key))next=(i+tabButtons.length-1)%tabButtons.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=tabButtons.length-1;else return;e.preventDefault();tabButtons[next].click();tabButtons[next].focus();});
});
document.querySelectorAll('.panel table>tbody').forEach(body=>{if(!body.children.length){const row=body.insertRow(),cell=row.insertCell();cell.colSpan=20;cell.className='empty-note';cell.textContent='Open a recording to view these records.';}});
drawMap();

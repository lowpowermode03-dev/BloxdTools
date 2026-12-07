// Generates golden fixtures using the ORIGINAL M2B implementation (tests/reference/ref.js).
// Run: node tests/gen-fixtures.mjs
import { createRequire } from 'module';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const ref = require('./reference/ref.js');
const RB = ref.Buffer; // bundle's Buffer polyfill
const toB = (x) => (Buffer.isBuffer(x) ? RB.from(x) : x);
const toNode = (x) => (x && x.constructor === RB ? Buffer.from(x) : x);
const pnbt = require('./reference/node_modules/prismarine-nbt');

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIX = join(__dirname, 'fixtures');
mkdirSync(FIX, { recursive: true });

// ---------- helpers ----------
const nbtTag = (value) => ({ type: 'compound', name: '', value });

function writeSchem({ w, h, l, palette, blockAt }) {
  // palette: { name: paletteIndex }, blockAt: (x,y,z) => palette name | undefined (default air)
  const blocks = new Array(w * h * l);
  const idx = (x, y, z) => x + z * w + y * w * l;
  for (let y = 0; y < h; y++)
    for (let z = 0; z < l; z++)
      for (let x = 0; x < w; x++) {
        const name = blockAt(x, y, z) || 'minecraft:air';
        blocks[idx(x, y, z)] = name;
      }
  // varint BlockData
  const flip = {};
  for (const k of Object.keys(palette)) flip[k] = palette[k];
  const data = [];
  const putVarint = (v) => {
    for (;;) {
      const b = v & 127;
      v >>>= 7;
      if (v) data.push(b | 128);
      else { data.push(b); break; }
    }
  };
  for (const name of blocks) {
    const pi = flip[name];
    if (pi === undefined) throw new Error('unpaletted ' + name);
    putVarint(pi);
  }
  const pal = {};
  for (const k of Object.keys(palette)) pal[k] = pnbt.int(palette[k]);
  const root = nbtTag({
    Version: pnbt.int(2),
    DataVersion: pnbt.int(3463),
    Width: pnbt.short(w),
    Height: pnbt.short(h),
    Length: pnbt.short(l),
    PaletteMax: pnbt.int(Object.keys(palette).length),
    Palette: pnbt.comp(pal),
    BlockData: pnbt.byteArray(data),
    BlockEntities: pnbt.list(pnbt.comp([])),
  });
  return pnbt.writeUncompressed(root, 'big');
}

// ---------- Test S1: small multi-shape schematic (40x20x30, exercises edge chunks) ----------
const S1 = {
  w: 40, h: 20, l: 30,
  palette: {
    'minecraft:air': 0, 'minecraft:stone': 1, 'minecraft:oak_planks': 2,
    'minecraft:glass': 3, 'minecraft:water': 4, 'minecraft:sand': 5,
    'minecraft:red_wool': 6, 'minecraft:birch_log[axis=x]': 7,
    'minecraft:oak_slab[type=top]': 8, 'minecraft:oak_leaves': 9,
  },
  blockAt(x, y, z) {
    if (x === 0 && y === 0 && z === 0) return 'minecraft:stone';
    if (x === 39 && y === 19 && z === 29) return 'minecraft:red_wool';
    if (y === 0) return 'minecraft:sand';
    if (y === 1 && (x + z) % 3 === 0) return 'minecraft:glass';
    if (x === 5 && z === 5) return 'minecraft:birch_log[axis=x]';
    if (y === 2 && x < 10 && z < 10) return 'minecraft:oak_slab[type=top]';
    if (y === 3 && x < 10 && z < 10) return 'minecraft:oak_leaves';
    if (y === 4 && x < 20) return 'minecraft:water';
    if (x === 39 && z === 0) return 'minecraft:oak_planks';
    return undefined;
  },
};
const s1Buf = writeSchem(S1);
writeFileSync(join(FIX, 's1.schem'), s1Buf);
console.log('s1.schem', s1Buf.length);

// pipeline: original MC -> bloxd
const j1 = ref.mcJSONToBloxd(await ref.parseSchem(toB(s1Buf)), 'S1');
const { schems: out1, sliceSize } = ref.writeBloxdschem(j1);
console.log('S1 -> bloxd parts:', out1.length, 'sliceSize', sliceSize);
writeFileSync(join(FIX, 's1.bloxdschem'), toNode(out1[0]));
// structural copy of parsed bloxd json for round-trip checks
const parsed1 = ref.parseBloxdschem(toB(out1[0]));
writeFileSync(join(FIX, 's1.parsed.json'), JSON.stringify({
  name: parsed1.name, pos: parsed1.pos, size: parsed1.size,
  chunks: parsed1.chunks.map(c => ({ pos: c.pos, blocks: c.blocks })),
}));

// reference bloxd -> mc (original, possibly padded size) — kept for informational diff
try {
  const back1 = ref.bloxdJSONtoMc(JSON.parse(JSON.stringify(parsed1)));
  const backBuf = ref.writeMinecraft(back1);
  writeFileSync(join(FIX, 's1.back.reference.schem'), toNode(backBuf));
} catch (e) { console.log('ref b2m failed:', e.message); }

// ---------- Test S2: single chunk exact (32x32x32) ----------
const S2 = {
  w: 32, h: 32, l: 32,
  palette: { 'minecraft:air': 0, 'minecraft:stone': 1, 'minecraft:diamond_ore': 2, 'minecraft:oak_planks': 3 },
  blockAt(x, y, z) {
    if ((x + y + z) % 7 === 0) return 'minecraft:stone';
    if (y === 0) return 'minecraft:diamond_ore';
    if (x === y && z === y) return 'minecraft:oak_planks';
    return undefined;
  },
};
const s2Buf = writeSchem(S2);
writeFileSync(join(FIX, 's2.schem'), s2Buf);
const j2 = ref.mcJSONToBloxd(await ref.parseSchem(toB(s2Buf)), 'S2');
const out2 = ref.writeBloxdschem(j2);
writeFileSync(join(FIX, 's2.bloxdschem'), toNode(out2.schems[0]));
console.log('s2 ok, parts', out2.schems.length);

// ---------- Test S3: minimal 1x1x1 ----------
const S3 = {
  w: 1, h: 1, l: 1,
  palette: { 'minecraft:air': 0, 'minecraft:gold_block': 1 },
  blockAt: () => 'minecraft:gold_block',
};
const s3Buf = writeSchem(S3);
writeFileSync(join(FIX, 's3.schem'), s3Buf);
const j3 = ref.mcJSONToBloxd(await ref.parseSchem(toB(s3Buf)), 'S3');
const out3 = ref.writeBloxdschem(j3);
writeFileSync(join(FIX, 's3.bloxdschem'), toNode(out3.schems[0]));
console.log('s3 ok');

// ---------- Test BIG: splitting into multiple .bloxdschem (synthetic bloxd json, 210 chunks) ----------
{
  const chunks = [];
  // grid: 21 x-slices * 10 y-slices * 1 z-slice = 210 chunks (sizeX=672, sizeY=320, sizeZ=32)
  for (let cx = 0; cx < 21; cx++)
    for (let cy = 0; cy < 10; cy++) {
      const blocks = new Array(32768).fill(0);
      // sprinkle a pattern so RLE isn't trivial but still small
      for (let i = 0; i < 32768; i += 997) blocks[i] = (cx * 10 + cy) % 5 + 1;
      blocks[0] = 1;
      chunks.push({ pos: [cx, cy, 0], blocks });
    }
  const bigJson = { name: 'BIG', pos: [0, 0, 0], size: [672, 320, 32], chunks };
  const res = ref.writeBloxdschem(JSON.parse(JSON.stringify(bigJson)));
  console.log('BIG split into', res.schems.length, 'parts, sliceSize', res.sliceSize);
  res.schems.forEach((b, i) => writeFileSync(join(FIX, `big.part${i}.bloxdschem`), toNode(b)));
  // also the single unsplit original json for reference (write without split? write() always splits; keep parts)
}

// ---------- Litematic fixture ----------
{
  // Minimal big-endian NBT writer (prismarine-nbt has a nested-list write bug).
  class NW {
    constructor() { this.parts = []; }
    u8(v) { this.parts.push(Buffer.from([v & 255])); return this; }
    u16(v) { const b = Buffer.alloc(2); b.writeUInt16BE(v); this.parts.push(b); return this; }
    i32(v) { const b = Buffer.alloc(4); b.writeInt32BE(v); this.parts.push(b); return this; }
    i64(v) { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt.asIntN(64, BigInt(v))); this.parts.push(b); return this; }
    str(s) { const e = Buffer.from(s, 'utf8'); this.u16(e.length); this.parts.push(e); return this; }
    done() { return Buffer.concat(this.parts); }
  }
  const nInt = (w, name, v) => { w.u8(3).str(name).i32(v); };
  const nLong = (w, name, v) => { w.u8(4).str(name).i64(v); };
  const nStr = (w, name, v) => { w.u8(8).str(name).str(v); };
  const nComp = (w, name, fn) => { w.u8(10).str(name); fn(w); w.u8(0); };
  const nListComp = (w, name, elems) => {
    w.u8(9).str(name).u8(10).i32(elems.length);
    for (const fn of elems) { fn(w); w.u8(0); }
  };
  const nListEmpty = (w, name) => { w.u8(9).str(name).u8(0).i32(0); };
  const nLongArr = (w, name, values) => { w.u8(12).str(name).i32(values.length); for (const v of values) w.i64(v); };

  const w = 8, h = 4, l = 6;
  const paletteNames = ['minecraft:air', 'minecraft:stone', 'minecraft:emerald_block'];
  const bits = Math.max(2, Math.ceil(Math.log2(paletteNames.length)));
  const total = w * h * l;
  const arr = new Array(Math.ceil(total * bits / 64)).fill(0n);
  const setPal = (x, y, z, pi) => {
    const start = (x + z * w + y * w * l) * bits;
    const li = start >> 6, off = start & 63;
    const mask = (1n << BigInt(bits)) - 1n;
    arr[li] |= (BigInt(pi) & mask) << BigInt(off);
    if (BigInt(off) + BigInt(bits) > 64n) arr[li + 1] |= (BigInt(pi) & mask) >> BigInt(64 - off);
  };
  for (let y = 0; y < h; y++) for (let z = 0; z < l; z++) for (let x = 0; x < w; x++) {
    let pi = 0;
    if (x === 1 && y === 1 && z === 1) pi = 1;
    if (x === w - 1 && y === h - 1 && z === l - 1) pi = 2;
    setPal(x, y, z, pi);
  }

  const root = new NW();
  root.u8(10).str('');
  nInt(root, 'Version', 1);
  nInt(root, 'MinecraftDataVersion', 3463);
  nComp(root, 'Metadata', (m) => {
    nStr(m, 'Name', 'BloxdToolsTest');
    nStr(m, 'Author', 'tests');
    nLong(m, 'TimeCreated', 0);
    nLong(m, 'TimeModified', 0);
    nInt(m, 'RegionCount', 1);
    nInt(m, 'TotalBlocks', total);
    nInt(m, 'TotalVolume', total);
    nComp(m, 'EnclosingSize', (e) => { nInt(e, 'x', w); nInt(e, 'y', h); nInt(e, 'z', l); });
  });
  nComp(root, 'Regions', (r) => {
    nComp(r, 'BloxdToolsTest', (rg) => {
      nComp(rg, 'Position', (pp) => { nInt(pp, 'x', 0); nInt(pp, 'y', 0); nInt(pp, 'z', 0); });
      nComp(rg, 'Size', (ss) => { nInt(ss, 'x', w); nInt(ss, 'y', h); nInt(ss, 'z', l); });
      nListComp(rg, 'BlockStatePalette', paletteNames.map((n) => (pp) => nStr(pp, 'Name', n)));
      nLongArr(rg, 'BlockStates', arr.map((v) => (v >= (1n << 63n) ? v - (1n << 64n) : v)));
      nListEmpty(rg, 'TileEntities');
      nListEmpty(rg, 'PendingBlockTicks');
      nListEmpty(rg, 'BlockEntityTags');
    });
  });
  root.u8(0); // end root
  const raw = root.done();
  const { gzipSync } = require('zlib');
  const gz = gzipSync(raw);
  writeFileSync(join(FIX, 's4.litematic'), gz);
  console.log('s4.litematic', gz.length);

  ref.parseLitematic(toB(gz)).then(j => {
    writeFileSync(join(FIX, 's4.litematic.ref.json'), JSON.stringify(j));
    console.log('litematic ref parse ok: size', j.size, 'blocks', j.blocks?.length, 'palette', JSON.stringify(j.palette));
  }).catch(e => console.log('ref litematic failed:', e.message));
}

// ---------- Classic .schematic fixture ----------
{
  const w = 6, h = 3, l = 5;
  const blocks = new Array(w * h * l).fill(0);
  const data = new Array(w * h * l).fill(0);
  const idx = (x, y, z) => x + z * w + y * w * l;
  blocks[idx(0, 0, 0)] = 1; // stone
  blocks[idx(5, 2, 4)] = 97; // ??? use id 1 stone / 2 grass etc
  blocks[idx(2, 1, 2)] = 20; // glass? classic id 20 = glass? actually 20 is glass in MC 1.2? id 20 = glass (pre-flattening: 20 = glass? id: 1 stone, 2 grass, 3 dirt, 4 cobble, 5 planks, 8 water, 9 still water, 12 sand, 13 gravel, 17 log, 18 leaves, 20 glass, 49 obsidian, 87 netherrack)
  data[idx(2, 1, 2)] = 0;
  const root = nbtTag({
    Width: pnbt.short(w), Height: pnbt.short(h), Length: pnbt.short(l),
    Materials: pnbt.string('Alpha'),
    Blocks: pnbt.byteArray(blocks),
    Data: pnbt.byteArray(data),
    Entities: pnbt.list(pnbt.comp([])),
    TileEntities: pnbt.list(pnbt.comp([])),
  });
  const { gzipSync } = require('zlib');
  const gz = gzipSync(pnbt.writeUncompressed(root, 'big'));
  writeFileSync(join(FIX, 's5.schematic'), gz);
  ref.parseSchematic(toB(gz)).then(j => {
    writeFileSync(join(FIX, 's5.schematic.ref.json'), JSON.stringify(j));
    console.log('classic ref parse ok: size', j.size, 'palette', Object.keys(j.palette || {}).length);
  }).catch(e => console.log('ref classic failed:', e.message));
}

// ---------- Bloxd->MC id mapping samples ----------
{
  const { idToNameJson, nameToIdJson, b2mJson, m2bJson } = require('./reference/block-jsons.js');
  // sample: every 17th bloxd id + every 13th mc name
  const bloxdIds = Object.keys(idToNameJson).map(Number).filter((_, i) => i % 17 === 0);
  const map = bloxdIds.map(id => ({ id, name: idToNameJson[id], mc: ref.bloxdToMcId(id) }));
  writeFileSync(join(FIX, 'bloxd2mc.sample.json'), JSON.stringify(map, null, 1));
  const mcNames = Object.keys(m2bJson).filter((_, i) => i % 13 === 0);
  const map2 = mcNames.map(n => ({ mc: n, bloxd: ref.mcToBloxdId(n), bloxdName: idToNameJson[ref.mcToBloxdId(n)] }));
  writeFileSync(join(FIX, 'mc2bloxd.sample.json'), JSON.stringify(map2, null, 1));
  console.log('mapping samples:', map.length, map2.length);
  void b2mJson; void nameToIdJson;
}

console.log('done');

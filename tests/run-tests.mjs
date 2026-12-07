// Validates the BloxdTools M2B remake against golden fixtures produced by the
// ORIGINAL M2B implementation (tests/reference/ref.js).
// Run: node tests/run-tests.mjs

import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const ref = require('./reference/ref.js');
const RB = ref.Buffer;
const toB = (x) => (Buffer.isBuffer(x) ? RB.from(x) : x);

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

const m2b = await import('../tools/m2b/js/pipeline.js');
const convert = await import('../tools/m2b/js/convert.js');
const minecraft = await import('../tools/m2b/js/minecraft.js');
const { makeZip } = await import('../tools/m2b/js/util.js');

let passed = 0, failed = 0;
function check(label, cond, detail = '') {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label} ${detail}`); }
}
function deepEq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

// ---------------------------------------------------------------- parsing
console.log('\n[1] Minecraft .schem parsing (vs reference)');
{
  const bytes = readFileSync(join(FIX, 's1.schem'));
  const mine = await minecraft.parseSchem(bytes);
  const theirs = await ref.parseSchem(toB(bytes));
  const theirPalette = Array.from({ length: mine.palette.length }, (_, i) => theirs.palette[i]);
  check('size matches', deepEq(mine.size, theirs.size), `${mine.size} vs ${theirs.size}`);
  check('blocks match', deepEq(mine.blocks, theirs.blocks));
  check('palette matches', deepEq(mine.palette, theirPalette));
}

console.log('\n[2] Litematic parsing (vs reference, z-mirror aware)');
{
  const bytes = readFileSync(join(FIX, 's4.litematic'));
  const mine = await minecraft.parseLitematic(bytes);
  const theirs = await ref.parseLitematic(toB(bytes));
  const [W, H, L] = mine.size;
  void W; void H; void L;
  check('size matches', deepEq(mine.size, theirs.size));
  check('palette matches', deepEq(mine.palette, theirs.palette));
  // The reference applies the same z-flip when reading and storing region
  // block states, so its flip cancels out: both parsers should reproduce the
  // canonical packed array verbatim.
  check('blocks match', deepEq(mine.blocks, theirs.blocks));
}

console.log('\n[3] Classic .schematic parsing (vs reference, by block name)');
{
  const bytes = readFileSync(join(FIX, 's5.schematic'));
  const mine = await minecraft.parseSchematic(bytes);
  const theirs = await ref.parseSchematic(toB(bytes));
  check('size matches', deepEq(mine.size, theirs.size));
  let ok = true, bad = -1;
  for (let i = 0; i < mine.blocks.length; i++) {
    const mineName = mine.palette[mine.blocks[i]];
    const theirName = theirs.palette[theirs.blocks[i]];
    if (mineName !== theirName) { ok = false; bad = i; break; }
  }
  check('block names match', ok, `first diff at ${bad}`);
}

// ---------------------------------------------------------------- MC -> Bloxd byte parity
for (const f of ['s1', 's2', 's3']) {
  console.log(`\n[4] MC → Bloxd byte parity: ${f}`);
  const bytes = readFileSync(join(FIX, `${f}.schem`));
  const golden = new Uint8Array(readFileSync(join(FIX, `${f}.bloxdschem`)));
  const proper = f[0].toUpperCase() + f.slice(1); // fixtures were named S1/S2/S3
  const { parts } = await m2b.mcFileToBloxd(bytes, `${proper}.schem`);
  check('single part', parts.length === 1, `got ${parts.length}`);
  const mine = parts[0].bytes;
  check('bytes identical to original M2B', mine.length === golden.length && mine.every((b, i) => b === golden[i]),
    `len ${mine.length} vs ${golden.length}`);
}

console.log('\n[5] Split output (BIG, 210 chunks)');
{
  const golden0 = new Uint8Array(readFileSync(join(FIX, 'big.part0.bloxdschem')));
  const golden1 = new Uint8Array(readFileSync(join(FIX, 'big.part1.bloxdschem')));
  // rebuild the same synthetic bloxd json the fixture used
  const chunks = [];
  for (let cx = 0; cx < 21; cx++)
    for (let cy = 0; cy < 10; cy++) {
      const blocks = new Array(32768).fill(0);
      for (let i = 0; i < 32768; i += 997) blocks[i] = (cx * 10 + cy) % 5 + 1;
      blocks[0] = 1;
      chunks.push({ pos: [cx, cy, 0], blocks });
    }
  const bigJson = { name: 'BIG', pos: [0, 0, 0], size: [672, 320, 32], chunks };
  const { writeBloxdschemParts } = await import('../tools/m2b/js/bloxd.js');
  const { parts } = writeBloxdschemParts(JSON.parse(JSON.stringify(bigJson)));
  check('2 parts', parts.length === 2, `got ${parts.length}`);
  const p0 = parts[0].bytes;
  check('part0 byte-identical', p0.length === golden0.length && p0.every((b, i) => b === golden0[i]));
  // part1: original has a sizeX bug (reports 640 instead of remaining 32);
  // chunks must still match, sizeX must be the fixed value.
  const { parseBloxdschem } = await import('../tools/m2b/js/bloxd.js');
  const mine1 = parseBloxdschem(parts[1].bytes);
  const their1 = parseBloxdschem(golden1);
  check('part1 sizeX fixed (32, original wrote 640)', mine1.size[0] === 32, `got ${mine1.size[0]}`);
  check('part1 chunk count matches', mine1.chunks.length === their1.chunks.length);
  check('part1 chunks identical',
    mine1.chunks.length === their1.chunks.length &&
    mine1.chunks.every((c, i) =>
      deepEq(c.pos, their1.chunks[i].pos) && deepEq(c.blocks, their1.chunks[i].blocks)));
}

// ---------------------------------------------------------------- Bloxd -> MC (round trip)
console.log('\n[6] Bloxd → MC → Bloxd round trip (identity)');
{
  for (const f of ['s1', 's2', 's3']) {
    const golden = new Uint8Array(readFileSync(join(FIX, `${f}.bloxdschem`)));
    const { schem, bloxdJson } = m2b.bloxdFileToMc(golden, `${f}.bloxdschem`);
    // parse my .schem back and convert to bloxd again
    const again = await m2b.mcFileToBloxd(schem, `${f}.schem`);
    const a = JSON.stringify({ size: bloxdJson.size, chunks: bloxdJson.chunks.map((c) => ({ pos: c.pos, blocks: c.blocks })) });
    const b = JSON.stringify({ size: again.bloxdJson.size, chunks: again.bloxdJson.chunks.map((c) => ({ pos: c.pos, blocks: c.blocks })) });
    check(`${f}: bloxd → mc → bloxd is identity`, a === b);
    // and my .schem parses with the reference reader
    const refParsed = await ref.parseSchem(toB(Buffer.from(schem)));
    check(`${f}: output .schem readable by original parser`, refParsed.blocks.length === bloxdJson.size[0] * bloxdJson.size[1] * bloxdJson.size[2]);
  }
}

console.log('\n[6b] Bloxd → MC output layout sanity (s1)');
{
  const golden = new Uint8Array(readFileSync(join(FIX, 's1.bloxdschem')));
  const { schem, mcJson } = m2b.bloxdFileToMc(golden, 's1.bloxdschem');
  check('declared size preserved (40×20×30, no chunk padding)', deepEq(mcJson.size, [40, 20, 30]), JSON.stringify(mcJson.size));
  // corner blocks: original m2b placed red_wool at mc (39,19,29) → bloxd z=0 mirror
  const [W, H, L] = mcJson.size;
  const at = (x, y, z) => mcJson.palette[mcJson.blocks[x + z * W + y * W * L]];
  check('stone at (0,0,0)', at(0, 0, 0) === 'minecraft:stone', at(0, 0, 0));
  check('red wool at (39,19,29)', at(39, 19, 29) === 'minecraft:red_wool', at(39, 19, 29));
  check('sand floor y=0', at(20, 0, 15) === 'minecraft:sand', at(20, 0, 15));
  check('water at y=4', at(10, 4, 15) === 'minecraft:water[level=0]', at(10, 4, 15));
}

// ---------------------------------------------------------------- conversion tables
console.log('\n[7] Block-id mapping parity (samples vs reference)');
{
  const b2mSamples = JSON.parse(readFileSync(join(FIX, 'bloxd2mc.sample.json'), 'utf8'));
  let bad = b2mSamples.filter((s) => convert.bloxdToMcId(s.id) !== s.mc);
  check(`bloxdToMcId: ${b2mSamples.length - bad.length}/${b2mSamples.length} match`,
    bad.length === 0, bad.slice(0, 5).map((s) => `${s.id}(${s.name}): ${convert.bloxdToMcId(s.id)} != ${s.mc}`).join('; '));

  const m2bSamples = JSON.parse(readFileSync(join(FIX, 'mc2bloxd.sample.json'), 'utf8'));
  let bad2 = m2bSamples.filter((s) => convert.mcToBloxdId(s.mc) !== s.bloxd);
  check(`mcToBloxdId: ${m2bSamples.length - bad2.length}/${m2bSamples.length} match`,
    bad2.length === 0, bad2.slice(0, 5).map((s) => `${s.mc}: ${convert.mcToBloxdId(s.mc)} != ${s.bloxd}`).join('; '));
}

// ---------------------------------------------------------------- writer round trip via reference
console.log('\n[8] .schem writer validated by reference parser');
{
  const out = minecraft.writeMinecraft({ size: [3, 2, 1], blocks: [0, 1, 0, 1, 1, 0], palette: ['minecraft:air', 'minecraft:stone'] });
  const parsed = await ref.parseSchem(toB(Buffer.from(out)));
  check('Width/Height/Length', parsed.size[0] === 3 && parsed.size[1] === 2 && parsed.size[2] === 1);
  check('blocks decode', deepEq(parsed.blocks, [0, 1, 0, 1, 1, 0]));
  check('palette names', parsed.palette[0] === 'minecraft:air' && parsed.palette[1] === 'minecraft:stone');
}

console.log('\n[9] ZIP writer produces valid archives');
{
  const blob = makeZip([
    { name: 'a.bloxdschem', data: new Uint8Array([1, 2, 3]) },
    { name: 'b.bloxdschem', data: new Uint8Array([9, 8]) },
  ]);
  const buf = Buffer.from(await blob.arrayBuffer());
  // validate with python's zipfile after test run? — quick local check of signatures
  check('EOCD signature present', buf.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])));
  check('local header signature present', buf.includes(Buffer.from([0x50, 0x4b, 0x03, 0x04])));
  const { writeFileSync } = await import('fs');
  writeFileSync(join(FIX, '..', 'tmp-test.zip'), buf);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

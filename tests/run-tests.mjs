// Validates the Schematic Converter against the golden fixture files in
// tests/fixtures/ (captured output data vectors) plus round-trip invariants.
// No third-party source code is used — only data files.
// Run: node tests/run-tests.mjs

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

const m2b = await import('../tools/m2b/js/pipeline.js');
const convert = await import('../tools/m2b/js/convert.js');
const minecraft = await import('../tools/m2b/js/minecraft.js');
const { makeZip } = await import('../tools/m2b/js/util.js');
const { parseBloxdschem, writeBloxdschemParts } = await import('../tools/m2b/js/bloxd.js');

let passed = 0, failed = 0;
function check(label, cond, detail = '') {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label} ${detail}`); }
}
function deepEq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

// ---------------------------------------------------------------- parsing
console.log('\n[1] Minecraft .schem parse + rewrite round trip (s1)');
{
  const bytes = readFileSync(join(FIX, 's1.schem'));
  const mine = await minecraft.parseSchem(bytes);
  check('size matches', deepEq(mine.size, [40, 20, 30]), JSON.stringify(mine.size));
  const [W, H, L] = mine.size;
  check('block count matches', mine.blocks.length === W * H * L, `${mine.blocks.length}`);
  check('palette has core blocks', ['minecraft:stone', 'minecraft:sand', 'minecraft:water']
    .every((n) => mine.palette.includes(n)), mine.palette.slice(0, 8).join(','));
  // write → parse identity
  const again = await minecraft.parseSchem(minecraft.writeMinecraft(mine));
  check('rewrite is identity', deepEq({ size: again.size, blocks: again.blocks, palette: again.palette },
    { size: mine.size, blocks: mine.blocks, palette: mine.palette }));
}

console.log('\n[1b] .bloxdschem parse matches golden parsed vector (s1)');
{
  const bytes = new Uint8Array(readFileSync(join(FIX, 's1.bloxdschem')));
  const golden = JSON.parse(readFileSync(join(FIX, 's1.parsed.json'), 'utf8'));
  const mine = parseBloxdschem(bytes);
  check('size matches', deepEq(mine.size, golden.size), JSON.stringify(mine.size));
  check('chunk count matches', mine.chunks.length === golden.chunks.length, `${mine.chunks.length} vs ${golden.chunks.length}`);
  check('chunks match', mine.chunks.length === golden.chunks.length && mine.chunks.every((c, i) =>
    deepEq(c.pos, golden.chunks[i].pos) && deepEq(c.blocks, golden.chunks[i].blocks)));
}

console.log('\n[2] Litematic parsing (golden vector)');
{
  const bytes = readFileSync(join(FIX, 's4.litematic'));
  const mine = await minecraft.parseLitematic(bytes);
  const golden = JSON.parse(readFileSync(join(FIX, 's4.litematic.ref.json'), 'utf8'));
  check('size matches', deepEq(mine.size, golden.size));
  check('palette matches', deepEq(mine.palette, golden.palette));
  check('blocks match', deepEq(mine.blocks, golden.blocks));
}

console.log('\n[3] Classic .schematic parsing (golden vector, by block name)');
{
  const bytes = readFileSync(join(FIX, 's5.schematic'));
  const mine = await minecraft.parseSchematic(bytes);
  const golden = JSON.parse(readFileSync(join(FIX, 's5.schematic.ref.json'), 'utf8'));
  check('size matches', deepEq(mine.size, golden.size));
  let ok = true, bad = -1;
  for (let i = 0; i < mine.blocks.length; i++) {
    if (mine.palette[mine.blocks[i]] !== golden.palette[golden.blocks[i]]) { ok = false; bad = i; break; }
  }
  check('block names match', ok, `first diff at ${bad}`);
}

// ---------------------------------------------------------------- MC -> Bloxd byte parity
for (const f of ['s1', 's2', 's3']) {
  console.log(`\n[4] MC → Bloxd byte parity: ${f}`);
  const bytes = readFileSync(join(FIX, `${f}.schem`));
  const golden = new Uint8Array(readFileSync(join(FIX, `${f}.bloxdschem`)));
  const proper = f[0].toUpperCase() + f.slice(1);
  const { parts } = await m2b.mcFileToBloxd(bytes, `${proper}.schem`);
  check('single part', parts.length === 1, `got ${parts.length}`);
  const mine = parts[0].bytes;
  check('bytes identical to golden fixture', mine.length === golden.length && mine.every((b, i) => b === golden[i]),
    `len ${mine.length} vs ${golden.length}`);
}

console.log('\n[5] Split output (BIG, 210 chunks)');
{
  const golden0 = new Uint8Array(readFileSync(join(FIX, 'big.part0.bloxdschem')));
  const golden1 = new Uint8Array(readFileSync(join(FIX, 'big.part1.bloxdschem')));
  const chunks = [];
  for (let cx = 0; cx < 21; cx++)
    for (let cy = 0; cy < 10; cy++) {
      const blocks = new Array(32768).fill(0);
      for (let i = 0; i < 32768; i += 997) blocks[i] = (cx * 10 + cy) % 5 + 1;
      blocks[0] = 1;
      chunks.push({ pos: [cx, cy, 0], blocks });
    }
  const bigJson = { name: 'BIG', pos: [0, 0, 0], size: [672, 320, 32], chunks };
  const { parts } = writeBloxdschemParts(JSON.parse(JSON.stringify(bigJson)));
  check('2 parts', parts.length === 2, `got ${parts.length}`);
  const p0 = parts[0].bytes;
  check('part0 byte-identical', p0.length === golden0.length && p0.every((b, i) => b === golden0[i]));
  // golden part1 records the historical width value640; our writer reports the
  // true remaining width (32). Chunks must still match the golden part exactly.
  const mine1 = parseBloxdschem(parts[1].bytes);
  const goldenParsed = parseBloxdschem(golden1);
  check('part1 sizeX is true remaining width (32)', mine1.size[0] === 32, `got ${mine1.size[0]}`);
  check('part1 chunk count matches', mine1.chunks.length === goldenParsed.chunks.length);
  check('part1 chunks identical',
    mine1.chunks.length === goldenParsed.chunks.length &&
    mine1.chunks.every((c, i) =>
      deepEq(c.pos, goldenParsed.chunks[i].pos) && deepEq(c.blocks, goldenParsed.chunks[i].blocks)));
}

// ---------------------------------------------------------------- Bloxd -> MC (round trip)
console.log('\n[6] Bloxd → MC → Bloxd round trip (identity)');
{
  for (const f of ['s1', 's2', 's3']) {
    const golden = new Uint8Array(readFileSync(join(FIX, `${f}.bloxdschem`)));
    const { schem, bloxdJson } = m2b.bloxdFileToMc(golden, `${f}.bloxdschem`);
    const again = await m2b.mcFileToBloxd(schem, `${f}.schem`);
    const a = JSON.stringify({ size: bloxdJson.size, chunks: bloxdJson.chunks.map((c) => ({ pos: c.pos, blocks: c.blocks })) });
    const b = JSON.stringify({ size: again.bloxdJson.size, chunks: again.bloxdJson.chunks.map((c) => ({ pos: c.pos, blocks: c.blocks })) });
    check(`${f}: bloxd → mc → bloxd is identity`, a === b);
    // our own reader must accept our own .schem output, fully populated
    const reParsed = await minecraft.parseSchem(schem);
    check(`${f}: output .schem re-parses with full volume`,
      reParsed.blocks.length === bloxdJson.size[0] * bloxdJson.size[1] * bloxdJson.size[2]);
  }
}

console.log('\n[6b] Bloxd → MC output layout sanity (s1)');
{
  const golden = new Uint8Array(readFileSync(join(FIX, 's1.bloxdschem')));
  const { mcJson } = m2b.bloxdFileToMc(golden, 's1.bloxdschem');
  check('declared size preserved (40×20×30, no chunk padding)', deepEq(mcJson.size, [40, 20, 30]), JSON.stringify(mcJson.size));
  const [W, H, L] = mcJson.size;
  const at = (x, y, z) => mcJson.palette[mcJson.blocks[x + z * W + y * W * L]];
  check('stone at (0,0,0)', at(0, 0, 0) === 'minecraft:stone', at(0, 0, 0));
  check('red wool at (39,19,29)', at(39, 19, 29) === 'minecraft:red_wool', at(39, 19, 29));
  check('sand floor y=0', at(20, 0, 15) === 'minecraft:sand', at(20, 0, 15));
  check('water at y=4', at(10, 4, 15) === 'minecraft:water[level=0]', at(10, 4, 15));
}

// ---------------------------------------------------------------- conversion tables
console.log('\n[7] Block-id mapping parity (sample vectors)');
{
  const b2mSamples = JSON.parse(readFileSync(join(FIX, 'bloxd2mc.sample.json'), 'utf8'));
  const bad = b2mSamples.filter((s) => convert.bloxdToMcId(s.id) !== s.mc);
  check(`bloxdToMcId: ${b2mSamples.length - bad.length}/${b2mSamples.length} match`,
    bad.length === 0, bad.slice(0, 5).map((s) => `${s.id}(${s.name}): ${convert.bloxdToMcId(s.id)} != ${s.mc}`).join('; '));

  const m2bSamples = JSON.parse(readFileSync(join(FIX, 'mc2bloxd.sample.json'), 'utf8'));
  const bad2 = m2bSamples.filter((s) => convert.mcToBloxdId(s.mc) !== s.bloxd);
  check(`mcToBloxdId: ${m2bSamples.length - bad2.length}/${m2bSamples.length} match`,
    bad2.length === 0, bad2.slice(0, 5).map((s) => `${s.mc}: ${convert.mcToBloxdId(s.mc)} != ${s.bloxd}`).join('; '));
}

// ---------------------------------------------------------------- writer round trip
console.log('\n[8] .schem writer validated by our own reader');
{
  const out = minecraft.writeMinecraft({ size: [3, 2, 1], blocks: [0, 1, 0, 1, 1, 0], palette: ['minecraft:air', 'minecraft:stone'] });
  const parsed = await minecraft.parseSchem(out);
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
  check('EOCD signature present', buf.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])));
  check('local header signature present', buf.includes(Buffer.from([0x50, 0x4b, 0x03, 0x04])));
}

// ---------------------------------------------------------------- coordinate calculator
console.log('\n[10] coordinate calculator math');
{
  const { compare, parseTriple, toChunk, fmt, axisLabel } = await import('../tools/coords/calc.js');

  check('parseTriple comma form', deepEq(parseTriple('12, -64, 300'), { x: 12, y: -64, z: 300 }));
  check('parseTriple space form', deepEq(parseTriple('1 2 3'), { x: 1, y: 2, z: 3 }));
  check('parseTriple rejects 2 numbers', parseTriple('1 2') === null);
  check('parseTriple rejects text', parseTriple('a b c') === null);

  check('toChunk boundaries', toChunk(0) === 0 && toChunk(31) === 0 && toChunk(32) === 1
    && toChunk(-1) === -1 && toChunk(-32) === -1 && toChunk(-33) === -2);

  const east = compare({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 });
  check('east bearing 90°', east.bearingDeg === 90 && east.compass === 'E');
  check('east distances', east.straight === 10 && east.horizontal === 10 && east.manhattan === 10);

  const north = compare({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -10 });
  check('north bearing 0°', north.bearingDeg === 0 && north.compass === 'N');

  const up = compare({ x: 0, y: 0, z: 0 }, { x: 0, y: 10, z: 0 });
  check('same column heading', up.compass === null && up.heading === 'straight 10 up');

  const down = compare({ x: 5, y: 64, z: 5 }, { x: 5, y: 59, z: 5 });
  check('down heading', down.heading === 'straight 5 down');

  const diag = compare({ x: 0, y: 0, z: 0 }, { x: 30, y: 4, z: -30 });
  check('diag chunk delta', diag.chunkDelta.x === 0 && diag.chunkDelta.z === -1);

  check('fmt integers', fmt(12) === '12' && fmt(1.25) === '1.25');
  check('axisLabel', axisLabel(3, 'east', 'west') === '3 east'
    && axisLabel(-2, 'east', 'west') === '2 west'
    && axisLabel(0, 'east', 'west') === '0');
}

// ---------------------------------------------------------------- stack calculator
console.log('\n[11] block stack calculator math');
{
  const { compute, parseDim, STACK, INVENTORY_STACKS } = await import('../tools/stack/calc.js');

  const solid = compute(16, 16, 8, 'solid');
  check('solid count', solid && solid.count === 2048);
  check('solid stacks', solid.fullStacks === 32 && solid.remainder === 0 && solid.stacksTotal === 32);
  check('solid inventories', solid.inventories === 1 && solid.invRemainder === 2048 - INVENTORY_STACKS * STACK);

  const odd = compute(4, 5, 5, 'solid');
  check('remainder path', odd.count === 100 && odd.fullStacks === 1 && odd.remainder === 36 && odd.stacksTotal === 2);

  const hollow = compute(16, 16, 8, 'hollow');
  check('hollow shell', hollow.count === 2048 - 14 * 14 * 6);

  const hollowFlat = compute(16, 16, 1, 'hollow');
  check('hollow height 1 = full box', hollowFlat.count === 256);

  const walls = compute(16, 16, 8, 'walls');
  check('walls perimeter', walls.count === (2 * (16 + 16) - 4) * 8);

  const floor = compute(16, 16, 99, 'floor');
  check('floor ignores height', floor.count === 256 && floor.layers === 1);

  check('hollow rejects 1-wide', compute(1, 16, 8, 'hollow') === null);
  check('parseDim ok', parseDim('16') === 16 && parseDim('7.4') === 7);
  check('parseDim rejects', parseDim('0') === null && parseDim('abc') === null && parseDim('1025') === null);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

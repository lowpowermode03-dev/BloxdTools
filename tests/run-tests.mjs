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
  check('solid stacks', solid.fullStacks === 2 && solid.remainder === 50 && solid.stacksTotal === 3);
  check('solid inventories', solid.inventories === 0 && solid.invRemainder === 2048);

  const odd = compute(4, 5, 5, 'solid');
  check('remainder path', odd.count === 100 && odd.fullStacks === 0 && odd.remainder === 100 && odd.stacksTotal === 1);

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

// ---------------------------------------------------------------- image → schematic
console.log('\n[12] image → schematic pipeline');
{
  const { PALETTE } = await import('../assets/palette.js');
  const { nearestIndex, quantize, flatChunks, splitFlatParts } = await import('../tools/img2schem/convert.js');
  const { writeBloxdschem } = await import('../tools/lib/schem.js');
  const { parseBloxdschem } = await import('../tools/m2b/js/bloxd.js');
  const { idToNameJson } = await import('../tools/m2b/js/blockdata.js');

  check('palette size', PALETTE.length >= 60);
  const ids = PALETTE.map(p => p.id);
  check('palette ids unique', new Set(ids).size === ids.length);
  check('palette ids known', ids.every(id => idToNameJson[String(id)] !== undefined));
  check('palette rgb in range', PALETTE.every(p =>
    p.rgb.length === 3 && p.rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 255)));
  const wools = PALETTE.filter(p => / Wool$/.test(p.name));
  check('all 16 wools present', wools.length === 16);

  // nearest: exact palette color maps to itself
  const whiteIdx = PALETTE.findIndex(p => p.name === 'White Wool');
  check('nearest exact', nearestIndex(...PALETTE[whiteIdx].rgb) === whiteIdx);

  // 2×1 fixture: pure white + red-ish pixel
  const px = new Uint8ClampedArray([
    255, 255, 255, 255,
    200, 40, 40, 255,
  ]);
  const q1 = quantize(px, 2, 1, {});
  check('quantize ids in palette', [q1.ids[0], q1.ids[1]].every(id => ids.includes(id)));
  check('white pixel → near-white block',
    ['Snow', 'White Wool', 'White Concrete'].includes(PALETTE[q1.indices[0]].name));

  // transparent pixel → air when fillAir, else quantized
  const px2 = new Uint8ClampedArray([10, 20, 30, 0, 255, 255, 255, 255]);
  const q2 = quantize(px2, 2, 1, { fillAir: true });
  check('transparent → air', q2.ids[0] === 0 && q2.indices[0] === -1);
  const q3 = quantize(px2, 2, 1, { fillAir: false });
  check('transparent quantized when fillAir off', q3.ids[0] !== 0);

  // dither path produces valid ids
  const wide = new Uint8ClampedArray(4 * 4 * 4).fill(255);
  const q4 = quantize(wide, 4, 4, { dither: true });
  check('dither output valid', q4.ids.length === 16 && [...q4.ids].every(id => ids.includes(id) || id === 0));

  // flat chunk layout: pixel (33,0) lands in chunk x=1 at local x=1, z=0
  const ids40 = new Uint16Array(40);
  ids40[33] = 65; // Red Wool at gx=33 → chunk 1, local x=1
  const chunks = flatChunks(ids40, 40, 1);
  check('flat chunk count', chunks.length === 2);
  check('flat cell mapping', chunks[1].blocks[1 * 1024] === 65);
  check('flat empty cells are air', chunks[0].blocks[0] === 0 && chunks[1].blocks[0] === 0);

  // part splitting: 700×700 = 22×22 = 484 chunks → multiple parts ≤ 200
  const big = new Uint16Array(700 * 700);
  const bigChunks = flatChunks(big, 700, 700);
  const parts = splitFlatParts(bigChunks, 700, 700);
  check('split makes multiple parts', parts.length > 1);
  check('parts within chunk limit', parts.every(p => p.chunks.length <= 200));
  check('part sizes cover width', parts.reduce((n, p) => n + p.size[0], 0) === 700);
  check('part chunk x rebased', parts.every(p => p.chunks.every(c => c.pos[0] >= 0)));

  // full round trip through our own writer + the converter's reader
  const art = new Uint16Array(64 * 2);
  art[0] = 65; art[63] = 51; art[64 * 1 + 32] = 86;
  const artChunks = flatChunks(art, 64, 2);
  const bytes = writeBloxdschem({ name: 'fixture', size: [64, 1, 2], chunks: artChunks });
  check('writer header', bytes[0] === 5 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 0);
  const back = parseBloxdschem(bytes);
  check('round-trip size', deepEq(back.size, [64, 1, 2]));
  check('round-trip name', back.name === 'fixture');
  const backFlat = back.chunks.flatMap(c => [...c.blocks]);
  const expect = [];
  for (let cz = 0; cz < 1; cz++) for (let cx = 0; cx < 2; cx++) {
    const chunk = artChunks.find(c => c.pos[0] === cx && c.pos[2] === cz);
    expect.push(...chunk.blocks);
  }
  check('round-trip blocks', deepEq(backFlat, expect));
}

// [13] Voxel model and camera fixtures
{
  const { World } = await import('../tools/voxel/world.js');
  const { makeCamera, project, unproject } = await import('../tools/voxel/camera.js');
  const w = new World();
  check('voxel place', w.set(2,3,4,51) && w.get(2,3,4)===51);
  check('voxel bounds', !w.set(-1,0,0,51) && !w.set(32,0,0,51));
  check('voxel integer validation', !w.set(.5,0,0,51));
  check('voxel no-op', !w.set(2,3,4,51));
  w.set(2,3,4,65); w.undo();
  check('voxel undo', w.get(2,3,4)===51);
  w.redo(); check('voxel redo', w.get(2,3,4)===65);
  w.undo(); w.set(1,0,0,52);
  check('voxel new edit clears redo', !w.redo());
  const schem = w.schematic('fixture');
  check('voxel extent', deepEq(schem.size,[3,4,5]));
  check('voxel chunk index', schem.chunks[0].blocks[2*1024+3*32+4]===51);
  w.set(2,3,4,0);check('voxel erase', w.get(2,3,4)===0);
  for(const yaw of [0,35,90,180,270]) {
    const cam=makeCamera({yaw,pitch:32,target:[16,0,16],zoom:19});
    const view={cx:400,cy:250}, p=[7.25,3,12.5];
    const screen=project(cam,p,view), back=unproject(cam,screen.sx,screen.sy,3,view);
    check('camera round-trip yaw '+yaw,back.every((n,i)=>Math.abs(n-p[i])<1e-9));
  }
}

// [14] Visitor-triggered monitor: fixture-only HTTP and state adapters.
{
  const { checkBuild } = await import('../server/build-monitor.js');
  const { createHash } = await import('node:crypto');
  const digest = text => createHash('sha256').update(text).digest('hex');
  let hash=null, locked=false, reports='fixture build A', posts=[], done=0;
  const store={claim:async()=>locked?null:{hash},finish:async(_,next)=>{hash=next;done++;}};
  const fetcher=async(url,opts)=>{
    if(opts?.method==='POST'){posts.push(JSON.parse(opts.body));return new Response('{}');}
    return new Response(reports);
  };
  const args={store,fetcher,webhook:'https://discord.com/api/webhooks/fixture/fixture'};
  check('monitor baseline is silent',(await checkBuild(args)).status==='baseline' && posts.length===0);
  check('monitor unchanged is silent',(await checkBuild(args)).status==='unchanged' && posts.length===0);
  reports='fixture build B';
  check('monitor new report notifies',(await checkBuild(args)).status==='notified' && posts.length===1);
  check('monitor saves latest hash',hash===digest(reports));
  check('monitor disables Discord mentions',posts[0].allowed_mentions.parse.length===0);
  locked=true;
  check('monitor gate skips check',(await checkBuild(args)).status==='recently-checked');
  locked=false;reports='fixture build C';const before=done;
  try{await checkBuild({...args,fetcher:async(_,o)=>new Response(o?.method==='POST'?'error':reports,{status:o?.method==='POST'?500:200})});}catch{}
  check('monitor failed delivery preserves previous state',done===before && hash===digest('fixture build B'));
  const handler=(await import('../api/build-monitor.js')).default;
  const res={setHeader(){},status(n){this.code=n;return this;},json(data){this.data=data;return this;}};
  await handler({method:'GET',headers:{}},res);check('monitor endpoint rejects GET',res.code===405);
  await handler({method:'POST',headers:{origin:'https://untrusted.invalid'}},res);check('monitor endpoint rejects foreign origin',res.code===403);
}

// [15] Image sizing and narrow-wall regressions.
{
  const {targetSize}=await import('../tools/img2schem/size.js');
  const {compute}=await import('../tools/stack/calc.js');
  check('image landscape size',deepEq(targetSize(2000,1000,128),{w:128,h:64}));
  check('image portrait bounded',deepEq(targetSize(1,100000,448),{w:1,h:448}));
  check('image panoramic bounded',deepEq(targetSize(100000,1,448),{w:448,h:1}));
  check('image small can upscale',deepEq(targetSize(16,16,128),{w:128,h:128}));
  let bad=false;try{targetSize(0,3);}catch{bad=true;}check('image invalid dimensions rejected',bad);
  check('walls single column',compute(1,1,5,'walls').count===5);
  check('walls narrow strip',compute(1,5,3,'walls').count===15);
  check('calculator invalid dimensions',compute(-1,2,3,'solid')===null);
}

// [16] Replay footprint fixtures: negative coordinates and vertical chunk columns.
{
  const {footprint}=await import('../tools/replay/footprint.js');
  check('empty footprint',footprint([])===null);
  const f=footprint([{x:-2,y:0,z:4},{x:-2,y:3,z:4},{x:1,y:0,z:-1}]);
  check('footprint deduplicates vertical columns',f.columns.length===2);
  check('footprint keeps highest layer',f.columns.find(c=>c.x===-2).y===3);
  check('footprint covers negative coordinates',f.minX===-2&&f.maxX===1&&f.minZ===-1&&f.maxZ===4);
}

// Texture metadata invariants; PNGs are data, never executed source.
{
 const {BLOCK_TEXTURES}=await import('../assets/texture-manifest.js');
 const {PALETTE}=await import('../assets/palette.js');
 const {textureUrl}=await import('../assets/textures.js');
 check('all conversion palette IDs have real texture mappings',PALETTE.every(b=>BLOCK_TEXTURES[b.id]));
 check('grass distinguishes top and side',BLOCK_TEXTURES[4].top==='grass_top'&&BLOCK_TEXTURES[4].side==='grass_block_side');
 check('unknown IDs do not invent a texture',textureUrl(999999)===null);
 const files=new Set(Object.values(BLOCK_TEXTURES).flatMap(b=>[b.top,b.side]));
 check('mapped files contain valid PNG signatures',[...files].every(name=>readFileSync(new URL(`../assets/textures/${name}.png`,import.meta.url)).subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))));
}

// Replay video helpers: format selection and top-surface extraction.
{
 const {chooseVideoFormat,surfaceChunk}=await import('../tools/replay/video.js');
 class FakeRecorder{static isTypeSupported(mime){return mime==='video/mp4;codecs=avc1.42E01E'||mime==='video/webm';}}
 check('video exporter prefers MP4 when supported',chooseVideoFormat(FakeRecorder).extension==='mp4');
 class WebmRecorder{static isTypeSupported(mime){return mime==='video/webm;codecs=vp9';}}
 check('video exporter falls back to WebM',chooseVideoFormat(WebmRecorder).extension==='webm');
 const cells=new Uint32Array(32768);cells[1*1024+2*32+3]=4;
 const surface=surfaceChunk({x:-1,y:2,z:3},cells,1);
 check('video surface uses highest occupied block',surface.length===1&&surface[0].x===-31&&surface[0].y===67&&surface[0].z===99&&surface[0].id===4);
}

// Shader Studio: recipe sanitising, WGSL generation and pack packaging.
{
  const {sanitizeRecipe,applyPreset,PRESETS,DEFAULT_RECIPE,KNOBS,hexToRgb,recipeToJson,recipeFromJson,changedKnobs}=await import('../tools/shaders/model.js');
  const {packFiles,packZip,zipFileName,f32,manifest,terrainFile,liquidFile,modelFile}=await import('../tools/shaders/generator.js');

  const allPresets=[...PRESETS.map(p=>applyPreset(p)),sanitizeRecipe({...DEFAULT_RECIPE,waveHeight:0.2,plantSway:0.08,waterStrength:0.4,glowStrength:2,pulseAmount:0.6,shadowStrength:0.5,shaftStrength:0.5,fogTintStrength:0.5,sunTintStrength:0.5})];
  const files=allPresets.flatMap(r=>packFiles(r));
  const wgsl=files.filter(f=>f.name.endsWith('.wgsl')).map(f=>f.text);

  check('shader manifest declares apiVersion 5',JSON.parse(manifest(DEFAULT_RECIPE)).apiVersion===5);
  check('shader manifest carries name and author',(()=>{const m=JSON.parse(manifest({...DEFAULT_RECIPE,packName:'Aurora',author:'Nova'}));return m.name==='Aurora'&&m.author==='Nova';})());
  check('shader manifest omits an empty author',!('author' in JSON.parse(manifest({...DEFAULT_RECIPE,author:''}))));
  check('shader name strips markup and newlines',(()=>{const r=sanitizeRecipe({...DEFAULT_RECIPE,packName:'<b>x</b>\nname'});return !/[<>\n]/.test(r.packName)&&r.packName.includes('x');})());
  check('shader numbers clamp to their slider range',(()=>{const r=sanitizeRecipe({brightness:99,saturation:-5,waveHeight:'abc'});return r.brightness===1.6&&r.saturation===0&&r.waveHeight===0;})());
  check('shader colours reject junk hex',sanitizeRecipe({tintColour:'nope'}).tintColour==='#ffffff'&&sanitizeRecipe({tintColour:'#ABC'}).tintColour==='#aabbcc');
  check('shader colours convert to linear-ish rgb triplets',hexToRgb('#ff8000').map(v=>Math.round(v*255)).join()==='255,128,0');

  check('every pack starts with pack.json',allPresets.every(r=>packFiles(r)[0].name==='pack.json'));
  check('every pack has at least one .wgsl file',allPresets.every(r=>packFiles(r).some(f=>f.name.endsWith('.wgsl'))));
  check('vanilla pack overrides no behaviour',(()=>{const f=packFiles(DEFAULT_RECIPE);const w=f.find(x=>x.name==='terrain.wgsl').text;return f.length===2&&w.includes('return bloxdDefaultSurface(s);')&&!w.includes('bloxdTerrainLight');})());
  check('generated shaders never build engine structs by hand',wgsl.every(t=>!/Bloxd(Surface|Light|Vertex)\s*\(/.test(t)));
  check('generated shaders start from the default helpers',wgsl.every(t=>!/fn bloxd(Terrain|Liquid|Model)(Surface|Light)/.test(t)||/bloxdDefault(Surface|Light)\(/.test(t)));
  check('generated shaders avoid bindings and samplers',wgsl.every(t=>!t.includes('@group')&&!t.includes('@binding')&&!t.includes('textureSample')));
  check('colour hooks are not hidden behind strict guards',wgsl.every(t=>{
    const i=t.indexOf('fn bloxdTerrainSurface');
    if(i<0)return true;
    const before=t.slice(0,i);
    const open=before.lastIndexOf('#ifndef BLOXD_STRICT'),close=before.lastIndexOf('#endif');
    return open<0||open<close;
  }));
  check('every conditional block is closed',wgsl.every(t=>(t.match(/#(ifdef|ifndef)/g)||[]).length===(t.match(/#endif/g)||[]).length));
  check('vertex hooks stay inside BLOXD_STRICT guards',wgsl.every(t=>[...t.matchAll(/fn bloxd(Terrain|Liquid|Model)Vertex/g)].every(m=>{
    const before=t.slice(0,m.index);
    return before.lastIndexOf('#ifndef BLOXD_STRICT')>before.lastIndexOf('#endif');
  })));
  check('braces balance in every generated pass',wgsl.every(t=>{const o=(t.match(/{/g)||[]).length,c=(t.match(/}/g)||[]).length;return o===c;}));
  check('float literals always carry a decimal point',[-0.001,0,0.5,1,72,3.14159].every(n=>/^-?\d+\.\d+$/.test(f32(n))));
  check('strict guards wrap liquid waves only when waves exist',(()=>{const withWaves=liquidFile({...DEFAULT_RECIPE,waveHeight:0.1});const tintOnly=liquidFile({...DEFAULT_RECIPE,waterStrength:0.5});return withWaves.includes('#ifndef BLOXD_STRICT')&&!tintOnly.includes('bloxdLiquidVertex');})());
  check('model sway respects the strict guard',(()=>{const m=modelFile({...DEFAULT_RECIPE,plantSway:0.05});return m.includes('#ifndef BLOXD_STRICT')&&m.includes('fn bloxdModelVertex')&&m.indexOf('#ifndef BLOXD_STRICT')<m.indexOf('fn bloxdModelVertex');})());
  check('no model pass is written without plant sway',modelFile({...DEFAULT_RECIPE,plantSway:0})===null);
  check('glow uses the emissive flag, not block names',(()=>{const t=terrainFile({...DEFAULT_RECIPE,glowStrength:1.5});return t.includes('s.flags.emissive')&&!t.includes('bloxdTextureId');})());
  check('material tints branch on v5 flags',(()=>{const t=terrainFile({...DEFAULT_RECIPE,vegetationStrength:0.5,sandStrength:0.4});return t.includes('s.flags.vegetation')&&t.includes('s.flags.sand')&&!t.includes('s.flags.dirt');})());
  check('shadow strength dims sky light, not the finished colour',(()=>{const t=terrainFile({...DEFAULT_RECIPE,shadowStrength:0.4});return t.includes('incoming.skyLight')&&t.includes('bloxdShadow()')&&!t.includes('out.colour *= ST_SHADOW');})());
  check('light hooks finish through bloxdDefaultLight',(()=>{const t=terrainFile({...DEFAULT_RECIPE,shadowStrength:0.4});return t.includes('bloxdDefaultLight(surface, incoming)');})());
  check('light hooks copy their input before editing it',(()=>{const t=terrainFile({...DEFAULT_RECIPE,shadowStrength:0.4});return t.includes('var incoming = light;');})());
  check('every constant used is declared',wgsl.every(t=>{
    const declared=new Set([...t.matchAll(/^const (ST_[A-Z_]+):/gm)].map(m=>m[1]));
    const used=new Set([...t.matchAll(/ST_[A-Z_]+/g)].map(m=>m[0]));
    return [...used].every(name=>declared.has(name));
  }));
  check('no constant is declared twice',wgsl.every(t=>{const names=[...t.matchAll(/^const (ST_[A-Z_]+):/gm)].map(m=>m[1]);return names.length===new Set(names).size;}));
  check('recipe JSON round trips',(()=>{const r=applyPreset('crystal');const back=recipeFromJson(recipeToJson(r));return JSON.stringify(back)===JSON.stringify(sanitizeRecipe(r));})());
  check('recipe JSON accepts a bare recipe object',recipeFromJson(JSON.stringify(DEFAULT_RECIPE)).packName===DEFAULT_RECIPE.packName);
  check('recipe JSON rejects unrelated files',(()=>{try{recipeFromJson('{"hello":1}');return false;}catch{return true;}})());
  check('recipe JSON rejects broken JSON',(()=>{try{recipeFromJson('{oops');return false;}catch{return true;}})());
  check('changed knob list is empty for vanilla',changedKnobs(DEFAULT_RECIPE).length===0);
  check('presets all differ from vanilla',PRESETS.filter(p=>p.id!=='vanilla').every(p=>changedKnobs(applyPreset(p)).length>2));
  check('presets keep the pack name and author',(()=>{const base={...DEFAULT_RECIPE,packName:'Keep',author:'Me'};const r=applyPreset('neon',base);return r.packName==='Keep'&&r.author==='Me';})());
  check('every preset value stays inside its knob range',PRESETS.every(p=>Object.entries(p.values).every(([id,v])=>{const k=KNOBS.find(x=>x.id===id);return k&&(k.type==='colour'?/^#[0-9a-f]{6}$/.test(v):v>=k.min&&v<=k.max);})));
  check('pack size stays inside Bloxd limits',allPresets.every(r=>{const f=packFiles(r);const bytes=f.reduce((n,x)=>n+new TextEncoder().encode(x.text).length,0);return f.length<=256&&bytes<=256*1024;}));
  check('zip file names are slugs',zipFileName({...DEFAULT_RECIPE,packName:'Golden  Hour!!'})==='golden-hour.zip');
  check('zip file names fall back for unsymboled packs',zipFileName({...DEFAULT_RECIPE,packName:'★★★'})==='bloxd-shader.zip');

  const zip=new Uint8Array(await packZip(applyPreset('golden')).arrayBuffer());
  const names=['pack.json','terrain.wgsl'];
  check('pack zip has a local file header',zip[0]===0x50&&zip[1]===0x4b&&zip[2]===3&&zip[3]===4);
  const eocdOffset=zip.length-22;
  check('pack zip ends with a central directory',zip[eocdOffset]===0x50&&zip[eocdOffset+1]===0x4b&&zip[eocdOffset+2]===5&&zip[eocdOffset+3]===6);
  const count=zip[eocdOffset+10]|(zip[eocdOffset+11]<<8);
  check('pack zip lists its entries',count===2);
  check('pack zip stores both pack files',names.every(n=>new TextDecoder().decode(zip).includes(n)));
  const text=new TextDecoder().decode(zip);
  check('pack zip carries the manifest name',text.includes('"apiVersion": 5')&&text.includes('My Bloxd shader'));
}


// Mesh Studio: the scene model, its keyframe maths and the Bloxd mesh code.
{
  const mesh = await import('../assets/mesh-core.js');
  const {newPart, newGroup, newScene, setKey, removeKey, hasKey, poseAt, sceneEnd, resolve, generateCode, PRESETS, quatFromEuler, quatToEuler, LIMITS} = mesh;

  const scene = newScene({name: 'Fixture'});
  const group = newGroup({name: 'Rig'});
  const part = newPart({name: 'Body', pos: [0, 1, 0]});
  part.parent = group.id;
  scene.nodes.push(group, part);

  setKey(scene, part, 0, {pos: [0, 0, 0], rot: [0, 0, 0], size: [1, 1, 1]});
  setKey(scene, part, 1, {pos: [2, 0, 0], rot: [0, 90, 0], size: [1, 1, 1]}, 'linear');

  check('mesh studio records a key at its time', part.keys.length === 2 && hasKey(part, 1));
  check('mesh studio reuses an existing key slot', (() => { setKey(scene, part, 1, {pos: [3, 0, 0], rot: [0, 0, 0], size: [1, 1, 1]}); return part.keys.length === 2; })());
  check('mesh studio removes a key', (() => { const s = newScene(); const p = newPart(); s.nodes.push(p); setKey(s, p, 2, {pos: [0, 0, 0]}); removeKey(p, 2); return p.keys.length === 0; })());
  check('mesh studio interpolates between keys', (() => { const s = newScene(); const p = newPart(); s.nodes.push(p); setKey(s, p, 0, {pos: [0, 0, 0], rot: [0, 0, 0], size: [1, 1, 1]}, 'linear'); setKey(s, p, 2, {pos: [4, 0, 0], rot: [0, 0, 0], size: [1, 1, 1]}, 'linear'); const mid = poseAt(p, 1); return Math.abs(mid.pos[0] - 2) < 0.001; })());
  check('mesh studio holds the last pose after the end', (() => { const s = newScene(); const p = newPart(); s.nodes.push(p); setKey(s, p, 0, {pos: [0, 0, 0]}); setKey(s, p, 1, {pos: [5, 0, 0]}); return poseAt(p, 9).pos[0] === 5; })());
  check('mesh studio reports the scene end', sceneEnd(scene) === 1);
  check('mesh studio resolves a part into world space', (() => { const r = resolve(scene, 0.5); return r.size === 2 && r.has(part.id) && Array.isArray(r.get(part.id).pos); })());
  check('mesh studio converts euler angles to quaternions', (() => { const q = quatFromEuler([0, 90, 0]); const back = quatToEuler(q); return Math.abs(back[1] - 90) < 0.5; })());

  const world = generateCode(scene, {target: 'world'});
  const fn = generateCode(scene, {target: 'function'});
  const block = generateCode(scene, {target: 'block'});
  check('mesh code creates mesh entities through the Bloxd api', world.code.includes('api.attemptCreateMeshEntity') && world.code.includes('api.updateMeshEntity'));
  check('mesh code ticks from the world loop', world.code.includes('tick = (ms)'));
  check('mesh code exports a stop function only for function target', fn.code.includes('btStop') && !world.code.includes('const btStop'));
  check('mesh code block target builds once from thisPos', block.code.includes('thisPos') && block.code.includes('api.attemptCreateMeshEntity') && !block.code.includes('tick = '));
  check('mesh code counts its parts', world.parts === 1);
  check('mesh code stays inside the Bloxd limits', PRESETS.every((preset) => { const out = generateCode(preset.build()); return out.chars <= LIMITS.chars && out.lines <= LIMITS.lines && !out.over; }));
  check('mesh presets all carry parts', PRESETS.every((preset) => preset.build().nodes.length > 1));
  const presents = PRESETS.filter((p) => p.id.startsWith('present-'));
  check('seven presents ship as examples', presents.length === 7);
  check('every present is six boxes: body, lid, two ribbons, two bows', presents.every((p) => {
    const nodes = p.build().nodes;
    return nodes.length === 6 && nodes.every((n) => n.type === 'Box') && nodes.filter((n) => /bow/i.test(n.name)).length === 2;
  }));
  check('presents carry no keys, so they stand still', presents.every((p) => p.build().nodes.every((n) => !n.keys || n.keys.length === 0)));
  check('presents stand on the floor', presents.every((p) => p.build().nodes.every((n) => n.pos[1] - n.size[1] / 2 >= -0.001)));
  check('present sizes follow the classic set', (() => {
    const byId = Object.fromEntries(presents.map((p) => [p.id, p.build().nodes[0].size]));
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    return near(byId['present-red'][0], 0.5) && near(byId['present-green'][1], 1.25) && near(byId['present-blue'][0], 0.9)
      && near(byId['present-gold'][0], 3) && near(byId['present-purple'][0], 4) && near(byId['present-orange'][1], 7) && near(byId['present-turquoise'][0], 6);
  })());
  check('every present export fits a code block', presents.every((p) => generateCode(p.build(), {target: 'block'}).chars <= LIMITS.chars));
}

// Particle Studio: shapes, the preview stepper and the playParticleEffect export.
{
  const ps = await import('../tools/particles/particles.js');
  const {emitter, shapePoints, launch, step, generateCode, PRESETS, SHAPES, TEXTURES} = ps;

  check('particle emitters start with sane defaults', (() => { const e = emitter(); return e.count > 0 && e.life[1] > e.life[0] && e.speed[1] > e.speed[0]; })());
  check('particle shapes all describe points', SHAPES.every((shape) => shapePoints(emitter({shape: shape.id})).length > 0));
  check('particle shapes stay inside their radius', SHAPES.every((shape) => shapePoints(emitter({shape: shape.id, radius: 2})).every((p) => Math.hypot(p[0], p[2]) <= 2.6)));
  check('particle launch emits one particle with a velocity', (() => { const p = launch(emitter()); return Array.isArray(p.pos) && p.life > 0 && Math.hypot(p.vel[0], p.vel[1], p.vel[2]) > 0; })());
  check('particle steps age and expire', (() => { const e = emitter({life: [0.2, 0.3]}); const list = [launch(e), launch(e), launch(e)]; step(e, list, 0.5); return list.length === 0; })());
  check('particle gravity pulls particles down', (() => { const e = emitter({gravity: 6, speed: [0, 0]}); const p = launch(e); step(e, [p], 0.1); return p.vel[1] < 0; })());

  const code = generateCode([emitter()], {target: 'world'});
  check('particle code calls playParticleEffect', code.code.includes('api.playParticleEffect'));
  check('particle code emits a single manual burst per call', code.code.includes('manualEmitCount') && code.code.includes('pos1') && code.code.includes('pos2'));
  check('particle code drives itself from tick', code.code.includes('tick = (ms)'));
  check('particle presets all export inside limits', PRESETS.every((preset) => { const out = generateCode(preset.build ? preset.build() : [emitter()]); return out.chars <= 16000 && !out.over; }));
  check('particle textures are Bloxd effect names', TEXTURES.every((t) => /^[a-z_]+$/.test(typeof t === 'string' ? t : t.id)));
}

// Music Studio: piano-roll maths, pitch mapping and the playSound export.
{
  const mu = await import('../tools/music/music.js');
  const {newSong, newNote, midiToRate, stepSeconds, songLength, sortNotes, generateCode, INSTRUMENTS, PRESETS, noteName} = mu;

  check('music converts C4 to rate 1', midiToRate(60) === 1);
  check('music doubles the rate an octave up', Math.abs(midiToRate(72) - 2) < 1e-9 && Math.abs(midiToRate(48) - 0.5) < 1e-9);
  check('music clamps the playback rate', midiToRate(120) === 4 && midiToRate(0) === 0.5);
  check('music names notes', noteName(60) === 'C4' && noteName(61) === 'C#4');
  check('music step length follows the tempo', (() => { const a = stepSeconds(newSong({bpm: 120})); const b = stepSeconds(newSong({bpm: 240})); return Math.abs(a - b * 2) < 1e-9; })());
  check('music song length covers every bar', (() => { const s = newSong({bpm: 120, bars: 2}); return Math.abs(songLength(s) - 4) < 1e-9; })());
  check('music sorts notes by step', (() => { const s = newSong(); s.notes = [newNote(8, 64), newNote(0, 60)]; return sortNotes(s)[0].step === 0; })());

  const song = newSong({name: 'Fixture', bpm: 120, bars: 1, notes: [newNote(0, 60), newNote(4, 67), newNote(8, 72, 'bass')]});
  const out = generateCode(song, {target: 'world'});
  const blockOut = generateCode(song, {target: 'block'});
  check('music code plays sounds through the Bloxd api', out.code.includes('api.playSound') && out.code.includes('harp_pling'));
  check('music code lists every note', (out.code.match(/^  \[/gm) || []).length === 3);
  check('music code names the song length', out.code.includes('SONG_LEN') && out.code.includes('SONG_LOOP'));
  check('music code passes the player id in world target', out.code.includes('playerId') && blockOut.code.includes('myId'));
  check('music instruments are Bloxd sound names', INSTRUMENTS.every((i) => ['harp_pling', 'bass', 'bassattack', 'sonarBeep', 'trumpetNote1', 'snare', 'hat', 'bd'].includes(i.id)));
  check('music presets all export inside limits', PRESETS.every((preset) => { const s = preset.build(); return generateCode(s).chars <= 16000; }));
}


console.log('\n[9] Small lab tools — pure maths');
{
  const volume = await import('../tools/volume/app.js');
  const roofs = await import('../tools/roofs/app.js');
  const shapes = await import('../tools/shapes/app.js');
  const plan = await import('../tools/plan/app.js');
  const heights = await import('../tools/heights/app.js');
  const ticks = await import('../tools/ticks/app.js');

  check('volume counts a solid box', volume.shapeBlocks(4, 3, 2, 'solid') === 24);
  check('volume counts a hollow shell', volume.shapeBlocks(4, 3, 2, 'shell') === 24 - 2 * 1 * 0);
  check('volume counts walls', volume.shapeBlocks(4, 3, 2, 'walls') === (8 + 4 - 4) * 3);
  check('volume counts a floor', volume.shapeBlocks(4, 3, 2, 'floor') === 8);
  check('volume counts a frame', volume.shapeBlocks(4, 3, 2, 'frame') === 4 * (4 + 3 + 2) - 8);
  check('volume stacks round up', volume.stackCount(1000) === 2 && volume.stackCount(999) === 1);
  check('volume prints a build time', volume.humanMinutes(120) === '2.0 h' && volume.humanMinutes(0.5) === '30s');

  const gable = roofs.planRoof('gable', 15, 21, 1, 0);
  check('roof gable rows shrink to the ridge', gable.rows[0].width === 15 && gable.rows.at(-1).width === 1);
  check('roof gable totals add up', gable.total === gable.rows.reduce((n, r) => n + r.blocks, 0));
  check('roof overhang widens the cover', roofs.planRoof('gable', 15, 21, 1, 2).cover[0] === 19);
  check('roof hip cuts the depth too', (() => { const hip = roofs.planRoof('hip', 15, 21, 1, 0); return hip.rows.at(-1).depth < 21 && hip.total < roofs.planRoof('gable', 15, 21, 1, 0).total; })());

  const disc = shapes.buildShape('circle', 8, 10, false);
  check('shape disc is one layer', disc.layers.length === 1);
  check('shape sphere counts match its layers', (() => {
    const sphere = shapes.buildShape('sphere', 6, 10, false);
    return sphere.count === sphere.layers.reduce((n, l) => n + l.count, 0) && sphere.count > 100;
  })());
  check('shape hollow shell is thinner than solid', (() => {
    const solid = shapes.buildShape('sphere', 6, 10, false).count;
    const shell = shapes.buildShape('sphere', 6, 10, true).count;
    return shell > 0 && shell < solid;
  })());

  check('plan drag normalises direction', JSON.stringify(plan.dragRect({x: 5, z: 5}, {x: 2, z: 9})) === JSON.stringify({x: 2, z: 5, w: 4, h: 5}));
  check('plan stats add areas', plan.planStats([{w: 2, h: 3}, {w: 4, h: 1}], 64).area === 10);

  const totals = heights.heightTotals([1, 2, 3, 0]);
  check('heightmap separates grass from dirt', totals.blocks === 6 && totals.grass === 3 && totals.dirt === 3);
  check('heightmap histogram counts columns', totals.hist[0] === 1 && totals.hist[3] === 1);
  check('heightmap colours are css', heights.heatColour(4).startsWith('rgb('));

  check('ticks convert both directions', Math.abs(ticks.ticksToMs(20) - 1000) < 1e-9 && Math.abs(ticks.msToTicks(500) - 10) < 1e-9);
  check('ticks beat maths is honest', Math.abs(ticks.beatsToMs(120, 4) - 500) < 1e-9);
}

console.log('\n[10] Schematic helpers');
{
  const info = await import('../tools/scheminfo/app.js');
  const counts = info.countChunks([{blocks: [0, 0, 5, 5, 7]}]);
  check('schema counts skip air', counts.air === 2 && counts.counts.get(5) === 2 && counts.counts.get(7) === 1);
  const slices = await import('../tools/slices/app.js');
  const layer = slices.layerGrid({size: [32, 2, 32], chunks: [{pos: [0, 0, 0], blocks: Uint32Array.from({length: 32768}, (_, i) => (i < 32 ? 9 : 0))}]}, 0);
  check('slicer pulls the y0 row out', layer.count === 32 && layer.ids[0] === 9);
  const empty = slices.layerGrid({size: [32, 2, 32], chunks: [{pos: [0, 0, 0], blocks: new Uint32Array(32768)}]}, 1);
  check('slicer leaves higher layers empty', empty.count === 0);
}

console.log('\n[11] Tick simulator (real api names only)');
{
  const { createSim, SOUNDS, EVENTS } = await import('../tools/simulate/runtime.js');
  check('simulator ships the full sound list', SOUNDS.length === 443 && SOUNDS.includes('harp_pling'));
  check('simulator exposes all 84 callbacks', EVENTS.length === 84 && EVENTS.includes('onPlayerJoin'));

  const sim = createSim({
    tickMs: 50,
    code: [
      'let n = 0;',
      'onPlayerJoin = (id) => api.sendMessage(id, "welcome");',
      'tick = (ms) => { n += ms; api.getPlayerIds(); console.log("tick", n); };',
    ].join('\n'),
  });
  check('callbacks are assigned, not registered', sim.started === true && sim.stats().callbacks.includes('tick'));
  sim.spawn('Ana');
  check('spawn fires onPlayerJoin', sim.log.some((row) => row.kind === 'message' && row.text === 'Ana: welcome'));
  sim.step();
  sim.step();
  check('step advances one tick at a time', sim.tick === 2 && sim.time === 100);
  check('tick receives the timestep in ms', sim.log.some((row) => row.kind === 'log' && row.text === 'tick 50'));
  check('api calls are counted', sim.stats().totalCalls >= 3);

  const timerSim = createSim({ tickMs: 100, code: 'setTimeout(() => console.log("late"), 300);' });
  timerSim.run(4);
  check('timers fire on the simulated clock', timerSim.log.some((row) => row.text === 'late' && row.tick === 3));

  const breakSim = createSim({ code: 'tick = (ms) => { console.log("x"); };' });
  breakSim.breakAt.add(3);
  const stopped = breakSim.run(10);
  check('breakpoint stops the run before the tick', stopped.stopped === 'breakpoint' && breakSim.tick === 2);

  const badSim = createSim({ code: 'tick = (ms) => { missingFunction(); };' });
  badSim.step();
  check('errors are captured with a line number', badSim.errors.length === 1 && badSim.errors[0].line >= 1);

  const syntaxSim = createSim({ code: 'tick = (ms) => { ' });
  check('a syntax error leaves the sim unstarted', syntaxSim.started === false && syntaxSim.errors.length === 1);

  const invented = createSim({ code: 'api.sendPacket(1);' });
  check('an invented api method fails like it would in game', invented.started === false
    && invented.errors.some((e) => /sendPacket is not a function/.test(e.message)));

  const literalSim = createSim({ code: 'api.setBlock(0, 0, 0, "Gold Block");' });
  literalSim.step();
  check('a wrong block name is reported and not placed', literalSim.log.some((row) => row.kind === 'warn' && /not a block name/.test(row.text))
    && literalSim.blocks.size === 0);

  const soundSim = createSim({ code: 'api.broadcastSound("nope", 1, 1);' });
  soundSim.step();
  check('a wrong sound name is reported', soundSim.log.some((row) => row.kind === 'warn' && /not a sound name/.test(row.text)));

  const rectSim = createSim({ code: 'api.setBlockRect([0, 0, 0], [1, 0, 1], "Stone");' });
  rectSim.step();
  check('setBlockRect takes two positions, not six numbers', rectSim.blocks.size === 4);
}

console.log('\n[12] World code reference data');
{
  const { API, CALLBACKS, API_BY_NAME, CALLBACK_NAMES, SOUNDS, PARTICLE_TEXTURES, PARTICLE_PRESETS, INGAME_ICONS } =
    await import('../assets/bloxd-api.js');
  const { BLOCKS, ITEMS, BLOCK_SET, ITEM_SET } = await import('../assets/bloxd-names.js');
  check('252 api methods ship', API.length === 252);
  check('every method has params documented', API.every((method) => Array.isArray(method.params)));
  check('method names are unique', new Set(API.map((m) => m.name)).size === API.length);
  check('the methods tools rely on exist', ['playSound', 'setBlock', 'getPlayerIds', 'getPosition', 'playParticleEffect',
    'attemptCreateMeshEntity', 'raycastForBlock'].every(( name) => API_BY_NAME.has(name)));
  check('84 callbacks ship', CALLBACKS.length === 84 && CALLBACK_NAMES.has('tick') && CALLBACK_NAMES.has('onPlayerJoin'));
  check('tick is documented as the 20 Hz timestep', /20 times per second/.test(API_BY_NAME.size && CALLBACKS.find((c) => c.name === 'tick').summary));
  check('playSound keeps its five parameter names', API_BY_NAME.get('playSound').params.map((p) => p.name).join(',')
    === 'playerId,soundName,volume,rate,posSettings');
  check('443 sounds, 13 textures, 121 presets, 96 icons', SOUNDS.length === 443 && PARTICLE_TEXTURES.length === 13
    && PARTICLE_PRESETS.length === 121 && INGAME_ICONS.length === 96);
  check('1,533 block names and 1,532 item names', BLOCKS.length === 1533 && ITEMS.length === 1532);
  check('block and item lookups agree with the lists', BLOCK_SET.has('Block of Gold') && !BLOCK_SET.has('Gold Block')
    && ITEM_SET.has('Gold Coin') && !ITEM_SET.has('Gold coin'));
}

console.log('\n[13] Playground: type stripping, checks, snippets');
{
  const { stripTypes, compile } = await import('../tools/playground/transpile.js');
  const ts = [
    'interface Point { x: number; y: number }',
    'type Id = string;',
    'const origin: Point = { x: 0, y: 0 };',
    'function greet(playerId: Id, loud?: boolean): string { return loud ? "HI" : "hi"; }',
    'const add = (a: number, b: number): number => a + b;',
    'const casted = origin as Point;',
  ].join('\n');
  const stripped = stripTypes(ts).code;
  check('interfaces and aliases are removed', !/interface|type Id/.test(stripped));
  check('annotations are removed', !/: number|: string|: Point/.test(stripped));
  check('optional markers are removed', /greet\(playerId, loud\)/.test(stripped));
  check('object literals survive untouched', /\{ x: 0, y: 0 \}/.test(stripped));
  check('arrows survive the type strip', /\(a, b\) => a \+ b/.test(stripped));
  let ran = '';
  // eslint-disable-next-line no-new-func
  const runnable = new Function('out', `${stripped}\nout.push(greet("a", true), add(1, 2), casted.x);`);
  const out = [];
  runnable(out);
  ran = out.join(',');
  check('stripped code still runs', ran === 'HI,3,0', ran);

  const es5 = compile('const f = (a, b) => a + b; let name = `x${a}`;', { target: 'es5' }).code;
  check('es5 pass lowers arrows and template strings', !es5.includes('=>') && es5.includes('function'));

  const budget = compile('// ' + 'x'.repeat(16050), { target: 'es2020' });
  check('the 16,000 character budget is measured', budget.overBudget === true && budget.chars > 16000);

  const { analyze } = await import('../tools/playground/analyze.js');
  const bad = analyze([
    'tick = (ms) => {',
    '  api.setBlockk(0, 0, 0, "Block of Gold");',
    '  api.playSound(myId, "nope", 1, 1);',
    '  api.giveItem(myId, "Gold coin", 1);',
    '  api.playParticleEffect({ texture: "sparkle", pos1: [0, 0, 0] });',
    '};',
    'onPlayerJion = (playerId) => { api.sendMessage(playerId, "hi", {}, 1); };',
  ].join('\n'));
  const errors = bad.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.message).join(' | ');
  check('an invented api method is an error', /setBlockk is not a Bloxd API method/.test(errors));
  check('a wrong sound name is an error', /"nope" is not a Bloxd sound name/.test(errors));
  check('a wrong item name is an error', /"Gold coin" is not a Bloxd item name/.test(errors));
  check('a wrong particle texture is an error', /"sparkle" is not a particle texture/.test(errors));
  check('an invented callback is an error', /onPlayerJion is not a Bloxd callback/.test(errors));
  check('too many arguments is an error', /takes 3 arguments, got 4/.test(errors));
  check('myId is warned about in world code', bad.issues.some((issue) => issue.severity === 'warn' && /myId/.test(issue.message)));
  check('myId is accepted inside a code block', analyze('api.playSound(myId, "bd", 1, 1);', { context: 'block' }).issues.length === 0);

  const clean = analyze('onPlayerJoin = (playerId) => {\n  api.sendMessage(playerId, "hi");\n};');
  check('a clean script has no issues', clean.issues.length === 0, JSON.stringify(clean.issues));

  const { SNIPPETS } = await import('../tools/snippets/snippets.js');
  let snippetIssues = [];
  for (const snippet of SNIPPETS) {
    const values = Object.fromEntries(snippet.fields.map((field) => [field.key, field.value]));
    snippetIssues = snippetIssues.concat(analyze(snippet.code(values)).issues.map((issue) => `${snippet.id}: ${issue.message}`));
  }
  check('all 8 snippets pass the analyser', SNIPPETS.length === 8 && snippetIssues.length === 0, snippetIssues.join(' | '));
  check('no snippet registers a callback like a function', SNIPPETS.every((snippet) => !/\bonPlayerJoin\(/.test(snippet.code({}))));

  const { generateCode, PRESETS } = await import('../tools/particles/particles.js');
  const particleCode = generateCode(PRESETS[0].build(), { target: 'world' }).code;
  check('particle code passes the analyser', analyze(particleCode).issues.length === 0);
  const { PARTICLE_TEXTURES } = await import('../assets/bloxd-api.js');
  const usedTextures = [...particleCode.matchAll(/texture: "([^"]+)"/g)].map((match) => match[1]);
  check('particle textures come from the documented list',
    usedTextures.length > 0 && usedTextures.every((name) => PARTICLE_TEXTURES.includes(name)),
    usedTextures.join(','));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

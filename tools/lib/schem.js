/* .bloxdschem writer — shared by the image and voxel tools.
 *
 * Byte layout (validated by the replay extractor's exporter):
 *   [5,0,0,0]  zigzag name  zigzag pos[3]  zigzag size[3]
 *   zigzag chunkCount  { zigzag cx,cy,cz  zigzag byteLen  rleBytes }*
 *   zigzag 0  [zigzag blockDataCount + items]  6x zigzag 0
 * Chunk block order: x*1024 + y*32 + z (32³ cells).
 * RLE: varint(run) + varint(id) pairs summing to 32768.
 */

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

function varintBytes(v) {
  const out = [];
  do {
    const c = v % 128;
    v = Math.floor(v / 128);
    out.push(c | (v ? 128 : 0));
  } while (v);
  return out;
}

/** RLE-pack a 32768-cell chunk (Uint32Array/Uint16Array of block ids). */
export function packChunk(cells) {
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

/**
 * Encode a schematic.
 * @param {{ name: string, size: [number,number,number],
 *           chunks: Array<{pos:[number,number,number], blocks: ArrayLike<number>}>,
 *           blockdatas?: Array<{pos:[number,number,number], data:string}> }} json
 * @returns {Uint8Array}
 */
export function writeBloxdschem(json) {
  const out = [new Uint8Array([5, 0, 0, 0])];
  const nameBytes = new TextEncoder().encode(json.name || 'schematic');
  out.push(zigzag32(nameBytes.length), nameBytes);
  const pos = json.pos || [0, 0, 0];
  out.push(zigzag32(pos[0]), zigzag32(pos[1]), zigzag32(pos[2]));
  out.push(zigzag32(json.size[0]), zigzag32(json.size[1]), zigzag32(json.size[2]));
  out.push(zigzag32(json.chunks.length));
  for (const c of json.chunks) {
    const packed = packChunk(c.blocks);
    out.push(zigzag32(c.pos[0]), zigzag32(c.pos[1]), zigzag32(c.pos[2]));
    out.push(zigzag32(packed.length), packed);
  }
  out.push(zigzag32(0));

  const blockdatas = json.blockdatas || [];
  if (blockdatas.length) {
    out.push(zigzag32(blockdatas.length));
    for (const bd of blockdatas) {
      const bytes = new TextEncoder().encode(bd.data);
      out.push(zigzag32(bd.pos[0]), zigzag32(bd.pos[1]), zigzag32(bd.pos[2]));
      out.push(zigzag32(bytes.length), bytes);
    }
  }
  for (let i = 0; i < 6; i++) out.push(zigzag32(0));

  return concat(out);
}

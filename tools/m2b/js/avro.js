// Minimal Avro binary codec for the Bloxd.io .bloxdschem "Schematic" record.
//
// The format is a single record written in field order:
//   headers  fixed(4)   — usually \0\0\0\0 (schema v0) or \1\0\0\0 (schema v1/v2)
//   name     string
//   x, y, z  int
//   sizeX, sizeY, sizeZ int
//   chunks   array<record{x:int, y:int, z:int, blocks:bytes}>
// and optionally (schema v1+):
//   blockdatas array<record{blockX:int, blockY:int, blockZ:int, blockdataStr:string}>
//   globalX, globalY, globalZ int
// plus trailing bytes some writers append (ignored on read).

import { readZigzag, writeZigzag } from './util.js';

class ByteReader {
  constructor(bytes) { this.buf = bytes; this.i = 0; }
  u8() {
    if (this.i >= this.buf.length) throw new Error('Unexpected end of .bloxdschem data');
    return this.buf[this.i++];
  }
  int() { return readZigzag(this); }
  string() {
    const len = this.int();
    if (len < 0 || this.i + len > this.buf.length) throw new Error('Invalid string length in .bloxdschem');
    const s = new TextDecoder().decode(this.buf.subarray(this.i, this.i + len));
    this.i += len;
    return s;
  }
  fixed(n) {
    if (this.i + n > this.buf.length) throw new Error('Unexpected end of fixed data');
    const b = this.buf.subarray(this.i, this.i + n);
    this.i += n;
    return b;
  }
  bytes() {
    const len = this.int();
    return this.fixed(len);
  }
  array(itemReader) {
    const out = [];
    for (;;) {
      const count = this.int();
      if (count === 0) break;
      if (count < 0) { this.int(); continue; } // block-count encoding
      for (let i = 0; i < count; i++) out.push(itemReader(this));
    }
    return out;
  }
}

/**
 * Parse a .bloxdschem buffer.
 * @returns {{ name: string, pos: number[], size: number[], chunks: Array, blockdatas: Array, globalPos: number[], headers: Uint8Array }}
 */
export function parseBloxdschem(bytes) {
  // Try with the 4-byte headers prefix first (game/M2B output), then without
  // (older writers whose schema had no headers field).
  for (const withHeaders of [true, false]) {
    try {
      return tryParse(bytes, withHeaders);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error('Unrecognized .bloxdschem data');
}
let lastError = null;

function tryParse(bytes, withHeaders) {
  const r = new ByteReader(bytes);
  const headers = withHeaders ? r.fixed(4) : new Uint8Array(0);
  const name = r.string();
  const x = r.int(), y = r.int(), z = r.int();
  const sizeX = r.int(), sizeY = r.int(), sizeZ = r.int();
  if (!(sizeX >= 0 && sizeY >= 0 && sizeZ >= 0) || sizeX > 1e7 || sizeY > 1e7 || sizeZ > 1e7) {
    throw new Error('Implausible schematic size');
  }
  const chunks = r.array((rr) => {
    const cx = rr.int(), cy = rr.int(), cz = rr.int();
    const blocks = rr.bytes();
    return { pos: [cx, cy, cz], blocks };
  });

  // Optional schema-v1 tail: blockdatas + global position. Best effort —
  // anything that doesn't decode cleanly is treated as trailing metadata.
  let blockdatas = [];
  let globalPos = [0, 0, 0];
  let start = r.i;
  try {
    blockdatas = r.array((rr) => ({
      pos: [rr.int(), rr.int(), rr.int()],
      data: rr.string(),
    }));
    globalPos = [r.int(), r.int(), r.int()];
    if (blockdatas.length > 1e6) throw new Error('too many blockdatas');
  } catch {
    r.i = start;
    blockdatas = [];
    globalPos = [0, 0, 0];
  }

  return {
    headers,
    name,
    pos: [x, y, z],
    size: [sizeX, sizeY, sizeZ],
    chunks,
    blockdatas,
    globalPos,
  };
}

/**
 * Encode a schematic as .bloxdschem (schema v0: headers \0\0\0\0).
 * @param {{ name: string, pos: number[], size: number[], chunks: Array<{pos:number[], blocks:Uint8Array}> }} json
 *   `blocks` must already be RLE-encoded bytes (see util.js rleEncode).
 * @returns {Uint8Array}
 */
export function writeBloxdschem(json) {
  const out = [];
  // headers: fixed(4) default \0\0\0\0 — written explicitly, matching avsc's
  // default-filling behaviour in the original tool.
  out.push(0, 0, 0, 0);
  pushString(out, json.name ?? 'Unnamed');
  const [x, y, z] = json.pos ?? [0, 0, 0];
  const [sizeX, sizeY, sizeZ] = json.size ?? [0, 0, 0];
  writeZigzag(x, out); writeZigzag(y, out); writeZigzag(z, out);
  writeZigzag(sizeX, out); writeZigzag(sizeY, out); writeZigzag(sizeZ, out);
  // chunks array
  writeZigzag(json.chunks.length, out);
  for (const chunk of json.chunks) {
    writeZigzag(chunk.pos[0], out);
    writeZigzag(chunk.pos[1], out);
    writeZigzag(chunk.pos[2], out);
    const blocks = chunk.blocks; // Uint8Array of RLE bytes
    writeZigzag(blocks.length, out);
    for (const b of blocks) out.push(b);
  }
  writeZigzag(0, out); // array terminator
  return new Uint8Array(out);
}

function pushString(out, s) {
  const b = new TextEncoder().encode(s);
  writeZigzag(b.length, out);
  for (const byte of b) out.push(byte);
}

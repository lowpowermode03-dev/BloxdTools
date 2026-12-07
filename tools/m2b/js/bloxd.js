// .bloxdschem read/write — Avro container + per-chunk run-length encoding,
// including Bloxd.io's 100-chunk-per-file split (up to 200 chunks per slice
// grid as in the original tool).

import { parseBloxdschem as avroParse, writeBloxdschem as avroWrite } from './avro.js';
import { rleDecode, rleEncode } from './util.js';

/**
 * Parse .bloxdschem bytes into the working JSON shape:
 * { name, pos, size, chunks: [{ pos:[x,y,z], blocks: number[32768] }] }
 */
export function parseBloxdschem(bytes) {
  const avro = avroParse(bytes);
  return {
    name: avro.name,
    pos: avro.pos,
    size: avro.size,
    chunks: avro.chunks.map((c) => ({
      pos: c.pos,
      blocks: rleDecode(c.blocks),
    })),
    blockdatas: avro.blockdatas,
    globalPos: avro.globalPos,
  };
}

/**
 * Split a schematic into game-limit-sized parts and encode each as
 * .bloxdschem bytes. Returns { parts: [{ name, bytes }], sliceSize }.
 *
 * Bloxd.io caps schematics around 100 chunks, so wide builds are sliced
 * along X; each part reports how far along X it belongs (encoded in its
 * sizeX and, in filenames, the caller's offset).
 */
export function writeBloxdschemParts(json, { chunkLimit = 200 } = {}) {
  const zySize = Math.ceil(json.size[1] / 32) * Math.ceil(json.size[2] / 32);
  const sliceSize = Math.max(1, Math.min(
    Math.floor(chunkLimit / Math.max(1, zySize)),
    Math.ceil(json.size[0] / 32),
  ));

  const chunks = json.chunks;
  const parts = [];
  let currOffset = 0; // in chunk-x units

  for (let start = 0; start < chunks.length; start += zySize * sliceSize) {
    const slice = chunks.slice(start, start + zySize * sliceSize);
    if (!slice.length) break;
    // Rebase chunk X so each part is self-contained at x = 0..
    const rebased = slice.map((c) => ({ pos: [c.pos[0] - currOffset, c.pos[1], c.pos[2]], blocks: c.blocks }));
    const sizeX = Math.min(json.size[0] - currOffset * 32, sliceSize * 32);
    const part = {
      name: json.name,
      pos: [0, 0, 0],
      size: [Math.max(0, sizeX), json.size[1], json.size[2]],
      chunks: rebased,
    };
    parts.push({
      name: json.name,
      bytes: avroWrite({
        name: part.name,
        pos: part.pos,
        size: part.size,
        chunks: part.chunks.map((c) => ({ pos: c.pos, blocks: rleEncode(c.blocks) })),
      }),
    });
    currOffset += sliceSize;
  }

  return { parts, sliceSize: sliceSize * 32 };
}

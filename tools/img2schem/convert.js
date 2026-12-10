/* Image → schematic conversion — pure logic, no DOM.
 *
 * Takes RGBA pixel data, quantizes it to the block palette (optional
 * Floyd–Steinberg dithering), and packs the result into .bloxdschem
 * chunk arrays / file bytes.
 */

import { PALETTE } from '../../assets/palette.js';

/** Nearest palette color, weighted RGB (redmean) distance. */
export function nearestIndex(r, g, b, palette = PALETTE) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const [pr, pg, pb] = palette[i].rgb;
    const dr = r - pr;
    const dg = g - pg;
    const db = b - pb;
    const avg = (r + pr) >> 1;
    const d = (2 + avg / 256) * dr * dr + 4 * dg * dg + (2 + (255 - avg) / 256) * db * db;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * Quantize RGBA pixels to palette indices.
 * @param {Uint8ClampedArray} rgba pixel data (w*h*4)
 * @param {number} w @param {number} h
 * @param {{ dither?: boolean, alphaThreshold?: number, fillAir?: boolean }} opts
 *   alphaThreshold — pixels with alpha below this become air (id 0) when fillAir,
 *   otherwise their RGB is quantized as-is.
 * @returns {{ indices: Int32Array, ids: Uint16Array }}
 */
export function quantize(rgba, w, h, opts = {}) {
  const { dither = false, alphaThreshold = 128, fillAir = true } = opts;
  const indices = new Int32Array(w * h);
  const ids = new Uint16Array(w * h);

  // float working buffer for error diffusion
  const buf = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    buf[i * 3] = rgba[i * 4];
    buf[i * 3 + 1] = rgba[i * 4 + 1];
    buf[i * 3 + 2] = rgba[i * 4 + 2];
  }

  const alphaOf = i => rgba[i * 4 + 3];

  const snap = i => {
    if (fillAir && alphaOf(i) < alphaThreshold) {
      indices[i] = -1;
      ids[i] = 0;
      return;
    }
    const r = Math.max(0, Math.min(255, Math.round(buf[i * 3])));
    const g = Math.max(0, Math.min(255, Math.round(buf[i * 3 + 1])));
    const b = Math.max(0, Math.min(255, Math.round(buf[i * 3 + 2])));
    const pi = nearestIndex(r, g, b);
    indices[i] = pi;
    ids[i] = PALETTE[pi].id;
  };

  const spread = (i, er, eg, eb) => {
    if (i < 0 || i >= w * h) return;
    buf[i * 3] += er;
    buf[i * 3 + 1] += eg;
    buf[i * 3 + 2] += eb;
  };

  if (!dither) {
    for (let i = 0; i < w * h; i++) snap(i);
    return { indices, ids };
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (fillAir && alphaOf(i) < alphaThreshold) {
        indices[i] = -1;
        ids[i] = 0;
        continue;
      }
      const r = Math.max(0, Math.min(255, Math.round(buf[i * 3])));
      const g = Math.max(0, Math.min(255, Math.round(buf[i * 3 + 1])));
      const b = Math.max(0, Math.min(255, Math.round(buf[i * 3 + 2])));
      const pi = nearestIndex(r, g, b);
      indices[i] = pi;
      ids[i] = PALETTE[pi].id;
      const [pr, pg, pb] = PALETTE[pi].rgb;
      const er = r - pr;
      const eg = g - pg;
      const eb = b - pb;
      if (x + 1 < w) spread(i + 1, er * 7 / 16, eg * 7 / 16, eb * 7 / 16);
      if (x > 0) spread(i + w - 1, er * 3 / 16, eg * 3 / 16, eb * 3 / 16);
      spread(i + w, er * 5 / 16, eg * 5 / 16, eb * 5 / 16);
      if (x + 1 < w) spread(i + w + 1, er / 16, eg / 16, eb / 16);
    }
  }
  return { indices, ids };
}

/**
 * Pack a flat (single-layer) id map into chunk arrays.
 * Chunk order: x*1024 + z for y = 0.
 * @returns {Array<{pos:[number,number,number], blocks: Uint32Array}>}
 */
export function flatChunks(ids, w, h) {
  const cx = Math.ceil(w / 32);
  const cz = Math.ceil(h / 32);
  const chunks = [];
  for (let x = 0; x < cx; x++) {
    for (let z = 0; z < cz; z++) {
      const blocks = new Uint32Array(32768);
      for (let lx = 0; lx < 32; lx++) {
        const gx = x * 32 + lx;
        if (gx >= w) break;
        for (let lz = 0; lz < 32; lz++) {
          const gz = z * 32 + lz;
          if (gz >= h) break;
          blocks[lx * 1024 + lz] = ids[gz * w + gx];
        }
      }
      chunks.push({ pos: [x, 0, z], blocks });
    }
  }
  return chunks;
}

/**
 * Split flat chunks into game-sized parts (≤200 chunks each), slicing
 * along X. Returns [{ suffix, size, chunks }] with chunk X rebased per part.
 */
export function splitFlatParts(chunks, w, h, chunkLimit = 200) {
  const rowsZ = Math.max(1, Math.ceil(h / 32));
  const perPart = Math.max(1, Math.floor(chunkLimit / rowsZ));
  const maxX = Math.max(...chunks.map(c => c.pos[0]));
  const parts = [];
  for (let start = 0; start <= maxX; start += perPart) {
    const slice = chunks.filter(c => c.pos[0] >= start && c.pos[0] < start + perPart);
    if (!slice.length) continue;
    const sizeX = Math.min(w - start * 32, perPart * 32);
    parts.push({
      suffix: parts.length ? `_part${parts.length + 1}` : '',
      size: [sizeX, 1, h],
      chunks: slice.map(c => ({ pos: [c.pos[0] - start, 0, c.pos[2]], blocks: c.blocks })),
    });
    if (start + perPart > maxX) break;
  }
  return parts;
}

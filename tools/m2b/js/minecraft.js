// Minecraft schematic readers/writer: Sponge .schem (v1/v2/v3), MCEdit
// .schematic, and Litematica .litematic — plus the .schem writer.
//
// Canonical internal shape (all three readers produce it):
//   { size: [W,H,L], blocks: number[] (palette indices), palette: string[] }
// Block order is Sponge order: x fastest, then z, then y.

import { T, TAG, parseNBT, writeNBT } from './nbt.js';
import { decompress, decodeVarintArray, encodeVarint } from './util.js';
import { mcNumToStr } from './convert.js';

async function parseNBTAsync(buffer) {
  const bytes = await decompress(toBytes(buffer));
  return parseNBT(bytes);
}

function toBytes(buffer) {
  return buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
}

function flipPalette(paletteMap) {
  const arr = [];
  for (const key of Object.keys(paletteMap)) {
    arr[paletteMap[key]] = key;
  }
  return arr;
}

/** Sponge .schem (Version 1/2 use BlockData, Version 3 uses Blocks.Data) */
export async function parseSchem(buffer) {
  const { value: root } = await parseNBTAsync(buffer);
  const schem = root.Schematic ?? root;
  const size = [schem.Width, schem.Height, schem.Length];
  if (!size.every((n) => typeof n === 'number' && n >= 0)) {
    throw new Error('Not a Sponge schematic (missing Width/Height/Length)');
  }

  let rawBlocks, paletteMap;
  switch (schem.Version) {
    case 1:
    case 2:
      rawBlocks = schem.BlockData;
      paletteMap = schem.Palette;
      break;
    case 3:
      rawBlocks = schem.Blocks.Data;
      paletteMap = schem.Blocks.Palette;
      break;
    default:
      throw new Error(`Unsupported schematic version: ${schem.Version}`);
  }
  if (!rawBlocks || !paletteMap) throw new Error('Sponge schematic is missing block data');

  return {
    size,
    blocks: decodeVarintArray(toBytes(rawBlocks)),
    palette: flipPalette(paletteMap),
  };
}

/** Litematica .litematic (gzip NBT with packed region block states) */
export async function parseLitematic(buffer) {
  const { value: root } = await parseNBTAsync(buffer);
  const size = root.Metadata?.EnclosingSize;
  if (!size) throw new Error('Not a litematic (missing Metadata.EnclosingSize)');
  const json = {
    size: [size.x, size.y, size.z],
    blocks: new Array(size.x * size.y * size.z).fill(0),
    palette: [],
  };

  const posToIdx = (pos, dims) => pos[1] * dims[0] * dims[2] + pos[2] * dims[0] + pos[0];

  for (const region of Object.values(root.Regions ?? {})) {
    const rSize = [region.Size.x, region.Size.y, region.Size.z];
    const absSize = rSize.map(Math.abs);
    // Negative extents mean Position is the far corner; normalise to min corner.
    const min = rSize.map((s, i) => (s < 0 ? region.Position[['x', 'y', 'z'][i]] + s + 1 : region.Position[['x', 'y', 'z'][i]]));

    const palette = region.BlockStatePalette;
    const blockStates = region.BlockStates ?? [];

    // Region palette index → global palette index
    const pIdxConversion = {};
    for (let i = 0; i < palette.length; i++) {
      const block = palette[i];
      let id = block.Name;
      if (block.Properties) {
        let attrStr = '[';
        for (const key in block.Properties) attrStr += `${key}=${block.Properties[key]},`;
        id += (attrStr + ']').replace(/\,(?=\])|\[\]/g, '');
      }
      const existing = json.palette.indexOf(id);
      pIdxConversion[i] = existing !== -1 ? existing : json.palette.push(id) - 1;
    }

    const bits = Math.max(2, Math.ceil(Math.log2(palette.length)));
    const mask = (1n << BigInt(bits)) - 1n;
    const readPaletteIdx = (index) => {
      const startOffset = index * bits;
      const startIdx = startOffset >>> 6;
      const endIdx = ((index + 1) * bits - 1) >>> 6;
      const startBitOffset = BigInt(startOffset & 63);
      const readLong = (i) => BigInt.asUintN(64, blockStates[i] ?? 0n);
      let value = readLong(startIdx) >> startBitOffset;
      if (startIdx !== endIdx) {
        value |= readLong(endIdx) << BigInt(64 - Number(startBitOffset));
      }
      return Number(value & mask);
    };

    for (let y = 0; y < absSize[1]; y++) {
      for (let z = 0; z < absSize[2]; z++) {
        for (let x = 0; x < absSize[0]; x++) {
          const regionIdx = posToIdx([x, y, z], absSize);
          const paletteIdx = readPaletteIdx(regionIdx);
          const idx = posToIdx([min[0] + x, min[1] + y, min[2] + z], json.size);
          json.blocks[idx] = pIdxConversion[paletteIdx];
        }
      }
    }
  }

  return json;
}

/** MCEdit classic .schematic (numeric id + data bytes) */
export async function parseSchematic(buffer) {
  const { value: root } = await parseNBTAsync(buffer);
  const schem = root.Schematic ?? root;
  if (!schem.Blocks || !schem.Width) {
    // Some .schematic files are actually Sponge format
    if (schem.BlockData) return parseSchem(buffer);
    throw new Error('Not a classic .schematic');
  }
  const size = [schem.Width, schem.Height, schem.Length];
  const palette = ['minecraft:air'];
  const paletteIndex = new Map([['minecraft:air', 0]]);
  const blocks = new Array(schem.Blocks.length);
  const data = schem.Data ?? new Array(schem.Blocks.length).fill(0);

  for (let i = 0; i < schem.Blocks.length; i++) {
    let id = schem.Blocks[i];
    const d = data[i] ?? 0;
    if (!id) { blocks[i] = 0; continue; }
    if (id < 0) id += 256;
    const str = mcNumToStr(id, d);
    let pi = paletteIndex.get(str);
    if (pi === undefined) {
      pi = palette.push(str) - 1;
      paletteIndex.set(str, pi);
    }
    blocks[i] = pi;
  }

  return { size, blocks, palette };
}

/**
 * Write a canonical schematic as an uncompressed Sponge v2 .schem.
 * BlockEntities is an empty list — Bloxd block-data strings have no Minecraft
 * equivalent and are intentionally not fabricated.
 */
export function writeMinecraft(json) {
  const [w, h, l] = json.size;
  const varints = [];
  for (const idx of json.blocks) encodeVarint(idx, varints);

  const paletteObj = {};
  json.palette.forEach((name, i) => { paletteObj[name] = T.int(i); });

  return writeNBT({
    name: 'Schematic',
    value: {
      BlockData: T.byteArray(varints),
      BlockEntities: T.emptyList(TAG.Compound),
      Width: T.short(w),
      Height: T.short(h),
      Length: T.short(l),
      Palette: T.compoundVal(paletteObj),
      PaletteMax: T.int(json.palette.length),
      Version: T.int(2),
      DataVersion: T.int(3463), // Java 1.20
    },
  });
}

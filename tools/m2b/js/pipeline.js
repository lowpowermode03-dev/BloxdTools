// Conversion pipelines: Minecraft JSON ↔ Bloxd JSON, plus the file-level
// round trips (bytes in → bytes out).

import { parseBloxdschem, writeBloxdschemParts } from './bloxd.js';
import { parseSchem, parseLitematic, parseSchematic, writeMinecraft } from './minecraft.js';
import { mcToBloxdId, bloxdToMcId } from './convert.js';

const CHUNK = 32;

function posToIdxBloxd(pos, size) {
  return pos[0] * size[1] * size[2] + pos[1] * size[2] + pos[2];
}

/** Canonical MC order index → [x,y,z] with Bloxd's mirrored Z axis. */
function idxToPos(idx, size) {
  const [W, , L] = size;
  const x = idx % W;
  const y = Math.floor(idx / (W * L));
  const z = L - 1 - (Math.floor(idx / W) % L);
  return [x, y, z];
}

/**
 * Minecraft canonical JSON → Bloxd JSON (chunks of 32³).
 * Bloxd schematics mirror Minecraft's Z axis; conversions compensate so round trips hold.
 */
export function mcJSONToBloxd(mcJson, name = 'New Schematic') {
  const bloxdJson = { name, pos: [0, 0, 0], size: [...mcJson.size], chunks: [] };

  // Convert palette values (strings) to Bloxd ids
  const palette = mcJson.palette.map((entry) => mcToBloxdId(entry));

  const { size } = mcJson;
  const chunksSize = size.map((axis) => Math.ceil(axis / CHUNK));

  for (let chunkX = 0; chunkX < chunksSize[0]; chunkX++) {
    for (let chunkY = 0; chunkY < chunksSize[1]; chunkY++) {
      for (let chunkZ = 0; chunkZ < chunksSize[2]; chunkZ++) {
        bloxdJson.chunks.push({
          pos: [chunkX, chunkY, chunkZ],
          blocks: new Array(CHUNK * CHUNK * CHUNK).fill(0),
        });
      }
    }
  }

  let blockI = 0;
  const total = mcJson.blocks.length;
  while (blockI < total) {
    const pos = idxToPos(blockI, size);
    const chunkLocalPos = pos.map((axis) => axis % CHUNK);
    const chunkLocalI = posToIdxBloxd(chunkLocalPos, [CHUNK, CHUNK, CHUNK]);
    const chunkPos = pos.map((axis) => Math.floor(axis / CHUNK));
    const chunkI = posToIdxBloxd(chunkPos, chunksSize);
    const chunk = bloxdJson.chunks[chunkI];
    if (!chunk) break;

    // Runs of up to 32 blocks along +X, staying inside one chunk column
    const x = pos[0];
    const maxI = x + CHUNK > size[0] ? size[0] % CHUNK : CHUNK;
    const run = Math.min(maxI, size[0] - x);
    for (let i = 0; i < run && blockI < total; i++) {
      chunk.blocks[chunkLocalI + i * CHUNK * CHUNK] = palette[mcJson.blocks[blockI++]] ?? 2;
    }
    if (run === 0) break;
  }

  return bloxdJson;
}

/**
 * Bloxd JSON → Minecraft canonical JSON.
 *
 * Improvements over the original `b2m`:
 *  - uses the schematic's declared size instead of padding to the chunk grid,
 *  - mirrors Z back so MC → Bloxd → MC round trips are identity,
 *  - unknown Bloxd ids fall back to dirt instead of crashing.
 */
export function bloxdJSONtoMc(bloxdJson) {
  const [W, H, L] = bloxdJson.size;
  const total = W * H * L;
  const mcBlocks = new Array(total).fill(-1);
  const palette = [];
  const paletteIndex = new Map();

  const indexOf = (mcId) => {
    let pi = paletteIndex.get(mcId);
    if (pi === undefined) {
      pi = palette.push(mcId) - 1;
      paletteIndex.set(mcId, pi);
    }
    return pi;
  };
  indexOf('minecraft:air'); // air is always palette 0 (blocks default to it)

  for (const chunk of bloxdJson.chunks) {
    const [cx, cy, cz] = chunk.pos;
    for (let lx = 0; lx < CHUNK; lx++) {
      for (let ly = 0; ly < CHUNK; ly++) {
        for (let lz = 0; lz < CHUNK; lz++) {
          const bx = cx * CHUNK + lx;
          const by = cy * CHUNK + ly;
          const bz = cz * CHUNK + lz;
          if (bx >= W || by >= H || bz >= L) continue; // partial edge chunks
          const mcId = bloxdToMcId(chunk.blocks[lx * CHUNK * CHUNK + ly * CHUNK + lz]);
          const x = bx, y = by, z = L - 1 - bz; // undo the Z mirror
          mcBlocks[x + z * W + y * W * L] = indexOf(mcId);
        }
      }
    }
  }

  for (let i = 0; i < total; i++) if (mcBlocks[i] === -1) mcBlocks[i] = 0;
  return { size: [W, H, L], blocks: mcBlocks, palette };
}

// ---------- file-level entry points ----------

/** Detect format from filename/bytes and parse into canonical MC JSON. */
export async function parseMinecraftFile(bytes, filename) {
  const ext = (filename.split('.').pop() ?? '').toLowerCase();
  if (ext === 'litematic') return parseLitematic(bytes);
  if (ext === 'schematic') return parseSchematic(bytes);
  if (ext === 'schem') return parseSchem(bytes);
  // fall back to sniffing
  try { return await parseSchem(bytes); } catch {}
  try { return await parseLitematic(bytes); } catch {}
  try { return await parseSchematic(bytes); } catch {}
  throw new Error(`Unrecognized schematic format: ${filename}`);
}

/** Minecraft file → list of .bloxdschem parts (split at the game chunk limit). */
export async function mcFileToBloxd(bytes, filename) {
  const base = filename.replace(/\.[^.]+$/, '');
  const mcJson = await parseMinecraftFile(bytes, filename);
  const bloxdJson = mcJSONToBloxd(mcJson, base);
  const { parts, sliceSize } = writeBloxdschemParts(bloxdJson);
  return { parts, sliceSize, mcJson, bloxdJson };
}

/** .bloxdschem bytes → Minecraft .schem bytes. */
export function bloxdFileToMc(bytes, filename) {
  const base = filename.replace(/\.[^.]+$/, '');
  const bloxdJson = parseBloxdschem(bytes);
  const mcJson = bloxdJSONtoMc(bloxdJson);
  const schem = writeMinecraft(mcJson);
  return { schem, mcJson, bloxdJson, base };
}

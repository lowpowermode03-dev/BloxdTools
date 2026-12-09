# BloxdTools

**BloxdTools** is a free, browser-based toolbox for [Bloxd.io](https://bloxd.io) creators —
a small suite of tools that each run entirely in your browser: a **Schematic Converter**
(Minecraft ⇄ Bloxd), a **Bloxd Replay Extractor**, a **Map Painter** and a **Block
Explorer**, plus coordinate and material calculators, an **Image → Schematic** converter
and a **3D Voxel Studio**. Everything is client-side: no servers, no uploads, no build step.

## Tools

### ⚒ Schematic Converter — `tools/m2b/`

- **Minecraft → Bloxd:** Sponge `.schem` (v1–v3), MCEdit `.schematic`, Litematica
  `.litematic` → `.bloxdschem`
- **Bloxd → Minecraft:** `.bloxdschem` → Sponge `.schem` (Java 1.20 / DataVersion 3463)
- Automatic format detection, drag & drop, conversion report (palette, chunks, dirt
  fallbacks, timing)
- Builds over Bloxd's chunk limit are split into multiple `.bloxdschem` files in a
  `.zip`, with an `-x<N>` X-offset suffix in each part name
- Zero dependencies: hand-rolled NBT, Avro, LEB128/RLE and ZIP codecs (`tools/m2b/js/`)

Behaviour notes:

- Bloxd → Minecraft → Bloxd round trips are **identity** (Z is mirrored on the way out
  and un-mirrored on the way back)
- Declared schematic sizes are preserved exactly (no padding to the 32-block chunk grid)
- Split parts report their true remaining width
- Unknown Bloxd ids fall back to dirt instead of crashing

### 🎬 Bloxd Replay Extractor — `tools/replay/`

An in-browser decoder and viewer for `.bloxdreplay` recordings (version 9). Tabs for:

- **Terrain** — rebuild the recorded world (chunk adds/removes and every block edit in
  tick order) and export it as `.bloxdschem` parts in a `.zip`, with air-gap padding so
  the parts paste cleanly and code-board text repaired for re-use
- **Players** — positions, rotation, speed, held item, pose, plus expandable armour and
  cosmetics
- **Meshes / Spawners / Chests** — mesh entity records, spawn orbs and unopened loot
  chests with their positions
- **Mobs** — recorded mob entities with type, variation, position and scale
- **Blocks** — per-block tally of the final terrain
- **Raw JSON** — the complete decoded replay as one JSON file

The decoder (`tools/replay/decoder.js`) is written from scratch: container unpacking
(ChaCha20 + deflate), Avro binary reading and the replay data model. Block names come
from `tools/replay/block-names.js`.

### 🧱 Map Painter — `tools/painter/`

Layer-by-layer schematic editor that runs entirely in the browser:

- Paint with a searchable block palette (the converter's own mapping tables)
- Brush / eraser / fill, undo, layer jump (`[` `]`), chunk guides
- Import an existing `.bloxdschem`, edit it, export it back (auto multi-part `.zip`
  over the chunk limit, via the converter's own writer)

### 🧩 Block Explorer — `tools/blocks/`

Searchable table of every Bloxd.io block id with its name and Minecraft equivalent —
straight from the converter's mapping tables (2,090 ids).

### Image → Schematic — `tools/img2schem/`

Convert PNG/JPG images to flat Bloxd block art with an 81-block color palette,
optional Floyd–Steinberg dithering, transparency handling, and automatic export
splitting. Block colors are approximations, not texture samples.

### Voxel Studio — `tools/voxel/`

A layer-based 32 × 32 × 32 block builder with an orthographic orbit camera, zoom,
undo/redo, local browser autosave, and `.bloxdschem` download. Layers above the
active editing layer are hidden. The palette is shared with the image converter.

### Calculators — `tools/coords/` and `tools/stack/`

Compare positions, measure distances, and find chunk coordinates. Estimate blocks,
stacks, inventories, and chests for solid boxes, hollow shells, walls, or platforms.

## Development

```bash
# serve the site locally
python3 -m http.server 8000

# run the test-suite
node tests/run-tests.mjs          # or: npm test
```

The suite runs **41 checks** over golden fixture data kept in `tests/fixtures/`
(parsing, rewriting, codecs, byte-parity, chunk splitting, round-trips, block mappings,
schematic writing and ZIP output).

Layout:

```
index.html               ← BloxdTools landing page (the toolbox)
assets/                  ← shared theme + logo
tools/m2b/               ← Schematic Converter (ES modules, no build)
tools/replay/            ← Bloxd Replay Extractor (decoder + viewer)
tools/painter/           ← Map Painter (layer editor)
tools/blocks/            ← Block Explorer (mapping tables UI)
tests/                   ← fixture data + test runner
.github/workflows/       ← CI: tests, then GitHub Pages deploy
```

*Unofficial fan project — not affiliated with the Bloxd.io developers.*

## Build update monitor

`tools/monitor/` displays the public build update report from the configured
Bloxd-Build-Monitor repository without executing its code. It refreshes every
five minutes while visible. GitHub API rate limits may delay checks.

`.github/workflows/build-updates.yml` polls every 15 minutes (GitHub schedules
can be delayed). It sends Discord messages only after the report changes;
the first successful run establishes a silent baseline. The webhook is held
in the `DISCORD_WEBHOOK_URL` GitHub Actions secret, never in browser code.
The workflow must be on the default branch for scheduled runs to activate.
Cached notification state prevents repeat posts; cache eviction resets the
baseline. Delivery and state saving are not transactional, so a runner failure
after delivery can cause a duplicate notification.

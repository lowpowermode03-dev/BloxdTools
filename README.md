# BloxdTools

**BloxdTools** is a free, browser-based toolbox for [Bloxd.io](https://bloxd.io) creators —
a suite of 37 tools that each run entirely in your browser: a **Schematic Converter**
(Minecraft ⇄ Bloxd), a **Bloxd Replay Extractor**, a **Map Painter** and a **Block
Explorer**, coordinate and material calculators, an **Image → Schematic** converter,
a **3D Voxel Studio**, a no-code **Shader Studio**, studios for **meshes, animation,
particles and music** that export code you can paste into a world, and a set of
planner, inspector and generator labs for build planning, schematic forensics,
texture reference and world-code snippets.
Build tools are client-side: no uploads or build step. Update notifications use a
private server endpoint.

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

An in-browser decoder and viewer for `.bloxdreplay` recordings (version 9).
The workspace has keyboard-accessible sidebar sections, a recorded-chunk footprint
map, real recording counters, searchable record tables, and clear load/error states.
Sections include:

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

### Shader Studio — `tools/shaders/`

Build a Bloxd shader pack without writing WGSL, against a live textured world.
Colour pickers and sliders drive a recipe — brightness and saturation, per-material
tints for leaves, soil, sand and stone, extra glow and pulsing, sun shadows and
light shafts, fog colour, water tint and waves, plant sway — and the studio writes
the API v5 hooks for you.

- **World preview** drawn with the real default-pack PNGs: grass, soil, sand,
  stone, logs, leaves, water, magma and flowers. Drag to orbit, scroll to zoom,
  double-click to reset, and switch Dawn / Midday / Sunset / Night to see the pack
  under different light. Shadows, fog, waves, sway and glow use the same maths the
  generator writes; *Compare* splits vanilla against your pack.
- **Presets** (Golden hour, Neon world, Crystal water, Dreamy, Desert heat) plus
  *Surprise me*, and recipe JSON export/import for sharing a look.
- **Inspector** with one tab per group, so a control is never more than a click
  away. Every knob maps to a line of the generated shader.
- **Generated WGSL** per file, copyable or downloadable, always starting from
  `bloxdDefaultSurface`/`bloxdDefaultLight`, never building engine structs by hand,
  and keeping vertex hooks inside `#ifndef BLOXD_STRICT`.
- **Download pack .zip** with `pack.json` (`apiVersion: 5`) and one file per pass,
  ready for Settings → Graphics → Shader Pack.

The generator (`generator.js`) is pure and covered by the Node suite: it only emits
the hooks a recipe changes and checks that every constant it references exists.
`preview.js` never compiles WGSL; it is an approximation for feedback.

### Mesh Studio — `tools/mesh/`

Build a Bloxd mesh entity out of parts and get the code that spawns it in world.
A part is a colour box, a real Bloxd block (any of the 158 blocks this site ships
textures for) or a person; parts can be grouped so a whole rig moves together.

- **A real 3D view.** Orbit with a drag, zoom with the wheel, middle-drag to pan.
  Parts are ray-picked, so clicking the model selects the part under the pointer.
  Selected parts get an outline and **move / turn / resize handles** drawn on the
  model itself — drag the red, green or blue axis to edit that axis only. *Snap*
  lands moves on 0.25 blocks, turns on 15° and sizes on 0.1.
- **An inspector that edits the model you see.** Look (name, colour, glow, block,
  pose, skin), Shape (size), Place (position and rotation) and Keys, each on its
  own fold. A number typed here is one undo step, exactly like a drag.
- **A timeline of every part.** A row per node, keys as diamonds, a playhead you
  can drag, per-key easing (smooth, steady, speed up, slow down, jump), timeline
  zoom and a loop switch. Editing a part that has keys writes a key at the
  playhead instead of moving the whole part — which is how an animation is built.
- **Undo, redo and shortcuts.** `Ctrl+Z` / `Ctrl+Y`, `Ctrl+D` duplicate,
  `Ctrl+S` save; `W` `E` `R` switch the handles, `K` keys the part, `Delete`
  removes it, `Shift+Delete` removes the key, arrows step the time and lift the
  part, `F` centres the view (on the selection when there is one), `?` opens the
  shortcut list. Double-click a row in the model tree to frame that part.
- **A stage you can quiet down.** The grid toggle clears the ground lines, zen
  mode hides both side rails for a full-width model, and the hints fade out once
  you start dragging.
- **Export three ways** — World Code, a code block, or World Code plus a callable
  function — at three precisions, with a live character and line meter against
  Bloxd's 16,000 / 500 limits.

Models autosave to this browser, save and open as JSON files, and *Share link*
puts the whole model in the URL so it can be sent to someone else. *Save* also
files the model under *Models* — a library kept in this browser, capped at 24
entries, with a thumbnail of each scene. The maths
(`assets/mesh-core.js`) stays pure and unit-tested: quaternions, easing, groups and
the generated code.

### Animation Studio — `tools/animation/`

The same builder with the timeline in front, for work that is meant to move. The
studio opens playing, so the model is shown at the current time while you scrub,
pose and key it.

- Scrub the ruler or drag the playhead, key a pose, then move the playhead and key
  the next one; each key stores position, rotation, size and how it is reached.
- The viewport shows the interpolated pose, so a loop can be checked before it
  ships, and the exported code runs the same curve.
- Loop, duration, easing and precision are all export options; the code block
  target bakes time 0 into the block's `thisPos`.

### Particle Studio — `tools/particles/`

Design a particle effect with one or more emitters and export the code that plays
it in game. Each emitter picks a Bloxd effect texture (flame, smoke, spark, glow,
bubble, heart, star, note), a shape (burst, ring, column, dome, disc), a rate,
count, lifetime, speed, size, gravity and a two-stop colour ramp.

- The 3D preview steps the same particles the exporter describes, so motion,
  spread and colour are visible while tuning; presets cover campfire, fountain,
  portal and sparkle.
- Export writes **one `api.playParticleEffect` call per particle** with
  `pos1 === pos2` and `manualEmitCount: 1`, which is what Bloxd needs for a
  precise burst, plus a `tick` driver that repeats the pattern.
- Every emitter is written with real gradient and blend fields, and the studio
  stops you before the file passes the world-code character limit.

### Music Studio — `tools/music/`

Write a tune on a piano roll and export it as Bloxd note sounds. Click a cell to
place a note, drag to paint runs, and pick one of the eight in-game instruments
(`harp_pling`, `bass`, `bassattack`, `sonarBeep`, `trumpetNote1`, `snare`, `hat`,
`bd`). The page plays the song back through Web Audio while you edit.

- Pitch becomes the playback rate — `rate = 2^((midi - 60) / 12)`, clamped to
  0.5–4 — so C4 is 1.0 and every octave doubles, exactly what
  `api.playSound(playerId, name, volume, rate)` expects.
- Tempo, bars and looping are song settings; the export writes `SONG`,
  `SONG_LEN`, `SONG_LOOP` and a `songPlay(playerId)` driver that schedules notes
  from a `tick`.
- Presets (including a short fanfare) double as readable examples of the format.

### Calculators — `tools/coords/` and `tools/stack/`

Compare positions, measure distances, and find chunk coordinates. Estimate blocks,
stacks, inventories, and chests for solid boxes, hollow shells, walls, or platforms.

### Planner labs — `tools/{volume,shapes,roofs,plan,heights,waypoints,ticks}/`

Seven pages for the questions that come up before you place a block. Build Volume
counts solid, hollow, wall and floor fills (with stacks and a hand-placement estimate);
Shape Lab writes layer maps for circles, spheres, cylinders, domes, pyramids and cones;
Roof Planner lays out every row of a gable, hip, shed or flat roof; Footprint Planner
sketches a site plan on a 32/64/96 grid and exports JSON; Heightmap Planner paints
terrain and exports the heightmap as PNG or JSON; Waypoints stores labelled coordinates
with a live distance readout; and Tick Clock converts between ticks, milliseconds and
seconds (20 ticks = 1 s).

### Code labs — `tools/{playground,reference,simulate,lint,snippets}/`

The code labs all read the same shipped reference (`assets/bloxd-api.js`): 252
`api` methods with their documented parameter names and return types, 84 callbacks,
443 sounds, 13 particle textures, 121 particle presets, 96 ingame icons, plus
`assets/bloxd-names.js` with 1,533 block names and 1,532 item names.

**World Code Playground** is the editor: it highlights the script, checks every
`api.*` call against the real method list, counts arguments, verifies sound, item,
block and particle-texture literals, flags callback names that are not Bloxd
callbacks and identifiers a callback never supplied, shows the real signature and
parameter docs under the caret, and strips TypeScript (annotations, interfaces,
generics, `as`) to plain JavaScript with an optional ES5 pass. **World Code
Reference** browses all of that data — signatures, params, sounds, textures,
particle presets, icons, blocks and items — with search, copy and deep links
(`#playSound`). **Tick Simulator** runs world code against
a mock `api` built from the same 252 methods: it allows only real call names, models
players, blocks, inventories, effects and sounds, fires the callbacks the script
assigned (`tick = (ms) => {}`, never `onTick(fn)`), drives `setTimeout` on a virtual
clock, honours breakpoints and records every call per tick with a fixed work weight.
Where the data comes from: the live client bundle (`bundles/bloxd.io/main.js` in
the public Bloxd build-monitor archive) is a 4 MB webpack build with mangled names,
so grepping it for `api.playSound` finds nothing; what it does tell us is the
capability inventory — 758 chunks including `blockFaceTable`, `blockIconDrawing`,
`blockModelIcons`, `meshWorkerLoader`, `defaultTexturePack`, `procGenWorker` and
`worldgenWorker`, plus one `clientGame-*` chunk per minigame. The callable surface
comes from the community API reference (Bloxdy/code-api, MIT) and the literal
unions are cross-checked against `bloxd.io.d.ts`. Textures in the Texture Browser
are the ones already unpacked into `assets/textures/`.

The reference data is generated, not typed by hand: `python3 scripts/gen-bloxd-api.py <code-api checkout>`
rewrites both files from the upstream markdown, and the test suite fails if the counts drift
(252 methods, 84 callbacks, 443 sounds, 1,533 block names, 1,532 item names).

**Code Lint** reads the script with a small tokenizer and flags loops nested inside
`tick`, `getPlayerIds()` called inside a loop, sound names that are not in the
443-name list, unknown callback assignments, and `setBlock` strings that are not in
the game's block table. **Snippet Vault** holds eight working fragments, each
checked against the same analyser before it ships.

### Inspector labs — `tools/{scheminfo,slices,textures,palette,notes,json}/`

Read-only pages. Schematic Inspector prints the header, size and palette of a
`.bloxdschem`; Layer Slicer cuts one into per-layer maps; Texture Browser shows all
158 block textures at 16×16; Palette Reader pulls the dominant colours out of an
image; Note Reference lists every note from C3 to C7 with its frequency and playback
rate (and a scale builder you can hear); Code Lint flags common world-code mistakes;
JSON Studio formats, minifies and validates large data blobs.

### Generator labs — `tools/{banner,pixelart,patterns,gradient,roulette,snippets}/`

Small studios that write the thing for you. Banner Maker sets 5×7 block letters and
exports a `.bloxdschem`; Pixel Canvas paints 2D art and converts it to a schematic;
Pattern Lab tiles a floor with checker, stripe, border, ring, weave, diagonal or seeded
noise and exports it; Gradient Lab ramps one block colour into another and writes the
row as a schematic; Build Roulette rolls a seeded build prompt; and Snippet Vault holds
the eight world-code fragments everyone rewrites (join chimes, tick timers, scoreboards)
with live fields.

## Development

```bash
# serve the site locally
python3 -m http.server 8000

# install server/test dependencies and run the test-suite
npm ci
npm test
```

The suite runs **253 Node checks** over golden fixture data kept in `tests/fixtures/`
(parsing, rewriting, codecs, byte-parity, chunk splitting, round-trips, block mappings,
schematic writing, ZIP output and the small-lab maths), plus a **220-check browser
smoke suite** (`node tests/browser-smoke.mjs`) that loads every page, checks it fits
desktop and mobile viewports, and exercises each lab's controls.

Layout:

```
index.html               ← BloxdTools landing page (the toolbox)
assets/                  ← shared theme, logo, lab sheet, palette + helper modules
tools/lib/               ← schematic writing helpers shared by the labs
tools/m2b/               ← Schematic Converter (ES modules, no build)
tools/replay/            ← Bloxd Replay Extractor (decoder + viewer)
tools/painter/           ← Map Painter (layer editor)
tools/blocks/            ← Block Explorer (mapping tables UI)
tools/shaders/           ← Shader Studio (recipe model, WGSL generator, preview)
tests/                   ← fixture data + test runner
.github/workflows/       ← CI: tests, then GitHub Pages deploy
```

*Unofficial fan project — not affiliated with the Bloxd.io developers.*

## Build update monitor

`tools/monitor/` displays public reports and a read-only, revision-pinned frontend
code browser for archived main files and JS/CSS chunks. It never executes archived
code. Large source files are fetched only on request, with an 8 MB viewer limit.

All tool index pages and the homepage load `assets/monitor-check.js`. Visible
visitors trigger `POST /api/build-monitor` every five minutes. No visitors means
no checks. The server reads only the fixed upstream report and never accepts
client-provided messages or webhook URLs. A private Vercel Blob file with conditional writes permits
one check globally per five minutes, including across serverless instances.
The first check establishes a silent baseline; later report changes post to Discord.
GitHub rate limits and provider/network errors may delay delivery. A crash after
Discord accepts a message but before state is saved can cause a later duplicate.

Private setup (not yet provisioned):
1. Connect a private Vercel Blob store to the existing Vercel project. This
   provides `BLOB_READ_WRITE_TOKEN` for one tiny shared state file—no database.
2. Set the server environment variable `DISCORD_WEBHOOK_URL` (use a rotated webhook).
3. Redeploy. Until configured, the endpoint returns 503 without sending messages.

The Blob token and webhook must never be included in static/browser files.
There is no Supabase dependency or database. Allowed browser origins are
explicitly listed in the endpoint; an optional `MONITOR_ALLOWED_ORIGIN` adds one.
Origin checks do not authenticate non-browser clients; the atomic global gate
also bounds those requests. The old GitHub workflow is manual-only now, and is
not needed for the visitor-triggered monitor. Do not run both notification paths.

All existing tools remain client-side. Discord notifications are the exception
and require the private server endpoint plus durable state.

## UI regression checks

The optional `tests/browser-smoke.mjs` exercises file selection, invalid-image
feedback, image conversion and schematic download, custom-select keyboard input,
code browsing/search, and desktop/mobile layouts using only generated fixtures.
All GitHub report/code and notification requests are mocked.

Start a static server on port 8080, install `playwright` and
`@sparticuz/chromium` in a temporary directory, then run:

```bash
BROWSER_TOOLS_PATH=/path/to/temp-directory node tests/browser-smoke.mjs
```

The host needs Chromium's shared libraries (or the matching libraries supplied
with the Chromium package on `LD_LIBRARY_PATH`). No browser binaries or screenshots
are tracked in the repository. The normal test suite uses `npm ci && npm test`.

## Visual system

`assets/workspace.css` defines the shared dark graphite workspace styling.
`assets/logo.svg` is a path-defined BT monogram; `assets/icons.svg` contains the
matching line-icon symbols. These are editable vector assets, not raster images
or image-generator output. The homepage uses `assets/landing.css`, the replay
workspace has its own layout in `tools/replay/replay.css`, and Shader Studio's
layout lives in `tools/shaders/studio.css`.

The browser suite currently runs 84 fixture-only checks, including replay summary
data, chunk footprint rendering, player search/details, accessible tab navigation,
terrain/JSON exports, failed-load cleanup, homepage tool filtering, and Shader
Studio presets, texture loading, time-of-day lighting, orbiting, recipe import and
pack download.

### Block textures

Block explorer and painter swatches, painter tiles, voxel faces, image-art previews
and the Shader Studio world use locally served Bloxd default-pack PNGs. The mapping covers 159 block IDs, including the complete image/voxel conversion palette. Unknown blocks retain neutral swatches. Image-art texture preview is display-only and can be disabled; color matching and exported block IDs are unchanged. Asset bundle hashes are recorded in `assets/textures/source.json`; no game executable code is bundled.

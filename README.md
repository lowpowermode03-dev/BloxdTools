# BloxdTools

**BloxdTools** is a free, browser-based toolbox for [Bloxd.io](https://bloxd.io) creators.
It merges the **BloxdSeedScanner** and the **Bloxd seed finder/map** into one Seed Finder
shell, and ships a **complete remake of M2B** — the Minecraft ⇄ Bloxd.io schematic
converter. Everything runs client-side: no servers, no uploads, no build step.

## Tools

### 🌱 Seed Finder — `tools/seeds/`
Two seed tools merged into one page with a shared seed bar:

| Tab | What it does | Origin |
| --- | --- | --- |
| **Seed Map** | Real-worldgen map with waypoints, measurement tools, biome legend and a 3D view | `bloxd-seed-map.readable.html` |
| **World Explorer** | Chunk-level world viewer with block info, waypoints and the **chest & ore scanner** | `bloxdseedscanner` (fork of NotJohaYT's seed finder) |

Applying a seed from the shared bar reloads the map with `#seed=…` and drives the
explorer's own seed form in place.

### ⚒ M2B Converter — `tools/m2b/`
A ground-up remake of [M2B](https://github.com/Quentin-X/M2B) (original by
RealSlothuLT3, schematic logic credited to hansdiewurst):

- **Minecraft → Bloxd:** Sponge `.schem` (v1–v3), MCEdit `.schematic`, Litematica `.litematic` → `.bloxdschem`
- **Bloxd → Minecraft:** `.bloxdschem` → Sponge `.schem` (Java 1.20 / DataVersion 3463)
- Automatic direction detection, drag & drop, conversion report (palette, chunks, dirt fallbacks, timing)
- Builds over Bloxd's chunk limit are split into multiple `.bloxdschem` files in a `.zip`,
  with the `-x<N>` X-offset suffix like the original
- Zero dependencies: hand-rolled NBT, Avro, LEB128/RLE and ZIP codecs (`tools/m2b/js/`)

Fixes over the original M2B:

- Bloxd → Minecraft → Bloxd round trips are **identity** (the original mirrored Z on the
  way out but never un-mirrored it)
- Declared schematic sizes are preserved exactly (no padding to the 32-block chunk grid)
- Split parts report their true remaining width (the original wrote the first part's
  width into every part)
- Unknown Bloxd ids fall back to dirt instead of crashing

## Development

```bash
# serve the site locally
python3 -m http.server 8000

# run the conversion test-suite (validates against golden files produced
# by the ORIGINAL M2B implementation in tests/reference/)
node tests/run-tests.mjs          # or: npm test

# regenerate golden fixtures (only needed if the reference changes)
node tests/gen-fixtures.mjs
```

Layout:

```
index.html               ← BloxdTools landing page
assets/                  ← shared theme + logo
tools/seeds/             ← merged seed finder (shell + both apps)
tools/m2b/               ← remade converter (ES modules, no build)
tests/                   ← golden fixtures + reference-bundle test suite
.github/workflows/       ← CI: tests, then GitHub Pages deploy
```

## Credits

- **M2B** by RealSlothuLT3 ([Quentin-X/M2B](https://github.com/Quentin-X/M2B)) — converter
  logic and block mapping tables; part of the schematic logic by **hansdiewurst**
- **BloxdSeedScanner** — fork of NotJohaYT's seed finder with chest/ore scanning
  (via [lowpowermode03-dev/FileHosting](https://github.com/lowpowermode03-dev/FileHosting))
- **Bloxd Seed Map / SeedFinder** by KBloxdz
- **BloxdStudio** by notIfeanyiPlayzz — companion map & model studio
- Block metadata derived from the Bloxd.io community

*Unofficial fan project — not affiliated with the Bloxd.io developers.*

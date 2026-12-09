// The Animation Studio is the Mesh Studio with the timeline in front. The two
// pages share one controller (assets/studio-app.js) and one stylesheet, so the
// animation page is generated from the mesh page instead of being copied by
// hand — otherwise the two drift apart the first time a panel is added.
//
//   node tools/build-animation-page.mjs
import {readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = await readFile(join(root, 'tools/mesh/index.html'), 'utf8');

const LEDE = 'The same builder with the timeline in front. Scrub the show, pose the model with the 3D handles, choose how each key eases into the next, loop it, then export the code that makes it move.';

const swaps = [
  ['data-studio="mesh"', 'data-studio="animation"'],
  ['<title>Mesh Studio', '<title>Animation Studio'],
  ['<a class="brand" href="../../"><img src="../../assets/logo.svg" width="32" height="32" alt="">BloxdTools <span class="crumb">Mesh Studio</span></a>',
   '<a class="brand" href="../../"><img src="../../assets/logo.svg" width="32" height="32" alt="">BloxdTools <span class="crumb">Animation Studio</span></a>'],
  ['<nav><a href="../../">All tools</a><a href="../animation/">Animation Studio</a>',
   '<nav><a href="../../">All tools</a><a href="../mesh/">Mesh Studio</a>'],
  ['<svg aria-hidden="true"><use href="../../assets/icons.svg#mesh"/></svg><span>CREATE / MESH</span>',
   '<svg aria-hidden="true"><use href="../../assets/icons.svg#animation"/></svg><span>CREATE / ANIMATION</span>'],
  ['<h1>Mesh Studio</h1>', '<h1>Animation Studio</h1>'],
  ['Build a Bloxd mesh out of <b>colour boxes</b>, <b>any textured block</b> and <b>people</b>, move it with real 3D handles, key it in time, then export the code that puts it in your world. Nothing is uploaded.', LEDE],
  ['aria-expanded="true">Model <span class="mcard-sum" id="modelSum">', 'aria-expanded="true">Scene <span class="mcard-sum" id="modelSum">'],
];

let out = source;
for (const [from, to] of swaps) {
  if (!out.includes(from)) throw new Error(`animation page: could not find ${JSON.stringify(from.slice(0, 60))}`);
  out = out.split(from).join(to);
}

await writeFile(join(root, 'tools/animation/index.html'), out);
console.log(`tools/animation/index.html written (${out.length} chars)`);

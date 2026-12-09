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
  ['<span class="crumb">Mesh Studio</span>', '<span class="crumb">Animation Studio</span>'],
  ['<nav><a href="../../">All tools</a><a href="../animation/">Animation Studio</a>',
   '<nav><a href="../../">All tools</a><a href="../mesh/">Mesh Studio</a>'],
  ['<svg aria-hidden="true"><use href="../../assets/icons.svg#mesh"/></svg><span>Create / Mesh</span>',
   '<svg aria-hidden="true"><use href="../../assets/icons.svg#animation"/></svg><span>Create / Animation</span>'],
  ['<h1>Mesh Studio</h1>', '<h1>Animation Studio</h1>'],
  ['Colour boxes, any textured block, people. Drag the handles to pose it, key it on the timeline, then paste the generated code into World Code.', LEDE],
  ['<span class="mcard-title">Model</span>', '<span class="mcard-title">Scene</span>'],
];

let out = source;
for (const [from, to] of swaps) {
  if (!out.includes(from)) throw new Error(`animation page: could not find ${JSON.stringify(from.slice(0, 60))}`);
  out = out.split(from).join(to);
}

await writeFile(join(root, 'tools/animation/index.html'), out);
console.log(`tools/animation/index.html written (${out.length} chars)`);

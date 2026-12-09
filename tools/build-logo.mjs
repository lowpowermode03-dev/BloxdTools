// The BloxdTools mark. Bloxd is a game about blocks, so the mark is a block:
// an isometric cube with its top slab lifted a couple of pixels, the moment a
// block is picked up in an editor. Drawn from geometry, not traced, so every
// size stays crisp on a 1x screen and on a 3x phone.
//
//   node tools/build-logo.mjs
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const PALETTE = {
  topA: '#dcfdf6',
  leftA: '#6fe0cf',
  rightA: '#33b9ab',
  topB: '#a8f3e6',
  leftB: '#45c9b8',
  rightB: '#1f9a91',
  edge: '#0a3b38',
};

/** An isometric cube: side s, top vertex at (cx, y). */
function cube(cx, y, s, top, left, right, edge) {
  const a = s * Math.cos(Math.PI / 6);
  const b = s / 2;
  const pt = (x, yy) => `${x.toFixed(2)} ${yy.toFixed(2)}`;
  const T = [cx, y];
  const R = [cx + a, y + b];
  const B = [cx, y + b * 2];
  const L = [cx - a, y + b];
  const Rl = [cx + a, y + b + s];
  const Bl = [cx, y + b * 2 + s];
  const Ll = [cx - a, y + b + s];
  const face = (points, fill) =>
    `<path d="M${points.map((p) => pt(p[0], p[1])).join('L')}Z" fill="${fill}" stroke="${edge}" stroke-width=".7" stroke-linejoin="round"/>`;
  return [
    face([L, B, R, T], top),
    face([L, B, Bl, Ll], left),
    face([R, B, Bl, Rl], right),
  ].join('');
}

const body = cube(20, 13.9, 12, PALETTE.topB, PALETTE.leftB, PALETTE.rightB, PALETTE.edge);
const slab = cube(20, 3.4, 4.4, PALETTE.topA, PALETTE.leftA, PALETTE.rightA, PALETTE.edge);

const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" role="img" aria-label="BloxdTools">
  <title>BloxdTools</title>
  <g>${body}</g>
  <g>${slab}</g>
</svg>
`;

// The favicon keeps the mark but puts it on the app's own surface, because a
// mint cube alone disappears into a dark tab strip.
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" role="img" aria-label="BloxdTools">
  <title>BloxdTools</title>
  <rect width="40" height="40" rx="9" fill="#0a1018"/>
  <rect x=".5" y=".5" width="39" height="39" rx="8.5" fill="none" stroke="#1d3547"/>
  <g transform="translate(20 20) scale(.86) translate(-20 -20)">${body}${slab}</g>
</svg>
`;

await writeFile(join(root, 'assets/logo.svg'), logo);
await writeFile(join(root, 'assets/favicon.svg'), favicon);
console.log(`logo.svg ${logo.length} bytes · favicon.svg ${favicon.length} bytes`);

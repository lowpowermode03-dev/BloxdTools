/* Block-stack material calculator — pure math, no DOM. */

/** Blocks per stack and per inventory slot-group (Bloxd inventory: 20 stacks of 999). */
export const STACK = 999;
export const INVENTORY_STACKS = 20;
export const CHEST_STACKS = 27;

/**
 * Compute block counts for a build.
 * mode: 'solid' | 'hollow' | 'walls' | 'floor'
 *  - solid: full W×L×H box
 *  - hollow: outer shell (all six faces, hollow inside) — needs all dims ≥ 2
 *  - walls: 4 side walls only (no roof/floor), height H
 *  - floor: a single W×L layer (height ignored)
 */
export function compute(w, l, h, mode) {
  if (![w,l,h].every(n => Number.isSafeInteger(n) && n >= 1 && n <= 1024)) return null;
  const total = w * l * h;
  let count;
  switch (mode) {
    case 'solid':
      count = total;
      break;
    case 'hollow': {
      if (w < 2 || l < 2 || h < 1) return null;
      const inner = (w - 2) * (l - 2) * Math.max(h - 2, 0);
      count = total - inner;
      break;
    }
    case 'walls': {
      if (w < 1 || l < 1 || h < 1) return null;
      const perimeter = w * l - Math.max(0, w - 2) * Math.max(0, l - 2); // 4 corners counted once
      count = perimeter * h;
      break;
    }
    case 'floor':
      count = w * l;
      break;
    default:
      return null;
  }

  const fullStacks = Math.floor(count / STACK);
  const remainder = count % STACK;
  const inventories = Math.floor(count / (STACK * INVENTORY_STACKS));
  const invRemainder = count % (STACK * INVENTORY_STACKS);
  const chests = Math.floor(count / (STACK * CHEST_STACKS));
  const chestRemainder = count % (STACK * CHEST_STACKS);

  return {
    count,
    fullStacks,
    remainder,
    stacksTotal: fullStacks + (remainder ? 1 : 0),
    inventories,
    invRemainder,
    invStacks: Math.ceil(count / STACK),
    chests,
    chestRemainder,
    layers: mode === 'floor' ? 1 : h,
  };
}

/** Parse a positive integer dimension from user input. */
export function parseDim(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.round(n);
  if (i < 1 || i > 1024) return null;
  return i;
}

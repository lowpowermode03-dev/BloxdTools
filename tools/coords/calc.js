/* Coordinate & distance calculator — pure math, no DOM. */

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

/** Floor-divide a coordinate to its chunk index (chunks are 32 blocks wide). */
export function toChunk(v) {
  return Math.floor(v / 32);
}

/**
 * Full comparison of two {x,y,z} points.
 * Bearing is measured clockwise from north (Minecraft/Bloxd convention).
 */
export function compare(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;

  const straight = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const horizontal = Math.sqrt(dx * dx + dz * dz);
  const manhattan = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);

  let bearingDeg = null;
  let compass = null;
  if (dx !== 0 || dz !== 0) {
    bearingDeg = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
    compass = COMPASS[Math.round(bearingDeg / 22.5) % 16];
  }

  const horizCompass = compass;
  let vertical = 'level';
  if (dy > 0) vertical = `${dy} up`;
  else if (dy < 0) vertical = `${-dy} down`;

  let heading;
  if (compass === null) heading = dy === 0 ? 'same column' : `straight ${vertical}`;
  else heading = `${compass} · ${vertical}`;

  return {
    dx, dy, dz,
    straight,
    horizontal,
    manhattan,
    bearingDeg,
    compass,
    horizCompass,
    vertical,
    heading,
    aChunk: { x: toChunk(a.x), z: toChunk(a.z) },
    bChunk: { x: toChunk(b.x), z: toChunk(b.z) },
    chunkDelta: {
      x: toChunk(b.x) - toChunk(a.x),
      z: toChunk(b.z) - toChunk(a.z),
    },
  };
}

/** Parse a user coordinate triple ("12, 64, -300" or "12 64 -300"). */
export function parseTriple(text) {
  const parts = String(text).trim().split(/[\s,]+/).filter(Boolean);
  if (parts.length !== 3) return null;
  const nums = parts.map(Number);
  if (nums.some(n => !Number.isFinite(n))) return null;
  return { x: nums[0], y: nums[1], z: nums[2] };
}

/** Format a number for display: integers stay integers. */
export function fmt(n) {
  if (!Number.isFinite(n)) return '—';
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2);
}

/** Label a signed chunk/axis delta: "3 east", "2 west", "0". */
export function axisLabel(n, pos, neg) {
  if (n === 0) return '0';
  return `${Math.abs(n)} ${n > 0 ? pos : neg}`;
}

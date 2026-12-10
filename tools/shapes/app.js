/* Shape Lab — turn a radius into layer-by-layer block maps.
 * The shape lives as a 3D occupancy grid so hollowing is exact, then each layer
 * is handed to the page as rows of characters. */

import { $, on, int, clamp, fmt, copy, downloadText, plural, drawBlockmap } from '../../assets/lab.js';

/**
 * @returns {{size:[number,number,number], layers:Array<{y:number,count:number,rows:Uint8Array}>,
 *            count:number, footprint:number}}
 */
export function buildShape(kind, radius, height = 10, hollow = false) {
  const r = clamp(Math.round(radius), 1, 32);
  let sx, sy, sz, inside;

  if (kind === 'circle') {
    sx = sz = 2 * r + 1; sy = 1;
    inside = (x, y, z) => x * x + z * z <= r * r + r * 0.5;
  } else if (kind === 'cylinder') {
    const h = clamp(Math.round(height), 1, 128);
    sx = sz = 2 * r + 1; sy = h;
    inside = (x, y, z) => x * x + z * z <= r * r + r * 0.5;
  } else if (kind === 'sphere') {
    sx = sy = sz = 2 * r + 1;
    inside = (x, y, z) => x * x + y * y + z * z <= r * r + r * 0.5;
  } else if (kind === 'dome') {
    sx = sz = 2 * r + 1; sy = r + 1;
    inside = (x, y, z) => y >= 0 && x * x + y * y + z * z <= r * r + r * 0.5;
  } else if (kind === 'pyramid') {
    sx = sz = 2 * r + 1; sy = r + 1;
    inside = (x, y, z) => Math.abs(x) <= r - y && Math.abs(z) <= r - y;
  } else {
    // cone
    sx = sz = 2 * r + 1; sy = r + 1;
    inside = (x, y, z) => {
      const rr = r - y;
      return rr >= 0 && x * x + z * z <= rr * rr + rr * 0.5;
    };
  }

  const ox = Math.floor(sx / 2);
  const oz = Math.floor(sz / 2);
  const oy = kind === 'dome' || kind === 'pyramid' || kind === 'cone' ? 0 : Math.floor(sy / 2);

  const grid = new Uint8Array(sx * sy * sz);
  const at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz ? 0 : grid[(x * sy + y) * sz + z]);

  for (let x = 0; x < sx; x++) {
    for (let y = 0; y < sy; y++) {
      for (let z = 0; z < sz; z++) {
        if (inside(x - ox, y - oy, z - oz)) grid[(x * sy + y) * sz + z] = 1;
      }
    }
  }

  if (hollow) {
    const keep = new Uint8Array(grid.length);
    for (let x = 0; x < sx; x++) {
      for (let y = 0; y < sy; y++) {
        for (let z = 0; z < sz; z++) {
          if (!at(x, y, z)) continue;
          const edge = !at(x - 1, y, z) || !at(x + 1, y, z) || !at(x, y - 1, z)
            || !at(x, y + 1, z) || !at(x, y, z - 1) || !at(x, y, z + 1);
          if (edge) keep[(x * sy + y) * sz + z] = 1;
        }
      }
    }
    grid.set(keep);
  }

  const layers = [];
  let count = 0;
  for (let y = 0; y < sy; y++) {
    const rows = [];
    let layerCount = 0;
    for (let z = 0; z < sz; z++) {
      const row = new Uint8Array(sx);
      for (let x = 0; x < sx; x++) {
        const v = grid[(x * sy + y) * sz + z];
        row[x] = v;
        layerCount += v;
      }
      rows.push(row);
    }
    count += layerCount;
    layers.push({ y, count: layerCount, rows });
  }

  // Footprint: bounding box of the bottom layer that has blocks.
  const base = layers.find((l) => l.count) || layers[0];
  let minX = sx, maxX = -1, minZ = sz, maxZ = -1;
  base.rows.forEach((row, z) => {
    row.forEach((v, x) => {
      if (!v) return;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    });
  });
  const footprint = maxX < 0 ? 0 : Math.max(maxX - minX + 1, maxZ - minZ + 1);

  return { size: [sx, sy, sz], layers, count, footprint };
}

export function layerText(layer, sparse = true) {
  return layer.rows
    .map((row) => Array.from(row, (v) => (v ? '#' : sparse ? '.' : ' ')).join(''))
    .join('\n');
}

const NOTES = {
  circle: 'A flat disc: lay it out at ground level and build up from there.',
  cylinder: 'One disc repeated — settle the bottom circle first, then stack.',
  sphere: 'Each layer is a disc that grows, then shrinks. Start at the equator if you want an easier time.',
  dome: 'Half a sphere on the floor. The widest layer is y=0.',
  pyramid: 'One square per layer, stepping in one block on every side.',
  cone: 'A disc that shrinks as it rises. Good for spires and tree caps.',
};

function init() {
  const kindEl = $('#kind'), radiusEl = $('#radius'), heightEl = $('#height');
  const hollowEl = $('#hollow'), sparseEl = $('#sparse');
  const mapsEl = $('#maps'), jumpEl = $('#layerJump');

  const read = () => ({
    kind: kindEl.value,
    radius: clamp(int(radiusEl.value, 8), 1, 32),
    height: clamp(int(heightEl.value, 10), 1, 128),
    hollow: hollowEl.checked,
    sparse: sparseEl.checked,
  });

  let shown = [];

  function render() {
    const s = read();
    const heightOnly = s.kind === 'cylinder';
    $('#heightField').style.opacity = heightOnly ? '1' : '.4';
    heightEl.disabled = !heightOnly;

    const shape = buildShape(s.kind, s.radius, s.height, s.hollow);
    const label = `${s.kind} r${s.radius}${heightOnly ? ` h${s.height}` : ''}${s.hollow ? ' hollow' : ''}`;
    $('#shapeTag').textContent = label;
    $('#outBlocks').textContent = fmt(shape.count);
    $('#outLayers').textContent = fmt(shape.layers.filter((l) => l.count).length);
    $('#outFoot').textContent = `${fmt(shape.footprint)}²`;
    $('#outStacks').textContent = fmt(Math.ceil(shape.count / 999));
    $('#shapeNote').textContent = NOTES[s.kind];

    // Text maps: thin the list if the page would be enormous.
    const estimated = shape.layers.length * shape.size[0] * shape.size[2];
    const step = estimated > 140000 ? Math.ceil(estimated / 140000) : 1;
    shown = shape.layers.filter((l, i) => l.count && i % step === 0);

    mapsEl.innerHTML = shown.map((layer) => {
      const head = `y=${layer.y} \u00b7 ${layer.count} block${layer.count === 1 ? '' : 's'}`;
      return `<figure class="map-block" data-y="${layer.y}"><figcaption>${head}</figcaption>`
        + `<canvas class="map" width="1" height="1"></canvas></figure>`;
    }).join('') || '<p class="empty-note">That shape has no blocks at this size.</p>';

    mapsEl.querySelectorAll('canvas.map').forEach((canvas, i) => {
      drawBlockmap(canvas, layerText(shown[i], s.sparse), { max: 24, color: '#6c8ea8' });
    });

    jumpEl.max = String(Math.max(0, shown.length - 1));
    jumpEl.value = String(Math.min(Number(jumpEl.value) || 0, Number(jumpEl.max)));
    jumpEl.disabled = shown.length < 2;
    $('#layerTag').textContent = `${plural(shown.length, 'layer')}${step > 1 ? ` · every ${step}${step === 2 ? 'nd' : step === 3 ? 'rd' : 'th'}` : ''}`;
  }

  on(kindEl, 'change', render);
  for (const el of [radiusEl, heightEl]) on(el, 'input', render);
  for (const el of [hollowEl, sparseEl]) on(el, 'change', render);

  on(jumpEl, 'input', () => {
    const target = mapsEl.querySelector(`[data-y="${shown[Number(jumpEl.value)]?.y}"]`);
    if (target) mapsEl.parentElement.scrollTo({ top: target.offsetTop - 8, behavior: 'smooth' });
  });

  const allText = () => shown.map((layer) => `y=${layer.y}  ${layer.count} blocks\n${layerText(layer, true)}`).join('\n\n');

  on($('#copyBtn'), 'click', () => copy(allText(), 'Layers copied'));
  on($('#exportBtn'), 'click', () => {
    const s = read();
    downloadText(allText(), `${s.kind}-r${s.radius}.txt`);
  });

  render();
  // The first paint is tall; keep the map pane at its top.
  mapsEl.parentElement.scrollTop = 0;
}

if (typeof document !== 'undefined') init();

// Bloxd mesh model.
//
// One small, pure description of a Bloxd mesh: parts (colour boxes, real Bloxd
// blocks and people), the groups they sit in, and the keyframes that move them.
// Mesh Studio and Animation Studio both build this, both draw it the same way,
// and both export the same Bloxd code from it.
//
// The maths here is the maths the exported code runs, so what the studios show
// is what the game does.

export const LIMITS = {chars: 16000, lines: 500};
export const PRECISIONS = [
  {scale: 100, label: '0.01 block — exact'},
  {scale: 20, label: '0.05 block — smaller'},
  {scale: 10, label: '0.1 block — smallest'},
];

export const EASES = [
  {id: 'smooth', label: 'Smooth', code: 0},
  {id: 'linear', label: 'Steady', code: 1},
  {id: 'in', label: 'Speed up', code: 2},
  {id: 'out', label: 'Slow down', code: 3},
  {id: 'step', label: 'Jump', code: 4},
];
export const easeCode = (id) => (EASES.find((e) => e.id === id) || EASES[0]).code;

export const MESH_TYPES = [
  {id: 'Box', label: 'Colour box', hint: 'A block-sized box you colour yourself, with an optional texture.'},
  {id: 'BloxdBlock', label: 'Bloxd block', hint: 'A real game block, drawn with its own texture.'},
  {id: 'Person', label: 'Bloxd person', hint: 'The player model, with a pose and a skin.'},
];

// The blocks the studio offers, and the texture each one draws with.
export const BLOCKS = [
  {name: 'Stone', id: 28}, {name: 'Grass block', id: 4}, {name: 'Dirt', id: 2},
  {name: 'Sand', id: 5}, {name: 'Sandstone', id: 38}, {name: 'Gravel', id: 7},
  {name: 'Snow', id: 8}, {name: 'Clay', id: 6}, {name: 'Maple log', id: 9},
  {name: 'Pine log', id: 10}, {name: 'Maple leaves', id: 102}, {name: 'Glass', id: 106},
  {name: 'Coal ore', id: 40}, {name: 'Iron ore', id: 41}, {name: 'Gold ore', id: 42},
  {name: 'Diamond ore', id: 45}, {name: 'Magma', id: 471}, {name: 'Water', id: 126},
  {name: 'White wool', id: 51}, {name: 'Red wool', id: 65}, {name: 'Blue wool', id: 62},
  {name: 'Black wool', id: 66}, {name: 'Orange wool', id: 52}, {name: 'Lime wool', id: 56},
];
export const blockByName = (name) => BLOCKS.find((b) => b.name === name) || BLOCKS[0];

export const POSES = ['standing', 'sitting', 'waving', 'walking', 'crouching', 'pointing'];

/* ------------------------------------------------------------------ maths */

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const quatFromEuler = (r) => {
  const h = Math.PI / 360;
  const c1 = Math.cos(r[0] * h), s1 = Math.sin(r[0] * h);
  const c2 = Math.cos(r[1] * h), s2 = Math.sin(r[1] * h);
  const c3 = Math.cos(r[2] * h), s3 = Math.sin(r[2] * h);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
};

export const quatMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

export const quatRotate = (q, v) => {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
};

export const quatToEuler = (q) => {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w);
  const m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y);
  const p = Math.asin(clamp(m13, -1, 1));
  if (Math.abs(m13) < 0.9999999) {
    return [
      (Math.atan2(-m23, m33) * 180) / Math.PI,
      (p * 180) / Math.PI,
      (Math.atan2(-m12, m11) * 180) / Math.PI,
    ];
  }
  return [(Math.atan2(m32, m22) * 180) / Math.PI, (p * 180) / Math.PI, 0];
};

export const ease = (f, code) => {
  if (f <= 0) return 0;
  if (f >= 1) return 1;
  if (code === 1) return f;
  if (code === 2) return f * f;
  if (code === 3) return 1 - (1 - f) * (1 - f);
  if (code === 4) return 0;
  return f < 0.5 ? 2 * f * f : 1 - 2 * (1 - f) * (1 - f);
};
const lerp = (a, b, u) => a + (b - a) * u;
const lerp3 = (a, b, u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
const angleStep = (a, b) => ((b - a + 540) % 360) - 180;
const lerpRot = (a, b, u) => [
  a[0] + angleStep(a[0], b[0]) * u,
  a[1] + angleStep(a[1], b[1]) * u,
  a[2] + angleStep(a[2], b[2]) * u,
];

/* ------------------------------------------------------------------ scene */

let counter = 0;
const nextId = () => `p${++counter}`;

export function newPart(over = {}) {
  const type = over.type || 'Box';
  const part = {
    id: nextId(),
    kind: 'part',
    type,
    parent: null,
    name: type === 'Person' ? 'Person' : type === 'BloxdBlock' ? 'Block' : 'Box',
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    size: type === 'Box' ? [1, 1, 1] : [1, 1, 1],
    colour: '#8be8da',
    emissive: false,
    texture: '',
    blockName: 'Stone',
    pose: 'standing',
    keys: [],
  };
  return {...part, ...over};
}

export function newGroup(over = {}) {
  return {
    id: nextId(),
    kind: 'group',
    type: 'Group',
    parent: null,
    name: 'Group',
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    size: [1, 1, 1],
    keys: [],
    open: true,
    ...over,
  };
}

export function newScene(over = {}) {
  return {name: 'Untitled model', duration: 3, loop: true, nodes: [], ...over};
}

export const cloneScene = (scene) => JSON.parse(JSON.stringify(scene));

export const keysOf = (node) => [...(node.keys || [])].sort((a, b) => a.t - b.t);

/** Where a part is at a moment, between its keys. */
export function poseAt(node, t) {
  const keys = keysOf(node);
  const base = {pos: node.pos, rot: node.rot, size: node.size};
  if (!keys.length) return base;
  if (t <= keys[0].t) {
    const k = keys[0];
    return {pos: k.pos, rot: k.rot, size: k.size};
  }
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t <= b.t) {
      const u = b.t - a.t > 0 ? (t - a.t) / (b.t - a.t) : 1;
      const e = ease(u, easeCode(b.ease));
      return {
        pos: lerp3(a.pos, b.pos, e),
        rot: lerpRot(a.rot, b.rot, e),
        size: lerp3(a.size, b.size, e),
      };
    }
  }
  const last = keys[keys.length - 1];
  return {pos: last.pos, rot: last.rot, size: last.size};
}

export const sceneEnd = (scene) =>
  scene.nodes.reduce((end, n) => Math.max(end, ...keysOf(n).map((k) => k.t), 0.0001), 0.0001);

export function setKey(scene, node, t, pose, easeId = 'smooth') {
  const key = {
    t: Math.round(t * 1000) / 1000,
    pos: [...(pose?.pos || poseAt(node, t).pos)],
    rot: [...(pose?.rot || poseAt(node, t).rot)],
    size: [...(pose?.size || poseAt(node, t).size)],
    ease: easeId,
  };
  const at = node.keys.findIndex((k) => Math.abs(k.t - key.t) < 0.004);
  if (at >= 0) node.keys[at] = key;
  else node.keys.push(key);
  scene.nodes = [...scene.nodes];
  return key;
}

export function removeKey(node, t) {
  const at = node.keys.findIndex((k) => Math.abs(k.t - t) < 0.004);
  if (at >= 0) node.keys.splice(at, 1);
}

export const hasKey = (node, t) => node.keys.some((k) => Math.abs(k.t - t) < 0.004);

/** Children of a node, in the order they were made. */
export const childrenOf = (scene, id) => scene.nodes.filter((n) => n.parent === id);

/** The tree flattened: a group always comes before the parts inside it. */
export function orderedNodes(scene) {
  const out = [];
  const walk = (parent) => {
    for (const node of scene.nodes.filter((n) => n.parent === parent)) {
      out.push(node);
      if (node.kind === 'group') walk(node.id);
    }
  };
  walk(null);
  for (const node of scene.nodes) if (!out.includes(node)) out.push(node);
  return out;
}

/** Every part's world place at a moment, with the groups it sits in applied. */
export function resolve(scene, t) {
  const out = new Map();
  const walk = (parent, parentPos, parentQuat, parentSize) => {
    for (const node of scene.nodes.filter((n) => n.parent === parent)) {
      const pose = poseAt(node, t);
      const q = quatFromEuler(pose.rot);
      const local = [pose.pos[0] * parentSize[0], pose.pos[1] * parentSize[1], pose.pos[2] * parentSize[2]];
      const turned = quatRotate(parentQuat, local);
      const pos = [parentPos[0] + turned[0], parentPos[1] + turned[1], parentPos[2] + turned[2]];
      const quat = quatMul(parentQuat, q);
      const size = [parentSize[0] * pose.size[0], parentSize[1] * pose.size[1], parentSize[2] * pose.size[2]];
      out.set(node.id, {node, pos, quat, size});
      if (node.kind === 'group') walk(node.id, pos, quat, size);
    }
  };
  walk(null, [0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
  return out;
}

/* ----------------------------------------------------------------- export */

const r = (v, scale) => {
  const n = Number(Number(v * scale).toFixed(4)) / scale;
  return Object.is(n, -0) ? 0 : n;
};
const num = (v, scale) => String(r(v, scale));
const list = (a, scale) => `[${a.map((v) => num(v, scale)).join(', ')}]`;
const rgbList = (hex) => {
  const h = hex.replace('#', '');
  return `[${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}]`;
};

const RUNTIME = `// The maths the model needs: one row per key is
// [time, x, y, z, turn x, y, z, scale x, y, z, how it gets there].
const btEase = (f, e) => {
  if (f <= 0) return 0;
  if (f >= 1) return 1;
  if (e === 1) return f;
  if (e === 2) return f * f;
  if (e === 3) return 1 - (1 - f) * (1 - f);
  if (e === 4) return 0;
  return f < 0.5 ? 2 * f * f : 1 - 2 * (1 - f) * (1 - f);
};
const btL = (a, b, u) => a + (b - a) * u;
const btL3 = (a, b, u) => [btL(a[0], b[0], u), btL(a[1], b[1], u), btL(a[2], b[2], u)];
const btA = (a, b) => ((b - a + 540) % 360) - 180;
const btLR = (a, b, u) => [a[0] + btA(a[0], b[0]) * u, a[1] + btA(a[1], b[1]) * u, a[2] + btA(a[2], b[2]) * u];
const btPose = (k, t) => {
  if (!k.length) return null;
  if (t <= k[0][0]) return k[0];
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i][0]) {
      const a = k[i - 1], b = k[i];
      const u = b[0] - a[0] > 0 ? (t - a[0]) / (b[0] - a[0]) : 1;
      const e = btEase(u, b[10]);
      const p = btL3([a[1], a[2], a[3]], [b[1], b[2], b[3]], e);
      const r = btLR([a[4], a[5], a[6]], [b[4], b[5], b[6]], e);
      const s = btL3([a[7], a[8], a[9]], [b[7], b[8], b[9]], e);
      return [t, p[0], p[1], p[2], r[0], r[1], r[2], s[0], s[1], s[2]];
    }
  }
  return k[k.length - 1];
};
const btQ = (r) => {
  const h = Math.PI / 360;
  const c1 = Math.cos(r[0] * h), s1 = Math.sin(r[0] * h);
  const c2 = Math.cos(r[1] * h), s2 = Math.sin(r[1] * h);
  const c3 = Math.cos(r[2] * h), s3 = Math.sin(r[2] * h);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
};
const btQM = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const btQR = (q, v) => {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
const btE = (q) => {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w);
  const m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y);
  const p = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) {
    return [Math.atan2(-m23, m33) * 180 / Math.PI, p * 180 / Math.PI, Math.atan2(-m12, m11) * 180 / Math.PI];
  }
  return [Math.atan2(m32, m22) * 180 / Math.PI, p * 180 / Math.PI, 0];
};
const btSize = (t, s) => t === 'Box'
  ? { width: s[0], height: s[1], depth: s[2] }
  : t === 'BloxdBlock' ? { size: [s[0], s[1], s[2]] } : { size: s[0] };
const btSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);`;

function optionsOf(node, scale) {
  if (node.type === 'BloxdBlock') {
    return `{ blockName: ${JSON.stringify(node.blockName || 'Stone')}, size: ${list(node.size, scale)} }`;
  }
  if (node.type === 'Person') {
    return `{ size: ${num(node.size[0], scale)}, pose: ${JSON.stringify(node.pose || 'standing')} }`;
  }
  const fields = [
    `width: ${num(node.size[0], scale)}`,
    `height: ${num(node.size[1], scale)}`,
    `depth: ${num(node.size[2], scale)}`,
    `diffuseColor: ${rgbList(node.colour)}`,
  ];
  if (node.emissive) fields.push(`emissiveColor: ${rgbList(node.colour)}`);
  if (node.texture) fields.push(`texture: ${JSON.stringify(node.texture)}`);
  return `{ ${fields.join(', ')} }`;
}

function trackOf(node, scale) {
  const rows = [];
  const keys = keysOf(node);
  const first = keys[0];
  if (!first || first.t > 0) {
    rows.push([0, ...node.pos, ...node.rot, ...node.size, easeCode(first ? first.ease : 'smooth')]);
  }
  for (const key of keys) rows.push([r(key.t, 100), ...key.pos, ...key.rot, ...key.size, easeCode(key.ease)]);
  return rows
    .map((row) => `[${row.map((v, i) => (i === 0 ? String(v) : num(v, scale))).join(', ')}]`)
    .join(', ');
}

export function generateCode(scene, options = {}) {
  const opts = {
    target: 'world',
    name: 'btPlay',
    loop: scene.loop,
    duration: 0,
    precision: 100,
    ...options,
  };
  const scale = opts.precision || 100;
  const nodes = orderedNodes(scene);
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const meshes = [];
  nodes.forEach((node, i) => {
    if (node.kind === 'part') meshes.push({i, node});
  });
  const seconds = opts.duration > 0 ? opts.duration : Math.max(0.5, Math.round(sceneEnd(scene) * 100) / 100);
  const parts = meshes.length;

  const lines = [];
  lines.push(`// BloxdTools ${opts.studio || 'Mesh Studio'} — ${scene.name}`, '// ' + `${parts} part${parts === 1 ? '' : 's'}, ${seconds}s${opts.loop ? ', looping' : ''}. Paste into a .js file in your world code (F8).`);
  if (opts.target === 'block') lines.push('// A code block has no timer, so the model appears once and holds its first pose.');
  lines.push(RUNTIME);
  lines.push(
    '// The parts of the model. p is the group a part sits in (-1 for none).',
    'const BT_NODES = [',
    ...nodes.map((node) => {
      const parent = node.parent && index.has(node.parent) ? index.get(node.parent) : -1;
      return `  { p: ${parent}, k: [${trackOf(node, scale)}] },`;
    }),
    '];',
    'const BT_MESHES = [',
    ...meshes.map((m) => `  { n: ${m.i}, t: ${JSON.stringify(m.node.type)}, o: ${optionsOf(m.node, scale)} },`),
    '];',
    `const BT_DUR = ${Math.round(seconds * 1000) / 1000};`,
    `const BT_LOOP = ${opts.loop ? 'true' : 'false'};`,
  );

  const apply = (indent) => [
    `${indent}const w = BT_WORLD[m.n];`,
    `${indent}api.setPosition(m.e, ORIGIN[0] + w.pos[0], ORIGIN[1] + w.pos[1], ORIGIN[2] + w.pos[2]);`,
    `${indent}const rot = btE(w.quat);`,
    `${indent}api.setEntityRotation(m.e, rot[0], rot[1], rot[2]);`,
    `${indent}const s = btSize(m.t, w.size);`,
    `${indent}if (!btSame(s, m.last)) {`,
    `${indent}  api.updateMeshEntity(m.e, m.t, Object.assign({}, m.o, s));`,
    `${indent}  m.last = s;`,
    `${indent}}`,
  ];

  const poseBody = (indent) => [
    `${indent}for (let i = 0; i < BT_NODES.length; i++) {`,
    `${indent}  const node = BT_NODES[i];`,
    `${indent}  const pose = btPose(node.k, t);`,
    `${indent}  const par = node.p >= 0 ? BT_WORLD[node.p] : null;`,
    `${indent}  const q = btQ([pose[4], pose[5], pose[6]]);`,
    `${indent}  if (!par) {`,
    `${indent}    BT_WORLD[i].pos = [pose[1], pose[2], pose[3]];`,
    `${indent}    BT_WORLD[i].quat = q;`,
    `${indent}    BT_WORLD[i].size = [pose[7], pose[8], pose[9]];`,
    `${indent}  } else {`,
    `${indent}    const s = par.size;`,
    `${indent}    const p = btQR(par.quat, [pose[1] * s[0], pose[2] * s[1], pose[3] * s[2]]);`,
    `${indent}    BT_WORLD[i].pos = [par.pos[0] + p[0], par.pos[1] + p[1], par.pos[2] + p[2]];`,
    `${indent}    BT_WORLD[i].quat = btQM(par.quat, q);`,
    `${indent}    BT_WORLD[i].size = [par.size[0] * pose[7], par.size[1] * pose[8], par.size[2] * pose[9]];`,
    `${indent}  }`,
    `${indent}}`,
  ];

  if (opts.target === 'block') {
    lines.push(
      'const ORIGIN = [thisPos[0], thisPos[1], thisPos[2]];',
      'const BT_WORLD = BT_NODES.map(() => ({ pos: [0, 0, 0], quat: [0, 0, 0, 1], size: [1, 1, 1] }));',
      'const btPoseNow = (t) => {',
      ...poseBody('  '),
      '};',
      'btPoseNow(0);',
      'for (const m of BT_MESHES) {',
      '  m.e = api.attemptCreateMeshEntity(m.t, m.o);',
      '  if (m.e === null) continue;',
      '  m.last = null;',
      ...apply('  '),
      '}',
    );
  } else {
    lines.push(
      'const BT_WORLD = BT_NODES.map(() => ({ pos: [0, 0, 0], quat: [0, 0, 0, 1], size: [1, 1, 1] }));',
      'const btPoseNow = (t) => {',
      ...poseBody('  '),
      '};',
      '// Put the model where you want it: the middle of its floor.',
      'const ORIGIN = [0, 0, 0];',
      'let BT_T = 0, BT_LAST = 0, BT_BUILT = false;',
      'const btBuild = () => {',
      '  for (const m of BT_MESHES) {',
      '    m.e = api.attemptCreateMeshEntity(m.t, m.o);',
      '    m.last = null;',
      '  }',
      '  BT_BUILT = true;',
      '};',
      'const btPlay = (ms) => {',
      '  if (!BT_BUILT) btBuild();',
      '  const now = typeof ms === "number" ? ms : Date.now();',
      '  const dt = BT_LAST ? Math.min(0.1, Math.max(0, (now - BT_LAST) / 1000)) : 0;',
      '  BT_LAST = now;',
      '  BT_T += dt;',
      '  btPoseNow(BT_LOOP ? BT_T % BT_DUR : Math.min(BT_T, BT_DUR));',
      '  for (const m of BT_MESHES) {',
      '    if (m.e === null || m.e === undefined) continue;',
      ...apply('    '),
      '  }',
      '};',
      'tick = (ms) => { btPlay(ms); };',
    );
    if (opts.target === 'function') {
      lines.push(
        '// Call btStop() to take the model away again.',
        'const btStop = () => {',
        '  for (const m of BT_MESHES) {',
        '    if (m.e === null || m.e === undefined) continue;',
        '    api.deleteMeshEntity(m.e);',
        '    m.e = null;',
        '  }',
        '};',
      );
    }
  }
  const code = lines.join('\n');
  return {
    code,
    chars: code.length,
    lines: code.split('\n').length,
    parts,
    seconds,
    over: code.length > LIMITS.chars || code.split('\n').length > LIMITS.lines,
  };
}

/* ---------------------------------------------------------------- presets */

const shade = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * k));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

const box = (name, colour, size, pos, extra = {}) =>
  newPart({name, colour, size, pos, ...extra});

/** A wrapped present: body, lid, two ribbons and two bow loops — six boxes. */
const present = (id, label, colour, size, hint) => ({
  id,
  label,
  hint,
  build: () => {
    const s = newScene({name: label, duration: 4});
    const [w, h, d] = size;
    const ribbon = '#f5e2a8';
    const lidH = Math.max(0.1, h * 0.14);
    const top = h + lidH;
    const tie = h + lidH; // ribbons wrap the lid too
    s.nodes = [
      box('Box', colour, [w, h, d], [0, h / 2, 0]),
      box('Lid', shade(colour, 0.86), [w + 0.12, lidH, d + 0.12], [0, h + lidH / 2, 0]),
      box('Ribbon', ribbon, [w * 0.16, tie, d + 0.14], [0, tie / 2, 0]),
      box('Ribbon cross', ribbon, [w + 0.14, tie, d * 0.16], [0, tie / 2, 0]),
      box('Bow left', ribbon, [w * 0.3, h * 0.12, d * 0.12], [-w * 0.16, top + h * 0.04, 0], {rot: [0, 0, 26]}),
      box('Bow right', ribbon, [w * 0.3, h * 0.12, d * 0.12], [w * 0.16, top + h * 0.04, 0], {rot: [0, 0, -26]}),
    ];
    return s;
  },
});

export const PRESENT_PRESETS = [
  present('present-red', 'Red present (0.5)', '#d9433f', [0.5, 0.5, 0.5], 'Half a block, red, ribbon and bow.'),
  present('present-green', 'Green present (0.75 × 1.25)', '#3f9b52', [0.75, 1.25, 0.75], 'Tall green box, 0.75 wide and 1.25 high.'),
  present('present-blue', 'Blue present (0.9)', '#3f6fd9', [0.9, 0.9, 0.9], 'A blue cube, just under a block.'),
  present('present-gold', 'Gold present (3³)', '#d9a63f', [3, 3, 3], 'Three blocks of gold, a stack of six boxes.'),
  present('present-purple', 'Purple present (4³)', '#8b4fd9', [4, 4, 4], 'Four blocks of purple, tied in cream.'),
  present('present-orange', 'Orange present (5 × 7 × 5)', '#e07b2f', [5, 7, 5], 'Tall orange tower, seven blocks high.'),
  present('present-turquoise', 'Turquoise present (6³)', '#35b8ab', [6, 6, 6], 'The big one: six blocks of turquoise.'),
];

export const PRESETS = [
  {
    id: 'sword',
    label: 'Sword',
    hint: 'A blade, a guard and a grip that float and turn.',
    build: () => {
      const s = newScene({name: 'Spinning sword', duration: 4});
      const root = newGroup({name: 'Sword', pos: [0, 1.6, 0]});
      root.keys = [
        {t: 0, pos: [0, 1.2, 0], rot: [0, 0, 0], size: [1, 1, 1], ease: 'smooth'},
        {t: 2, pos: [0, 1.9, 0], rot: [0, 180, 0], size: [1, 1, 1], ease: 'smooth'},
        {t: 4, pos: [0, 1.2, 0], rot: [0, 360, 0], size: [1, 1, 1], ease: 'smooth'},
      ];
      s.nodes = [
        root,
        box('Blade', '#dbe7f5', [0.22, 1.5, 0.12], [0, 0.62, 0], {parent: root.id, emissive: true}),
        box('Tip', '#ffffff', [0.18, 0.28, 0.1], [0, 1.5, 0], {parent: root.id}),
        box('Guard', '#e0b463', [0.86, 0.14, 0.2], [0, -0.16, 0], {parent: root.id}),
        box('Grip', '#6b4a2f', [0.16, 0.44, 0.16], [0, -0.4, 0], {parent: root.id}),
      ];
      return s;
    },
  },
  {
    id: 'robot',
    label: 'Walking robot',
    hint: 'Arms and legs that swing from a group that bobs.',
    build: () => {
      const s = newScene({name: 'Walking robot', duration: 2});
      const root = newGroup({name: 'Robot', pos: [0, 0.9, 0]});
      root.keys = [
        {t: 0, pos: [0, 0.9, 0], rot: [0, 0, 0], size: [1, 1, 1], ease: 'smooth'},
        {t: 1, pos: [0, 0.98, 0], rot: [0, 0, 0], size: [1, 1, 1], ease: 'smooth'},
        {t: 2, pos: [0, 0.9, 0], rot: [0, 0, 0], size: [1, 1, 1], ease: 'smooth'},
      ];
      const arm = (x) => {
        const a = newGroup({name: x < 0 ? 'Left arm' : 'Right arm', parent: root.id, pos: [x, 0.42, 0]});
        a.keys = [
          {t: 0, pos: [x, 0.42, 0], rot: [0, 0, 0], size: [1, 1, 1], ease: 'smooth'},
          {t: 1, pos: [x, 0.42, 0], rot: [0, 0, x < 0 ? 34 : -34], size: [1, 1, 1], ease: 'smooth'},
          {t: 2, pos: [x, 0.42, 0], rot: [0, 0, 0], size: [1, 1, 1], ease: 'smooth'},
        ];
        return [a, box('Arm', '#4f7fae', [0.24, 0.68, 0.24], [0, -0.34, 0], {parent: a.id})];
      };
      const leg = (x) => {
        const l = newGroup({name: x < 0 ? 'Left leg' : 'Right leg', parent: root.id, pos: [x, -0.4, 0]});
        l.keys = [
          {t: 0, pos: [x, -0.4, 0], rot: [0, 0, 0], size: [1, 1, 1], ease: 'smooth'},
          {t: 1, pos: [x, -0.4, 0], rot: [0, 0, x < 0 ? -26 : 26], size: [1, 1, 1], ease: 'smooth'},
          {t: 2, pos: [x, -0.4, 0], rot: [0, 0, 0], size: [1, 1, 1], ease: 'smooth'},
        ];
        return [l, box('Leg', '#35506b', [0.28, 0.74, 0.28], [0, -0.37, 0], {parent: l.id})];
      };
      s.nodes = [
        root,
        box('Body', '#7fb4e8', [0.86, 0.94, 0.52], [0, 0.1, 0], {parent: root.id}),
        box('Head', '#d9ecff', [0.54, 0.44, 0.46], [0, 0.7, 0], {parent: root.id}),
        box('Eye', '#63f0d8', [0.3, 0.1, 0.06], [0, 0.7, 0.24], {parent: root.id, emissive: true}),
        ...arm(-0.55), ...arm(0.55), ...leg(-0.2), ...leg(0.2),
      ];
      return s;
    },
  },
  {
    id: 'present',
    label: 'Gift box',
    hint: 'Six boxes with a lid and a bow, gently turning.',
    build: () => {
      const s = newScene({name: 'Gift box', duration: 6});
      const root = newGroup({name: 'Gift', pos: [0, 0.6, 0]});
      root.keys = [
        {t: 0, pos: [0, 0.55, 0], rot: [0, 0, 0], size: [1, 1, 1], ease: 'smooth'},
        {t: 3, pos: [0, 0.72, 0], rot: [0, 180, 0], size: [1, 1, 1], ease: 'smooth'},
        {t: 6, pos: [0, 0.55, 0], rot: [0, 360, 0], size: [1, 1, 1], ease: 'smooth'},
      ];
      s.nodes = [
        root,
        box('Box', '#d9544a', [1.2, 0.9, 1.2], [0, 0, 0], {parent: root.id}),
        box('Lid', '#f2ddc4', [1.34, 0.16, 1.34], [0, 0.53, 0], {parent: root.id}),
        box('Ribbon', '#f4c96b', [0.18, 1.06, 1.32], [0, 0.08, 0], {parent: root.id}),
        box('Ribbon 2', '#f4c96b', [1.32, 1.06, 0.18], [0, 0.08, 0], {parent: root.id}),
        box('Bow left', '#f4c96b', [0.36, 0.24, 0.16], [-0.3, 0.72, 0], {parent: root.id}),
        box('Bow right', '#f4c96b', [0.36, 0.24, 0.16], [0.3, 0.72, 0], {parent: root.id}),
      ];
      return s;
    },
  },
  {
    id: 'torch',
    label: 'Torch fire',
    hint: 'A stick with three glowing boxes that flicker and rise.',
    build: () => {
      const s = newScene({name: 'Torch fire', duration: 1.6});
      const flames = [
        box('Flame 1', '#ffd27f', [0.4, 0.4, 0.4], [0, 1.5, 0], {emissive: true}),
        box('Flame 2', '#ffae4a', [0.28, 0.28, 0.28], [0, 1.2, 0], {emissive: true}),
        box('Flame 3', '#ff7a2f', [0.18, 0.18, 0.18], [0, 0.95, 0], {emissive: true}),
      ];
      flames.forEach((f, i) => {
        f.keys = [
          {t: 0, pos: f.pos, rot: [0, 0, 0], size: f.size, ease: 'smooth'},
          {t: 0.8 + i * 0.1, pos: [f.pos[0] + 0.06, f.pos[1] + 0.24, f.pos[2]], rot: [0, 90, 0], size: [f.size[0] * 0.7, f.size[1] * 0.7, f.size[2] * 0.7], ease: 'smooth'},
          {t: 1.6, pos: f.pos, rot: [0, 180, 0], size: f.size, ease: 'smooth'},
        ];
      });
      s.nodes = [box('Stick', '#7b5433', [0.16, 0.9, 0.16], [0, 0.45, 0]), ...flames];
      return s;
    },
  },
  ...PRESENT_PRESETS,
];

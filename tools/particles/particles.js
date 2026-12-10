// Bloxd particle model.
//
// An emitter is a shape, a burst of particles and a look. The studio simulates
// it so you can see the effect, and this module writes the Bloxd code that
// plays the same effect in the game with api.playParticleEffect.
//
// The game emits particles itself: one call makes a burst, and the shape is
// just the set of points the bursts are made at. The studio copies that, so the
// preview and the game agree.

// The textures api.playParticleEffect accepts, exactly as the particle reference
// lists them. Anything else is silently dropped by the game.
export const TEXTURES = [
  {name: 'glint', label: 'Glint'},
  {name: 'bubble', label: 'Bubble'},
  {name: 'heart', label: 'Heart'},
  {name: 'critical_hit', label: 'Critical hit'},
  {name: 'drift', label: 'Drift'},
  {name: 'effect_5', label: 'Effect 5'},
  {name: 'arrow', label: 'Arrow'},
  {name: 'generic_2', label: 'Generic 2'},
  {name: 'scary_face', label: 'Scary face'},
  {name: 'soul_0', label: 'Soul'},
  {name: 'square_particle', label: 'Square'},
  {name: 'z-particle', label: 'Z particle'},
  {name: 'fishingFishSilhouette', label: 'Fish silhouette'},
];

export const SHAPES = [
  {id: 'burst', label: 'Burst', hint: 'Everything leaves one point at once.'},
  {id: 'ring', label: 'Ring', hint: 'Points around a circle, thrown outwards.'},
  {id: 'column', label: 'Column', hint: 'Points stacked up, rising.'},
  {id: 'dome', label: 'Dome', hint: 'Points over a half sphere, thrown up.'},
  {id: 'disc', label: 'Disc', hint: 'Points on the floor, drifting up.'},
];

export const PRESETS = [
  {
    id: 'campfire',
    label: 'Campfire',
    hint: 'Warm flames and a little smoke rising.',
    build: () => [
      emitter({name: 'Flames', shape: 'disc', count: 34, rate: 26, radius: 0.35, life: [0.5, 1.1], speed: [0.5, 1.1], size: [0.16, 0.34], gravity: 1.4, colours: ['#ffd27a', '#ff5f1f'], blend: 1}),
      emitter({name: 'Smoke', shape: 'disc', count: 16, rate: 9, radius: 0.5, life: [1.4, 2.6], speed: [0.3, 0.6], size: [0.4, 0.9], gravity: 0.5, colours: ['#8d8f99', '#2e3038'], blend: 0}),
    ],
  },
  {
    id: 'fountain',
    label: 'Water fountain',
    hint: 'A ring that throws water up and out.',
    build: () => [
      emitter({name: 'Water', shape: 'ring', count: 48, rate: 40, radius: 0.7, life: [0.9, 1.6], speed: [2.2, 3.2], size: [0.18, 0.3], gravity: 6.5, colours: ['#d8f6ff', '#3aa6ff'], blend: 1, lift: 1}),
    ],
  },
  {
    id: 'portal',
    label: 'Portal',
    hint: 'A violet dome that breathes and drifts.',
    build: () => [
      emitter({name: 'Portal', shape: 'dome', count: 60, rate: 34, radius: 1.1, life: [1.2, 2.2], speed: [0.2, 0.6], size: [0.24, 0.5], gravity: 0.2, colours: ['#e7c4ff', '#7b3cff'], blend: 1, y: 1.1}),
    ],
  },
  {
    id: 'sparkle',
    label: 'Sparkle',
    hint: 'Small bright stars over a wide disc.',
    build: () => [
      emitter({name: 'Sparkles', shape: 'disc', count: 26, rate: 18, radius: 1.4, life: [0.6, 1.4], speed: [0.1, 0.5], size: [0.12, 0.26], gravity: 0.3, colours: ['#ffffff', '#ffe9a3'], blend: 1}),
    ],
  },
];

let seq = 0;
export function emitter(over = {}) {
  return {
    id: `e${++seq}`,
    name: 'Emitter',
    shape: 'burst',
    count: 36,
    rate: 24,
    radius: 0.8,
    life: [0.8, 1.6],
    speed: [1, 2],
    size: [0.2, 0.45],
    gravity: 3,
    colours: ['#ffd27a', '#ff6a2a'],
    texture: 'glint',
    blend: 1,
    spread: 0.5,
    lift: 0.4,
    x: 0,
    y: 0.2,
    z: 0,
    loop: true,
    ...over,
  };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = () => Math.random();

/** The points a burst is made from, in block units around the emitter. */
export function shapePoints(e) {
  const n = Math.max(1, Math.min(14, Math.round(e.count / 4)));
  const pts = [];
  const r = e.radius;
  for (let i = 0; i < n; i++) {
    if (e.shape === 'burst') { pts.push([0, 0, 0]); break; }
    const a = (i / n) * Math.PI * 2;
    if (e.shape === 'ring') pts.push([Math.cos(a) * r, 0, Math.sin(a) * r]);
    else if (e.shape === 'column') {
      const t = n === 1 ? 0 : i / (n - 1);
      pts.push([Math.cos(a) * r * 0.25, t * e.radius * 2.4, Math.sin(a) * r * 0.25]);
    } else if (e.shape === 'dome') {
      const t = i / Math.max(1, n - 1);
      const phi = t * Math.PI * 0.5;
      pts.push([Math.cos(a) * Math.cos(phi) * r, Math.sin(phi) * r, Math.sin(a) * Math.cos(phi) * r]);
    } else {
      const t = Math.sqrt(i / n);
      pts.push([Math.cos(a) * t * r, 0, Math.sin(a) * t * r]);
    }
  }
  return pts;
}

/** One particle leaves like this. */
export function launch(e, at) {
  const pts = shapePoints(e);
  const base = pts[Math.floor(rnd() * pts.length)] || [0, 0, 0];
  const p = [e.x + base[0], e.y + base[1], e.z + base[2]];
  const life = e.life[0] + rnd() * Math.max(0, e.life[1] - e.life[0]);
  const speed = e.speed[0] + rnd() * Math.max(0, e.speed[1] - e.speed[0]);
  let dir;
  if (e.shape === 'fountain' || e.shape === 'column') {
    dir = [base[0] * 0.5 + (rnd() - 0.5) * e.spread, 1 + e.lift, base[2] * 0.5 + (rnd() - 0.5) * e.spread];
  } else if (e.shape === 'dome' || e.shape === 'ring') {
    const len = Math.hypot(base[0], base[2]) || 1;
    dir = [base[0] / len + (rnd() - 0.5) * e.spread, e.lift + (rnd() - 0.5) * e.spread, base[2] / len + (rnd() - 0.5) * e.spread];
  } else {
    dir = [(rnd() - 0.5) * 2, e.lift + rnd() * 0.9, (rnd() - 0.5) * 2];
  }
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  return {
    at: p,
    pos: [...p],
    vel: [(dir[0] / len) * speed, (dir[1] / len) * speed, (dir[2] / len) * speed],
    life,
    age: at || 0,
    size: e.size[0] + rnd() * Math.max(0, e.size[1] - e.size[0]),
    spin: rnd() * Math.PI * 2,
  };
}

export function step(e, particles, dt) {
  for (const p of particles) {
    p.age += dt;
    p.vel[1] -= e.gravity * dt;
    p.vel[0] *= 1 - 0.8 * dt;
    p.vel[2] *= 1 - 0.8 * dt;
    p.pos[0] += p.vel[0] * dt;
    p.pos[1] += p.vel[1] * dt;
    p.pos[2] += p.vel[2] * dt;
  }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].age >= particles[i].life) particles.splice(i, 1);
}

/* ----------------------------------------------------------------- export */

const rgb = (hex) => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const num = (v) => String(Math.round(v * 100) / 100);

export function generateCode(emitters, options = {}) {
  const opts = {target: 'block', duration: 1.6, loop: true, ...options};
  const lines = [];
  lines.push('// BloxdTools Particle Studio.', '// ' + `${emitters.length} emitter${emitters.length === 1 ? '' : 's'}, ${opts.duration}s${opts.loop ? ', looping' : ''}.`);
  lines.push('// api.playParticleEffect makes one burst; the studio repeats it on a tick.');
  lines.push('const PS_AT = [0, 0, 0]; // where the effect plays, in blocks');
  lines.push(`const PS_DUR = ${num(opts.duration)};`);
  lines.push('const psBursts = [');
  for (const e of emitters) {
    const pts = shapePoints(e);
    const per = Math.max(1, Math.round(e.count / pts.length));
    const c1 = rgb(e.colours[0]);
    const c2 = rgb(e.colours[1]);
    lines.push('  {');
    lines.push(`    every: ${num(Math.max(0.05, 1 / Math.max(1, e.rate)))},`);
    lines.push(`    points: [${pts.map((p) => `[${p.map((v) => num(v)).join(', ')}]`).join(', ')}],`);
    lines.push(`    call: (at) => api.playParticleEffect({`);
    lines.push(`      texture: ${JSON.stringify(e.texture)},`);
    lines.push(`      pos1: [at[0] - 0.02, at[1], at[2] - 0.02], pos2: [at[0] + 0.02, at[1], at[2] + 0.02],`);
    lines.push(`      manualEmitCount: ${per},`);
    lines.push(`      minEmitPower: ${num(e.speed[0])}, maxEmitPower: ${num(e.speed[1])},`);
    lines.push(`      minLifeTime: ${num(e.life[0])}, maxLifeTime: ${num(e.life[1])},`);
    lines.push(`      minSize: ${num(e.size[0])}, maxSize: ${num(e.size[1])},`);
    lines.push(`      gravity: [0, ${num(-e.gravity)}, 0],`);
    lines.push(`      dir1: [${e.shape === 'fountain' || e.shape === 'column' ? '-0.6, 1, -0.6' : '-1, 0.1, -1'}],`);
    lines.push(`      dir2: [${e.shape === 'fountain' || e.shape === 'column' ? '0.6, 2, 0.6' : '1, 1.6, 1'}],`);
    lines.push(`      blendMode: ${e.blend ? 1 : 0},`);
    lines.push(`      velocityGradients: [{ timeFraction: 0, factor: 1, factor2: 1 }],`);
    lines.push(`      colorGradients: [`);
    lines.push(`        { timeFraction: 0, minColor: [${c1.join(', ')}, 1], maxColor: [${c1.join(', ')}, 1] },`);
    lines.push(`        { timeFraction: 1, minColor: [${c2.join(', ')}, 0.2], maxColor: [${c2.join(', ')}, 0.2] },`);
    lines.push(`      ],`);
    lines.push(`    }),`);
    lines.push('  },');
  }
  lines.push('];');
  lines.push(`const psBase = [${num(emitters[0]?.x || 0)}, ${num(emitters[0]?.y || 0)}, ${num(emitters[0]?.z || 0)}];`);
  lines.push(`
// Play the effect at the block, once and then again while PS_LOOP holds.
let psT = 0;
let psLast = 0;
const psStart = (at) => {
  psT = 0;
  PS_AT[0] = at[0];
  PS_AT[1] = at[1];
  PS_AT[2] = at[2];
};
const psPlay = (now) => {
  const dt = psLast ? Math.min(0.1, Math.max(0, (now - psLast) / 1000)) : 0;
  psLast = now;
  psT += dt;
  if (psT > PS_DUR) {
    if (!PS_LOOP) return;
    psT = 0;
  }
  for (const b of psBursts) {
    const n = Math.floor(psT / b.every);
    if (n === b.last) continue;
    b.last = n;
    for (const p of b.points) b.call([PS_AT[0] + p[0], PS_AT[1] + p[1], PS_AT[2] + p[2]]);
  }
};
const PS_LOOP = ${opts.loop ? 'true' : 'false'};`);
  if (opts.target === 'block') {
    lines.push(`
// A code block: the effect plays where the block is.
const psFace = api.getPlayerFacingInfo(myId).dir;
psStart([thisPos[0] + psFace[0] * 2, thisPos[1] + 1, thisPos[2] + psFace[2] * 2]);
psPlay(0);
let psClock = 0;
tick = (ms) => {
  psClock += ms;
  psPlay(psClock);
};`);
  } else {
    lines.push(`
// World Code: psStart(pos) puts the effect somewhere and starts it.
psStart([${num(emitters[0]?.x || 0)}, ${num(emitters[0]?.y || 0)}, ${num(emitters[0]?.z || 0)}]);
let psClock = 0;
tick = (ms) => {
  psClock += ms;
  psPlay(psClock);
};`);
  }
  const code = lines.join('\n');
  return {code, chars: code.length, lines: code.split('\n').length, over: code.length > 16000 || code.split('\n').length > 500};
}

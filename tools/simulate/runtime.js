/*
 * A deterministic mock of the Bloxd world runtime.
 *
 * The point is to watch world code run: ticks are stepped by hand, timers are
 * driven by a virtual clock instead of the browser, and every api.* call is
 * recorded so you can see what a tick actually does. No real game is involved,
 * so nothing here needs a network or a world.
 */

export const SOUNDS = [
  'harp_pling', 'bass', 'bassattack', 'sonarBeep', 'trumpetNote1',
  'snare', 'hat', 'bd',
];

export const EVENTS = ['onTick', 'onPlayerJoin', 'onPlayerLeave'];

const CALL_COST = {
  getPlayerIds: 1,
  getPlayerPosition: 1,
  setPlayerPosition: 1,
  sendMessage: 2,
  playSound: 2,
  log: 1,
  setBlock: 3,
  getBlock: 1,
  setBlockRect: 6,
  damagePlayer: 1,
  healPlayer: 1,
  kickPlayer: 1,
  now: 0,
};

const MAX_LOG = 400;

/** Cheap, readable "did it even parse" check that keeps the line number. */
export function compile(code, api) {
  const hooks = { tick: [], join: [], leave: [] };
  const timers = [];
  let seq = 0;

  const host = {
    api,
    onTick: (fn) => { if (typeof fn === 'function') hooks.tick.push(fn); },
    onPlayerJoin: (fn) => { if (typeof fn === 'function') hooks.join.push(fn); },
    onPlayerLeave: (fn) => { if (typeof fn === 'function') hooks.leave.push(fn); },
    setTimeout: (fn, ms) => {
      const id = ++seq;
      timers.push({ id, fn, due: api.now() + Math.max(0, Number(ms) || 0), every: 0 });
      return id;
    },
    setInterval: (fn, ms) => {
      const id = ++seq;
      const period = Math.max(1, Number(ms) || 1);
      timers.push({ id, fn, due: api.now() + period, every: period });
      return id;
    },
    clearTimeout: (id) => {
      const at = timers.findIndex((timer) => timer.id === id);
      if (at >= 0) timers.splice(at, 1);
    },
    clearInterval: (id) => {
      const at = timers.findIndex((timer) => timer.id === id);
      if (at >= 0) timers.splice(at, 1);
    },
    console: { log: (...args) => api.log(...args), warn: (...args) => api.log(...args), error: (...args) => api.log(...args) },
  };
  host.window = host;

  const names = Object.keys(host);
  const values = names.map((name) => host[name]);
  // Strict mode keeps accidental globals from leaking into the page.
  const body = `'use strict';\n${code}`;
  const fn = new Function(...names, body);
  fn(...values);
  return { hooks, timers };
}

/** Line number inside the user's code for an error thrown while running it. */
function errorLine(error, bodyOffset = 3) {
  const stack = String(error && error.stack ? error.stack : '');
  const match = stack.match(/<anonymous>:(\d+):(\d+)/) || stack.match(/Function:(\d+):(\d+)/);
  if (!match) return null;
  const line = Number(match[1]) - bodyOffset;
  return line > 0 ? { line, column: Number(match[2]) } : null;
}

export function createSim({ tickMs = 50, code = '' } = {}) {
  const sim = {
    tick: 0,
    tickMs,
    time: 0,
    running: false,
    breakAt: new Set(),
    code,
    players: [],
    log: [],
    calls: new Map(),
    callSeq: [],
    errors: [],
    hooks: { tick: [], join: [], leave: [] },
    timers: [],
    started: false,
    tickTimes: [],
  };

  let nextPlayer = 1;

  const push = (kind, text) => {
    sim.log.push({ tick: sim.tick, kind, text: String(text) });
    if (sim.log.length > MAX_LOG) sim.log.splice(0, sim.log.length - MAX_LOG);
  };

  const record = (name, args) => {
    const entry = sim.calls.get(name) || { name, count: 0, last: [] };
    entry.count += 1;
    entry.last.push(`t=${sim.tick}`);
    if (entry.last.length > 5) entry.last.shift();
    sim.calls.set(name, entry);
    sim.callSeq.push({ tick: sim.tick, name, cost: CALL_COST[name] ?? 1 });
    if (sim.callSeq.length > 4000) sim.callSeq.splice(0, 1000);
  };

  const player = (id) => sim.players.find((p) => p.id === id);

  const api = {
    now: () => sim.time,
    getPlayerIds: () => {
      record('getPlayerIds');
      return sim.players.filter((p) => p.alive).map((p) => p.id);
    },
    getPlayerName: (id) => {
      record('getPlayerName');
      return player(id)?.name ?? null;
    },
    getPlayerPosition: (id) => {
      record('getPlayerPosition');
      const p = player(id);
      return p ? [p.x, p.y, p.z] : null;
    },
    setPlayerPosition: (id, x, y, z) => {
      record('setPlayerPosition', [id, x, y, z]);
      const p = player(id);
      if (!p) return false;
      p.x = Number(x) || 0;
      p.y = Number(y) || 0;
      p.z = Number(z) || 0;
      return true;
    },
    sendMessage: (id, message) => {
      record('sendMessage', [id, message]);
      const p = player(id);
      if (p) p.messages += 1;
      push('message', `${p ? p.name : id}: ${message}`);
      return true;
    },
    log: (...args) => {
      record('log', args);
      push('log', args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));
      return true;
    },
    playSound: (id, name, volume, rate) => {
      record('playSound', [id, name, volume, rate]);
      const p = player(id);
      if (p) p.sounds += 1;
      if (!SOUNDS.includes(String(name))) {
        push('warn', `${name} is not a note sound - the game would stay silent`);
        return false;
      }
      push('sound', `${p ? p.name : id} hears ${name}${rate ? ` at rate ${rate}` : ''}`);
      return true;
    },
    setBlock: (x, y, z, block) => {
      record('setBlock', [x, y, z, block]);
      push('block', `set ${block} at ${x},${y},${z}`);
      return true;
    },
    getBlock: (x, y, z) => {
      record('getBlock', [x, y, z]);
      return 'air';
    },
    setBlockRect: (x1, y1, z1, x2, y2, z2, block) => {
      record('setBlockRect', [x1, y1, z1, x2, y2, z2, block]);
      push('block', `set ${block} in ${x1},${y1},${z1} - ${x2},${y2},${z2}`);
      return true;
    },
    damagePlayer: (id, amount = 1) => {
      record('damagePlayer', [id, amount]);
      const p = player(id);
      if (!p) return false;
      p.health = Math.max(0, p.health - Number(amount || 1));
      if (p.health === 0) p.alive = false;
      push('event', `${p.name} took ${amount} damage (${p.health} hp)`);
      return true;
    },
    healPlayer: (id, amount = 1) => {
      record('healPlayer', [id, amount]);
      const p = player(id);
      if (!p) return false;
      p.health = Math.min(100, p.health + Number(amount || 1));
      return true;
    },
    kickPlayer: (id, reason) => {
      record('kickPlayer', [id, reason]);
      const p = player(id);
      if (!p) return false;
      p.alive = false;
      push('event', `${p.name} was kicked${reason ? `: ${reason}` : ''}`);
      for (const handler of sim.hooks.leave) fire(handler, 'onPlayerLeave', id);
      return true;
    },
  };

  sim.api = api;

  sim.load = (source) => {
    sim.code = source;
    sim.reset();
    try {
      const compiled = compile(source, api);
      sim.hooks = compiled.hooks;
      sim.timers = compiled.timers;
      sim.started = true;
      push('event', 'Script loaded');
      return { ok: true };
    } catch (error) {
      sim.started = false;
      const at = errorLine(error);
      sim.errors.push({ tick: sim.tick, message: error.message, line: at?.line ?? null, column: at?.column ?? null });
      push('error', `${error.message}${at ? ` (line ${at.line})` : ''}`);
      return { ok: false, error, line: at?.line ?? null };
    }
  };

  sim.spawn = (name) => {
    const id = `p${nextPlayer++}`;
    const index = sim.players.length;
    const p = {
      id,
      name: name || `Player${nextPlayer - 1}`,
      x: (index % 4) * 3,
      y: 0,
      z: Math.floor(index / 4) * 3,
      health: 100,
      alive: true,
      messages: 0,
      sounds: 0,
    };
    sim.players.push(p);
    push('event', `${p.name} joined at ${p.x},${p.y},${p.z}`);
    for (const handler of sim.hooks.join) fire(handler, 'onPlayerJoin', p.id);
    return p;
  };

  sim.kickAll = () => {
    sim.players.forEach((p) => { p.alive = false; });
    sim.players = [];
    push('event', 'All players left');
  };

  const fire = (fn, label, arg) => {
    try {
      fn(arg);
    } catch (error) {
      const at = errorLine(error);
      sim.errors.push({ tick: sim.tick, message: `${label}: ${error.message}`, line: at?.line ?? null });
      push('error', `${label} threw ${error.message}${at ? ` (line ${at.line})` : ''}`);
    }
  };

  sim.step = () => {
    sim.tick += 1;
    sim.time = sim.tick * sim.tickMs;
    // Timers first: the browser would fire them between frames.
    const due = sim.timers.filter((timer) => timer.due <= sim.time).sort((a, b) => a.due - b.due);
    for (const timer of due) {
      if (!sim.timers.includes(timer)) continue;
      if (timer.every) timer.due += timer.every;
      else sim.timers.splice(sim.timers.indexOf(timer), 1);
      fire(() => timer.fn(), 'setTimeout');
    }

    for (const handler of sim.hooks.tick) fire(handler, 'onTick');

    const calls = sim.callSeq.filter((c) => c.tick === sim.tick);
    const units = calls.reduce((n, c) => n + c.cost, 0);
    sim.tickTimes.push({ tick: sim.tick, calls: calls.length, units });
    if (sim.tickTimes.length > 200) sim.tickTimes.shift();
    return { calls: calls.length, units };
  };

  /** Run ticks until `n` of them are done, a breakpoint hits, or an error lands. */
  sim.run = (n = 1) => {
    const goal = sim.tick + n;
    let ran = 0;
    while (sim.tick < goal) {
      if (sim.breakAt.has(sim.tick + 1)) {
        return { ran, stopped: 'breakpoint' };
      }
      if (sim.errors.some((e) => e.tick === sim.tick)) {
        return { ran, stopped: 'error' };
      }
      sim.step();
      ran += 1;
    }
    return { ran, stopped: null };
  };

  sim.reset = () => {
    sim.tick = 0;
    sim.time = 0;
    sim.log = [];
    sim.calls = new Map();
    sim.callSeq = [];
    sim.errors = [];
    sim.timers = [];
    sim.tickTimes = [];
    sim.started = false;
    sim.hooks = { tick: [], join: [], leave: [] };
    sim.players = [];
    nextPlayer = 1;
    return sim;
  };

  sim.stats = () => {
    const worst = sim.tickTimes.reduce((best, row) => (row.units > (best?.units ?? -1) ? row : best), null);
    const last = sim.tickTimes[sim.tickTimes.length - 1] || { calls: 0, units: 0 };
    return {
      tick: sim.tick,
      time: sim.time,
      alive: sim.players.filter((p) => p.alive).length,
      callsLast: last.calls,
      unitsLast: last.units,
      worst: worst ? { tick: worst.tick, calls: worst.calls, units: worst.units } : null,
      totalCalls: sim.callSeq.length,
      errors: sim.errors.length,
    };
  };

  if (code) sim.load(code);
  return sim;
}

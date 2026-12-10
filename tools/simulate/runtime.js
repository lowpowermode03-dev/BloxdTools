/*
 * A deterministic mock of the Bloxd world runtime.
 *
 * The api object is built from the real method list (assets/bloxd-api.js), so a
 * script that calls something Bloxd does not have fails here the same way it
 * would fail in game, and every documented method is at least callable. Methods
 * whose state matters (players, blocks, items, sounds) are modelled; the rest
 * record their call and return a value of the documented type.
 *
 * Callbacks are assigned, not registered: `tick = (ms) => {}`, never `onTick(fn)`.
 * The script runs inside a `with` scope holding every callback name, so those
 * assignments land somewhere the stepper can call.
 *
 * Ticks are stepped by hand, timers run on a virtual clock, and every api.* call
 * is recorded, so nothing here needs a network or a real world.
 */

import { API, CALLBACK_NAMES, SOUNDS } from '../../assets/bloxd-api.js';
import { BLOCK_SET, ITEM_SET } from '../../assets/bloxd-names.js';

export { SOUNDS };
export const EVENTS = [...CALLBACK_NAMES];

const SOUND_PREFIXES = new Set();
for (const sound of SOUNDS) {
  for (let end = 3; end <= sound.length; end += 1) SOUND_PREFIXES.add(sound.slice(0, end));
}
const knownSound = (name) => SOUNDS.includes(name) || SOUND_PREFIXES.has(String(name).replace(/\d+$/, ''));
const knownBlock = (name) => BLOCK_SET.has(name) || BLOCK_SET.has(String(name).split(' [')[0].trim());
const knownItem = (name) => ITEM_SET.has(name);

const CALL_COST = {
  getPlayerIds: 1,
  getPosition: 1,
  setPosition: 1,
  sendMessage: 2,
  broadcastMessage: 3,
  playSound: 2,
  broadcastSound: 3,
  setBlock: 3,
  getBlock: 1,
  setBlockRect: 6,
  applyHealthChange: 1,
  kickPlayer: 1,
  now: 0,
};

const MAX_LOG = 400;

/** A value of the documented return type, for methods the simulator does not model. */
function defaultReturn(method) {
  const type = method.returns?.type || '';
  if (!type || /^\s*$/.test(type) || type === 'void') return undefined;
  if (type.includes('[]')) return [];
  if (/boolean/.test(type)) return false;
  if (/number/.test(type)) return 0;
  if (/string/.test(type)) return '';
  return null;
}

/** Line number inside the user's code for an error thrown while running it. */
export function errorLine(error, bodyOffset = 0) {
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
    mobs: [],
    blocks: new Map(),
    log: [],
    calls: new Map(),
    callSeq: [],
    errors: [],
    callbacks: {},
    timers: [],
    started: false,
    tickTimes: [],
  };

  let nextPlayer = 1;
  let nextMob = 1;
  let timerSeq = 0;

  const push = (kind, text) => {
    sim.log.push({ tick: sim.tick, kind, text: String(text) });
    if (sim.log.length > MAX_LOG) sim.log.splice(0, sim.log.length - MAX_LOG);
  };

  const record = (name, args = []) => {
    const entry = sim.calls.get(name) || { name, count: 0, last: [] };
    entry.count += 1;
    entry.last.push(`t=${sim.tick}`);
    if (entry.last.length > 5) entry.last.shift();
    sim.calls.set(name, entry);
    sim.callSeq.push({ tick: sim.tick, name, cost: CALL_COST[name] ?? 1 });
    if (sim.callSeq.length > 4000) sim.callSeq.splice(0, 1000);
    return args;
  };

  const player = (id) => sim.players.find((p) => p.id === id);
  const show = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
  const messageText = (message) => {
    if (Array.isArray(message)) {
      return message.map((part) => (typeof part === 'string' ? part : part?.text ?? part?.icon ?? '')).join('');
    }
    return String(message);
  };

  /* ------------------------------------------------------------ implementations */
  const impl = {
    now: () => sim.time,

    getPlayerIds() {
      record('getPlayerIds');
      return sim.players.filter((p) => p.alive).map((p) => p.id);
    },

    getPosition(entityId) {
      record('getPosition', [entityId]);
      const p = player(entityId);
      return p ? [p.x, p.y, p.z] : null;
    },

    setPosition(entityId, x, y, z) {
      record('setPosition', [entityId, x, y, z]);
      const p = player(entityId);
      if (!p) {
        push('warn', `setPosition for unknown entity ${show(entityId)} - get the id from a callback or getPlayerIds()`);
        return false;
      }
      p.x = Number(x) || 0;
      p.y = Number(y) || 0;
      p.z = Number(z) || 0;
      push('move', `${p.name} -> ${p.x}, ${p.y}, ${p.z}`);
      return true;
    },

    getEntityHeading(entityId) {
      record('getEntityHeading', [entityId]);
      return 0;
    },

    getPlayerFacingInfo(playerId) {
      record('getPlayerFacingInfo', [playerId]);
      const p = player(playerId);
      if (!p) return null;
      return { camPos: [p.x, p.y + 1.6, p.z], dir: [0, 0, -1], angleDir: { pitch: 0, yaw: 0 }, moveHeading: 0 };
    },

    sendMessage(playerId, message, style) {
      record('sendMessage', [playerId, message, style]);
      const p = player(playerId);
      if (!p) {
        push('warn', `sendMessage to unknown player ${playerId}`);
        return false;
      }
      p.messages += 1;
      push('message', `${p.name}: ${messageText(message)}`);
      return true;
    },

    broadcastMessage(message, style) {
      record('broadcastMessage', [message, style]);
      push('message', `everyone: ${messageText(message)}`);
      return true;
    },

    playSound(playerId, soundName, volume = 1, rate = 1, posSettings) {
      record('playSound', [playerId, soundName, volume, rate, posSettings]);
      const p = player(playerId);
      if (!p) {
        push('warn', `playSound for unknown player ${show(playerId)} - the call is silent`);
        return false;
      }
      p.sounds += 1;
      if (!knownSound(soundName)) {
        push('warn', `"${soundName}" is not a sound name - the game stays silent`);
        return false;
      }
      if (Number(volume) > 1 || Number(volume) < 0) push('warn', `volume ${volume} is outside 0-1`);
      push('sound', `${p.name} hears ${soundName}${rate !== 1 ? ` at rate ${rate}` : ''}`);
      return true;
    },

    broadcastSound(soundName, volume = 1, rate = 1, posSettings, exceptPlayerId) {
      record('broadcastSound', [soundName, volume, rate, posSettings, exceptPlayerId]);
      if (!knownSound(soundName)) {
        push('warn', `"${soundName}" is not a sound name - the game stays silent`);
        return false;
      }
      push('sound', `everyone hears ${soundName}${rate !== 1 ? ` at rate ${rate}` : ''}`);
      return true;
    },

    playClientPredictedSound(playerId, soundName, volume = 1, rate = 1) {
      record('playClientPredictedSound', [playerId, soundName, volume, rate]);
      return impl.playSound(playerId, soundName, volume, rate);
    },

    playParticleEffect(opts, clientPredictedBy) {
      record('playParticleEffect', [opts, clientPredictedBy]);
      const at = Array.isArray(opts?.pos1) ? opts.pos1.map((v) => Math.round(Number(v) * 100) / 100).join(', ') : 'nowhere';
      const texture = opts?.texture ? `"${opts.texture}"` : `preset "${opts?.presetId}"`;
      push('particle', `${texture} at ${at} (${opts?.manualEmitCount ?? 'auto'} particles)`);
      return true;
    },

    setBlock(x, y, z, blockName) {
      record('setBlock', [x, y, z, blockName]);
      if (!knownBlock(blockName)) {
        push('warn', `setBlock: "${blockName}" is not a block name, nothing is placed`);
        return false;
      }
      sim.blocks.set(`${x},${y},${z}`, blockName);
      push('block', `${blockName} at ${x}, ${y}, ${z}`);
      return true;
    },

    getBlock(x, y, z) {
      record('getBlock', [x, y, z]);
      return sim.blocks.get(`${x},${y},${z}`) || 'Air';
    },

    setBlockRect(pos1, pos2, blockName) {
      record('setBlockRect', [pos1, pos2, blockName]);
      const [ax, ay, az] = Array.isArray(pos1) ? pos1 : [0, 0, 0];
      const [bx, by, bz] = Array.isArray(pos2) ? pos2 : [0, 0, 0];
      if (!Array.isArray(pos1) || !Array.isArray(pos2)) {
        push('warn', 'setBlockRect wants two [x, y, z] arrays, e.g. setBlockRect([0, 0, 0], [2, 0, 2], "Stone")');
        return false;
      }
      if (!knownBlock(blockName)) {
        push('warn', `setBlockRect: "${blockName}" is not a block name`);
        return false;
      }
      const lo = [Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz)];
      const hi = [Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz)];
      let count = 0;
      for (let x = lo[0]; x <= hi[0]; x += 1) {
        for (let y = lo[1]; y <= hi[1]; y += 1) {
          for (let z = lo[2]; z <= hi[2]; z += 1) {
            sim.blocks.set(`${x},${y},${z}`, blockName);
            count += 1;
          }
        }
      }
      push('block', `${blockName} over ${count} block${count === 1 ? '' : 's'} (${lo.join(',')} - ${hi.join(',')})`);
      return true;
    },

    giveItem(playerId, itemName, itemAmount = 1, attributes) {
      record('giveItem', [playerId, itemName, itemAmount, attributes]);
      const p = player(playerId);
      if (!p) return false;
      if (!knownItem(itemName)) {
        push('warn', `giveItem: "${itemName}" is not an item name`);
        return false;
      }
      const amount = Number(itemAmount) || 1;
      p.inventory.set(itemName, Math.max(0, (p.inventory.get(itemName) || 0) + amount));
      push('item', `${p.name} ${amount >= 0 ? 'gained' : 'lost'} ${Math.abs(amount)} ${itemName}`);
      return true;
    },

    getInventoryItemAmount(playerId, itemName) {
      record('getInventoryItemAmount', [playerId, itemName]);
      return player(playerId)?.inventory.get(itemName) || 0;
    },

    getHeldItem(playerId) {
      record('getHeldItem', [playerId]);
      return null;
    },

    applyEffect(lifeformId, effectName, duration, customEffectInfo) {
      record('applyEffect', [lifeformId, effectName, duration, customEffectInfo]);
      const p = player(lifeformId);
      if (!p) return false;
      p.effects.set(effectName, Number(duration) || 0);
      push('effect', `${p.name} gains ${effectName}${duration ? ` for ${duration}` : ''}`);
      return true;
    },

    removeEffect(lifeformId, effectName) {
      record('removeEffect', [lifeformId, effectName]);
      player(lifeformId)?.effects.delete(effectName);
      return true;
    },

    getEffectLevel(lifeformId, name) {
      record('getEffectLevel', [lifeformId, name]);
      return player(lifeformId)?.effects.has(name) ? 1 : 0;
    },

    getHealth(playerId) {
      record('getHealth', [playerId]);
      return player(playerId)?.health ?? 0;
    },

    setHealth(playerId, health) {
      record('setHealth', [playerId, health]);
      const p = player(playerId);
      if (!p) return false;
      p.health = Number(health) || 0;
      if (p.health <= 0) p.alive = false;
      push('health', `${p.name} set to ${p.health} hp`);
      return true;
    },

    applyHealthChange(entityId, healthChange, options) {
      record('applyHealthChange', [entityId, healthChange, options]);
      const p = player(entityId);
      if (!p) return false;
      p.health = Math.max(0, Math.min(100, p.health + (Number(healthChange) || 0)));
      if (p.health === 0) p.alive = false;
      push('health', `${p.name} ${healthChange >= 0 ? 'heals' : 'takes'} ${Math.abs(healthChange)} (${p.health} hp)`);
      return true;
    },

    kickPlayer(playerId, reason) {
      record('kickPlayer', [playerId, reason]);
      const p = player(playerId);
      if (!p) return false;
      p.alive = false;
      push('event', `${p.name} was kicked${reason ? `: ${reason}` : ''}`);
      fireCallback('onPlayerLeave', p.id, false);
      return true;
    },

    setPlayerDbValue(playerId, key, value) {
      record('setPlayerDbValue', [playerId, key, value]);
      player(playerId)?.db.set(key, value);
      return true;
    },

    getPlayerDbValue(playerId, key) {
      record('getPlayerDbValue', [playerId, key]);
      return player(playerId)?.db.get(key) ?? null;
    },

    attemptSpawnMob(mobType, x, y, z, opts) {
      record('attemptSpawnMob', [mobType, x, y, z, opts]);
      const mob = { id: `m${nextMob++}`, type: mobType, x: Number(x) || 0, y: Number(y) || 0, z: Number(z) || 0 };
      sim.mobs.push(mob);
      push('mob', `${mobType} spawned at ${mob.x}, ${mob.y}, ${mob.z}`);
      return mob.id;
    },

    getMobIds() {
      record('getMobIds');
      return sim.mobs.map((mob) => mob.id);
    },

    raycastForBlock(fromPos, dirVec) {
      record('raycastForBlock', [fromPos, dirVec]);
      return { position: null, blockName: null, normal: null, distance: null };
    },

    isMobile: () => false,
    canOpenStandardChest: () => true,
  };

  // Every documented method is callable; unmodelled ones record the call and
  // return a value of the documented type.
  const api = {};
  for (const method of API) {
    api[method.name] = (...args) => {
      const extra = args.length > method.params.length;
      record(method.name, args);
      const shown = args.map((arg) => show(arg)).join(', ');
      push('call', `api.${method.name}(${shown})` + (extra ? ` <- ${args.length} args, ${method.params.length} documented` : '')
        + (method.returns?.type && !/void/.test(method.returns.type) ? ` -> ${show(defaultReturn(method))}` : ''));
      return defaultReturn(method);
    };
  }
  Object.assign(api, impl);
  sim.api = api;

  /* ------------------------------------------------------------ execution */
  const timerHost = {
    setTimeout: (fn, ms) => {
      const id = ++timerSeq;
      sim.timers.push({ id, fn, due: sim.time + Math.max(0, Number(ms) || 0), every: 0 });
      return id;
    },
    setInterval: (fn, ms) => {
      const id = ++timerSeq;
      const period = Math.max(1, Number(ms) || 1);
      sim.timers.push({ id, fn, due: sim.time + period, every: period });
      return id;
    },
    clearTimeout: (id) => {
      const at = sim.timers.findIndex((timer) => timer.id === id);
      if (at >= 0) sim.timers.splice(at, 1);
    },
  };
  timerHost.clearInterval = timerHost.clearTimeout;

  const consoleHost = {
    log: (...args) => push('log', args.map(show).join(' ')),
    warn: (...args) => push('log', args.map(show).join(' ')),
    error: (...args) => push('log', args.map(show).join(' ')),
    info: (...args) => push('log', args.map(show).join(' ')),
  };

  const fireCallback = (name, ...args) => {
    const fn = sim.callbacks[name];
    if (typeof fn !== 'function') return false;
    try {
      fn(...args);
      return true;
    } catch (error) {
      const at = errorLine(error);
      sim.errors.push({ tick: sim.tick, message: `${name}: ${error.message}`, line: at?.line ?? null });
      push('error', `${name} threw ${error.message}${at ? ` (line ${at.line})` : ''}`);
      return false;
    }
  };
  sim.fireCallback = fireCallback;

  sim.load = (source) => {
    sim.code = source;
    sim.reset();
    try {
      // World code may import helpers; the simulator provides them directly.
      const withoutImports = source.replace(/^\s*import\s+[^;]*;?\s*$/gm, '');
      if (withoutImports !== source) push('event', 'import statements are provided by the simulator');
      const scope = {
        api,
        ...timerHost,
        console: consoleHost,
        JSON,
        Math,
        Date,
        Number,
        String,
        Boolean,
        Array,
        Object,
        Map,
        Set,
        isNaN,
        parseInt,
        parseFloat,
      };
      for (const name of CALLBACK_NAMES) scope[name] = undefined;
      const names = Object.keys(scope);
      const values = names.map((name) => scope[name]);
      // `with` needs sloppy mode, so this function must not be strict.
      const body = `with (__scope) {\n${withoutImports}\n}`;
      const factory = new Function('__scope', ...names, body); // eslint-disable-line no-new-func
      const run = factory.call(scope, scope, ...values);
      void run;
      for (const name of CALLBACK_NAMES) {
        if (typeof scope[name] === 'function') sim.callbacks[name] = scope[name];
      }
      sim.started = true;
      const handlers = Object.keys(sim.callbacks);
      push('event', `Script loaded (${handlers.length ? `callbacks: ${handlers.join(', ')}` : 'no callbacks assigned'})`);
      return { ok: true, callbacks: handlers };
    } catch (error) {
      sim.started = false;
      const at = errorLine(error, 1);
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
      inventory: new Map(),
      effects: new Map(),
      db: new Map(),
    };
    sim.players.push(p);
    push('event', `${p.name} joined at ${p.x}, ${p.y}, ${p.z}`);
    fireCallback('onPlayerJoin', p.id, false);
    return p;
  };

  sim.kickAll = () => {
    for (const p of sim.players) {
      if (p.alive) fireCallback('onPlayerLeave', p.id, false);
      p.alive = false;
    }
    sim.players = [];
    push('event', 'All players left');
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
      try {
        timer.fn();
      } catch (error) {
        const at = errorLine(error);
        sim.errors.push({ tick: sim.tick, message: `timer: ${error.message}`, line: at?.line ?? null });
        push('error', `timer threw ${error.message}${at ? ` (line ${at.line})` : ''}`);
      }
    }

    if (sim.callbacks.tick) fireCallback('tick', sim.tickMs);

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
      if (sim.breakAt.has(sim.tick + 1)) return { ran, stopped: 'breakpoint' };
      if (sim.errors.some((e) => e.tick === sim.tick)) return { ran, stopped: 'error' };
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
    sim.callbacks = {};
    sim.players = [];
    sim.mobs = [];
    sim.blocks = new Map();
    nextPlayer = 1;
    nextMob = 1;
    timerSeq = 0;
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
      callbacks: Object.keys(sim.callbacks),
    };
  };

  if (code) sim.load(code);
  return sim;
}

/* Tick Simulator: paste world code, spawn fake players, step the loop by hand. */

import { $, on, int, clamp, fmt, toast } from '../../assets/lab.js';
import { createSim } from './runtime.js';

const EXAMPLES = {
  chime: `onPlayerJoin = (playerId) => {
  api.sendMessage(playerId, 'Welcome to the server');
  api.playSound(playerId, 'harp_pling', 0.6, 1.25);
};

tick = (ms) => {
  const players = api.getPlayerIds();
  if (players.length) console.log('players online:', players.length);
};`,
  counter: `let shown = 0;
let uptime = 0;

tick = (ms) => {
  uptime += ms;
  if (uptime - shown < 1000) return;
  shown = uptime;
  const seconds = Math.round(uptime / 1000);
  for (const id of api.getPlayerIds()) {
    api.sendMessage(id, 'Uptime ' + seconds + 's');
  }
};`,
  costly: `// The shape the linter warns about: every tick, every player, every block
// of a 6x6 pedestal - three nested loops on a 20 Hz budget.
let since = 0;

tick = (ms) => {
  since += ms;
  if (since < 500) return;
  since = 0;
  for (const id of api.getPlayerIds()) {
    for (let x = 0; x < 6; x++) {
      for (let z = 0; z < 6; z++) {
        api.setBlock(x, 0, z, 'Block of Gold');
      }
    }
    api.playSound(id, 'bass', 0.4, 1);
  }
};`,
};

function init() {
  const codeEl = $('#code');
  const logEl = $('#log');
  const breakEl = $('#breakAt');

  let sim = null;
  let dirty = true;
  let pausedAt = null;

  const opts = () => ({
    tickMs: clamp(int($('#tickMs').value, 50), 10, 1000),
    players: clamp(int($('#players').value, 2), 0, 8),
  });

  function build() {
    const o = opts();
    sim = createSim({ tickMs: o.tickMs });
    sim.load(codeEl.value);
    for (let i = 0; i < o.players; i++) sim.spawn();
    dirty = false;
    pausedAt = null;
    return sim;
  }

  function ensure() {
    if (!sim || dirty) build();
    return sim;
  }

  function render() {
    const s = sim;
    const stats = s ? s.stats() : null;
    $('#outTick').textContent = stats ? fmt(stats.tick) : '0';
    $('#outTime').textContent = stats ? `${fmt(stats.time)} ms` : '0 ms';
    $('#outAlive').textContent = stats ? `${stats.alive} / ${s.players.length}` : '0 / 0';
    $('#outCalls').textContent = stats ? fmt(stats.callsLast) : '0';
    $('#outUnits').textContent = stats ? fmt(stats.unitsLast) : '0';
    $('#outWorst').textContent = stats && stats.worst
      ? `tick ${stats.worst.tick} - ${fmt(stats.worst.calls)} calls`
      : 'nothing yet';
    $('#stateTag').textContent = pausedAt !== null ? `paused at ${pausedAt}` : (stats && stats.tick ? 'running' : 'ready');

    if (!s) {
      logEl.innerHTML = '<p class="con-empty">Press Step or Run to start the loop.</p>';
      $('#playersBody').innerHTML = '';
      $('#callsBody').innerHTML = '';
      $('#logTag').textContent = '0 lines';
      return;
    }

    logEl.innerHTML = s.log.length
      ? s.log.map((row) => `<div class="con-row con-${row.kind}"><span class="con-t">${row.tick}</span><span class="con-x">${escapeHtml(row.text)}</span></div>`).join('')
      : '<p class="con-empty">Nothing logged yet.</p>';
    logEl.scrollTop = logEl.scrollHeight;
    $('#logTag').textContent = `${s.log.length} line${s.log.length === 1 ? '' : 's'}`;

    $('#playersBody').innerHTML = s.players.length
      ? s.players.map((p) => `<tr class="${p.alive ? '' : 'is-out'}">
          <td>${escapeHtml(p.name)}</td>
          <td class="num">${p.x}, ${p.y}, ${p.z}</td>
          <td class="num">${p.health}</td>
          <td class="num">${p.messages}</td>
          <td class="num">${p.sounds}</td>
        </tr>`).join('')
      : '<tr><td colspan="5" class="dim">No players spawned.</td></tr>';

    const calls = [...s.calls.values()].sort((a, b) => b.count - a.count);
    $('#callsBody').innerHTML = calls.length
      ? calls.map((row) => `<tr><td class="mono">${row.name}</td><td class="num">${fmt(row.count)}</td><td class="num">${row.last[row.last.length - 1] || '-'}</td></tr>`).join('')
      : '<tr><td colspan="3" class="dim">No api calls yet.</td></tr>';
  }

  const escapeHtml = (value) => String(value).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  function loadCode() {
    build();
    render();
    toast('Script loaded');
  }

  function step() {
    ensure();
    const res = sim.step();
    pausedAt = null;
    render();
    return res;
  }

  function run(n) {
    ensure();
    sim.breakAt = new Set();
    const at = int(breakEl.value, 0);
    if (at > 0) sim.breakAt.add(at);
    const result = sim.run(n);
    pausedAt = result.stopped === 'breakpoint' ? sim.tick + 1 : null;
    render();
    if (result.stopped === 'error') toast('Tick stopped on an error');
    return result;
  }

  function restart() {
    build();
    render();
  }

  on($('#stepBtn'), 'click', () => step());
  on($('#runBtn'), 'click', () => run(20));
  on($('#restartBtn'), 'click', () => restart());
  on($('#spawnBtn'), 'click', () => {
    if (!sim) build();
    sim.spawn();
    render();
  });
  on($('#code'), 'input', () => { dirty = true; });
  on($('#example'), 'change', () => {
    codeEl.value = EXAMPLES[$('#example').value] || EXAMPLES.chime;
    dirty = true;
    restart();
  });
  for (const id of ['#players', '#tickMs']) {
    on($(id), 'change', () => { dirty = true; restart(); });
  }
  on($('#code'), 'keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      run(20);
    }
  });

  codeEl.value = EXAMPLES.chime;
  restart();

  window.loopSim = {
    createSim,
    get sim() { return sim; },
    step,
    run,
    restart,
    build,
    examples: EXAMPLES,
  };
}

if (document.readyState !== 'loading') init();
else document.addEventListener('DOMContentLoaded', init);

/* Tick Clock — seconds ↔ ticks ↔ milliseconds, plus beat maths. */

import { $, on, num, clamp, copy, fmt } from '../../assets/lab.js';

export const TPS = 20;

export const ticksToMs = (ticks) => (ticks / TPS) * 1000;
export const msToTicks = (ms) => (ms / 1000) * TPS;
export const beatsToMs = (bpm, noteValue) => (60000 / bpm) * (4 / noteValue);

const DELAYS = [
  ['One tick', 1],
  ['Instant step', 2],
  ['Quick pulse', 4],
  ['Quarter second', 5],
  ['Half second', 10],
  ['One second', 20],
  ['Two seconds', 40],
  ['Five seconds', 100],
  ['Ten seconds', 200],
  ['One minute', 1200],
];

function round(value, digits = 3) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function init() {
  const ticksEl = $('#ticks'), secEl = $('#seconds'), msEl = $('#ms');
  const bpmEl = $('#bpm'), noteEl = $('#noteValue');
  let guard = false;

  function paint(ticks) {
    const ms = ticksToMs(ticks);
    $('#outMs').textContent = `${fmt(ms)} ms`;
    $('#outFrames').textContent = round(ms / (1000 / 60), 1).toString();
    $('#outMin').textContent = (ms / 60000).toFixed(2);
  }

  function setFrom(source) {
    if (guard) return;
    guard = true;
    let ticks;
    if (source === 'ticks') ticks = Math.max(0, num(ticksEl.value, 0));
    else if (source === 'seconds') ticks = Math.max(0, num(secEl.value, 0)) * TPS;
    else ticks = Math.max(0, msToTicks(num(msEl.value, 0)));

    if (source !== 'ticks') ticksEl.value = String(round(ticks, 3));
    if (source !== 'seconds') secEl.value = String(round(ticks / TPS, 3));
    if (source !== 'ms') msEl.value = String(round(ticksToMs(ticks), 1));
    paint(ticks);
    guard = false;
  }

  for (const [el, key] of [[ticksEl, 'ticks'], [secEl, 'seconds'], [msEl, 'ms']]) {
    on(el, 'input', () => setFrom(key));
  }

  function paintBeats() {
    const bpm = clamp(num(bpmEl.value, 120), 20, 300);
    const note = num(noteEl.value, 4);
    const beat = 60000 / bpm;
    const noteMs = beatsToMs(bpm, note);
    $('#beatMs').textContent = `${round(beat, 1)} ms`;
    $('#noteMs').textContent = `${round(noteMs, 1)} ms`;
    $('#barMs').textContent = `${round(beat * 4, 1)} ms`;
    $('#noteTicks').textContent = `${round(msToTicks(noteMs), 2)} ticks`;
  }

  on(bpmEl, 'input', paintBeats);
  on(noteEl, 'change', paintBeats);

  $('#delayRows').innerHTML = DELAYS.map(([name, ticks]) => `
    <tr data-ms="${Math.round(ticksToMs(ticks))}" style="cursor:pointer">
      <td>${name}</td>
      <td class="num">${ticks}</td>
      <td class="num">${fmt(ticksToMs(ticks))}</td>
      <td class="num">${round(ticks / TPS, 2)}</td>
    </tr>`).join('');

  on($('#delayRows'), 'click', (event) => {
    const row = event.target.closest('tr');
    if (!row) return;
    copy(row.dataset.ms, `${row.dataset.ms} ms copied`);
  });

  on($('#copyMs'), 'click', () => copy(String(Math.round(ticksToMs(num(ticksEl.value, 0)))), 'Milliseconds copied'));

  setFrom('ticks');
  paintBeats();
}

if (typeof document !== 'undefined') init();

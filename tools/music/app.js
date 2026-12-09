// Music Studio: the piano roll, the browser synth and the exporter.
import {
  HIGH_NOTE, INSTRUMENTS, LOW_NOTE, PRESETS, STEPS_PER_BAR,
  generateCode, midiToRate, newNote, noteName, songLength, stepSeconds,
} from './music.js';

const $ = (id) => document.getElementById(id);
let song = PRESETS[0].build();
let instrument = 'harp_pling';
let target = 'block';
let playing = false;
let audio = null;
let audioStart = 0;
let stopAt = 0;
let raf = 0;
let paintMode = null;

const canvas = $('roll');
const ctx = canvas.getContext('2d');
const rows = HIGH_NOTE - LOW_NOTE + 1;
const steps = () => Math.max(1, song.bars * STEPS_PER_BAR);

const instrumentOf = (id) => INSTRUMENTS.find((i) => i.id === id) || INSTRUMENTS[0];
const blackKey = (midi) => [1, 3, 6, 8, 10].includes(midi % 12);

/* ----------------------------------------------------------------- canvas */

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  draw();
}

function cellSize() {
  return {w: canvas.width / steps(), h: canvas.height / rows};
}

function draw() {
  const {w, h} = cellSize();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b1017';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Rows: black keys sit darker, like a piano.
  for (let i = 0; i < rows; i++) {
    const midi = HIGH_NOTE - i;
    ctx.fillStyle = blackKey(midi) ? '#0e141d' : '#121a24';
    ctx.fillRect(0, i * h, canvas.width, h);
    if (midi % 12 === 0) {
      ctx.fillStyle = 'rgba(200,220,245,.30)';
      ctx.font = `${Math.max(9, Math.min(11, h * 0.7))}px ui-monospace, monospace`;
      ctx.fillText(noteName(midi), 4, i * h + h * 0.72);
    }
  }

  // Grid lines.
  for (let s = 0; s <= steps(); s++) {
    const bar = s % STEPS_PER_BAR === 0;
    const beat = s % 4 === 0;
    ctx.fillStyle = bar ? 'rgba(139,232,218,.22)' : beat ? 'rgba(140,170,200,.13)' : 'rgba(140,170,200,.055)';
    ctx.fillRect(s * w, 0, Math.max(1, canvas.width / 900), canvas.height);
  }

  // Notes.
  for (const note of song.notes) {
    const inst = instrumentOf(note.instrument);
    const x = note.step * w;
    const y = (HIGH_NOTE - note.midi) * h;
    ctx.fillStyle = inst.colour;
    ctx.globalAlpha = 0.92;
    const rw = Math.max(3, w - 1.5);
    const rh = Math.max(3, h - 1.5);
    ctx.beginPath();
    ctx.roundRect(x + 0.75, y + 0.75, rw, rh, Math.min(4, rh / 2));
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Playhead.
  if (playing && audio) {
    const t = audio.currentTime - audioStart;
    const total = songLength(song);
    const p = Math.max(0, Math.min(1, t / total));
    const x = p * canvas.width;
    ctx.fillStyle = 'rgba(139,232,218,.9)';
    ctx.fillRect(x, 0, Math.max(1.5, canvas.width / 900), canvas.height);
    $('timeReadout').textContent = `bar ${Math.min(song.bars, Math.floor((t / total) * song.bars) + 1)} · ${Math.max(0, t).toFixed(1)}s`;
  }
}

/* ------------------------------------------------------------------ sound */

function ensureAudio() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === 'suspended') audio.resume();
  return audio;
}

function noiseBuffer(ac, seconds) {
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * seconds), ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function voice(inst, midi, when, seconds) {
  const ac = ensureAudio();
  const gain = ac.createGain();
  const freq = 440 * Math.pow(2, (midi - 69) / 12);
  const level = inst.gain;
  const release = Math.max(0.08, Math.min(2.4, seconds * 1.6));
  gain.gain.setValueAtTime(0, when);
  gain.gain.linearRampToValueAtTime(level, when + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0008, when + release);
  gain.connect(ac.destination);

  if (inst.wave === 'noise' || inst.wave === 'kick') {
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer(ac, 0.4);
    const filter = ac.createBiquadFilter();
    filter.type = inst.highpass ? 'highpass' : 'lowpass';
    filter.frequency.value = inst.highpass || 1800;
    if (inst.wave === 'kick') {
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, when);
      osc.frequency.exponentialRampToValueAtTime(48, when + 0.18);
      const g2 = ac.createGain();
      g2.gain.setValueAtTime(level * 1.4, when);
      g2.gain.exponentialRampToValueAtTime(0.001, when + 0.3);
      osc.connect(g2).connect(ac.destination);
      osc.start(when);
      osc.stop(when + 0.34);
      return;
    }
    src.connect(filter).connect(gain);
    src.start(when);
    src.stop(when + Math.min(0.4, release + 0.05));
    return;
  }

  const osc = ac.createOscillator();
  osc.type = inst.wave;
  osc.frequency.value = freq;
  if (inst.id === 'bass') osc.frequency.value = freq / 2;
  osc.connect(gain);
  osc.start(when);
  osc.stop(when + release + 0.05);
}

function scheduleSong() {
  const ac = ensureAudio();
  audioStart = ac.currentTime + 0.08;
  const step = stepSeconds(song);
  for (const note of song.notes) {
    const inst = instrumentOf(note.instrument);
    voice(inst, note.midi, audioStart + note.step * step, step * 2);
  }
  stopAt = audioStart + songLength(song);
  if (song.loop) {
    clearTimeout(scheduleSong.timer);
    scheduleSong.timer = setTimeout(() => {
      if (playing) scheduleSong();
    }, songLength(song) * 1000 + 60);
  }
}

function start() {
  ensureAudio();
  playing = true;
  $('play').textContent = 'Pause';
  $('play').classList.add('on');
  scheduleSong();
  const loop = () => {
    if (!playing) return;
    draw();
    raf = requestAnimationFrame(loop);
  };
  cancelAnimationFrame(raf);
  loop();
}

function stop() {
  playing = false;
  clearTimeout(scheduleSong.timer);
  cancelAnimationFrame(raf);
  $('play').textContent = 'Play';
  $('play').classList.remove('on');
  draw();
}

/* ------------------------------------------------------------------- edit */

function stepAtPointer(e) {
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width;
  const y = (e.clientY - rect.top) / rect.height;
  return {
    step: Math.max(0, Math.min(steps() - 1, Math.floor(x * steps()))),
    midi: Math.max(LOW_NOTE, Math.min(HIGH_NOTE, HIGH_NOTE - Math.floor(y * rows))),
  };
}

function toggleNote(step, midi, force) {
  const at = song.notes.findIndex((n) => n.step === step && n.midi === midi);
  if (at >= 0) {
    if (force === 'add') return;
    song.notes.splice(at, 1);
  } else {
    song.notes.push(newNote(step, midi, instrument));
  }
  buildCode();
  draw();
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture?.(e.pointerId);
  const {step, midi} = stepAtPointer(e);
  const exists = song.notes.some((n) => n.step === step && n.midi === midi);
  paintMode = exists ? 'remove' : 'add';
  toggleNote(step, midi, paintMode);
  if (paintMode === 'add') {
    const inst = instrumentOf(instrument);
    voice(inst, midi, ensureAudio().currentTime + 0.01, stepSeconds(song) * 2);
  }
  draw();
});
canvas.addEventListener('pointermove', (e) => {
  if (!paintMode) return;
  const {step, midi} = stepAtPointer(e);
  toggleNote(step, midi, paintMode);
});
const endPaint = () => { paintMode = null; buildSummary(); };
canvas.addEventListener('pointerup', endPaint);
canvas.addEventListener('pointercancel', endPaint);
canvas.addEventListener('pointerleave', endPaint);

/* --------------------------------------------------------------- the page */

function buildSummary() {
  $('noteCount').textContent = `${song.notes.length} note${song.notes.length === 1 ? '' : 's'}`;
  $('songLength').textContent = `${songLength(song).toFixed(1)}s`;
  draw();
}

function buildInstruments() {
  const grid = $('instGrid');
  grid.innerHTML = '';
  for (const inst of INSTRUMENTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'inst';
    b.setAttribute('aria-pressed', String(inst.id === instrument));
    const dot = document.createElement('i');
    dot.style.background = inst.colour;
    b.append(dot, document.createTextNode(inst.label));
    const small = document.createElement('small');
    small.textContent = inst.short;
    b.append(small);
    b.addEventListener('click', () => {
      instrument = inst.id;
      for (const other of grid.children) other.setAttribute('aria-pressed', String(other === b));
      voice(inst, 60, ensureAudio().currentTime + 0.01, 0.4);
    });
    grid.append(b);
  }
}

function buildPresets() {
  const list = $('presetList');
  list.innerHTML = '';
  for (const preset of PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset';
    b.innerHTML = `<strong>${preset.label}</strong><small>${preset.hint}</small>`;
    b.addEventListener('click', () => {
      stop();
      song = preset.build();
      $('bpm').value = String(song.bpm);
      $('bars').value = String(song.bars);
      $('loop').checked = !!song.loop;
      buildSummary();
      buildCode();
      setStatus(`${preset.label} loaded.`);
    });
    list.append(b);
  }
}

function buildCode() {
  const result = generateCode(song, {target});
  $('codeOut').textContent = result.code;
  $('codeSize').textContent = `${result.chars.toLocaleString()} / 16,000 characters`;
  $('codeLines').textContent = `${result.lines} lines`;
  $('codeSize').className = 'pill' + (result.over ? ' bad' : result.chars > 12800 ? ' warn' : ' ok');
  const warnings = $('codeWarnings');
  warnings.innerHTML = '';
  const warn = (text) => {
    const row = document.createElement('div');
    row.className = 'warn-item';
    row.innerHTML = `<span>▲</span><span>${text}</span>`;
    warnings.append(row);
  };
  if (!result.notes) warn('The roll is empty. Click on it to place a note.');
  if (result.over) warn('This tune is longer than a code block accepts (16,000 characters). Shorten it or use World Code.');
  if (song.notes.length > 400) warn('Hundreds of notes on one tick can make the game stutter. Consider fewer notes per beat.');
}

function setStatus(text, kind = '') {
  const s = $('status');
  s.textContent = text;
  s.className = `status ${kind}`;
}

function wire() {
  $('play').addEventListener('click', () => (playing ? stop() : start()));
  $('stop').addEventListener('click', () => {
    stop();
    audioStart = 0;
    draw();
    $('timeReadout').textContent = `bar 1 · 0.0s`;
  });
  $('bpm').addEventListener('change', () => {
    song.bpm = Math.max(40, Math.min(220, Number($('bpm').value) || 110));
    $('bpm').value = String(song.bpm);
    buildSummary();
    buildCode();
  });
  $('bars').addEventListener('change', () => {
    song.bars = Number($('bars').value) || 4;
    song.notes = song.notes.filter((n) => n.step < song.bars * STEPS_PER_BAR);
    buildSummary();
    buildCode();
  });
  $('loop').addEventListener('change', () => {
    song.loop = $('loop').checked;
    buildCode();
  });
  $('clear').addEventListener('click', () => {
    song.notes = [];
    buildSummary();
    buildCode();
    setStatus('Roll cleared.');
  });
  $('copyCode').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('codeOut').textContent);
      setStatus('Code copied.', 'ok');
    } catch {
      setStatus('Copy from the code box instead.', 'bad');
    }
  });
  $('downloadCode').addEventListener('click', () => {
    const blob = new Blob([$('codeOut').textContent], {type: 'text/javascript'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'bloxd-tune.js';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });
  $('saveSong').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(song, null, 2)], {type: 'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'bloxd-tune.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });
  for (const tab of document.querySelectorAll('#codeTabs button')) {
    tab.addEventListener('click', () => {
      target = tab.dataset.target;
      for (const b of document.querySelectorAll('#codeTabs button')) b.setAttribute('aria-selected', String(b === tab));
      buildCode();
    });
  }
  window.addEventListener('resize', resize);
}

window.musicStudio = {
  get song() { return song; },
  get playing() { return playing; },
  load: (id) => {
    const p = PRESETS.find((x) => x.id === id);
    if (p) {
      song = p.build();
      buildSummary();
      buildCode();
    }
  },
  code: () => generateCode(song, {target}),
  midiToRate,
};

buildInstruments();
buildPresets();
wire();
resize();
buildSummary();
buildCode();

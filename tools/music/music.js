// Bloxd music model.
//
// A song is a tempo, a length and a list of notes. The studio plays it with the
// browser's own synth; the exporter turns the same notes into
// api.playSound(playerId, soundName, volume, rate) calls that Bloxd plays with
// the game's real note sounds.
//
// Bloxd has no way to play a custom song: every note is a game sound plus a
// playback rate, so pitch comes from rate = 2^((midi - 60) / 12).

export const INSTRUMENTS = [
  {id: 'harp_pling', label: 'Harp', short: 'HARP', colour: '#8be8da', wave: 'triangle', decay: 0.9, gain: 0.22},
  {id: 'bass', label: 'Bass', short: 'BASS', colour: '#7fb2ff', wave: 'sine', decay: 1.1, gain: 0.3, octave: 0},
  {id: 'bassattack', label: 'Bass pluck', short: 'PLUCK', colour: '#c58bff', wave: 'sawtooth', decay: 0.5, gain: 0.16},
  {id: 'sonarBeep', label: 'Beep', short: 'BEEP', colour: '#ffd166', wave: 'square', decay: 0.35, gain: 0.1},
  {id: 'trumpetNote1', label: 'Trumpet', short: 'BRASS', colour: '#ff9f6b', wave: 'square', decay: 0.7, gain: 0.14},
  {id: 'snare', label: 'Snare', short: 'SNARE', colour: '#a8b6c8', wave: 'noise', decay: 0.22, gain: 0.16},
  {id: 'hat', label: 'Hat', short: 'HAT', colour: '#d8f3ff', wave: 'noise', decay: 0.1, gain: 0.09, highpass: 6000},
  {id: 'bd', label: 'Kick', short: 'KICK', colour: '#ff8fa3', wave: 'kick', decay: 0.3, gain: 0.3},
];

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (midi) => `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

export const LOW_NOTE = 48;
export const HIGH_NOTE = 84;
export const STEPS_PER_BAR = 16;

let seq = 0;
export function newNote(step, midi, instrument = 'harp_pling') {
  return {id: `n${++seq}`, step, midi, instrument};
}

export function newSong(over = {}) {
  return {name: 'Untitled tune', bpm: 110, bars: 4, loop: true, notes: [], ...over};
}

export const stepSeconds = (song) => 60 / Math.max(30, song.bpm) / 4;
export const songLength = (song) => stepSeconds(song) * song.bars * STEPS_PER_BAR;

export const midiToRate = (midi) => Math.min(4, Math.max(0.5, Math.pow(2, (midi - 60) / 12)));

export function sortNotes(song) {
  return [...song.notes].sort((a, b) => a.step - b.step || a.midi - b.midi);
}

/* ----------------------------------------------------------------- export */

export function generateCode(song, options = {}) {
  const opts = {target: 'block', ...options};
  const notes = sortNotes(song);
  const step = stepSeconds(song);
  const rows = notes.map((n) => {
    const t = Math.round((n.step * step + 0.0001) * 1000) / 1000;
    const rate = Math.round(midiToRate(n.midi) * 100) / 100;
    const inst = INSTRUMENTS.find((i) => i.id === n.instrument) || INSTRUMENTS[0];
    return `  [${t}, ${JSON.stringify(inst.id)}, ${rate}, 1],`;
  });
  const length = Math.round(songLength(song) * 100) / 100;
  const head = [
    '// BloxdTools Music Studio — ' + song.name,
    `// ${notes.length} note${notes.length === 1 ? '' : 's'}, ${song.bpm} BPM, ${length}s${song.loop ? ', looping' : ''}.`,
    '// Pitch is the playback rate: 1 is C4, 2 is C5.',
    'const SONG = [',
    ...rows,
    '];',
    `const SONG_LEN = ${length};`,
    `const SONG_LOOP = ${song.loop ? 'true' : 'false'};`,
  ].join('\n');

  const player = opts.target === 'world' ? 'playerId' : 'myId';
  const body = `
const songPlay = (${player}) => {
  let at = 0;
  let last = 0;
  let i = 0;
  const run = (ms) => {
    const now = typeof ms === 'number' ? ms : Date.now();
    const dt = last ? Math.min(0.25, Math.max(0, (now - last) / 1000)) : 0;
    last = now;
    at += dt;
    while (i < SONG.length && SONG[i][0] <= at) {
      const n = SONG[i];
      api.playSound(${player}, n[1], n[3], n[2]);
      i += 1;
    }
    if (i >= SONG.length && at > SONG_LEN) {
      if (!SONG_LOOP) return;
      at = 0;
      i = 0;
    }
  };
  run(0);
  return run;
};
`;
  const tail = opts.target === 'world'
    ? `
// World Code: every player hears the tune when they join, and /run replays it.
const songRuns = {};
onPlayerJoin((playerId) => { songRuns[playerId] = songPlay(playerId); });
tick = (ms) => { for (const id in songRuns) songRuns[id](ms); };`
    : `
// A code block: the click plays the tune for the player who clicked.
const songRun = songPlay(myId);
tick = (ms) => { songRun(ms); };`;

  const code = `${head}${body}${tail}`;
  return {
    code,
    notes: notes.length,
    chars: code.length,
    lines: code.split('\n').length,
    over: code.length > 16000 || code.split('\n').length > 500,
  };
}

/* ---------------------------------------------------------------- presets */

function melody(list, instrument) {
  return list.map(([step, midi]) => newNote(step, midi, instrument));
}

export const PRESETS = [
  {
    id: 'twinkle',
    label: 'Twinkle',
    hint: 'A short harp tune everyone knows.',
    build: () => newSong({
      name: 'Twinkle', bpm: 120, bars: 2,
      notes: melody([[0, 60], [4, 60], [8, 67], [12, 67], [16, 69], [20, 69], [24, 67]], 'harp_pling'),
    }),
  },
  {
    id: 'lofi',
    label: 'Lo-fi loop',
    hint: 'Bass, hats and a soft melody.',
    build: () => newSong({
      name: 'Lo-fi loop', bpm: 88, bars: 2,
      notes: [
        ...melody([[0, 60], [6, 63], [12, 67], [22, 65]], 'harp_pling'),
        ...melody([[0, 36], [8, 43], [16, 41], [24, 48]], 'bass'),
        ...melody([[0, 72], [4, 72], [8, 72], [12, 72], [16, 72], [20, 72], [24, 72], [28, 72]], 'hat'),
        ...melody([[8, 84], [24, 84]], 'snare'),
      ],
    }),
  },
  {
    id: 'fanfare',
    label: 'Fanfare',
    hint: 'Brass for a build reveal.',
    build: () => newSong({
      name: 'Fanfare', bpm: 132, bars: 2,
      notes: [
        ...melody([[0, 60], [2, 64], [4, 67], [8, 72], [12, 72]], 'trumpetNote1'),
        ...melody([[0, 36], [8, 43]], 'bass'),
        ...melody([[0, 84], [8, 84], [16, 84]], 'bd'),
      ],
    }),
  },
];

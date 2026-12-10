/*
 * The Snippet Vault catalogue.
 *
 * Every snippet is world code, not a code-block script: the timers are driven by
 * the `tick` callback (which is handed the fixed timestep in ms, 50 by default),
 * sounds that should reach everyone use `api.broadcastSound`, and player ids come
 * from the callback that supplies them rather than a `myId` global. The tests run
 * each generated snippet through tools/playground/analyze.js, so a snippet that
 * names a sound, an item or an api method Bloxd does not have fails the build.
 */

export const SNIPPETS = [
  {
    id: 'join-chime',
    title: 'Join chime',
    blurb: 'Greets every player with one note when they spawn. The cheapest bit of polish a world can have.',
    fields: [
      { key: 'sound', label: 'Sound', value: 'harp_pling', kind: 'select', options: ['harp_pling', 'bass', 'bassattack', 'sonarBeep', 'trumpetNote1', 'snare', 'hat', 'bd'] },
      { key: 'rate', label: 'Rate', value: '1.25' },
      { key: 'volume', label: 'Volume', value: '0.6' },
    ],
    code: (v) => `onPlayerJoin = (playerId) => {
  api.playSound(playerId, "${v.sound}", ${v.volume}, ${v.rate});
};`,
  },
  {
    id: 'arpeggio',
    title: 'Rising arpeggio',
    blurb: 'Four notes climbing a major chord, spaced by the tick clock instead of a timer plugin.',
    fields: [
      { key: 'gap', label: 'Gap (ms)', value: '120' },
      { key: 'sound', label: 'Sound', value: 'trumpetNote1', kind: 'select', options: ['harp_pling', 'bass', 'trumpetNote1', 'sonarBeep'] },
    ],
    code: (v) => `const rates = [1, 1.25, 1.5, 2];
let step = 0;
let wait = 0;
let waiting = null;

onPlayerJoin = (playerId) => {
  waiting = playerId;
  step = 0;
  wait = 0;
};

tick = (ms) => {
  if (waiting === null) return;
  wait -= ms;
  if (wait > 0) return;
  api.playSound(waiting, "${v.sound}", 0.55, rates[step]);
  step += 1;
  if (step >= rates.length) {
    waiting = null;
    return;
  }
  wait = ${v.gap};
};`,
  },
  {
    id: 'tick-clock',
    title: 'Tick-safe timer',
    blurb: 'A single accumulator driven by tick, so timing survives lag instead of drifting like stacked setTimeouts.',
    fields: [
      { key: 'every', label: 'Every (s)', value: '5' },
    ],
    code: (v) => `let clock = 0;

tick = (ms) => {
  clock += ms;
  if (clock < ${v.every} * 1000) return;
  clock = 0;
  // do the thing that happens every ${v.every}s here
};`,
  },
  {
    id: 'countdown',
    title: 'Countdown with a beep',
    blurb: 'Counts down in seconds on the tick clock and plays a note to everyone on the last three.',
    fields: [
      { key: 'from', label: 'Start at (s)', value: '10' },
    ],
    code: (v) => `let left = ${v.from};
let acc = 0;

tick = (ms) => {
  acc += ms;
  if (acc < 1000) return;
  acc -= 1000;
  left -= 1;
  if (left <= 3 && left > 0) api.broadcastSound("sonarBeep", 0.5, 1 + left * 0.15);
  if (left <= 0) {
    api.broadcastSound("bd", 0.8, 1);
    left = ${v.from};
  }
};`,
  },
  {
    id: 'ambience',
    title: 'Looping ambience',
    blurb: 'A slow two-note pad that repeats for everyone. Volume stays low so it does not fight your other sounds.',
    fields: [
      { key: 'period', label: 'Period (s)', value: '8' },
    ],
    code: (v) => `const notes = ["bass", "harp_pling"];
let beat = 0;
let clock = 0;

tick = (ms) => {
  clock += ms;
  if (clock < ${v.period} * 500) return;
  clock = 0;
  api.broadcastSound(notes[beat % notes.length], 0.35, 1);
  beat += 1;
};`,
  },
  {
    id: 'pulse',
    title: 'Heartbeat pulse',
    blurb: 'Kick and hat on a 120 BPM grid — the audio side of a timer, in rhythm.',
    fields: [
      { key: 'bpm', label: 'BPM', value: '120' },
    ],
    code: (v) => `const beatMs = 60000 / ${v.bpm};
let acc = 0;
let beat = 0;

tick = (ms) => {
  acc += ms;
  while (acc >= beatMs) {
    acc -= beatMs;
    api.broadcastSound(beat % 2 ? "hat" : "bd", 0.45, 1);
    beat += 1;
  }
};`,
  },
  {
    id: 'particle-burst',
    title: 'Particle burst on a timer',
    blurb: 'One burst every few seconds at a fixed spot, using the same call the Particle Studio emits.',
    fields: [
      { key: 'x', label: 'X', value: '0' },
      { key: 'y', label: 'Y', value: '1' },
      { key: 'z', label: 'Z', value: '0' },
      { key: 'every', label: 'Every (s)', value: '2' },
    ],
    code: (v) => `const at = [${v.x}, ${v.y}, ${v.z}];
let clock = 0;

tick = (ms) => {
  clock += ms;
  if (clock < ${v.every} * 1000) return;
  clock = 0;
  api.playParticleEffect({
    texture: "glint",
    pos1: [at[0] - 0.1, at[1], at[2] - 0.1],
    pos2: [at[0] + 0.1, at[1] + 0.2, at[2] + 0.1],
    manualEmitCount: 12,
  });
};`,
  },
  {
    id: 'gate',
    title: 'On/off switch value',
    blurb: 'A single flag pattern that every other snippet can check, toggled by a sound cue.',
    fields: [],
    code: () => `let running = false;

onPlayerJoin = (playerId) => {
  running = false;
  api.playSound(playerId, "sonarBeep", 0.5, running ? 1.5 : 1);
};

tick = (ms) => {
  if (!running) return;
  // only the expensive work lives under this guard
  void ms;
};`,
  },
];

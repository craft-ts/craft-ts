// The sound of the film: a light score and the sounds of what happens on screen, all of it
// synthesized here. No sample, no licence, the same file on every machine.
//
// The film says what is heard and when (`window.__sound` in index.html): its beat, how full the
// music is under each shot, and one cue per sound. This module plays that list.
//
//   renderSound(sound)          -> { left, right }: 48 kHz, peaks under -1 dBFS
//   writeWav(file, left, right)
//
// The key is D major and the bar is four beats, so a cut on the beat is a cut on the music.
import { writeFileSync } from 'node:fs';

const RATE = 48000;
const TAU = Math.PI * 2;

/* ------------------------------------------------------------------------ *
 * Notes
 * ------------------------------------------------------------------------ */
/** A frequency, by its distance from A4 in semitones. */
const hz = (semitones) => 440 * 2 ** (semitones / 12);
/** Where a note sits in its octave, counted from C as octaves are. */
const PITCH = { 'C#': 1, D: 2, E: 4, 'F#': 6, G: 7, A: 9, B: 11 };
/** `note('F#', 5)`: F sharp of the fifth octave. */
const note = (name, octave) => hz(PITCH[name] - 9 + (octave - 4) * 12);
/** The rising scale the small sounds pick from, so that none of them is ever out of key. */
const SCALE = [note('D', 5), note('E', 5), note('F#', 5), note('A', 5), note('B', 5), note('D', 6), note('E', 6), note('F#', 6), note('A', 6)];
/** One chord a bar: its bass, and its three notes. */
const CHORDS = [
  { bass: note('D', 2), tones: [note('D', 4), note('F#', 4), note('A', 4)] },
  { bass: note('B', 2), tones: [note('B', 3), note('D', 4), note('F#', 4)] },
  { bass: note('G', 2), tones: [note('G', 3), note('B', 3), note('D', 4)] },
  { bass: note('A', 2), tones: [note('A', 3), note('C#', 4), note('E', 4)] },
];

/* ------------------------------------------------------------------------ *
 * Voices: each returns the samples of one sound
 * ------------------------------------------------------------------------ */
/** The same numbers on every run: a film must not sound different the next time it is rendered. */
const random = ((seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
})(20261228);

const voice = (seconds, sample) => {
  const out = new Float32Array(Math.ceil(seconds * RATE));
  const tail = Math.min(out.length, Math.round(0.008 * RATE));
  for (let i = 0; i < out.length; i += 1) out[i] = sample(i / RATE);
  // No sound ends on a step: the last milliseconds always go down to zero.
  for (let i = 0; i < tail; i += 1) out[out.length - 1 - i] *= i / tail;
  return out;
};
const rise = (t, seconds) => Math.min(1, t / seconds);
const fall = (t, seconds) => Math.exp(-t / seconds);
const sine = (frequency, t) => Math.sin(TAU * frequency * t);
/** A triangle wave from its first three odd harmonics: softer than a square, rougher than a sine. */
const triangle = (frequency, t) => sine(frequency, t) - sine(frequency * 3, t) / 9 + sine(frequency * 5, t) / 25;

/** White noise through a band that may move: `from` to `to` hertz over the sound. */
const hiss = (seconds, from, to, sharpness, shape) => {
  let low = 0;
  let band = 0;
  return voice(seconds, (t) => {
    const centre = from * (to / from) ** (t / seconds);
    const f = 2 * Math.sin((Math.PI * Math.min(centre, RATE / 6.5)) / RATE);
    const high = random() * 2 - 1 - low - band / sharpness;
    band += f * high;
    low += f * band;
    return band * shape(t);
  });
};

/** A struck wooden bar: the note, and a higher partial that dies first. */
const pluck = (frequency, seconds = 0.5) =>
  voice(seconds, (t) => rise(t, 0.003) * (sine(frequency, t) * fall(t, seconds * 0.26) + 0.5 * sine(frequency * 4, t) * fall(t, seconds * 0.07) + 0.2 * sine(frequency * 3, t) * fall(t, seconds * 0.1) + 0.14 * sine(frequency * 2, t) * fall(t, seconds * 0.16)));
/** A small bell: partials that are not multiples of the note. */
const bell = (frequency, seconds = 1.3) =>
  voice(seconds, (t) => rise(t, 0.003) * (sine(frequency, t) * fall(t, seconds * 0.3) + 0.42 * sine(frequency * 2.76, t) * fall(t, seconds * 0.18) + 0.16 * sine(frequency * 5.4, t) * fall(t, seconds * 0.1)));
/** Held notes that come and go slowly. */
const pad = (frequencies, seconds, attack = 0.7, release = 0.9) =>
  voice(seconds, (t) => {
    const shape = Math.min(0.5 - 0.5 * Math.cos(Math.PI * rise(t, attack)), 0.5 - 0.5 * Math.cos(Math.PI * rise(seconds - t, release)));
    let sum = 0;
    for (const frequency of frequencies) sum += sine(frequency, t) + sine(frequency * 1.004, t) + 0.22 * sine(frequency * 2, t);
    return (shape * sum) / frequencies.length / 2.2;
  });
const bass = (frequency, seconds = 0.55) =>
  voice(seconds, (t) => rise(t, 0.008) * fall(t, seconds * 0.45) * (sine(frequency, t) + 0.3 * sine(frequency * 2, t) + 0.08 * sine(frequency * 3, t)));
/** A soft drum: a note that drops as it dies. `depth` is how low it lands. */
const drum = (seconds = 0.24, depth = 46) => {
  let phase = 0;
  return voice(seconds, (t) => {
    phase += (TAU * (depth + 95 * fall(t, 0.032))) / RATE;
    return Math.sin(phase) * rise(t, 0.002) * fall(t, seconds * 0.42);
  });
};
const shaker = () => hiss(0.05, 7000, 7000, 0.8, (t) => rise(t, 0.004) * fall(t, 0.013));
const clap = () => hiss(0.11, 1500, 1500, 1.4, (t) => fall(t % 0.012, 0.004) * (t < 0.036 ? 1 : fall(t - 0.036, 0.022)));
/** One key of a keyboard. No two are quite the same. */
const key = () => {
  const pitch = 2100 + random() * 900;
  const noise = hiss(0.022, pitch * 1.3, pitch * 1.3, 0.7, (t) => fall(t, 0.004));
  return voice(0.022, (t) => 0.7 * sine(pitch, t) * fall(t, 0.0035)).map((value, index) => value + 0.55 * noise[index]);
};
const click = () => voice(0.05, (t) => sine(1180, t) * fall(t, 0.007) + 0.5 * sine(420, t) * fall(t, 0.012));
/** A note that slides from one pitch to another. */
const glide = (from, to, seconds, shape) => {
  let phase = 0;
  return voice(seconds, (t) => {
    phase += (TAU * from * (to / from) ** (t / seconds)) / RATE;
    return Math.sin(phase) * shape(t);
  });
};
/** Two notes a semitone apart: what "no" sounds like, without shouting it. */
const wrong = (seconds) => voice(seconds, (t) => rise(t, 0.006) * fall(t, seconds * 0.4) * 0.5 * (triangle(note('A', 3), t) + triangle(hz(1 - 12), t)));

/* ------------------------------------------------------------------------ *
 * The mix
 * ------------------------------------------------------------------------ */
class Mix {
  constructor(seconds) {
    this.length = Math.ceil(seconds * RATE);
    this.left = new Float32Array(this.length);
    this.right = new Float32Array(this.length);
    /** What goes to the room: the same sounds, to be heard again a little later. */
    this.room = new Float32Array(this.length);
  }

  /** `pan` runs from -1 (left) to 1 (right); `room` is how much of the sound the room gets. */
  add(samples, at, gain = 1, pan = 0, room = 0) {
    const start = Math.round(at * RATE);
    const toLeft = gain * Math.cos(((pan + 1) * Math.PI) / 4);
    const toRight = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < samples.length; i += 1) {
      const index = start + i;
      if (index < 0 || index >= this.length) continue;
      this.left[index] += samples[i] * toLeft;
      this.right[index] += samples[i] * toRight;
      if (room) this.room[index] += samples[i] * gain * room;
    }
  }
}

/** A small room: four echoes that feed themselves, then two that smear them. */
function reverb(input, offset) {
  const out = new Float32Array(input.length);
  for (const [delay, feedback] of [[1687, 0.8], [1601, 0.79], [2053, 0.77], [2251, 0.76]]) {
    const line = new Float32Array(delay + offset);
    let position = 0;
    let damped = 0;
    for (let i = 0; i < input.length; i += 1) {
      const echo = line[position];
      damped = echo * 0.72 + damped * 0.28;
      line[position] = input[i] + damped * feedback;
      position = (position + 1) % line.length;
      out[i] += echo * 0.25;
    }
  }
  for (const delay of [347, 113]) {
    const line = new Float32Array(delay + offset);
    let position = 0;
    for (let i = 0; i < out.length; i += 1) {
      const held = line[position];
      const value = out[i] + held * 0.5;
      line[position] = value;
      position = (position + 1) % line.length;
      out[i] = held - value * 0.5;
    }
  }
  return out;
}

/* ------------------------------------------------------------------------ *
 * The score
 * ------------------------------------------------------------------------ */
function score(mix, { duration, beat, shots }) {
  const bar = beat * 4;
  const eighth = beat / 2;
  const last = shots.at(-1);
  const levelAt = (t) => (shots.findLast((shot) => t >= shot.from - 1e-6) ?? shots[0]).level;
  for (let index = 0; index * bar < duration; index += 1) {
    const start = index * bar;
    // The film ends at home: the last shot is on the first chord, whatever bar it falls in.
    const chord = start >= last.from - bar / 2 ? CHORDS[0] : CHORDS[index % CHORDS.length];
    mix.add(pad([chord.bass * 2, ...chord.tones], bar + 0.9), start - 0.25, 0.15 + 0.02 * levelAt(start + 0.01), 0, 0.5);
    for (let step = 0; step < 8; step += 1) {
      const at = start + step * eighth;
      if (at >= duration - 0.4) break;
      const level = levelAt(at + 0.01);
      const tones = [...chord.tones, chord.tones[0] * 2];
      const pattern = [0, 1, 2, 3, 2, 1, 2, 1];
      if (level >= 2 || (level === 1 && [0, 2, 3, 6].includes(step)))
        mix.add(pluck(tones[pattern[step]] * 2, 0.5), at, (step % 4 === 0 ? 0.22 : 0.16) * (level >= 2 ? 1 : 0.8), step % 2 ? 0.35 : -0.35, 0.55);
      if (level >= 2 && (step === 0 || step === 4 || (level === 3 && step === 7))) mix.add(bass(step === 7 ? chord.bass * 1.5 : chord.bass), at, 0.22, 0, 0.05);
      if (level >= 2 && (step % 4 === 0 || (level === 3 && step % 2 === 0))) mix.add(drum(), at, step % 4 === 0 ? 0.32 : 0.22, 0, 0.03);
      if (level >= 2) mix.add(shaker(), at, step % 2 ? 0.13 : 0.07, 0.2, 0.1);
      if (level === 3 && (step === 2 || step === 6)) mix.add(clap(), at, 0.13, -0.1, 0.3);
    }
  }
}

/* ------------------------------------------------------------------------ *
 * The sounds of what happens on screen
 * ------------------------------------------------------------------------ */
const swell = (t) => Math.sin(Math.PI * t) ** 2;
const PLAY = {
  /** Typing: `count` keys between `at` and `until`, never faster than a fast typist. */
  keys(mix, { at, until, count, soft }) {
    const struck = Math.max(2, Math.min(count, Math.round((until - at) * 15)));
    for (let index = 0; index < struck; index += 1) {
      const moment = at + ((until - at) * (index + random() * 0.5)) / struck;
      mix.add(key(), moment, (soft ? 0.13 : 0.22) * (0.7 + random() * 0.5), random() * 0.5 - 0.25, 0.08);
    }
  },
  /** A file, or a run, going by: a stream of small ticks. */
  scroll(mix, { at, until }) {
    for (let moment = at; moment < until; moment += 0.05) mix.add(key(), moment, 0.1, random() * 0.6 - 0.3, 0.1);
  },
  click: (mix, { at }) => mix.add(click(), at, 0.22, 0, 0.1),
  send(mix, { at }) {
    mix.add(glide(520, 1180, 0.14, (t) => rise(t, 0.006) * fall(t, 0.05)), at, 0.3, 0, 0.3);
    mix.add(bell(note('A', 6), 0.6), at + 0.07, 0.12, 0.2, 0.6);
  },
  pop: (mix, { at, note: degree = 0 }) => mix.add(pluck(SCALE[degree % SCALE.length], 0.32), at, 0.26, degree % 2 ? 0.25 : -0.25, 0.45),
  /** The pass of the type check, or a page turning: air that rises. */
  sweep(mix, { at, length }) {
    mix.add(hiss(length, 500, 5200, 1.1, (t) => swell(t / length)), at, 0.34, 0, 0.3);
    mix.add(glide(320, 1500, length, (t) => swell(t / length) * 0.5), at, 0.1, 0, 0.3);
  },
  /** The camera going in: air that rises and stops dead on the cut. */
  dive: (mix, { at, length }) => mix.add(hiss(length, 240, 3400, 1.2, (t) => (t / length) ** 2), at, 0.4, 0, 0.15),
  wrong: (mix, { at, small }) => mix.add(wrong(small ? 0.22 : 0.36), at, small ? 0.2 : 0.34, 0, 0.3),
  right(mix, { at, small }) {
    const notes = small ? [note('D', 6)] : [note('D', 5), note('A', 5), note('D', 6)];
    notes.forEach((frequency, index) => mix.add(bell(frequency, 1.1), at + index * 0.065, small ? 0.16 : 0.24, index * 0.2 - 0.2, 0.7));
  },
  thud(mix, { at, small }) {
    mix.add(drum(0.34, 38), at, small ? 0.32 : 0.55, 0, 0.1);
    mix.add(hiss(0.16, 160, 90, 1.5, (t) => fall(t, 0.04)), at, small ? 0.12 : 0.22, 0, 0.1);
  },
  glint: (mix, { at }) => mix.add(bell(note('B', 6), 0.8), at, 0.12, 0.3, 0.8),
  erase: (mix, { at }) => mix.add(glide(940, 520, 0.14, (t) => rise(t, 0.005) * fall(t, 0.045)), at, 0.16, 0, 0.3),
  /** The graph being drawn: a chord, note by note. */
  draw(mix, { at }) {
    [note('D', 4), note('F#', 4), note('A', 4), note('D', 5), note('F#', 5), note('A', 5)].forEach((frequency, index) => mix.add(pluck(frequency, 0.4), at + index * 0.045, 0.16, index / 3 - 0.8, 0.5));
  },
  /** One of the three checks of the montage: a drum, and one note of the chord. */
  hit(mix, { at, note: degree = 0 }) {
    mix.add(drum(0.3, 42), at, 0.75, 0, 0.08);
    mix.add(clap(), at, 0.14, 0, 0.3);
    mix.add(pluck([note('D', 4), note('F#', 4), note('A', 4)][degree / 2], 0.5), at, 0.4, 0, 0.5);
    mix.add(pluck([note('D', 5), note('F#', 5), note('A', 5)][degree / 2], 0.5), at, 0.24, 0, 0.5);
  },
  /** "Ready.": the whole chord, and air that settles. */
  ready(mix, { at }) {
    mix.add(drum(0.4, 36), at, 0.8, 0, 0.1);
    [note('D', 3), note('D', 4), note('F#', 4), note('A', 4), note('D', 5), note('F#', 5)].forEach((frequency, index) => mix.add(bell(frequency, 2), at + index * 0.012, 0.2, index / 3 - 0.8, 0.8));
    mix.add(hiss(0.9, 6500, 4200, 0.9, (t) => rise(t, 0.01) * fall(t, 0.22)), at, 0.09, 0, 0.4);
  },
  clack(mix, { at }) {
    mix.add(hiss(0.05, 1400, 1100, 1, (t) => fall(t, 0.009)), at, 0.3, 0, 0.15);
    mix.add(voice(0.12, (t) => sine(170, t) * fall(t, 0.03)), at, 0.4, 0, 0.1);
  },
  /** Something dropped: a note that bends down as it goes. */
  fall(mix, { at, note: degree = 0 }) {
    const from = SCALE[5 - degree];
    mix.add(glide(from, from * 0.7, 0.3, (t) => rise(t, 0.005) * fall(t, 0.09)), at, 0.16, degree / 2 - 0.75, 0.4);
  },
  swell: (mix, { at }) => mix.add(pad([note('D', 3), note('A', 3), note('D', 4), note('F#', 4)], 2.4, 0.5, 1.2), at, 0.2, 0, 0.6),
  /** The last chord: it is left to ring. */
  end(mix, { at }) {
    mix.add(drum(0.5, 36), at, 0.45, 0, 0.1);
    mix.add(bass(note('D', 2), 2.6), at, 0.22, 0, 0.1);
    [note('D', 4), note('A', 4), note('D', 5), note('F#', 5), note('A', 5), note('D', 6)].forEach((frequency, index) => mix.add(bell(frequency, 3.4), at + index * 0.05, 0.12, index / 3 - 0.8, 0.9));
  },
};

/* ------------------------------------------------------------------------ *
 * Rendering
 * ------------------------------------------------------------------------ */
/** Plays the sound of the film: `{ duration, beat, shots, cues }`, as index.html gives it. */
export function renderSound(sound) {
  const mix = new Mix(sound.duration);
  score(mix, sound);
  for (const cue of sound.cues) {
    const play = PLAY[cue.sound];
    if (!play) throw new Error(`The film asks for a sound that sound.mjs does not have: "${cue.sound}".`);
    play(mix, cue);
  }
  const roomLeft = reverb(mix.room, 0);
  const roomRight = reverb(mix.room, 37);
  const fadeIn = Math.round(0.25 * RATE);
  const fadeOut = Math.round(0.9 * RATE);
  let peak = 0;
  for (let i = 0; i < mix.length; i += 1) {
    const edge = Math.min(1, i / fadeIn, (mix.length - 1 - i) / fadeOut);
    // A gentle ceiling: a loud moment is rounded off, never cut.
    mix.left[i] = Math.tanh((mix.left[i] + roomLeft[i] * 0.55) * 1.15) * edge;
    mix.right[i] = Math.tanh((mix.right[i] + roomRight[i] * 0.55) * 1.15) * edge;
    peak = Math.max(peak, Math.abs(mix.left[i]), Math.abs(mix.right[i]));
  }
  const gain = 0.89 / peak;
  for (let i = 0; i < mix.length; i += 1) {
    mix.left[i] *= gain;
    mix.right[i] *= gain;
  }
  return { left: mix.left, right: mix.right, rate: RATE };
}

/** Writes 16-bit stereo PCM. */
export function writeWav(file, left, right) {
  const data = Buffer.alloc(left.length * 4);
  for (let i = 0; i < left.length; i += 1) {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), i * 4);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([header, data]));
}

// Original chiptune loops for the scene soundtrack, as plain data.
// Notation: 16 steps per bar (16th notes), MIDI note numbers (C4 = 60), null = silence.
// Melodies are written as beat groups ("|" separates beats, "." is a rest, "_" holds the previous note).

export type SceneName =
  | "campus"
  | "hostel"
  | "classroom"
  | "cafe"
  | "text"
  | "leak"
  | "finale"
  | "win"
  | "lose"
  | "intro";

export type Track = {
  bpm: number;
  steps: number;
  loop: boolean;
  pulse1: (number | null)[];
  pulse2: (number | null)[];
  bass: (number | null)[];
  drums: ("k" | "s" | "h" | null)[];
};

type Drum = "k" | "s" | "h";

const PITCH: Record<string, number> = {
  C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6,
  Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11,
};

const CHORD_SHAPES: Record<string, number[]> = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  "7": [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
};

function pitchClass(name: string): number {
  const v = PITCH[name];
  if (v === undefined) throw new Error(`unknown pitch name ${name}`);
  return v;
}

export function noteMidi(name: string): number {
  const m = /^([A-G](?:#|b)?)(-?\d+)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return (Number(m[2]) + 1) * 12 + pitchClass(m[1]);
}

function chordTones(symbol: string, octave: number): number[] {
  const m = /^([A-G](?:#|b)?)(maj7|m7|m|7|)$/.exec(symbol);
  if (!m) throw new Error(`bad chord ${symbol}`);
  const shape = CHORD_SHAPES[m[2]];
  const root = (octave + 1) * 12 + pitchClass(m[1]);
  return shape.map((i) => root + i);
}

function parseMelody(bars: string[], shift: number): (number | null)[] {
  const out: (number | null)[] = [];
  let held: number | null = null;
  for (const bar of bars) {
    const tokens = bar.replace(/\|/g, " ").trim().split(/\s+/);
    if (tokens.length !== 16) throw new Error(`bar has ${tokens.length} steps: ${bar}`);
    for (const t of tokens) {
      if (t === ".") {
        held = null;
        out.push(null);
      } else if (t === "_") {
        out.push(held);
      } else {
        held = noteMidi(t) + shift;
        out.push(held);
      }
    }
  }
  return out;
}

function arpBar(chord: string, octave: number, order: number[], per: number): (number | null)[] {
  const tones = chordTones(chord, octave);
  const n = tones.length;
  const out: (number | null)[] = [];
  for (let s = 0; s < 16; s++) {
    if (s % per !== 0) {
      out.push(null);
      continue;
    }
    const k = order[(s / per) % order.length];
    out.push(tones[k % n] + 12 * Math.floor(k / n));
  }
  return out;
}

// r = root, f = fifth, o = root an octave up, . = rest
function bassBar(chord: string, pattern: string): (number | null)[] {
  if (pattern.length !== 16) throw new Error(`bass bar has ${pattern.length} steps`);
  const tones = chordTones(chord, 2);
  return [...pattern].map((c) => {
    if (c === "r") return tones[0];
    if (c === "f") return tones[2];
    if (c === "o") return tones[0] + 12;
    if (c === ".") return null;
    throw new Error(`bad bass symbol ${c}`);
  });
}

// k = kick, s = snare, h = hat, . = nothing
function drumBar(pattern: string): (Drum | null)[] {
  if (pattern.length !== 16) throw new Error(`drum bar has ${pattern.length} steps`);
  return [...pattern].map((c) => {
    if (c === "k" || c === "s" || c === "h") return c;
    if (c === ".") return null;
    throw new Error(`bad drum symbol ${c}`);
  });
}

function rep<T>(value: T, count: number): T[] {
  return Array.from({ length: count }, () => value);
}

type Spec = {
  bpm: number;
  loop: boolean;
  chords: string[];
  melody: string[];
  shift?: number;
  arp: number[];
  arpPer: number;
  arpOct?: number;
  bass: string[];
  drums: string[];
};

function assemble(s: Spec): Track {
  const n = s.chords.length;
  if (s.melody.length !== n || s.bass.length !== n || s.drums.length !== n) {
    throw new Error("track sections have different bar counts");
  }
  const pulse2: (number | null)[] = [];
  const bass: (number | null)[] = [];
  const drums: (Drum | null)[] = [];
  s.chords.forEach((chord, i) => {
    pulse2.push(...arpBar(chord, s.arpOct ?? 4, s.arp, s.arpPer));
    bass.push(...bassBar(chord, s.bass[i]));
    drums.push(...drumBar(s.drums[i]));
  });
  return {
    bpm: s.bpm,
    steps: n * 16,
    loop: s.loop,
    pulse1: parseMelody(s.melody, s.shift ?? 0),
    pulse2,
    bass,
    drums,
  };
}

// ---- Campus: C major, 16 bars, A section (1-8) and B section (9-16) ----
const CAMPUS_A_CHORDS = ["C", "Am", "F", "G", "C", "Am", "F", "G"];
const CAMPUS_B_CHORDS = ["Dm", "G", "Em", "Am", "F", "G", "C", "G7"];
const CAMPUS_CHORDS = [...CAMPUS_A_CHORDS, ...CAMPUS_B_CHORDS];
const CAMPUS_MELODY = [
  "E5 _ G5 . | C6 _ . G5 | A5 . G5 . | E5 . . .",
  "A5 _ C6 . | E6 . D6 . | C6 A5 . C6 | _ . . .",
  "F5 . A5 . | C6 _ A5 . | F5 . G5 . | A5 _ . .",
  "G5 . B5 . | D6 _ B5 . | G5 F5 E5 D5 | G5 . . .",
  "C6 . E6 _ | D6 . C6 . | B5 . C6 . | G5 . E5 .",
  "A5 . C6 . | E6 _ D6 C6 | A5 . . C6 | B5 . A5 .",
  "A5 _ F5 . | C6 . A5 . | F5 G5 A5 F5 | G5 . . .",
  "G5 . D5 . | G5 _ B5 . | D6 . B5 . | G5 . . .",
  "D6 _ F6 . | E6 D6 C6 A5 | D6 . F6 . | A6 _ . .",
  "B5 . D6 . | G6 _ F6 . | D6 B5 G5 . | D6 . . .",
  "E6 . G6 _ | B5 . E6 . | G6 E6 D6 B5 | E6 . . .",
  "C6 . E6 . | A5 . C6 . | E6 _ C6 A5 | C6 . . .",
  "A5 . C6 . | F6 . C6 A5 | F5 A5 C6 . | F6 _ A6 .",
  "G6 . F6 . | D6 . B5 . | G5 B5 D6 . | G5 . B5 .",
  "C6 . E6 . | G6 _ E6 C6 | E6 . G5 . | C6 . . .",
  "B5 . D6 . | F6 _ D6 B5 | G5 . B5 . | D5 _ G5 .",
];
const CAMPUS_DRUMS_A = "k.h.s.h.k.h.s.h.";
const CAMPUS_DRUMS_B = "k.hks.h.k.h.s.h.";

// ---- Hostel: A minor, 8 bars, slow and sleepy ----
const HOSTEL_CHORDS = ["Am", "Dm", "F", "E7", "Am", "Dm", "Am", "E7"];
const HOSTEL_MELODY = [
  "A4 _ _ _ | C5 _ _ . | E5 _ _ _ | D5 _ _ .",
  "D5 _ _ _ | F5 _ _ . | A4 _ _ _ | G4 _ _ .",
  "F4 _ _ _ | A4 _ _ . | C5 _ _ _ | A4 _ _ .",
  "G#4 _ _ _ | B4 _ _ . | E5 _ _ _ | D5 _ _ .",
  "A4 _ _ _ | E5 _ _ . | C5 _ _ _ | A4 _ _ .",
  "F5 _ _ _ | D5 _ _ . | A4 _ _ _ | D5 _ _ .",
  "E5 _ _ _ | C5 _ _ . | A4 _ _ _ | A4 _ _ .",
  "G#4 _ _ _ | B4 _ _ . | D5 _ _ _ | E5 _ _ .",
];

// ---- Classroom: D minor, 8 bars, tidy and tense ----
const CLASSROOM_CHORDS = ["Dm", "Bb", "C", "Dm", "Gm", "A7", "Dm", "A7"];
const CLASSROOM_MELODY = [
  "D5 . F5 . | A5 . F5 D5 | E5 . D5 . | C5 . D5 .",
  "D5 . F5 . | Bb5 . A5 . | G5 F5 D5 . | F5 . . .",
  "E5 . G5 . | C6 . B5 . | A5 G5 E5 . | C5 . . .",
  "F5 . A5 . | D6 . C6 . | A5 F5 D5 . | E5 . D5 .",
  "G5 . Bb5 . | D6 . Eb6 . | D6 Bb5 G5 . | F5 . . .",
  "C#5 . E5 . | G5 . C#6 . | A5 E5 C#5 . | E5 . . .",
  "F5 . A5 . | D6 . F6 . | E6 . D6 . | C6 A5 F5 .",
  "C#6 . A5 . | E5 . C#5 . | A4 . C#5 . | E5 . A4 .",
];

// ---- Cafe: C major, 8 bars, jazzy ii-V-I motion ----
const CAFE_CHORDS = ["Dm7", "G7", "Cmaj7", "A7", "Dm7", "G7", "Em7", "A7"];
const CAFE_MELODY = [
  "F5 _ A5 . | C6 . B5 A5 | . . D5 . | F5 _ . .",
  "B4 . D5 . | F5 _ E5 . | D5 . . B4 | G4 . . .",
  "E5 . G5 B5 | A5 G5 E5 . | C5 . . G4 | E5 _ C5 .",
  "C#5 . E5 G5 | C6 . Bb5 . | A5 . G5 . | E5 _ _ .",
  "A5 . D6 . | C6 _ A5 F5 | D5 . . . | . F5 A5 .",
  "G5 . B5 . | D6 . C6 B5 | A5 . G5 . | F5 . D5 .",
  "E5 . G5 . | B5 _ A5 G5 | E5 . . B4 | G4 . E4 .",
  "C#5 . E5 . | G5 _ F5 E5 | D5 . C#5 . | A4 _ _ .",
];

// ---- Text: E minor, 4 bars at 150 BPM, urgent sixteenth runs ----
const TEXT_CHORDS = ["Em", "C", "D", "Em"];
const TEXT_MELODY = [
  "E5 G5 B5 E6 | D6 B5 G5 B5 | E5 G5 B5 E6 | G6 E6 D6 B5",
  "C5 E5 G5 C6 | B5 G5 E5 G5 | C5 E5 G5 C6 | E6 C6 B5 G5",
  "D5 F#5 A5 D6 | C#6 A5 F#5 A5 | D5 F#5 A5 D6 | F#6 D6 C#6 A5",
  "B5 E6 G6 E6 | D6 B5 G5 E5 | B5 E6 G6 E6 | B5 G5 E5 B4",
];

// ---- Leak: C minor, 8 bars, sparse and sneaky with a stepping bass ----
const LEAK_CHORDS = ["Cm", "Ab", "Bb", "Cm", "Fm", "G7", "Cm", "G7"];
const LEAK_MELODY = [
  "C5 . . Eb5 | . . . . | G5 . . . | Eb5 . . .",
  "Ab4 . . . | C5 . . . | Eb5 . . . | C5 . . .",
  "Bb4 . . . | D5 . . . | F5 . . . | D5 . . .",
  "C5 . . . | Eb5 . G5 . | . . . . | Eb5 . . .",
  "F5 . . . | Ab5 . . . | C6 . . . | Ab5 . . .",
  "G5 . . . | B5 . . . | D6 . . . | F5 . . .",
  "Eb5 . . . | G5 . . . | C5 . . . | . . . .",
  "B4 . . . | D5 . . . | F5 . . . | G4 . . .",
];

// ---- Win and lose: short jingles, not looped ----
const WIN_MELODY = [
  "C5 E5 G5 C6 | G5 _ _ _ | E6 _ G6 _ | C6 _ _ _",
  "B5 D6 G5 B5 | D6 _ _ _ | G6 _ B6 _ | C6 _ _ _",
];
const LOSE_MELODY = [
  "A4 . C5 . | E5 _ _ _ | D5 _ C5 _ | B4 _ _ _",
  "E4 _ _ _ | D4 _ _ _ | C#4 _ _ _ | E4 _ _ _",
];

// ---- Intro: F major, 8 bars, quiet night hum with no drums ----
const INTRO_CHORDS = ["F", "Dm", "Bb", "C", "F", "Am", "Dm", "C"];
const INTRO_MELODY = [
  "A4 _ _ _ | C5 _ _ _ | F4 _ _ _ | _ _ _ _",
  "D5 _ _ _ | C5 _ _ _ | A4 _ _ _ | F4 _ _ _",
  "F5 _ _ _ | D5 _ _ _ | Bb4 _ _ _ | D5 _ _ _",
  "E5 _ _ _ | G5 _ _ _ | C5 _ _ _ | E5 _ _ _",
  "A4 _ _ _ | C5 _ _ _ | F5 _ _ _ | E5 _ _ _",
  "E5 _ _ _ | C5 _ _ _ | A4 _ _ _ | C5 _ _ _",
  "D5 _ _ _ | F5 _ _ _ | A4 _ _ _ | D5 _ _ _",
  "E5 _ _ _ | G4 _ _ _ | C5 _ _ _ | G4 _ _ _",
];

const CAMPUS_SPEC: Spec = {
  bpm: 120,
  loop: true,
  chords: CAMPUS_CHORDS,
  melody: CAMPUS_MELODY,
  arp: [0, 2, 1, 2],
  arpPer: 2,
  bass: rep("r.f.r.o.r.f.r.f.", 16),
  drums: [...rep(CAMPUS_DRUMS_A, 8), ...rep(CAMPUS_DRUMS_B, 8)],
};

export const TRACKS: Record<SceneName, Track> = {
  campus: assemble(CAMPUS_SPEC),
  hostel: assemble({
    bpm: 78,
    loop: true,
    chords: HOSTEL_CHORDS,
    melody: HOSTEL_MELODY,
    arp: [0, 1, 2, 1],
    arpPer: 4,
    bass: rep("r...r...f...r...", 8),
    drums: rep("k.......s.......", 8),
  }),
  classroom: assemble({
    bpm: 112,
    loop: true,
    chords: CLASSROOM_CHORDS,
    melody: CLASSROOM_MELODY,
    arp: [0, 1, 2, 1],
    arpPer: 2,
    bass: rep("r.r.f.r.r.r.f.r.", 8),
    drums: rep("k.h.s.h.k.h.s.k.", 8),
  }),
  cafe: assemble({
    bpm: 100,
    loop: true,
    chords: CAFE_CHORDS,
    melody: CAFE_MELODY,
    arp: [0, 2, 3, 1],
    arpPer: 4,
    bass: rep("r.f.r.o.f.r.o.f.", 8),
    drums: rep("k..h.s..h..h.s..", 8),
  }),
  text: assemble({
    bpm: 150,
    loop: true,
    chords: TEXT_CHORDS,
    melody: TEXT_MELODY,
    arp: [0, 1, 2, 1],
    arpPer: 1,
    bass: rep("r.r.r.r.r.r.r.r.", 4),
    drums: rep("khshkhshkhshkhsh", 4),
  }),
  leak: assemble({
    bpm: 92,
    loop: true,
    chords: LEAK_CHORDS,
    melody: LEAK_MELODY,
    arp: [2, 1, 0, 1],
    arpPer: 4,
    bass: rep("r..r.r..r..r.r..", 8),
    drums: rep("..h...h...s...h.", 8),
  }),
  finale: assemble({
    ...CAMPUS_SPEC,
    bpm: 140,
    shift: -12,
    arpOct: 3,
    bass: rep("rrr.rrr.rrr.rrr.", 16),
    drums: rep("k.s.k.s.kks.k.s.", 16),
  }),
  win: assemble({
    bpm: 140,
    loop: false,
    chords: ["C", "G"],
    melody: WIN_MELODY,
    arp: [0, 1, 2],
    arpPer: 2,
    bass: rep("r...r...r...r...", 2),
    drums: rep("k.h.s.h.k.h.s.h.", 2),
  }),
  lose: assemble({
    bpm: 84,
    loop: false,
    chords: ["Am", "E"],
    melody: LOSE_MELODY,
    arp: [0, 1, 2, 1],
    arpPer: 4,
    bass: rep("r...............", 2),
    drums: rep("k.......s.......", 2),
  }),
  intro: assemble({
    bpm: 66,
    loop: true,
    chords: INTRO_CHORDS,
    melody: INTRO_MELODY,
    arp: [0, 2, 1],
    arpPer: 4,
    bass: rep("r...............", 8),
    drums: rep("................", 8),
  }),
};

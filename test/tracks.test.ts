import { test } from "node:test";
import assert from "node:assert/strict";
import { TRACKS, type SceneName, type Track } from "../lib/tracks.ts";

const SCENES: SceneName[] = [
  "campus", "hostel", "classroom", "cafe", "text",
  "leak", "finale", "win", "lose", "intro",
];

const BARS: Record<SceneName, number> = {
  campus: 16, hostel: 8, classroom: 8, cafe: 8, text: 4,
  leak: 8, finale: 16, win: 2, lose: 2, intro: 8,
};

const BPM: Record<SceneName, number> = {
  campus: 120, hostel: 78, classroom: 112, cafe: 100, text: 150,
  leak: 92, finale: 140, win: 140, lose: 84, intro: 66,
};

const LOOPS: Record<SceneName, boolean> = {
  campus: true, hostel: true, classroom: true, cafe: true, text: true,
  leak: true, finale: true, win: false, lose: false, intro: true,
};

const RANGES = {
  pulse1: [48, 96],
  pulse2: [48, 84],
  bass: [28, 72],
} as const;

const VOICES = ["pulse1", "pulse2", "bass", "drums"] as const;

function notesOf(track: Track, voice: "pulse1" | "pulse2" | "bass"): number[] {
  return track[voice].filter((n): n is number => n !== null);
}

function pitchClasses(track: Track, voice: "pulse1" | "pulse2" | "bass"): Set<number> {
  return new Set(notesOf(track, voice).map((n) => n % 12));
}

function inScale(track: Track, tonic: number, scale: number[]): boolean {
  const allowed = new Set(scale.map((s) => (s + tonic) % 12));
  return [...pitchClasses(track, "pulse1")].every((pc) => allowed.has(pc));
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];

test("every scene has exactly one track", () => {
  assert.deepEqual(Object.keys(TRACKS).sort(), [...SCENES].sort());
});

for (const scene of SCENES) {
  test(`${scene}: bar count, steps and array lengths`, () => {
    const t = TRACKS[scene];
    assert.equal(t.steps, BARS[scene] * 16);
    assert.equal(t.steps % 16, 0);
    for (const voice of VOICES) {
      assert.equal(t[voice].length, t.steps, `${voice} length`);
    }
  });

  test(`${scene}: bpm and loop flag`, () => {
    assert.equal(TRACKS[scene].bpm, BPM[scene]);
    assert.equal(TRACKS[scene].loop, LOOPS[scene]);
  });

  test(`${scene}: notes are integers in range and drums are valid`, () => {
    const t = TRACKS[scene];
    for (const voice of ["pulse1", "pulse2", "bass"] as const) {
      const [lo, hi] = RANGES[voice];
      for (const n of notesOf(t, voice)) {
        assert.ok(Number.isInteger(n), `${voice} note ${n} is not an integer`);
        assert.ok(n >= lo && n <= hi, `${voice} note ${n} outside ${lo}-${hi}`);
      }
    }
    for (const d of t.drums) {
      assert.ok(d === null || d === "k" || d === "s" || d === "h", `bad drum ${String(d)}`);
    }
  });
}

test("campus is a 16-bar loop with distinct A and B sections", () => {
  const t = TRACKS.campus;
  const bar = (b: number) => t.pulse1.slice((b - 1) * 16, b * 16);
  assert.notDeepEqual(bar(1), bar(9));
  assert.ok(notesOf(t, "pulse1").length > 100);
});

test("campus, finale, win and intro stay in their keys", () => {
  assert.ok(inScale(TRACKS.campus, 0, MAJOR), "campus should sit in C major");
  assert.ok(inScale(TRACKS.finale, 0, MAJOR), "finale should sit in C major");
  assert.ok(inScale(TRACKS.win, 0, MAJOR), "win should sit in C major");
  assert.ok(inScale(TRACKS.intro, 5, MAJOR), "intro should sit in F major");
});

test("finale is the campus melody an octave lower", () => {
  const campus = TRACKS.campus.pulse1;
  const finale = TRACKS.finale.pulse1;
  assert.equal(finale.length, campus.length);
  campus.forEach((n, i) => {
    const f = finale[i];
    if (n === null) assert.equal(f, null, `step ${i} should be a rest`);
    else assert.equal(f, n - 12, `step ${i}`);
  });
});

test("jingles are short", () => {
  assert.ok(TRACKS.win.steps <= 32);
  assert.ok(TRACKS.lose.steps <= 32);
});

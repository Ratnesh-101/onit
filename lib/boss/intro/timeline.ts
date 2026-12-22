// Boss introduction: timing, easing, text and cue data. Pure: no DOM, no audio.
import { WEAPONS, type Pips, type Rarity } from "../contract.ts";

export const TOTAL = 19.6; // seconds, full version
export const SHORT_TOTAL = 2;

export const T = {
  lampsFrom: 0.45, lampsTo: 1.6, buzz: [1.05, 1.4, 1.75],
  fold: 2.0, walk: 4.0, chair: 7.0, line: 7.45, turn: 9.0, faced: 10.2,
  truth: 11.0, stand: 13.0, snap: 13.85, crack: 14.0, fly: 14.5, flyEnd: 16.7,
  slam: 17.0, react: 17.75, black: 18.5, title: 18.6,
} as const;

export const LAMPS = 7;

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Progress of t through [a, b], clamped 0..1. */
export const span = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a));
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const easeIn = (k: number): number => k * k * k;
export const easeOut = (k: number): number => 1 - (1 - k) ** 3;
export const easeInOut = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
export const backOut = (k: number): number => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;

export function trueLine(food: Pips, strength: Pips, lies: number): string {
  if (food === 0) return "You skipped lunch for them.";
  if (strength === 0) return "You can barely stand.";
  if (lies >= 2) return "You built most of me today.";
  return "You almost didn't come.";
}

export type Reaction = { line: string; drop: boolean; laugh: boolean };

export function reactionFor(weapon: Rarity): Reaction {
  if (weapon === "mythical") return { line: "...you actually finished?", drop: true, laugh: false };
  if (weapon === "legendary") return { line: "Hm.", drop: false, laugh: false };
  if (weapon === "epic" || weapon === "rare") return { line: "That's it?", drop: false, laugh: false };
  return { line: "Ha.   Ha.   Ha.", drop: false, laugh: true };
}

export const slamText = (weapon: Rarity): string => `${weapon.toUpperCase()}: ${WEAPONS[weapon].name}`;

export type Forge = { title: string; done: boolean; at: number; note: number };

/** Spreads at most 12 tasks across the forging window; `note` counts finished tasks only. */
export function forgeSchedule(tasks: { title: string; done: boolean }[]): Forge[] {
  let pick = tasks;
  if (tasks.length > 12) {
    const kept = new Set([...tasks.filter((t) => t.done), ...tasks.filter((t) => !t.done)].slice(0, 12));
    pick = tasks.filter((t) => kept.has(t));
  }
  const gap = (T.flyEnd - T.fly - 0.5) / Math.max(1, pick.length - 1);
  let note = 0;
  return pick.map((t, i) => ({
    title: t.title.length > 30 ? `${t.title.slice(0, 29)}…` : t.title,
    done: t.done,
    at: T.fly + i * gap,
    note: t.done ? note++ : -1,
  }));
}

/** Seconds after `Forge.at` when a finished task reaches the cursor (its note plays). */
export const FLIGHT = 0.45;

export type CueId =
  | "nine" | "lamp" | "buzz" | "fold" | "step" | "tap" | "door" | "voice" | "chair"
  | "stand" | "cloth" | "snap" | "crack" | "rise" | "slam" | "laugh" | "hm" | "bass";
export type Cue = { at: number; id: CueId; i?: number };

export function lampTime(i: number): number {
  return lerp(T.lampsFrom, T.lampsTo, i / (LAMPS - 1));
}

/** Times of the ghost keystrokes; each writes one "on it" on the wall. Silent from T.chair. */
export const TAPS: number[] = Array.from({ length: 14 }, (_, i) => T.walk + 0.15 + i * 0.2);

export function cues(weapon: Rarity): Cue[] {
  const r = reactionFor(weapon);
  const list: Cue[] = [
    { at: 0.05, id: "nine" },
    ...Array.from({ length: LAMPS }, (_, i): Cue => ({ at: lampTime(i), id: "lamp", i })),
    ...T.buzz.map((at): Cue => ({ at, id: "buzz" })),
    { at: T.fold, id: "fold" },
    ...Array.from({ length: 7 }, (_, i): Cue => ({ at: T.walk + 0.1 + i * 0.42, id: "step" })),
    ...TAPS.map((at, i): Cue => ({ at, id: "tap", i })),
    { at: T.chair, id: "door" },
    { at: T.line, id: "voice" },
    { at: T.turn, id: "chair" },
    { at: T.stand, id: "stand" },
    { at: T.stand + 0.2, id: "cloth" },
    { at: T.snap, id: "snap" },
    { at: T.crack, id: "crack" },
    { at: T.crack + 0.2, id: "rise" },
    { at: T.slam, id: "slam" },
    { at: T.title, id: "bass" },
  ];
  if (r.laugh) list.push({ at: T.react, id: "laugh" });
  else if (!r.drop) list.push({ at: T.react, id: "hm" });
  return list.sort((a, b) => a.at - b.at);
}

/** Screen shake: [start time, peak pixels, decay seconds]. */
export const SHAKES: [number, number, number][] = [
  [T.buzz[0], 5, 0.22], [T.buzz[1], 7, 0.22], [T.buzz[2], 10, 0.25],
  [T.stand, 6, 1.0], [T.snap, 8, 0.2], [T.crack, 14, 0.35], [T.slam, 18, 0.45], [T.title, 22, 0.55],
];

export function shakeAt(t: number): number {
  let s = 0;
  for (const [at, peak, dur] of SHAKES) if (t >= at && t < at + dur) s = Math.max(s, peak * (1 - (t - at) / dur));
  return s;
}

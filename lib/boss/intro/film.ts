// Film intro: subtitle times, forging schedule, laugh timing and blade growth. Pure: no DOM, no audio.
import { RARITY_ORDER, type Pips, type Rarity } from "../contract.ts";

export type Sub = { from: number; to: number; text: string; voice: string };

export const LATE: Sub = { from: 7.4, to: 9.3, text: "You're late. I already told them yes.", voice: "intro-late" };

export function truthSub(food: Pips, strength: Pips, foresight: Pips, lies: number): Sub {
  const [text, voice] =
    food === 0 ? ["You skipped lunch for them.", "intro-lunch"]
    : strength === 0 ? ["You can barely stand.", "intro-standing"]
    : foresight === 0 ? ["You didn't even see me coming.", "intro-foresight"]
    : lies >= 2 ? ["You built most of me today.", "intro-built"]
    : ["You almost didn't come.", "intro-almost"];
  return { from: 11.6, to: 13.0, text, voice };
}

/** The laugh before the line, for the weapons he laughs at: its length and when each "HA" lands. */
export const LAUGH: Partial<Record<Rarity, { length: number; hits: number[] }>> = {
  broken: { length: 2.7, hits: [0.18, 0.62, 0.97, 1.32, 1.68] },
  common: { length: 2.1, hits: [0, 0.46, 0.92] },
  rare: { length: 1.8, hits: [0, 0.27, 0.54, 0.84] },
};

export const VOICE_FADE_DOWN = 0.25; // music and effects start fading this long before he speaks
export const VOICE_FADE_UP = 0.8;
export const VOICE_FADE_LEVEL = 0.2;
export const AFTER_LINE = 0.2;

/** Times in the forging step: the line follows the laugh, the step ends just after the line. */
export function reactionTimes(weapon: Rarity, reactAt: number, lineSeconds: number, laughSeconds = 0) {
  const laugh = LAUGH[weapon];
  const lineAt = reactAt + (laugh ? Math.max(laugh.length, laughSeconds) : 0);
  return { lineAt, end: lineAt + lineSeconds + AFTER_LINE };
}

/** Level of music and effects at `t`, for speech spans [from, to]. */
export function fadeLevel(t: number, speech: { from: number; to: number }[]): number {
  let level = 1;
  for (const s of speech) {
    const k = t < s.from ? (s.from - t) / VOICE_FADE_DOWN : t > s.to ? (t - s.to) / VOICE_FADE_UP : 0;
    level = Math.min(level, VOICE_FADE_LEVEL + (1 - VOICE_FADE_LEVEL) * Math.min(1, k));
  }
  return level;
}

/** Where the film's last frame has its cursor, in logical 960x540 units. */
export const CURSOR = { x: 480, y: 247, h: 150 } as const;

export const FIRST_TASK = 0.6;
export const TASK_GAP = 0.35;
export const FLY = 0.45;

export type ForgeItem = { title: string; done: boolean; at: number; note: number };
export type ForgePlan = { items: ForgeItem[]; strengthAt: number; foresightAt: number; slamAt: number; reactAt: number };

/** At most 12 tasks (finished ones kept first); `note` counts finished tasks only. */
export function forgePlan(tasks: { title: string; done: boolean }[], strength: Pips, foresight: Pips): ForgePlan {
  let pick = tasks;
  if (tasks.length > 12) {
    const kept = new Set([...tasks.filter((t) => t.done), ...tasks.filter((t) => !t.done)].slice(0, 12));
    pick = tasks.filter((t) => kept.has(t));
  }
  let note = 0;
  const items = pick.map((t, i) => ({
    title: t.title.length > 30 ? `${t.title.slice(0, 29)}…` : t.title,
    done: t.done,
    at: FIRST_TASK + i * TASK_GAP,
    note: t.done ? note++ : -1,
  }));
  let at = (items.length ? items[items.length - 1].at + FLY : FIRST_TASK) + 0.3;
  const strengthAt = strength > 0 ? at : -1;
  if (strength > 0) at += 0.35;
  const foresightAt = foresight > 0 ? at : -1;
  if (foresight > 0) at += 0.35;
  const slamAt = at + 0.25;
  return { items, strengthAt, foresightAt, slamAt, reactAt: slamAt + 0.8 };
}

/** Blade shown after `landed` of `total` finished tasks: climbs from broken to the real one. */
export function bladeAt(weapon: Rarity, landed: number, total: number): Rarity {
  if (total <= 0) return weapon;
  const top = RARITY_ORDER.indexOf(weapon);
  return RARITY_ORDER[Math.ceil((top * Math.min(landed, total)) / total)];
}

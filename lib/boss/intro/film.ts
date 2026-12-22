// Film intro: subtitle times, forging schedule and blade growth. Pure: no DOM, no audio.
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

export const reactionVoice = (weapon: Rarity): string =>
  weapon === "mythical" ? "intro-mythical"
  : weapon === "legendary" ? "intro-legendary"
  : weapon === "epic" || weapon === "rare" ? "intro-thatsit"
  : "intro-adorable";

/** Where the film's last frame has its cursor, in logical 960x540 units. */
export const CURSOR = { x: 480, y: 247, h: 150 } as const;

export const FIRST_TASK = 0.6;
export const TASK_GAP = 0.35;
export const FLY = 0.45;

export type ForgeItem = { title: string; done: boolean; at: number; note: number };
export type ForgePlan = { items: ForgeItem[]; strengthAt: number; foresightAt: number; slamAt: number; reactAt: number; end: number };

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
  return { items, strengthAt, foresightAt, slamAt, reactAt: slamAt + 0.8, end: slamAt + 2.6 };
}

/** Blade shown after `landed` of `total` finished tasks: climbs from broken to the real one. */
export function bladeAt(weapon: Rarity, landed: number, total: number): Rarity {
  if (total <= 0) return weapon;
  const top = RARITY_ORDER.indexOf(weapon);
  return RARITY_ORDER[Math.ceil((top * Math.min(landed, total)) / total)];
}

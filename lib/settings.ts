// What the pause screen shows and clears. No DOM in here.
import { CHAI_BY_FOOD, HEARTS_BY_FOOD, WARN_BY_FOCUS, WEAPONS } from "./boss/contract.ts";
import type { Rarity, Stats } from "./boss/contract.ts";
import { clearMemory } from "./boss/coach.ts";
import { finalDamage } from "./boss/engine.ts";
import { setAllMuted, setVolume } from "./score.ts";

export type DayRow = { label: string; value: string; gives: string };

// What each focus level shows in the fight (lib/boss/art.ts drawForesight).
const FORESIGHT_SHOWS = ["", ", danger zones shown", ", danger zones and attack icon shown"];

export function buildRows(stats: Stats, weapon: Rarity, tasks?: { done: number; total: number }, chaiBonus = 0): DayRow[] {
  const { food, strength, focus } = stats;
  const blade = WEAPONS[weapon];
  const damage = finalDamage({ stats, weapon, lies: [], cracks: 0, chaiBonus: 0, seed: 0 });
  const wields = blade.power === "none" ? `${blade.name}, no special power` : `${blade.name}: ${blade.power}`;
  return [
    { label: "FOOD", value: `${food}/2`, gives: `${HEARTS_BY_FOOD[food] + Math.min(2, Math.max(0, chaiBonus))} hearts, ${CHAI_BY_FOOD[food]} chai` },
    { label: "STRENGTH", value: `${strength}/2`, gives: `${Number(damage.toFixed(2))} damage per hit` },
    { label: "FORESIGHT", value: `${focus}/2`, gives: `${WARN_BY_FOCUS[focus]}s attack warning${FORESIGHT_SHOWS[focus]}` },
    tasks
      ? { label: "TASKS DONE", value: `${tasks.done}/${tasks.total}`, gives: `Weapon: ${wields}` }
      : { label: "WEAPON", value: weapon.toUpperCase(), gives: wields },
  ];
}

/** May the day view open the pause screen? */
export function canPause(s: { over: boolean; text: boolean; leak: boolean; boss: boolean; dialogue: boolean }): boolean {
  return !(s.over || s.text || s.leak || s.boss || s.dialogue);
}

export function canPauseFight(s: { mode: string; overlay: string; loading: boolean }): boolean {
  return s.mode === "fight" && s.overlay === "none" && !s.loading;
}

const SAVED = [
  "onit.volume.master",
  "onit.volume.music",
  "onit.volume.effects",
  "onit.musicMuted",
  "story.introSeen",
  "over-props-best-secrets",
];

/** Forgets this game's saved settings and progress flags, and nothing else. Never throws. */
export function resetSaved(): void {
  // the live values first: these write to storage, which is emptied after
  setVolume("master", 1);
  setVolume("music", 1);
  setVolume("effects", 1);
  setAllMuted(false);
  clearMemory(); // the tutorial's saved key and its copy in memory
  for (const key of SAVED) {
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      // Storage can be blocked: nothing was saved.
    }
  }
}

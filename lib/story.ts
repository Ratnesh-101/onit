// lib/story.ts — intro persistence, timed beats, and ending copy.

import type { Claim, GameState, Lie } from "./types.ts";

/** Arjun's unskippable opener. */
export const ARJUN_BANNER = "need the deck, bro. you're my rockstar";

/* --- Intro persistence (SSR / blocked-storage safe) --- */

const INTRO_KEY = "story.introSeen";

export function introSeen(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(INTRO_KEY) === "1";
  } catch {
    // Storage missing or access blocked — treat as unseen.
    return false;
  }
}

export function markIntroSeen(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(INTRO_KEY, "1");
    }
  } catch {
    // Blocked storage — nothing to persist.
  }
}

/* --- Timed beats --- */

type BeatDef = {
  /** Minute-of-day gate (13:00 -> 780, 16:00 -> 960, 19:00 -> 1140). */
  at: number;
  line: string;
  when: (state: GameState) => boolean;
};

const BEATS: readonly BeatDef[] = [
  {
    at: 780, // 13:00
    line: "One chai. And how many people behind you?",
    when: (s) => s.lies.length >= 1,
  },
  {
    at: 960, // 16:00
    line: "You told Kavya it's done. She told me. It isn't.",
    when: (s) =>
      s.lies.some(
        (lie) => lie.personId === "kavya" && lie.claims.some((c) => c.type === "task_done"),
      ),
  },
  {
    at: 1140, // 19:00
    line: "just tell them, bro. worst case, they know.",
    when: (s) => s.lies.length >= 1,
  },
];

const firedBeats = new Set<number>();

/** Clear fired flags so every beat can fire again. */
export function resetBeats(): void {
  firedBeats.clear();
}

/**
 * Fire at most one beat per call: the earliest unfired beat whose gate is
 * open (minute >= at) and whose condition currently holds. A beat whose
 * condition is false is skipped without being marked, so it stays eligible
 * for later calls. Returns null when no beat is due.
 */
export function beat(minute: number, state: GameState): string | null {
  for (const [i, b] of BEATS.entries()) {
    if (firedBeats.has(i) || minute < b.at || !b.when(state)) continue;
    firedBeats.add(i);
    return b.line;
  }
  return null;
}

/* --- Ending --- */

export function endingLine(state: GameState): string {
  if (state.lies.length === 0) {
    const annoyed = Object.values(state.trust).filter((t) => t < 60).length;
    const tally = annoyed === 1 ? "1 person was annoyed." : `${annoyed} people were annoyed.`;
    return `${tally} Everyone slept.`;
  }

  let total = 0;
  let trueCount = 0;
  for (const lie of state.lies) {
    for (const claim of lie.claims) {
      total += 1;
      if (claimIsTrue(claim, lie)) trueCount += 1;
    }
  }
  return total > 0 && trueCount > total / 2
    ? "Some of it was true. They're checking which."
    : "11:58 PM.";
}

function claimIsTrue(claim: Claim, lie: Lie): boolean {
  switch (claim.type) {
    case "place":
      return claim.value === lie.actualPlace;
    case "task_done":
      return lie.doneTaskIds.includes(claim.value);
    case "progress":
      return (lie.taskProgress ?? 0) >= (claim.value === "almost" ? 0.7 : 0.1);
    case "reason":
      return false;
  }
}

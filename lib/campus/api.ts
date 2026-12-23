// Campus update contract: rules (lib) on one side, rendering (components) on the other.
// All selectors are pure. Each returns null / [] / the old value when its flag in lib/flags.ts is off.
//
// Also part of the contract (not in this file):
//   newGame(mode, seed, { firstRun?: boolean })   // lib/rules.ts
//   tick(s, dt, { place, working, taskId?, deferTexts?, map?: MapId, tile?: Tile })
//       pass the player's map and tile whenever there is one (omit both in the clickable rooms view)
import { END_MINUTE, PLACES } from "../content.ts";
import { FLAGS } from "../flags.ts";
import type { MapId, Tile } from "../over/types.ts";
import type { GameState, PersonId, Receipt, PlaceId, TaskId, Where } from "../types.ts";
import { WARNED_SECONDS, chaseText, chaserAt } from "./chase.ts";
import { isCloseCall, isFalse, madeTrue, taskPct } from "./claims.ts";

export type Reaction = { id: string; personId: PersonId; delta: number; reason: string };
export type MissedNotice = { id: string; taskId: TaskId; text: string };
export type ClaimLine = { id: string; personId: PersonId; quote: string; real: string; status: "open" | "true" | "busted" };
export type Chase = {
  personId: PersonId;
  claimed: PlaceId;
  phase: "warned" | "walking" | "arrived";
  text: string; // show once per phase change of wording: the warning, then what they say on arrival
  map: MapId; // where the walking person is now (draw them only on this map; they are never solid)
  at: Tile; // may be fractional between tiles
};

const BOARD_SIZE = 4;
const SOON_MINUTES = 30;
const FIRST_FUSE_SECONDS = 25;
const FUSE_SECONDS = 12;
const FIRST_RUN_KEY = "campus.firstRunDone";

/** Newest face pop-up. Show it once per id, for 1.5 s. */
export function reactions(s: GameState): Reaction | null {
  return FLAGS.loudReactions ? s.reaction ?? null : null;
}

/** Newest missed deadline. Show it once per id. */
export function missed(s: GameState): MissedNotice | null {
  return FLAGS.loudReactions ? s.missedNotice ?? null : null;
}

/** The task that most recently came within 30 game minutes of its deadline. Pulse once per id. */
export function dueSoon(s: GameState): TaskId | null {
  if (!FLAGS.loudReactions || s.over) return null;
  const soon = s.tasks.filter((t) => {
    const left = Math.min(t.deadline, END_MINUTE) - s.minute;
    return t.status === "open" && left > 0 && left <= SOON_MINUTES;
  });
  return soon.sort((a, b) => b.deadline - a.deadline)[0]?.id ?? null;
}

const where = (w: Where) => (w === "outside" ? "outside" : `at the ${PLACES[w].name.toLowerCase()}`);

/** "What you told them": newest first, at most 4. The phone button shows its length. */
export function claimBoard(s: GameState): ClaimLine[] {
  if (!FLAGS.claimBoard) return [];
  const out: ClaimLine[] = [];
  for (let n = s.lies.length - 1; n >= 0 && out.length < BOARD_SIZE; n--) {
    const lie = s.lies[n];
    const held = lie.punished ? lie.madeTrue ?? [] : madeTrue(lie, s.tasks);
    lie.claims.forEach((c, i) => {
      if (out.length >= BOARD_SIZE || c.type === "reason") return;
      const wasFalse = isFalse(c, lie);
      if (!wasFalse && !isCloseCall(c, lie)) return;
      let status: ClaimLine["status"] = "open";
      if (held.includes(i)) status = "true";
      else if (lie.punished) {
        if (!wasFalse) return; // judged a close call: nothing left open, even if another claim in the text was busted
        status = "busted";
      }
      let real = "You made it true.";
      if (status !== "true") {
        if (c.type === "place") real = `real: you were ${where(lie.actualPlace)}`;
        else {
          const task = s.tasks.find((t) => t.id === (c.snapshot?.taskId ?? lie.taskId));
          real = `real: ${task ? taskPct(task) : c.snapshot?.pct ?? 0}%`;
        }
      }
      out.push({ id: `${lie.id}-${i}`, personId: lie.personId, quote: c.quote, real, status });
    });
  }
  return out;
}

export function chaseOf(s: GameState): Chase | null {
  const c = s.chase;
  if (!FLAGS.caughtInPerson || !c || c.stage === "pending") return null;
  const node = chaserAt(c, s.realSeconds)!;
  const phase = c.stage === "arrived" ? "arrived" : s.realSeconds < c.warnAt + WARNED_SECONDS ? "warned" : "walking";
  return { personId: c.personId, claimed: c.claimed, phase, text: chaseText(c), map: node.map, at: node.tile };
}

/** They found the player where the claim said. */
export function chaseHeld(s: GameState): boolean {
  return s.chase?.stage === "arrived" && s.chase.held;
}

/** The stamp for the lie they just caught in person. Null when the lie held. */
export function caughtReceipt(s: GameState): Receipt | null {
  const c = s.chase;
  if (c?.stage !== "arrived" || c.held) return null;
  return s.receipts.find((r) => r.verdict === "BUSTED" && r.lieId === c.lieId) ?? null;
}

/** First-run hint, or null. While it is non-null and no text is open, show no other text on screen. */
export function tutorialHint(s: GameState): string | null {
  const t = s.tutorial;
  if (!FLAGS.firstMinute || !t || s.over) return null;
  if (t.released) return s.activeText || s.banner ? "Someone is waiting. Reply." : null;
  return t.atDesk || t.worked > 0 ? "Hold SPACE to work" : "Walk to the desk";
}

/** Seconds the reply fuse runs for the open text (replaces the fixed 12 s in Phone and Battle). */
export function fuseSeconds(s: GameState): number {
  return s.tutorial && s.activeText?.id === s.script[0]?.id ? FIRST_FUSE_SECONDS : FUSE_SECONDS;
}

/** localStorage: true until markFirstRunDone() (call it when the first reply is sent). Pass as newGame's firstRun. */
export function isFirstRun(): boolean {
  if (!FLAGS.firstMinute) return false;
  try {
    return typeof localStorage === "undefined" || localStorage.getItem(FIRST_RUN_KEY) !== "1";
  } catch {
    return true;
  }
}

export function markFirstRunDone(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(FIRST_RUN_KEY, "1");
  } catch {
    // Blocked storage: nothing to persist.
  }
}

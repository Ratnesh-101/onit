// Shared contract. Every module imports from here. Change only by agreement.
// TS rules: explicit ".ts" import extensions, erasable syntax only (no enums, no namespaces,
// no constructor parameter properties) so `node --test` can run the files directly.

import type { Stats } from "./boss/contract.ts";
import type { MissedNotice, Reaction } from "./campus/api.ts";
import type { ChaseState } from "./campus/chase.ts";

export type PersonId = "iyer" | "kavya" | "arjun";
export type NpcId = "rohan" | "meera" | "chotu";
export type PlaceId = "classroom" | "hostel" | "cafe";
export type Where = PlaceId | "outside";
export type TaskId = string;
export type Tag = "honest" | "excuse" | "decline" | "vague" | "unclear";
export type ExcuseType = "wifi" | "health" | "family" | "transport" | "other_work" | "tech" | "other";
export type Mode = "normal" | "daily" | "nolies";

export type ClaimSnapshot = {
  taskId: TaskId;
  taskName: string;
  pct: number;
  progress: number; // 0..1
  place: Where;
  minute: number;
};

export type Claim =
  | { type: "place"; value: Where; quote: string }
  | { type: "task_done"; value: TaskId; quote: string; snapshot?: ClaimSnapshot }
  | { type: "reason"; value: ExcuseType; quote: string }
  // "almost" = almost done / just formatting / nearly there. "started" = on it / working on it / started.
  | { type: "progress"; value: "almost" | "started"; quote: string; snapshot?: ClaimSnapshot };

// What POST /api/reply returns. quote is always an exact substring of the player's text.
export type ReplyResult = {
  tag: Tag;
  excuse_type: ExcuseType | null;
  claims: Claim[];
  reply: string; // max 2 sentences, in character
  followup: boolean; // true = unclear, character asks again, nothing is penalised
  offline: boolean; // true = keyword tagger was used
};

export type ReplyRequest = {
  personId: PersonId;
  taskId: TaskId;
  text: string; // max 200 chars
  ask: string; // the message the character sent
};

export type Task = {
  id: TaskId;
  title: string;
  owner: PersonId;
  place: PlaceId;
  deadline: number; // game minutes since 00:00, e.g. 13:00 = 780
  workMinutes: number; // game minutes of work needed
  progress: number; // game minutes done
  optional: boolean;
  status: "open" | "done" | "missed" | "dropped";
};

export type TextPrompt = {
  id: string;
  at: number; // game minute when it arrives
  personId: PersonId;
  taskId: TaskId;
  ask: string;
  starters: [string, string, string];
};

// A lie on record. "Truth" is frozen at the moment the player sent it.
export type Lie = {
  id: string;
  at: number;
  personId: PersonId;
  taskId: TaskId;
  text: string; // exactly what the player typed
  excuseType: ExcuseType | null;
  claims: Claim[];
  actualPlace: Where;
  taskProgress?: number; // 0..1 of this lie's task when the text was sent
  doneTaskIds: TaskId[]; // tasks that were really finished at that moment
  punished: boolean;
  madeTrue?: number[]; // claims that had become true when it was judged
};

// CONTRADICTED = the earlier of two conflicting excuses: shown, no penalty.
export type Verdict = "BUSTED" | "WIFI_AGAIN" | "CLOSE_CALL" | "CONTRADICTED";

export type Receipt = {
  lieId: string;
  personId: PersonId; // who caught it / who was told
  quote: string; // player's exact words
  claim: string; // e.g. "Said they were at the hostel"
  fact: string; // e.g. "Was at the cafe"
  verdict: Verdict;
  trustChange: number; // 0, -15 or -30
};

export type DoneNotice = {
  id: string;
  personId: PersonId;
  taskId: TaskId;
  text: string;
  minute: number;
};

export type ReplyFeedback = {
  text: string;
  kind: "honest" | "lie" | "ignored" | "decline" | "vague" | "kept";
  at: number;
};

export type GameState = {
  mode: Mode;
  seed: number;
  minute: number; // 540 (09:00) to 1260 (21:00)
  realSeconds: number; // unfrozen real seconds since start
  place: Where;
  trust: Record<PersonId, number>;
  tasks: Task[];
  script: TextPrompt[]; // the run's texts, max 6, sorted by `at`
  nextText: number; // index into script
  activeText: TextPrompt | null; // non-null = phone open, clock and movement frozen
  banner?: TextPrompt | null;
  bannerLeft?: number;
  followupUsed: boolean;
  honestUsed: number; // max 2
  lies: Lie[];
  firstLieAtSeconds: number | null; // realSeconds of the first lie
  leaksDone: number[]; // which triggers fired: 0 = first-lie, 840 = 14:00, 1080 = 18:00
  leakPending: boolean; // UI must run the leak now (world frozen)
  receipts: Receipt[];
  over: null | "won" | "lost";
  doneNotices?: DoneNotice[];
  npcHelped?: NpcId[];
  chaiBoost?: boolean;
  chaiTaskId?: TaskId | null;
  pips?: Stats; // day stats, 0..2 each: food at the cafe, strength at the gym, focus with Meera
  statWork?: Record<keyof Stats, number>; // game minutes spent toward the next pip of each stat
  honestTasks?: TaskId[]; // tasks answered honestly
  keptWordTasks?: TaskId[]; // tasks that already paid the +10 completion bonus
  lastFeedback?: ReplyFeedback | null;
  reaction?: Reaction | null;
  missedNotice?: MissedNotice | null;
  chase?: ChaseState | null;
  chases?: number; // people who have set off today (max 2)
  tutorial?: { worked: number; atDesk: boolean; released: boolean } | null; // first run only
  week?: boolean; // Finals Week W2 flag
  favourUsed?: boolean; // Week mode only: today's honesty favour consumed
  trueClaims?: Lie[]; // checkable claims that were true all along (ledger parity without revealing lies)
};

// lib/rules.ts exports (pure functions, no I/O, never mutate the input):
//   newGame(mode: Mode, seed: number): GameState
//   tick(s: GameState, dt: number, input: { place: Where; working: boolean }): GameState
//       dt = real seconds. 4 game minutes per real second. No-op while activeText, leakPending or over.
//   answer(s: GameState, text: string, result: ReplyResult): GameState
//   expire(s: GameState): GameState            // 12s fuse ran out = vague
//   reckon(s: GameState): { state: GameState; receipts: Receipt[] }  // judge unpunished lies, clear leakPending
//   score(s: GameState): number                // tasks done + trust left
//   PEOPLE, PLACES constants are in lib/content.ts (owned by the rules module).

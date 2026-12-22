// Stats owner for the boss fight. Turns the finished work, lies and day stats into the fight setup.
// Pure functions only: never mutate the input.
import { PLACES } from "../content.ts";
import { formatTime } from "../progress.ts";
import type { Claim, GameState, Lie, Task, Where } from "../types.ts";
import type { LieCase, Pips, Rarity, Stats } from "./contract.ts";

// Index = number of mandatory tasks done (capped at 4, the most that counts toward a weapon).
const BY_MANDATORY_DONE: Rarity[] = ["broken", "common", "rare", "epic", "legendary"];

// Only mandatory tasks count toward the weapon, so declining the optional task never lowers it.
// MYTHICAL needs every task done and no lies at all. Cracks: done tasks that were still open when a
// lie was told on them. That is when an excuse extension can have saved them (Lie does not record it).
export function rarityFor(tasks: Task[], lies: Lie[]): { weapon: Rarity; cracks: number } {
  const doneMandatory = tasks.filter((t) => !t.optional && t.status === "done").length;
  const allDone = tasks.length > 0 && tasks.every((t) => t.status === "done");
  const weapon: Rarity = allDone && lies.length === 0
    ? "mythical"
    : BY_MANDATORY_DONE[Math.min(doneMandatory, 4)];
  const cracks = tasks.filter((t) =>
    t.status === "done" && lies.some((l) => l.taskId === t.id && !l.doneTaskIds.includes(t.id)),
  ).length;
  return { weapon, cracks };
}

const pip = (n: number | undefined): Pips => (n !== undefined && n >= 2 ? 2 : n !== undefined && n >= 1 ? 1 : 0);

// Day stats. Reads the optional `pips` on the game; a game without them has no stats yet.
export function statsFrom(game: GameState): Stats {
  const pips = game.pips;
  return { food: pip(pips?.food), strength: pip(pips?.strength), focus: pip(pips?.focus) };
}

// A claim the lie can be caught on. Mirrors the rules in lib/rules.ts.
function isFalse(c: Claim, lie: Lie): boolean {
  if (c.type === "place") return c.value !== lie.actualPlace;
  if (c.type === "task_done") return c.snapshot ? c.snapshot.pct < 100 : !lie.doneTaskIds.includes(c.value);
  if (c.type === "progress") {
    const p = c.snapshot ? c.snapshot.pct : Math.round((lie.taskProgress ?? 0) * 100);
    return c.value === "almost" ? p < 40 : p <= 0;
  }
  return false;
}

const whereFact = (w: Where) => (w === "outside" ? "outside" : `at the ${PLACES[w].name}`);
const placeFact = (lie: Lie) => `${formatTime(lie.at)}: you were ${whereFact(lie.actualPlace)}`;

// Worst first: a caught claim, then any excuse, then nothing. Ties keep the order they were told in.
const severity = (lie: Lie) => (lie.claims.some((c) => isFalse(c, lie)) ? 2 : lie.claims.length > 0 ? 1 : 0);

// Question and fact come only from the stored lie: claim quote, snapshot, actualPlace, at, taskProgress.
function caseFor(lie: Lie, tasks: Task[]): LieCase {
  const claim = lie.claims.find((c) => isFalse(c, lie)) ?? lie.claims[0];
  const quote = claim ? claim.quote : lie.text;
  const said = `You said '${quote}'.`;
  const titleOf = (id: string) => tasks.find((t) => t.id === id)?.title ?? id;
  const taskPct = Math.round((lie.taskProgress ?? 0) * 100);

  let question = `${said} What was really going on?`;
  let fact = placeFact(lie);
  if (claim?.type === "place") {
    question = `${said} Where were you?`;
  } else if (claim?.type === "task_done") {
    const name = claim.snapshot?.taskName ?? titleOf(claim.value);
    question = `${said} Was the ${name} done?`;
    if (claim.snapshot) {
      fact = `${claim.snapshot.taskName} was at ${claim.snapshot.pct}% at ${formatTime(claim.snapshot.minute)}`;
    } else if (claim.value === lie.taskId && lie.taskProgress !== undefined) {
      fact = `${name} was at ${taskPct}% at ${formatTime(lie.at)}`;
    }
  } else if (claim?.type === "progress") {
    question = `${said} How far along were you?`;
    if (claim.snapshot) {
      fact = `${claim.snapshot.taskName} was at ${claim.snapshot.pct}% at ${formatTime(claim.snapshot.minute)}`;
    } else if (lie.taskProgress !== undefined) {
      fact = `${titleOf(lie.taskId)} was at ${taskPct}% at ${formatTime(lie.at)}`;
    }
  }
  return { id: lie.id, personId: lie.personId, quote, question, fact };
}

export function casesFrom(lies: Lie[], tasks: Task[]): LieCase[] {
  return lies
    .map((lie, i) => ({ lie, i, sev: severity(lie) }))
    .sort((a, b) => b.sev - a.sev || a.i - b.i)
    .slice(0, 3)
    .map(({ lie }) => caseFor(lie, tasks));
}

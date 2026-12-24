// What a claim is worth against the frozen truth, and whether the player has since made it true.
import { pct } from "../progress.ts";
import type { Claim, Lie, Task, TaskId, Where } from "../types.ts";

export type Truth = { actualPlace: Where; doneTaskIds: TaskId[]; taskProgress?: number };
export type PctClaim = Claim & { said?: number };

export const PCT_SLACK = 10;

export function isFalse(claim: Claim, lie: Truth): boolean {
  if (claim.type === "place") return claim.value !== lie.actualPlace;
  if (claim.type === "task_done") {
    return claim.snapshot ? claim.snapshot.pct < 100 : !lie.doneTaskIds.includes(claim.value);
  }
  if (claim.type === "progress") {
    const said = (claim as PctClaim).said;
    const pPct = claim.snapshot ? claim.snapshot.pct : Math.round((lie.taskProgress ?? 0) * 100);
    if (said != null) return pPct + PCT_SLACK < said;
    return claim.value === "almost" ? pPct < 40 : pPct <= 0;
  }
  return false;
}

export function isCloseCall(claim: Claim, lie: Truth): boolean {
  if (claim.type !== "progress" || claim.value !== "almost" || (claim as PctClaim).said != null) return false;
  const pPct = claim.snapshot ? claim.snapshot.pct : Math.round((lie.taskProgress ?? 0) * 100);
  return pPct >= 40 && pPct < 70;
}

export const taskPct = (t: Task): number => (t.status === "done" ? 100 : pct(t));

/** Indexes of claims that were not true when sent and are true of the work as it stands now. */
export function madeTrue(lie: Lie, tasks: readonly Task[]): number[] {
  return lie.claims.flatMap((c, i) => {
    if ((c.type !== "progress" && c.type !== "task_done") || !c.snapshot) return [];
    if (!isFalse(c, lie) && !isCloseCall(c, lie)) return [];
    const task = tasks.find((t) => t.id === c.snapshot!.taskId);
    if (!task) return [];
    const now = { ...c, snapshot: { ...c.snapshot, pct: taskPct(task) } };
    return !isFalse(now, lie) && !isCloseCall(now, lie) ? [i] : [];
  });
}

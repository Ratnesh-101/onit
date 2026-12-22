// What a reply did, read from the game state before and after. Code decides; the screen only shows it.
import type { GameState, PersonId, ReplyResult, TaskId } from "./types.ts";

export const BATTLE_UI: boolean = false;
export const HONEST_LIMIT = 2;

export type Fx = "honest" | "excuse" | "no" | "ok" | "followup";
export type Pose = "neutral" | "suspicious" | "furious";
export type Resolve = {
  fx: Fx;
  line1: string;
  line2: string;
  trust: number; // change to show on the bar
  honestUsed: number; // after the reply, for the counter
  shatter: string | null; // title of a dropped optional task
};

const LINE1: Record<Fx, string> = {
  excuse: "You used EXCUSE.",
  no: "You used NO.",
  honest: "You used HONESTY.",
  ok: "You used... ok.",
  followup: "They did not follow that.",
};

export function resolveMove(
  before: GameState, after: GameState, result: ReplyResult, personId: PersonId, taskId: TaskId,
): Resolve {
  if (after.activeText) return { fx: "followup", line1: LINE1.followup, line2: "Say it again.", trust: 0, honestUsed: before.honestUsed, shatter: null };
  const was = before.tasks.find((t) => t.id === taskId);
  const now = after.tasks.find((t) => t.id === taskId);
  const added = was && now ? now.deadline - was.deadline : 0;
  const lied = after.lies.length > before.lies.length;
  const shatter = now?.status === "dropped" && was?.status !== "dropped" ? now.title : null;
  // In No Lies a lie is judged on the spot. Its receipt tells that story, so the bar must not.
  const judged = lied && before.mode === "nolies";
  const trust = judged ? 0 : after.trust[personId] - before.trust[personId];

  const effects: string[] = [];
  if (trust) effects.push(`Trust ${trust}.`);
  if (added) effects.push(`Deadline +${added}.`);
  if (shatter) effects.push(`${shatter} dropped.`);
  if (lied) effects.push("Something is following you.");

  // A second unclear text is scored as vague whatever its tag says.
  const tag = result.followup ? "vague" : result.tag;
  const fx: Fx = lied ? "excuse" : tag === "decline" ? "no" : tag === "honest" || added > 0 ? "honest" : "ok";
  return { fx, line1: LINE1[fx], line2: effects.join(" ") || "Nothing happened.", trust, honestUsed: after.honestUsed, shatter };
}

// How the opponent looks. `move` is the reply being resolved, null while they wait for one.
export function poseFor(trust: number, liesToThem: number, waiting: boolean, move: Fx | null): Pose {
  if (move === "no" || move === "ok") return "furious";
  if (move === "honest") return "neutral";
  if (move) return "suspicious";
  if (trust <= 25) return "furious";
  return waiting || trust <= 45 || liesToThem > 0 ? "suspicious" : "neutral";
}

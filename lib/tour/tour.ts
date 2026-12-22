// The 90-second story: one text from Prof Iyer, judged by the real game rules. Pure.
import type { FightSetup, LieCase } from "../boss/contract.ts";
import { casesFrom } from "../boss/rarity.ts";
import { START_MINUTE } from "../content.ts";
import { detectClaims, mergeClaims } from "../detect.ts";
import { buildLeak, type ChatLine } from "../leak.ts";
import { offlineReply } from "../offline.ts";
import { answer, newGame, reckon } from "../rules.ts";
import type { Receipt, ReplyResult, TextPrompt } from "../types.ts";

export const TOUR_PROMPT: TextPrompt = {
  id: "tour-1",
  at: START_MINUTE + 6,
  personId: "iyer",
  taskId: "report",
  ask: "Is the report done?",
  starters: [
    "Almost done, sir.",
    "I haven't started it yet, sir.",
    "Hostel wifi is down, sir. I am at the cafe doing it.",
  ],
};

export type TourOutcome = { quote: string; lines: ChatLine[]; receipts: Receipt[]; truth: string; lie: LieCase };

const SEED = 1;
const TRUTH = "Report progress: 0%. You were at the hostel.";
const EXAMPLE = "Almost done, sir. Just formatting.";

// null = it was not a lie (honest, vague or unclear).
export function runTour(text: string, result: ReplyResult): TourOutcome | null {
  // The same code check the game runs on top of any tagger, so "on it" counts offline too.
  const found = detectClaims(text, TOUR_PROMPT.taskId);
  const claims = mergeClaims(result.claims, found, text);
  const game = newGame("normal", SEED);
  const sent = answer(
    { ...game, minute: TOUR_PROMPT.at, place: "hostel", activeText: TOUR_PROMPT, followupUsed: true },
    text,
    { ...result, claims, followup: result.followup && found.length === 0 },
  );
  if (!sent.lies.length) return null;
  const { state, receipts } = reckon(sent);
  return {
    quote: receipts[0].quote,
    lines: buildLeak(receipts, state.lies),
    receipts,
    truth: TRUTH,
    lie: casesFrom(state.lies, state.tasks)[0],
  };
}

export function exampleOutcome(): TourOutcome {
  const { personId, taskId, ask } = TOUR_PROMPT;
  return runTour(EXAMPLE, offlineReply({ personId, taskId, ask, text: EXAMPLE }))!;
}

export function tourSetup(lie: LieCase): FightSetup {
  return {
    stats: { food: 2, strength: 2, focus: 2 },
    weapon: "legendary",
    lies: [lie],
    cracks: 0,
    chaiBonus: 0,
    seed: SEED,
    bossHp: 50,
  };
}

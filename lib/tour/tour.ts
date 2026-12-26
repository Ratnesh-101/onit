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

// said = the whole message; quote = the part that was caught.
export type TourOutcome = { said: string; quote: string; lines: ChatLine[]; receipts: Receipt[]; truth: string; lie: LieCase };

const SEED = 1;
const TRUTH = "Report progress: 0%. You were at the hostel.";
const EXAMPLE = "Almost done, sir. Just formatting.";

// The shared leak has lines for several lies. The tour has exactly one, so those are swapped out.
const ONE_LIE: Record<string, string> = {
  "hiii!! made a group so we can all compare notes :)": "hiii!! made a group so we can all watch this together :)",
  "oh no. are we all his number one priority": "oh no. is he the whole agenda",
  "I had assumed it was me. I see there is a queue.": "I had hoped to avoid this. Evidently not.",
  "he gave us DIFFERENT stories. we TALK to each other!!": "he really thought nobody would check!! I CHECK",
  "two excuses!! one guy!! pick a struggle!!": "the confidence!! where does he GET it",
  "did he think we would never MEET": "did he think we would never LOOK",
  "oh my god he is A/B testing us": "oh my god he shipped a mockup of progress",
  "two narratives, zero version control. brave": "big claim, zero commits. brave",
  "a custom pitch for every stakeholder. that is just fraud with slides": "that is not a status update. that is fraud with slides",
  "The accounts are inconsistent. So, evidently, is he.": "The account is inaccurate. So, evidently, is the author.",
  "Two explanations for one failure. Admirably inefficient.": "A confident answer and no work. Admirably efficient.",
  "I shall mark the better one. Neither passes.": "I shall mark it now. It does not pass.",
};

// null = it was not a lie (honest, vague or unclear).
// `n` fixes the leak's choice of lines; leave it out and each run differs.
export function runTour(text: string, result: ReplyResult, n?: number): TourOutcome | null {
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
    said: text,
    quote: receipts[0].quote,
    lines: buildLeak(receipts, state.lies, undefined, n).map((l) => ({ ...l, text: ONE_LIE[l.text] ?? l.text })),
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
    basic: true, // the story keeps the basic attacks only
  };
}

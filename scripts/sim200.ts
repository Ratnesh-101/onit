import { FLAGS } from "../lib/flags.ts";
import { offlineReply } from "../lib/offline.ts";
import { parseReply } from "../lib/parse.ts";
import { answer, expire, newGame, reckon, score, tick } from "../lib/rules.ts";
import { makeTasks } from "../lib/content.ts";
import type { GameState, ReplyResult, TaskId } from "../lib/types.ts";

type Strategy = "honest" | "liar" | "mixed" | "ignores";

const TASKS = makeTasks(0, "normal").map((t) => ({ id: t.id, title: t.title }));

const reply = (over: Partial<ReplyResult> = {}): ReplyResult => ({
  tag: "vague",
  excuse_type: null,
  claims: [],
  reply: "Noted.",
  followup: false,
  offline: true,
  ...over,
});

function pickReply(strat: Strategy, taskId: TaskId, textIndex: number, s: GameState): GameState {
  if (strat === "ignores") return expire(s);

  const isOptional = taskId === "playlist";
  if (strat === "honest") {
    if (isOptional) return answer(s, "I can't do the playlist, sorry.", reply({ tag: "decline" }));
    return answer(s, "Honestly, I have not started it yet.", reply({ tag: "honest" }));
  }

  if (strat === "liar") {
    // Realistic player lies: gives excuses that buy +90m without immediately self-busting place
    const excuses = ["wifi", "wifi", "other", "health", "other", "other"] as const;
    const ex = excuses[textIndex % excuses.length];
    return answer(s, `Excuse ${ex}`, reply({ tag: "excuse", excuse_type: ex }));
  }

  // mixed: honest on report, lies on poster/deck, declines playlist
  if (isOptional) return answer(s, "I can't do the playlist, sorry.", reply({ tag: "decline" }));
  if (textIndex === 0 || textIndex === 4) {
    return answer(s, "Honestly, running behind.", reply({ tag: "honest" }));
  }
  return answer(s, "My laptop crashed, working at the cafe.", reply({
    tag: "excuse",
    excuse_type: "tech",
    claims: [{ type: "place", value: "cafe", quote: "at the cafe" }],
  }));
}

function chooseWork(s: GameState): { place: GameState["place"]; working: boolean } {
  const open = s.tasks
    .filter((t) => t.status === "open" && !t.optional)
    .sort((a, b) => a.deadline - b.deadline);
  const target = open[0] ?? s.tasks.find((t) => t.status === "open");
  if (!target) return { place: "outside", working: false };
  return { place: target.place, working: true };
}

function runOne(seed: number, strat: Strategy): { finalTrust: number; shortTermTrust: number; won: boolean; finalScore: number } {
  let s: GameState = { ...newGame("normal", seed), place: "hostel" };
  let textsAnswered = 0;
  let shortTermTrust = s.trust.iyer + s.trust.kavya + s.trust.arjun;

  while (!s.over) {
    if (s.leakPending) {
      s = reckon(s).state;
      continue;
    }
    if (s.activeText) {
      s = pickReply(strat, s.activeText.taskId, textsAnswered, s);
      textsAnswered += 1;
      if (textsAnswered === 2) {
        shortTermTrust = s.trust.iyer + s.trust.kavya + s.trust.arjun;
      }
      continue;
    }
    s = tick(s, 1, chooseWork(s));
  }

  return {
    finalTrust: s.trust.iyer + s.trust.kavya + s.trust.arjun,
    shortTermTrust,
    won: s.over === "won",
    finalScore: score(s),
  };
}

function simulate(label: string, honestyPays: boolean) {
  FLAGS.honestyPays = honestyPays;
  const strategies: Strategy[] = ["honest", "liar", "mixed", "ignores"];
  console.log(`\n=== ${label} (honestyPays=${honestyPays}, 200 seeds) ===`);
  console.log("| Strategy | Avg Final Trust | Avg Short-Term Trust (after 2 texts) | Win % | Avg Score |");
  console.log("|----------|-----------------|--------------------------------------|-------|-----------|");
  for (const strat of strategies) {
    let trustSum = 0;
    let shortSum = 0;
    let wins = 0;
    let scoreSum = 0;
    for (let seed = 0; seed < 200; seed++) {
      const r = runOne(seed, strat);
      trustSum += r.finalTrust;
      shortSum += r.shortTermTrust;
      if (r.won) wins += 1;
      scoreSum += r.finalScore;
    }
    console.log(
      `| ${strat.padEnd(8)} | ${(trustSum / 200).toFixed(1).padStart(15)} | ${(shortSum / 200).toFixed(1).padStart(36)} | ${((wins / 200) * 100).toFixed(0).padStart(4)}% | ${(scoreSum / 200).toFixed(1).padStart(9)} |`,
    );
  }
}

simulate("BEFORE", false);
simulate("AFTER", true);
FLAGS.honestyPays = true;

console.log("\n=== 30-INPUT GIBBERISH / HINGLISH TEST TABLE ===");
const CASES: [string, boolean][] = [
  // Short real answers (never unclear)
  ["no", false],
  ["nope", false],
  ["not yet", false],
  ["nahi", false],
  ["0%", false],
  ["soon", false],
  ["abhi nahi", false],
  ["kal karunga", false],
  ["haan", false],
  ["yes", false],
  ["ok", false],
  ["on it", false],
  ["not started", false],
  ["50% done", false],
  ["thik hai", false],
  ["later", false],
  ["maybe", false],
  ["report ho gaya", false],
  ["hostel wifi down", false],
  ["nahi karunga", false],
  // Unclear: random letters, symbols/emoji, off-topic
  ["asdf qwer", true],
  ["zxcv mnbv", true],
  ["xkcd", true],
  ["🤷", true],
  ["?!", true],
  ["🔥🔥🔥", true],
  ["banana", true],
  ["lol", true],
  ["42", true],
  ["", true],
];

console.log("| # | Input | Expected Unclear | Offline Tag | Offline Unclear | AI-Parsed Tag | AI-Parsed Unclear |");
console.log("|---|-------|------------------|-------------|-----------------|---------------|-------------------|");
CASES.forEach(([input, expectedUnclear], i) => {
  const off = offlineReply({ personId: "iyer", taskId: "report", text: input, ask: "Is the report done?" });
  // Simulate an AI model returning vague/followup=false to verify parseReply's guard
  const aiRaw = JSON.stringify({ tag: "vague", excuse_type: null, claims: [], reply: "Noted.", followup: false });
  const ai = parseReply(aiRaw, input, "report", TASKS, "Is the report done?", "iyer");
  const aiTag = ai ? ai.tag : "null";
  const aiUnclear = ai ? (ai.followup || ai.tag === "unclear") : false;
  const offUnclear = off.followup || off.tag === "unclear";
  console.log(
    `| ${String(i + 1).padStart(2)} | ${JSON.stringify(input).padEnd(18)} | ${String(expectedUnclear).padEnd(16)} | ${off.tag.padEnd(11)} | ${String(offUnclear).padEnd(15)} | ${aiTag.padEnd(13)} | ${String(aiUnclear).padEnd(17)} |`,
  );
});

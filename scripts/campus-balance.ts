// Balance over 200 seeds, campus flags off (before) and on (after). Run: node scripts/campus-balance.ts
import { FLAGS } from "../lib/flags.ts";
import { answer, expire, newGame, reckon, score, tick } from "../lib/rules.ts";
import type { Claim, GameState, ReplyResult, Task, Where } from "../lib/types.ts";

const SEEDS = 200;
const DT = 0.25;
const WALK_SECONDS = 3;
const NEW_FLAGS = ["firstMinute", "loudReactions", "claimBoard", "caughtInPerson", "lateLastText"] as const;

const result = (tag: ReplyResult["tag"], claims: Claim[] = [], excuse: ReplyResult["excuse_type"] = null): ReplyResult => ({
  tag, excuse_type: excuse, claims, reply: "Noted.", followup: false, offline: true,
});

type Bot = { respond: (s: GameState) => GameState; works: boolean; runsBack?: boolean };

const honest: Bot = {
  works: true,
  respond: (s) => s.activeText!.taskId === "playlist"
    ? answer(s, "I can't do it, sorry.", result("decline"))
    : answer(s, "Honestly, not yet.", result("honest")),
};
// Excuses only, never a checkable claim.
const excuser: Bot = { works: true, respond: (s) => answer(s, "My wifi died.", result("excuse", [], "wifi")) };
// Says it is nearly done, then does the work.
const bluffer: Bot = {
  works: true,
  respond: (s) => answer(s, "it is almost done", result("excuse", [{ type: "progress", value: "almost", quote: "almost done" }], "other")),
};
// Says they are somewhere else and stays put, or goes there when somebody sets off.
const placeLie = (s: GameState) => {
  const value = s.place === "hostel" ? "cafe" : "hostel";
  return answer(s, `I am at the ${value}`, result("excuse", [{ type: "place", value, quote: `at the ${value}` }], "wifi"));
};
const BOTS: Record<string, Bot> = {
  honest,
  excuses: excuser,
  "almost done, then works": bluffer,
  "false place, stays": { works: true, respond: placeLie },
  "false place, goes there": { works: true, respond: placeLie, runsBack: true },
  ignores: { works: true, respond: expire },
  "ignores, no work": { works: false, respond: expire },
};

function play(seed: number, bot: Bot, firstRun: boolean): { s: GameState; chases: number } {
  let s = newGame("normal", seed, { firstRun });
  let here: Where = "hostel";
  let target: Where = "hostel";
  let walking = 0;
  let focus: Task | undefined;
  for (let i = 0; !s.over; i++) {
    if (i > 100000) throw new Error(`run never ended, seed ${seed}`);
    if (s.leakPending) { s = reckon(s).state; continue; }
    if (s.activeText) { s = bot.respond({ ...s, place: here }); continue; }
    if (!s.tasks.some((t) => t.id === focus?.id && t.status === "open")) {
      focus = s.tasks.filter((t) => t.status === "open" && !t.optional).sort((a, b) => a.deadline - b.deadline)[0];
    }
    const going = bot.runsBack && s.chase?.stage === "coming" ? s.chase.claimed : bot.works ? focus?.place : undefined;
    if (going && going !== target) {
      target = going;
      walking = WALK_SECONDS;
      here = "outside";
    }
    const working = bot.works && walking <= 0 && here === focus?.place;
    s = tick(s, DT, { place: here, working, map: here === "outside" ? "campus" : here, tile: { x: 4, y: 4 } });
    if (walking > 0) {
      walking -= DT;
      if (walking <= 0) here = target;
    }
  }
  return { s, chases: s.chases ?? 0 };
}

for (const after of [false, true]) {
  for (const k of NEW_FLAGS) FLAGS[k] = after;
  console.log(`\n${after ? "AFTER (campus flags on, first run)" : "BEFORE (campus flags off)"}, ${SEEDS} seeds`);
  console.log("| Player | Avg trust (sum of 3) | Win % | Avg score | Chases per day |");
  console.log("|---|---|---|---|---|");
  for (const [name, bot] of Object.entries(BOTS)) {
    let trust = 0, wins = 0, points = 0, chases = 0;
    for (let seed = 0; seed < SEEDS; seed++) {
      const r = play(seed, bot, after);
      trust += r.s.trust.iyer + r.s.trust.kavya + r.s.trust.arjun;
      wins += r.s.over === "won" ? 1 : 0;
      points += score(r.s);
      chases += r.chases;
    }
    console.log(`| ${name} | ${(trust / SEEDS).toFixed(1)} | ${Math.round((100 * wins) / SEEDS)} | ${(points / SEEDS).toFixed(1)} | ${(chases / SEEDS).toFixed(2)} |`);
  }
}

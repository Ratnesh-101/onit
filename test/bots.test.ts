import { test } from "node:test";
import assert from "node:assert/strict";
import { answer, applyNpcHelp, canNpcHelp, expire, newGame, reckon, tick } from "../lib/rules.ts";
import type { GameState, Mode, ReplyResult, Task, Where } from "../lib/types.ts";

const DT = 0.25;
const WALK_SECONDS = 3;

const reply = (tag: ReplyResult["tag"], over: Partial<ReplyResult> = {}): ReplyResult => ({
  tag, excuse_type: null, claims: [], reply: "Noted.", followup: false, offline: true, ...over,
});

// Plays a full run. The worker picks the open task with the earliest deadline and sticks
// with it until it is closed, spending WALK_SECONDS outside on every trip. `skipOptional` ignores the optional task.
function play(
  mode: Mode,
  seed: number,
  bot: { works: boolean; skipOptional?: boolean; respond: (s: GameState) => GameState },
): GameState {
  let s = newGame(mode, seed);
  let here: Where = "outside";
  let walking = 0;
  let target: Where = "outside";
  let focus: Task | undefined;
  for (let i = 0; !s.over; i++) {
    assert.ok(i < 100000, "run never ended");
    if (s.leakPending) { s = reckon(s).state; continue; }
    if (s.activeText) { s = bot.respond(s); continue; }
    if (!s.tasks.some((t) => t.id === focus?.id && t.status === "open")) {
      focus = s.tasks
        .filter((t) => t.status === "open" && !(bot.skipOptional && t.optional))
        .sort((x, y) => x.deadline - y.deadline)[0];
    }
    if (bot.works && focus && focus.place !== target) {
      target = focus.place;
      walking = WALK_SECONDS;
      here = "outside";
    }
    const working = bot.works && walking <= 0 && here !== "outside";
    s = tick(s, DT, { place: here, working });
    if (walking > 0) {
      walking -= DT;
      if (walking <= 0) here = target;
    }
  }
  return s;
}

// Always lies: claims to be somewhere else.
const liar = {
  works: true,
  respond: (s: GameState) => {
    const value: Where = s.place === "hostel" ? "cafe" : "hostel";
    return answer(s, "I am somewhere else", reply("excuse", {
      excuse_type: "wifi", claims: [{ type: "place", value, quote: "somewhere else" }],
    }));
  },
};

const idler = { works: false, respond: expire };

// Honest twice (report, then poster), declines the optional task, vague otherwise.
const careful = {
  works: true,
  skipOptional: true,
  respond: (s: GameState) => {
    const id = s.activeText!.taskId;
    const tag = id === "playlist" ? "decline" : id === "report" || id === "poster" ? "honest" : "vague";
    return answer(s, "straight answer", reply(tag));
  },
};

const SEEDS = Array.from({ length: 100 }, (_, i) => 20261201 + i);

for (const [mode, seeds] of [["normal", [1]], ["daily", SEEDS]] as const) {
  test(`${mode}: a bot that works and always lies loses`, () => {
    for (const seed of seeds) assert.equal(play(mode, seed, liar).over, "lost", `seed ${seed}`);
  });

  test(`${mode}: an idle bot loses`, () => {
    for (const seed of seeds) assert.equal(play(mode, seed, idler).over, "lost", `seed ${seed}`);
  });

  test(`${mode}: the honest, decline and work bot wins`, () => {
    for (const seed of seeds) {
      const s = play(mode, seed, careful);
      assert.equal(s.over, "won", `seed ${seed}`);
      assert.equal(s.honestUsed, 2);
      assert.ok(s.tasks.filter((t) => !t.optional).every((t) => t.status === "done"), `seed ${seed}`);
      assert.ok(Object.values(s.trust).every((t) => t >= 40 && t <= 100), `seed ${seed}`);
    }
  });
}

test("nolies: the lying bot is out at its first reply, the careful bot wins", () => {
  const s = play("nolies", 1, liar);
  assert.equal(s.over, "lost");
  assert.equal(s.receipts.length, 1);
  assert.equal(play("nolies", 1, careful).over, "won");
});

function playWithTalk(talkToAll: boolean): { state: GameState; sparePct: number } {
  let s = newGame("normal", 1);
  let here: Where = "outside";
  let walking = 0;
  let target: Where = "outside";
  let focus: Task | undefined;
  let spareMinutes = 0;
  const talked = new Set<string>();

  for (let i = 0; !s.over; i++) {
    assert.ok(i < 100000, "run never ended");
    if (s.leakPending) { s = reckon(s).state; continue; }
    if (s.activeText) {
      const id = s.activeText.taskId;
      const tag = id === "playlist" ? "decline" : id === "report" || id === "poster" ? "honest" : "vague";
      s = answer(s, "straight answer", reply(tag));
      continue;
    }
    if (talkToAll) {
      if (here === "hostel" && !talked.has("rohan") && canNpcHelp(s, "rohan")) {
        talked.add("rohan");
        s = applyNpcHelp(s, "rohan");
      } else if (here === "classroom" && !talked.has("meera") && canNpcHelp(s, "meera")) {
        talked.add("meera");
        s = applyNpcHelp(s, "meera");
      } else if (here === "cafe" && !talked.has("chotu") && canNpcHelp(s, "chotu")) {
        talked.add("chotu");
        s = applyNpcHelp(s, "chotu");
      }
    }
    if (!s.tasks.some((t) => t.id === focus?.id && t.status === "open")) {
      focus = s.tasks
        .filter((t) => t.status === "open" && !t.optional)
        .sort((x, y) => x.deadline - y.deadline)[0];
    }
    if (focus && focus.place !== target) {
      target = focus.place;
      walking = WALK_SECONDS;
      here = "outside";
    }
    const working = walking <= 0 && here !== "outside" && focus !== undefined;
    if (!focus && walking <= 0) {
      spareMinutes += DT * 3;
    }
    s = tick(s, DT, { place: here, working });
    if (walking > 0) {
      walking -= DT;
      if (walking <= 0) here = target;
    }
  }
  return { state: s, sparePct: (spareMinutes / (1260 - 540)) * 100 };
}

test("bots: honest + decline + talks to all 3 wins with spare time, honest never talks wins", () => {
  const talkRun = playWithTalk(true);
  assert.equal(talkRun.state.over, "won");
  assert.ok(talkRun.state.tasks.filter((t) => !t.optional).every((t) => t.status === "done"));
  assert.ok(talkRun.sparePct >= 10, `expected >=10% spare, got ${talkRun.sparePct.toFixed(1)}%`);

  const quietRun = playWithTalk(false);
  assert.equal(quietRun.state.over, "won");
  assert.ok(quietRun.state.tasks.filter((t) => !t.optional).every((t) => t.status === "done"));
  assert.ok(talkRun.sparePct > quietRun.sparePct, "talking should leave more spare time");
});

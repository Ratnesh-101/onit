import { test } from "node:test";
import assert from "node:assert/strict";
import { answer, newGame, reckon, tick } from "../lib/rules.ts";
import { chaseOf, tutorialHint } from "../lib/campus/api.ts";
import type { Claim, GameState, ReplyResult, Task, TaskId, Where } from "../lib/types.ts";

function run(s: GameState, seconds: number, input: { place: Where; working: boolean; map?: "cafe" | "hostel"; tile?: { x: number; y: number } }): GameState {
  for (let i = 0; i < Math.round(seconds * 10); i++) {
    s = tick(s, 0.1, input);
  }
  return s;
}

function day(minute = 700, place: Where = "cafe"): GameState {
  const s = newGame("normal", 1);
  return {
    ...s,
    minute,
    place,
    nextText: s.script.length,
    leaksDone: [840, 1080].filter((m) => m < minute),
    tasks: s.tasks.map((t): Task => ({ ...t, deadline: 1250 })),
  };
}

function send(s: GameState, taskId: TaskId, r: ReplyResult, text = "I am almost done, at the hostel"): GameState {
  const personId = s.tasks.find((t) => t.id === taskId)!.owner;
  const activeText = {
    id: `t-${taskId}`,
    at: s.minute,
    personId,
    taskId,
    ask: "Well?",
    starters: ["a", "b", "c"] as [string, string, string],
  };
  return answer({ ...s, activeText, followupUsed: false }, text, r);
}

test("first text waits for desk work on a first run and still arrives if the player does nothing", () => {
  // Without working at the desk, 5s at hostel keeps the first text gated and shows a hint.
  let s = newGame("normal", 1, { firstRun: true });
  s = run(s, 5, { place: "hostel", working: false });
  assert.equal(s.activeText, null);
  assert.notEqual(tutorialHint(s), null);

  // Working at the hostel desk releases the first text.
  s = run(s, 6, { place: "hostel", working: true });
  assert.notEqual(s.activeText, null);

  // Doing nothing for long enough still releases the first text.
  let idle = newGame("normal", 1, { firstRun: true });
  idle = run(idle, 30, { place: "hostel", working: false });
  assert.notEqual(idle.activeText, null);
});

test("one lie is never charged twice (two-claim message caught in person)", () => {
  const claims: Claim[] = [
    { type: "place", value: "hostel", quote: "at the hostel" },
    { type: "progress", value: "almost", quote: "almost done" },
  ];
  const r: ReplyResult = {
    tag: "excuse",
    excuse_type: "wifi",
    claims,
    reply: "Noted.",
    followup: false,
    offline: true,
  };
  const sent = send(day(700, "cafe"), "report", r);
  const stayCafe = { place: "cafe" as const, working: false, map: "cafe" as const, tile: { x: 4, y: 4 } };

  let s = sent;
  for (let i = 0; i < 1000 && s.chase?.stage !== "arrived"; i++) {
    s = tick(s, 0.1, stayCafe);
  }
  assert.equal(s.chase?.stage, "arrived");
  assert.equal(s.trust.iyer, sent.trust.iyer - 30);

  // Leak must not charge trust again, but the other false claim gets a 0-trust receipt.
  const leaked = reckon(s);
  assert.equal(leaked.state.trust.iyer, sent.trust.iyer - 30);
  assert.equal(leaked.receipts.length, 1);
  assert.equal(leaked.receipts[0].verdict, "BUSTED");
  assert.equal(leaked.receipts[0].trustChange, 0);
  assert.equal(leaked.receipts[0].quote, "almost done");

  // Re-running reckon yields no further receipts.
  assert.equal(reckon(leaked.state).receipts.length, 0);
});

test("the walk does not advance when no time passes (paused)", () => {
  const claims: Claim[] = [{ type: "place", value: "hostel", quote: "at the hostel" }];
  const r: ReplyResult = {
    tag: "excuse",
    excuse_type: "wifi",
    claims,
    reply: "Noted.",
    followup: false,
    offline: true,
  };
  let s = send(day(700, "cafe"), "report", r, "at the hostel");
  const stayCafe = { place: "cafe" as const, working: false, map: "cafe" as const, tile: { x: 4, y: 4 } };

  for (let i = 0; i < 500 && chaseOf(s)?.phase !== "walking"; i++) {
    s = tick(s, 0.1, stayCafe);
  }
  const before = chaseOf(s);
  assert.equal(before?.phase, "walking");

  for (let i = 0; i < 10; i++) {
    s = tick(s, 0, stayCafe);
  }
  const after = chaseOf(s);
  assert.equal(after?.phase, "walking");
  assert.equal(after?.map, before?.map);
  assert.deepEqual(after?.at, before?.at);
});

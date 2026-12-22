import { test } from "node:test";
import assert from "node:assert/strict";
import { dateFromSeed, istDateLabel, seedFor } from "../lib/daily.ts";
import { makeScript, makeTasks, START_MINUTE } from "../lib/content.ts";
import { answer, newGame, reckon, tick } from "../lib/rules.ts";
import type { GameState, Mode, ReplyResult, Task, Where } from "../lib/types.ts";

// 30 dates, each taken at noon IST so the date is unambiguous.
const DATES = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i, 6, 30)));

const reply = (tag: ReplyResult["tag"]): ReplyResult => ({
  tag, excuse_type: null, claims: [], reply: "Noted.", followup: false, offline: true,
});

// The honest bot from test/bots.test.ts: honest on report and poster, declines the playlist,
// vague on the rest, works the earliest open task.
function playHonest(mode: Mode, seed: number): GameState {
  let s = newGame(mode, seed);
  let here: Where = "outside";
  let walking = 0;
  let target: Where = "outside";
  let focus: Task | undefined;
  for (let i = 0; !s.over; i++) {
    assert.ok(i < 100000, "run never ended");
    if (s.leakPending) { s = reckon(s).state; continue; }
    if (s.activeText) {
      const id = s.activeText.taskId;
      const tag = id === "playlist" ? "decline" : id === "report" || id === "poster" ? "honest" : "vague";
      s = answer(s, "straight answer", reply(tag));
      continue;
    }
    if (!s.tasks.some((t) => t.id === focus?.id && t.status === "open")) {
      focus = s.tasks.filter((t) => t.status === "open" && !t.optional).sort((x, y) => x.deadline - y.deadline)[0];
    }
    if (focus && focus.place !== target) {
      target = focus.place;
      walking = 3;
      here = "outside";
    }
    const working = walking <= 0 && here !== "outside" && focus !== undefined;
    s = tick(s, 0.25, { place: here, working });
    if (walking > 0) {
      walking -= 0.25;
      if (walking <= 0) here = target;
    }
  }
  return s;
}

test("seedFor: Daily is the IST date as yyyymmdd, whatever the device timezone", () => {
  // 2026-12-21 19:00 UTC is 2026-12-22 00:30 in Kolkata.
  assert.equal(seedFor("daily", new Date("2026-12-21T19:00:00Z")), 20261222);
  // 2026-12-21 18:00 UTC is 2026-12-21 23:30 in Kolkata.
  assert.equal(seedFor("daily", new Date("2026-12-21T18:00:00Z")), 20261221);
  assert.equal(istDateLabel(new Date("2026-12-21T19:00:00Z")), "2026-12-22");
  assert.equal(dateFromSeed(20261222), "2026-12-22");
});

test("seedFor: Normal is random per call", () => {
  const seeds = new Set(Array.from({ length: 20 }, () => seedFor("normal")));
  assert.ok(seeds.size > 1);
});

test("30 dates: the same date gives identical tasks and script", () => {
  for (const d of DATES) {
    const a = seedFor("daily", d);
    const b = seedFor("daily", new Date(d.getTime() + 3600_000 * 5));
    assert.equal(a, b);
    assert.deepEqual(makeTasks(a, "daily"), makeTasks(b, "daily"));
    assert.deepEqual(makeScript(a, "daily"), makeScript(b, "daily"));
  }
});

test("30 dates: different dates give different tasks and script", () => {
  const keys = DATES.map((d) => {
    const seed = seedFor("daily", d);
    return JSON.stringify([makeTasks(seed, "daily"), makeScript(seed, "daily")]);
  });
  assert.equal(new Set(keys).size, 30);
});

test("30 dates: deadlines start at 12:00 or later and are 75+ minutes apart", () => {
  for (const d of DATES) {
    const deadlines = makeTasks(seedFor("daily", d), "daily").map((t) => t.deadline).sort((a, b) => a - b);
    assert.ok(deadlines[0] >= 720, `${d.toISOString()} first deadline ${deadlines[0]}`);
    for (let i = 1; i < deadlines.length; i++) {
      assert.ok(deadlines[i] - deadlines[i - 1] >= 75, `${d.toISOString()} gap ${deadlines[i] - deadlines[i - 1]}`);
    }
  }
});

test("script: the first text is at second 6 and asks Started the report?, in every mode", () => {
  for (const mode of ["normal", "daily"] as const) {
    for (let seed = 0; seed < 200; seed++) {
      const script = makeScript(seed, mode);
      assert.equal(script[0].at, START_MINUTE + 6 * 3);
      assert.equal(script[0].ask, "Started the report?");
    }
  }
});

test("30 dates: the honest bot wins every one", () => {
  for (const d of DATES) {
    const seed = seedFor("daily", d);
    const s = playHonest("daily", seed);
    assert.equal(s.over, "won", `${d.toISOString()} seed ${seed}`);
    assert.equal(s.honestUsed, 2, `${d.toISOString()} seed ${seed}`);
  }
});

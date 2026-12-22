import { describe, it } from "node:test";
import assert from "node:assert/strict";

const RESTART_WINDOW_MS = 2000;
const TIMEOUT_GRACE_MS = 2000;
const LEAK_GUARD_MS = 300;

type RestartGate = {
  endCard: boolean;
  dayOver: boolean;
  banner: boolean;
  phoneOpen: boolean;
  msSinceReplyTimeout: number | null;
  msSinceArm: number | null;
};

function decideRestart(g: RestartGate): "restart" | "arm" | "ignore" {
  if (g.endCard) return "restart";
  if (g.dayOver || g.phoneOpen || g.banner) return "ignore";
  if (g.msSinceReplyTimeout !== null && g.msSinceReplyTimeout < TIMEOUT_GRACE_MS) return "ignore";
  if (g.msSinceArm !== null && g.msSinceArm <= RESTART_WINDOW_MS) return "restart";
  return "arm";
}

function canFinishLeak(readyAt: number, now: number, finished: boolean): boolean {
  return !finished && readyAt !== 0 && now - readyAt >= LEAK_GUARD_MS;
}

function stepTruthTimer(remainingMs: number, verdictSet: boolean, stepMs: number): number {
  if (verdictSet) return remainingMs;
  return Math.max(0, remainingMs - stepMs);
}

describe("r1-fixes", () => {
  const base: RestartGate = {
    endCard: false,
    dayOver: false,
    banner: false,
    phoneOpen: false,
    msSinceReplyTimeout: null,
    msSinceArm: null,
  };

  it("requires double R within 2s during active day and blocks banner/phone/timeout", () => {
    assert.equal(decideRestart(base), "arm");
    assert.equal(decideRestart({ ...base, msSinceArm: 1999 }), "restart");
    assert.equal(decideRestart({ ...base, msSinceArm: 2001 }), "arm");
    assert.equal(decideRestart({ ...base, banner: true, msSinceArm: 500 }), "ignore");
    assert.equal(decideRestart({ ...base, phoneOpen: true, msSinceArm: 500 }), "ignore");
    assert.equal(decideRestart({ ...base, msSinceReplyTimeout: 1500, msSinceArm: 500 }), "ignore");
    assert.equal(decideRestart({ ...base, msSinceReplyTimeout: 2000 }), "arm");
    assert.equal(decideRestart({ ...base, endCard: true }), "restart");
  });

  it("blocks leak dismissal before CONTINUE or within 300ms", () => {
    assert.equal(canFinishLeak(0, 5000, false), false);
    assert.equal(canFinishLeak(1000, 1299, false), false);
    assert.equal(canFinishLeak(1000, 1300, false), true);
    assert.equal(canFinishLeak(1000, 2000, true), false);
  });

  it("stops truth break timer once verdict is set", () => {
    assert.equal(stepTruthTimer(10000, false, 16), 9984);
    assert.equal(stepTruthTimer(10000, true, 16), 10000);
  });
});

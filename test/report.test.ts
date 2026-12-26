import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type ReportState,
  done,
  lowestActiveId,
  markReplied,
  newReport,
  result,
  shouldPromptReply,
  slash,
  step,
} from "../lib/report.ts";

const DT = 0.25;
const MAX_STEPS = 400;
const SEED = 42;

type PlayStyle = "perfect" | "bad" | "none";

function snap(s: ReportState): ReportState {
  return JSON.parse(JSON.stringify(s)) as ReportState;
}

function applyPlay(s: ReportState, style: PlayStyle): ReportState {
  if (style === "none") return s;
  const targetKind = style === "perfect" ? "filler" : "fact";
  let cur = s;
  for (const sn of cur.sentences) {
    if (sn.status === "falling" && sn.kind === targetKind) {
      cur = slash(cur, sn.id);
    }
  }
  return cur;
}

function runToDone(
  initial: ReportState,
  style: PlayStyle,
  onStep?: (s: ReportState, t: number) => ReportState,
): { state: ReportState; elapsed: number } {
  let s = applyPlay(initial, style);
  let steps = 0;
  while (!done(s)) {
    s = step(s, DT);
    s = applyPlay(s, style);
    steps += 1;
    if (onStep) s = onStep(s, steps * DT);
    if (done(s)) break;
    assert.ok(steps <= MAX_STEPS, `run did not finish within ${MAX_STEPS * DT}s`);
  }
  return { state: s, elapsed: steps * DT };
}

test("newReport: deterministic per seed/play/rushed, plays 0..4, plain-JSON mid-play restore", () => {
  for (const play of [0, 1, 2, 3, 4]) {
    for (const rushed of [false, true]) {
      const init = newReport(SEED, play, rushed);
      assert.deepStrictEqual(newReport(SEED, play, rushed), init);

      let a = init;
      let b = snap(init);
      assert.deepStrictEqual(b, a);

      a = applyPlay(a, "perfect");
      b = applyPlay(b, "perfect");
      let steps = 0;
      while (!done(a)) {
        a = step(a, DT);
        b = step(b, DT);
        a = applyPlay(a, "perfect");
        b = applyPlay(b, "perfect");
        steps += 1;
        if (steps % 8 === 0) {
          b = snap(b);
          assert.deepStrictEqual(b, a);
        }
        assert.ok(steps <= MAX_STEPS);
      }
      assert.equal(done(b), true);
      assert.deepStrictEqual(b, a);
      assert.deepStrictEqual(result(b), result(a));
      assert.deepStrictEqual(snap(a), a);

      const r = result(a);
      assert.ok(r.stars >= 0 && r.stars <= 3);
    }
  }
});

test("normal run (rushed=false) finishes in 20..45s at dt=0.25", () => {
  const { state, elapsed } = runToDone(newReport(SEED, 2, false), "perfect");
  assert.equal(done(state), true);
  assert.ok(elapsed >= 20 && elapsed <= 45, `elapsed=${elapsed}`);
});

test("rushed run halves duration and caps perfect play at 1 star", () => {
  const normal = runToDone(newReport(SEED, 2, false), "perfect");
  const rushed = runToDone(newReport(SEED, 2, true), "perfect");

  assert.ok(rushed.elapsed < normal.elapsed);
  const ratio = rushed.elapsed / normal.elapsed;
  assert.ok(ratio >= 0.4 && ratio <= 0.6, `ratio=${ratio.toFixed(3)}`);
  assert.ok(result(rushed.state).stars <= 1);
});

test("perfect play scores 3 stars and progress in (0, 1]", () => {
  const { state } = runToDone(newReport(SEED, 2, false), "perfect");
  const r = result(state);
  assert.equal(r.stars, 3);
  assert.ok(r.progress > 0 && r.progress <= 1);
});

test("bad play scores 0 stars and lower progress than perfect play", () => {
  const good = runToDone(newReport(SEED, 2, false), "perfect");
  const bad = runToDone(newReport(SEED, 2, false), "bad");

  assert.equal(result(bad.state).stars, 0);
  assert.ok(result(bad.state).progress < result(good.state).progress);
});

test("edge cases: invalid dt, unknown/repeat/landed slash, big dt, idempotence after done", () => {
  const s = newReport(7, 1, false);
  for (const dt of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(step(s, dt), s);
    assert.equal(done(step(s, dt)), false);
  }

  assert.equal(slash(s, "nonexistent"), s);

  const first = s.sentences.find((sn) => sn.status === "falling");
  assert.ok(first !== undefined);
  const slashed = slash(s, first.id);
  assert.notEqual(slashed, s);
  assert.equal(slash(slashed, first.id), slashed);

  const big = step(s, 60);
  assert.equal(done(big), true);
  assert.ok(result(big).seconds >= 20 && result(big).seconds <= 45);
  assert.equal(step(big, DT), big);
  assert.equal(slash(big, first.id), big);
});

test("shouldPromptReply triggers mid-run and markReplied clears it; lowestActiveId picks lowest falling", () => {
  let fired = false;
  let cleared = false;
  let sawLowest = false;

  const { state, elapsed } = runToDone(newReport(SEED, 2, false), "perfect", (st) => {
    const low = lowestActiveId(st);
    if (low !== null) {
      const target = st.sentences.find((sn) => sn.id === low);
      assert.equal(target?.status, "falling");
      sawLowest = true;
    }
    if (!shouldPromptReply(st)) return st;
    assert.equal(cleared, false);
    fired = true;
    assert.equal(done(st), false);
    const next = markReplied(st);
    assert.equal(shouldPromptReply(next), false);
    cleared = true;
    return next;
  });

  assert.equal(fired, true);
  assert.equal(sawLowest, true);
  assert.equal(shouldPromptReply(state), false);
  assert.ok(elapsed >= 20);
});

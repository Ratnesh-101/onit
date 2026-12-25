import assert from "node:assert/strict";
import { test } from "node:test";

import { detectClaims, mergeClaims } from "../lib/detect.ts";
import { buildLeak } from "../lib/leak.ts";
import { offlineReply } from "../lib/offline.ts";
import { answer, newGame, reckon, tick } from "../lib/rules.ts";
import type { GameState, Receipt } from "../lib/types.ts";

const STEP = 0.5;
const CAFE_CLAIM = "Said they were at the cafe";
const REPORT_CLAIM = "Said the project report was done";

interface Ctx {
  s: GameState;
  receiptsFromReckon: Receipt[];
  sawLeakPending: boolean;
  leakBeforeCaught: boolean;
  reckonMinute: number;
}

function freshStatePastChaseMinute(): GameState {
  const base = newGame("normal", 1);
  let s: GameState = {
    ...base,
    tutorial: null,
    nextText: base.script.length,
    trust: { ...base.trust, iyer: 80 },
    tasks: base.tasks.map((t) =>
      t.id === "report"
        ? { ...t, deadline: 1320 }
        : { ...t, status: "done", progress: t.workMinutes }
    ),
  };
  for (let i = 0; i < 200 && s.minute < 660; i++) {
    if (s.activeText != null) s = { ...s, activeText: null };
    s = tick(s, STEP, { place: "classroom", working: false });
  }
  assert.ok(s.minute >= 660, `expected minute >= 660 (11:00), got ${s.minute}`);
  return s;
}

function freshCtx(): Ctx {
  return {
    s: freshStatePastChaseMinute(),
    receiptsFromReckon: [],
    sawLeakPending: false,
    leakBeforeCaught: false,
    reckonMinute: -1,
  };
}

function sendLie(s: GameState, text: string): GameState {
  const withText: GameState = {
    ...s,
    activeText: {
      id: "x",
      at: s.minute,
      personId: "iyer",
      taskId: "report",
      ask: "Where are you?",
      starters: ["a", "b", "c"],
    },
    followupUsed: false,
  };
  const o = offlineReply({ personId: "iyer", taskId: "report", text, ask: "Where are you?" });
  return answer(withText, text, {
    ...o,
    claims: mergeClaims(o.claims, detectClaims(text, "report"), text),
  });
}

function drive(ctx: Ctx, until: (s: GameState) => boolean, maxSeconds: number): void {
  for (let elapsed = 0; elapsed < maxSeconds && !until(ctx.s); elapsed += STEP) {
    if (ctx.s.leakPending) {
      ctx.sawLeakPending = true;
      if (ctx.s.receipts.length === 0) ctx.leakBeforeCaught = true;
      const out = reckon(ctx.s);
      ctx.receiptsFromReckon.push(...out.receipts);
      ctx.s = out.state;
      ctx.reckonMinute = ctx.s.minute;
    }
    if (ctx.s.activeText != null) ctx.s = { ...ctx.s, activeText: null };
    ctx.s = tick(ctx.s, STEP, { place: "classroom", working: false });
  }
}

test("two false claims: caught in person, remaining claim leaks once via reckon, no duplicates to day end", () => {
  const ctx = freshCtx();
  const initialIyerTrust = ctx.s.trust.iyer;

  ctx.s = sendLie(ctx.s, "The report is done, sir. I am at the cafe.");
  assert.equal(ctx.s.receipts.length, 0, "nothing should be receipted before the chase arrives");

  // Stay at the classroom and let the chase run until caught in person.
  drive(ctx, (st) => st.receipts.length > 0, 60);
  assert.ok(ctx.s.receipts.length > 0, "player must be caught in person");
  assert.equal(ctx.s.lies.length, 1, "the lie must be recorded");
  assert.equal(ctx.s.lies[0]!.punished, true, "the catch must punish the lie");
  assert.equal(ctx.leakBeforeCaught, false, "the 15s leak must not fire before the catch");

  const caught = ctx.s.receipts.find((r) => r.claim === CAFE_CLAIM);
  assert.ok(caught, "the catch receipt must cite the cafe claim");
  assert.equal(caught!.trustChange, -30);
  assert.equal(ctx.s.trust.iyer, initialIyerTrust - 30);

  // The next scheduled leak (or 15s leak) must raise leakPending so reckon() emits the remaining false claim.
  drive(ctx, () => ctx.receiptsFromReckon.length > 0, 200);
  assert.equal(ctx.sawLeakPending, true, "tick() must raise leakPending for reckon()");
  assert.ok(ctx.reckonMinute > 0 && ctx.reckonMinute <= 840, "leak should happen by 14:00");

  const leakReceipt = ctx.receiptsFromReckon.find((r) => r.claim === REPORT_CLAIM);
  assert.ok(leakReceipt, "reckon() must emit the remaining false claim");
  assert.equal(leakReceipt!.verdict, "BUSTED");
  assert.equal(leakReceipt!.trustChange, 0, "trust was already charged by the in-person catch");
  assert.equal(ctx.s.trust.iyer, initialIyerTrust - 30, "trust must not be charged twice");

  // Run through 14:00 (840), 18:00 (1080), and to day end (1260).
  drive(ctx, (st) => st.minute >= 840 || Boolean(st.over), 600);
  assert.equal(ctx.s.receipts.length, 2, "no duplicate receipts at 14:00");

  drive(ctx, (st) => st.minute >= 1080 || Boolean(st.over), 600);
  assert.equal(ctx.s.receipts.length, 2, "no duplicate receipts at 18:00");

  drive(ctx, (st) => Boolean(st.over), 600);
  assert.equal(ctx.s.over, "won");
  assert.equal(ctx.s.receipts.length, 2, "no duplicate receipts at day end");

  assert.equal(ctx.s.receipts.filter((r) => r.claim === CAFE_CLAIM).length, 1);
  assert.equal(ctx.s.receipts.filter((r) => r.claim === REPORT_CLAIM).length, 1);
  assert.equal(
    ctx.s.receipts.reduce((sum, r) => sum + r.trustChange, 0),
    -30,
    "total trust change must be -30, not -60",
  );

  // Group chat leak covers both claims.
  const chat = buildLeak(ctx.s.receipts, ctx.s.lies);
  const allText = chat.map((l) => l.text).join("\n");
  assert.match(allText, /classroom/i);
  assert.match(allText, /report/i);
});

test("place-only lie: caught in person, leakPending never fires, single receipt, day ends won", () => {
  const ctx = freshCtx();
  const initialIyerTrust = ctx.s.trust.iyer;

  ctx.s = sendLie(ctx.s, "I am at the cafe.");
  assert.equal(ctx.s.receipts.length, 0);

  drive(ctx, (st) => st.receipts.length > 0, 60);
  assert.equal(ctx.s.receipts.length, 1);
  assert.equal(ctx.s.lies[0]!.punished, true);
  assert.equal(ctx.s.receipts[0]!.claim, CAFE_CLAIM);
  assert.equal(ctx.s.receipts[0]!.trustChange, -30);
  assert.equal(ctx.s.trust.iyer, initialIyerTrust - 30);

  // Run past 14:00, 18:00, and to day end.
  drive(ctx, (st) => st.minute >= 840 || Boolean(st.over), 600);
  assert.equal(ctx.s.receipts.length, 1);
  assert.equal(ctx.sawLeakPending, false, "leakPending must not fire at 14:00");

  drive(ctx, (st) => st.minute >= 1080 || Boolean(st.over), 600);
  assert.equal(ctx.s.receipts.length, 1);
  assert.equal(ctx.sawLeakPending, false, "leakPending must not fire at 18:00");

  drive(ctx, (st) => Boolean(st.over), 600);
  assert.equal(ctx.s.over, "won");
  assert.equal(ctx.s.receipts.length, 1);
  assert.equal(ctx.sawLeakPending, false, "leakPending must never become true");
  assert.equal(ctx.receiptsFromReckon.length, 0);
});

test("many ticks with only punished lies give the same leaks as before", () => {
  const ctx = freshCtx();
  const initialIyerTrust = ctx.s.trust.iyer;

  ctx.s = sendLie(ctx.s, "I am at the cafe.");
  drive(ctx, (st) => st.receipts.length > 0, 60);
  assert.equal(ctx.s.receipts.length, 1);
  assert.equal(ctx.s.lies[0]!.punished, true);
  assert.equal(ctx.s.trust.iyer, initialIyerTrust - 30);

  // Many 0.5s ticks through 14:00, 18:00, and day end (21:00).
  drive(ctx, (st) => st.minute >= 840 || Boolean(st.over), 600);
  drive(ctx, (st) => st.minute >= 1080 || Boolean(st.over), 600);
  assert.equal(ctx.s.trust.iyer, initialIyerTrust - 30);

  drive(ctx, (st) => Boolean(st.over), 600);

  assert.equal(ctx.sawLeakPending, false);
  assert.equal(ctx.receiptsFromReckon.length, 0);
  assert.equal(ctx.s.receipts.length, 1);
  assert.equal(ctx.s.over, "won");
});

test("a caught lie with other false claims leaks exactly once", () => {
  const ctx = freshCtx();
  const initialIyerTrust = ctx.s.trust.iyer;

  ctx.s = sendLie(ctx.s, "The report is done, sir. I am at the cafe.");
  drive(ctx, (st) => st.receipts.length > 0, 60);
  assert.equal(ctx.leakBeforeCaught, false);
  assert.equal(ctx.s.lies[0]!.punished, true);
  assert.equal(ctx.s.trust.iyer, initialIyerTrust - 30);

  drive(ctx, (st) => st.minute >= 840 || Boolean(st.over), 600);
  drive(ctx, (st) => st.minute >= 1080 || Boolean(st.over), 600);
  assert.equal(ctx.s.trust.iyer, initialIyerTrust - 30);

  drive(ctx, (st) => Boolean(st.over), 600);

  assert.equal(ctx.sawLeakPending, true);
  assert.equal(ctx.receiptsFromReckon.length, 1);
  assert.equal(ctx.receiptsFromReckon[0]!.claim, REPORT_CLAIM);
  assert.equal(ctx.receiptsFromReckon[0]!.trustChange, 0);
  assert.equal(ctx.s.receipts.length, 2);
  assert.equal(ctx.s.over, "won");
});

// Tests for Finals Week (W2) logic: lib/week.ts, lib/rules.ts week-path,
// scripts/week-bot.ts, and 200-seed single-day parity.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { PEOPLE, START_TRUST } from "../lib/content.ts";
import { answer, newGame, reckon, tick } from "../lib/rules.ts";
import type { GameState, PersonId, ReplyResult } from "../lib/types.ts";
import { checks, endDay, finishDuel, finishLeak, newWeek, own, repair, repairDue, sleep, sourceKey, startDay } from "../lib/week.ts";
import type { Week } from "../lib/week.ts";
import { parse, serialize } from "../lib/week-save.ts";
import { newReport } from "../lib/report.ts";
import { createSession, frame } from "../lib/over/session.ts";
import { MAPS } from "../lib/over/maps.ts";
import { runWeek } from "../scripts/week-bot.ts";

const PEOPLE_IDS = Object.keys(PEOPLE) as PersonId[];

const mkReply = (over: Partial<ReplyResult> = {}): ReplyResult => ({
  tag: "vague",
  excuse_type: null,
  claims: [],
  reply: "Noted.",
  followup: false,
  offline: true,
  ...over,
});

describe("lib/week.ts — core transitions", () => {
  test("newWeek initializes day 1 morning with START_TRUST and empty ledger", () => {
    const w = newWeek(42);
    assert.equal(w.v, 1);
    assert.equal(w.seed, 42);
    assert.equal(w.day, 1);
    assert.equal(w.step, "morning");
    assert.equal(w.cards.length, 0);
    assert.equal(w.current, null);
    for (const p of PEOPLE_IDS) {
      assert.equal(w.trust[p], START_TRUST);
      assert.equal(w.morning.trust[p], START_TRUST);
    }
  });

  test("startDay sets game.week=true, carries trust, and drops ghosted tasks", () => {
    let w = newWeek(7);
    w = { ...w, trust: { ...w.trust, kavya: 0 } };
    const { week, game } = startDay(w);
    assert.equal(week.step, "day");
    assert.equal(game.week, true);
    assert.equal(game.trust.kavya, 0);
    assert.equal(game.trust.iyer, START_TRUST);
    for (const t of game.tasks) {
      if (t.owner === "kavya") assert.equal(t.status, "dropped");
      else assert.equal(t.status, "open");
    }
    // Idempotent when already in day step
    const again = startDay(week);
    assert.equal(again.week, week);
  });

  test("checks(): place never becomes TRUE_NOW later; done can become TRUE_NOW; wasTrue passes quietly", () => {
    let w = newWeek(11);
    w = {
      ...w,
      day: 2,
      step: "morning",
      cards: [
        {
          id: "d1-lie-1",
          day: 1,
          quote: "at the cafe",
          heardBy: "iyer",
          kind: "place",
          truth: "Was outside",
          checkBy: "kavya",
          checkDay: 2,
          state: "OPEN",
          knownBy: [],
          wasTrue: false,
        },
        {
          id: "d1-lie-2",
          day: 1,
          quote: "report is done",
          heardBy: "iyer",
          kind: "done",
          truth: "Project report was at 0%",
          checkBy: "arjun",
          checkDay: 2,
          state: "OPEN",
          knownBy: [],
          wasTrue: false,
          becameTrue: true,
        },
        {
          id: "d1-lie-3",
          day: 1,
          quote: "at the hostel",
          heardBy: "arjun",
          kind: "place",
          truth: "Was at the hostel desk",
          checkBy: "iyer",
          checkDay: 2,
          state: "OPEN",
          knownBy: [],
          wasTrue: true,
        },
      ],
    };

    const { week, results } = checks(w);
    assert.equal(results.length, 3);
    assert.equal(week.cards[0].state, "BUSTED");
    assert.equal(results[0].trustChange, -30);
    assert.equal(week.trust.kavya, START_TRUST - 30);

    assert.equal(week.cards[1].state, "TRUE_NOW");
    assert.equal(results[1].trustChange, 0);

    assert.equal(week.cards[2].state, "TRUE_NOW");
    assert.equal(results[2].trustChange, 0);
    assert.equal(results[2].text, "It was true. Nothing to carry.");

    // Non-OPEN cards are never charged again
    const { results: second } = checks(week);
    assert.equal(second.length, 0);
  });

  test("own(): costs 5/10/20 by age, requires honest admission, OPEN only", () => {
    let w = newWeek(5);
    w = {
      ...w,
      day: 3,
      step: "night",
      cards: [
        {
          id: "d3-lie-1",
          day: 3,
          quote: "at cafe",
          heardBy: "iyer",
          kind: "place",
          truth: "Was outside",
          checkBy: "kavya",
          checkDay: 4,
          state: "OPEN",
          knownBy: [],
          wasTrue: false,
        },
        {
          id: "d2-lie-1",
          day: 2,
          quote: "poster done",
          heardBy: "kavya",
          kind: "done",
          truth: "Not done",
          checkBy: "arjun",
          checkDay: 4,
          state: "OPEN",
          knownBy: [],
          wasTrue: false,
        },
        {
          id: "d1-lie-1",
          day: 1,
          quote: "deck done",
          heardBy: "arjun",
          kind: "done",
          truth: "Not done",
          checkBy: "iyer",
          checkDay: 4,
          state: "OPEN",
          knownBy: [],
          wasTrue: false,
        },
      ],
    };

    const bad = own(w, "d3-lie-1", "maybe later");
    assert.equal(bad.ok, false);
    assert.equal(bad.cost, 0);

    const r0 = own(w, "d3-lie-1", "Honestly, my bad.");
    assert.equal(r0.ok, true);
    assert.equal(r0.cost, 5);
    assert.equal(r0.week.trust.iyer, START_TRUST - 5);

    const r1 = own(r0.week, "d2-lie-1", "Honestly I didn't finish it.");
    assert.equal(r1.ok, true);
    assert.equal(r1.cost, 10);
    assert.equal(r1.week.trust.kavya, START_TRUST - 10);

    const r2 = own(r1.week, "d1-lie-1", "Truth is I messed up.");
    assert.equal(r2.ok, true);
    assert.equal(r2.cost, 20);
    assert.equal(r2.week.trust.arjun, START_TRUST - 20);

    const dup = own(r2.week, "d3-lie-1", "Honestly, my bad.");
    assert.equal(dup.ok, false);
    assert.equal(dup.cost, 0);
  });

  test("endDay() is idempotent, marks caught-in-person BUSTED, and 6th OPEN card breaks oldest", () => {
    const start = startDay({ ...newWeek(9), day: 2 });
    let w = start.week;
    let g = start.game;

    // Add 6 distinct place lies on day 1 (one caught in person)
    const claims: GameState["lies"] = Array.from({ length: 6 }, (_, i) => ({
      id: `lie-${i + 1}`,
      at: 600 + i * 10,
      personId: PEOPLE_IDS[i % 3],
      taskId: "report",
      text: `I am at the cafe #${i + 1}`,
      excuseType: "wifi",
      claims: [{ type: "place", value: "cafe", quote: `at the cafe #${i + 1}` }],
      actualPlace: "outside",
      doneTaskIds: [],
      punished: i === 5,
    }));
    g = { ...g, lies: claims };

    // Add 1 more OPEN card beforehand so total unpunished = 6
    w = {
      ...w,
      cards: [
        {
          id: "d1-lie-1",
          day: 1,
          quote: "preexisting",
          heardBy: "iyer",
          kind: "place",
          truth: "Was outside",
          checkBy: "kavya",
          checkDay: 2,
          state: "OPEN",
          knownBy: [],
          wasTrue: false,
        },
      ],
    };

    const night1 = endDay(w, g);
    assert.equal(night1.step, "night");
    const open = night1.cards.filter((c) => c.state === "OPEN");
    assert.equal(open.length, 5);
    assert.equal(night1.cards[0].state, "BUSTED"); // oldest OPEN broke
    assert.equal(night1.cards[night1.cards.length - 1].state, "BUSTED"); // punished lie

    // Idempotent re-entry
    const night2 = endDay(night1, g);
    assert.deepEqual(night2, night1);
  });

  test("sleep(): spreads 1 knownBy, +5 recovery capped at 60, all-three-zero restores morning, day 7 -> done", () => {
    const base = newWeek(3);
    const night = {
      ...base,
      day: 1,
      step: "night" as const,
      trust: { iyer: 0, kavya: 58, arjun: 40 },
      cards: [
        {
          id: "d1-lie-1",
          day: 1,
          quote: "at cafe",
          heardBy: "iyer" as const,
          kind: "place" as const,
          truth: "Was outside",
          checkBy: "kavya" as const,
          checkDay: 2,
          state: "OPEN" as const,
          knownBy: [],
          wasTrue: false,
        },
      ],
    };
    const day2 = sleep(night);
    assert.equal(day2.day, 2);
    assert.equal(day2.step, "morning");
    assert.equal(day2.trust.iyer, 0); // 0 stays 0
    assert.equal(day2.trust.kavya, 60); // capped at 60
    assert.equal(day2.trust.arjun, 45); // +5
    assert.equal(day2.cards[0].knownBy.length, 1);

    // All-three-zero restores morning snapshot
    const wiped = {
      ...day2,
      step: "night" as const,
      trust: { iyer: 0, kavya: 0, arjun: 0 },
    };
    const restored = sleep(wiped);
    assert.equal(restored.day, 2);
    assert.equal(restored.step, "morning");
    assert.deepEqual(restored.trust, day2.morning.trust);

    // Day 7 -> done
    const d7 = sleep({ ...day2, day: 7, step: "night" });
    assert.equal(d7.day, 7);
    assert.equal(d7.step, "done");
  });
});

describe("scripts/week-bot.ts — 7-day gate tests across 5 strategies", () => {
  test("all 5 strategies complete 7 days deterministically and pass every invariant", () => {
    for (const strat of ["LIE", "HONEST", "MUTE", "MIXED", "LIEWORK", "HONESTWORK"] as const) {
      const a = runWeek(2026, strat);
      const b = runWeek(2026, strat);
      assert.deepEqual(a, b, `${strat} must be deterministic`);
    }
    const mute = runWeek(77, "MUTE");
    assert.ok(mute.unansweredChats > 0);
    assert.equal(mute.ownCalls, 0);
  });
});

describe("single-day parity (200 seeds unchanged)", () => {
  test("game.week absent/false keeps single-day engine deterministic and triggers reckoning", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const g0 = newGame("normal", seed);
      assert.equal(g0.week, undefined);
      const g1 = tick(g0, 10, { place: "outside", working: false });
      assert.ok(g1.activeText !== null || g1.minute > g0.minute);
    }
    // Single-day loses on any single trust hitting 0; week mode does not
    const single = newGame("normal", 1);
    const singleLost = tick({ ...single, trust: { ...single.trust, iyer: 0 } }, 1, { place: "outside", working: false });
    assert.equal(singleLost.over, "lost");

    const weekDay = { ...newGame("normal", 1), week: true };
    const weekAlive = tick({ ...weekDay, trust: { ...weekDay.trust, iyer: 0 } }, 1, { place: "outside", working: false });
    assert.equal(weekAlive.over, null);

    // Single-day reckon still works
    const withLie = answer(
      { ...single, activeText: single.script[0] },
      "at cafe",
      mkReply({ tag: "excuse", excuse_type: "wifi", claims: [{ type: "place", value: "cafe", quote: "at cafe" }] }),
    );
    assert.ok(reckon(withLie).receipts.length > 0);
  });
});

test("overnight recovery lifts low trust and never lowers high trust", () => {
  const w = newWeek(5);
  const night = { ...w, step: "night" as const, trust: { iyer: 66, kavya: 1, arjun: 58 } };
  assert.deepEqual(sleep(night).trust, { iyer: 66, kavya: 6, arjun: 60 });
});

test("a week can always be finished: a lost day replays twice, then passes", () => {
  let w: Week = { ...newWeek(1), trust: { iyer: 5, kavya: 5, arjun: 0 } };
  w.morning = { trust: { ...w.trust }, cards: [] };
  const lose = (x: Week) => sleep({ ...endDay(startDay(x).week, startDay(x).game), trust: { iyer: 0, kavya: 0, arjun: 0 } });
  for (const n of [1, 2]) {
    w = lose(w);
    assert.deepEqual([w.day, w.step, w.retries], [1, "morning", n]);
    assert.deepEqual(w.trust, { iyer: 40, kavya: 40, arjun: 0 });
    assert.equal(parse(serialize(w)).ok, true);
  }
  w = lose(w);
  assert.deepEqual([w.day, w.step, w.retries], [2, "morning", undefined]);
  assert.ok(w.trust.iyer > 0 && w.trust.kavya > 0);
  for (let seed = 1; seed <= 60; seed++) assert.equal(runWeek(seed * 37, "LIE").week.step, "done");
});

test("a player who only tells the truth is never busted, charged or told they lied", () => {
  const start = startDay(newWeek(1));
  const trueClaims = Array.from({ length: 7 }, (_, i) => ({
    id: `true-${i + 1}`, at: 600 + i, personId: "iyer" as const, taskId: "report" as const, text: `I am at the hostel ${i}`, excuseType: null,
    claims: [{ type: "place" as const, value: "hostel" as const, quote: `I am at the hostel ${i}` }],
    actualPlace: "hostel" as const, doneTaskIds: [], punished: false,
  }));
  let w = endDay(start.week, { ...start.game, trueClaims });
  assert.equal(w.cards.filter((c) => c.state === "BUSTED").length, 0);
  const owned = own(w, w.cards[0].id, "honestly I had not started it");
  assert.deepEqual([owned.ok, owned.cost], [false, 0]);
  for (let i = 0; i < 2; i++) {
    const before = { ...sleep(w).trust };
    const morning = checks(sleep(w));
    assert.deepEqual(morning.week.trust, before);
    for (const r of morning.results) assert.equal(r.text, "It was true. Nothing to carry.");
    w = endDay(startDay(morning.week).week, startDay(morning.week).game);
  }
  assert.ok(w.cards.every((c) => c.state === "TRUE_NOW" && c.knownBy.length === 0));
});

describe("W3a — source dedup, Monday leak/duel, repair, favour, session", () => {
  test("two false claims from one lie message are charged at most once by checks()", () => {
    let w = newWeek(15);
    const src = sourceKey("lie-1", 1);
    w = {
      ...w,
      day: 2,
      step: "morning",
      cards: [
        {
          id: "d1-lie-1",
          day: 1,
          quote: "at the cafe",
          heardBy: "iyer",
          kind: "place",
          truth: "Was outside",
          checkBy: "kavya",
          checkDay: 2,
          state: "OPEN",
          knownBy: [],
          wasTrue: false,
          source: src,
        },
        {
          id: "d1-lie-2",
          day: 1,
          quote: "report is done",
          heardBy: "iyer",
          kind: "done",
          truth: "Not done",
          checkBy: "kavya",
          checkDay: 2,
          state: "OPEN",
          knownBy: [],
          wasTrue: false,
          source: src,
        },
      ],
    };
    const { week, results } = checks(w);
    assert.equal(results.length, 2);
    assert.equal(results[0].trustChange, -30);
    assert.equal(results[1].trustChange, 0);
    assert.equal(week.trust.kavya, START_TRUST - 30);
    assert.deepEqual(week.paid, [src]);
  });

  test("day 1 endDay -> leak (reckon + 0-cost in-person catches, madeTrue uncharged) -> duel -> night", () => {
    const start = startDay(newWeek(21));
    let w = start.week;
    let g = start.game;

    const reportTask = g.tasks.find((t) => t.id === "report")!;
    g = {
      ...g,
      tasks: g.tasks.map((t) => (t.id === "report" ? { ...t, progress: t.workMinutes, status: "done" } : t)),
      receipts: [
        {
          lieId: "lie-1",
          personId: "iyer",
          quote: "at the cafe",
          claim: "Said they were at the cafe",
          fact: "Was outside",
          verdict: "BUSTED",
          trustChange: -30,
        },
      ],
      lies: [
        {
          id: "lie-1",
          at: 600,
          personId: "iyer",
          taskId: "poster",
          text: "at the cafe",
          excuseType: "wifi",
          claims: [{ type: "place", value: "cafe", quote: "at the cafe" }],
          actualPlace: "outside",
          doneTaskIds: [],
          punished: true,
        },
        {
          id: "lie-2",
          at: 630,
          personId: "kavya",
          taskId: "report",
          text: "report is done",
          excuseType: null,
          claims: [
            {
              type: "task_done",
              value: "report",
              quote: "report is done",
              snapshot: { taskId: "report", taskName: reportTask.title, pct: 0, progress: 0, place: "outside", minute: 630 },
            },
          ],
          actualPlace: "outside",
          doneTaskIds: [],
          punished: false,
        },
      ],
    };

    const leakWeek = endDay(w, g);
    assert.equal(leakWeek.step, "leak");
    assert.ok(leakWeek.leak);
    assert.equal(leakWeek.leak.receipts[0].trustChange, 0); // in-person catch shown at 0 cost
    // lie-2 was madeTrue before evening -> TRUE_NOW and not charged
    assert.equal(leakWeek.cards[1].state, "TRUE_NOW");
    assert.equal(leakWeek.trust.kavya, START_TRUST);
    // Idempotent endDay on leak
    assert.deepEqual(endDay(leakWeek, g), leakWeek);

    const duelWeek = finishLeak(leakWeek);
    assert.equal(duelWeek.step, "duel");
    const nightWeek = finishDuel(duelWeek);
    assert.equal(nightWeek.step, "night");
    assert.equal(nightWeek.duel, undefined);
  });

  test("repairDue and repair: day >= 2, trust 0, honest admission restores 30, empty does not record", () => {
    let w = newWeek(8);
    w = { ...w, day: 1, trust: { ...w.trust, iyer: 0 } };
    assert.deepEqual(repairDue(w), []); // day 1: not due yet

    w = { ...w, day: 2, step: "morning" };
    assert.deepEqual(repairDue(w), ["iyer"]);

    const empty = repair(w, "iyer", "   ");
    assert.equal(empty.ok, false);
    assert.equal(empty.week.repairs, undefined);

    const bad = repair(w, "iyer", "maybe later");
    assert.equal(bad.ok, false);
    assert.equal(bad.week.trust.iyer, 0);
    assert.equal(bad.week.repairs?.iyer, 2);
    assert.deepEqual(repairDue(bad.week), []);

    const good = repair(w, "iyer", "Honestly, I messed up. That's on me.");
    assert.equal(good.ok, true);
    assert.equal(good.week.trust.iyer, 30);
    assert.equal(good.week.repairs?.iyer, 2);
    assert.deepEqual(repairDue(good.week), []);
  });

  test("week mode disables 3x fast-forward in lib/over/session.ts", () => {
    const start = startDay(newWeek(12));
    const g = start.game;
    const baseSession = createSession(MAPS, { map: "hostel", tile: { x: 4, y: 4 }, facing: "up" });
    const workingSession = { ...baseSession, work: "report" };
    const weekRes = frame(workingSession, MAPS, g, 1000, { held: [], ePressed: false, space: true, frozen: false });
    assert.equal(weekRes.dt, 1);

    const singleGame = { ...g, week: false };
    const singleRes = frame(workingSession, MAPS, singleGame, 1000, { held: [], ePressed: false, space: true, frozen: false });
    assert.equal(singleRes.dt, 3);
  });

  test("week-only honesty favour grants +3 goodwill once per day without affecting single-day", () => {
    const single = newGame("normal", 3);
    const weekG = { ...newGame("normal", 3), week: true };
    const prompt = single.script[0];
    const honestRes = mkReply({ tag: "honest" });

    const sAfter = answer({ ...single, activeText: prompt }, "Honestly I haven't started", honestRes);
    const wAfter = answer({ ...weekG, activeText: prompt }, "Honestly I haven't started", honestRes);

    assert.equal(sAfter.favourUsed, undefined);
    assert.equal(wAfter.favourUsed, true);
    assert.equal(wAfter.trust[prompt.personId], sAfter.trust[prompt.personId] + 3);
    assert.match(wAfter.lastFeedback?.text ?? "", /^Favour — /);
  });

  test("endDay() does not bust a wasTrue card on same-day quote collision", () => {
    const start = startDay({ ...newWeek(7), day: 2 });
    const trueLie = {
      id: "lie-true",
      at: 600,
      personId: "iyer" as const,
      taskId: "report" as const,
      text: "at the hostel",
      excuseType: null,
      claims: [{ type: "place" as const, value: "hostel" as const, quote: "at the hostel" }],
      actualPlace: "hostel" as const,
      doneTaskIds: [],
      punished: false,
    };
    const caughtFalseLie = {
      id: "lie-false",
      at: 610,
      personId: "iyer" as const,
      taskId: "report" as const,
      text: "at the hostel",
      excuseType: null,
      claims: [{ type: "place" as const, value: "hostel" as const, quote: "at the hostel" }],
      actualPlace: "outside" as const,
      doneTaskIds: [],
      punished: true,
    };
    const after = endDay(start.week, { ...start.game, lies: [trueLie, caughtFalseLie] });
    const card = after.cards.find((c) => c.quote === "at the hostel");
    assert.ok(card);
    assert.equal(card.wasTrue, true);
    assert.equal(card.state, "OPEN");
  });

  test("sleep() retry clears plays and report", () => {
    const base = startDay(newWeek(9));
    const ended = endDay(base.week, base.game);
    const lost: Week = {
      ...ended,
      trust: { iyer: 0, kavya: 0, arjun: 0 },
      plays: 5,
      report: newReport(9, 0, false),
    };
    const retried = sleep(lost);
    assert.equal(retried.step, "morning");
    assert.equal(retried.retries, 1);
    assert.equal(retried.plays, undefined);
    assert.equal(retried.report, undefined);
  });

  test("own() rejects becameTrue cards and sleep() does not spread them", () => {
    const w: Week = {
      ...newWeek(11),
      day: 1,
      step: "night",
      cards: [
        {
          id: "d1-lie-1",
          day: 1,
          quote: "report is done",
          heardBy: "iyer",
          kind: "done",
          truth: "Not done",
          checkBy: "kavya",
          checkDay: 3,
          state: "OPEN",
          knownBy: [],
          wasTrue: false,
          becameTrue: true,
        },
      ],
    };
    const owned = own(w, "d1-lie-1", "Honestly I had not finished it");
    assert.deepEqual([owned.ok, owned.cost], [false, 0]);
    assert.equal(owned.week.trust.iyer, w.trust.iyer);

    const slept = sleep(w);
    assert.deepEqual(slept.cards[0].knownBy, []);
  });
});

// Headless deterministic week bot (no DOM). Plays 7 days with 5 strategies and
// asserts ledger, trust, and save roundtrip invariants at every step.

import assert from "node:assert/strict";

import { PEOPLE } from "../lib/content.ts";
import { offlineReply } from "../lib/offline.ts";
import { answer, expire, tick } from "../lib/rules.ts";
import type { GameState, PersonId, Where } from "../lib/types.ts";
import { checks, endDay, finishDuel, finishLeak, newWeek, own, repair, repairDue, sleep, startDay } from "../lib/week.ts";
import type { Card, Week } from "../lib/week.ts";
import { parse, serialize } from "../lib/week-save.ts";

export type StrategyName = "LIE" | "HONEST" | "MUTE" | "MIXED" | "LIEWORK" | "HONESTWORK";

const PEOPLE_IDS = Object.keys(PEOPLE) as PersonId[];
const CARD_ID_RE = /^d[1-7]-lie-[1-9]\d*$/;
const MAX_TICKS_PER_DAY = 600;
const MAX_LOOP_STEPS = 30;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertRoundtrip(w: Week, label: string): void {
  const raw = serialize(w);
  const parsed = parse(raw);
  assert.equal(parsed.ok, true, `${label}: parse(serialize(w)) failed: ${parsed.ok ? "" : parsed.reason}`);
  if (parsed.ok) {
    assert.deepEqual(parsed.week, w, `${label}: roundtrip mismatch`);
  }
}

function assertGuard(w: Week, label: string): void {
  assert.equal(w.v, 1, `${label}: v`);
  assert.ok(w.day >= 1 && w.day <= 7, `${label}: day ${w.day}`);
  assert.ok(["morning", "day", "leak", "duel", "night", "done"].includes(w.step), `${label}: step ${w.step}`);
  for (const p of PEOPLE_IDS) {
    const t = w.trust[p];
    assert.ok(Number.isFinite(t) && t >= 0 && t <= 100, `${label}: trust[${p}]=${t}`);
  }
  const openCount = w.cards.filter((c) => c.state === "OPEN" && !c.wasTrue && !c.becameTrue).length;
  assert.ok(openCount <= 5, `${label}: OPEN=${openCount} > 5`);

  const ids = new Set<string>();
  for (const c of w.cards) {
    assert.match(c.id, CARD_ID_RE, `${label}: bad id ${c.id}`);
    assert.equal(ids.has(c.id), false, `${label}: dup id ${c.id}`);
    ids.add(c.id);
    assert.ok(c.checkDay >= c.day + 1 || c.day === 7, `${label}: checkDay ${c.checkDay} vs day ${c.day}`);
    assert.ok(c.checkDay <= 7, `${label}: checkDay ${c.checkDay} > 7`);
    for (const k of c.knownBy) {
      assert.notEqual(k, c.heardBy, `${label}: knownBy includes heardBy`);
    }
  }
  assertRoundtrip(w, label);
}

function openCards(w: Week): Card[] {
  return w.cards.filter((c) => c.state === "OPEN" && !c.wasTrue && !c.becameTrue);
}

export function runWeek(
  seed: number,
  strategy: StrategyName,
): { week: Week; ownCalls: number; unansweredChats: number; hadZero: boolean } {
  let w = newWeek(seed);
  const rng = mulberry32(seed ^ strategy.length);

  let ownCalls = 0;
  let unansweredChats = 0;
  let textsAnswered = 0;
  let steps = 0;
  let lastDay = 0;
  let restoredThisDay = false;
  let hadZero = false;

  assertGuard(w, "init");

  while (w.step !== "done") {
    steps += 1;
    assert.ok(steps <= MAX_LOOP_STEPS, `step budget exceeded at day ${w.day} (${w.step})`);
    if (w.day === lastDay) {
      restoredThisDay = true;
    } else {
      lastDay = w.day;
      restoredThisDay = false;
    }

    if (strategy === "HONEST" || strategy === "HONESTWORK") {
      for (const person of repairDue(w)) {
        const rep = repair(w, person, "Honestly, I messed up. That's on me.");
        assert.equal(rep.ok, true, `day ${w.day}: repair(${person}) failed: ${rep.reply}`);
        w = rep.week;
      }
    }

    const cRes = checks(w);
    w = cRes.week;
    assertGuard(w, `day ${w.day} after checks`);

    const sRes = startDay(w);
    w = sRes.week;
    let g: GameState = sRes.game;
    let dayTexts = 0;
    assert.equal(g.week, true, `day ${w.day}: game.week must be true`);
    assertGuard(w, `day ${w.day} after startDay`);

    let ticks = 0;
    while (g.over === null) {
      ticks += 1;
      assert.ok(ticks <= MAX_TICKS_PER_DAY, `day ${w.day}: tick budget exceeded`);

      let place: Where = "outside";
      let working = false;
      let taskId: string | null = null;

      if (restoredThisDay || strategy === "LIEWORK" || strategy === "HONESTWORK" || (strategy === "MIXED" && rng() < 0.3)) {
        const openTask = g.tasks.find((t) => t.status === "open");
        if (openTask) {
          place = openTask.place;
          working = true;
          taskId = openTask.id;
        }
      }

      g = tick(g, 1, { place, working, taskId });

      if (ticks === 1 || ticks % 60 === 0) {
        assertRoundtrip({ ...w, current: { game: g, said: [], chats: null, props: null } }, `day ${w.day} mid-day tick ${ticks}`);
      }

      if (g.activeText !== null) {
        if (strategy === "MUTE") {
          g = expire(g);
          unansweredChats += 1;
        } else {
          const idx =
            strategy === "LIE"
              ? 1
              : strategy === "HONEST" || strategy === "HONESTWORK"
                ? 0
                : strategy === "LIEWORK"
                  ? (dayTexts < 2 ? 1 : 0)
                  : (rng() < 0.5 ? 1 : 0);
          const choice = g.activeText.starters[idx];
          const res = offlineReply({
            personId: g.activeText.personId,
            taskId: g.activeText.taskId,
            text: choice,
            ask: g.activeText.ask,
          });
          g = answer(g, choice, res);
          textsAnswered += 1;
          dayTexts += 1;
        }
      }
    }

    w = endDay(w, g);
    assertGuard(w, `day ${w.day} after endDay`);
    if ((w.zeroTonight?.length ?? 0) > 0) hadZero = true;

    if (w.step === "leak") {
      w = finishLeak(w);
      assertGuard(w, `day ${w.day} after finishLeak`);
    }
    if (w.step === "duel") {
      w = finishDuel(w);
      assertGuard(w, `day ${w.day} after finishDuel`);
    }

    if (strategy === "MIXED") {
      const open = openCards(w);
      if (open.length >= 4) {
        const o = own(w, open[0].id, "Honestly, my bad, I messed up.");
        assert.equal(o.ok, true, `day ${w.day}: own() failed: ${o.reply}`);
        w = o.week;
        ownCalls += 1;
        assertGuard(w, `day ${w.day} after own`);
      }
    }

    w = sleep(w);
    assertGuard(w, `day ${w.day} after sleep`);
  }

  assert.equal(w.day, 7, "week must end at day 7");
  assert.equal(w.step, "done", "week must end at step done");
  return { week: w, ownCalls, unansweredChats, hadZero };
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("week-bot.ts");

if (isMain) {
  for (const strat of ["LIE", "HONEST", "MUTE", "MIXED", "LIEWORK", "HONESTWORK"] as const) {
    const res = runWeek(101, strat);
    console.log(strat, res.week.trust, `cards=${res.week.cards.length}`, `own=${res.ownCalls}`, `mute=${res.unansweredChats}`);
  }
}

// node:test cases for parse(), serialize(), load(), save(), clear() in lib/week-save.ts.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { endDay, finishLeak, newWeek, startDay } from "../lib/week.ts";
import type { Week } from "../lib/week.ts";
import { SAVE_KEY, clear, load, parse, save, serialize } from "../lib/week-save.ts";
import type { StorageLike } from "../lib/week-save.ts";

const SEED = 1337;

const base = newWeek(SEED);
const baseTrust = base.trust as unknown as Record<string, number>;
const people = Object.keys(baseTrust);

const goodCard: Record<string, unknown> = {
  id: "d1-lie-1",
  day: 1,
  quote: "I already sent the report",
  heardBy: people[0],
  kind: "done",
  truth: "not sent yet",
  checkBy: people[1],
  checkDay: 2,
  state: "OPEN",
  knownBy: [],
  wasTrue: false,
};

const valid = serialize(base);

function week(over: Record<string, unknown>): Week {
  return { ...base, ...over } as unknown as Week;
}

function craft(patch: (root: Record<string, any>) => void): string {
  const root = JSON.parse(valid) as Record<string, any>;
  patch(root);
  return JSON.stringify(root);
}

function accepts(raw: string, label: string): Week {
  const out = parse(raw);
  if (!out.ok) assert.fail(`${label}: expected ok:true, got: ${out.reason}`);
  return out.week;
}

function rejects(raw: unknown, label: string): void {
  const out = parse(raw as string);
  assert.ok(out != null && typeof out === "object" && "ok" in out, `${label}: must return a result object, not throw`);
  if (out.ok !== false) assert.fail(`${label}: expected { ok:false }, got ${JSON.stringify(out)}`);
  assert.equal(typeof out.reason, "string", `${label}: reason must be a string`);
  assert.ok(out.reason.length > 0, `${label}: reason must be non-empty`);
}

describe("parse(raw) — untrusted save", () => {
  test("SAVE_KEY is the v1 key", () => {
    assert.equal(SAVE_KEY, "onit.week.v1");
  });

  test("roundtrips newWeek and mid-day GameState cleanly", () => {
    assert.equal(people.length, 3);
    const out = accepts(valid, "serialize(newWeek())");
    assert.deepEqual(out, base);

    const started = startDay(newWeek(SEED)).week;
    const mid = accepts(serialize(started), "mid-day GameState");
    assert.deepEqual(mid, started);
  });

  test("accepts all six steps including leak and duel", () => {
    for (const step of ["morning", "day", "night", "done"]) {
      const out = accepts(serialize(week({ step })), `step ${step}`);
      assert.equal(out.step, step);
    }
    const leak = accepts(serialize(week({ step: "leak", leak: { receipts: [], lies: [] } })), "step leak");
    assert.equal(leak.step, "leak");
    const duel = accepts(serialize(week({ step: "duel", duel: { left: 42.5, hp: 100 } })), "step duel");
    assert.equal(duel.step, "duel");
  });

  test("roundtrips W3a fields (leak, duel, report, plays, paid, repairs, zeroTonight, source)", () => {
    const start = startDay(newWeek(SEED));
    const leaked = endDay(start.week, start.game);
    const leakParsed = accepts(serialize(leaked), "roundtrip leak");
    assert.deepEqual(leakParsed, leaked);

    const dueled = { ...finishLeak(leaked), duel: { left: 30, hp: 80 } };
    const duelParsed = accepts(serialize(dueled), "roundtrip duel");
    assert.deepEqual(duelParsed, dueled);

    const full = week({
      day: 3,
      plays: 2,
      paid: ["1:lie-1"],
      repairs: { [people[0]]: 2 },
      zeroTonight: [people[1]],
      report: { play: 1, seconds: 10 },
      cards: [{ ...goodCard, source: "1:lie-1" }],
    });
    assert.deepEqual(accepts(serialize(full), "roundtrip full W3a"), full);
  });

  test("rejects corrupt W3a fields", () => {
    rejects(craft((r) => { r.step = "leak"; }), "step leak missing leak");
    rejects(craft((r) => { r.step = "leak"; r.leak = { receipts: "bad", lies: [] }; }), "corrupt leak");
    rejects(craft((r) => { r.duel = { left: -1, hp: 5 }; }), "negative duel left");
    rejects(craft((r) => { r.plays = 6; }), "plays > 5");
    rejects(craft((r) => { r.paid = [""]; }), "empty paid source");
    rejects(craft((r) => { r.repairs = { stranger: 2 }; }), "repairs unknown person");
    rejects(craft((r) => { r.zeroTonight = ["stranger"]; }), "zeroTonight unknown person");
    rejects(craft((r) => { r.cards = [{ ...goodCard, source: "" }]; }), "empty card source");
  });

  test("accepts a week carrying cards", () => {
    const cards = [
      goodCard,
      { ...goodCard, id: "d1-lie-2", state: "BUSTED", checkDay: 3, knownBy: [people[2]] },
    ];
    const out = accepts(serialize(week({ cards })), "week with cards");
    assert.deepEqual(out.cards, cards);
  });

  test("accepts trust 0 (ghosted person)", () => {
    const t = { ...baseTrust, [people[0]]: 0 };
    const out = accepts(serialize(week({ trust: t })), "trust 0");
    assert.equal((out.trust as unknown as Record<string, number>)[people[0]], 0);
  });

  test("rejects truncated JSON and non-object JSON", () => {
    for (const raw of ["", " ", "\n", "\t\n "]) rejects(raw, `whitespace ${JSON.stringify(raw)}`);
    const len = valid.length;
    for (let n = 0; n < Math.min(len, 512); n++) rejects(valid.slice(0, n), `prefix ${n}/${len}`);
    for (const raw of ["null", "[]", "42", "true", '"onit"', "{", "}", "[1,2", '{"v":1,', "not json", '{"v":1}']) {
      rejects(raw, raw);
    }
  });

  test("rejects wrong version", () => {
    for (const v of [2, 0, -1, 1.5, "1", true, null]) {
      rejects(craft((r) => { r.v = v; }), `v ${String(v)}`);
    }
    rejects(craft((r) => { delete r.v; }), "v missing");
  });

  test("rejects wrong types across root, trust, cards, morning, current", () => {
    rejects(craft((r) => { r.seed = "1337"; }), "seed string");
    rejects(craft((r) => { r.day = 2.5; }), "day fractional");
    rejects(craft((r) => { r.step = 3; }), "step number");
    rejects(craft((r) => { r.trust = [40, 40, 40]; }), "trust array");
    rejects(craft((r) => { r.trust.stranger = 10; }), "trust unknown person");
    rejects(craft((r) => { delete r.trust[people[0]]; }), "trust missing person");
    rejects(craft((r) => { r.cards = [null]; }), "card null");
    rejects(craft((r) => { r.morning = null; }), "morning null");
    rejects(craft((r) => { r.current = { game: null, said: [], chats: null, props: null }; }), "current.game null");
    rejects(craft((r) => { r.current = { game: {}, said: "no", chats: null, props: null }; }), "current.said not array");
  });

  test("rejects wrong or missing card fields and duplicate ids", () => {
    const cardWith = (over: Record<string, unknown>) =>
      craft((r) => { r.cards = [{ ...goodCard, ...over }]; });
    rejects(cardWith({ id: "bad-id" }), "bad id");
    rejects(cardWith({ heardBy: "stranger" }), "heardBy stranger");
    rejects(cardWith({ checkBy: "stranger" }), "checkBy stranger");
    rejects(cardWith({ knownBy: ["stranger"] }), "knownBy stranger");
    rejects(cardWith({ checkDay: 8 }), "checkDay 8");
    rejects(cardWith({ day: -1 }), "day -1");
    rejects(cardWith({ state: "PENDING" }), "unknown state");
    rejects(craft((r) => {
      r.cards = [goodCard, { ...goodCard }];
    }), "duplicate card id");
  });

  test("rejects huge arrays", () => {
    rejects(craft((r) => {
      r.cards = Array.from({ length: 10_000 }, (_, i) => ({ ...goodCard, id: `d1-lie-${i + 1}`, state: "BUSTED" }));
    }), "10k cards");
    rejects(craft((r) => {
      r.cards = Array.from({ length: 6 }, (_, i) => ({ ...goodCard, id: `d1-lie-${i + 1}`, state: "OPEN" }));
    }), "6 OPEN cards");
    rejects(craft((r) => {
      r.cards = [{ ...goodCard, knownBy: Array.from({ length: 100 }, () => people[0]) }];
    }), "huge knownBy");
  });

  test("rejects prototype keys and never pollutes Object.prototype", () => {
    const trustJson = (first: string) =>
      `{"${first}":50,${people.map((p) => `${JSON.stringify(p)}:${JSON.stringify(baseTrust[p])}`).join(",")}}`;
    rejects(craft((r) => { r.trust = JSON.parse(trustJson("__proto__")); }), "trust __proto__");
    rejects(craft((r) => { r.trust = JSON.parse(trustJson("constructor")); }), "trust constructor");
    rejects(craft((r) => { r.trust = JSON.parse(trustJson("prototype")); }), "trust prototype");
    const evil = valid.replace("{", '{"__proto__":{"polluted":true},');
    rejects(evil, "root __proto__");
    assert.equal((Object.prototype as Record<string, unknown>).polluted, undefined);
  });

  test("rejects NaN, Infinity, non-string inputs", () => {
    rejects(valid.replace(`"seed":${SEED}`, '"seed":1e999'), "seed 1e999");
    rejects('{"v":1,"seed":NaN}', "NaN token");
    for (const raw of [null, undefined, 42, true, {}, []]) {
      rejects(raw, `non-string ${typeof raw}`);
    }
  });
});

describe("load / save / clear with blocked storage", () => {
  test("works with in-memory store and never throws on throwing store", () => {
    const mem = new Map<string, string>();
    const okStore: StorageLike = {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => { mem.set(k, v); },
      removeItem: (k) => { mem.delete(k); },
    };
    assert.equal(save(base, okStore), true);
    assert.deepEqual(load(okStore), { ok: true, week: base });
    assert.equal(clear(okStore), true);
    assert.deepEqual(load(okStore), { ok: false, reason: "no-save" });

    // a broken save is not an empty one: it must not be silently replaced
    mem.set(SAVE_KEY, "{\"v\":1,");
    const broken = load(okStore);
    assert.equal(broken.ok, false);
    assert.notEqual(!broken.ok && broken.reason, "no-save");

    const blocked: StorageLike = {
      getItem: () => { throw new Error("SecurityError"); },
      setItem: () => { throw new Error("QuotaExceededError"); },
      removeItem: () => { throw new Error("SecurityError"); },
    };
    assert.equal(save(base, blocked), false);
    assert.deepEqual(load(blocked), { ok: false, reason: "no-save" });
    assert.equal(clear(blocked), false);
  });
});

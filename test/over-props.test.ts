import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PROPS,
  PROP_IDS,
  BEST_KEY,
  endCardLine,
  loadBestSecrets,
  newPropState,
  saveBestSecrets,
  secretsCount,
  usePropt,
} from "../lib/over/props.ts";
import type { PropId, PropState } from "../lib/over/props.ts";
import type { GameState } from "../lib/types.ts";

function game(opts: { focus?: number; lies?: number } = {}): GameState {
  const lies = Array.from({ length: opts.lies ?? 0 }, (_, i) => ({ id: `l${i}` }));
  return {
    pips: { food: 0, strength: 0, focus: opts.focus ?? 2 },
    lies,
  } as unknown as GameState;
}

function press(id: PropId, state: PropState, g: GameState) {
  return usePropt(id, state, g);
}

test("16 props, unique ids, all with a verb and at least one line", () => {
  assert.equal(PROPS.length, 16);
  assert.equal(PROP_IDS.length, 16);
  assert.equal(new Set(PROP_IDS).size, 16);
  for (const p of PROPS) {
    assert.ok(p.verb.length > 0, p.id);
    assert.ok(p.lines.length >= 1, p.id);
    assert.ok(["campus", "hostel", "classroom", "cafe", "gym"].includes(p.map), p.id);
  }
});

test("campfire steps through its three lines, then holds the last", () => {
  let s = newPropState();
  const g = game({ focus: 2 });
  const r1 = press("campfire", s, g);
  assert.equal(r1.line, "It was hot. You knew that.");
  assert.equal(r1.firstUse, true);
  s = r1.state;
  const r2 = press("campfire", s, g);
  assert.equal(r2.line, "Still hot.");
  assert.equal(r2.firstUse, false);
  s = r2.state;
  assert.equal(press("campfire", s, g).line, "You are the reason labels exist.");
  s = press("campfire", s, g).state;
  assert.equal(press("campfire", s, g).line, "You are the reason labels exist.");
});

test("campfire: foresight -1 and scorch 10 s each touch while focus > 0", () => {
  const r = press("campfire", newPropState(), game({ focus: 1 }));
  assert.deepEqual(r.effect, { foresight: -1, scorchSeconds: 10 });
});

test("campfire at 0 foresight: special line, no foresight drop, scorch still applies", () => {
  const r = press("campfire", newPropState(), game({ focus: 0 }));
  assert.equal(r.line, "Nothing left to lose up there.");
  assert.equal(r.effect.foresight, undefined);
  assert.equal(r.effect.scorchSeconds, 10);
});

test("diary reads three days in order", () => {
  let s = newPropState();
  const g = game();
  const lines: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = press("diary", s, g);
    lines.push(r.line);
    s = r.state;
  }
  assert.deepEqual(lines, [
    "Day 41. He said he'd clean the room. He said 'on it'.",
    "Day 42. The room is not clean.",
    "Day 43. He is reading this right now. Hi.",
  ]);
});

test("bed costs 40 minutes once", () => {
  const first = press("bed", newPropState(), game());
  assert.equal(first.effect.minutes, 40);
  assert.equal(first.line, "You closed your eyes for 5 minutes. It has been 40.");
  const second = press("bed", first.state, game());
  assert.equal(second.effect.minutes, undefined);
});

test("treadmill costs 10 minutes on every press", () => {
  const first = press("treadmill", newPropState(), game());
  const second = press("treadmill", first.state, game());
  assert.equal(first.effect.minutes, 10);
  assert.equal(second.effect.minutes, 10);
});

test("notes gives lab +10 once", () => {
  const first = press("notes", newPropState(), game());
  const second = press("notes", first.state, game());
  assert.equal(first.effect.labPct, 10);
  assert.equal(second.effect.labPct, undefined);
});

test("mirror adds the wave line only with 1+ lies", () => {
  const none = press("mirror", newPropState(), game({ lies: 0 }));
  assert.equal(none.line, "You look like someone who said yes to everything.");
  const some = press("mirror", newPropState(), game({ lies: 2 }));
  assert.equal(some.line, "You look like someone who said yes to everything.");
  const wave = press("mirror", some.state, game({ lies: 2 }));
  assert.equal(wave.line, "Something behind you waves.");
});

test("single-line props keep their exact text on repeat presses", () => {
  const g = game();
  const r1 = press("cat", newPropState(), g);
  const r2 = press("cat", r1.state, g);
  assert.equal(r1.line, "The cat has never once said 'on it'. The cat is thriving.");
  assert.equal(r2.line, r1.line);
  assert.deepEqual(r1.effect, {});
});

test("exact text of the rest of the table", () => {
  const expect: Record<string, string> = {
    laundry: "It has a deadline too. It passed.",
    wardrobe: "One shirt for interviews. One for apologies. Same shirt.",
    noticeboard: "LOST: my free time. Last seen: first semester.",
    register: "Your name. Absent. Absent. Absent. 'On the way'. Absent.",
    clock: "It's 9:05. It has been 9:05 since 2019.",
    chair: "For one second, you are the deadline.",
    fridge: "A cake labelled 'DO NOT EAT - ARJUN'. There is a bite. There is a sticky note: 'pivoted'.",
    menu: "Chai 10. Strong chai 15. Chai with advice 0. You can't afford the advice.",
    cooler: "Bunty's gossip corner. Today's gossip is you.",
    notes: "Colour coded. You feel judged by a highlighter.",
  };
  for (const [id, text] of Object.entries(expect)) {
    assert.equal(press(id as PropId, newPropState(), game()).line, text, id);
  }
});

test("usePropt does not mutate the input state", () => {
  const s = newPropState();
  const r = press("bed", s, game());
  assert.deepEqual(s, { presses: {} });
  assert.equal(r.state.presses.bed, 1);
});

test("secretsCount counts distinct props pressed", () => {
  let s = newPropState();
  assert.equal(secretsCount(s), 0);
  s = press("cat", s, game()).state;
  s = press("cat", s, game()).state;
  s = press("bed", s, game()).state;
  assert.equal(secretsCount(s), 2);
});

test("endCardLine formats SECRETS n/16", () => {
  assert.equal(endCardLine(0), "SECRETS 0/16");
  assert.equal(endCardLine(7), "SECRETS 7/16");
});

test("best-count load and save, using localStorage when present", () => {
  const store = new Map<string, string>();
  const g = globalThis as unknown as { localStorage?: unknown };
  const saved = g.localStorage;
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  try {
    assert.equal(loadBestSecrets(), 0);
    saveBestSecrets(5);
    assert.equal(store.get(BEST_KEY), "5");
    assert.equal(loadBestSecrets(), 5);
    saveBestSecrets(3);
    assert.equal(loadBestSecrets(), 5, "best never goes down");
    store.set(BEST_KEY, "garbage");
    assert.equal(loadBestSecrets(), 0);
  } finally {
    g.localStorage = saved;
  }
});

test("best-count helpers survive missing or throwing storage", () => {
  const g = globalThis as unknown as { localStorage?: unknown };
  const saved = g.localStorage;
  g.localStorage = undefined;
  try {
    assert.equal(loadBestSecrets(), 0);
    assert.doesNotThrow(() => saveBestSecrets(4));
  } finally {
    g.localStorage = saved;
  }
  g.localStorage = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };
  try {
    assert.equal(loadBestSecrets(), 0);
    assert.doesNotThrow(() => saveBestSecrets(4));
  } finally {
    g.localStorage = saved;
  }
});

test("hasMore is true until the last line, then false", () => {
  let s = newPropState();
  const g = game();
  const r1 = press("diary", s, g);
  assert.equal(r1.hasMore, true);
  s = r1.state;
  const r2 = press("diary", s, g);
  assert.equal(r2.hasMore, true);
  s = r2.state;
  const r3 = press("diary", s, g);
  assert.equal(r3.hasMore, false);

  assert.equal(press("cat", newPropState(), g).hasMore, false);

  const m1 = press("mirror", newPropState(), game({ lies: 1 }));
  assert.equal(m1.hasMore, true);
  const m2 = press("mirror", m1.state, game({ lies: 1 }));
  assert.equal(m2.hasMore, false);

  assert.equal(press("campfire", newPropState(), game({ focus: 0 })).hasMore, false);
});

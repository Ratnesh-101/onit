import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA, BOSS, P } from "../lib/boss/contract.ts";
import type { Attack, Fight, FightSetup, LieCase } from "../lib/boss/contract.ts";
import { EXCUSE, HAND, SHOCK } from "../lib/boss/ai.ts";
import { createFight, step } from "../lib/boss/engine.ts";
import { statusLine } from "../lib/boss/status.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";

BOSS_FLAGS.TWO_BARS = false; // this file pins the single-bar fight; two bars are in two-bars.test.ts

const lie: LieCase = {
  id: "t1", personId: "iyer", quote: "I'm in class rn", question: "Where were you?", fact: "1:50 PM: at the Cafe",
};

function setup(): FightSetup {
  return {
    stats: { food: 0, strength: 0, focus: 0 }, weapon: "common", lies: [lie], cracks: 0, chaiBonus: 0, seed: 7,
  };
}

const NO_INPUT = { left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false };

test("fresh fight reads HP, hearts and the opening", () => {
  const f = createFight(setup());
  const s = statusLine(f);
  assert.ok(s.startsWith(`Boss HP ${BOSS.baseHp + BOSS.hpPerLie} of ${BOSS.baseHp + BOSS.hpPerLie}.`), s);
  assert.ok(s.includes("Your hearts 3 of 3."), s);
  assert.ok(s.endsWith("Open: press J to slash the boss."), s);
});

test("boss HP is rounded up", () => {
  const f = createFight(setup());
  f.boss.hp = 99.2;
  assert.ok(statusLine(f).startsWith(`Boss HP 100 of ${BOSS.baseHp + BOSS.hpPerLie}.`), statusLine(f));
});

test("every attack has its own line, and each is different", () => {
  const attacks: Attack[] = ["thumb", "excuses", "deadline", "notify", "replyall"];
  const seen = new Set<string>();
  for (const a of attacks) {
    const f = createFight(setup());
    f.boss.attack = a;
    f.boss.phase = "warn";
    const s = statusLine(f);
    assert.ok(!s.endsWith("Open: press J to slash the boss."), `${a}: ${s}`);
    seen.add(s);
  }
  assert.equal(seen.size, attacks.length);
});

test("truth break, won, dead and kneeling states", () => {
  const truth = createFight(setup());
  truth.mode = "truth";
  truth.truthIndex = 0;
  assert.ok(statusLine(truth).endsWith("Truth break: type what really happened."));

  const won = createFight(setup());
  won.mode = "won";
  assert.ok(statusLine(won).endsWith("You won. The boss is beaten."));

  const dead = createFight(setup());
  dead.mode = "dead";
  dead.player.hearts = 0;
  const d = statusLine(dead);
  assert.ok(d.includes("Your hearts 0 of 3."), d);
  assert.ok(d.endsWith("You are out of hearts."), d);

  const kneel = createFight(setup());
  kneel.boss.hp = 0;
  kneel.boss.phase = "kneel";
  assert.ok(statusLine(kneel).endsWith("The boss is kneeling. Press J to finish."));
});

test("text holds still between real events (no per-frame numbers)", () => {
  const f = createFight(setup());
  const before = statusLine(f);
  for (let i = 0; i < 60; i++) step(f, NO_INPUT); // one second of the opening gap
  assert.equal(statusLine(f), before);
});

test("dodge claims match the geometry in ai.ts and engine.ts", () => {
  const floor = ARENA.floorY;
  const standTop = floor - P.h; // 366
  const duckTop = floor - P.duckH; // 372
  const rise = (P.jumpV * P.jumpV) / (2 * P.gravity); // ~128 px full jump
  const jumpTop = standTop - rise;

  // high excuse and clock hand pass over a standing or ducked body, and catch a jump
  const highBottom = EXCUSE.high.y + EXCUSE.high.h;
  assert.ok(highBottom < duckTop, "high excuse clears a ducked body");
  assert.ok(highBottom > jumpTop, "high excuse hits a jump");
  const handBottom = floor - HAND.gap;
  assert.ok(handBottom < standTop, "clock hand clears a standing body");
  assert.ok(handBottom > jumpTop, "clock hand hits a jump");

  // low excuse and shockwave hit a ducked body, so ducking is no answer
  assert.ok(EXCUSE.low.y < floor && EXCUSE.low.y + EXCUSE.low.h > duckTop, "low excuse hits a ducked body");
  assert.ok(floor - SHOCK.h < duckTop + P.duckH && floor - SHOCK.h < floor, "shockwave reaches a ducked body");
  assert.ok(floor - SHOCK.h > jumpTop + P.h, "a full jump clears the shockwave");
});

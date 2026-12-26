import { test } from "node:test";
import assert from "node:assert/strict";
import { HZ } from "../lib/boss/contract.ts";
import type { Fight, LieCase } from "../lib/boss/contract.ts";
import { createFight, resolveTruth, step } from "../lib/boss/engine.ts";
import { autoInput } from "../lib/boss/auto.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";

BOSS_FLAGS.TWO_BARS = false; // the long single-bar run; two bars have their own autopilot test below

const LIE: LieCase = {
  id: "lie0", personId: "iyer", quote: "Almost done, just formatting",
  question: "Where was the report?", fact: "The report was at 0%",
};

function tourFight(seed: number, hp = 70): Fight {
  const f = createFight({
    stats: { food: 2, strength: 2, focus: 2 }, weapon: "legendary", lies: [LIE], cracks: 0, chaiBonus: 0, seed,
  });
  f.boss.hp = f.boss.maxHp = hp;
  return f;
}

// Plays until the fight leaves "fight" mode or the time runs out.
function play(f: Fight, seconds: number): void {
  for (let i = 0; i < seconds * HZ && f.mode === "fight"; i++) step(f, autoInput(f));
}

test("autopilot reaches the truth break within 20 s on seeds 1..20", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const f = tourFight(seed);
    play(f, 20);
    assert.equal(f.mode, "truth", `seed ${seed}: ${f.mode} at ${f.time.toFixed(1)} s, boss ${f.boss.hp}`);
    assert.ok(f.player.hearts > 0, `seed ${seed} died`);
  }
});

test("autopilot survives a long fight and finishes it, dodging every kind of attack", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 20; seed++) {
    const f = tourFight(seed, 250);
    let hurt = 0;
    for (let i = 0; i < 90 * HZ && f.mode !== "won" && f.mode !== "dead"; i++) {
      if (f.mode === "truth") resolveTruth(f, true);
      step(f, autoInput(f));
      for (const h of f.hazards) seen.add(h.kind);
      hurt += f.events.filter((e) => e.type === "hurt").length;
    }
    assert.equal(f.mode, "won", `seed ${seed}: ${f.mode}, boss ${f.boss.hp}, hurt ${hurt}`);
    assert.ok(hurt <= 2, `seed ${seed}: hurt ${hurt} times`);
  }
  assert.deepEqual([...seen].sort(), ["column", "excuse", "hand", "shockwave", "slam", "slot"]);
});

test("autoInput is pure", () => {
  const f = tourFight(3);
  for (let i = 0; i < 200; i++) step(f, autoInput(f));
  const before = JSON.stringify(f);
  assert.deepEqual(autoInput(f), autoInput(f));
  assert.equal(JSON.stringify(f), before);
});

test("autopilot gets through both bars and the final attack on seeds 1..20", () => {
  BOSS_FLAGS.TWO_BARS = true;
  for (let seed = 1; seed <= 20; seed++) {
    const f = createFight({ stats: { food: 2, strength: 2, focus: 2 }, weapon: "mythical", lies: [LIE], cracks: 0, chaiBonus: 2, seed });
    for (let i = 0; i < 240 * HZ && f.mode !== "won" && f.mode !== "dead"; i++) {
      if (f.mode === "truth") resolveTruth(f, true);
      step(f, autoInput(f, false, 1));
    }
    assert.equal(f.mode, "won", `seed ${seed}: ${f.mode}, bar ${f.boss.bar}, boss ${f.boss.hp}, ${f.boss.phase}`);
  }
  BOSS_FLAGS.TWO_BARS = false;
});

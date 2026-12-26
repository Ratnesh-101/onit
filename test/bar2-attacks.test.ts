// Rhythm and Delegate (bar 2): parryable with a 0.25 s reaction at x1.2 and x1.3, same rhythm, never together.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FLAGS } from "../lib/flags.ts";
import { HZ, P } from "../lib/boss/contract.ts";
import type { Fight, Input, Pips, Rect } from "../lib/boss/contract.ts";
import { FIRST_WARN, RHYTHM, pickVaried, startAttack, tierParams } from "../lib/boss/ai.ts";
import { createFight, step } from "../lib/boss/engine.ts";
import { PARRY, pickParryTarget, timeToHit } from "../lib/boss/parry.ts";
import { hintFor } from "../lib/boss/status.ts";
import { setupFor } from "../scripts/bossbot.ts";
import { Seeing } from "../scripts/reaction.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";

BOSS_FLAGS.TWO_BARS = true;

const NONE: Input = { left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false };
const bar2 = (focus: Pips, seed: number, low = false): Fight => {
  const f = createFight({ ...setupFor({ food: 1, strength: 1, focus }, "common", { lies: 3, seed }), bar: 2 });
  if (low) { f.boss.hp = f.boss.maxHp * 0.3; f.boss.truthDone = 2; }
  return f;
};
const box = (f: Fight): Rect => ({ x: f.player.x - P.w / 2, y: f.player.y - P.h, w: P.w, h: P.h });

/** Sees a quote 0.25 s after it appears, turns to it, presses J just before contact. */
function parryRun(f: Fight): boolean {
  const seen = new Map<number, number>();
  const hearts = f.player.hearts;
  for (let i = 0; i < 20 * HZ; i++) {
    for (const h of f.hazards) if (!seen.has(h.id)) seen.set(h.id, i + Math.round(0.25 * HZ));
    const known = f.hazards.filter((h) => !h.reflected && h.life > 0 && seen.get(h.id)! <= i);
    let next: { x: number; t: number } | null = null;
    for (const h of known) {
      const t = timeToHit(box(f), h);
      if (t !== null && (!next || t < next.t)) next = { x: h.rect.x + h.rect.w / 2, t };
    }
    const inp = { ...NONE };
    if (next) {
      const way = next.x >= f.player.x ? 1 : -1;
      if (way !== f.player.face) { if (way > 0) inp.right = true; else inp.left = true; }
      const target = pickParryTarget(box(f), f.player.x, f.player.face, known);
      if (target && target.timeToHit <= 0.12 && f.time - (f.lastJAt ?? -Infinity) >= PARRY.calm) inp.slash = true;
    }
    step(f, inp);
    if (f.player.hearts < hearts) return false;
    if (f.boss.phase === "recover") return true;
  }
  throw new Error("never ended");
}

for (const attack of ["rhythm", "delegate"] as const) {
  test(`${attack}: parryable with a 0.25 s reaction, 200 seeds at x1.2 and x1.3, first use and after`, () => {
    for (const low of [false, true]) {
      assert.equal(tierParams(bar2(1, 1, low)).speed, low ? 1.3 : 1.2);
      for (const focus of [0, 2] as Pips[]) {
        for (const px of [60, 440, 660, 900]) {
          for (const first of [true, false]) {
            let hits = 0;
            for (let seed = 1; seed <= 200; seed++) {
              const f = bar2(focus, seed, low);
              f.player.x = px + (seed % 41) - 20;
              f.player.face = f.player.x < f.boss.x ? 1 : -1;
              if (!first) f.met = [attack];
              startAttack(f, attack);
              if (!parryRun(f)) hits++;
            }
            assert.equal(hits, 0, `low ${low} focus ${focus} x ${px} first ${first}: ${hits}/200 hit`);
          }
        }
      }
    }
  });
}

for (const attack of ["rhythm", "delegate"] as const) {
  test(`${attack}: dodgeable without J (jump or duck) with a 0.25 s reaction, parry on, 200 seeds at x1.2 and x1.3`, () => {
    assert.equal(FLAGS.PARRY_ON, true);
    for (const low of [false, true]) {
      for (const focus of [0, 1, 2] as Pips[]) {
        for (const px of [60, 440, 660, 900]) {
          for (const first of [true, false]) {
            let hits = 0;
            for (let seed = 1; seed <= 200; seed++) {
              const f = bar2(focus, seed, low);
              f.player.x = px + (seed % 41) - 20;
              if (!first) f.met = [attack];
              startAttack(f, attack);
              const eyes = new Seeing();
              const hearts = f.player.hearts;
              for (let i = 0; i < 20 * HZ && f.boss.phase !== "recover" && f.player.hearts === hearts; i++) {
                step(f, { ...eyes.input(f, true), slash: false, chai: false });
              }
              if (f.player.hearts < hearts) hits++;
            }
            assert.equal(hits, 0, `low ${low} focus ${focus} x ${px} first ${first}: ${hits}/200 hit`);
          }
        }
      }
    }
  });
}

test("rhythm: duck, duck... jump. A dash is never needed, and never jump and duck at once", () => {
  for (const low of [false, true]) {
    for (let seed = 1; seed <= 200; seed++) {
      const f = bar2(0, seed, low);
      f.met = ["rhythm"];
      f.player.x = 100 + (seed * 37) % 800;
      f.player.x = Math.abs(f.player.x - f.boss.x) < 72 ? f.boss.x - 72 : f.player.x;
      startAttack(f, "rhythm");
      const eyes = new Seeing();
      const moves: string[] = [];
      for (let i = 0; i < 20 * HZ && f.boss.phase !== "recover"; i++) {
        const inp = eyes.input(f, true);
        step(f, { ...inp, slash: false, dash: false, chai: false });
        if (f.player.duck && moves.at(-1) !== "duck") moves.push("duck");
        if (f.events.some((e) => e.type === "jump")) moves.push("jump");
      }
      assert.equal(f.player.hearts, f.player.maxHearts, `seed ${seed}`);
      assert.deepEqual(moves.filter((m, i) => m !== moves[i - 1]), ["duck", "jump"], `seed ${seed}`);
    }
  }
});

test("rhythm: three quotes, short short... LONG, the same every time", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const f = bar2(2, seed);
    f.met = ["rhythm"];
    startAttack(f, "rhythm");
    const warns = f.hazards.map((h) => h.warn);
    assert.equal(warns.length, 3);
    RHYTHM.forEach((at, i) => assert.ok(Math.abs(warns[i] - warns[0] - at) < 1e-9));
  }
});

test("delegate: he, copy, he, copy from opposite sides, never two live at once; the copy goes", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const f = bar2(1, seed);
    f.player.x = 500;
    startAttack(f, "delegate");
    const sides: number[] = [];
    const known = new Set<number>();
    let sawCopy = false;
    for (let i = 0; i < 20 * HZ && f.boss.phase !== "recover"; i++) {
      for (const h of f.hazards) if (!known.has(h.id)) { known.add(h.id); sides.push(Math.sign(h.vx)); }
      const coming = f.hazards.filter((h) => h.vx > 0 ? h.rect.x < f.player.x + P.w / 2 : h.rect.x + h.rect.w > f.player.x - P.w / 2);
      assert.ok(coming.length <= 1);
      sawCopy = sawCopy || !!f.clone;
      f.player.iframes = 1;
      step(f, NONE);
    }
    assert.deepEqual(sides, [-1, 1, -1, 1]);
    assert.ok(sawCopy);
    assert.equal(f.clone, undefined);
  }
});

test("first use warns slower with a hint of at most 5 words; bar 2 only", () => {
  for (const attack of ["rhythm", "delegate"] as const) {
    const f = bar2(2, 1);
    startAttack(f, attack);
    assert.ok(f.boss.warn! >= FIRST_WARN);
    assert.ok(hintFor(f)!.text.split(/\s+/).length <= 5);
  }
  const met = new Set<string>();
  const one = createFight(setupFor({ food: 1, strength: 1, focus: 1 }, "common", { lies: 3 }));
  for (let i = 0; i < 300; i++) met.add(pickVaried(one).attack);
  assert.ok(!met.has("rhythm") && !met.has("delegate"));
  const two = bar2(1, 1);
  for (let i = 0; i < 300; i++) met.add(pickVaried(two).attack);
  assert.ok(met.has("rhythm") && met.has("delegate"));
});

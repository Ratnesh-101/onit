import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA, BOSS, DAMAGE_BY_STRENGTH, HZ, P, WEAPONS } from "../lib/boss/contract.ts";
import type { Fight, FightSetup, Hazard, Input, Rarity, Stats } from "../lib/boss/contract.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";
import { FLAGS } from "../lib/flags.ts";
import { createFight, resolveTruth, step, withCheckpoint } from "../lib/boss/engine.ts";
import { isParryable, judge, PARRY, reverseHazard } from "../lib/boss/parry.ts";
import { after, before, createCoach, press } from "../lib/boss/coach.ts";
import type { Memory } from "../lib/boss/coach.ts";
import { tourSetup } from "../lib/tour/tour.ts";
import { Seeing } from "../scripts/reaction.ts";
import { playFight, setupFor, TYPING_S } from "../scripts/bossbot.ts";

const DT = 1 / HZ;
const NONE: Input = {
  left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false,
};

test("B1 flags and starting numbers match contract", () => {
  assert.equal(FLAGS.PARRY_ON, true);
  assert.equal(FLAGS.BOSS_VOICE, false);
  assert.equal(BOSS_FLAGS.TWO_BARS, false);
  assert.equal(BOSS_FLAGS.ULTIMATE, false);

  assert.equal(P.slashEvery, 0.40);
  assert.deepEqual([...DAMAGE_BY_STRENGTH], [1.4, 1.6, 1.8]);
  assert.equal(WEAPONS.legendary.mult, 1.2);
  assert.equal(WEAPONS.mythical.mult, 1.3);
  assert.equal(P.minHitDamage, 1.3);
  assert.equal(P.waveDamage, 2);
  assert.equal(BOSS.baseHp, 250);
  assert.equal(BOSS.hpPerLie, 20);
  assert.equal(BOSS.hpByWeapon.legendary, 100);
  assert.equal(BOSS.hpByWeapon.mythical, 130);
});

test("B1 parry windows: perfect 0..0.10s, normal 0.10..0.20s, late -0.05..0s, else slash; mashing never parries", () => {
  assert.equal(judge(0.0, 1.0, true, false), "perfect");
  assert.equal(judge(0.05, 1.0, true, false), "perfect");
  assert.equal(judge(0.10, 1.0, true, false), "perfect");
  assert.equal(judge(0.11, 1.0, true, false), "parry");
  assert.equal(judge(0.20, 1.0, true, false), "parry");
  assert.equal(judge(-0.01, 1.0, true, false), "parry");
  assert.equal(judge(-0.05, 1.0, true, false), "parry");
  assert.equal(judge(0.21, 1.0, true, false), "slash");
  assert.equal(judge(-0.06, 1.0, true, false), "slash");

  // Mashing within 0.40s never parries
  assert.equal(judge(0.05, 0.39, true, false), "slash");
  assert.equal(judge(0.15, 0.10, true, false), "slash");
  assert.equal(judge(0.05, 0.40, true, false), "perfect");
});

test("B1 per-attack parry behaviour & non-parryable slam/column", () => {
  const mk = (kind: Hazard["kind"], vx: number, x = 260): Hazard => ({
    id: 1, kind, rect: { x, y: ARENA.floorY - 40, w: 40, h: 40 }, vx, vy: 0, warn: 0, life: 4, text: "on it",
  });

  // Excuse hits boss back
  const exc = reverseHazard(mk("excuse", -300, 260), "perfect", { x: 760, phase: "idle" }, "fight");
  assert.ok(exc.hazard.reflected && exc.hazard.vx > 0 && exc.damage > 0);

  // Shockwave hits boss only if on that side
  const waveToward = reverseHazard(mk("shockwave", -240, 260), "parry", { x: 760, phase: "idle" }, "fight");
  assert.ok(waveToward.hazard.vx > 0 && waveToward.damage > 0);
  const waveAway = reverseHazard(mk("shockwave", 240, 260), "parry", { x: 760, phase: "idle" }, "fight");
  assert.ok(waveAway.hazard.vx < 0 && waveAway.damage === 0);

  // Clock hand vanishes (0 dmg, short life)
  const hand = reverseHazard(mk("hand", -300, 260), "perfect", { x: 760, phase: "idle" }, "fight");
  assert.equal(hand.damage, 0);
  assert.ok(hand.hazard.life <= 0.4);

  // Slam & column not parryable
  assert.equal(isParryable(mk("slam", 0, 260)), false);
  assert.equal(isParryable(mk("column", 0, 260)), false);
});

test("B1 story boss unchanged: one bar, 50 HP, no last move, never blocked by parry lesson", () => {
  const s = tourSetup({ id: "l1", personId: "iyer", quote: "on it", question: "Done?", fact: "0%" });
  assert.equal(s.basic, true);
  assert.equal(s.bossHp, 50);
  const f = createFight(s);
  assert.equal(f.boss.maxHp, 50);
  assert.equal(f.boss.bar, 1);
  assert.equal(f.down, undefined);
  assert.equal(f.ult, undefined);

  // Coach in story mode never schedules parry lesson
  const mem: Memory = { done: { move: true, hit: true, text: true }, shown: {} };
  const c = createCoach(f, { story: true, mem, save: () => {} });
  before(c, f);
  assert.equal(f.coach, undefined);
});

test("B1 coach parry lesson: slows until slash, once per player, harmless/ends after 4s", () => {
  const mem: Memory = { done: { move: true, hit: true, text: true, duck: true, away: true, jump: true }, shown: {} };
  const f = createFight(setupFor({ food: 1, strength: 1, focus: 1 }, "rare", { lies: 1, seed: 1 }));
  let saved: Memory | null = null;
  const c = createCoach(f, { mem, save: (m) => { saved = m; } });

  // Wait for parry lesson to become active
  for (let i = 0; i < 600 && !c.active; i++) {
    before(c, f);
    step(f, NONE, DT * c.scale);
    after(c, f, DT);
    f.events.length = 0;
  }
  assert.equal(c.active?.lesson, "parry");

  // Advance 4.1 real seconds without pressing key -> harmless and ends
  for (let i = 0; i < Math.ceil(4.1 * HZ) && c.active; i++) {
    before(c, f);
    step(f, NONE, DT * c.scale);
    after(c, f, DT);
    f.events.length = 0;
  }
  assert.equal(c.active, null);
  assert.equal(c.scale, 1);
  assert.equal(f.player.hearts, f.player.maxHearts);

  // Second encounter: pressing slash completes & saves done.parry = true
  for (let i = 0; i < 600 && !c.active; i++) {
    before(c, f);
    step(f, NONE, DT * c.scale);
    after(c, f, DT);
    f.events.length = 0;
  }
  assert.equal(c.active?.lesson, "parry");
  assert.equal(press(c, f, "slash"), true);
  assert.equal(c.active, null);
  assert.equal((saved as Memory | null)?.done.parry, true);
});

function runHumanBot(stats: Stats, weapon: Rarity, lies: number, seed: number, parrySkill: number) {
  const reaction = 0.20 + ((seed - 1) % 11) * 0.01; // 0.20s .. 0.30s
  const base = setupFor(stats, weapon, { lies, seed });
  let cur: FightSetup = base;
  let f = createFight(cur);
  const eyes = new Seeing(reaction);
  let frames = 0;
  let truths = 0;
  let deaths = 0;

  while (frames < 400 * HZ) {
    if (f.mode === "won") {
      return { won: deaths < 3, deaths, totalSeconds: frames / HZ + truths * TYPING_S };
    }
    if (f.mode === "truth") {
      truths++;
      resolveTruth(f, true);
      f.events.length = 0;
      continue;
    }
    if (f.mode === "dead") {
      deaths++;
      if (deaths >= 3) {
        return { won: false, deaths, totalSeconds: frames / HZ + truths * TYPING_S };
      }
      cur = withCheckpoint({ ...base, chaiBonus: Math.min(2, Math.floor(deaths / 2)) }, f.boss);
      f = createFight(cur);
      eyes.reaction = reaction;
      frames += 2 * HZ;
      continue;
    }
    // Mistakes: every ~20s (or on specific frames) drop input for 1 tick or mistime
    const mistake = parrySkill > 0 && (frames % 97 === 0);
    const inp = mistake ? NONE : eyes.input(f, false, parrySkill);
    step(f, inp, DT);
    frames++;
    f.events.length = 0;
  }
  return { won: false, deaths, totalSeconds: frames / HZ + truths * TYPING_S };
}

test("B1 100-fight human bot & dodge-only bot & expert length gates", () => {
  const builds: { name: string; stats: Stats; weapon: Rarity; lies: number; len: [number, number]; winMin: number }[] = [
    { name: "strong", stats: { food: 2, strength: 2, focus: 2 }, weapon: "mythical", lies: 0, len: [75, 110], winMin: 0.95 },
    { name: "average", stats: { food: 1, strength: 1, focus: 1 }, weapon: "rare", lies: 2, len: [110, 150], winMin: 0.85 },
    { name: "weak", stats: { food: 0, strength: 0, focus: 0 }, weapon: "common", lies: 3, len: [130, 180], winMin: 0.70 },
  ];

  console.log("\n=== B1 BOT TABLE (100 fights/build, 0.20-0.30s reaction + mistakes) ===");
  for (const b of builds) {
    const results = Array.from({ length: 100 }, (_, i) => runHumanBot(b.stats, b.weapon, b.lies, i + 1, 0.65));
    const wins = results.filter((r) => r.won).length;
    const wonTimes = results.filter((r) => r.won).map((r) => r.totalSeconds);
    const mean = wonTimes.reduce((a, x) => a + x, 0) / wonTimes.length;
    const min = Math.min(...wonTimes);
    const max = Math.max(...wonTimes);
    const dodgeWin = Array.from({ length: 5 }, (_, i) => runHumanBot(b.stats, b.weapon, b.lies, i + 1, 0)).some((r) => r.won);
    console.log(`${b.name.padEnd(8)} win3=${wins}/100 (${wins}%)  mean=${mean.toFixed(1)}s  min=${min.toFixed(1)}s  max=${max.toFixed(1)}s  dodgeOnlyWin=${dodgeWin}`);
    assert.ok(wins / 100 >= b.winMin, `${b.name} win rate ${wins}% < ${b.winMin * 100}%`);
    assert.ok(dodgeWin, `${b.name} dodge-only bot did not win`);
    assert.ok(mean >= b.len[0] && mean <= b.len[1], `${b.name} mean ${mean.toFixed(1)}s outside [${b.len[0]}, ${b.len[1]}]`);
  }

  // Expert with best build never under 60s
  const expert = Array.from({ length: 5 }, (_, i) => playFight(setupFor({ food: 2, strength: 2, focus: 2 }, "mythical", { lies: 0, seed: i + 1 })));
  const expertMin = Math.min(...expert.map((r) => r.totalSeconds));
  console.log(`expert strong min=${expertMin.toFixed(1)}s`);
  assert.ok(expertMin >= 60, `expert strong min ${expertMin.toFixed(1)}s < 60s`);
});

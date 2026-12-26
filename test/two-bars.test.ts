// Two health bars: the break, truth break 1 and 2, checkpoints and the flag.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOSS, HZ, TWO } from "../lib/boss/contract.ts";
import type { Fight, FightSetup, Hazard, Input } from "../lib/boss/contract.ts";
import { createFight, resolveTruth, step, withCheckpoint } from "../lib/boss/engine.ts";
import { phaseOf, tierParams, twoBars } from "../lib/boss/ai.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";
import { statusLine } from "../lib/boss/status.ts";
import { setupFor } from "../scripts/bossbot.ts";
import { Seeing } from "../scripts/reaction.ts";
import { FLAGS } from "../lib/flags.ts";

BOSS_FLAGS.TWO_BARS = true;
BOSS_FLAGS.ULTIMATE = false; // bar 2 ends in the kneel here; the final attack is in ultimate.test.ts

const NONE: Input = { left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false };
const base = (lies = 2, extra: Partial<FightSetup> = {}): FightSetup =>
  ({ ...setupFor({ food: 1, strength: 1, focus: 1 }, "rare", { lies }), ...extra });
const TOTAL = Math.round((BOSS.baseHp + 2 * BOSS.hpPerLie + BOSS.hpByWeapon.rare) * TWO.hp);
const BAR1 = Math.round(TOTAL * TWO.bar1);
const BAR2 = TOTAL - BAR1;

function run(f: Fight, seconds: number, input: Input = NONE): string[] {
  const seen: string[] = [];
  for (let i = 0; i < Math.round(seconds * HZ) && f.mode === "fight"; i++) {
    step(f, input);
    for (const e of f.events) seen.push(e.type === "beat" ? e.beat : e.type);
  }
  return seen;
}
// stand in reach and slash once
function slash(f: Fight): void {
  f.player.x = f.boss.x - 100; f.player.face = 1; f.player.slashCd = 0; f.freeze = 0; f.lastJAt = -Infinity;
  step(f, { ...NONE, slash: true });
}
const hz = (over: Partial<Hazard>): Hazard => ({
  id: 999, kind: "excuse", rect: { x: 700, y: 400, w: 88, h: 30 }, vx: 300, vy: 0, warn: 0, life: 4, ...over,
});
function toBreak(f: Fight): void {
  f.boss.hp = 1;
  slash(f);
}
function toBar2(f: Fight, ok: boolean): void {
  toBreak(f);
  run(f, TWO.slowS + 0.1);
  assert.equal(f.mode, "truth");
  resolveTruth(f, ok);
  run(f, 3.2);
}

test("the two bars split the total 45 / 55", () => {
  const f = createFight(base());
  assert.ok(twoBars(f));
  assert.deepEqual([f.boss.bar, f.boss.hp, f.boss.maxHp, f.boss.total], [1, BAR1, BAR1, TOTAL]);
});

test("bar 1 ends by slash: break, no win, nothing carries over", () => {
  const f = createFight(base());
  f.hazards.push(hz({}));
  f.waves.push({ rect: { x: 100, y: 390, w: 40, h: 24 }, vx: 520, life: 1, hit: false });
  toBreak(f);
  assert.equal(f.boss.phase, "down");
  assert.equal(f.mode, "fight");
  assert.equal(f.hazards.length + f.waves.length, 0);
  assert.ok(f.events.some((e) => e.type === "break"));
  assert.match(statusLine(f), /He is kneeling\. Wait\./);
});

test("bar 1 ends by wave, reversed attack and during the smile break", () => {
  const wave = createFight(base());
  wave.boss.hp = 1;
  wave.waves.push({ rect: { x: wave.boss.x - 20, y: 390, w: 40, h: 24 }, vx: 520, life: 1, hit: false });
  step(wave, NONE);
  assert.equal(wave.boss.phase, "down");

  const rev = createFight(base());
  rev.boss.hp = 1;
  rev.hazards.push(hz({ reflected: true, parryDamage: 6, rect: { x: rev.boss.x - 40, y: 300, w: 88, h: 30 } }), hz({ id: 1000, rect: { x: 100, y: 400, w: 88, h: 30 } }));
  step(rev, NONE);
  assert.equal(rev.boss.phase, "down");
  assert.equal(rev.hazards.length, 0);

  const smile = createFight(base());
  smile.boss.hp = 1;
  smile.smile = { ...smile.smile!, crackTimer: 2, value: 100 };
  slash(smile);
  assert.equal(smile.boss.phase, "down");
  assert.equal(smile.smile!.value, 0);
  assert.equal(smile.smile!.crackTimer, 0);
});

test("no damage and no attack during the whole break; hits sound dull", () => {
  const f = createFight(base());
  toBreak(f);
  let dull = 0;
  const hearts = f.player.hearts;
  for (let i = 0; i < 5 * HZ; i++) {
    if (f.mode === "truth") resolveTruth(f, false);
    if (f.boss.phase !== "down") break;
    f.player.x = f.boss.x - 100; f.player.face = 1;
    step(f, { ...NONE, slash: i % 6 === 0 });
    dull += f.events.filter((e) => e.type === "dull").length;
    assert.ok(!f.events.some((e) => e.type === "warn" || e.type === "hit" || e.type === "win"));
    assert.equal(f.hazards.length, 0);
  }
  assert.ok(dull > 3);
  assert.equal(f.player.hearts, Math.min(f.player.maxHearts, Math.max(hearts, 3)));
  assert.equal(f.smile!.value, 0);
});

test("beats in order, then a normal warning before the first attack", () => {
  const f = createFight(base());
  toBreak(f);
  run(f, TWO.slowS + 0.1);
  assert.equal(f.truthIndex, 0);
  resolveTruth(f, true);
  const times: Record<string, number> = {};
  let t = 0;
  while (f.boss.phase === "down") {
    step(f, NONE);
    t += 1 / HZ;
    for (const e of f.events) if (e.type === "beat") times[e.beat] = t;
  }
  for (const [beat, at] of Object.entries(TWO.beats)) assert.ok(Math.abs(times[beat] - at) < 0.04, `${beat} at ${times[beat]}`);
  let gap = 0;
  while (f.boss.phase === "idle") { step(f, NONE); gap += 1 / HZ; }
  assert.equal(f.boss.phase, "warn");
  assert.ok(Math.abs(gap - 0.6) < 0.05, `gap ${gap}`);
  assert.ok(f.boss.t >= 0.65);
});

test("accepted truth refills to 85%, excuse or timeout to 100%, and no heal or damage", () => {
  for (const [ok, frac] of [[true, TWO.accepted], [false, 1]] as const) {
    const f = createFight(base());
    f.player.hearts = 2;
    toBar2(f, ok);
    assert.deepEqual([f.boss.bar, f.boss.maxHp, f.boss.hp, f.player.hearts], [2, BAR2, Math.ceil(BAR2 * frac), 3]);
    assert.match(statusLine(f), /Boss HP/);
  }
  const none = createFight(base(0));
  toBreak(none);
  run(none, 0.4);
  assert.equal(none.truthIndex, -1);
});

test("retries cut the sequence to 1.2 s", () => {
  const f = createFight(base(2, { seenBreak: true }));
  toBreak(f);
  run(f, 0.4);
  resolveTruth(f, true);
  run(f, TWO.retryS + 0.05);
  assert.equal(f.boss.phase, "idle");
  assert.equal(f.boss.bar, 2);
});

test("truth break 2 at 40% of bar 2, once; bar 2 at 0 is the ending", () => {
  const f = createFight(base());
  toBar2(f, true);
  f.boss.hp = Math.floor(f.boss.maxHp * 0.4);
  step(f, NONE);
  assert.equal(f.mode, "truth");
  assert.equal(f.truthIndex, 1);
  resolveTruth(f, false);
  assert.equal(phaseOf(f), 3); // the heal does not drop him back
  run(f, 2);
  assert.equal(f.mode, "fight");
  f.boss.hp = 1; f.boss.phase = "idle"; f.hazards.length = 0;
  slash(f);
  assert.equal(f.boss.phase, "kneel");
  f.freeze = 0; f.player.slashCd = 0;
  step(f, { ...NONE, slash: true });
  assert.equal(f.mode, "won");
});

test("speeds and gaps: bar 1 learns him, bar 2 is faster", () => {
  const f = createFight(base());
  assert.deepEqual([tierParams(f).speed, tierParams(f).gap, tierParams(f).comboP], [1, 1.1, 0]);
  f.boss.hp = 1;
  assert.deepEqual([tierParams(f).speed, tierParams(f).comboP], [1, 0]);
  const g = createFight(base(2, { bar: 2 }));
  assert.deepEqual([tierParams(g).speed, tierParams(g).gap], [1.2, 0.6]);
  g.boss.hp = g.boss.maxHp * 0.39;
  assert.deepEqual([tierParams(g).speed, tierParams(g).gap], [1.3, 0.45]);
});

test("bar 2 is fair: a player who sees 0.25 s late and only dodges is never hurt, 200 seeds, both speeds, parry on", () => {
  assert.equal(FLAGS.PARRY_ON, true);
  const failed: string[] = [];
  let overlaps = 0, attacks = 0;
  for (const low of [false, true]) {
    for (let seed = 1; seed <= 200; seed++) {
      const focus = (seed % 3) as 0 | 1 | 2;
      const f = createFight({ ...setupFor({ food: 1, strength: 0, focus }, "common", { lies: 3, seed }), bar: 2 });
      f.boss.hp = f.boss.maxHp * (low ? 0.3 : 0.9);
      f.boss.truthDone = low ? 2 : 1;
      const eyes = new Seeing();
      for (let i = 0; i < 60 * HZ; i++) {
        const was = f.boss.attack, before = f.hazards.length;
        step(f, { ...eyes.input(f), slash: false, chai: false });
        if (f.events.some((e) => e.type === "warn")) { attacks++; if (before > 0) overlaps++; }
        if (f.player.hearts < f.player.maxHearts) {
          failed.push(`low ${low} focus ${focus} seed ${seed} at ${f.time.toFixed(2)}: ${was}:${f.boss.variant}`);
          break;
        }
      }
    }
  }
  assert.ok(attacks > 3000 && overlaps > 0, `${attacks} attacks, ${overlaps} with an old one still leaving`);
  assert.deepEqual(failed, []);
});

test("checkpoints: bar 1, bar 2 at its starting health, 40% after truth break 2", () => {
  const one = createFight(base());
  one.boss.hp = 3;
  const r1 = createFight(withCheckpoint(one.setup, one.boss));
  assert.deepEqual([r1.boss.bar, r1.boss.hp], [1, BAR1]);
  for (const ok of [true, false]) {
    const f = createFight(base());
    toBar2(f, ok);
    const start = f.boss.hp;
    f.boss.hp -= 20;
    const again = createFight(withCheckpoint(f.setup, f.boss));
    assert.deepEqual([again.boss.bar, again.boss.hp, again.boss.truthDone], [2, start, 1]);
    again.boss.hp = 10; again.boss.truthDone = 2;
    const after = createFight(withCheckpoint(again.setup, again.boss));
    assert.deepEqual([after.boss.bar, after.boss.hp, after.boss.truthDone], [2, Math.ceil(BAR2 * 0.4), 2]);
  }
});

test("startHp (&hp=5) sets the current bar only", () => {
  const f = createFight(base(2, { startHp: 5 }));
  assert.deepEqual([f.boss.hp, f.boss.maxHp], [5, BAR1]);
});

test("flag off and the story are the old single bar", () => {
  const story = createFight(base(1, { basic: true, bossHp: 50 }));
  assert.deepEqual([twoBars(story), story.boss.hp, story.boss.maxHp], [false, 50, 50]);
  BOSS_FLAGS.TWO_BARS = false;
  const f = createFight(base());
  assert.equal(f.boss.hp, BOSS.baseHp + 2 * BOSS.hpPerLie + BOSS.hpByWeapon.rare);
  f.boss.hp = 1;
  slash(f);
  assert.equal(f.boss.phase, "kneel");
  BOSS_FLAGS.TWO_BARS = true;
});

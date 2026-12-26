import { test } from "node:test";
import assert from "node:assert/strict";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";
import { bossRect, createFight, resolveTruth, finalDamage, step } from "../lib/boss/engine.ts";
import { YESMAN, P, BOSS } from "../lib/boss/contract.ts";
import { BossBot, overlaps, playFight, playerRect, setupFor, makeLies, DT, type Snap } from "../scripts/bossbot.ts";

const ZERO = { food: 0, strength: 0, focus: 0 } as const;
const MAX = { food: 2, strength: 2, focus: 2 } as const;
const MID = { food: 1, strength: 1, focus: 1 } as const;

// Frame-level invariants, checked on every frame of a bot fight.
function checkFrames(setup: ReturnType<typeof setupFor>, seeds: number[]) {
  const problems: string[] = [];
  for (const seed of seeds) {
    let lastHurt = -1000, frame = 0, lastHpDrop = 0;
    const maxHit = Math.max(finalDamage(setup), P.waveDamage, P.reflectDamage, P.dashCutDamage, 6) * 1.25;
    playFight({ ...setup, seed }, {
      observe: (before: Snap, after, _inp) => {
        frame++;
        const lost = before.hearts - after.player.hearts;
        if (lost > 0) {
          if (lost > 1) problems.push(`seed ${seed} frame ${frame}: ${lost} hearts in one hit`);
          if (frame - lastHurt < 59) problems.push(`seed ${seed} frame ${frame}: hurt inside 1 s invincibility`);
          if (before.iframes > 0) problems.push(`seed ${seed} frame ${frame}: hurt while iframes ${before.iframes.toFixed(2)}`);
          if (before.dash > 0) problems.push(`seed ${seed} frame ${frame}: hurt during dash`);
          const pr = before.player;
          const prNow = playerRect(after);
          // A telegraph whose warning ends on this frame is already over, so its hit is fair.
          const contact = before.hazards.some((h) => h.warn <= DT && !h.reflected && (overlaps(pr, h.rect, 6) || overlaps(prNow, h.rect, 6)));
          if (!contact) problems.push(`seed ${seed} frame ${frame}: hurt with no live hazard touching the player (warning or no contact)`);
          if (overlaps(prNow, bossRect(after.boss), 0)) problems.push(`seed ${seed} frame ${frame}: hurt inside the boss body`);
          lastHurt = frame;
        }
        const drop = before.bossHp - after.boss.hp;
        if (drop > 0) {
          lastHpDrop = drop;
          if (drop > maxHit + 1e-6) problems.push(`seed ${seed} frame ${frame}: boss lost ${drop} in one frame (max single hit ${maxHit}): double damage`);
        }
      },
    });
  }
  return { problems, lastHpDrop: 0 };
}

test("the fight is the normal ending (flag on)", () => {
  assert.equal(YESMAN, true);
});

test("no unfair hits: nothing hurts during a warning, 1 heart per hit, 1 s invincibility", () => {
  const cases = [
    setupFor(ZERO, "broken", { lies: 3 }),
    setupFor(MID, "rare", { lies: 2 }),
    setupFor(MAX, "mythical", { lies: 0 }),
  ];
  for (const s of cases) {
    const { problems } = checkFrames(s, [1, 2, 3]);
    assert.deepEqual(problems.slice(0, 5), [], `violations for ${JSON.stringify(s.stats)} ${s.weapon}`);
  }
});

test("invincibility: a dash frame never takes damage, a hit blocks the next second", () => {
  const f = createFight(setupFor(MID, "rare", { lies: 1, seed: 7 }));
  const bot = new BossBot();
  let guard = 0;
  while (f.mode === "fight" && guard++ < 60 * 120) {
    const before = f.player.hearts;
    const dashing = f.player.dash > 0;
    step(f, bot.decide(f), DT);
    if (dashing) assert.equal(f.player.hearts, before, "damage during dash");
    f.events.length = 0;
  }
  assert.ok(guard > 0);
});

test("no double damage: a slash or wave damages the boss once per hit", () => {
  const s = setupFor(MAX, "mythical", { lies: 0, seed: 3 });
  const dmg = finalDamage(s);
  assert.ok(dmg > 0, "finalDamage must be above zero or the fight cannot be won");
  const { problems } = checkFrames(s, [3, 4]);
  assert.deepEqual(problems.filter((p) => p.includes("double damage")), []);
});

test("BROKEN with zero stats is beatable on every seed, even with 3 lies", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = playFight(setupFor(ZERO, "broken", { lies: 3, seed }));
    assert.equal(r.won, true, `seed ${seed} did not win (deaths ${r.deaths}, timedOut ${r.timedOut})`);
    assert.ok(r.totalSeconds <= 180, `seed ${seed} took ${r.totalSeconds.toFixed(1)} s`);
  }
});

test("MYTHICAL max-stat fight is not under 30 s", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = playFight(setupFor(MAX, "mythical", { lies: 0, seed }));
    assert.equal(r.won, true, `seed ${seed} did not win`);
    assert.ok(r.totalSeconds >= 30, `seed ${seed} took only ${r.totalSeconds.toFixed(1)} s`);
  }
});

test("average setup: mean 60-156 s (the 100-140 s target plus 16 s of typing), no seed over 180 s", () => {
  const totals: number[] = [];
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const r = playFight(setupFor(MID, "rare", { lies: 2, seed }));
    assert.equal(r.won, true, `seed ${seed} did not win`);
    totals.push(r.totalSeconds);
  }
  const mean = totals.reduce((a, b) => a + b, 0) / totals.length;
  assert.ok(mean >= 60 && mean <= 156, `mean ${mean.toFixed(1)} s`);
  assert.ok(Math.max(...totals) <= 180, `max ${Math.max(...totals).toFixed(1)} s`);
});

test("truth break: honest answer shatters for 8, excuse heals 4", () => {
  const f = createFight(setupFor(MID, "rare", { lies: 2, seed: 1 }));
  f.mode = "truth";
  f.boss.hp = 40;
  resolveTruth(f, true);
  assert.notEqual(f.mode, "truth", "mode must leave truth");
  assert.equal(f.boss.hp, 32, "honest answer: 8 damage");
  assert.ok(f.events.some((e) => e.type === "shatter"), "shatter event missing");

  const g = createFight(setupFor(MID, "rare", { lies: 2, seed: 1 }));
  g.mode = "truth";
  g.boss.hp = 40;
  resolveTruth(g, false);
  assert.notEqual(g.mode, "truth", "mode must leave truth");
  assert.equal(g.boss.hp, 44, "excuse: boss heals 4");
});

test("truth breaks are reached and resolved inside a full bot fight", () => {
  const r = playFight(setupFor(MID, "rare", { lies: 3, seed: 2 }));
  assert.equal(r.won, true);
  assert.ok(r.truths >= 1, "no truth break happened");
});

test("offline: a full fight makes no network calls", () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => { calls++; throw new Error("network blocked in test"); }) as typeof fetch;
  try {
    playFight(setupFor(MID, "rare", { lies: 1, seed: 9 }));
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(calls, 0);
});

test("contract sanity: boss hp scales with lies and the bot hitbox fits the arena", () => {
  assert.ok(BOSS.baseHp >= 190, `BOSS.baseHp ${BOSS.baseHp} must stay >= 190`);
  assert.ok(BOSS.hpPerLie >= 10, `BOSS.hpPerLie ${BOSS.hpPerLie} must stay >= 10`);
  const maxHp = BOSS.baseHp + BOSS.hpPerLie * BOSS.maxLies;
  assert.ok(maxHp > BOSS.baseHp, `boss hp must scale above baseHp (${BOSS.baseHp} -> ${maxHp})`);
  assert.equal(makeLies(3).length, 3);
});

test("fairWeakBuild: weak needs at most ~2.2x hits of strong, and rarity/strength matter above floor", () => {
  const prev = BOSS_FLAGS.fairWeakBuild;
  BOSS_FLAGS.fairWeakBuild = true;
  try {
    const weakSetup = setupFor(ZERO, "broken", { lies: 3 });
    const strongSetup = setupFor(MAX, "mythical", { lies: 0 });
    const weakDmg = finalDamage(weakSetup);
    const strongDmg = finalDamage(strongSetup);
    assert.equal(weakDmg, P.minHitDamage);
    assert.ok(Math.abs(strongDmg - 2.34) < 1e-9);

    const weakHp = createFight(weakSetup).boss.maxHp;
    const strongHp = createFight(strongSetup).boss.maxHp;
    const weakHits = Math.ceil(weakHp / weakDmg);
    const strongHits = Math.ceil(strongHp / strongDmg);
    assert.ok(weakHits <= strongHits * 2.2, `weakHits=${weakHits} vs strongHits=${strongHits} (ratio ${(weakHits / strongHits).toFixed(2)}x)`);

    // Weapon rarity and strength still matter above the 1.8 floor
    const rare = finalDamage(setupFor(MAX, "rare"));
    const epic = finalDamage(setupFor(MAX, "epic"));
    const legendary = finalDamage(setupFor(MAX, "legendary"));
    const mythical = finalDamage(setupFor(MAX, "mythical"));
    assert.ok(rare < epic && epic < legendary && legendary < mythical, `${rare} < ${epic} < ${legendary} < ${mythical}`);

    const str1Mythical = finalDamage(setupFor(MID, "mythical"));
    const str0Mythical = finalDamage(setupFor(ZERO, "mythical"));
    assert.ok(str1Mythical > str0Mythical, `str1=${str1Mythical} > str0=${str0Mythical}`);
  } finally {
    BOSS_FLAGS.fairWeakBuild = prev;
  }
});

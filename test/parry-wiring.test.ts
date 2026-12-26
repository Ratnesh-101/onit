import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA, BOSS, HZ, P } from "../lib/boss/contract.ts";
import type { FightSetup, Hazard, Input } from "../lib/boss/contract.ts";
import { createFight, resolveTruth, step } from "../lib/boss/engine.ts";
import { PARRY, pickParryTarget, timeToHit } from "../lib/boss/parry.ts";
import { tierParams } from "../lib/boss/ai.ts";
import { FLAGS } from "../lib/flags.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";

BOSS_FLAGS.TWO_BARS = false; // this file pins the single-bar fight; two bars are in two-bars.test.ts

const DT = 1 / HZ;
const NONE: Input = {
  left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false,
};

function setup(over: Partial<FightSetup> = {}): FightSetup {
  return {
    stats: { food: 1, strength: 1, focus: 1 },
    weapon: "rare",
    lies: [
      { id: "l1", personId: "iyer", quote: "I'm in class", question: "Where?", fact: "Cafe" },
      { id: "l2", personId: "kavya", quote: "On it", question: "Progress?", fact: "0%" },
    ],
    cracks: 0,
    chaiBonus: 0,
    seed: 1,
    ...over,
  };
}

function makeHazard(kind: Hazard["kind"], opts: Partial<Hazard> = {}): Hazard {
  return {
    id: 900,
    kind,
    rect: { x: 260, y: ARENA.floorY - 30, w: 60, h: 30 },
    vx: -300,
    vy: 0,
    warn: 0,
    life: 4,
    ...opts,
  };
}

test("Section 8: mashing J every 0.1s for 60s parries <10% of attacks; calm press parries 100%", () => {
  const prev = FLAGS.PARRY_ON;
  FLAGS.PARRY_ON = true;
  try {
    let parries = 0;
    let totalParryable = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const f = createFight(setup({ seed }));
      const seenIds = new Set<number>();
      for (let frame = 0; frame < 60 * HZ; frame++) {
        if (f.mode === "truth") { resolveTruth(f, true); continue; }
        if (f.mode !== "fight") break;
        for (const h of f.hazards) {
          if (!h.reflected && (h.kind === "excuse" || h.kind === "shockwave" || h.kind === "hand")) {
            seenIds.add(h.id);
          }
        }
        const mash = frame % 6 === 0;
        step(f, { ...NONE, slash: mash }, DT);
        parries += f.events.filter((e) => e.type === "parry").length;
      }
      totalParryable += seenIds.size;
    }
    assert.ok(totalParryable > 100, `expected many parryable hazards, got ${totalParryable}`);
    assert.ok(parries / totalParryable < 0.10, `mash parry rate ${(parries / totalParryable).toFixed(3)} >= 0.10`);

    // Calm press at the right time parries 100%
    let calmAttempts = 0;
    let calmParries = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const f = createFight(setup({ seed }));
      f.boss.phase = "idle";
      f.boss.t = 999;
      const h = makeHazard("excuse", { rect: { x: 200 + P.w / 2 + 120, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 });
      f.hazards.push(h);
      calmAttempts++;
      for (let frame = 0; frame < 60; frame++) {
        const target = pickParryTarget(
          { x: f.player.x - P.w / 2, y: f.player.y - P.h, w: P.w, h: P.h },
          f.player.x, f.player.face, f.hazards, DT,
        );
        const press = !!target && target.timeToHit <= PARRY.perfect;
        step(f, { ...NONE, slash: press }, DT);
        if (f.events.some((e) => e.type === "parry")) { calmParries++; break; }
      }
    }
    assert.equal(calmParries, calmAttempts);
  } finally {
    FLAGS.PARRY_ON = prev;
  }
});

test("Section 8: facing, behind, air, duck, dash, next to boss, and 30 fps", () => {
  const prev = FLAGS.PARRY_ON;
  FLAGS.PARRY_ON = true;
  try {
    // Facing away -> normal slash, not parry
    const f1 = createFight(setup());
    f1.boss.t = 999;
    f1.player.face = -1;
    f1.hazards.push(makeHazard("excuse", { rect: { x: 200 + P.w / 2 + 15, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 }));
    step(f1, { ...NONE, slash: true }, DT);
    assert.equal(f1.events.some((e) => e.type === "parry"), false);

    // Airborne parry
    const f2 = createFight(setup());
    f2.boss.t = 999;
    f2.player.y = ARENA.floorY - 40;
    f2.player.grounded = false;
    f2.hazards.push(makeHazard("excuse", { rect: { x: 200 + P.w / 2 + 15, y: ARENA.floorY - 70, w: 60, h: 30 }, vx: -300 }));
    step(f2, { ...NONE, slash: true }, DT);
    assert.equal(f2.events.some((e) => e.type === "parry"), true);

    // Ducking parry
    const f3 = createFight(setup());
    f3.boss.t = 999;
    f3.player.duck = true;
    f3.hazards.push(makeHazard("excuse", { rect: { x: 200 + P.w / 2 + 15, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 }));
    step(f3, { ...NONE, down: true, slash: true }, DT);
    assert.equal(f3.events.some((e) => e.type === "parry"), true);

    // Dashing never parries
    const f4 = createFight(setup());
    f4.boss.t = 999;
    f4.player.dash = 0.10;
    f4.hazards.push(makeHazard("excuse", { rect: { x: 200 + P.w / 2 + 15, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 }));
    step(f4, { ...NONE, slash: true }, DT);
    assert.equal(f4.events.some((e) => e.type === "parry"), false);

    // Next to boss still parries
    const f5 = createFight(setup());
    f5.boss.t = 999;
    f5.player.x = f5.boss.x - (BOSS.w + P.w) / 2;
    f5.hazards.push(makeHazard("shockwave", { rect: { x: f5.player.x + P.w / 2 + 12, y: ARENA.floorY - 56, w: 36, h: 56 }, vx: -240 }));
    step(f5, { ...NONE, slash: true }, DT);
    assert.equal(f5.events.some((e) => e.type === "parry"), true);

    // 30 fps (dt = 1/30)
    const f6 = createFight(setup());
    f6.boss.t = 999;
    f6.hazards.push(makeHazard("excuse", { rect: { x: 200 + P.w / 2 + 15, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 }));
    step(f6, { ...NONE, slash: true }, 1 / 30);
    assert.equal(f6.events.some((e) => e.type === "parry"), true);
  } finally {
    FLAGS.PARRY_ON = prev;
  }
});

test("Section 8: shockwave both boss sides, two close attacks, and late parry undo", () => {
  const prev = FLAGS.PARRY_ON;
  FLAGS.PARRY_ON = true;
  try {
    // Boss on right (side of reversed wave) -> takes 5 on perfect
    const fRight = createFight(setup());
    fRight.boss.t = 999;
    const hp0 = fRight.boss.hp;
    fRight.hazards.push(makeHazard("shockwave", { rect: { x: 200 + P.w / 2 + 10, y: ARENA.floorY - 56, w: 36, h: 56 }, vx: -240 }));
    step(fRight, { ...NONE, slash: true }, DT);
    assert.equal(fRight.events.some((e) => e.type === "parry" && e.outcome === "perfect"), true);
    for (let i = 0; i < 180; i++) step(fRight, NONE, DT);
    assert.equal(fRight.boss.hp, hp0 - 5);

    // Boss on left (opposite side of reversed wave) -> takes 0
    const fLeft = createFight(setup());
    fLeft.boss.t = 999;
    fLeft.boss.x = 120;
    fLeft.player.x = 400;
    fLeft.player.face = 1;
    const hpL = fLeft.boss.hp;
    fLeft.hazards.push(makeHazard("shockwave", { rect: { x: 400 + P.w / 2 + 10, y: ARENA.floorY - 56, w: 36, h: 56 }, vx: -240 }));
    step(fLeft, { ...NONE, slash: true }, DT);
    for (let i = 0; i < 180; i++) step(fLeft, NONE, DT);
    assert.equal(fLeft.boss.hp, hpL);

    // Two close attacks: parries the one landing first
    const fTwo = createFight(setup());
    fTwo.boss.t = 999;
    const hFirst = makeHazard("excuse", { id: 901, rect: { x: 200 + P.w / 2 + 10, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 });
    const hSecond = makeHazard("excuse", { id: 902, rect: { x: 200 + P.w / 2 + 45, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 });
    fTwo.hazards.push(hSecond, hFirst);
    step(fTwo, { ...NONE, slash: true }, DT);
    const reflected = fTwo.hazards.filter((h) => h.reflected);
    assert.equal(reflected.length, 1);
    assert.equal(reflected[0].id, 901);

    // Late parry within 0.05s undoes heart loss
    const fLate = createFight(setup());
    fLate.boss.t = 999;
    const hLate = makeHazard("excuse", { rect: { x: 200 + P.w / 2 - 2, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 });
    fLate.hazards.push(hLate);
    const hearts0 = fLate.player.hearts;
    step(fLate, NONE, DT);
    assert.equal(fLate.player.hearts, hearts0 - 1);
    step(fLate, { ...NONE, slash: true }, DT);
    assert.equal(fLate.player.hearts, hearts0);
    assert.equal(fLate.player.iframes, 0);
  } finally {
    FLAGS.PARRY_ON = prev;
  }
});

test("Section 4, 5, 6: smile bar, truth break same frame, harder boss tiers, new player rules, flag off", () => {
  const prev = FLAGS.PARRY_ON;
  FLAGS.PARRY_ON = true;
  try {
    // Smile crack -> 1.25x damage -> resets with 125 max
    const f = createFight(setup());
    f.boss.t = 999;
    for (let i = 0; i < 5; i++) {
      f.hazards.push(makeHazard("excuse", { id: 910 + i, rect: { x: 200 + P.w / 2 + 5, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 }));
      step(f, { ...NONE, slash: true }, DT);
      f.freeze = 0;
      for (let k = 0; k < 30; k++) step(f, NONE, DT);
    }
    assert.ok((f.smile?.crackTimer ?? 0) > 0, "smile should crack at 100");
    const hpBefore = f.boss.hp;
    f.player.x = f.boss.x - (BOSS.w + P.w) / 2;
    step(f, { ...NONE, slash: true }, DT);
    assert.ok(hpBefore - f.boss.hp > 1.5, "cracked smile applies 1.25x damage");

    // 90s story (basic: true): phase-1 numbers, smile inactive
    const fBasic = createFight(setup({ basic: true }));
    fBasic.boss.hp = fBasic.boss.maxHp * 0.1;
    assert.equal(tierParams(fBasic).speed, 1.0);
    assert.equal(tierParams(fBasic).comboP, 0);

    // 2 deaths -> 20% longer gaps; 4 deaths -> phase-1 numbers all fight
    const fD2 = createFight(setup({ deaths: 2 }));
    fD2.boss.hp = fD2.boss.maxHp * 0.5;
    assert.ok(Math.abs(tierParams(fD2).gap - 0.85 * 1.2) < 1e-6);

    const fD4 = createFight(setup({ deaths: 4 }));
    fD4.boss.hp = fD4.boss.maxHp * 0.1;
    assert.equal(tierParams(fD4).speed, 1.0);
    assert.ok(Math.abs(tierParams(fD4).gap - 1.1 * 1.2) < 1e-6);

    // Flag off: no parry
    FLAGS.PARRY_ON = false;
    const fOff = createFight(setup());
    fOff.boss.t = 999;
    fOff.hazards.push(makeHazard("excuse", { rect: { x: 200 + P.w / 2 + 10, y: ARENA.floorY - 30, w: 60, h: 30 }, vx: -300 }));
    step(fOff, { ...NONE, slash: true }, DT);
    assert.equal(fOff.events.some((e) => e.type === "parry"), false);
  } finally {
    FLAGS.PARRY_ON = prev;
  }
});

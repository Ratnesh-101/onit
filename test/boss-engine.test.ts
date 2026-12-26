import { test } from "node:test";
import assert from "node:assert/strict";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";
import { ARENA, BOSS, DAMAGE_BY_STRENGTH, P, WEAPONS } from "../lib/boss/contract.ts";
import type { Fight, FightSetup, Hazard, Input } from "../lib/boss/contract.ts";
import { checkpointHp, createFight, finalDamage, resolveTruth, step, withCheckpoint } from "../lib/boss/engine.ts";

BOSS_FLAGS.TWO_BARS = false; // this file pins the single-bar fight; two bars are in two-bars.test.ts

const DT = 1 / 60;
const none: Input = { left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false };
const hold = (over: Partial<Input> = {}): Input => ({ ...none, ...over });

function setup(over: Partial<FightSetup> = {}): FightSetup {
  return {
    stats: { food: 1, strength: 1, focus: 1 }, weapon: "common", lies: [], cracks: 0, chaiBonus: 0, seed: 7, ...over,
  };
}

function run(f: Fight, input: Input, seconds: number): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) step(f, input, DT);
}

// Keeps the boss far away and out of the way unless a test places it.
function clearBoss(f: Fight): void {
  f.boss.x = 900;
  f.boss.phase = "staggered";
}

function hazard(over: Partial<Hazard> & { rect: Hazard["rect"] }): Hazard {
  return { id: 1, kind: "excuse", vx: 0, vy: 0, warn: 0, life: 10, ...over } as Hazard;
}

test("createFight: hearts, chai and boss HP come from the setup", () => {
  const f = createFight(setup({ stats: { food: 2, strength: 0, focus: 0 }, chaiBonus: 2 }));
  assert.equal(f.player.maxHearts, 7); // 5 by food + 2 chai bonus
  assert.equal(f.player.hearts, 7);
  assert.equal(f.player.chai, 2);
  assert.equal(f.boss.maxHp, BOSS.baseHp);
  const lie = { id: "x", personId: "iyer" as const, quote: "q", question: "q", fact: "f" };
  const g = createFight(setup({ lies: [lie, lie, lie, lie] }));
  assert.equal(g.boss.maxHp, BOSS.baseHp + 3 * BOSS.hpPerLie); // capped at 3 lies
  assert.equal(g.mode, "fight");
});

test("finalDamage is strength times weapon multiplier with a fair floor when enabled", () => {
  const prev = BOSS_FLAGS.fairWeakBuild;
  try {
    BOSS_FLAGS.fairWeakBuild = true;
    assert.ok(Math.abs(finalDamage(setup({ stats: { food: 0, strength: 2, focus: 0 }, weapon: "mythical" })) - 2.34) < 1e-9);
    assert.equal(finalDamage(setup({ stats: { food: 0, strength: 0, focus: 0 }, weapon: "broken" })), 1.3);

    BOSS_FLAGS.fairWeakBuild = false;
    assert.ok(Math.abs(finalDamage(setup({ stats: { food: 0, strength: 2, focus: 0 }, weapon: "mythical" })) - 2.34) < 1e-9);
    assert.ok(Math.abs(finalDamage(setup({ stats: { food: 0, strength: 0, focus: 0 }, weapon: "broken" })) - 1.26) < 1e-9);
  } finally {
    BOSS_FLAGS.fairWeakBuild = prev;
  }
});

test("90-second story keeps its own bossHp override", () => {
  assert.ok(BOSS.baseHp >= 190, `BOSS.baseHp ${BOSS.baseHp} must stay >= 190`);
  assert.ok(BOSS.hpPerLie >= 10, `BOSS.hpPerLie ${BOSS.hpPerLie} must stay >= 10`);
  assert.deepEqual([...DAMAGE_BY_STRENGTH], [1.4, 1.6, 1.8]);
  assert.equal(WEAPONS.broken.mult, 0.9);
  const f = createFight(setup({ bossHp: 42, lies: [{ id: "x", personId: "iyer", quote: "q", question: "q", fact: "f" }] }));
  assert.equal(f.boss.maxHp, 42);
  assert.equal(f.boss.hp, 42);
});

test("checkpoints: restart at 100%, 60%, or 25% HP with full hearts and answered truths preserved", () => {
  const lies = [{ id: "x", personId: "iyer" as const, quote: "q", question: "q", fact: "f" }];
  const base = setup({ stats: { food: 1, strength: 1, focus: 1 }, lies });
  const f0 = createFight(base);
  const startHp = BOSS.baseHp + BOSS.hpPerLie * lies.length;
  assert.equal(f0.boss.hp, startHp);
  assert.equal(f0.boss.truthDone, 0);

  // Simulate passing 1st truth break (60%)
  f0.boss.truthDone = 1;
  const f1 = createFight(withCheckpoint(base, f0.boss));
  assert.equal(f1.boss.hp, checkpointHp(startHp, 1));
  assert.equal(f1.boss.hp, Math.ceil(startHp * 0.6));
  assert.equal(f1.boss.truthDone, 1);
  assert.equal(f1.player.hearts, f1.player.maxHearts);

  // Simulate passing 2nd truth break (25%)
  f1.boss.truthDone = 2;
  const f2 = createFight(withCheckpoint(base, f1.boss));
  assert.equal(f2.boss.hp, checkpointHp(startHp, 2));
  assert.equal(f2.boss.hp, Math.ceil(startHp * 0.25));
  assert.equal(f2.boss.truthDone, 2);
  assert.equal(f2.player.hearts, f2.player.maxHearts);
});

test("running covers 260 px per second", () => {
  const f = createFight(setup());
  clearBoss(f);
  const x0 = f.player.x;
  run(f, hold({ right: true }), 1);
  assert.ok(Math.abs(f.player.x - x0 - P.run) < 2, `moved ${f.player.x - x0}`);
});

test("tap jump is shorter than a held jump", () => {
  const peak = (held: boolean) => {
    const f = createFight(setup());
    clearBoss(f);
    step(f, hold({ jump: true, jumpHeld: true }), DT);
    let top = f.player.y;
    for (let i = 0; i < 120; i++) {
      step(f, hold({ jumpHeld: held }), DT);
      top = Math.min(top, f.player.y);
    }
    return ARENA.floorY - top;
  };
  const held = peak(true);
  const tapped = peak(false);
  assert.ok(held > 90 && held < 140, `held jump ${held}`);
  assert.ok(tapped < held - 10, `tap ${tapped} vs held ${held}`);
});

test("jump buffer fires a jump pressed just before landing", () => {
  const f = createFight(setup());
  clearBoss(f);
  f.player.y = ARENA.floorY - 6; // lands in about 80 ms, inside the 120 ms buffer
  f.player.vy = 0;
  f.player.grounded = false;
  step(f, hold({ jump: true, jumpHeld: true }), DT); // pressed in the air, not yet landed
  let jumped = false;
  for (let i = 0; i < 60 && !jumped; i++) {
    step(f, hold({ jumpHeld: true }), DT);
    jumped = f.events.some((e) => e.type === "jump");
  }
  assert.ok(jumped, "buffered jump should fire on landing");
});

test("the boss body is solid: walking into it stops at its side and never hurts", () => {
  const f = createFight(setup());
  f.boss.x = 600;
  f.boss.phase = "idle";
  f.boss.t = 1e9; // hold the boss still with no attack
  f.player.x = 300;
  const h0 = f.player.hearts;
  run(f, hold({ right: true }), 2);
  assert.equal(f.player.x, 600 - (110 + P.w) / 2, "stopped at the boss's left side");
  assert.equal(f.player.hearts, h0, "pressing into the boss costs nothing");
  run(f, hold({ left: true }), 2);
  assert.equal(f.player.x, 40, "walks back out to the left wall");
});

test("dashing through the boss is invincible, and the mythical dash cut still hits once", () => {
  const f = createFight(setup({ weapon: "mythical" }));
  f.boss.x = 600;
  f.boss.phase = "idle";
  f.boss.t = 1e9;
  f.player.x = 520;
  const hp0 = f.boss.hp;
  const h0 = f.player.hearts;
  step(f, hold({ dash: true, right: true }), DT);
  run(f, hold({ right: true }), 0.25);
  assert.equal(f.player.hearts, h0, "no damage passing through the body");
  assert.equal(f.boss.hp, hp0 - P.dashCutDamage, "the mythical cut hits once");
});

test("dash moves 160 px and is invincible", () => {
  const f = createFight(setup());
  clearBoss(f);

  // Dash distance counted over the dash itself only (dash lasts while dash > 0).
  const d = createFight(setup());
  clearBoss(d);
  const dx0 = d.player.x;
  step(d, hold({ dash: true, right: true }), DT);
  while (d.player.dash > 0) step(d, none, DT);
  assert.ok(Math.abs(d.player.x - dx0 - P.dashDist) < 5, `dash distance ${d.player.x - dx0}`);

  const g = createFight(setup());
  clearBoss(g);
  g.player.x = 300;
  g.hazards.push(hazard({ rect: { x: 300, y: g.player.y - 40, w: 60, h: 30 } }));
  step(g, hold({ dash: true, right: true }), DT);
  const hearts = g.player.hearts;
  step(g, none, DT);
  assert.equal(g.player.hearts, hearts, "no damage while dashing");
});

test("dash has a cooldown", () => {
  const f = createFight(setup());
  clearBoss(f);
  step(f, hold({ dash: true, right: true }), DT);
  run(f, none, 0.3);
  step(f, hold({ dash: true, right: true }), DT);
  assert.ok(!f.events.some((e) => e.type === "dash"), "no second dash inside the cooldown");
});

test("a hazard costs one heart and grants 1 s of iframes", () => {
  const f = createFight(setup());
  clearBoss(f);
  f.player.x = 400;
  f.hazards.push(hazard({ rect: { x: 390, y: f.player.y - 40, w: 40, h: 30 }, life: 5 }));
  const h0 = f.player.hearts;
  step(f, none, DT);
  assert.equal(f.player.hearts, h0 - 1);
  assert.ok(f.events.some((e) => e.type === "hurt"));
  run(f, none, 0.5);
  assert.equal(f.player.hearts, h0 - 1, "iframes block a second hit");
});

test("a warning hazard is harmless until its warn time ends", () => {
  const f = createFight(setup());
  clearBoss(f);
  f.player.x = 400;
  f.hazards.push(hazard({ rect: { x: 390, y: f.player.y - 40, w: 40, h: 30 }, warn: 0.3, life: 5 }));
  const h0 = f.player.hearts;
  run(f, none, 0.25);
  assert.equal(f.player.hearts, h0, "harmless while warn > 0");
  run(f, none, 0.2);
  assert.equal(f.player.hearts, h0 - 1, "hurts once warn is over");
});

test("a slash cuts a slashable hazard", () => {
  const f = createFight(setup());
  clearBoss(f);
  f.player.x = 400;
  f.hazards.push(hazard({ rect: { x: 440, y: f.player.y - 40, w: 20, h: 20 }, slashable: true, life: 5 }));
  step(f, hold({ slash: true }), DT);
  assert.equal(f.hazards.length, 0, "excuse cut");
});

test("epic weapon reflects slashed excuses, which damage the boss once", () => {
  const f = createFight(setup({ weapon: "epic" }));
  f.boss.x = 560;
  f.boss.phase = "idle";
  f.player.x = 400;
  const h = hazard({ rect: { x: 455, y: f.player.y - 40, w: 20, h: 20 }, slashable: true, vx: -100, life: 5 });
  f.hazards.push(h);
  step(f, hold({ slash: true }), DT);
  assert.equal(h.reflected, true);
  assert.ok(h.vx > 0, "flies back toward the boss");
  run(f, none, 1);
  assert.equal(f.hazards.length, 0, "reflected excuse is spent on the boss");
  assert.equal(f.boss.hp, f.boss.maxHp - P.reflectDamage);
});

test("a slash damages the boss once per slashId", () => {
  const f = createFight(setup({ stats: { food: 1, strength: 1, focus: 1 } }));
  f.boss.x = 480;
  f.boss.phase = "idle";
  f.player.x = 400;
  const dmg = finalDamage(f.setup);
  const hp0 = f.boss.hp;
  step(f, hold({ slash: true }), DT);
  assert.equal(f.boss.hp, hp0 - dmg, "first slash hits");
  // stay inside the active window of the same slash: no second hit
  f.freeze = 0;
  run(f, none, 0.05);
  assert.equal(f.boss.hp, hp0 - dmg, "same slash never hits twice");
  // a new slash hits again once cooldown is done
  run(f, none, P.slashEvery);
  step(f, hold({ slash: true }), DT);
  assert.equal(f.boss.hp, hp0 - dmg - dmg, "new slash hits");
});

test("a landed hit triggers hit-stop", () => {
  const f = createFight(setup());
  f.boss.x = 480;
  f.boss.phase = "idle";
  f.player.x = 400;
  step(f, hold({ slash: true }), DT);
  assert.ok(f.freeze > 0 && f.freeze <= P.hitStop, "hit-stop active");
  const t = f.time;
  step(f, none, DT);
  assert.equal(f.time, t, "time frozen during hit-stop");
});

test("mythical weapon fires a wave on every 3rd hit; the wave hits once for 3", () => {
  const f = createFight(setup({ weapon: "mythical" }));
  f.boss.x = 480;
  f.boss.phase = "idle";
  f.player.x = 400;
  f.boss.hp = f.boss.maxHp;
  for (let i = 0; i < 3; i++) {
    step(f, hold({ slash: true }), DT);
    f.freeze = 0;
    run(f, none, P.slashEvery + 0.02);
  }
  assert.equal(f.player.hits, 3);
  assert.equal(f.waves.length, 1, "one wave after three hits");
});

test("death at zero hearts", () => {
  const f = createFight(setup());
  clearBoss(f);
  f.player.hearts = 1;
  f.player.x = 400;
  f.hazards.push(hazard({ rect: { x: 390, y: f.player.y - 40, w: 40, h: 30 }, life: 5 }));
  step(f, none, DT);
  assert.equal(f.mode, "dead");
  assert.ok(f.events.some((e) => e.type === "death"));
  const x = f.player.x;
  run(f, hold({ right: true }), 0.2);
  assert.equal(f.player.x, x, "step is a no-op when not in fight mode");
});

test("chai heals one heart over 0.8 s and is cancelled by a hit", () => {
  const f = createFight(setup({ stats: { food: 1, strength: 1, focus: 1 } }));
  clearBoss(f);
  f.player.hearts = 2;
  step(f, hold({ chai: true }), DT);
  run(f, none, 0.5);
  assert.equal(f.player.hearts, 2, "not healed yet");
  run(f, none, 0.4);
  assert.equal(f.player.hearts, 3, "healed by one");
  assert.equal(f.player.chai, 0, "one chai used (food 1 gives one)");

  const g = createFight(setup());
  clearBoss(g);
  g.player.hearts = 2;
  g.player.x = 400;
  step(g, hold({ chai: true }), DT);
  g.hazards.push(hazard({ rect: { x: 390, y: g.player.y - 40, w: 40, h: 30 }, life: 5 }));
  step(g, none, DT);
  assert.equal(g.player.chaiT, 0, "hit cancels chai");
  assert.equal(g.player.hearts, 1);
});

test("truth break: true damages 8 and shatters, false heals 4", () => {
  const f = createFight(setup({ lies: [{ id: "a", personId: "iyer", quote: "I'm in class", question: "q", fact: "f" }] }));
  f.boss.hp = 40;
  f.mode = "truth";
  f.truthIndex = 0;
  resolveTruth(f, true);
  assert.equal(f.boss.hp, 32);
  assert.equal(f.mode, "fight");
  assert.ok(f.events.some((e) => e.type === "shatter"));

  f.mode = "truth";
  resolveTruth(f, false);
  assert.equal(f.boss.hp, 36);
  assert.equal(f.mode, "fight");
});

test("both truth breaks (60% and 25%) fire in one fight, each counted once", () => {
  const f = createFight(setup({ lies: [
    { id: "a", personId: "iyer", quote: "q1", question: "q", fact: "f" },
    { id: "b", personId: "iyer", quote: "q2", question: "q", fact: "f" },
  ] }));
  clearBoss(f);
  f.boss.hp = f.boss.maxHp * 0.6;
  step(f, none, DT);
  assert.equal(f.mode, "truth", "60% break fires");
  assert.equal(f.boss.truthDone, 1);
  resolveTruth(f, true);
  assert.equal(f.mode, "fight");
  assert.equal(f.boss.truthDone, 1, "resolving counts nothing extra");

  f.boss.hp = f.boss.maxHp * 0.25;
  step(f, none, DT);
  assert.equal(f.mode, "truth", "25% break fires");
  assert.equal(f.boss.truthDone, 2);
  resolveTruth(f, false);
  assert.equal(f.boss.truthDone, 2);
  assert.equal(f.mode, "fight");
});

test("truth break that empties the boss ends the fight with won", () => {
  const f = createFight(setup());
  f.boss.hp = 5;
  f.mode = "truth";
  resolveTruth(f, true);
  assert.equal(f.mode, "won");
});

test("kneeling boss: the final slash wins the fight", () => {
  const f = createFight(setup());
  clearBoss(f);
  f.boss.phase = "kneel";
  f.boss.hp = 0;
  step(f, hold({ slash: true }), DT);
  assert.equal(f.mode, "won");
  assert.ok(f.events.some((e) => e.type === "win"));
});

test("boss HP cannot go below zero, and reaching zero kneels", () => {
  const f = createFight(setup({ stats: { food: 1, strength: 2, focus: 0 }, weapon: "mythical" }));
  f.boss.x = 480;
  f.boss.phase = "idle";
  f.player.x = 400;
  f.boss.hp = 1;
  step(f, hold({ slash: true }), DT);
  assert.equal(f.boss.hp, 0);
  assert.equal(f.boss.phase, "kneel");
});

test("the arena clamps the player inside the walls", () => {
  const f = createFight(setup());
  clearBoss(f);
  run(f, hold({ left: true }), 3);
  assert.equal(f.player.x, 40);
  f.boss.x = 200;
  f.player.x = 800;
  run(f, hold({ right: true }), 2);
  assert.equal(f.player.x, 920);
  assert.ok(ARENA.w > 0);
});

test("dashing into either arena wall clamps player x to 40..920", () => {
  const left = createFight(setup());
  clearBoss(left);
  left.player.x = 80;
  step(left, hold({ dash: true, left: true }), DT);
  while (left.player.dash > 0) {
    step(left, hold({ left: true }), DT);
    assert.ok(left.player.x >= 40, `left dash x=${left.player.x}`);
  }
  assert.equal(left.player.x, 40);

  const right = createFight(setup());
  clearBoss(right);
  right.player.x = 880;
  step(right, hold({ dash: true, right: true }), DT);
  while (right.player.dash > 0) {
    step(right, hold({ right: true }), DT);
    assert.ok(right.player.x <= 920, `right dash x=${right.player.x}`);
  }
  assert.equal(right.player.x, 920);
});

test("duck: ground only, 58px height, no walking, low slash allowed, chai disallowed", () => {
  const f = createFight(setup({ stats: { food: 2, strength: 1, focus: 0 } }));
  clearBoss(f);
  f.player.hearts = 1; // so chai would otherwise trigger

  // ground only: in air, down does not duck
  f.player.y = ARENA.floorY - 40;
  f.player.grounded = false;
  step(f, hold({ down: true }), DT);
  assert.equal(f.player.duck, false);

  // on ground: ducking sets duck=true and prevents walking & chai
  f.player.y = ARENA.floorY;
  f.player.grounded = true;
  const x0 = f.player.x;
  step(f, hold({ down: true, right: true, chai: true }), DT);
  assert.equal(f.player.duck, true);
  assert.equal(f.player.vx, 0);
  assert.equal(f.player.x, x0);
  assert.equal(f.player.chaiT, 0, "chai not allowed while ducking");

  // height 58px: hazard at FLOOR - 62 .. FLOOR - 60 misses ducking (top FLOOR-58) but hits standing (top FLOOR-64)
  f.hazards.push(hazard({ rect: { x: f.player.x - 10, y: ARENA.floorY - 62, w: 20, h: 2 } }));
  step(f, hold({ down: true }), DT);
  assert.equal(f.player.hearts, 1, "58px duck clears y=FLOOR-60");
  step(f, hold({ down: false }), DT);
  assert.equal(f.player.duck, false);
  assert.equal(f.player.hearts, 0, "64px stand hits y=FLOOR-60");

  // low slash allowed while ducking: hits low hazard, misses high hazard above 58px
  const g = createFight(setup());
  clearBoss(g);
  const lowH = hazard({ id: 10, rect: { x: g.player.x + 20, y: ARENA.floorY - 30, w: 20, h: 20 }, slashable: true });
  const highH = hazard({ id: 11, rect: { x: g.player.x + 20, y: ARENA.floorY - 64, w: 20, h: 5 }, slashable: true });
  g.hazards.push(lowH, highH);
  step(g, hold({ down: true, slash: true }), DT);
  assert.ok(lowH.life <= 0, "low slash cuts low hazard");
  assert.ok(highH.life > 0, "low slash does not reach above 58px");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA, BOSS, P } from "../lib/boss/contract.ts";
import type { Fight, FightSetup, Hazard, Input } from "../lib/boss/contract.ts";
import { createFight, finalDamage, resolveTruth, step } from "../lib/boss/engine.ts";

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

test("finalDamage is strength times weapon multiplier", () => {
  assert.equal(finalDamage(setup({ stats: { food: 0, strength: 2, focus: 0 }, weapon: "mythical" })), 3);
  assert.equal(finalDamage(setup({ stats: { food: 0, strength: 0, focus: 0 }, weapon: "broken" })), 0.8);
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

test("coyote time allows a jump just after walking off a ledge", () => {
  const f = createFight(setup());
  clearBoss(f);
  f.player.y = ARENA.platforms[0].y; // platform spans x 170..320
  f.player.x = 300;
  f.player.grounded = true;
  // walk right until the feet leave the platform, then jump on the first airborne frame
  for (let i = 0; i < 60 && f.player.grounded; i++) step(f, hold({ right: true }), DT);
  assert.equal(f.player.grounded, false);
  step(f, hold({ jump: true, jumpHeld: true }), DT);
  assert.ok(f.events.some((e) => e.type === "jump"), "jump starts within coyote time");
});

test("coyote time expires after 100 ms", () => {
  const f = createFight(setup());
  clearBoss(f);
  f.player.y = ARENA.platforms[0].y;
  f.player.x = 300;
  f.player.grounded = true;
  for (let i = 0; i < 60 && f.player.grounded; i++) step(f, hold({ right: true }), DT);
  run(f, none, 0.2); // still falling (floor is 0.36 s down) and past the 100 ms window
  assert.equal(f.player.grounded, false);
  step(f, hold({ jump: true, jumpHeld: true }), DT);
  assert.ok(!f.events.some((e) => e.type === "jump"), "no jump after coyote window");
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

test("platforms are one-way: pass through from below, land from above", () => {
  const pl = ARENA.platforms[0];
  // Rising from under the platform: feet start 30 px below its top surface, moving up.
  const below = createFight(setup());
  clearBoss(below);
  below.player.x = pl.x + pl.w / 2;
  below.player.y = pl.y + 30;
  below.player.vy = -620;
  below.player.grounded = false;
  run(below, hold({ jumpHeld: true }), 0.1);
  assert.ok(below.player.y < pl.y, "rising through the platform from below is not blocked");

  const above = createFight(setup());
  clearBoss(above);
  above.player.x = pl.x + pl.w / 2;
  above.player.y = pl.y - 120;
  above.player.vy = 0;
  above.player.grounded = false;
  run(above, hold(), 1);
  assert.equal(above.player.y, pl.y, "falling from above lands on the platform");
  assert.equal(above.player.grounded, true);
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
  const h = hazard({ rect: { x: 440, y: f.player.y - 40, w: 20, h: 20 }, slashable: true, vx: -200, life: 5 });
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
  run(f, none, 0.35);
  step(f, hold({ slash: true }), DT);
  assert.equal(f.boss.hp, hp0 - 2 * dmg, "new slash hits");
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
  assert.equal(f.player.x, P.w / 2);
  assert.ok(ARENA.w > 0);
});

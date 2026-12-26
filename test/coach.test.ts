import { test } from "node:test";
import assert from "node:assert/strict";
import { ATTACK_LESSONS, FIRST_ATTACK_BY, MARGIN, after, before, clearMemory, createCoach, loadMemory, placePrompt, press, saveMemory, view } from "../lib/boss/coach.ts";
import type { Coach, Memory } from "../lib/boss/coach.ts";
import { createFight, step } from "../lib/boss/engine.ts";
import { autoInput } from "../lib/boss/auto.ts";
import { tourSetup, exampleOutcome } from "../lib/tour/tour.ts";
import type { Fight, FightSetup, Input } from "../lib/boss/contract.ts";

const STEP = 1 / 60;
const none: Input = { left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false };
const full: FightSetup = { stats: { food: 2, strength: 0, focus: 1 }, weapon: "common", lies: [], cracks: 0, chaiBonus: 0, seed: 7 };
const fresh = (): Memory => ({ done: {}, shown: {} });
const nosave = () => {};

function make(opts: Parameters<typeof createCoach>[1] = {}, setup = full): { f: Fight; c: Coach } {
  const f = createFight(setup);
  return { f, c: createCoach(f, { mem: fresh(), save: nosave, ...opts }) };
}

// One frame of the real loop.
function frame(c: Coach, f: Fight, input: Partial<Input> = {}): void {
  const help = c.assist;
  const waiting = !!c.active && !c.auto && !c.calm;
  const manual = waiting ? none : { ...none, ...input };
  before(c, f);
  step(f, { ...manual, left: manual.left || !!help?.left, right: manual.right || !!help?.right, down: manual.down || !!help?.down, jumpHeld: manual.jumpHeld || !!help?.jumpHeld }, STEP * c.scale);
  after(c, f, STEP);
}

function until(c: Coach, f: Fight, done: () => boolean, seconds = 20): number {
  for (let n = 0; n < seconds * 60; n++) {
    if (done()) return n * STEP;
    frame(c, f);
  }
  assert.fail("never happened");
}

const key: Partial<Record<string, Partial<Input>>> = { slash: { slash: true }, jump: { jump: true, jumpHeld: true }, };

function answer(c: Coach, f: Fight): void {
  const act = c.active!.act;
  assert.equal(press(c, f, act), true);
  frame(c, f, key[act]);
}

test("the boss waits for a move and a hit, or 6 seconds", () => {
  const { f, c } = make();
  for (let i = 0; i < (FIRST_ATTACK_BY - 0.2) * 60; i++) frame(c, f);
  assert.equal(f.boss.attack, null);
  until(c, f, () => f.boss.attack !== null, 1);
  assert.ok(f.time >= FIRST_ATTACK_BY - STEP);
  const b = make();
  b.f.player.x = b.f.boss.x - 90;
  b.c.startX = b.f.player.x - 100;
  frame(b.c, b.f, { slash: true });
  until(b.c, b.f, () => b.f.boss.attack !== null, 3);
  assert.ok(b.f.time < 3);
});

test("move and slash prompts come first, one at a time", () => {
  const { f, c } = make();
  assert.deepEqual(view(c, f)!.acts, ["left", "right"]);
  for (let i = 0; i < 20; i++) frame(c, f, { right: true });
  assert.deepEqual([view(c, f)!.label, ...view(c, f)!.acts], ["CLOSER", "right"]); // too far for a slash to land
  f.player.x = f.boss.x - 90;
  f.player.face = -1;
  assert.equal(view(c, f)!.label, "TURN");
  f.player.face = 1;
  assert.equal(view(c, f)!.label, "SLASH");
  frame(c, f, { slash: true });
  assert.equal(view(c, f), null);
  assert.ok(c.mem.done.move && c.mem.done.hit);
});

test("correct key: in order text, duck, away, jump; the move happens and nothing hurts", () => {
  const { f, c } = make();
  const seen: string[] = [];
  for (const lesson of ATTACK_LESSONS) {
    until(c, f, () => !!c.active);
    seen.push(c.active!.lesson);
    for (let i = 0; i < 30; i++) frame(c, f);
    assert.ok(c.scale <= 0.16, `${lesson} slow ${c.scale}`);
    const texts = f.hazards.filter((h) => h.kind === "excuse").length;
    const x = f.player.x;
    answer(c, f);
    assert.equal(c.scale, 1);
    assert.equal(view(c, f)!.ok, true);
    for (let i = 0; i < 12; i++) frame(c, f);
    if (lesson === "text" || lesson === "parry") assert.equal(f.hazards.filter((h) => h.kind === "excuse" && !h.reflected).length, texts - 1, "the text was cut or parried");
    if (lesson === "duck") assert.equal(f.player.duck, true);
    if (lesson === "away") assert.ok(Math.abs(f.player.x - x) > 40, "stepped away");
    if (lesson === "jump") assert.equal(f.player.grounded, false);
    assert.equal(c.mem.done[lesson], true);
  }
  assert.deepEqual(seen, ATTACK_LESSONS);
  assert.equal(f.player.hearts, f.player.maxHearts);
});

test("wrong key: swallowed, the keycap shakes, the lesson stays", () => {
  const { f, c } = make();
  until(c, f, () => !!c.active);
  assert.equal(press(c, f, "jump"), false);
  assert.equal(press(c, f, "dash"), false);
  assert.equal(c.shake, 2);
  assert.equal(c.active!.lesson, "text");
});

test("no key: 4 real seconds, no damage, once more next time, never a third", () => {
  const mem = fresh();
  for (let show = 1; show <= 2; show++) {
    const { f, c } = make({ mem });
    until(c, f, () => !!c.active);
    assert.equal(c.active!.lesson, "text");
    const real = until(c, f, () => !c.active, 6);
    assert.ok(Math.abs(real - 4) < 0.1, `let go after ${real}`);
    assert.equal(c.scale, 1);
    for (let i = 0; i < 90; i++) frame(c, f);
    assert.equal(f.player.hearts, f.player.maxHearts);
    assert.equal(mem.shown.text, show);
    assert.equal(!!mem.done.text, show === 2);
  }
});

test("a death or a truth break drops the lesson without counting it", () => {
  for (const mode of ["dead", "truth"] as const) {
    const { f, c } = make();
    until(c, f, () => !!c.active);
    f.mode = mode;
    after(c, f, STEP);
    assert.equal(c.active, null);
    assert.equal(c.scale, 1);
    assert.equal(view(c, f), null);
    assert.deepEqual(c.mem.shown, {});
  }
});

test("learned lessons never return and the fight is exactly the untaught one", () => {
  const mem: Memory = { done: { move: true, hit: true, text: true, duck: true, away: true, jump: true, parry: true }, shown: {} };
  const { f, c } = make({ mem });
  const plain = createFight(full);
  for (let i = 0; i < 1200; i++) {
    const input = autoInput(plain);
    step(plain, input, STEP);
    frame(c, f, input);
    assert.equal(c.scale, 1);
    assert.equal(view(c, f), null);
  }
  assert.deepEqual({ ...f, coach: undefined }, { ...plain, coach: undefined });
});

test("after a lesson time runs at full speed again", () => {
  const { f, c } = make();
  until(c, f, () => !!c.active);
  answer(c, f);
  const t = f.time;
  for (let i = 0; i < 60; i++) {
    frame(c, f);
    if (c.active) break;
    assert.equal(c.scale, 1);
  }
  assert.ok(f.time - t > 0.8);
});

test("the story forces only the text lesson", () => {
  const { f, c } = make({ story: true }, tourSetup(exampleOutcome().lie));
  before(c, f);
  assert.equal(f.coach!.next, "text");
  c.mem.done.text = true;
  before(c, f);
  assert.equal(f.coach?.next ?? null, null);
});

test("autopilot and reduced motion: keycap only, no slow-mo", () => {
  for (const opts of [{ auto: true }, { calm: true }]) {
    const { f, c } = make(opts);
    until(c, f, () => !!c.active);
    assert.ok(view(c, f)!.acts.length);
    assert.equal(c.scale, 1);
    assert.ok(f.hazards.every((h) => !h.soft));
    for (let i = 0; i < 600 && c.active; i++) {
      frame(c, f);
      assert.equal(c.scale, 1);
    }
    if (opts.auto) assert.deepEqual(c.mem, fresh());
  }
});

test("storage blocked: lessons still run and are remembered for this page", () => {
  const blocked = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); },
    removeItem: () => { throw new Error("blocked"); },
  };
  clearMemory(blocked);
  const m = loadMemory(blocked);
  m.done.text = true;
  saveMemory(m, blocked);
  assert.equal(loadMemory(blocked).done.text, true);
  assert.equal(clearMemory(blocked).done.text, undefined);
});

test("the prompt stays 16px inside the arena, off the player, boss and HUD", () => {
  for (const [vw, vh] of [[1920, 1080], [1366, 768], [844, 390], [390, 844]]) {
    const k = Math.min(vw / 960, vh / 540);
    const arena = { x: 0, y: 0, w: 960 * k, h: 540 * k };
    const at = (x: number, y: number, w: number, h: number) => ({ x: x * k, y: y * k, w: w * k, h: h * k });
    const avoid = [at(665, 95, 190, 335), at(14, 12, 184, 68), at(744, 12, 204, 68), at(244, 482, 472, 38)];
    for (const x of [40, 480, 688, 832, 920]) {
      const player = at(x - 23, 352, 46, 78);
      const spot = placePrompt(Math.min(150, arena.w - 40), 40, arena, player, avoid);
      const w = Math.min(150, arena.w - 40);
      assert.ok(spot.x >= MARGIN && spot.y >= MARGIN && spot.x + w <= arena.w - MARGIN + 0.01 && spot.y + 40 <= arena.h - MARGIN + 0.01, `${vw}x${vh} at ${x}`);
      assert.equal(spot.overlap, 0, `${vw}x${vh} at ${x}`);
    }
  }
});

test("every lesson comes round wherever the player stands, and older hazards are left alone", () => {
  for (const x of [40, 480, 920]) {
    const { f, c } = make();
    c.mem.done = { move: true, hit: true };
    for (const lesson of ATTACK_LESSONS) {
      until(c, f, () => {
        if (!c.active && !f.boss.attack && c.tick === 0) f.player.x = c.startX = x;
        return !!c.active;
      });
      assert.equal(c.active!.lesson, lesson, `at ${x}`);
      answer(c, f);
      for (let i = 0; i < 30; i++) frame(c, f);
    }
  }
});

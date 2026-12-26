import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addSmile,
  createSmile,
  isSmileActive,
  SMILE_BASE_MAX,
  SMILE_CRACK_DURATION,
  SMILE_DAMAGE_MULT,
  SMILE_DRAIN_DELAY,
  SMILE_ESCALATION,
  SMILE_GAIN,
  smileDamageMultiplier,
  stepSmile,
} from "../lib/boss/smile.ts";

test("SMILE constants match section 4", () => {
  assert.deepEqual(SMILE_GAIN, { perfect: 20, parry: 10, reversedHit: 10, slash: 1 });
  assert.equal(SMILE_BASE_MAX, 100);
  assert.equal(SMILE_ESCALATION, 1.25);
  assert.equal(SMILE_DRAIN_DELAY, 4.0);
  assert.equal(SMILE_CRACK_DURATION, 2.0);
  assert.equal(SMILE_DAMAGE_MULT, 1.25);
});

test("smile gains accumulate and reset idle timer", () => {
  let s = createSmile();
  assert.equal(s.value, 0);
  s = addSmile(s, "perfect").state;
  assert.equal(s.value, 20);
  s = addSmile(s, "parry").state;
  assert.equal(s.value, 30);
  s = addSmile(s, "reversedHit").state;
  assert.equal(s.value, 40);
  s = addSmile(s, "slash").state;
  assert.equal(s.value, 41);

  s = stepSmile(s, 3.5);
  assert.equal(s.value, 41);
  s = addSmile(s, "slash").state; // resets idleTime to 0
  assert.equal(s.idleTime, 0);
  s = stepSmile(s, 3.5);
  assert.equal(s.value, 42); // no drain yet
});

test("drains slowly after 4s without any event", () => {
  let s = createSmile();
  s = addSmile(s, "perfect").state;
  s = stepSmile(s, 3.9);
  assert.equal(s.value, 20);
  s = stepSmile(s, 0.2); // crosses 4.0s
  assert.ok(s.value < 20 && s.value > 0);
  s = stepSmile(s, 10);
  assert.equal(s.value, 0);
});

test("full 100 cracks for 2s at 1.25x damage, then resets with 25% higher max each time", () => {
  let s = createSmile();
  for (let i = 0; i < 4; i++) {
    const r = addSmile(s, "perfect");
    assert.equal(r.cracked, false);
    s = r.state;
  }
  const crack1 = addSmile(s, "perfect"); // 80 + 20 = 100
  assert.equal(crack1.cracked, true);
  s = crack1.state;
  assert.equal(s.value, 100);
  assert.equal(s.crackTimer, 2.0);
  assert.equal(smileDamageMultiplier(s, true), 1.25);

  // Gains ignored while cracked
  const ignored = addSmile(s, "perfect");
  assert.equal(ignored.cracked, false);
  assert.equal(ignored.state.value, 100);

  s = stepSmile(s, 1.9);
  assert.equal(smileDamageMultiplier(s, true), 1.25);

  s = stepSmile(s, 0.2); // finishes 2.0s crack
  assert.equal(smileDamageMultiplier(s, true), 1.0);
  assert.equal(s.value, 0);
  assert.equal(s.breaks, 1);
  assert.equal(s.max, 125);

  // Second cycle needs 125
  for (let i = 0; i < 6; i++) s = addSmile(s, "perfect").state; // 120
  assert.equal(s.crackTimer, 0);
  const crack2 = addSmile(s, "parry"); // 130 -> clamped to 125
  assert.equal(crack2.cracked, true);
  s = stepSmile(crack2.state, 2.0);
  assert.equal(s.breaks, 2);
  assert.equal(s.max, 156.25);
});

test("inactive during truth break and ending (kneel / won / dead)", () => {
  assert.equal(isSmileActive("fight", "act"), true);
  assert.equal(isSmileActive("truth", "idle"), false);
  assert.equal(isSmileActive("won", "kneel"), false);
  assert.equal(isSmileActive("dead", "act"), false);
  assert.equal(isSmileActive("fight", "kneel"), false);

  let s = addSmile(createSmile(), "perfect").state;
  const active = isSmileActive("truth", "idle");
  const r = addSmile(s, "perfect", active);
  assert.equal(r.state.value, 20);
  const s2 = stepSmile(s, 10, active);
  assert.equal(s2.value, 20);
  assert.equal(smileDamageMultiplier({ ...s, crackTimer: 2 }, active), 1.0);
});

// Two bars and the final attack, the seen and heard side (lib/boss/twofx.ts, voice.ts, audio.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { createFight } from "../lib/boss/engine.ts";
import { TWO, ULT } from "../lib/boss/contract.ts";
import type { Fight, FightEvent, FightSetup, Ultimate } from "../lib/boss/contract.ts";
import { barMarks, beatAt, diamonds, eyePoints, eyesLit, kneeling, musicMix, onItAt, rings, shownHp } from "../lib/boss/twofx.ts";
import { sfx } from "../lib/boss/audio.ts";
import { setLoopMix } from "../lib/boss/intro/loop.ts";
import { setSubtitleHandler, stopVoice, voiceFrame } from "../lib/boss/voice.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";

BOSS_FLAGS.TWO_BARS = true;
BOSS_FLAGS.ULTIMATE = true;

const base: FightSetup = {
  stats: { food: 1, strength: 1, focus: 1 }, weapon: "epic", lies: [], cracks: 0, chaiBonus: 0, seed: 1,
};
const fight = (over: Partial<FightSetup> = {}): Fight => createFight({ ...base, ...over });
const ult = (over: Partial<Ultimate>): Ultimate => ({
  stage: "throw", t: 0, throwNo: 1, misses: 0, pressed: false, quotes: ["sure"], fromX: 760, toX: 480, window: ULT.perfect, ...over,
});
const inBreak = (t: number, len: number = TWO.beats.resume): Fight => {
  const f = fight();
  f.boss.phase = "down";
  f.boss.hp = 0;
  f.down = { stage: "beats", t, len, beat: 0 };
  return f;
};

test("diamonds darken as bars go, and a single bar has none", () => {
  const f = fight();
  assert.deepEqual(diamonds(f), [false, false]);
  f.boss.phase = "down";
  f.boss.hp = 0;
  assert.deepEqual(diamonds(f), [true, false]);
  const two = fight({ bar: 2 });
  assert.deepEqual(diamonds(two), [true, false]);
  two.boss.hp = 0;
  assert.deepEqual(diamonds(two), [true, true]);
  assert.equal(diamonds(fight({ basic: true })), null);
  assert.deepEqual(barMarks(fight()), []);
  assert.deepEqual(barMarks(fight({ bar: 2 })), [TWO.break2At]);
  assert.deepEqual(barMarks(fight({ basic: true })), [0.6, 0.25]);
});

test("he kneels until the refill, then stands with lit eyes and the bar rises", () => {
  const before = inBreak(TWO.beats.typed);
  assert.equal(kneeling(before), true);
  assert.equal(eyesLit(before), false);
  const after = inBreak(TWO.beats.refill);
  after.boss.bar = 2;
  after.boss.hp = after.boss.maxHp;
  assert.equal(kneeling(after), false);
  assert.equal(eyesLit(after), true);
  assert.equal(shownHp(after), 0);
  after.down!.t = (TWO.beats.refill + TWO.beats.line) / 2;
  assert.ok(Math.abs(shownHp(after) - after.boss.maxHp / 2) < 1e-6);
  after.down!.t = TWO.beats.line;
  assert.equal(shownHp(after), after.boss.maxHp);
});

test("the short break scales every beat", () => {
  const f = inBreak(0, TWO.retryS);
  assert.ok(Math.abs(beatAt(f, "resume") - TWO.retryS) < 1e-9);
  assert.ok(Math.abs(beatAt(f, "refill") - (TWO.beats.refill * TWO.retryS) / TWO.beats.resume) < 1e-9);
});

test("music drops in the break, returns faster, and cuts for the final attack", () => {
  const slow = inBreak(0);
  slow.down!.stage = "slow";
  assert.ok(musicMix(slow).level < 0.5);
  assert.equal(musicMix(inBreak(1)).level, 0);
  const back = inBreak(TWO.beats.line);
  back.boss.bar = 2;
  back.boss.hp = back.boss.maxHp;
  assert.equal(musicMix(back).level, 1);
  assert.ok(musicMix(back).rate > 1);
  assert.deepEqual(musicMix(fight()), { level: 1, rate: 1 });
  const last = fight({ bar: 2 });
  last.boss.phase = "ult";
  last.ult = ult({ stage: "stop" });
  assert.equal(musicMix(last).level, 0);
  assert.doesNotThrow(() => setLoopMix(0, 1.12));
  assert.doesNotThrow(() => setLoopMix(1, 1));
});

test("the giant ON IT crosses at one speed, and three rings mark the beats", () => {
  const f = fight({ bar: 2 });
  assert.equal(onItAt(f), null);
  f.ult = ult({ t: ULT.throwS / 4 });
  assert.equal(onItAt(f)!.x, 690);
  f.ult.t = ULT.throwS / 2;
  assert.equal(onItAt(f)!.x, 620);
  f.ult.t = ULT.throwS;
  assert.equal(onItAt(f)!.x, 480);
  for (const at of [...ULT.thuds, ULT.flashAt]) {
    f.ult.t = at - 1e-6;
    assert.equal(rings(f).length, 1, `a ring is closing at ${at}`);
    assert.ok(rings(f)[0] < 27);
  }
  f.ult.t = 0.35;
  assert.deepEqual(rings(f), []);
});

test("eyes flip with him only on poses that have a left-facing sheet", () => {
  assert.deepEqual(eyePoints("idle", -1, 0, 0), eyePoints("idle", 1, 0, 0));
  assert.equal(eyePoints("slam", -1, 0, 0)[0][0], -eyePoints("slam", 1, 0, 0)[0][0]);
});

test("voice: nothing after the first break until its beat; then the final lines on their events", () => {
  const said: string[] = [];
  setSubtitleHandler((s) => {
    if (s) said.push(s.id);
  });
  const f = fight({ bossHp: 200 });
  const frame = (events: FightEvent[] = []) => {
    f.events = events;
    voiceFrame(f);
  };
  frame();
  f.boss.truthDone = 1;
  f.boss.phase = "down";
  f.mode = "truth";
  frame();
  assert.deepEqual(said, ["truth-careful"]);
  f.mode = "fight";
  frame([{ type: "beat", beat: "silence" }]);
  frame();
  assert.deepEqual(said, ["truth-careful"]);
  frame([{ type: "beat", beat: "line" }]);
  assert.equal(said.at(-1), "phase-60");
  stopVoice();
  frame([{ type: "clone", what: "in" }]);
  assert.equal(said.at(-1), "atk-replyall");
  f.boss.phase = "ult";
  f.ult = ult({ stage: "stop" });
  frame();
  assert.equal(said.at(-1), "phase-25");
  stopVoice();
});

test("voice: a retry in bar 2 opens break 2 with the second line", () => {
  const said: string[] = [];
  setSubtitleHandler((s) => {
    if (s) said.push(s.id);
  });
  const f = fight({ bar: 2, restartTruthDone: 1, bossHp: 200 });
  voiceFrame(f);
  f.boss.truthDone = 2;
  f.mode = "truth";
  voiceFrame(f);
  assert.equal(said.at(-1), "truth-say-on-it");
  stopVoice();
});

test("every new event has a safe sound call without a browser", () => {
  const events: FightEvent[] = [
    { type: "break" }, { type: "dull" },
    ...(Object.keys(TWO.beats) as (keyof typeof TWO.beats)[]).map((beat) => ({ type: "beat" as const, beat })),
    ...(["in", "throw", "out"] as const).map((what) => ({ type: "clone" as const, what })),
    ...(["stop", "charge", "walk", "throw", "thud", "flash", "receipt", "normal", "miss", "shatter"] as const)
      .map((beat) => ({ type: "ult" as const, beat })),
  ];
  for (const e of events) assert.doesNotThrow(() => sfx(e));
});

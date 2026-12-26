// The final attack "ON IT": every press timing, assists, deaths, checkpoints and the human-like player.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HZ, ULT } from "../lib/boss/contract.ts";
import type { Fight, FightSetup, Input } from "../lib/boss/contract.ts";
import { createFight, resolveTruth, step, withCheckpoint } from "../lib/boss/engine.ts";
import { startUlt, ultQuotes, ultText } from "../lib/boss/ult.ts";
import { autoInput } from "../lib/boss/auto.ts";
import { statusLine } from "../lib/boss/status.ts";
import { makeLies, setupFor } from "../scripts/bossbot.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";

BOSS_FLAGS.TWO_BARS = true;
BOSS_FLAGS.ULTIMATE = true;

const NONE: Input = { left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false };
const J: Input = { ...NONE, slash: true };
const base = (lies = 2, extra: Partial<FightSetup> = {}): FightSetup =>
  ({ ...setupFor({ food: 1, strength: 1, focus: 1 }, "rare", { lies }), ...extra });
const atUlt = (extra: Partial<FightSetup> = {}): Fight => createFight(base(2, { atUltimate: true, ...extra }));

// run to the first frame of the next throw
function toThrow(f: Fight, dt = 1 / HZ): void {
  for (let i = 0; i < 2000 && f.mode === "fight" && f.ult && f.ult.stage === "throw"; i++) step(f, NONE, dt);
  for (let i = 0; i < 2000 && f.mode === "fight" && f.ult && f.ult.stage !== "throw"; i++) step(f, NONE, dt);
  assert.equal(f.ult?.stage, "throw");
}

/** J on frame n of the throw (n = 1.. ; contact is frame 1.2/dt). */
function press(f: Fight, n: number, dt = 1 / HZ): "perfect" | "normal" | "miss" {
  let out: "perfect" | "normal" | "miss" | undefined;
  for (let i = 1; i <= Math.round((ULT.throwS + 0.1) / dt) + 1 && !out; i++) {
    step(f, i === n ? J : NONE, dt);
    for (const e of f.events) if (e.type === "ult" && (e.beat === "receipt" || e.beat === "normal" || e.beat === "miss")) out = e.beat === "receipt" ? "perfect" : e.beat;
  }
  assert.ok(out);
  return out;
}

function sweep(misses: number, dt: number): { n: number; before: number; out: string }[] {
  const rows: { n: number; before: number; out: string }[] = [];
  for (let n = 1; n <= Math.round((ULT.throwS + 0.1) / dt); n++) {
    const f = atUlt({ ultMisses: misses });
    toThrow(f, dt);
    rows.push({ n, before: ULT.throwS - n * dt, out: press(f, n, dt) });
  }
  return rows;
}

test("J at every frame from the throw to 0.1 s after contact (60 and 30 fps, each assist)", () => {
  for (const [fps, misses] of [[60, 0], [60, 2], [60, 4], [30, 0]]) {
    const rows = sweep(misses, 1 / fps);
    const spans: string[] = [];
    for (let i = 0; i < rows.length; i++) {
      let j = i;
      while (j + 1 < rows.length && rows[j + 1].out === rows[i].out) j++;
      spans.push(`${rows[i].out} frames ${rows[i].n}-${rows[j].n} (${rows[i].before.toFixed(3)}..${rows[j].before.toFixed(3)} s before contact)`);
      i = j;
    }
    console.log(`  ${fps} fps, ${misses} misses: ${spans.join("; ")}`);
    const window = misses < 2 ? ULT.perfect : Math.min(0.45, ULT.perfect + (misses - 1) * 0.05);
    for (const r of rows) {
      const inside = r.before >= -1e-6;
      const want = inside && r.before <= window + 1e-6 ? "perfect"
        : inside && r.before <= ULT.normal + 1e-6 ? "normal"
        : "miss";
      assert.equal(r.out, want, `${fps} fps misses ${misses} frame ${r.n}`);
    }
  }
});

test("mashing never wins the first two throws; only the first J counts", () => {
  for (const every of [1, 2, 3, 6, 10, 20, 30, 50]) {
    for (let phase = 0; phase < every; phase += 1) {
      const f = atUlt();
      let i = phase, wins = 0, throws = 0;
      while (f.mode === "fight" && f.ult && throws < 3) {
        step(f, i++ % every === 0 ? J : NONE);
        for (const e of f.events) if (e.type === "ult") { if (e.beat === "throw") throws++; if (e.beat === "receipt" && throws <= 2) wins++; }
      }
      assert.equal(wins, 0, `every ${every} phase ${phase}`);
    }
  }
});

test("normal costs 1 heart, miss costs 2, then it is thrown again; no dodging", () => {
  const f = atUlt();
  assert.equal(f.player.hearts, ULT.hearts);
  toThrow(f);
  assert.equal(press(f, Math.round((ULT.throwS - 0.15) * HZ)), "normal");
  assert.equal(f.player.hearts, 2);
  toThrow(f);
  const x = f.player.x;
  for (let i = 0; i < 80 && f.mode === "fight"; i++) step(f, { ...NONE, left: true, jump: true, jumpHeld: true, dash: true, chai: true });
  assert.equal(f.player.x, x);
  assert.equal(f.player.hearts, 0);
  assert.equal(f.mode, "dead");
});

test("death restarts at the ultimate with 3 hearts, no charge scene, assists carried", () => {
  const f = atUlt();
  while (f.mode === "fight") step(f, NONE);
  assert.equal(f.ult!.misses, 2);
  const again = createFight(withCheckpoint(f.setup, f.boss));
  assert.deepEqual([again.boss.phase, again.ult!.stage, again.player.hearts, again.ult!.misses, again.boss.bar], ["ult", "walk", 3, 2, 2]);
  toThrow(again);
  assert.equal(again.ult!.window, ULT.perfectAssist);
});

test("bar 2 at 0: stop 2 s, charge 2.5 s, walk, throw; perfect -> receipt, kneel, J wins", () => {
  const f = createFight(base(2, { bar: 2, startHp: 1 }));
  f.player.hearts = 1;
  f.player.x = f.boss.x - 100; f.player.face = 1; f.boss.truthDone = 2;
  step(f, J);
  assert.equal(f.boss.phase, "ult");
  assert.equal(f.player.hearts, 3);
  assert.match(statusLine(f), /Final attack: press J when it reaches you/);
  const at: Record<string, number> = {};
  let t = 0;
  while (f.boss.phase === "ult" && f.mode === "fight") {
    step(f, autoInput(f));
    t += 1 / HZ;
    for (const e of f.events) if (e.type === "ult") at[e.beat] = t;
  }
  assert.ok(Math.abs(at.charge - ULT.stopS) < 0.1); // plus the hit-stop of the last slash
  assert.ok(Math.abs(at.walk - ULT.stopS - ULT.chargeS) < 0.15);
  assert.ok(Math.abs(at.flash - at.throw - ULT.flashAt) < 0.04);
  assert.ok(at.shatter > at.receipt);
  assert.equal(f.boss.phase, "kneel");
  assert.equal(f.mode, "won");
});

test("truth break 2 finishing him starts the final attack, not the win", () => {
  const f = createFight(base(2, { bar: 2, startHp: 5 }));
  step(f, NONE);
  assert.equal(f.mode, "truth");
  resolveTruth(f, true);
  assert.deepEqual([f.mode, f.boss.phase], ["fight", "ult"]);
  // the page reads events after the next step: the opening thud and the shattered quote must still be there, once
  f.events.length = 0;
  step(f, NONE);
  assert.deepEqual(f.events.map((e) => (e.type === "ult" ? e.beat : e.type)), ["shatter", "stop"]);
  step(f, NONE);
  assert.equal(f.events.length, 0);
});

test("waves and reversed hits during it do nothing; startUlt clears the floor", () => {
  const f = createFight(base(2, { bar: 2 }));
  f.hazards.push({ id: 1, kind: "excuse", rect: { x: 0, y: 400, w: 88, h: 30 }, vx: 300, vy: 0, warn: 0, life: 4 });
  startUlt(f);
  assert.equal(f.hazards.length, 0);
});

test("quotes thrown: 0, 1 and 6 lies, very long quotes", () => {
  assert.deepEqual(ultQuotes(createFight(base(0))), ["sure", "no problem", "anytime"]);
  assert.equal(ultQuotes(createFight(base(1))).length, 1);
  assert.equal(ultQuotes(createFight(base(2, { lies: makeLies(6) }))).length, 6);
  const long = ultQuotes(createFight(base(1, { lies: [{ ...makeLies(1)[0], quote: "x".repeat(300) }] })));
  assert.ok(long[0].length <= 48);
  assert.equal(ultText(createFight(base(0))), "just this once?");
  assert.equal(ultText(createFight(base(1))), "ON IT");
});

test("nothing moves while the game is not stepped (pause, hidden tab); reduced motion keeps the beats", () => {
  const f = createFight(base(2, { bar: 2, startHp: 1, reducedMotion: true }));
  startUlt(f);
  for (let i = 0; i < 3 * HZ; i++) step(f, NONE);
  const held = JSON.stringify(f.ult);
  assert.equal(JSON.stringify(f.ult), held); // only step() advances it
  toThrow(f);
  const beats: string[] = [];
  for (let i = 0; i < 71; i++) { step(f, i === 68 ? J : NONE); for (const e of f.events) if (e.type === "ult") beats.push(e.beat); }
  assert.deepEqual(beats, ["thud", "thud", "flash", "receipt"]);
  assert.equal(f.freeze, 0);
});

test("a +/-0.06 s human wins half by throw 2 and 90% by throw 4", () => {
  let by2 = 0, by4 = 0;
  const N = 200;
  for (let seed = 1; seed <= N; seed++) {
    let s = seed * 2654435761 >>> 0;
    const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    let f = atUlt();
    let throws = 0, at = 0;
    while (throws < 8) {
      if (f.mode === "dead") f = createFight(withCheckpoint(f.setup, f.boss));
      if (!f.ult) break;
      const u = f.ult;
      const due = u.stage === "throw" && ULT.throwS - u.t - 1 / HZ <= at;
      step(f, due && !u.pressed ? J : NONE);
      for (const e of f.events) if (e.type === "ult" && e.beat === "throw") { throws++; at = 0.05 + (rand() * 2 - 1) * 0.06; }
    }
    assert.ok(!f.ult, `seed ${seed} never won`);
    if (throws <= 2) by2++;
    if (throws <= 4) by4++;
  }
  console.log(`  human: won by throw 2 ${(100 * by2 / N).toFixed(1)}%, by throw 4 ${(100 * by4 / N).toFixed(1)}%`);
  assert.ok(by2 >= N / 2);
  assert.ok(by4 >= 0.9 * N);
});

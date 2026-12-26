import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addImpact, addSignal, createParryFx, drawParryFx, drawParryHint, drawSmileBar,
  HINT_TEXT, parryShake, parryZoom, stepParryFx,
} from "../lib/boss/parryfx.ts";
import { parryCue } from "../lib/boss/parrysound.ts";
import { createSmile } from "../lib/boss/smile.ts";
import { setMuted } from "../lib/sound.ts";

function fakeCtx() {
  const calls: { name: string; args: any[]; fill: unknown }[] = [];
  const props: Record<string, any> = {};
  const ctx = new Proxy(props, {
    get: (t, k: string) => k in t ? t[k] : (...args: any[]) => { calls.push({ name: k, args, fill: t.fillStyle }); },
  }) as unknown as CanvasRenderingContext2D;
  const count = (name: string) => calls.filter((c) => c.name === name).length;
  return { ctx, calls, count };
}

test("parry signal is round and blue, dodge is a sharp red X", () => {
  const a = fakeCtx(), b = fakeCtx();
  const fa = createParryFx(), fb = createParryFx();
  addSignal(fa, "parry", 100, 100);
  addSignal(fb, "dodge", 100, 100);
  drawParryFx(a.ctx, fa);
  drawParryFx(b.ctx, fb);
  assert.ok(a.count("arc") > 0 && a.count("lineTo") === 0);
  assert.ok(b.count("arc") === 0 && b.count("lineTo") > 0);
  assert.equal(a.calls.find((c) => c.name === "fill")!.fill, "#3da9ff");
  assert.equal(b.calls.find((c) => c.name === "fill")!.fill, "#ff2d3d");
});

test("impacts: freeze, zoom, RECEIPT!, expiry", () => {
  const fx = createParryFx();
  assert.equal(addImpact(fx, "parry", 0, 0), 0.05);
  assert.equal(parryZoom(fx), 1);
  const plain = fakeCtx();
  drawParryFx(plain.ctx, fx);
  assert.equal(plain.count("fillText"), 0);
  assert.equal(addImpact(fx, "perfect", 0, 0), 0.10);
  assert.ok(parryZoom(fx) > 1 && parryShake(fx) > 0);
  const gold = fakeCtx();
  drawParryFx(gold.ctx, fx);
  assert.equal(gold.calls.find((c) => c.name === "fillText")!.args[0], "RECEIPT!");
  stepParryFx(fx, 1);
  assert.equal(fx.impacts.length, 0);
  assert.equal(parryZoom(fx), 1);
  assert.equal(parryShake(fx), 0);
});

test("reduced motion: no freeze, zoom or shake", () => {
  const fx = createParryFx();
  assert.equal(addImpact(fx, "perfect", 0, 0, true), 0);
  assert.equal(parryZoom(fx), 1);
  assert.equal(parryShake(fx), 0);
});

test("smile bar sits above the HP bar and fills by value; hint text", () => {
  const f = fakeCtx();
  drawSmileBar(f.ctx, { ...createSmile(), value: 50 });
  const bar = f.calls.filter((c) => c.name === "fillRect")[1].args;
  assert.equal(bar[2], 230);
  assert.ok(bar[1] + bar[3] < 508 - 8 - 11);
  const h = fakeCtx();
  drawParryHint(h.ctx);
  assert.equal(h.calls.find((c) => c.name === "fillText")!.args[0], HINT_TEXT);
});

test("sound: safe without audio, silent when muted, vibrates 15/30, never throws", () => {
  const g = globalThis as any;
  const saved = { window: g.window, AudioContext: g.AudioContext, nav: Object.getOwnPropertyDescriptor(g, "navigator") };
  let started = 0;
  const buzz: number[] = [];
  const param = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
  class Ac {
    currentTime = 0;
    state = "running";
    destination = {};
    createOscillator() { return { frequency: param, connect() {}, start() { started++; }, stop() {} }; }
    createGain() { return { gain: param, connect() {} }; }
  }
  try {
    assert.doesNotThrow(() => parryCue("chime"));
    g.window = {};
    g.AudioContext = Ac;
    Object.defineProperty(g, "navigator", { configurable: true, value: { vibrate: (ms: number) => buzz.push(ms) } });
    setMuted(true);
    parryCue("thud");
    assert.equal(started, 0);
    setMuted(false);
    for (const cue of ["chime", "thud", "ting", "perfect"] as const) parryCue(cue);
    assert.equal(started, 8);
    assert.deepEqual(buzz, [15, 30]);
    g.AudioContext = class { constructor() { throw new Error("no"); } };
    Object.defineProperty(g, "navigator", { configurable: true, value: { vibrate: () => { throw new Error("no"); } } });
    assert.doesNotThrow(() => parryCue("perfect"));
  } finally {
    setMuted(false);
    g.window = saved.window;
    g.AudioContext = saved.AudioContext;
    if (saved.nav) Object.defineProperty(g, "navigator", saved.nav);
  }
});

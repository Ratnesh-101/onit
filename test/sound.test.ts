import { test } from "node:test";
import assert from "node:assert/strict";
import { play, setMuted, isMuted, type SoundName } from "../lib/sound.ts";

const ALL: SoundName[] = [
  "message",
  "send",
  "typing",
  "busted",
  "tick",
  "done",
  "win",
  "lose",
  "pop",
  "chime",
  "chimeLow",
  "alarm",
  "buzz",
];

class FakeParam {
  calls: string[] = [];
  setValueAtTime(v: number, t: number) { this.calls.push(`set:${v}@${t}`); }
  exponentialRampToValueAtTime(v: number, t: number) { this.calls.push(`ramp:${v}@${t}`); }
}

class FakeNode {
  connected: unknown[] = [];
  type = "";
  frequency = new FakeParam();
  gain = new FakeParam();
  connect(n: unknown) { this.connected.push(n); }
  start() {}
  stop() {}
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  static oscillators: FakeNode[] = [];
  currentTime = 1;
  state = "running";
  destination = { fake: "dest" };
  constructor() { FakeAudioContext.instances.push(this); }
  createOscillator() { const o = new FakeNode(); FakeAudioContext.oscillators.push(o); return o; }
  createGain() { return new FakeNode(); }
}

function withGlobals(setup: () => void, body: () => void) {
  const g = globalThis as any;
  const savedWindow = g.window;
  const savedAC = g.AudioContext;
  setup();
  try {
    body();
  } finally {
    g.window = savedWindow;
    g.AudioContext = savedAC;
    setMuted(false);
  }
}

test("isMuted and setMuted toggle the flag", () => {
  setMuted(true);
  assert.equal(isMuted(), true);
  setMuted(false);
  assert.equal(isMuted(), false);
});

test("play never throws without a window (server side)", () => {
  const g = globalThis as any;
  const saved = g.window;
  delete g.window;
  try {
    for (const name of ALL) assert.doesNotThrow(() => play(name));
  } finally {
    g.window = saved;
  }
});

test("play never throws when AudioContext is missing or broken", () => {
  withGlobals(() => {
    (globalThis as any).window = {};
    (globalThis as any).AudioContext = undefined;
    for (const name of ALL) assert.doesNotThrow(() => play(name));
  }, () => {});
  withGlobals(() => {
    (globalThis as any).window = {};
    (globalThis as any).AudioContext = class { constructor() { throw new Error("boom"); } };
    for (const name of ALL) assert.doesNotThrow(() => play(name));
  }, () => {});
});

test("muted play schedules nothing", () => {
  withGlobals(() => {
    (globalThis as any).window = {};
    (globalThis as any).AudioContext = FakeAudioContext;
  }, () => {
    const before = FakeAudioContext.oscillators.length;
    setMuted(true);
    play("win");
    assert.equal(FakeAudioContext.oscillators.length, before);
  });
});

test("unmuted play lazily creates one AudioContext and schedules oscillators", () => {
  withGlobals(() => {
    (globalThis as any).window = {};
    (globalThis as any).AudioContext = FakeAudioContext;
    FakeAudioContext.oscillators = [];
  }, () => {
    const ctxBefore = FakeAudioContext.instances.length;
    const oscBefore = FakeAudioContext.oscillators.length;
    play("message");
    play("lose");
    assert.ok(FakeAudioContext.instances.length - ctxBefore <= 1, "context created at most once, then reused");
    assert.equal(FakeAudioContext.oscillators.length - oscBefore, 2 + 4, "one oscillator per note");
    const first = FakeAudioContext.oscillators[0];
    assert.equal(first.type, "square");
    assert.ok(first.connected.length === 1, "oscillator connected to gain");
  });
});

test("glide notes ramp frequency toward the target", () => {
  withGlobals(() => {
    (globalThis as any).window = {};
    (globalThis as any).AudioContext = FakeAudioContext;
    FakeAudioContext.oscillators = [];
  }, () => {
    play("send");
    const osc = FakeAudioContext.oscillators[0];
    assert.ok(osc.frequency.calls.includes("ramp:784@1.12"), osc.frequency.calls.join(","));
  });
});

test("every sound name is handled without throwing for unknown names", () => {
  withGlobals(() => {
    (globalThis as any).window = {};
    (globalThis as any).AudioContext = FakeAudioContext;
  }, () => {
    assert.doesNotThrow(() => play("nope" as SoundName));
  });
});

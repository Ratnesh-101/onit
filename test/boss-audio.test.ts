import { test } from "node:test";
import assert from "node:assert/strict";
import { bossMusic, sfx, forgeNote } from "../lib/boss/audio.ts";
import type { Attack, FightEvent } from "../lib/boss/contract.ts";
import { startMusic, musicDebugState, isMusicMuted, toggleMute } from "../lib/music.ts";
import { setMuted } from "../lib/sound.ts";

const ALL_EVENTS: FightEvent[] = [
  { type: "jump" },
  { type: "dash" },
  { type: "slash" },
  { type: "hit" },
  { type: "hurt" },
  { type: "chai" },
  { type: "wave" },
  { type: "reflect" },
  { type: "win" },
  { type: "death" },
  { type: "warn", attack: "thumb" },
  { type: "warn", attack: "excuses" },
  { type: "warn", attack: "deadline" },
  { type: "warn", attack: "notify" },
  { type: "warn", attack: "replyall" },
  { type: "truth", caseIndex: 0 },
  { type: "shatter", quote: "x" },
];

const ATTACKS: Attack[] = ["thumb", "excuses", "deadline", "notify", "replyall"];

class FakeParam {
  value = 0;
  freqs: number[] = [];
  setValueAtTime(v: number) {
    this.value = v;
    this.freqs.push(v);
    return this;
  }
  linearRampToValueAtTime() {
    return this;
  }
  exponentialRampToValueAtTime(v: number) {
    this.freqs.push(v);
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}

class FakeNode {
  connect() {}
  disconnect() {}
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeOsc extends FakeNode {
  type = "sine";
  frequency = new FakeParam();
  setPeriodicWave() {}
  start() {}
  stop() {}
}

class FakeSource extends FakeNode {
  buffer: unknown = null;
  start() {}
  stop() {}
}

class FakeFilter extends FakeNode {
  type = "";
  frequency = new FakeParam();
}

// Records every oscillator so tests can read what was scheduled.
class FakeAudioContext {
  static created = 0;
  static oscs: FakeOsc[] = [];
  currentTime = 1;
  state = "running";
  sampleRate = 44100;
  destination = {};
  constructor() {
    FakeAudioContext.created += 1;
  }
  createGain() {
    return new FakeGain();
  }
  createOscillator() {
    const o = new FakeOsc();
    FakeAudioContext.oscs.push(o);
    return o;
  }
  createBiquadFilter() {
    return new FakeFilter();
  }
  createBufferSource() {
    return new FakeSource();
  }
  createBuffer(_ch: number, len: number) {
    return { getChannelData: () => new Float32Array(len) };
  }
  createPeriodicWave() {
    return {};
  }
  resume() {
    return Promise.resolve();
  }
}

function oscCount(): number {
  return FakeAudioContext.oscs.length;
}

// Frequencies a single call schedules, in order.
function freqsFor(run: () => void): number[] {
  const before = oscCount();
  run();
  return FakeAudioContext.oscs.slice(before).map((o) => o.frequency.freqs[0]);
}

function installFakeBrowser(): void {
  const g: any = globalThis as any;
  g.window = {};
  g.AudioContext = FakeAudioContext;
}

test("server safe: no window, every export is a silent no-op and never throws", () => {
  const g: any = globalThis as any;
  delete g.window;
  delete g.AudioContext;
  assert.doesNotThrow(() => bossMusic(1));
  assert.doesNotThrow(() => bossMusic(3));
  assert.doesNotThrow(() => bossMusic("off"));
  for (const e of ALL_EVENTS) assert.doesNotThrow(() => sfx(e));
  assert.doesNotThrow(() => forgeNote(0));
  assert.doesNotThrow(() => forgeNote(Number.NaN));
  assert.doesNotThrow(() => forgeNote(-3));
  assert.doesNotThrow(() => forgeNote(Number.POSITIVE_INFINITY));
  assert.doesNotThrow(() => sfx(undefined as unknown as FightEvent));
});

test("bossMusic stops the normal music when the boss theme starts", () => {
  installFakeBrowser();
  setMuted(false);
  if (isMusicMuted()) toggleMute();
  startMusic();
  assert.equal(musicDebugState().running, true);
  bossMusic(1);
  assert.equal(musicDebugState().running, false);
  bossMusic("off");
});

test("bossMusic writes nothing while music is muted, and nothing throws", () => {
  installFakeBrowser();
  setMuted(false);
  if (!isMusicMuted()) toggleMute();
  const before = oscCount();
  assert.doesNotThrow(() => bossMusic(2));
  assert.equal(oscCount(), before);
  toggleMute();
  bossMusic("off");
});

test("sound mute silences sfx and forgeNote", () => {
  installFakeBrowser();
  setMuted(true);
  const before = oscCount();
  for (const e of ALL_EVENTS) sfx(e);
  forgeNote(2);
  assert.equal(oscCount(), before);
  setMuted(false);
});

test("every attack has its own warning sound", () => {
  installFakeBrowser();
  setMuted(false);
  const signatures = ATTACKS.map((a) => JSON.stringify(freqsFor(() => sfx({ type: "warn", attack: a }))));
  for (const sig of signatures) assert.notEqual(sig, "[]", "warning must make a sound");
  assert.equal(new Set(signatures).size, ATTACKS.length, "warning sounds must differ");
});

test("forged notes rise with each task", () => {
  installFakeBrowser();
  setMuted(false);
  const firsts: number[] = [];
  for (let i = 0; i < 8; i++) {
    const f = freqsFor(() => forgeNote(i));
    firsts.push(f[0]);
  }
  for (let i = 1; i < firsts.length; i++) assert.ok(firsts[i] > firsts[i - 1], `note ${i} must be higher`);
});

test("boss theme and sfx accept the full phase and event range", () => {
  installFakeBrowser();
  setMuted(false);
  if (isMusicMuted()) toggleMute();
  for (const p of [1, 2, 3, "off"] as const) assert.doesNotThrow(() => bossMusic(p));
  for (const e of ALL_EVENTS) assert.doesNotThrow(() => sfx(e));
  bossMusic("off");
});

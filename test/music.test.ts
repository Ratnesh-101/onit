import { test } from "node:test";
import assert from "node:assert/strict";
import {
  startMusic,
  setScene,
  setLayers,
  setFast,
  setTick,
  setDuck,
  stopMusic,
  toggleMute,
  isMusicMuted,
  musicDebugState,
} from "../lib/music.ts";
import { setMuted } from "../lib/sound.ts";

class FakeParam {
  value = 0;
  setValueAtTime(v: number) {
    this.value = v;
    return this;
  }
  linearRampToValueAtTime() {
    return this;
  }
  exponentialRampToValueAtTime() {
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}

class FakeNode {
  disconnected = false;
  connect() {}
  disconnect() {
    this.disconnected = true;
  }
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

// Fake AudioContext whose clock only moves when a test advances it.
class FakeAudioContext {
  static last: FakeAudioContext | null = null;
  static created = 0;
  currentTime = 1;
  state = "running";
  sampleRate = 44100;
  destination = new FakeNode();
  oscillators = 0;
  constructor() {
    FakeAudioContext.last = this;
    FakeAudioContext.created++;
  }
  createOscillator() {
    this.oscillators++;
    return new FakeOsc();
  }
  createGain() {
    return new FakeGain();
  }
  createPeriodicWave() {
    return {};
  }
  createBuffer(_ch: number, len: number) {
    return { getChannelData: () => new Float32Array(len) };
  }
  createBufferSource() {
    return { buffer: null, connect() {}, start() {}, stop() {} };
  }
  createBiquadFilter() {
    return { type: "", frequency: new FakeParam(), connect() {} };
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    this.state = "suspended";
    return Promise.resolve();
  }
}

const SCENES = ["campus", "hostel", "classroom", "cafe", "text", "leak", "finale", "win", "lose", "intro"] as const;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function useFakeAudio(): void {
  const g = globalThis as any;
  g.window = {};
  FakeAudioContext.created = 0;
  FakeAudioContext.last = null;
  // A fresh constructor per test, so the engine builds a new graph for each.
  g.AudioContext = class extends FakeAudioContext {};
}

function restoreGlobals(saved: { window: unknown; AudioContext: unknown; localStorage: unknown; document: unknown }) {
  const g = globalThis as any;
  g.window = saved.window;
  g.AudioContext = saved.AudioContext;
  g.localStorage = saved.localStorage;
  g.document = saved.document;
}

function saveGlobals() {
  const g = globalThis as any;
  return { window: g.window, AudioContext: g.AudioContext, localStorage: g.localStorage, document: g.document };
}

function withEngine(body: () => void | Promise<void>): () => Promise<void> {
  return async () => {
    const saved = saveGlobals();
    try {
      setMuted(false);
      await body();
    } finally {
      stopMusic();
      setMuted(false);
      restoreGlobals(saved);
    }
  };
}

test(
  "music functions never throw on the server without window",
  withEngine(() => {
    const g = globalThis as any;
    delete g.window;
    assert.doesNotThrow(() => {
      startMusic();
      setScene("campus");
      setLayers(2);
      setFast(true);
      setTick(true);
      setDuck(true);
      toggleMute();
      toggleMute();
      stopMusic();
    });
    assert.equal(musicDebugState().running, false);
  }),
);

test(
  "music functions never throw when AudioContext is missing or throws",
  withEngine(() => {
    const g = globalThis as any;
    g.window = {};
    delete g.AudioContext;
    assert.doesNotThrow(() => {
      startMusic();
      setLayers(4);
      stopMusic();
    });

    g.AudioContext = function BrokenAudioContext() {
      throw new Error("blocked");
    };
    assert.doesNotThrow(() => {
      startMusic();
      setScene("cafe");
      stopMusic();
    });
    assert.equal(musicDebugState().running, false);
  }),
);

test(
  "startMusic respects isMuted from lib/sound.ts",
  withEngine(() => {
    useFakeAudio();
    setMuted(true);
    startMusic();
    assert.equal(FakeAudioContext.last?.oscillators, 0);
    stopMusic();
  }),
);

test(
  "setLayers clamps to 0..4",
  withEngine(() => {
    useFakeAudio();
    setLayers(99);
    assert.equal(musicDebugState().layers, 4);
    setLayers(-5);
    assert.equal(musicDebugState().layers, 0);
    setLayers(2.7);
    assert.equal(musicDebugState().layers, 2);
    setLayers(Number.NaN);
    assert.equal(musicDebugState().layers, 0);
  }),
);

test(
  "no overlapping tracks after many scene changes",
  withEngine(async () => {
    useFakeAudio();
    startMusic();
    const ctx = FakeAudioContext.last!;
    for (let i = 0; i < 300; i++) {
      setScene(SCENES[(i * 7) % SCENES.length]);
      ctx.currentTime += 0.1; // less than the fade: the previous track is still fading
      const s = musicDebugState();
      assert.ok(s.live <= 2, `during fade, ${s.live} tracks alive at step ${i}`);
    }
    ctx.currentTime += 1; // past the fade
    const after = musicDebugState();
    assert.equal(after.live, 1, "only the current track remains once the fade is done");
    assert.ok(after.current !== null);
  }),
);

test(
  "setScene ignores unknown scene names and the same scene twice",
  withEngine(() => {
    useFakeAudio();
    startMusic();
    const sceneBefore = musicDebugState().scene;
    setScene("nope" as any);
    assert.equal(musicDebugState().scene, sceneBefore);
    setScene("cafe");
    const before = FakeAudioContext.last!.oscillators;
    setScene("cafe");
    assert.equal(FakeAudioContext.last!.oscillators, before);
    assert.equal(musicDebugState().current, "cafe");
  }),
);

test(
  "campus resumes where it left off",
  withEngine(async () => {
    useFakeAudio();
    startMusic();
    setScene("campus");
    const ctx = FakeAudioContext.last!;
    ctx.currentTime += 1;
    await sleep(80);
    setScene("hostel");
    ctx.currentTime += 1;
    await sleep(40);
    const saved = musicDebugState().campusPos;
    assert.ok(saved > 0, "campus advanced before it was left");
    setScene("campus");
    assert.equal(musicDebugState().currentPos, saved);
  }),
);

test(
  "restart mid track does not overlap and campus continues from its step",
  withEngine(async () => {
    useFakeAudio();
    startMusic();
    setScene("campus");
    const ctx = FakeAudioContext.last!;
    ctx.currentTime += 1;
    await sleep(80);
    const midway = musicDebugState().currentPos;
    assert.ok(midway > 0);

    stopMusic();
    startMusic();
    const s = musicDebugState();
    assert.equal(s.running, true);
    assert.equal(s.current, "campus");
    assert.equal(s.live, 1, "the stopped track is cut before the restart");
    assert.ok(s.currentPos >= midway, "campus resumes at its saved step");
  }),
);

test(
  "startMusic is safe to call repeatedly",
  withEngine(() => {
    useFakeAudio();
    startMusic();
    startMusic();
    startMusic();
    assert.equal(FakeAudioContext.created, 1);
    assert.equal(musicDebugState().live, 1);
  }),
);

test(
  "mute persists in localStorage and across reloads",
  withEngine(async () => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    assert.equal(isMusicMuted(), false);
    assert.equal(toggleMute(), true);
    assert.equal(store.get("onit.musicMuted"), "1");

    // A fresh module instance reads the stored value on load.
    const freshSpecifier = "../lib/music.ts?mute-reload=1";
    const fresh: any = await import(freshSpecifier);
    assert.equal(fresh.isMusicMuted(), true);
    assert.equal(fresh.toggleMute(), false);
    assert.equal(store.get("onit.musicMuted"), "0");
  }),
);

test(
  "mute survives a throwing localStorage",
  withEngine(() => {
    (globalThis as any).localStorage = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    };
    assert.doesNotThrow(() => toggleMute());
  }),
);

test(
  "pauses on visibilitychange and resumes",
  withEngine(async () => {
    useFakeAudio();
    const listeners: Array<() => void> = [];
    const doc = {
      hidden: false,
      addEventListener(_t: string, fn: () => void) {
        listeners.push(fn);
      },
    };
    (globalThis as any).document = doc;
    startMusic();
    const ctx = FakeAudioContext.last!;
    doc.hidden = true;
    listeners.forEach((fn) => fn());
    await sleep(400); // fades first, then suspends
    assert.equal(ctx.state, "suspended");
    doc.hidden = false;
    listeners.forEach((fn) => fn());
    assert.equal(ctx.state, "running");
  }),
);

test(
  "setFast, setTick and setDuck update state without throwing",
  withEngine(() => {
    useFakeAudio();
    startMusic();
    setFast(true);
    setTick(true);
    setDuck(true);
    const s = musicDebugState();
    assert.equal(s.fast, true);
    assert.equal(s.tick, true);
    assert.equal(s.duck, true);
  }),
);

test(
  "title campus scene: pre-gesture setScene does not autoplay, idempotent start, intro transition, and return to title",
  withEngine(() => {
    useFakeAudio();
    setScene("campus");
    assert.equal(FakeAudioContext.created, 0);
    assert.equal(musicDebugState().running, false);

    startMusic();
    assert.equal(musicDebugState().current, "campus");
    assert.equal(musicDebugState().live, 1);

    startMusic();
    assert.equal(musicDebugState().live, 1);

    setScene("intro");
    assert.equal(musicDebugState().scene, "intro");
    assert.equal(musicDebugState().current, "intro");

    stopMusic();
    setScene("campus");
    startMusic();
    const s = musicDebugState();
    assert.equal(s.current, "campus");
    assert.equal(s.live, 1);
  }),
);

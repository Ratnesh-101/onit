import { test } from "node:test";
import assert from "node:assert/strict";
import { startMusic, setLayers, stopMusic } from "../lib/music.ts";
import { setMuted } from "../lib/sound.ts";

class FakeParam {
  setValueAtTime() {}
  exponentialRampToValueAtTime() {}
}

class FakeNode {
  type = "";
  frequency = new FakeParam();
  gain = new FakeParam();
  connect() {}
  start() {}
  stop() {}
}

class FakeAudioContext {
  static oscillators: FakeNode[] = [];
  currentTime = 1;
  state = "running";
  destination = {};
  createOscillator() {
    const o = new FakeNode();
    FakeAudioContext.oscillators.push(o);
    return o;
  }
  createGain() {
    return new FakeNode();
  }
}

function withGlobals(setup: () => void, body: () => void) {
  const g = globalThis as any;
  const savedWindow = g.window;
  const savedAC = g.AudioContext;
  setup();
  try {
    body();
  } finally {
    stopMusic();
    g.window = savedWindow;
    g.AudioContext = savedAC;
    setMuted(false);
  }
}

test("music functions never throw on the server without window", () => {
  const g = globalThis as any;
  const saved = g.window;
  delete g.window;
  try {
    assert.doesNotThrow(() => {
      startMusic();
      setLayers(2);
      stopMusic();
    });
  } finally {
    stopMusic();
    g.window = saved;
  }
});

test("music functions never throw when AudioContext is missing or throws", () => {
  withGlobals(
    () => {
      const g = globalThis as any;
      g.window = {};
      delete g.AudioContext;
    },
    () => {
      assert.doesNotThrow(() => {
        startMusic();
        setLayers(4);
        stopMusic();
      });
    },
  );

  withGlobals(
    () => {
      const g = globalThis as any;
      g.window = {};
      g.AudioContext = function BrokenAudioContext() {
        throw new Error("blocked");
      };
    },
    () => {
      assert.doesNotThrow(() => {
        startMusic();
        stopMusic();
      });
    },
  );
});

test("startMusic respects isMuted from lib/sound.ts", () => {
  FakeAudioContext.oscillators = [];
  withGlobals(
    () => {
      const g = globalThis as any;
      g.window = {};
      g.AudioContext = FakeAudioContext;
      setMuted(true);
    },
    () => {
      startMusic();
      assert.equal(FakeAudioContext.oscillators.length, 0);
    },
  );
});

test("setLayers adds layers up to 4 and clamps out-of-range values", () => {
  FakeAudioContext.oscillators = [];
  withGlobals(
    () => {
      const g = globalThis as any;
      g.window = {};
      g.AudioContext = FakeAudioContext;
      setMuted(false);
    },
    () => {
      setLayers(0);
      startMusic();
      const baseCount = FakeAudioContext.oscillators.length;
      assert.equal(baseCount, 1);

      stopMusic();
      FakeAudioContext.oscillators = [];
      setLayers(99);
      startMusic();
      const maxCount = FakeAudioContext.oscillators.length;
      assert.ok(maxCount >= 4 && maxCount <= 5);

      stopMusic();
      FakeAudioContext.oscillators = [];
      setLayers(-5);
      startMusic();
      assert.equal(FakeAudioContext.oscillators.length, 1);
    },
  );
});

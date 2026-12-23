import { test } from "node:test";
import assert from "node:assert/strict";
import { duck, fightMood, limiterCurve, mixer, setMood, setVolume, getVolume, stop, scoreDebugState } from "../lib/score.ts";
import { musicDebugState } from "../lib/music.ts";
import { loopPlaying, playClip, stopLoop } from "../lib/boss/intro/loop.ts";
import { createIntroAudio } from "../lib/boss/intro/sfx.ts";
import { introGeneric, stopVoice } from "../lib/boss/voice.ts";
import { play } from "../lib/sound.ts";
import { sfx } from "../lib/boss/audio.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Param {
  value = 0;
  setValueAtTime(v: number) { this.value = v; return this; }
  linearRampToValueAtTime(v: number) { this.value = v; return this; }
  exponentialRampToValueAtTime() { return this; }
  cancelScheduledValues() { return this; }
}
const node = () => ({ gain: new Param(), frequency: new Param(), type: "", curve: null, buffer: null, loop: false,
  connect() {}, disconnect() {}, start() {}, stop() {}, setPeriodicWave() {} });

let made = 0;
let loopSources = 0;
class Ctx {
  currentTime = 1;
  state = "running";
  sampleRate = 44100;
  destination = {};
  constructor() { made++; }
  createGain = node;
  createOscillator = node;
  createBiquadFilter = node;
  createWaveShaper = node;
  createPeriodicWave() { return {}; }
  createBuffer(_c: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
  createBufferSource() {
    const n = node();
    n.start = () => { if (n.loop) loopSources++; };
    return n;
  }
  decodeAudioData() { return Promise.resolve({ duration: 8 }); }
  resume() { this.state = "running"; return Promise.resolve(); }
  suspend() { this.state = "suspended"; return Promise.resolve(); }
}

const listeners: Record<string, () => void> = {};
const doc = { hidden: false, addEventListener(t: string, fn: () => void) { listeners[t] = fn; } };
const g = globalThis as any;

function setup() {
  g.window = { addEventListener(t: string, fn: () => void) { listeners[t] = fn; } };
  g.document = doc;
  g.AudioContext = Ctx;
  g.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
}

test("one context serves music, effects, voice and the boss", async () => {
  setup();
  setMood("day", { room: "hostel" });
  play("pop");
  sfx({ type: "jump" });
  setMood("boss");
  await sleep(30);
  play("done");
  createIntroAudio().play("slam");
  playClip("intro-late");
  introGeneric();
  await sleep(30);
  stopVoice();
  assert.equal(made, 1);
  stop(0);
});

test("the same mood again does not restart; rooms and texts keep the song position", async () => {
  setup();
  stop(0);
  setMood("day", { room: "campus" });
  await sleep(350);
  const start = musicDebugState().currentPos;
  assert.ok(start > 0);
  setMood("day", { room: "campus" });
  setMood("day", { room: "cafe" });
  setMood("text", { room: "cafe" });
  setMood("day", { room: "hostel" });
  assert.equal(musicDebugState().current, "campus");
  assert.equal(musicDebugState().live, 1);
  assert.ok(musicDebugState().currentPos >= start, "the song did not go back to the top");
  // songs that start from the top would show a restart as a smaller position
  setMood("leak");
  await sleep(350);
  const at = musicDebugState().currentPos;
  setMood("leak");
  assert.ok(at > 0 && musicDebugState().currentPos >= at);
  stop(0);
});

test("a death and a retry leave the boss song playing; kneel ends it", async () => {
  setup();
  stopLoop();
  const before = loopSources;
  setMood("boss");
  await sleep(30);
  for (const mode of ["dead", "fight", "truth"]) setMood(fightMood(mode)); // death, retry, truth break
  await sleep(30);
  assert.equal(loopSources - before, 1);
  assert.equal(loopPlaying(), true);
  setMood(fightMood("won"));
  assert.equal(loopPlaying(), false);
  stop(0);
});

test("a hidden tab suspends everything, and nothing wakes it until it is back", async () => {
  setup();
  setMood("boss");
  await sleep(30);
  const c = mixer()!.c as Ctx;
  doc.hidden = true;
  listeners.visibilitychange();
  await sleep(400);
  assert.equal(c.state, "suspended");
  play("message");
  sfx({ type: "hit" });
  listeners.keydown();
  assert.equal(c.state, "suspended");
  doc.hidden = false;
  listeners.visibilitychange();
  assert.equal(c.state, "running");
  stop(0);
});

test("blocked or broken audio never reaches the game", () => {
  setup();
  g.AudioContext = class { constructor() { throw new Error("blocked"); } };
  assert.doesNotThrow(() => {
    setMood("title");
    setMood("boss");
    duck(true);
    duck(false);
    play("pop");
    sfx({ type: "win" });
    stop();
  });
  assert.equal(scoreDebugState().playing, null);
});

test("volumes are kept in range and survive blocked storage", () => {
  g.localStorage = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } };
  assert.doesNotThrow(() => setVolume("music", 2));
  assert.equal(getVolume("music"), 1);
  setVolume("effects", 0.4);
  assert.equal(getVolume("effects"), 0.4);
  setVolume("effects", 1);
  delete g.localStorage;
});

test("the limiter never reaches -1 dBFS", () => {
  const top = Math.max(...limiterCurve().map(Math.abs));
  assert.ok(top < Math.pow(10, -1 / 20), `peak ${top}`);
});

test("one speaker finishing does not lift the duck while another still talks", () => {
  setup();
  duck(true, "voice");
  duck(true, "clip");
  duck(false, "clip");
  assert.equal(scoreDebugState().ducked, true);
  duck(false, "voice");
  assert.equal(scoreDebugState().ducked, false);
});

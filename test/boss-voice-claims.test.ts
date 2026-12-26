import { test } from "node:test";
import assert from "node:assert/strict";
import { pickIntroLine, playClip, stopVoice } from "../lib/boss/voice.ts";
import { createIntroAudio } from "../lib/boss/intro/sfx.ts";
import { FLAGS } from "../lib/flags.ts";
import { setMuted } from "../lib/sound.ts";

test("pickIntroLine: fresh in-memory lastIntro beats stale localStorage when setItem throws", () => {
  const g = globalThis as any;
  const savedStorage = g.localStorage;
  try {
    g.localStorage = {
      getItem: () => "intro-epic-1",
      setItem: () => {
        throw new Error("quota");
      },
    };
    let prev = pickIntroLine("epic", 1);
    for (let i = 0; i < 20; i++) {
      const next = pickIntroLine("epic", 1);
      assert.notEqual(next, prev, `repeated ${next} on iteration ${i}`);
      prev = next;
    }
  } finally {
    if (savedStorage === undefined) delete g.localStorage;
    else g.localStorage = savedStorage;
  }
});

test("playClip: never fetches /voice/* when BOSS_VOICE is false", async () => {
  const g = globalThis as any;
  const saved = { fetch: g.fetch };
  let fetched = 0;
  g.fetch = () => {
    fetched += 1;
    return Promise.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  };
  try {
    setMuted(false);
    playClip("intro-broken-1");
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(FLAGS.BOSS_VOICE, false);
    assert.equal(fetched, 0, "BOSS_VOICE=false must never fetch /voice/*");
  } finally {
    stopVoice();
    Object.assign(g, saved);
  }
});

test("createIntroAudio: safe without browser audio", () => {
  const introAudio = createIntroAudio();
  assert.doesNotThrow(() => introAudio.play("slam"));
  let stop: (() => void) | undefined;
  assert.doesNotThrow(() => {
    stop = introAudio.laugh();
  });
  assert.doesNotThrow(() => stop?.());
});

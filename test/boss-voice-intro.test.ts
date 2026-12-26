import { test } from "node:test";
import assert from "node:assert/strict";
import {
  VOICE_TEXT, attackCall, fightClipIds, introPool, pickIntroLine, setSubtitleHandler, stopVoice, voiceFrame, voiceLine, playClip, loadClip, preloadVoice,
  type Subtitle,
} from "../lib/boss/voice.ts";
import { LAUGH, fadeLevel, forgePlan, reactionTimes } from "../lib/boss/intro/film.ts";
import { laughBounce, laughWords } from "../lib/boss/intro/draw.ts";
import { createFight } from "../lib/boss/engine.ts";
import { RARITY_ORDER } from "../lib/boss/contract.ts";
import { FLAGS } from "../lib/flags.ts";

const shown: string[] = [];
const listen = () => setSubtitleHandler((s: Subtitle) => void (s && shown.push(s.id)));

test("intro line: all six weapons, never the same twice running, 0 and 3 lies", (t) => {
  for (const w of RARITY_ORDER) {
    let last = "";
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = pickIntroLine(w, 1);
      assert.ok(introPool(w).includes(id), id);
      assert.notEqual(id, last);
      seen.add((last = id));
    }
    assert.equal(seen.size, introPool(w).length);
  }
  for (const [lies, special, share] of [[0, "intro-nolies", 1 / 2], [3, "intro-manylies", 1 / 3]] as const) {
    let n = 0;
    let last = "";
    for (let i = 0; i < 3000; i++) {
      const id = pickIntroLine("epic", lies);
      assert.notEqual(id, last);
      last = id;
      if (id === special) n++;
    }
    // a repeat is never allowed, so the share heard is p / (1 + p)
    assert.ok(Math.abs(n / 3000 - share / (1 + share)) < 0.05, `${special} ${n}`);
  }
  // the chance itself, when the last line was not the special one
  t.mock.method(Math, "random", () => 0.49);
  pickIntroLine("epic", 1);
  assert.equal(pickIntroLine("epic", 0), "intro-nolies");
  assert.notEqual(pickIntroLine("epic", 3), "intro-manylies");
});

test("laugh: one HA and one bounce per hit, growing, inside the picture", () => {
  assert.deepEqual(Object.keys(LAUGH), ["broken", "common", "rare"]);
  for (const w of RARITY_ORDER) {
    const hits = LAUGH[w]?.hits ?? [];
    const words = laughWords(w, 9);
    assert.equal(words.length, hits.length);
    words.forEach((x, i) => {
      assert.ok(i === 0 || (x.size > words[i - 1].size && x.x - words[i - 1].x > 1.3 * x.size), "bigger, no overlap");
      assert.ok(x.x - x.size > 0 && x.x + x.size < 960);
    });
    for (const at of hits) {
      assert.ok(laughBounce(w, at + 0.12) > 10);
      assert.equal(laughWords(w, at - 0.001).length, hits.indexOf(at));
    }
  }
});

test("reaction shot lasts until laugh, line and 0.2 s; the fade leads and follows speech", () => {
  const plan = forgePlan([], 0, 0);
  for (const w of RARITY_ORDER) {
    const { lineAt, end } = reactionTimes(w, plan.reactAt, 3);
    assert.equal(lineAt, plan.reactAt + (LAUGH[w]?.length ?? 0));
    assert.ok(Math.abs(end - lineAt - 3.2) < 1e-9);
  }
  const spans = [{ from: 2, to: 4 }];
  assert.equal(fadeLevel(1.75, spans), 1);
  assert.ok(Math.abs(fadeLevel(2, spans) - 0.2) < 1e-9);
  assert.ok(Math.abs(fadeLevel(4.4, spans) - 0.6) < 1e-9);
  assert.equal(fadeLevel(4.81, spans), 1);
});

test("BOSS_VOICE=false disables loadClip, preloadVoice, and playClip without fetching", async () => {
  const g = globalThis as any;
  const saved = { fetch: g.fetch };
  let fetched = 0;
  g.fetch = async () => {
    fetched++;
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) };
  };
  try {
    assert.equal(FLAGS.BOSS_VOICE, false);
    assert.equal(await loadClip("intro-rare-1"), null);
    await preloadVoice(["intro-rare-1", "atk-thumb-1"]);
    const cut = playClip("intro-rare-1");
    cut();
    assert.equal(fetched, 0);
  } finally {
    Object.assign(g, saved);
  }
});

test("new attacks have lines; unknown ids are harmless", () => {
  listen();
  for (const a of ["typing", "calendar", "reschedule", "copy"]) {
    stopVoice();
    shown.length = 0;
    attackCall(a);
    assert.deepEqual(shown, [`atk-${a}`]);
  }
  assert.equal(voiceLine("atk-nothing"), false);
  assert.ok(fightClipIds().includes("atk-mute") && !fightClipIds().some((id) => id.startsWith("intro-")));
  stopVoice();
});

test("the fight drives the voice: warn, truth break, verdict, phase line, win", () => {
  listen();
  stopVoice();
  shown.length = 0;
  const f = createFight({ stats: { food: 1, strength: 1, focus: 1 }, weapon: "epic", lies: [], cracks: 0, chaiBonus: 0, seed: 1 });
  f.events.push({ type: "warn", attack: "thumb" });
  voiceFrame(f);
  assert.match(shown.at(-1)!, /^atk-thumb/);
  f.events.length = 0;
  f.mode = "truth";
  f.truthIndex = 0;
  voiceFrame(f);
  assert.equal(shown.at(-1), "truth-careful");
  voiceFrame(f, { ok: false });
  assert.equal(shown.at(-1), "truth-excuse");
  f.mode = "fight";
  voiceFrame(f);
  assert.equal(shown.at(-1), "truth-excuse", "the phase line waits for him to finish");
  f.mode = "won";
  voiceFrame(f);
  assert.equal(shown.at(-1), "defeat");
  stopVoice();
});

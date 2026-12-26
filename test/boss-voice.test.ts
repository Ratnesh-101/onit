import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  VOICE_TEXT,
  setSubtitleHandler,
  beginFight,
  stopVoice,
  introGeneric,
  introRarity,
  attackCall,
  hitBoss,
  hitPlayer,
  chaiLine,
  phaseLine,
  truthStart,
  truthQuote,
  truthVerdict,
  deathLine,
  defeatLine,
  lastWordsLine,
  setVoiceEnabled,
  muteAll,
  introPool,
  type Subtitle,
} from "../lib/boss/voice.ts";
import { isMuted, setMuted } from "../lib/sound.ts";
import { isMusicMuted, toggleMute } from "../lib/music.ts";

// Captures every subtitle the voice sends. Node has no window, so no audio plays here.
const shown: Subtitle[] = [];
setSubtitleHandler((s) => {
  shown.push(s);
});

function lastLine(): string | null {
  for (let i = shown.length - 1; i >= 0; i--) {
    const s = shown[i];
    if (s) return s.id;
    return null;
  }
  return null;
}

function reset(): void {
  shown.length = 0;
  stopVoice();
  shown.length = 0;
}

test("voice text covers every line in the brief", () => {
  assert.equal(VOICE_TEXT["intro-late"], "You're late. I already told them yes.");
  assert.equal(VOICE_TEXT["intro-adorable"], "Oh. Oh, that's adorable.");
  assert.equal(VOICE_TEXT["atk-deadline"], "End of day?");
  assert.equal(VOICE_TEXT["truth-no"], "No? What do you mean, no? What is that?");
  assert.equal(VOICE_TEXT["phase-25"], "I can do Sunday. I can do SUNDAY!");
  assert.equal(VOICE_TEXT["defeat-cant"], "...you can just say that?");
});

test("server safe: every call returns without throwing when there is no window", () => {
  reset();
  beginFight(false);
  assert.doesNotThrow(() => introGeneric());
  assert.doesNotThrow(() => introRarity("legendary"));
  assert.doesNotThrow(() => attackCall("replyall"));
  assert.doesNotThrow(() => hitBoss());
  assert.doesNotThrow(() => hitPlayer());
  assert.doesNotThrow(() => chaiLine());
  assert.doesNotThrow(() => phaseLine(60));
  assert.doesNotThrow(() => truthStart(1));
  assert.doesNotThrow(() => truthQuote());
  assert.doesNotThrow(() => truthVerdict("excuse"));
  assert.doesNotThrow(() => deathLine(3));
  assert.doesNotThrow(() => defeatLine());
  assert.doesNotThrow(() => lastWordsLine());
  assert.doesNotThrow(() => stopVoice());
  reset();
});

test("subtitles show for every line even with voice off or files missing", () => {
  reset();
  setVoiceEnabled(false);
  beginFight(false);
  assert.equal(introRarity("mythical"), true);
  assert.ok(introPool("mythical").includes(lastLine()!));
  stopVoice();
  assert.equal(phaseLine(25), true);
  assert.equal(lastLine(), "phase-25");
  stopVoice();
  assert.equal(truthVerdict("no"), true);
  assert.equal(lastLine(), "truth-no");
  stopVoice();
  assert.equal(defeatLine(), true);
  assert.equal(lastLine(), "defeat");
  stopVoice();
  setVoiceEnabled(true);
  reset();
});

test("a louder line interrupts a quieter one; a quieter one cannot cut a louder one", () => {
  reset();
  beginFight(false);
  assert.equal(phaseLine(25), true);
  assert.equal(hitBoss(), false, "hit reaction must not cut a phase line");
  assert.equal(attackCall("thumb"), false, "attack call must not cut a phase line");
  assert.equal(truthStart(0), true, "truth break must cut a phase line");
  assert.equal(lastLine(), "truth-careful");
  reset();
});

test("retry skips intro lines entirely", () => {
  reset();
  beginFight(true);
  assert.equal(introGeneric(), false);
  assert.equal(introRarity("epic"), false);
  assert.equal(shown.length, 0);
  beginFight(false);
  assert.equal(introRarity("epic"), true);
  reset();
});

test("attack calls: first use of each attack always, then about 1 in 3", () => {
  reset();
  const realRandom = Math.random;
  try {
    Math.random = () => 0.99; // never passes the 1-in-3 roll
    beginFight(false);
    assert.equal(attackCall("thumb"), true, "first use plays");
    stopVoice();
    assert.equal(attackCall("thumb"), false, "second use is rolled and fails");
    assert.equal(attackCall("notify"), true, "first use of another attack plays");
    stopVoice();
    Math.random = () => 0.1; // passes the roll
    assert.equal(attackCall("thumb"), true, "a passing roll plays");
  } finally {
    Math.random = realRandom;
    reset();
  }
});

test("hit reactions: at most one per 6 s, and never the same line twice running", (t: TestContext) => {
  reset();
  let now = 100000;
  t.mock.method(Date, "now", () => now);
  const realRandom = Math.random;
  try {
    Math.random = () => 0; // always the first option, so repeats would show
    beginFight(false);
    assert.equal(hitBoss(), true);
    const first = lastLine();
    stopVoice();
    assert.equal(hitPlayer(), false, "within 6 s of the last reaction");
    now += 6001;
    let prev = first;
    for (let i = 0; i < 4; i++) {
      stopVoice();
      assert.equal(hitBoss(), true);
      const id = lastLine();
      assert.notEqual(id, prev, "same reaction twice running");
      prev = id;
      now += 6001;
    }
  } finally {
    Math.random = realRandom;
    reset();
  }
});

test("muteAll mutes sound and music but keeps subtitles", () => {
  reset();
  muteAll(true);
  assert.equal(isMuted(), true);
  assert.equal(isMusicMuted(), true);
  beginFight(false);
  assert.equal(phaseLine(60), true);
  assert.equal(lastLine(), "phase-60");
  stopVoice();
  muteAll(false);
  assert.equal(isMuted(), false);
  assert.equal(isMusicMuted(), false);
  if (isMusicMuted()) toggleMute();
  setMuted(false);
  reset();
});

test("last words wait two seconds of silence, then the quiet line", async () => {
  reset();
  lastWordsLine();
  assert.equal(lastLine(), null, "silent at first");
  await new Promise((r) => setTimeout(r, 2150));
  assert.equal(lastLine(), "defeat-cant");
  reset();
});

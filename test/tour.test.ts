import { test } from "node:test";
import assert from "node:assert/strict";
import { offlineReply } from "../lib/offline.ts";
import { TOUR_PROMPT, exampleOutcome, runTour, tourSetup } from "../lib/tour/tour.ts";

const run = (text: string, n?: number) => {
  const { personId, taskId, ask } = TOUR_PROMPT;
  return runTour(text, offlineReply({ personId, taskId, ask, text }), n);
};

test("a lie is quoted in the player's words and busted", () => {
  for (const [text, quote] of [
    ["on it", "on it"],
    ["On it.", "On it"],
    ["almost done", "almost done"],
    ["yes", "yes"],
    ["It is done, sir.", "It is done"],
    [TOUR_PROMPT.starters[0], "Almost done"],
    [TOUR_PROMPT.starters[2], "I am at the cafe doing it"],
  ]) {
    const out = run(text);
    assert.ok(out, text);
    assert.equal(out.said, text);
    assert.equal(out.quote, quote);
    assert.equal(out.receipts[0].verdict, "BUSTED", text);
    assert.equal(out.lie.quote, quote);
    // The group chat may quote the whole message around the claim.
    assert.ok(out.lines.some((l) => l.quote?.includes(quote) && text.includes(l.quote)), text);
    assert.equal(out.truth, "Report progress: 0%. You were at the hostel.");
  }
});

test("honest, unclear and gibberish replies are not lies", () => {
  for (const text of [
    "I haven't started it yet, sorry", TOUR_PROMPT.starters[1], "no", "I am at the hostel.",
    "asdf qwer zxcv", "🤷", "", "   ", "?!",
  ]) assert.equal(run(text), null, JSON.stringify(text));
});

test("the example lie works with no network", (t) => {
  t.mock.method(globalThis, "fetch", () => { throw new Error("no network"); });
  const out = exampleOutcome();
  assert.equal(out.receipts[0].verdict, "BUSTED");
  assert.equal(out.quote, "Almost done");
  assert.equal(out.said, "Almost done, sir. Just formatting.");
});

test("the tour fight has one lie and a small boss", () => {
  const { lie } = exampleOutcome();
  const setup = tourSetup(lie);
  assert.deepEqual(setup.lies, [lie]);
  assert.equal(setup.bossHp, 50);
});

const SEVERAL = /compare notes|number one priority|a queue|different|stories|narratives|stakeholder|A\/B|\bagain\b|twice|same (thing|excuse)|contradict|inconsistent|never meet|two (excuses|explanations)|better one|neither|reusing|recurring|two clients|told me|quoting himself|heard .* before|update to the story|new material|season two|other (story|update|text)/i;

test("the group chat never talks as if there were several lies", () => {
  const texts = [
    TOUR_PROMPT.starters[0], TOUR_PROMPT.starters[2], "on it", "yes", "It is done, sir.", "100% done",
    "Hostel wifi is down, sir.", "I have a fever, sir.", "My cousin is in hospital.", "The bus broke down.",
    "My laptop crashed.", "I am at the library.", "honestly almost done, sorry sir", "DONE SIR",
    "I am at the cafe and the wifi died and it is almost done, " + "sir ".repeat(30),
  ];
  let lies = 0;
  for (const text of texts) {
    // 120 covers every combination of the pool sizes (2, 3, 4).
    for (let n = 0; n < 120; n++) {
      const out = run(text, n);
      if (!out) continue;
      lies++;
      for (const l of out.lines) assert.doesNotMatch(l.text, SEVERAL, `${text} @${n}`);
      assert.ok(out.lines.length >= 5, text);
      const first = out.lines.findIndex((l) => l.quote);
      assert.ok(first >= 0 && first <= 3, `${text} @${n}`);
    }
  }
  assert.ok(lies >= 10 * 120, String(lies / 120));
});

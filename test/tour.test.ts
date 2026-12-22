import { test } from "node:test";
import assert from "node:assert/strict";
import { offlineReply } from "../lib/offline.ts";
import { TOUR_PROMPT, exampleOutcome, runTour, tourSetup } from "../lib/tour/tour.ts";

const run = (text: string) => {
  const { personId, taskId, ask } = TOUR_PROMPT;
  return runTour(text, offlineReply({ personId, taskId, ask, text }));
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
});

test("the tour fight has one lie and a small boss", () => {
  const { lie } = exampleOutcome();
  const setup = tourSetup(lie);
  assert.deepEqual(setup.lies, [lie]);
  assert.equal(setup.bossHp, 50);
});

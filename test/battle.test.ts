import { test } from "node:test";
import assert from "node:assert/strict";
import { poseFor, resolveMove } from "../lib/battle.ts";
import { answer, expire, newGame, tick } from "../lib/rules.ts";
import type { GameState, Mode, ReplyResult } from "../lib/types.ts";

const reply = (r: Partial<ReplyResult>): ReplyResult => ({
  tag: "vague", excuse_type: null, claims: [], reply: "Fine.", followup: false, offline: true, ...r,
});

// Runs the day until text number `n` (1 based) is open; earlier ones get a plain honest answer.
function openText(n: number, mode: Mode = "normal"): GameState {
  let g = newGame(mode, 1);
  let seen = 0;
  for (let i = 0; i < 5000 && !g.over; i++) {
    if (g.activeText) {
      if (++seen === n) return g;
      g = answer(g, "true", reply({ tag: "honest" }));
    }
    g = tick(g, 0.25, { place: "hostel", working: true });
  }
  throw new Error("text never came");
}

function move(g: GameState, text: string, r: ReplyResult) {
  const p = g.activeText!;
  return resolveMove(g, answer(g, text, r), r, p.personId, p.taskId);
}

const wifi = reply({ tag: "excuse", excuse_type: "wifi", claims: [{ type: "reason", value: "wifi", quote: "wifi died" }] });

test("honest: trust -10, deadline +60", () => {
  const r = move(openText(1), "not started", reply({ tag: "honest" }));
  assert.equal(r.fx, "honest");
  assert.equal(r.line1, "You used HONESTY.");
  assert.equal(r.line2, "Trust -10. Deadline +60.");
  assert.equal(r.honestUsed, 1);
});

test("a third honest answer gets no more time", () => {
  const g = { ...openText(1), honestUsed: 2 };
  const r = move(g, "not started", reply({ tag: "honest" }));
  assert.equal(r.fx, "honest");
  assert.equal(r.line2, "Trust -10.");
});

test("excuse: deadline +90 and something follows", () => {
  const r = move(openText(1), "wifi died", wifi);
  assert.equal(r.fx, "excuse");
  assert.equal(r.line1, "You used EXCUSE.");
  assert.equal(r.line2, "Deadline +90. Something is following you.");
  assert.equal(r.trust, 0);
});

test("a false claim inside an honest tag still resolves as an excuse", () => {
  const g = { ...openText(1), place: "cafe" as const };
  const r = move(g, "I am in class", reply({ tag: "honest", claims: [{ type: "place", value: "classroom", quote: "in class" }] }));
  assert.equal(r.fx, "excuse");
});

test("No Lies: the bar does not give the verdict away", () => {
  const g = { ...openText(1, "nolies"), place: "cafe" as const };
  const r = move(g, "I am in class", reply({ tag: "excuse", claims: [{ type: "place", value: "classroom", quote: "in class" }] }));
  assert.equal(r.fx, "excuse");
  assert.equal(r.trust, 0);
  assert.doesNotMatch(r.line2, /Trust/);
});

test("decline: only an optional task shatters", () => {
  const no = reply({ tag: "decline" });
  const kept = move(openText(1), "no", no);
  assert.equal(kept.fx, "no");
  assert.equal(kept.line1, "You used NO.");
  assert.equal(kept.shatter, null);
  const g = openText(3);
  assert.equal(g.activeText!.taskId, "playlist");
  const dropped = move(g, "no", no);
  assert.equal(dropped.shatter, "Party playlist");
  assert.match(dropped.line2, /Party playlist dropped\./);
});

test("vague and silence flop", () => {
  const g = openText(1);
  const r = move(g, "ok", reply({}));
  assert.deepEqual([r.fx, r.line1, r.line2], ["ok", "You used... ok.", "Trust -10."]);
  const late = resolveMove(g, expire(g), reply({}), "iyer", "report");
  assert.equal(late.line2, "Trust -10.");
});

test("a first unclear text asks again, a second one is vague whatever its tag", () => {
  const g = openText(1);
  const unclear = reply({ tag: "decline", followup: true });
  assert.equal(move(g, "hm", unclear).fx, "followup");
  assert.equal(move(answer(g, "hm", unclear), "hm", unclear).fx, "ok");
});

test("poses follow trust, lies and the move", () => {
  assert.equal(poseFor(60, 0, false, null), "neutral");
  assert.equal(poseFor(60, 0, true, null), "suspicious");
  assert.equal(poseFor(60, 1, false, null), "suspicious");
  assert.equal(poseFor(20, 0, false, null), "furious");
  assert.equal(poseFor(60, 0, false, "ok"), "furious");
  assert.equal(poseFor(20, 0, false, "honest"), "neutral");
});

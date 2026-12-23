import { test } from "node:test";
import assert from "node:assert/strict";
import { detectClaims, mergeClaims } from "../lib/detect.ts";
import { buildCard, buildLeak, templateBanter } from "../lib/leak.ts";
import { offlineReply } from "../lib/offline.ts";
import { answer, newGame, reckon, score } from "../lib/rules.ts";
import type { GameState, Receipt, Verdict } from "../lib/types.ts";

function play(text: string, progress = 0) {
  const base = newGame("normal", 1);
  const s: GameState = {
    ...base,
    place: "hostel",
    tasks: base.tasks.map((t) => (t.id === "report" ? { ...t, progress: t.workMinutes * progress } : t)),
    activeText: { id: "x", at: 540, personId: "iyer", taskId: "report", ask: "?", starters: ["a", "b", "c"] },
  };
  const o = offlineReply({ personId: "iyer", taskId: "report", text, ask: "?" });
  const sent = answer(s, text, { ...o, claims: mergeClaims(o.claims, detectClaims(text, "report"), text) });
  return { sent, ...reckon(sent) };
}

test("every false claim in one message is shown, and it costs once", () => {
  const two = play("90 percent done, im at the cafe");
  assert.deepEqual(two.receipts.map((r) => [r.verdict, r.quote, r.trustChange]), [
    ["BUSTED", "im at the cafe", -30],
    ["BUSTED", "90 percent done", 0],
  ]);
  const one = play("im at the cafe");
  assert.deepEqual(two.state.trust, one.state.trust);
  assert.equal(score(two.state), score(one.state));
  assert.equal(buildCard(two.state).rank, buildCard(one.state).rank);
  for (let n = 0; n < 12; n++) {
    const chat = buildLeak(two.receipts, two.state.lies, undefined, n);
    const all = chat.map((l) => l.text).join("\n");
    assert.match(all, /at the hostel desk/i);
    assert.match(all, /project report was at 0%/i);
    assert.equal(chat.filter((l) => l.quote).length, 1);
  }
});

test("a true percentage or place is never busted", () => {
  const truePct = play("90 percent done, im at the cafe", 0.9);
  assert.deepEqual(truePct.receipts.map((r) => r.quote), ["im at the cafe"]);
  const truePlace = play("90 percent done, im at the hostel");
  assert.deepEqual(truePlace.receipts.map((r) => r.quote), ["90 percent done"]);
  const allTrue = play("90 percent done, im at the hostel", 0.9);
  assert.ok(allTrue.receipts.every((r) => r.verdict !== "BUSTED"));
});

test("every template that takes a fact reads as a sentence", () => {
  const facts: [string, string][] = [
    ["Said they were at the cafe", "Was at the hostel desk"],
    ["Said they were at the cafe", "Was outside"],
    ["Said the project report was 90% done", "Project report was at 0% when you said this (9:00 AM)"],
    ["Said they were on it", "Project report was at 0% when you said this (9:00 AM), now 40%"],
    ["Said the project report was done", "Project report was at 20% when you said this (9:00 AM)"],
    ["Blamed wifi", "Told Kavya it was health"],
    ["Blamed wifi", "Told Arjun the same thing"],
    ["Gave an excuse", "Nobody can prove otherwise"],
  ];
  const broken = /\b(checked|says|by|contradicted) (was|told|project)\b|\b(know|checked|says) \.|\byou said\b|[{}]|undefined|\.\./i;
  const verdicts: Verdict[] = ["BUSTED", "WIFI_AGAIN", "CONTRADICTED", "CLOSE_CALL"];
  for (const [claim, fact] of facts)
    for (const verdict of verdicts)
      for (const quote of ["im at the cafe", "", "honestly the wifi died on me today sir"]) {
        const r: Receipt = { lieId: "l1", personId: "iyer", quote, claim, fact, verdict, trustChange: -30 };
        // A fresh object takes the next set of lines, so this walks all of them.
        for (let i = 0; i < 4; i++) {
          for (const line of templateBanter([{ ...r }])) {
            assert.doesNotMatch(line, broken);
            assert.ok(line.split(/\s+/).length <= 14 && line.length <= 90, line);
          }
        }
        for (let n = 0; n < 12; n++)
          for (const l of buildLeak([r], [], undefined, n)) assert.doesNotMatch(l.text, broken);
      }
});

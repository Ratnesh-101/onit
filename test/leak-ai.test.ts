import { test } from "node:test";
import assert from "node:assert/strict";
import { banterFacts, buildLeak, misreads } from "../lib/leak.ts";
import type { Lie, Receipt } from "../lib/types.ts";

const base = { lieId: "lie-1", personId: "iyer", verdict: "BUSTED" } as const;
const done: Receipt = { ...base, quote: "The report is done", claim: "Said the project report was done", fact: "Project report was at 0% when you said this (9:18 AM)", trustChange: -30 };
const place: Receipt = { ...base, quote: "I am in the classroom", claim: "Said they were at the classroom", fact: "Was at the hostel desk", trustChange: 0 };
const almost: Receipt = { ...base, quote: "Almost done", claim: "Said it was almost done", fact: "Project report was at 0% when you said this (9:06 AM)", trustChange: -30 };

test("AI lines that state his lie as a fact, or talk to him, are refused", () => {
  // the first three came from the live model on 24 December 2026
  for (const line of [
    "the report is done!! and the timeline is doing acrobatics",
    "oh lovely, the report is done and reality is filing complaints!!",
    "The report is done, yet the report was at 0%.",
    "Project report was at 0% when you said this",
    "he was at the classroom",
    "he was in the classroom, which is brave",
  ]) assert.equal(misreads([line], [done, place]), true, line);
});

test("AI lines that report, deny or quote his lie are kept", () => {
  for (const line of [
    'he typed "the report is done" with his whole chest',
    "he said the report is done and i nearly clapped",
    "The report was not done, and I looked.",
    "he shouted THE REPORT IS DONE while nothing existed!!",
    "The statement that the report is complete contradicts documented progress.",
    "great launch, but the report was still at zero percent",
    "he said he was at the classroom. we have legs",
  ]) assert.equal(misreads([line], [done, place]), false, line);
  assert.equal(misreads(["almost done at 0%?? that is PERFORMANCE art!!"], [almost]), false);
});

test("the model gets one fact per message, worded about him", () => {
  const facts = banterFacts([done, place]);
  assert.equal(facts.length, 1);
  assert.equal(facts[0].the_truth, "the project report was at 0% when he sent that");
  assert.doesNotMatch(JSON.stringify(facts), /\b(you|they were)\b/i);
});

test("after being caught in person, the lies left in that message still reach the chat and the AI", () => {
  const left: Receipt = { ...done, trustChange: 0 };
  const also: Receipt = { ...place, trustChange: 0 };
  const lie = { id: "lie-1", personId: "iyer", text: "The report is done, sir. I am in the classroom." } as Lie;
  for (const receipts of [[left], [left, also]]) {
    assert.equal(banterFacts(receipts).length, 1);
    for (let n = 0; n < 12; n++) {
      const chat = buildLeak(receipts, [lie], undefined, n);
      assert.equal(chat.filter((l) => l.quote).length, 1);
      assert.ok(chat.some((l) => /project report was (?:at 0%|not done)/i.test(l.text)));
    }
  }
});

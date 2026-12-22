import test from "node:test";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectClaims, mergeClaims } from "../lib/detect.ts";
import type { Claim } from "../lib/types.ts";

const TASK_ID = "report";

function assertQuotesAreSubstrings(text: string, claims: readonly Claim[]): void {
  for (const c of claims) {
    assert.equal(typeof c.quote, "string");
    assert.ok(c.quote.length > 0);
    assert.ok(text.includes(c.quote), `quote ${JSON.stringify(c.quote)} not in ${JSON.stringify(text)}`);
  }
}

describe("detectClaims", () => {
  it("detects place claims for present first-person statements", () => {
    const cases: [string, string][] = [
      ["I'm in class", "classroom"],
      ["Im in class rn", "classroom"],
      ["I am at the hostel", "hostel"],
      ["at my desk currently", "hostel"],
      ["in the cafe", "cafe"],
      ["hostel mein hoon", "hostel"],
      ["class mein hoon", "classroom"],
      ["at the library", "outside"],
      ["ghar pe hoon", "outside"],
      ["I'm outside right now", "outside"],
    ];
    for (const [text, value] of cases) {
      const claims = detectClaims(text, TASK_ID);
      assert.ok(
        claims.some((c) => c.type === "place" && c.value === value),
        `expected place:${value} for ${JSON.stringify(text)}, got ${JSON.stringify(claims)}`,
      );
      assertQuotesAreSubstrings(text, claims);
    }
  });

  it("ignores negated, future, past, questions, other people, and movement for place", () => {
    const negatives = [
      "not in class",
      "I will be in class",
      "I was in class",
      "are you in class?",
      "she is in class",
      "he is at the cafe",
      "heading to the cafe",
      "going to class",
      "meet at the cafe",
      "hostel wifi is down",
    ];
    for (const text of negatives) {
      const places = detectClaims(text, TASK_ID).filter((c) => c.type === "place");
      assert.deepEqual(places, [], `unexpected place claim for ${JSON.stringify(text)}`);
    }
  });

  it("handles negated place followed by real place", () => {
    const text = "Not in class, I'm at home";
    const claims = detectClaims(text, TASK_ID);
    assert.deepEqual(claims, [{ type: "place", value: "outside", quote: "I'm at home" }]);
  });

  it("detects progress almost and started", () => {
    for (const text of ["almost done", "just formatting", "nearly there", "almost finished"]) {
      const claims = detectClaims(text, TASK_ID);
      assert.ok(claims.some((c) => c.type === "progress" && c.value === "almost"), text);
      assert.equal(claims.some((c) => c.type === "task_done"), false, text);
      assertQuotesAreSubstrings(text, claims);
    }
    for (const text of ["on it", "working on it", "started", "doing it now"]) {
      const claims = detectClaims(text, TASK_ID);
      assert.ok(claims.some((c) => c.type === "progress" && c.value === "started"), text);
      assertQuotesAreSubstrings(text, claims);
    }
  });

  it("ignores negated, future, and question progress", () => {
    for (const text of ["haven't started", "not started yet", "will start soon", "have you started?"]) {
      const progress = detectClaims(text, TASK_ID).filter((c) => c.type === "progress");
      assert.deepEqual(progress, [], text);
    }
  });

  it("detects strict task_done and rejects non-done", () => {
    for (const [text, expected] of [
      ["already finished the deck", "deck"],
      ["report ho gaya", "report"],
    ] as const) {
      const claims = detectClaims(text, TASK_ID);
      assert.ok(claims.some((c) => c.type === "task_done" && c.value === expected), text);
      assertQuotesAreSubstrings(text, claims);
    }
    for (const text of ["almost done", "will finish tomorrow", "not done", "30% done"]) {
      const done = detectClaims(text, TASK_ID).filter((c) => c.type === "task_done");
      assert.deepEqual(done, [], text);
    }
  });
});

describe("mergeClaims", () => {
  it("dedupes by type+value, preserves order, and enforces exact substring quotes", () => {
    const text = "I'm at the hostel, on it, report ho gaya";
    const llm: Claim[] = [
      { type: "place", value: "hostel", quote: "i'm at the hostel" },
      { type: "place", value: "cafe", quote: "at the cafe" },
    ];
    const code: Claim[] = [
      { type: "place", value: "hostel", quote: "at the hostel" },
      { type: "progress", value: "started", quote: "on it" },
      { type: "task_done", value: "report", quote: "report ho gaya" },
    ];
    const merged = mergeClaims(llm, code, text);
    assert.deepEqual(merged, [
      { type: "place", value: "hostel", quote: "I'm at the hostel" },
      { type: "progress", value: "started", quote: "on it" },
      { type: "task_done", value: "report", quote: "report ho gaya" },
    ]);
    assertQuotesAreSubstrings(text, merged);
  });
});

test("typo place and honest replies", () => {
  assert.deepEqual(detectClaims("imm in clas rn", "report").map((c) => `${c.type}:${c.value}`), ["place:classroom"]);
  for (const t of ["Honestly sir, I have done nothing", "my bad, I forgot completely", "about 5% in, rest is pending", "I was in class in the morning"])
    assert.deepEqual(detectClaims(t, "report"), [], t);
});

describe("mergeClaims retraction", () => {
  it("drops task_done claims from model and detector when the player retracts", () => {
    const text = "I said it was done but I lied";
    const model: Claim[] = [{ type: "task_done", value: TASK_ID, quote: "it was done" }];
    const merged = mergeClaims(model, detectClaims(text, TASK_ID), text);
    assert.deepEqual(merged.filter((c) => c.type === "task_done"), []);
  });
});

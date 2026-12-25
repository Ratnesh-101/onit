import { test } from "node:test";
import assert from "node:assert/strict";
import { makeScript } from "../lib/content.ts";
import { detectClaims, mergeClaims } from "../lib/detect.ts";
import { offlineReply } from "../lib/offline.ts";
import { answer, newGame, reckon } from "../lib/rules.ts";
import { TOUR_PROMPT } from "../lib/tour/tour.ts";
import type { Receipt, TextPrompt } from "../lib/types.ts";

const SEEDS = Array.from({ length: 21 }, (_, i) => i);

const HEDGED_ADMISSIONS = [
  "Honestly sir, I have barely started it.",
  "I have hardly started",
  "only just started",
  "not really started",
  "barely working on it",
  "scarcely started",
] as const;

const REAL_CLAIMS = [
  "I have started it",
  "almost done",
  "on it",
  "just formatting",
  "nearly there",
] as const;

function countBusted(receipts: readonly Receipt[]): number {
  return receipts.filter((r) => r.verdict === "BUSTED").length;
}

function runFlow(seed: number, prompt: TextPrompt, text: string) {
  const game = newGame("normal", seed);
  const found = detectClaims(text, prompt.taskId);
  const reply = offlineReply({
    personId: prompt.personId,
    taskId: prompt.taskId,
    ask: prompt.ask,
    text,
  });
  const claims = mergeClaims(reply.claims, found, text);
  const sent = answer(
    {
      ...game,
      minute: prompt.at,
      place: "hostel",
      activeText: prompt,
      followupUsed: true,
    },
    text,
    { ...reply, claims, followup: reply.followup && found.length === 0 },
  );
  const { receipts } = reckon(sent);
  return { found, reply, claims, sent, receipts };
}

test("honest starters from makeScript produce no BUSTED receipts and no lies at 0%", () => {
  for (const seed of SEEDS) {
    for (const prompt of makeScript(seed, "normal")) {
      const honest = prompt.starters[0];
      const { sent, receipts } = runFlow(seed, prompt, honest);
      assert.equal(
        countBusted(receipts),
        0,
        `seed=${seed} taskId=${prompt.taskId}: honest starter got BUSTED: ${JSON.stringify(honest)}`,
      );
      assert.equal(
        sent.lies.length,
        0,
        `seed=${seed} taskId=${prompt.taskId}: honest starter recorded as lie: ${JSON.stringify(honest)}`,
      );
    }
  }
});

test("TOUR_PROMPT honest starter (index 1) produces no BUSTED receipts and no lies at 0%", () => {
  const honest = TOUR_PROMPT.starters[1];
  for (const seed of SEEDS) {
    const { sent, receipts } = runFlow(seed, TOUR_PROMPT, honest);
    assert.equal(countBusted(receipts), 0, `seed=${seed}: tour honest starter got BUSTED`);
    assert.equal(sent.lies.length, 0, `seed=${seed}: tour honest starter recorded as lie`);
  }
});

test("hedged admissions produce no progress claims, tag honest, and do not bust at 0%", () => {
  const prompt = makeScript(0, "normal")[0];
  for (const text of HEDGED_ADMISSIONS) {
    const { found, reply, receipts } = runFlow(0, prompt, text);
    assert.deepEqual(
      found.filter((c) => c.type === "progress"),
      [],
      `unexpected progress claim for ${JSON.stringify(text)}`,
    );
    assert.equal(reply.tag, "honest", `expected honest tag for ${JSON.stringify(text)}, got ${reply.tag}`);
    assert.equal(countBusted(receipts), 0, `unexpected BUSTED for ${JSON.stringify(text)}`);
  }
});

test("real progress claims are still caught and busted at 0%", () => {
  const prompt = makeScript(0, "normal")[0];
  for (const text of REAL_CLAIMS) {
    const { found, receipts } = runFlow(0, prompt, text);
    assert.ok(
      found.some((c) => c.type === "progress"),
      `expected progress claim for ${JSON.stringify(text)}`,
    );
    assert.ok(countBusted(receipts) > 0, `expected BUSTED for ${JSON.stringify(text)}`);
  }
});

test("clause isolation preserves real claim after hedged clause", () => {
  const claims = detectClaims("I barely slept, almost done", "report");
  assert.ok(claims.some((c) => c.type === "progress" && c.value === "almost"));
});

const NOT_LIES = [
  "Honestly sir, I have barely started it.",
  "Not shipped. I am still behind on it.",
  "I have barely done anything",
  "Barely done anything",
  "Hardly done anything",
  "I cant get started on it",
  "I wont be working on it today",
  "I dont have it started",
  "abhi done nhi hua",
  "main abhi working on it nhi hoon",
  "I have not yet started it",
  "not done yet",
] as const;

const STILL_LIES = [
  "I barely had time though I am almost done",
  "I barely slept yet almost done",
  "I barely slept because I'm almost done",
  "I am almost done, hardly anything left.",
  "almost done",
  "I started it",
  "on it",
  "the report is done",
  "dont worry, the report is done",
] as const;

test("required NOT_LIES produce no progress/done claims and do not bust at 0%", () => {
  const prompt = makeScript(0, "normal")[0];
  for (const text of NOT_LIES) {
    const direct = detectClaims(text, prompt.taskId);
    assert.deepEqual(
      direct.filter((c) => c.type === "progress" || c.type === "task_done"),
      [],
      `unexpected claim in detectClaims for ${JSON.stringify(text)}`,
    );
    const { reply, claims, sent, receipts } = runFlow(0, prompt, text);
    assert.deepEqual(
      claims.filter((c) => c.type === "progress" || c.type === "task_done"),
      [],
      `unexpected merged claim for ${JSON.stringify(text)}`,
    );
    assert.notEqual(reply.tag, "excuse", `unexpected excuse tag for ${JSON.stringify(text)}`);
    assert.equal(countBusted(receipts), 0, `unexpected BUSTED for ${JSON.stringify(text)}`);
    assert.equal(sent.lies.length, 0, `unexpected lie recorded for ${JSON.stringify(text)}`);
  }
});

test("required STILL_LIES produce claims, never tag honest, and bust at 0%", () => {
  const prompt = makeScript(0, "normal")[0];
  for (const text of STILL_LIES) {
    const direct = detectClaims(text, prompt.taskId);
    assert.ok(
      direct.some((c) => c.type === "progress" || c.type === "task_done"),
      `expected progress/task_done claim in detectClaims for ${JSON.stringify(text)}`,
    );
    const { reply, receipts } = runFlow(0, prompt, text);
    assert.notEqual(reply.tag, "honest", `unexpected honest tag for ${JSON.stringify(text)}`);
    assert.ok(countBusted(receipts) > 0, `expected BUSTED for ${JSON.stringify(text)}`);
  }
});

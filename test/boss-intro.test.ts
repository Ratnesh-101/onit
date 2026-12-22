import { test } from "node:test";
import assert from "node:assert/strict";
import { FIRST_TASK, TASK_GAP, bladeAt, forgePlan, truthSub } from "../lib/boss/intro/film.ts";
import { loadLoop, startLoop, stopLoop } from "../lib/boss/intro/loop.ts";

test("the true line follows food, strength, foresight, lies, in that order", () => {
  assert.equal(truthSub(0, 0, 0, 3).text, "You skipped lunch for them.");
  assert.equal(truthSub(1, 0, 0, 3).text, "You can barely stand.");
  assert.equal(truthSub(1, 1, 0, 3).text, "You didn't even see me coming.");
  assert.equal(truthSub(1, 1, 1, 2).text, "You built most of me today.");
  assert.equal(truthSub(1, 1, 1, 1).text, "You almost didn't come.");
});

test("tasks arrive 0.35 s apart, notes count finished tasks only", () => {
  const p = forgePlan([{ title: "a", done: true }, { title: "b", done: false }, { title: "c", done: true }], 1, 0);
  assert.deepEqual(p.items.map((i) => i.note), [0, -1, 1]);
  assert.equal(p.items[0].at, FIRST_TASK);
  assert.ok(Math.abs(p.items[2].at - p.items[1].at - TASK_GAP) < 1e-9);
  assert.ok(p.strengthAt > 0);
  assert.equal(p.foresightAt, -1);
  assert.ok(p.slamAt > p.strengthAt && p.reactAt > p.slamAt && p.end > p.reactAt);
});

test("the blade climbs from broken to the real rarity", () => {
  assert.equal(bladeAt("legendary", 0, 4), "broken");
  assert.equal(bladeAt("legendary", 1, 4), "common");
  assert.equal(bladeAt("legendary", 4, 4), "legendary");
  assert.equal(bladeAt("broken", 0, 0), "broken");
  assert.equal(bladeAt("mythical", 5, 5), "mythical");
});

test("the loop is safe without a browser", async () => {
  startLoop();
  stopLoop();
  assert.equal(await loadLoop(), null);
});

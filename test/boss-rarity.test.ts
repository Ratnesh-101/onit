import { test } from "node:test";
import assert from "node:assert/strict";
import { makeTasks } from "../lib/content.ts";
import { casesFrom, rarityFor, statsFrom } from "../lib/boss/rarity.ts";
import type { Claim, GameState, Lie, Task, Where } from "../lib/types.ts";

const tasksWith = (done: string[] = []): Task[] =>
  makeTasks(1, "normal").map((t) => ({ ...t, status: done.includes(t.id) ? "done" : "open", progress: done.includes(t.id) ? t.workMinutes : 0 }));

const MANDATORY = ["report", "poster", "lab", "deck"];
const ALL = [...MANDATORY, "playlist"];

const lie = (over: Partial<Lie> = {}): Lie => ({
  id: "lie-1", at: 830, personId: "iyer", taskId: "report", text: "I am at the cafe.", excuseType: "wifi",
  claims: [{ type: "place", value: "cafe", quote: "I am at the cafe" }], actualPlace: "hostel",
  taskProgress: 0.2, doneTaskIds: [], punished: false, ...over,
});

test("rarity: mandatory count maps 4 to 0 onto legendary down to broken", () => {
  assert.equal(rarityFor(tasksWith(MANDATORY), []).weapon, "legendary");
  assert.equal(rarityFor(tasksWith(["report", "poster", "lab"]), []).weapon, "epic");
  assert.equal(rarityFor(tasksWith(["report", "poster"]), []).weapon, "rare");
  assert.equal(rarityFor(tasksWith(["report"]), []).weapon, "common");
  assert.equal(rarityFor(tasksWith([]), []).weapon, "broken");
});

test("rarity: the optional playlist never lowers the weapon", () => {
  const declined = tasksWith(MANDATORY).map((t) => (t.id === "playlist" ? { ...t, status: "dropped" as const } : t));
  assert.equal(rarityFor(declined, []).weapon, "legendary");
  assert.equal(rarityFor(tasksWith(["playlist"]), []).weapon, "broken");
});

test("rarity: mythical only when all five done and zero lies", () => {
  assert.equal(rarityFor(tasksWith(ALL), []).weapon, "mythical");
  assert.equal(rarityFor(tasksWith(ALL), [lie({ doneTaskIds: ALL })]).weapon, "legendary");
  assert.equal(rarityFor(tasksWith(MANDATORY), []).weapon, "legendary");
});

test("cracks: done tasks that were still open when a lie was told on them", () => {
  const tasks = tasksWith(["report", "lab"]);
  assert.equal(rarityFor(tasks, []).cracks, 0);
  assert.equal(rarityFor(tasks, [lie({ taskId: "report" })]).cracks, 1);
  // Lie made after the task was already done does not count as saved.
  assert.equal(rarityFor(tasks, [lie({ taskId: "report", doneTaskIds: ["report"] })]).cracks, 0);
  // Two lies on one task count it once.
  assert.equal(rarityFor(tasks, [lie({ id: "a", taskId: "report" }), lie({ id: "b", taskId: "report" })]).cracks, 1);
  // A lie on an open task does not add a crack.
  assert.equal(rarityFor(tasks, [lie({ taskId: "deck" })]).cracks, 0);
});

test("statsFrom: no pips means zero; pips clamp to 0..2", () => {
  const base = { mode: "normal" } as GameState;
  assert.deepEqual(statsFrom(base), { food: 0, strength: 0, focus: 0 });
  const game = { ...base, pips: { food: 2, strength: 1, focus: 7 } } as unknown as GameState;
  assert.deepEqual(statsFrom(game), { food: 2, strength: 1, focus: 2 });
});

test("casesFrom: question and fact come from the stored lie only", () => {
  const cases = casesFrom([lie()], tasksWith());
  assert.equal(cases.length, 1);
  const c = cases[0];
  assert.equal(c.id, "lie-1");
  assert.equal(c.personId, "iyer");
  assert.equal(c.quote, "I am at the cafe");
  assert.equal(c.question, "You said 'I am at the cafe'. Where were you?");
  assert.equal(c.fact, "1:50 PM: you were at the Hostel desk");
});

test("casesFrom: outside and a missing claim use stored text only", () => {
  const outside = casesFrom([lie({ actualPlace: "outside", at: 780 })], tasksWith())[0];
  assert.equal(outside.fact, "1:00 PM: you were outside");
  const bare = casesFrom([lie({ claims: [], text: "Wifi died." })], tasksWith())[0];
  assert.equal(bare.quote, "Wifi died.");
  assert.equal(bare.question, "You said 'Wifi died.'. What was really going on?");
});

test("casesFrom: progress and task claims use the snapshot", () => {
  const claims: Claim[] = [
    { type: "progress", value: "almost", quote: "nearly ready", snapshot: { taskId: "poster", taskName: "Fest poster", pct: 20, progress: 0.2, place: "cafe", minute: 850 } },
  ];
  const c = casesFrom([lie({ claims, taskId: "poster" })], tasksWith())[0];
  assert.equal(c.quote, "nearly ready");
  assert.equal(c.question, "You said 'nearly ready'. How far along were you?");
  assert.equal(c.fact, "Fest poster was at 20% at 2:10 PM");
  const done: Claim[] = [{ type: "task_done", value: "lab", quote: "lab is done", snapshot: { taskId: "lab", taskName: "Lab record", pct: 40, progress: 0.4, place: "classroom", minute: 900 } }];
  const d = casesFrom([lie({ claims: done })], tasksWith())[0];
  assert.equal(d.question, "You said 'lab is done'. Was the Lab record done?");
  assert.equal(d.fact, "Lab record was at 40% at 3:00 PM");
});

test("casesFrom: max 3, caught claims first, then excuses, then the rest", () => {
  const plain = lie({ id: "plain", claims: [] });
  const excuse = lie({ id: "excuse", claims: [{ type: "reason", value: "wifi", quote: "wifi" }] });
  const caught = lie({ id: "caught", claims: [{ type: "place", value: "cafe", quote: "cafe" }] });
  const extra = lie({ id: "extra", claims: [{ type: "place", value: "cafe", quote: "cafe" }] });
  const ids = casesFrom([plain, excuse, caught, extra], tasksWith()).map((c) => c.id);
  assert.deepEqual(ids, ["caught", "extra", "excuse"]);
});

test("casesFrom: no lies gives no cases and the tasks list is not mutated", () => {
  const before = tasksWith(["report"]);
  const snapshot = JSON.stringify(before);
  assert.deepEqual(casesFrom([], before), []);
  assert.equal(JSON.stringify(before), snapshot);
});

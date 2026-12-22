import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PIP_COST } from "../lib/boss/contract.ts";
import { classSoon, focusOpen, newGame, nextClassStart, statOf, tick } from "../lib/rules.ts";
import type { GameState, Where } from "../lib/types.ts";

const quiet = (over: Partial<GameState> = {}): GameState => ({ ...newGame("normal", 1), script: [], ...over });

function roomToWhere(room: "classroom" | "hostel" | "cafe" | "gym"): Where {
  return room === "gym" ? "outside" : room;
}

test("Rooms.tsx includes Gym, front-row seat, cafe counter, hold-or-tap, and station feedback", () => {
  const src = readFileSync(new URL("../components/Rooms.tsx", import.meta.url), "utf8");
  assert.ok(src.includes('"gym"'), "Rooms.tsx has gym room");
  assert.ok(src.includes('"outside"'), "Rooms.tsx maps gym to outside");
  assert.ok(src.includes("stat:strength"), "Rooms.tsx has gym strength station");
  assert.ok(src.includes("stat:focus"), "Rooms.tsx has classroom front-row seat");
  assert.ok(src.includes("stat:food"), "Rooms.tsx has cafe food station");
  assert.ok(src.includes("CLASS IN 15 MIN"), "Rooms.tsx shows class soon badge");
  assert.ok(src.includes("onPointerDown") && src.includes("onPointerUp"), "Rooms.tsx supports hold or tap");
  assert.ok(src.includes('role="status"'), "Rooms.tsx renders station feedback");
});

test("gym maps to outside and earns strength pip via tick without touching tasks", () => {
  const place = roomToWhere("gym");
  assert.equal(place, "outside");
  const start = quiet();
  const after = tick(start, PIP_COST.strength / 3, { place, working: true, taskId: "stat:strength" });
  assert.equal(after.pips?.strength, 1);
  assert.equal(after.statWork?.strength, 0);
  assert.deepEqual(after.tasks, start.tasks);
});

test("cafe counter earns food pip in 30 game minutes", () => {
  const place = roomToWhere("cafe");
  assert.equal(place, "cafe");
  const start = quiet();
  const after = tick(start, PIP_COST.food / 3, { place, working: true, taskId: "stat:food" });
  assert.equal(after.pips?.food, 1);
  assert.equal(after.statWork?.food, 0);
});

test("classroom front-row seat earns focus pip only inside a class window", () => {
  const place = roomToWhere("classroom");
  assert.equal(place, "classroom");
  assert.equal(focusOpen(540, 0), false);
  const outsideWindow = tick(quiet({ minute: 540 }), 15, { place, working: true, taskId: "stat:focus" });
  assert.equal(outsideWindow.pips?.focus ?? 0, 0);

  assert.equal(focusOpen(600, 0), true);
  let inside = quiet({ minute: 600 });
  for (let i = 0; i < PIP_COST.focus; i++) {
    inside = tick(inside, 1 / 3, { place, working: true, taskId: "stat:focus" });
  }
  assert.equal(inside.pips?.focus, 1);
  assert.equal(statOf("stat:focus"), "focus");
});

test("class schedule helpers report upcoming and closed classes accurately", () => {
  assert.equal(classSoon(585), true);
  assert.equal(classSoon(540), false);
  assert.equal(nextClassStart(540), 600);
  assert.equal(nextClassStart(1000), null);
});

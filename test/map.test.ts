import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HALF, PLACE_IDS, ROOMS, SPEED, START,
  center, clockText, move, placeAt, tasksAt, walkable, workTask,
} from "../lib/map.ts";
import type { Held, Pos } from "../lib/map.ts";
import type { PlaceId, Task } from "../lib/types.ts";

const none: Held = { up: false, down: false, left: false, right: false };
const FRAME = 1 / 60;

// Hold one direction until the coordinate is reached; returns seconds taken.
function walk(from: Pos, dir: keyof Held, to: number): { pos: Pos; seconds: number } {
  const axis = dir === "left" || dir === "right" ? "x" : "y";
  const sign = dir === "right" || dir === "down" ? 1 : -1;
  let pos = from;
  let frames = 0;
  while ((to - pos[axis]) * sign > 0) {
    pos = move(pos, { ...none, [dir]: true }, FRAME);
    assert.ok(++frames < 1000, `stuck walking ${dir} at ${pos.x},${pos.y}`);
  }
  return { pos, seconds: frames * FRAME };
}

const task = (id: string, place: PlaceId, deadline: number, status: Task["status"] = "open"): Task => ({
  id, title: id, owner: "iyer", place, deadline, workMinutes: 60, progress: 0, optional: false, status,
});

test("starts at the hostel desk and every room centre is floor", () => {
  assert.equal(placeAt(START), "hostel");
  for (const id of PLACE_IDS) {
    const c = center(ROOMS[id]);
    assert.ok(walkable(c.x, c.y));
    assert.equal(placeAt(c), id);
  }
});

test("paths are outside", () => {
  assert.equal(placeAt({ x: 400, y: 130 }), "outside");
  assert.equal(placeAt({ x: 400, y: 230 }), "outside");
});

test("walking between any two rooms takes 2.5 to 3.5 seconds", () => {
  const classroom = center(ROOMS.classroom);
  const cafe = center(ROOMS.cafe);
  const hostel = center(ROOMS.hostel);

  const across = walk(classroom, "right", cafe.x);
  assert.equal(placeAt(across.pos), "cafe");

  const times = [across.seconds];
  for (const [from, dir] of [[classroom, "right"], [cafe, "left"]] as const) {
    const a = walk(from, dir, hostel.x);
    const b = walk(a.pos, "down", hostel.y);
    assert.equal(placeAt(b.pos), "hostel");
    times.push(a.seconds + b.seconds);
  }
  for (const s of times) assert.ok(s >= 2.5 && s <= 3.5, `took ${s}`);
});

test("walls stop the player", () => {
  const c = center(ROOMS.classroom);
  let p = c;
  for (let i = 0; i < 300; i++) p = move(p, { ...none, left: true }, FRAME);
  assert.ok(p.x >= ROOMS.classroom.x + HALF && p.x < ROOMS.classroom.x + HALF + 3);
  assert.equal(p.y, c.y);
});

test("a long frame cannot jump a wall", () => {
  const p = move(START, { ...none, left: true }, 10);
  assert.ok(p.x >= ROOMS.hostel.x + HALF);
  assert.equal(placeAt(p), "hostel");
});

test("slides along a wall when moving diagonally", () => {
  const top = { x: 100, y: ROOMS.classroom.y + HALF };
  const p = move(top, { ...none, up: true, right: true }, 0.2);
  assert.equal(p.y, top.y);
  assert.ok(p.x > top.x + 20);
});

test("diagonal is not faster, opposite keys cancel, no time means no move", () => {
  const p = move(START, { ...none, up: true, right: true }, 0.1);
  assert.ok(Math.abs(Math.hypot(p.x - START.x, p.y - START.y) - SPEED * 0.1) < 0.01);
  assert.deepEqual(move(START, { ...none, left: true, right: true }, 0.1), START);
  assert.deepEqual(move(START, { ...none, left: true }, 0), START);
});

test("work goes to the earliest open task in the room", () => {
  const tasks = [
    task("late", "cafe", 900),
    task("done", "cafe", 600, "done"),
    task("soon", "cafe", 780),
    task("elsewhere", "hostel", 560),
  ];
  assert.equal(workTask(tasks, "cafe")?.id, "soon");
  assert.equal(workTask(tasks, "classroom"), null);
  assert.equal(workTask(tasks, "outside"), null);
  assert.deepEqual(tasksAt(tasks, "cafe").map((t) => t.id), ["done", "soon", "late"]);
  assert.equal(tasks[0].id, "late");
});

test("clock text", () => {
  assert.equal(clockText(540), "09:00");
  assert.equal(clockText(785.9), "13:05");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { PIP_COST } from "../lib/boss/contract.ts";
import { makeTasks } from "../lib/content.ts";
import { MAPS, STAT_STATIONS, withDayStats } from "../lib/over/maps.ts";
import { createSession, frame } from "../lib/over/session.ts";
import { greet } from "../lib/over/dialogue.ts";
import type { MapId, TileMap } from "../lib/over/types.ts";
import { classSoon, focusOpen, newGame, nextClassStart, statOf, tick, withStatTasks } from "../lib/rules.ts";
import type { GameState, Task } from "../lib/types.ts";

const VIEW = withDayStats(MAPS);
const quiet = (over: Partial<GameState> = {}): GameState => ({ ...newGame("normal", 1), script: [], ...over });
// One game minute per call (a third of a real second).
const MIN = 1 / 3;
const focusIn = { place: "classroom" as const, working: true, taskId: "stat:focus" };
const focusOut = { place: "outside" as const, working: false };
function sit(g: GameState, minutes: number): GameState {
  let out = g;
  for (let i = 0; i < Math.round(minutes); i++) out = tick(out, MIN, focusIn);
  return out;
}

function reachable(m: TileMap, from: { x: number; y: number }): Set<string> {
  const seen = new Set<string>([`${from.x},${from.y}`]);
  const queue = [from];
  while (queue.length) {
    const p = queue.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (y < 0 || y >= m.h || x < 0 || x >= m.w || m.solid[y][x]) continue;
      const k = `${x},${y}`;
      if (!seen.has(k)) {
        seen.add(k);
        queue.push({ x, y });
      }
    }
  }
  return seen;
}

test("stat stations: solid tile, in bounds, reachable from the map entry", () => {
  const entry: Partial<Record<MapId, { x: number; y: number }>> = {
    campus: { x: 3, y: 7 },
    gym: { x: 4, y: 5 },
    classroom: { x: 4, y: 5 },
    cafe: { x: 4, y: 5 },
  };
  for (const key of Object.keys(STAT_STATIONS) as (keyof typeof STAT_STATIONS)[]) {
    const { map, station } = STAT_STATIONS[key];
    const m = VIEW[map];
    assert.ok(station.at.x >= 0 && station.at.x < m.w && station.at.y >= 0 && station.at.y < m.h, `${key} in bounds`);
    assert.ok(m.solid[station.at.y][station.at.x], `${key} sits on a solid tile`);
    assert.equal(statOf(station.taskId), key);
    // Reached from the room's own door-side entry (the gym is entered from campus at its spawn).
    const ok = reachable(m, entry[map] ?? { x: 4, y: 5 });
    const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => `${station.at.x + dx},${station.at.y + dy}`);
    assert.ok(neighbours.some((n) => ok.has(n)), `${key} can be faced from a reachable tile`);
  }
});

test("day stations live only in the view: MAPS.stations stay task-only and flag-off campus is unchanged", () => {
  for (const id of Object.keys(MAPS) as MapId[]) {
    assert.ok(MAPS[id].stations.every((s) => statOf(s.taskId) === null), `${id} has no stat station in MAPS`);
  }
  assert.equal(VIEW.cafe.stations.length, MAPS.cafe.stations.length + 1);
  assert.equal(VIEW.classroom.stations.length, MAPS.classroom.stations.length + 1);
  assert.equal(VIEW.gym.stations.length, 1);
  assert.equal(MAPS.campus.stations.length, 0);
  assert.equal(MAPS.campus.doors.length, 3, "flag-off campus has no door to the gym");
  assert.ok(MAPS.campus.doors.every((d) => d.to !== "gym"));
  assert.ok(MAPS.campus.solid[9][3], "flag-off campus keeps its old tile");
  assert.equal(VIEW.campus.doors.length, 4);
});

test("gym: a campus door at (3,8) leads in, and the gym exit returns to campus", () => {
  const campusDoor = VIEW.campus.doors.find((d) => d.to === "gym");
  assert.ok(campusDoor, "campus has a door to the gym");
  assert.deepEqual(campusDoor!.at, { x: 3, y: 8 });
  assert.ok(!VIEW.campus.solid[8][3], "door tile is walkable");
  for (let y = 9; y <= 10; y++) for (let x = 2; x <= 4; x++) assert.ok(VIEW.campus.solid[y][x], `gym footprint (${x},${y})`);
  const gymSpawn = campusDoor!.spawn;
  assert.ok(!VIEW.gym.solid[gymSpawn.y][gymSpawn.x], "gym spawn is walkable");
  const exit = VIEW.gym.doors.find((d) => d.to === "campus");
  assert.ok(exit && !VIEW.campus.solid[exit.spawn.y][exit.spawn.x], "gym exit lands on walkable campus");
  assert.deepEqual(VIEW.gym.npcs.map((n) => n.id), ["bunty"]);
  assert.equal(greet("bunty"), "Bunty: One more rep. Unlike you, I mean it when I say it.");
});

test("entering the gym is outside for the lie check, and the seat is classroom", () => {
  const gymSession = createSession(VIEW, { map: "gym", tile: { x: 4, y: 5 }, facing: "down" });
  const r = frame(gymSession, VIEW, withStatTasks(quiet()), 0, { held: [], ePressed: false, space: false, frozen: false });
  assert.equal(r.place, "outside");
  const seatSession = createSession(VIEW, { map: "classroom", tile: { x: 6, y: 4 }, facing: "down" });
  const s = frame(seatSession, VIEW, withStatTasks(quiet({ minute: 600 })), 0, { held: [], ePressed: false, space: false, frozen: false });
  assert.equal(s.place, "classroom");
});

test("statOf reads only the stat ids", () => {
  assert.equal(statOf("stat:food"), "food");
  assert.equal(statOf("stat:strength"), "strength");
  assert.equal(statOf("stat:focus"), "focus");
  assert.equal(statOf("stat:luck"), null);
  assert.equal(statOf("report"), null);
  assert.equal(statOf(null), null);
});

test("food pip takes 30 game minutes at the cafe; a second pip after another 30", () => {
  let g = quiet();
  g = tick(g, 10, { place: "cafe", working: true, taskId: "stat:food" }); // 30 game minutes
  assert.equal(g.pips?.food, 1);
  assert.equal(g.statWork?.food, 0);
  g = tick(g, 5, { place: "cafe", working: true, taskId: "stat:food" }); // 15 more
  assert.equal(g.pips?.food, 1);
  assert.equal(g.statWork?.food, 15);
  g = tick(g, 5, { place: "cafe", working: true, taskId: "stat:food" });
  assert.equal(g.pips?.food, 2);
  g = tick(g, 20, { place: "cafe", working: true, taskId: "stat:food" });
  assert.equal(g.pips?.food, 2, "a maxed stat takes no more minutes");
});

test("strength takes 45 game minutes at the bench and does not touch tasks", () => {
  const before = quiet();
  let g = tick(before, 7.5, { place: "outside", working: true, taskId: "stat:strength" }); // 22.5 minutes
  assert.equal(g.pips?.strength ?? 0, 0);
  assert.equal(g.statWork?.strength, 22.5);
  g = tick(g, 7.5, { place: "outside", working: true, taskId: "stat:strength" });
  assert.equal(g.pips?.strength, 1);
  assert.deepEqual(g.tasks, before.tasks);
});

test("nothing is counted when the player is not working the station", () => {
  const g = tick(quiet(), 10, { place: "cafe", working: false, taskId: "stat:food" });
  assert.equal(g.pips?.food ?? 0, 0);
  assert.equal(g.statWork?.food ?? 0, 0);
  assert.ok(g.minute > 540, "the clock still runs");
});

test("class windows: start 20 minutes early or late, 45 minutes of attending = one pip", () => {
  assert.equal(focusOpen(579, 0), false);
  assert.equal(focusOpen(580, 0), true, "20 minutes early");
  assert.equal(focusOpen(620, 0), true, "20 minutes late");
  assert.equal(focusOpen(621, 0), false, "too late to sit down");
  assert.equal(focusOpen(664, 30), true, "already seated: attending runs on");
  assert.equal(focusOpen(666, 30), false, "the class is over");
  assert.equal(PIP_COST.focus, 45);
});

test("focus pip: sitting 20 minutes late still makes the full 45", () => {
  let g = quiet({ minute: 620 });
  g = sit(g, 44);
  assert.equal(g.pips?.focus ?? 0, 0, "44 minutes is not yet a pip");
  g = sit(g, 1); // 620 -> 665
  assert.equal(g.pips?.focus, 1);
  assert.equal(g.statWork?.focus, 0);
});

test("focus: nothing counts outside a class window", () => {
  const g = tick(quiet({ minute: 540 }), 15, { place: "classroom", working: true, taskId: "stat:focus" });
  assert.equal(g.pips?.focus ?? 0, 0);
  assert.equal(g.statWork?.focus ?? 0, 0);
  const late = tick(quiet({ minute: 625 }), 15, { place: "classroom", working: true, taskId: "stat:focus" });
  assert.equal(late.statWork?.focus ?? 0, 0, "sitting down after 20 minutes late counts nothing");
});

test("focus: the window edges are exact, not rounded to the next tick", () => {
  // 575 -> 620: only 580 -> 620 (40 minutes) is attending.
  let g = quiet({ minute: 575 });
  while (g.minute < 620) g = tick(g, MIN, focusIn);
  assert.equal(g.statWork?.focus, 40);
  assert.equal(g.pips?.focus ?? 0, 0);
});

test("focus: partial attending is lost once the class window has closed", () => {
  let g = sit(quiet({ minute: 600 }), 30);
  assert.equal(g.statWork?.focus, 30);
  for (let i = 0; i < 15; i++) g = tick(g, MIN, focusOut); // 630 -> 645: still in the window
  assert.equal(g.statWork?.focus, 30);
  for (let i = 0; i < 24; i++) g = tick(g, MIN, focusOut); // 645 -> 669: window closed at 665
  assert.equal(g.statWork?.focus, 0);
});

test("focus with Meera uses its own cost", () => {
  const g = sit(quiet({ minute: 600 }), 45);
  assert.equal(PIP_COST.focus, 45);
  assert.equal(g.pips?.focus, 1);
});

test("the front-row seat cannot be sat in outside a class window", () => {
  const seat = { map: "classroom" as const, tile: { x: 6, y: 4 }, facing: "down" as const };
  const idle = { held: [], ePressed: true, space: false, frozen: false };
  const early = frame(createSession(VIEW, seat), VIEW, withStatTasks(quiet({ minute: 540 })), 0, idle);
  assert.equal(early.working, false);
  const inClass = frame(createSession(VIEW, seat), VIEW, withStatTasks(quiet({ minute: 600 })), 0, idle);
  assert.equal(inClass.taskId, "stat:focus");
});

test("class sign: 15 minutes before a class, and the next start for the seat prompt", () => {
  assert.equal(classSoon(584), false);
  assert.equal(classSoon(585), true);
  assert.equal(classSoon(599), true);
  assert.equal(classSoon(600), false);
  assert.equal(nextClassStart(540), 600);
  assert.equal(nextClassStart(625), 780);
  assert.equal(nextClassStart(1000), null);
});

test("stat stations show as open tasks only while the stat is not maxed", () => {
  const base = quiet();
  const view = withStatTasks(base);
  assert.equal(view.tasks.filter((t) => statOf(t.id) !== null).length, 3);
  const maxed = { ...base, pips: { food: 2, strength: 2, focus: 0 } as const };
  const ids = withStatTasks(maxed).tasks.map((t: Task) => t.id).filter((id) => statOf(id) !== null);
  assert.deepEqual(ids, ["stat:focus"]);
  // The view never changes the stored game.
  assert.equal(base.tasks.length, makeTasks(1, "normal").length);
});

test("MAPS itself is unchanged: the static grid has no stat stations", () => {
  assert.equal(MAPS.cafe.stations.length, 2);
  assert.equal(MAPS.classroom.stations.length, 2);
  assert.equal(MAPS.campus.stations.length, 0);
});

test("pressing E from every reachable side of all three stat stations starts work", () => {
  const entry: Partial<Record<MapId, { x: number; y: number }>> = {
    cafe: { x: 4, y: 5 },
    gym: { x: 4, y: 5 },
    classroom: { x: 4, y: 5 },
  };
  const dirs = [
    { dx: 1, dy: 0, facing: "left" as const },
    { dx: -1, dy: 0, facing: "right" as const },
    { dx: 0, dy: 1, facing: "up" as const },
    { dx: 0, dy: -1, facing: "down" as const },
  ];
  const g = withStatTasks(quiet({ minute: 600 }));
  for (const key of Object.keys(STAT_STATIONS) as (keyof typeof STAT_STATIONS)[]) {
    const { map, station } = STAT_STATIONS[key];
    const m = VIEW[map];
    const ok = reachable(m, entry[map] ?? { x: 4, y: 5 });
    let tested = 0;
    for (const { dx, dy, facing } of dirs) {
      const tile = { x: station.at.x + dx, y: station.at.y + dy };
      if (!ok.has(`${tile.x},${tile.y}`)) continue;
      tested++;
      const s = createSession(VIEW, { map, tile, facing });
      const res = frame(s, VIEW, g, 0, { held: [], ePressed: true, space: false, frozen: false });
      assert.equal(res.working, true, `${key} from (${tile.x},${tile.y}) facing ${facing}`);
      assert.equal(res.taskId, station.taskId);
    }
    assert.ok(tested >= 1, `${key} has at least one reachable side`);
  }
});

test("pressing E works right after walking into a room (once door fade clears) and with a text banner on screen", () => {
  const g = withStatTasks(quiet({
    minute: 600,
    banner: { id: "t1", at: 600, taskId: "report", personId: "iyer", ask: "Are you on it?", starters: ["a", "b", "c"] },
  }));
  // Step onto campus gym door (3,8) from (3,7)
  let s = createSession(VIEW, { map: "campus", tile: { x: 3, y: 7 }, facing: "down" });
  for (let i = 0; i < 10 && s.mover.map !== "gym"; i++) {
    s = frame(s, VIEW, g, 50, { held: ["down"], ePressed: false, space: false, frozen: false }).session;
  }
  assert.equal(s.mover.map, "gym");
  assert.ok(s.fade > 0, "door fade starts on entry");
  // Clear door fade, then step left from (4,5) to (2,5) and face down toward bench (2,6)
  s = frame(s, VIEW, g, 300, { held: [], ePressed: false, space: false, frozen: false }).session;
  assert.equal(s.fade, 0);
  for (let i = 0; i < 20 && s.mover.tile.x > 2; i++) {
    s = frame(s, VIEW, g, 50, { held: ["left"], ePressed: false, space: false, frozen: false }).session;
  }
  s = frame(s, VIEW, g, 150, { held: [], ePressed: false, space: false, frozen: false }).session;
  assert.deepEqual(s.mover.tile, { x: 2, y: 5 });
  s = frame(s, VIEW, g, 10, { held: ["down"], ePressed: false, space: false, frozen: false }).session;
  const atBench = frame(s, VIEW, g, 0, { held: [], ePressed: true, space: false, frozen: false });
  assert.equal(atBench.working, true);
  assert.equal(atBench.taskId, "stat:strength");
});

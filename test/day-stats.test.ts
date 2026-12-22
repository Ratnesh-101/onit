import { test } from "node:test";
import assert from "node:assert/strict";
import { PIP_COST } from "../lib/boss/contract.ts";
import { makeTasks } from "../lib/content.ts";
import { MAPS, STAT_STATIONS, withStatStations } from "../lib/over/maps.ts";
import { newGame, statOf, tick, withStatTasks } from "../lib/rules.ts";
import type { GameState, Task } from "../lib/types.ts";
import type { MapId, TileMap } from "../lib/over/types.ts";

const VIEW = withStatStations(MAPS);
const quiet = (over: Partial<GameState> = {}): GameState => ({ ...newGame("normal", 1), script: [], ...over });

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
  const entry: Record<MapId, { x: number; y: number }> = {
    campus: { x: 4, y: 6 },
    hostel: { x: 4, y: 5 },
    classroom: { x: 4, y: 5 },
    cafe: { x: 4, y: 5 },
  };
  for (const key of Object.keys(STAT_STATIONS) as (keyof typeof STAT_STATIONS)[]) {
    const { map, station } = STAT_STATIONS[key];
    const m = VIEW[map];
    assert.ok(station.at.x >= 0 && station.at.x < m.w && station.at.y >= 0 && station.at.y < m.h, `${key} in bounds`);
    assert.ok(m.solid[station.at.y][station.at.x], `${key} sits on a solid tile`);
    assert.equal(statOf(station.taskId), key);
    const ok = reachable(m, entry[map]);
    const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => `${station.at.x + dx},${station.at.y + dy}`);
    assert.ok(neighbours.some((n) => ok.has(n)), `${key} can be faced from a reachable tile`);
  }
});

test("stat stations live only in the view: MAPS.stations stay task-only", () => {
  for (const id of Object.keys(MAPS) as MapId[]) {
    assert.ok(MAPS[id].stations.every((s) => statOf(s.taskId) === null), `${id} has no stat station in MAPS`);
  }
  assert.equal(VIEW.cafe.stations.length, MAPS.cafe.stations.length + 1);
  assert.equal(VIEW.campus.stations.length, 1);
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

test("strength takes 45 game minutes at the gym and does not touch tasks", () => {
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

test("focus with Meera uses its own cost", () => {
  let g = quiet({ minute: 600 });
  g = tick(g, 15, { place: "classroom", working: true, taskId: "stat:focus" }); // 45 minutes
  assert.equal(PIP_COST.focus, 45);
  assert.equal(g.pips?.focus, 1);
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

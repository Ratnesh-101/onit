import { test } from "node:test";
import assert from "node:assert/strict";

import {
  createMover,
  facingTile,
  interpolated,
  step,
} from "../lib/over/move.ts";
import { STEP_MS, TAP_MS } from "../lib/over/types.ts";
import type { Dir, MapId, Mover, TileMap } from "../lib/over/types.ts";

function emptyGrid(w: number, h: number): boolean[][] {
  return Array.from({ length: h }, () => Array.from({ length: w }, () => false));
}

function makeMaps(): Record<MapId, TileMap> {
  return {
    campus: {
      id: "campus",
      w: 6,
      h: 6,
      solid: emptyGrid(6, 6),
      stations: [],
      npcs: [],
      doors: [{ at: { x: 5, y: 5 }, to: "hostel", spawn: { x: 1, y: 1 }, facing: "up" }],
    },
    hostel: {
      id: "hostel",
      w: 3,
      h: 3,
      solid: emptyGrid(3, 3),
      stations: [],
      npcs: [],
      doors: [],
    },
    gym: { id: "gym", w: 3, h: 3, solid: emptyGrid(3, 3), stations: [], npcs: [], doors: [] },
    classroom: {
      id: "classroom",
      w: 3,
      h: 3,
      solid: emptyGrid(3, 3),
      stations: [],
      npcs: [],
      doors: [],
    },
    cafe: {
      id: "cafe",
      w: 3,
      h: 3,
      solid: emptyGrid(3, 3),
      stations: [],
      npcs: [],
      doors: [],
    },
  };
}

function run(
  mover: Mover,
  maps: Record<MapId, TileMap>,
  totalMs: number,
  held: Dir[],
): { mover: Mover; entered: MapId | null } {
  let entered: MapId | null = null;
  let elapsed = 0;
  while (elapsed < totalMs) {
    const dt = Math.min(10, totalMs - elapsed);
    const result = step(mover, maps, dt, held);
    mover = result.mover;
    if (result.entered !== null) entered = result.entered;
    elapsed += dt;
  }
  return { mover, entered };
}

test("createMover initializes a standing mover", () => {
  const mover = createMover("campus", { x: 2, y: 2 }, "down");

  assert.equal(mover.map, "campus");
  assert.deepEqual(mover.tile, { x: 2, y: 2 });
  assert.deepEqual(mover.from, { x: 2, y: 2 });
  assert.equal(mover.facing, "down");
  assert.equal(mover.stepping, false);
  assert.equal(mover.t, 0);
  assert.equal(mover.holdMs, 0);
});

test("a tap shorter than TAP_MS only turns, and releasing resets holdMs", () => {
  const maps = makeMaps();
  let mover = createMover("campus", { x: 2, y: 2 }, "up");

  let result = step(mover, maps, TAP_MS - 40, ["down"]);
  mover = result.mover;
  assert.equal(mover.facing, "down");
  assert.equal(mover.stepping, false);
  assert.deepEqual(mover.tile, { x: 2, y: 2 });
  assert.equal(result.entered, null);

  result = step(mover, maps, 10, []);
  mover = result.mover;
  assert.equal(mover.holdMs, 0);
  assert.equal(mover.stepping, false);
  assert.equal(mover.facing, "down");
  assert.deepEqual(mover.tile, { x: 2, y: 2 });
});

test("holding for TAP_MS starts walking and the step completes after STEP_MS", () => {
  const maps = makeMaps();
  let mover = createMover("campus", { x: 2, y: 2 }, "up");

  let result = step(mover, maps, TAP_MS, ["down"]);
  mover = result.mover;
  assert.equal(mover.stepping, true);
  assert.equal(mover.t, 0);
  assert.deepEqual(mover.from, { x: 2, y: 2 });
  assert.deepEqual(mover.tile, { x: 2, y: 3 });

  result = step(mover, maps, STEP_MS, []);
  mover = result.mover;
  assert.equal(mover.stepping, false);
  assert.equal(mover.t, 0);
  assert.deepEqual(mover.from, { x: 2, y: 3 });
  assert.deepEqual(mover.tile, { x: 2, y: 3 });
});

test("the last pressed direction in held wins", () => {
  const maps = makeMaps();

  let mover = createMover("campus", { x: 2, y: 2 }, "up");
  let result = step(mover, maps, TAP_MS - 40, ["up", "left"]);
  mover = result.mover;
  assert.equal(mover.facing, "left");
  assert.equal(mover.stepping, false);
  assert.deepEqual(mover.tile, { x: 2, y: 2 });

  mover = createMover("campus", { x: 2, y: 2 }, "up");
  result = step(mover, maps, TAP_MS, ["left", "up"]);
  mover = result.mover;
  assert.equal(mover.facing, "up");
  assert.equal(mover.stepping, true);
  assert.deepEqual(mover.from, { x: 2, y: 2 });
  assert.deepEqual(mover.tile, { x: 2, y: 1 });
});

test("holding across multiple steps chains walking without pausing", () => {
  const maps = makeMaps();
  const held: Dir[] = ["right"];
  let mover = createMover("campus", { x: 2, y: 2 }, "right");

  let result = run(mover, maps, TAP_MS + STEP_MS, held);
  mover = result.mover;
  assert.equal(mover.stepping, true);
  assert.equal(mover.t, 0);
  assert.deepEqual(mover.from, { x: 3, y: 2 });
  assert.deepEqual(mover.tile, { x: 4, y: 2 });

  result = run(mover, maps, 60, held);
  mover = result.mover;
  assert.equal(mover.stepping, true);
  assert.equal(mover.t, 60);
  assert.deepEqual(mover.from, { x: 3, y: 2 });
  assert.deepEqual(mover.tile, { x: 4, y: 2 });
  assert.deepEqual(interpolated(mover), { x: 3.5, y: 2 });
});

test("solid tiles, stations, NPCs and map bounds block movement but still turn", () => {
  let maps = makeMaps();
  maps.campus.solid[1][2] = true;
  let mover = createMover("campus", { x: 2, y: 2 }, "down");
  let result = step(mover, maps, TAP_MS, ["up"]);
  mover = result.mover;
  assert.equal(mover.facing, "up");
  assert.equal(mover.stepping, false);
  assert.deepEqual(mover.tile, { x: 2, y: 2 });
  assert.equal(result.entered, null);

  maps = makeMaps();
  maps.campus.stations.push({ taskId: "t1", at: { x: 2, y: 3 }, label: "Desk" });
  mover = createMover("campus", { x: 2, y: 2 }, "up");
  result = step(mover, maps, TAP_MS, ["down"]);
  mover = result.mover;
  assert.equal(mover.facing, "down");
  assert.equal(mover.stepping, false);
  assert.deepEqual(mover.tile, { x: 2, y: 2 });

  maps = makeMaps();
  maps.campus.npcs.push({ id: "rohan", at: { x: 1, y: 2 }, facing: "right" });
  mover = createMover("campus", { x: 2, y: 2 }, "right");
  result = step(mover, maps, TAP_MS, ["left"]);
  mover = result.mover;
  assert.equal(mover.facing, "left");
  assert.equal(mover.stepping, false);
  assert.deepEqual(mover.tile, { x: 2, y: 2 });

  maps = makeMaps();
  mover = createMover("campus", { x: 0, y: 2 }, "right");
  result = step(mover, maps, TAP_MS, ["left"]);
  mover = result.mover;
  assert.equal(mover.facing, "left");
  assert.equal(mover.stepping, false);
  assert.deepEqual(mover.tile, { x: 0, y: 2 });
  assert.equal(result.entered, null);
});

test("finishing a step on a door enters the target map at its spawn", () => {
  const maps = makeMaps();
  let mover = createMover("campus", { x: 5, y: 4 }, "up");

  let result = step(mover, maps, TAP_MS, ["down"]);
  mover = result.mover;
  assert.equal(result.entered, null);
  result = step(mover, maps, STEP_MS - 10, ["down"]);
  mover = result.mover;
  assert.equal(mover.map, "campus");
  assert.equal(mover.stepping, true);
  assert.equal(mover.t, STEP_MS - 10);
  assert.deepEqual(mover.tile, { x: 5, y: 5 });
  assert.equal(result.entered, null);

  result = step(mover, maps, 10, []);
  mover = result.mover;
  assert.equal(mover.map, "hostel");
  assert.deepEqual(mover.tile, { x: 1, y: 1 });
  assert.equal(mover.facing, "up");
  assert.equal(mover.stepping, false);
  assert.equal(mover.t, 0);
  assert.equal(result.entered, "hostel");
});

test("facingTile returns the adjacent tile in all four directions", () => {
  assert.deepEqual(facingTile(createMover("campus", { x: 2, y: 2 }, "up")), { x: 2, y: 1 });
  assert.deepEqual(facingTile(createMover("campus", { x: 2, y: 2 }, "down")), { x: 2, y: 3 });
  assert.deepEqual(facingTile(createMover("campus", { x: 2, y: 2 }, "left")), { x: 1, y: 2 });
  assert.deepEqual(facingTile(createMover("campus", { x: 2, y: 2 }, "right")), { x: 3, y: 2 });
});

test("interpolated is the tile while standing and lerps from -> tile mid-step", () => {
  const maps = makeMaps();
  let mover = createMover("campus", { x: 2, y: 2 }, "right");
  assert.deepEqual(interpolated(mover), { x: 2, y: 2 });

  let result = step(mover, maps, TAP_MS, ["right"]);
  mover = result.mover;
  result = step(mover, maps, 60, ["right"]);
  mover = result.mover;
  assert.equal(mover.stepping, true);
  assert.equal(mover.t, 60);
  assert.deepEqual(mover.from, { x: 2, y: 2 });
  assert.deepEqual(mover.tile, { x: 3, y: 2 });
  assert.deepEqual(interpolated(mover), { x: 2.5, y: 2 });
});

test("switching direction while standing resets holdMs and dtMs <= 0 is safe", () => {
  const maps = makeMaps();
  let mover = createMover("campus", { x: 2, y: 2 }, "up");
  mover = step(mover, maps, 70, ["up"]).mover;
  assert.equal(mover.holdMs, 70);

  // Switching to right should reset holdMs for the new direction, so 20ms only turns.
  mover = step(mover, maps, 20, ["right"]).mover;
  assert.equal(mover.facing, "right");
  assert.equal(mover.stepping, false);
  assert.equal(mover.holdMs, 20);

  // Negative dtMs does not rewind holdMs or move.
  const prev = mover;
  mover = step(mover, maps, -50, ["right"]).mover;
  assert.equal(mover.holdMs, prev.holdMs);
  assert.equal(mover.t, 0);
  assert.equal(mover.stepping, false);
});

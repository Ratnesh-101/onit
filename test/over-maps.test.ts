import test from "node:test";
import assert from "node:assert/strict";
import { CAMPUS_ROWS, campusTileKind, DECOR, GYM_FOOTPRINT, MAPS, PROP_SPOTS, START, withDayStats, STAT_STATIONS } from "../lib/over/maps.ts";
import { PROP_IDS } from "../lib/over/props.ts";
import { makeTasks } from "../lib/content.ts";
import type { MapId, TileMap } from "../lib/over/types.ts";

type Pos = { x: number; y: number };

const INF = Number.POSITIVE_INFINITY;

const INTERIORS: readonly MapId[] = ["hostel", "classroom", "cafe"];
const ROOMS_16X11: readonly MapId[] = ["hostel", "classroom", "cafe", "gym"];
const STATION_REACH = 6; // stations within 6 steps of the exit mat and of the entry spawn

const DELTAS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

// solid[y][x] is true for blocked tiles; walkable tiles are false.
function inBounds(m: TileMap, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < m.w && y < m.h;
}

function isSolid(m: TileMap, x: number, y: number): boolean {
  return m.solid[y]![x]!;
}

function walkable(m: TileMap, x: number, y: number): boolean {
  return inBounds(m, x, y) && !isSolid(m, x, y);
}

// Multi-source BFS over walkable tiles. dist[y][x] = fewest steps from the
// nearest source, or INF when the tile is solid / unreachable.
function bfs(m: TileMap, sources: readonly Pos[]): number[][] {
  const dist: number[][] = Array.from({ length: m.h }, () =>
    Array<number>(m.w).fill(INF),
  );
  const queue: Pos[] = [];
  for (const s of sources) {
    if (!walkable(m, s.x, s.y)) continue;
    dist[s.y]![s.x] = 0;
    queue.push({ x: s.x, y: s.y });
  }
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    const next = dist[cur.y]![cur.x]! + 1;
    for (const [dx, dy] of DELTAS) {
      const x = cur.x + dx;
      const y = cur.y + dy;
      if (!walkable(m, x, y) || dist[y]![x] !== INF) continue;
      dist[y]![x] = next;
      queue.push({ x, y });
    }
  }
  return dist;
}

// Smallest BFS distance among the walkable orthogonal neighbors of p (INF if none).
function minWalkableNeighborDist(m: TileMap, p: Pos, dist: number[][]): number {
  let best = INF;
  for (const [dx, dy] of DELTAS) {
    const x = p.x + dx;
    const y = p.y + dy;
    if (!walkable(m, x, y)) continue;
    const d = dist[y]![x]!;
    if (d < best) best = d;
  }
  return best;
}

test("map dimensions and solid grids match w/h", () => {
  const campus = MAPS.campus;
  assert.ok(campus.w >= 18 && campus.w <= 22, `campus width ${campus.w} should be ~20`);
  assert.ok(campus.h >= 11 && campus.h <= 15, `campus height ${campus.h} should be ~13`);

  for (const id of ROOMS_16X11) {
    const m = MAPS[id];
    assert.equal(m.w, 16, `${id} width should be 16`);
    assert.equal(m.h, 11, `${id} height should be 11`);
  }

  for (const id of Object.keys(MAPS) as MapId[]) {
    const m = MAPS[id];
    assert.equal(m.solid.length, m.h, `${id}: solid must have exactly h rows`);
    for (let y = 0; y < m.h; y++) {
      assert.equal(m.solid[y]!.length, m.w, `${id}: solid row ${y} must have exactly w columns`);
    }
  }
});

test("START is in hostel, walkable, and not on a door", () => {
  assert.equal(START.map, "hostel", "START should be in hostel");

  const hostel = MAPS[START.map];
  assert.ok(
    inBounds(hostel, START.tile.x, START.tile.y),
    `START (${START.tile.x},${START.tile.y}) should be inside hostel`,
  );
  assert.ok(walkable(hostel, START.tile.x, START.tile.y), "START tile should be walkable");
  for (const door of hostel.doors) {
    assert.ok(
      door.at.x !== START.tile.x || door.at.y !== START.tile.y,
      "START should not sit on a door tile",
    );
  }
});

test("every door at and target spawn is in bounds, walkable, and not on a door", () => {
  for (const id of Object.keys(MAPS) as MapId[]) {
    const m = MAPS[id];
    for (const door of m.doors) {
      assert.ok(inBounds(m, door.at.x, door.at.y), `${id}: door at (${door.at.x},${door.at.y}) should be in bounds`);
      assert.ok(walkable(m, door.at.x, door.at.y), `${id}: door tile should be walkable`);

      const target = MAPS[door.to];
      assert.ok(target, `door target map "${door.to}" should exist`);
      assert.ok(
        inBounds(target, door.spawn.x, door.spawn.y),
        `${id} -> ${door.to}: spawn (${door.spawn.x},${door.spawn.y}) should be in bounds`,
      );
      assert.ok(walkable(target, door.spawn.x, door.spawn.y), `${door.to}: spawn tile should be walkable`);
      for (const other of target.doors) {
        assert.ok(
          other.at.x !== door.spawn.x || other.at.y !== door.spawn.y,
          `${door.to}: spawn should not sit on a door tile`,
        );
      }
    }
  }
});

test("campus BFS: exactly 3 doors, mutually reachable, shortest paths <= 12", () => {
  const campus = MAPS.campus;
  assert.equal(campus.doors.length, 3, "campus should have exactly 3 doors");

  const atOf = new Map<MapId, Pos>();
  for (const door of campus.doors) atOf.set(door.to, door.at);
  for (const id of INTERIORS) {
    assert.ok(atOf.has(id), `campus should have a door to ${id}`);
  }

  const distMap = new Map<MapId, number[][]>();
  for (const id of INTERIORS) {
    distMap.set(id, bfs(campus, [atOf.get(id)!]));
  }

  for (const a of INTERIORS) {
    for (const b of INTERIORS) {
      if (a === b) continue;
      const to = atOf.get(b)!;
      const d = distMap.get(a)![to.y]![to.x]!;
      assert.ok(d < INF, `campus door to ${b} should be reachable from the door to ${a}`);
      assert.ok(d <= 12, `shortest path between doors ${a} and ${b} is ${d}, expected <= 12`);
    }
  }
});

test("interior BFS: stations and NPCs reachable from exit door and entry spawn", () => {
  const campus = MAPS.campus;
  for (const id of INTERIORS) {
    const m = MAPS[id];
    const exit = m.doors.find((d) => d.to === "campus");
    assert.ok(exit, `${id} should have an exit door back to campus`);
    const entry = campus.doors.find((d) => d.to === id);
    assert.ok(entry, `campus should have a door into ${id}`);

    for (const source of [exit!.at, entry!.spawn]) {
      const dist = bfs(m, [source]);

      assert.ok(m.stations.length > 0, `${id} should have at least one station`);
      for (const st of m.stations) {
        assert.ok(inBounds(m, st.at.x, st.at.y), `${id}: station "${st.taskId}" should be in bounds`);
        assert.ok(!walkable(m, st.at.x, st.at.y), `${id}: station "${st.taskId}" should sit on a solid tile`);
        const d = minWalkableNeighborDist(m, st.at, dist);
        assert.ok(
          d <= STATION_REACH,
          `${id}: station "${st.taskId}" should have a walkable orthogonal neighbor within ${STATION_REACH} steps (min was ${d})`,
        );
      }

      for (const npc of m.npcs) {
        assert.ok(inBounds(m, npc.at.x, npc.at.y), `${id}: npc "${npc.id}" should be in bounds`);
        assert.ok(!walkable(m, npc.at.x, npc.at.y), `${id}: npc "${npc.id}" should sit on a solid tile`);
        const d = minWalkableNeighborDist(m, npc.at, dist);
        assert.ok(
          d < INF,
          `${id}: npc "${npc.id}" should have a reachable walkable orthogonal neighbor`,
        );
      }
    }
  }
});

test("stations match makeTasks(1, 'normal') and NPCs are placed correctly", () => {
  const tasks = makeTasks(1, "normal");
  assert.ok(tasks.length > 0, "makeTasks(1, 'normal') should return at least one task");

  const byId = new Map<string, (typeof tasks)[number]>();
  for (const t of tasks) byId.set(t.id, t);

  const seenTaskIds = new Set<string>();
  for (const id of Object.keys(MAPS) as MapId[]) {
    for (const st of MAPS[id].stations) {
      const task = byId.get(st.taskId);
      assert.ok(task, `station task "${st.taskId}" should exist in makeTasks(1, 'normal')`);
      assert.equal(task!.place, id, `task "${st.taskId}" should be placed in ${id}`);
      assert.ok(st.label.length > 0, `station "${st.taskId}" in ${id} should have a non-empty label`);
      seenTaskIds.add(st.taskId);
    }
  }

  for (const t of tasks) {
    assert.ok(seenTaskIds.has(t.id), `task "${t.id}" should have a station in ${t.place}`);
  }

  const expectedNpcs: ReadonlyArray<readonly [MapId, string]> = [
    ["hostel", "rohan"],
    ["classroom", "meera"],
    ["cafe", "chotu"],
  ];
  for (const [id, npcId] of expectedNpcs) {
    const npc = MAPS[id].npcs.find((n) => n.id === npcId);
    assert.ok(npc, `${npcId} should be in ${id}`);
    const targets = [...MAPS[id].stations.map((s) => s.at), ...MAPS[id].doors.map((d) => d.at)];
    const minDist = Math.min(...targets.map((t) => Math.abs(t.x - npc!.at.x) + Math.abs(t.y - npc!.at.y)));
    assert.ok(minDist <= 3, `${npcId} in ${id} should be within 3 tiles of a station or door, got ${minDist}`);
  }
});

// Walkable tiles reachable from `from` (4-way BFS), as "x,y" keys.
function reachSet(m: TileMap, from: Pos): Set<string> {
  const seen = new Set<string>([`${from.x},${from.y}`]);
  const queue: Pos[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const p = queue[head]!;
    for (const [dx, dy] of DELTAS) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (!walkable(m, x, y) || seen.has(`${x},${y}`)) continue;
      seen.add(`${x},${y}`);
      queue.push({ x, y });
    }
  }
  return seen;
}

// Where a player stands when entering each map (campus side: the exit spawns; rooms: the entry spawn).
const ENTRY: Record<MapId, Pos> = {
  campus: { x: 4, y: 6 },
  hostel: { x: 4, y: 4 },
  classroom: { x: 4, y: 4 },
  cafe: { x: 4, y: 4 },
  gym: { x: 4, y: 5 },
};

// A solid tile counts as usable if one of its orthogonal neighbours is walkable and reachable from the entry.
function usable(m: TileMap, at: Pos, reach: Set<string>): boolean {
  return DELTAS.some(([dx, dy]) => reach.has(`${at.x + dx},${at.y + dy}`));
}

test("every station, door, NPC and prop is reachable from the map entry with a free neighbour", () => {
  const view = withDayStats(MAPS);
  for (const id of Object.keys(view) as MapId[]) {
    const m = view[id];
    const reach = reachSet(m, ENTRY[id]);
    for (const door of m.doors) {
      assert.ok(reach.has(`${door.at.x},${door.at.y}`), `${id}: door at (${door.at.x},${door.at.y}) reachable from entry`);
    }
    for (const st of m.stations) {
      assert.ok(usable(m, st.at, reach), `${id}: station "${st.taskId}" has a reachable free neighbour`);
    }
    for (const npc of m.npcs) {
      assert.ok(usable(m, npc.at, reach), `${id}: npc "${npc.id}" has a reachable free neighbour`);
    }
  }
  for (const spot of PROP_SPOTS) {
    const m = view[spot.map];
    assert.ok(m, `prop ${spot.id}: map ${spot.map} exists`);
    assert.ok(!walkable(m, spot.at.x, spot.at.y), `prop ${spot.id} sits on a solid tile`);
    assert.ok(usable(m, spot.at, reachSet(m, ENTRY[spot.map])), `prop ${spot.id} has a reachable free neighbour`);
  }
});

test("PROP_SPOTS: each prop id once, on its own map, and the 16 props all placed", () => {
  const ids = PROP_SPOTS.map((p) => p.id).sort();
  assert.deepEqual(ids, [...PROP_IDS].sort());
  const placed = new Map<string, MapId>(PROP_SPOTS.map((p) => [p.id, p.map]));
  assert.equal(placed.get("campfire"), "campus");
  assert.equal(placed.get("noticeboard"), "campus");
  assert.equal(placed.get("cat"), "campus");
  for (const id of ["diary", "bed", "mirror", "laundry", "wardrobe"]) assert.equal(placed.get(id), "hostel", id);
  for (const id of ["register", "notes", "clock", "chair"]) assert.equal(placed.get(id), "classroom", id);
  for (const id of ["fridge", "menu"]) assert.equal(placed.get(id), "cafe", id);
  for (const id of ["treadmill", "cooler"]) assert.equal(placed.get(id), "gym", id);
});

test("DECOR: in bounds, furniture is solid, only rug and string lights may be walkable", () => {
  const floorKinds = new Set(["rug", "string lights"]);
  for (const d of DECOR) {
    const m = MAPS[d.map];
    const w = d.w ?? 1;
    const h = d.h ?? 1;
    for (let y = d.at.y; y < d.at.y + h; y++) {
      for (let x = d.at.x; x < d.at.x + w; x++) {
        assert.ok(inBounds(m, x, y), `${d.map} ${d.kind} tile (${x},${y}) in bounds`);
        if (!floorKinds.has(d.kind)) assert.ok(isSolid(m, x, y), `${d.map} ${d.kind} tile (${x},${y}) is solid`);
      }
    }
  }
});

test("main paths are two tiles wide from the entry spawn to the exit mat", () => {
  for (const id of ROOMS_16X11) {
    const m = MAPS[id];
    const exit = m.doors.find((d) => d.to === "campus")!;
    const reach = reachSet(m, ENTRY[id]);
    assert.ok(reach.has(`${exit.at.x},${exit.at.y}`), `${id}: exit mat reachable`);
    for (let y = ENTRY[id].y; y <= exit.at.y; y++) {
      assert.ok(walkable(m, 4, y) && walkable(m, 5, y), `${id}: path tiles (4,${y}) and (5,${y}) are walkable`);
    }
  }
});

test("CAMPUS_ROWS and campusTileKind expose building, tree, wall, path, and gym kinds", () => {
  assert.equal(CAMPUS_ROWS.length, MAPS.campus.h);
  assert.equal(campusTileKind(0, 0), "wall");
  assert.equal(campusTileKind(1, 3), "tree");
  assert.equal(campusTileKind(3, 3), "hostel");
  assert.equal(campusTileKind(15, 3), "classroom");
  assert.equal(campusTileKind(10, 9), "cafe");
  assert.equal(campusTileKind(6, 5), "path");

  for (let y = GYM_FOOTPRINT.y0; y <= GYM_FOOTPRINT.y1; y++) {
    for (let x = GYM_FOOTPRINT.x0; x <= GYM_FOOTPRINT.x1; x++) {
      assert.notEqual(campusTileKind(x, y, false), "gym");
      assert.equal(campusTileKind(x, y, true), "gym");
    }
  }
});

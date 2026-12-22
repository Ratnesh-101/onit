import type { Stats } from "../boss/contract.ts";
import { STAT_TASK_PREFIX } from "../content.ts";
import type { Dir, MapId, Station, Tile, TileMap } from "./types.ts";

/**
 * Grid art: rows are y (top to bottom), columns are x (left to right),
 * so solid[y][x] mirrors the character at row y, column x.
 * "." (grass/floor) and "," (path) are walkable; every other character
 * ("#" walls, "T" trees, "H"/"C"/"F" building blocks, furniture) is solid.
 */
const toSolid = (w: number, h: number, rows: string[]): boolean[][] => {
  if (rows.length !== h) {
    throw new Error(`expected ${h} rows, got ${rows.length}`);
  }
  return rows.map((row) => {
    if (row.length !== w) {
      throw new Error(`expected row width ${w}, got ${row.length}`);
    }
    return Array.from(row, (ch) => ch !== "." && ch !== ",");
  });
};

const tile = (x: number, y: number): Tile => ({ x, y });

export const MAPS: Record<MapId, TileMap> = {
  campus: {
    id: "campus",
    w: 20,
    h: 13,
    // Hostel block x2-6 / y2-4 (door at 4,5), classroom x13-17 / y2-4
    // (door at 15,5), cafe x8-12 / y8-10 (door at 10,7). Path band rows 5-7.
    // Door-to-door BFS distances: 11, 8 and 7 steps (all <= 12).
    solid: toSolid(20, 13, [
      "####################",
      "#........TT........#",
      "#.HHHHH......CCCCC.#",
      "#THHHHH...T..CCCCCT#",
      "#.HHHHH......CCCCC.#",
      "#...,,,,,,,,,,,,...#",
      "#...,,,,,,,,,,,,...#",
      "#...,,,,,,,,,,,,...#",
      "#.......FFFFF......#",
      "#T.B....FFFFF.....T#",
      "#T......FFFFF......#",
      "#..T............T..#",
      "####################",
    ]),
    doors: [
      { at: tile(4, 5), to: "hostel", spawn: tile(4, 4), facing: "up" },
      { at: tile(15, 5), to: "classroom", spawn: tile(4, 4), facing: "up" },
      { at: tile(10, 7), to: "cafe", spawn: tile(4, 4), facing: "up" },
    ],
    stations: [],
    npcs: [],
  },
  hostel: {
    id: "hostel",
    w: 10,
    h: 8,
    // Bed (1,1)-(2,1), wardrobe (8,1), table (2,4)-(3,4).
    // Exit mat (4,6); report desk (6,3), adjacent floor 4 steps from mat.
    // Rohan (8,4) with open neighbours (7,4)/(8,3)/(8,5).
    solid: toSolid(10, 8, [
      "##########",
      "###.....##",
      "#........#",
      "#.....#..#",
      "#.##....##",
      "#........#",
      "#........#",
      "##########",
    ]),
    doors: [
      { at: tile(4, 6), to: "campus", spawn: tile(4, 6), facing: "down" },
    ],
    stations: [{ taskId: "report", at: tile(6, 3), label: "Project Report" }],
    npcs: [{ id: "rohan", at: tile(8, 4), facing: "left" }],
  },
  classroom: {
    id: "classroom",
    w: 10,
    h: 8,
    // Blackboard (2,1)-(6,1), side desks (1,3) and (8,3).
    // Exit mat (4,6); playlist desk (3,3) 3 steps, lab desk (6,3) 4 steps.
    // Meera (7,5) with open neighbours (6,5)/(8,5)/(7,4)/(7,6).
    solid: toSolid(10, 8, [
      "##########",
      "#.#####..#",
      "#........#",
      "##.#..#.##",
      "#........#",
      "#.....B#.#",
      "#........#",
      "##########",
    ]),
    doors: [
      { at: tile(4, 6), to: "campus", spawn: tile(15, 6), facing: "down" },
    ],
    stations: [
      { taskId: "playlist", at: tile(3, 3), label: "Party Playlist" },
      { taskId: "lab", at: tile(6, 3), label: "Lab Record" },
    ],
    npcs: [{ id: "meera", at: tile(7, 5), facing: "left" }],
  },
  // Gym interior (yes-man flag only). Screen on the back wall at x4-5 y0, bench at (2,3) and (3,3).
  // Exit mat (4,6). Bunty (6,3) is mid-rep next to the bench.
  gym: {
    id: "gym",
    w: 10,
    h: 8,
    solid: toSolid(10, 8, [
      "##########",
      "#.W....W.#",
      "#........#",
      "#.BB.....#",
      "#........#",
      "#........#",
      "#........#",
      "##########",
    ]),
    doors: [
      { at: tile(4, 6), to: "campus", spawn: tile(3, 7), facing: "down" },
    ],
    stations: [],
    npcs: [{ id: "bunty", at: tile(6, 3), facing: "left" }],
  },
  cafe: {
    id: "cafe",
    w: 10,
    h: 8,
    // Counter along the top wall, plants (1,3) and (8,3).
    // Exit mat (4,6); poster easel (2,4) 3 steps, deck table (7,4) 4 steps.
    // Chotu (4,3) in front of the counter, within 3 tiles of poster and door.
    solid: toSolid(10, 8, [
      "##########",
      "##########",
      "#...#....#",
      "##..#...##",
      "#.#....#.#",
      "#........#",
      "#B.......#",
      "##########",
    ]),
    doors: [
      { at: tile(4, 6), to: "campus", spawn: tile(10, 6), facing: "up" },
    ],
    stations: [
      { taskId: "poster", at: tile(2, 4), label: "Fest Poster" },
      { taskId: "deck", at: tile(7, 4), label: "Pitch Deck" },
    ],
    npcs: [{ id: "chotu", at: tile(4, 3), facing: "down" }],
  },
};

export const START: { map: "hostel"; tile: Tile; facing: Dir } = {
  map: "hostel",
  tile: tile(5, 5),
  facing: "down",
};

// Day-stat stations and the day-only parts of the campus (gym building and its door, class signs).
// Kept out of MAPS on purpose: MAPS stays the flag-off day, and the map tests check MAPS.stations
// against real tasks. Use withDayStats() for the view the yes-man flag shows.
export const GYM_FOOTPRINT = { x0: 2, x1: 4, y0: 9, y1: 10 } as const; // gym building on campus
export const GYM_DOOR_TILE = tile(3, 8); // campus door into the gym
export const CLASSROOM_DOOR_TILE = tile(15, 5); // campus door into the classroom
export const STAT_STATIONS: Record<keyof Stats, { map: MapId; station: Station }> = {
  food: { map: "cafe", station: { taskId: `${STAT_TASK_PREFIX}food`, at: tile(1, 6), label: "Cafe counter" } },
  strength: { map: "gym", station: { taskId: `${STAT_TASK_PREFIX}strength`, at: tile(2, 3), label: "Bench" } },
  focus: { map: "classroom", station: { taskId: `${STAT_TASK_PREFIX}focus`, at: tile(6, 5), label: "Front-row seat" } },
};

// Campus door to the gym: the gym's own exit (gym door at 4,6) returns to campus (3,7).
const GYM_CAMPUS_DOOR = { at: GYM_DOOR_TILE, to: "gym" as const, spawn: tile(4, 5), facing: "up" as const };

export function withDayStats(maps: Record<MapId, TileMap>): Record<MapId, TileMap> {
  const out: Record<MapId, TileMap> = { ...maps };
  for (const key of Object.keys(STAT_STATIONS) as (keyof Stats)[]) {
    const { map, station } = STAT_STATIONS[key];
    out[map] = { ...out[map], stations: [...out[map].stations, station] };
  }
  const campus = maps.campus;
  const { x0, x1, y0, y1 } = GYM_FOOTPRINT;
  out.campus = {
    ...campus,
    solid: campus.solid.map((row, y) => row.map((v, x) => (v || (x >= x0 && x <= x1 && y >= y0 && y <= y1)))),
    doors: [...campus.doors, GYM_CAMPUS_DOOR],
  };
  return out;
}

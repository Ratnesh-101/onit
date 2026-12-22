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

// Day-stat stations. Kept out of MAPS.stations on purpose: those are tied to real tasks (see the
// map tests). They are added to a view with withStatStations(). Each tile is solid in the grid above.
export const STAT_STATIONS: Record<keyof Stats, { map: MapId; station: Station }> = {
  food: { map: "cafe", station: { taskId: `${STAT_TASK_PREFIX}food`, at: tile(1, 6), label: "Cafe counter" } },
  strength: { map: "campus", station: { taskId: `${STAT_TASK_PREFIX}strength`, at: tile(3, 9), label: "Gym" } },
  focus: { map: "classroom", station: { taskId: `${STAT_TASK_PREFIX}focus`, at: tile(6, 5), label: "Study with Meera" } },
};

export function withStatStations(maps: Record<MapId, TileMap>): Record<MapId, TileMap> {
  const out: Record<MapId, TileMap> = { ...maps };
  for (const key of Object.keys(STAT_STATIONS) as (keyof Stats)[]) {
    const { map, station } = STAT_STATIONS[key];
    out[map] = { ...maps[map], stations: [...maps[map].stations, station] };
  }
  return out;
}

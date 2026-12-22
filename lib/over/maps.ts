import type { Stats } from "../boss/contract.ts";
import { STAT_TASK_PREFIX } from "../content.ts";
import type { PropId } from "./props.ts";
import type { Dir, MapId, Station, Tile, TileMap } from "./types.ts";

/**
 * Grid art: rows are y (top to bottom), columns are x (left to right),
 * so solid[y][x] mirrors the character at row y, column x.
 * "." (floor) and "," (main path) are walkable; every other character
 * ("#" walls, "T" trees, furniture, station and prop tiles) is solid.
 * Letters are labels for the reader only; PROP_SPOTS and DECOR say what they are.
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

export const CAMPUS_ROWS = [
  "####################",
  "#l.......TT........#",
  "#.HHHHH......CCCCC.#",
  "#THHHHH...T..CCCCCT#",
  "#.HHHHH......CCCCC.#",
  "#ff.,,,,,,,,,,,,...#",
  "#...,,,,,,,,,,,,..l#",
  "#...,,,,,,,,,,,,...#",
  "#......NFFFFF......#",
  "#T.B....FFFFF..Bc.T#",
  "#T....g.FFFFF......#",
  "#..T.LL..fff....T..#",
  "####################",
] as const;

export type CampusTileKind =
  | "wall"
  | "tree"
  | "hostel"
  | "classroom"
  | "cafe"
  | "gym"
  | "path"
  | "grass"
  | "prop";

export const GYM_FOOTPRINT = { x0: 2, x1: 4, y0: 9, y1: 10 } as const; // gym building on campus

export function campusTileKind(x: number, y: number, hasGym = false): CampusTileKind {
  if (
    hasGym &&
    x >= GYM_FOOTPRINT.x0 &&
    x <= GYM_FOOTPRINT.x1 &&
    y >= GYM_FOOTPRINT.y0 &&
    y <= GYM_FOOTPRINT.y1
  ) {
    return "gym";
  }
  const ch = CAMPUS_ROWS[y]?.[x];
  switch (ch) {
    case "#":
      return "wall";
    case "T":
      return "tree";
    case "H":
      return "hostel";
    case "C":
      return "classroom";
    case "F":
      return "cafe";
    case ",":
      return "path";
    case ".":
      return "grass";
    default:
      return "prop";
  }
}

export const MAPS: Record<MapId, TileMap> = {
  campus: {
    id: "campus",
    w: 20,
    h: 13,
    // Hostel block x2-6 / y2-4 (door at 4,5), classroom x13-17 / y2-4
    // (door at 15,5), cafe x8-12 / y8-10 (door at 10,7). Path band rows 5-7.
    // Campfire (6,10) with logs (5-6,11), notice board (7,8), bench with cat (15-16,9),
    // flower beds (1-2,5) and (9-11,11), lamps (1,1) and (18,6).
    // Door-to-door BFS distances: 11, 8 and 7 steps (all <= 12).
    solid: toSolid(20, 13, [...CAMPUS_ROWS]),
    doors: [
      { at: tile(4, 5), to: "hostel", spawn: tile(4, 4), facing: "up" },
      { at: tile(15, 5), to: "classroom", spawn: tile(4, 4), facing: "up" },
      { at: tile(10, 7), to: "cafe", spawn: tile(4, 4), facing: "up" },
    ],
    stations: [],
    npcs: [],
  },
  // Bedroom, 16x11. Bed top-left, wardrobe and mirror top-right, desk (report) at (6,6)
  // 4 steps from the exit mat (4,9). Rohan (8,6). Main path x4-5 from the spawn (4,4) down to the mat.
  hostel: {
    id: "hostel",
    w: 16,
    h: 11,
    solid: toSolid(16, 11, [
      "################",
      "#bBB........wWm#",
      "#..............#",
      "#..........DD..#",
      "#...,,.........#",
      "#...,,.........#",
      "#...,,S.N......#",
      "#...,,......d..#",
      "#L..,,.........#",
      "#...,,.........#",
      "################",
    ]),
    doors: [
      { at: tile(4, 9), to: "campus", spawn: tile(4, 6), facing: "down" },
    ],
    stations: [{ taskId: "report", at: tile(6, 6), label: "Project Report" }],
    npcs: [{ id: "rohan", at: tile(8, 6), facing: "left" }],
  },
  // Classroom, 16x11. Blackboard and clock on the back wall, desk rows at the top.
  // Playlist desk (3,7) and lab desk (6,6) beside the path; front-row seat (6,5) is the day stat.
  // Meera (7,6). Exit mat (4,9); spawn (4,4).
  classroom: {
    id: "classroom",
    w: 16,
    h: 11,
    solid: toSolid(16, 11, [
      "#############k##",
      "#..............#",
      "#.DDDD....DDDD.#",
      "#..............#",
      "#...,,.........#",
      "#...,,F........#",
      "#...,,LM.......#",
      "#..P,,.........#",
      "#R..,,....Nh...#",
      "#...,,.........#",
      "################",
    ]),
    doors: [
      { at: tile(4, 9), to: "campus", spawn: tile(15, 6), facing: "down" },
    ],
    stations: [
      { taskId: "playlist", at: tile(3, 7), label: "Party Playlist" },
      { taskId: "lab", at: tile(6, 6), label: "Lab Record" },
    ],
    npcs: [{ id: "meera", at: tile(7, 6), facing: "left" }],
  },
  // Gym interior (yes-man flag only), 16x11. Mirror wall on the back wall, treadmill and rack in the
  // top-right corner, bench (strength day stat) at (2,6). Exit mat (4,9); spawn (4,5). Bunty (7,6).
  gym: {
    id: "gym",
    w: 16,
    h: 11,
    solid: toSolid(16, 11, [
      "################",
      "#..........t...#",
      "#...........RR.#",
      "#..............#",
      "#...,,.........#",
      "#...,,.........#",
      "#.BB,,.N.......#",
      "#...,,.........#",
      "#...,,.......c.#",
      "#...,,.........#",
      "################",
    ]),
    doors: [
      { at: tile(4, 9), to: "campus", spawn: tile(3, 7), facing: "down" },
    ],
    stations: [],
    npcs: [{ id: "bunty", at: tile(7, 6), facing: "left" }],
  },
  // Cafe, 16x11. Counter along the back wall with menu and fridge, poster easel (2,5) and
  // deck table (7,6), cafe counter (day stat) at (1,6). Chotu (3,3). Exit mat (4,9); spawn (4,4).
  cafe: {
    id: "cafe",
    w: 16,
    h: 11,
    solid: toSolid(16, 11, [
      "################",
      "#CCCCCCCCCCu..f#",
      "#..............#",
      "#..N,,.........#",
      "#...,,.........#",
      "#.P.,,.........#",
      "#K..,,.T.......#",
      "#...,,....tt...#",
      "#...,,....tt...#",
      "#...,,.........#",
      "################",
    ]),
    doors: [
      { at: tile(4, 9), to: "campus", spawn: tile(10, 6), facing: "up" },
    ],
    stations: [
      { taskId: "poster", at: tile(2, 5), label: "Fest Poster" },
      { taskId: "deck", at: tile(7, 6), label: "Pitch Deck" },
    ],
    npcs: [{ id: "chotu", at: tile(3, 3), facing: "down" }],
  },
};

export const START: { map: "hostel"; tile: Tile; facing: Dir } = {
  map: "hostel",
  tile: tile(5, 5),
  facing: "down",
};

// Interactive props: each sits on a solid tile with a walkable neighbour. Positions only;
// the prop definitions (verbs, lines, effects) live in props.ts.
// Note: props.ts lists register and cooler as "campus"; this table places them in classroom and gym.
export const PROP_SPOTS: { id: PropId; map: MapId; at: Tile }[] = [
  { id: "campfire", map: "campus", at: tile(6, 10) },
  { id: "noticeboard", map: "campus", at: tile(7, 8) },
  { id: "cat", map: "campus", at: tile(16, 9) },
  { id: "diary", map: "hostel", at: tile(12, 7) },
  { id: "bed", map: "hostel", at: tile(1, 1) },
  { id: "mirror", map: "hostel", at: tile(14, 1) },
  { id: "laundry", map: "hostel", at: tile(1, 8) },
  { id: "wardrobe", map: "hostel", at: tile(12, 1) },
  { id: "register", map: "classroom", at: tile(1, 8) },
  { id: "notes", map: "classroom", at: tile(10, 8) },
  { id: "clock", map: "classroom", at: tile(13, 0) },
  { id: "chair", map: "classroom", at: tile(11, 8) },
  { id: "fridge", map: "cafe", at: tile(14, 1) },
  { id: "menu", map: "cafe", at: tile(11, 1) },
  { id: "treadmill", map: "gym", at: tile(11, 1) },
  { id: "cooler", map: "gym", at: tile(13, 8) },
];

// Non-interactive furniture and decoration. Rect = tiles from at (x, y) spanning w x h (default 1x1).
// Every tile is solid in the grid except "rug" and "string lights", which are overhead or floor-level.
// Some kinds overlap a tile on purpose: the cat sits on the campus bench end (16,9).
export const DECOR: { kind: string; map: MapId; at: Tile; w?: number; h?: number }[] = [
  { kind: "logs", map: "campus", at: tile(5, 11), w: 2, h: 1 },
  { kind: "flowers", map: "campus", at: tile(9, 11), w: 3, h: 1 },
  { kind: "flowers", map: "campus", at: tile(1, 5), w: 2, h: 1 },
  { kind: "bench", map: "campus", at: tile(15, 9), w: 2, h: 1 },
  { kind: "lamps", map: "campus", at: tile(1, 1) },
  { kind: "lamps", map: "campus", at: tile(18, 6) },
  { kind: "bed", map: "hostel", at: tile(2, 1), w: 2, h: 1 },
  { kind: "desk", map: "hostel", at: tile(11, 3), w: 2, h: 1 },
  { kind: "rug", map: "hostel", at: tile(8, 4), w: 3, h: 2 },
  { kind: "window", map: "hostel", at: tile(6, 0), w: 2, h: 1 },
  { kind: "blackboard", map: "classroom", at: tile(4, 0), w: 6, h: 1 },
  { kind: "desks", map: "classroom", at: tile(2, 2), w: 4, h: 1 },
  { kind: "desks", map: "classroom", at: tile(10, 2), w: 4, h: 1 },
  { kind: "counter", map: "cafe", at: tile(1, 1), w: 10, h: 1 },
  { kind: "tables", map: "cafe", at: tile(10, 7), w: 2, h: 2 },
  { kind: "string lights", map: "cafe", at: tile(2, 0), w: 12, h: 1 },
  { kind: "mirror wall", map: "gym", at: tile(4, 0), w: 6, h: 1 },
  { kind: "bench", map: "gym", at: tile(2, 6), w: 2, h: 1 },
  { kind: "rack", map: "gym", at: tile(12, 2), w: 2, h: 1 },
];

// Day-stat stations and the day-only parts of the campus (gym building and its door, class signs).
// Kept out of MAPS on purpose: MAPS stays the flag-off day, and the map tests check MAPS.stations
// against real tasks. Use withDayStats() for the view the yes-man flag shows.
export const GYM_DOOR_TILE = tile(3, 8); // campus door into the gym
export const CLASSROOM_DOOR_TILE = tile(15, 5); // campus door into the classroom
export const STAT_STATIONS: Record<keyof Stats, { map: MapId; station: Station }> = {
  food: { map: "cafe", station: { taskId: `${STAT_TASK_PREFIX}food`, at: tile(1, 6), label: "Cafe counter" } },
  strength: { map: "gym", station: { taskId: `${STAT_TASK_PREFIX}strength`, at: tile(2, 6), label: "Bench" } },
  focus: { map: "classroom", station: { taskId: `${STAT_TASK_PREFIX}focus`, at: tile(6, 5), label: "Front-row seat" } },
};

// Campus door to the gym: the gym's own exit (gym door at 4,9) returns to campus (3,7).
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

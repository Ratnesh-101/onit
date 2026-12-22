// Contract for the tile overworld. Same TS rules as lib/types.ts.
import type { PlaceId, TaskId } from "../types.ts";

export type Dir = "up" | "down" | "left" | "right";
export type Tile = { x: number; y: number };
export type MapId = "campus" | "gym" | PlaceId; // gym: campus building, only reachable with the yes-man flag
export type NpcId = "rohan" | "meera" | "chotu" | "bunty"; // rohan: hostel, meera: classroom, chotu: cafe, bunty: gym

export type Door = { at: Tile; to: MapId; spawn: Tile; facing: Dir }; // stepping on `at` moves to `to` at `spawn`
export type Station = { taskId: TaskId; at: Tile; label: string }; // solid object the player faces
export type Npc = { id: NpcId; at: Tile; facing: Dir }; // solid

export type TileMap = {
  id: MapId;
  w: number;
  h: number;
  solid: boolean[][]; // [y][x]; walls, furniture and station tiles are true
  doors: Door[];
  stations: Station[];
  npcs: Npc[];
};

export type Mover = {
  map: MapId;
  tile: Tile; // current tile, or destination while stepping
  from: Tile; // tile being left; equals tile when standing
  t: number; // ms into the current step, 0..STEP_MS
  stepping: boolean;
  facing: Dir;
  holdMs: number; // how long the current direction has been held while standing
};

export const STEP_MS = 120;
export const TAP_MS = 80; // shorter press only turns

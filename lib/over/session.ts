import { FLAGS } from "../flags.ts";
import type { GameState, TaskId, Where } from "../types.ts";
import { focusOpen, statOf } from "../rules.ts";
import { createMover, facingTile, step } from "./move.ts";
import type { Dir, MapId, Mover, Npc, Station, Tile, TileMap } from "./types.ts";
import { STEP_MS } from "./types.ts";

export type Session = {
  mover: Mover;
  work: TaskId | null;
  bufferedE: number;
  fast: boolean;
  fade: number;
  lastHeld: Dir[];
  spaceLock?: boolean; // the press that started the work is still held, so it cannot fast-forward
};

export const FAST_FORWARD = 3; // game speed while Space is held at a station
const DOOR_FADE_MS = 250;
const BUFFER_E_MS = 250;
const URGENT_MINUTES = 30;

// The gym is a building on campus, so it counts as outside for the lie check.
function placeOf(map: MapId): Where {
  return map === "campus" || map === "gym" ? "outside" : map;
}

// The front-row seat only takes you during a class window; the other stat stations always do.
function canSit(taskId: TaskId, game: GameState): boolean {
  return statOf(taskId) !== "focus" || focusOpen(game.minute, game.statWork?.focus ?? 0);
}

function isTaskOpen(game: GameState, taskId: TaskId): boolean {
  return game.tasks.some((t) => t.id === taskId && t.status === "open");
}

function hasUrgentDeadline(game: GameState): boolean {
  return game.tasks.some((t) => t.status === "open" && t.deadline - game.minute < URGENT_MINUTES);
}

export function createSession(
  _maps: Record<MapId, TileMap>,
  start: { map: MapId; tile: Tile; facing: Dir },
): Session {
  return {
    mover: createMover(start.map, start.tile, start.facing),
    work: null,
    bufferedE: 0,
    fast: false,
    fade: 0,
    lastHeld: [],
  };
}

export function facedStation(s: Session, maps: Record<MapId, TileMap>): Station | null {
  const target = facingTile(s.mover);
  return maps[s.mover.map].stations.find((st) => st.at.x === target.x && st.at.y === target.y) ?? null;
}

export function facedNpc(s: Session, maps: Record<MapId, TileMap>): Npc | null {
  const target = facingTile(s.mover);
  return maps[s.mover.map].npcs.find((n) => n.at.x === target.x && n.at.y === target.y) ?? null;
}

export function frame(
  s: Session,
  maps: Record<MapId, TileMap>,
  game: GameState,
  dtMs: number,
  input: { held: Dir[]; ePressed: boolean; space: boolean; frozen: boolean },
): { session: Session; place: Where; working: boolean; taskId: TaskId | null; dt: number } {
  const dtClamped = Math.max(0, dtMs);
  const nextHeld = [...input.held];

  if (s.fade > 0) {
    const fade = Math.max(0, s.fade - dtClamped);
    return {
      session: { ...s, fade, fast: false, lastHeld: nextHeld, spaceLock: s.spaceLock && input.space },
      place: placeOf(s.mover.map),
      working: false,
      taskId: null,
      dt: 0,
    };
  }

  if (input.frozen) {
    return {
      session: { ...s, fast: false, lastHeld: nextHeld, spaceLock: s.spaceLock && input.space },
      place: placeOf(s.mover.map),
      working: false,
      taskId: null,
      dt: 0,
    };
  }

  let work = s.work !== null && isTaskOpen(game, s.work) ? s.work : null;
  const newMovePress = input.held.some((d) => !s.lastHeld.includes(d));
  if (newMovePress) {
    work = null;
  }

  let mover = s.mover;
  if (work === null) {
    const moved = step(s.mover, maps, dtClamped, input.held, STEP_MS);
    mover = moved.mover;
    if (moved.entered !== null) {
      return {
        session: {
          mover,
          work: null,
          bufferedE: 0,
          fast: false,
          fade: DOOR_FADE_MS,
          lastHeld: nextHeld,
        },
        place: placeOf(mover.map),
        working: false,
        taskId: null,
        dt: 0,
      };
    }
  }

  let spaceLock = (s.spaceLock ?? false) && input.space;
  let bufferedE = Math.max(0, s.bufferedE - dtClamped);
  if (input.ePressed) {
    bufferedE = BUFFER_E_MS;
  }

  if (!mover.stepping && bufferedE > 0) {
    if (work === null) {
      const target = facingTile(mover);
      const station = maps[mover.map].stations.find((st) => st.at.x === target.x && st.at.y === target.y) ?? null;
      if (station !== null && isTaskOpen(game, station.taskId) && canSit(station.taskId, game)) {
        work = station.taskId;
        spaceLock = FLAGS.confirmEverywhere && input.space;
      }
    }
    bufferedE = 0;
  }

  const working = work !== null;
  const fast = working
    && input.space
    && !spaceLock
    && game.activeText === null
    && !game.leakPending
    // Time runs normally while somebody is on the way over, and until the first text has come.
    && game.chase?.stage !== "coming"
    && !(game.tutorial && !game.tutorial.released)
    && !game.banner
    && !hasUrgentDeadline(game)
    && !game.week;
  const dt = (dtClamped / 1000) * (fast ? FAST_FORWARD : 1);

  return {
    session: {
      mover,
      work,
      bufferedE,
      fast,
      fade: 0,
      lastHeld: nextHeld,
      spaceLock,
    },
    place: placeOf(mover.map),
    working,
    taskId: working ? work : null,
    dt,
  };
}

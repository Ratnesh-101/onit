import type { Dir, Door, MapId, Mover, Tile, TileMap } from "./types.ts";
import { STEP_MS, TAP_MS } from "./types.ts";

const DELTAS: Record<Dir, Tile> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

function neighbor(tile: Tile, dir: Dir): Tile {
  const d = DELTAS[dir];
  return { x: tile.x + d.x, y: tile.y + d.y };
}

function sameTile(a: Tile, b: Tile): boolean {
  return a.x === b.x && a.y === b.y;
}

function lastHeld(held: Dir[]): Dir | null {
  return held.length > 0 ? (held[held.length - 1] ?? null) : null;
}

// Solid tiles, stations, NPCs and out-of-bounds all block movement.
// Doors do not block; they are entered on arrival.
function isBlocked(map: TileMap, tile: Tile): boolean {
  if (tile.x < 0 || tile.y < 0 || tile.x >= map.w || tile.y >= map.h) return true;
  if (map.solid[tile.y]?.[tile.x]) return true;
  if (map.stations.some((s) => sameTile(s.at, tile))) return true;
  if (map.npcs.some((n) => sameTile(n.at, tile))) return true;
  return false;
}

function doorAt(map: TileMap, tile: Tile): Door | null {
  return map.doors.find((d) => sameTile(d.at, tile)) ?? null;
}

export function createMover(map: MapId, tile: Tile, facing: Dir): Mover {
  return {
    map,
    tile: { x: tile.x, y: tile.y },
    from: { x: tile.x, y: tile.y },
    t: 0,
    stepping: false,
    facing,
    holdMs: 0,
  };
}

export function step(
  mover: Mover,
  maps: Record<MapId, TileMap>,
  dtMs: number,
  held: Dir[],
  stepMs: number = STEP_MS,
): { mover: Mover; entered: MapId | null } {
  const dur = stepMs > 0 ? stepMs : STEP_MS;
  const dt = Math.max(0, dtMs);
  let m: Mover = {
    ...mover,
    tile: { x: mover.tile.x, y: mover.tile.y },
    from: { x: mover.from.x, y: mover.from.y },
  };
  let entered: MapId | null = null;
  const dir = lastHeld(held);

  if (dir === null) {
    m = { ...m, holdMs: 0 };
  }

  let stepDt = dt;

  // Standing: always face the pressed direction (even when blocked); once
  // the press has been held for at least TAP_MS, begin a step if unblocked.
  if (!m.stepping && dir !== null) {
    const prevHold = dir === m.facing ? m.holdMs : 0;
    const nextHold = prevHold + dt;
    m = { ...m, facing: dir, holdMs: nextHold };

    if (nextHold >= TAP_MS) {
      const target = neighbor(m.tile, dir);
      if (!isBlocked(maps[m.map], target)) {
        const usedForTap = Math.max(0, TAP_MS - prevHold);
        stepDt = Math.max(0, dt - usedForTap);
        m = {
          ...m,
          from: { x: m.tile.x, y: m.tile.y },
          tile: target,
          t: 0,
          stepping: true,
        };
      }
    }
  } else if (m.stepping && dir !== null) {
    m = { ...m, holdMs: m.holdMs + dt };
  }

  // Advance the in-progress step, completing (and chaining while the
  // direction stays held) any number of tiles within this frame.
  if (m.stepping) {
    m = { ...m, t: m.t + stepDt };
    while (m.t >= dur) {
      const arrived: Tile = { x: m.tile.x, y: m.tile.y };
      const door = doorAt(maps[m.map], arrived);
      if (door !== null) {
        m = {
          ...m,
          map: door.to,
          from: { x: door.spawn.x, y: door.spawn.y },
          tile: { x: door.spawn.x, y: door.spawn.y },
          t: 0,
          stepping: false,
          facing: door.facing,
          holdMs: 0,
        };
        entered = door.to;
        break;
      }
      if (dir === null) {
        m = { ...m, from: arrived, t: 0, stepping: false };
        break;
      }
      const remaining = m.t - dur;
      const target = neighbor(arrived, dir);
      if (isBlocked(maps[m.map], target)) {
        m = { ...m, facing: dir, from: arrived, t: 0, stepping: false };
        break;
      }
      m = { ...m, facing: dir, from: arrived, tile: target, t: remaining, stepping: true };
    }
  }

  return { mover: m, entered };
}

export function facingTile(mover: Mover): Tile {
  return neighbor(mover.tile, mover.facing);
}

export function interpolated(mover: Mover, stepMs: number = STEP_MS): { x: number; y: number } {
  if (!mover.stepping) {
    return { x: mover.tile.x, y: mover.tile.y };
  }
  const dur = stepMs > 0 ? stepMs : STEP_MS;
  const ratio = mover.t / dur;
  return {
    x: mover.from.x + (mover.tile.x - mover.from.x) * ratio,
    y: mover.from.y + (mover.tile.y - mover.from.y) * ratio,
  };
}

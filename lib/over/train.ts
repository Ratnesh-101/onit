import type { Lie, Receipt, Where } from "../types.ts";
import { readLieAloud } from "./dialogue.ts";
import { STEP_MS } from "./types.ts";
import type { MapId, Mover, NpcId, Tile, TileMap } from "./types.ts";

export const MAX_VISIBLE_FOLLOWERS = 3;
export const LIE_QUOTE_MAX = 28;
export const LIE_STEP_PENALTY_MS = 12;
export const MAX_STEP_PENALTY_MS = 36;

const TRAIL_MAX = 12;
const NPC_READ_RADIUS = 2;

export type Follower = {
  id: string;
  quote: string;
  busted: boolean;
  tile: Tile;
  bornAtMs: number;
};

export type TrainState = {
  map: MapId;
  lastTile: Tile;
  trail: Tile[];
  bornAt: Record<string, number>;
  seenLieIds: string[];
  npcRead: Partial<Record<NpcId, boolean>>;
};

export function formatLieQuote(text: string): string {
  if (text.length <= LIE_QUOTE_MAX) return text;
  return `${text.slice(0, LIE_QUOTE_MAX)}...`;
}

export function trainStepMs(lieCount: number, baseStepMs: number = STEP_MS): number {
  return baseStepMs + Math.min(MAX_STEP_PENALTY_MS, Math.max(0, lieCount) * LIE_STEP_PENALTY_MS);
}

export function createTrainState(map: MapId, tile: Tile): TrainState {
  return {
    map,
    lastTile: { x: tile.x, y: tile.y },
    trail: [],
    bornAt: {},
    seenLieIds: [],
    npcRead: {},
  };
}

function sameTile(a: Tile, b: Tile): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * Advance the lie train: record previous tiles on the current map, clear the trail
 * when crossing a door so followers trail in again, and stamp new lies with bornAtMs.
 */
export function updateTrainState(
  state: TrainState,
  mover: Mover,
  lies: readonly Lie[],
  nowMs: number,
): { state: TrainState; spawned: number } {
  let trail = state.trail;
  let map = state.map;
  let lastTile = state.lastTile;

  if (mover.map !== state.map) {
    trail = [];
    map = mover.map;
    lastTile = { x: mover.tile.x, y: mover.tile.y };
  } else if (!sameTile(mover.tile, state.lastTile)) {
    trail = [{ x: state.lastTile.x, y: state.lastTile.y }, ...state.trail].slice(0, TRAIL_MAX);
    lastTile = { x: mover.tile.x, y: mover.tile.y };
  }

  let spawned = 0;
  let seenLieIds = state.seenLieIds;
  let bornAt = state.bornAt;
  for (const lie of lies) {
    if (seenLieIds.includes(lie.id)) continue;
    if (spawned === 0) {
      seenLieIds = [...seenLieIds];
      bornAt = { ...bornAt };
    }
    seenLieIds.push(lie.id);
    bornAt[lie.id] = nowMs;
    spawned += 1;
  }

  return {
    state: {
      map,
      lastTile,
      trail,
      bornAt,
      seenLieIds,
      npcRead: state.npcRead,
    },
    spawned,
  };
}

export function visibleFollowers(
  state: TrainState,
  lies: readonly Lie[],
  receipts: readonly Receipt[],
): { followers: Follower[]; extra: number } {
  const bustedIds = new Set<string>();
  for (const receipt of receipts) {
    if (receipt.verdict === "BUSTED") bustedIds.add(receipt.lieId);
  }

  const followers: Follower[] = [];
  const newest = lies.slice(-MAX_VISIBLE_FOLLOWERS).reverse();
  for (let i = 0; i < newest.length && i < state.trail.length; i += 1) {
    const lie = newest[i];
    followers.push({
      id: lie.id,
      quote: formatLieQuote(lie.text),
      busted: bustedIds.has(lie.id),
      tile: state.trail[i],
      bornAtMs: state.bornAt[lie.id] ?? 0,
    });
  }

  return {
    followers,
    extra: Math.max(0, lies.length - MAX_VISIBLE_FOLLOWERS),
  };
}

function placeOf(map: MapId): Where {
  return map === "campus" ? "outside" : map;
}

export function checkNpcReadLie(
  state: TrainState,
  mover: Pick<Mover, "map" | "tile">,
  maps: Record<MapId, TileMap>,
  lies: readonly Lie[],
): { state: TrainState; shout: { npcId: NpcId; line: string } | null } {
  if (lies.length === 0) return { state, shout: null };

  const map = maps[mover.map];
  if (!map) return { state, shout: null };

  const latest = lies[lies.length - 1];
  for (const npc of map.npcs) {
    if (state.npcRead[npc.id]) continue;
    const dist = Math.max(Math.abs(npc.at.x - mover.tile.x), Math.abs(npc.at.y - mover.tile.y));
    if (dist > NPC_READ_RADIUS) continue;

    return {
      state: {
        ...state,
        npcRead: { ...state.npcRead, [npc.id]: true },
      },
      shout: {
        npcId: npc.id,
        line: readLieAloud(npc.id, latest.text, placeOf(mover.map)),
      },
    };
  }

  return { state, shout: null };
}

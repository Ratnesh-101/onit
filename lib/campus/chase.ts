// Caught in person: the walk. Pure; lib/rules.ts applies the verdict.
import { PLACES, PEOPLE, END_MINUTE, MINUTES_PER_SECOND } from "../content.ts";
import { MAPS, withDayStats } from "../over/maps.ts";
import { STEP_MS } from "../over/types.ts";
import type { MapId, Tile } from "../over/types.ts";
import type { PersonId, PlaceId, Where } from "../types.ts";

export const WARN_AFTER = 8; // real seconds after the reply
export const MAX_CHASES = 2;
export const CHASE_FROM_MINUTE = 660; // never in the first 2 game hours
export const WARNED_SECONDS = 2;
const MIN_WALK = 10;
const SLACK = 5;
const DOOR_SECONDS = 0.25;
const STAY_SECONDS = 4;
const APPROACH_SECONDS = 1.5;

export type Node = { map: MapId; tile: Tile };
export type ChaseState = {
  lieId: string;
  personId: PersonId;
  claimed: PlaceId;
  warnAt: number; // realSeconds
} & (
  | { stage: "pending" }
  | { stage: "coming"; arriveAt: number; route: Node[] }
  | { stage: "arrived"; arrivedAt: number; until: number; route: Node[]; held: boolean }
);

// The day view has the most walls (gym building, extra stations), so its walks are never too short.
const VIEW = withDayStats(MAPS);
const STEPS: Tile[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const same = (a: Tile, b: Tile) => a.x === b.x && a.y === b.y;

export function open(map: MapId, t: Tile): boolean {
  const m = VIEW[map];
  return t.x >= 0 && t.y >= 0 && t.x < m.w && t.y < m.h && !m.solid[t.y][t.x]
    && !m.stations.some((s) => same(s.at, t)) && !m.npcs.some((n) => same(n.at, t));
}

/** Shortest walk, through doors, from `from` to the first node that satisfies `goal` (both ends included). */
export function route(from: Node, goal: (n: Node) => boolean): Node[] | null {
  const key = (n: Node) => `${n.map}:${n.tile.x},${n.tile.y}`;
  const prev = new Map<string, Node | null>([[key(from), null]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    if (goal(cur)) {
      const out: Node[] = [];
      for (let n: Node | null = cur; n; n = prev.get(key(n)) ?? null) out.unshift(n);
      return out;
    }
    for (const d of STEPS) {
      let next: Node = { map: cur.map, tile: { x: cur.tile.x + d.x, y: cur.tile.y + d.y } };
      if (!open(next.map, next.tile)) continue;
      const door = VIEW[cur.map].doors.find((x) => same(x.at, next.tile));
      if (door) next = { map: door.to, tile: door.spawn };
      if (prev.has(key(next))) continue;
      prev.set(key(next), cur);
      queue.push(next);
    }
  }
  return null;
}

function seconds(path: Node[]): number {
  const doors = path.filter((n, i) => i > 0 && n.map !== path[i - 1].map).length;
  return ((path.length - 1) * STEP_MS) / 1000 + doors * DOOR_SECONDS;
}

/** Real seconds the player needs to reach `claimed`. With no tile, the worst tile of their map. */
export function travelSeconds(claimed: PlaceId, place: Where, map?: MapId, tile?: Tile): number {
  const here: MapId = map ?? (place === "outside" ? "campus" : place);
  const need = (t: Tile) => seconds(route({ map: here, tile: t }, (n) => n.map === claimed) ?? []);
  if (tile) return Math.max(0, need(tile));
  let worst = 0;
  for (let y = 0; y < VIEW[here].h; y++) {
    for (let x = 0; x < VIEW[here].w; x++) if (open(here, { x, y })) worst = Math.max(worst, need({ x, y }));
  }
  return worst;
}

const CAMPUS_EDGES: Node[] = [{ map: "campus", tile: { x: 1, y: 7 } }, { map: "campus", tile: { x: 18, y: 7 } }];
const INSIDE: Tile = { x: 5, y: 4 }; // where they stand in a room: beside the way in, never on a door

/** The longer walk in from either campus edge, or null when neither gets there. */
export function walkTo(claimed: PlaceId): Node[] | null {
  const paths = CAMPUS_EDGES.map((from) => route(from, (n) => n.map === claimed && same(n.tile, INSIDE)))
    .filter((p): p is Node[] => p !== null);
  return paths.sort((a, b) => b.length - a.length)[0] ?? null;
}

// The last few steps up to the player, ending beside them and never on a door.
function approach(player: Node): Node[] {
  const beside = STEPS.map((d) => ({ x: player.tile.x + d.x, y: player.tile.y + d.y }))
    .filter((t) => open(player.map, t) && !VIEW[player.map].doors.some((x) => same(x.at, t)));
  const end = beside[0] ?? player.tile;
  const from: Node = player.map === "campus" ? CAMPUS_EDGES[0] : { map: player.map, tile: { x: 4, y: 8 } };
  const path = route(from, (n) => n.map === player.map && same(n.tile, end)) ?? [{ map: player.map, tile: end }];
  return path.filter((n) => n.map === player.map).slice(-6);
}

export type ChaseInput = { place: Where; map?: MapId; tile?: Tile };

/**
 * Moves the chase on to `now` (realSeconds). `event` is "warned" the moment they set off,
 * "held" or "caught" the moment they reach the claimed place.
 */
export function advance(
  chase: ChaseState,
  now: number,
  minute: number,
  input: ChaseInput,
): { chase: ChaseState | null; event: "warned" | "held" | "caught" | null } {
  const { lieId, personId, claimed, warnAt } = chase;
  const base = { lieId, personId, claimed, warnAt };
  if (chase.stage === "pending") {
    if (now < warnAt - 1e-6) return { chase, event: null };
    const walk = Math.max(MIN_WALK, travelSeconds(claimed, input.place, input.map, input.tile) * 1.5 + SLACK);
    // Too late in the day to finish the walk: nobody sets off.
    if (minute + walk * MINUTES_PER_SECOND >= END_MINUTE) return { chase: null, event: null };
    const path = walkTo(claimed);
    if (!path) return { chase: null, event: null };
    return { chase: { ...base, stage: "coming", arriveAt: now + walk, route: path }, event: "warned" };
  }
  if (chase.stage === "coming") {
    if (now < chase.arriveAt - 1e-6) return { chase, event: null };
    const held = input.place === claimed;
    const map: MapId = input.map ?? (input.place === "outside" ? "campus" : input.place);
    const path = held ? chase.route.slice(-1) : approach({ map, tile: input.tile ?? { x: 4, y: 4 } });
    return {
      chase: { ...base, stage: "arrived", arrivedAt: now, until: now + STAY_SECONDS, route: path, held },
      event: held ? "held" : "caught",
    };
  }
  return { chase: now < chase.until - 1e-6 ? chase : null, event: null };
}

export function chaseText(chase: ChaseState): string {
  const room = PLACES[chase.claimed].name;
  if (chase.stage !== "arrived") return `${PEOPLE[chase.personId].name} is walking to the ${room} to find you.`;
  return chase.held ? "Oh. You are here." : `This is not the ${room}.`;
}

/** Where to draw them now. */
export function chaserAt(chase: ChaseState, now: number): Node | null {
  if (chase.stage === "pending") return null;
  const share = chase.stage === "coming"
    ? (now - chase.warnAt - WARNED_SECONDS) / Math.max(0.1, chase.arriveAt - chase.warnAt - WARNED_SECONDS)
    : (now - chase.arrivedAt) / APPROACH_SECONDS;
  const f = Math.min(1, Math.max(0, share)) * (chase.route.length - 1);
  const i = Math.floor(f);
  const a = chase.route[i];
  const b = chase.route[Math.min(i + 1, chase.route.length - 1)];
  if (a.map !== b.map) return a;
  const k = f - i;
  return { map: a.map, tile: { x: a.tile.x + (b.tile.x - a.tile.x) * k, y: a.tile.y + (b.tile.y - a.tile.y) * k } };
}

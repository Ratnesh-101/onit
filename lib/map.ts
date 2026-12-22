// Campus geometry, movement and collision. Pure: no DOM, no I/O.
import type { PlaceId, Task, Where } from "./types.ts";

export type Rect = { x: number; y: number; w: number; h: number };
export type Pos = { x: number; y: number };
export type Held = { up: boolean; down: boolean; left: boolean; right: boolean };

export const WIDTH = 800;
export const HEIGHT = 520;
export const SPEED = 170; // px per real second; room centre to room centre is about 3 s
export const HALF = 9; // half size of the player's collision box

export const PLACE_IDS: readonly PlaceId[] = ["classroom", "hostel", "cafe"];

export const ROOMS: Record<PlaceId, Rect & { label: string }> = {
  classroom: { x: 40, y: 40, w: 220, h: 180, label: "CLASSROOM" },
  cafe: { x: 540, y: 40, w: 220, h: 180, label: "CAFE" },
  hostel: { x: 290, y: 300, w: 220, h: 170, label: "HOSTEL DESK" },
};

// A T junction, so all three walks are about the same length.
export const PATHS: readonly Rect[] = [
  { x: 260, y: 102, w: 280, h: 56 },
  { x: 372, y: 158, w: 56, h: 142 },
];

const AREAS: readonly Rect[] = [...PLACE_IDS.map((id) => ROOMS[id]), ...PATHS];

export function center(r: Rect): Pos {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export const START: Pos = center(ROOMS.hostel);

function inside(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

// True when the whole player box, centred at (x, y), is on floor.
export function walkable(x: number, y: number): boolean {
  return [-HALF, HALF].every((dx) =>
    [-HALF, HALF].every((dy) => AREAS.some((r) => inside(r, x + dx, y + dy))),
  );
}

export function placeAt(p: Pos): Where {
  return PLACE_IDS.find((id) => inside(ROOMS[id], p.x, p.y)) ?? "outside";
}

// Move for dt real seconds. Axes are resolved separately so the player slides along walls,
// and in small substeps so a long frame cannot jump a wall.
export function move(from: Pos, held: Held, dt: number): Pos {
  const dx = Number(held.right) - Number(held.left);
  const dy = Number(held.down) - Number(held.up);
  if ((!dx && !dy) || !(dt > 0)) return from;
  const dist = (SPEED * dt) / Math.hypot(dx, dy);
  const steps = Math.ceil((SPEED * dt) / 2);
  const sx = (dx * dist) / steps;
  const sy = (dy * dist) / steps;
  let { x, y } = from;
  for (let i = 0; i < steps; i++) {
    if (walkable(x + sx, y)) x += sx;
    if (walkable(x, y + sy)) y += sy;
  }
  return { x, y };
}

// All tasks belonging to a room, earliest deadline first.
export function tasksAt(tasks: readonly Task[], place: Where): Task[] {
  return tasks.filter((t) => t.place === place).sort((a, b) => a.deadline - b.deadline);
}

// The task that holding E works on in this room.
export function workTask(tasks: readonly Task[], place: Where): Task | null {
  return tasksAt(tasks, place).find((t) => t.status === "open") ?? null;
}

export function clockText(minute: number): string {
  const m = Math.max(0, Math.floor(minute));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

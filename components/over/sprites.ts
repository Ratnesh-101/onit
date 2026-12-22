import type {
  Dir,
  Door,
  MapId,
  Mover,
  Npc,
  NpcId,
  Station,
  Tile,
  TileMap,
} from "../../lib/over/types.ts";
import { STEP_MS } from "../../lib/over/types.ts";
import type { Task } from "../../lib/types.ts";

export const TILE_SIZE = 16;
export const VIEW_W = 800;
export const VIEW_H = 520;

export const NPC_NAMES: Record<NpcId, string> = {
  rohan: "Rohan",
  meera: "Meera",
  chotu: "Chotu",
  bunty: "Bunty",
};

/** Minimal 2D canvas context subset so pure tests can pass a lightweight mock. */
export type Canvas2D = {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
};

export type Camera = {
  scale: number;
  offsetX: number;
  offsetY: number;
};

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Interpolate the mover's tile position mid-step using `from`, `tile`, and `t`. */
export function interpMoverTile(mover: Mover): { x: number; y: number } {
  if (!mover.stepping) {
    return { x: mover.tile.x, y: mover.tile.y };
  }
  const k = clamp(mover.t / STEP_MS, 0, 1);
  return {
    x: mover.from.x + (mover.tile.x - mover.from.x) * k,
    y: mover.from.y + (mover.tile.y - mover.from.y) * k,
  };
}

/**
 * Integer-scaled camera for an 800x520 viewport.
 * Small maps that fit at integer scale >= 1 (up to 4) are centered in the viewport.
 * Larger maps use integer scale 2 (or 1) and follow the player, clamped to map edges.
 */
export function computeCamera(
  mapW: number,
  mapH: number,
  playerX: number,
  playerY: number,
  viewW = VIEW_W,
  viewH = VIEW_H,
): Camera {
  if (mapW <= 0 || mapH <= 0 || viewW <= 0 || viewH <= 0) {
    return { scale: 1, offsetX: 0, offsetY: 0 };
  }

  for (let s = 4; s >= 1; s--) {
    const mapPxW = mapW * TILE_SIZE * s;
    const mapPxH = mapH * TILE_SIZE * s;
    if (mapPxW <= viewW && mapPxH <= viewH) {
      return {
        scale: s,
        offsetX: Math.floor((viewW - mapPxW) / 2),
        offsetY: Math.floor((viewH - mapPxH) / 2),
      };
    }
  }

  const scale = mapW * TILE_SIZE * 2 >= viewW || mapH * TILE_SIZE * 2 >= viewH ? 2 : 1;
  const worldW = mapW * TILE_SIZE;
  const worldH = mapH * TILE_SIZE;
  const viewWorldW = viewW / scale;
  const viewWorldH = viewH / scale;

  const camAxis = (focus: number, world: number, viewWorld: number): number => {
    const slack = world - viewWorld;
    if (slack <= 0) return slack / 2;
    return clamp(focus - viewWorld / 2, 0, slack);
  };

  const camX = camAxis((playerX + 0.5) * TILE_SIZE, worldW, viewWorldW);
  const camY = camAxis((playerY + 0.5) * TILE_SIZE, worldH, viewWorldH);

  return {
    scale,
    offsetX: Math.round(-camX * scale) || 0,
    offsetY: Math.round(-camY * scale) || 0,
  };
}

/** Tile one step ahead of `tile` in direction `dir`. */
export function facingTile(tile: Tile, dir: Dir): Tile {
  switch (dir) {
    case "up":
      return { x: tile.x, y: tile.y - 1 };
    case "down":
      return { x: tile.x, y: tile.y + 1 };
    case "left":
      return { x: tile.x - 1, y: tile.y };
    case "right":
      return { x: tile.x + 1, y: tile.y };
  }
}

/** True when `a` and `b` are within `maxDist` tiles (Chebyshev distance, default 2). */
export function isNearTile(
  a: { x: number; y: number },
  b: { x: number; y: number },
  maxDist = 2,
): boolean {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= maxDist;
}

/**
 * Find the campus door leading to the earliest-deadline open task.
 * Ties in deadline are broken by shortest Euclidean distance from `playerTile`.
 */
export function nearestOpenDeadlineDoor(
  campusMap: TileMap,
  tasks: Task[],
  playerTile: { x: number; y: number },
): { door: Door; task: Task; angle: number } | null {
  const doors = campusMap.doors;
  let bestDoor: Door | null = null;
  let bestTask: Task | null = null;
  let bestDeadline = 0;
  let bestDistSq = 0;

  for (const task of tasks) {
    if (task.status !== "open") continue;
    if (bestDoor !== null && task.deadline > bestDeadline) continue;

    for (const door of doors) {
      if (door.to !== task.place) continue;
      const dx = door.at.x - playerTile.x;
      const dy = door.at.y - playerTile.y;
      const distSq = dx * dx + dy * dy;
      const better =
        bestDoor === null ||
        task.deadline < bestDeadline ||
        (task.deadline === bestDeadline && distSq < bestDistSq);
      if (better) {
        bestDoor = door;
        bestTask = task;
        bestDeadline = task.deadline;
        bestDistSq = distSq;
      }
    }
  }

  if (bestDoor === null || bestTask === null) return null;
  return {
    door: bestDoor,
    task: bestTask,
    angle: Math.atan2(bestDoor.at.y - playerTile.y, bestDoor.at.x - playerTile.x),
  };
}

/** Integer percentage 0..100 for a task's progress. */
export function taskProgressPct(task: Task): number {
  if (task.workMinutes <= 0) return task.progress > 0 ? 100 : 0;
  return clamp(Math.round((task.progress / task.workMinutes) * 100), 0, 100);
}

// --- Original Code-Drawn 16x16 Pixel Art ---

/** Subtle warm/cool tint factor based on in-game minute (540..1260). */
function isEvening(minute: number): boolean {
  return minute >= 1080; // 18:00+
}

/** Draw a 16x16 map tile at world pixel position `(x * 16, y * 16)`. */
export function drawTile(
  ctx: Canvas2D,
  mapId: MapId,
  x: number,
  y: number,
  solid: boolean,
  isDoor: boolean,
  minute: number,
): void {
  const px = x * TILE_SIZE;
  const py = y * TILE_SIZE;
  const hash = Math.abs((x * 73 + y * 137) % 11);
  const dusk = isEvening(minute);

  if (mapId === "campus") {
    if (isDoor) {
      // Campus building entrance mat + wooden double door
      ctx.fillStyle = "#5c4033";
      ctx.fillRect(px, py, 16, 16);
      ctx.fillStyle = "#8a5a36";
      ctx.fillRect(px + 2, py + 1, 12, 13);
      ctx.fillStyle = "#422b1d";
      ctx.fillRect(px + 7, py + 1, 2, 13);
      ctx.fillStyle = "#ffd23f";
      ctx.fillRect(px + 5, py + 8, 1, 2);
      ctx.fillRect(px + 10, py + 8, 1, 2);
      ctx.fillStyle = "#c9b38c";
      ctx.fillRect(px + 2, py + 14, 12, 2);
      return;
    }

    if (solid) {
      // Brick/stone building or hedge
      if (hash < 4) {
        // Chunky hedge / shrub
        ctx.fillStyle = dusk ? "#234229" : "#2d5a34";
        ctx.fillRect(px, py, 16, 16);
        ctx.fillStyle = dusk ? "#325c39" : "#427a48";
        ctx.fillRect(px + 2, py + 2, 12, 10);
        ctx.fillStyle = dusk ? "#46784c" : "#5ea062";
        ctx.fillRect(px + 3, py + 3, 4, 4);
        ctx.fillRect(px + 9, py + 4, 4, 3);
      } else {
        // Campus building wall
        ctx.fillStyle = dusk ? "#4a4458" : "#625b73";
        ctx.fillRect(px, py, 16, 16);
        ctx.fillStyle = dusk ? "#5c556e" : "#78708c";
        ctx.fillRect(px + 1, py + 1, 14, 6);
        ctx.fillStyle = "#363142";
        ctx.fillRect(px, py + 7, 16, 1);
        ctx.fillRect(px, py + 15, 16, 1);
        if ((x + y) % 2 === 0) {
          ctx.fillStyle = dusk ? "#f2c14e" : "#9bd4e4";
          ctx.fillRect(px + 4, py + 9, 8, 4);
        }
      }
      return;
    }

    // Walkable campus grass / stone path
    const isPath = (x + y) % 7 === 0 || hash === 0;
    ctx.fillStyle = dusk ? "#355e3b" : "#4a7c47";
    ctx.fillRect(px, py, 16, 16);
    if (isPath) {
      ctx.fillStyle = dusk ? "#416e45" : "#5b8f54";
      ctx.fillRect(px + 3, py + 5, 3, 2);
      ctx.fillRect(px + 10, py + 11, 2, 2);
    } else if (hash > 8) {
      ctx.fillStyle = dusk ? "#2d5233" : "#3f6e3d";
      ctx.fillRect(px + 2, py + 10, 4, 2);
    }
    return;
  }

  // Indoor maps (hostel, classroom, cafe)
  const palettes: Record<Exclude<MapId, "campus">, { floorA: string; floorB: string; wall: string; trim: string }> = {
    hostel: { floorA: "#7b5e47", floorB: "#6e533e", wall: "#3c3547", trim: "#554b63" },
    classroom: { floorA: "#8f8878", floorB: "#827b6c", wall: "#3d4c5c", trim: "#566a7f" },
    cafe: { floorA: "#9c6b49", floorB: "#8c5d3e", wall: "#4f3235", trim: "#70464a" },
    gym: { floorA: "#3f4a43", floorB: "#364039", wall: "#2c3442", trim: "#4a5668" },
  };
  const pal = palettes[mapId];

  if (isDoor) {
    ctx.fillStyle = pal.floorA;
    ctx.fillRect(px, py, 16, 16);
    ctx.fillStyle = "#d9a441";
    ctx.fillRect(px + 2, py + 11, 12, 4);
    ctx.fillStyle = "#f7d57c";
    ctx.fillRect(px + 4, py + 12, 8, 2);
    return;
  }

  if (solid) {
    ctx.fillStyle = pal.wall;
    ctx.fillRect(px, py, 16, 16);
    ctx.fillStyle = pal.trim;
    ctx.fillRect(px + 1, py + 1, 14, 5);
    ctx.fillStyle = "#231e29";
    ctx.fillRect(px, py + 14, 16, 2);
    if (mapId === "gym" && y === 0 && (x === 4 || x === 5)) {
      // Back-wall screen across two tiles: dark glass with two green rep-counter bars.
      ctx.fillStyle = "#0d1410";
      ctx.fillRect(px, py + 2, 16, 11);
      ctx.fillStyle = "#34d399";
      ctx.fillRect(px, py + 4, 16, 2);
      ctx.fillRect(px, py + 8, 16, 2);
    } else if (mapId === "gym" && y === 3 && (x === 2 || x === 3)) {
      // Bench: wooden top with metal legs, drawn over the floor.
      ctx.fillStyle = (x + y) % 2 === 0 ? pal.floorA : pal.floorB;
      ctx.fillRect(px, py, 16, 16);
      ctx.fillStyle = "#6b4a2f";
      ctx.fillRect(px, py + 5, 16, 6);
      ctx.fillStyle = "#8f6a44";
      ctx.fillRect(px, py + 5, 16, 2);
      ctx.fillStyle = "#9aa4b1";
      ctx.fillRect(px + 2, py + 11, 2, 4);
      ctx.fillRect(px + 12, py + 11, 2, 4);
    }
    return;
  }

  ctx.fillStyle = (x + y) % 2 === 0 ? pal.floorA : pal.floorB;
  ctx.fillRect(px, py, 16, 16);
  ctx.fillStyle = "rgba(0,0,0,0.08)";
  ctx.fillRect(px, py + 15, 16, 1);
}

/** Draw an interactive work station and a bobbing "!" if its task is still open. */
export function drawStation(
  ctx: Canvas2D,
  station: Station,
  task: Task | undefined,
  px: number,
  py: number,
  bobPhase: number,
): void {
  // Desk / workstation body
  ctx.fillStyle = "#4d3425";
  ctx.fillRect(px + 1, py + 4, 14, 10);
  ctx.fillStyle = "#7a533a";
  ctx.fillRect(px + 2, py + 5, 12, 6);

  // Monitor / notebook on desk
  ctx.fillStyle = "#232733";
  ctx.fillRect(px + 4, py + 2, 8, 6);
  ctx.fillStyle = task && task.status === "open" ? "#5eead4" : "#64748b";
  ctx.fillRect(px + 5, py + 3, 6, 4);

  // Desk legs
  ctx.fillStyle = "#362318";
  ctx.fillRect(px + 2, py + 13, 2, 3);
  ctx.fillRect(px + 12, py + 13, 2, 3);

  // Bobbing "!" over unfinished tasks
  if (task && task.status === "open") {
    const bobY = Math.round(Math.sin(bobPhase) * 2);
    const ex = px + 6;
    const ey = py - 9 + bobY;
    ctx.fillStyle = "#12121a";
    ctx.fillRect(ex - 1, ey - 1, 6, 10);
    ctx.fillStyle = "#ffd23f";
    ctx.fillRect(ex + 1, ey, 2, 5);
    ctx.fillRect(ex + 1, ey + 6, 2, 2);
  }
}

const NPC_PALETTES: Record<NpcId, { shirt: string; hair: string; skin: string }> = {
  rohan: { shirt: "#d9534f", hair: "#2b211b", skin: "#f0c29c" },
  meera: { shirt: "#3b82f6", hair: "#1f1c2e", skin: "#e6b38a" },
  chotu: { shirt: "#eab308", hair: "#3d2817", skin: "#d9a074" },
  bunty: { shirt: "#7c3aed", hair: "#111827", skin: "#b07a52" },
};

/** Draw a 16x16 pixel-art NPC facing `npc.facing`. */
export function drawNpc(ctx: Canvas2D, npc: Npc, px: number, py: number): void {
  const pal = NPC_PALETTES[npc.id];

  // Shadow
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(px + 3, py + 14, 10, 2);

  // Legs
  ctx.fillStyle = "#2b3040";
  ctx.fillRect(px + 5, py + 12, 2, 3);
  ctx.fillRect(px + 9, py + 12, 2, 3);

  // Shirt
  ctx.fillStyle = pal.shirt;
  ctx.fillRect(px + 4, py + 7, 8, 5);

  // Head
  ctx.fillStyle = pal.skin;
  ctx.fillRect(px + 5, py + 3, 6, 4);

  // Hair
  ctx.fillStyle = pal.hair;
  ctx.fillRect(px + 4, py + 1, 8, 3);
  if (npc.facing === "up") {
    ctx.fillRect(px + 5, py + 3, 6, 3);
  }

  // Directional eyes
  if (npc.facing !== "up") {
    ctx.fillStyle = "#11131a";
    if (npc.facing === "left") {
      ctx.fillRect(px + 5, py + 4, 1, 2);
    } else if (npc.facing === "right") {
      ctx.fillRect(px + 10, py + 4, 1, 2);
    } else {
      ctx.fillRect(px + 6, py + 4, 1, 2);
      ctx.fillRect(px + 9, py + 4, 1, 2);
    }
  }
}

/** Draw the 16x16 player character with backpack, directional eyes, and walk cycle. */
export function drawPlayer(
  ctx: Canvas2D,
  px: number,
  py: number,
  facing: Dir,
  walkFrame: number,
): void {
  const step = walkFrame % 3;
  const bob = step === 1 ? -1 : 0;

  // Shadow
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.fillRect(px + 3, py + 14, 10, 2);

  // Legs (animated walk stride)
  ctx.fillStyle = "#222a3a";
  if (step === 1) {
    ctx.fillRect(px + 4, py + 12, 3, 3);
    ctx.fillRect(px + 9, py + 11, 3, 3);
  } else if (step === 2) {
    ctx.fillRect(px + 4, py + 11, 3, 3);
    ctx.fillRect(px + 9, py + 12, 3, 3);
  } else {
    ctx.fillRect(px + 5, py + 12, 2, 3);
    ctx.fillRect(px + 9, py + 12, 2, 3);
  }

  // Backpack when facing up/side
  if (facing === "up") {
    ctx.fillStyle = "#b45309";
    ctx.fillRect(px + 4, py + 7 + bob, 8, 5);
  } else if (facing === "left") {
    ctx.fillStyle = "#b45309";
    ctx.fillRect(px + 10, py + 7 + bob, 3, 5);
  } else if (facing === "right") {
    ctx.fillStyle = "#b45309";
    ctx.fillRect(px + 3, py + 7 + bob, 3, 5);
  }

  // Hoodie / torso
  ctx.fillStyle = "#34d399";
  ctx.fillRect(px + 4, py + 7 + bob, 8, 5);

  // Head
  ctx.fillStyle = "#f2c59f";
  ctx.fillRect(px + 5, py + 3 + bob, 6, 4);

  // Hair / cap
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(px + 4, py + 1 + bob, 8, 3);
  if (facing === "up") {
    ctx.fillRect(px + 5, py + 3 + bob, 6, 3);
  }

  // Directional eyes
  if (facing !== "up") {
    ctx.fillStyle = "#0f172a";
    if (facing === "left") {
      ctx.fillRect(px + 5, py + 4 + bob, 1, 2);
    } else if (facing === "right") {
      ctx.fillRect(px + 10, py + 4 + bob, 1, 2);
    } else {
      ctx.fillRect(px + 6, py + 4 + bob, 1, 2);
      ctx.fillRect(px + 9, py + 4 + bob, 1, 2);
    }
  }
}

/** Draw a crisp pill label in screen coordinates `(cx, cy)`. */
export function drawSpeechLabel(ctx: Canvas2D, cx: number, cy: number, text: string): void {
  ctx.font = "bold 11px ui-monospace, Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = Math.ceil(ctx.measureText(text).width) + 10;
  const h = 18;
  ctx.fillStyle = "rgba(11, 11, 18, 0.86)";
  ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
  ctx.strokeStyle = "#3a3a4e";
  ctx.lineWidth = 1;
  ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
  ctx.fillStyle = "#f1f5f9";
  ctx.fillText(text, cx, cy);
}

/** Draw the station interaction prompt (e.g. "E: Hostel desk 40%") in screen coordinates. */
export function drawInteractPrompt(ctx: Canvas2D, cx: number, cy: number, text: string): void {
  ctx.font = "bold 11px ui-monospace, Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = Math.ceil(ctx.measureText(text).width) + 12;
  const h = 20;
  ctx.fillStyle = "rgba(12, 12, 20, 0.92)";
  ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
  ctx.strokeStyle = "#ffd23f";
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
  ctx.fillStyle = "#ffd23f";
  ctx.fillText(text, cx, cy);
}

/** Draw a progress bar centered above the player's head in screen coordinates. */
export function drawProgressBar(ctx: Canvas2D, cx: number, cy: number, pct: number): void {
  const barW = 46;
  const barH = 8;
  const bx = Math.round(cx - barW / 2);
  const by = Math.round(cy - barH / 2);
  const ratio = clamp(pct / 100, 0, 1);

  ctx.fillStyle = "#0b0b10";
  ctx.fillRect(bx - 2, by - 2, barW + 4, barH + 4);
  ctx.fillStyle = "#2b2b38";
  ctx.fillRect(bx, by, barW, barH);
  ctx.fillStyle = "#4ade80";
  ctx.fillRect(bx, by, Math.round(barW * ratio), barH);
}

/** Draw the ">>" fast-forward badge in the top-right corner. */
export function drawFastBadge(ctx: Canvas2D, viewW: number): void {
  ctx.font = "bold 13px ui-monospace, Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(10, 10, 16, 0.88)";
  ctx.fillRect(viewW - 48, 10, 38, 22);
  ctx.strokeStyle = "#ffd23f";
  ctx.lineWidth = 2;
  ctx.strokeRect(viewW - 48, 10, 38, 22);
  ctx.fillStyle = "#ffd23f";
  ctx.fillText(">>", viewW - 29, 21);
}

/** Draw a campus directional arrow pointing toward the nearest open deadline door. */
export function drawCampusArrow(
  ctx: Canvas2D,
  ax: number,
  ay: number,
  angle: number,
  label: string,
): void {
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(13, 0);
  ctx.lineTo(-8, 9);
  ctx.lineTo(-8, -9);
  ctx.closePath();
  ctx.fillStyle = "#ffd23f";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#0b0b10";
  ctx.stroke();
  ctx.restore();

  if (label) {
    drawSpeechLabel(ctx, ax, ay + 20, label);
  }
}

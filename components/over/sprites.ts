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
import { campusTileKind } from "../../lib/over/maps.ts";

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
  globalAlpha?: number;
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

  // A room that fits at an integer scale (or overflows by at most one tile vertically) is shown
  // whole; the overflow scrolls with the player. Outside the map the canvas is painted with the
  // map's edge colour (see Overworld), so no black bars show.
  let scale = 1;
  for (let s = 4; s >= 1; s--) {
    const mapPxW = mapW * TILE_SIZE * s;
    const mapPxH = mapH * TILE_SIZE * s;
    if (mapPxW <= viewW && mapPxH <= viewH + TILE_SIZE * s) {
      scale = s;
      break;
    }
  }
  if (scale === 1 && (mapW * TILE_SIZE * 2 >= viewW || mapH * TILE_SIZE * 2 >= viewH)) {
    scale = 2;
  }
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

/** Edge colour painted outside a map so the canvas never shows black bars. */
export function outsideColor(mapId: MapId): string {
  return mapId === "campus" ? "#3f6e3d" : OUTSIDE_WALL[mapId];
}
const OUTSIDE_WALL: Record<Exclude<MapId, "campus">, string> = {
  hostel: "#3c3547",
  classroom: "#3d4c5c",
  cafe: "#4f3235",
  gym: "#2c3442",
};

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
  hasGym = false,
): void {
  const px = x * TILE_SIZE;
  const py = y * TILE_SIZE;
  const hash = Math.abs((x * 73 + y * 137) % 11);
  const dusk = isEvening(minute);

  if (mapId === "campus") {
    if (isDoor) {
      // Campus building entrance mat + wooden double door on paved threshold
      ctx.fillStyle = dusk ? "#6d614e" : "#a69272";
      ctx.fillRect(px, py, 16, 16);
      ctx.fillStyle = "#5c4033";
      ctx.fillRect(px + 1, py, 14, 14);
      ctx.fillStyle = "#8a5a36";
      ctx.fillRect(px + 2, py + 1, 12, 12);
      ctx.fillStyle = "#422b1d";
      ctx.fillRect(px + 7, py + 1, 2, 12);
      ctx.fillStyle = "#ffd23f";
      ctx.fillRect(px + 5, py + 7, 1, 2);
      ctx.fillRect(px + 10, py + 7, 1, 2);
      ctx.fillStyle = "#c9b38c";
      ctx.fillRect(px + 2, py + 13, 12, 2);
      return;
    }

    const kind = campusTileKind(x, y, hasGym);

    if (kind === "wall") {
      // Trimmed campus perimeter hedge with a stone curb
      ctx.fillStyle = dusk ? "#1d3622" : "#24472a";
      ctx.fillRect(px, py, 16, 16);
      ctx.fillStyle = dusk ? "#2d5233" : "#386b3e";
      ctx.fillRect(px + 1, py + 1, 14, 11);
      ctx.fillStyle = dusk ? "#3e6e44" : "#518f55";
      ctx.fillRect(px + 2, py + 2, 5, 4);
      ctx.fillRect(px + 9, py + 3, 5, 4);
      ctx.fillStyle = dusk ? "#4a4654" : "#6a6478";
      ctx.fillRect(px, py + 13, 16, 3);
      return;
    }

    // Grass base for trees, buildings, props, and open lawn
    const gv = variantOf(x, y);
    const grass = dusk
      ? ["#355e3b", "#33593a", "#3a6440"][gv]
      : ["#4a7c47", "#467844", "#4f834c"][gv];
    ctx.fillStyle = grass;
    ctx.fillRect(px, py, 16, 16);

    if (kind === "path") {
      // Warm paved stone walkway between building doors
      ctx.fillStyle = dusk ? "#6d614e" : "#a89474";
      ctx.fillRect(px, py, 16, 16);
      ctx.fillStyle = dusk ? "#7c6f5a" : "#baa685";
      ctx.fillRect(px + 1, py + 1, 6, 6);
      ctx.fillRect(px + 9, py + 2, 6, 5);
      ctx.fillRect(px + 2, py + 9, 7, 6);
      ctx.fillRect(px + 10, py + 9, 5, 6);
      ctx.fillStyle = dusk ? "#594e3f" : "#8a785d";
      ctx.fillRect(px, py + 7, 16, 1);
      ctx.fillRect(px + 8, py, 1, 16);
      return;
    }

    if (kind === "tree") {
      // Ground shadow + trunk + layered pixel-art canopy
      ctx.fillStyle = "rgba(0,0,0,0.2)";
      ctx.fillRect(px + 3, py + 13, 10, 2);
      ctx.fillStyle = "#5c3d28";
      ctx.fillRect(px + 6, py + 10, 4, 5);
      ctx.fillStyle = dusk ? "#1f4225" : "#25522c";
      ctx.fillRect(px + 2, py + 3, 12, 8);
      ctx.fillRect(px + 4, py + 1, 8, 10);
      ctx.fillStyle = dusk ? "#2e5e34" : "#37753e";
      ctx.fillRect(px + 3, py + 2, 10, 6);
      ctx.fillStyle = dusk ? "#407a46" : "#519955";
      ctx.fillRect(px + 4, py + 2, 5, 3);
      return;
    }

    if (kind === "hostel" || kind === "classroom" || kind === "cafe" || kind === "gym") {
      // Building footprint is painted as one cohesive structure in drawCampusBuildings
      return;
    }

    // Open grass & prop-underlay grass
    if (kind === "grass") {
      if (hash > 8) {
        ctx.fillStyle = dusk ? "#2d5233" : "#3f6e3d";
        ctx.fillRect(px + 2, py + 10, 4, 2);
      }
      if (hash === 4 || hash === 6) {
        ctx.fillStyle = dusk ? "#4b7d4f" : "#6aa35f";
        ctx.fillRect(px + 9 + (hash % 3), py + 12, 1, 2);
        ctx.fillRect(px + 10 + (hash % 3), py + 11, 1, 3);
        ctx.fillRect(px + 11 + (hash % 3), py + 12, 1, 2);
      }
    }
    return;
  }

  // Indoor maps (hostel, classroom, cafe)
  const palettes: Record<
    Exclude<MapId, "campus">,
    { floorA: string; floorB: string; floorC: string; wall: string; trim: string }
  > = {
    hostel: { floorA: "#7b5e47", floorB: "#6e533e", floorC: "#755a45", wall: "#3c3547", trim: "#554b63" },
    classroom: { floorA: "#8f8878", floorB: "#827b6c", floorC: "#8a8373", wall: "#3d4c5c", trim: "#566a7f" },
    cafe: { floorA: "#9c6b49", floorB: "#8c5d3e", floorC: "#966546", wall: "#4f3235", trim: "#70464a" },
    gym: { floorA: "#3f4a43", floorB: "#364039", floorC: "#3b463f", wall: "#2c3442", trim: "#4a5668" },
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

  // Three floor variants per map: two boards plus a mid tone, placed deterministically.
  const fv = variantOf(x, y);
  ctx.fillStyle = fv === 0 ? pal.floorA : fv === 1 ? pal.floorB : pal.floorC;
  ctx.fillRect(px, py, 16, 16);
  ctx.fillStyle = "rgba(0,0,0,0.08)";
  ctx.fillRect(px, py + 15, 16, 1);
  if (fv === 2) {
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    ctx.fillRect(px + 2, py + 3, 5, 1);
  }
}

/** Deterministic 0..2 variant for floor tiles. */
function variantOf(x: number, y: number): number {
  return (x * 7 + y * 13 + x * y * 3) % 3;
}

type BuildingSpec = {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  iconKind: "bed" | "book" | "plate" | "dumbbell";
  roof: string;
  roofHi: string;
  roofDark: string;
  wall: string;
  wallShade: string;
  trim: string;
  doorSide: "south" | "north";
  winCols: number[];
};

function drawOneBuilding(ctx: Canvas2D, b: BuildingSpec, dusk: boolean): void {
  const px = b.x * TILE_SIZE;
  const py = b.y * TILE_SIZE;
  const pw = b.w * TILE_SIZE;
  const ph = b.h * TILE_SIZE;
  const roofH = Math.min(18, Math.floor(ph * 0.42));
  const wallY = py + roofH;
  const wallH = ph - roofH;

  // Ground shadow
  ctx.fillStyle = "rgba(0,0,0,0.24)";
  ctx.fillRect(px + 2, py + ph - 2, pw - 2, 4);

  // Main facade wall
  ctx.fillStyle = b.wall;
  ctx.fillRect(px + 1, wallY, pw - 2, wallH);
  ctx.fillStyle = b.wallShade;
  ctx.fillRect(px + 1, py + ph - 5, pw - 2, 5);
  ctx.fillStyle = "#2b2733";
  ctx.fillRect(px, py + ph - 1, pw, 1);

  // Roof (stepped eaves + ridge)
  ctx.fillStyle = b.roofDark;
  ctx.fillRect(px, py + 2, pw, roofH);
  ctx.fillStyle = b.roof;
  ctx.fillRect(px + 1, py + 1, pw - 2, roofH - 2);
  ctx.fillStyle = b.roofHi;
  ctx.fillRect(px + 3, py + 2, pw - 6, 4);
  ctx.fillStyle = b.trim;
  ctx.fillRect(px, wallY - 1, pw, 2);

  // Windows across the facade
  const winY = wallY + Math.max(5, Math.floor((wallH - 12) / 2));
  const winColor = dusk ? "#f2c14e" : "#9bd4e4";
  const winHi = dusk ? "#fff3b0" : "#d8f3fa";
  for (const wx of b.winCols) {
    ctx.fillStyle = "#363142";
    ctx.fillRect(px + wx - 1, winY - 1, 10, 9);
    ctx.fillStyle = winColor;
    ctx.fillRect(px + wx, winY, 8, 7);
    ctx.fillStyle = winHi;
    ctx.fillRect(px + wx + 1, winY + 1, 2, 4);
    ctx.fillStyle = "#363142";
    ctx.fillRect(px + wx + 4, winY, 1, 7);
  }

  // Entrance awning/stoop connecting to the door tile
  const doorCx = px + Math.floor(pw / 2);
  if (b.doorSide === "south") {
    ctx.fillStyle = b.trim;
    ctx.fillRect(doorCx - 8, py + ph - 6, 16, 6);
    ctx.fillStyle = "#5c4033";
    ctx.fillRect(doorCx - 6, py + ph - 4, 12, 4);
  } else {
    ctx.fillStyle = b.trim;
    ctx.fillRect(doorCx - 8, py, 16, 5);
    ctx.fillStyle = "#5c4033";
    ctx.fillRect(doorCx - 6, py, 12, 3);
  }

  // Name sign plaque centered on roof/eave
  const signW = Math.min(pw - 8, b.label.length * 6 + 8);
  const signX = Math.round(doorCx - signW / 2);
  const signY = py + 5;
  ctx.fillStyle = "#1e1b24";
  ctx.fillRect(signX, signY, signW, 10);
  ctx.fillStyle = "#d9a441";
  ctx.strokeStyle = "#d9a441";
  ctx.lineWidth = 1;
  ctx.strokeRect(signX + 0.5, signY + 0.5, signW - 1, 9);
  ctx.font = "bold 7px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff6dd";
  ctx.fillText(b.label, doorCx, signY + 5);

  drawBuildingIcon(ctx, b.iconKind, doorCx, signY + 11);
}

const BUILDING_ICONS: Record<BuildingSpec["iconKind"], { palette: Record<string, string>; rows: string[] }> = {
  bed: {
    palette: { f: "#8a5a2b", p: "#f2f2f2", m: "#c34a4a", k: "#4a3520" },
    rows: [
      "..........",
      ".ffffffff.",
      ".fppmmmmf.",
      ".fppmmmmf.",
      ".ffffffff.",
      ".k......k.",
      "..........",
    ],
  },
  book: {
    palette: { c: "#3b6ea5", p: "#f4f1e8" },
    rows: [
      ".c......c.",
      "ccp....pcc",
      "cpp....ppc",
      "cpp....ppc",
      "cppp..pppc",
      ".cccccccc.",
      "..........",
    ],
  },
  plate: {
    palette: { w: "#e8e8e8", d: "#c9ced3", f: "#e0902f" },
    rows: [
      "....ff....",
      "...ffff...",
      "wwwwwwwwww",
      "wddddddddw",
      ".wwwwwwww.",
      "...wwww...",
      "..........",
    ],
  },
  dumbbell: {
    palette: { i: "#8b93a1", k: "#525a66" },
    rows: [
      "..........",
      "ii......ii",
      "ii......ii",
      "iikkkkkkii",
      "ii......ii",
      "ii......ii",
      "..........",
    ],
  },
};

function drawBuildingIcon(ctx: Canvas2D, kind: BuildingSpec["iconKind"], cx: number, y: number): void {
  const art = BUILDING_ICONS[kind];
  const w = art.rows[0].length;
  const x0 = Math.round(cx - w / 2);
  for (let r = 0; r < art.rows.length; r++) {
    for (let c = 0; c < w; c++) {
      const ch = art.rows[r][c];
      if (ch === ".") continue;
      ctx.fillStyle = art.palette[ch];
      ctx.fillRect(x0 + c, y + r, 1, 1);
    }
  }
}

/** Draw the 3 (or 4 with gym) campus buildings as cohesive structures with roofs, windows, and signs. */
export function drawCampusBuildings(ctx: Canvas2D, hasGym: boolean, minute: number): void {
  const dusk = isEvening(minute);
  const buildings: BuildingSpec[] = [
    {
      x: 2, y: 2, w: 5, h: 3, label: "HOSTEL", iconKind: "bed",
      roof: dusk ? "#6e342d" : "#96473d", roofHi: dusk ? "#87433a" : "#b55a4e", roofDark: "#4a221d",
      wall: dusk ? "#9e8e75" : "#cfc0a5", wallShade: dusk ? "#82735d" : "#b09f84", trim: "#5c4033",
      doorSide: "south", winCols: [8, 22, 50, 64],
    },
    {
      x: 13, y: 2, w: 5, h: 3, label: "CLASSROOM", iconKind: "book",
      roof: dusk ? "#2d3d52" : "#3f5775", roofHi: dusk ? "#3e536e" : "#567499", roofDark: "#1f2a38",
      wall: dusk ? "#6c7685" : "#95a0b2", wallShade: dusk ? "#555e6b" : "#788394", trim: "#363e4a",
      doorSide: "south", winCols: [8, 22, 50, 64],
    },
    {
      x: 8, y: 8, w: 5, h: 3, label: "CAFE", iconKind: "plate",
      roof: dusk ? "#5e2828" : "#853838", roofHi: dusk ? "#7a3636" : "#a84a4a", roofDark: "#3d1919",
      wall: dusk ? "#7d543a" : "#ad7653", wallShade: dusk ? "#613f2a" : "#8c5c3e", trim: "#e6d5b8",
      doorSide: "north", winCols: [8, 22, 50, 64],
    },
  ];
  if (hasGym) {
    buildings.push({
      x: 2, y: 9, w: 3, h: 2, label: "GYM", iconKind: "dumbbell",
      roof: dusk ? "#242c38" : "#323d4d", roofHi: dusk ? "#344052" : "#4a5a70", roofDark: "#181e26",
      wall: dusk ? "#313b47" : "#445161", wallShade: dusk ? "#232b34" : "#323d4a", trim: "#34d399",
      doorSide: "north", winCols: [6, 32],
    });
  }
  ctx.save();
  for (const b of buildings) drawOneBuilding(ctx, b, dusk);
  ctx.restore();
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
  if (station.taskId === "stat:strength") {
    // Weight bench with barbell (16x16)
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(px + 2, py + 14, 12, 2);
    // Bench frame & padded cushion
    ctx.fillStyle = "#334155";
    ctx.fillRect(px + 3, py + 11, 2, 3);
    ctx.fillRect(px + 11, py + 11, 2, 3);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(px + 2, py + 8, 12, 3);
    ctx.fillStyle = "#b91c1c";
    ctx.fillRect(px + 3, py + 8, 10, 2);
    // Rack posts
    ctx.fillStyle = "#475569";
    ctx.fillRect(px + 3, py + 3, 2, 8);
    ctx.fillRect(px + 11, py + 3, 2, 8);
    // Barbell bar & dark weight plates
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(px + 1, py + 4, 14, 1);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(px + 1, py + 2, 2, 5);
    ctx.fillRect(px + 13, py + 2, 2, 5);
    return;
  }

  if (station.taskId === "stat:food") {
    // Chai counter with plate + samosa + steaming chai cup (16x16)
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(px + 1, py + 14, 14, 2);
    // Warm wood counter
    ctx.fillStyle = "#7c4a2d";
    ctx.fillRect(px + 1, py + 7, 14, 7);
    ctx.fillStyle = "#a1623b";
    ctx.fillRect(px + 1, py + 6, 14, 2);
    ctx.fillStyle = "#5c341e";
    ctx.fillRect(px + 2, py + 9, 12, 4);
    // White plate + golden snack/samosa
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(px + 3, py + 5, 5, 1);
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(px + 4, py + 3, 3, 2);
    ctx.fillStyle = "#d97706";
    ctx.fillRect(px + 5, py + 2, 1, 1);
    // Chai cup + animated rising steam
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(px + 10, py + 4, 3, 2);
    ctx.fillStyle = "#92400e";
    ctx.fillRect(px + 10, py + 4, 3, 1);
    const steamY = Math.sin(bobPhase * 2.5) > 0 ? 1 : 2;
    ctx.fillStyle = "rgba(248,250,252,0.75)";
    ctx.fillRect(px + 11, py + steamY, 1, 1);
    ctx.fillRect(px + 12, py + steamY - 1, 1, 1);
    return;
  }

  // Desk / workstation body
  ctx.fillStyle = "#4d3425";
  ctx.fillRect(px + 1, py + 4, 14, 10);
  ctx.fillStyle = "#7a533a";
  ctx.fillRect(px + 2, py + 5, 12, 6);

  // Monitor / notebook on desk
  ctx.fillStyle = "#232733";
  ctx.fillRect(px + 4, py + 2, 8, 6);
  const open = task && task.status === "open";
  // Open stations blink their screen (cursor-style pulse); finished ones stay dim.
  const pulse = Math.sin(bobPhase * 3.1) > -0.35;
  ctx.fillStyle = open ? (pulse ? "#5eead4" : "#2dd4bf") : "#64748b";
  ctx.fillRect(px + 5, py + 3, 6, 4);
  if (open && !pulse) {
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(px + 6, py + 4, 2, 1);
  }
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(px + 2, py + 15, 12, 1);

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

  softShadow(ctx, px + 3, py + 13, 10, 3, 0.35);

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

/** Draw the 16x16 player character with backpack, directional eyes, walk cycle, and activity anims. */
export function drawPlayer(
  ctx: Canvas2D,
  px: number,
  py: number,
  facing: Dir,
  walkFrame: number,
  blink = false,
  activity?: "lift" | "eat" | null,
  animTimeMs = 0,
): void {
  const step = walkFrame % 3;
  const bob = step === 1 ? -1 : 0;

  softShadow(ctx, px + 3, py + 13, 10, 3, 0.4);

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
    // Idle blink: eyes shrink to a 1px line for a few frames.
    ctx.fillStyle = "#0f172a";
    const eyeY = blink ? py + 5 + bob : py + 4 + bob;
    const eyeH = blink ? 1 : 2;
    if (facing === "left") {
      ctx.fillRect(px + 5, eyeY, 1, eyeH);
    } else if (facing === "right") {
      ctx.fillRect(px + 10, eyeY, 1, eyeH);
    } else {
      ctx.fillRect(px + 6, eyeY, 1, eyeH);
      ctx.fillRect(px + 9, eyeY, 1, eyeH);
    }
  }

  if (activity === "lift") {
    const liftY = Math.round(Math.sin(animTimeMs * 0.01) * 2);
    const barY = py + 1 + liftY;
    // Arms holding barbell
    ctx.fillStyle = "#f2c59f";
    ctx.fillRect(px + 3, barY + 1, 2, 5);
    ctx.fillRect(px + 11, barY + 1, 2, 5);
    // Barbell bar + plates
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(px, barY, 16, 1);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(px, barY - 1, 2, 3);
    ctx.fillRect(px + 14, barY - 1, 2, 3);
  } else if (activity === "eat") {
    const sip = Math.round(Math.sin(animTimeMs * 0.012) * 1.5);
    // Arm raising chai cup / snack toward face
    ctx.fillStyle = "#f2c59f";
    ctx.fillRect(px + 11, py + 7 - sip, 2, 3);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(px + 10, py + 5 - sip, 3, 2);
    ctx.fillStyle = "#92400e";
    ctx.fillRect(px + 10, py + 5 - sip, 3, 1);
  }
}

/** Draw a ~12x12 pixel-art stat icon centered at `(cx, cy)`. */
export function drawStatIcon(
  ctx: Canvas2D,
  stat: "food" | "strength" | "focus",
  cx: number,
  cy: number,
  alpha = 1,
): void {
  const a = clamp(alpha, 0, 1);
  if (a <= 0) return;
  ctx.save();
  if ("globalAlpha" in ctx) ctx.globalAlpha = a;
  const x = Math.round(cx - 6);
  const y = Math.round(cy - 6);
  if (stat === "food") {
    ctx.fillStyle = "#e05252";
    ctx.fillRect(x + 2, y + 4, 8, 6);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(x + 3, y + 5, 6, 4);
    ctx.fillStyle = "#92400e";
    ctx.fillRect(x + 3, y + 5, 6, 2);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(x + 4, y + 2, 1, 2);
    ctx.fillRect(x + 7, y + 1, 1, 2);
  } else if (stat === "strength") {
    ctx.fillStyle = "#e8923c";
    ctx.fillRect(x + 1, y + 3, 2, 6);
    ctx.fillRect(x + 9, y + 3, 2, 6);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(x + 3, y + 5, 6, 2);
  } else {
    ctx.fillStyle = "#5a8fd8";
    ctx.fillRect(x + 1, y + 3, 5, 7);
    ctx.fillRect(x + 6, y + 3, 5, 7);
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(x + 2, y + 4, 3, 5);
    ctx.fillRect(x + 7, y + 4, 3, 5);
  }
  ctx.restore();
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

// --- Polish layer: shadows, outlines, props, decor, light ---

/** Soft contact shadow: two stacked translucent bands, darker at the centre. */
export function softShadow(ctx: Canvas2D, x: number, y: number, w: number, h: number, alpha = 0.3): void {
  ctx.fillStyle = `rgba(0,0,0,${(alpha * 0.55).toFixed(3)})`;
  ctx.fillRect(x - 1, y, w + 2, h);
  ctx.fillStyle = `rgba(0,0,0,${alpha.toFixed(3)})`;
  ctx.fillRect(x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 1));
}

/** Filled rectangle with a 1px darker outline (the outline pass that makes props read as objects). */
function box(ctx: Canvas2D, x: number, y: number, w: number, h: number, fill: string, edge: string): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = edge;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);
}

/** Soft rectangular glow around a point (pixel-style, stacked bands). */
export function drawGlow(
  ctx: Canvas2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
  alpha: number,
): void {
  for (let k = 3; k >= 1; k--) {
    const rr = Math.round((r * k) / 3);
    ctx.fillStyle = color;
    ctx.globalAlpha = (alpha * (4 - k)) / 6;
    ctx.fillRect(Math.round(cx - rr), Math.round(cy - rr), rr * 2, rr * 2);
  }
  ctx.globalAlpha = 1;
}

/** One 16x16 prop sprite at tile pixel (px, py). `now` drives its idle animation. */
export function drawPropSprite(
  ctx: Canvas2D,
  id: string,
  px: number,
  py: number,
  now: number,
  blink = false,
): void {
  const B = (x: number, y: number, w: number, h: number, f: string, e: string) =>
    box(ctx, px + x, py + y, w, h, f, e);
  const R = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(px + x, py + y, w, h);
  };
  switch (id) {
    case "campfire": {
      softShadow(ctx, px + 2, py + 13, 12, 3, 0.3);
      B(3, 11, 10, 3, "#6b4226", "#3b2415");
      B(5, 10, 8, 3, "#7a4b2b", "#3b2415");
      const f1 = Math.round(Math.sin(now * 0.02) * 1);
      const f2 = Math.round(Math.sin(now * 0.027 + 1) * 1);
      R(5, 6 + f1, 2, 5 - f1, "#f97316");
      R(8, 4 + f2, 3, 7 - f2, "#fb923c");
      R(9, 6, 1, 4, "#fde047");
      R(6, 8, 1, 2, "#fde047");
      // Sparks rising from the fire
      for (let i = 0; i < 3; i++) {
        const t = (now / 700 + i / 3) % 1;
        R(Math.round(8 + Math.sin(now * 0.004 + i * 2) * 3 * t), Math.round(5 - t * 10), 1, 1, "#fde68a");
      }
      break;
    }
    case "diary": {
      softShadow(ctx, px + 3, py + 13, 10, 2, 0.25);
      B(3, 7, 10, 6, "#8b3a3a", "#4a1c1c");
      R(4, 8, 8, 4, "#f1e7d0");
      R(8, 7, 1, 7, "#fbbf24");
      break;
    }
    case "bed": {
      softShadow(ctx, px, py + 14, 16, 2, 0.3);
      B(0, 4, 16, 11, "#6b4a2f", "#3a2818");
      B(4, 6, 12, 9, "#6366f1", "#312e81");
      B(1, 5, 4, 3, "#f8fafc", "#94a3b8");
      break;
    }
    case "mirror": {
      softShadow(ctx, px + 4, py + 13, 8, 2, 0.25);
      B(4, 2, 8, 12, "#8f6a44", "#3d2b1a");
      R(5, 3, 6, 10, "#7dd3fc");
      R(6, 4, 1, 3, Math.sin(now * 0.0015) > 0.6 ? "#ffffff" : "#bae6fd");
      break;
    }
    case "laundry": {
      softShadow(ctx, px + 2, py + 13, 12, 2, 0.25);
      B(2, 9, 12, 6, "#a16207", "#5c3a0a");
      R(3, 6, 4, 4, "#f472b6");
      R(8, 5, 4, 4, "#60a5fa");
      break;
    }
    case "wardrobe": {
      softShadow(ctx, px + 2, py + 14, 12, 2, 0.3);
      B(2, 1, 12, 15, "#6b4a2f", "#2e1f12");
      R(8, 2, 1, 13, "#2e1f12");
      R(6, 8, 1, 2, "#fcd34d");
      R(10, 8, 1, 2, "#fcd34d");
      break;
    }
    case "cat": {
      softShadow(ctx, px + 3, py + 13, 10, 2, 0.25);
      // Tail sways from the base
      const s = Math.round(Math.sin(now * 0.0035) * 1.5);
      R(11 + s, 14, 1, 2, "#1f2937");
      R(12 + s, 12, 1, 2, "#1f2937");
      R(12 + s, 9, 1, 3, "#1f2937");
      B(4, 8, 7, 6, "#4b5563", "#1f2937");
      B(5, 4, 5, 5, "#4b5563", "#1f2937");
      R(5, 3, 1, 1, "#1f2937");
      R(9, 3, 1, 1, "#1f2937");
      R(6, 6, 1, 1, blink ? "#4b5563" : "#fde047");
      R(9, 6, 1, 1, blink ? "#4b5563" : "#fde047");
      break;
    }
    case "noticeboard": {
      softShadow(ctx, px + 2, py + 13, 12, 2, 0.25);
      B(1, 2, 14, 10, "#8b5e34", "#3f2a16");
      R(2, 3, 12, 8, "#a8764a");
      R(3, 4, 3, 3, "#fef3c7");
      R(8, 4, 4, 3, "#fca5a5");
      R(4, 8, 4, 2, "#bfdbfe");
      R(2, 12, 2, 3, "#3f2a16");
      R(12, 12, 2, 3, "#3f2a16");
      break;
    }
    case "register": {
      softShadow(ctx, px + 1, py + 14, 14, 2, 0.3);
      B(1, 8, 14, 7, "#4b5563", "#1f2937");
      B(4, 3, 8, 6, "#111827", "#000000");
      const on = Math.sin(now * 0.006) > -0.2;
      R(5, 4, 6, 1, on ? "#34d399" : "#0f766e");
      R(5, 6, on ? 4 : 2, 1, on ? "#34d399" : "#0f766e");
      break;
    }
    case "notes": {
      softShadow(ctx, px + 2, py + 13, 12, 2, 0.25);
      B(2, 11, 12, 3, "#f5f5f4", "#a8a29e");
      B(3, 9, 11, 3, "#fef9c3", "#a16207");
      B(4, 7, 9, 3, "#e0f2fe", "#0369a1");
      break;
    }
    case "clock": {
      B(2, 2, 12, 12, "#f8fafc", "#334155");
      const q = Math.floor(now / 900) % 4;
      R(8, 4, 1, 4, "#0f172a");
      if (q === 0) R(8, 8, 3, 1, "#0f172a");
      else if (q === 1) R(8, 7, 2, 1, "#0f172a");
      else if (q === 2) R(5, 8, 3, 1, "#0f172a");
      else R(7, 9, 1, 2, "#0f172a");
      R(8, 8, 1, 1, "#dc2626");
      break;
    }
    case "chair": {
      softShadow(ctx, px + 3, py + 13, 10, 2, 0.25);
      B(4, 2, 8, 5, "#7c5a3b", "#3a2615");
      B(3, 7, 10, 3, "#9a7050", "#3a2615");
      R(4, 10, 2, 5, "#3a2615");
      R(10, 10, 2, 5, "#3a2615");
      break;
    }
    case "fridge": {
      softShadow(ctx, px + 3, py + 14, 10, 2, 0.3);
      B(3, 1, 10, 15, "#e2e8f0", "#64748b");
      R(4, 7, 8, 1, "#64748b");
      R(10, 3, 1, 3, "#475569");
      R(10, 9, 1, 3, "#475569");
      break;
    }
    case "menu": {
      softShadow(ctx, px + 2, py + 14, 12, 2, 0.25);
      B(2, 2, 12, 9, "#1e293b", "#0f172a");
      R(4, 4, 8, 1, "#e2e8f0");
      R(4, 6, 6, 1, "#e2e8f0");
      R(4, 8, 7, 1, "#fde68a");
      R(4, 11, 1, 4, "#6b4a2f");
      R(11, 11, 1, 4, "#6b4a2f");
      break;
    }
    case "treadmill": {
      softShadow(ctx, px + 1, py + 13, 14, 2, 0.3);
      B(1, 10, 14, 4, "#374151", "#111827");
      R(2, 11, 12, 2, "#1f2937");
      const off = Math.floor(now / 60) % 3;
      for (let i = 0; i < 4; i++) R(2 + off + i * 3, 11, 1, 2, "#4b5563");
      R(3, 3, 1, 8, "#9ca3af");
      R(3, 3, 8, 1, "#9ca3af");
      B(8, 5, 4, 3, "#0f172a", "#000000");
      break;
    }
    case "cooler": {
      softShadow(ctx, px + 4, py + 14, 8, 2, 0.3);
      B(5, 6, 6, 10, "#e5e7eb", "#475569");
      B(4, 1, 8, 6, "#7dd3fc", "#0369a1");
      R(7, 10, 2, 1, "#ef4444");
      const b = (now / 500) % 1;
      R(6 + Math.round(b * 2), Math.round(4 - b * 3), 1, 1, "#e0f2fe");
      break;
    }
    default:
      break;
  }
}

/** Decor rectangles from DECOR (w x h tiles, top-left at px, py). `strength` is 1 by day, lower at night. */
export function drawDecor(
  ctx: Canvas2D,
  kind: string,
  px: number,
  py: number,
  w: number,
  h: number,
  now: number,
  strength = 1,
): void {
  const W = w * TILE_SIZE;
  const H = h * TILE_SIZE;
  const night = clamp((1 - strength) / 0.8, 0, 1);
  const R = (x: number, y: number, rw: number, rh: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(px + x, py + y, rw, rh);
  };
  const B = (x: number, y: number, rw: number, rh: number, f: string, e: string) =>
    box(ctx, px + x, py + y, rw, rh, f, e);
  switch (kind) {
    case "logs": {
      softShadow(ctx, px + 1, py + H - 3, W - 2, 3, 0.3);
      B(2, H - 8, W - 4, 5, "#7a4b2b", "#3b2415");
      R(2, H - 7, 1, 3, "#c08457");
      B(5, H - 12, W - 10, 4, "#6b4226", "#3b2415");
      R(5, H - 11, 1, 2, "#c08457");
      break;
    }
    case "flowers": {
      const palette = ["#f472b6", "#fde047", "#fb7185", "#c4b5fd"];
      for (let x = 2; x < W - 3; x += 5) {
        const i = (x / 5) | 0;
        const sway = Math.round(Math.sin(now * 0.0021 + i) * 0.6);
        R(x, H - 6, 2, 6, "#3f8a4a");
        R(x + sway, H - 9, 2, 2, palette[i % palette.length]);
      }
      break;
    }
    case "bench": {
      softShadow(ctx, px + 2, py + H - 2, W - 4, 2, 0.3);
      R(2, H - 4, 1, 4, "#3a2615");
      R(W - 3, H - 4, 1, 4, "#3a2615");
      B(1, H - 8, W - 2, 4, "#8f6a44", "#3a2615");
      B(1, H - 12, W - 2, 3, "#7c5a3b", "#3a2615");
      break;
    }
    case "lamps": {
      softShadow(ctx, px + 5, py + 13, 6, 2, 0.3);
      R(7, 4, 2, 12, "#1f2937");
      B(5, 14, 6, 2, "#111827", "#000000");
      B(4, 1, 8, 4, "#334155", "#0f172a");
      const flicker = 0.9 + 0.1 * Math.sin(now * 0.011 + px);
      R(6, 3, 4, 2, night > 0.2 && flicker > 0.9 ? "#fff7d6" : "#fde68a");
      if (night > 0) drawGlow(ctx, px + 8, py + 4, 22, "#ffcf70", night * 0.28 * flicker);
      break;
    }
    case "bed": {
      softShadow(ctx, px, py + H - 2, W, 2, 0.3);
      B(0, 3, W, H - 5, "#6b4a2f", "#3a2818");
      B(Math.round(W * 0.3), 5, Math.round(W * 0.7) - 1, H - 8, "#6366f1", "#312e81");
      B(1, 5, 5, 3, "#f8fafc", "#94a3b8");
      break;
    }
    case "desk": {
      softShadow(ctx, px + 2, py + H - 2, W - 4, 2, 0.25);
      B(1, 5, W - 2, 4, "#8f6a44", "#3a2615");
      R(2, 9, 2, 6, "#3a2615");
      R(W - 4, 9, 2, 6, "#3a2615");
      R(5, 3, 4, 2, "#f1e7d0");
      break;
    }
    case "rug": {
      B(0, 0, W, H, "#7f1d1d", "#451010");
      R(2, 2, W - 4, 1, "#b45309");
      R(2, H - 3, W - 4, 1, "#b45309");
      break;
    }
    case "window": {
      // Warm light from the window, falling down the room; dust drifts in it.
      const beamH = H * 4;
      const beamY = py + H;
      const lit = night > 0.5 ? "#ffcf70" : "#bae6fd";
      B(2, 2, W - 4, H - 4, lit, "#334155");
      R(W / 2 - 1, 2, 1, H - 4, "#334155");
      ctx.fillStyle = `rgba(255, 214, 140, ${(0.12 * strength).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(px + 2, beamY);
      ctx.lineTo(px + W - 2, beamY);
      ctx.lineTo(px + W - 2 + beamH * 0.3, beamY + beamH);
      ctx.lineTo(px + 2 - beamH * 0.3, beamY + beamH);
      ctx.closePath();
      ctx.fill();
      for (let i = 0; i < 5 && strength > 0.2; i++) {
        const t = (now * 0.00006 * (i + 1) + i * 0.21) % 1;
        const fy = beamY + 4 + t * (beamH - 8);
        const fx = px + W / 2 + Math.sin(now * 0.001 + i * 1.7) * (W * 0.35);
        ctx.fillStyle = `rgba(255, 244, 214, ${(0.6 * strength).toFixed(3)})`;
        ctx.fillRect(Math.round(fx), Math.round(fy), 1, 1);
      }
      break;
    }
    case "blackboard": {
      B(1, 2, W - 2, H - 4, "#1f3b2f", "#5b3a1e");
      R(4, 5, W - 8, 1, "#e5f5ec");
      R(4, 8, Math.round((W - 8) * 0.6), 1, "#fde68a");
      break;
    }
    case "desks": {
      for (let x = 2; x < W - 4; x += 16) {
        softShadow(ctx, px + x, py + H - 1, 12, 2, 0.25);
        B(x, 4, 13, 5, "#8f6a44", "#3a2615");
        R(x + 1, 9, 2, 7, "#3a2615");
        R(x + 10, 9, 2, 7, "#3a2615");
      }
      break;
    }
    case "counter": {
      softShadow(ctx, px, py + H - 1, W, 1, 0.3);
      B(0, 2, W, 4, "#c08457", "#5c3a0a");
      B(0, 6, W, H - 6, "#7c4a2d", "#3a2015");
      for (let x = 8; x < W; x += 16) R(x, 7, 1, H - 8, "#3a2015");
      for (let x = 3; x < W - 4; x += 12) R(x, 0, 3, 2, "#f8fafc");
      break;
    }
    case "tables": {
      softShadow(ctx, px + 3, py + H - 3, W - 6, 3, 0.3);
      B(1, 2, W - 2, 6, "#a16207", "#5c3a0a");
      R(W / 2 - 2, 8, 4, H - 11, "#4b2e16");
      B(W / 2 - 5, H - 4, 10, 3, "#4b2e16", "#2a1a0c");
      R(6, 4, 3, 2, "#f8fafc");
      // Steam curling up from the cup
      for (let i = 0; i < 3; i++) {
        const t = (now / 900 + i / 3) % 1;
        R(Math.round(7 + Math.sin(now * 0.003 + i * 2) * 1.5), Math.round(4 - t * 6), 1, 1, `rgba(255,255,255,${(0.55 * (1 - t)).toFixed(3)})`);
      }
      break;
    }
    case "string lights": {
      R(0, 3, W, 1, "#1f2937");
      for (let x = 4; x < W - 2; x += 8) {
        const on = Math.sin(now * 0.004 + x) > -0.5;
        R(x, 4, 2, 2, on ? "#fde68a" : "#f59e0b");
        if (night > 0) drawGlow(ctx, px + x + 1, py + 5, 5, "#ffcf70", night * 0.25);
      }
      break;
    }
    case "mirror wall": {
      B(0, 1, W, H - 2, "#94a3b8", "#334155");
      R(2, 3, W - 4, H - 6, "#1e3a5f");
      const glint = Math.round(((now / 40) % (W - 14)));
      R(4 + glint, 4, 6, 1, "#7dd3fc");
      break;
    }
    case "rack": {
      softShadow(ctx, px + 1, py + H - 2, W - 2, 2, 0.3);
      B(1, 2, W - 2, H - 3, "#374151", "#111827");
      R(3, 6, W - 6, 1, "#4b5563");
      R(3, 11, W - 6, 1, "#4b5563");
      R(4, 4, 4, 2, "#9ca3af");
      R(W - 8, 9, 4, 2, "#9ca3af");
      break;
    }
    default:
      break;
  }
}

/** Short dust puff at a foot position; `age` runs 0..1. */
export function drawPuff(ctx: Canvas2D, x: number, y: number, age: number): void {
  const a = Math.max(0, 1 - age) * 0.55;
  const spread = 1 + age * 5;
  ctx.fillStyle = `rgba(232, 220, 200, ${a.toFixed(3)})`;
  ctx.fillRect(Math.round(x - spread), Math.round(y - age * 2), 2, 2);
  ctx.fillRect(Math.round(x + spread), Math.round(y - age * 2), 2, 2);
  ctx.fillRect(Math.round(x - spread * 0.4), Math.round(y - age * 3), 2, 2);
}

/** Dark ledge at the foot of walls: shades every floor tile whose north neighbour is solid. */
export function drawSkirting(ctx: Canvas2D, map: TileMap): void {
  ctx.fillStyle = "rgba(0,0,0,0.2)";
  for (let y = 1; y < map.h; y++) {
    const row = map.solid[y];
    const above = map.solid[y - 1];
    if (!row || !above) continue;
    for (let x = 0; x < map.w; x++) {
      if (!row[x] && above[x]) ctx.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, 2);
    }
  }
}

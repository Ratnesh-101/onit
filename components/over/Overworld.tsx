"use client";

import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import type { MapId, Mover, NpcId, Station, Tile, TileMap } from "../../lib/over/types.ts";
import { STEP_MS } from "../../lib/over/types.ts";
import { interpolated } from "../../lib/over/move.ts";
import { shouldShowFollowerQuote } from "../../lib/over/train.ts";
import type { Follower } from "../../lib/over/train.ts";
import type { Task } from "../../lib/types.ts";
import { pct as taskPct } from "../../lib/progress.ts";
import { nextClassStart, statOf } from "../../lib/rules.ts";
import { drawAtmosphere } from "./atmosphere.ts";
import {
  drawFollower,
  drawFollowerLabel,
  measureFollowerLabel,
  placeFollowerBubble,
} from "./train.ts";
import type { Rect } from "./train.ts";
import {
  NPC_NAMES,
  TILE_SIZE,
  VIEW_H,
  VIEW_W,
  clamp,
  computeCamera,
  drawCampusArrow,
  drawFastBadge,
  drawInteractPrompt,
  drawNpc,
  drawPlayer,
  drawProgressBar,
  drawSpeechLabel,
  drawStation,
  drawTile,
  facingTile,
  isNearTile,
  nearestOpenDeadlineDoor,
} from "./sprites.ts";
import styles from "./Overworld.module.css";

export type OverworldProps = {
  maps: Record<MapId, TileMap>;
  mover: Mover;
  tasks: Task[];
  minute: number;
  workingTaskId: string | null;
  fast: boolean;
  fade: number;
  followers?: Follower[];
  extraFollowers?: number;
  lieCount?: number;
  npcShout?: { npcId: NpcId; line: string } | null;
  helpableNpcs?: readonly NpcId[];
  // Day-only signs (gym door, classroom door). Drawn only while the player is on that map.
  signs?: readonly { map: MapId; tile: Tile; text: string }[];
  // False outside a class window: the front-row seat then shows when the next class starts.
  seatOpen?: boolean;
};

function clockText(minute: number): string {
  const m = Math.floor(minute);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

const BG = "#0b0b10";
const ARROW_MARGIN = 34;

function findStationTask(tasks: Task[], station: Station): Task | undefined {
  return tasks.find((t) => t.id === station.taskId);
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  now: number,
  props: OverworldProps,
): void {
  const {
    maps,
    mover,
    tasks,
    minute,
    workingTaskId,
    fast,
    fade,
    followers = [],
    npcShout = null,
    helpableNpcs = [],
  } = props;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  const map = maps[mover.map];
  if (!map) return;

  const pos = interpolated(mover, STEP_MS);
  const cam = computeCamera(map.w, map.h, pos.x, pos.y, VIEW_W, VIEW_H);

  const toScreen = (wx: number, wy: number): { x: number; y: number } => ({
    x: Math.round(cam.offsetX + wx * cam.scale),
    y: Math.round(cam.offsetY + wy * cam.scale),
  });

  // World pass: integer-scaled camera transform
  ctx.setTransform(cam.scale, 0, 0, cam.scale, cam.offsetX, cam.offsetY);

  const doorSet = new Set<string>();
  for (const d of map.doors) {
    doorSet.add(`${d.at.x},${d.at.y}`);
  }

  for (let y = 0; y < map.h; y++) {
    const row = map.solid[y];
    for (let x = 0; x < map.w; x++) {
      const solid = row ? Boolean(row[x]) : false;
      drawTile(ctx, map.id, x, y, solid, doorSet.has(`${x},${y}`), minute);
    }
  }

  const bobPhase = now * 0.006;
  for (const st of map.stations) {
    const task = findStationTask(tasks, st);
    drawStation(ctx, st, task, st.at.x * TILE_SIZE, st.at.y * TILE_SIZE, bobPhase);
  }

  for (const npc of map.npcs) {
    drawNpc(ctx, npc, npc.at.x * TILE_SIZE, npc.at.y * TILE_SIZE);
  }

  for (const f of followers) {
    drawFollower(ctx, f, f.tile.x * TILE_SIZE, f.tile.y * TILE_SIZE, now);
  }

  const walkFrame = mover.stepping ? 1 + (Math.floor((mover.t / STEP_MS) * 2) % 2) : 0;
  drawPlayer(
    ctx,
    Math.round(pos.x * TILE_SIZE),
    Math.round(pos.y * TILE_SIZE),
    mover.facing,
    walkFrame,
  );

  // Screen-space UI pass
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  const faced = facingTile(mover.tile, mover.facing);
  const facedStation = map.stations.find(
    (st) => st.at.x === faced.x && st.at.y === faced.y,
  );

  for (const sign of props.signs ?? []) {
    if (sign.map !== mover.map) continue;
    const sp = toScreen(sign.tile.x * TILE_SIZE + TILE_SIZE / 2, sign.tile.y * TILE_SIZE);
    drawSpeechLabel(ctx, sp.x, sp.y - 14, sign.text);
  }

  // Station name labels within 2 tiles (except the currently faced station which shows the E prompt)
  for (const st of map.stations) {
    if (st === facedStation) continue;
    if (isNearTile(mover.tile, st.at, 2)) {
      const s = toScreen(st.at.x * TILE_SIZE + TILE_SIZE / 2, st.at.y * TILE_SIZE);
      drawSpeechLabel(ctx, s.x, s.y - 16, st.label);
    }
  }

  // NPC name labels within 2 tiles, "..." bubble when they can help, and shouts at any distance
  for (const npc of map.npcs) {
    const n = toScreen(npc.at.x * TILE_SIZE + TILE_SIZE / 2, npc.at.y * TILE_SIZE);
    if (helpableNpcs.includes(npc.id)) {
      drawSpeechLabel(ctx, n.x, n.y - 24, "...");
    }
    if (isNearTile(mover.tile, npc.at, 2)) {
      drawSpeechLabel(ctx, n.x, n.y - 12, NPC_NAMES[npc.id]);
    }
    if (npcShout && npcShout.npcId === npc.id) {
      drawSpeechLabel(ctx, n.x, n.y - 38, npcShout.line);
    }
  }

  // Transient follower quote bubbles (only on lie birth 1.5s or NPC read 2s),
  // placed so they never overlap the player, stations, or HUD.
  const tilePx = TILE_SIZE * cam.scale;
  const playerScreen = toScreen(pos.x * TILE_SIZE, pos.y * TILE_SIZE);
  const forbidden: Rect[] = [
    {
      x: playerScreen.x - 4,
      y: playerScreen.y - (workingTaskId !== null ? 20 : 4),
      w: tilePx + 8,
      h: tilePx + (workingTaskId !== null ? 24 : 8),
    },
  ];
  for (const st of map.stations) {
    const sp = toScreen(st.at.x * TILE_SIZE, st.at.y * TILE_SIZE);
    forbidden.push({
      x: sp.x - 16,
      y: sp.y - 26,
      w: tilePx + 32,
      h: tilePx + 30,
    });
  }
  if (fast) {
    forbidden.push({ x: VIEW_W - 110, y: 0, w: 110, h: 36 });
  }
  const bubbleBounds: Rect = { x: 8, y: 36, w: VIEW_W - 16, h: VIEW_H - 64 };

  for (const f of followers) {
    if (!shouldShowFollowerQuote(f, now)) continue;
    const p = toScreen(f.tile.x * TILE_SIZE + TILE_SIZE / 2, f.tile.y * TILE_SIZE + TILE_SIZE / 2);
    const { text, w, h } = measureFollowerLabel(ctx, f.quote);
    const spot = placeFollowerBubble(p.x, p.y, tilePx, w, h, forbidden, bubbleBounds);
    if (!spot) continue;
    drawFollowerLabel(ctx, spot.x, spot.y, text, f.busted);
    forbidden.push({ x: spot.x - w / 2, y: spot.y - h / 2, w, h });
  }

  // Facing station prompt: "E: <label> 40%"
  if (facedStation) {
    const task = findStationTask(tasks, facedStation);
    // Day-stat stations have no task, so they show no percentage.
    let text = task ? `E: ${facedStation.label} ${taskPct(task)}%` : `E: ${facedStation.label}`;
    if (statOf(facedStation.taskId) === "focus" && props.seatOpen === false) {
      const next = nextClassStart(minute);
      text = next === null ? `${facedStation.label}: classes are over` : `${facedStation.label}: class ${clockText(next)}`;
    }
    const s = toScreen(
      facedStation.at.x * TILE_SIZE + TILE_SIZE / 2,
      facedStation.at.y * TILE_SIZE,
    );
    drawInteractPrompt(ctx, s.x, s.y - 18, text);
  }

  // Progress bar over the player's head while working
  if (workingTaskId !== null) {
    const workingTask = tasks.find((t) => t.id === workingTaskId);
    if (workingTask) {
      const p = toScreen(pos.x * TILE_SIZE + TILE_SIZE / 2, pos.y * TILE_SIZE);
      drawProgressBar(ctx, p.x, p.y - 12, taskPct(workingTask));
    }
  }

  // Fast-forward icon
  if (fast) {
    drawFastBadge(ctx, VIEW_W);
  }

  // Campus arrow toward the door of the nearest open deadline
  if (mover.map === "campus") {
    const nearest = nearestOpenDeadlineDoor(map, tasks, mover.tile);
    if (nearest) {
      const target = toScreen(
        nearest.door.at.x * TILE_SIZE + TILE_SIZE / 2,
        nearest.door.at.y * TILE_SIZE + TILE_SIZE / 2,
      );
      const inside =
        target.x >= ARROW_MARGIN &&
        target.x <= VIEW_W - ARROW_MARGIN &&
        target.y >= ARROW_MARGIN &&
        target.y <= VIEW_H - ARROW_MARGIN;
      const bob = Math.round(Math.sin(bobPhase) * 3);
      const ax = inside ? target.x : clamp(target.x, ARROW_MARGIN, VIEW_W - ARROW_MARGIN);
      const ay = inside
        ? target.y - 26 + bob
        : clamp(target.y, ARROW_MARGIN, VIEW_H - ARROW_MARGIN);
      const angle = inside ? Math.PI / 2 : Math.atan2(target.y - ay, target.x - ax);
      drawCampusArrow(ctx, ax, ay, angle, nearest.task.place);
    }
  }

  // Time-of-day atmosphere tint
  drawAtmosphere(ctx, { minute, mapId: mover.map, width: VIEW_W, height: VIEW_H });

  // Black fade overlay (0..1)
  const shade = clamp(fade, 0, 1);
  if (shade > 0) {
    ctx.fillStyle = `rgba(0, 0, 0, ${shade.toFixed(3)})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

export default function Overworld(props: OverworldProps): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef<OverworldProps>(props);

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    let raf = 0;
    const loop = (now: number): void => {
      drawFrame(ctx, now, propsRef.current);
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className={styles.frame}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        width={VIEW_W}
        height={VIEW_H}
        role="img"
        aria-label="Overworld"
      />
    </div>
  );
}

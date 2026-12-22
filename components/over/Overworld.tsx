"use client";

import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import type { MapId, Mover, NpcId, Station, TileMap } from "../../lib/over/types.ts";
import { STEP_MS } from "../../lib/over/types.ts";
import { interpolated } from "../../lib/over/move.ts";
import { trainStepMs } from "../../lib/over/train.ts";
import type { Follower } from "../../lib/over/train.ts";
import type { Task } from "../../lib/types.ts";
import { pct as taskPct } from "../../lib/progress.ts";
import { drawAtmosphere } from "./atmosphere.ts";
import { drawFollower, drawFollowerLabel } from "./train.ts";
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
};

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
    extraFollowers = 0,
    lieCount = 0,
    npcShout = null,
    helpableNpcs = [],
  } = props;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  const map = maps[mover.map];
  if (!map) return;

  const pos = interpolated(mover, trainStepMs(lieCount));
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

  const walkFrame = mover.stepping ? 1 + (Math.floor((mover.t / trainStepMs(lieCount)) * 2) % 2) : 0;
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

  // Follower quote labels and +N overflow badge
  for (let i = 0; i < followers.length; i += 1) {
    const f = followers[i];
    const p = toScreen(f.tile.x * TILE_SIZE + TILE_SIZE / 2, f.tile.y * TILE_SIZE);
    const extra = i === followers.length - 1 ? extraFollowers : 0;
    drawFollowerLabel(ctx, p.x, p.y - 10, f.quote, f.busted, extra);
  }

  // Facing station prompt: "E: <label> 40%"
  if (facedStation) {
    const task = findStationTask(tasks, facedStation);
    const pct = task ? taskPct(task) : 0;
    const text = `E: ${facedStation.label} ${pct}%`;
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

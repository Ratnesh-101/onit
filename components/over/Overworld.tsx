"use client";

import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import type { MapId, Mover, NpcId, Station, Tile, TileMap } from "../../lib/over/types.ts";
import { STEP_MS } from "../../lib/over/types.ts";
import { interpolated } from "../../lib/over/move.ts";
import { shouldShowFollowerQuote } from "../../lib/over/train.ts";
import type { Follower } from "../../lib/over/train.ts";
import type { PersonId, Task } from "../../lib/types.ts";
import { PEOPLE } from "../../lib/content.ts";
import { FACES, PALETTE } from "../Avatar.tsx";
import { pct as taskPct } from "../../lib/progress.ts";
import { nextClassStart, statOf } from "../../lib/rules.ts";
import { PIP_COST } from "../../lib/boss/contract.ts";
import type { Stats } from "../../lib/boss/contract.ts";
import { drawAtmosphere } from "./atmosphere.ts";
import { DECOR, PROP_SPOTS } from "../../lib/over/maps.ts";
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
  drawCampusBuildings,
  drawDecor,
  drawFastBadge,
  drawGlow,
  drawInteractPrompt,
  drawNpc,
  drawPlayer,
  drawProgressBar,
  drawPropSprite,
  drawPuff,
  drawSkirting,
  drawSpeechLabel,
  drawStatIcon,
  drawStation,
  drawTile,
  facingTile,
  isNearTile,
  nearestOpenDeadlineDoor,
  outsideColor,
} from "./sprites.ts";
import { placeLabels } from "./labels.ts";
import type { Label } from "./labels.ts";
import styles from "./Overworld.module.css";
import { FLAGS } from "../../lib/flags.ts";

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
  pips?: Stats;
  statWork?: Record<keyof Stats, number>;
  // Someone who texted is walking over to find the player. Drawn only on their map, never solid.
  chaser?: { personId: PersonId; map: MapId; at: Tile } | null;
};

// The phone face at one world pixel per cell, on two walking legs.
function drawPerson(ctx: CanvasRenderingContext2D, who: PersonId, px: number, py: number, now: number): void {
  const x = Math.round(px) + 2;
  const y = Math.round(py) - 1;
  FACES[who].rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === ".") continue;
      ctx.fillStyle = PALETTE[row[dx]];
      ctx.fillRect(x + dx, y + dy, 1, 1);
    }
  });
  const stride = Math.floor(now / 160) % 2;
  ctx.fillStyle = "#1d1b26";
  ctx.fillRect(x + 3, y + 12, 2, stride ? 4 : 3);
  ctx.fillRect(x + 7, y + 12, 2, stride ? 3 : 4);
}

const PIP_STATS: (keyof Stats)[] = ["food", "strength", "focus"];
const ICON_FLIGHT_MS = 750;

type FlyingIcon = {
  stat: keyof Stats;
  startX: number;
  startY: number;
  born: number;
};

function clockText(minute: number): string {
  const m = Math.floor(minute);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

const BG = "#0b0b10";
// The font of drawSpeechLabel and drawInteractPrompt, for measuring.
const LABEL_FONT = "bold 11px ui-monospace, Menlo, Consolas, monospace";
const ARROW_MARGIN = 34;
const PUFF_MS = 360;
const IDLE_BLINK_AFTER_MS = 2200;

/** Per-canvas animation state kept between frames (a ref, so no React re-renders). */
type AnimState = {
  staticKey: string;
  staticCanvas: HTMLCanvasElement | null;
  prevStepping: boolean;
  lastMoveAt: number;
  puffs: { x: number; y: number; born: number }[];
  prevPips: Stats | null;
  flyingIcons: FlyingIcon[];
};

/** Floor, walls, doors and skirting for one map at one scale: built once, then blitted each frame. */
function buildStatic(map: TileMap, scale: number, minute: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = map.w * TILE_SIZE * scale;
  canvas.height = map.h * TILE_SIZE * scale;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.imageSmoothingEnabled = false;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  const doorSet = new Set<string>();
  for (const d of map.doors) doorSet.add(`${d.at.x},${d.at.y}`);
  const hasGym = map.id === "campus" && map.doors.some((d) => d.to === "gym");
  for (let y = 0; y < map.h; y++) {
    const row = map.solid[y];
    for (let x = 0; x < map.w; x++) {
      drawTile(g, map.id, x, y, row ? Boolean(row[x]) : false, doorSet.has(`${x},${y}`), minute, hasGym);
    }
  }
  if (map.id === "campus") {
    drawCampusBuildings(g, hasGym, minute);
  }
  drawSkirting(g, map);
  return canvas;
}

function solidSignature(map: TileMap): string {
  return map.solid.map((row) => row.map((v) => (v ? "1" : "0")).join("")).join("|");
}

function findStationTask(tasks: Task[], station: Station): Task | undefined {
  return tasks.find((t) => t.id === station.taskId);
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  now: number,
  props: OverworldProps,
  anim: AnimState,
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

  // Space outside the room (or a scrolling overflow strip) takes the room's edge colour, not black.
  ctx.fillStyle = outsideColor(map.id);
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // Static floor and walls: rebuilt only when map, scale, dusk or walls change.
  const key = `${map.id}|${cam.scale}|${minute >= 1080}|${solidSignature(map)}`;
  if (anim.staticKey !== key) {
    anim.staticKey = key;
    anim.staticCanvas = buildStatic(map, cam.scale, minute);
  }
  if (anim.staticCanvas) ctx.drawImage(anim.staticCanvas, cam.offsetX, cam.offsetY);

  // World pass: integer-scaled camera transform
  ctx.setTransform(cam.scale, 0, 0, cam.scale, cam.offsetX, cam.offsetY);

  // 0 by day, 1 at night: warm beams fade and lamp glow grows.
  const night = clamp((minute - 1050) / 90, 0, 1);
  const bobPhase = now * 0.006;

  for (const d of DECOR) {
    if (d.map !== map.id) continue;
    drawDecor(ctx, d.kind, d.at.x * TILE_SIZE, d.at.y * TILE_SIZE, d.w ?? 1, d.h ?? 1, now, 1 - night * 0.8);
  }

  // Idle blink: only after a short stillness, for a few frames at a time.
  const stepping = mover.stepping;
  const idleFor = now - anim.lastMoveAt;
  const blink = !stepping && idleFor > IDLE_BLINK_AFTER_MS && now % 3600 < 130;
  if (stepping && !anim.prevStepping && idleFor > 250) {
    // Starting to run from a standstill kicks up a puff at the feet.
    anim.puffs.push({ x: pos.x * TILE_SIZE + TILE_SIZE / 2, y: pos.y * TILE_SIZE + TILE_SIZE - 3, born: now });
  }
  if (stepping) anim.lastMoveAt = now;
  anim.prevStepping = stepping;
  anim.puffs = anim.puffs.filter((p) => now - p.born < PUFF_MS);

  for (const p of PROP_SPOTS) {
    if (p.map !== map.id) continue;
    const px = p.at.x * TILE_SIZE;
    const py = p.at.y * TILE_SIZE;
    if (p.id === "campfire") {
      const flicker = 0.9 + 0.1 * Math.sin(now * 0.017);
      drawGlow(ctx, px + TILE_SIZE / 2, py + TILE_SIZE / 2, 22, "#ff9f43", (0.1 + 0.2 * night) * flicker);
    }
    drawPropSprite(ctx, p.id, px, py, now, blink);
  }

  for (const p of anim.puffs) {
    drawPuff(ctx, p.x, p.y, (now - p.born) / PUFF_MS);
  }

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

  const chaser = props.chaser && props.chaser.map === mover.map ? props.chaser : null;
  if (chaser) drawPerson(ctx, chaser.personId, chaser.at.x * TILE_SIZE, chaser.at.y * TILE_SIZE, now);

  const activeStat = workingTaskId ? statOf(workingTaskId) : null;
  const activity = activeStat === "strength" ? "lift" : activeStat === "food" ? "eat" : null;
  const walkFrame = mover.stepping ? 1 + (Math.floor((mover.t / STEP_MS) * 2) % 2) : 0;
  drawPlayer(
    ctx,
    Math.round(pos.x * TILE_SIZE),
    Math.round(pos.y * TILE_SIZE),
    mover.facing,
    walkFrame,
    blink,
    activity,
    now,
  );

  // Screen-space UI pass
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  const faced = facingTile(mover.tile, mover.facing);
  const facedStation = map.stations.find(
    (st) => st.at.x === faced.x && st.at.y === faced.y,
  );

  // Labels are collected first, then placed so that none covers another.
  const signs: Label[] = [];
  const places: Label[] = [];
  const names: Label[] = [];
  const hints: Label[] = [];
  const shouts: Label[] = [];
  const say = (list: Label[], cx: number, cy: number, text: string): void => {
    ctx.font = LABEL_FONT;
    list.push({ cx, cy, w: Math.ceil(ctx.measureText(text).width) + 10, h: 18, text });
  };

  for (const sign of props.signs ?? []) {
    if (sign.map !== mover.map) continue;
    const sp = toScreen(sign.tile.x * TILE_SIZE + TILE_SIZE / 2, sign.tile.y * TILE_SIZE);
    say(signs, sp.x, sp.y - 14, sign.text);
  }

  if (chaser) {
    const c = toScreen(chaser.at.x * TILE_SIZE + TILE_SIZE / 2, chaser.at.y * TILE_SIZE);
    drawSpeechLabel(ctx, c.x, c.y - 14, PEOPLE[chaser.personId].name);
  }

  // Station name labels: day-stat stations are visible from anywhere in the room;
  // task stations within 2 tiles (except the currently faced station which shows the E prompt).
  for (const st of map.stations) {
    if (st === facedStation) continue;
    const stat = statOf(st.taskId);
    if (stat !== null) {
      const next = nextClassStart(minute);
      const label =
        stat === "food"
          ? "EAT HERE"
          : stat === "strength"
            ? "LIFT HERE"
            : next !== null
              ? `FRONT-ROW SEAT ${clockText(next)}`
              : "FRONT-ROW SEAT";
      const s = toScreen(st.at.x * TILE_SIZE + TILE_SIZE / 2, st.at.y * TILE_SIZE);
      say(places, s.x, s.y - 16, label);
      continue;
    }
    if (isNearTile(mover.tile, st.at, 2)) {
      const s = toScreen(st.at.x * TILE_SIZE + TILE_SIZE / 2, st.at.y * TILE_SIZE);
      say(places, s.x, s.y - 16, st.label);
    }
  }

  // NPC name labels within 2 tiles, "..." bubble when they can help, and shouts at any distance
  for (const npc of map.npcs) {
    const n = toScreen(npc.at.x * TILE_SIZE + TILE_SIZE / 2, npc.at.y * TILE_SIZE);
    if (helpableNpcs.includes(npc.id)) {
      say(hints, n.x, n.y - 24, "...");
    }
    if (isNearTile(mover.tile, npc.at, 2)) {
      say(names, n.x, n.y - 12, NPC_NAMES[npc.id]);
    }
    if (npcShout && npcShout.npcId === npc.id) {
      say(shouts, n.x, n.y - 38, npcShout.line);
    }
  }

  // Facing station prompt: "E: <label> 40%"
  const prompts: Label[] = [];
  if (facedStation) {
    const task = findStationTask(tasks, facedStation);
    // Day-stat stations have no task, so they show no percentage.
    const key = FLAGS.confirmEverywhere ? "SPACE" : "E";
    let text = task ? `${key}: ${facedStation.label} ${taskPct(task)}%` : `${key}: ${facedStation.label}`;
    if (statOf(facedStation.taskId) === "focus" && props.seatOpen === false) {
      const next = nextClassStart(minute);
      text = next === null ? `${facedStation.label}: classes are over` : `${facedStation.label}: class ${clockText(next)}`;
    }
    const s = toScreen(
      facedStation.at.x * TILE_SIZE + TILE_SIZE / 2,
      facedStation.at.y * TILE_SIZE,
    );
    ctx.font = LABEL_FONT;
    prompts.push({ cx: s.x, cy: s.y - 18, w: Math.ceil(ctx.measureText(text).width) + 12, h: 20, text, prompt: true });
  }

  // The progress bar over the player's head is drawn below; labels stay clear of it.
  const head = toScreen(pos.x * TILE_SIZE + TILE_SIZE / 2, pos.y * TILE_SIZE);
  const bar: Rect[] = workingTaskId !== null ? [{ x: head.x - 25, y: head.y - 18, w: 50, h: 12 }] : [];
  const labels = placeLabels([...prompts, ...names, ...shouts, ...hints, ...places, ...signs], bar, VIEW_W);
  for (const l of labels) {
    (l.prompt ? drawInteractPrompt : drawSpeechLabel)(ctx, l.cx, l.cy, l.text);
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
  for (const l of labels) {
    forbidden.push({ x: l.cx - l.w / 2, y: l.cy - l.h / 2, w: l.w, h: l.h });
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

  // Progress bar over the player's head while working
  if (workingTaskId !== null) {
    const p = toScreen(pos.x * TILE_SIZE + TILE_SIZE / 2, pos.y * TILE_SIZE);
    if (activeStat !== null) {
      const pct = clamp(((props.statWork?.[activeStat] ?? 0) / PIP_COST[activeStat]) * 100, 0, 100);
      drawProgressBar(ctx, p.x, p.y - 12, pct);
    } else {
      const workingTask = tasks.find((t) => t.id === workingTaskId);
      if (workingTask) {
        drawProgressBar(ctx, p.x, p.y - 12, taskPct(workingTask));
      }
    }
  }

  // Pip gain detection & flying icons
  if (props.pips) {
    const p = toScreen(pos.x * TILE_SIZE + TILE_SIZE / 2, pos.y * TILE_SIZE);
    for (const k of PIP_STATS) {
      if (anim.prevPips !== null && props.pips[k] > anim.prevPips[k]) {
        anim.flyingIcons.push({ stat: k, startX: p.x, startY: p.y - 10, born: now });
      }
    }
    anim.prevPips = { ...props.pips };
  }
  anim.flyingIcons = anim.flyingIcons.filter((icon) => now - icon.born < ICON_FLIGHT_MS);
  anim.flyingIcons.forEach((icon, idx) => {
    const t = Math.min(1, (now - icon.born) / ICON_FLIGHT_MS);
    const e = 1 - Math.pow(1 - t, 3);
    const tx = VIEW_W - 14;
    const ty = 210 + idx * 28;
    const x = icon.startX + (tx - icon.startX) * e;
    const y = icon.startY + (ty - icon.startY) * e;
    const a = t < 0.15 ? t / 0.15 : t > 0.75 ? (1 - t) / 0.25 : 1;
    drawStatIcon(ctx, icon.stat, x, y, clamp(a, 0, 1));
  });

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
  const animRef = useRef<AnimState>({
    staticKey: "",
    staticCanvas: null,
    prevStepping: false,
    lastMoveAt: -Infinity,
    puffs: [],
    prevPips: null,
    flyingIcons: [],
  });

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
      drawFrame(ctx, now, propsRef.current, animRef.current);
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

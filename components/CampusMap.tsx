"use client";

import { useEffect, useRef } from "react";
import type { PlaceId, Task, Where } from "../lib/types.ts";
import {
  HEIGHT, PATHS, PLACE_IDS, ROOMS, START, WIDTH,
  clockText, move, placeAt, tasksAt, workTask,
} from "../lib/map.ts";
import type { Held, Pos, Rect } from "../lib/map.ts";
import styles from "./CampusMap.module.css";

type Props = {
  tasks: Task[];
  paused: boolean;
  onState(place: Where, working: boolean): void;
  minute?: number; // game clock; without it the map keeps its own matching clock
};

type Key = keyof Held | "work";

const KEYS: Record<string, Key> = {
  KeyW: "up", ArrowUp: "up",
  KeyS: "down", ArrowDown: "down",
  KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right",
  KeyE: "work",
};

const C = {
  ink: "#1a1c2c", wall: "#333c57", slate: "#566c86", mist: "#94b0c2", white: "#f4f4f4",
  grass: "#257179", leaf: "#38b764", lime: "#a7f070", path: "#c9a66b",
  wood: "#8f563b", gold: "#ffcd75", orange: "#ef7d57", red: "#b13e53",
  blue: "#3b5dc9", sky: "#41a6f6", plum: "#5d275d",
};

const FLOORS = {
  classroom: ["#d8c9a3", "#c9b78d"],
  hostel: ["#b9a5c9", "#ac96be"],
  cafe: ["#e3b98f", "#f0d0a8"],
};

// Where each room's due list is pinned.
const BOARDS = { classroom: { x: 40, y: 234 }, cafe: { x: 540, y: 234 }, hostel: { x: 40, y: 362 } };
const BOARD_W = 220;

const DAY_START = 540;
const DAY_END = 1260;
const GAME_MINUTES_PER_SECOND = 4;
const SOON = 60; // game minutes; matches the "soon" mark in the side panel
const SLEEP_AFTER = 4; // real seconds of standing still

type G = CanvasRenderingContext2D;

function box(g: G, color: string, x: number, y: number, w: number, h: number) {
  g.fillStyle = color;
  g.fillRect(Math.round(x), Math.round(y), w, h);
}

// A box with a chunky ink outline.
function block(g: G, color: string, x: number, y: number, w: number, h: number) {
  box(g, C.ink, x - 2, y - 2, w + 4, h + 4);
  box(g, color, x, y, w, h);
}

function label(g: G, text: string, x: number, y: number, color: string, size = 12) {
  g.font = `bold ${size}px ui-monospace, Consolas, monospace`;
  g.fillStyle = color;
  g.fillText(text, x, y);
}

function grow(g: G, color: string, r: Rect, by: number) {
  box(g, color, r.x - by, r.y - by, r.w + by * 2, r.h + by * 2);
}

function tree(g: G, x: number, y: number) {
  box(g, "rgba(26,28,44,0.3)", x - 2, y + 30, 32, 6);
  block(g, C.wood, x + 10, y + 20, 8, 14);
  box(g, C.ink, x + 2, y - 4, 24, 4);
  box(g, C.ink, x - 4, y, 36, 24);
  box(g, C.ink, x + 2, y + 24, 24, 3);
  box(g, C.leaf, x + 4, y - 2, 20, 4);
  box(g, C.leaf, x - 2, y + 2, 32, 20);
  box(g, C.leaf, x + 4, y + 20, 20, 4);
  box(g, C.lime, x + 4, y + 2, 8, 6);
  box(g, C.lime, x + 2, y + 8, 4, 4);
  box(g, C.grass, x + 16, y + 14, 10, 6);
  box(g, C.red, x + 20, y + 5, 4, 4);
}

function flower(g: G, x: number, y: number, petal: string) {
  box(g, petal, x - 3, y, 9, 3);
  box(g, petal, x, y - 3, 3, 9);
  box(g, C.gold, x, y, 3, 3);
}

function outdoors(g: G) {
  box(g, C.grass, 0, 0, WIDTH, HEIGHT);
  for (let i = 0; i < 150; i++) {
    const x = (i * 137) % (WIDTH - 8);
    const y = (i * 89) % (HEIGHT - 8);
    box(g, C.leaf, x, y, 2, 4);
    box(g, C.leaf, x + 4, y + 2, 2, 2);
  }
  const petals = [C.white, C.orange, C.sky];
  for (let i = 0; i < 40; i++) {
    flower(g, 10 + ((i * 211) % (WIDTH - 20)), 12 + ((i * 157) % (HEIGHT - 60)), petals[i % 3]);
  }

  // Pond.
  box(g, C.ink, 596, 368, 128, 84);
  box(g, C.ink, 580, 382, 160, 56);
  box(g, C.blue, 598, 372, 124, 76);
  box(g, C.blue, 584, 386, 152, 48);
  box(g, C.sky, 606, 382, 40, 3);
  box(g, C.sky, 668, 428, 34, 3);
  for (const [x, y] of [[616, 420], [696, 392]]) {
    box(g, C.leaf, x, y, 16, 8);
    box(g, C.lime, x + 3, y + 1, 6, 3);
  }

  // Bench on the lawn above the walkway.
  block(g, C.wood, 366, 62, 68, 8);
  block(g, C.wood, 366, 76, 68, 6);
  box(g, C.ink, 372, 84, 5, 8);
  box(g, C.ink, 423, 84, 5, 8);

  for (const [x, y] of [
    [286, 36], [478, 42], [2, 232], [2, 480 - 46], [286, 190], [478, 220],
    [540, 440], [752, 430], [768, 250], [768, 4], [2, 6],
  ]) tree(g, x, y);
}

function walkways(g: G) {
  // Walls first, floors on top: doorways open wherever a path meets a room.
  for (const id of PLACE_IDS) grow(g, C.ink, ROOMS[id], 10);
  for (const id of PLACE_IDS) grow(g, C.slate, ROOMS[id], 6);
  for (const r of PATHS) grow(g, C.ink, r, 4);
  for (const r of PATHS) box(g, C.path, r.x, r.y, r.w, r.h);
  // Paving stones.
  for (let x = 272; x < 530; x += 28) {
    const y = (x / 28) % 2 < 1 ? 112 : 134;
    box(g, C.gold, x, y, 16, 10);
    box(g, C.wood, x, y + 10, 16, 2);
  }
  for (let y = 172; y < 284; y += 28) {
    const x = (y / 28) % 2 < 1 ? 382 : 402;
    box(g, C.gold, x, y, 16, 10);
    box(g, C.wood, x, y + 10, 16, 2);
  }
}

function floors(g: G) {
  for (const id of PLACE_IDS) {
    const r = ROOMS[id];
    const [base, alt] = FLOORS[id];
    box(g, base, r.x, r.y, r.w, r.h);
    if (id === "classroom") {
      // Planks.
      for (let y = 0; y < r.h; y += 20) {
        box(g, alt, r.x, r.y + y, r.w, 2);
        for (let x = (y / 20) % 2 ? 30 : 70; x < r.w; x += 80) box(g, alt, r.x + x, r.y + y, 2, 20);
      }
    } else if (id === "cafe") {
      for (let y = 0; y < r.h; y += 20) {
        for (let x = (y / 20) % 2 ? 20 : 0; x < r.w; x += 40) {
          box(g, alt, r.x + x, r.y + y, 20, Math.min(20, r.h - y));
        }
      }
    } else {
      for (let y = 8; y < r.h - 6; y += 16) {
        for (let x = (y % 32 === 8 ? 8 : 16); x < r.w - 6; x += 16) box(g, alt, r.x + x, r.y + y, 4, 4);
      }
    }
    // Shade under the back wall.
    box(g, "rgba(26,28,44,0.18)", r.x, r.y, r.w, 6);
  }
  // Doorways and mats.
  box(g, C.path, 260, 102, 10, 56);
  box(g, C.path, 530, 102, 10, 56);
  box(g, C.path, 372, 290, 56, 10);
  block(g, C.red, 244, 112, 12, 36);
  block(g, C.red, 544, 112, 12, 36);
  block(g, C.red, 382, 304, 36, 10);
}

function classroom(g: G) {
  // Blackboard with chalk.
  block(g, C.wood, 92, 44, 120, 34);
  box(g, C.grass, 96, 48, 112, 26);
  label(g, "UNIT 4", 102, 60, C.white, 10);
  box(g, C.white, 102, 66, 70, 2);
  box(g, C.mist, 156, 54, 34, 2);
  box(g, C.white, 190, 74, 8, 3);
  // Bookshelf.
  block(g, C.wood, 46, 50, 28, 50);
  const spines = [C.red, C.sky, C.gold, C.lime, C.plum];
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 5; i++) box(g, spines[(i + row * 2) % 5], 49 + i * 5, 54 + row * 16, 4, 11);
    box(g, C.ink, 46, 66 + row * 16, 28, 2);
  }
  // Teacher's desk with an apple.
  block(g, C.wood, 218, 56, 34, 22);
  box(g, C.gold, 218, 56, 34, 4);
  box(g, C.red, 226, 62, 9, 9);
  box(g, C.leaf, 230, 59, 4, 3);
  // Benches with books.
  for (const x of [50, 100, 184]) {
    for (const y of [158, 192]) {
      block(g, C.wood, x, y, 40, 12);
      box(g, C.gold, x, y, 40, 3);
      box(g, C.white, x + 8, y + 4, 11, 6);
      box(g, C.blue, x + 24, y + 4, 8, 6);
      box(g, C.ink, x + 12, y + 17, 16, 5);
    }
  }
}

function cafe(g: G) {
  // Menu board.
  block(g, C.ink, 670, 44, 62, 24);
  label(g, "CHAI 10", 678, 55, C.gold, 9);
  label(g, "MAGGI 30", 678, 65, C.white, 9);
  // Counter and coffee machine.
  block(g, C.wood, 566, 68, 176, 18);
  box(g, C.gold, 566, 68, 176, 4);
  for (let x = 576; x < 736; x += 22) box(g, C.ink, x, 74, 2, 10);
  block(g, C.red, 578, 46, 30, 22);
  box(g, C.mist, 582, 50, 22, 6);
  box(g, C.ink, 589, 58, 8, 10);
  for (const x of [624, 644]) {
    block(g, C.white, x, 58, 10, 10);
    box(g, C.red, x, 61, 10, 3);
  }
  // Tables with stools.
  for (const [x, y] of [[580, 180], [700, 170], [648, 190]]) {
    block(g, C.plum, x - 14, y + 4, 10, 12);
    block(g, C.plum, x + 36, y + 4, 10, 12);
    block(g, C.orange, x + 2, y, 28, 18);
    box(g, C.gold, x + 2, y, 28, 4);
    box(g, C.white, x + 12, y + 6, 8, 8);
    box(g, C.wood, x + 14, y + 8, 4, 3);
  }
  // Potted plant.
  block(g, C.wood, 736, 112, 16, 14);
  box(g, C.leaf, 732, 96, 24, 16);
  box(g, C.lime, 736, 92, 8, 8);
}

function hostel(g: G) {
  // Rug.
  block(g, C.plum, 354, 358, 92, 56);
  box(g, C.orange, 360, 364, 80, 44);
  box(g, C.plum, 368, 372, 64, 28);
  // Wardrobe and poster.
  block(g, C.wood, 296, 308, 38, 44);
  box(g, C.ink, 314, 308, 2, 44);
  box(g, C.gold, 308, 328, 4, 4);
  box(g, C.gold, 318, 328, 4, 4);
  block(g, C.white, 342, 308, 22, 28);
  box(g, C.sky, 345, 311, 16, 14);
  box(g, C.red, 345, 329, 16, 3);
  // Window.
  block(g, C.sky, 450, 308, 48, 26);
  box(g, C.white, 455, 312, 12, 4);
  box(g, C.ink, 473, 308, 2, 26);
  // Bed with a rumpled blanket.
  block(g, C.wood, 298, 386, 50, 76);
  box(g, C.white, 303, 390, 40, 20);
  box(g, C.blue, 303, 412, 40, 46);
  box(g, C.sky, 303, 412, 40, 6);
  box(g, C.sky, 313, 430, 22, 4);
  // Desk, chair, laptop and lamp.
  block(g, C.wood, 434, 424, 70, 30);
  box(g, C.gold, 434, 424, 70, 4);
  block(g, C.ink, 448, 412, 30, 20);
  box(g, C.sky, 451, 415, 24, 13);
  box(g, C.white, 453, 418, 14, 2);
  box(g, C.white, 453, 422, 18, 2);
  box(g, C.mist, 446, 434, 34, 5);
  block(g, C.gold, 486, 402, 14, 10);
  box(g, C.ink, 492, 414, 3, 14);
  block(g, C.red, 450, 448, 24, 14);
  // Socks and paper balls.
  box(g, C.white, 360, 448, 6, 6);
  box(g, C.white, 374, 456, 5, 5);
  box(g, C.red, 394, 450, 12, 5);
}

function scenery(g: G) {
  outdoors(g);
  walkways(g);
  floors(g);
  classroom(g);
  cafe(g);
  hostel(g);
}

function sky(g: G, minute: number) {
  const evening = Math.min(1, Math.max(0, (minute - 900) / 180)); // 15:00 to 18:00
  const night = Math.min(1, Math.max(0, (minute - 1080) / 150)); // 18:00 to 20:30
  if (evening > 0) box(g, `rgba(239,125,87,${(0.2 * evening * (1 - night * 0.6)).toFixed(3)})`, 0, 0, WIDTH, HEIGHT);
  if (night > 0) box(g, `rgba(34,28,86,${(0.4 * night).toFixed(3)})`, 0, 0, WIDTH, HEIGHT);
  if (night <= 0) return;
  // Lamps come on.
  const glow = `rgba(255,205,117,${(0.22 * night).toFixed(3)})`;
  for (const [x, y] of [[493, 408], [593, 60], [152, 60], [400, 130]]) {
    box(g, glow, x - 24, y - 16, 48, 32);
    box(g, glow, x - 16, y - 24, 32, 48);
    box(g, glow, x - 10, y - 10, 20, 20);
  }
}

// Small things that move.
function ambience(g: G, t: number) {
  for (let i = 0; i < 3; i++) {
    const rise = (t * 0.7 + i / 3) % 1;
    box(g, `rgba(244,244,244,${(0.8 * (1 - rise)).toFixed(2)})`, 590 + Math.sin(rise * 7 + i) * 3, 48 - rise * 18, 4, 4);
  }
  const bob = Math.floor(t * 2) % 2;
  const x = 646 + Math.round(Math.sin(t * 0.4) * 34);
  block(g, C.white, x, 402 + bob, 16, 8);
  block(g, C.white, x + 10, 394 + bob, 8, 8);
  box(g, C.ink, x + 14, 396 + bob, 2, 2);
  box(g, C.orange, x + 18, 398 + bob, 6, 3);
}

const dueAt = (t: Task) => Math.min(t.deadline, DAY_END);
const isSoon = (t: Task, minute: number) => t.status === "open" && dueAt(t) - minute <= SOON;

function roomSigns(g: G, tasks: Task[], minute: number, pulse: number) {
  for (const id of PLACE_IDS) {
    const r = ROOMS[id];
    const w = r.label.length * 8 + 14;
    const x = r.x + Math.round((r.w - w) / 2);
    block(g, C.wall, x, r.y - 20, w, 18);
    label(g, r.label, x + 7, r.y - 6, C.gold, 13);
    if (!tasks.some((t) => t.place === id && isSoon(t, minute))) continue;
    const bx = x + w + 8;
    const lift = pulse > 0.5 ? 2 : 0;
    block(g, pulse > 0.5 ? C.orange : C.red, bx, r.y - 22 - lift, 18, 20);
    box(g, C.white, bx + 7, r.y - 19 - lift, 4, 9);
    box(g, C.white, bx + 7, r.y - 8 - lift, 4, 4);
  }
}

function board(g: G, tasks: Task[], id: PlaceId, minute: number, pulse: number) {
  const { x, y } = BOARDS[id];
  const list = tasksAt(tasks, id).filter((t) => t.status !== "dropped").slice(0, 5);
  const h = 24 + Math.max(1, list.length) * 17;
  const urgent = list.some((t) => isSoon(t, minute));
  for (const px of [x + 24, x + BOARD_W - 32]) block(g, C.wood, px, y + h, 8, 10);
  box(g, urgent ? `rgb(${Math.round(120 + 119 * pulse)},${Math.round(40 + 60 * pulse)},70)` : C.wood, x - 5, y - 5, BOARD_W + 10, h + 10);
  box(g, C.ink, x - 2, y - 2, BOARD_W + 4, h + 4);
  box(g, C.wall, x, y, BOARD_W, 19);
  label(g, `${ROOMS[id].label} DUE`, x + 8, y + 14, C.mist, 11);
  box(g, C.gold, x + BOARD_W - 14, y + 6, 6, 6);
  if (!list.length) label(g, "nothing", x + 8, y + 34, C.slate);
  list.forEach((t, i) => {
    const row = y + 21 + i * 17;
    const soon = isSoon(t, minute);
    if (soon) box(g, `rgba(177,62,83,${(0.35 + 0.65 * pulse).toFixed(2)})`, x + 3, row, BOARD_W - 6, 16);
    const when = t.status === "done" ? "DONE " : t.status === "missed" ? "MISS " : clockText(dueAt(t));
    const color = soon ? C.white : t.status === "done" ? C.lime : t.status === "missed" ? C.orange : C.white;
    const name = t.optional ? `${t.title} (opt)` : t.title;
    const short = name.length > 24 ? `${name.slice(0, 22)}..` : name;
    label(g, `${when} ${short}`, x + 8, row + 12, color);
  });
}

type Act = "stand" | "walk" | "work" | "sleep";

// play.mjs finds the player by the face, eye and hair pixels: keep those colours and offsets.
function player(g: G, p: Pos, act: Act, t: number) {
  const x = Math.round(p.x);
  const step = act === "walk" ? 1 + (Math.floor(t * 8) % 2) : 0;
  const y = Math.round(p.y);
  const tap = Math.floor(t * 9) % 2;
  box(g, "rgba(26,28,44,0.35)", x - 11, y + 11, 22, 5);
  // Legs and shoes.
  box(g, C.ink, x - 7, y + 8, 5, step === 1 ? 3 : 7);
  box(g, C.ink, x + 2, y + 8, 5, step === 2 ? 3 : 7);
  // Backpack, arms, body and head.
  box(g, C.ink, x - 13, y - 2 + (step === 1 ? 2 : 0), 5, 10);
  box(g, C.ink, x + 8, y - 2 + (step === 2 ? 2 : 0), 5, 10);
  box(g, C.gold, x - 12, y + 5 + (step === 1 ? 2 : 0), 3, 3);
  box(g, C.gold, x + 9, y + 5 + (step === 2 ? 2 : 0), 3, 3);
  box(g, C.ink, x - 10, y - 17, 20, 26);
  box(g, C.wood, x - 8, y - 15, 16, 6);
  box(g, C.wood, x - 4, y - 19, 10, 3);
  box(g, C.gold, x - 8, y - 9, 16, 8);
  if (act === "sleep") {
    box(g, C.ink, x - 5, y - 6, 3, 2);
    box(g, C.ink, x + 2, y - 6, 3, 2);
  } else {
    box(g, C.ink, x - 5, y - 7, 3, 3);
    box(g, C.ink, x + 2, y - 7, 3, 3);
  }
  box(g, C.red, x - 8, y - 1, 16, 9);
  box(g, C.orange, x - 2, y - 1, 4, 3);

  if (act === "work") {
    block(g, C.mist, x - 9, y + 2, 18, 8);
    box(g, C.sky, x - 6, y + 4, 12, 4);
    box(g, C.gold, x - 11, y + 7 + tap * 2, 4, 3);
    box(g, C.gold, x + 7, y + 9 - tap * 2, 4, 3);
    for (let i = 0; i < 3; i++) {
      const fly = (t * 1.3 + i / 3) % 1;
      const side = i % 2 ? 1 : -1;
      block(g, i === 1 ? C.lime : C.white, x + side * (16 + fly * 10) - 2, y - 2 - fly * 20, 4, 4);
    }
  }
  if (act === "sleep") {
    for (let i = 0; i < 3; i++) {
      const rise = (t * 0.45 + i / 3) % 1;
      const size = 10 + Math.round(rise * 8);
      const zx = x + 16 + rise * 18;
      const zy = y + 4 - rise * 18;
      label(g, "z", zx + 1, zy + 1, C.ink, size);
      label(g, "z", zx, zy, C.white, size);
    }
  }
}

function bar(g: G, x: number, y: number, w: number, h: number, part: number) {
  box(g, C.ink, x - 2, y - 2, w + 4, h + 4);
  box(g, C.wall, x, y, w, h);
  const fill = Math.round(w * Math.min(1, Math.max(0, part)));
  box(g, C.lime, x, y, fill, h);
  box(g, C.white, x, y, fill, 2);
  for (let i = 1; i < 4; i++) box(g, C.ink, x + (w * i) / 4, y, 2, h);
}

function keycap(g: G, x: number, y: number, pressed: boolean) {
  box(g, C.ink, x - 2, y - 2, 22, 24);
  box(g, C.mist, x, y, 18, 20);
  box(g, C.white, x, y + (pressed ? 3 : 0), 18, 16);
  label(g, "E", x + 5, y + 12 + (pressed ? 3 : 0), C.ink, 13);
}

// The prompt bubble by the player; flips below when there is no room above.
function hint(g: G, p: Pos, pulse: number) {
  const x = Math.round(p.x) - 40;
  const y = Math.round(p.y) + (p.y < 110 ? 22 : -50);
  block(g, C.gold, x, y, 80, 24);
  box(g, C.ink, x + 37, p.y < 110 ? y - 5 : y + 26, 6, 4);
  label(g, "Hold", x + 8, y + 17, C.ink, 14);
  keycap(g, x + 52, y + 2, pulse > 0.5);
}

function footer(g: G, task: Task | null, place: Where, working: boolean, paused: boolean) {
  box(g, C.ink, 0, HEIGHT - 36, WIDTH, 36);
  box(g, C.slate, 0, HEIGHT - 36, WIDTH, 3);
  const y = HEIGHT - 12;
  if (paused) return label(g, "PAUSED", 14, y, C.mist, 14);
  if (place === "outside") return label(g, "WASD or arrows to walk", 14, y, C.mist, 14);
  if (!task) return label(g, "Nothing to work on here", 14, y, C.mist, 14);
  const title = task.title.length > 34 ? `${task.title.slice(0, 32)}..` : task.title;
  if (!working) {
    label(g, "Hold", 14, y, C.gold, 14);
    keycap(g, 54, HEIGHT - 27, false);
    return label(g, `to work on: ${title}`, 82, y, C.gold, 14);
  }
  const part = task.workMinutes > 0 ? task.progress / task.workMinutes : 1;
  label(g, `Working: ${title}`, 14, y, C.white, 14);
  bar(g, 420, HEIGHT - 24, 300, 14, part);
  label(g, `${Math.floor(Math.min(1, part) * 100)}%`, 732, y, C.lime, 14);
}

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

export default function CampusMap({ tasks, paused, onState, minute }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ tasks, paused, onState, minute });
  const held = useRef(new Map<string, Key>()); // by physical key, so W + ArrowUp release cleanly
  const pos = useRef<Pos>(START);
  const sent = useRef("");

  // Reports only when place or working actually changes.
  const report = useRef((place: Where, working: boolean) => {
    const next = `${place}:${working}`;
    if (next === sent.current) return;
    sent.current = next;
    live.current.onState(place, working);
  });

  useEffect(() => {
    live.current = { tasks, paused, onState, minute };
    if (paused) {
      held.current.clear();
      report.current(placeAt(pos.current), false);
    }
  }, [tasks, paused, onState, minute]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const scale = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(WIDTH * scale);
    canvas.height = Math.round(HEIGHT * scale);
    g.imageSmoothingEnabled = false;

    // The still parts are painted once.
    const still = document.createElement("canvas");
    still.width = canvas.width;
    still.height = canvas.height;
    const back = still.getContext("2d");
    if (back) {
      back.setTransform(scale, 0, 0, scale, 0, 0);
      scenery(back);
    }

    const down = (e: KeyboardEvent) => {
      const key = KEYS[e.code];
      if (!key || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      e.preventDefault();
      // Auto-repeat is ignored, so a key held through a pause must be pressed again.
      if (live.current.paused || e.repeat) return;
      held.current.set(e.code, key);
    };
    const up = (e: KeyboardEvent) => {
      held.current.delete(e.code);
    };
    const release = () => {
      held.current.clear();
      report.current(placeAt(pos.current), false);
    };
    const focus = (e: FocusEvent) => {
      if (typing(e.target)) release();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    window.addEventListener("focusin", focus);

    let last = performance.now();
    let idle = 0;
    let clock = DAY_START; // runs at the game's rate and freezes with it
    let frame = 0;
    const loop = (now: number) => {
      const elapsed = Math.max(0, (now - last) / 1000);
      const dt = Math.min(0.1, elapsed);
      last = now;
      const { tasks, paused, minute } = live.current;
      const keys = new Set(paused ? [] : held.current.values());
      const from = pos.current;
      pos.current = move(from, {
        up: keys.has("up"), down: keys.has("down"), left: keys.has("left"), right: keys.has("right"),
      }, dt);
      const moving = pos.current.x !== from.x || pos.current.y !== from.y;

      if (!paused) clock += Math.min(0.25, elapsed) * GAME_MINUTES_PER_SECOND;
      // A missed task proves its deadline has passed.
      for (const t of tasks) if (t.status === "missed") clock = Math.max(clock, dueAt(t));
      clock = Math.min(DAY_END, minute ?? clock);

      const place = placeAt(pos.current);
      const task = workTask(tasks, place);
      const working = keys.has("work") && task !== null;
      report.current(place, working);
      idle = moving || working || paused ? 0 : idle + dt;

      const t = now / 1000;
      const pulse = (Math.sin(t * 7) + 1) / 2;
      const act: Act = working ? "work" : moving ? "walk" : idle > SLEEP_AFTER ? "sleep" : "stand";

      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.drawImage(still, 0, 0, WIDTH, HEIGHT);
      ambience(g, t);
      sky(g, clock); // tints scenery only; signs and the player stay bright
      roomSigns(g, tasks, clock, pulse);
      for (const id of PLACE_IDS) board(g, tasks, id, clock, pulse);
      player(g, pos.current, act, t);
      if (working && task) {
        const part = task.workMinutes > 0 ? task.progress / task.workMinutes : 1;
        bar(g, pos.current.x - 24, pos.current.y - 32, 48, 7, part);
      } else if (task && !paused) {
        hint(g, pos.current, pulse);
      }
      footer(g, task, place, working, paused);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
      window.removeEventListener("focusin", focus);
      held.current.clear();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={styles.map}
      width={WIDTH}
      height={HEIGHT}
      aria-label="Campus map. Move with WASD or arrow keys, press SPACE to work."
    />
  );
}

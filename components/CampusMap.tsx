"use client";

import { useEffect, useRef } from "react";
import type { Task, Where } from "../lib/types.ts";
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

const FLOORS = { classroom: "#d8c9a3", hostel: "#b9a5c9", cafe: "#e3b98f" };

// Where each room's due list is pinned.
const BOARDS = { classroom: { x: 40, y: 234 }, cafe: { x: 540, y: 234 }, hostel: { x: 40, y: 362 } };
const BOARD_W = 220;

function box(g: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number) {
  g.fillStyle = color;
  g.fillRect(Math.round(x), Math.round(y), w, h);
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size = 12) {
  g.font = `bold ${size}px ui-monospace, Consolas, monospace`;
  g.fillStyle = color;
  g.fillText(text, x, y);
}

function grow(g: CanvasRenderingContext2D, color: string, r: Rect, by: number) {
  box(g, color, r.x - by, r.y - by, r.w + by * 2, r.h + by * 2);
}

function scenery(g: CanvasRenderingContext2D) {
  box(g, C.grass, 0, 0, WIDTH, HEIGHT);
  for (let i = 0; i < 90; i++) {
    box(g, C.leaf, (i * 137) % (WIDTH - 8), (i * 89) % (HEIGHT - 8), 4, 4);
  }
  for (const [x, y] of [[300, 40], [470, 50], [560, 440], [700, 410], [20, 480], [770, 250]]) {
    box(g, C.wood, x + 8, y + 18, 6, 10);
    box(g, C.ink, x - 2, y - 2, 26, 22);
    box(g, C.leaf, x, y, 22, 18);
    box(g, C.lime, x + 4, y + 3, 6, 5);
  }

  // Walls first, floors on top: doorways open wherever a path meets a room.
  for (const id of PLACE_IDS) grow(g, C.ink, ROOMS[id], 8);
  for (const r of PATHS) grow(g, C.wall, r, 4);
  for (const r of PATHS) box(g, C.path, r.x, r.y, r.w, r.h);
  for (const id of PLACE_IDS) {
    const r = ROOMS[id];
    box(g, FLOORS[id], r.x, r.y, r.w, r.h);
  }
  // Doorways.
  box(g, C.path, 260, 102, 8, 56);
  box(g, C.path, 532, 102, 8, 56);
  box(g, C.path, 372, 292, 56, 8);

  // Classroom: blackboard and benches.
  box(g, C.wood, 76, 46, 148, 34);
  box(g, C.grass, 80, 50, 140, 26);
  box(g, C.white, 90, 58, 50, 3);
  box(g, C.white, 90, 66, 80, 3);
  for (const x of [58, 180]) {
    for (const y of [162, 192]) {
      box(g, C.wood, x, y, 50, 14);
      box(g, C.ink, x, y + 14, 50, 3);
    }
  }

  // Cafe: counter, cups, round tables.
  box(g, C.wood, 566, 48, 168, 24);
  box(g, C.ink, 566, 72, 168, 4);
  for (const x of [582, 606, 700]) {
    box(g, C.white, x, 52, 10, 10);
    box(g, C.red, x + 2, 54, 6, 3);
  }
  for (const x of [566, 704]) {
    box(g, C.plum, x + 6, 168, 18, 40);
    box(g, C.orange, x - 4, 176, 38, 22);
    box(g, C.white, x + 10, 182, 8, 8);
  }

  // Hostel: bed, desk, laptop, lamp.
  box(g, C.ink, 300, 390, 46, 72);
  box(g, C.blue, 303, 393, 40, 66);
  box(g, C.white, 308, 397, 30, 14);
  box(g, C.wood, 434, 422, 66, 30);
  box(g, C.ink, 450, 414, 26, 18);
  box(g, C.sky, 453, 417, 20, 12);
  box(g, C.gold, 486, 410, 10, 8);
  box(g, C.ink, 490, 418, 2, 10);

  for (const id of PLACE_IDS) {
    const r = ROOMS[id];
    const w = ROOMS[id].label.length * 8 + 12;
    box(g, C.ink, r.x + (r.w - w) / 2, r.y - 16, w, 18);
    label(g, r.label, r.x + (r.w - w) / 2 + 6, r.y - 3, C.gold, 13);
  }
}

function board(g: CanvasRenderingContext2D, tasks: Task[], id: (typeof PLACE_IDS)[number]) {
  const { x, y } = BOARDS[id];
  const list = tasksAt(tasks, id).filter((t) => t.status !== "dropped").slice(0, 5);
  const h = 24 + Math.max(1, list.length) * 16;
  box(g, C.ink, x, y, BOARD_W, h);
  box(g, C.slate, x, y, BOARD_W, 2);
  label(g, `${ROOMS[id].label} DUE`, x + 8, y + 15, C.mist, 11);
  if (!list.length) label(g, "nothing", x + 8, y + 31, C.slate);
  list.forEach((t, i) => {
    const when = t.status === "done" ? "DONE " : t.status === "missed" ? "MISS " : clockText(t.deadline);
    const color = t.status === "done" ? C.lime : t.status === "missed" ? C.red : C.white;
    const name = t.optional ? `${t.title} (opt)` : t.title;
    const short = name.length > 24 ? `${name.slice(0, 22)}..` : name;
    label(g, `${when} ${short}`, x + 8, y + 31 + i * 16, color);
  });
}

function player(g: CanvasRenderingContext2D, p: Pos, step: number, working: boolean) {
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  box(g, "rgba(26,28,44,0.35)", x - 10, y + 7, 20, 5);
  box(g, C.ink, x - 10, y - 17, 20, 26);
  box(g, C.wood, x - 8, y - 15, 16, 6);
  box(g, C.gold, x - 8, y - 9, 16, 8);
  box(g, C.ink, x - 5, y - 7, 3, 3);
  box(g, C.ink, x + 2, y - 7, 3, 3);
  box(g, C.red, x - 8, y - 1, 16, 8);
  box(g, C.ink, x - 7, y + 9, 5, step === 1 ? 2 : 5);
  box(g, C.ink, x + 2, y + 9, 5, step === 2 ? 2 : 5);
  if (working) box(g, C.white, x - 5, y + 1, 10, 5);
}

function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, part: number) {
  box(g, C.ink, x - 2, y - 2, w + 4, h + 4);
  box(g, C.wall, x, y, w, h);
  box(g, C.lime, x, y, Math.round(w * Math.min(1, Math.max(0, part))), h);
}

function footer(g: CanvasRenderingContext2D, task: Task | null, place: Where, working: boolean, paused: boolean) {
  box(g, C.ink, 0, HEIGHT - 36, WIDTH, 36);
  const y = HEIGHT - 13;
  if (paused) return label(g, "PAUSED", 14, y, C.mist, 14);
  if (place === "outside") return label(g, "WASD or arrows to walk", 14, y, C.mist, 14);
  if (!task) return label(g, "Nothing to work on here", 14, y, C.mist, 14);
  const title = task.title.length > 34 ? `${task.title.slice(0, 32)}..` : task.title;
  if (!working) return label(g, `Hold E to work on: ${title}`, 14, y, C.gold, 14);
  const part = task.workMinutes > 0 ? task.progress / task.workMinutes : 1;
  label(g, `Working: ${title}`, 14, y, C.white, 14);
  bar(g, 420, HEIGHT - 25, 300, 14, part);
  label(g, `${Math.floor(Math.min(1, part) * 100)}%`, 732, y, C.lime, 14);
}

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

export default function CampusMap({ tasks, paused, onState }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ tasks, paused, onState });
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
    live.current = { tasks, paused, onState };
    if (paused) {
      held.current.clear();
      report.current(placeAt(pos.current), false);
    }
  }, [tasks, paused, onState]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const scale = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(WIDTH * scale);
    canvas.height = Math.round(HEIGHT * scale);
    g.imageSmoothingEnabled = false;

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
    let walked = 0;
    let frame = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const { tasks, paused } = live.current;
      const keys = new Set(paused ? [] : held.current.values());
      const from = pos.current;
      pos.current = move(from, {
        up: keys.has("up"), down: keys.has("down"), left: keys.has("left"), right: keys.has("right"),
      }, dt);
      const moving = pos.current.x !== from.x || pos.current.y !== from.y;
      walked = moving ? walked + dt : 0;

      const place = placeAt(pos.current);
      const task = workTask(tasks, place);
      const working = keys.has("work") && task !== null;
      report.current(place, working);

      g.setTransform(scale, 0, 0, scale, 0, 0);
      scenery(g);
      for (const id of PLACE_IDS) board(g, tasks, id);
      player(g, pos.current, moving ? 1 + (Math.floor(walked * 8) % 2) : 0, working);
      if (working && task) {
        const part = task.workMinutes > 0 ? task.progress / task.workMinutes : 1;
        bar(g, pos.current.x - 24, pos.current.y - 30, 48, 7, part);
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
      aria-label="Campus map. Move with WASD or arrow keys, hold E to work."
    />
  );
}

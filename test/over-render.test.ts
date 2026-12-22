import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NPC_NAMES,
  TILE_SIZE,
  VIEW_H,
  VIEW_W,
  computeCamera,
  drawCampusArrow,
  drawFastBadge,
  drawInteractPrompt,
  drawNpc,
  drawPlayer,
  drawProgressBar,
  drawSpeechLabel,
  drawStatIcon,
  drawStation,
  drawTile,
  facingTile,
  interpMoverTile,
  isNearTile,
  nearestOpenDeadlineDoor,
  taskProgressPct,
} from "../components/over/sprites.ts";
import type { Canvas2D } from "../components/over/sprites.ts";
import { STEP_MS } from "../lib/over/types.ts";
import type { Mover, TileMap } from "../lib/over/types.ts";
import type { Task } from "../lib/types.ts";

function makeMockCtx(): { ctx: Canvas2D; rects: number; texts: string[] } {
  const texts: string[] = [];
  let rects = 0;
  const ctx: Canvas2D = {
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    font: "10px monospace",
    textAlign: "center",
    textBaseline: "middle",
    fillRect: () => {
      rects++;
    },
    strokeRect: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    closePath: () => {},
    fill: () => {},
    stroke: () => {},
    fillText: (text: string) => {
      texts.push(text);
    },
    measureText: (text: string) => ({ width: text.length * 7 }),
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
  };
  return {
    ctx,
    get rects() {
      return rects;
    },
    texts,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "report",
    title: "Project report",
    owner: "iyer",
    place: "hostel",
    deadline: 720,
    workMinutes: 100,
    progress: 40,
    optional: false,
    status: "open",
    ...overrides,
  };
}

const baseMover: Mover = {
  map: "campus",
  tile: { x: 5, y: 5 },
  from: { x: 4, y: 5 },
  t: 60,
  stepping: false,
  facing: "right",
  holdMs: 0,
};

test("constants and NPC names match contract", () => {
  assert.equal(TILE_SIZE, 16);
  assert.equal(VIEW_W, 800);
  assert.equal(VIEW_H, 520);
  assert.equal(NPC_NAMES.rohan, "Rohan");
  assert.equal(NPC_NAMES.meera, "Meera");
  assert.equal(NPC_NAMES.chotu, "Chotu");
});

test("interpMoverTile handles standing, mid-step, and clamped t", () => {
  assert.deepEqual(interpMoverTile(baseMover), { x: 5, y: 5 });

  const mid = interpMoverTile({ ...baseMover, stepping: true, t: STEP_MS / 2 });
  assert.deepEqual(mid, { x: 4.5, y: 5 });

  const under = interpMoverTile({ ...baseMover, stepping: true, t: -50 });
  assert.deepEqual(under, { x: 4, y: 5 });

  const over = interpMoverTile({ ...baseMover, stepping: true, t: STEP_MS + 100 });
  assert.deepEqual(over, { x: 5, y: 5 });
});

test("computeCamera uses integer scaling and centers or clamps cleanly", () => {
  const small = computeCamera(12, 10, 6, 5, 800, 520);
  assert.equal(small.scale, 3);
  assert.equal(Number.isInteger(small.scale), true);
  assert.equal(small.offsetX, Math.floor((800 - 12 * 16 * 3) / 2));
  assert.equal(small.offsetY, Math.floor((520 - 10 * 16 * 3) / 2));

  const largeTopLeft = computeCamera(60, 40, 0, 0, 800, 520);
  assert.equal(largeTopLeft.scale, 2);
  assert.equal(largeTopLeft.offsetX, 0);
  assert.equal(largeTopLeft.offsetY, 0);

  const largeBotRight = computeCamera(60, 40, 59, 39, 800, 520);
  assert.equal(largeBotRight.scale, 2);
  assert.equal(largeBotRight.offsetX, -(60 * 16 - 400) * 2);
  assert.equal(largeBotRight.offsetY, -(40 * 16 - 260) * 2);

  const zero = computeCamera(0, 0, 0, 0, 800, 520);
  assert.equal(zero.scale, 1);
});

test("facingTile and isNearTile work for all directions and distances", () => {
  assert.deepEqual(facingTile({ x: 3, y: 3 }, "up"), { x: 3, y: 2 });
  assert.deepEqual(facingTile({ x: 3, y: 3 }, "down"), { x: 3, y: 4 });
  assert.deepEqual(facingTile({ x: 3, y: 3 }, "left"), { x: 2, y: 3 });
  assert.deepEqual(facingTile({ x: 3, y: 3 }, "right"), { x: 4, y: 3 });

  assert.equal(isNearTile({ x: 5, y: 5 }, { x: 7, y: 7 }), true);
  assert.equal(isNearTile({ x: 5, y: 5 }, { x: 8, y: 5 }), false);
});

test("nearestOpenDeadlineDoor picks earliest open deadline and ignores closed tasks", () => {
  const campus: TileMap = {
    id: "campus",
    w: 20,
    h: 20,
    solid: [],
    doors: [
      { at: { x: 2, y: 2 }, to: "hostel", spawn: { x: 1, y: 1 }, facing: "up" },
      { at: { x: 10, y: 5 }, to: "cafe", spawn: { x: 1, y: 1 }, facing: "up" },
      { at: { x: 15, y: 15 }, to: "classroom", spawn: { x: 1, y: 1 }, facing: "up" },
    ],
    stations: [],
    npcs: [],
  };

  const tasks: Task[] = [
    makeTask({ id: "done1", place: "hostel", deadline: 600, status: "done" }),
    makeTask({ id: "later", place: "classroom", deadline: 900, status: "open" }),
    makeTask({ id: "soon", place: "cafe", deadline: 750, status: "open" }),
  ];

  const picked = nearestOpenDeadlineDoor(campus, tasks, { x: 0, y: 5 });
  assert.ok(picked !== null);
  assert.equal(picked.door.to, "cafe");
  assert.equal(picked.task.id, "soon");
  assert.equal(picked.angle, 0);

  const none = nearestOpenDeadlineDoor(
    campus,
    [makeTask({ status: "missed" }), makeTask({ status: "dropped" })],
    { x: 0, y: 0 },
  );
  assert.equal(none, null);
});

test("taskProgressPct computes and clamps 0..100", () => {
  assert.equal(taskProgressPct(makeTask({ progress: 40, workMinutes: 100 })), 40);
  assert.equal(taskProgressPct(makeTask({ progress: 200, workMinutes: 100 })), 100);
  assert.equal(taskProgressPct(makeTask({ progress: 0, workMinutes: 0 })), 0);
  assert.equal(taskProgressPct(makeTask({ progress: 10, workMinutes: 0 })), 100);
});

test("drawing functions render without error on a mock Canvas2D", () => {
  const mock = makeMockCtx();
  drawTile(mock.ctx, "campus", 0, 0, false, false, 600);
  drawTile(mock.ctx, "hostel", 1, 1, true, false, 1100);
  drawTile(mock.ctx, "cafe", 2, 2, false, true, 700);
  drawStation(
    mock.ctx,
    { taskId: "report", at: { x: 3, y: 3 }, label: "Hostel desk" },
    makeTask(),
    48,
    48,
    1.2,
  );
  drawNpc(mock.ctx, { id: "rohan", at: { x: 4, y: 4 }, facing: "down" }, 64, 64);
  drawPlayer(mock.ctx, 80, 80, "right", 1);
  drawSpeechLabel(mock.ctx, 100, 100, "Rohan");
  drawInteractPrompt(mock.ctx, 120, 120, "E: Hostel desk 40%");
  drawProgressBar(mock.ctx, 140, 140, 40);
  drawFastBadge(mock.ctx, VIEW_W);
  drawCampusArrow(mock.ctx, 200, 200, 0.5, "cafe");

  assert.ok(mock.rects > 10);
  assert.ok(mock.texts.includes("Rohan"));
  assert.ok(mock.texts.includes("E: Hostel desk 40%"));
  assert.ok(mock.texts.includes(">>"));
  assert.ok(mock.texts.includes("cafe"));
});

test("drawStation draws stat:strength bench+barbell and stat:food chai counter", () => {
  const gym = makeMockCtx();
  drawStation(gym.ctx, { taskId: "stat:strength", at: { x: 2, y: 6 }, label: "Bench" }, undefined, 32, 96, 0);
  assert.ok(gym.rects > 3, "bench + barbell should draw multiple rects");

  const cafe = makeMockCtx();
  drawStation(cafe.ctx, { taskId: "stat:food", at: { x: 5, y: 5 }, label: "Chai" }, undefined, 80, 80, 1.0);
  assert.ok(cafe.rects > 3, "chai counter should draw multiple rects");
});

test("drawPlayer draws lift and eat activities across anim times", () => {
  for (const activity of ["lift", "eat"] as const) {
    for (const animTimeMs of [0, 250, 600, 1500]) {
      const mock = makeMockCtx();
      assert.doesNotThrow(() => drawPlayer(mock.ctx, 64, 64, "down", 0, false, activity, animTimeMs));
      assert.ok(mock.rects > 5);
    }
  }
});

test("drawStatIcon renders food/strength/focus across alpha values", () => {
  for (const kind of ["food", "strength", "focus"] as const) {
    for (const alpha of [0, 0.5, 1]) {
      const mock = makeMockCtx();
      assert.doesNotThrow(() => drawStatIcon(mock.ctx, kind, 24, 24, alpha));
      if (alpha === 1) assert.ok(mock.rects > 0, `${kind} icon should draw rects`);
    }
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";

import { createMover, interpolated, step } from "../lib/over/move.ts";
import { MAPS } from "../lib/over/maps.ts";
import { createSession, frame } from "../lib/over/session.ts";
import { STEP_MS, TAP_MS } from "../lib/over/types.ts";
import {
  BORN_QUOTE_MS,
  NPC_READ_QUOTE_MS,
  checkNpcReadLie,
  createTrainState,
  formatLieQuote,
  shouldShowFollowerQuote,
  trainStepMs,
  updateTrainState,
  visibleFollowers,
} from "../lib/over/train.ts";
import { drawFollower, drawFollowerLabel, placeFollowerBubble } from "../components/over/train.ts";
import type { Canvas2D } from "../components/over/sprites.ts";
import { newGame } from "../lib/rules.ts";
import type { Lie, Receipt } from "../lib/types.ts";

function makeLie(id: string, text: string): Lie {
  return {
    id,
    at: 600,
    personId: "kavya",
    taskId: "poster",
    text,
    excuseType: "wifi",
    claims: [],
    actualPlace: "hostel",
    doneTaskIds: [],
    punished: false,
  };
}

function mockCanvas(): { ctx: Canvas2D; texts: string[]; strokes: string[]; fills: string[] } {
  const texts: string[] = [];
  const strokes: string[] = [];
  const fills: string[] = [];
  const ctx: Canvas2D = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    fillRect() {
      fills.push(String(this.fillStyle));
    },
    strokeRect() {
      strokes.push(String(this.strokeStyle));
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {
      fills.push(String(this.fillStyle));
    },
    stroke() {
      strokes.push(String(this.strokeStyle));
    },
    fillText(text: string) {
      texts.push(text);
    },
    measureText(text: string) {
      return { width: text.length * 6 };
    },
    save() {},
    restore() {},
    translate() {},
    rotate() {},
  };
  return { ctx, texts, strokes, fills };
}

test("train: formatLieQuote keeps <=24 chars and cuts >24 chars with ... (total 24)", () => {
  const exact24 = "123456789012345678901234";
  assert.equal(exact24.length, 24);
  assert.equal(formatLieQuote(exact24), exact24);

  const long = "I am definitely in the classroom right now";
  const out = formatLieQuote(long);
  assert.equal(out.length, 24);
  assert.equal(out, `${long.slice(0, 21)}...`);
});

test("train: trainStepMs has no walking slowdown regardless of lieCount", () => {
  assert.equal(trainStepMs(0), STEP_MS);
  assert.equal(trainStepMs(1), STEP_MS);
  assert.equal(trainStepMs(3), STEP_MS);
  assert.equal(trainStepMs(10), STEP_MS);
});

test("session: walking speed is NOT slowed down when lies exist", () => {
  const baseGame = newGame("normal", 1);
  const gameWithLies = {
    ...baseGame,
    lies: [makeLie("l1", "on it"), makeLie("l2", "wifi down"), makeLie("l3", "bus late")],
  };
  const s = createSession(MAPS, { map: "hostel", tile: { x: 4, y: 4 }, facing: "down" });
  const r1 = frame(s, MAPS, gameWithLies, TAP_MS, {
    held: ["down"],
    ePressed: false,
    space: false,
    frozen: false,
  });
  const r2 = frame(r1.session, MAPS, gameWithLies, STEP_MS, {
    held: [],
    ePressed: false,
    space: false,
    frozen: false,
  });
  assert.equal(r2.session.mover.stepping, false);
  assert.equal(r2.session.mover.tile.y, 5);
});

test("train: trail records previous tiles, resets on door, caps at 3 visible + N, marks busted", () => {
  let state = createTrainState("hostel", { x: 4, y: 4 });
  const lies = [
    makeLie("l1", "first lie"),
    makeLie("l2", "second lie"),
    makeLie("l3", "third lie"),
    makeLie("l4", "fourth lie that is definitely longer than 28 chars"),
  ];

  // Move 3 tiles in hostel
  let mover = createMover("hostel", { x: 4, y: 4 }, "down");
  let res = updateTrainState(state, mover, lies, 1000);
  state = res.state;
  assert.equal(res.spawned, 4);

  mover = { ...mover, tile: { x: 4, y: 5 } };
  state = updateTrainState(state, mover, lies, 1100).state;
  mover = { ...mover, tile: { x: 4, y: 6 } };
  state = updateTrainState(state, mover, lies, 1200).state;
  mover = { ...mover, tile: { x: 4, y: 7 } };
  state = updateTrainState(state, mover, lies, 1300).state;

  const receipts: Receipt[] = [
    {
      lieId: "l4",
      personId: "kavya",
      quote: "fourth lie",
      claim: "Said in class",
      fact: "Was at hostel",
      verdict: "BUSTED",
      trustChange: -30,
    },
  ];
  const vis = visibleFollowers(state, lies, receipts);
  assert.equal(vis.followers.length, 3);
  assert.equal(vis.extra, 1);
  assert.equal(vis.followers[0].id, "l4");
  assert.equal(vis.followers[0].busted, true);
  assert.equal(vis.followers[0].quote, `${lies[3].text.slice(0, 21)}...`);
  assert.deepEqual(vis.followers[0].tile, { x: 4, y: 6 });

  // Enter a door -> trail clears so followers trail in again
  mover = createMover("campus", { x: 10, y: 10 }, "down");
  state = updateTrainState(state, mover, lies, 1400).state;
  assert.equal(state.trail.length, 0);
  assert.equal(visibleFollowers(state, lies, receipts).followers.length, 0);
});

test("train: checkNpcReadLie fires once per NPC within 2 tiles and records readAtMs", () => {
  const hostelNpc = MAPS.hostel.npcs[0];
  let state = createTrainState("hostel", { x: hostelNpc.at.x + 2, y: hostelNpc.at.y });
  const lies = [makeLie("l1", "I am in class")];

  const near = createMover("hostel", { x: hostelNpc.at.x + 2, y: hostelNpc.at.y }, "left");
  const first = checkNpcReadLie(state, near, MAPS, lies, 5000);
  assert.ok(first.shout !== null);
  assert.equal(first.shout.npcId, hostelNpc.id);
  assert.ok(first.shout.line.includes("It says 'I am in class'."));
  assert.ok(first.shout.line.includes("hostel"));
  assert.equal(first.state.readAt["l1"], 5000);

  const second = checkNpcReadLie(first.state, near, MAPS, lies, 5500);
  assert.equal(second.shout, null);

  // Far away NPC on classroom map (> 2 tiles) does not trigger
  const classNpc = MAPS.classroom.npcs[0];
  const far = createMover("classroom", { x: classNpc.at.x + 5, y: classNpc.at.y }, "left");
  const farCheck = checkNpcReadLie(second.state, far, MAPS, lies, 6000);
  assert.equal(farCheck.shout, null);
});

test("train: shouldShowFollowerQuote shows only on born (1.5s) and NPC read (2s)", () => {
  const f = { bornAtMs: 1000, readAtMs: 5000 };
  assert.equal(shouldShowFollowerQuote(f, 1000), true);
  assert.equal(shouldShowFollowerQuote(f, 1000 + BORN_QUOTE_MS - 1), true);
  assert.equal(shouldShowFollowerQuote(f, 1000 + BORN_QUOTE_MS), false);
  assert.equal(shouldShowFollowerQuote(f, 5000), true);
  assert.equal(shouldShowFollowerQuote(f, 5000 + NPC_READ_QUOTE_MS - 1), true);
  assert.equal(shouldShowFollowerQuote(f, 5000 + NPC_READ_QUOTE_MS), false);
});

test("train renderer: draws small normal & busted followers, small 24-char label, and avoids forbidden rects", () => {
  const { ctx, texts, fills } = mockCanvas();
  drawFollower(
    ctx,
    { id: "l1", quote: "on it", busted: false, tile: { x: 1, y: 1 }, bornAtMs: 0, readAtMs: null },
    16,
    16,
    500,
  );
  drawFollower(
    ctx,
    { id: "l2", quote: "busted", busted: true, tile: { x: 2, y: 1 }, bornAtMs: 450, readAtMs: null },
    32,
    16,
    500,
  );
  assert.ok(fills.includes("#ef4444"), "busted follower should render red");

  drawFollowerLabel(ctx, 100, 100, "123456789012345678901234567890", true);
  assert.equal(texts[0].length, 24);
  assert.equal(texts[0], "123456789012345678901...");

  const playerRect = { x: 180, y: 140, w: 32, h: 32 };
  const stationRect = { x: 170, y: 200, w: 64, h: 48 };
  const bounds = { x: 8, y: 36, w: 784, h: 456 };
  const spot = placeFollowerBubble(196, 180, 32, 80, 13, [playerRect, stationRect], bounds);
  assert.ok(spot !== null);
  const bubble = { x: spot.x - 40, y: spot.y - 6.5, w: 80, h: 13 };
  const overlaps = (r: { x: number; y: number; w: number; h: number }) =>
    bubble.x < r.x + r.w && r.x < bubble.x + bubble.w && bubble.y < r.y + r.h && r.y < bubble.y + bubble.h;
  assert.equal(overlaps(playerRect), false);
  assert.equal(overlaps(stationRect), false);
});

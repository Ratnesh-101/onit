import { test } from "node:test";
import assert from "node:assert/strict";

import { createMover, interpolated, step } from "../lib/over/move.ts";
import { MAPS } from "../lib/over/maps.ts";
import { createSession, frame } from "../lib/over/session.ts";
import { STEP_MS, TAP_MS } from "../lib/over/types.ts";
import {
  checkNpcReadLie,
  createTrainState,
  formatLieQuote,
  trainStepMs,
  updateTrainState,
  visibleFollowers,
} from "../lib/over/train.ts";
import { drawFollower, drawFollowerLabel } from "../components/over/train.ts";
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

test("train: formatLieQuote keeps <=28 chars and cuts >28 chars with ...", () => {
  const exact28 = "1234567890123456789012345678";
  assert.equal(exact28.length, 28);
  assert.equal(formatLieQuote(exact28), exact28);

  const long = "I am definitely in the classroom right now";
  assert.equal(formatLieQuote(long), `${long.slice(0, 28)}...`);
});

test("train: trainStepMs adds 12ms per lie capped at +36ms", () => {
  assert.equal(trainStepMs(0), STEP_MS);
  assert.equal(trainStepMs(1), STEP_MS + 12);
  assert.equal(trainStepMs(2), STEP_MS + 24);
  assert.equal(trainStepMs(3), STEP_MS + 36);
  assert.equal(trainStepMs(5), STEP_MS + 36);
});

test("move & session: custom stepMs slows walking with lies", () => {
  const m0 = createMover("hostel", { x: 4, y: 4 }, "down");
  const customStepMs = STEP_MS + 36;
  const r1 = step(m0, MAPS, TAP_MS + STEP_MS, ["down"], customStepMs);
  // Not finished yet because stepMs is 156ms instead of 120ms.
  assert.equal(r1.mover.stepping, true);
  assert.ok(interpolated(r1.mover, customStepMs).y < 5);

  const r2 = step(r1.mover, MAPS, 36, [], customStepMs);
  assert.equal(r2.mover.tile.y, 5);
  assert.equal(r2.mover.stepping, false);

  const baseGame = newGame("normal", 1);
  const gameWithLies = {
    ...baseGame,
    lies: [makeLie("l1", "on it"), makeLie("l2", "wifi down"), makeLie("l3", "bus late")],
  };
  const s = createSession(MAPS, { map: "hostel", tile: { x: 4, y: 4 }, facing: "down" });
  const fr = frame(s, MAPS, gameWithLies, TAP_MS + STEP_MS, {
    held: ["down"],
    ePressed: false,
    space: false,
    frozen: false,
  });
  assert.equal(fr.session.mover.stepping, true);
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
  assert.equal(vis.followers[0].quote, `${lies[3].text.slice(0, 28)}...`);
  assert.deepEqual(vis.followers[0].tile, { x: 4, y: 6 });

  // Enter a door -> trail clears so followers trail in again
  mover = createMover("campus", { x: 10, y: 10 }, "down");
  state = updateTrainState(state, mover, lies, 1400).state;
  assert.equal(state.trail.length, 0);
  assert.equal(visibleFollowers(state, lies, receipts).followers.length, 0);
});

test("train: checkNpcReadLie fires once per NPC within 2 tiles", () => {
  const hostelNpc = MAPS.hostel.npcs[0];
  let state = createTrainState("hostel", { x: hostelNpc.at.x + 2, y: hostelNpc.at.y });
  const lies = [makeLie("l1", "I am in class")];

  const near = createMover("hostel", { x: hostelNpc.at.x + 2, y: hostelNpc.at.y }, "left");
  const first = checkNpcReadLie(state, near, MAPS, lies);
  assert.ok(first.shout !== null);
  assert.equal(first.shout.npcId, hostelNpc.id);
  assert.ok(first.shout.line.includes("It says 'I am in class'."));
  assert.ok(first.shout.line.includes("hostel"));

  const second = checkNpcReadLie(first.state, near, MAPS, lies);
  assert.equal(second.shout, null);

  // Far away NPC on classroom map (> 2 tiles) does not trigger
  const classNpc = MAPS.classroom.npcs[0];
  const far = createMover("classroom", { x: classNpc.at.x + 5, y: classNpc.at.y }, "left");
  const farCheck = checkNpcReadLie(second.state, far, MAPS, lies);
  assert.equal(farCheck.shout, null);
});

test("train renderer: draws normal and busted followers and +N label", () => {
  const { ctx, texts, fills } = mockCanvas();
  drawFollower(
    ctx,
    { id: "l1", quote: "on it", busted: false, tile: { x: 1, y: 1 }, bornAtMs: 0 },
    16,
    16,
    500,
  );
  drawFollower(
    ctx,
    { id: "l2", quote: "busted", busted: true, tile: { x: 2, y: 1 }, bornAtMs: 450 },
    32,
    16,
    500,
  );
  assert.ok(fills.includes("#ef4444"), "busted follower should render red");

  drawFollowerLabel(ctx, 100, 100, "busted", true, 2);
  assert.ok(texts.includes("busted +2"));
});

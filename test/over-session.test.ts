import { test } from "node:test";
import assert from "node:assert/strict";
import { MAPS, START } from "../lib/over/maps.ts";
import { createSession, facedNpc, facedStation, frame } from "../lib/over/session.ts";
import { STEP_MS, TAP_MS } from "../lib/over/types.ts";
import type { Dir } from "../lib/over/types.ts";
import { newGame } from "../lib/rules.ts";
import type { GameState } from "../lib/types.ts";

const idle = (over: Partial<{ held: Dir[]; ePressed: boolean; space: boolean; frozen: boolean }> = {}) => ({
  held: [] as Dir[],
  ePressed: false,
  space: false,
  frozen: false,
  ...over,
});

function withGame(over: Partial<GameState> = {}): GameState {
  return { ...newGame("normal", 1), ...over };
}

test("createSession starts at START in hostel and facedStation/facedNpc detect targets", () => {
  const s = createSession(MAPS, START);
  assert.equal(s.work, null);
  assert.equal(s.fade, 0);
  assert.equal(facedStation(s, MAPS), null);
  assert.equal(facedNpc(s, MAPS), null);

  // Facing report station at (6,6) from (6,7) up
  const atDesk = createSession(MAPS, { map: "hostel", tile: { x: 6, y: 7 }, facing: "up" });
  assert.equal(facedStation(atDesk, MAPS)?.taskId, "report");

  // Facing Rohan at (8,6) from (7,6) right
  const atRohan = createSession(MAPS, { map: "hostel", tile: { x: 7, y: 6 }, facing: "right" });
  assert.equal(facedNpc(atRohan, MAPS)?.id, "rohan");
});

test("tap E once starts work without holding, and only a NEW movement key press stops work", () => {
  const game = withGame();
  let s = createSession(MAPS, { map: "hostel", tile: { x: 6, y: 7 }, facing: "up" });

  // Tap E while holding "up" (already held before? No, let's hold "up" first, then tap E)
  let res = frame(s, MAPS, game, 16, idle({ held: ["up"], ePressed: true }));
  s = res.session;
  assert.equal(res.working, true);
  assert.equal(res.taskId, "report");
  assert.equal(res.place, "hostel");

  // Holding the same key or releasing keys does NOT stop work
  res = frame(s, MAPS, game, 16, idle({ held: ["up"] }));
  s = res.session;
  assert.equal(res.working, true);

  res = frame(s, MAPS, game, 16, idle());
  s = res.session;
  assert.equal(res.working, true);

  // Pressing a NEW movement key stops work
  res = frame(s, MAPS, game, 16, idle({ held: ["down"] }));
  assert.equal(res.working, false);
  assert.equal(res.taskId, null);
  assert.equal(res.session.work, null);
});

test("E pressed mid-step is remembered for 250ms and fires on arrival", () => {
  const game = withGame();
  // Start at (6,8) facing up, step to (6,7), which faces the report desk at (6,6).
  // The step is what the test checks, so the start is one tile below the stand spot.
  let s = createSession(MAPS, { map: "hostel", tile: { x: 6, y: 8 }, facing: "up" });
  // Hold up past TAP_MS to start stepping toward (6,4)
  let res = frame(s, MAPS, game, TAP_MS + 10, idle({ held: ["up"] }));
  s = res.session;
  assert.equal(s.mover.stepping, true);

  // Tap E mid-step
  res = frame(s, MAPS, game, 20, idle({ held: ["up"], ePressed: true }));
  s = res.session;
  assert.equal(res.working, false);
  assert.ok(s.bufferedE > 0);

  // Release movement key and finish the step within 250ms
  res = frame(s, MAPS, game, STEP_MS, idle());
  assert.equal(res.session.mover.stepping, false);
  assert.equal(res.working, true);
  assert.equal(res.taskId, "report");
  assert.equal(res.session.bufferedE, 0);
});

test("frozen preserves work with dt 0 and resumes when unfrozen", () => {
  const game = withGame();
  let s = createSession(MAPS, { map: "hostel", tile: { x: 6, y: 7 }, facing: "up" });
  s = frame(s, MAPS, game, 16, idle({ ePressed: true })).session;
  assert.equal(s.work, "report");

  const frozenRes = frame(s, MAPS, game, 100, idle({ frozen: true, space: true }));
  assert.equal(frozenRes.dt, 0);
  assert.equal(frozenRes.working, false);
  assert.equal(frozenRes.session.work, "report");

  const resumed = frame(frozenRes.session, MAPS, game, 100, idle());
  assert.equal(resumed.working, true);
  assert.equal(resumed.taskId, "report");
  assert.equal(resumed.dt, 0.1);
});

test("door triggers 250ms fade, freezes movement and dt=0, campus place is outside", () => {
  const game = withGame();
  // Hostel exit mat is at (4,9). Start at (4,8) facing down.
  let s = createSession(MAPS, { map: "hostel", tile: { x: 4, y: 8 }, facing: "down" });
  let res = frame(s, MAPS, game, TAP_MS + STEP_MS, idle({ held: ["down"] }));
  s = res.session;
  assert.equal(res.place, "outside");
  assert.equal(s.fade, 250);
  assert.equal(res.dt, 0);

  // During fade, movement and dt are 0
  res = frame(s, MAPS, game, 125, idle({ held: ["down"] }));
  s = res.session;
  assert.equal(s.fade, 125);
  assert.equal(res.dt, 0);
  assert.deepEqual(s.mover.tile, { x: 4, y: 6 });

  // Finish fade
  res = frame(s, MAPS, game, 125, idle());
  s = res.session;
  assert.equal(s.fade, 0);
  assert.equal(res.dt, 0);

  // Next frame after fade resumes dt
  res = frame(s, MAPS, game, 125, idle());
  assert.equal(res.dt, 0.125);
});

test("space gives 3x speed while working and drops to 1x on text, leak, banner, <30m deadline, or done", () => {
  let s = createSession(MAPS, { map: "hostel", tile: { x: 6, y: 7 }, facing: "up" });
  const baseGame = withGame();
  s = frame(s, MAPS, baseGame, 16, idle({ ePressed: true })).session;

  // 3x when all clear
  let res = frame(s, MAPS, baseGame, 100, idle({ space: true }));
  assert.equal(res.session.fast, true);
  assert.ok(Math.abs(res.dt - 0.3) < 1e-9);

  // Back to 1x when activeText is set
  res = frame(s, MAPS, withGame({ activeText: baseGame.script[0] }), 100, idle({ space: true }));
  assert.equal(res.session.fast, false);
  assert.equal(res.dt, 0.1);

  // Back to 1x when leakPending is true
  res = frame(s, MAPS, withGame({ leakPending: true }), 100, idle({ space: true }));
  assert.equal(res.session.fast, false);
  assert.equal(res.dt, 0.1);

  // Back to 1x when banner is showing
  res = frame(s, MAPS, withGame({ banner: baseGame.script[1], bannerLeft: 5 }), 100, idle({ space: true }));
  assert.equal(res.session.fast, false);
  assert.equal(res.dt, 0.1);

  // Back to 1x when any open task deadline is under 30 game minutes away
  res = frame(s, MAPS, withGame({ minute: 695 }), 100, idle({ space: true })); // report deadline is 720 -> 25m left
  assert.equal(res.session.fast, false);
  assert.equal(res.dt, 0.1);

  // Back to 1x and stops working when task is no longer open
  const doneTasks = baseGame.tasks.map((t) => (t.id === "report" ? { ...t, status: "done" as const } : t));
  res = frame(s, MAPS, withGame({ tasks: doneTasks }), 100, idle({ space: true }));
  assert.equal(res.working, false);
  assert.equal(res.session.fast, false);
  assert.equal(res.dt, 0.1);
});

test("clock freezes during NPC dialogue (frozen) and room fades", () => {
  const s = createSession(MAPS, START);
  const g = newGame("normal", 1);

  // NPC dialogue freezes frame dt to 0
  const dlgRes = frame(s, MAPS, g, 100, { held: [], ePressed: false, space: false, frozen: true });
  assert.equal(dlgRes.dt, 0);

  // Room fade freezes frame dt to 0
  const fading = { ...s, fade: 250 };
  const fadeRes = frame(fading, MAPS, g, 100, idle());
  assert.equal(fadeRes.dt, 0);
  assert.equal(fadeRes.session.fade, 150);
});

test("walking speed is unchanged when game has multiple lies", () => {
  const base = newGame("normal", 1);
  const withLies = {
    ...base,
    lies: [
      {
        id: "l1",
        at: 600,
        personId: "kavya" as const,
        taskId: "poster" as const,
        text: "on my way",
        excuseType: "wifi" as const,
        claims: [],
        actualPlace: "hostel" as const,
        doneTaskIds: [],
        punished: false,
      },
      {
        id: "l2",
        at: 610,
        personId: "kavya" as const,
        taskId: "poster" as const,
        text: "almost there",
        excuseType: "wifi" as const,
        claims: [],
        actualPlace: "hostel" as const,
        doneTaskIds: [],
        punished: false,
      },
    ],
  };
  const s = createSession(MAPS, { map: "hostel", tile: { x: 4, y: 4 }, facing: "down" });
  const r1 = frame(s, MAPS, withLies, TAP_MS, idle({ held: ["down"] }));
  const r2 = frame(r1.session, MAPS, withLies, STEP_MS, idle());
  assert.equal(r2.session.mover.stepping, false);
  assert.equal(r2.session.mover.tile.y, 5);
});

test("the press that started work cannot fast-forward until it is released", () => {
  const game = withGame({ activeText: null, banner: null, leakPending: false });
  const s = createSession(MAPS, { map: "hostel", tile: { x: 6, y: 7 }, facing: "up" });
  let res = frame(s, MAPS, game, 16, idle({ ePressed: true, space: true }));
  assert.equal(res.working, true);
  assert.equal(res.session.fast, false);
  res = frame(res.session, MAPS, game, 16, idle({ space: true }));
  assert.equal(res.session.fast, false);
  res = frame(res.session, MAPS, game, 16, idle());
  res = frame(res.session, MAPS, game, 16, idle({ space: true }));
  assert.equal(res.session.fast, true);
});

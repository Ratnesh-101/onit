import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA, HZ, P } from "../lib/boss/contract.ts";
import type { Hazard, Rect } from "../lib/boss/contract.ts";
import { EXCUSE, HAND, SHOCK } from "../lib/boss/ai.ts";
import {
  isFacingHazard,
  isParryable,
  judge,
  PARRY,
  PARRY_SIGNAL_AT,
  pickParryTarget,
  reverseHazard,
  timeToHit,
} from "../lib/boss/parry.ts";

const DT = 1 / HZ;
const PLAYER_X = 200;
const GROUND_Y = ARENA.floorY;

function makePlayerRect(x: number, y: number, ducking = false): Rect {
  const h = ducking ? P.duckH : P.h;
  return { x: x - P.w / 2, y: y - h, w: P.w, h };
}

function makeHazard(kind: Hazard["kind"], opts: Partial<Hazard> = {}): Hazard {
  return {
    id: 1,
    kind,
    rect: { x: PLAYER_X + P.w / 2 + 120, y: GROUND_Y - 48, w: 36, h: 48 },
    vx: -300,
    vy: 0,
    warn: 0,
    life: 6,
    ...opts,
  };
}

function near(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) < eps;
}

test("PARRY constants match spec", () => {
  assert.deepEqual(PARRY, { perfect: 0.10, good: 0.20, late: 0.05, calm: 0.40, safe: 0.25 });
  assert.equal(PARRY_SIGNAL_AT, 0.35);
});

test("section 8: press-every-frame table (excuse / shockwave / hand x 1.0 / 1.15 / 1.3)", () => {
  const specs: { kind: "excuse" | "shockwave" | "hand"; baseSpeed: number; w: number; h: number }[] = [
    { kind: "excuse", baseSpeed: EXCUSE.speed, w: EXCUSE.w, h: EXCUSE.low.h },
    { kind: "shockwave", baseSpeed: SHOCK.speed, w: SHOCK.w, h: SHOCK.h },
    { kind: "hand", baseSpeed: HAND.speed, w: HAND.w, h: HAND.h },
  ];
  const mults = [1.0, 1.15, 1.3];
  const box = makePlayerRect(PLAYER_X, GROUND_Y, false);
  const playerRightEdge = box.x + box.w;

  interface Row {
    kind: string;
    mult: number;
    perfect: number;
    parry: number;
    slash: number;
    perfectRange: string;
    parryRange: string;
  }

  const rows: Row[] = [];

  for (const spec of specs) {
    for (const mult of mults) {
      const speed = spec.baseSpeed * mult;
      // Start exactly 30 frames (0.50s) before first overlap at 60 Hz
      const startX = playerRightEdge + speed * (30 * DT) - 1e-4;
      const h = makeHazard(spec.kind, {
        rect: { x: startX, y: GROUND_Y - spec.h, w: spec.w, h: spec.h },
        vx: -speed,
      });

      let perfect = 0;
      let parry = 0;
      let slash = 0;
      const perfectTs: number[] = [];
      const parryTs: number[] = [];

      // 30 frames before contact (0.50s) through contact (0.00s) to 3 frames after (-0.05s) and 3 more (-0.10s)
      for (let f = 0; f <= 36; f++) {
        const t = f <= 30 ? timeToHit(box, h, DT) : -(f - 30) * DT;
        const outcome = judge(t, 1.0, true, false);
        if (outcome === "perfect") {
          perfect++;
          if (t !== null) perfectTs.push(t);
        } else if (outcome === "parry") {
          parry++;
          if (t !== null) parryTs.push(t);
        } else {
          slash++;
        }
        h.rect.x += h.vx * DT;
      }

      const fmt = (v: number) => (v < 0 ? "" : "+") + v.toFixed(4);
      rows.push({
        kind: spec.kind,
        mult,
        perfect,
        parry,
        slash,
        perfectRange: `${fmt(perfectTs[0])}..${fmt(perfectTs[perfectTs.length - 1])}`,
        parryRange: `${fmt(parryTs[0])}..${fmt(parryTs[parryTs.length - 1])}`,
      });

      // Exact frame counts at 60 Hz:
      // perfect: [0.00, 0.10] -> 7 frames (0, 1..6 ticks)
      // parry: (0.10, 0.20] -> 6 frames (7..12 ticks) + late [-0.05, 0) -> 3 frames (-1..-3 ticks) = 9 frames
      // slash: (0.20, 0.50] -> 18 frames + (-0.10, -0.05) -> 3 frames = 21 frames
      assert.equal(perfect, 7, `${spec.kind} x${mult} perfect count`);
      assert.equal(parry, 9, `${spec.kind} x${mult} parry count`);
      assert.equal(slash, 21, `${spec.kind} x${mult} slash count`);
    }
  }

  console.log("\nsection 8 — press-every-frame table (60 Hz, calm J)");
  console.log("kind       mult   perf parry slash  perfect [first..last]   parry [first..last]");
  for (const r of rows) {
    console.log(
      `${r.kind.padEnd(10)} x${r.mult.toFixed(2).padEnd(5)} ${String(r.perfect).padStart(4)}  ${String(r.parry).padStart(4)}  ${String(r.slash).padStart(4)}  ${r.perfectRange.padEnd(21)} ${r.parryRange}`,
    );
  }
});

test("judge: exact window edges, calm cooldown, facing, dashing", () => {
  assert.equal(judge(0.00, 0.40, true, false), "perfect");
  assert.equal(judge(0.10, 0.40, true, false), "perfect");
  assert.equal(judge(0.10 + DT, 0.40, true, false), "parry");
  assert.equal(judge(0.20, 0.40, true, false), "parry");
  assert.equal(judge(0.20 + DT, 0.40, true, false), "slash");
  assert.equal(judge(-0.001, 0.40, true, false), "parry");
  assert.equal(judge(-0.05, 0.40, true, false), "parry");
  assert.equal(judge(-0.05 - DT, 0.40, true, false), "slash");
  assert.equal(judge(null, 0.40, true, false), "slash");

  // Calm cooldown (0.40s), facing, dashing
  assert.equal(judge(0.05, 0.39, true, false), "slash");
  assert.equal(judge(0.05, 0.40, true, false), "perfect");
  assert.equal(judge(0.05, 1.0, false, false), "slash");
  assert.equal(judge(0.05, 1.0, true, true), "slash");
});

test("mashing J every frame or every 0.1s for 60s parries < 10% of attacks", () => {
  const N_ATTACKS = 60;
  const attackAt = (k: number) => 0.5 + k;
  const totalFrames = 60 * 60;

  for (const pressEveryFrames of [1, 6]) {
    let parried = 0;
    let next = 0;
    let lastPress = -10;
    for (let f = 0; f < totalFrames; f++) {
      if (f % pressEveryFrames !== 0) continue;
      const now = f * DT;
      while (next < N_ATTACKS - 1 && attackAt(next) < now) next++;
      const t = attackAt(next) - now;
      const out = judge(t, now - lastPress, true, false);
      if (out === "perfect" || out === "parry") parried++;
      lastPress = now;
    }
    assert.ok(parried / N_ATTACKS < 0.10, `every ${pressEveryFrames} frames: ${parried}/${N_ATTACKS}`);
  }
});

test("timeToHit handles warn time, ducking, air, vy, and expired/stationary hazards", () => {
  const stand = makePlayerRect(PLAYER_X, GROUND_Y, false);
  const duck = makePlayerRect(PLAYER_X, GROUND_Y, true);
  const air = makePlayerRect(PLAYER_X, GROUND_Y - 80, false);

  // Ducking under a high excuse that clips only the top of standing box
  const highExcuse = makeHazard("excuse", {
    rect: { x: stand.x + stand.w + 30, y: stand.y, w: 40, h: 4 },
    vx: -300,
  });
  assert.ok(timeToHit(stand, highExcuse, DT) !== null);
  assert.equal(timeToHit(duck, highExcuse, DT), null);

  // Jumping over a low shockwave
  const lowShock = makeHazard("shockwave", {
    rect: { x: stand.x + stand.w + 24, y: GROUND_Y - 30, w: 36, h: 30 },
    vx: -240,
  });
  assert.ok(timeToHit(stand, lowShock, DT) !== null);
  assert.equal(timeToHit(air, lowShock, DT), null);

  // Warn time is included in timeToHit
  const noWarn = makeHazard("excuse", {
    rect: { x: stand.x + stand.w + 30, y: stand.y + 10, w: 40, h: 20 },
    vx: -300,
    warn: 0,
  });
  const withWarn = makeHazard("excuse", {
    rect: { x: stand.x + stand.w + 30, y: stand.y + 10, w: 40, h: 20 },
    vx: -300,
    warn: 0.25,
  });
  const t0 = timeToHit(stand, noWarn, DT)!;
  const tW = timeToHit(stand, withWarn, DT)!;
  assert.ok(near(tW - t0, 0.25, 0.02), `expected ~0.25s diff, got ${tW - t0}`);

  // Vertical motion (vy)
  const falling = makeHazard("excuse", {
    rect: { x: stand.x, y: stand.y - 60, w: 20, h: 20 },
    vx: 0,
    vy: 300,
  });
  assert.ok(timeToHit(stand, falling, DT) !== null);

  // Stationary / expired
  assert.equal(timeToHit(stand, makeHazard("excuse", { vx: 0, vy: 0 }), DT), null);
  assert.equal(timeToHit(stand, makeHazard("excuse", { life: 0 }), DT), null);
});

test("isParryable and pickParryTarget choose the facing parryable hazard landing first", () => {
  assert.equal(isParryable(makeHazard("excuse")), true);
  assert.equal(isParryable(makeHazard("shockwave")), true);
  assert.equal(isParryable(makeHazard("hand")), true);
  assert.equal(isParryable(makeHazard("slam")), false);
  assert.equal(isParryable(makeHazard("column")), false);
  assert.equal(isParryable(makeHazard("excuse", { reflected: true })), false);
  assert.equal(isParryable(makeHazard("excuse", { life: 0 })), false);

  const stand = makePlayerRect(PLAYER_X, GROUND_Y, false);
  const soon = makeHazard("excuse", { id: 2, rect: { x: stand.x + stand.w + 30, y: stand.y + 10, w: 40, h: 20 }, vx: -300 });
  const later = makeHazard("shockwave", { id: 3, rect: { x: stand.x + stand.w + 120, y: stand.y + 10, w: 36, h: 20 }, vx: -240 });
  const behind = makeHazard("excuse", { id: 4, rect: { x: stand.x - 50, y: stand.y + 10, w: 20, h: 20 }, vx: 300 });
  const slam = makeHazard("slam", { id: 5, rect: { x: stand.x + stand.w + 5, y: stand.y + 10, w: 40, h: 20 }, vx: -300 });

  assert.equal(isFacingHazard(PLAYER_X, 1, behind), false);
  assert.equal(isFacingHazard(PLAYER_X, -1, behind), true);

  const picked = pickParryTarget(stand, PLAYER_X, 1, [later, slam, behind, soon], DT);
  assert.equal(picked?.hazard.id, 2);
});

test("reverseHazard handles excuse, shockwave (both boss sides), hand, and truth/kneel", () => {
  const bossRight = { x: 760, phase: "act" as const };
  const bossLeft = { x: 60, phase: "act" as const };

  // Excuse: 1.6x speed toward boss, 4 parry / 6 perfect, shatterQuote
  const excuse = makeHazard("excuse", { vx: -300, text: "on it" });
  const revExParry = reverseHazard(excuse, "parry", bossRight, "fight");
  assert.equal(revExParry.hazard.reflected, true);
  assert.ok(near(revExParry.hazard.vx, 480));
  assert.equal(revExParry.damage, 4);
  assert.equal(revExParry.shatterQuote, "on it");

  const revExPerf = reverseHazard(excuse, "perfect", bossRight, "fight");
  assert.equal(revExPerf.damage, 6);

  // Shockwave: turns around; damages boss only if boss is on the reversed side
  const shockRight = makeHazard("shockwave", { rect: { x: 240, y: GROUND_Y - 56, w: 36, h: 56 }, vx: -240 });
  const revShockHit = reverseHazard(shockRight, "perfect", bossRight, "fight");
  assert.equal(revShockHit.hazard.vx, 240);
  assert.equal(revShockHit.damage, 5);

  const revShockMiss = reverseHazard(shockRight, "perfect", bossLeft, "fight");
  assert.equal(revShockMiss.hazard.vx, 240);
  assert.equal(revShockMiss.damage, 0);

  // Hand: knocked back, fades within 0.4s, 0 damage
  const hand = makeHazard("hand", { vx: -300, life: 5 });
  const revHand = reverseHazard(hand, "perfect", bossRight, "fight");
  assert.equal(revHand.hazard.reflected, true);
  assert.equal(revHand.hazard.vx, 300);
  assert.ok(revHand.hazard.life <= 0.4 && revHand.hazard.life > 0);
  assert.equal(revHand.damage, 0);

  // Truth break and kneel: 0 damage
  assert.equal(reverseHazard(excuse, "perfect", bossRight, "truth").damage, 0);
  assert.equal(reverseHazard(excuse, "perfect", { x: 760, phase: "kneel" }, "fight").damage, 0);
});

/**
 * lib/boss/parry.ts — parry timing, judgement and hazard reversal.
 *
 * Pure simulation module: no DOM, no IO, no globals. Never mutates its inputs.
 * All timings are in seconds; motion is simulated in exact discrete steps of
 * `dt` (default one tick at the fixed 60 Hz simulation rate, HZ).
 */

import { ARENA, HZ } from "./contract.ts";
import type { Boss, FightMode, Hazard, Rect } from "./contract.ts";

/** Parry windows and cooldowns, in seconds. */
export const PARRY = { perfect: 0.10, good: 0.20, late: 0.05, calm: 0.40, safe: 0.25 } as const;

/** Time-to-hit (s) at or below which the on-screen parry signal appears. */
export const PARRY_SIGNAL_AT = 0.35;

/** Shared floating-point tolerance for window boundaries. */
const EPS = 1e-9;

/** Exact AABB overlap test used across the duel simulation. */
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * True only for hazard kinds the player can parry, and only while the hazard
 * is still alive and has not already been reflected.
 */
export function isParryable(h: Hazard): boolean {
  if (h.reflected) return false;
  if (!(h.life > 0)) return false;
  return h.kind === "excuse" || h.kind === "shockwave" || h.kind === "hand";
}

/**
 * Seconds until `hazard` first touches `playerRect`, simulated in exact
 * discrete steps of `dt` (default one 60 Hz tick). Ducking / airborne states
 * are expressed purely through the `playerRect` passed in.
 *
 * - While `warn > 0` the hazard is a harmless telegraph: each step ticks warn
 *   down and the hazard neither moves nor burns life.
 * - Once `warn <= 0` it advances by `vx * dt` / `vy * dt` and burns life.
 * - Returns 0 when it already overlaps at t = 0 with warn elapsed and life > 0.
 * - Returns null when it is expired, stationary and non-overlapping, leaves
 *   the stage (120 px margin past either edge), or never connects.
 */
export function timeToHit(playerRect: Rect, hazard: Hazard, dt: number = 1 / HZ): number | null {
  if (!(dt > 0) || !(hazard.life > 0)) return null;
  if (hazard.warn <= 0 && overlaps(playerRect, hazard.rect)) return 0;
  if (hazard.vx === 0 && hazard.vy === 0) return null;

  const probe: Rect = { x: hazard.rect.x, y: hazard.rect.y, w: hazard.rect.w, h: hazard.rect.h };
  const vx = hazard.vx;
  const vy = hazard.vy;
  let warn = hazard.warn;
  let life = hazard.life;

  const maxSteps = Math.ceil((Math.max(0, warn) + life) / dt) + 1;

  for (let step = 1; step <= maxSteps; step++) {
    if (warn > 0) {
      warn = Math.max(0, warn - dt);
      if (warn > 0) continue; // still telegraphing: motionless and harmless
    }
    probe.x += vx * dt;
    probe.y += vy * dt;
    life -= dt;
    if (life <= 0) return null; // faded before connecting
    if (probe.x + probe.w < -120 || probe.x > ARENA.w + 120) return null; // offstage
    if (overlaps(playerRect, probe)) return step * dt;
  }
  return null;
}

/**
 * Judge a parry attempt pressed `timeToHit` seconds before contact.
 * Requires facing the hazard, not dashing, and at least PARRY.calm seconds
 * since the previous attempt; otherwise (and outside every window) 'slash'.
 * Window boundaries are compared with a 1e-9 epsilon.
 *
 * - [-PARRY.late, 0): late window -> 'parry'
 * - [0, PARRY.perfect]: 'perfect'
 * - (PARRY.perfect, PARRY.good]: 'parry'
 */
export function judge(
  timeToHitSeconds: number | null,
  secondsSinceLastJ: number,
  facing: boolean,
  dashing: boolean,
): "perfect" | "parry" | "slash" {
  if (!facing || dashing || timeToHitSeconds === null) return "slash";
  if (secondsSinceLastJ < PARRY.calm - EPS) return "slash"; // still recovering

  const t = timeToHitSeconds;
  if (t < -PARRY.late - EPS) return "slash"; // too late past contact
  if (t < -EPS) return "parry"; // [-late, 0): late window
  if (t <= PARRY.perfect + EPS) return "perfect"; // [0, perfect]
  if (t <= PARRY.good + EPS) return "parry"; // (perfect, good]
  return "slash"; // too early
}

/**
 * True when the hazard's centre sits on the side the player is facing
 * (a hazard centred exactly on the player counts as faced).
 */
export function isFacingHazard(playerX: number, playerFace: 1 | -1, h: Hazard): boolean {
  const cx = h.rect.x + h.rect.w / 2;
  return playerFace === 1 ? cx >= playerX : cx <= playerX;
}

/**
 * Pick the hazard the player should parry: the facing, parryable hazard that
 * would connect soonest, or null when nothing threatens.
 */
export function pickParryTarget(
  playerRect: Rect,
  playerX: number,
  playerFace: 1 | -1,
  hazards: readonly Hazard[],
  dt: number = 1 / HZ,
): { hazard: Hazard; timeToHit: number } | null {
  let best: { hazard: Hazard; timeToHit: number } | null = null;
  for (const h of hazards) {
    if (!isParryable(h) || !isFacingHazard(playerX, playerFace, h)) continue;
    const t = timeToHit(playerRect, h, dt);
    if (t === null) continue;
    if (best === null || t < best.timeToHit) best = { hazard: h, timeToHit: t };
  }
  return best;
}

/**
 * Reverse a parried hazard back against the boss. Never mutates the input.
 *
 * The returned hazard is a reflected copy (`reflected: true`, so it can never
 * hurt the player again); its `damage` value is applied once when the reversed
 * hazard hits the boss. Outside 'fight' mode, or while the boss is kneeling,
 * the reversal still plays out but `damage` is 0.
 *
 * - excuse:    flies straight back toward the boss at 1.6x its current speed,
 *              carrying its `text` back as `shatterQuote` (4 dmg, 6 perfect).
 * - shockwave: turns around (vx = -vx); it only damages the boss if he stands
 *              on the side the reversed wave now travels toward (3 dmg, 5 perfect),
 *              otherwise it runs offstage and fades harmlessly (0 dmg).
 * - hand:      knocked straight back (vx = -vx) and fades within 0.4s; damage 0.
 */
export function reverseHazard(
  hazard: Hazard,
  outcome: "perfect" | "parry",
  boss: Pick<Boss, "x" | "phase">,
  mode: FightMode | string,
): { hazard: Hazard; damage: number; shatterQuote?: string } {
  const h: Hazard = { ...hazard, rect: { ...hazard.rect }, reflected: true };
  let damage = 0;

  switch (h.kind) {
    case "excuse": {
      const speed = 1.6 * Math.hypot(h.vx, h.vy);
      const cx = h.rect.x + h.rect.w / 2;
      h.vx = (boss.x >= cx ? 1 : -1) * speed;
      h.vy = 0;
      damage = outcome === "perfect" ? 6 : 4;
      break;
    }
    case "shockwave": {
      h.vx = -h.vx;
      const travel = h.vx > 0 ? 1 : h.vx < 0 ? -1 : 0;
      const cx = h.rect.x + h.rect.w / 2;
      const towardBoss = travel !== 0 && (travel > 0 ? boss.x >= cx : boss.x <= cx);
      damage = towardBoss ? (outcome === "perfect" ? 5 : 3) : 0;
      break;
    }
    case "hand": {
      h.vx = -h.vx;
      h.life = Math.min(h.life, 0.4);
      damage = 0;
      break;
    }
    default:
      damage = 0;
      break;
  }

  if (mode !== "fight" || boss.phase === "kneel") damage = 0;

  const result: { hazard: Hazard; damage: number; shatterQuote?: string } = { hazard: h, damage };
  if (h.kind === "excuse" && typeof h.text === "string") {
    result.shatterQuote = h.text;
  }
  return result;
}

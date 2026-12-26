// Tour autopilot. autoInput(f) reads the fight and returns a normal Input for the next step.
// Pure: it never changes f. jump/slash/dash/chai are edges, so call it once per step.
import { sideOf } from "./ai.ts";
import { P, ULT } from "./contract.ts";
import { PARRY, pickParryTarget } from "./parry.ts";
import { FLAGS } from "../flags.ts";
import type { Fight, Hazard, Input, Rect } from "./contract.ts";

const STAND = 100; // distance from the boss centre to fight from
const REACH = 125; // a slash still lands from here
const JUMP_AT = 0.14; // jump when a floor threat is this close, seconds
const DASH_AT = 0.06; // too late to jump: dash
const DUCK_AT = 0.3;
const HOLD_AT = 0.3; // plant the feet so the jump timing holds
const TRAIL = 90; // do not run up behind a wave: the jump would land on it
const FAR = 220; // dash in to close a gap this wide
const LOW_HEARTS = 2;
const HALF = P.w / 2;
const CLEAR = 7; // stand this far inside a safe spot (more than the 4 px the walk stops short by)
const LOW = 30; // dash instead of jumping only when the feet are this close to the floor

// Seconds until h covers the player's column; Infinity when it is moving away or already past.
function timeTo(h: Hazard, x: number): number {
  const left = h.rect.x - (x + HALF);
  const right = x - HALF - (h.rect.x + h.rect.w);
  if (left < 0 && right < 0) return h.warn;
  if (left >= 0 && h.vx < 0) return h.warn + left / -h.vx;
  if (right >= 0 && h.vx > 0) return h.warn + right / h.vx;
  return Infinity;
}

// Nearest x to `want` where the whole body is clear of every falling column.
function columnGap(columns: Hazard[], x: number, want: number, left: number, right: number): number {
  let best = x;
  let bestCost = Infinity;
  let from = 0;
  const sorted = [...columns].sort((a, b) => a.rect.x - b.rect.x);
  for (const c of [...sorted, null]) {
    const to = c ? c.rect.x : 960;
    const lo = Math.max(left, from + HALF + CLEAR);
    const hi = Math.min(right, to - HALF - CLEAR);
    if (lo <= hi) {
      const at = Math.max(lo, Math.min(hi, want));
      const cost = Math.abs(at - x);
      if (cost < bestCost) { best = at; bestCost = cost; }
    }
    if (c) from = Math.max(from, c.rect.x + c.rect.w);
  }
  return best;
}

function playerBox(f: Fight): Rect {
  const h = f.player.duck ? P.duckH : P.h;
  return { x: f.player.x - P.w / 2, y: f.player.y - h, w: P.w, h };
}

// stay: only move when a dodge needs it (the fairness tests use this to keep the player where they started).
export function autoInput(f: Fight, stay = false, parrySkill = 0): Input {
  const input: Input = {
    left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false,
  };
  if (f.mode !== "fight" || f.boss.phase === "down") return input;
  const p = f.player;
  const b = f.boss;
  if (f.ult) { // the final attack: one press, just before it lands
    input.slash = f.ult.stage === "throw" && !f.ult.pressed && ULT.throwS - f.ult.t <= 0.06;
    return input;
  }
  if (p.chaiT > 0) return input; // drinking: hold still

  if (FLAGS.PARRY_ON && parrySkill > 0) {
    const target = pickParryTarget(playerBox(f), p.x, p.face, f.hazards);
    const cooled = f.time - (f.lastJAt ?? -Infinity) >= PARRY.calm;
    if (target && target.timeToHit <= PARRY.good && cooled) {
      // Deterministic decision based on hazard id + parrySkill so same seed = same fight
      const hash = ((target.hazard.id * 2654435761) >>> 0) / 4294967296;
      if (hash < parrySkill) {
        return { ...input, slash: true };
      }
    }
  }

  const toBoss: 1 | -1 = b.x >= p.x ? 1 : -1;
  const dist = Math.abs(b.x - p.x);
  const live = f.hazards.filter((h) => !h.reflected && h.life > 0);

  let floor = Infinity; // soonest thing that has to be jumped
  let overhead = false; // something to stay under
  for (const h of live) {
    if (h.kind === "column" || h.kind === "slot") continue;
    const t = timeTo(h, p.x);
    const high = h.kind === "hand" || (h.kind === "excuse" && h.rect.y + h.rect.h <= f.boss.y - P.duckH);
    if (high) overhead = overhead || t <= DUCK_AT;
    else floor = Math.min(floor, t);
  }

  // where to stand
  let goal = stay ? p.x : b.x - toBoss * STAND;
  const falling = live.filter((h) => h.kind === "column" || h.kind === "slot");
  const wave = Math.min(...falling.map((h) => h.wave ?? 0)); // one wave of columns at a time
  const columns = falling.filter((h) => (h.wave ?? 0) === wave);
  // the boss body is solid: the safe spot has to be on this side of him
  if (columns.length) goal = columnGap(columns, p.x, goal, ...sideOf(f));
  let move = Math.abs(goal - p.x) > 4 ? Math.sign(goal - p.x) : 0;
  const chasing = live.some((h) => h.kind === "shockwave" && h.warn <= 0 && h.vx * move > 0 &&
    (h.rect.x + h.rect.w / 2 - p.x) * move > 0 && Math.abs(h.rect.x + h.rect.w / 2 - p.x) < TRAIL);
  // columns come first; otherwise hold still while something is about to arrive
  if (!columns.length && (floor <= HOLD_AT || chasing)) move = 0;
  if (move < 0) input.left = true;
  if (move > 0) input.right = true;
  // standing still but turned away: one tap toward the boss
  if (!stay && move === 0 && p.face !== toBoss && !columns.length && floor > HOLD_AT) {
    if (toBoss > 0) input.right = true;
    else input.left = true;
  }

  if (floor <= JUMP_AT && p.grounded && p.dash <= 0 && p.buffer <= 0) {
    input.jump = true;
  } else if (floor <= DASH_AT && p.vy >= 0 && f.boss.y - p.y < LOW && p.dash <= 0 && p.dashCd <= 0) {
    input.dash = true;
  } else if (overhead && floor > DUCK_AT && p.grounded) {
    input.down = true;
  }
  input.jumpHeld = input.jump || p.buffer > 0 || p.vy < 0;

  if (!live.length && dist > FAR && p.face === toBoss && move === toBoss && p.dashCd <= 0) input.dash = true;

  if (p.slashCd <= 0 && (b.phase === "kneel" || (dist <= REACH && p.face === toBoss))) input.slash = true;

  if (!live.length && p.hearts <= LOW_HEARTS && p.hearts < p.maxHearts && p.chai > 0 && p.grounded) {
    input.chai = true;
    input.left = input.right = input.slash = input.dash = false;
  }
  return input;
}

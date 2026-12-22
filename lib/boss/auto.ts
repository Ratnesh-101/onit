// Tour autopilot. autoInput(f) reads the fight and returns a normal Input for the next step.
// Pure: it never changes f. jump/slash/dash/chai are edges, so call it once per step.
import { P } from "./contract.ts";
import type { Fight, Hazard, Input } from "./contract.ts";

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
function columnGap(columns: Hazard[], x: number, want: number): number {
  let best = x;
  let bestCost = Infinity;
  let from = 0;
  const sorted = [...columns].sort((a, b) => a.rect.x - b.rect.x);
  for (const c of [...sorted, null]) {
    const to = c ? c.rect.x : 960;
    const lo = Math.max(40, from + HALF + 2);
    const hi = Math.min(920, to - HALF - 2);
    if (lo <= hi) {
      const at = Math.max(lo, Math.min(hi, want));
      const cost = Math.abs(at - x);
      if (cost < bestCost) { best = at; bestCost = cost; }
    }
    if (c) from = Math.max(from, c.rect.x + c.rect.w);
  }
  return best;
}

export function autoInput(f: Fight): Input {
  const input: Input = {
    left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false,
  };
  if (f.mode !== "fight") return input;
  const p = f.player;
  const b = f.boss;
  if (p.chaiT > 0) return input; // drinking: hold still

  const toBoss: 1 | -1 = b.x >= p.x ? 1 : -1;
  const dist = Math.abs(b.x - p.x);
  const live = f.hazards.filter((h) => !h.reflected && h.life > 0);

  let floor = Infinity; // soonest thing that has to be jumped
  let overhead = false; // something to stay under
  for (const h of live) {
    if (h.kind === "column") continue;
    const t = timeTo(h, p.x);
    const high = h.kind === "hand" || (h.kind === "excuse" && h.rect.y + h.rect.h <= f.boss.y - P.h);
    if (high) overhead = overhead || t <= DUCK_AT;
    else floor = Math.min(floor, t);
  }

  // where to stand
  let goal = b.x - toBoss * STAND;
  const columns = live.filter((h) => h.kind === "column");
  if (columns.length) goal = columnGap(columns, p.x, goal);
  let move = Math.abs(goal - p.x) > 4 ? Math.sign(goal - p.x) : 0;
  const chasing = live.some((h) => h.kind === "shockwave" && h.warn <= 0 && h.vx * move > 0 &&
    (h.rect.x + h.rect.w / 2 - p.x) * move > 0 && Math.abs(h.rect.x + h.rect.w / 2 - p.x) < TRAIL);
  // columns come first; otherwise hold still while something is about to arrive
  if (!columns.length && (floor <= HOLD_AT || chasing)) move = 0;
  if (move < 0) input.left = true;
  if (move > 0) input.right = true;
  // standing still but turned away: one tap toward the boss
  if (move === 0 && p.face !== toBoss && !columns.length && floor > HOLD_AT) {
    if (toBoss > 0) input.right = true;
    else input.left = true;
  }

  if (floor <= JUMP_AT && p.grounded && p.dash <= 0 && p.buffer <= 0) {
    input.jump = true;
  } else if (floor <= DASH_AT && f.boss.y - p.y < P.h && p.dash <= 0 && p.dashCd <= 0) {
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

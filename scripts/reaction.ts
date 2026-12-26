// A player who sees everything 0.25 s late, used by the fairness tests and the win-rate table.
// It is the autopilot (lib/boss/auto.ts) reading an old picture of the hazards and projecting it forward in a
// straight line, so every new hazard, turn, stop or slide reaches it one reaction time late.
import { autoInput } from "../lib/boss/auto.ts";
import { COLUMN_REST_Y } from "../lib/boss/ai.ts";
import { HZ } from "../lib/boss/contract.ts";
import type { Fight, Hazard, Input } from "../lib/boss/contract.ts";

export const REACTION = 0.25;
export const IDLE_INPUT: Input = {
  left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false,
};

function project(h: Hazard, age: number): Hazard {
  const moving = Math.max(0, age - h.warn);
  const y = h.rect.y + h.vy * moving;
  return {
    ...h, warn: Math.max(0, h.warn - age),
    rect: { ...h.rect, x: h.rect.x + h.vx * moving, y: h.kind === "column" ? Math.min(COLUMN_REST_Y, y) : y },
  };
}

export class Seeing {
  private frames: Hazard[][] = [];
  private lag: number;
  constructor(lag = REACTION) { this.lag = Math.round(lag * HZ); }
  set reaction(seconds: number) { this.lag = Math.round(seconds * HZ); }

  /** Call once per step, before step(). Returns the fight as this player currently believes it to be. */
  view(f: Fight): Fight {
    this.frames.push(f.hazards.map((h) => ({ ...h, rect: { ...h.rect } })));
    if (this.frames.length > 90) this.frames.shift();
    const old = this.frames[this.frames.length - 1 - this.lag] ?? [];
    return { ...f, hazards: old.map((h) => project(h, this.lag / HZ)) };
  }

  /** stay = do not walk anywhere except to dodge. */
  input(f: Fight, stay = false, parrySkill = 0): Input {
    const seen = this.view(f);
    if (stay && !seen.hazards.length) return { ...IDLE_INPUT };
    return autoInput(seen, stay, parrySkill);
  }
}

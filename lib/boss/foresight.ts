// THE YES-MAN: foresight zones. Read-only view of a fight for drawForesight (art.ts).
// Zones are copies of the live hazard rectangles the engine collides with, so they can never drift
// from the hitboxes. Nothing here mutates the fight, and nothing here draws or blocks anything.
import { ARENA, P, WARN_BY_FOCUS } from "./contract.ts";
import type { BossAttack, Fight, Hazard } from "./contract.ts";
import type { Attack as ArtAttack, Zone } from "./art.ts";

export type Foresight = { attack: ArtAttack; zones: Zone[]; p: number };

// The new attacks reuse the closest icon.
const ART_NAME: Record<BossAttack, ArtAttack> = {
  thumb: "slam", excuses: "excuses", deadline: "deadline", notify: "notifications", replyall: "replyall",
  typing: "notifications", calendar: "deadline", reschedule: "slam", copy: "excuses", rhythm: "excuses", delegate: "excuses",
};

// Which hazard kinds each attack owns, in draw order. Reply All: slam zones first, then the lanes.
const KINDS: Record<BossAttack, Hazard["kind"][]> = {
  thumb: ["slam", "shockwave"],
  excuses: ["excuse"],
  deadline: ["hand"],
  notify: ["column"],
  replyall: ["slam", "shockwave", "excuse"],
  typing: ["shockwave"],
  calendar: ["slot"],
  reschedule: ["slam"],
  copy: ["excuse"],
  rhythm: ["excuse"],
  delegate: ["excuse"],
};

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function hintFor(h: Hazard): Zone["hint"] {
  switch (h.kind) {
    case "slam":
    case "shockwave":
      return "up";
    case "hand":
      return "down";
    case "excuse":
      return h.rect.y + h.rect.h > ARENA.floorY - P.duckH ? "up" : "down";
    default:
      return undefined;
  }
}

/** Zones for the attack in progress, or null when no live hazard belongs to it.
 *  p = 0..1 progress towards the hit: 0 when the attack starts, 1 once its warning has run out. */
export function zonesFor(f: Fight): Foresight | null {
  const attack = f.boss.attack;
  if (!attack) return null;
  const zones: Zone[] = [];
  for (const kind of KINDS[attack]) {
    for (const h of f.hazards) {
      // the same filter the engine's collisions use for live hazards (warning ones are shown, not hidden)
      if (h.kind !== kind || h.life <= 0 || h.reflected) continue;
      const hint = hintFor(h);
      zones.push(hint ? { x: h.rect.x, y: h.rect.y, w: h.rect.w, h: h.rect.h, hint } : { x: h.rect.x, y: h.rect.y, w: h.rect.w, h: h.rect.h });
    }
  }
  if (zones.length === 0) return null;
  const warn = f.boss.warn ?? WARN_BY_FOCUS[f.setup.stats.focus];
  const p = f.boss.phase === "warn" && warn > 0 ? clamp01(1 - f.boss.t / warn) : 1;
  return { attack: ART_NAME[attack], zones, p };
}

// The final attack "ON IT": starts when bar 2 reaches 0. Fixed steps only, so a pause or a hidden tab holds it.
// He stops, charges today's quotes into one "ON IT", the player walks to the middle and can only press J.
// It cannot be dodged. Only the first J of a throw counts. See ULT in contract.ts for every time.
import { ARENA, P, ULT } from "./contract.ts";
import type { Fight, Input, Ultimate } from "./contract.ts";

const EPS = 1e-6;
const FILLER = ["sure", "no problem", "anytime"]; // no lies today: nothing of theirs to throw

export function ultQuotes(f: Fight): string[] {
  const q = f.setup.lies.map((l) => l.quote.replace(/\s+/g, " ").trim()).filter((s) => s.length > 0);
  return (q.length ? q : FILLER).slice(0, ULT.maxQuotes).map((s) => (s.length <= 48 ? s : `${s.slice(0, 45).trimEnd()}...`));
}

export function ultText(f: Fight): string {
  return f.setup.lies.length > 0 ? "ON IT" : "just this once?";
}

/** The perfect window of the next throw: wider each time after two failed throws. */
function windowFor(misses: number): number {
  return misses < ULT.assistAfter ? ULT.perfect : Math.min(0.45, Math.round((ULT.perfect + (misses - 1) * 0.05) * 100) / 100);
}

/** retry = restarting here after a death: exactly ULT.hearts, no stop and no charge scene. */
export function startUlt(f: Fight, retry = false): void {
  const b = f.boss;
  const p = f.player;
  f.hazards.length = 0;
  f.waves.length = 0;
  f.clone = undefined;
  f.lastHurt = undefined;
  f.parryStreak = 0;
  f.truthIndex = -1;
  b.hp = 0;
  b.phase = "ult";
  b.attack = null;
  b.pending = [];
  b.chain = false;
  b.t = 0;
  p.hearts = retry ? ULT.hearts : Math.max(p.hearts, ULT.hearts);
  p.chaiT = 0; p.slash = 0; p.dash = 0; p.duck = false; p.buffer = 0; p.vx = 0;
  const misses = b.ultMisses ?? 0;
  f.ult = {
    stage: retry ? "walk" : "stop", t: 0, throwNo: 0, misses, pressed: false, quotes: ultQuotes(f),
    fromX: b.x, toX: ULT.x, window: windowFor(misses),
  };
  f.events.push({ type: "ult", beat: retry ? "walk" : "stop" });
}

function enter(f: Fight, u: Ultimate, stage: Ultimate["stage"]): void {
  u.stage = stage;
  u.t = 0;
  u.pressed = false;
  u.result = undefined;
  if (stage === "throw") {
    u.throwNo += 1;
    u.window = windowFor(u.misses);
    f.events.push({ type: "ult", beat: "throw" });
  }
}

function fail(f: Fight, u: Ultimate, how: "normal" | "miss"): void {
  const p = f.player;
  p.hearts = Math.max(0, p.hearts - (how === "normal" ? 1 : 2));
  u.misses += 1;
  f.boss.ultMisses = u.misses;
  f.events.push({ type: "ult", beat: how }, { type: "hurt" });
  if (p.hearts <= 0) {
    f.mode = "dead";
    f.events.push({ type: "death" });
    return;
  }
  enter(f, u, "again");
}

// The walk to the middle: on foot, straight through him if he is in the way.
function walk(f: Fight, dt: number): boolean {
  const p = f.player;
  const dx = ULT.x - p.x;
  const stepX = Math.min(Math.abs(dx), P.run * dt);
  p.x += Math.sign(dx) * stepX;
  p.vx = stepX > 0 ? Math.sign(dx) * P.run : 0;
  if (stepX > 0) p.face = dx > 0 ? 1 : -1;
  p.vy += P.gravity * dt;
  p.y += p.vy * dt;
  if (p.y >= ARENA.floorY) { p.y = ARENA.floorY; p.vy = 0; p.grounded = true; }
  return Math.abs(ULT.x - p.x) < 0.5 && p.grounded;
}

export function stepUlt(f: Fight, input: Input, dt: number): void {
  const u = f.ult!;
  const p = f.player;
  const before = u.t;
  u.t += dt;
  p.slash = p.slash > dt ? p.slash - dt : 0;
  const crossed = (at: number): boolean => before + EPS < at && u.t + EPS >= at;

  switch (u.stage) {
    case "stop":
      if (u.t + EPS >= ULT.stopS) { enter(f, u, "charge"); f.events.push({ type: "ult", beat: "charge" }); }
      return;
    case "charge":
      if (u.t + EPS >= ULT.chargeS) { enter(f, u, "walk"); f.events.push({ type: "ult", beat: "walk" }); }
      return;
    case "walk": {
      const there = walk(f, dt);
      if (there) p.face = f.boss.x >= p.x ? 1 : -1;
      if (there && u.t + EPS >= ULT.walkMinS) enter(f, u, "throw");
      return;
    }
    case "again":
      if (u.t + EPS >= ULT.againS) enter(f, u, "throw");
      return;
    case "throw": {
      const toContact = ULT.throwS - u.t;
      for (const at of ULT.thuds) if (crossed(at)) f.events.push({ type: "ult", beat: "thud" });
      if (crossed(ULT.throwS - u.window)) f.events.push({ type: "ult", beat: "flash" });
      if (input.slash && !u.pressed) {
        u.pressed = true;
        p.slash = P.slashActive;
        p.slashId += 1;
        f.events.push({ type: "slash" });
        const perfectHit = toContact >= -EPS && toContact <= u.window + EPS;
        const normalHit = toContact >= -EPS && toContact <= ULT.normal + EPS;
        if (perfectHit) {
          if (!f.setup.reducedMotion) f.freeze = ULT.freeze;
          f.events.push({ type: "ult", beat: "receipt" });
          enter(f, u, "back");
          return;
        }
        if (normalHit) u.result = "normal"; // too early for perfect: it still lands, for one heart
      }
      if (toContact <= EPS) fail(f, u, u.result === "normal" ? "normal" : "miss");
      return;
    }
    case "back":
      if (u.t + EPS < ULT.backS) return;
      // it shatters on him: he kneels, and the win fires on the spot (no extra key press)
      f.events.push({ type: "ult", beat: "shatter" }, { type: "shatter", quote: ultText(f) }, { type: "win" });
      f.ult = undefined;
      f.boss.phase = "kneel";
      f.boss.t = 0;
      f.mode = "won";
  }
}

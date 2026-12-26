// Two health bars, the break, the clone and the final attack: what is shown and heard, all drawn in code.
// Read-only view of a fight. The helpers at the top are pure, so they can be tested without a canvas.
import { isMuted } from "../sound.ts";
import { phaseOf, twoBars } from "./ai.ts";
import { TWO, ULT } from "./contract.ts";
import { ultText } from "./ult.ts";
import type { BreakBeat, Fight } from "./contract.ts";

const W = 960;
const H = 540;
const FLOOR = 430;
export const ULT_HINT = "Send it back. Perfect timing.";
export const BUBBLE_IN = "one more thing?";
export const BUBBLE_OUT = "on it 👍";

/** Seconds into the break sequence at which a beat happens (the short version scales every beat). */
export function beatAt(f: Fight, beat: BreakBeat): number {
  return (TWO.beats[beat] * (f.down?.len ?? TWO.beats.resume)) / TWO.beats.resume;
}

const inBeats = (f: Fight): boolean => f.down?.stage === "beats";

/** He is on his knees for the break: from the last hit of bar 1 until the refill. */
export function kneeling(f: Fight): boolean {
  if (f.boss.phase !== "down") return false;
  return !(inBeats(f) && f.down!.t >= beatAt(f, "refill"));
}

/** One entry per diamond: true = that bar is gone. Null with a single bar. */
export function diamonds(f: Fight): [boolean, boolean] | null {
  if (!twoBars(f)) return null;
  const b = f.boss;
  const second = b.bar === 2;
  return [second || b.hp <= 0, second && b.hp <= 0];
}

/** Health drawn on the bar: after the refill beat it rises from empty. */
export function shownHp(f: Fight): number {
  const b = f.boss;
  if (!twoBars(f) || b.bar !== 2 || !inBeats(f)) return b.hp;
  const from = beatAt(f, "refill");
  const q = (f.down!.t - from) / Math.max(0.01, beatAt(f, "line") - from);
  return b.hp * Math.max(0, Math.min(1, q));
}

/** Lines on the bar where something happens. */
export function barMarks(f: Fight): number[] {
  if (!twoBars(f)) return [0.6, 0.25];
  return f.boss.bar === 2 ? [TWO.break2At] : [];
}

/** Second bar, standing: orange eyes. */
export function eyesLit(f: Fight): boolean {
  if (!twoBars(f) || f.boss.bar !== 2) return false;
  return !kneeling(f) && f.boss.phase !== "kneel" && f.boss.phase !== "staggered";
}

/** The fight loop's volume (0..1) and speed. */
export function musicMix(f: Fight): { level: number; rate: number } {
  const fast = twoBars(f) && f.boss.bar === 2 ? (phaseOf(f) === 3 ? 1.18 : 1.12) : 1;
  if (f.ult || f.boss.phase === "ult") return { level: 0, rate: fast };
  if (f.boss.phase === "down") {
    if (!inBeats(f)) return { level: 0.25, rate: 1 };
    return { level: f.down!.t < beatAt(f, "line") ? 0 : 1, rate: fast };
  }
  return { level: 1, rate: fast };
}

// Eyes in each pose, in stage units from his feet: [x1, y1, x2, y2], measured on the sprite sheets.
// `mirrored`: the pose has a left-facing sheet, so the x flips with him.
const EYES: Record<string, { at: [number, number, number, number]; mirrored: boolean }> = {
  idle: { at: [-10, -283, 9, -281], mirrored: false },
  cast: { at: [-14, -285, 4, -282], mirrored: false },
  replyall: { at: [-23, -281, -3, -281], mirrored: false },
  deadline: { at: [2, -281, 21, -283], mirrored: true },
  slam_windup: { at: [-39, -280, -20, -282], mirrored: true },
  slam: { at: [44, -253, 64, -247], mirrored: true },
};

export function eyePoints(anim: string, face: 1 | -1, x: number, y: number): [number, number][] {
  const e = EYES[anim] ?? EYES.idle;
  const s = e.mirrored && face < 0 ? -1 : 1;
  const [ax, ay, bx, by] = e.at;
  return [[x + s * ax, y + ay], [x + s * bx, y + by]];
}

export function drawEyes(c: CanvasRenderingContext2D, anim: string, face: 1 | -1, x: number, y: number, now: number): void {
  c.save();
  c.globalCompositeOperation = "lighter";
  const pulse = 1 + 0.12 * Math.sin(now * 7);
  for (const [ex, ey] of eyePoints(anim, face, x, y)) {
    for (const [r, a] of [[11, 0.22], [6, 0.45], [2.5, 0.95]]) {
      c.fillStyle = `rgba(255,138,24,${a})`;
      c.beginPath();
      c.arc(ex, ey, r * pulse, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

export function drawDiamonds(c: CanvasRenderingContext2D, f: Fight, compact: boolean): void {
  const gone = diamonds(f);
  if (!gone) return;
  const x = compact ? 472 : 548;
  const y = compact ? 496 : 495;
  c.save();
  gone.forEach((dark, i) => {
    const cx = x + i * 17;
    c.beginPath();
    c.moveTo(cx, y - 7);
    c.lineTo(cx + 6, y);
    c.lineTo(cx, y + 7);
    c.lineTo(cx - 6, y);
    c.closePath();
    c.fillStyle = dark ? "#2a1216" : "#ff5a46";
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = dark ? "#6b5a58" : "#ffedd1";
    c.stroke();
  });
  c.restore();
}

function bubble(c: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, ink: string): void {
  c.font = "700 17px 'JetBrains Mono', monospace";
  const w = c.measureText(text).width + 30;
  const cx = Math.max(w / 2 + 8, Math.min(W - w / 2 - 8, x));
  c.fillStyle = fill;
  c.strokeStyle = "#050508";
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(cx - w / 2, y - 18, w, 36, 14);
  c.fill();
  c.stroke();
  c.fillStyle = ink;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(text, cx, y + 1);
}

/** The phone buzzes, then he answers. Drawn whatever the sound settings are. */
export function drawBreakBubbles(c: CanvasRenderingContext2D, f: Fight): void {
  if (f.boss.phase !== "down" || !inBeats(f)) return;
  const t = f.down!.t;
  const phone = beatAt(f, "phone");
  if (t < phone) return;
  const b = f.boss;
  const x = b.x - 120;
  const y = b.y - 250;
  c.save();
  const buzzing = t < beatAt(f, "typed") && !f.setup.reducedMotion;
  const jitter = buzzing ? Math.sin(t * 90) * 3 : 0;
  c.fillStyle = "#14121f";
  c.strokeStyle = "#ffedd1";
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(Math.max(10, x - 124) + jitter, y - 20, 22, 38, 5);
  c.fill();
  c.stroke();
  bubble(c, BUBBLE_IN, x + jitter, y, "#e9e4d8", "#14121f");
  if (t >= beatAt(f, "typed")) bubble(c, BUBBLE_OUT, x + 56, y + 46, "#2f6fed", "#ffffff");
  c.restore();
}

function glowText(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number): void {
  c.save();
  c.font = `900 ${size}px 'JetBrains Mono', monospace`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.shadowColor = "#ff5a46";
  c.shadowBlur = 30;
  c.lineWidth = size / 8;
  c.strokeStyle = "#14121f";
  c.strokeText(text, x, y);
  c.fillStyle = "#ffedd1";
  c.fillText(text, x, y);
  c.restore();
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Where the giant "ON IT" is, or null while there is none. */
export function onItAt(f: Fight): { x: number; y: number; size: number } | null {
  const u = f.ult;
  if (!u) return null;
  const heldY = FLOOR - 190;
  const lowY = FLOOR - 45;
  if (u.stage === "charge") {
    const q = clamp01((u.t / ULT.chargeS - 0.35) / 0.65);
    return q > 0 ? { x: u.fromX, y: heldY, size: 16 + 48 * q } : null;
  }
  if (u.stage === "walk" || u.stage === "again") return { x: u.fromX, y: heldY, size: 64 };
  if (u.stage === "throw") {
    const p = clamp01(u.t / ULT.throwS);
    return { x: u.fromX + (u.toX - u.fromX) * p, y: heldY + (lowY - heldY) * Math.min(1, p * 2), size: 64 };
  }
  if (u.stage === "back") {
    const p = clamp01(u.t / ULT.backS);
    return { x: u.toX + (f.boss.x - u.toX) * p, y: lowY + (heldY - lowY) * p, size: 64 };
  }
  return null;
}

/** Three rings that close on the player, one per beat: the same beats without sound. */
export function rings(f: Fight): number[] {
  const u = f.ult;
  if (!u || u.stage !== "throw") return [];
  const lead = 0.3;
  return [...ULT.thuds, ULT.flashAt]
    .map((at) => (u.t - (at - lead)) / lead)
    .filter((q) => q >= 0 && q <= 1)
    .map((q) => 90 - 64 * q);
}

export function drawUltimate(c: CanvasRenderingContext2D, f: Fight): void {
  const u = f.ult;
  if (!u) return;
  c.save();
  // the player's own words fly into his hands
  if (u.stage === "charge") {
    const list = u.quotes.slice(0, ULT.maxQuotes);
    const hands = { x: u.fromX, y: FLOOR - 190 };
    list.forEach((quote, i) => {
      const start = (i / list.length) * 0.4;
      const p = clamp01((u.t / ULT.chargeS - start) / 0.55);
      if (p <= 0 || p >= 1) return;
      const side = i % 2 ? 1 : 0;
      const from = { x: side ? W - 130 : 130, y: 90 + (i % 3) * 90 };
      const e = p * p;
      const text = quote.length > 24 ? `${quote.slice(0, 23)}…` : quote;
      c.font = "700 18px 'JetBrains Mono', monospace";
      c.textAlign = "center";
      const half = c.measureText(text).width / 2 + 6;
      const x = from.x + (hands.x - from.x) * e;
      c.globalAlpha = Math.min(1, p * 4) * (1 - Math.max(0, p - 0.8) * 5);
      c.fillStyle = "#ffdbb3";
      c.shadowColor = "#ff5a46";
      c.shadowBlur = 12;
      c.fillText(text, Math.max(half, Math.min(W - half, x)), from.y + (hands.y - from.y) * e);
    });
    c.globalAlpha = 1;
    c.shadowBlur = 0;
  }
  const at = onItAt(f);
  if (at) glowText(c, ultText(f), at.x, at.y, at.size);
  if (isMuted() || f.setup.reducedMotion) {
    for (const r of rings(f)) {
      c.strokeStyle = "#ffedd1";
      c.lineWidth = 4;
      c.beginPath();
      c.arc(f.player.x, f.player.y - 32, r, 0, Math.PI * 2);
      c.stroke();
    }
  }
  if (u.stage === "walk" || u.stage === "throw" || u.stage === "again") {
    c.font = "700 20px 'JetBrains Mono', monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "rgba(5,6,14,.9)";
    c.fillRect(W / 2 - 195, 92, 390, 36);
    c.fillStyle = "#ffe7a3";
    c.fillText(ULT_HINT, W / 2, 111);
  }
  c.restore();
}

/** Everything stops and darkens behind the final attack. */
export function drawUltDim(c: CanvasRenderingContext2D, f: Fight): void {
  const u = f.ult;
  if (!u) return;
  const q = u.stage === "stop" ? clamp01(u.t / 0.5) : 1;
  c.fillStyle = `rgba(2,2,6,${0.55 * q})`;
  c.fillRect(-20, -20, W + 40, H + 40);
}

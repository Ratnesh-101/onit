// lib/boss/parryfx.ts: parry signals, impacts, SMILE bar and first-fight hint, drawn in code.
// All coordinates are logical stage units (960x540). No art files, no DOM, no globals.
// Nothing here freezes, zooms or shakes by itself: the caller reads those values.

import type { SmileState } from "./smile.ts";

export type SignalKind = "parry" | "dodge";
export type ImpactKind = "parry" | "perfect";

export const SIGNAL_LIFE = 0.3;
export const IMPACT = {
  parry: { freeze: 0.05, zoom: 0, shake: 2, sparks: 10, speed: 220, size: 7, color: "#ffffff", life: 0.25 },
  perfect: { freeze: 0.10, zoom: 0.04, shake: 4, sparks: 20, speed: 340, size: 13, color: "#ffd24a", life: 0.4 },
} as const;
export const HINT_TEXT = "Hit it at the LAST moment.";

const WORD_LIFE = 0.7;
const ZOOM_LIFE = 0.2;
const SHAKE_LIFE = 0.15;
const BLUE = "#3da9ff";
const RED = "#ff2d3d";

export interface ParryFx {
  signals: { kind: SignalKind; x: number; y: number; age: number }[];
  impacts: { kind: ImpactKind; x: number; y: number; age: number }[];
  /** Age of the latest impact, and its kind; drives zoom and shake. */
  last: { kind: ImpactKind; age: number; reducedMotion: boolean } | null;
}

export function createParryFx(): ParryFx {
  return { signals: [], impacts: [], last: null };
}

export function addSignal(fx: ParryFx, kind: SignalKind, x: number, y: number): void {
  fx.signals.push({ kind, x, y, age: 0 });
}

/** Starts sparks (and "RECEIPT!" on perfect). Returns the freeze in seconds: 0 with reduced motion. */
export function addImpact(fx: ParryFx, kind: ImpactKind, x: number, y: number, reducedMotion = false): number {
  fx.impacts.push({ kind, x, y, age: 0 });
  fx.last = { kind, age: 0, reducedMotion };
  return reducedMotion ? 0 : IMPACT[kind].freeze;
}

export function stepParryFx(fx: ParryFx, dt: number): void {
  if (!(dt > 0)) return;
  for (const s of fx.signals) s.age += dt;
  for (const i of fx.impacts) i.age += dt;
  fx.signals = fx.signals.filter((s) => s.age < SIGNAL_LIFE);
  fx.impacts = fx.impacts.filter((i) => i.age < (i.kind === "perfect" ? WORD_LIFE : IMPACT.parry.life));
  if (fx.last) fx.last.age += dt;
}

/** Scale factor for the stage: 1 means none. */
export function parryZoom(fx: ParryFx): number {
  const l = fx.last;
  if (!l || l.reducedMotion || l.age >= ZOOM_LIFE) return 1;
  return 1 + IMPACT[l.kind].zoom * (1 - l.age / ZOOM_LIFE);
}

/** Shake amplitude in stage pixels: 0 means none. */
export function parryShake(fx: ParryFx): number {
  const l = fx.last;
  if (!l || l.reducedMotion || l.age >= SHAKE_LIFE) return 0;
  return IMPACT[l.kind].shake * (1 - l.age / SHAKE_LIFE);
}

/** BLUE round flash: parry now. */
function drawRound(c: CanvasRenderingContext2D, x: number, y: number, p: number): void {
  c.globalAlpha = 1 - p;
  c.fillStyle = BLUE;
  c.beginPath();
  c.arc(x, y, 9, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = BLUE;
  c.lineWidth = 4;
  c.beginPath();
  c.arc(x, y, 14 + p * 14, 0, Math.PI * 2);
  c.stroke();
}

/** RED sharp X: dodge. Two pointed blades, so the shape differs from the round flash. */
function drawCross(c: CanvasRenderingContext2D, x: number, y: number, p: number): void {
  c.globalAlpha = 1 - p * p;
  c.fillStyle = RED;
  const r = 20;
  const t = 4;
  for (const d of [1, -1]) {
    c.beginPath();
    c.moveTo(x - r, y - r * d);
    c.lineTo(x + t, y - t * d);
    c.lineTo(x + r, y + r * d);
    c.lineTo(x - t, y + t * d);
    c.closePath();
    c.fill();
  }
}

export function drawParryFx(c: CanvasRenderingContext2D, fx: ParryFx): void {
  c.save();
  for (const s of fx.signals) (s.kind === "parry" ? drawRound : drawCross)(c, s.x, s.y, s.age / SIGNAL_LIFE);
  for (const i of fx.impacts) {
    const k = IMPACT[i.kind];
    if (i.age < k.life) {
      const p = i.age / k.life;
      c.globalAlpha = 1 - p;
      c.strokeStyle = k.color;
      c.lineWidth = i.kind === "perfect" ? 3 : 2;
      c.beginPath();
      for (let n = 0; n < k.sparks; n++) {
        const a = (n / k.sparks) * Math.PI * 2 + 0.2;
        const d = 6 + k.speed * i.age * (n % 2 ? 0.6 : 1);
        const len = k.size * (1 - p);
        c.moveTo(i.x + Math.cos(a) * d, i.y + Math.sin(a) * d);
        c.lineTo(i.x + Math.cos(a) * (d + len), i.y + Math.sin(a) * (d + len));
      }
      c.stroke();
    }
    if (i.kind === "perfect") {
      c.globalAlpha = Math.min(1, (1 - i.age / WORD_LIFE) * 2);
      c.font = "900 30px 'JetBrains Mono', monospace";
      c.textAlign = "center";
      c.lineWidth = 5;
      c.strokeStyle = "#050508";
      c.strokeText("RECEIPT!", i.x, i.y - 34);
      c.fillStyle = k.color;
      c.fillText("RECEIPT!", i.x, i.y - 34);
    }
  }
  c.restore();
}

/** SMILE bar above the boss name and HP bar (art.ts drawHud: bar x 250, w 460, y 508). */
export function drawSmileBar(c: CanvasRenderingContext2D, smile: SmileState): void {
  const x = 250, y = 480, w = 460, h = 5;
  const cracked = smile.crackTimer > 0;
  const fill = smile.max > 0 ? Math.max(0, Math.min(1, smile.value / smile.max)) : 0;
  c.save();
  c.fillStyle = "rgba(5,6,14,.8)";
  c.fillRect(x - 2, y - 2, w + 4, h + 4);
  c.fillStyle = cracked ? "#ffffff" : "#ffd24a";
  c.fillRect(x, y, w * fill, h);
  c.font = "700 9px 'JetBrains Mono', monospace";
  c.textAlign = "right";
  c.fillStyle = "#cfc6b4";
  c.fillText("SMILE", x - 8, y + h);
  if (cracked) {
    c.strokeStyle = "#050508";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x + w / 2 - 8, y - 2);
    c.lineTo(x + w / 2 + 3, y + 2);
    c.lineTo(x + w / 2 - 4, y + 4);
    c.lineTo(x + w / 2 + 7, y + h + 2);
    c.stroke();
  }
  c.restore();
}

/** First-fight hint banner near the top of the stage. */
export function drawParryHint(c: CanvasRenderingContext2D, text: string = HINT_TEXT): void {
  c.save();
  c.fillStyle = "rgba(5,6,14,.85)";
  c.fillRect(280, 150, 400, 34);
  c.strokeStyle = BLUE;
  c.lineWidth = 2;
  c.strokeRect(280, 150, 400, 34);
  c.font = "700 15px 'JetBrains Mono', monospace";
  c.textAlign = "center";
  c.fillStyle = "#f2e9d6";
  c.fillText(text, 480, 172);
  c.restore();
}

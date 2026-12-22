// Draws the film subtitles and the forging scene on the 960x540 canvas over the video.
import { WEAPONS, type Rarity } from "../contract.ts";
import { drawBlade } from "../art.ts";
import { backOut, clamp01, easeIn, easeOut, lerp, reactionFor, slamText, span } from "./timeline.ts";
import { CURSOR, FLY, bladeAt, type ForgePlan } from "./film.ts";

type Ctx = CanvasRenderingContext2D;

export function drawSubtitle(c: Ctx, text: string) {
  c.save();
  c.font = "700 24px 'JetBrains Mono', monospace";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineWidth = 5;
  c.lineJoin = "round";
  c.strokeStyle = "rgba(0,0,0,.9)";
  c.strokeText(text, 480, 492);
  c.fillStyle = "#f2e9d6";
  c.fillText(text, 480, 492);
  c.restore();
}

// Image widths from public/boss/manifest.json (2x art): a blade stands CURSOR.h tall at grow = 1.
const WIDTH: Record<Rarity, number> = { broken: 256, common: 275, rare: 294, epic: 307, legendary: 324, mythical: 348 };

function blade(c: Ctx, weapon: Rarity, grow: number) {
  const color = WEAPONS[weapon].color;
  c.save();
  c.shadowColor = color;
  c.shadowBlur = 24;
  let shown = false;
  try {
    shown = drawBlade(c, weapon, CURSOR.x, CURSOR.y, -Math.PI / 2, ((CURSOR.h * 2) / WIDTH[weapon]) * grow);
  } catch {
    // drawn below
  }
  if (!shown) {
    // art not loaded: keep the cursor
    c.fillStyle = "#fff";
    c.fillRect(CURSOR.x - 5, CURSOR.y - CURSOR.h / 2, 10, CURSOR.h);
  }
  c.restore();
}

function sparks(c: Ctx, age: number, color: string, label: string, side: -1 | 1) {
  if (age < 0) return;
  c.save();
  c.fillStyle = color;
  c.strokeStyle = color;
  c.shadowColor = color;
  c.shadowBlur = 14;
  const x = CURSOR.x + side * 34;
  const burst = 1 - clamp01(age / 0.6);
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4;
    const r = 12 + easeOut(clamp01(age / 0.6)) * (50 + (i % 4) * 18);
    c.globalAlpha = burst;
    c.fillRect(x + Math.cos(a) * r, CURSOR.y + Math.sin(a) * r, 4, 4);
  }
  c.globalAlpha = clamp01(age / 0.15);
  c.font = "700 15px 'JetBrains Mono', monospace";
  c.textAlign = side < 0 ? "right" : "left";
  c.fillText(label, CURSOR.x + side * 90, CURSOR.y);
  c.restore();
}

export function drawForge(c: Ctx, t: number, plan: ForgePlan, weapon: Rarity, calm: boolean) {
  c.fillStyle = "#000";
  c.fillRect(0, 0, 960, 540);
  const done = plan.items.filter((i) => i.done);
  const landed = done.filter((i) => t >= i.at + FLY);
  const shown = bladeAt(weapon, landed.length, done.length);
  // the film's white cursor turns into the first blade
  const born = span(t, 0.15, 0.55);
  if (born < 1) {
    c.save();
    c.globalAlpha = 1 - born;
    c.fillStyle = "#fff";
    c.fillRect(CURSOR.x - 5, CURSOR.y - CURSOR.h / 2, 10, CURSOR.h);
    c.restore();
  }
  if (born > 0) {
    const last = landed.length ? t - (landed[landed.length - 1].at + FLY) : 9;
    const pop = 1 + 0.14 * (1 - clamp01(last / 0.2));
    const size = 1 + 0.3 * (done.length ? landed.length / done.length : 0);
    c.save();
    c.globalAlpha = born;
    blade(c, shown, size * pop);
    c.restore();
  }

  c.save();
  c.font = "700 18px 'JetBrains Mono', monospace";
  c.textAlign = "center";
  c.textBaseline = "middle";
  plan.items.forEach((item, i) => {
    const age = t - item.at;
    if (age < 0) return;
    const side = i % 2 ? 1 : -1;
    const y = 90 + ((i * 79) % 320);
    if (item.done) {
      if (age >= FLY) return;
      const k = easeIn(age / FLY);
      c.globalAlpha = clamp01(age / 0.08);
      c.fillStyle = "#fff6dd";
      c.fillText(item.title, lerp(480 + side * 360, CURSOR.x, k), lerp(y, CURSOR.y, k));
    } else if (age < 0.9 && Math.floor(age * 18) % 3 !== 1) {
      c.globalAlpha = 1 - age / 0.9;
      c.fillStyle = "#77707a";
      c.fillText(item.title, 480 + side * 300, y + age * age * 40);
    }
  });
  c.restore();

  if (plan.strengthAt >= 0) sparks(c, t - plan.strengthAt, "#ff9a3c", "STRENGTH", -1);
  if (plan.foresightAt >= 0) sparks(c, t - plan.foresightAt, "#5cc8ff", "FORESIGHT", 1);

  const slam = t - plan.slamAt;
  if (slam >= 0) {
    const color = WEAPONS[weapon].color;
    c.save();
    if (!calm && slam < 0.12) {
      c.globalAlpha = 0.5 * (1 - slam / 0.12);
      c.fillStyle = color;
      c.fillRect(0, 0, 960, 540);
      c.globalAlpha = 1;
    }
    c.translate(480, 410);
    const s = lerp(3, 1, backOut(clamp01(slam / 0.16)));
    c.scale(s, s);
    c.font = "900 46px 'Bodoni Moda', Georgia, serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = color;
    c.shadowColor = color;
    c.shadowBlur = 18;
    c.fillText(slamText(weapon), 0, 0, 880);
    c.restore();
  }
  if (t >= plan.reactAt) drawSubtitle(c, reactionFor(weapon).line);
}

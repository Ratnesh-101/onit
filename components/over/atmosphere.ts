import type { MapId } from "../../lib/over/types.ts";

export type AtmosphereInput = {
  minute: number;
  mapId: MapId;
  width: number;
  height: number;
};

/** Minimal 2D canvas context subset so both CanvasRenderingContext2D and test mocks satisfy it. */
export type AtmosphereCanvas = {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
  save(): void;
  restore(): void;
};

type Rgb = { r: number; g: number; b: number };

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(c1: Rgb, c2: Rgb, t: number): Rgb {
  return {
    r: Math.round(lerp(c1.r, c2.r, t)),
    g: Math.round(lerp(c1.g, c2.g, t)),
    b: Math.round(lerp(c1.b, c2.b, t)),
  };
}

const MORNING: Rgb = { r: 255, g: 244, b: 204 };
const GOLDEN: Rgb = { r: 255, g: 156, b: 64 };
const NIGHT: Rgb = { r: 38, g: 20, b: 78 };

function computeTint(minute: number): { color: Rgb; alpha: number } {
  const m = clamp(minute, 0, 1440);

  // Morning (bright, subtle warm sheen) -> transitions toward golden hour after 15:00 (900)
  if (m < 900) {
    return { color: MORNING, alpha: 0.05 };
  }
  // 15:00 (900) -> 16:30 (990): ramp into golden hour
  if (m < 990) {
    const t = (m - 900) / 90;
    return {
      color: lerpRgb(MORNING, GOLDEN, t),
      alpha: lerp(0.05, 0.22, t),
    };
  }
  // 16:30 (990) -> 17:30 (1050): hold golden hour
  if (m < 1050) {
    return { color: GOLDEN, alpha: 0.22 };
  }
  // 17:30 (1050) -> 19:00 (1140): golden hour into purple night
  if (m < 1140) {
    const t = (m - 1050) / 90;
    return {
      color: lerpRgb(GOLDEN, NIGHT, t),
      alpha: lerp(0.22, 0.36, t),
    };
  }
  // 19:00+ (1140+): purple night, capped at 0.36 so sprites and text stay readable
  return { color: NIGHT, alpha: 0.36 };
}

const LAMP_SPOTS: ReadonlyArray<{ rx: number; ry: number }> = [
  { rx: 0.18, ry: 0.26 },
  { rx: 0.5, ry: 0.24 },
  { rx: 0.82, ry: 0.26 },
  { rx: 0.28, ry: 0.72 },
  { rx: 0.72, ry: 0.72 },
];

const WINDOW_SPOTS: ReadonlyArray<{ rx: number; ry: number }> = [
  { rx: 0.12, ry: 0.14 },
  { rx: 0.16, ry: 0.14 },
  { rx: 0.44, ry: 0.12 },
  { rx: 0.48, ry: 0.12 },
  { rx: 0.84, ry: 0.14 },
  { rx: 0.88, ry: 0.14 },
];

/**
 * Draw time-of-day lighting and campus night lights over the viewport.
 * Pure function of its inputs plus a time-based flicker.
 */
export function drawAtmosphere(ctx: AtmosphereCanvas, input: AtmosphereInput): void {
  if (!ctx || !input) return;
  const { width, height, mapId } = input;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return;
  }

  const minute = Number.isFinite(input.minute) ? input.minute : 540;
  const { color, alpha } = computeTint(minute);
  const indoors = mapId !== "campus";
  const tintAlpha = indoors ? alpha * 0.45 : alpha;

  ctx.save();
  try {
    ctx.globalAlpha = tintAlpha;
    ctx.fillStyle = `rgb(${color.r}, ${color.g}, ${color.b})`;
    ctx.fillRect(0, 0, width, height);

    // Campus lit windows and glowing street lamps in the evening/night (18:30+)
    if (!indoors && minute >= 1110) {
      const nightStrength = clamp((minute - 1110) / 60, 0, 1);
      const now = Date.now();

      for (let i = 0; i < LAMP_SPOTS.length; i++) {
        const spot = LAMP_SPOTS[i];
        const flicker = 0.86 + 0.14 * nightStrength * Math.sin(now * 0.005 + i * 1.9) + (1 - nightStrength) * 0.14;
        const cx = Math.round(spot.rx * width);
        const cy = Math.round(spot.ry * height);

        ctx.globalAlpha = 0.24 * nightStrength * flicker;
        ctx.fillStyle = "#ffcf70";
        ctx.beginPath();
        ctx.arc(cx, cy, 34, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.46 * nightStrength * flicker;
        ctx.fillStyle = "#ffe9a6";
        ctx.beginPath();
        ctx.arc(cx, cy, 10, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = 0; i < WINDOW_SPOTS.length; i++) {
        const win = WINDOW_SPOTS[i];
        const flicker = 0.9 + 0.1 * Math.sin(now * 0.003 + i * 2.3);
        const wx = Math.round(win.rx * width);
        const wy = Math.round(win.ry * height);

        ctx.globalAlpha = 0.26 * nightStrength * flicker;
        ctx.fillStyle = "#ffb84d";
        ctx.fillRect(wx - 4, wy - 4, 18, 16);

        ctx.globalAlpha = 0.78 * nightStrength * flicker;
        ctx.fillStyle = "#ffe58f";
        ctx.fillRect(wx, wy, 10, 8);
      }
    }
  } finally {
    ctx.restore();
  }
}

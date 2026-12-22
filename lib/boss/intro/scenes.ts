// Canvas drawing for the boss introduction. 960x540 logical. drawIntro is a pure function of time.
import { WEAPONS } from "../contract.ts";
import type { FightSetup } from "../contract.ts";
import {
  T, LAMPS, TAPS, FLIGHT, span, lerp, clamp01, easeIn, easeOut, easeInOut, backOut,
  lampTime, trueLine, reactionFor, slamText, shakeAt, type Forge,
} from "./timeline.ts";

type C = CanvasRenderingContext2D;
export type Scene = { setup: FightSetup; forge: Forge[]; food: 0 | 1 | 2; strength: 0 | 1 | 2; lies: number; calm: boolean };

const W = 960;
const H = 540;
const FLOOR = 440;
const FONT = 'ui-monospace, Consolas, "Courier New", monospace';
const SKIN = "#f2c59f";
const HAIR = "#1e293b";
const HOODIE = "#34d399";

function box(c: C, x: number, y: number, w: number, h: number, color: string): void {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}

function disc(c: C, x: number, y: number, rx: number, ry: number, color: string): void {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
  c.fill();
}

function round(c: C, x: number, y: number, w: number, h: number, r: number, color: string): void {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}

function text(c: C, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "center", max?: number): void {
  c.font = `bold ${size}px ${FONT}`;
  c.textAlign = align;
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.fillText(s, x, y, max);
}

/** The single light source: warm pool with darkness everywhere else. */
function light(c: C, x: number, y: number, r: number, dark: number): void {
  const g = c.createRadialGradient(x, y, r * 0.12, x, y, r);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${dark})`);
  c.fillStyle = g;
  c.fillRect(-40, -40, W + 80, H + 80);
}

// ---------------------------------------------------------------- 0-2 top-down

function topDown(c: C, t: number): void {
  box(c, 0, 0, W, H, "#1b1a26");
  for (let y = 0; y < H; y += 48)
    for (let x = 0; x < W; x += 48) box(c, x + 1, y + 1, 46, 46, (x + y) % 96 ? "#211f2e" : "#242233");
  box(c, 0, 150, W, 30, "#3c3547");
  box(c, 0, 410, W, 30, "#3c3547");
  // lamps go out one by one, far end first, walking toward the player on the left
  for (let i = 0; i < LAMPS; i++) {
    const x = 890 - i * 108;
    const on = t < lampTime(i);
    if (on) {
      const g = c.createRadialGradient(x, 295, 6, x, 295, 95);
      g.addColorStop(0, "rgba(255,214,130,0.55)");
      g.addColorStop(1, "rgba(255,214,130,0)");
      c.fillStyle = g;
      c.fillRect(x - 95, 200, 190, 190);
    }
    disc(c, x, 205, 11, 11, on ? "#ffe2a0" : "#3a3846");
  }
  // the player, seen from above
  const px = 130;
  disc(c, px, 326, 26, 9, "rgba(0,0,0,0.5)");
  box(c, px - 20, 280, 40, 34, HOODIE);
  box(c, px - 14, 260, 28, 22, SKIN);
  box(c, px - 20, 250, 40, 18, HAIR);
  box(c, px - 7, 270, 4, 6, "#0f172a");
  box(c, px + 5, 270, 4, 6, "#0f172a");
  box(c, px - 14, 314, 10, 12, "#222a3a");
  box(c, px + 4, 314, 10, 12, "#222a3a");
  if (t > T.lampsTo) box(c, 0, 0, W, H, `rgba(0,0,0,${0.45 * span(t, T.lampsTo, T.fold)})`);
  const a = span(t, 0.05, 0.3);
  c.globalAlpha = a;
  text(c, "9:00 PM", W / 2, 80, 64, "#f4f4f6");
  c.globalAlpha = 1;
  for (let i = 0; i < T.buzz.length; i++) {
    const k = span(t, T.buzz[i], T.buzz[i] + 0.3);
    if (k > 0 && k < 1) text(c, "bzz", px + 50 + i * 26, 240 - i * 22 - k * 14, 24, "#ffffff");
  }
}

// ---------------------------------------------------------------- 2-7 corridor

function person(c: C, x: number, y: number, stride: number, color: string, rim: string): void {
  const s = Math.sin(stride);
  c.lineCap = "round";
  c.lineWidth = 11;
  c.strokeStyle = color;
  c.beginPath();
  c.moveTo(x, y - 34); c.lineTo(x + s * 17, y);
  c.moveTo(x, y - 34); c.lineTo(x - s * 17, y);
  c.stroke();
  round(c, x - 15, y - 76, 30, 46, 12, color);
  disc(c, x + 3, y - 92, 16, 16, color);
  disc(c, x - 1, y - 101, 19, 11, color);
  // rim light from the one source, to the right
  c.strokeStyle = rim;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x + 3, y - 92, 16, -1.0, 1.1);
  c.moveTo(x + 15, y - 68); c.lineTo(x + 15, y - 36);
  c.stroke();
}

function ghost(c: C, x: number, y: number, t: number, i: number, quote: string, alpha: number): void {
  const bob = Math.sin(t * 17 + i * 2) * 5;
  c.save();
  c.globalAlpha = alpha * (0.62 + Math.sin(t * 9 + i) * 0.12);
  c.translate(x, y + bob);
  c.rotate(0.14); // leaning into the run
  disc(c, 0, -52, 17, 17, "#cfe6ff");
  c.fillStyle = "#cfe6ff";
  c.beginPath();
  c.moveTo(-17, -52); c.lineTo(17, -52); c.lineTo(10, -4); c.lineTo(2, -16); c.lineTo(-8, -2); c.lineTo(-30, -12);
  c.fill();
  disc(c, -7, -55, 4, 6, "#0b0b12"); // looking back, scared
  disc(c, 5, -55, 4, 6, "#0b0b12");
  disc(c, -1, -44, 3, 4, "#0b0b12");
  round(c, 12, -36, 18, 11, 2, "#ffffff"); // phone
  c.restore();
  if (quote) {
    c.globalAlpha = alpha * 0.75;
    text(c, quote.length > 26 ? `${quote.slice(0, 25)}…` : quote, x, y - 92 - i * 24 + bob, 17, "#cfe6ff");
    c.globalAlpha = 1;
  }
}

function corridor(c: C, t: number, s: Scene, rise: number): void {
  const walked = easeInOut(span(t, T.walk, T.chair)) * 420;
  const doorX = 850 - walked * 0.6;
  box(c, 0, 0, W, H, "#050507");
  c.save();
  c.translate(0, FLOOR);
  c.scale(1, Math.max(0.001, rise)); // the walls stand up out of the floor line
  c.translate(0, -FLOOR);
  box(c, 0, 90, W, FLOOR - 90, "#1f1d2c");
  for (let x = -((walked * 1) % 160); x < W; x += 160) box(c, x, 90, 6, FLOOR - 90, "#0b0a10");
  box(c, 0, 90, W, 8, "#2a2738");
  // the one lit door
  const open = 0.22 + 0.78 * easeOut(span(t, T.chair - 0.6, T.chair)); // ajar, then opens
  box(c, doorX - 8, 242, 116, 198, "#3a2c1c");
  box(c, doorX, 250, 100, 190, "#ffd98a");
  box(c, doorX, 250, 100 * (1 - open * 0.85), 190, "#6b4a28");
  disc(c, doorX + 82 * (1 - open * 0.85), 348, 4, 4, "#ffe9bd");
  c.restore();
  box(c, 0, FLOOR, W, H - FLOOR, "#08070b");
  box(c, 0, FLOOR, W, 3, "#4a4458");
  const spill = c.createLinearGradient(doorX - 320, 0, doorX + 60, 0);
  spill.addColorStop(0, "rgba(255,217,138,0)");
  spill.addColorStop(1, `rgba(255,217,138,${0.3 * rise})`);
  c.fillStyle = spill;
  c.beginPath();
  c.moveTo(doorX, FLOOR); c.lineTo(doorX + 100, FLOOR); c.lineTo(doorX - 120, H); c.lineTo(doorX - 380, H);
  c.fill();
  light(c, doorX + 40, 340, 760, 0.7);
  // writing on the wall: one "on it" per keystroke
  for (let i = 0; i < TAPS.length; i++) {
    if (t < TAPS[i]) continue;
    const x = 300 + ((i * 137) % 790) - walked * 0.9 + (i % 3) * 20;
    const y = 135 + ((i * 89) % 150);
    const k = span(t, TAPS[i], TAPS[i] + 0.12);
    c.globalAlpha = 0.55 + 0.45 * (1 - span(t, TAPS[i], TAPS[i] + 0.9));
    text(c, "on it 👍", x, y, Math.round(lerp(38, 24, easeOut(k))), "#e9e6da");
    c.globalAlpha = 1;
  }

  const px = lerp(130, 250, span(t, T.walk, T.chair)) + Math.max(0, walked - 300) * 0.6;
  const walking = t >= T.walk && t < T.chair;
  person(c, px, FLOOR, walking ? (t - T.walk) * 7.5 : 0, "#000000", "#ffd98a");

  const quotes = s.setup.lies.slice(0, 3).map((l) => l.quote);
  const flee = easeIn(span(t, T.walk + 1.9, T.chair - 0.1));
  const fade = span(t, T.walk, T.walk + 0.35) * (1 - span(t, T.chair - 0.4, T.chair - 0.05));
  if (fade > 0)
    for (let i = 0; i < 3; i++) {
      const x = lerp(px + 30, 450 + i * 130, easeOut(span(t, T.walk, T.walk + 0.9))) + flee * 560;
      ghost(c, x, FLOOR - 6, t, i, quotes[i] ?? "typing…", fade);
    }
}

// ---------------------------------------------------------------- his face and suit

/** The player's own face. The mouth is one fixed curve: it never moves. */
function face(c: C, x: number, y: number, r: number, smile: boolean): void {
  disc(c, x, y, r * 0.86, r, SKIN);
  // one hard light from above-left: the other half falls into shadow
  c.save();
  c.beginPath();
  c.ellipse(x, y, r * 0.86, r, 0, 0, Math.PI * 2);
  c.clip();
  box(c, x + r * 0.12, y - r, r, r * 2, "rgba(20,8,30,0.45)");
  c.restore();
  // hair
  c.fillStyle = HAIR;
  c.beginPath();
  c.moveTo(x - r * 0.96, y - r * 0.1);
  c.quadraticCurveTo(x - r * 1.1, y - r * 1.35, x, y - r * 1.2);
  c.quadraticCurveTo(x + r * 1.15, y - r * 1.3, x + r * 0.94, y - r * 0.1);
  c.lineTo(x + r * 0.6, y - r * 0.55);
  c.lineTo(x + r * 0.2, y - r * 0.42);
  c.lineTo(x - r * 0.15, y - r * 0.66);
  c.lineTo(x - r * 0.7, y - r * 0.45);
  c.closePath();
  c.fill();
  for (const side of [-1, 1]) {
    disc(c, x + side * r * 0.34, y - r * 0.1, r * 0.11, r * 0.15, "#0f172a");
    disc(c, x + side * r * 0.34 - r * 0.04, y - r * 0.15, r * 0.028, r * 0.028, "#ffffff");
  }
  c.strokeStyle = "#3b1420";
  c.lineWidth = Math.max(2, r * 0.07);
  c.lineCap = "round";
  c.beginPath();
  if (smile) {
    c.moveTo(x - r * 0.46, y + r * 0.34);
    c.quadraticCurveTo(x, y + r * 0.82, x + r * 0.46, y + r * 0.34);
  } else {
    c.moveTo(x - r * 0.3, y + r * 0.52);
    c.lineTo(x + r * 0.3, y + r * 0.52);
  }
  c.stroke();
}

function bubble(c: C, x: number, y: number, w: number, color: string, label: boolean): void {
  round(c, x - w / 2, y - 13, w, 26, 12, color);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x - w / 4, y + 11); c.lineTo(x - w / 2 - 3, y + 19); c.lineTo(x - w / 8, y + 13);
  c.fill();
  if (label) text(c, "on it", x, y + 1, 13, "#dfe3f0");
}

/** Standing figure, feet at (x, y). `suit` 0..1 is how much of the bubble suit has landed. */
function yesMan(c: C, x: number, y: number, scale: number, suit: number, smile: boolean, button: number): void {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  box(c, -44, -130, 34, 130, "#0a0a10");
  box(c, 10, -130, 34, 130, "#0a0a10");
  c.fillStyle = "#101019";
  c.beginPath();
  c.moveTo(-88, -285); c.lineTo(88, -285); c.lineTo(56, -115); c.lineTo(-56, -115);
  c.fill();
  c.fillStyle = "#e9e6da"; // shirt wedge
  c.beginPath();
  c.moveTo(-26, -285); c.lineTo(26, -285); c.lineTo(0, -185);
  c.fill();
  // the suit: chat bubbles flying in and wrapping round
  for (let i = 0; i < 44; i++) {
    const k = easeOut(clamp01(suit * 1.6 - (i / 44) * 0.6));
    if (k <= 0) continue;
    const side = i % 2 ? 1 : -1;
    const row = Math.floor(i / 4);
    const tx = side * (24 + (i % 4 > 1 ? 34 : 4) + (10 - row) * 1.6);
    const ty = -276 + row * 16;
    const ang = i * 2.4;
    bubble(c, lerp(tx + Math.cos(ang) * 420, tx, k), lerp(ty + Math.sin(ang) * 320, ty, k), 46,
      i % 3 ? "#2b2f45" : "#3a405c", i % 5 === 0);
  }
  for (const side of [-1, 1]) {
    c.strokeStyle = "#23263a";
    c.lineWidth = 28;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(side * 82, -270); c.lineTo(side * 100, -150);
    c.stroke();
    disc(c, side * 101, -135, 13, 17, SKIN);
  }
  if (button > 0) {
    disc(c, 0, -172, 8 * backOut(button), 8 * backOut(button), "#f4f4f6");
    if (button < 1) {
      c.strokeStyle = `rgba(255,255,255,${1 - button})`;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, -172, 8 + button * 40, 0, Math.PI * 2);
      c.stroke();
    }
  }
  box(c, -14, -305, 28, 24, "#c99f80");
  face(c, 0, -345, 52, smile);
  c.restore();
}

// ---------------------------------------------------------------- 7-14 the chair

function chairBack(c: C, x: number, w: number): void {
  round(c, x - w / 2, 210, w, 190, 34, "#07060a");
  c.strokeStyle = "#ffd98a";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(x - w / 2 + 26, 211);
  c.lineTo(x + w / 2 - 26, 211);
  c.stroke();
}

function room(c: C, t: number, s: Scene): void {
  box(c, 0, 0, W, H, "#0d0b12");
  box(c, 0, FLOOR, W, H - FLOOR, "#07060a");
  box(c, 0, FLOOR, W, 2, "#3a3448");
  const cone = c.createLinearGradient(0, 0, 0, FLOOR);
  cone.addColorStop(0, "rgba(255,217,138,0.34)");
  cone.addColorStop(1, "rgba(255,217,138,0.04)");
  c.fillStyle = cone;
  c.beginPath();
  c.moveTo(450, 0); c.lineTo(510, 0); c.lineTo(700, FLOOR); c.lineTo(260, FLOOR);
  c.fill();
  disc(c, 480, FLOOR + 8, 220, 20, "rgba(255,217,138,0.14)");

  const turn = easeInOut(span(t, T.turn, T.faced));
  const stand = span(t, T.stand, T.stand + 1);
  const front = turn > 0.5;
  // chair base
  box(c, 472, 398, 16, 30, "#050408");
  box(c, 420, 424, 120, 9, "#050408");

  if (!front) {
    // back of his head above the chair: the same hair as yours
    disc(c, 480, 200, 38 * (1 - turn), 34, HAIR);
    chairBack(c, 480, 170 * Math.cos(turn * Math.PI));
  } else {
    const open = -Math.cos(turn * Math.PI); // 0..1 as the chair comes round
    round(c, 480 - 85 * open, 210, 170 * open, 190, 34, "#1c1826");
    if (stand === 0) {
      c.save();
      c.translate(480, 0);
      c.scale(open, 1);
      // seated: torso, knees, face
      round(c, -62, 262, 124, 122, 34, HOODIE);
      box(c, -62, 366, 46, 62, "#222a3a");
      box(c, 16, 366, 46, 62, "#222a3a");
      face(c, 0, 218, 56, true);
      c.restore();
    } else {
      // he stands, and keeps standing
      const tall = easeInOut(stand);
      const overshoot = span(t, T.stand + 0.5, T.crack);
      const smile = !(reactionFor(s.setup.weapon).drop && t >= T.react && t < T.react + 0.22);
      yesMan(c, 480, FLOOR, lerp(0.72, 1.08, tall) + 0.08 * overshoot, span(t, T.stand + 0.1, T.snap), smile,
        span(t, T.snap, T.snap + 0.25));
    }
  }
  light(c, 480, 190, 520, 0.88);
}

function caption(c: C, t: number, from: number, to: number, line: string, y: number, cx = W / 2): void {
  if (t < from || t >= to) return;
  const n = Math.ceil(line.length * span(t, from, from + Math.min(0.9, line.length * 0.03, (to - from) * 0.35)));
  c.font = `bold 26px ${FONT}`;
  const w = c.measureText(line).width;
  box(c, cx - w / 2 - 18, y - 24, w + 36, 48, "rgba(0,0,0,0.85)");
  text(c, line.slice(0, n), cx - w / 2, y, 26, "#f4f4f6", "left");
}

// ---------------------------------------------------------------- 14-18.5 forging and reaction

function cracks(c: C, x: number, y: number, k: number, n: number): void {
  c.strokeStyle = "#e8f4ff";
  c.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    let px = x + ((i * 17) % 21) - 10;
    let py = y + ((i * 29) % 31) - 15;
    const a = i * 2.39 + 0.6;
    c.beginPath();
    c.moveTo(px, py);
    for (let j = 1; j <= 4; j++) {
      px += Math.cos(a + (j % 2 ? 0.5 : -0.4)) * 17 * k;
      py += Math.sin(a + (j % 2 ? 0.5 : -0.4)) * 22 * k;
      c.lineTo(px, py);
    }
    c.stroke();
  }
}

const CUR_X = 300;

function forging(c: C, t: number, s: Scene): void {
  const spec = WEAPONS[s.setup.weapon];
  const locked = t >= T.slam;
  const color = locked ? spec.color : "#f4f4f6";
  box(c, 0, 0, W, H, "#040406");
  const zoom = lerp(0.9, 1, span(t, T.crack, T.slam));
  const smile = !(reactionFor(s.setup.weapon).drop && t >= T.react && t < T.react + 0.22);
  const laugh = reactionFor(s.setup.weapon).laugh && t >= T.react;
  c.globalAlpha = 0.6 + 0.4 * span(t, T.react - 0.2, T.react);
  yesMan(c, 720, 545 + (laugh ? Math.abs(Math.sin((t - T.react) * 12.6)) * -9 : 0), 1.12 * zoom, 1, smile, 1);
  c.globalAlpha = 1;

  // your phone, cracking
  round(c, CUR_X - 55, 330, 110, 180, 14, "#1d1f2b");
  round(c, CUR_X - 47, 342, 94, 156, 6, "#0a1420");
  cracks(c, CUR_X, 420, easeOut(span(t, T.crack, T.crack + 0.25)), 5 + s.setup.cracks * 2);

  // the cursor rises out of it
  const up = easeOut(span(t, T.crack + 0.2, T.fly + 0.4));
  const cy = lerp(420, 220, up);
  const done = s.forge.filter((f) => f.done && t >= f.at + FLIGHT).length;
  const h = 70 + done * 9 + (locked ? 30 * backOut(span(t, T.slam, T.slam + 0.3)) : 0);
  const g = c.createRadialGradient(CUR_X, cy, 4, CUR_X, cy, h * 1.7);
  g.addColorStop(0, `${color}88`);
  g.addColorStop(1, `${color}00`);
  c.fillStyle = g;
  c.fillRect(CUR_X - h * 2, cy - h * 2, h * 4, h * 4);
  if (locked || Math.floor(t * 4) % 2 === 0 || t > T.fly) box(c, CUR_X - 7, cy - h / 2, 14, h, color);

  s.forge.forEach((f, i) => {
    const age = t - f.at;
    if (age < 0) return;
    const fromX = i % 2 ? 80 : 520;
    const fromY = 50 + ((i * 97) % 300);
    if (f.done) {
      const k = easeIn(clamp01(age / FLIGHT));
      if (k < 1) text(c, `✓ ${f.title}`, lerp(fromX, CUR_X, k), lerp(fromY, cy, k), Math.round(lerp(22, 10, k)), "#f4f4f6", "center", 330);
      else if (age < FLIGHT + 0.15) disc(c, CUR_X, cy, 30, 30, "rgba(255,255,255,0.5)");
    } else if (age < 0.7 && Math.floor(age * 22) % 3 !== 0) {
      c.globalAlpha = 1 - age / 0.7;
      text(c, f.title, lerp(fromX, CUR_X, age * 0.3), lerp(fromY, cy, age * 0.3) + age * age * 90, 20, "#6d6d78", "center", 330);
      c.globalAlpha = 1;
    }
  });

  if (locked) {
    const k = easeIn(span(t, T.slam, T.slam + 0.14));
    const label = slamText(s.setup.weapon);
    c.save();
    c.translate(W / 2, 48);
    c.scale(lerp(3, 1, k), lerp(3, 1, k));
    box(c, -W / 2, -32, W, 64, "rgba(0,0,0,0.85)");
    box(c, -W / 2, -32, W, 3, color);
    box(c, -W / 2, 29, W, 3, color);
    text(c, label, 0, 0, 46, color, "center", W - 60);
    c.restore();
    if (t < T.slam + 0.12 && !s.calm) {
      c.globalAlpha = 0.5 * (1 - span(t, T.slam, T.slam + 0.12));
      box(c, -40, -40, W + 80, H + 80, color);
      c.globalAlpha = 1;
    }
  }
  const r = reactionFor(s.setup.weapon);
  if (r.laugh) {
    for (let i = 0; i < 3; i++)
      if (t >= T.react + i * 0.25) text(c, "HA", 590 + i * 130, 190 - (i % 2) * 30, 34 + i * 6, "#f4f4f6");
  } else caption(c, t, T.react, T.black, r.line, 505, 700);
}

// ---------------------------------------------------------------- title

function title(c: C, t: number, s: Scene): void {
  box(c, -40, -40, W + 80, H + 80, "#000000");
  if (t < T.title) return;
  const k = easeOut(span(t, T.title, T.title + 0.18));
  c.save();
  c.translate(W / 2, 244);
  c.scale(lerp(1.35, 1, k), lerp(1.35, 1, k));
  text(c, "THE YES-MAN", 0, 0, 84, "#f4f4f6");
  c.restore();
  box(c, W / 2 - 260 * k, 306, 520 * k, 3, WEAPONS[s.setup.weapon].color);
  c.globalAlpha = span(t, T.title + 0.1, T.title + 0.35);
  text(c, "made of every promise you didn't mean", W / 2, 344, 24, "#b9b9c4");
  c.globalAlpha = 1;
}

export function drawIntro(c: C, t: number, s: Scene): void {
  c.save();
  box(c, 0, 0, W, H, "#000000");
  const sh = s.calm ? 0 : shakeAt(t);
  c.translate(Math.sin(t * 113) * sh, Math.cos(t * 89) * sh * 0.6);

  if (t < T.fold) topDown(c, t);
  else if (t < T.walk) {
    // the top-down plane tips over flat into the floor line, then the walls stand up
    const flat = easeInOut(span(t, T.fold, T.fold + 1.1));
    if (flat < 1) {
      c.save();
      c.translate(0, lerp(H / 2, FLOOR, flat));
      c.transform(1, 0, 0, Math.max(0.006, 1 - flat), 0, 0);
      c.translate(0, -H / 2);
      topDown(c, T.fold);
      c.restore();
      box(c, 0, 0, W, H, `rgba(0,0,0,${flat * 0.7})`);
      box(c, 0, lerp(H, FLOOR, flat), W, 3, `rgba(255,255,255,${flat * 0.6})`);
    } else corridor(c, t, s, backOut(span(t, T.fold + 1.1, T.walk - 0.1)));
  } else if (t < T.chair) corridor(c, t, s, 1);
  else if (t < T.crack) {
    // camera: slow push on the chair, hard push on the face, pull back as he rises
    const zoom = 1 + 0.08 * span(t, T.chair, T.turn) + 0.62 * easeInOut(span(t, T.turn, T.truth))
      + 0.06 * span(t, T.truth, T.stand) - 0.76 * easeInOut(span(t, T.stand, T.stand + 0.8));
    const focusY = lerp(270, 225, easeInOut(span(t, T.turn, T.truth)) * (1 - easeInOut(span(t, T.stand, T.stand + 0.8))));
    c.save();
    c.translate(W / 2, H / 2);
    c.scale(zoom, zoom);
    c.translate(-W / 2, -focusY);
    room(c, t, s);
    c.restore();
    caption(c, t, T.line, T.turn, "You're late. I already told them yes.", 480);
    caption(c, t, T.truth + 0.1, T.stand, trueLine(s.food, s.strength, s.lies), 480);
  } else if (t < T.black) forging(c, t, s);
  else title(c, t, s);
  c.restore();
}

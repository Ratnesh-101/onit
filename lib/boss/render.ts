// lib/boss/render.ts: art owner. Dark hand-drawn arena, one lamp, ink lines with a stable wobble.
// Plain shapes first; the look is layered in place. Exports: draw, noteEvents, setFinale.
import { ARENA, BOSS, P, WEAPONS } from "./contract.ts";
import type { Attack, Fight, FightEvent, Hazard, Rect } from "./contract.ts";

type Finale = "kneel" | "slash" | "silence" | "drop" | null;
type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number };

const W = 960;
const H = 540;
const INK = "#e9e4d8";
const BG = "#050508";
const PLATE = "#16161e";
const GLOW: Record<string, number> = { mythical: 24, legendary: 18, epic: 14, rare: 10, common: 4, broken: 0 };
const LENGTH: Record<string, number> = { mythical: 46, legendary: 42, epic: 38, rare: 34, common: 30, broken: 26 };
const BUBBLE_TEXT: Record<Attack, string> = { thumb: "on it", excuses: "the printer", deadline: "EOD", notify: "ping", replyall: "reply all" };

let parts: Particle[] = [];
let shake = 0;
let lastNow = -1;
let finale: Finale = null;
let flash = 0;

export function setFinale(stage: Finale): void {
  finale = stage;
  if (stage === "slash") flash = 1;
}

// Stable pseudo-random in -1..1: the ink wobbles the same way every frame.
function wob(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

function edge(x1: number, y1: number, x2: number, y2: number): [number, number][] {
  const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 40));
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) out.push([x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
  return out;
}

function rectPts(r: Rect): [number, number][] {
  return [
    ...edge(r.x, r.y, r.x + r.w, r.y),
    ...edge(r.x + r.w, r.y, r.x + r.w, r.y + r.h),
    ...edge(r.x + r.w, r.y + r.h, r.x, r.y + r.h),
    ...edge(r.x, r.y + r.h, r.x, r.y),
  ];
}

function inkPath(ctx: CanvasRenderingContext2D, pts: [number, number][], seed: number, amp: number, close: boolean): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const jx = x + wob(seed, i) * amp;
    const jy = y + wob(seed + 3, i) * amp;
    if (i === 0) ctx.moveTo(jx, jy);
    else ctx.lineTo(jx, jy);
  });
  if (close) ctx.closePath();
}

function ink(ctx: CanvasRenderingContext2D, r: Rect, seed: number, fill: string | null, stroke: string, lw: number): void {
  inkPath(ctx, rectPts(r), seed, 1.6, true);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, seed: number, lw = 3, color = INK): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  inkPath(ctx, edge(x1, y1, x2, y2), seed, 1.2, false);
  ctx.stroke();
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function burst(x: number, y: number, color: string, n: number, speed = 260): void {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.3 + Math.random() * 0.7);
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 120, life: 0.5 + Math.random() * 0.4, max: 0.9, color, size: 2 + Math.random() * 2 });
  }
  if (parts.length > 400) parts.splice(0, parts.length - 400);
}

// Called by the component before it clears f.events: particles and screen shake.
export function noteEvents(events: FightEvent[], f: Fight): void {
  const pc = { x: f.player.x, y: f.player.y - 24 };
  const bc = { x: f.boss.x, y: f.boss.y - 110 };
  const wc = WEAPONS[f.setup.weapon].color;
  for (const e of events) {
    switch (e.type) {
      case "jump": burst(f.player.x, f.player.y, "#6b6b78", 5, 80); break;
      case "dash": burst(pc.x, pc.y, wc, 6, 140); break;
      case "slash": burst(pc.x + f.player.face * 14, pc.y + 2, wc, 4, 120); break;
      case "hit": burst(bc.x, bc.y, wc, 14); shake = Math.max(shake, 4); break;
      case "hurt": burst(pc.x, pc.y, "#ff5a5a", 18); shake = Math.max(shake, 10); break;
      case "chai": burst(pc.x, pc.y, "#ffb86b", 10, 90); break;
      case "wave": burst(f.player.x, f.player.y, "#ffd9a0", 10); shake = Math.max(shake, 5); break;
      case "reflect": burst(bc.x, bc.y, "#a86bff", 10); break;
      case "win": burst(bc.x, bc.y, "#ffffff", 40); shake = Math.max(shake, 6); break;
      case "death": burst(pc.x, pc.y, "#ff5a5a", 30); shake = Math.max(shake, 12); break;
      case "shatter": burst(bc.x, bc.y, "#ffffff", 30); shake = Math.max(shake, 8); break;
      default: break;
    }
  }
}

function drawFloor(ctx: CanvasRenderingContext2D): void {
  const fy = ARENA.floorY;
  ctx.fillStyle = PLATE;
  ctx.fillRect(0, fy, W, H - fy);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, fy, W, H - fy);
  ctx.clip();
  ctx.strokeStyle = "#2a2a36";
  ctx.lineWidth = 1.2;
  for (let x = -40; x < W + 40; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, fy + 4);
    ctx.lineTo(x + 18, H);
    ctx.stroke();
  }
  ctx.restore();
  line(ctx, 0, fy, W, fy, 11, 3);
}

function drawPlatforms(ctx: CanvasRenderingContext2D): void {
  ARENA.platforms.forEach((pl, i) => {
    const r: Rect = { x: pl.x, y: pl.y, w: pl.w, h: pl.h };
    ink(ctx, r, 40 + i * 9, PLATE, INK, 2.5);
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y + r.h, r.w, 10);
    ctx.clip();
    ctx.strokeStyle = "#2a2a36";
    ctx.lineWidth = 1;
    for (let x = r.x - 10; x < r.x + r.w + 10; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, r.y + r.h);
      ctx.lineTo(x + 8, r.y + r.h + 10);
      ctx.stroke();
    }
    ctx.restore();
  });
}

function drawHazard(ctx: CanvasRenderingContext2D, h: Hazard, now: number): void {
  const r = h.rect;
  const warning = h.warn > 0;
  ctx.save();
  if (warning) {
    ctx.globalAlpha = 0.35 + 0.25 * Math.sin(now * 16);
    ctx.setLineDash([8, 6]);
  }
  switch (h.kind) {
    case "shockwave":
      ink(ctx, r, h.id, "rgba(255,217,160,0.5)", "#ffd9a0", 2);
      break;
    case "excuse": {
      const col = h.reflected ? "#a86bff" : INK;
      ink(ctx, r, h.id, "#17141c", col, 2);
      ctx.fillStyle = col;
      ctx.font = "14px monospace";
      ctx.fillText(h.text ?? "...", r.x + 8, r.y + r.h / 2 + 5);
      break;
    }
    case "hand": // the clock hand that sweeps the arena
      ink(ctx, r, h.id, "#2a2a34", INK, 3);
      break;
    case "column":
      ink(ctx, r, h.id, "#1b1b24", INK, 2);
      ctx.fillStyle = INK;
      ctx.font = "bold 18px monospace";
      ctx.fillText("!", r.x + r.w / 2 - 4, r.y + 22);
      break;
    case "slam": // the thumb slam
      ink(ctx, r, h.id, "#2a1f1f", "#d9a0a0", 3);
      ctx.fillStyle = "#d9a0a0";
      ctx.beginPath();
      ctx.ellipse(r.x + r.w / 2, r.y + 14, r.w / 3, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    default:
      break;
  }
  ctx.restore();
}

function drawWaves(ctx: CanvasRenderingContext2D, f: Fight): void {
  for (const w of f.waves) {
    ctx.save();
    ctx.globalAlpha = clamp01(w.life * 2);
    ink(ctx, w.rect, Math.round(w.rect.x), "rgba(255,217,160,0.45)", "#ffd9a0", 2);
    ctx.restore();
  }
}

function heartPath(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.35);
  ctx.bezierCurveTo(x, y - s * 0.4, x - s, y - s * 0.4, x - s, y + s * 0.1);
  ctx.bezierCurveTo(x - s, y + s * 0.6, x, y + s, x, y + s * 1.2);
  ctx.bezierCurveTo(x, y + s, x + s, y + s * 0.6, x + s, y + s * 0.1);
  ctx.bezierCurveTo(x + s, y - s * 0.4, x, y - s * 0.4, x, y + s * 0.35);
  ctx.closePath();
}

// Boss: feet at (x, y), faces b.face. Suit of chat bubbles, fixed smile, arms follow the pose.
function drawBoss(ctx: CanvasRenderingContext2D, f: Fight, now: number): void {
  const b = f.boss;
  const kneel = finale !== null || b.phase === "kneel";
  const dropped = finale === "drop" || finale === "silence";
  const pose: string = kneel ? "kneel" : b.phase === "staggered" ? "limp" : (b.phase === "warn" || b.phase === "act") && b.attack ? b.attack : "idle";
  const bob = kneel ? 0 : Math.sin(now * 3) * 2;

  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(b.face, 1);
  ctx.lineCap = "round";

  // legs
  if (kneel) {
    line(ctx, -14, -26, -30, -6, 61, 4);
    line(ctx, 14, -26, 30, -6, 62, 4);
  } else {
    line(ctx, -12, -34 + bob, -16, 0, 63, 4);
    line(ctx, 12, -34 + bob, 16, 0, 64, 4);
  }

  // suit: stacked chat bubbles
  const bubbles: [number, number, number, number][] = [
    [-54, -150, 108, 36],
    [-60, -108, 120, 34],
    [-52, -68, 104, 36],
    [-40, -28, 80, 26],
  ];
  const fills = ["#1d1d27", "#25252f", "#1a1a22", "#22222c"];
  const headY = kneel ? -150 : -176 + bob;
  bubbles.forEach(([bx, by, bw, bh], i) => {
    const r: Rect = { x: bx, y: by + bob * (i / 3), w: bw, h: bh };
    ink(ctx, r, 90 + i, fills[i], INK, 2);
    ctx.fillStyle = "#d8d2c4";
    ctx.font = "12px monospace";
    // the suit flips with the boss; the words must not
    ctx.save();
    ctx.scale(b.face, 1);
    ctx.textAlign = "center";
    ctx.fillText("on it", (r.x + r.w / 2) * b.face, r.y + r.h / 2 + 4);
    ctx.restore();
  });

  // head: the player's face (placeholder oval), smile never moves
  ctx.fillStyle = "#c9b49a";
  ctx.beginPath();
  ctx.ellipse(0, headY, 24, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = "#101014";
  ctx.beginPath();
  ctx.arc(-8, headY - 4, 2.4, 0, Math.PI * 2);
  ctx.arc(8, headY - 4, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#101014";
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (dropped) ctx.arc(0, headY + 14, 9, Math.PI + 0.35, Math.PI * 2 - 0.35);
  else ctx.arc(0, headY + 6, 9, 0.35, Math.PI - 0.35);
  ctx.stroke();

  // arms: hand targets per pose
  const sh = { l: [-46, -140 + bob] as const, r: [46, -140 + bob] as const };
  const hands: Record<string, [[number, number], [number, number]]> = {
    idle: [[-70, -80], [70, -80]],
    thumb: [[-70, -80], [92, -170]],
    excuses: [[-104, -130], [104, -130]],
    deadline: [[-70, -80], [120, -110]],
    notify: [[-30, -72], [30, -72]],
    replyall: [[-92, -190], [92, -190]],
    kneel: [[-44, -20], [44, -20]],
    limp: [[-80, -60], [80, -50]],
  };
  const [hl, hr] = hands[pose] ?? hands.idle;
  line(ctx, sh.l[0], sh.l[1], hl[0], hl[1], 71, 3);
  line(ctx, sh.r[0], sh.r[1], hr[0], hr[1], 72, 3);
  if (pose === "thumb" || pose === "replyall") {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(hr[0], hr[1] - 12, 9, 15, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (pose === "deadline") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hr[0] + 18, hr[1] - 8, 16, 0, Math.PI * 2);
    ctx.stroke();
  }

  // warn bubble over the head, one text per attack
  if (b.phase === "warn" && b.attack) {
    ctx.save();
    ctx.scale(1 / b.face, 1);
    const tx = BUBBLE_TEXT[b.attack];
    ctx.fillStyle = "#f3efe4";
    ctx.fillRect(-40, -236, 80, 26);
    ctx.fillStyle = "#101014";
    ctx.font = "13px monospace";
    ctx.fillText(tx, -36, -218);
    ctx.restore();
  }
  ctx.restore();
}

function drawPlayer(ctx: CanvasRenderingContext2D, f: Fight, now: number): void {
  const p = f.player;
  const tier = f.setup.weapon;
  const w = WEAPONS[tier];
  if (p.iframes > 0 && p.dash <= 0 && Math.floor(now * 14) % 2 === 0) return;

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(p.face, 1);
  ctx.lineCap = "round";

  // dash ghosts
  if (p.dash > 0) {
    for (let i = 1; i <= 3; i++) {
      ctx.globalAlpha = 0.14 * (4 - i);
      ctx.fillStyle = w.color;
      ctx.fillRect(-i * 14 - 6, -46, 12, 46);
    }
    ctx.globalAlpha = 1;
  }

  // body: feet at (0,0). A solid hooded student, so the player reads at a glance against the dark.
  ctx.fillStyle = "#3fbf9a";
  ctx.fillRect(-11, -36, 22, 22);
  ctx.fillStyle = "#2a2f45";
  ctx.fillRect(-9, -14, 7, 14);
  ctx.fillRect(2, -14, 7, 14);
  ctx.fillStyle = "#e9c9a0";
  ctx.fillRect(-9, -52, 18, 17);
  ctx.fillStyle = "#1d2038";
  ctx.fillRect(-11, -55, 22, 7);
  ctx.fillRect(-11, -50, 5, 10);
  ctx.fillStyle = "#14141c";
  ctx.fillRect(3, -45, 3, 3);
  line(ctx, 4, -30, 14, -22, 304, 3);

  // blade: a glowing text cursor (I-beam) in the weapon colour
  const len = LENGTH[tier];
  const top = -22 - len;
  let alpha = 1;
  if (tier === "broken") {
    alpha = Math.sin(now * 37) * Math.sin(now * 11) > -0.3 ? 0.55 + 0.45 * Math.sin(now * 53) : 0.08;
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = w.color;
  ctx.shadowColor = w.color;
  ctx.shadowBlur = GLOW[tier];
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(14, -22);
  ctx.lineTo(14, top);
  ctx.moveTo(10, top);
  ctx.lineTo(18, top);
  ctx.moveTo(10, -22);
  ctx.lineTo(18, -22);
  ctx.stroke();
  ctx.shadowBlur = 0;
  const cracks = Math.min(4, f.setup.cracks);
  ctx.strokeStyle = "#0a0a10";
  ctx.lineWidth = 1.5;
  for (let i = 1; i <= cracks; i++) {
    const cy = top + (i * len) / (cracks + 1);
    ctx.beginPath();
    ctx.moveTo(11, cy);
    ctx.lineTo(14, cy + 2);
    ctx.lineTo(17, cy - 1);
    ctx.stroke();
  }
  ctx.restore();

  // slash arc in front of the hand
  if (p.slash > 0) {
    const reach = P.slashReach * w.reach;
    ctx.save();
    ctx.globalAlpha = Math.min(1, p.slash / P.slashActive);
    ctx.strokeStyle = w.color;
    ctx.shadowColor = w.color;
    ctx.shadowBlur = GLOW[tier];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(14, -22, reach, -1.9, 0.6);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // chai steam
  if (p.chaiT > 0) {
    ctx.save();
    ctx.strokeStyle = "#ffb86b";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const sx = p.x - 10 + i * 10;
      ctx.beginPath();
      ctx.moveTo(sx, p.y - 60);
      ctx.bezierCurveTo(sx + 6, p.y - 68, sx - 6, p.y - 76, sx, p.y - 86 - Math.sin(now * 6 + i) * 3);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawParticles(ctx: CanvasRenderingContext2D): void {
  for (const q of parts) {
    ctx.globalAlpha = clamp01(q.life / q.max);
    ctx.fillStyle = q.color;
    ctx.fillRect(q.x, q.y, q.size, q.size);
  }
  ctx.globalAlpha = 1;
}

function drawHud(ctx: CanvasRenderingContext2D, f: Fight): void {
  const p = f.player;
  for (let i = 0; i < p.maxHearts; i++) {
    const hx = 34 + i * 30;
    heartPath(ctx, hx, 26, 10);
    if (i < p.hearts) {
      ctx.fillStyle = "#ff6b6b";
      ctx.fill();
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.fillStyle = INK;
  ctx.font = "16px monospace";
  ctx.fillText(`E  chai x${p.chai}`, W - 150, 34);

  const b = f.boss;
  const frac = clamp01(b.hp / b.maxHp);
  const bx = 240;
  const by = 20;
  const bw = 480;
  const bh = 14;
  ink(ctx, { x: bx, y: by, w: bw, h: bh }, 401, "#0c0c12", INK, 2);
  ctx.fillStyle = INK;
  ctx.fillRect(bx + 2, by + 2, (bw - 4) * frac, bh - 4);
  ctx.strokeStyle = "#ff6b6b";
  ctx.lineWidth = 2;
  for (const mark of [BOSS.notifyBelow, BOSS.replyAllBelow]) {
    const mx = bx + bw * mark;
    ctx.beginPath();
    ctx.moveTo(mx, by - 4);
    ctx.lineTo(mx, by + bh + 4);
    ctx.stroke();
  }
  ctx.font = "13px monospace";
  ctx.fillStyle = INK;
  ctx.fillText("THE YES-MAN", bx, by - 6);
}

export function draw(ctx: CanvasRenderingContext2D, f: Fight, now: number): void {
  const dt = lastNow < 0 ? 0 : Math.min(0.1, Math.max(0, now - lastNow));
  lastNow = now;
  shake *= Math.exp(-dt * 14);
  flash = Math.max(0, flash - dt * 1.5);
  parts = parts
    .map((q) => ({ ...q, x: q.x + q.vx * dt, y: q.y + q.vy * dt, vy: q.vy + 900 * dt, life: q.life - dt }))
    .filter((q) => q.life > 0);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  const sx = shake > 0.1 ? wob(now * 60, 1) * shake : 0;
  const sy = shake > 0.1 ? wob(now * 60, 2) * shake : 0;
  ctx.translate(sx, sy);

  // one light source: a lamp high above the arena, then vignette
  const lamp = ctx.createRadialGradient(W / 2, -40, 10, W / 2, -40, 700);
  lamp.addColorStop(0, "rgba(255,232,180,0.22)");
  lamp.addColorStop(0.5, "rgba(255,232,180,0.05)");
  lamp.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = lamp;
  ctx.fillRect(-40, -40, W + 80, H + 80);

  drawFloor(ctx);
  drawPlatforms(ctx);
  drawWaves(ctx, f);
  for (const h of f.hazards) drawHazard(ctx, h, now);
  drawBoss(ctx, f, now);
  drawPlayer(ctx, f, now);
  drawParticles(ctx);

  ctx.restore();

  const vig = ctx.createRadialGradient(W / 2, H / 2 + 40, 300, W / 2, H / 2 + 40, 680);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.78)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  if (finale === "slash") {
    ctx.save();
    ctx.strokeStyle = "#ffffff";
    ctx.shadowColor = "#ffffff";
    ctx.shadowBlur = 30;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.42);
    ctx.lineTo(W, H * 0.3);
    ctx.stroke();
    ctx.restore();
  }
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flash * 0.6})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (finale === "silence") {
    ctx.fillStyle = "rgba(0,0,0,0.85)";
    ctx.fillRect(0, 0, W, H);
  }

  drawHud(ctx, f);
}

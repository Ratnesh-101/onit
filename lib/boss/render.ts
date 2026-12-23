// lib/boss/render.ts: draws the fight ONLY through art.ts (the art owner's renderer).
// Plain shapes appear only while an image is missing: what can hurt the player must be visible.
// Logical stage is 960x540; the canvas is 1920x1080 and this module sets scale(2,2).
// Exports: draw, noteEvents, setFinale, resetFightFx.
import { drawArenaBack, drawArenaFront, drawBoss, drawForesight, drawFx, drawHud, drawPlayer, drawQuote, drawShadow, drawSlash, FLOOR } from "./art.ts";
import { FLAGS } from "../flags.ts";
import { BOSS, P, WEAPONS } from "./contract.ts";
import { zonesFor } from "./foresight.ts";
import type { Attack, Fight, FightEvent, Hazard, Rect } from "./contract.ts";

type Finale = "kneel" | "slash" | "silence" | "drop" | null;
type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number };
type Anim = { key: string; start: number };

const W = 960;
const H = 540;
const PHASE3_AT = 0.25;

let parts: Particle[] = [];
let shake = 0;
let lastNow = -1;
let finale: Finale = null;
let flash = 0;
let bossAnim: Anim = { key: "", start: 0 };
let playerAnim: Anim = { key: "", start: 0 };
let slashStart = -1;
let slashSeen = -1;
let phase3Seen = false;
let phase3Flash = 0;

/** Clears every bit of render state. Call on every fight restart and on mount. */
export function resetFightFx(): void {
  parts = [];
  shake = 0;
  lastNow = -1;
  finale = null;
  flash = 0;
  bossAnim = { key: "", start: 0 };
  playerAnim = { key: "", start: 0 };
  slashStart = -1;
  slashSeen = -1;
  phase3Seen = false;
  phase3Flash = 0;
}

export function setFinale(stage: Finale): void {
  finale = stage;
  if (stage === "slash") flash = 1;
}

function burst(x: number, y: number, color: string, n: number, speed: number): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (i * 0.37);
    const s = speed * (0.4 + 0.6 * ((i * 7919) % 10) / 10);
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.5, life: 0.35, max: 0.35, color, size: 2.2 });
  }
}

/** Sparks, shake and flash from fight events. Hit-stop is the engine's freeze, not drawn here. */
export function noteEvents(events: FightEvent[], f: Fight): void {
  const wc = WEAPONS[f.setup.weapon].color;
  const strength = f.setup.stats.strength;
  for (const e of events) {
    switch (e.type) {
      case "slash":
        burst(f.player.x + f.player.face * 26, f.player.y - 40, wc, 6 + strength * 3, 180 + strength * 60);
        break;
      case "hit":
        burst(f.boss.x, f.boss.y - 160, wc, 14 + strength * 6, 260 + strength * 80);
        shake = Math.max(shake, 3 + strength * 2.5);
        flash = Math.max(flash, 0.5);
        break;
      case "hurt":
        shake = Math.max(shake, 5);
        break;
      case "wave":
      case "reflect":
        shake = Math.max(shake, 4);
        break;
      case "death":
        burst(f.player.x, f.player.y - 30, "#c21a24", 16, 240);
        break;
      case "jump":
        burst(f.player.x, f.player.y, "#6b6b78", 5, 80);
        break;
      case "shatter":
        flash = 1;
        break;
      default:
        break;
    }
  }
}

function animFor(f: Fight): { key: string; t: number } {
  const b = f.boss;
  switch (b.phase) {
    case "staggered": return { key: "stagger", t: 0 };
    case "kneel": return { key: "kneel", t: 0 };
    case "warn":
      if (b.attack === "thumb") return { key: "slam_windup", t: 0 };
      break;
    case "act":
      if (b.attack === "thumb") return { key: "slam", t: 0 };
      break;
    default: break;
  }
  const attackKey: Record<Attack, string> = { thumb: "slam", excuses: "cast", deadline: "deadline", notify: "cast", replyall: "replyall" };
  if (b.attack && (b.phase === "warn" || b.phase === "act")) return { key: attackKey[b.attack], t: 0 };
  return { key: "idle", t: 0 };
}

function playerKey(f: Fight): string {
  const p = f.player;
  if (p.chaiT > 0) return "drink";
  if (p.dash > 0) return "dash";
  if (p.slash > 0) return "slash";
  if (p.iframes > 0.85) return "hurt";
  if (!p.grounded) return p.vy < 0 ? "jump" : "fall";
  if (p.duck) return "duck";
  if (Math.abs(p.vx) > 20) return "run";
  return "idle";
}

function track(cur: Anim, key: string, now: number): { anim: Anim; t: number } {
  const anim = cur.key === key ? cur : { key, start: now };
  return { anim, t: Math.max(0, now - anim.start) };
}

function plainHazard(ctx: CanvasRenderingContext2D, r: Rect): void {
  if (!FLAGS.priorityArt) return;
  ctx.fillStyle = "#c21a24";
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = "#ffdbb3";
  ctx.lineWidth = 2;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
}

function hazardBox(h: Hazard): Rect { return h.rect; }

/** What the art of a hazard covers, which is wider than what hurts for texts and the hand. */
export function lessonBox(h: Hazard): Rect {
  const r = h.rect;
  if (h.kind === "excuse") return { x: r.x + r.w / 2 - 110, y: r.y + r.h / 2 - 18, w: 220, h: 44 };
  if (h.kind === "hand") return { x: r.x - 16, y: r.y, w: r.w + 32, h: r.h };
  return r;
}

export function draw(ctx: CanvasRenderingContext2D, f: Fight, now: number, opts?: { compact?: boolean; lesson?: { id: number; dim: number } }): void {
  const dt = lastNow < 0 ? 0 : Math.min(0.1, Math.max(0, now - lastNow));
  lastNow = now;
  shake *= Math.exp(-dt * 14);
  flash = Math.max(0, flash - dt * 1.5);
  phase3Flash = Math.max(0, phase3Flash - dt / 0.6);
  parts = parts
    .map((q) => ({ ...q, x: q.x + q.vx * dt, y: q.y + q.vy * dt, vy: q.vy + 900 * dt, life: q.life - dt }))
    .filter((q) => q.life > 0);

  const phase3 = f.boss.hp / f.boss.maxHp < PHASE3_AT;
  if (phase3 && !phase3Seen) { phase3Seen = true; phase3Flash = 1; }
  if (!phase3) phase3Seen = false;

  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#050508";
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  const sx = shake > 0.1 ? Math.sin(now * 97) * shake : 0;
  const sy = shake > 0.1 ? Math.cos(now * 83) * shake : 0;
  ctx.translate(sx, sy);

  drawArenaBack(ctx, phase3, Math.max(-12, Math.min(12, (f.player.x - 480) / 40)));

  const seen = zonesFor(f);
  if (seen) drawForesight(ctx, f.setup.stats.focus, seen.attack, seen.zones, seen.p, f.boss.x, f.boss.y - BOSS.h - 20);

  // shadows
  drawShadow(ctx, f.boss.x, BOSS.w * 1.6, FLOOR + 3);
  drawShadow(ctx, f.player.x, P.w * 1.6, FLOOR + 3);

  // boss
  const bk = animFor(f);
  const bt = track(bossAnim, bk.key, now);
  bossAnim = bt.anim;
  drawBoss(ctx, bk.key, bt.t, f.boss.x, f.boss.y, f.boss.face, phase3, phase3Flash);

  // tutorial: the arena and boss step back; the attack and the player are drawn after, so they stay bright
  const taught = opts?.lesson;
  if (taught && taught.dim > 0) {
    ctx.fillStyle = `rgba(0,0,0,${0.45 * taught.dim})`;
    ctx.fillRect(-20, -20, W + 40, H + 40);
  }

  // hazards, each with its own piece of the art pack
  const beat = Math.floor(now * 12) % 3;
  for (const h of f.hazards) {
    if (h.warn > 0) continue;
    const r = hazardBox(h);
    const cx = r.x + r.w / 2;
    let shown = true;
    if (h.kind === "shockwave") shown = drawFx(ctx, "shockwave", cx, r.y + r.h, { anchor: [0.5, 0.92], frames: 3, frame: beat });
    else if (h.kind === "slam") shown = drawFx(ctx, "thumb_down", cx, r.y + r.h, { anchor: [0.5, 1], scale: 0.7 });
    else if (h.kind === "excuse") drawQuote(ctx, h.text ?? "on it", cx, r.y + r.h / 2);
    // the hand hangs from above the arena and sweeps across with its tip 66px above the floor
    else if (h.kind === "hand") shown = drawFx(ctx, "clock_hand", cx, r.y + r.h - 553, { rot: Math.PI / 2, anchor: [80 / 1660, 0.5], scale: 0.7 });
    else shown = drawFx(ctx, h.id % 2 ? "notif" : "notif_bump", cx, r.y + r.h, { anchor: [0.5, 1], scale: Math.min(0.8, r.w / 120) });
    if (!shown) plainHazard(ctx, r);
  }
  for (const w of f.waves) {
    if (!drawFx(ctx, "shockwave", w.rect.x + w.rect.w / 2, FLOOR, { anchor: [0.5, 0.92], frames: 3, frame: Math.min(2, Math.floor(((now * 12) % 3))) })) plainHazard(ctx, w.rect);
  }

  const target = taught && f.hazards.find((h) => h.id === taught.id);
  if (target) {
    const r = lessonBox(target);
    // the slam is taught while it is still only a warning: show what is coming
    if (target.warn > 0 && target.kind === "slam") drawFx(ctx, "thumb_down", r.x + r.w / 2, r.y + r.h, { anchor: [0.5, 1], scale: 0.7 });
    ctx.save();
    ctx.strokeStyle = "#fff7c2";
    ctx.shadowColor = "#ffd34d";
    ctx.shadowBlur = 16;
    ctx.lineWidth = 3;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.restore();
  }

  // player
  const pk = playerKey(f);
  const pt = track(playerAnim, pk, now);
  playerAnim = pt.anim;
  drawPlayer(ctx, pk, pt.t, f.player.x, f.player.y, f.player.face, f.setup.weapon);

  // slash effect, 3 frames over 160 ms at chest height
  if (f.player.slashId !== slashSeen && f.player.slash > 0) {
    slashSeen = f.player.slashId;
    slashStart = now;
  }
  if (slashStart >= 0 && now - slashStart < 0.16) {
    const fr = Math.min(2, Math.floor(((now - slashStart) / 0.16) * 3));
    drawSlash(ctx, f.setup.weapon, fr, f.player.x, f.player.y - (f.player.duck ? 28 : 40), f.player.face);
  }

  // particles
  for (const q of parts) {
    ctx.globalAlpha = Math.max(0, q.life / q.max);
    ctx.fillStyle = q.color;
    ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
  }
  ctx.globalAlpha = 1;

  drawArenaFront(ctx, 0);
  ctx.restore();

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

  drawHud(ctx, {
    hearts: f.player.hearts,
    maxHearts: f.player.maxHearts,
    chai: f.player.chai,
    strength: f.setup.stats.strength,
    mind: f.setup.stats.focus,
    weapon: f.setup.weapon,
    weaponName: WEAPONS[f.setup.weapon].name,
    bossHp: f.boss.hp,
    bossMax: f.boss.maxHp,
    marks: [0.6, 0.25],
    compact: opts?.compact,
  });
}

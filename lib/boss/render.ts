// lib/boss/render.ts: draws the fight ONLY through art.ts (the art owner's renderer).
// Plain shapes appear only while an image is missing: what can hurt the player must be visible.
// Logical stage is 960x540; the canvas is 1920x1080 and this module sets scale(2,2).
// Exports: draw, noteEvents, setFinale, resetFightFx.
import { drawArenaBack, drawArenaFront, drawBoss, drawForesight, drawFx, drawHud, drawPlayer, drawQuote, drawShadow, drawSlash, FLOOR } from "./art.ts";
import { FLAGS } from "../flags.ts";
import { PULSE, twoBars, varied } from "./ai.ts";
import { BOSS, P, TWO, WEAPONS } from "./contract.ts";
import { zonesFor } from "./foresight.ts";
import { addImpact, addSignal, createParryFx, drawParryFx, drawParryHint, drawSmileBar, parryShake, parryZoom, stepParryFx } from "./parryfx.ts";
import { createSmile } from "./smile.ts";
import { barMarks, drawBreakBubbles, drawDiamonds, drawEyes, drawUltDim, drawUltimate, eyesLit, kneeling, shownHp } from "./twofx.ts";
import type { BossAttack, Fight, FightEvent, Hazard, Rect } from "./contract.ts";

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
let parryFx = createParryFx();
let gold = 0; // the receipt flash
let cloneThrow = 0; // seconds left of the copy's cast pose
let cloneFade = 0; // the copy fading out
let cloneLast: { x: number; face: 1 | -1 } | null = null;
let bossX: number | null = null;
let trail = 0; // seconds left of the shadow trail after he moved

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
  parryFx = createParryFx();
  gold = 0;
  cloneThrow = 0;
  cloneFade = 0;
  cloneLast = null;
  bossX = null;
  trail = 0;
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
      case "parrySignal":
        if (FLAGS.PARRY_ON) addSignal(parryFx, "parry", e.x, e.y);
        break;
      case "redWarn":
        if (FLAGS.PARRY_ON) addSignal(parryFx, "dodge", e.x, e.y);
        break;
      case "parry":
        if (FLAGS.PARRY_ON) {
          addImpact(parryFx, e.outcome, e.x, e.y, !!f.setup.reducedMotion);
          if (!f.setup.reducedMotion) shake = Math.max(shake, e.outcome === "perfect" ? 4 : 2);
        }
        break;
      case "break":
        // it has to look like a win
        if (!f.setup.reducedMotion) flash = 1;
        burst(f.boss.x, f.boss.y - 180, "#ffd24a", 34, 420);
        break;
      case "beat":
        if (e.beat === "refill") burst(f.boss.x, f.boss.y - 260, "#ff8a18", 20, 260);
        break;
      case "dull":
        burst(f.boss.x - f.player.face * 40, f.player.y - 40, "#6b6b78", 5, 90);
        break;
      case "clone":
        if (e.what === "throw") cloneThrow = 0.5;
        if (e.what === "out") cloneFade = 0.4;
        break;
      case "ult":
        if (e.beat === "flash" && !f.setup.reducedMotion) flash = Math.max(flash, 0.8);
        if (e.beat === "receipt" && !f.setup.reducedMotion) gold = 1;
        if (e.beat === "receipt" || e.beat === "normal") burst(f.player.x, f.player.y - 40, "#ffd24a", 30, 380);
        if (e.beat === "shatter") {
          burst(f.boss.x, f.boss.y - 190, "#ffedd1", 40, 460);
          burst(f.boss.x, f.boss.y - 190, "#ffd24a", 30, 300);
        }
        if (e.beat === "miss") shake = Math.max(shake, 8);
        break;
      default:
        break;
    }
  }
}

function animFor(f: Fight): { key: string; t: number } {
  const b = f.boss;
  if (b.phase === "down") return { key: kneeling(f) ? "kneel" : "idle", t: 0 };
  if (b.phase === "ult") return { key: f.ult?.stage === "charge" || f.ult?.stage === "walk" ? "replyall" : "idle", t: 0 };
  if (FLAGS.PARRY_ON && !f.setup.basic && (f.smile?.crackTimer ?? 0) > 0 && b.phase !== "kneel") {
    return { key: "stagger", t: 0 };
  }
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
  const attackKey: Record<BossAttack, string> = {
    thumb: "slam", excuses: "cast", deadline: "deadline", notify: "cast", replyall: "replyall",
    typing: "cast", calendar: "deadline", reschedule: "cast", copy: "cast", rhythm: "cast", delegate: "replyall",
  };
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

// A danger strip on the dark floor, under the line the feet stand on: the back wall is red, so red on it does not read.
function floorStrip(ctx: CanvasRenderingContext2D, x: number, w: number, fill: number): void {
  if (fill > 0) {
    ctx.fillStyle = `rgba(255,90,70,${fill})`;
    ctx.fillRect(x, FLOOR + 3, w, 13);
  }
  ctx.strokeStyle = "#ffedd1";
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, FLOOR + 4, w - 2, 11);
}

// Warnings that every player sees, whatever their focus. The foresight zones come on top of these.
function drawTelegraphs(ctx: CanvasRenderingContext2D, f: Fight, now: number): void {
  const blink = 0.5 + 0.5 * Math.sin(now * 16);
  const ghosts: Record<string, Hazard> = {}; // only the next quote per lane and side
  const first = f.hazards.filter((h) => h.kind === "column" && (h.wave ?? 0) === 0);
  ctx.save();
  for (const h of f.hazards) {
    if (h.warn <= 0) continue;
    const r = h.rect;
    const cx = r.x + r.w / 2;
    if (h.kind === "slam") {
      const jitter = h.shake !== undefined && h.warn <= h.shake ? Math.sin(now * 90) * 6 : 0;
      ctx.fillStyle = `rgba(255,90,70,${0.35 + 0.35 * blink})`;
      ctx.fillRect(r.x, FLOOR - 6, r.w, 6);
      floorStrip(ctx, r.x, r.w, 0.6 + 0.4 * blink);
      ctx.globalAlpha = 0.75;
      drawFx(ctx, "thumb_down", cx + jitter, r.y + r.h - 90, { anchor: [0.5, 1], scale: 0.55 });
      ctx.globalAlpha = 1;
    } else if (h.kind === "slot") {
      ctx.fillStyle = `rgba(60,8,16,${0.3 + 0.2 * blink})`;
      ctx.fillRect(r.x + 3, r.y, r.w - 6, r.h);
      ctx.strokeStyle = "#ffedd1";
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x + 4, r.y, r.w - 8, r.h);
      floorStrip(ctx, r.x + 3, r.w - 6, 0.6 + 0.4 * blink);
      ctx.fillStyle = "#ffedd1";
      ctx.font = "bold 16px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("BOOKED", cx, FLOOR - 18);
    } else if (h.kind === "column") {
      // two waves are never mapped at once: the second is outlined when the first drops (1.3 s ahead), filled when it is gone
      if (h.wave !== 1 || !first.length) floorStrip(ctx, r.x + 1, r.w - 2, 0.6 + 0.4 * blink);
      else if (!first.some((q) => q.warn > 0)) floorStrip(ctx, r.x + 1, r.w - 2, 0);
    } else if (h.kind === "excuse") {
      const key = `${r.y}:${Math.sign(h.vx)}`;
      if (!ghosts[key] || h.warn < ghosts[key].warn) ghosts[key] = h;
    } else if (h.kind === "hand") {
      const x = Math.max(14, Math.min(W - 14, cx));
      const dir = Math.sign(h.vx);
      ctx.globalAlpha = 0.6 + 0.4 * blink;
      ctx.fillStyle = "#ff5a46";
      ctx.fillRect(x - 3, 40, 6, r.h - 40); // where it hangs
      ctx.beginPath();
      ctx.moveTo(x + dir * 16, r.h - 20);
      ctx.lineTo(x - dir * 4, r.h - 34);
      ctx.lineTo(x - dir * 4, r.h - 6);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  for (const h of Object.values(ghosts)) {
    ctx.globalAlpha = 0.45 + 0.25 * blink;
    const x = Math.max(h.rect.w / 2, Math.min(W - h.rect.w / 2, h.rect.x + h.rect.w / 2));
    drawQuote(ctx, h.text ?? "on it", x, h.rect.y + h.rect.h / 2);
    ctx.globalAlpha = 1;
  }
  const b = f.boss;
  if (b.attack === "typing" && b.phase === "warn" && b.warn !== undefined) {
    const pulses = b.pulses ?? 2;
    const elapsed = b.warn - b.t;
    const n = Math.min(pulses - 1, Math.floor(elapsed / PULSE));
    const last = n === pulses - 1;
    const beat = 1 - Math.min(1, (elapsed - n * PULSE) / PULSE);
    ctx.translate(b.x, b.y - BOSS.h - 6);
    const s = (last ? 1.45 : 1) + 0.15 * beat;
    ctx.scale(s, s);
    ctx.fillStyle = last ? "#ffedd1" : `rgba(255,237,209,${0.45 + 0.35 * beat})`;
    ctx.shadowColor = "#ff5a46";
    ctx.shadowBlur = last ? 26 : 8;
    ctx.beginPath();
    ctx.roundRect(-62, -17, 124, 34, 12);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#14121f";
    ctx.font = "bold 15px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("I'm typing...", 0, 1);
  }
  ctx.restore();
}

export function draw(ctx: CanvasRenderingContext2D, f: Fight, now: number, opts?: { compact?: boolean; lesson?: { id: number; dim: number } }): void {
  const dt = lastNow < 0 ? 0 : Math.min(0.1, Math.max(0, now - lastNow));
  lastNow = now;
  shake *= Math.exp(-dt * 14);
  flash = Math.max(0, flash - dt * 1.5);
  phase3Flash = Math.max(0, phase3Flash - dt / 0.6);
  if (FLAGS.PARRY_ON) stepParryFx(parryFx, dt);
  parts = parts
    .map((q) => ({ ...q, x: q.x + q.vx * dt, y: q.y + q.vy * dt, vy: q.vy + 900 * dt, life: q.life - dt }))
    .filter((q) => q.life > 0);

  gold = Math.max(0, gold - dt * 1.6);
  cloneThrow = Math.max(0, cloneThrow - dt);
  cloneFade = Math.max(0, cloneFade - dt);
  trail = Math.max(0, trail - dt);

  const two = twoBars(f);
  const phase3 = two ? f.boss.bar === 2 && f.boss.hp / f.boss.maxHp < TWO.break2At : f.boss.hp / f.boss.maxHp < PHASE3_AT;
  if (phase3 && !phase3Seen) { phase3Seen = true; phase3Flash = 1; }
  if (!phase3) phase3Seen = false;

  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#050508";
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  const zoom = FLAGS.PARRY_ON && !f.setup.reducedMotion ? parryZoom(parryFx) : 1;
  if (zoom !== 1) {
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-W / 2, -H / 2);
  }
  const pShake = FLAGS.PARRY_ON && !f.setup.reducedMotion ? parryShake(parryFx) : 0;
  const totalShake = f.setup.reducedMotion ? 0 : Math.max(shake, pShake);
  const sx = totalShake > 0.1 ? Math.sin(now * 97) * totalShake : 0;
  const sy = totalShake > 0.1 ? Math.cos(now * 83) * totalShake : 0;
  ctx.translate(sx, sy);

  drawArenaBack(ctx, phase3, Math.max(-12, Math.min(12, (f.player.x - 480) / 40)));
  drawUltDim(ctx, f);

  const seen = zonesFor(f);
  if (seen) drawForesight(ctx, f.setup.stats.focus, seen.attack, seen.zones, seen.p, f.boss.x, f.boss.y - BOSS.h - 20);

  // shadows
  drawShadow(ctx, f.boss.x, BOSS.w * 1.6, FLOOR + 3);
  drawShadow(ctx, f.player.x, P.w * 1.6, FLOOR + 3);

  // boss
  const bk = animFor(f);
  const bt = track(bossAnim, bk.key, now);
  bossAnim = bt.anim;

  // the copy: his own sprite, dark and see-through
  if (f.clone) cloneLast = { x: f.clone.x, face: f.clone.face };
  if (cloneLast && (f.clone || cloneFade > 0)) {
    ctx.save();
    ctx.globalAlpha = 0.55 * (f.clone ? 1 : cloneFade / 0.4);
    ctx.filter = "brightness(0.45) sepia(1) hue-rotate(220deg) saturate(3)";
    drawShadow(ctx, cloneLast.x, BOSS.w * 1.3, FLOOR + 3);
    drawBoss(ctx, cloneThrow > 0 ? "cast" : "idle", now, cloneLast.x, f.boss.y, cloneLast.face, phase3);
    ctx.restore();
  }

  // bar 2: a slight dark trail while he moves
  if (bossX !== null && Math.abs(f.boss.x - bossX) > 0.5) trail = 0.15;
  bossX = f.boss.x;
  if (two && f.boss.bar === 2 && !f.setup.reducedMotion && (trail > 0 || (f.boss.attack !== null && f.boss.phase === "act"))) {
    for (const [back, alpha] of [[30, 0.12], [15, 0.24]]) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.filter = "brightness(0.25)";
      drawBoss(ctx, bk.key, bt.t, f.boss.x - f.boss.face * back, f.boss.y, f.boss.face, phase3);
      ctx.restore();
    }
  }
  drawBoss(ctx, bk.key, bt.t, f.boss.x, f.boss.y, f.boss.face, phase3, phase3Flash);
  if (eyesLit(f)) drawEyes(ctx, bk.key, f.boss.face, f.boss.x, f.boss.y, now);

  // tutorial: the arena and boss step back; the attack and the player are drawn after, so they stay bright
  const taught = opts?.lesson;
  if (taught && taught.dim > 0) {
    ctx.fillStyle = `rgba(0,0,0,${0.45 * taught.dim})`;
    ctx.fillRect(-20, -20, W + 40, H + 40);
  }

  // hazards, each with its own piece of the art pack
  const beat = Math.floor(now * 12) % 3;
  for (const h of f.hazards) {
    // a hand or quote that has stopped to warn again stays visible
    if (h.warn > 0) continue;
    const r = hazardBox(h);
    const cx = r.x + r.w / 2;
    let shown = true;
    if (h.kind === "shockwave") {
      if (FLAGS.PARRY_ON && h.reflected) {
        ctx.save();
        ctx.shadowColor = "#3da9ff";
        ctx.shadowBlur = 16;
        shown = drawFx(ctx, "shockwave", cx, r.y + r.h, { anchor: [0.5, 0.92], frames: 3, frame: beat });
        if (!shown) {
          ctx.fillStyle = "#3da9ff";
          ctx.fillRect(r.x, r.y, r.w, r.h);
          shown = true;
        }
        ctx.restore();
      } else {
        shown = drawFx(ctx, "shockwave", cx, r.y + r.h, { anchor: [0.5, 0.92], frames: 3, frame: beat });
      }
    }
    else if (h.kind === "slot") { plainHazard(ctx, r); shown = drawFx(ctx, "notif", cx, r.y + r.h, { anchor: [0.5, 1], scale: 0.8 }); }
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

  if (varied(f)) drawTelegraphs(ctx, f, now);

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

  drawUltimate(ctx, f);
  if (FLAGS.PARRY_ON) drawParryFx(ctx, parryFx);
  drawArenaFront(ctx, 0);
  drawBreakBubbles(ctx, f);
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
  if (gold > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(255,205,60,${gold * 0.75})`;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = Math.min(1, gold * 2);
    ctx.font = "900 92px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    ctx.lineWidth = 10;
    ctx.strokeStyle = "#14121f";
    ctx.strokeText("RECEIPT!", W / 2, H * 0.4);
    ctx.fillStyle = "#fff4cc";
    ctx.fillText("RECEIPT!", W / 2, H * 0.4);
    ctx.restore();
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
    bossHp: shownHp(f),
    bossMax: f.boss.maxHp,
    marks: barMarks(f),
    compact: opts?.compact,
  });
  drawDiamonds(ctx, f, !!opts?.compact);
  if (FLAGS.PARRY_ON && !f.setup.basic) {
    drawSmileBar(ctx, f.smile ?? createSmile());
  }
  if (FLAGS.PARRY_ON && f.setup.firstFight && f.boss.variant === "firstSlow" && f.mode === "fight" && f.boss.phase !== "down" && f.boss.phase !== "ult" && f.boss.phase !== "kneel") {
    drawParryHint(ctx);
  }
}

// Draws THE YES-MAN art. All positions are logical units on a 960x540 stage; floor is y = 430.
import { FLAGS } from "../flags.ts";

export type Rarity = "broken" | "common" | "rare" | "epic" | "legendary" | "mythical";
type Anim = { file: string; frames: number; fps: number; loop: boolean; cell?: number[]; anchor?: number[]; hand?: number[][] };
type Manifest = {
  boss: { pxPerUnit: number; anims: Record<string, Anim> };
  player: { pxPerUnit: number; cell: number[]; anchor: number[]; anims: Record<string, Anim> };
  blades: Record<string, { file: string; size: number[]; grip: number[] }>;
  fx: Record<string, { file?: string }>;
};
export const FLOOR = 430;
const BASE = "/boss/";
const LAYERS = ["bg_far", "windows", "clock", "columns", "chairs", "floor", "foreground"];
const PARALLAX: Record<string, number> = { bg_far: 0.05, windows: 0.12, clock: 0.12, columns: 0.3, chairs: 0.6, floor: 1, foreground: 1.25 };
const SHARED = new Set(["columns", "chairs", "foreground"]);
const img = new Map<string, HTMLImageElement>();
// empty until the manifest arrives, so every draw call is safe (it just draws less)
let man: Manifest = { boss: { pxPerUnit: 1, anims: {} }, player: { pxPerUnit: 1, cell: [1, 1], anchor: [0, 0], anims: {} }, blades: {}, fx: {} } as unknown as Manifest;
const MANIFEST_TIMEOUT_MS = 8000;
const IMAGE_TIMEOUT_MS = 8000;
const IMAGE_TRIES = 2; // one retry
const SLOW_IMAGE_TIMEOUT_MS = 30000; // once an image has failed, a slow connection gets time to finish it
const ERROR_RETRY_MS = 1000; // an instant failure (offline) must not use up both tries at once
const MAX_DOWNLOADS = 6;
const HOLD_CAP_MS = 12000; // nothing may hold the fight longer than this
const PAUSE_CAP_MS = 12000;
const LEGACY_IMAGE_TIMEOUT_MS = 45000;

// priority 0: the fight waits for it. 1: background.
type Job = { file: string; priority: number; tries: number; limit: number; state: "queued" | "waiting" | "loading" | "ok" | "failed"; done: Promise<void>; settle: () => void };
const jobs = new Map<string, Job>();
let active = 0;
let pauseTimer: ReturnType<typeof setTimeout> | null = null;

function start(job: Job) {
  job.state = "loading";
  job.tries++;
  active++;
  const i = new Image();
  const finish = (ok: boolean, timedOut = false) => {
    clearTimeout(timer);
    i.onload = i.onerror = null;
    active--;
    if (ok) {
      img.set(job.file, i);
      job.state = "ok";
      job.settle();
    } else if (job.tries < IMAGE_TRIES) {
      job.state = timedOut ? "queued" : "waiting";
      if (!timedOut) setTimeout(() => { job.state = "queued"; pump(); }, ERROR_RETRY_MS);
    } else {
      console.warn("boss art missing", job.file);
      job.state = "failed";
      job.settle();
    }
    pump();
  };
  const timer = setTimeout(() => { finish(false, true); i.src = ""; }, job.limit); // empty src drops the stalled request
  i.onload = () => finish(true);
  i.onerror = () => finish(false);
  i.src = BASE + job.file;
}

function pump() {
  while (!pauseTimer && active < MAX_DOWNLOADS) {
    let next: Job | undefined;
    for (const j of jobs.values()) if (j.state === "queued" && (!next || j.priority < next.priority)) next = j;
    if (!next) return;
    start(next);
  }
}

function want(file: string, priority: number): Job {
  let job = jobs.get(file);
  if (!job || job.state === "failed") {
    let settle = () => {};
    const done = new Promise<void>((ok) => { settle = ok; });
    job = { file, priority, tries: job ? 1 : 0, limit: job ? SLOW_IMAGE_TIMEOUT_MS : IMAGE_TIMEOUT_MS, state: "queued", done, settle };
    jobs.set(file, job);
  }
  job.priority = Math.min(job.priority, priority);
  return job;
}

/** While paused no new download starts (running ones finish). Ends by itself after 12 s. */
export function pauseArt(): void {
  if (!FLAGS.priorityArt) return;
  if (pauseTimer) clearTimeout(pauseTimer);
  pauseTimer = setTimeout(resumeArt, PAUSE_CAP_MS);
}
/** Safe to call at any time, any number of times. */
export function resumeArt(): void {
  if (pauseTimer) clearTimeout(pauseTimer);
  pauseTimer = null;
  pump();
}

/** firstNeeded: what a fight with this weapon cannot start without. later: everything else. */
function plan(m: Manifest, weapon?: Rarity) {
  const anims = [...Object.entries(m.boss.anims)];
  const isP3 = (name: string) => /_p3(_L)?$/.test(name);
  const blade = (r: string) => [m.blades[r].file, `fx/slash_${r}.webp`];
  const arena = (v: "a" | "c") => [...LAYERS.filter((l) => v === "a" || !SHARED.has(l)), "rays"].map((l) => `arena/${l}_${v}.webp`);
  const rarities = Object.keys(m.blades);
  // on a slow connection the wait can end early: a visible boss, player and room come before everything
  const basics = ["idle", "idle_L"].flatMap((n) => (m.boss.anims[n] ? [m.boss.anims[n].file] : []));
  const firstNeeded = [...new Set([
    ...basics,
    ...(m.player.anims.idle ? [m.player.anims.idle.file] : []),
    "arena/bg_far_a.webp", "arena/floor_a.webp",
    ...anims.filter(([n]) => !isP3(n)).map(([, a]) => a.file),
    ...Object.values(m.player.anims).map((a) => a.file),
    ...(weapon && m.blades[weapon] ? blade(weapon) : []),
    ...Object.values(m.fx).flatMap((f) => (f.file ? [f.file] : [])),
    ...arena("a"),
  ])];
  const later = [
    ...rarities.filter((r) => r !== weapon).flatMap(blade), // small, and the forging scene needs one
    ...anims.filter(([n]) => isP3(n)).map(([, a]) => a.file),
    ...arena("c"),
  ];
  return { firstNeeded, later };
}

const progress = { loaded: 0, total: 0, ready: false }; // only the legacy path writes this
let manifestLoad: Promise<Manifest> | null = null;
let manifestRead = false;
let pending: Promise<void> | null = null;

/** Images finished so far, of those a fight with this weapon waits for. total is 0 until the manifest is read. */
export function bossArtProgress(weapon?: Rarity): Readonly<typeof progress> {
  if (!FLAGS.priorityArt) return progress;
  if (!manifestRead) return { loaded: 0, total: 0, ready: false };
  const files = plan(man, weapon).firstNeeded;
  const loaded = files.filter((f) => { const s = jobs.get(f)?.state; return s === "ok" || s === "failed"; }).length;
  return { loaded, total: files.length, ready: loaded === files.length };
}

/** Can the fight show a real boss and player yet? */
export function bossArtVisible(): boolean {
  const boss = man.boss.anims.idle, player = man.player.anims.idle;
  return !!boss && !!player && img.has(boss.file) && img.has(player.file);
}
/** Has every image arrived (background ones too)? */
export function bossArtComplete(): boolean {
  return manifestRead && [...jobs.values()].every((j) => j.state === "ok");
}

async function fetchManifest(): Promise<Manifest> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), MANIFEST_TIMEOUT_MS);
  try {
    const res = await fetch(BASE + "manifest.json", { signal: ctrl.signal });
    if (!res.ok) throw new Error(`boss manifest: status ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function loadFirst(weapon?: Rarity) {
  manifestLoad ??= fetchManifest().then(
    (m) => { man = m; manifestRead = true; return m; },
    (e) => { manifestLoad = null; throw e; },
  );
  const { firstNeeded, later } = plan(await manifestLoad, weapon);
  const first = firstNeeded.map((f) => want(f, 0));
  for (const f of later) want(f, 1);
  pump();
  await Promise.all(first.map((j) => j.done));
}

function capped(work: Promise<void>): Promise<void> {
  return new Promise((ok, fail) => {
    const timer = setTimeout(ok, HOLD_CAP_MS);
    work.then(ok, fail).finally(() => clearTimeout(timer));
  });
}

// FLAGS.priorityArt off: everything at once, as before.
const legacyLoad = (file: string) =>
  img.has(file) ? Promise.resolve() :
  new Promise<void>((ok) => {
    const i = new Image();
    const timer = setTimeout(ok, LEGACY_IMAGE_TIMEOUT_MS);
    const done = () => { clearTimeout(timer); ok(); };
    i.onload = () => { img.set(file, i); done(); };
    i.onerror = () => { console.warn("boss art missing", file); done(); };
    i.src = BASE + file;
  });

async function loadAll() {
  man = await fetchManifest();
  const { firstNeeded, later } = plan(man);
  const files = [...firstNeeded, ...later];
  progress.loaded = 0;
  progress.total = files.length;
  await Promise.all(files.map((f) => legacyLoad(f).then(() => { progress.loaded++; })));
  progress.ready = true;
}

/**
 * Safe to call many times: downloads are shared. Resolves when the art a fight needs first has
 * settled (pass the weapon to include its blade), or after 12 s; the rest keeps loading.
 * Rejects only if the manifest fails; the next call then retries.
 */
export function preloadBossArt(weapon?: Rarity): Promise<void> {
  if (FLAGS.priorityArt) return capped(loadFirst(weapon));
  pending ??= loadAll().catch((e) => { pending = null; throw e; });
  return pending;
}
export const loadBossArt = () => preloadBossArt();

const frameOf = (a: Anim, t: number) => {
  const f = Math.max(0, Math.floor(t * a.fps));
  return a.loop ? f % a.frames : Math.min(f, a.frames - 1);
};

// a phase-3 layer that has not arrived shows the normal one
const arenaImage = (l: string, phase3: boolean) =>
  (phase3 ? img.get(`arena/${l}_c.webp`) : undefined) ?? (!phase3 || FLAGS.priorityArt ? img.get(`arena/${l}_a.webp`) : undefined);

// no room yet: a lit wall and a floor, never plain black
function drawPlainArena(c: CanvasRenderingContext2D) {
  c.save();
  c.fillStyle = "#23233a"; c.fillRect(-20, -20, 1000, FLOOR + 20);
  c.fillStyle = "#30304c"; for (let x = 60; x < 960; x += 180) c.fillRect(x, 60, 100, 250);
  c.fillStyle = "#4a3f3a"; c.fillRect(-20, FLOOR, 1000, 130);
  c.fillStyle = "#c9b48a"; c.fillRect(-20, FLOOR, 1000, 2);
  c.restore();
}

function layer(c: CanvasRenderingContext2D, l: string, phase3: boolean, cam: number) {
  const i = arenaImage(l, phase3 && !SHARED.has(l));
  if (!i) return;
  const s = 1.04;
  // scaled about the floor line so every layer still meets the ground
  c.drawImage(i, -960 * (s - 1) / 2 - cam * PARALLAX[l], FLOOR * (1 - s), 960 * s, 540 * s);
}
/** cam: -12..12, follow the player slightly */
export function drawArenaBack(c: CanvasRenderingContext2D, phase3 = false, cam = 0) {
  if (FLAGS.priorityArt && !(arenaImage("bg_far", phase3) && arenaImage("floor", phase3))) drawPlainArena(c);
  for (const l of LAYERS.slice(0, 6)) layer(c, l, phase3, cam);
  const r = arenaImage("rays", phase3);
  if (r) { c.save(); c.globalCompositeOperation = "lighter"; c.drawImage(r, 0, 0, 960, 540); c.restore(); }
}
export function drawArenaFront(c: CanvasRenderingContext2D, cam = 0) { layer(c, "foreground", false, cam); }

export function drawShadow(c: CanvasRenderingContext2D, x: number, w: number, y = FLOOR + 3) {
  c.save(); c.fillStyle = "rgba(0,0,0,.45)";
  c.beginPath(); c.ellipse(x, y, w / 2, w * 0.05 + 2, 0, 0, 7); c.fill(); c.restore();
}
// First loaded pose: the right one, its normal-phase version, then idle.
function bossPose(anim: string, face: 1 | -1, phase3: boolean): Anim | undefined {
  const A = man.boss.anims;
  if (!FLAGS.priorityArt) {
    const base = phase3 && A[anim + "_p3"] ? anim + "_p3" : anim;
    return A[face < 0 && A[base + "_L"] ? base + "_L" : base];
  }
  const names = (n: string) => [
    ...(face < 0 ? [...(phase3 ? [n + "_p3_L"] : []), n + "_L"] : []),
    ...(phase3 ? [n + "_p3"] : []),
    n,
  ];
  for (const n of [...names(anim), ...names("idle")]) if (A[n] && img.has(A[n].file)) return A[n];
  return undefined;
}
// no pose at all: a plain suit and head, so he is never invisible
function drawPlainBoss(c: CanvasRenderingContext2D, x: number, y: number, flash: number, scale: number) {
  const s = scale / 0.86;
  c.save();
  c.fillStyle = c.strokeStyle = flash > 0 ? "#ffffff" : "#6b6b8a";
  c.fillRect(x - 55 * s, y - 220 * s, 110 * s, 220 * s);
  c.beginPath(); c.arc(x, y - 260 * s, 38 * s, 0, 7); c.fill();
  c.strokeStyle = "#e9e4d8"; c.lineWidth = 2; c.strokeRect(x - 55 * s, y - 220 * s, 110 * s, 220 * s);
  c.restore();
}
/** t = seconds since this animation started. face -1 = looking left. Never mirrors the text on his suit. */
export function drawBoss(c: CanvasRenderingContext2D, anim: string, t: number, x: number, y: number, face: 1 | -1, phase3 = false, flash = 0, scale = 0.86) {
  const a = bossPose(anim, face, phase3);
  const i = a && img.get(a.file);
  if (!a || !i || !a.cell || !a.anchor) {
    if (FLAGS.priorityArt) drawPlainBoss(c, x, y, flash, scale);
    return;
  }
  const k = man.boss.pxPerUnit / scale, [w, h] = a.cell;
  c.save();
  if (flash > 0) c.filter = `brightness(${1 + flash * 2.5})`;
  c.drawImage(i, frameOf(a, t) * w, 0, w, h, x - a.anchor[0] / k, y - a.anchor[1] / k, w / k, h / k);
  c.restore();
}
// no pose at all: a small bright figure
function drawPlainPlayer(c: CanvasRenderingContext2D, x: number, y: number, face: 1 | -1, low: boolean) {
  const h = low ? 24 : 46;
  c.save();
  c.fillStyle = "#f0b429"; c.fillRect(x - 11, y - h, 22, h);
  c.fillStyle = "#ffe7c4"; c.beginPath(); c.arc(x, y - h - 9, 10, 0, 7); c.fill();
  c.fillStyle = "#ffffff"; c.fillRect(face > 0 ? x + 11 : x - 33, y - h + 12, 22, 4); // the blade side
  c.restore();
}
export function drawPlayer(c: CanvasRenderingContext2D, anim: string, t: number, x: number, y: number, face: 1 | -1, weapon: Rarity | null) {
  const A = man.player.anims;
  const a = FLAGS.priorityArt && !(A[anim] && img.has(A[anim].file)) ? A.idle : A[anim], i = a && img.get(a.file);
  if (!i) {
    if (FLAGS.priorityArt) drawPlainPlayer(c, x, y, face, anim === "duck");
    return;
  }
  const k = man.player.pxPerUnit, [w, h] = man.player.cell, [ax, ay] = man.player.anchor, f = frameOf(a, t);
  c.save(); c.translate(x, y); c.scale(face / k, 1 / k);
  const b = weapon && anim !== "drink" ? man.blades[weapon] : null, bi = b && img.get(b.file), hand = a.hand?.[f];
  if (b && bi && hand) {
    c.save(); c.translate(hand[0] - ax, hand[1] - ay); c.rotate((hand[2] * Math.PI) / 180);
    c.drawImage(bi, -b.grip[0], -b.grip[1]); c.restore();
  }
  c.drawImage(i, f * w, 0, w, h, -ax, -ay, w, h);
  c.restore();
}
/** f = 0,1,2 across the swing; draw at the player's chest */
export function drawSlash(c: CanvasRenderingContext2D, weapon: Rarity, f: number, x: number, y: number, face: 1 | -1) {
  const i = img.get(`fx/slash_${weapon}.webp`);
  if (!i) return;
  const w = i.width / 3;
  c.save(); c.translate(x, y); c.scale(face / 2, 0.5); c.drawImage(i, f * w, 0, w, i.height, -149, -207, w, i.height); c.restore();
}
/** anchor is 0..1 of the image; art is 2x so scale 1 = intended size. False if the image is not there. */
export function drawFx(c: CanvasRenderingContext2D, name: string, x: number, y: number, o: { rot?: number; scale?: number; alpha?: number; frame?: number; frames?: number; anchor?: [number, number] } = {}): boolean {
  const i = img.get(`fx/${name}.webp`);
  if (!i) return false;
  const n = o.frames ?? 1, w = i.width / n, s = (o.scale ?? 1) / 2, [u, v] = o.anchor ?? [0.5, 0.5];
  c.save(); c.globalAlpha *= o.alpha ?? 1; c.translate(x, y); c.rotate(o.rot ?? 0); c.scale(s, s);
  c.drawImage(i, (o.frame ?? 0) * w, 0, w, i.height, -w * u, -i.height * v, w, i.height); c.restore();
  return true;
}
/** the player's real quote in the bubble style */
export function drawQuote(c: CanvasRenderingContext2D, text: string, x: number, y: number) {
  const s = text.length > 22 ? text.slice(0, 21) + "..." : text;
  c.save(); c.font = "700 14px 'JetBrains Mono', monospace"; c.textAlign = "center"; c.textBaseline = "middle";
  const w = c.measureText(s).width + 28;
  c.shadowColor = "rgba(255,80,60,.95)"; c.shadowBlur = 14; c.fillStyle = "#0e0d1a"; c.strokeStyle = "#ffdbb3"; c.lineWidth = 1.6;
  c.beginPath(); c.roundRect(x - w / 2, y - 14, w, 28, 9); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(x - w * 0.22, y + 14); c.lineTo(x - w * 0.27, y + 24); c.lineTo(x - w * 0.12, y + 14); c.fill(); c.stroke();
  c.shadowBlur = 0; c.fillRect(x - w * 0.22 + 1, y + 10, w * 0.1 - 2, 5); c.fillStyle = "#ffedd1"; c.fillText(s, x, y + 1); c.restore();
}

export type Attack = "slam" | "excuses" | "deadline" | "notifications" | "replyall";
export type Zone = { x: number; y: number; w: number; h: number; hint?: "up" | "down" };

function drawHintArrow(c: CanvasRenderingContext2D, z: Zone) {
  if (!z.hint) return;
  const dir = z.hint === "up" ? -1 : 1;
  const cx = z.x + z.w / 2;
  const cy = z.y + z.h - 16;
  c.fillStyle = "rgba(200,245,255,.95)";
  c.beginPath();
  c.moveTo(cx, cy + 7 * dir);
  c.lineTo(cx - 5, cy - 2 * dir);
  c.lineTo(cx + 5, cy - 2 * dir);
  c.closePath();
  c.fill();
  c.fillRect(cx - 1.5, cy - 7 * dir, 3, 6);
}
/** FORESIGHT. p = 0..1 progress towards the hit. level 0 draws nothing, 1 the danger zone, 2 also the icon over his head. */
export function drawForesight(c: CanvasRenderingContext2D, level: number, attack: Attack, zones: Zone[], p: number, bossX: number, headY = 112) {
  if (level < 1) return;
  c.save();
  for (const z of zones) {
    const a = 0.1 + 0.16 * p + 0.05 * Math.sin(p * 40);
    const g = c.createLinearGradient(0, z.y, 0, z.y + z.h);
    g.addColorStop(0, `rgba(120,215,255,${a * 0.25})`); g.addColorStop(1, `rgba(120,215,255,${a * 1.6})`);
    c.fillStyle = g; c.fillRect(z.x, z.y, z.w, z.h);
    c.strokeStyle = `rgba(170,235,255,${0.45 + 0.5 * p})`; c.lineWidth = 1.5; c.setLineDash([7, 5]); c.lineDashOffset = -p * 40;
    c.strokeRect(z.x, z.y, z.w, z.h);
    c.setLineDash([]); c.fillStyle = "rgba(200,245,255,.95)"; c.fillRect(z.x, z.y + z.h - 2, z.w * p, 2);
    drawHintArrow(c, z);
  }
  c.restore();
  if (level > 1) drawFx(c, "icon_foresee_" + attack, bossX, headY - 26, { scale: 1.1 + 0.15 * Math.sin(p * 20) });
}
export type Hud = { hearts: number; maxHearts: number; chai: number; strength: number; mind: number; weapon: Rarity; weaponName: string; bossHp: number; bossMax: number; marks?: number[]; compact?: boolean };
const RCOL: Record<Rarity, string> = { broken: "#9ea8bd", common: "#c7ccd6", rare: "#4d9eff", epic: "#b85cff", legendary: "#ffb329", mythical: "#fff2cc" };
export function drawHud(c: CanvasRenderingContext2D, h: Hud) {
  c.save();
  for (let i = 0; i < h.maxHearts; i++) {
    if (drawFx(c, i < h.hearts ? "icon_heart" : "icon_heart_empty", 34 + i * 34, 34, { scale: 0.72 }) || !FLAGS.priorityArt) continue;
    c.fillStyle = i < h.hearts ? "#e0343f" : "rgba(255,255,255,.2)"; c.fillRect(25 + i * 34, 25, 18, 18);
  }
  for (let i = 0; i < h.chai; i++) drawFx(c, "icon_chai", 30 + i * 24, 66, { scale: 0.52 });
  const stat = (name: string, label: string, v: number, x: number, col: string) => {
    drawFx(c, "icon_" + name, x, 34, { scale: 0.7 });
    if (!h.compact) {
      c.font = "700 9px 'JetBrains Mono', monospace"; c.fillStyle = "#cfc6b4"; c.textAlign = "left"; c.fillText(label, x + 22, 30);
    }
    for (let i = 0; i < 2; i++) { c.fillStyle = i < v ? col : "rgba(255,255,255,.14)"; c.fillRect(x + 22 + i * 17, 36, 14, 5); }
  };
  stat("strength", "STRENGTH", h.strength, 770, "#ffb359"); stat("mind", "FORESIGHT", h.mind, 866, "#73d9ff");
  if (!h.compact) {
    c.textAlign = "right"; c.font = "700 12px 'JetBrains Mono', monospace"; c.fillStyle = RCOL[h.weapon]; c.shadowColor = RCOL[h.weapon]; c.shadowBlur = 8;
    c.fillText(`${h.weapon.toUpperCase()}  ${h.weaponName}`, 940, 70); c.shadowBlur = 0;
  } else {
    drawBlade(c, h.weapon, 922, 72, -Math.PI / 4, 0.25);
  }
  const x = 250, w = 460, y = 508;
  if (!h.compact) {
    c.textAlign = "center"; c.font = "700 15px 'JetBrains Mono', Georgia, monospace"; c.fillStyle = "#f2e9d6"; c.fillText("THE YES-MAN", 480, y - 8);
  }
  c.fillStyle = "rgba(5,6,14,.8)"; c.fillRect(x - 2, y - 2, w + 4, 11);
  c.fillStyle = "#c21a24"; c.fillRect(x, y, w * Math.max(0, h.bossHp / h.bossMax), 7);
  c.fillStyle = "#f2e9d6"; for (const m of h.marks ?? [0.6, 0.25]) c.fillRect(x + w * m - 1, y - 3, 2, 13);
  c.strokeStyle = "rgba(242,233,214,.6)"; c.lineWidth = 1; c.strokeRect(x - 2.5, y - 2.5, w + 5, 12);
  c.restore();
}
/** blade pointing up at rot = -PI/2. Used by the forging scene: starts where the film's cursor ends (480, 247). False if the image is not there. */
export function drawBlade(c: CanvasRenderingContext2D, weapon: Rarity, x: number, y: number, rot = -Math.PI / 2, scale = 1, alpha = 1): boolean {
  const b = man.blades[weapon], i = b && img.get(b.file);
  if (!i) return false;
  c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.rotate(rot); c.scale(scale / 2, scale / 2); c.drawImage(i, -i.width / 2, -i.height / 2); c.restore();
  return true;
}

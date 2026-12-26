// THE YES-MAN: the boss's attack brain. bossStep(f, dt) runs once per fixed step while mode is "fight".
// Pure logic: no I/O, no clock. Randomness comes from f.rng (advanced here), so one seed is one fight.
// Geometry: the floor is ARENA.floorY and a player's feet sit on it; the body is P.w x P.h.
// boss.x is the boss centre, boss.y is its feet (floorY). A hazard with warn > 0 is a telegraph: it holds
// still and does not hurt. The engine owns collisions, slashes, reflection and hit-stop, and does not call
// bossStep during hit-stop.
import { FLAGS } from "../flags.ts";
import { ARENA, BOSS, P, TWO, WARN_BY_FOCUS } from "./contract.ts";
import type { BreakBeat } from "./contract.ts";
import { BOSS_FLAGS } from "./flags.ts";
import type { Attack, Boss, BossAttack, Fight, Hazard, LessonAttack, Pending } from "./contract.ts";

const FLOOR = ARENA.floorY;
const W = ARENA.w;

export const IDLE_GAP = 1.2; // open window between attacks, seconds
export const RECOVER = 0.8; // boss recovers after an ordinary attack
export const ACT: Record<BossAttack, number> = {
  thumb: 0.5, excuses: 2.0, deadline: 1.2, notify: 1.6, replyall: 3.0, typing: 0.5, calendar: 0.5, reschedule: 0.5, copy: 0.5, rhythm: 0.5, delegate: 0.5,
};

/** Variations of each attack. The first is the basic one. */
export const VARIANTS: Record<BossAttack, string[]> = {
  thumb: ["single", "double", "late"],
  excuses: ["highlow", "lowlow", "three", "boomerang"],
  deadline: ["far", "near", "stops"],
  notify: ["gap", "waves", "stairs"],
  replyall: ["slamfirst", "quotesfirst"],
  typing: ["typing"], calendar: ["calendar"], reschedule: ["reschedule"], copy: ["copy"], rhythm: ["rhythm"], delegate: ["delegate"],
};

// In the varied fight the boss rests only after the last hazard of an attack has left.
export const REST = 0.35; // recover (Reply All keeps the longer punish window)
export const VARIED_GAP = 0.55; // then this idle gap
export const COMBO_GAP = 0.35; // between the two attacks of a combo, after the first has cleared
export const DOUBLE_DELAY = 0.4; // the marker of a double's second slam, after the first waves have passed the player
export const LATE_HANG = 0.35;
export const PULSE = 0.45; // typing: seconds between pulses
export const TYPING_WAVE = { w: 36, h: 40, speed: 300, life: 4 };
export const CALENDAR = { slots: 5, extra: 0.6, h: 200, life: 0.25, reach: 200 };
export const RESCHEDULE = { slide: 0.7, speed: 400, offset: 240, minLock: 0.55 };
export const BOOMERANG = { speed: 250, minWarn: 0.45 };
export const STAIRS = { n: 7, step: 0.3, life: 1.6 };
export const WAVES = { life: 1.2, delay: 1.6, shift: 150 };
export const FIRST_WARN = 0.9; // the first Rhythm and the first Delegate warn at least this long
export const RHYTHM = [0, 0.45, 1.35]; // release after the warning: short, short... LONG. Never changes.
export const RHYTHM_LANES = ["head", "head", "low"] as const; // the long gap leaves time to stand up and jump
export const DELEGATE = { rest: 0.25, x: 160, clear: 220 }; // clear = least distance the copy's quote starts from the player

/** Two health bars. Never in the story; needs parry and variety. */
export function twoBars(f: Fight): boolean {
  return BOSS_FLAGS.TWO_BARS && FLAGS.PARRY_ON && FLAGS.bossVariety && !f.setup.basic;
}

/** 1 = bar 1, 2 = bar 2 above 40%, 3 = below (stays 3 after truth break 2). One bar: the old HP thirds. */
export function phaseOf(f: Fight): 1 | 2 | 3 {
  const b = f.boss;
  const frac = b.hp / b.maxHp;
  if (!twoBars(f)) return frac >= BOSS.notifyBelow ? 1 : frac >= BOSS.replyAllBelow ? 2 : 3;
  if (b.bar !== 2) return 1;
  return b.truthDone >= 2 || frac <= TWO.break2At ? 3 : 2;
}

/** Variations, new attacks and combos. Off in the story and when the flag is off. */
export function varied(f: Fight): boolean {
  return FLAGS.bossVariety && !f.setup.basic;
}

// Every hazard has a clear answer. A standing body spans FLOOR-64..FLOOR (366..430). A full jump lifts the
// feet about 128 px (jumpV^2 / 2g). A dash is invincible for dashTime. Sizes are checked in test/boss-ai.test.ts.
export const SHOCK = { w: 36, h: 56, speed: 240, life: 4 };
export const SLAM = { w: 80, h: 60, life: 0.12 };
export const EXCUSE = {
  w: 88, speed: 300, life: 4,
  high: { y: FLOOR - 150, h: 32 }, // bottom at FLOOR-118: visibly over the drawn head; a jump still runs into it
  low: { y: FLOOR - 30, h: 30 }, // at the feet: jump, dash or slash
  head: { y: FLOOR - 62 - 32, h: 32 }, // Rhythm: hits a standing body (64), clears a duck (58), so it can be ducked or parried
};
export const HAND = { w: 24, h: 60, gap: 66, speed: 300, life: 6 };
export const COLUMN = { w: 64, h: 200, gap: 120, fall: 520, life: 3 };
export const COLUMN_REST_Y = FLOOR - COLUMN.h;

const REPLY_EXCUSE_DELAY = 1.2; // Reply All: the excuses follow the slam by this much
const COMBO_CHANCE = 0.35; // below 25% HP
const LANE_LAG = 0.9; // the second excuse of a volley follows the first by this much

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

// mulberry32 on the fight's own state, so the same seed gives the same fight.
function rand(f: Fight): number {
  f.rng = (f.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(f.rng ^ (f.rng >>> 15), 1 | f.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function spawn(f: Fight, h: Omit<Hazard, "id">): void {
  f.hazards.push({ id: f.nextId++, ...h });
}

function quotesOf(f: Fight): string[] {
  const q = f.setup.lies.map((l) => l.quote.replace(/\s+/g, " ").trim()).filter((s) => s.length > 0);
  return q.length ? q : ["on it"];
}

function clip(s: string, max = 48): string {
  return s.length <= max ? s : `${s.slice(0, max - 3).trimEnd()}...`;
}

// The height the attack is aimed at: the platform the player is standing on, else the floor.
// Without this a platform is a safe spot that nothing reaches.
export function groundOf(f: Fight): number {
  const p = f.player;
  return p.grounded && p.y < FLOOR - 60 ? p.y : FLOOR;
}

// Attack 1: a giant thumb comes down on the player's column; shockwaves run both ways along the floor.
function spawnThumb(f: Fight, warn: number): number[] {
  const x = clamp(f.player.x, 40, W - 40);
  const ground = groundOf(f);
  spawn(f, {
    kind: "slam", rect: { x: x - SLAM.w / 2, y: ground - SLAM.h, w: SLAM.w, h: SLAM.h },
    vx: 0, vy: 0, warn, life: SLAM.life,
  });
  return [-SHOCK.speed, SHOCK.speed].map((vx) => {
    spawn(f, {
      kind: "shockwave", rect: { x: x - SHOCK.w / 2, y: ground - SHOCK.h, w: SHOCK.w, h: SHOCK.h },
      vx, vy: 0, warn, life: SHOCK.life,
    });
    return f.nextId - 1;
  });
}

function quoteHazard(f: Fight, lane: "high" | "low" | "head", x: number, vx: number, warn: number, text: string, life = EXCUSE.life): number {
  const cfg = EXCUSE[lane];
  const id = f.nextId;
  spawn(f, {
    kind: "excuse", rect: { x, y: cfg.y - (FLOOR - groundOf(f)), w: EXCUSE.w, h: cfg.h },
    vx, vy: 0, warn, life, text: clip(text), slashable: true, reflected: false,
  });
  return id;
}

// Attack 2: the player's own quotes fly across, one high and one low, 0.5 s apart.
function spawnExcuses(f: Fight, warn: number, variant = "highlow"): number[] {
  const b = f.boss;
  const dir: 1 | -1 = f.player.x >= b.x ? 1 : -1;
  const quotes = quotesOf(f);
  const coin = (): "high" | "low" => (rand(f) < 0.5 ? "high" : "low");
  let lanes: ("high" | "low")[];
  let lag = LANE_LAG;
  if (variant === "lowlow") { lanes = ["low", "low"]; lag = 1.0; }
  else if (variant === "three") {
    lanes = [coin(), coin(), coin()];
    if (!lanes.includes("low")) lanes[Math.floor(rand(f) * 3)] = "low";
    lag = 1.0;
  } else if (variant === "boomerang") lanes = ["low"];
  else lanes = rand(f) < 0.5 ? ["high", "low"] : ["low", "high"];
  return lanes.map((lane, i) => {
    const text = quotes[Math.floor(rand(f) * quotes.length)];
    const boom = variant === "boomerang";
    const id = quoteHazard(f, lane, b.x - EXCUSE.w / 2, dir * EXCUSE.speed, warn + i * lag, text, boom ? 10 : EXCUSE.life);
    if (boom) {
      // turns just past the wall, so it never stops on top of a player standing there
      f.hazards[f.hazards.length - 1].turn = {
        at: dir < 0 ? -EXCUSE.w - 12 : W + 12, vx: -dir * BOOMERANG.speed, warn: Math.max(BOOMERANG.minWarn, warn),
      };
    }
    return id;
  });
}

// Attack 3: a clock hand sweeps the arena from the far edge, with its tip 66px above the floor.
function spawnHand(f: Fight, warn: number, variant = "far"): void {
  const far = f.player.x < W / 2 ? -1 : 1;
  const dir = variant === "near" ? -far : far;
  const h = groundOf(f) - HAND.gap;
  spawn(f, {
    kind: "hand", rect: { x: dir < 0 ? W : -HAND.w, y: 0, w: HAND.w, h },
    vx: dir * HAND.speed, vy: 0, warn, life: HAND.life,
  });
  if (variant === "stops") {
    f.hazards[f.hazards.length - 1].turn = { at: W / 2 - HAND.w / 2, vx: dir * HAND.speed, warn: 0.4 };
  }
}

// Attack 4: falling columns. One gap, centred near the player, so one walk gets them into it.
function column(f: Fight, x: number, w: number, warn: number, life: number, wave?: number): void {
  spawn(f, { kind: "column", rect: { x, y: -COLUMN.h, w, h: COLUMN.h }, vx: 0, vy: COLUMN.fall, warn, life, wave });
}

function wall(f: Fight, g0: number, warn: number, life: number, wave?: number): void {
  const gapEnd = g0 + COLUMN.gap;
  for (let r = g0; r > 0; r -= COLUMN.w) {
    const x = Math.max(0, r - COLUMN.w);
    column(f, x, r - x, warn, life, wave);
  }
  for (let l = gapEnd; l < W; l += COLUMN.w) column(f, l, Math.min(COLUMN.w, W - l), warn, life, wave);
}

// The boss body is solid, so a dodge on foot must stay on the player's side of it.
export function sideOf(f: Fight): [number, number] {
  const clear = (BOSS.w + P.w) / 2;
  return f.player.x < f.boss.x ? [40, f.boss.x - clear] : [f.boss.x + clear, W - 40];
}

function spawnColumns(f: Fight, warn: number, variant = "gap"): void {
  if (variant === "stairs") {
    // columns land one by one from one side; the far end stays free. From behind the boss, never from the right.
    const left = f.player.x > f.boss.x || rand(f) < 0.5;
    for (let i = 0; i < STAIRS.n; i++) {
      column(f, left ? i * COLUMN.w : W - (i + 1) * COLUMN.w, COLUMN.w, warn + i * STAIRS.step, STAIRS.life, 0);
    }
    return;
  }
  const g0 = clamp(f.player.x - COLUMN.gap / 2, 0, W - COLUMN.gap);
  if (variant !== "waves") {
    wall(f, g0, warn, COLUMN.life);
    return;
  }
  // the second gap is one short walk from the first, and on the player's side of the boss
  const [lo, hi] = sideOf(f);
  const least = Math.max(0, lo - COLUMN.gap / 2);
  const most = Math.min(W - COLUMN.gap, hi - COLUMN.gap / 2);
  const way = rand(f) < 0.5 ? -1 : 1;
  const at = (s: number) => clamp(g0 + s * WAVES.shift, least, most);
  const g1 = Math.abs(at(way) - g0) >= Math.abs(at(-way) - g0) ? at(way) : at(-way);
  wall(f, g0, warn, WAVES.life, 0);
  wall(f, g1, warn + WAVES.delay, WAVES.life + 0.4, 1);
}

// New: "I'm typing..." pulses, then one low wave both ways. The last, bigger pulse is one full warning ahead.
function spawnTyping(f: Fight, warn: number): number {
  const pulses = 2 + Math.floor(rand(f) * 3);
  const release = (pulses - 1) * PULSE + warn;
  f.boss.pulses = pulses;
  for (const vx of [-TYPING_WAVE.speed, TYPING_WAVE.speed]) {
    spawn(f, {
      kind: "shockwave", rect: { x: f.boss.x - TYPING_WAVE.w / 2, y: FLOOR - TYPING_WAVE.h, w: TYPING_WAVE.w, h: TYPING_WAVE.h },
      vx, vy: 0, warn: release, life: TYPING_WAVE.life,
    });
  }
  return release;
}

// New: the floor is a week of five slots; three are booked, then slammed. One free slot is always within reach.
function spawnCalendar(f: Fight, warn: number): number {
  const slotW = W / CALENDAR.slots;
  const [lo, hi] = sideOf(f);
  const x = f.player.x;
  const all = Array.from({ length: CALENDAR.slots }, (_, k) => k);
  const reach = all.map((k) => {
    const a = Math.max(lo, k * slotW + P.w / 2 + 4);
    const z = Math.min(hi, (k + 1) * slotW - P.w / 2 - 4);
    return a > z ? Infinity : x < a ? a - x : x > z ? x - z : 0;
  });
  let near = all.filter((k) => reach[k] <= CALENDAR.reach);
  if (near.some((k) => reach[k] > 0)) near = near.filter((k) => reach[k] > 0); // make them move when we can
  const free = near.length ? near[Math.floor(rand(f) * near.length)] : reach.indexOf(Math.min(...reach));
  const others = all.filter((k) => k !== free);
  const free2 = others[Math.floor(rand(f) * others.length)];
  const total = warn + CALENDAR.extra;
  for (const k of others) {
    if (k === free2) continue;
    spawn(f, {
      kind: "slot", rect: { x: k * slotW, y: FLOOR - CALENDAR.h, w: slotW, h: CALENDAR.h },
      vx: 0, vy: 0, warn: total, life: CALENDAR.life,
    });
  }
  return total;
}

// New: a slam marker that slides after the player, then locks for at least half a second before it lands.
function spawnReschedule(f: Fight, warn: number): number {
  const lock = Math.max(RESCHEDULE.minLock, warn);
  const side = rand(f) < 0.5 ? -1 : 1;
  let x = f.player.x + side * RESCHEDULE.offset;
  if (x < 40 || x > W - 40) x = f.player.x - side * RESCHEDULE.offset;
  spawn(f, {
    kind: "slam", rect: { x: x - SLAM.w / 2, y: FLOOR - SLAM.h, w: SLAM.w, h: SLAM.h },
    vx: 0, vy: 0, warn: RESCHEDULE.slide + lock, life: SLAM.life, lock,
  });
  return RESCHEDULE.slide + lock;
}

const fromEdge = (from: 1 | -1): number => (from > 0 ? -EXCUSE.w - 12 : W + 12);

// New: two of the player's quotes, one from each wall, one high and one low. The second waits for the first to pass.
function spawnCopy(f: Fight, warn: number): void {
  const quotes = quotesOf(f);
  const i = Math.floor(rand(f) * quotes.length);
  const j = quotes.length > 1 ? (i + 1 + Math.floor(rand(f) * (quotes.length - 1))) % quotes.length : i;
  const from: 1 | -1 = rand(f) < 0.5 ? 1 : -1; // 1 = from the left wall
  const lane = rand(f) < 0.5 ? "high" : "low";
  const id = quoteHazard(f, lane, fromEdge(from), from * EXCUSE.speed, warn, quotes[i]);
  queue(f, { what: "copy2", t: 0.3, after: [id], text: quotes[j], from: from > 0 ? -1 : 1, lane: lane === "high" ? "low" : "high" });
}

// Bar 2: three of the player's quotes, always the same rhythm: duck, duck... JUMP. Each one can also be parried.
function spawnRhythm(f: Fight, warn: number): void {
  const b = f.boss;
  const dir: 1 | -1 = f.player.x >= b.x ? 1 : -1;
  const quotes = quotesOf(f);
  const i = Math.floor(rand(f) * quotes.length);
  RHYTHM.forEach((at, k) => quoteHazard(f, RHYTHM_LANES[k], b.x - EXCUSE.w / 2, dir * EXCUSE.speed, warn + at, quotes[(i + k) % quotes.length]));
}

// Bar 2: a copy of him on the other side of the player. He, then it, he, then it: never together.
function delegateThrow(f: Fight, who: "boss" | "clone", warn: number): number {
  const b = f.boss;
  const quotes = quotesOf(f);
  const text = quotes[Math.floor(rand(f) * quotes.length)];
  const bossSide: 1 | -1 = f.player.x < b.x ? 1 : -1; // where he stands, seen from the player
  if (who === "boss") return quoteHazard(f, "low", b.x - EXCUSE.w / 2, -bossSide * EXCUSE.speed, warn, text);
  const side: 1 | -1 = bossSide === 1 ? -1 : 1;
  const cx = side < 0 ? DELEGATE.x : W - 40;
  const x = side < 0
    ? Math.max(fromEdge(1), Math.min(cx - EXCUSE.w / 2, f.player.x - DELEGATE.clear - EXCUSE.w))
    : Math.min(fromEdge(-1), Math.max(cx - EXCUSE.w / 2, f.player.x + DELEGATE.clear));
  if (f.clone) {
    f.clone.x = cx;
    f.clone.face = side < 0 ? 1 : -1;
    f.clone.throws -= 1;
  }
  f.events.push({ type: "clone", what: "throw" });
  return quoteHazard(f, "low", x, -side * EXCUSE.speed, warn, text);
}

function spawnDelegate(f: Fight, warn: number): void {
  const side: 1 | -1 = f.player.x < f.boss.x ? -1 : 1; // the copy's side of the player
  f.clone = { x: side < 0 ? DELEGATE.x : W - 40, face: side < 0 ? 1 : -1, throws: 2, t: 0 };
  f.events.push({ type: "clone", what: "in" });
  queue(f, { what: "clone", t: DELEGATE.rest, after: [delegateThrow(f, "boss", warn)] });
}

function dropClone(f: Fight): void {
  if (!f.clone) return;
  f.clone = undefined;
  f.events.push({ type: "clone", what: "out" });
}

function queue(f: Fight, p: Pending): void {
  (f.boss.pending ??= []).push(p);
}

export type TierParams = { gap: number; recover: number; speed: number; comboP: number; delayP: number; early?: boolean /* the next attack need not wait for one that has left the player behind */; weight?: Partial<Record<BossAttack, number>> };

const PARRY_TIERS: readonly TierParams[] = [
  { gap: 1.1, recover: 0.8, speed: 1.0, comboP: 0, delayP: 0 }, // 100-60%
  { gap: 0.85, recover: 0.65, speed: 1.15, comboP: 0.25, delayP: 0.20 }, // 60-25%
  { gap: 0.65, recover: 0.5, speed: 1.3, comboP: 0.50, delayP: 0.35 }, // <25%
];

// Bar 2 favours the attacks that have to be answered and rarely sends the ones a player can stand through.
const BAR2_WEIGHT: Partial<Record<BossAttack, number>> = { rhythm: 3, delegate: 3, excuses: 1.5, typing: 0.7, calendar: 0.5, deadline: 0.3 };

// Two bars: bar 1 learns him, bar 2 is faster.
export const BAR_TIERS: readonly TierParams[] = [
  PARRY_TIERS[0],
  { gap: 0.6, recover: 0.4, speed: 1.2, comboP: 0.5, delayP: 0.20, early: true, weight: BAR2_WEIGHT },
  { gap: 0.45, recover: 0.35, speed: 1.3, comboP: 0.8, delayP: 0.35, early: true, weight: BAR2_WEIGHT },
];

export function tierParams(f: Fight): TierParams {
  const deaths = f.setup.deaths ?? 0;
  const tiers = twoBars(f) ? BAR_TIERS : PARRY_TIERS;
  let p = tiers[f.setup.basic || deaths >= 4 ? 0 : phaseOf(f) - 1];
  if (!f.setup.basic && deaths >= 2) {
    p = { ...p, gap: p.gap * 1.2 };
  }
  return p;
}

const DELAYED_VARIANTS: Partial<Record<BossAttack, string>> = {
  thumb: "late",
  deadline: "stops",
  excuses: "boomerang",
};

function applySpeedToNew(f: Fight, fromIdx: number, speed: number): void {
  if (speed === 1) return;
  for (let i = fromIdx; i < f.hazards.length; i++) {
    const h = f.hazards[i];
    h.vx *= speed;
    h.vy *= speed;
    if (h.turn) h.turn.vx *= speed;
  }
}

export function startAttack(f: Fight, attack: BossAttack, variant: string = VARIANTS[attack][0], speedOverride?: number): void {
  const b = f.boss;
  const rawWarn = WARN_BY_FOCUS[f.setup.stats.focus];
  let warn = FLAGS.PARRY_ON ? Math.max(rawWarn, 0.45) : rawWarn;
  if ((attack === "rhythm" || attack === "delegate") && !f.met?.includes(attack)) {
    (f.met ??= []).push(attack);
    warn = Math.max(warn, FIRST_WARN);
  }
  let total: number = warn;
  b.attack = attack;
  b.variant = variant;
  b.phase = "warn";
  b.pending = [];
  b.history.push(attack);
  if (b.history.length > 12) b.history.splice(0, b.history.length - 12);
  b.past = [...(b.past ?? []), `${attack}:${variant}`].slice(-3);
  dropClone(f);
  const startIdx = f.hazards.length;
  switch (attack) {
    case "thumb": {
      if (variant === "late") total = warn + LATE_HANG;
      const waves = spawnThumb(f, total);
      if (variant === "late") for (const h of f.hazards) if (h.kind === "slam" && h.warn === total) h.shake = LATE_HANG;
      // the second marker appears where the player stands once the first waves are past them, one full warning before it lands
      if (variant === "double") queue(f, { what: "slam", t: DOUBLE_DELAY, after: waves });
      break;
    }
    case "excuses":
      if (variant === "firstSlow") {
        const dir: 1 | -1 = f.player.x >= b.x ? 1 : -1;
        const q = quotesOf(f)[0];
        quoteHazard(f, "low", b.x - EXCUSE.w / 2, dir * EXCUSE.speed * 0.7, warn, q, EXCUSE.life);
      } else {
        spawnExcuses(f, warn, variant);
      }
      break;
    case "deadline": spawnHand(f, warn, variant); break;
    case "notify": spawnColumns(f, warn, variant); break;
    case "replyall":
      if (variant === "quotesfirst") queue(f, { what: "slam", t: 0.2, after: spawnExcuses(f, warn) });
      else {
        spawnThumb(f, warn);
        spawnExcuses(f, warn + REPLY_EXCUSE_DELAY);
      }
      break;
    case "typing": total = spawnTyping(f, warn); break;
    case "calendar": total = spawnCalendar(f, warn); break;
    case "reschedule": total = spawnReschedule(f, warn); break;
    case "copy": spawnCopy(f, warn); break;
    case "rhythm": spawnRhythm(f, warn); break;
    case "delegate": spawnDelegate(f, warn); break;
  }
  if (FLAGS.PARRY_ON) {
    const spd = speedOverride ?? (variant === "firstSlow" ? 1 : tierParams(f).speed);
    applySpeedToNew(f, startIdx, spd);
  }
  b.t = total;
  b.warn = total;
  f.events.push({ type: "warn", attack });
}

/** New attacks open to this player. Copy needs two lies to quote. */
export function newAttacks(f: Fight): BossAttack[] {
  return f.setup.lies.length >= 2 ? ["typing", "calendar", "reschedule", "copy"] : ["typing", "calendar", "reschedule"];
}

// Above 60%: the basics and one new attack fixed by the seed. 60-25%: variations. Below 25%: everything.
// Never the same attack twice running, never the same variation within the last three. More lies, more quotes.
export function pickVaried(f: Fight): { attack: BossAttack; variant: string } {
  const b = f.boss;
  const tier = phaseOf(f);
  // two bars: the bottom half of bar 1 keeps bar 1's attacks and opens their variations
  const basicOnly = tier === 1 && !(twoBars(f) && b.hp <= b.maxHp / 2);
  const lies = Math.min(f.setup.lies.length, BOSS.maxLies);
  const extra = newAttacks(f);
  const pool: BossAttack[] = ["thumb", "excuses", "deadline"];
  const fresh = extra[(Math.imul(f.setup.seed + 1, 0x9e3779b1) >>> 16) % extra.length];
  if (tier === 1) pool.push(fresh);
  else pool.push("notify", "typing", "calendar", "reschedule");
  if (tier === 3) {
    pool.push("replyall");
    if (lies >= 2) pool.push("copy");
  }
  if (twoBars(f) && tier >= 2) pool.push("rhythm", "delegate");
  const prev = b.history[b.history.length - 1];
  const past = b.past ?? [];
  // the seed's new attack is met by the third attack at the latest
  if (tier === 1 && b.history.length >= 2 && !b.history.includes(fresh)) return { attack: fresh, variant: VARIANTS[fresh][0] };
  const options = pool.filter((a) => a !== prev).map((attack) => {
    const all = VARIANTS[attack];
    const open = basicOnly || all.length === 1 ? [all[0]] : all.filter((v) => !past.includes(`${attack}:${v}`));
    const weight = attack === "excuses" ? 1 + 0.35 * lies : attack === "copy" ? 0.4 * lies : 1;
    return { attack, open, weight: weight * (tierParams(f).weight?.[attack] ?? 1) };
  }).filter((o) => o.open.length > 0);
  // bar 2 shows its new tricks early: every other pick until each has been met
  const unmet = (["rhythm", "delegate"] as const).find((a) => pool.includes(a) && !f.met?.includes(a));
  if (unmet && rand(f) < 0.5) return { attack: unmet, variant: unmet };
  // Section 5 adaptive counters when PARRY_ON
  if (FLAGS.PARRY_ON) {
    const tp = tierParams(f);
    if ((f.parryStreak ?? 0) >= 3) {
      f.parryStreak = 0;
      const redPool: BossAttack[] = tier >= 2 ? ["notify", "calendar", "reschedule"] : [fresh === "calendar" || fresh === "reschedule" ? fresh : "thumb"];
      if (rand(f) < 0.6 || tier === 1) {
        const a = redPool[Math.floor(rand(f) * redPool.length)];
        return { attack: a, variant: VARIANTS[a][0] };
      }
      const delayedChoices: { attack: BossAttack; variant: string }[] = [
        { attack: "thumb", variant: "late" },
        { attack: "deadline", variant: "stops" },
        { attack: "excuses", variant: "boomerang" },
      ];
      return delayedChoices[Math.floor(rand(f) * delayedChoices.length)];
    }
    if ((f.cornerTime ?? 0) >= 3.0) {
      f.cornerTime = 0;
      const cornerPool: BossAttack[] = tier >= 2 ? ["thumb", "reschedule", "excuses", "deadline"] : ["thumb", "excuses", "deadline"];
      const a = cornerPool[Math.floor(rand(f) * cornerPool.length)];
      return { attack: a, variant: VARIANTS[a][0] };
    }
    let r = rand(f) * options.reduce((s, o) => s + o.weight, 0);
    const chosen = options.find((o) => (r -= o.weight) < 0) ?? options[options.length - 1];
    let variant = chosen.open[Math.floor(rand(f) * chosen.open.length)];
    const delayedVar = DELAYED_VARIANTS[chosen.attack];
    if (tp.delayP > 0 && delayedVar && chosen.open.includes(delayedVar) && rand(f) < tp.delayP) {
      variant = delayedVar;
    }
    return { attack: chosen.attack, variant };
  }

  let r = rand(f) * options.reduce((s, o) => s + o.weight, 0);
  const chosen = options.find((o) => (r -= o.weight) < 0) ?? options[options.length - 1];
  return { attack: chosen.attack, variant: chosen.open[Math.floor(rand(f) * chosen.open.length)] };
}

// Gone, or past the player and moving away.
function passed(f: Fight, id: number): boolean {
  const h = f.hazards.find((x) => x.id === id);
  if (!h) return true;
  if (h.warn > 0) return false;
  return h.vx > 0 ? h.rect.x > f.player.x + P.w / 2 : h.rect.x + h.rect.w < f.player.x - P.w / 2;
}

// Past the player, moving away and faster than they can run: it cannot hurt them any more.
function leaving(f: Fight, h: Hazard): boolean {
  return !h.turn && Math.abs(h.vx) > P.run && passed(f, h.id);
}

function runPending(f: Fight, dt: number): void {
  const list = f.boss.pending;
  if (!list?.length) return;
  const rawWarn = WARN_BY_FOCUS[f.setup.stats.focus];
  const warn = FLAGS.PARRY_ON ? Math.max(rawWarn, 0.45) : rawWarn;
  const spd = FLAGS.PARRY_ON ? tierParams(f).speed : 1;
  for (let i = list.length - 1; i >= 0; i--) {
    const q = list[i];
    if (!q.after.every((id) => passed(f, id))) continue;
    q.t -= dt;
    if (q.t > 1e-9) continue;
    list.splice(i, 1);
    const startIdx = f.hazards.length;
    if (q.what === "slam") spawnThumb(f, warn);
    else if (q.what === "clone" || q.what === "boss") {
      const id = delegateThrow(f, q.what, warn);
      // he, the copy, he, the copy: then the copy is done
      if (q.what === "boss") queue(f, { what: "clone", t: DELEGATE.rest, after: [id] });
      else if ((f.clone?.throws ?? 0) > 0) queue(f, { what: "boss", t: DELEGATE.rest, after: [id] });
    } else {
      const from = q.from ?? 1;
      quoteHazard(f, q.lane ?? "low", fromEdge(from), from * EXCUSE.speed, warn, q.text ?? "on it");
    }
    if (FLAGS.PARRY_ON) applySpeedToNew(f, startIdx, spd);
  }
}

function begin(f: Fight): void {
  if (FLAGS.PARRY_ON && f.setup.firstFight && !f.firstExcuseDone) {
    f.firstExcuseDone = true;
    startAttack(f, "excuses", "firstSlow", 1);
    return;
  }
  const next = pickVaried(f);
  startAttack(f, next.attack, next.variant);
}

const comboRecover = new WeakSet<Boss>();

function tickVaried(f: Fight, dt: number): void {
  const b = f.boss;
  runPending(f, dt);
  b.t -= dt;
  if (b.phase === "warn") {
    if (b.t > 0) return;
    b.phase = "act";
    b.t += b.attack ? ACT[b.attack] : 0.5;
    return;
  }
  if (b.phase === "act") {
    // the attack is over only when nothing of it can still hurt
    const early = twoBars(f) && tierParams(f).early;
    if (b.pending?.length || f.hazards.some((h) => !h.reflected && !(early && leaving(f, h)))) {
      b.t = Math.max(b.t, b.chain ? COMBO_GAP : 0);
      return;
    }
    if (early && !b.chain) b.t = Math.min(b.t, 0);
    if (b.t > 0) return;
    dropClone(f);
    if (FLAGS.PARRY_ON && f.setup.firstFight && b.variant === "firstSlow" && !f.firstExcuseRepeated && f.parryStreak === 0) {
      f.firstExcuseRepeated = true;
      startAttack(f, "excuses", "firstSlow", 1);
      return;
    }
    if (b.chain) {
      b.chain = false;
      comboRecover.add(b);
      begin(f);
      return;
    }
    b.phase = "recover";
    if (FLAGS.PARRY_ON) {
      const tp = tierParams(f);
      const minRec = comboRecover.has(b) ? 1.0 : tp.recover;
      comboRecover.delete(b);
      b.t = b.attack === "replyall" ? Math.max(BOSS.punishWindow, minRec) : minRec;
    } else {
      b.t = b.attack === "replyall" ? BOSS.punishWindow : REST;
    }
    return;
  }
  if (b.t > 0) return;
  if (b.phase !== "idle") {
    // no attack to recover from = back from a truth break: hands are still on the text box, so a full gap
    const gap = FLAGS.PARRY_ON
      ? (b.attack ? tierParams(f).gap : IDLE_GAP)
      : (b.attack ? VARIED_GAP : IDLE_GAP);
    b.phase = "idle";
    b.attack = null;
    b.t += gap;
    return;
  }
  if (!opened.has(b)) {
    opened.add(b);
    b.t = FLAGS.PARRY_ON ? tierParams(f).gap : IDLE_GAP;
    return;
  }
  if (f.coach?.hold) {
    b.t = 0;
    return;
  }
  if (f.coach?.next) {
    startLesson(f, f.coach.next);
    return;
  }
  begin(f);
  if (FLAGS.PARRY_ON) {
    const tp = tierParams(f);
    b.chain = tp.comboP > 0 && rand(f) < tp.comboP;
  } else {
    b.chain = b.hp / b.maxHp < BOSS.replyAllBelow && rand(f) < COMBO_CHANCE;
  }
}

// Never the same attack three times running. Notify needs under 60% HP, Reply All under 25%.
const LESSON_ATTACK: Record<LessonAttack, Attack> = { text: "excuses", duck: "deadline", away: "thumb", jump: "thumb", parry: "excuses" };

// A tutorial attack asks for one key only: the low text, the hand, the slam alone, one wave, or one parryable text.
export function startLesson(f: Fight, lesson: LessonAttack): void {
  const first = f.nextId; // only what this attack spawns is touched; older hazards are still in flight
  startAttack(f, LESSON_ATTACK[lesson]);
  const low = ARENA.floorY - 60;
  const dir = f.player.x < f.boss.x ? -1 : 1;
  f.hazards = f.hazards.filter((h) => {
    if (h.id < first) return true;
    if (lesson === "text" || lesson === "parry") return h.rect.y > low;
    if (lesson === "away") return h.kind !== "shockwave";
    return lesson !== "jump" || (h.kind === "shockwave" && Math.sign(h.vx) === dir); // one wave, toward the player
  });
  for (const h of f.hazards) {
    if (h.id < first) continue;
    if (lesson === "text" || lesson === "parry") h.warn = Math.min(h.warn, f.boss.t); // no lane lag when there is one text
    if (lesson === "jump") h.rect.x = f.boss.x - SHOCK.w / 2; // from the boss
  }
}

function pickAttack(f: Fight): Attack {
  const b = f.boss;
  const frac = b.hp / b.maxHp;
  const pool: Attack[] = ["thumb", "excuses", "deadline"];
  if (frac < BOSS.notifyBelow) pool.push("notify");
  if (frac < BOSS.replyAllBelow) pool.push("replyall");
  const h = b.history;
  const banned = h.length >= 2 && h[h.length - 1] === h[h.length - 2] ? h[h.length - 1] : null;
  const options = pool.filter((a) => a !== banned);
  if (groundOf(f) < FLOOR && banned !== "thumb" && rand(f) < 0.6) return "thumb";
  return options[Math.min(options.length - 1, Math.floor(rand(f) * options.length))];
}

// The boss stays where the engine put it; it only turns to face the player.
function face(f: Fight): void {
  f.boss.face = f.player.x < f.boss.x ? -1 : 1;
}

const opened = new WeakSet<Boss>(); // bosses that have had their opening gap

function tickBoss(f: Fight, dt: number): void {
  const b = f.boss;
  b.t -= dt;
  if (b.t > 0) return;
  switch (b.phase) {
    case "warn":
      b.phase = "act";
      b.t += b.attack ? ACT[b.attack] : 0.5;
      return;
    case "act":
      b.phase = "recover";
      b.t += b.attack === "replyall" ? BOSS.punishWindow : (FLAGS.PARRY_ON ? tierParams(f).recover : RECOVER);
      return;
    case "recover":
      b.phase = "idle";
      b.attack = null;
      b.t += FLAGS.PARRY_ON ? tierParams(f).gap : IDLE_GAP;
      return;
    case "idle":
      // the first attack of a fight waits one full gap, whatever the engine set the timer to
      if (!opened.has(b)) {
        opened.add(b);
        b.t = FLAGS.PARRY_ON ? tierParams(f).gap : IDLE_GAP;
        return;
      }
      if (f.coach?.hold) {
        b.t = 0;
        return;
      }
      if (f.coach?.next) {
        startLesson(f, f.coach.next);
        return;
      }
      if (FLAGS.PARRY_ON && f.setup.firstFight && !f.firstExcuseDone) {
        f.firstExcuseDone = true;
        startAttack(f, "excuses", "firstSlow", 1);
        return;
      }
      startAttack(f, pickAttack(f));
      return;
    default:
      // staggered, kneel, or anything the engine set: wait a moment, then go back to idle
      b.phase = "idle";
      b.attack = null;
      b.t += IDLE_GAP;
  }
}

function truthDue(f: Fight): boolean {
  const b = f.boss;
  if (twoBars(f)) return b.bar === 2 && b.truthDone < 2 && b.hp > 0 && b.hp <= b.maxHp * TWO.break2At;
  return b.hp > 0 && b.truthDone < BOSS.truthAt.length && b.hp <= b.maxHp * BOSS.truthAt[b.truthDone];
}

// Truth break at 60% and 25%. The case is the next lie; once the lies run out it is the favour (-1).
function breakTruth(f: Fight): void {
  const b = f.boss;
  const idx = b.truthDone;
  b.truthDone++;
  f.truthIndex = idx < f.setup.lies.length ? idx : -1;
  f.mode = "truth";
  f.hazards.length = 0;
  b.attack = null;
  b.phase = "idle";
  b.t = IDLE_GAP;
  b.pending = [];
  b.chain = false;
  f.waves.length = 0;
  f.clone = undefined;
  f.events.push({ type: "truth", caseIndex: f.truthIndex });
}

const BEATS = Object.keys(TWO.beats) as BreakBeat[];

// Bar 1 is gone: slow motion, truth break 1, then the beats. Runs on fixed steps, so a pause holds it.
function tickDown(f: Fight, dt: number): void {
  const b = f.boss;
  const d = f.down!;
  d.t += dt;
  if (d.stage === "slow") {
    if (d.t + 1e-9 < TWO.slowS) return;
    d.stage = "truth";
    b.truthDone = 1;
    f.truthIndex = f.setup.lies.length > 0 ? 0 : -1;
    f.mode = "truth";
    f.events.push({ type: "truth", caseIndex: f.truthIndex });
    return;
  }
  const scale = d.len / TWO.beats.resume;
  while (d.beat < BEATS.length && d.t + 1e-9 >= TWO.beats[BEATS[d.beat]] * scale) {
    const beat = BEATS[d.beat++];
    f.events.push({ type: "beat", beat });
    if (beat === "refill") {
      const total = b.total!;
      b.bar = 2;
      b.maxHp = total - Math.round(total * TWO.bar1);
      b.hp = Math.ceil(b.maxHp * (b.refill ?? 1));
      f.player.hearts = Math.min(f.player.maxHearts, Math.max(f.player.hearts, TWO.hearts));
    } else if (beat === "resume") {
      f.down = undefined;
      b.phase = "idle";
      b.attack = null;
      opened.add(b);
      b.t = tierParams(f).gap; // then the normal warning
      return;
    }
  }
}

function moveHazards(f: Fight, dt: number): void {
  for (let i = f.hazards.length - 1; i >= 0; i--) {
    const h = f.hazards[i];
    if (h.warn > 0) {
      if (h.lock !== undefined && h.warn > h.lock) {
        const dx = f.player.x - (h.rect.x + h.rect.w / 2);
        h.rect.x += clamp(dx, -RESCHEDULE.speed * dt, RESCHEDULE.speed * dt);
      }
      h.warn = Math.max(0, h.warn - dt);
      if (h.warn > 0) continue;
    }
    h.rect.x += h.vx * dt;
    h.rect.y += h.vy * dt;
    const turn = h.turn;
    if (turn && !h.reflected && (h.vx < 0 ? h.rect.x <= turn.at : h.rect.x >= turn.at)) {
      h.rect.x = turn.at;
      h.vx = turn.vx;
      h.warn = turn.warn;
      h.turn = undefined;
    }
    if (h.kind === "column" && h.rect.y >= COLUMN_REST_Y) {
      h.rect.y = COLUMN_REST_Y;
      h.vy = 0;
    }
    h.life -= dt;
    const offstage = h.rect.x + h.rect.w < -120 || h.rect.x > W + 120;
    if (h.life <= 0 || offstage) f.hazards.splice(i, 1);
  }
}

export function bossStep(f: Fight, dt: number): void {
  if (f.mode !== "fight") return;
  const b = f.boss;
  if (b.phase === "down") {
    face(f);
    tickDown(f, dt);
    return;
  }
  if (b.phase === "ult") return;
  if (truthDue(f)) {
    breakTruth(f);
    return;
  }
  face(f);
  if (f.clone) f.clone.t += dt;
  if (varied(f)) {
    // hazards move first, so a new one keeps its whole warning; a beaten boss has nothing left to throw
    if (b.hp <= 0) f.hazards.length = 0;
    moveHazards(f, dt);
    if (b.hp > 0) tickVaried(f, dt);
    return;
  }
  if (b.hp > 0) tickBoss(f, dt);
  moveHazards(f, dt);
}

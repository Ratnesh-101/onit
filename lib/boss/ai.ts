// THE YES-MAN: the boss's attack brain. bossStep(f, dt) runs once per fixed step while mode is "fight".
// Pure logic: no I/O, no clock. Randomness comes from f.rng (advanced here), so one seed is one fight.
// Geometry: the floor is ARENA.floorY and a player's feet sit on it; the body is P.w x P.h.
// boss.x is the boss centre, boss.y is its feet (floorY). A hazard with warn > 0 is a telegraph: it holds
// still and does not hurt. The engine owns collisions, slashes, reflection and hit-stop, and does not call
// bossStep during hit-stop.
import { ARENA, BOSS, WARN_BY_FOCUS } from "./contract.ts";
import type { Attack, Boss, Fight, Hazard, LessonAttack } from "./contract.ts";

const FLOOR = ARENA.floorY;
const W = ARENA.w;

export const IDLE_GAP = 1.2; // open window between attacks, seconds
export const RECOVER = 0.8; // boss recovers after an ordinary attack
export const ACT: Record<Attack, number> = { thumb: 0.5, excuses: 2.0, deadline: 1.2, notify: 1.6, replyall: 3.0 };

// Every hazard has a clear answer. A standing body spans FLOOR-64..FLOOR (366..430). A full jump lifts the
// feet about 128 px (jumpV^2 / 2g). A dash is invincible for dashTime. Sizes are checked in test/boss-ai.test.ts.
export const SHOCK = { w: 36, h: 56, speed: 240, life: 4 };
export const SLAM = { w: 80, h: 60, life: 0.12 };
export const EXCUSE = {
  w: 88, speed: 300, life: 4,
  high: { y: FLOOR - 150, h: 32 }, // bottom at FLOOR-118: visibly over the drawn head; a jump still runs into it
  low: { y: FLOOR - 30, h: 30 }, // at the feet: jump, dash or slash
};
export const HAND = { w: 24, h: 60, gap: 66, speed: 300, life: 6 };
export const COLUMN = { w: 64, h: 200, gap: 120, fall: 520, life: 3 };
export const COLUMN_REST_Y = FLOOR - COLUMN.h;

const REPLY_EXCUSE_DELAY = 1.0; // Reply All: the excuses follow the slam by this much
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
function spawnThumb(f: Fight, warn: number): void {
  const x = clamp(f.player.x, 40, W - 40);
  const ground = groundOf(f);
  spawn(f, {
    kind: "slam", rect: { x: x - SLAM.w / 2, y: ground - SLAM.h, w: SLAM.w, h: SLAM.h },
    vx: 0, vy: 0, warn, life: SLAM.life,
  });
  for (const vx of [-SHOCK.speed, SHOCK.speed]) {
    spawn(f, {
      kind: "shockwave", rect: { x: x - SHOCK.w / 2, y: ground - SHOCK.h, w: SHOCK.w, h: SHOCK.h },
      vx, vy: 0, warn, life: SHOCK.life,
    });
  }
}

// Attack 2: the player's own quotes fly across, one high and one low, 0.5 s apart.
function spawnExcuses(f: Fight, warn: number): void {
  const b = f.boss;
  const dir: 1 | -1 = f.player.x >= b.x ? 1 : -1;
  const quotes = quotesOf(f);
  const lift = FLOOR - groundOf(f);
  const lanes: ("high" | "low")[] = rand(f) < 0.5 ? ["high", "low"] : ["low", "high"];
  lanes.forEach((lane, i) => {
    const cfg = lane === "high" ? EXCUSE.high : EXCUSE.low;
    const text = clip(quotes[Math.floor(rand(f) * quotes.length)]);
    spawn(f, {
      kind: "excuse", rect: { x: b.x - EXCUSE.w / 2, y: cfg.y - lift, w: EXCUSE.w, h: cfg.h },
      vx: dir * EXCUSE.speed, vy: 0, warn: warn + i * LANE_LAG, life: EXCUSE.life,
      text, slashable: true, reflected: false,
    });
  });
}

// Attack 3: a clock hand sweeps the arena from the far edge, with its tip 66px above the floor.
function spawnHand(f: Fight, warn: number): void {
  const dir = f.player.x < W / 2 ? -1 : 1;
  const h = groundOf(f) - HAND.gap;
  spawn(f, {
    kind: "hand", rect: { x: dir < 0 ? W : -HAND.w, y: 0, w: HAND.w, h },
    vx: dir * HAND.speed, vy: 0, warn, life: HAND.life,
  });
}

// Attack 4: falling columns. One gap, centred near the player, so one walk gets them into it.
function spawnColumns(f: Fight, warn: number): void {
  const g0 = clamp(f.player.x - COLUMN.gap / 2, 0, W - COLUMN.gap);
  const gapEnd = g0 + COLUMN.gap;
  const pieces: [number, number][] = [];
  for (let r = g0; r > 0; r -= COLUMN.w) {
    const x = Math.max(0, r - COLUMN.w);
    pieces.push([x, r - x]);
  }
  for (let l = gapEnd; l < W; l += COLUMN.w) pieces.push([l, Math.min(COLUMN.w, W - l)]);
  for (const [x, w] of pieces) {
    spawn(f, {
      kind: "column", rect: { x, y: -COLUMN.h, w, h: COLUMN.h },
      vx: 0, vy: COLUMN.fall, warn, life: COLUMN.life,
    });
  }
}

export function startAttack(f: Fight, attack: Attack): void {
  const b = f.boss;
  const warn = WARN_BY_FOCUS[f.setup.stats.focus];
  b.attack = attack;
  b.phase = "warn";
  b.t = warn;
  b.history.push(attack);
  if (b.history.length > 12) b.history.splice(0, b.history.length - 12);
  f.events.push({ type: "warn", attack });
  switch (attack) {
    case "thumb": spawnThumb(f, warn); break;
    case "excuses": spawnExcuses(f, warn); break;
    case "deadline": spawnHand(f, warn); break;
    case "notify": spawnColumns(f, warn); break;
    case "replyall":
      spawnThumb(f, warn);
      spawnExcuses(f, warn + REPLY_EXCUSE_DELAY);
      break;
  }
}

const LESSON_ATTACK: Record<LessonAttack, Attack> = { text: "excuses", duck: "deadline", away: "thumb", jump: "thumb" };

// A tutorial attack asks for one key only: the low text, the hand, the slam alone, or one wave.
export function startLesson(f: Fight, lesson: LessonAttack): void {
  const first = f.nextId; // only what this attack spawns is touched; older hazards are still in flight
  startAttack(f, LESSON_ATTACK[lesson]);
  const low = ARENA.floorY - 60;
  const dir = f.player.x < f.boss.x ? -1 : 1;
  f.hazards = f.hazards.filter((h) => {
    if (h.id < first) return true;
    if (lesson === "text") return h.rect.y > low;
    if (lesson === "away") return h.kind !== "shockwave";
    return lesson !== "jump" || (h.kind === "shockwave" && Math.sign(h.vx) === dir); // one wave, toward the player
  });
  for (const h of f.hazards) {
    if (h.id < first) continue;
    if (lesson === "text") h.warn = Math.min(h.warn, f.boss.t); // no lane lag when there is one text
    if (lesson === "jump") h.rect.x = f.boss.x - SHOCK.w / 2; // from the boss
  }
}

// Never the same attack three times running. Notify needs under 60% HP, Reply All under 25%.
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
      b.t += b.attack === "replyall" ? BOSS.punishWindow : RECOVER;
      return;
    case "recover":
      b.phase = "idle";
      b.attack = null;
      b.t += IDLE_GAP;
      return;
    case "idle":
      // the first attack of a fight waits one full gap, whatever the engine set the timer to
      if (!opened.has(b)) {
        opened.add(b);
        b.t = IDLE_GAP;
        return;
      }
      if (f.coach?.hold) {
        b.t = 0;
        return;
      }
      if (f.coach?.next) startLesson(f, f.coach.next);
      else startAttack(f, pickAttack(f));
      return;
    default:
      // staggered, kneel, or anything the engine set: wait a moment, then go back to idle
      b.phase = "idle";
      b.attack = null;
      b.t += IDLE_GAP;
  }
}

function truthDue(b: Boss): boolean {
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
  f.events.push({ type: "truth", caseIndex: f.truthIndex });
}

function moveHazards(f: Fight, dt: number): void {
  for (let i = f.hazards.length - 1; i >= 0; i--) {
    const h = f.hazards[i];
    if (h.warn > 0) {
      h.warn = Math.max(0, h.warn - dt);
      if (h.warn > 0) continue;
    }
    h.rect.x += h.vx * dt;
    h.rect.y += h.vy * dt;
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
  if (truthDue(b)) {
    breakTruth(f);
    return;
  }
  face(f);
  if (b.hp > 0) tickBoss(f, dt);
  moveHazards(f, dt);
}

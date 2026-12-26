// THE YES-MAN: fight engine (physics, combat, truth breaks, win/death). Engine owner.
// All numbers come from contract.ts. Fixed step; step() is a no-op unless mode === "fight".
// Boss position convention: boss.x = centre x, boss.y = feet y (same as the player).

import { BOSS_FLAGS } from "./flags.ts";
import { ARENA, BOSS, CHAI_BY_FOOD, DAMAGE_BY_STRENGTH, HEARTS_BY_FOOD, HZ, P, WEAPONS } from "./contract.ts";
import type { Attack, Boss, Fight, FightSetup, Hazard, Input, Player, Rect } from "./contract.ts";
import { bossStep, startAttack } from "./ai.ts";

const WAVE_SPEED = 520; // px/s
const WAVE_LIFE = 1.5; // s
const WAVE_W = 40;
const WAVE_H = 24;
const DROP_NUDGE = 4; // px pushed through a platform on drop-through
const DROP_SPEED = 60; // px/s downward after drop-through
const REFLECT_MIN_SPEED = 360; // px/s for a reflected excuse
const EPSILON = 1e-6;

export function bossRect(b: Boss): Rect {
  return { x: b.x - BOSS.w / 2, y: b.y - BOSS.h, w: BOSS.w, h: BOSS.h };
}

// The boss body is solid: a player who is not dashing is pushed out to the side they are on, never hurt by it.
// Dash-through stays a dash (invincible); mythical dash cuts still land while the dash overlaps the body.
const BODY_CLEAR = (BOSS.w + P.w) / 2;
export function pushOutOfBoss(x: number, bossX: number): number {
  if (Math.abs(x - bossX) >= BODY_CLEAR) return x;
  return x < bossX ? bossX - BODY_CLEAR : bossX + BODY_CLEAR;
}

function playerHeight(p: Player): number {
  return p.duck ? P.duckH : P.h;
}

function playerRect(p: Player): Rect {
  const h = playerHeight(p);
  return { x: p.x - P.w / 2, y: p.y - h, w: P.w, h };
}

function slashRect(p: Player, reach: number): Rect {
  const h = playerHeight(p);
  const x = p.face > 0 ? p.x + 6 : p.x - 6 - reach;
  return { x, y: p.y - h, w: reach, h };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function tick(v: number, dt: number): number {
  return v > dt ? v - dt : 0;
}

// Remove in place so references held elsewhere stay valid.
function sweep<T>(arr: T[], keep: (v: T) => boolean): void {
  let w = 0;
  for (let r = 0; r < arr.length; r++) {
    if (keep(arr[r])) arr[w++] = arr[r];
  }
  arr.length = w;
}

export function finalDamage(setup: FightSetup): number {
  const raw = DAMAGE_BY_STRENGTH[setup.stats.strength] * WEAPONS[setup.weapon].mult;
  return BOSS_FLAGS.fairWeakBuild ? Math.max(P.minHitDamage, raw) : raw;
}

/** Boss HP restored at a checkpoint: 0 -> 100%, 1 -> 60%, 2 -> 25% of maxHp. */
export function checkpointHp(maxHp: number, truthDone: number): number {
  const frac = truthDone <= 0 ? 1 : BOSS.truthAt[Math.min(truthDone, BOSS.truthAt.length) - 1];
  return Math.ceil(maxHp * frac);
}

/** Returns a setup that preserves the highest truth-break checkpoint reached. */
export function withCheckpoint(setup: FightSetup, prev: Boss): FightSetup {
  if (!BOSS_FLAGS.checkpoints) return setup;
  return { ...setup, restartTruthDone: Math.max(setup.restartTruthDone ?? 0, prev.truthDone) };
}

function duelRand(f: Fight): number {
  f.rng = (f.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(f.rng ^ (f.rng >>> 15), 1 | f.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function pickDuelAttack(f: Fight, attacks: Attack[]): Attack {
  const h = f.boss.history;
  const banned = h.length >= 2 && h[h.length - 1] === h[h.length - 2] ? h[h.length - 1] : null;
  const filtered = attacks.length > 1 && banned ? attacks.filter((a) => a !== banned) : attacks;
  const pool = filtered.length > 0 ? filtered : attacks;
  return pool[Math.min(pool.length - 1, Math.floor(duelRand(f) * pool.length))];
}

export function createFight(setup: FightSetup): Fight {
  const food = setup.stats.food;
  const maxHearts = HEARTS_BY_FOOD[food] + Math.min(2, Math.max(0, setup.chaiBonus));
  const lieCount = Math.min(setup.lies.length, BOSS.maxLies);
  const maxHp = setup.bossHp ?? BOSS.baseHp + BOSS.hpPerLie * lieCount;
  const truthDone = setup.duel ? BOSS.truthAt.length : (BOSS_FLAGS.checkpoints ? Math.max(0, Math.min(BOSS.truthAt.length, setup.restartTruthDone ?? 0)) : 0);
  const hp = setup.duel ? maxHp : checkpointHp(maxHp, truthDone);
  const player: Player = {
    x: 200, y: ARENA.floorY, vx: 0, vy: 0, face: 1, grounded: true, duck: false, coyote: 0, buffer: 0,
    dash: 0, dashCd: 0, slash: 0, slashCd: 0, slashId: 0, iframes: 0, chaiT: 0,
    hearts: maxHearts, maxHearts, chai: CHAI_BY_FOOD[food], hits: 0,
  };
  const boss: Boss = {
    x: 760, y: ARENA.floorY, face: -1, hp, maxHp, attack: null, phase: "idle",
    t: 0, history: [], truthDone, hitBy: -1,
  };
  return {
    setup, mode: "fight", time: 0, freeze: 0, rng: (setup.seed >>> 0) || 1, nextId: 1,
    player, boss, hazards: [], waves: [], events: [], truthIndex: -1,
  };
}

function onSupport(p: Player): boolean {
  if (Math.abs(p.y - ARENA.floorY) < EPSILON) return true;
  for (const pl of ARENA.platforms) {
    if (Math.abs(p.y - pl.y) < EPSILON && p.x + P.w / 2 > pl.x && p.x - P.w / 2 < pl.x + pl.w) return true;
  }
  return false;
}

// Returns true when the hit landed. One call = at most one heart; iframes block the rest.
function hurtPlayer(f: Fight): boolean {
  const p = f.player;
  if (p.iframes > 0 || p.dash > 0 || f.mode !== "fight") return false;
  p.hearts -= 1;
  p.iframes = P.iframes;
  p.chaiT = 0; // a hit spills the chai
  f.events.push({ type: "hurt" });
  if (p.hearts <= 0) {
    p.hearts = 0;
    f.mode = "dead";
    f.events.push({ type: "death" });
  }
  return true;
}

// Boss takes damage once per id (slashId). id null = no per-slash guard (waves, reflected excuses).
function applyBossDamage(f: Fight, dmg: number, id: number | null): boolean {
  const b = f.boss;
  if (b.phase === "kneel" || b.hp <= 0) return false;
  if (id !== null) {
    if (b.hitBy === id) return false;
    b.hitBy = id;
  }
  b.hp = Math.max(0, b.hp - dmg);
  f.events.push({ type: "hit" });
  if (b.hp <= 0) {
    b.hp = 0;
    b.phase = "kneel";
    b.attack = null;
    b.t = 0;
  }
  return true;
}

function waveEvery(weapon: FightSetup["weapon"]): number {
  if (weapon === "mythical") return 3;
  if (weapon === "legendary") return 4;
  return 0;
}

function maybeFireWave(f: Fight): void {
  const every = waveEvery(f.setup.weapon);
  const p = f.player;
  if (every === 0 || p.hits % every !== 0) return;
  const cy = p.y - P.h * 0.6 - WAVE_H / 2;
  f.waves.push({
    rect: { x: p.x + p.face * 18 - WAVE_W / 2, y: cy, w: WAVE_W, h: WAVE_H },
    vx: p.face * WAVE_SPEED,
    life: WAVE_LIFE,
    hit: false,
  });
  f.events.push({ type: "wave" });
}

export function step(f: Fight, input: Input, dt: number = 1 / HZ): void {
  if (f.mode !== "fight") return;
  const p = f.player;
  const b = f.boss;

  f.events.length = 0; // events hold what happened during this step
  if (input.jump) p.buffer = P.buffer;
  if (f.freeze > 0) {
    f.freeze = tick(f.freeze, dt);
    return;
  }
  f.time += dt;

  // timers
  p.buffer = tick(p.buffer, dt);
  const dashingAtStart = p.dash > 0; // the frame a dash ends on is still safe
  p.dash = tick(p.dash, dt);
  p.dashCd = tick(p.dashCd, dt);
  p.slash = tick(p.slash, dt);
  p.slashCd = tick(p.slashCd, dt);
  p.iframes = tick(p.iframes, dt);

  const ducking = input.down && p.grounded && p.dash <= 0 && p.chaiT <= 0;

  // chai channel: 0.8 s, locks movement, completes into +1 heart and uses one chai
  let channeling = false;
  if (p.chaiT > 0) {
    channeling = true;
    p.chaiT -= dt;
    if (p.chaiT <= 0) {
      p.chaiT = 0;
      channeling = false;
      p.chai -= 1;
      p.hearts = Math.min(p.maxHearts, p.hearts + 1);
      f.events.push({ type: "chai" });
    }
  } else if (input.chai && p.grounded && !ducking && p.chai > 0 && p.hearts < p.maxHearts && p.dash <= 0) {
    p.chaiT = P.chaiTime;
    channeling = true;
  }

  // facing and horizontal speed
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (dir !== 0 && p.dash <= 0 && !channeling) p.face = dir > 0 ? 1 : -1;

  // dash: starts a new hit id so a dash cut can hit once per dash
  if (input.dash && p.dashCd <= 0 && p.dash <= 0 && !channeling) {
    p.dash = P.dashTime;
    p.dashCd = P.dashCooldown;
    p.slashId += 1;
    f.events.push({ type: "dash" });
  }

  if (p.dash > 0) p.vx = (p.face * P.dashDist) / P.dashTime;
  else if (channeling || ducking) p.vx = 0;
  else p.vx = dir * P.run;
  p.x = clamp(p.x + p.vx * dt, 40, 920);
  if (p.dash <= 0) p.x = clamp(pushOutOfBoss(p.x, b.x), 40, 920);

  // ground: keep standing only while still supported (walking off an edge drops you)
  p.grounded = p.grounded && onSupport(p);
  p.coyote = p.grounded ? P.coyote : tick(p.coyote, dt);

  // jump (buffered, coyote-backed)
  if (p.buffer > 0 && !channeling && p.dash <= 0 && (p.grounded || p.coyote > 0)) {
    p.vy = P.jumpV;
    p.grounded = false;
    p.coyote = 0;
    p.buffer = 0;
    f.events.push({ type: "jump" });
  }
  // variable jump: releasing early caps the upward speed
  if (!input.jumpHeld && p.vy < 0) p.vy = Math.max(p.vy, P.jumpV * P.jumpCut);

  // drop through a platform when standing on one and holding down
  if (input.down && p.grounded && !channeling && Math.abs(p.y - ARENA.floorY) > EPSILON) {
    p.y += DROP_NUDGE;
    p.grounded = false;
    p.vy = DROP_SPEED;
  }

  // vertical
  if (p.dash > 0) p.vy = 0;
  else if (p.grounded) p.vy = 0;
  else p.vy += P.gravity * dt;
  const fromY = p.y;
  p.y += p.vy * dt;
  if (p.vy >= 0) {
    if (p.y >= ARENA.floorY) {
      p.y = ARENA.floorY;
      p.vy = 0;
      p.grounded = true;
    } else {
      // one-way platforms: land only when coming from above
      for (const pl of ARENA.platforms) {
        if (fromY <= pl.y && p.y >= pl.y && p.x + P.w / 2 > pl.x && p.x - P.w / 2 < pl.x + pl.w) {
          p.y = pl.y;
          p.vy = 0;
          p.grounded = true;
          break;
        }
      }
    }
  }

  p.duck = input.down && p.grounded && p.dash <= 0 && p.chaiT <= 0;

  // player attacks
  if (b.phase === "kneel" && input.slash && !channeling) {
    // the one white slash after "honestly, I can't"
    f.mode = "won";
    f.events.push({ type: "win" });
    return;
  }
  if (input.slash && p.slashCd <= 0 && p.dash <= 0 && !channeling) {
    p.slash = P.slashActive;
    p.slashCd = P.slashEvery;
    p.slashId += 1;
    f.events.push({ type: "slash" });
  }

  const weapon = f.setup.weapon;
  const dmg = finalDamage(f.setup);

  if (p.slash > 0) {
    const sr = slashRect(p, P.slashReach * WEAPONS[weapon].reach);
    for (const h of f.hazards) {
      if (!h.slashable || h.reflected || h.warn > 0 || h.hitBy === p.slashId) continue;
      if (!overlaps(sr, h.rect)) continue;
      h.hitBy = p.slashId;
      if (weapon === "epic") {
        // reflected excuse flies back at the boss
        const toBoss = b.x >= p.x ? 1 : -1;
        h.reflected = true;
        h.vx = toBoss * Math.max(Math.abs(h.vx), REFLECT_MIN_SPEED);
        f.events.push({ type: "reflect" });
      } else {
        h.life = 0; // cut
      }
    }
    if (b.hitBy !== p.slashId && overlaps(sr, bossRect(b)) && applyBossDamage(f, dmg, p.slashId)) {
      p.hits += 1;
      f.freeze = P.hitStop;
      maybeFireWave(f);
      sweep(f.hazards, (h) => h.life > 0);
      return; // hit-stop: the world waits one frame-set
    }
  }

  // mythical dash cut: dashing through the boss deals a small hit, once per dash
  if (p.dash > 0 && weapon === "mythical" && overlaps(playerRect(p), bossRect(b))) {
    applyBossDamage(f, P.dashCutDamage, p.slashId);
  }

  // boss brain: attacks, warnings, truth breaks
  if (f.setup.duel && b.phase === "idle" && b.t > 0 && b.t <= dt && !f.coach?.hold && !f.coach?.next && f.setup.duel.attacks.length > 0) {
    startAttack(f, pickDuelAttack(f, f.setup.duel.attacks));
  }
  bossStep(f, dt);
  if (f.mode !== "fight") return;

  // motion: hazards are moved and aged by bossStep; only the blade's waves move here
  for (const w of f.waves) {
    w.rect.x += w.vx * dt;
    w.life -= dt;
  }

  // waves hit the boss once each
  for (const w of f.waves) {
    if (w.hit || w.life <= 0) continue;
    if (overlaps(w.rect, bossRect(b))) {
      w.hit = true;
      applyBossDamage(f, P.waveDamage, null);
    }
  }

  // reflected excuses hit the boss once, then are spent
  for (const h of f.hazards) {
    if (h.reflected && h.life > 0 && overlaps(h.rect, bossRect(b))) {
      applyBossDamage(f, P.reflectDamage, null);
      h.life = 0;
    }
  }

  // hazard contact (harmless while warning; reflected ones are harmless to the player)
  const pr = playerRect(p);
  for (const h of f.hazards) {
    if (h.warn > 0 || h.reflected || h.life <= 0 || h.soft) continue;
    if (!dashingAtStart && p.dash <= 0 && overlaps(pr, h.rect) && hurtPlayer(f)) break;
  }

  // boss body: solid, never hurts (see pushOutOfBoss). Every hurt comes from a hazard that can be seen coming.

  sweep(f.hazards, (h) => h.life > 0);
  sweep(f.waves, (w) => w.life > 0);
}

// Called by ai.ts at truth thresholds (mode "truth") once the person has typed an answer.
// ok: boss takes 8 and the quote shatters. Not ok: boss heals 4.
// If the boss is at 0 HP after this, the fight ends with "won" (contract).
export function resolveTruth(f: Fight, ok: boolean): void {
  if (f.mode !== "truth") return;
  const b = f.boss;
  const lie = f.truthIndex >= 0 ? f.setup.lies[f.truthIndex] : undefined;
  if (ok) {
    b.hp = Math.max(0, b.hp - BOSS.truthDamage);
    f.events.push({ type: "shatter", quote: lie ? lie.quote : "" });
  } else {
    b.hp = Math.min(b.maxHp, b.hp + BOSS.excuseHeal);
  }
  f.truthIndex = -1;
  b.attack = null;
  b.t = 0;
  if (b.hp <= 0) {
    b.hp = 0;
    b.phase = "kneel";
    f.mode = "won";
    f.events.push({ type: "win" });
  } else {
    b.phase = "recover";
    f.mode = "fight";
  }
}

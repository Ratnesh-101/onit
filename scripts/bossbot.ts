// Scripted player for THE YES-MAN fight. Drives createFight / step / resolveTruth through the contract only.
// Each frame it simulates every move (run left/right/stay, jump now or after a delay, dash) 1.5 s ahead against
// the hazards and takes the one with the least predicted contact. It walks to a standoff distance from the boss
// and holds there; it slashes only when the next frame is safe.
// Offline: no network. Perfect reaction time, so it is an upper bound on player skill.
// Run directly for a balance table: node scripts/bossbot.ts
import { bossRect, createFight, step, resolveTruth, finalDamage, pushOutOfBoss, withCheckpoint } from "../lib/boss/engine.ts";
import { ARENA, BOSS, HZ, P, ULT } from "../lib/boss/contract.ts";
import type { Fight, FightSetup, Input, LieCase, Rarity, Rect, Stats } from "../lib/boss/contract.ts";

export const DT = 1 / HZ;
const LOOK = 90; // frames of lookahead (1.5 s): a jump is about 0.75 s of air, two lanes are 0.5 s apart
const MARGIN = 4; // px of forgiveness on contact
const STANDOFF = 100; // px from boss centre: the solid body stops the player at 72 px, the slash reaches in from here
export const TYPING_S = 8; // assumed human typing time per truth break; the bot answers instantly
const MAX_DEATHS = 10;
const MAX_FRAMES = 600 * HZ;

export type Snap = {
  mode: Fight["mode"]; hearts: number; iframes: number; dash: number; bossHp: number;
  player: Rect; hazards: { rect: Rect; warn: number; life: number; vx: number; vy: number; reflected: boolean }[];
};

export function playerRect(f: Fight): Rect {
  const h = f.player.duck ? P.duckH : P.h;
  return { x: f.player.x - P.w / 2, y: f.player.y - h, w: P.w, h };
}
export function overlaps(a: Rect, b: Rect, m = 0): boolean {
  return a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
}
function snapshot(f: Fight): Snap {
  return {
    mode: f.mode, hearts: f.player.hearts, iframes: f.player.iframes, dash: f.player.dash, bossHp: f.boss.hp,
    player: playerRect(f),
    hazards: f.hazards.map((h) => ({ rect: { ...h.rect }, warn: h.warn, life: h.life, vx: h.vx, vy: h.vy, reflected: !!h.reflected })),
  };
}

// A move holds its direction for the whole look-ahead. delay > 0 starts a jump that many frames later, so the
// bot can stand through a high lane and jump the low lane that follows it.
type Move = { dir: -1 | 0 | 1; jump: boolean; dash: boolean; duck: boolean; delay: number };
const JUMP_DELAYS = [8, 16, 24, 32, 40, 48];
const MOVES: Move[] = [];
for (const dir of [-1, 0, 1] as const) for (const jump of [false, true]) for (const dash of [false, true]) MOVES.push({ dir, jump, dash, duck: false, delay: 0 });
for (const dir of [-1, 0, 1] as const) for (const delay of JUMP_DELAYS) MOVES.push({ dir, jump: true, dash: false, duck: false, delay });
MOVES.push({ dir: 0, jump: false, dash: false, duck: true, delay: 0 });

type Sim = { move: Move; hits: number; endX: number; face: 1 | -1; dashed: boolean; jumped: boolean };

// Where every live hazard is on each look-ahead frame: the same for all moves, so it is worked out once per decision.
// Per frame: the edges a player rect is compared with (margin included), 4 numbers per hazard.
type Forecast = { edges: Float64Array; count: Int32Array; n: number };
let pool = new Float64Array(0);
const counts = new Int32Array(LOOK);
export function forecast(f: Fight): Forecast {
  const hs = f.hazards.filter((h) => !h.reflected);
  const n = hs.length;
  if (pool.length < n * 4 * LOOK) pool = new Float64Array(n * 4 * LOOK);
  for (let i = 0; i < LOOK; i++) {
    const t = (i + 1) * DT;
    let k = i * n * 4;
    let c = 0;
    for (const h of hs) {
      if (t >= h.life || t < h.warn) continue; // harmless while warning
      const since = Math.max(0, t - h.warn);
      const x = h.rect.x + h.vx * since, y = h.rect.y + h.vy * since;
      pool[k] = x + h.rect.w + MARGIN; pool[k + 1] = x; pool[k + 2] = y + h.rect.h + MARGIN; pool[k + 3] = y;
      k += 4;
      c++;
    }
    counts[i] = c;
  }
  return { edges: pool, count: counts, n };
}

// Predicts one move for LOOK frames. Counts frames in contact with a live hazard (dash frames are invincible).
// Stops early once the hits reach `limit`: that move cannot be the best one any more.
export function simulate(f: Fight, m: Move, fc: Forecast = forecast(f), limit = Infinity): Sim {
  const grounded = f.player.grounded || f.player.coyote > 0;
  const dashed = m.dash && f.player.dashCd <= 0 && f.player.dash <= 0;
  const face: 1 | -1 = m.dir !== 0 ? m.dir : f.player.face;
  const dashFrames = Math.round(P.dashTime * HZ);
  let x = f.player.x, y = f.player.y, vy = f.player.vy;
  let onGround = grounded && vy >= 0;
  let jumpPending = m.jump;
  let jumped = false;
  let hits = 0;
  for (let i = 0; i < LOOK; i++) {
    if (jumpPending && i === m.delay && onGround) {
      vy = P.jumpV;
      jumpPending = false;
      jumped = true;
      onGround = false;
    }
    const dashing = dashed && i < dashFrames;
    const ducking = m.duck && onGround && !dashing;
    const vx = dashing ? face * (P.dashDist / P.dashTime) : ducking ? 0 : m.dir * P.run;
    const prevY = y;
    x = Math.min(ARENA.w - P.w / 2, Math.max(P.w / 2, x + vx * DT));
    if (!dashing) x = pushOutOfBoss(x, f.boss.x); // the boss body is solid: walking in stops at its side
    vy += P.gravity * DT;
    y += vy * DT;
    if (y >= ARENA.floorY) { y = ARENA.floorY; vy = 0; }
    onGround = y >= ARENA.floorY;
    for (const p of ARENA.platforms) {
      if (vy >= 0 && prevY <= p.y && y >= p.y && x >= p.x - P.w / 2 && x <= p.x + p.w + P.w / 2) { y = p.y; vy = 0; }
    }
    if (dashing) continue;
    const ph = ducking ? P.duckH : P.h;
    const px = x - P.w / 2, py = y - ph;
    for (let k = i * fc.n * 4, end = k + fc.count[i] * 4; k < end; k += 4) {
      if (px < fc.edges[k] && fc.edges[k + 1] < px + P.w + MARGIN && py < fc.edges[k + 2] && fc.edges[k + 3] < py + ph + MARGIN) {
        hits += i < 18 ? 1000 : 30;
        break;
      }
    }
    if (hits >= limit) break;
  }
  return { move: m, hits, endX: x, face, dashed, jumped };
}

export class BossBot {
  private jumpHold = 0;
  private useChai: boolean;
  constructor(opts: { useChai?: boolean } = {}) { this.useChai = opts.useChai ?? false; }
  reset(): void { this.jumpHold = 0; }

  decide(f: Fight): Input {
    const inp: Input = { left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false };
    if (f.mode !== "fight" || f.boss.phase === "down") return inp;
    if (f.ult) { // final attack: press in the middle of the perfect window
      inp.slash = f.ult.stage === "throw" && !f.ult.pressed && ULT.throwS - f.ult.t <= 0.06;
      return inp;
    }
    const bossX = f.boss.x;
    if (f.hazards.length === 0) {
      const toBoss = bossX >= f.player.x ? 1 : -1;
      const goal = bossX - toBoss * STANDOFF;
      const dx = goal - f.player.x;
      if (Math.abs(dx) > 4) { inp.left = dx < 0; inp.right = dx > 0; }
      const inReach = Math.abs(bossX - f.player.x) <= P.slashReach + BOSS.w / 2 + P.w / 2 - 8;
      const facing = Math.sign(bossX - f.player.x) === f.player.face;
      if (f.player.slashCd <= 0 && inReach && facing) inp.slash = true;
      if (inReach && !facing && Math.abs(dx) <= 4) { inp.left = bossX < f.player.x; inp.right = bossX > f.player.x; }
      if (this.useChai && f.player.hearts <= 1 && f.player.chai > 0 && f.player.chaiT <= 0) inp.chai = true;
      return inp;
    }
    let best: { sim: Sim; score: number } | null = null;
    const fc = forecast(f);
    for (const m of MOVES) {
      const sim = simulate(f, m, fc, best?.score);
      const gap = Math.abs(sim.endX - bossX);
      const standoff = Math.abs(gap - STANDOFF) * 0.1;
      const score = sim.hits + standoff + (m.jump ? 3 : 0) + (m.dash ? 25 : 0) + (m.delay > 0 ? 1 : 0);
      if (!best || score < best.score) best = { sim, score };
    }
    const b = best!;
    const m = b.sim.move;
    inp.left = m.dir < 0 || (m.dash && m.dir === 0 && f.player.face < 0);
    inp.right = m.dir > 0 || (m.dash && m.dir === 0 && f.player.face > 0);
    inp.down = m.duck;
    inp.dash = b.sim.dashed;
    // A delayed jump is not pressed now: the bot re-plans next frame and presses it when the plan reaches delay 0.
    if (b.sim.jumped && m.delay === 0) { inp.jump = true; this.jumpHold = Math.round(0.4 * HZ); } // through the apex
    if (this.jumpHold > 0) inp.jumpHeld = true; // held from the press frame, so the jump is not cut
    if (this.jumpHold > 0) this.jumpHold--;
    // Slash only when the chosen move is clean and the boss is in reach and in front after the move.
    const inReach = Math.abs(bossX - f.player.x) <= P.slashReach + BOSS.w / 2 + P.w / 2 - 8;
    const facing = Math.sign(bossX - f.player.x) === f.player.face;
    if (b.sim.hits === 0 && f.player.slashCd <= 0 && inReach && facing) inp.slash = true;
    // Not facing the boss: one press toward it turns the player; the slash comes next frame.
    if (b.sim.hits === 0 && inReach && !facing && m.dir === 0) {
      inp.left = bossX < b.sim.endX;
      inp.right = bossX > b.sim.endX;
    }
    if (this.useChai && f.player.hearts <= 1 && f.player.chai > 0 && f.player.chaiT <= 0) inp.chai = true;
    return inp;
  }
}

export type RunOpts = {
  truthOk?: boolean; // what the bot types at truth breaks; true = the honest answer
  useChai?: boolean;
  observe?: (before: Snap, after: Fight, inp: Input) => void;
};
export type RunResult = {
  won: boolean; timedOut: boolean; fightSeconds: number; truths: number; totalSeconds: number;
  deaths: number; hitsTaken: number; bossHpStart: number;
};

// Plays one whole finale: death retries (same seed, chai after every 2 deaths, max +2), truth breaks, win.
export function playFight(setup: FightSetup, opts: RunOpts = {}): RunResult {
  const truthOk = opts.truthOk ?? true;
  const bot = new BossBot({ useChai: opts.useChai });
  let cur: FightSetup = setup;
  let f = createFight(cur);
  const bossHpStart = f.boss.hp;
  let frames = 0, truths = 0, deaths = 0, hitsTaken = 0;
  let won = false, timedOut = false;
  while (true) {
    if (frames >= MAX_FRAMES) { timedOut = true; break; }
    if (f.mode === "won") { won = true; break; }
    if (f.mode === "truth") {
      truths++;
      resolveTruth(f, truthOk);
      f.events.length = 0;
      continue;
    }
    if (f.mode === "dead") {
      deaths++;
      if (deaths >= MAX_DEATHS) break;
      cur = withCheckpoint({ ...setup, chaiBonus: Math.min(2, setup.chaiBonus + Math.floor(deaths / 2)) }, f.boss);
      f = createFight(cur);
      bot.reset();
      frames += 2 * HZ; // retry delay
      continue;
    }
    const before = snapshot(f);
    const inp = bot.decide(f);
    step(f, inp, DT);
    frames++;
    if (f.player.hearts < before.hearts) hitsTaken += before.hearts - f.player.hearts;
    opts.observe?.(before, f, inp);
    f.events.length = 0;
  }
  return {
    won, timedOut, fightSeconds: frames / HZ, truths, totalSeconds: frames / HZ + truths * TYPING_S,
    deaths, hitsTaken, bossHpStart,
  };
}

export function makeLies(n: number): LieCase[] {
  const people: LieCase["personId"][] = ["iyer", "kavya", "arjun"];
  return Array.from({ length: n }, (_, i) => ({
    id: `lie-${i}`, personId: people[i % 3], quote: "I'm in class rn",
    question: "You said 'I'm in class rn'. Where were you?", fact: `1:${50 + i} PM: you were at the Cafe`,
  }));
}

export function setupFor(stats: Stats, weapon: Rarity, opts: { lies?: number; cracks?: number; seed?: number; chaiBonus?: number } = {}): FightSetup {
  return { stats, weapon, lies: makeLies(opts.lies ?? 0), cracks: opts.cracks ?? 0, chaiBonus: opts.chaiBonus ?? 0, seed: opts.seed ?? 1 };
}

export { finalDamage };

// Balance table: named setups plus the 27 stat combinations on the rare weapon.
function main(): void {
  const seeds = [1, 2, 3, 4, 5];
  const row = (label: string, s: FightSetup) => {
    const rs = seeds.map((seed) => playFight({ ...s, seed }));
    const tot = rs.map((r) => r.totalSeconds);
    const wins = rs.filter((r) => r.won).length;
    const deaths = rs.reduce((a, r) => a + r.deaths, 0);
    console.log(`${label.padEnd(34)} wins ${wins}/${seeds.length}  total s min ${Math.min(...tot).toFixed(1)} mean ${(tot.reduce((a, b) => a + b, 0) / tot.length).toFixed(1)} max ${Math.max(...tot).toFixed(1)}  deaths ${deaths}  hp ${rs[0].bossHpStart} dmg/hit ${finalDamage(s)}`);
  };
  row("BROKEN, zero stats, 3 lies", setupFor({ food: 0, strength: 0, focus: 0 }, "broken", { lies: 3 }));
  row("BROKEN, zero stats, 0 lies", setupFor({ food: 0, strength: 0, focus: 0 }, "broken", { lies: 0 }));
  row("AVERAGE (1,1,1) rare, 2 lies", setupFor({ food: 1, strength: 1, focus: 1 }, "rare", { lies: 2 }));
  row("MYTHICAL max stats, 0 lies", setupFor({ food: 2, strength: 2, focus: 2 }, "mythical", { lies: 0 }));
  row("MYTHICAL max stats, 3 lies", setupFor({ food: 2, strength: 2, focus: 2 }, "mythical", { lies: 3 }));
  console.log("-- stat grid, rare weapon, 2 lies --");
  for (const food of [0, 1, 2] as const) for (const strength of [0, 1, 2] as const) for (const focus of [0, 1, 2] as const) {
    row(`food ${food} str ${strength} focus ${focus}`, setupFor({ food, strength, focus }, "rare", { lies: 2 }));
  }
}

if (process.argv[1] && /bossbot\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) main();

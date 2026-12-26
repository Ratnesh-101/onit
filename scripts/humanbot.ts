// Human-like player for THE YES-MAN. Offline. Run: node scripts/humanbot.ts
//
// Given:
// - Reaction time per boss attack: normal(0.25 s, 0.08 s). Until it passes, the attack is not seen.
// - Misreads 15% of attacks: a misread attack is never seen (the player carries on, and may be lucky).
// - Does not attack while dodging.
// Other assumptions (fixed before the first run):
// - Reaction is clipped to 0.10..0.50 s.
// - A seen attack is dodged with the look-ahead of scripts/bossbot.ts (no execution error).
// - "Dodging" = standing still would be hit within 1.5 s by a seen hazard, or the player is in the air or dashing.
// - Presses slash 0.00..0.10 s (uniform) after it is off cooldown, when the boss is in reach and in front.
// - Drinks chai when a heart is missing and no seen hazard threatens.
// - Truth breaks: always answers honestly, 8 s of typing each, counted in the seconds.
// - A death costs 2 s; checkpoint and extra heart exactly as in the game.
// - strong = max stats, mythical weapon, 0 lies. average = 1/1/1, rare, 2 lies. weak = zero stats, broken, 3 lies.
// Columns: win % and seconds are for one-life wins (mean); 4th = won within 4 tries.
import { FLAGS } from "../lib/flags.ts";
import { createFight, step, resolveTruth, withCheckpoint } from "../lib/boss/engine.ts";
import { BOSS, HZ, P, ULT } from "../lib/boss/contract.ts";
import type { Fight, FightSetup, Input, Rect } from "../lib/boss/contract.ts";
import { autoInput } from "../lib/boss/auto.ts";
import { PARRY, pickParryTarget } from "../lib/boss/parry.ts";
import { exampleOutcome, tourSetup } from "../lib/tour/tour.ts";
import { BossBot, simulate, setupFor, DT, TYPING_S } from "./bossbot.ts";

const SEEDS = 100;
const TRIES = 3;
const MISREAD = 0.15;
const STAND = { dir: 0, jump: false, dash: false, duck: false, delay: 0 } as const;

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Human {
  private bot = new BossBot();
  private seenAt = new Map<number, number>(); // hazard id -> frame it is noticed
  private frame = 0;
  private slashAt: number | null = null;
  private chaiAt: number | null = null;
  private parryErr = 0;
  private throwNo = 0;
  private ultAt = 0; // seconds before contact this throw is pressed
  private rand: () => number;
  constructor(rand: () => number) { this.rand = rand; }
  newLife(): void { this.bot.reset(); this.seenAt.clear(); this.slashAt = null; this.chaiAt = null; this.parryErr = 0; this.throwNo = 0; }

  decide(f: Fight): Input {
    this.frame++;
    if (f.ult || f.boss.phase === "down") {
      const inp = this.bot.decide(f); // idle during the break
      const u = f.ult;
      if (u && u.stage === "throw") {
        // presses by rhythm: the middle of the window, +/-0.06 s
        if (u.throwNo !== this.throwNo) { this.throwNo = u.throwNo; this.ultAt = 0.05 + (this.rand() * 2 - 1) * 0.06; }
        inp.slash = !u.pressed && ULT.throwS - u.t - 1 / HZ <= this.ultAt;
      } else inp.slash = false;
      return inp;
    }
    const fresh = f.hazards.filter((h) => !this.seenAt.has(h.id));
    if (fresh.length) {
      // hazards that appear together are one attack: one reaction draw (0.20-0.30s), one misread draw (0.5-1.5s re-look), one parry error draw
      const reaction = 0.20 + this.rand() * 0.10;
      const delay = this.rand() < MISREAD ? (0.5 + this.rand() * 1.0) : reaction;
      const at = this.frame + Math.round(delay * HZ);
      for (const h of fresh) this.seenAt.set(h.id, at);
      this.parryErr = (this.rand() * 2 - 1) * 0.06;
    }
    const seen: Fight = { ...f, hazards: f.hazards.filter((h) => this.seenAt.get(h.id)! <= this.frame) };
    const threat = seen.hazards.length > 0 && simulate(seen, STAND).hits > 0;
    const inp = this.bot.decide(seen);
    const dodging = threat || !f.player.grounded || f.player.dash > 0 || inp.jump || inp.dash;
    // press timing: a fresh 0-0.1s delay when a blocked slash becomes possible
    const inReach = Math.abs(f.boss.x - f.player.x) <= P.slashReach + BOSS.w / 2 + P.w / 2 - 8;
    const facing = Math.sign(f.boss.x - f.player.x) === f.player.face;
    inp.slash = false;
    const canSlash = f.player.slashCd <= 0 && !dodging && inReach && facing;
    if (!canSlash) this.slashAt = null;
    else {
      this.slashAt ??= this.frame + Math.floor(this.rand() * 0.1 * HZ);
      if (this.frame >= this.slashAt) inp.slash = true;
    }
    if (FLAGS.PARRY_ON) {
      const h = f.player.duck ? P.duckH : P.h;
      const box: Rect = { x: f.player.x - P.w / 2, y: f.player.y - h, w: P.w, h };
      const target = pickParryTarget(box, f.player.x, f.player.face, seen.hazards);
      const cooled = f.time - (f.lastJAt ?? -Infinity) >= PARRY.calm;
      if (target && target.timeToHit <= 0.14 + this.parryErr && cooled) {
        const hash = ((target.hazard.id * 2654435761) >>> 0) / 4294967296;
        if (hash < 0.5) inp.slash = true;
      }
    }
    const wantChai = !threat && f.player.chai > 0 && f.player.hearts < f.player.maxHearts && f.player.chaiT <= 0;
    if (!wantChai) this.chaiAt = null;
    else {
      this.chaiAt ??= this.frame + Math.round((0.2 + this.rand() * 0.3) * HZ);
      if (this.frame >= this.chaiAt) inp.chai = true;
    }
    return inp;
  }
}

// Plays up to TRIES lives. fightOnly = winning life seconds (no typing), totalFight = including retries (2s death pause each, no typing).
export function play(setup: FightSetup): { won: boolean; oneLife: number | null; fightOnly: number; totalFight: number; deaths: number; byFourth: boolean } {
  const human = new Human(mulberry(setup.seed * 7919 + 17));
  let cur = setup;
  let totalFrames = 0;
  for (let life = 1; life <= TRIES; life++) {
    const f = createFight(cur);
    human.newLife();
    let frames = 0, truths = 0;
    while (f.mode === "fight" || f.mode === "truth") {
      if (f.mode === "truth") { truths++; resolveTruth(f, true); continue; }
      step(f, human.decide(f), DT);
      if (++frames > 600 * HZ) break;
    }
    totalFrames += frames;
    if (f.mode === "won") {
      const first = life === 1;
      const retryPause = (life - 1) * 2;
      return {
        won: true,
        oneLife: first ? frames / HZ + truths * TYPING_S : null,
        fightOnly: frames / HZ,
        totalFight: totalFrames / HZ + retryPause,
        deaths: life - 1,
        byFourth: true,
      };
    }
    // deaths so far = life; same rule as bonusFor in BossFight.tsx
    cur = withCheckpoint({ ...cur, chaiBonus: Math.min(2, setup.chaiBonus + Math.floor(life / 2)) }, f.boss);
  }
  return { won: false, oneLife: null, fightOnly: 0, totalFight: totalFrames / HZ, deaths: TRIES, byFourth: false };
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);

export const BUILDS = [
  ["strong", setupFor({ food: 2, strength: 2, focus: 2 }, "mythical", { lies: 0 })],
  ["average", setupFor({ food: 1, strength: 1, focus: 1 }, "rare", { lies: 2 })],
  ["weak", setupFor({ food: 0, strength: 0, focus: 0 }, "broken", { lies: 3 })],
] as const;

export function playExpert(setup: FightSetup): number | null {
  const f = createFight(setup);
  const bot = new BossBot({ useChai: true });
  let frames = 0, truths = 0;
  while (f.mode === "fight" || f.mode === "truth") {
    if (f.mode === "truth") { truths++; resolveTruth(f, true); continue; }
    step(f, bot.decide(f), DT);
    if (++frames > 600 * HZ) break;
  }
  return f.mode === "won" ? frames / HZ + truths * TYPING_S : null;
}

export function playMasher(setup: FightSetup): number | null {
  const f = createFight(setup);
  let frames = 0, truths = 0;
  while (f.mode === "fight" || f.mode === "truth") {
    if (f.mode === "truth") { truths++; resolveTruth(f, true); continue; }
    const dx = f.boss.x - f.player.x;
    const dir: 1 | -1 = dx >= 0 ? 1 : -1;
    const inReach = Math.abs(dx) <= P.slashReach + BOSS.w / 2 + P.w / 2 - 8;
    step(f, {
      left: !inReach && dir < 0 ? true : (inReach && f.player.face !== dir && dir < 0),
      right: !inReach && dir > 0 ? true : (inReach && f.player.face !== dir && dir > 0),
      down: false, jump: false, jumpHeld: false, dash: false, chai: false,
      slash: inReach && frames % 6 === 0,
    }, DT);
    if (++frames > 600 * HZ) break;
  }
  return f.mode === "won" ? frames / HZ + truths * TYPING_S : null;
}

export function table(label: string): void {
  console.log(`-- ${label}: base ${BOSS.baseHp}, per lie ${BOSS.hpPerLie}, slash every ${P.slashEvery} s`);
  for (const [name, setup] of BUILDS) {
    const rs = Array.from({ length: SEEDS }, (_, i) => play({ ...setup, seed: i + 1 }));
    const won = rs.filter((r) => r.won);
    const one = rs.filter((r) => r.oneLife !== null);
    const fight = mean(won.map((r) => r.fightOnly));
    const total = mean(won.map((r) => r.totalFight));
    const exp = Array.from({ length: 20 }, (_, i) => playExpert({ ...setup, seed: i + 1 })).filter((t): t is number => t !== null);
    console.log(`${name.padEnd(8)} win3 ${(100 * won.length / SEEDS).toFixed(1)}% | 1st-life ${(100 * one.length / SEEDS).toFixed(1)}% | win-life ${fight.toFixed(1)}s | with-retries ${total.toFixed(1)}s | expert ${(100 * exp.length / 20).toFixed(0)}% (${mean(exp).toFixed(1)}s)`);
  }
}

// The 90-second story: its own bossHp; seconds of fighting until the truth break.
export function story(): void {
  const setup = tourSetup(exampleOutcome().lie);
  const until = (decide: (f: Fight) => Input, f: Fight): number | null => {
    let frames = 0;
    while (f.mode === "fight" && frames < 120 * HZ) { step(f, decide(f), DT); frames++; }
    return f.mode === "truth" ? frames / HZ : null;
  };
  const auto = until(autoInput, createFight(setup));
  const times = Array.from({ length: SEEDS }, (_, i) => {
    const human = new Human(mulberry((i + 1) * 7919 + 17));
    return until((f) => human.decide(f), createFight({ ...setup, seed: i + 1 }));
  }).filter((t): t is number => t !== null);
  console.log(`story (HP ${setup.bossHp}) to truth break: autopilot ${auto?.toFixed(1)} s; human mean ${mean(times).toFixed(1)} s (${times.length}/${SEEDS} reach it)`);
}

if (process.argv[1] && /humanbot\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  FLAGS.bossVariety = true;
  FLAGS.PARRY_ON = true;
  table("after");
  story();
}

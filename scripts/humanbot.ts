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

const SEEDS = 200;
const TRIES = 4;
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
  private seenAt = new Map<number, number>(); // hazard id -> frame it is noticed (Infinity = misread)
  private frame = 0;
  private slashAt: number | null = null;
  private parryErr = 0;
  private throwNo = 0;
  private ultAt = 0; // seconds before contact this throw is pressed
  private rand: () => number;
  constructor(rand: () => number) { this.rand = rand; }
  newLife(): void { this.bot.reset(); this.seenAt.clear(); this.slashAt = null; this.parryErr = 0; this.throwNo = 0; }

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
      // hazards that appear together are one attack: one reaction draw, one misread draw, one parry error draw
      const hpFrac = f.boss.hp / Math.max(1, f.boss.maxHp);
      const liveCount = f.hazards.filter((h) => !h.reflected && h.life > 0).length;
      const pressure =
        (hpFrac < 0.6 ? 0.05 : 0) +
        (hpFrac < 0.25 ? 0.05 : 0) +
        (f.player.hearts <= 2 ? 0.05 : 0) +
        (liveCount > 1 ? 0.05 : 0);
      const u1 = Math.max(1e-9, 1 - this.rand());
      const gauss = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * this.rand());
      const reaction = Math.min(0.5, Math.max(0.1, 0.25 + 0.08 * gauss)) + pressure;
      const at = this.rand() < MISREAD ? Infinity : this.frame + Math.round(reaction * HZ);
      for (const h of fresh) this.seenAt.set(h.id, at);
      this.parryErr = (this.rand() * 2 - 1) * 0.06;
    }
    const seen: Fight = { ...f, hazards: f.hazards.filter((h) => this.seenAt.get(h.id)! <= this.frame) };
    const threat = seen.hazards.length > 0 && simulate(seen, STAND).hits > 0;
    const inp = this.bot.decide(seen);
    const dodging = threat || !f.player.grounded || f.player.dash > 0 || inp.jump || inp.dash;
    // press timing: the bot's own frame-perfect slash is replaced
    const inReach = Math.abs(f.boss.x - f.player.x) <= P.slashReach + BOSS.w / 2 + P.w / 2 - 8;
    const facing = Math.sign(f.boss.x - f.player.x) === f.player.face;
    inp.slash = false;
    if (f.player.slashCd > 0) this.slashAt = null;
    else {
      this.slashAt ??= this.frame + Math.floor(this.rand() * 0.1 * HZ);
      if (!dodging && inReach && facing && this.frame >= this.slashAt) inp.slash = true;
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
    inp.chai = !threat && f.player.chai > 0 && f.player.hearts < f.player.maxHearts && f.player.chaiT <= 0;
    return inp;
  }
}

// Plays up to TRIES lives. oneLife = seconds if the first life won, else null.
export function play(setup: FightSetup): { oneLife: number | null; fightOnly: number; byFourth: boolean } {
  const human = new Human(mulberry(setup.seed * 7919 + 17));
  let cur = setup;
  for (let life = 1; life <= TRIES; life++) {
    const f = createFight(cur);
    human.newLife();
    let frames = 0, truths = 0;
    while (f.mode === "fight" || f.mode === "truth") {
      if (f.mode === "truth") { truths++; resolveTruth(f, true); continue; }
      step(f, human.decide(f), DT);
      if (++frames > 600 * HZ) break;
    }
    if (f.mode === "won") {
      const first = life === 1;
      return { oneLife: first ? frames / HZ + truths * TYPING_S : null, fightOnly: frames / HZ, byFourth: true };
    }
    // deaths so far = life; same rule as bonusFor in BossFight.tsx
    cur = withCheckpoint({ ...cur, chaiBonus: Math.min(2, setup.chaiBonus + Math.floor(life / 2)) }, f.boss);
  }
  return { oneLife: null, fightOnly: 0, byFourth: false };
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
    const one = rs.filter((r) => r.oneLife !== null);
    const secs = mean(one.map((r) => r.oneLife!));
    const fight = mean(one.map((r) => r.fightOnly));
    const fourth = rs.filter((r) => r.byFourth).length;
    const exp = Array.from({ length: 20 }, (_, i) => playExpert({ ...setup, seed: i + 1 })).filter((t): t is number => t !== null);
    const mash = Array.from({ length: SEEDS }, (_, i) => playMasher({ ...setup, seed: i + 1 })).filter((t): t is number => t !== null);
    console.log(`${name.padEnd(8)} human ${(100 * one.length / SEEDS).toFixed(1)}% (${secs.toFixed(1)}s, no-type ${fight.toFixed(1)}s) 4th ${(100 * fourth / SEEDS).toFixed(1)}% | expert ${(100 * exp.length / 20).toFixed(0)}% (${mean(exp).toFixed(1)}s) | masher ${(100 * mash.length / SEEDS).toFixed(1)}%`);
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

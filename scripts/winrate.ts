// Realistic bot evaluation for THE YES-MAN: expert, human, masher, and 4th-try with checkpoints.
// Run: node scripts/winrate.ts
import { FLAGS } from "../lib/flags.ts";
import { createFight, resolveTruth, step, withCheckpoint } from "../lib/boss/engine.ts";
import { BOSS, HZ, P } from "../lib/boss/contract.ts";
import type { Fight, FightSetup, Input, Rect } from "../lib/boss/contract.ts";
import { autoInput } from "../lib/boss/auto.ts";
import { PARRY, pickParryTarget } from "../lib/boss/parry.ts";
import { BossBot, setupFor } from "./bossbot.ts";
import { IDLE_INPUT, Seeing } from "./reaction.ts";

export const BUILDS = {
  strong: setupFor({ food: 2, strength: 2, focus: 2 }, "mythical", { lies: 0 }),
  average: setupFor({ food: 1, strength: 1, focus: 1 }, "rare", { lies: 2 }),
  weak: setupFor({ food: 0, strength: 0, focus: 0 }, "broken", { lies: 3 }),
};

function isIncoming(h: Fight["hazards"][number], px: number): boolean {
  if (h.reflected || h.life <= 0) return false;
  if (h.vx > 0) return h.rect.x <= px + P.w / 2 + 20;
  if (h.vx < 0) return h.rect.x + h.rect.w >= px - P.w / 2 - 20;
  return true;
}

function playerBox(f: Fight): Rect {
  const h = f.player.duck ? P.duckH : P.h;
  return { x: f.player.x - P.w / 2, y: f.player.y - h, w: P.w, h };
}

/** Expert bot: BossBot (1.5s lookahead, 0s reaction), one life. */
export function playExpert(setup: FightSetup, seed: number) {
  const f = createFight({ ...setup, seed });
  const bot = new BossBot({ useChai: true });
  let hurts = 0;
  for (let i = 0; i < 600 * HZ; i++) {
    if (f.mode === "won" || f.mode === "dead") break;
    if (f.mode === "truth") { resolveTruth(f, true); continue; }
    const before = f.player.hearts;
    step(f, bot.decide(f));
    if (f.player.hearts < before) hurts++;
  }
  return { won: f.mode === "won", seconds: f.time, hurts };
}

/** Masher bot: walks into slash range, faces boss, mashes J non-stop (10 Hz), no dodging. */
export function playMasher(setup: FightSetup, seed: number) {
  const f = createFight({ ...setup, seed });
  let hurts = 0;
  for (let i = 0; i < 600 * HZ; i++) {
    if (f.mode === "won" || f.mode === "dead") break;
    if (f.mode === "truth") { resolveTruth(f, true); continue; }
    const before = f.player.hearts;
    const dx = f.boss.x - f.player.x;
    const dir: 1 | -1 = dx >= 0 ? 1 : -1;
    const inReach = Math.abs(dx) <= P.slashReach + BOSS.w / 2 + P.w / 2 - 8;
    const inp: Input = {
      ...IDLE_INPUT,
      left: !inReach && dir < 0 ? true : (inReach && f.player.face !== dir && dir < 0),
      right: !inReach && dir > 0 ? true : (inReach && f.player.face !== dir && dir > 0),
      slash: inReach && i % 6 === 0,
    };
    step(f, inp);
    if (f.player.hearts < before) hurts++;
  }
  return { won: f.mode === "won", seconds: f.time, hurts };
}

/**
 * Realistic human bot:
 * - reaction 0.25 +/- 0.08 s
 * - parry timing error +/- 0.06 s
 * - misreads 15% of attacks
 * - stops attacking while an attack is coming
 * - slower under pressure
 */
export function playHuman(
  setup: FightSetup,
  seed: number,
  count?: Map<string, number>,
  opts: { parrySkill?: number } = {},
) {
  const f = createFight({ ...setup, seed });
  const eyes = new Seeing(0.25);
  let n = seed * 7919 + 1;
  const dice = () => (n = (n * 48271) % 2147483647) / 2147483647;
  const parrySkill = opts.parrySkill ?? 0.5;
  let hurts = 0;
  let baseReaction = 0.25;
  let misread = false;
  let parryErr = 0;

  for (let i = 0; i < 600 * HZ; i++) {
    if (f.mode === "won" || f.mode === "dead") break;
    if (f.mode === "truth") { resolveTruth(f, true); continue; }
    const before = f.player.hearts;

    const liveCount = f.hazards.filter((h) => !h.reflected && h.life > 0).length;
    const hpFrac = f.boss.hp / f.boss.maxHp;
    const pressure =
      (hpFrac < 0.6 ? 0.05 : 0) +
      (hpFrac < 0.25 ? 0.05 : 0) +
      (f.player.hearts <= 2 ? 0.05 : 0) +
      (liveCount > 1 ? 0.05 : 0);
    eyes.reaction = baseReaction + pressure;

    const seen = eyes.view(f);
    const inp = autoInput(seen, false, 0);
    if (misread) {
      inp.jump = false;
      inp.jumpHeld = false;
      inp.down = false;
      inp.dash = false;
    }

    // Stop attacking while an attack is coming (only slash in open/recover windows or kneel).
    const attackComing =
      f.hazards.some((h) => isIncoming(h, f.player.x)) ||
      seen.hazards.some((h) => isIncoming(h, f.player.x));
    if (attackComing && f.boss.phase !== "kneel") {
      inp.slash = false;
    }

    // Attempt parry with +/- 0.06s timing error when PARRY_ON.
    if (FLAGS.PARRY_ON && parrySkill > 0 && !misread) {
      const target = pickParryTarget(playerBox(f), f.player.x, f.player.face, seen.hazards);
      const cooled = f.time - (f.lastJAt ?? -Infinity) >= PARRY.calm;
      if (target && target.timeToHit <= 0.14 + parryErr && cooled) {
        const hash = ((target.hazard.id * 2654435761) >>> 0) / 4294967296;
        if (hash < parrySkill) {
          inp.slash = true;
        }
      }
    }

    step(f, inp);
    if (f.player.hearts < before) hurts++;
    for (const e of f.events) {
      if (e.type !== "warn") continue;
      misread = dice() < 0.15;
      baseReaction = 0.25 + (dice() * 2 - 1) * 0.08;
      parryErr = (dice() * 2 - 1) * 0.06;
      if (count) {
        const key = `${e.attack}:${f.boss.variant && !f.setup.basic && FLAGS.bossVariety ? f.boss.variant : "basic"}`;
        count.set(key, (count.get(key) ?? 0) + 1);
      }
    }
  }
  return { won: f.mode === "won", seconds: f.time, hurts };
}

/** Plays up to 4 tries with checkpoints and chai bonus after every 2 deaths. */
export function playHumanTry4(base: FightSetup, seed: number, parrySkill = 0.5) {
  let cur: FightSetup = { ...base, seed, deaths: 0, chaiBonus: 0 };
  let totalHurts = 0;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const f = createFight(cur);
    const eyes = new Seeing(0.25);
    let n = (seed * 7919 + attempt * 131) + 1;
    const dice = () => (n = (n * 48271) % 2147483647) / 2147483647;
    let baseReaction = 0.25;
    let misread = false;
    let parryErr = 0;
    for (let i = 0; i < 600 * HZ; i++) {
      if (f.mode === "won" || f.mode === "dead") break;
      if (f.mode === "truth") { resolveTruth(f, true); continue; }
      const before = f.player.hearts;
      const liveCount = f.hazards.filter((h) => !h.reflected && h.life > 0).length;
      const hpFrac = f.boss.hp / f.boss.maxHp;
      const pressure =
        (hpFrac < 0.6 ? 0.05 : 0) +
        (hpFrac < 0.25 ? 0.05 : 0) +
        (f.player.hearts <= 2 ? 0.05 : 0) +
        (liveCount > 1 ? 0.05 : 0);
      eyes.reaction = baseReaction + pressure;
      const seen = eyes.view(f);
      const inp = autoInput(seen, false, 0);
      if (misread) {
        inp.jump = false;
        inp.jumpHeld = false;
        inp.down = false;
        inp.dash = false;
      }
      const attackComing =
        f.hazards.some((h) => isIncoming(h, f.player.x)) ||
        seen.hazards.some((h) => isIncoming(h, f.player.x));
      if (attackComing && f.boss.phase !== "kneel") inp.slash = false;
      if (FLAGS.PARRY_ON && parrySkill > 0 && !misread) {
        const target = pickParryTarget(playerBox(f), f.player.x, f.player.face, seen.hazards);
        const cooled = f.time - (f.lastJAt ?? -Infinity) >= PARRY.calm;
        if (target && target.timeToHit <= 0.14 + parryErr && cooled) {
          const hash = ((target.hazard.id * 2654435761) >>> 0) / 4294967296;
          if (hash < parrySkill) inp.slash = true;
        }
      }
      step(f, inp);
      if (f.player.hearts < before) totalHurts++;
      for (const e of f.events) {
        if (e.type !== "warn") continue;
        misread = dice() < 0.15;
        baseReaction = 0.25 + (dice() * 2 - 1) * 0.08;
        parryErr = (dice() * 2 - 1) * 0.06;
      }
    }
    if (f.mode === "won") return { won: true, seconds: f.time, hurts: totalHurts, attempts: attempt };
    const deaths = attempt;
    cur = withCheckpoint({ ...base, seed, deaths, chaiBonus: Math.min(2, Math.floor(deaths / 2)) }, f.boss);
  }
  return { won: false, seconds: 0, hurts: totalHurts, attempts: 4 };
}

function table(seeds: number): void {
  FLAGS.bossVariety = true;
  FLAGS.PARRY_ON = true;
  console.log(`build     mode     wins%     hits/run   seconds (wins)   p10s(expert)  (${seeds} seeds)`);
  for (const [name, base] of Object.entries(BUILDS)) {
    const modes: { label: string; run: (s: number) => { won: boolean; seconds: number; hurts: number } }[] = [
      { label: "expert", run: (s) => playExpert(base, s) },
      { label: "human", run: (s) => playHuman(base, s, undefined, { parrySkill: 0.5 }) },
      { label: "masher", run: (s) => playMasher(base, s) },
      { label: "try4", run: (s) => playHumanTry4(base, s, 0.5) },
    ];
    for (const m of modes) {
      let wins = 0, hurts = 0;
      const secs: number[] = [];
      for (let seed = 1; seed <= seeds; seed++) {
        const r = m.run(seed);
        hurts += r.hurts;
        if (r.won) { wins++; secs.push(r.seconds); }
      }
      secs.sort((a, b) => a - b);
      const meanSec = secs.length ? secs.reduce((a, b) => a + b, 0) / secs.length : 0;
      const p10 = secs.length ? secs[Math.floor(secs.length * 0.1)] : 0;
      console.log(
        `${name.padEnd(9)} ${m.label.padEnd(8)} ${((100 * wins) / seeds).toFixed(1).padStart(6)}%   ${(hurts / seeds).toFixed(2).padStart(8)}   ${meanSec.toFixed(1).padStart(12)}   ${m.label === "expert" ? p10.toFixed(1).padStart(10) : "         -"}`,
      );
    }
  }
}

if (process.argv[1] && /winrate\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  table(200);
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { FLAGS } from "../lib/flags.ts";
import { ARENA, HZ, P, WARN_BY_FOCUS } from "../lib/boss/contract.ts";
import type { BossAttack, Fight, FightSetup, Pips } from "../lib/boss/contract.ts";
import { IDLE_GAP, VARIANTS, pickVaried, startAttack, varied } from "../lib/boss/ai.ts";
import { createFight, resolveTruth, step } from "../lib/boss/engine.ts";
import { tourSetup } from "../lib/tour/tour.ts";
import { IDLE_INPUT, Seeing } from "../scripts/reaction.ts";
import { makeLies } from "../scripts/bossbot.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";

BOSS_FLAGS.TWO_BARS = false; // this file pins the single-bar fight; two bars are in two-bars.test.ts

const SEEDS = 200;
const FOCUS: Pips[] = [0, 1, 2];
const SPOTS = { left: 120, middle: 440, right: 880 }; // right = behind the boss
const ALL = (Object.keys(VARIANTS) as BossAttack[]).flatMap((a) => VARIANTS[a].map((v) => [a, v] as const));

function setup(focus: Pips, seed: number, lies = 3): FightSetup {
  return { stats: { food: 2, strength: 0, focus }, weapon: "common", lies: makeLies(lies), cracks: 0, chaiBonus: 0, seed };
}

/** Something to jump and something overhead on the player's column at the same moment. */
function jumpAndDuck(f: Fight): boolean {
  const over = f.hazards.filter((h) => h.warn <= 0 && h.life > 0 && !h.reflected &&
    h.rect.x < f.player.x + P.w / 2 && h.rect.x + h.rect.w > f.player.x - P.w / 2);
  const high = (h: Fight["hazards"][number]) => h.kind === "hand" || (h.kind === "excuse" && h.rect.y + h.rect.h <= ARENA.floorY - P.duckH);
  const low = (h: Fight["hazards"][number]) => h.kind === "shockwave" || h.kind === "slam" || (h.kind === "excuse" && !high(h));
  return over.some(high) && over.some(low);
}

/** One attack from start to finish. Returns true when the player was never hurt. */
function clean(attack: BossAttack, variant: string, focus: Pips, px: number, seed: number, still = false, reaction?: number): boolean {
  const f = createFight(setup(focus, seed));
  // a few px of spread, so 200 seeds are not 200 copies of one position
  f.player.x = px + (seed % 41) - 20;
  startAttack(f, attack, variant);
  const eyes = new Seeing(reaction);
  const hearts = f.player.hearts;
  for (let i = 0; i < 20 * HZ; i++) {
    const inp = still ? IDLE_INPUT : eyes.input(f, true);
    step(f, { ...inp, slash: false, chai: false }); // dodging only: no cutting the excuses
    assert.ok(!jumpAndDuck(f), `${attack}:${variant} seed ${seed}: jump and duck at once`);
    if (f.player.hearts < hearts) return false;
    if (f.boss.phase === "recover") return true;
  }
  throw new Error(`${attack}:${variant} never ended`);
}

for (const [attack, variant] of ALL) {
  test(`${attack}:${variant} a 0.25 s reaction dodges it: every focus, left, middle, right, ${SEEDS} seeds`, () => {
    const failed: string[] = [];
    for (const focus of FOCUS) {
      for (const [name, px] of Object.entries(SPOTS)) {
        let hits = 0, first = 0;
        for (let seed = 1; seed <= SEEDS; seed++) {
          if (!clean(attack, variant, focus, px, seed)) { hits++; first ||= seed; }
        }
        if (hits) failed.push(`focus ${focus} ${name}: ${hits}/${SEEDS} hit (first seed ${first})`);
      }
    }
    assert.deepEqual(failed, []);
  });
}

test("the attacks are real: a player who never moves gets hit (the clock hand punishes jumping, one notify gap punishes moving)", () => {
  for (const [attack, variant] of ALL) {
    if (attack === "deadline" || variant === "gap") continue; // the gap opens around the player
    let hit = 0;
    for (let seed = 1; seed <= 30; seed++) if (!clean(attack, variant, 2, SPOTS.middle, seed, true)) hit++;
    assert.ok(hit >= 9, `${attack}:${variant} hit a still player only ${hit}/30 times`);
  }
});

test("every warning lasts at least WARN_BY_FOCUS, including what an attack spawns later", () => {
  for (const [attack, variant] of ALL) {
    for (const focus of FOCUS) {
      const f = createFight(setup(focus, 5));
      startAttack(f, attack, variant);
      const need = WARN_BY_FOCUS[focus] - 1e-9;
      assert.ok((f.boss.warn ?? 0) >= need, `${attack}:${variant} boss warn`);
      const known = new Set<number>();
      for (let i = 0; i < 20 * HZ && f.boss.phase !== "recover"; i++) {
        for (const h of f.hazards) {
          if (known.has(h.id)) continue;
          known.add(h.id);
          assert.ok(h.warn >= need, `${attack}:${variant} focus ${focus}: hazard warned ${h.warn}`);
        }
        f.player.iframes = 1;
        step(f, IDLE_INPUT);
      }
      assert.ok(known.size > 0);
    }
  }
});

test("a rescheduled slam stops sliding at least 0.45 s before it lands", () => {
  for (const focus of FOCUS) {
    for (let seed = 1; seed <= 20; seed++) {
      const f = createFight(setup(focus, seed));
      startAttack(f, "reschedule");
      const slam = f.hazards[0];
      let x = slam.rect.x, lastMove = slam.warn;
      for (let i = 0; i < 3 * HZ && slam.warn > 0; i++) {
        f.player.x = 100 + ((i * 17) % 500); // a restless player
        step(f, IDLE_INPUT);
        if (slam.rect.x !== x) { x = slam.rect.x; lastMove = slam.warn; }
      }
      assert.ok(lastMove >= 0.45, `focus ${focus} seed ${seed}: moved ${lastMove.toFixed(2)} s before landing`);
    }
  }
});

test("the floor is never fully covered", () => {
  for (const [attack, variant] of ALL) {
    for (let seed = 1; seed <= 20; seed++) {
      const f = createFight(setup(0, seed));
      f.player.x = 40 + ((seed * 97) % 880);
      startAttack(f, attack, variant);
      for (let i = 0; i < 20 * HZ && f.boss.phase !== "recover"; i++) {
        const spans = f.hazards
          .filter((h) => h.kind === "column" || h.kind === "slot" || h.kind === "slam")
          .filter((h) => (h.wave ?? 0) === Math.min(...f.hazards.map((q) => q.wave ?? 0)))
          .map((h) => [h.rect.x, h.rect.x + h.rect.w])
          .sort((a, b) => a[0] - b[0]);
        let end = 0, gap = 0;
        for (const [a, b] of spans) { gap = Math.max(gap, a - end); end = Math.max(end, b); }
        gap = Math.max(gap, ARENA.w - end);
        assert.ok(gap >= P.w + 40, `${attack}:${variant} seed ${seed}: widest free floor ${gap}`);
        f.player.iframes = 1;
        step(f, IDLE_INPUT);
      }
    }
  }
});

type Seen = { key: string; attack: BossAttack; variant: string; at: number; quiet: number; hp: number };

/** A long fight at a fixed HP fraction; records every attack started. */
function watch(seed: number, hpFrac: number, seconds: number, lies = 3, focus: Pips = 0, dodge = false) {
  const f = createFight(setup(focus, seed, lies));
  f.boss.hp = f.boss.maxHp * hpFrac;
  f.boss.truthDone = 2;
  const eyes = new Seeing();
  const seen: Seen[] = [];
  let quietSince = 0, hurts = 0;
  for (let i = 0; i < seconds * HZ; i++) {
    const before = f.player.hearts;
    step(f, dodge ? { ...eyes.input(f), slash: false, chai: false } : IDLE_INPUT);
    if (f.player.hearts < before) hurts++;
    for (const e of f.events) {
      if (e.type !== "warn") continue;
      const attack = e.attack as BossAttack;
      seen.push({ key: `${attack}:${f.boss.variant}`, attack, variant: f.boss.variant!, at: f.time, quiet: f.time - quietSince, hp: hpFrac });
    }
    if (f.hazards.length) quietSince = f.time;
    f.player.iframes = dodge ? f.player.iframes : 1;
    f.player.hearts = f.player.maxHearts;
  }
  return { seen, hurts };
}

test("choosing: no attack twice in a row, no variation within the last three, same seed same fight", () => {
  for (const hp of [0.9, 0.5, 0.15]) {
    for (let seed = 1; seed <= 15; seed++) {
      const { seen } = watch(seed, hp, 120);
      assert.ok(seen.length > 15, `only ${seen.length}`);
      seen.forEach((s, i) => {
        if (i) assert.notEqual(s.attack, seen[i - 1].attack, `seed ${seed} hp ${hp} #${i}: ${s.attack} twice`);
        if (hp < 0.6 && VARIANTS[s.attack].length > 1) {
          const before = seen.slice(Math.max(0, i - 3), i).map((x) => x.key);
          assert.ok(!before.includes(s.key), `seed ${seed} #${i}: ${s.key} again within 3`);
        }
      });
      assert.deepEqual(watch(seed, hp, 120).seen.map((s) => s.key), seen.map((s) => s.key), "same seed, same fight");
    }
  }
});

test("choosing: what each HP band offers, and a rest window after every attack", () => {
  const extras = new Set<string>();
  for (let seed = 1; seed <= 30; seed++) {
    const high = watch(seed, 0.9, 90).seen;
    const fresh = new Set(high.map((s) => s.attack).filter((a) => !["thumb", "excuses", "deadline"].includes(a)));
    assert.equal(fresh.size, 1, `seed ${seed}: one new attack above 60%, got ${[...fresh]}`);
    extras.add([...fresh][0]);
    for (const s of high) assert.equal(s.variant, VARIANTS[s.attack][0], "basic versions only above 60%");
    const mid = watch(seed, 0.5, 90).seen;
    for (const s of mid) assert.ok(s.attack !== "replyall" && s.attack !== "copy", `${s.attack} at 50%`);
    for (const s of high.slice(1)) assert.ok(s.quiet >= 0.85, `rest ${s.quiet.toFixed(2)} before ${s.key}`);
    for (const s of mid.slice(1)) assert.ok(s.quiet >= (FLAGS.PARRY_ON ? 0.3 : 0.85), `rest ${s.quiet.toFixed(2)} before ${s.key}`);
  }
  assert.deepEqual([...extras].sort(), ["calendar", "copy", "reschedule", "typing"]);
});

test("choosing: combos below 25% leave a clear gap, and copy needs two lies", () => {
  let combos = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const low = watch(seed, 0.15, 90).seen;
    for (const s of low.slice(1)) {
      assert.ok(s.quiet >= 0.3, `${s.key} started ${s.quiet.toFixed(2)} s after the last hazard`);
      if (s.quiet < 0.8) combos++;
    }
    for (const s of watch(seed, 0.15, 90, 1).seen) assert.notEqual(s.attack, "copy");
  }
  assert.ok(combos > 20, `only ${combos} combos`);
});

test("choosing: more lies, more quotes", () => {
  const share = (lies: number) => {
    let quoted = 0, total = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const s of watch(seed, 0.15, 90, lies).seen) {
        total++;
        if (s.attack === "excuses" || s.attack === "copy") quoted++;
      }
    }
    return quoted / total;
  };
  assert.ok(share(3) > share(0) + 0.05, `0 lies ${share(0)}, 3 lies ${share(3)}`);
});

test("long fights with combos: the delayed player is never hurt", () => {
  const prev = FLAGS.PARRY_ON;
  FLAGS.PARRY_ON = true;
  try {
    const failed: string[] = [];
    for (const focus of FOCUS) {
      for (const hp of [0.9, 0.5, 0.15]) {
        for (let seed = 1; seed <= 20; seed++) {
          const { hurts } = watch(seed, hp, 60, 3, focus, true);
          if (hurts) failed.push(`focus ${focus} hp ${hp} seed ${seed}: ${hurts}`);
        }
      }
    }
    assert.deepEqual(failed, []);
  } finally {
    FLAGS.PARRY_ON = prev;
  }
});

test("the 90-second story and the flag off keep the basic attacks", () => {
  const lie = makeLies(1)[0];
  assert.equal(varied(createFight(tourSetup(lie))), false);
  assert.equal(varied(createFight(setup(0, 1))), true);
  const before = FLAGS.bossVariety;
  FLAGS.bossVariety = false;
  try {
    assert.equal(varied(createFight(setup(0, 1))), false);
    const { seen } = watch(3, 0.15, 90);
    for (const s of seen) assert.ok(["thumb", "excuses", "deadline", "notify", "replyall"].includes(s.attack), s.attack);
  } finally {
    FLAGS.bossVariety = before;
  }
});

test("a truth break drops whatever was still to come", () => {
  const f = createFight(setup(0, 1));
  startAttack(f, "thumb", "double");
  f.boss.hp = f.boss.maxHp * 0.5;
  step(f, IDLE_INPUT);
  assert.equal(f.mode, "truth");
  resolveTruth(f, true);
  assert.equal(f.boss.pending?.length, 0);
});

test("the simulated player can fail: at 0.5 s the same check catches it", () => {
  let hits = 0;
  for (const [attack, variant] of ALL) if (!clean(attack, variant, 0, SPOTS.middle, 1, false, 0.5)) hits++;
  assert.ok(hits >= 5, `only ${hits} attacks hit a slow player`);
});

test("after a truth break there is a full gap before the next attack, whatever was in the air", () => {
  for (const [attack, variant] of ALL) {
    for (const wait of [2, 30, 70, 120]) {
      const f = createFight(setup(0, 3));
      startAttack(f, attack, variant);
      for (let i = 0; i < wait; i++) { f.player.iframes = 1; step(f, IDLE_INPUT); }
      f.boss.hp = f.boss.maxHp * 0.5;
      step(f, IDLE_INPUT);
      assert.equal(f.mode, "truth", `${attack}:${variant}`);
      assert.equal(f.hazards.length, 0);
      resolveTruth(f, true);
      const from = f.time;
      while (!f.hazards.length && f.time - from < 5) step(f, IDLE_INPUT);
      assert.ok(f.time - from >= IDLE_GAP - 1e-6 && f.time - from < 5, `${attack}:${variant} next attack after ${f.time - from}`);
    }
  }
});

test("a beaten boss throws nothing more: no attack can hurt the player while he kneels", () => {
  for (const [attack, variant] of ALL) {
    for (const wait of [2, 30, 70, 120]) {
      const f = createFight(setup(0, 3));
      startAttack(f, attack, variant);
      for (let i = 0; i < wait; i++) { f.player.iframes = 1; step(f, IDLE_INPUT); }
      f.player.iframes = 0;
      f.player.hearts = 1;
      f.boss.truthDone = 2;
      f.boss.hp = 0;
      f.boss.phase = "kneel";
      for (let i = 0; i < 5 * HZ; i++) step(f, IDLE_INPUT);
      assert.equal(f.mode, "fight", `${attack}:${variant} killed the winner`);
      step(f, { ...IDLE_INPUT, slash: true });
      assert.equal(f.mode, "won");
    }
  }
});

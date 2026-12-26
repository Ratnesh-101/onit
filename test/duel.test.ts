import { test } from "node:test";
import assert from "node:assert/strict";
import { BOSS } from "../lib/boss/contract.ts";
import type { Attack, FightSetup, Input } from "../lib/boss/contract.ts";
import { createFight, step } from "../lib/boss/engine.ts";

const DT = 1 / 60;
const NONE: Input = {
  left: false,
  right: false,
  down: false,
  jump: false,
  jumpHeld: false,
  slash: false,
  dash: false,
  chai: false,
};

function normalSetup(): FightSetup {
  return {
    stats: { food: 1, strength: 1, focus: 1 },
    weapon: "epic",
    lies: [{ id: "l1", personId: "iyer", quote: "on it", question: "where?", fact: "cafe" }],
    cracks: 1,
    chaiBonus: 0,
    seed: 42,
  };
}

// Recorded before adding the duel option to verify normal fights are byte-for-byte identical.
const BASELINE_SNAPSHOTS = [
  { i: 59, mode: "fight", time: 1, px: 373.3333, py: 430, hearts: 4, bhp: 132, bphase: "idle", bhist: [], truthDone: 0, hlen: 0 },
  { i: 119, mode: "fight", time: 2, px: 622.963, py: 332.7, hearts: 4, bhp: 132, bphase: "act", bhist: ["excuses"], truthDone: 0, hlen: 2 },
  { i: 179, mode: "fight", time: 2.933333, px: 688, py: 326.7, hearts: 3, bhp: 128.045, bphase: "act", bhist: ["excuses"], truthDone: 0, hlen: 1 },
  { i: 239, mode: "fight", time: 3.866667, px: 688, py: 310.2, hearts: 3, bhp: 124.09, bphase: "act", bhist: ["excuses"], truthDone: 0, hlen: 0 },
  { i: 299, mode: "fight", time: 4.8, px: 688, py: 344.1667, hearts: 3, bhp: 122.135, bphase: "idle", bhist: ["excuses"], truthDone: 0, hlen: 0 },
  { i: 359, mode: "fight", time: 5.733333, px: 688, py: 430, hearts: 3, bhp: 120.18, bphase: "idle", bhist: ["excuses"], truthDone: 0, hlen: 0 },
];

test("normal fight without duel produces exact baseline states", () => {
  const f = createFight(normalSetup());
  const snap: typeof BASELINE_SNAPSHOTS = [];
  for (let i = 0; i < 360; i++) {
    const inp: Input = {
      ...NONE,
      right: i % 40 < 20,
      slash: i % 30 === 5,
      jump: i % 70 === 10,
      jumpHeld: i % 70 >= 10 && i % 70 < 22,
      dash: i === 100,
    };
    step(f, inp, DT);
    if (i % 60 === 59 || f.mode !== "fight") {
      snap.push({
        i,
        mode: f.mode,
        time: +f.time.toFixed(6),
        px: +f.player.x.toFixed(4),
        py: +f.player.y.toFixed(4),
        hearts: f.player.hearts,
        bhp: +f.boss.hp.toFixed(4),
        bphase: f.boss.phase,
        bhist: [...f.boss.history],
        truthDone: f.boss.truthDone,
        hlen: f.hazards.length,
      });
      if (f.mode !== "fight") break;
    }
  }
  assert.deepEqual(snap, BASELINE_SNAPSHOTS);
});

test("duel mode disables truth breaks even at low boss HP", () => {
  const f = createFight({
    ...normalSetup(),
    duel: { seconds: 60, attacks: ["thumb", "excuses", "deadline"] },
  });
  assert.equal(f.boss.truthDone, BOSS.truthAt.length);
  f.boss.hp = 10;
  for (let i = 0; i < 120; i++) {
    step(f, NONE, DT);
    assert.equal(f.mode, "fight");
  }
  assert.equal(f.truthIndex, -1);
});

test("duel mode restricts attacks to duel.attacks and avoids 3 in a row", () => {
  const allowed: Attack[] = ["thumb", "excuses", "deadline"];
  const allowedSet = new Set<Attack>(allowed);
  const f = createFight({
    stats: { food: 1, strength: 1, focus: 1 },
    weapon: "common",
    lies: [],
    cracks: 0,
    chaiBonus: 0,
    seed: 123,
    duel: { seconds: 60, attacks: allowed },
  });
  f.player.hearts = 999; // survive full 60s
  f.player.maxHearts = 999;

  for (let i = 0; i < 3600; i++) {
    step(f, NONE, DT);
    for (const a of f.boss.history) {
      assert.ok(allowedSet.has(a), `unexpected attack ${a}`);
    }
    const h = f.boss.history;
    if (h.length >= 3) {
      const n = h.length;
      assert.ok(!(h[n - 1] === h[n - 2] && h[n - 2] === h[n - 3]), "attack repeated 3 times in a row");
    }
  }
  assert.ok(f.boss.history.length >= 3, "expected multiple attacks in 60s");
});

test("duel mode handles boss HP reaching 0 and player death cleanly", () => {
  const fBossDead = createFight({
    ...normalSetup(),
    lies: [],
    duel: { seconds: 60, attacks: ["thumb"] },
  });
  fBossDead.boss.hp = 1;
  fBossDead.player.x = fBossDead.boss.x - 60;
  fBossDead.player.face = 1;
  step(fBossDead, { ...NONE, slash: true }, DT);
  assert.equal(fBossDead.boss.hp, 0);
  assert.equal(fBossDead.boss.phase, "kneel");

  const fPlayerDead = createFight({
    ...normalSetup(),
    lies: [],
    duel: { seconds: 60, attacks: ["thumb"] },
  });
  fPlayerDead.player.hearts = 1;
  fPlayerDead.hazards.push({
    id: 999,
    kind: "shockwave",
    rect: { x: fPlayerDead.player.x - 10, y: fPlayerDead.player.y - 40, w: 20, h: 40 },
    vx: 0,
    vy: 0,
    warn: 0,
    life: 2,
  });
  step(fPlayerDead, NONE, DT);
  assert.equal(fPlayerDead.player.hearts, 0);
  assert.equal(fPlayerDead.mode, "dead");
});

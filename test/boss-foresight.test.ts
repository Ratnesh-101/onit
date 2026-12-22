import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA, WARN_BY_FOCUS } from "../lib/boss/contract.ts";
import type { Attack, Fight, FightSetup, Hazard, Rect } from "../lib/boss/contract.ts";
import { bossStep, startAttack } from "../lib/boss/ai.ts";
import { createFight } from "../lib/boss/engine.ts";
import { zonesFor } from "../lib/boss/foresight.ts";

const ATTACKS: Attack[] = ["thumb", "excuses", "deadline", "notify", "replyall"];
const EXPECTED_ART: Record<Attack, string> = {
  thumb: "slam", excuses: "excuses", deadline: "deadline", notify: "notifications", replyall: "replyall",
};
const EXPECTED_KINDS: Record<Attack, Hazard["kind"][]> = {
  thumb: ["slam", "shockwave"],
  excuses: ["excuse"],
  deadline: ["hand"],
  notify: ["column"],
  replyall: ["slam", "shockwave", "excuse"],
};

function setup(px: number, focus: 0 | 1 | 2 = 2): FightSetup {
  return { stats: { food: 0, strength: 0, focus }, weapon: "common", lies: [], cracks: 0, chaiBonus: 0, seed: 11 };
}

function fightWith(attack: Attack, px = 480, focus: 0 | 1 | 2 = 2): Fight {
  const f = createFight(setup(px, focus));
  f.player.x = px;
  startAttack(f, attack);
  return f;
}

// The engine's live, non-reflected hazards of the kinds this attack uses: what it can hit with.
function hitboxesOf(f: Fight, attack: Attack): Rect[] {
  const out: Rect[] = [];
  for (const kind of EXPECTED_KINDS[attack]) {
    for (const h of f.hazards) {
      if (h.kind === kind && h.life > 0 && !h.reflected) out.push(h.rect);
    }
  }
  return out;
}

const sameRects = (a: Rect[], b: Rect[]) => {
  assert.equal(a.length, b.length, "zone count must equal hitbox count");
  a.forEach((r, i) => assert.deepEqual({ x: r.x, y: r.y, w: r.w, h: r.h }, b[i], `rect ${i} differs`));
};

test("every attack: zones cover exactly the engine hitboxes, in order", () => {
  for (const attack of ATTACKS) {
    for (const px of [120, 480, 800]) {
      const f = fightWith(attack, px);
      const z = zonesFor(f);
      assert.ok(z, `${attack} has zones`);
      assert.equal(z.attack, EXPECTED_ART[attack]);
      sameRects(z.zones, hitboxesOf(f, attack));
    }
  }
});

test("zones are exact copies: every hitbox has one zone and every zone is a hitbox", () => {
  for (const attack of ATTACKS) {
    const f = fightWith(attack);
    const z = zonesFor(f)!;
    const boxes = hitboxesOf(f, attack);
    // multiset equality: the two shockwaves of one thumb share a rectangle, so count each rectangle
    const key = (r: Rect) => `${r.x},${r.y},${r.w},${r.h}`;
    const count = (rs: Rect[]) => rs.reduce<Record<string, number>>((m, r) => ((m[key(r)] = (m[key(r)] ?? 0) + 1), m), {});
    assert.deepEqual(count(z.zones), count(boxes));
  }
});

test("zones follow the hazards as they move (deadline sweep, notify falls)", () => {
  for (const attack of ["deadline", "notify", "replyall"] as Attack[]) {
    const f = fightWith(attack);
    for (let i = 0; i < 4 * 60; i++) {
      bossStep(f, 1 / 60);
      const z = zonesFor(f);
      if (!z) break;
      sameRects(z.zones, hitboxesOf(f, attack));
    }
  }
});

test("replyall: slam zones first, then the excuse lanes", () => {
  const f = fightWith("replyall");
  const z = zonesFor(f)!;
  const kinds = f.hazards.filter((h) => h.life > 0 && !h.reflected).map((h) => h.kind);
  assert.ok(kinds.includes("excuse") && kinds.includes("slam"));
  const zoneKinds = z.zones.map((q) => f.hazards.find((h) => h.rect.x === q.x && h.rect.y === q.y)!.kind);
  const lastGround = zoneKinds.lastIndexOf("slam") > zoneKinds.lastIndexOf("shockwave") ? zoneKinds.lastIndexOf("slam") : zoneKinds.lastIndexOf("shockwave");
  assert.ok(lastGround < zoneKinds.indexOf("excuse"), "slam and shockwave zones come before the excuse lanes");
  assert.equal(z.zones.length, kinds.length);
});

test("zonesFor never changes the fight", () => {
  for (const attack of ATTACKS) {
    const f = fightWith(attack);
    const before = structuredClone(f);
    zonesFor(f);
    zonesFor(f);
    assert.deepEqual(f, before);
  }
});

test("deadline hand zone hints down and spans y=0 to ARENA.floorY - 66", () => {
  const f = fightWith("deadline");
  const z = zonesFor(f)!;
  assert.equal(z.zones.length, 1);
  const hand = z.zones[0];
  assert.equal(hand.hint, "down");
  assert.equal(hand.y, 0);
  assert.equal(hand.y + hand.h, ARENA.floorY - 66);
});

test("excuses low lane hints up and high lane hints down", () => {
  const f = fightWith("excuses");
  const z = zonesFor(f)!;
  assert.equal(z.zones.length, 2);
  const [low, high] = [...z.zones].sort((a, b) => b.y - a.y);
  assert.equal(low.hint, "up");
  assert.equal(high.hint, "down");
});

test("null when no attack is running or nothing is live", () => {
  const idle = createFight(setup(480));
  assert.equal(zonesFor(idle), null);
  const f = fightWith("thumb");
  f.hazards.length = 0;
  assert.equal(zonesFor(f), null);
});

test("p runs 0..1 over the warning and stays at 1 after it", () => {
  const f = fightWith("thumb", 480, 1);
  const warn = WARN_BY_FOCUS[1];
  assert.equal(zonesFor(f)!.p, 0);
  let last = 0;
  for (let i = 0; i < 60 && f.boss.phase === "warn"; i++) {
    bossStep(f, warn / 60 / 1.5);
    const p = zonesFor(f)!.p;
    assert.ok(p >= last && p <= 1, `p ${p} must rise within 0..1`);
    last = p;
  }
  while (f.boss.phase === "warn") bossStep(f, 0.05);
  assert.equal(zonesFor(f)!.p, 1);
});

test("zones exist for every stat level, so the caller can choose what to draw", () => {
  for (const focus of [0, 1, 2] as const) {
    for (const attack of ATTACKS) assert.ok(zonesFor(fightWith(attack, 480, focus)));
  }
});

test("zones carry up/down arrows for low/high hazards and none for columns", () => {
  const thumb = zonesFor(fightWith("thumb"))!;
  assert.ok(thumb.zones.every((z) => z.hint === "up"));

  const hand = zonesFor(fightWith("deadline"))!;
  assert.ok(hand.zones.every((z) => z.hint === "down"));

  const excuses = zonesFor(fightWith("excuses"))!;
  assert.ok(excuses.zones.some((z) => z.hint === "up"));
  assert.ok(excuses.zones.some((z) => z.hint === "down"));

  const notify = zonesFor(fightWith("notify"))!;
  assert.ok(notify.zones.every((z) => z.hint === undefined));
});

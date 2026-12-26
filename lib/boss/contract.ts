// THE YES-MAN: shared contract. All numbers live here. Do not change without the integrator.
// TS rules: explicit .ts imports, erasable syntax only (no enums / parameter properties).

export const YESMAN = true; // flag: when true the finale is this fight; off = current finale

export type Pips = 0 | 1 | 2;
export type Stats = { food: Pips; strength: Pips; focus: Pips };

export type Rarity = "mythical" | "legendary" | "epic" | "rare" | "common" | "broken";

export type WeaponSpec = { name: string; color: string; mult: number; reach: number; power: string };
export const WEAPONS: Record<Rarity, WeaponSpec> = {
  mythical: { name: "DONE.", color: "#fff1b8", mult: 1.5, reach: 1, power: "every 3rd hit fires a wave, dash cuts" },
  legendary: { name: "final_FINAL", color: "#ffc233", mult: 1.3, reach: 1, power: "every 4th hit fires a wave" },
  epic: { name: "Ctrl+S", color: "#a86bff", mult: 1.15, reach: 1, power: "slashed excuses fly back" },
  rare: { name: "Highlighter", color: "#4da6ff", mult: 1.0, reach: 1.15, power: "longer reach" },
  common: { name: "Draft", color: "#9aa0ac", mult: 0.9, reach: 1, power: "none" },
  broken: { name: "Typo", color: "#7a6f6f", mult: 0.9, reach: 1, power: "none" },
};
export const RARITY_ORDER: Rarity[] = ["broken", "common", "rare", "epic", "legendary", "mythical"];

export const HEARTS_BY_FOOD = [3, 4, 5] as const;
export const CHAI_BY_FOOD = [0, 1, 2] as const;
export const DAMAGE_BY_STRENGTH = [1.4, 1.7, 2.0] as const;
export const WARN_BY_FOCUS = [0.45, 0.65, 0.90] as const; // seconds
export const PIP_COST = { food: 30, strength: 45, focus: 45 } as const; // game minutes of work

export const ARENA = { w: 960, h: 540, floorY: 430, platforms: [] as { x: number; y: number; w: number; h: number }[] }; // no platform art: floor only
export const HZ = 60;
export const P = {
  w: 34, h: 64, duckH: 58,
  run: 260, jumpV: -680, gravity: 1800, jumpCut: 0.45, // ~128 px full jump, clears the 120 px platforms
  coyote: 0.1, buffer: 0.12,
  dashDist: 160, dashTime: 0.18, dashCooldown: 0.6, // invincible while dashing
  slashReach: 70, slashEvery: 0.5, slashActive: 0.1,
  hitStop: 0.06, iframes: 1.0, chaiTime: 0.8,
  waveDamage: 3, reflectDamage: 2, dashCutDamage: 2, minHitDamage: 1.8,
};
export const BOSS = {
  w: 110, h: 300,
  baseHp: 120, hpPerLie: 12, maxLies: 3,
  truthAt: [0.6, 0.25], notifyBelow: 0.6, replyAllBelow: 0.25,
  truthSeconds: 25, truthDamage: 8, excuseHeal: 4, punishWindow: 1.2,
};

export const CHECKPOINT_TEXT = "He remembers. So do you.";

export type Attack = "thumb" | "excuses" | "deadline" | "notify" | "replyall";

export type LieCase = {
  id: string; personId: "iyer" | "kavya" | "arjun"; quote: string;
  question: string; // "You said 'I'm in class rn'. Where were you?"
  fact: string; // logged fact, e.g. "1:50 PM: you were at the Cafe"
};

export type FightSetup = { stats: Stats; weapon: Rarity; lies: LieCase[]; cracks: number; chaiBonus: number /* extra hearts after deaths, max 2 */; seed: number; bossHp?: number /* overrides the boss max HP */; restartTruthDone?: number /* checkpoint: truth breaks already passed */; duel?: { seconds: number; attacks: Attack[] } };

export type Rect = { x: number; y: number; w: number; h: number };

export type Player = {
  x: number; y: number; vx: number; vy: number; // x,y = feet centre
  face: 1 | -1; grounded: boolean; duck: boolean; coyote: number; buffer: number;
  dash: number; dashCd: number; slash: number; slashCd: number; slashId: number;
  iframes: number; chaiT: number; hearts: number; maxHearts: number; chai: number; hits: number;
};

export type Hazard = {
  id: number; kind: "shockwave" | "excuse" | "hand" | "column" | "slam";
  rect: Rect; vx: number; vy: number;
  warn: number; // seconds left of warning; harmless while > 0
  life: number; text?: string; reflected?: boolean; slashable?: boolean;
  hitBy?: number; // last slashId that touched it
  soft?: boolean; // tutorial: this one cannot hurt
};

export type Wave = { rect: Rect; vx: number; life: number; hit: boolean };

export type Boss = {
  x: number; y: number; face: 1 | -1; hp: number; maxHp: number;
  attack: Attack | null; phase: "idle" | "warn" | "act" | "recover" | "staggered" | "kneel";
  t: number; history: Attack[]; truthDone: number; hitBy: number;
};

export type FightMode = "fight" | "truth" | "won" | "dead";

export type FightEvent =
  | { type: "jump" | "dash" | "slash" | "hit" | "hurt" | "chai" | "wave" | "reflect" | "win" | "death" }
  | { type: "warn"; attack: Attack }
  | { type: "truth"; caseIndex: number }
  | { type: "shatter"; quote: string };

export type Fight = {
  setup: FightSetup; mode: FightMode; time: number; freeze: number; rng: number; nextId: number;
  player: Player; boss: Boss; hazards: Hazard[]; waves: Wave[]; events: FightEvent[];
  truthIndex: number; // which lie case the current truth break asks about; -1 = "no lies left, say no"
  coach?: { hold: boolean; next: LessonAttack | null }; // tutorial (coach.ts): wait, or set up this lesson
};

// slash a text, duck the hand, step away from the slam, jump the wave
export type LessonAttack = "text" | "duck" | "away" | "jump";

export type Input = { left: boolean; right: boolean; down: boolean; jump: boolean; jumpHeld: boolean; slash: boolean; dash: boolean; chai: boolean }; // jump/slash/dash/chai are edge-triggered

// lib/boss/engine.ts (engine owner)
//   createFight(setup: FightSetup): Fight
//   step(f: Fight, input: Input, dt = 1/60): void     mutates f; no-op unless mode==="fight"; calls bossStep
//   resolveTruth(f: Fight, ok: boolean): void         ok: 8 damage + shatter; else heal 4; back to "fight" or "won"
//   finalDamage(setup): number                        DAMAGE_BY_STRENGTH[strength] * WEAPONS[weapon].mult
// lib/boss/ai.ts (boss owner)
//   bossStep(f: Fight, dt: number): void              chooses attacks, spawns/moves hazards, sets mode "truth" at the thresholds
// lib/boss/rarity.ts (stats owner)
//   rarityFor(tasks: Task[], lies: Lie[]): { weapon: Rarity; cracks: number }
//   statsFrom(game: GameState): Stats
//   casesFrom(lies: Lie[], tasks: Task[]): LieCase[]  max 3, worst first
// lib/boss/render.ts (art owner)
//   draw(ctx: CanvasRenderingContext2D, f: Fight, now: number): void   960x540 logical
// components/boss/BossFight.tsx (art owner) default export
//   props { setup: FightSetup; onDone(result: { won: boolean; hearts: number; seconds: number }): void }
//   owns canvas, fixed 60 Hz loop, keys (A/D arrows, Space/W jump, J/X slash, K/Shift dash, E chai), touch buttons,
//   boss HUD, truth break overlay (POST /api/meeting, offline fallback, unsure = player wins), death retry in 2 s
//   (+1 heart after 2 deaths, max +2), victory card with copy button
// lib/boss/audio.ts (audio owner)
//   bossMusic(phase: 1 | 2 | 3 | "off"): void; sfx(e: FightEvent): void; forgeNote(i: number): void   never throws
// lib/boss/intro/Intro.tsx (intro owner) default export
//   props { setup: FightSetup; tasks: { title: string; done: boolean }[]; food: Pips; strength: Pips; lies: number; short?: boolean; onDone(): void }

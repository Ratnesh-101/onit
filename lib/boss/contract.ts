// THE YES-MAN: shared contract. All numbers live here. Do not change without the integrator.
// TS rules: explicit .ts imports, erasable syntax only (no enums / parameter properties).
import type { SmileState } from "./smile.ts";

export const YESMAN = true; // flag: when true the finale is this fight; off = current finale

export type Pips = 0 | 1 | 2;
export type Stats = { food: Pips; strength: Pips; focus: Pips };

export type Rarity = "mythical" | "legendary" | "epic" | "rare" | "common" | "broken";

export type WeaponSpec = { name: string; color: string; mult: number; reach: number; power: string };
export const WEAPONS: Record<Rarity, WeaponSpec> = {
  mythical: { name: "DONE.", color: "#fff1b8", mult: 1.3, reach: 1, power: "every 3rd hit fires a wave, dash cuts" },
  legendary: { name: "final_FINAL", color: "#ffc233", mult: 1.2, reach: 1, power: "every 4th hit fires a wave" },
  epic: { name: "Ctrl+S", color: "#a86bff", mult: 1.15, reach: 1, power: "slashed excuses fly back" },
  rare: { name: "Highlighter", color: "#4da6ff", mult: 1.0, reach: 1.15, power: "longer reach" },
  common: { name: "Draft", color: "#9aa0ac", mult: 0.9, reach: 1, power: "none" },
  broken: { name: "Typo", color: "#7a6f6f", mult: 0.9, reach: 1, power: "none" },
};
export const RARITY_ORDER: Rarity[] = ["broken", "common", "rare", "epic", "legendary", "mythical"];

export const HEARTS_BY_FOOD = [3, 4, 5] as const;
export const CHAI_BY_FOOD = [0, 1, 2] as const;
export const DAMAGE_BY_STRENGTH = [1.4, 1.6, 1.8] as const;
export const WARN_BY_FOCUS = [0.45, 0.65, 0.90] as const; // seconds
export const PIP_COST = { food: 30, strength: 45, focus: 45 } as const; // game minutes of work

export const ARENA = { w: 960, h: 540, floorY: 430, platforms: [] as { x: number; y: number; w: number; h: number }[] }; // no platform art: floor only
export const HZ = 60;
export const P = {
  w: 34, h: 64, duckH: 58,
  run: 260, jumpV: -680, gravity: 1800, jumpCut: 0.45, // ~128 px full jump, clears the 120 px platforms
  coyote: 0.1, buffer: 0.12,
  dashDist: 160, dashTime: 0.18, dashCooldown: 0.6, // invincible while dashing
  slashReach: 70, slashEvery: 0.40, slashActive: 0.1,
  hitStop: 0.06, iframes: 1.0, chaiTime: 0.8,
  waveDamage: 2, reflectDamage: 2, dashCutDamage: 2, minHitDamage: 1.3,
};
export const BOSS = {
  w: 110, h: 300,
  baseHp: 250, hpPerLie: 20, maxLies: 3,
  hpByWeapon: {
    mythical: 130,
    legendary: 100,
    epic: 60,
    rare: 60,
    common: 0,
    broken: 0,
  } as Record<Rarity, number>,
  truthAt: [0.6, 0.25], notifyBelow: 0.6, replyAllBelow: 0.25,
  truthSeconds: 25, truthDamage: 8, excuseHeal: 4, punishWindow: 1.2,
};

// Two health bars (BOSS_FLAGS.TWO_BARS). boss.hp / boss.maxHp are always "the bar on screen".
export const TWO = {
  hp: 1.12, // the total is this much more than the single-bar fight's, to hold the average fight above 100 s
  bar1: 0.45, // bar 1 = this share of the total, bar 2 the rest
  hearts: 3, // bar 2 starts with at least this many hearts (never above the maximum)
  accepted: 0.85, // bar 2 refill after an accepted truth (excuse or timeout: 1)
  break2At: 0.4, // truth break 2, share of bar 2
  slowS: 0.3, slowScale: 0.3, // slow motion before truth break 1
  beats: { silence: 0, phone: 0.7, typed: 1.4, refill: 1.8, line: 2.6, resume: 3.0 }, // seconds after the verdict
  retryS: 1.2, // whole sequence when setup.seenBreak (beat times scale with it)
} as const;
export type BreakBeat = keyof typeof TWO.beats;

// Final attack "ON IT" (BOSS_FLAGS.ULTIMATE), when bar 2 reaches 0. Times in seconds.
export const ULT = {
  stopS: 2.0, chargeS: 2.5, walkMinS: 0.6, x: 480, // the player walks here
  throwS: 1.2, thuds: [0.3, 0.7], flashAt: 1.1, // inside one throw; contact at throwS
  perfect: 0.10, perfectAssist: 0.15, normal: 0.20, // J this long before contact
  assistAfter: 2, anyAfter: 4, // failed throws
  freeze: 0.2, backS: 0.5, againS: 1.0, hearts: 3, maxQuotes: 6,
} as const;

export const CHECKPOINT_TEXT = "He remembers. So do you.";

export type Attack = "thumb" | "excuses" | "deadline" | "notify" | "replyall";

export type LieCase = {
  id: string; personId: "iyer" | "kavya" | "arjun"; quote: string;
  question: string; // "You said 'I'm in class rn'. Where were you?"
  fact: string; // logged fact, e.g. "1:50 PM: you were at the Cafe"
};

export type FightSetup = {
  basic?: boolean /* basic attacks only (the story) */;
  stats: Stats; weapon: Rarity; lies: LieCase[]; cracks: number;
  chaiBonus: number /* extra hearts after deaths, max 2 */; seed: number;
  bossHp?: number /* overrides the boss max HP */; restartTruthDone?: number /* checkpoint: truth breaks already passed */;
  deaths?: number /* prior deaths in this fight, for Section 6 pacing */;
  firstFight?: boolean /* true on first fight ever, for Section 6 slow excuse + hint */;
  reducedMotion?: boolean /* disables freeze, zoom, and shake */;
  bar?: 1 | 2 /* two bars: start in this bar (checkpoint / preview) */;
  bar2Frac?: number /* bar 2 refill earned at truth break 1 */;
  startHp?: number /* testing (&hp=5): starting health of the current bar, maximum unchanged */;
  seenBreak?: boolean /* this player has watched the break: cut it to TWO.retryS */;
  atUltimate?: boolean /* restart at the final attack (no charge scene) */;
  ultMisses?: number /* failed throws carried over a death */;
};

export type Rect = { x: number; y: number; w: number; h: number };

export type Player = {
  x: number; y: number; vx: number; vy: number; // x,y = feet centre
  face: 1 | -1; grounded: boolean; duck: boolean; coyote: number; buffer: number;
  dash: number; dashCd: number; slash: number; slashCd: number; slashId: number;
  iframes: number; chaiT: number; parrySafe?: number; hearts: number; maxHearts: number; chai: number; hits: number;
};

// The new attacks. Attack stays the five basic ones: voice and audio are keyed on it.
export type NewAttack = "typing" | "calendar" | "reschedule" | "copy" | "rhythm" | "delegate"; // last two: bar 2 only
export type BossAttack = Attack | NewAttack;

// A hazard that is spawned later in the same attack: after the listed hazards have gone past, then t seconds.
export type Pending = { what: "slam" | "copy2" | "beat" | "boss" | "clone"; t: number; after: number[]; text?: string; from?: 1 | -1; lane?: "high" | "low" };

export type Hazard = {
  id: number; kind: "shockwave" | "excuse" | "hand" | "column" | "slam" | "slot";
  turn?: { at: number; vx: number; warn: number }; // on reaching x = at: warn again (harmless, visible), then go at vx
  lock?: number; // a sliding slam marker: it follows the player until warn drops to this
  shake?: number; // the marker shakes once warn drops to this
  wave?: number; // notify: which wave of columns
  rect: Rect; vx: number; vy: number;
  warn: number; // seconds left of warning; harmless while > 0
  life: number; text?: string; reflected?: boolean; slashable?: boolean;
  hitBy?: number; // last slashId that touched it
  soft?: boolean; // tutorial: this one cannot hurt
  parryDamage?: number; // boss damage on landing when reversed by parry.ts
  signalEmitted?: boolean;
  redWarnEmitted?: boolean;
};

export type Wave = { rect: Rect; vx: number; life: number; hit: boolean };

export type Boss = {
  x: number; y: number; face: 1 | -1; hp: number; maxHp: number;
  attack: BossAttack | null; phase: "idle" | "warn" | "act" | "recover" | "staggered" | "kneel"
    | "down" /* bar 1 gone: kneeling, cannot be hurt; NOT "kneel" (a slash there wins) */
    | "ult" /* final attack; see Fight.ult */;
  t: number; history: BossAttack[]; truthDone: number; hitBy: number;
  variant?: string; past?: string[] /* "attack:variant", newest last */; warn?: number /* this attack's warning, seconds */;
  pulses?: number; pending?: Pending[]; chain?: boolean; // chain: a second attack follows this one
  bar?: 1 | 2; total?: number /* both bars together */;
  refill?: number /* bar 2 refill earned at truth break 1 */; ultMisses?: number /* failed throws of the final attack */;
};

export type Down = { stage: "slow" | "truth" | "beats"; t: number; len: number /* length of the beats */; beat: number };
export type Ultimate = {
  stage: "stop" | "charge" | "walk" | "throw" | "again" | "back";
  t: number; // seconds in this stage; throw: the "ON IT" is at fromX + (toX - fromX) * t / ULT.throwS
  throwNo: number; misses: number; pressed: boolean /* J already used this throw */;
  quotes: string[]; fromX: number; toX: number;
  window: number; // this throw's perfect window before contact
  result?: "normal" /* pressed in the normal window: lands at contact for one heart */
};
/** Delegate: a see-through copy of him. It cannot be hurt. Gone when Fight.clone is undefined. */
export type Clone = { x: number; face: 1 | -1; throws: number /* attacks left */; t: number /* age */ };

export type FightMode = "fight" | "truth" | "won" | "dead";

export type FightEvent =
  | { type: "jump" | "dash" | "slash" | "hit" | "hurt" | "chai" | "wave" | "reflect" | "win" | "death" }
  | { type: "warn"; attack: BossAttack }
  | { type: "truth"; caseIndex: number }
  | { type: "shatter"; quote: string }
  | { type: "parry"; outcome: "parry" | "perfect"; x: number; y: number; late: boolean }
  | { type: "parrySignal"; x: number; y: number }
  | { type: "redWarn"; x: number; y: number }
  | { type: "smileCrack" }
  | { type: "break" } // bar 1 is gone: slow motion, music drops
  | { type: "beat"; beat: BreakBeat } // after the verdict; "refill" = bar 2 is now on screen, "line" = voice phase-60
  | { type: "dull" } // a hit that does nothing (break, final attack)
  | { type: "clone"; what: "in" | "throw" | "out" }
  | { type: "ult"; beat: "stop" | "charge" | "walk" | "throw" | "thud" | "flash" | "receipt" | "normal" | "miss" | "shatter" };

export type HurtRecord = { at: number; hazard: Hazard; x: number; face: 1 | -1 };

export type Fight = {
  setup: FightSetup; mode: FightMode; time: number; freeze: number; rng: number; nextId: number;
  player: Player; boss: Boss; hazards: Hazard[]; waves: Wave[]; events: FightEvent[];
  truthIndex: number; // which lie case the current truth break asks about; -1 = "no lies left, say no"
  coach?: { hold: boolean; next: LessonAttack | null }; // tutorial (coach.ts): wait, or set up this lesson
  smile?: SmileState;
  lastJAt?: number;
  parryStreak?: number;
  cornerTime?: number;
  cornerSide?: -1 | 0 | 1;
  lastHurt?: HurtRecord;
  firstExcuseDone?: boolean;
  firstExcuseRepeated?: boolean;
  down?: Down;
  ult?: Ultimate;
  clone?: Clone;
  carry?: FightEvent[]; // raised between steps (a truth verdict); the next step reports them
  met?: BossAttack[]; // bar 2 attacks already shown once (the first one warns longer)
};

// slash a text, duck the hand, step away from the slam, jump the wave, parry a text/wave
export type LessonAttack = "text" | "duck" | "away" | "jump" | "parry";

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

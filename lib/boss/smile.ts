/**
 * lib/boss/smile.ts — Section 4: the SMILE bar (pure simulation, no IO/rendering).
 *
 * The SMILE bar sits above the boss HP bar. It gains from perfect parries (20),
 * parries (10), reversed hits (10) and slashes (2), and drains slowly after 4s
 * without any smile event. When it fills, the smile cracks and drops for 3s:
 * the boss takes 1.5x damage while cracked, then the bar resets and every later
 * fill needs 25% more (100 -> 125 -> 156.25 -> ...). The bar is never simulated
 * during the truth break or the ending. The cracked presentation reuses the
 * stagger art and lives outside this module.
 */

import type { Boss, FightMode } from "./contract.ts";

/** Smile gain per event kind. */
export const SMILE_GAIN = {
  perfect: 20,
  parry: 10,
  reversedHit: 10,
  slash: 1,
} as const;

/** Kinds of events that feed the SMILE bar. */
export type SmileEvent = keyof typeof SMILE_GAIN;

/** Fill target of the first cycle; later cycles scale by SMILE_ESCALATION. */
export const SMILE_BASE_MAX = 100;

/** Each break raises the next fill requirement by 25% (100 -> 125 -> 156.25 -> ...). */
export const SMILE_ESCALATION = 1.25;

/** Seconds without any smile event before the bar starts draining. */
export const SMILE_DRAIN_DELAY = 4.0;

/** Idle drain speed in units per second once the delay has elapsed. */
export const SMILE_DRAIN_RATE = 6;

/** Seconds the cracked smile stays dropped before resetting. */
export const SMILE_CRACK_DURATION = 2.0;

/** Damage multiplier the boss takes while the smile is cracked. */
export const SMILE_DAMAGE_MULT = 1.25;

/** SMILE bar state; all updates are pure (replace, never mutate). */
export interface SmileState {
  /** Current fill, always within 0..max. */
  value: number;
  /** Fill required to trigger the next crack. */
  max: number;
  /** Completed cracks so far; drives max escalation. */
  breaks: number;
  /** Seconds since the last smile event; drives the idle drain. */
  idleTime: number;
  /** Remaining crack time; > 0 while the smile is cracked. */
  crackTimer: number;
}

/** Initial state: empty bar, first crack at 100, no breaks or timers. */
export function createSmile(): SmileState {
  return { value: 0, max: SMILE_BASE_MAX, breaks: 0, idleTime: 0, crackTimer: 0 };
}

/**
 * Whether the SMILE bar is simulated right now. Inactive during the truth
 * break (any mode other than 'fight', which covers 'truth' | 'won' | 'dead')
 * and once the boss kneels for the ending.
 */
export function isSmileActive(mode: FightMode, bossPhase: Boss["phase"]): boolean {
  return mode === "fight" && bossPhase !== "kneel" && bossPhase !== "down" && bossPhase !== "ult";
}

/**
 * Adds the gain for one smile event and resets the idle timer. No-op while the
 * bar is inactive or already cracked. Reaching max triggers the 3s crack
 * (value clamps to max instead of overflowing). Pure: returns the new state
 * plus whether the crack just triggered.
 */
export function addSmile(
  state: SmileState,
  event: SmileEvent,
  active: boolean = true,
): { state: SmileState; cracked: boolean } {
  if (!active || state.crackTimer > 0) {
    return { state, cracked: false };
  }
  const value = state.value + SMILE_GAIN[event];
  if (value >= state.max) {
    return {
      state: { ...state, value: state.max, idleTime: 0, crackTimer: SMILE_CRACK_DURATION },
      cracked: true,
    };
  }
  return { state: { ...state, value, idleTime: 0 }, cracked: false };
}

/**
 * Advances the bar by `dt` seconds; pauses entirely while inactive. While
 * cracked, only the crack timer ticks down; when it runs out the bar resets
 * (value 0, breaks + 1, max = 100 * 1.25^breaks). Otherwise the idle timer
 * accrues and, past SMILE_DRAIN_DELAY, the bar drains at SMILE_DRAIN_RATE/s.
 * Pure: returns a new state; the input is never mutated.
 */
export function stepSmile(state: SmileState, dt: number, active: boolean = true): SmileState {
  if (!active) {
    return state;
  }
  if (state.crackTimer > 0) {
    const crackTimer = Math.max(0, state.crackTimer - dt);
    if (crackTimer > 0) {
      return { ...state, crackTimer };
    }
    const breaks = state.breaks + 1;
    return {
      ...state,
      crackTimer: 0,
      value: 0,
      idleTime: 0,
      breaks,
      max: SMILE_BASE_MAX * Math.pow(SMILE_ESCALATION, breaks),
    };
  }
  const idleTime = state.idleTime + dt;
  if (idleTime >= SMILE_DRAIN_DELAY) {
    return { ...state, idleTime, value: Math.max(0, state.value - SMILE_DRAIN_RATE * dt) };
  }
  return { ...state, idleTime };
}

/**
 * Damage multiplier applied to the boss: SMILE_DAMAGE_MULT (1.5x) while the
 * bar is active and the smile is cracked, otherwise 1.0.
 */
export function smileDamageMultiplier(state: SmileState, active: boolean = true): number {
  return active && state.crackTimer > 0 ? SMILE_DAMAGE_MULT : 1.0;
}

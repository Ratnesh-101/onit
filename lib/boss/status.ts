// THE YES-MAN: one plain-English line of the fight state, for the status region under the canvas.
// Pure: no clock, no positions, no timers. The text depends only on HP, hearts, the current attack and the
// fight mode, so it changes on real events (an attack starts or ends, a hit, a truth break, the end).
// Dodges follow the geometry in ai.ts and engine.ts: standing body y 366..430, ducked top 372, floor 430.
//   high excuse 280..312 and clock hand bottom 364: a standing or ducked body is clear, a jump is not.
//   low excuse 400..430 and shockwave 374..430: ducking does not help; jump, dash or slash.
import { FLAGS } from "../flags.ts";
import type { BossAttack, Fight } from "./contract.ts";

const ATTACK_TEXT: Record<BossAttack, string> = {
  thumb: "Thumb: step off the spot where you stand, then jump the shockwaves (Space).",
  excuses: "Excuses: do not jump the high one. Jump, dash (K) or slash (J) the low one.",
  deadline: "Clock hand: it sweeps at head height. Do not jump; stand or duck (S).",
  notify: "Columns: stand in the gap between them.",
  replyall: "Reply All: step off the slam, then dash (K) past the shockwave and low excuse. Do not jump the high one.",
  typing: "Typing: wait for the big last pulse, then jump the low wave (Space).",
  calendar: "Calendar: booked slots light up. Walk to a free slot.",
  reschedule: "Reschedule: the marker follows you. When it stops, step off it.",
  copy: "Same excuse: one quote from each side. Stand for the high one, jump or slash the low one.",
  rhythm: "Three quotes: duck (S), duck, then jump. Or press J for each.",
  delegate: "He loops in a copy: one quote from each side in turn. Turn and press J, or jump.",
};

// Variations that change what to do; the others read like the basic attack.
const VARIANT_TEXT: Record<string, string> = {
  "thumb:double": "Double thumb: jump, then move again. The second lands where you are.",
  "thumb:late": "Late thumb: it shakes before it drops. Jump when it falls.",
  "excuses:lowlow": "Two low excuses: jump each one (Space).",
  "excuses:three": "Three excuses: jump the low ones only.",
  "excuses:boomerang": "Boomerang: the low excuse comes back. Jump it twice.",
  "deadline:near": "Clock hand from your side. Do not jump.",
  "deadline:stops": "Clock hand: it stops halfway, then goes on. Do not jump.",
  "notify:waves": "Two waves: stand in the gap, then walk to the next one.",
  "notify:stairs": "Stairs: columns land one by one. Walk away to the free end.",
};

const HINTS: Record<string, string> = {
  "thumb:double": "move again after the first",
  "excuses:boomerang": "it comes back",
  "notify:waves": "then the next gap",
  "notify:stairs": "walk away from them",
  "typing:typing": "jump after the big pulse",
  "calendar:calendar": "stand in a free slot",
  "reschedule:reschedule": "wait for it to lock, then step off",
  "copy:copy": "low: jump. high: stand",
  "rhythm:rhythm": "duck, duck, jump, or J",
  "delegate:delegate": "turn around for the copy",
};

/** A short on-screen hint for an attack the player may not have met, or null. */
export function hintFor(f: Fight): { key: string; text: string } | null {
  const b = f.boss;
  if (!b.attack || !b.variant) return null;
  const key = `${b.attack}:${b.variant}`;
  return HINTS[key] ? { key, text: HINTS[key] } : null;
}

function action(f: Fight): string {
  const b = f.boss;
  if (f.mode === "won") return "You won. The boss is beaten.";
  if (f.mode === "dead") return "You are out of hearts.";
  if (f.mode === "truth") return f.truthIndex < 0 ? "Truth break: type a no." : "Truth break: type what really happened.";
  if (b.phase === "ult") return "Final attack: press J when it reaches you";
  if (b.phase === "down") return b.bar === 2 ? "He is back. Second bar." : "He is kneeling. Wait.";
  if (b.hp <= 0 || b.phase === "kneel") return "The boss is kneeling. Press J to finish.";
  if (FLAGS.PARRY_ON && f.hazards.some((h) => h.signalEmitted && !h.reflected)) {
    return "Blue flash: press J just before it lands";
  }
  if (b.attack !== null) return VARIANT_TEXT[`${b.attack}:${b.variant}`] ?? ATTACK_TEXT[b.attack];
  return "Open: press J to slash the boss.";
}

export function statusLine(f: Fight): string {
  const b = f.boss;
  const p = f.player;
  return `Boss HP ${Math.ceil(b.hp)} of ${b.maxHp}. Your hearts ${p.hearts} of ${p.maxHearts}. ${action(f)}`;
}

// THE YES-MAN: one plain-English line of the fight state, for the status region under the canvas.
// Pure: no clock, no positions, no timers. The text depends only on HP, hearts, the current attack and the
// fight mode, so it changes on real events (an attack starts or ends, a hit, a truth break, the end).
// Dodges follow the geometry in ai.ts and engine.ts: standing body y 366..430, ducked top 372, floor 430.
//   high excuse 280..312 and clock hand bottom 364: a standing or ducked body is clear, a jump is not.
//   low excuse 400..430 and shockwave 374..430: ducking does not help; jump, dash or slash.
import type { Attack, Fight } from "./contract.ts";

const ATTACK_TEXT: Record<Attack, string> = {
  thumb: "Thumb: step off the spot where you stand, then jump the shockwaves (Space).",
  excuses: "Excuses: do not jump the high one. Jump, dash (K) or slash (J) the low one.",
  deadline: "Clock hand: it sweeps at head height. Do not jump; stand or duck (S).",
  notify: "Columns: stand in the gap between them.",
  replyall: "Reply All: step off the slam, then dash (K) past the shockwave and low excuse. Do not jump the high one.",
};

function action(f: Fight): string {
  const b = f.boss;
  if (f.mode === "won") return "You won. The boss is beaten.";
  if (f.mode === "dead") return "You are out of hearts.";
  if (f.mode === "truth") return f.truthIndex < 0 ? "Truth break: type a no." : "Truth break: type what really happened.";
  if (b.hp <= 0 || b.phase === "kneel") return "The boss is kneeling. Press J to finish.";
  if (b.attack !== null) return ATTACK_TEXT[b.attack];
  return "Open: press J to slash the boss.";
}

export function statusLine(f: Fight): string {
  const b = f.boss;
  const p = f.player;
  return `Boss HP ${Math.ceil(b.hp)} of ${b.maxHp}. Your hearts ${p.hearts} of ${p.maxHearts}. ${action(f)}`;
}

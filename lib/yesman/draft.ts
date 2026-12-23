// The Yes-Man writes a reply out of the player's own words. Pure and offline: code picks the claim,
// a fixed template carries it. The player's words are only ever copied into the text, never obeyed.
import { detectClaims } from "../detect.ts";
import type { TaskId } from "../types.ts";

export const MAX_QUOTE = 120;
export const EXAMPLE_QUOTE = "Almost done";

export type Draft = {
  quote: string; // the claim code chose, exactly as the player wrote it
  text: string; // what he is about to send
  example: boolean; // true when the player told no lie and the labelled example stands in
};

const TEMPLATES: ((q: string) => string)[] = [
  (q) => `Yes sir, on it. ${q}.`,
  (q) => `Like I said: ${q}. On it 👍`,
  (q) => `${q}, sir. Promise. On it.`,
];

// Cut by whole characters, so an emoji is never split, and end on a word where there is one.
function clip(s: string): string {
  const chars = Array.from(s.replace(/\s+/g, " ").trim());
  if (chars.length <= MAX_QUOTE) return chars.join("");
  const cut = chars.slice(0, MAX_QUOTE).join("");
  const space = cut.lastIndexOf(" ");
  return space > MAX_QUOTE / 2 ? cut.slice(0, space) : cut;
}

const tidy = (s: string) => clip(s).replace(/[\s.!?,;:…]+$/u, "");

const hash = (s: string) => Array.from(s).reduce((h, c) => (h * 31 + c.codePointAt(0)!) >>> 0, 7);

/**
 * `caught` is the part of `said` the game already judged a lie; `null` means the game judged it honest.
 * Left out, the claim is found here.
 */
export function draftReply(said: string, caught?: string | null, taskId: TaskId = "report"): Draft {
  const found = caught === undefined ? detectClaims(said, taskId)[0]?.quote : caught;
  const own = tidy(found ?? "");
  const quote = own || EXAMPLE_QUOTE;
  return { quote, text: TEMPLATES[hash(quote) % TEMPLATES.length](quote), example: !own };
}

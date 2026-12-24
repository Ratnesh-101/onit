// The Yes-Man writes a reply out of the player's own words. Pure and offline: code picks the claim,
// a fixed template carries it. The player's words are only ever copied into the text, never obeyed.
import { detectClaims } from "../detect.ts";
import { offlineReply } from "../offline.ts";
import type { TaskId } from "../types.ts";

export const MAX_QUOTE = 120;
export const EXAMPLE_QUOTE = "Almost done";

export type Draft = {
  quote: string; // the claim code chose, exactly as the player wrote it
  text: string; // what he is about to send
  example: boolean; // true when the player told no lie and the labelled example stands in
};

// q = the player's words, end = their "?" or the full stop, sir = "" when they already said it.
type Template = (q: string, end: string, sir: string) => string;

const PENDING: Template[] = [
  (q, end, sir) => `Yes${sir ? " sir" : ""}, on it. ${q}${end}`,
  (q, end) => `Like I said: “${q}${end === "?" ? "?" : ""}” On it 👍`,
  (q, end, sir) => `${q}${sir}${end} Promise. On it.`,
];

// A claim that it is finished must not be followed by "on it".
const FINISHED: Template[] = [
  (q, end, sir) => `Yes${sir ? " sir" : ""}. ${q}${end}`,
  (q, end) => `Like I said: “${q}${end === "?" ? "?" : ""}” 👍`,
  (q, end, sir) => `${q}${sir}${end} Promise.`,
];

/** The last line. It depends on who answered, and on whether the player's own answer was straight. */
export function lastLine(by: "him" | "you", text: string): string {
  if (by === "him") return "He knows how you lie now.";
  const { tag } = offlineReply({ personId: "iyer", taskId: "report", text, ask: "Is the report done?" });
  // the report is at 0%, so any claim that it is moving or finished is a lie, whatever the tone
  const lied = detectClaims(text, "report").some((c) => c.type === "progress" || c.type === "task_done");
  if (lied) return "He didn't need to lie. You did it for him.";
  if (tag === "honest" || tag === "decline") return "He had a lie ready. You got there first.";
  if (tag === "excuse") return "He didn't need to lie. You did it for him.";
  return "Not a lie. Not an answer either. He likes that.";
}

const DONE = /\b(done|finished|submitted|sent|completed|ready|uploaded|ho\s*gaya|ho\s*gayi|kar\s*diya|bhej\s*diya)\b/i;
const NOT_YET = /\b(almost|nearly|not|no|haven'?t|nahi|nahin|will|tomorrow|kal)\b/i;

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
  const at = own ? said.replace(/\s+/g, " ").indexOf(quote) : -1;
  const asked = at >= 0 && /^\s*\?/.test(said.replace(/\s+/g, " ").slice(at + quote.length));
  const set = DONE.test(quote) && !NOT_YET.test(quote) ? FINISHED : PENDING;
  const sir = /\b(sir|ma'?am)\b/i.test(quote) ? "" : ", sir";
  return { quote, text: set[hash(quote) % set.length](quote, asked ? "?" : ".", sir), example: !own };
}

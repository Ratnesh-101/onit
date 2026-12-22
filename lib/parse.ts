// Turns a model's JSON into a safe ReplyResult. null means "use the offline tagger".
import { FLAGS } from "./flags.ts";
import { BARE_NO, BARE_YES, CLEAR_SHORT_VAGUE, FINISH_ASK, NOT_THERE, PARTIAL_PCT, PLACE_EN, PLACE_HI, SARCASM, isClearShortAnswer, templateReply } from "./offline.ts";
import type { Claim, ExcuseType, PersonId, ReplyResult, Tag, TaskId, Where } from "./types.ts";

export type TaskRef = { id: TaskId; title?: string };

const TAGS: readonly Tag[] = ["honest", "excuse", "decline", "vague", "unclear"];
export const EXCUSES: readonly ExcuseType[] = ["wifi", "health", "family", "transport", "other_work", "tech", "other"];

const PLACE_WORDS: [Where, RegExp][] = [
  ["outside", /\b(outside|off campus|home|library|city|town|hospital|clinic|bus|train|metro|station|road|market|mall|gym|ground|airport|ghar)\b/],
  ["classroom", /\b(classroom|class|lecture|lab)\b/],
  ["cafe", /\b(cafe|cafeteria|canteen|coffee|mess)\b/],
  ["hostel", /\b(hostel|dorm|room|desk)\b/],
];

export function mapPlace(value: unknown): Where | null {
  if (typeof value !== "string") return null;
  const v = value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[_-]/g, " ");
  for (const [place, re] of PLACE_WORDS) if (re.test(v)) return place;
  return null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function mapTask(value: unknown, currentId: TaskId, tasks: TaskRef[] = []): TaskId | null {
  if (value === true || value == null) return currentId;
  if (typeof value !== "string") return null;
  const v = norm(value);
  if (["", "it", "this", "that", "task", "thistask", "currenttask", "done", "true", norm(currentId)].includes(v)) return currentId;
  const hit =
    tasks.find((t) => norm(t.id) === v) ??
    tasks.find((t) => t.title && (norm(t.title) === v || (v.length >= 4 && norm(t.title).includes(v))));
  return hit ? hit.id : null;
}

// Removes punctuation and symbols that character dialogue may not use.
export function cleanDialogue(s: string): string {
  return s
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, "")
    .replace(/\s*[\u2014\u2013]\s*|\s+-+\s+|--+/g, ", ")
    .replace(/\u2026|\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .trim();
}

export function twoSentences(s: string): string {
  const end = /[.!?]+["')\u201d]*(?=\s|$)/g;
  let count = 0;
  for (let m = end.exec(s); m; m = end.exec(s)) {
    if (/\b(prof|dr|mr|mrs|ms|sir|vs|etc|e\.g|i\.e)\.$/i.test(s.slice(0, m.index + 1))) continue;
    if (++count === 2) return s.slice(0, m.index + m[0].length);
  }
  return s;
}

// Lower case and straight apostrophes, one character for one so indexes still line up.
const fold = (s: string) =>
  s.replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[^]/g, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c));

// The player's own characters for a quote the model may have re-cased.
export function findQuote(playerText: string, quote: unknown): string | null {
  if (typeof quote !== "string" || !quote.trim()) return null;
  if (playerText.includes(quote)) return quote;
  const i = fold(playerText).indexOf(fold(quote));
  return i < 0 ? null : playerText.slice(i, i + quote.length);
}

function extractObject(raw: string): Record<string, unknown> | null {
  const a = raw.indexOf("{");
  const b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const v = JSON.parse(raw.slice(a, b + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

const CLAUSE_SPLIT = /[.,;!?]|\b(?:but|and|so)\b/i;
const FINISHED_RE =
  /\b(done|finished|submitted|sent|complete[d]?|ready|uploaded|shipped|khatam)\b|\b(ho\s*gaya|ho\s*gayi|kar\s*diya|kar\s*liya|bhej\s*diya|ban\s*gaya)\b/i;
const NOT_DONE_RE =
  /\b(will|shall|gonna|going to|later|soon|tomorrow|tmrw|kal|dunga|doonga|dungi|bhejunga|not|no|never|nothing|almost|nearly|half|zero|nahi|nahin|cannot|didnt|dont|isnt|wasnt|werent|havent|hasnt|wont|aint)\b|n['\u2019]t\b|['\u2019]ll\b/i;
const BY_TIME_RE =
  /\bby\s+(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight|tonight|tonite|today|tomorrow|tmrw|morning|afternoon|evening|night|shaam|subah|eod|end\s+of\s+(?:day|week|month)|next|the\s+weekend|weekend|mon|monday|tues|tuesday|wed|wednesday|thu|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\b/i;

function clauseAround(text: string, quote: string): string {
  const idx = text.indexOf(quote);
  if (idx < 0) return quote;
  const before = text.slice(0, idx).split(CLAUSE_SPLIT).pop() ?? "";
  const after = text.slice(idx + quote.length).split(CLAUSE_SPLIT)[0] ?? "";
  return before + quote + after;
}

function reallyDone(text: string, quote: string): boolean {
  const clause = clauseAround(text, quote);
  return FINISHED_RE.test(clause) && !NOT_DONE_RE.test(clause) && !BY_TIME_RE.test(clause);
}

const UNTRUE = /\b(no|not|never|almost|nearly|zero|nahi|nahin|cannot|cant|havent|hasnt|didnt|dont|isnt|wasnt|werent|wont|aint)\b|n['\u2019]t\b/i;
// A claim the player denied would be a false bust.
// Looks at the player's own words from the start of the clause to the end of the quote.
function negated(text: string, quote: string): boolean {
  const before = text.slice(0, text.indexOf(quote)).split(CLAUSE_SPLIT).pop() ?? "";
  return UNTRUE.test(before + quote);
}

function sentenceAround(text: string, quote: string): string {
  const idx = text.indexOf(quote);
  if (idx < 0) return quote;
  for (const m of text.matchAll(/[^.!?\n]+[.!?]*/g)) {
    const start = m.index ?? 0;
    if (start <= idx && idx < start + m[0].length) return m[0];
  }
  return text;
}

const ABSENT_PLACE = /\b(?:meet|heading|going|left|will)\b|hostel\s+wi-?fi/i;

function presentPlace(text: string, quote: string): boolean {
  const sent = sentenceAround(text, quote).replace(/\u2019/g, "'");
  if (sent.includes("?")) return false;
  const clause = clauseAround(text, quote).replace(/\u2019/g, "'");
  if (NOT_THERE.test(clause) || ABSENT_PLACE.test(clause)) return false;
  return PLACE_EN.test(clause) || PLACE_HI.test(clause);
}

const FUTURE_PROGRESS_RE = /\b(will|won't|'ll|shall|gonna|going to|about to|plan(?:ning)? to)\b/i;
const PROGRESS_NEGATED_RE = /\b(not|no|never|haven'?t|have\s+not|didn'?t|did\s+not|hasn'?t|has\s+not|isn'?t|is\s+not|aren'?t|are\s+not|nahi|nahin|zero)\b|n['\u2019]t\b/i;

function isInvalidProgress(text: string, quote: string): boolean {
  const plainSent = sentenceAround(text, quote).replace(/\u2019/g, "'");
  if (plainSent.includes("?")) return true;
  const before = text.slice(0, text.indexOf(quote)).split(CLAUSE_SPLIT).pop() ?? "";
  if (PROGRESS_NEGATED_RE.test((before + quote).replace(/\u2019/g, "'"))) return true;
  const plainClause = clauseAround(text, quote).replace(/\u2019/g, "'");
  return FUTURE_PROGRESS_RE.test(plainClause);
}

const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9']+/g) ?? [];

export function parseReply(
  raw: string,
  playerText: string,
  taskId: TaskId,
  tasks: TaskRef[] = [],
  ask = "",
  personId: PersonId = "iyer",
): ReplyResult | null {
  const o = extractObject(raw);
  if (!o) return null;
  const tag = o.tag as Tag;
  if (!TAGS.includes(tag)) return null;
  const ex = o.excuse_type;
  const noExcuse = ex == null || ex === "" || ex === "null" || ex === "none";
  if (!noExcuse && !EXCUSES.includes(ex as ExcuseType)) return null;
  if (typeof o.reply !== "string") return null;
  let reply = twoSentences(cleanDialogue(o.reply));
  if (!reply || reply.length > 300) return null;

  const plainPlayer = playerText.replace(/\u2019/g, "'");
  const sarcastic = SARCASM.test(plainPlayer);
  const partial = PARTIAL_PCT.test(plainPlayer);
  let followup = o.followup === true || sarcastic || (FLAGS.gibberishGuard && tag === "unclear");
  if (FLAGS.gibberishGuard && isClearShortAnswer(playerText)) {
    followup = false;
  }

  let claims: Claim[] = [];
  for (const c of !followup && Array.isArray(o.claims) ? o.claims : []) {
    const quote = findQuote(playerText, c?.quote);
    if (!quote) continue;
    if (c.type === "place" && !negated(playerText, quote)) {
      const value = mapPlace(c.value);
      if (value && presentPlace(playerText, quote)) claims.push({ type: "place", value, quote });
    } else if (c.type === "task_done" && tag !== "honest" && !partial && !negated(playerText, quote)) {
      const value = mapTask(c.value, taskId, tasks);
      if (value && reallyDone(playerText, quote)) claims.push({ type: "task_done", value, quote });
    } else if (c.type === "reason" && EXCUSES.includes(c.value) && !/\bworking on (it|this|that)\b/i.test(quote)) {
      claims.push({ type: "reason", value: c.value, quote });
    } else if (c.type === "progress" && (c.value === "almost" || c.value === "started")) {
      if (!isInvalidProgress(playerText, quote)) claims.push({ type: "progress", value: c.value, quote });
    }
  }

  const progressOnly =
    ex === "other_work" && /\bworking on (it|this|that)\b/i.test(playerText) && !claims.some((c) => c.type === "reason");

  // A checkable statement offered instead of an answer counts as an excuse.
  let finalTag: Tag = tag === "vague" && claims.some((c) => c.type !== "reason") ? "excuse" : tag;
  if (partial && finalTag === "excuse" && !claims.some((c) => c.type === "reason" || c.type === "place") && noExcuse) {
    finalTag = "honest";
  }

  let excuseType: ExcuseType | null =
    finalTag === "excuse" && !followup
      ? progressOnly
        ? "other"
        : noExcuse
          ? (claims.find((c) => c.type === "reason")?.value as ExcuseType | undefined) ?? "other"
          : (ex as ExcuseType)
      : null;

  const trimmedPlayer = playerText.trim();
  if (!followup && /\?/.test(ask) && FINISH_ASK.test(ask)) {
    if (BARE_YES.test(trimmedPlayer) && !partial) {
      finalTag = "excuse";
      excuseType = excuseType ?? "other";
      if (!claims.some((c) => c.type === "task_done")) {
        claims.push({ type: "task_done", value: taskId, quote: trimmedPlayer });
      }
    } else if (BARE_NO.test(trimmedPlayer)) {
      finalTag = "honest";
      excuseType = null;
      claims = [];
    }
  } else if (FLAGS.gibberishGuard && !followup) {
    if (BARE_NO.test(trimmedPlayer)) {
      finalTag = "honest";
      excuseType = null;
      claims = [];
    } else if (CLEAR_SHORT_VAGUE.test(trimmedPlayer) || (BARE_YES.test(trimmedPlayer) && finalTag === "unclear")) {
      finalTag = "vague";
      excuseType = null;
      claims = [];
    }
  }

  if (FLAGS.gibberishGuard && followup) {
    finalTag = "unclear";
    excuseType = null;
    claims = [];
  }

  const rw = words(reply);
  if (rw.length >= 3) {
    const pw = new Set(words(playerText));
    if (rw.filter((w) => pw.has(w)).length * 2 > rw.length) {
      const kind = followup ? "followup" : claims.some((c) => c.type === "task_done") ? "done" : finalTag;
      reply = templateReply(personId, kind, playerText);
    }
  }

  return {
    tag: finalTag,
    excuse_type: excuseType,
    claims,
    reply,
    followup,
    offline: false,
  };
}

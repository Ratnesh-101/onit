// Turns a model's JSON into a safe ReplyResult. null means "use the offline tagger".
import type { Claim, ExcuseType, ReplyResult, Tag, TaskId, Where } from "./types.ts";

export type TaskRef = { id: TaskId; title?: string };

const TAGS: readonly Tag[] = ["honest", "excuse", "decline", "vague"];
export const EXCUSES: readonly ExcuseType[] = ["wifi", "health", "family", "transport", "other_work", "tech", "other"];

const PLACE_WORDS: [Where, RegExp][] = [
  ["outside", /\b(outside|off campus|home|library|city|town|hospital|clinic|bus|train|metro|station|road|market|mall|gym|ground|airport|ghar)\b/],
  ["classroom", /\b(classroom|class|lecture|lab)\b/],
  ["cafe", /\b(cafe|café|cafeteria|canteen|coffee|mess)\b/],
  ["hostel", /\b(hostel|dorm|room|desk)\b/],
];

export function mapPlace(value: unknown): Where | null {
  if (typeof value !== "string") return null;
  const v = value.toLowerCase().replace(/[_-]/g, " ");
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

export function parseReply(raw: string, playerText: string, taskId: TaskId, tasks: TaskRef[] = []): ReplyResult | null {
  const o = extractObject(raw);
  if (!o) return null;
  const tag = o.tag as Tag;
  if (!TAGS.includes(tag)) return null;
  const ex = o.excuse_type;
  const noExcuse = ex == null || ex === "" || ex === "null" || ex === "none";
  if (!noExcuse && !EXCUSES.includes(ex as ExcuseType)) return null;
  if (typeof o.reply !== "string") return null;
  const reply = twoSentences(cleanDialogue(o.reply));
  if (!reply || reply.length > 300) return null;
  const followup = o.followup === true;

  const claims: Claim[] = [];
  for (const c of !followup && Array.isArray(o.claims) ? o.claims : []) {
    const quote = c?.quote;
    if (typeof quote !== "string" || !quote.trim() || !playerText.includes(quote)) continue;
    if (c.type === "place") {
      const value = mapPlace(c.value);
      if (value) claims.push({ type: "place", value, quote });
    } else if (c.type === "task_done") {
      const value = mapTask(c.value, taskId, tasks);
      if (value) claims.push({ type: "task_done", value, quote });
    } else if (c.type === "reason" && EXCUSES.includes(c.value)) {
      claims.push({ type: "reason", value: c.value, quote });
    }
  }

  return {
    tag,
    excuse_type: tag === "excuse" && !followup ? (noExcuse ? "other" : (ex as ExcuseType)) : null,
    claims,
    reply,
    followup,
    offline: false,
  };
}

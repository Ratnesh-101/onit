import { complete } from "../../../lib/llm.ts";
import { allowReply } from "../../../lib/ratelimit.ts";
import type { LieCase } from "../../../lib/boss/contract.ts";
import { MAX_ANSWER, judgeOffline, judgeSystemPrompt, judgeUserPrompt, parseVerdict } from "../../../lib/boss/judge.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERSONS: readonly string[] = ["iyer", "kavya", "arjun"];
const MAX_FIELD = 300;

function badRequest(): Response {
  return Response.json({ error: "bad request" }, { status: 400 });
}

function clientIp(request: Request): string {
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

const isText = (v: unknown, max = MAX_FIELD): v is string => typeof v === "string" && v.length <= max;

// { lie } when valid, null when the body is malformed.
function parseLie(raw: unknown): { lie: LieCase | null } | null {
  if (raw === null) return { lie: null };
  if (typeof raw !== "object" || raw === null) return null;
  const c = raw as Record<string, unknown>;
  if (!isText(c.id, 80) || typeof c.personId !== "string" || !PERSONS.includes(c.personId)) return null;
  if (!isText(c.quote) || !isText(c.question) || !isText(c.fact)) return null;
  return {
    lie: {
      id: c.id,
      personId: c.personId as LieCase["personId"],
      quote: c.quote,
      question: c.question,
      fact: c.fact,
    },
  };
}

// Judges one answer in a truth break. Always returns {ok, quote, reason, offline}.
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest();
  }
  if (typeof body !== "object" || body === null) return badRequest();
  const { answer, lie: rawLie } = body as { answer?: unknown; lie?: unknown };
  if (typeof answer !== "string" || answer.length > MAX_ANSWER) return badRequest();
  const parsed = parseLie(rawLie);
  if (!parsed) return badRequest();
  const lie = parsed.lie;

  // Nothing typed, or the rate limit is hit: the rules decide at once.
  if (!answer.trim() || !allowReply(clientIp(request))) {
    return Response.json({ ...judgeOffline(answer, lie), offline: true });
  }
  try {
    const out = await complete(judgeSystemPrompt(lie), judgeUserPrompt(answer, lie));
    const verdict = out ? parseVerdict(out.text, answer) : null;
    if (verdict) return Response.json({ ...verdict, offline: false });
  } catch {
    // the rules decide below
  }
  return Response.json({ ...judgeOffline(answer, lie), offline: true });
}

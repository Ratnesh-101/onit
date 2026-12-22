import { complete, logAi } from "../../../lib/llm.ts";
import { allowReply, clientIp, readJsonBody } from "../../../lib/ratelimit.ts";
import type { LieCase } from "../../../lib/boss/contract.ts";
import { MAX_ANSWER, judgeOffline, judgeSystemPrompt, judgeUserPrompt, parseVerdict } from "../../../lib/boss/judge.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERSONS: readonly string[] = ["iyer", "kavya", "arjun"];
const MAX_FIELD = 300;

function badRequest(): Response {
  return Response.json({ error: "bad request" }, { status: 400 });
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
  const rawBody = await readJsonBody(request);
  if (!rawBody.ok) {
    return Response.json(
      { error: rawBody.status === 413 ? "payload too large" : "bad request" },
      { status: rawBody.status },
    );
  }
  const body = rawBody.data;
  if (typeof body !== "object" || body === null) return badRequest();
  const { answer, lie: rawLie } = body as { answer?: unknown; lie?: unknown };
  if (typeof answer !== "string" || answer.length > MAX_ANSWER) return badRequest();
  const parsed = parseLie(rawLie);
  if (!parsed) return badRequest();
  const lie = parsed.lie;

  // Nothing typed, or the rate limit is hit: the rules decide at once.
  const allowed = !answer.trim() || allowReply(clientIp(request));
  if (!allowed) logAi("truth", "none", 0, "rate_limit_ip");
  if (!answer.trim() || !allowed) {
    return Response.json({ ...judgeOffline(answer, lie), offline: true });
  }
  try {
    const out = await complete(judgeSystemPrompt(lie), judgeUserPrompt(answer, lie), "truth", (text) =>
      Boolean(parseVerdict(text, answer)),
    );
    const verdict = out ? parseVerdict(out.text, answer) : null;
    if (verdict) return Response.json({ ...verdict, offline: false });
  } catch {
    // the rules decide below
  }
  return Response.json({ ...judgeOffline(answer, lie), offline: true });
}

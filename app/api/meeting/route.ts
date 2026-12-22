import { PEOPLE } from "../../../lib/content.ts";
import {
  meetingSystemPrompt,
  meetingUserPrompt,
  offlineMeeting,
  parseMeetingResponse,
  type MeetingLie,
} from "../../../lib/finale.ts";
import { complete, logAi } from "../../../lib/llm.ts";
import { allowReply, clientIp, readJsonBody } from "../../../lib/ratelimit.ts";
import type { ExcuseType, PersonId } from "../../../lib/types.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_MESSAGE_LENGTH = 240;
const MAX_BODY_BYTES = 8192; // a full day of long Hindi replies is over the default 4096
const MAX_LIES = 20;
const MAX_LIE_TEXT_LENGTH = 240;
const VALID_EXCUSES = new Set<string>(["wifi", "health", "family", "transport", "other_work", "tech", "other"]);

function badRequest(): Response {
  return Response.json({ error: "bad request" }, { status: 400 });
}

function parseLies(raw: unknown): MeetingLie[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_LIES) return null;

  const lies: MeetingLie[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) return null;
    const entry = item as Record<string, unknown>;
    if (typeof entry.id !== "string" || !/^[\w-]{1,40}$/.test(entry.id)) return null;
    if (typeof entry.personId !== "string" || !Object.hasOwn(PEOPLE, entry.personId)) return null;
    if (typeof entry.text !== "string") return null;
    if (entry.excuseType !== null && entry.excuseType !== undefined) {
      if (typeof entry.excuseType !== "string" || !VALID_EXCUSES.has(entry.excuseType)) return null;
    }

    lies.push({
      id: entry.id,
      personId: entry.personId as PersonId,
      text: entry.text.trim().slice(0, MAX_LIE_TEXT_LENGTH),
      excuseType: (entry.excuseType ?? null) as ExcuseType | null,
    });
  }

  return lies;
}

export async function POST(request: Request): Promise<Response> {
  const rawBody = await readJsonBody(request, MAX_BODY_BYTES);
  if (!rawBody.ok) {
    return Response.json(
      { error: rawBody.status === 413 ? "payload too large" : "bad request" },
      { status: rawBody.status },
    );
  }
  const body = rawBody.data;

  if (typeof body !== "object" || body === null) return badRequest();
  const { message, lies } = body as { message?: unknown; lies?: unknown };

  if (typeof message !== "string" || message.length > MAX_MESSAGE_LENGTH) {
    return badRequest();
  }

  const validatedLies = parseLies(lies);
  if (validatedLies === null) return badRequest();

  if (validatedLies.length === 0) {
    return Response.json({ owned: [], reply: "You're early.", offline: false });
  }

  if (!message.trim()) {
    return Response.json({ owned: [], reply: "Silence says enough.", offline: false });
  }

  if (!allowReply(clientIp(request))) {
    logAi("meeting", "none", 0, "rate_limit_ip");
    return Response.json(offlineMeeting(message, validatedLies));
  }

  try {
    // Keep player-supplied lie text inside <data>...</data> in the user prompt only.
    const maskedLies = validatedLies.map((l) => ({ ...l, text: "(see <data>)" }));
    const out = await complete(meetingSystemPrompt(maskedLies), meetingUserPrompt(message, validatedLies), "meeting", (text) =>
      Boolean(parseMeetingResponse(text, message, validatedLies)),
    );
    if (out) {
      const parsed = parseMeetingResponse(out.text, message, validatedLies);
      if (parsed) {
        return Response.json({ ...parsed, offline: false });
      }
    }
  } catch {
    // Fall through to offline matcher.
  }

  return Response.json(offlineMeeting(message, validatedLies));
}

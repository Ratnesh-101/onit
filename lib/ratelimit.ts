// Fixed window limiter, in memory (per server instance).
export function createRateLimiter(limit = 30, windowMs = 60_000, maxKeys = 5000) {
  const hits = new Map<string, { start: number; count: number }>();
  return function allow(key: string, now: number = Date.now()): boolean {
    const e = hits.get(key);
    if (!e || now - e.start >= windowMs) {
      if (!e && hits.size >= maxKeys) {
        for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
        if (hits.size >= maxKeys) hits.delete(hits.keys().next().value as string);
      }
      hits.set(key, { start: now, count: 1 });
      return true;
    }
    e.count++;
    return e.count <= limit;
  };
}

export const allowReply = createRateLimiter(30, 60_000);
export const allowBanter = createRateLimiter(20, 60_000);

function firstForwardedIp(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const ip = part.trim();
    if (ip) return ip;
  }
  return null;
}

/**
 * Best-effort client IP for rate limiting.
 * Order: x-vercel-forwarded-for -> x-real-ip -> x-forwarded-for -> "unknown".
 */
export function clientIp(request: Request): string {
  const h = request.headers;
  return (
    firstForwardedIp(h.get("x-vercel-forwarded-for")) ??
    (h.get("x-real-ip")?.trim() || null) ??
    firstForwardedIp(h.get("x-forwarded-for")) ??
    "unknown"
  );
}

export type ReadJsonBodyResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413 };

/**
 * Reads and parses a JSON request body with a hard byte limit before JSON.parse.
 */
export async function readJsonBody(request: Request, maxBytes = 4096): Promise<ReadJsonBodyResult> {
  const rawLen = request.headers.get("content-length");
  if (rawLen !== null) {
    const declared = Number(rawLen);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, status: 413 };
    }
  }

  let text: string;
  if (request.body) {
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let decoded = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            // ignore cancel errors
          }
          return { ok: false, status: 413 };
        }
        decoded += decoder.decode(value, { stream: true });
      }
      decoded += decoder.decode();
      text = decoded;
    } catch {
      return { ok: false, status: 400 };
    }
  } else {
    try {
      text = await request.text();
    } catch {
      return { ok: false, status: 400 };
    }
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      return { ok: false, status: 413 };
    }
  }

  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400 };
  }
}

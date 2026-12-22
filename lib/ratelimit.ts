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

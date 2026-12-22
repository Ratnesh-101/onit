// Server side only. Provider chain: Cerebras, then OpenAI, then Groq, then Gemini.
// Model ids are never written here: each provider's list is fetched and picked from by pattern.

export type Completion = { text: string; provider: string; model: string };

type Provider = {
  name: "cerebras" | "groq" | "openai" | "gemini";
  keyVar: string;
  base: string;
  prefer: RegExp[];
};

const PROVIDER_MS = 4000;
const CHAIN_MS = 8500; // client waits 10 s, so keep headroom for route overhead
const NOT_CHAT = /whisper|tts|speech|audio|guard|safeguard|embed|rerank|image|imagen|veo|live|vision|orpheus|compound|aqa|robotics|computer|research|lyria|nano/i;

const PROVIDERS: Provider[] = [
  {
    name: "cerebras",
    keyVar: "CEREBRAS_API_KEY",
    base: "https://api.cerebras.ai/v1",
    prefer: [/llama.*70b/i, /qwen.*instruct/i, /gpt-oss/i, /llama/i, /qwen/i, /./],
  },
  {
    name: "openai",
    keyVar: "OPENAI_API_KEY",
    base: "https://api.openai.com/v1",
    prefer: [/^gpt-[\d.]+-mini$/i, /^gpt-4o-mini$/i, /^gpt-[\d.]+-nano$/i],
  },
  {
    name: "groq",
    keyVar: "GROQ_API_KEY",
    base: "https://api.groq.com/openai/v1",
    prefer: [/llama.*70b.*versatile/i, /llama.*70b/i, /gpt-oss/i, /llama.*(scout|maverick)/i, /llama/i, /qwen/i, /./],
  },
  {
    name: "gemini",
    keyVar: "GEMINI_API_KEY",
    base: "https://generativelanguage.googleapis.com/v1beta",
    prefer: [
      /^gemini-[\d.]+-flash-lite$/i,
      /^gemini-[\d.]+-flash-lite-preview$/i,
      /^gemini-[\d.]+-flash-preview$/i,
      /^gemini-[\d.]+-flash$/i,
      /flash/i,
      /^gemini/i,
    ],
  },
];

// One line per AI call. Never add player text, model text, headers, URLs or keys to it.
export function logAi(route: string, provider: string, ms: number, outcome: string): void {
  console.log(`[ai] route=${route} provider=${provider} ms=${ms} outcome=${outcome}`);
}

// A short fixed word for why a call failed; error messages are never logged.
function reason(err: unknown, signal: AbortSignal): string {
  if (signal.aborted) return "timeout";
  if (err instanceof HttpError) {
    if (err.status === 429) return err.daily ? "rate_limit_daily" : "rate_limit";
    return err.status === 422 ? "bad_json" : `http_${err.status}`;
  }
  if (err instanceof BadAnswer) return err.message;
  return err instanceof SyntaxError ? "bad_json" : "network";
}

class BadAnswer extends Error {}

const listCache = new Map<string, string[]>();
const blockedUntil = new Map<string, number>(); // models that refused a request, so another is picked
const slowUntil = new Map<string, number>(); // providers that used up a full budget: tried last, never skipped

export function pickModel(ids: string[], prefer: RegExp[], skip: (id: string) => boolean = () => false): string | null {
  const usable = ids.filter((id) => !NOT_CHAT.test(id) && !skip(id));
  for (const pattern of prefer) {
    const found = usable.filter((id) => pattern.test(id));
    // highest version first
    if (found.length) return found.sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
  }
  return null;
}

class HttpError extends Error {
  status: number;
  daily: boolean;
  constructor(status: number, daily = false) {
    super(`http ${status}`);
    this.status = status;
    this.daily = daily;
  }
}

// How long to leave a model alone after it failed. 429 is often a per model quota.
function cooldown(err: unknown, signal: AbortSignal): number {
  const minute = 60_000;
  if (signal.aborted) return 2 * minute; // too slow for this game
  if (!refused(err)) return 0;
  if (err.status === 503) return minute;
  if (err.status === 429) return err.daily ? 30 * minute : minute;
  return 60 * minute; // this model cannot serve the request
}

const refused = (err: unknown): err is HttpError =>
  err instanceof HttpError && [400, 403, 404, 429, 503].includes(err.status);

// Worth one more try when no other provider is left: the answer was unusable or the call broke.
function transient(err: unknown): boolean {
  if (err instanceof HttpError) return err.status === 422 || err.status >= 500;
  return !(err instanceof BadAnswer && err.message === "no_model");
}

function headers(p: Provider, key: string): Record<string, string> {
  const auth: Record<string, string> =
    p.name === "gemini" ? { "x-goog-api-key": key } : { authorization: `Bearer ${key}` };
  return { ...auth, "content-type": "application/json" };
}

async function getJson(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    // A failed JSON generation says nothing about the model, so it must not block it.
    throw new HttpError(res.status === 400 && /json/i.test(body) ? 422 : res.status, /per ?day/i.test(body));
  }
  return res.json();
}

async function listModels(p: Provider, key: string, signal: AbortSignal): Promise<string[]> {
  const cached = listCache.get(p.name);
  if (cached) return cached;
  const url = p.name === "gemini" ? `${p.base}/models?pageSize=1000` : `${p.base}/models`;
  const body = await getJson(url, { headers: headers(p, key), signal });
  const ids: string[] =
    p.name === "gemini"
      ? (body.models ?? [])
          .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
          .map((m: any) => String(m.name).replace(/^models\//, ""))
      : (body.data ?? []).filter((m: any) => m.active !== false).map((m: any) => String(m.id));
  if (ids.length) listCache.set(p.name, ids);
  return ids;
}

async function ask(
  p: Provider,
  key: string,
  system: string,
  user: string,
  signal: AbortSignal,
  fullBudget: boolean,
): Promise<Completion> {
  const ids = await listModels(p, key, signal);
  const model = pickModel(ids, p.prefer, (id) => (blockedUntil.get(`${p.name}:${id}`) ?? 0) > Date.now());
  if (!model) throw new BadAnswer("no_model");
  let text: unknown;
  try {
    if (p.name === "gemini") {
      const body = await getJson(`${p.base}/models/${model}:generateContent`, {
        method: "POST",
        headers: headers(p, key),
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.4,
            maxOutputTokens: 2048,
            // Full flash models think for seconds unless asked not to.
            ...(/^gemini-3[\d.]*-flash(?!-lite)/i.test(model) ? { thinkingConfig: { thinkingLevel: "minimal" } } : {}),
          },
        }),
      });
      text = body.candidates?.[0]?.content?.parts?.map((x: any) => (x.thought ? "" : x.text ?? "")).join("");
    } else {
      const body = await getJson(`${p.base}/chat/completions`, {
        method: "POST",
        headers: headers(p, key),
        signal,
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          response_format: { type: "json_object" },
          // OpenAI reasoning models reject temperature; effort none keeps them inside the timeout.
          ...(p.name === "openai" && /^gpt-5/.test(model) ? { reasoning_effort: "none" } : { temperature: 0.4 }),
          max_completion_tokens: 2048,
          ...(/gpt-oss/i.test(model) ? { reasoning_effort: "low" } : {}),
        }),
      });
      text = body.choices?.[0]?.message?.content;
    }
  } catch (err) {
    // A provider that got only the tail of the chain budget was not proven slow.
    const wait = signal.aborted && !fullBudget ? 0 : cooldown(err, signal);
    if (wait) blockedUntil.set(`${p.name}:${model}`, Date.now() + wait);
    throw err;
  }
  if (typeof text !== "string" || !text.includes("{")) throw new BadAnswer("bad_json");
  return { text, provider: p.name, model };
}

const DEFAULT_DAILY_CAP = 500;

export type DailyUsage = {
  day: string;
  count: number;
  cap: number;
};

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function dailyCap(): number {
  const raw = process.env.LLM_DAILY_CAP?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_DAILY_CAP;
  const n = Number(raw);
  return n > 0 && Number.isSafeInteger(n) ? n : DEFAULT_DAILY_CAP;
}

let daily: { day: string; count: number } = { day: utcToday(), count: 0 };

function rollDayIfNeeded(): void {
  const today = utcToday();
  if (daily.day !== today) daily = { day: today, count: 0 };
}

function tryConsumeQuota(): boolean {
  rollDayIfNeeded();
  if (daily.count >= dailyCap()) return false;
  daily.count += 1;
  return true;
}

export function getDailyUsage(): DailyUsage {
  rollDayIfNeeded();
  return { ...daily, cap: dailyCap() };
}

export function resetDailyUsage(day: string = utcToday(), count = 0): void {
  daily = { day, count };
}

// accept: the route's own parser. An answer it refuses moves on to the next provider.
export async function complete(
  system: string,
  user: string,
  route = "other",
  accept: (text: string) => boolean = () => true,
): Promise<Completion | null> {
  const deadline = Date.now() + CHAIN_MS;
  const keyed = PROVIDERS.filter((p) => process.env[p.keyVar]);
  if (keyed.length === 0) {
    logAi(route, "none", 0, "no_key");
    return null;
  }
  if (!tryConsumeQuota()) {
    logAi(route, "none", 0, "daily_cap");
    return null;
  }
  const slow = (p: Provider) => Number((slowUntil.get(p.name) ?? 0) > Date.now());
  keyed.sort((a, b) => slow(a) - slow(b)); // stable, so the usual order holds otherwise
  for (const [i, p] of keyed.entries()) {
    const key = process.env[p.keyVar]!;
    const budget = Math.min(PROVIDER_MS, deadline - Date.now());
    if (budget < 300) break;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), budget);
    const fullBudget = budget >= PROVIDER_MS - 1000;
    // With nothing left to fall back to, a quick refusal may try another model in the same budget.
    const attempts = i === keyed.length - 1 ? 5 : 1;
    try {
      for (let n = 1; ; n++) {
        const start = Date.now();
        try {
          const out = await ask(p, key, system, user, ctl.signal, fullBudget);
          if (!accept(out.text)) throw new BadAnswer("bad_answer");
          logAi(route, p.name, Date.now() - start, "ok");
          return out;
        } catch (err) {
          logAi(route, p.name, Date.now() - start, reason(err, ctl.signal));
          const again = refused(err) ? n < attempts : i === keyed.length - 1 && n < 2 && transient(err);
          if (!again || ctl.signal.aborted) throw err;
        }
      }
    } catch {
      // A hang while listing models counts too: no model gets benched for that.
      if (ctl.signal.aborted && fullBudget) slowUntil.set(p.name, Date.now() + 120_000);
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

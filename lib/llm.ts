// Server side only. Provider chain: Cerebras, then Groq, then Gemini.
// Model ids are never written here: each provider's list is fetched and picked from by pattern.

export type Completion = { text: string; provider: string; model: string };

type Provider = {
  name: "cerebras" | "groq" | "gemini";
  keyVar: string;
  base: string;
  prefer: RegExp[];
};

const PROVIDER_MS = 4000;
const CHAIN_MS = 9000;
const NOT_CHAT = /whisper|tts|speech|audio|guard|safeguard|embed|rerank|image|imagen|veo|live|vision|orpheus|compound|aqa|robotics|computer|research|lyria|nano/i;

const PROVIDERS: Provider[] = [
  {
    name: "cerebras",
    keyVar: "CEREBRAS_API_KEY",
    base: "https://api.cerebras.ai/v1",
    prefer: [/llama.*70b/i, /qwen.*instruct/i, /gpt-oss/i, /llama/i, /qwen/i, /./],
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
    prefer: [/^gemini-[\d.]+-flash-lite$/i, /^gemini-[\d.]+-flash$/i, /flash-lite/i, /flash/i, /^gemini/i],
  },
];

const listCache = new Map<string, string[]>();
const rejected = new Set<string>(); // models that refused a request, so the next call picks another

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
  constructor(status: number) {
    super(`http ${status}`);
    this.status = status;
  }
}

function headers(p: Provider, key: string): Record<string, string> {
  const auth: Record<string, string> =
    p.name === "gemini" ? { "x-goog-api-key": key } : { authorization: `Bearer ${key}` };
  return { ...auth, "content-type": "application/json" };
}

async function getJson(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) throw new HttpError(res.status);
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

async function ask(p: Provider, key: string, system: string, user: string, signal: AbortSignal): Promise<Completion> {
  const ids = await listModels(p, key, signal);
  const model = pickModel(ids, p.prefer, (id) => rejected.has(`${p.name}:${id}`));
  if (!model) throw new Error("no usable model");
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
          generationConfig: { responseMimeType: "application/json", temperature: 0.4, maxOutputTokens: 2048 },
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
          temperature: 0.4,
          max_completion_tokens: 1024,
        }),
      });
      text = body.choices?.[0]?.message?.content;
    }
  } catch (err) {
    if (err instanceof HttpError && [400, 403, 404].includes(err.status)) rejected.add(`${p.name}:${model}`);
    throw err;
  }
  if (typeof text !== "string" || !text.includes("{")) throw new Error("no JSON in answer");
  return { text, provider: p.name, model };
}

export async function complete(system: string, user: string): Promise<Completion | null> {
  const deadline = Date.now() + CHAIN_MS;
  for (const p of PROVIDERS) {
    const key = process.env[p.keyVar];
    if (!key) continue;
    const budget = Math.min(PROVIDER_MS, deadline - Date.now());
    if (budget < 300) break;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), budget);
    try {
      return await ask(p, key, system, user, ctl.signal);
    } catch {
      // move on to the next provider
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

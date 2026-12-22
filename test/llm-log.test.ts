import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { POST as reply } from "../app/api/reply/route.ts";

const KEYS = ["CEREBRAS_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY", "GEMINI_API_KEY"];
const SECRET = "secret-key-value";
const fresh = (tag: string): Promise<typeof import("../lib/llm.ts")> => import(`../lib/llm.ts?log-${tag}`);
const chat = (content: string) => Response.json({ choices: [{ message: { content } }] });
const models = () => Response.json({ data: [{ id: "gpt-4o-mini" }, { id: "gpt-oss-120b" }] });

function stub(t: TestContext, keys: string[], fake: (url: string, init: any) => Promise<Response>): string[] {
  const real = globalThis.fetch;
  for (const k of KEYS) delete process.env[k];
  for (const k of keys) process.env[k] = SECRET;
  globalThis.fetch = fake as typeof fetch;
  const lines: string[] = [];
  t.mock.method(console, "log", (line: unknown) => void lines.push(String(line)));
  t.after(() => {
    globalThis.fetch = real;
    for (const k of KEYS) delete process.env[k];
  });
  return lines;
}

const shape = (lines: string[]) => lines.map((l) => l.replace(/ms=\d+/, "ms=N"));

test("an answer the route cannot parse goes to the next provider, and each call logs one line", async (t) => {
  const good = JSON.stringify({ tag: "vague", excuse_type: null, claims: [], reply: "When?", followup: false });
  const lines = stub(t, ["OPENAI_API_KEY", "GROQ_API_KEY"], async (url) => {
    if (url.endsWith("/models")) return models();
    return chat(url.includes("openai.com") ? '{"tag":"nonsense","reply":"MODELTEXT"}' : good);
  });
  const res = await reply(
    new Request("http://localhost/api/reply", {
      method: "POST",
      headers: { "x-real-ip": "10.9.9.9" },
      body: JSON.stringify({ personId: "iyer", taskId: "report", text: "PLAYERTEXT soon", ask: "Status?" }),
    }),
  );
  assert.equal((await res.json()).provider, "groq");
  assert.deepEqual(shape(lines), [
    "[ai] route=reply provider=openai ms=N outcome=bad_answer",
    "[ai] route=reply provider=groq ms=N outcome=ok",
  ]);
});

test("failure reasons are fixed words, with no error text or key", async (t) => {
  const { complete, resetDailyUsage } = await fresh("reasons");
  const lines = stub(t, ["OPENAI_API_KEY", "GROQ_API_KEY"], async (url) => {
    if (url.endsWith("/models")) return models();
    if (url.includes("openai.com")) return new Response(SECRET, { status: 401 });
    throw new Error(SECRET);
  });
  assert.equal(await complete("s", "u", "truth"), null);
  process.env.LLM_DAILY_CAP = "1";
  t.after(() => void delete process.env.LLM_DAILY_CAP);
  resetDailyUsage(undefined, 1);
  assert.equal(await complete("s", "u", "truth"), null);
  assert.deepEqual(shape(lines), [
    "[ai] route=truth provider=openai ms=N outcome=http_401",
    "[ai] route=truth provider=groq ms=N outcome=network",
    "[ai] route=truth provider=none ms=N outcome=daily_cap",
  ]);
});

test("a provider cut off by the end of the chain budget is not benched for it", async (t) => {
  const { complete } = await fresh("tail");
  let geminiPosts = 0;
  const lines = stub(t, ["CEREBRAS_API_KEY", "GROQ_API_KEY", "GEMINI_API_KEY"], (url, init) => {
    if (url.includes("/models?")) {
      return Promise.resolve(
        Response.json({ models: [{ name: "models/gemini-9-flash-lite", supportedGenerationMethods: ["generateContent"] }] }),
      );
    }
    if (url.endsWith("/models")) return Promise.resolve(models());
    if (url.includes("googleapis")) geminiPosts++;
    return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  });
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  for (let call = 0; call < 2; call++) {
    let done = false;
    const run = complete("s", "u").then(() => (done = true));
    for (let i = 0; i < 100 && !done; i++) {
      t.mock.timers.tick(100);
      await new Promise((r) => setImmediate(r));
    }
    await run;
  }
  // Second call: the first two are benched, so Gemini gets a full budget and was still available.
  assert.equal(geminiPosts, 2);
  assert.match(lines.at(-1)!, /provider=gemini ms=\d+ outcome=timeout/);
});

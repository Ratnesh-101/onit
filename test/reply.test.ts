import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanDialogue, mapPlace, mapTask, parseReply, twoSentences } from "../lib/parse.ts";
import { offlineReply } from "../lib/offline.ts";
import { createRateLimiter } from "../lib/ratelimit.ts";
import { complete, pickModel } from "../lib/llm.ts";
import { makeScript, makeTasks } from "../lib/content.ts";
import { POST } from "../app/api/reply/route.ts";
import type { PersonId, ReplyRequest } from "../lib/types.ts";

const KEYS = ["CEREBRAS_API_KEY", "GROQ_API_KEY", "GEMINI_API_KEY"];
for (const k of KEYS) delete process.env[k];

const TASKS = makeTasks(0, "normal");
const req = (text: string, personId: PersonId = "iyer", taskId = "report"): ReplyRequest => ({
  personId, taskId, text, ask: "Started the report?",
});
const model = (o: object) =>
  JSON.stringify({ tag: "vague", excuse_type: null, claims: [], reply: "Fine.", followup: false, ...o });

test("parse keeps only exact quotes and maps values", () => {
  const text = "I am in the library, already finished the poster";
  const r = parseReply(
    "```json\n" + model({
      claims: [
        { type: "place", value: "Library", quote: "in the library" },
        { type: "place", value: "cafe", quote: "In The Library" },
        { type: "task_done", value: "Fest poster", quote: "already finished the poster" },
        { type: "task_done", value: "laundry", quote: "finished" },
        { type: "mood", value: "x", quote: "I am" },
      ],
    }) + "\n```",
    text, "report", TASKS,
  );
  assert.deepEqual(r?.claims, [
    { type: "place", value: "outside", quote: "in the library" },
    { type: "task_done", value: "poster", quote: "already finished the poster" },
  ]);
  assert.equal(r?.offline, false);
});

test("parse rejects bad output", () => {
  for (const raw of ["", "nope", "[1]", model({ tag: "lie" }), model({ reply: "" }), model({ excuse_type: "dog" })])
    assert.equal(parseReply(raw, "x", "report"), null, raw);
});

test("parse tidies excuse type, follow ups and dialogue", () => {
  assert.equal(parseReply(model({ tag: "excuse" }), "x", "report")?.excuse_type, "other");
  assert.equal(parseReply(model({ tag: "honest", excuse_type: "wifi" }), "x", "report")?.excuse_type, null);
  const f = parseReply(model({ followup: true, claims: [{ type: "reason", value: "wifi", quote: "x" }] }), "x", "report");
  assert.deepEqual(f?.claims, []);
  assert.equal(twoSentences("Prof. Iyer waits. Send it by 9.30 today. Now."), "Prof. Iyer waits. Send it by 9.30 today.");
  assert.equal(twoSentences("No stop here"), "No stop here");
  assert.equal(cleanDialogue("Well \u2014 fine\u2026 \u{1F600}"), "Well, fine.");
  assert.equal(mapPlace("canteen"), "cafe");
  assert.equal(mapPlace("campus"), null);
  assert.equal(mapTask("it", "lab", TASKS), "lab");
});

test("offline tagger", () => {
  const tag = (t: string) => offlineReply(req(t)).tag;
  assert.equal(tag("Honestly, I have not started it yet."), "honest");
  assert.equal(tag("It is not complete yet, sir."), "honest");
  assert.equal(tag("I can't do the playlist, sorry."), "decline");
  assert.equal(tag("On it."), "vague");
  assert.equal(offlineReply(req("hostel wifi is down, sorry")).excuse_type, "wifi");
  assert.equal(offlineReply(req("I have a fever today")).excuse_type, "health");
  assert.equal(tag("I will not do it"), "decline");
});

test("offline claims quote the player exactly", () => {
  for (const t of [
    "I\u2019m at the cafe, the wifi died so wait",
    "Already finished the deck, just polishing.",
    "report ho gaya sir",
    "Sitting in the library because my laptop crashed",
  ]) {
    const r = offlineReply(req(t));
    assert.ok(r.claims.length > 0, t);
    for (const c of r.claims) assert.ok(t.includes(c.quote), `${t} / ${c.quote}`);
  }
  for (const t of ["I haven't finished it", "almost done", "I will get it done", "not at the cafe"])
    assert.deepEqual(offlineReply(req(t)).claims, [], t);
});

test("gibberish asks again", () => {
  const r = offlineReply(req("asdf qwer zxcv"));
  assert.equal(r.followup, true);
  assert.deepEqual(r.claims, []);
});

test("every starter is understood offline", () => {
  for (const p of makeScript(0, "normal"))
    for (const s of p.starters) assert.equal(offlineReply(req(s, p.personId, p.taskId)).followup, false, s);
});

test("templates obey the dialogue rules", () => {
  for (const who of ["iyer", "kavya", "arjun"] as PersonId[])
    for (const t of ["on it", "honestly not started", "wifi down", "count me out", "done", "zzz"]) {
      const { reply } = offlineReply(req(t, who));
      assert.equal(twoSentences(reply), reply);
      assert.equal(cleanDialogue(reply), reply);
    }
});

test("rate limit", () => {
  const allow = createRateLimiter(3, 1000, 2);
  assert.deepEqual([1, 2, 3, 4].map(() => allow("a", 0)), [true, true, true, false]);
  assert.equal(allow("b", 0), true);
  assert.equal(allow("a", 1000), true);
  assert.equal(allow("c", 1000), true);
});

test("model picking ignores non chat models", () => {
  assert.equal(pickModel(["whisper-9", "a-guard-70b", "x-8", "x-70"], [/x-/]), "x-70");
  assert.equal(pickModel(["whisper-9"], [/./]), null);
});

const post = (body: unknown, ip = "1.1.1.1") =>
  POST(new Request("http://local/api/reply", {
    method: "POST", headers: { "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));

test("route works with no keys", async () => {
  assert.equal(await complete("s", "u"), null);
  const res = await post(req("wifi is down"));
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.provider, "offline");
  assert.equal(json.offline, true);
  assert.equal(json.excuse_type, "wifi");
});

test("route caps text, rejects bad requests, never stalls over the limit", async () => {
  const long = await (await post(req("a".repeat(200) + " wifi is down"))).json();
  assert.equal(long.excuse_type, null);
  for (const bad of ["{", {}, { ...req("x"), personId: "toString" }, { ...req("x"), taskId: "nope" }])
    assert.equal((await post(bad)).status, 400);
  for (let i = 0; i < 35; i++) assert.equal((await post(req("on it"), "9.9.9.9")).status, 200);
});

test("chain falls through failures to the next provider", async (t) => {
  const real = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = real;
    for (const k of KEYS) delete process.env[k];
  });
  for (const k of KEYS) process.env[k] = "test";
  const seen: string[] = [];
  globalThis.fetch = (async (url: string) => {
    seen.push(new URL(url).host);
    if (url.includes("cerebras")) return new Response("", { status: 500 });
    if (url.includes("groq")) throw new Error("down");
    if (url.includes("generateContent"))
      return Response.json({ candidates: [{ content: { parts: [{ text: model({}) }] } }] });
    return Response.json({ models: [{ name: "models/test-flash", supportedGenerationMethods: ["generateContent"] }] });
  }) as typeof fetch;
  const out = await complete("s", "u");
  assert.equal(out?.provider, "gemini");
  assert.equal(out?.model, "test-flash");
  assert.equal(new Set(seen).size, 3);
});

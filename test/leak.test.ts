import { test } from "node:test";
import assert from "node:assert/strict";
import { BANTER_ORDER, buildCard, buildEnding, buildLeak, cleanBanter, templateBanter } from "../lib/leak.ts";
import type { ChatLine } from "../lib/leak.ts";
import { answer, newGame, reckon } from "../lib/rules.ts";
import type { GameState, Lie, Receipt } from "../lib/types.ts";

const rc = (over: Partial<Receipt> = {}): Receipt => ({
  lieId: "l1",
  personId: "kavya",
  quote: "im at the hostel rn",
  claim: "Said they were at the hostel",
  fact: "Was at the cafe",
  verdict: "BUSTED",
  trustChange: -30,
  ...over,
});

const lie = (over: Partial<Lie> = {}): Lie => ({
  id: "l1",
  at: 600,
  personId: "kavya",
  taskId: "t1",
  text: "im at the hostel rn, wifi died",
  excuseType: "wifi",
  claims: [],
  actualPlace: "cafe",
  doneTaskIds: [],
  punished: false,
  ...over,
});

const state = (over: Partial<GameState> = {}): GameState => ({
  mode: "normal",
  seed: 1,
  minute: 1260,
  realSeconds: 180,
  place: "cafe",
  trust: { iyer: 40, kavya: 30, arjun: 20 },
  tasks: [
    { id: "t1", title: "Report", owner: "iyer", place: "hostel", deadline: 780, workMinutes: 60, progress: 60, optional: false, status: "done" },
  ],
  script: [],
  nextText: 0,
  activeText: null,
  followupUsed: false,
  honestUsed: 0,
  lies: [],
  firstLieAtSeconds: null,
  leaksDone: [],
  leakPending: false,
  receipts: [],
  over: "won",
  ...over,
});

const all = (lines: ChatLine[]) => lines.map((l) => l.text).join("\n");
const BANNED = /\u2026|\.\.\.|[\u2012-\u2015]| - |\p{Extended_Pictographic}/u;

test("leak quotes the exact words and reveals the fact", () => {
  const lines = buildLeak([rc()], [lie()]);
  assert.ok(lines.some((l) => l.quote === "im at the hostel rn"));
  assert.match(all(lines), /was at the cafe/);
});

test("verdicts read differently", () => {
  const busted = all(buildLeak([rc()], [lie()]));
  const wifi = all(buildLeak([rc({ verdict: "WIFI_AGAIN", trustChange: -15 })], [lie()]));
  const close = all(buildLeak([rc({ verdict: "CLOSE_CALL", trustChange: 0 })], [lie()]));
  assert.match(wifi, /wifi AGAIN/);
  assert.doesNotMatch(busted, /AGAIN\?/);
  assert.match(close, /i am smiling/);
  assert.equal(new Set([busted, wifi, close]).size, 3);
});

test("missing quote falls back to the lie text, then to a template", () => {
  assert.ok(buildLeak([rc({ quote: "" })], [lie()]).some((l) => l.quote === lie().text));
  const bare = buildLeak([rc({ quote: "" })], []);
  assert.ok(bare.every((l) => l.quote === undefined && l.text.length > 0));
});

test("supplied banter is used in speaker order, bad banter falls back", () => {
  const banter = ["first one", "second one", "third one"];
  const tail = buildLeak([rc()], [lie()], banter).slice(-3);
  assert.deepEqual(tail.map((l) => l.text), banter);
  assert.deepEqual(tail.map((l) => l.who), BANTER_ORDER.slice(0, 3));
  assert.equal(buildLeak([rc()], [lie()], ["x"]).at(-1)?.text, templateBanter([rc()]).at(-1));
});

test("cleanBanter validates and caps model output", () => {
  assert.equal(cleanBanter("not json"), null);
  assert.equal(cleanBanter('["a","b"]'), null);
  assert.equal(cleanBanter([1, 2, 3]), null);
  const out = cleanBanter('```json\n["Kavya: wow \u{1F600}","well \u2014 no","hmm...","you are BUSTED","' + "x".repeat(120) + '","four","five"]\n```');
  assert.deepEqual(out, ["wow", "well, no", "hmm.", "four"]);
});

test("honest run gets a kind ending quoting the player", () => {
  const lines = buildEnding(state(), ["i have not started it"]);
  assert.ok(lines.some((l) => l.quote === "i have not started it"));
  assert.match(all(lines), /he can stay/);
  assert.ok(buildEnding(state()).length > 0);
  assert.equal(buildCard(state()).worstQuote, "on it");
  assert.equal(buildCard(state()).caughtBy, "Nobody");
});

test("win and loss endings, card picks the worst lie and catcher", () => {
  const receipts = [rc({ verdict: "WIFI_AGAIN", trustChange: -15, personId: "arjun", quote: "wifi" }), rc({ personId: "iyer", quote: "its done" })];
  const s = state({ lies: [lie()], receipts });
  const card = buildCard(s);
  assert.equal(card.caughtBy, "Prof Iyer");
  assert.equal(card.worstQuote, "its done");
  assert.equal(card.score, 91);
  assert.ok(card.text.includes("its done"));
  const lost = buildEnding(state({ lies: [lie()], receipts, over: "lost", trust: { iyer: 0, kavya: 30, arjun: 20 } }));
  assert.ok(lost.some((l) => l.who === "iyer" && /Do not email me/.test(l.text)));
  assert.notEqual(all(lost), all(buildEnding(s)));
});

test("dialogue has no banned punctuation or emoji", () => {
  const lines: ChatLine[] = [];
  for (const verdict of ["BUSTED", "WIFI_AGAIN", "CLOSE_CALL"] as const)
    for (const personId of ["iyer", "kavya", "arjun"] as const)
      for (const claim of ["Said they were at the hostel", "Said the project report was done", "Blamed wifi"]) {
        const r = rc({ verdict, personId, claim });
        lines.push(...buildLeak([r, r], [lie()]), ...buildLeak([], []));
      }
  for (const over of ["won", "lost"] as const)
    for (const lies of [[], [lie()]]) lines.push(...buildEnding(state({ over, lies, receipts: lies.length ? [rc()] : [] })));
  for (const l of lines) assert.doesNotMatch(l.text, BANNED);
});

test("receipts from the real rules read correctly", () => {
  const send = (s: GameState, personId: "iyer" | "kavya", excuse: "wifi" | "health", text: string) =>
    answer(
      { ...s, activeText: { id: personId, at: 540, personId, taskId: "report", ask: "?", starters: ["a", "b", "c"] } },
      text,
      { tag: "excuse", excuse_type: excuse, claims: [], reply: "ok", followup: false, offline: true },
    );
  const two = send(send(newGame("normal", 1), "iyer", "wifi", "wifi died"), "kavya", "health", "fever");
  const { state: after, receipts } = reckon(two);
  const chat = buildLeak(receipts, after.lies);
  assert.match(all(chat), /he told ME it was health/i);
  assert.ok(chat.some((l) => l.quote === "wifi died") && chat.some((l) => l.quote === "fever"));
});

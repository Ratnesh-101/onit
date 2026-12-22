import { test } from "node:test";
import assert from "node:assert/strict";
import { BANTER_ORDER, buildCard, buildEnding, buildLeak, cleanBanter, pace, templateBanter } from "../lib/leak.ts";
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
  assert.ok(lines.some((l) => l.quote === lie().text), "the whole message, not a snippet");
  assert.ok(buildLeak([rc()], []).some((l) => l.quote === rc().quote));
  for (let n = 0; n < 12; n++) assert.match(all(buildLeak([rc()], [lie()], undefined, n)), /at the cafe/);
});

test("verdicts read differently", () => {
  const busted = all(buildLeak([rc()], [lie()]));
  const wifi = all(buildLeak([rc({ verdict: "WIFI_AGAIN", trustChange: -15, claim: "Blamed wifi", fact: "Told Arjun the same thing" })], [lie()]));
  const close = all(buildLeak([rc({ verdict: "CLOSE_CALL", trustChange: 0, claim: "Blamed wifi", fact: "Nobody can prove otherwise" })], [lie()]));
  assert.match(wifi, /wifi AGAIN/);
  assert.doesNotMatch(busted, /AGAIN\?/);
  assert.match(close, /nobody can prove otherwise/i);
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
  assert.equal((() => { const r = [rc()]; return buildLeak(r, [lie()], ["x"]).at(-1)?.text === templateBanter(r).at(-1); })(), true);
});

test("cleanBanter validates and caps model output", () => {
  assert.equal(cleanBanter("not json"), null);
  assert.equal(cleanBanter('["a"]'), null);
  assert.equal(cleanBanter([1, 2, 3]), null);
  const out = cleanBanter('```json\n["Kavya: wow \u{1F600}","well \u2014 no","hmm...","you are BUSTED","' + "x".repeat(120) + '","four","five"]\n```');
  assert.deepEqual(out, ["wow", "well, no", "hmm."]);
  assert.equal(cleanBanter(["one", "you are BUSTED", "three", "four"]), null, "a dropped line must not shift the speakers");
  for (const verdict of ["BUSTED", "WIFI_AGAIN", "CLOSE_CALL"] as const)
    for (let i = 0; i < 6; i++) {
      const set = templateBanter([rc({ verdict })]);
      assert.deepEqual(cleanBanter(set), set);
    }
});

test("honest run gets a kind ending quoting the player", () => {
  const lines = buildEnding(state(), ["i have not started it", " \u200b"]);
  assert.ok(lines.some((l) => l.quote === "i have not started it"));
  assert.match(all(lines), /he can stay|fine with him/);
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
  assert.equal(card.score, 76);
  assert.ok(card.text.includes("its done"));
  const lost = buildEnding(state({ lies: [lie()], receipts, over: "lost", trust: { iyer: 0, kavya: 30, arjun: 20 } }));
  assert.ok(lost.some((l) => l.who === "iyer" && /need not email me|closed his file/.test(l.text)));
  assert.notEqual(all(lost), all(buildEnding(s)));
});

test("no line in any variant has banned punctuation, emoji or an unfilled slot", () => {
  const lines: ChatLine[] = [];
  const facts = [
    ["Said they were at the hostel", "Was outside"],
    ["Said the project report was done", "The project report was not done"],
    ["Blamed wifi", "Told Prof Iyer it was health"],
    ["Blamed wifi", "Told Arjun the same thing"],
    ["Gave an excuse", "Nobody can prove otherwise"],
    ["Something new", "Something unexpected"],
  ];
  const texts = ["", "ok", "honestly wifi died", "sorry", "I AM ON MY WAY THERE", "sir it is coming", "x".repeat(200), "wifi died on me today"];
  for (let n = 0; n < 12; n++)
    for (const verdict of ["BUSTED", "WIFI_AGAIN", "CLOSE_CALL"] as const)
      for (const personId of ["iyer", "kavya", "arjun"] as const)
        for (const [claim, fact] of facts)
          for (const quote of texts) lines.push(...buildLeak([rc({ verdict, personId, claim, fact, quote })], [], undefined, n));
  for (let i = 0; i < 4; i++)
    for (const over of ["won", "lost"] as const)
      for (const lies of [[], [lie()]])
        for (const tasks of [[], state().tasks]) lines.push(...buildEnding(state({ over, lies, tasks, receipts: lies.length ? [rc()] : [] })));
  for (const l of lines) {
    assert.doesNotMatch(l.text, BANNED);
    assert.doesNotMatch(l.text, /[{}]|undefined|\s{2}/);
    assert.ok(l.text.length > 0);
    if (l.who === "iyer") assert.match(l.text, /^["A-Z].*[.?]$/s, l.text);
  }
});

test("a new run gets new lines, a rebuild of the same leak does not", () => {
  const first = [rc()];
  const a = buildLeak(first, [lie()]);
  assert.deepEqual(buildLeak(first, [lie({ punished: true })]), a);
  assert.deepEqual(buildLeak(first, [lie()], ["one", "two", "three"]).slice(0, -3), a.slice(0, -3));
  const b = buildLeak([rc()], [lie()]);
  assert.notEqual(all(a), all(b));
  assert.notEqual(a[0].text, b[0].text);
  const s = state();
  assert.deepEqual(buildEnding(s), buildEnding({ ...s }));
  assert.notEqual(all(buildEnding(s)), all(buildEnding(state())));
});

test("odd quotes: invisible, huge, right to left, markup", () => {
  assert.ok(buildLeak([rc({ quote: " \u200b " })], [lie({ text: "\u200b" })]).every((l) => l.quote === undefined));
  for (const text of ["a".repeat(200), "{at} $& <b>hi</b>", "\u0645\u0631\u062d\u0628\u0627 \u0628\u0643\u0645 \u062c\u0645\u064a\u0639\u0627", '"on it"', "."])
    assert.ok(buildLeak([rc({ quote: text })], [lie({ text })]).some((l) => l.quote === text));
});

test("the opener picks on the player's own word", () => {
  const chat = buildLeak([rc({ quote: "" })], [lie({ text: "I am Literally at the hostel" })]);
  assert.match(chat.find((l) => l.quote)!.text, /"literally"/);
});

test("the worst lie lands last", () => {
  const mild = rc({ lieId: "l2", personId: "arjun", quote: "long story, tell you later", verdict: "CLOSE_CALL", trustChange: 0, claim: "Gave an excuse", fact: "Nobody can prove otherwise" });
  const quotes = buildLeak([rc(), mild], []).flatMap((l) => l.quote ?? []);
  assert.deepEqual(quotes, [mild.quote, rc().quote]);
});

test("pace: holds after the player's words, professor types slower, always bounded", () => {
  const plain: ChatLine = { who: "kavya", text: "hello there" };
  const long: ChatLine = { ...plain, quote: "x".repeat(200) };
  assert.ok(pace(long, plain).pause > pace(plain, plain).pause * 3);
  assert.ok(pace(plain, { ...plain, who: "iyer" }).typing > pace(plain, plain).typing);
  const { pause, typing } = pace({ ...long, text: "y".repeat(500) }, { who: "iyer", text: "z".repeat(500) });
  assert.ok(pause <= 2600 && typing <= 1400);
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
  assert.match(all(chat), /he told ME it was his health/i);
  assert.ok(chat.some((l) => l.quote === "wifi died") && chat.some((l) => l.quote === "fever"));
  // Both messages sit next to each other and neither is shown twice.
  const at = chat.findIndex((l) => l.quote === "wifi died");
  assert.equal(chat[at + 1].quote, "fever");
  assert.equal(chat.filter((l) => l.quote).length, 2);

  // The other half was judged in an earlier leak: it still gets quoted.
  const early = reckon(send(newGame("normal", 1), "iyer", "wifi", "wifi died")).state;
  const later = reckon(send(early, "kavya", "wifi", "the wifi is down"));
  const second = buildLeak(later.receipts, later.state.lies);
  assert.deepEqual(second.flatMap((l) => l.quote ?? []), ["the wifi is down", "wifi died"]);
  assert.match(all(second), /wifi AGAIN\?\?/);
});

test("buildLeak caps chat at 10 messages while keeping quotes and reveals", () => {
  const many = [
    rc({ lieId: "l1", personId: "kavya", quote: "quote one", claim: "Said they were at the hostel", fact: "Was at the cafe", verdict: "BUSTED", trustChange: -30 }),
    rc({ lieId: "l2", personId: "arjun", quote: "quote two", claim: "Said the project report was done", fact: "The project report was not done", verdict: "BUSTED", trustChange: -30 }),
    rc({ lieId: "l3", personId: "iyer", quote: "quote three", claim: "Gave an excuse", fact: "Nobody can prove otherwise", verdict: "CLOSE_CALL", trustChange: 0 }),
  ];
  const lines = buildLeak(many, []);
  assert.ok(lines.length <= 10, `expected <= 10 lines, got ${lines.length}`);
  const text = all(lines);
  assert.ok(lines.some((l) => l.quote === "quote one"));
  assert.ok(lines.some((l) => l.quote === "quote two"));
  assert.ok(lines.some((l) => l.quote === "quote three"));
  assert.match(text, /at the cafe/);
  assert.match(text, /project report was not done/i);
});

test("CONTRADICTED verdict is shown as contradicted with no penalty and not counted as a bust", () => {
  const contradicted = rc({
    lieId: "l1",
    personId: "iyer",
    quote: "wifi died",
    claim: "Blamed wifi",
    fact: "Told Kavya it was health",
    verdict: "CONTRADICTED",
    trustChange: 0,
  });
  const lines = buildLeak([contradicted], [lie({ id: "l1", personId: "iyer", text: "wifi died", excuseType: "wifi" })]);
  assert.match(all(lines).toLowerCase(), /contradicted/);
  const card = buildCard(state({ lies: [lie()], receipts: [contradicted] }));
  assert.equal(card.caughtBy, "Nobody");
});

test("templateBanter returns 2-3 lines of max 14 words reacting to quote or fact", () => {
  for (const verdict of ["BUSTED", "WIFI_AGAIN", "CLOSE_CALL", "CONTRADICTED"] as const) {
    for (let i = 0; i < 4; i++) {
      const r = rc({ verdict, quote: "im at the hostel", fact: "Was at the cafe" });
      const lines = templateBanter([r]);
      assert.ok(lines.length >= 2 && lines.length <= 3, `expected 2-3 lines, got ${lines.length}`);
      for (const line of lines) {
        const words = line.trim().split(/\s+/).filter(Boolean);
        assert.ok(words.length <= 14, `line too long (${words.length} words): ${line}`);
      }
      assert.deepEqual(cleanBanter(lines), lines);
      assert.match(lines.join(" ").toLowerCase(), /hostel|cafe/);
    }
  }
});

test("cleanBanter accepts 2-3 lines and rejects lines over 14 words", () => {
  assert.deepEqual(cleanBanter(["line one", "line two"]), ["line one", "line two"]);
  const fourteen = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen";
  assert.deepEqual(cleanBanter([fourteen, "short line"]), [fourteen, "short line"]);
  assert.equal(cleanBanter([`${fourteen} fifteen`, "short line"]), null);
});

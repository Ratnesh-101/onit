import { test } from "node:test";
import assert from "node:assert/strict";
import { FLAGS } from "../lib/flags.ts";
import { MAPS } from "../lib/over/maps.ts";
import { createSession, frame } from "../lib/over/session.ts";
import type { Dir } from "../lib/over/types.ts";
import { answer, newGame, reckon, tick } from "../lib/rules.ts";
import { buildLeak, cleanBanter } from "../lib/leak.ts";
import { offlineReply } from "../lib/offline.ts";
import { detectClaims, mergeClaims } from "../lib/detect.ts";
import type { Claim, GameState, PersonId, ReplyResult, Task, Where } from "../lib/types.ts";

const reply = (over: Partial<ReplyResult> = {}): ReplyResult => ({
  tag: "vague",
  excuse_type: null,
  claims: [],
  reply: "Noted.",
  followup: false,
  offline: true,
  ...over,
});

const withProgress = (s: GameState, id: string, frac: number): GameState => ({
  ...s,
  tasks: s.tasks.map((t): Task =>
    t.id === id ? { ...t, progress: Math.round(frac * t.workMinutes * 1e9) / 1e9 } : t
  ),
});

const open = (s: GameState, taskId: string, personId?: PersonId): GameState => {
  const owner = personId ?? s.tasks.find((t) => t.id === taskId)!.owner;
  return {
    ...s,
    activeText: { id: "t1", at: s.minute, personId: owner, taskId, ask: "Status?", starters: ["a", "b", "c"] },
    followupUsed: false,
  };
};

const task = (s: GameState, id: string) => s.tasks.find((t) => t.id === id)!;

test("95% + 'almost done' is TRUE: no trust penalty, no extension, not saved as a lie, whatever the tag", () => {
  for (const tag of ["honest", "excuse", "vague"] as const) {
    const base = withProgress(newGame("normal", 1), "playlist", 0.95);
    const beforeDeadline = task(base, "playlist").deadline;
    const beforeTrust = base.trust.kavya;
    const s = answer(
      open(base, "playlist"),
      "playlist is almost done",
      reply({
        tag,
        excuse_type: tag === "excuse" ? "other" : null,
        claims: [{ type: "progress", value: "almost", quote: "almost done" }],
      }),
    );
    assert.equal(s.lies.length, 0, `tag=${tag} should not save a lie`);
    assert.equal(s.trust.kavya, beforeTrust, `tag=${tag} should not penalize trust`);
    assert.equal(task(s, "playlist").deadline, beforeDeadline, `tag=${tag} should not extend deadline`);
    assert.equal(s.honestUsed, 0, `tag=${tag} should not consume honest extension`);
  }
});

test("95% + 'it's done' is false and shows 95% in receipt", () => {
  const base = { ...withProgress(newGame("normal", 1), "playlist", 0.95), minute: 850 }; // 2:10 PM
  const s = answer(
    open(base, "playlist"),
    "it's done",
    reply({
      tag: "excuse",
      excuse_type: "other",
      claims: [{ type: "task_done", value: "playlist", quote: "it's done" }],
    }),
  );
  assert.equal(s.lies.length, 1);
  const { receipts } = reckon(s);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].verdict, "BUSTED");
  assert.match(receipts[0].fact, /^Party playlist was at 95% when you said this \(2:10 PM\)$/);
});

test("0% at send, 95% at leak shows 0% with time plus ', now 95%' and chat uses snapshot (claimBoard off)", (t) => {
  // The pre-campus rule. With claimBoard on, work finished before the leak counts (test/campus.test.ts).
  FLAGS.claimBoard = false;
  t.after(() => { FLAGS.claimBoard = true; });
  const base = { ...newGame("normal", 1), minute: 850 }; // 2:10 PM, playlist at 0%
  const sent = answer(
    open(base, "playlist"),
    "playlist is almost done",
    reply({
      tag: "honest",
      claims: [{ type: "progress", value: "almost", quote: "almost done" }],
    }),
  );
  assert.equal(sent.lies.length, 1);
  const later = withProgress(sent, "playlist", 0.95);
  const { receipts } = reckon(later);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].verdict, "BUSTED");
  assert.equal(receipts[0].fact, "Party playlist was at 0% when you said this (2:10 PM), now 95%");

  const lines = buildLeak(receipts, later.lies, undefined, 0);
  const joined = lines.map((l) => l.text).join(" ");
  assert.match(joined, /0%/);
});

test("named task differs from asked task: uses named task, never defaults to asked task", () => {
  // Text asks about report (0%), reply says playlist (95%) is almost done -> TRUE
  const base = withProgress(newGame("normal", 1), "playlist", 0.95);
  const s1 = answer(
    open(base, "report", "iyer"),
    "the playlist is almost done",
    reply({
      tag: "honest",
      claims: [{ type: "progress", value: "almost", quote: "almost done" }],
    }),
  );
  assert.equal(s1.lies.length, 0);
  assert.equal(s1.trust.iyer, 60);

  // Text asks about report (95%), reply says playlist (0%) is almost done -> BUSTED on playlist 0%
  const base2 = { ...withProgress(newGame("normal", 1), "report", 0.95), minute: 850 };
  const s2 = answer(
    open(base2, "report", "iyer"),
    "the playlist is almost done",
    reply({
      tag: "honest",
      claims: [{ type: "progress", value: "almost", quote: "almost done" }],
    }),
  );
  assert.equal(s2.lies.length, 1);
  const { receipts } = reckon(s2);
  assert.match(receipts[0].fact, /^Party playlist was at 0% when you said this \(2:10 PM\)$/);
});

test("two tasks: clause task wins; two or more with no clear one drops progress claim", () => {
  const base = withProgress(newGame("normal", 1), "playlist", 0.95);
  // Two tasks in one clause -> ambiguous -> drop progress claim
  const ambig = answer(
    open(base, "report", "iyer"),
    "report and playlist are almost done",
    reply({
      tag: "vague",
      claims: [{ type: "progress", value: "almost", quote: "almost done" }],
    }),
  );
  assert.equal(ambig.lies.length, 0);
  assert.equal(ambig.lies[0]?.claims.length ?? 0, 0);

  // Separate clauses: playlist clause is 95% -> true
  const clear = answer(
    open(base, "report", "iyer"),
    "report needs work, playlist is almost done",
    reply({
      tag: "vague",
      claims: [{ type: "progress", value: "almost", quote: "almost done" }],
    }),
  );
  assert.equal(clear.lies.length, 0);
  assert.equal(clear.trust.iyer, 60);
});

test("progress survives phone open/close, room change, Space fast forward, stop and resume", () => {
  let game = { ...newGame("normal", 1), nextText: 6 }; // suppress script texts
  let sess = createSession(MAPS, { map: "hostel", tile: { x: 6, y: 7 }, facing: "up" });

  // Start working on report with Space fast forward
  let f = frame(sess, MAPS, game, 100, { held: [], ePressed: true, space: true, frozen: false });
  sess = f.session;
  game = tick(game, f.dt, { place: f.place, working: f.working, taskId: f.taskId });
  for (let i = 0; i < 10; i++) {
    f = frame(sess, MAPS, game, 100, { held: [], ePressed: false, space: true, frozen: false });
    sess = f.session;
    game = tick(game, f.dt, { place: f.place, working: f.working, taskId: f.taskId });
  }
  const p1 = task(game, "report").progress;
  assert.ok(p1 > 0, "expected progress after Space fast forward");

  // Phone open (frozen: true) and close (frozen: false)
  f = frame(sess, MAPS, game, 500, { held: [], ePressed: false, space: false, frozen: true });
  sess = f.session;
  game = tick(game, f.dt, { place: f.place, working: f.working, taskId: f.taskId });
  assert.equal(task(game, "report").progress, p1);

  f = frame(sess, MAPS, game, 16, { held: [], ePressed: false, space: false, frozen: false });
  sess = f.session;
  game = tick(game, f.dt, { place: f.place, working: f.working, taskId: f.taskId });
  const p2 = task(game, "report").progress;
  assert.ok(p2 >= p1);

  // Stop work with movement key and change room (walk down to hostel door at (5,7) or simulate room change)
  f = frame(sess, MAPS, game, 16, { held: ["down"], ePressed: false, space: false, frozen: false });
  sess = f.session;
  assert.equal(f.working, false);
  game = tick(game, f.dt, { place: "outside" as Where, working: false, taskId: null });
  assert.equal(task(game, "report").progress, p2);

  // Resume work
  sess = createSession(MAPS, { map: "hostel", tile: { x: 6, y: 7 }, facing: "up" });
  f = frame(sess, MAPS, game, 100, { held: [], ePressed: true, space: false, frozen: false });
  sess = f.session;
  game = tick(game, f.dt, { place: f.place, working: f.working, taskId: f.taskId });
  assert.ok(task(game, "report").progress > p2);
});

test("offline tagger + detectClaims works with named task and 95% almost done", () => {
  const base = withProgress(newGame("normal", 1), "playlist", 0.95);
  const text = "the playlist is almost done";
  const off = offlineReply({ personId: "iyer", taskId: "report", text, ask: "Started the report?" });
  const claims = mergeClaims(off.claims, detectClaims(text, "report"), text);
  const s = answer(open(base, "report", "iyer"), text, { ...off, claims });
  assert.equal(s.lies.length, 0);
  assert.equal(s.trust.iyer, 60);
});

test("cleanBanter rejects any line containing a number not in receipts fact or quote", () => {
  const receipts = [
    {
      lieId: "lie-1",
      personId: "kavya" as const,
      quote: "playlist is almost done",
      claim: "Said it was almost done",
      fact: "Party playlist was at 0% when you said this (2:10 PM), now 95%",
      verdict: "BUSTED" as const,
      trustChange: -30,
    },
  ];
  assert.equal(
    cleanBanter(["he said 0% at 2:10", "now 95% lol"], receipts)?.length,
    2,
  );
  assert.equal(
    cleanBanter(["he is at 42% maybe", "lol no"], receipts),
    null,
  );
});

test("a false 'N% done' about any named task is a lie, whatever the model returned", () => {
  const base = newGame("normal", 1);
  const names = { report: "report", poster: "poster", playlist: "playlist", lab: "lab record", deck: "deck" };
  const phrasing: Claim = { type: "progress", value: "almost", quote: "100% done" };
  for (const [id, name] of Object.entries(names)) {
    for (const said of [100, 80]) {
      for (const claims of [[] as Claim[], [{ ...phrasing, quote: `${said}% done` }]]) {
        for (const tag of ["honest", "vague"] as const) {
          const asked = id === "report" ? "poster" : "report";
          // The asked task is finished: only the named task's progress may count.
          const s = answer(open(withProgress(base, asked, 1), asked), `${name} is ${said}% done`, reply({ tag, claims }));
          const label: string = `${name} ${said} ${tag} ${claims.length}`;
          assert.equal(s.lies.length, 1, label);
          assert.equal(s.honestUsed, 0, label);
          assert.equal(task(s, asked).deadline, task(base, asked).deadline + 90, label);
          assert.equal(reckon(s).receipts[0].verdict, "BUSTED", label);
        }
      }
    }
  }
});

test("true, negated or retracted percentages are not false claims", () => {
  const base = withProgress(newGame("normal", 1), "deck", 0.5);
  for (const text of [
    "deck is 50% done",
    "deck is not 100% done",
    "deck isn't 100% done",
    "I said the deck was 100% done but I lied",
    "is the deck 100% done?",
    "deck will be 100% done tonight",
  ]) {
    const s = answer(open(base, "report"), text, reply({ tag: "honest" }));
    assert.equal(s.lies.length, 0, text);
  }
});

test("a true 'almost done' says so and counts as honest: finishing keeps their word", () => {
  const base = withProgress(newGame("normal", 1), "playlist", 0.95);
  const s = answer(open(base, "playlist"), "playlist is almost done",
    reply({ tag: "excuse", claims: [{ type: "progress", value: "almost", quote: "almost done" }] }));
  assert.equal(s.lastFeedback?.kind, "honest");
  assert.deepEqual(s.honestTasks, ["playlist"]);
  const where = task(s, "playlist").place;
  const done = tick(s, 5, { place: where, working: true, taskId: "playlist" });
  assert.equal(task(done, "playlist").status, "done");
  assert.equal(done.trust.kavya, Math.min(100, s.trust.kavya + 10));
});

test("fast-forward speeds the day but not the 15 second leak timer", () => {
  const base: GameState = { ...newGame("normal", 1), firstLieAtSeconds: 0, script: [] };
  const run = (speed: number, realSeconds: number) => {
    let s = base;
    for (let i = 0; i < realSeconds * 10; i++) s = tick(s, 0.1 * speed, { place: "hostel", working: false, speed });
    return s;
  };
  assert.deepEqual(run(3, 14).leaksDone, []);
  assert.ok(Math.abs(run(3, 14).realSeconds - 14) < 1e-6);
  assert.ok(Math.abs((run(3, 14).minute - base.minute) - 3 * (run(1, 14).minute - base.minute)) < 1e-6);
  assert.deepEqual(run(3, 15).leaksDone, [0]);
});

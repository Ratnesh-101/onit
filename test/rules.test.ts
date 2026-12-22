import { test } from "node:test";
import assert from "node:assert/strict";
import { END_MINUTE, MINUTES_PER_SECOND, PEOPLE, PLACES, START_MINUTE, START_TRUST, makeScript, makeTasks } from "../lib/content.ts";
import { answer, applyNpcHelp, canNpcHelp, expire, newGame, reckon, score, tick } from "../lib/rules.ts";
import type { Claim, ExcuseType, GameState, PersonId, ReplyResult, Task, Where } from "../lib/types.ts";

const reply = (over: Partial<ReplyResult> = {}): ReplyResult => ({
  tag: "vague", excuse_type: null, claims: [], reply: "Noted.", followup: false, offline: true, ...over,
});
const excuse = (type: ExcuseType, claims: Claim[] = []) => reply({ tag: "excuse", excuse_type: type, claims });
const at = (value: Where): Claim => ({ type: "place", value, quote: `at ${value}` });
const done = (id: string): Claim => ({ type: "task_done", value: id, quote: `did ${id}` });

// Opens a text on a given task without playing up to it.
function open(s: GameState, taskId: string, personId?: PersonId): GameState {
  const owner = personId ?? s.tasks.find((t) => t.id === taskId)!.owner;
  return {
    ...s,
    activeText: { id: "t", at: s.minute, personId: owner, taskId, ask: "Well?", starters: ["a", "b", "c"] },
    followupUsed: false,
  };
}
const send = (s: GameState, taskId: string, r: ReplyResult, text = "my words", who?: PersonId) =>
  answer(open(s, taskId, who), text, r);
const task = (s: GameState, id: string) => s.tasks.find((t) => t.id === id)!;
const quiet = (s: GameState): GameState => ({ ...s, nextText: s.script.length });
const idle = { place: "outside" as Where, working: false };
const seconds = (minutes: number) => minutes / MINUTES_PER_SECOND;

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") {
    Object.values(o).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
}

test("world: constants, people, places, five tasks", () => {
  assert.equal(seconds(END_MINUTE - START_MINUTE), 240);
  assert.deepEqual(Object.keys(PEOPLE), ["iyer", "kavya", "arjun"]);
  assert.equal(Object.keys(PLACES).length, 3);
  const s = newGame("normal", 1);
  assert.equal(s.minute, START_MINUTE);
  assert.deepEqual(Object.values(s.trust), [START_TRUST, START_TRUST, START_TRUST]);
  assert.equal(s.tasks.length, 5);
  assert.equal(s.tasks.filter((t) => t.optional).length, 1);
});

test("script: six texts, first at second 6, covers the optional task, two per person", () => {
  for (const mode of ["normal", "daily", "nolies"] as const) {
    for (let seed = 0; seed < 200; seed++) {
      const script = makeScript(seed, mode);
      const tasks = makeTasks(seed, mode);
      assert.equal(script.length, 6);
      assert.equal(script[0].at, START_MINUTE + 6 * MINUTES_PER_SECOND);
      assert.equal(script[0].ask, "Started the report?");
      assert.equal(script[0].personId, tasks.find((t) => t.id === "report")!.owner);
      assert.ok(script.some((p) => tasks.find((t) => t.id === p.taskId)!.optional));
      for (const id of Object.keys(PEOPLE)) assert.equal(script.filter((p) => p.personId === id).length, 2);
      script.forEach((p, i) => {
        assert.ok(i === 0 || p.at > script[i - 1].at);
        assert.equal(p.starters.length, 3);
        for (const line of [p.ask, ...p.starters]) {
          assert.doesNotMatch(line, /\.\.\.|\s-\s|[\u2013\u2014\u2026]|\p{Extended_Pictographic}/u);
        }
      });
    }
  }
});

test("modes: the seed decides in both modes, same seed repeats in both", () => {
  const seeds = Array.from({ length: 20 }, (_, i) => 20261201 + i);
  for (const mode of ["normal", "daily"] as const) {
    assert.deepEqual(makeTasks(5, mode), makeTasks(5, mode));
    assert.deepEqual(makeScript(5, mode), makeScript(5, mode));
    assert.ok(new Set(seeds.map((n) => JSON.stringify(makeTasks(n, mode).map((t) => t.id)))).size > 1);
    assert.ok(new Set(seeds.map((n) => JSON.stringify(makeTasks(n, mode).map((t) => t.deadline).sort()))).size > 1);
    assert.ok(new Set(seeds.map((n) => JSON.stringify(makeScript(n, mode)))).size > 1);
  }
});

test("impossible to finish all 5 on time without negotiating, even with free walking", () => {
  for (let seed = 0; seed < 200; seed++) {
    for (const mode of ["normal", "daily"] as const) {
      const byDeadline = makeTasks(seed, mode).sort((a, b) => a.deadline - b.deadline);
      let total = 0;
      const late = byDeadline.some((t) => (total += t.workMinutes) > t.deadline - START_MINUTE);
      assert.ok(late, `seed ${seed} ${mode}`);
    }
  }
});

test("clock: MINUTES_PER_SECOND scales day to 4 minutes and freezes while phone, leak or end", () => {
  assert.equal(MINUTES_PER_SECOND, 3);
  assert.equal((1260 - 540) / MINUTES_PER_SECOND, 240);
  const s = quiet(newGame("normal", 1));
  const after = tick(s, 2, idle);
  assert.equal(after.minute, START_MINUTE + 2 * MINUTES_PER_SECOND);
  assert.equal(after.realSeconds, 2);
  for (const frozen of [open(s, "report"), { ...s, leakPending: true }, { ...s, over: "won" as const }]) {
    assert.equal(tick(frozen, 5, idle), frozen);
  }
});

test("a text opens at its minute and a long step does not skip it", () => {
  const s = tick(newGame("normal", 1), 60, idle);
  assert.equal(s.minute, START_MINUTE + 6 * MINUTES_PER_SECOND);
  assert.equal(s.realSeconds, 6);
  assert.equal(s.activeText?.ask, "Started the report?");
  assert.equal(s.nextText, 1);
});

test("work: needs the right place and the key held, progress is kept", () => {
  let s = quiet(newGame("normal", 1));
  s = tick(s, 5, { place: "hostel", working: true });
  assert.equal(task(s, "report").progress, 5 * MINUTES_PER_SECOND);
  s = tick(s, 5, { place: "hostel", working: false });
  s = tick(s, 5, { place: "outside", working: true });
  assert.equal(task(s, "report").progress, 5 * MINUTES_PER_SECOND);
  s = tick(s, 5, { place: "hostel", working: true });
  assert.equal(task(s, "report").progress, 10 * MINUTES_PER_SECOND);
});

test("work: one task at a time, earliest deadline first", () => {
  let s = quiet(newGame("normal", 1));
  s = tick(s, 5, { place: "cafe", working: true });
  assert.equal(task(s, "poster").progress, 5 * MINUTES_PER_SECOND);
  assert.equal(task(s, "deck").progress, 0);
  const remain = (task(s, "poster").workMinutes - task(s, "poster").progress) / MINUTES_PER_SECOND;
  s = tick(s, remain, { place: "cafe", working: true });
  assert.equal(task(s, "poster").status, "done");
  assert.equal(task(s, "deck").progress, 0);
  s = tick(s, 5, { place: "cafe", working: true });
  assert.equal(task(s, "deck").progress, 5 * MINUTES_PER_SECOND);
});

test("deadline: mandatory miss costs 35 once and stays missed", () => {
  let s = quiet(newGame("normal", 1));
  s = tick(s, seconds(780 - START_MINUTE), idle);
  assert.equal(task(s, "report").status, "missed");
  assert.equal(s.trust.iyer, 25);
  s = tick(s, 2, { place: "hostel", working: true });
  assert.equal(task(s, "report").status, "missed");
  assert.equal(task(s, "report").progress, 0);
  assert.equal(s.trust.iyer, 25);
});

test("deadline: finishing exactly on time counts, optional miss is free", () => {
  let s = quiet(newGame("normal", 1));
  s = { ...s, minute: 795 - task(s, "poster").workMinutes, tasks: s.tasks.map((t) => (t.id === "report" ? { ...t, status: "done" } : t)) };
  s = tick(s, 100, { place: "cafe", working: true });
  assert.equal(task(s, "poster").status, "done");
  assert.equal(s.minute, 795);
  const playlistDue = task(quiet(newGame("normal", 1)), "playlist").deadline;
  s = tick({ ...quiet(newGame("normal", 1)), minute: playlistDue - 1 }, 1, idle);
  assert.equal(task(s, "playlist").status, "missed");
  assert.equal(s.trust.kavya, 25); // only the poster, which was already overdue
});

test("deadline: nothing can be pushed past the end of the day", () => {
  let s = quiet(newGame("normal", 1));
  s = { ...s, minute: 1259, tasks: s.tasks.map((t): Task => (t.id === "deck" ? { ...t, deadline: 1400 } : { ...t, status: "done" })) };
  s = tick(s, 1, idle);
  assert.equal(task(s, "deck").status, "missed");
  assert.equal(s.trust.arjun, 25);
  assert.equal(s.over, "won");
});

test("honest: -4 and +60, two per run total, then -6 and no extension", () => {
  let s = send(newGame("normal", 1), "report", reply({ tag: "honest" }));
  assert.equal(s.trust.iyer, 56);
  assert.equal(task(s, "report").deadline, 780);
  assert.equal(s.lastFeedback?.text, "Honest. -4 trust, +1 hour.");
  s = send(s, "poster", reply({ tag: "honest" }));
  assert.equal(s.trust.kavya, 56);
  assert.equal(task(s, "poster").deadline, 855);
  s = send(s, "deck", reply({ tag: "honest" }));
  assert.equal(s.trust.arjun, 54);
  assert.equal(task(s, "deck").deadline, 1230);
  assert.equal(s.lastFeedback?.text, "Honest. -6 trust, no extra hour.");
  assert.equal(s.honestUsed, 2);
  assert.equal(s.lies.length, 0);
});

test("excuse: free now, +90, saved as a lie with the truth frozen", () => {
  let s = quiet(newGame("normal", 1));
  s = { ...s, place: "cafe", tasks: s.tasks.map((t): Task => (t.id === "lab" ? { ...t, status: "done" } : t)) };
  s = send(s, "report", excuse("wifi"), "wifi is dead");
  assert.equal(s.trust.iyer, 60);
  assert.equal(task(s, "report").deadline, 810);
  assert.equal(s.lies[0].text, "wifi is dead");
  assert.equal(s.lies[0].actualPlace, "cafe");
  assert.deepEqual(s.lies[0].doneTaskIds, ["lab"]);
  assert.equal(s.firstLieAtSeconds, 0);
});

test("a false place or false done claim is a lie whatever the tag; a true one is not", () => {
  const s = { ...newGame("normal", 1), place: "cafe" as Where };
  assert.equal(send(s, "report", reply({ claims: [at("hostel")] })).lies.length, 1);
  const done: Claim = { type: "task_done", value: "report", quote: "done" };
  assert.equal(send(s, "report", reply({ tag: "honest", claims: [done] })).lies.length, 1);
  assert.equal(send(s, "report", reply({ claims: [at("cafe")] })).lies.length, 0);
});

test("decline: -10, drops only the optional task, which then costs nothing", () => {
  let s = send(newGame("normal", 1), "playlist", reply({ tag: "decline" }));
  assert.equal(s.trust.kavya, 50);
  assert.equal(task(s, "playlist").status, "dropped");
  s = send(s, "report", reply({ tag: "decline" }));
  assert.equal(task(s, "report").status, "open");
  assert.equal(s.trust.iyer, 50);
});

test("vague and expired: -10", () => {
  assert.equal(send(newGame("normal", 1), "report", reply()).trust.iyer, 50);
  const s = expire(open(newGame("normal", 1), "report"));
  assert.equal(s.trust.iyer, 50);
  assert.equal(s.activeText, null);
});

test("vague with true task_done and no false claim: free", () => {
  const s = newGame("normal", 1);
  const finished = { ...s, tasks: s.tasks.map((t): Task => (t.id === "report" ? { ...t, status: "done" } : t)) };
  const after = send(finished, "report", reply({ claims: [done("report")] }));
  assert.equal(after.trust.iyer, 60);
  assert.equal(after.lies.length, 0);
});

test("vague with true task_done plus a false claim: -10 and a lie", () => {
  const s = newGame("normal", 1);
  const other = s.tasks.find((t) => t.id !== "report")!.id;
  const finished = { ...s, tasks: s.tasks.map((t): Task => (t.id === "report" ? { ...t, status: "done" } : t)) };
  const after = send(finished, "report", reply({ claims: [done("report"), done(other)] }));
  assert.equal(after.trust.iyer, 50);
  assert.equal(after.lies.length, 1);
});

test("vague with task_done for an unfinished task: -10 and a lie", () => {
  const after = send(newGame("normal", 1), "report", reply({ claims: [done("report")] }));
  assert.equal(after.trust.iyer, 50);
  assert.equal(after.lies.length, 1);
});

test("decline with true task_done: still -10 and drops the optional task", () => {
  const s = newGame("normal", 1);
  const finished = { ...s, tasks: s.tasks.map((t): Task => (t.id === "report" ? { ...t, status: "done" } : t)) };
  const after = send(finished, "playlist", reply({ tag: "decline", claims: [done("report")] }));
  assert.equal(after.trust.kavya, 50);
  assert.equal(after.lies.length, 0);
  assert.equal(task(after, "playlist").status, "dropped");
});

test("follow up: asks again for free once, then counts as vague/ignored", () => {
  const first = open({ ...newGame("normal", 1), place: "cafe" }, "report");
  const unclear = reply({ tag: "unclear", followup: true, reply: "Meaning what?", claims: [at("hostel")] });
  const again = answer(first, "hm", unclear);
  assert.equal(again.activeText?.ask, "What does that mean?");
  assert.equal(again.followupUsed, true);
  assert.equal(again.trust.iyer, 60);
  assert.equal(again.lies.length, 0);
  const second = answer(again, "hmm", unclear);
  assert.equal(second.activeText, null);
  assert.equal(second.trust.iyer, 50);
  assert.equal(second.lies.length, 0);
  assert.equal(second.lastFeedback?.text, "Left on read. -10 trust.");
});

test("trust clamps at 0 and any 0 loses", () => {
  let s = newGame("normal", 1);
  s = send({ ...s, trust: { ...s.trust, iyer: 5 } }, "report", reply());
  assert.equal(s.trust.iyer, 0);
  assert.equal(s.over, "lost");
  s = quiet(newGame("normal", 1));
  s = tick({ ...s, trust: { ...s.trust, iyer: 30 } }, 100, idle);
  assert.equal(s.over, "lost");
});

test("verdict: false place or unfinished done is BUSTED -30 with the claim quote", () => {
  const s = { ...newGame("normal", 1), place: "cafe" as Where };
  const r = reckon(send(s, "report", excuse("other", [at("hostel")]), "i am at hostel ok"));
  assert.equal(r.receipts[0].verdict, "BUSTED");
  assert.equal(r.receipts[0].quote, "at hostel");
  assert.equal(r.receipts[0].claim, "Said they were at the hostel desk");
  assert.equal(r.receipts[0].fact, "Was at the cafe");
  assert.equal(r.state.trust.iyer, 30);
  const done = excuse("other", [{ type: "task_done", value: "lab", quote: "lab done" }]);
  assert.equal(reckon(send(s, "lab", done)).receipts[0].trustChange, -30);
});

test("verdict: different excuses to two people is CONTRADICTED then BUSTED, same excuse is -15", () => {
  const base = newGame("normal", 1);
  let s = send(send(base, "report", excuse("wifi")), "poster", excuse("health"));
  let r = reckon(s);
  assert.deepEqual(r.receipts.map((x) => x.verdict), ["CONTRADICTED", "BUSTED"]);
  assert.deepEqual(r.receipts.map((x) => x.trustChange), [0, -30]);
  s = send(send(base, "report", excuse("wifi")), "poster", excuse("wifi"));
  r = reckon(s);
  assert.deepEqual(r.receipts.map((x) => x.verdict), ["WIFI_AGAIN", "WIFI_AGAIN"]);
  assert.equal(r.state.trust.kavya, 45);
});

test("verdict: one person, or excuse type other, is only a close call with the whole text", () => {
  const base = newGame("normal", 1);
  for (const s of [
    send(send(base, "report", excuse("wifi")), "lab", excuse("health")),
    send(send(base, "report", excuse("other")), "poster", excuse("wifi")),
  ]) {
    const r = reckon(s);
    assert.ok(r.receipts.every((x) => x.verdict === "CLOSE_CALL" && x.trustChange === 0 && x.quote === "my words"));
  }
});

test("each lie is punished once", () => {
  const s = { ...newGame("normal", 1), place: "cafe" as Where };
  const first = reckon(send(s, "report", excuse("other", [at("hostel")])));
  const second = reckon(first.state);
  assert.equal(second.receipts.length, 0);
  assert.equal(second.state.trust.iyer, 30);
  assert.equal(second.state.receipts.length, 1);
});

test("leak: 15 seconds after the first lie, at 14:00 and at 18:00", () => {
  let s = quiet(send(newGame("normal", 1), "lab", excuse("wifi")));
  s = tick(s, 100, idle);
  assert.equal(s.realSeconds, 15);
  assert.equal(s.leakPending, true);
  assert.deepEqual(s.leaksDone, [0]);
  for (const minute of [840, 1080]) {
    s = reckon(s).state;
    s = quiet(send(s, "deck", excuse("wifi")));
    while (!s.leakPending) s = tick(s, 100, idle);
    assert.equal(s.minute, minute);
    assert.ok(s.leaksDone.includes(minute));
  }
});

test("leak: not raised when there is nothing to punish", () => {
  let s = quiet(newGame("normal", 1));
  s = { ...s, tasks: s.tasks.map((t): Task => ({ ...t, status: "done" })) };
  while (!s.over) {
    s = tick(s, 7, idle);
    assert.equal(s.leakPending, false);
  }
  assert.equal(s.over, "won");
  assert.equal(s.minute, END_MINUTE);
});

test("end: leftover lies are judged before won or lost", () => {
  const late = (trust: number) => {
    let s = quiet(newGame("normal", 1));
    s = { ...s, minute: 1259, place: "cafe", leaksDone: [0, 840, 1080], trust: { ...s.trust, iyer: trust }, tasks: s.tasks.map((t): Task => ({ ...t, status: "done" })) };
    s = tick(send(s, "report", excuse("other", [at("hostel")])), 5, idle);
    assert.equal(s.over, null);
    assert.equal(s.leakPending, true);
    return reckon(s).state.over;
  };
  assert.equal(late(60), "won");
  assert.equal(late(30), "lost");
});

test("no lies mode: the first lie produces its receipt and ends the run", () => {
  const s = send(newGame("nolies", 1), "report", excuse("wifi"));
  assert.equal(s.over, "lost");
  assert.equal(s.receipts.length, 1);
  assert.equal(s.leakPending, false);
  assert.equal(send(newGame("nolies", 1), "report", reply({ tag: "honest" })).over, null);
});

test("score is tasks done plus trust left, minus 15 per lie, floor 0", () => {
  const s = newGame("normal", 1);
  assert.equal(score(s), 180);
  assert.equal(score(send(s, "report", excuse("wifi"))), 165);
  assert.equal(score({ ...s, tasks: s.tasks.map((t): Task => ({ ...t, status: "done" })) }), 185);
  const lied = send(s, "report", reply({ claims: [done("report")] }));
  assert.equal(score(lied), 155);
  const flat = { ...lied, trust: Object.fromEntries(Object.keys(lied.trust).map((p) => [p, 0])) as typeof s.trust };
  assert.equal(score(flat), 0);
});

test("functions never mutate their input", () => {
  const s = deepFreeze(open({ ...newGame("normal", 1), place: "cafe" }, "report"));
  const lied = deepFreeze(answer(s, "x", excuse("wifi", [at("hostel")])));
  expire(s);
  reckon(lied);
  tick(deepFreeze(quiet(lied)), 500, { place: "cafe", working: true });
  score(lied);
});

test("all-true excuse on an unfinished task counts as honest; truthful done stays free; no claims stays excuse", () => {
  let s = { ...newGame("normal", 1), place: "hostel" as Where };
  s = send(s, "report", excuse("other", [at("hostel")]));
  assert.equal(s.trust.iyer, 56);
  assert.equal(task(s, "report").deadline, 780);
  assert.equal(s.honestUsed, 1);
  assert.equal(s.lies.length, 0);

  s = send(s, "poster", excuse("other", [at("hostel")]));
  assert.equal(s.honestUsed, 2);
  assert.equal(task(s, "poster").deadline, 855);

  s = send(s, "deck", excuse("other", [at("hostel")]));
  assert.equal(s.honestUsed, 2);
  assert.equal(task(s, "deck").deadline, 1230);

  const doneState = { ...newGame("normal", 1), tasks: newGame("normal", 1).tasks.map((t): Task => (t.id === "report" ? { ...t, status: "done" } : t)) };
  const afterDone = send(doneState, "report", excuse("other", [done("report")]));
  assert.equal(afterDone.trust.iyer, 60);
  assert.equal(afterDone.honestUsed, 0);
  assert.equal(afterDone.lies.length, 0);

  const noClaims = send(newGame("normal", 1), "report", excuse("other", []));
  assert.equal(task(noClaims, "report").deadline, 810);
  assert.equal(noClaims.lies.length, 1);
});

test("a text about an already-done task does not open a prompt, adds +5 trust (cap 100), and records a notice", () => {
  const base = newGame("normal", 1);
  const doneReport: GameState = {
    ...base,
    trust: { ...base.trust, iyer: 98 },
    tasks: base.tasks.map((t): Task => (t.id === "report" ? { ...t, status: "done" } : t)),
  };
  const fired = tick(doneReport, 60, idle);
  assert.equal(fired.activeText, null);
  assert.equal(fired.nextText, 1);
  assert.equal(fired.trust.iyer, 100);
  assert.equal(fired.lies.length, 0);
  assert.equal(fired.doneNotices?.length, 1);
  assert.equal(fired.doneNotices?.[0].personId, "iyer");
  assert.equal(fired.doneNotices?.[0].taskId, "report");
});

test("a task finishing while its banner is waiting resolves as done without opening activeText", () => {
  let s = newGame("normal", 1);
  s = tick(s, 6, { place: "outside", working: false, deferTexts: true });
  s = answer(s, "On it.", { tag: "vague", excuse_type: null, claims: [], reply: "Okay.", followup: false, offline: true });
  const toSecond = (s.script[1].at - s.minute) / 3;
  s = tick(s, toSecond, { place: "outside", working: false, deferTexts: true });
  assert.equal(s.banner?.id, "text-2");
  const trustBefore = s.trust.kavya;
  s = {
    ...s,
    tasks: s.tasks.map((t): Task => (t.id === s.banner!.taskId ? { ...t, status: "done" } : t)),
  };
  s = tick(s, 1, { place: "outside", working: false, deferTexts: true });
  assert.equal(s.banner, null);
  assert.equal(s.activeText, null);
  assert.equal(s.trust.kavya, trustBefore + 5);
  assert.equal(s.doneNotices?.length, 1);
});

test("a text about a dropped task skips silently without prompt, notice, or trust change", () => {
  let s = newGame("normal", 1);
  const playlistIdx = s.script.findIndex((p) => p.taskId === "playlist");
  assert.ok(playlistIdx >= 0);
  s = {
    ...s,
    minute: s.script[playlistIdx].at - 3,
    nextText: playlistIdx,
    tasks: s.tasks.map((t): Task => (t.id === "playlist" ? { ...t, status: "dropped" } : t)),
  };
  const trustBefore = s.trust.kavya;
  const fired = tick(s, 5, idle);
  assert.equal(fired.activeText, null);
  assert.equal(fired.nextText, playlistIdx + 1);
  assert.equal(fired.trust.kavya, trustBefore);
  assert.equal(fired.doneNotices?.length ?? 0, 0);
});

const progress = (value: "almost" | "started", quote: string = value): Claim => ({ type: "progress", value, quote });
const withProgress = (s: GameState, id: string, frac: number): GameState => ({
  ...s,
  tasks: s.tasks.map((t): Task => (t.id === id ? { ...t, progress: Math.round(frac * t.workMinutes * 1e9) / 1e9 } : t)),
});

test("progress 'almost': <0.40 is BUSTED, 0.40-0.69 is CLOSE_CALL with excuse effects, >=0.70 is honest", () => {
  for (const [frac, verdict, trustChange] of [
    [0, "BUSTED", -30],
    [0.39, "BUSTED", -30],
    [0.4, "CLOSE_CALL", 0],
    [0.69, "CLOSE_CALL", 0],
  ] as const) {
    const s = send(withProgress(newGame("normal", 1), "report", frac), "report",
      reply({ tag: "honest", claims: [progress("almost", "almost done")] }), "almost done");
    assert.equal(s.lies.length, 1, `frac ${frac}`);
    assert.equal(s.lies[0].taskProgress, frac, `taskProgress ${frac}`);
    assert.equal(task(s, "report").deadline, 720 + 90, `deadline ${frac}`);
    assert.equal(s.trust.iyer, 60, `trust before reckon ${frac}`);
    assert.equal(s.honestUsed, 0, `honestUsed ${frac}`);
    const r = reckon(s);
    assert.equal(r.receipts[0].verdict, verdict, `verdict ${frac}`);
    assert.equal(r.receipts[0].trustChange, trustChange, `trustChange ${frac}`);
    assert.equal(r.receipts[0].claim, "Said it was almost done");
    assert.equal(r.receipts[0].fact, `Project report was at ${Math.floor(frac * 100)}% when you said this (9:00 AM)`);
    assert.equal(r.receipts[0].quote, "almost done");
  }

  for (const frac of [0.7, 1]) {
    const s = send(withProgress(newGame("normal", 1), "report", frac), "report",
      excuse("other", [progress("almost", "almost done")]), "almost done");
    assert.equal(s.lies.length, 0, `no lie at ${frac}`);
    assert.equal(task(s, "report").deadline, 720, `no extension at ${frac}`);
    assert.equal(s.trust.iyer, 60, `no trust penalty at ${frac}`);
    assert.equal(s.honestUsed, 0, `no honestUsed at ${frac}`);
  }
});

test("progress 'started': 0 is BUSTED, >0 is honest", () => {
  const s0 = send(newGame("normal", 1), "report",
    reply({ tag: "honest", claims: [progress("started", "on it")] }), "I am on it");
  assert.equal(s0.lies.length, 1);
  assert.equal(s0.lies[0].taskProgress, 0);
  assert.equal(task(s0, "report").deadline, 810);
  assert.equal(s0.honestUsed, 0);
  const r0 = reckon(s0);
  assert.equal(r0.receipts[0].verdict, "BUSTED");
  assert.equal(r0.receipts[0].trustChange, -30);
  assert.equal(r0.receipts[0].claim, "Said they were on it");
  assert.equal(r0.receipts[0].fact, "Project report was at 0% when you said this (9:00 AM)");
  assert.equal(r0.receipts[0].quote, "on it");

  const s1 = send(withProgress(newGame("normal", 1), "report", 1 / 30), "report",
    excuse("other", [progress("started", "on it")]), "on it");
  assert.equal(s1.lies.length, 0);
  assert.equal(task(s1, "report").deadline, 780);
  assert.equal(s1.trust.iyer, 56);
  assert.equal(s1.honestUsed, 1);
});

test("false claim (place, task_done, progress) overrides honest tag with excuse effects", () => {
  const base = { ...newGame("normal", 1), place: "cafe" as Where };
  for (const claims of [[at("hostel")], [done("report")], [progress("almost")]]) {
    const s = send(base, "report", reply({ tag: "honest", claims }));
    assert.equal(s.lies.length, 1);
    assert.equal(task(s, "report").deadline, 810);
    assert.equal(s.trust.iyer, 60);
    assert.equal(s.honestUsed, 0);
  }
});

test("close-call progress gets excuse effects regardless of honest/excuse/vague tag", () => {
  const base = withProgress(newGame("normal", 1), "report", 0.5);
  for (const r of [
    reply({ tag: "honest", claims: [progress("almost")] }),
    excuse("wifi", [progress("almost")]),
    reply({ tag: "vague", claims: [progress("almost")] }),
  ]) {
    const s = send(base, "report", r);
    assert.equal(s.lies.length, 1);
    assert.equal(task(s, "report").deadline, 810);
    assert.equal(s.trust.iyer, 60);
    assert.equal(s.honestUsed, 0);
  }
});

test("double excuse: earlier separately false still BUSTED, later BUSTED", () => {
  const base = { ...newGame("normal", 1), place: "cafe" as Where };
  let s = send(base, "report", excuse("wifi", [at("hostel")]));
  s = send(s, "poster", excuse("health"));
  const r = reckon(s);
  assert.deepEqual(r.receipts.map((x) => [x.verdict, x.trustChange]), [["BUSTED", -30], ["BUSTED", -30]]);
});

test("tick taskId directs work to that open task at this place", () => {
  const s = quiet(newGame("normal", 1));
  const after = tick(s, 5, { place: "classroom", working: true, taskId: "lab" });
  assert.equal(task(after, "lab").progress, 5 * MINUTES_PER_SECOND);
  assert.equal(task(after, "playlist").progress, 0);
});

test("tick deferTexts: first text opens immediately, later texts become 8s banner then activeText", () => {
  let s = newGame("normal", 1);
  s = tick(s, 6, { place: "outside", working: false, deferTexts: true });
  assert.equal(s.activeText?.id, "text-1");
  assert.equal(s.banner ?? null, null);

  // Answer first text and advance to second text (at 650).
  s = answer(s, "on it", reply());
  const toSecond = (s.script[1].at - s.minute) / MINUTES_PER_SECOND;
  s = tick(s, toSecond, { place: "outside", working: false, deferTexts: true });
  assert.equal(s.activeText, null);
  assert.equal(s.banner?.id, "text-2");
  assert.equal(s.bannerLeft, 8);

  // Clock keeps running while banner is showing; after 4s, bannerLeft is 4.
  const minBefore = s.minute;
  s = tick(s, 4, { place: "outside", working: false, deferTexts: true });
  assert.equal(s.minute, minBefore + 4 * MINUTES_PER_SECOND);
  assert.equal(s.banner?.id, "text-2");
  assert.equal(s.bannerLeft, 4);
  assert.equal(s.activeText, null);

  // After 4 more seconds, banner opens as activeText.
  s = tick(s, 4, { place: "outside", working: false, deferTexts: true });
  assert.equal(s.banner, null);
  assert.equal(s.bannerLeft, 0);
  assert.equal(s.activeText?.id, "text-2");
});

test("npc help: applies once per NPC, caps at 90%, never finished, chotu 1.5x, restart resets", () => {
  let s = quiet(newGame("normal", 1));
  assert.equal(canNpcHelp(s, "rohan"), true);
  assert.equal(canNpcHelp(s, "meera"), true);
  assert.equal(canNpcHelp(s, "chotu"), true);

  // Rohan +20% on hostel task (report)
  s = applyNpcHelp(s, "rohan");
  assert.equal(task(s, "report").progress, 0.2 * task(s, "report").workMinutes);
  assert.equal(canNpcHelp(s, "rohan"), false);
  // Applying again is a no-op
  assert.equal(applyNpcHelp(s, "rohan"), s);

  // Never past 90% and never finishes a task
  const at85: GameState = {
    ...quiet(newGame("normal", 1)),
    tasks: newGame("normal", 1).tasks.map((t) => (t.id === "report" ? { ...t, progress: 0.85 * t.workMinutes } : t)),
  };
  const capped = applyNpcHelp(at85, "rohan");
  assert.equal(task(capped, "report").progress, 0.9 * task(capped, "report").workMinutes);
  assert.equal(task(capped, "report").status, "open");

  const at95: GameState = {
    ...quiet(newGame("normal", 1)),
    tasks: newGame("normal", 1).tasks.map((t) => (t.id === "report" ? { ...t, progress: 0.95 * t.workMinutes } : t)),
  };
  assert.equal(canNpcHelp(at95, "rohan"), false);
  assert.equal(applyNpcHelp(at95, "rohan"), at95);

  // Meera +20% on classroom task (earliest open = playlist)
  s = applyNpcHelp(s, "meera");
  assert.equal(task(s, "playlist").progress, 0.2 * task(s, "playlist").workMinutes);
  assert.equal(canNpcHelp(s, "meera"), false);

  // Chotu 1.5x on next task worked, clears when switching or finishing
  s = tick(s, 0.1, { place: "cafe", working: false, taskId: "help:chotu" });
  assert.equal(s.chaiBoost, true);
  assert.equal(canNpcHelp(s, "chotu"), false);
  const beforeWork = task(s, "poster").progress;
  s = tick(s, 2, { place: "cafe", working: true });
  assert.equal(task(s, "poster").progress, beforeWork + 2 * MINUTES_PER_SECOND * 1.5);
  assert.equal(s.chaiTaskId, "poster");
  // Switching to hostel clears chaiBoost
  s = tick(s, 1, { place: "hostel", working: true });
  assert.equal(s.chaiBoost, false);
  assert.equal(s.chaiTaskId, null);

  // Restart resets all help
  const fresh = newGame("normal", 1);
  assert.equal(canNpcHelp(fresh, "rohan"), true);
  assert.equal(canNpcHelp(fresh, "meera"), true);
  assert.equal(canNpcHelp(fresh, "chotu"), true);
  assert.equal(fresh.chaiBoost, false);
});

test("honestyPays: finishing a task after being honest gives +10 trust once per task, and lies never reveal early", () => {
  let s = quiet(newGame("normal", 1));
  s = send(s, "deck", reply({ tag: "honest" }));
  assert.equal(s.trust.arjun, 56);
  assert.equal(s.lastFeedback?.text, "Honest. -4 trust, +1 hour.");

  // Finish the deck via work() in tick()
  const remain = task(s, "deck").workMinutes / MINUTES_PER_SECOND;
  s = tick(s, remain, { place: "cafe", working: true, taskId: "deck" });
  assert.equal(task(s, "deck").status, "done");
  assert.equal(s.trust.arjun, 66); // +10 instead of +5
  assert.equal(s.lastFeedback?.text, "You kept your word. +10 trust.");

  // Second text for deck (doneNotice) must NOT double-pay +10 or +5
  const deckSecondIdx = s.script.findIndex((p, idx) => idx > 0 && p.taskId === "deck");
  assert.ok(deckSecondIdx >= 0);
  s = { ...s, minute: s.script[deckSecondIdx].at - 1, nextText: deckSecondIdx };
  s = tick(s, 5, idle);
  assert.equal(s.trust.arjun, 66);

  // Lie feedback never reveals it was a lie
  const lied = send(newGame("normal", 1), "report", excuse("wifi"));
  assert.equal(lied.lastFeedback?.text, "+1h 30m. They believed you.");
});

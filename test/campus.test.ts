// Campus update: first minute, loud reactions, claim board, caught in person.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FLAGS } from "../lib/flags.ts";
import { answer, expire, newGame, reckon, tick } from "../lib/rules.ts";
import { caughtReceipt, chaseHeld, chaseOf, claimBoard, dueSoon, fuseSeconds, missed, reactions, tutorialHint } from "../lib/campus/api.ts";
import { advance, open, route, travelSeconds, walkTo } from "../lib/campus/chase.ts";
import { routeTo } from "../components/campus/route.ts";
import { MAPS, withDayStats } from "../lib/over/maps.ts";
import { createSession, frame } from "../lib/over/session.ts";
import type { Session } from "../lib/over/session.ts";
import type { Dir, MapId, Tile } from "../lib/over/types.ts";
import type { Claim, GameState, PlaceId, ReplyResult, Task, TaskId, Where } from "../lib/types.ts";

const VIEW = withDayStats(MAPS);
const ROOMS: PlaceId[] = ["classroom", "hostel", "cafe"];
const result = (over: Partial<ReplyResult> = {}): ReplyResult => ({
  tag: "vague", excuse_type: null, claims: [], reply: "Noted.", followup: false, offline: true, ...over,
});
const at = (value: Where, quote = `at the ${value}`): Claim => ({ type: "place", value, quote });
const almost: Claim = { type: "progress", value: "almost", quote: "almost done" };
const lie = (claims: Claim[]) => result({ tag: "excuse", excuse_type: "wifi", claims });

// A day at `minute` with no scripted texts and nothing about to fall due.
function day(minute = 700, place: Where = "cafe"): GameState {
  const s = newGame("normal", 1);
  return {
    ...s, minute, place, nextText: s.script.length, leaksDone: [840, 1080].filter((m) => m < minute),
    tasks: s.tasks.map((t): Task => ({ ...t, deadline: 1250 })),
  };
}

function send(s: GameState, taskId: TaskId, r: ReplyResult, text = "I am almost done, at the hostel"): GameState {
  const personId = s.tasks.find((t) => t.id === taskId)!.owner;
  const activeText = { id: `t-${taskId}`, at: s.minute, personId, taskId, ask: "Well?", starters: ["a", "b", "c"] as [string, string, string] };
  return answer({ ...s, activeText, followupUsed: false }, text, r);
}

type In = { place: Where; working: boolean; map?: MapId; tile?: Tile };
function run(s: GameState, seconds: number, input: In): GameState {
  for (let i = 0; i < Math.round(seconds * 10); i++) s = tick(s, 0.1, input);
  return s;
}
const stay = (place: Where): In => ({ place, working: false, map: place === "outside" ? "campus" : place, tile: { x: 4, y: 4 } });
const until = (s: GameState, input: In, done: (s: GameState) => boolean): GameState => {
  for (let i = 0; i < 1000 && !done(s); i++) s = tick(s, 0.1, input);
  assert.ok(done(s), "never happened");
  return s;
};
const arrived = (s: GameState) => s.chase?.stage === "arrived";
const setProgress = (s: GameState, id: TaskId, share: number): GameState => ({
  ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, progress: t.workMinutes * share } : t)),
});

// ---- caught in person ----

test("chase: warns 8 s after a false place claim, walks, and busts someone who stays", () => {
  const sent = send(day(), "report", lie([at("hostel")]));
  let s = run(sent, 7.5, stay("cafe"));
  assert.equal(chaseOf(s), null);
  s = run(s, 1, stay("cafe"));
  assert.equal(chaseOf(s)?.phase, "warned");
  assert.equal(chaseOf(s)?.text, "Prof Iyer is walking to the Hostel desk to find you.");
  s = run(s, 3, stay("cafe"));
  assert.equal(chaseOf(s)?.phase, "walking");
  const before = s.minute;
  s = tick(s, 0.1, stay("cafe"));
  assert.ok(Math.abs(s.minute - before - 0.3) < 1e-6, "no time jump");
  s = until(s, stay("cafe"), arrived);
  assert.equal(chaseOf(s)?.text, "This is not the Hostel desk.");
  assert.equal(chaseOf(s)?.map, "cafe");
  assert.equal(s.trust.iyer, sent.trust.iyer - 30);
  assert.equal(s.receipts.at(-1)?.verdict, "BUSTED");
  assert.equal(reactions(s)?.delta, -30);
  if (FLAGS.claimBoard) assert.equal(claimBoard(s)[0].status, "busted");
  // Never punished again.
  assert.equal(reckon(s).receipts.length, 0);
  s = run(s, 6, stay("cafe"));
  assert.equal(chaseOf(s), null);
});

test("chase: a player who got there first holds the lie, and it can still leak", () => {
  const sent = send(day(), "report", lie([at("hostel")]));
  let s = run(sent, 9, stay("cafe"));
  s = until(s, stay("hostel"), arrived);
  assert.equal(chaseOf(s)?.text, "Oh. You are here.");
  assert.equal(s.trust.iyer, sent.trust.iyer);
  assert.equal(s.lies[0].punished, false);
  assert.equal(s.leakPending, false);
  s = until(s, stay("hostel"), (x) => x.leakPending);
  assert.equal(reckon(s).receipts[0].verdict, "BUSTED");
});

test("chase: a true place claim brings nobody", () => {
  const s = send(day(), "report", lie([at("cafe")]));
  assert.equal(s.chase, null);
});

test("chase: not in the first two game hours, and at most twice a day", () => {
  assert.equal(send(day(659), "report", lie([at("hostel")])).chase, null);
  let s = day(660);
  for (const [i, id] of (["report", "poster", "lab"] as const).entries()) {
    s = send({ ...s, place: "cafe" }, id, lie([at("hostel")]));
    assert.equal(Boolean(s.chase), i < 2);
    s = run(s, 40, stay("hostel"));
    if (s.leakPending) s = reckon(s).state;
    assert.equal(s.chase, null);
  }
  assert.equal(s.chases, 2);
});

test("chase: two claims at once send one person", () => {
  let s = send(day(), "report", lie([at("hostel")]));
  const first = s.chase;
  s = send(s, "poster", lie([at("classroom")]));
  assert.deepEqual(s.chase, first);
  s = run(s, 9, stay("cafe"));
  assert.equal(chaseOf(s)?.personId, "iyer");
});

test("chase: no leak starts while they walk; it follows after", () => {
  // The fixed 14:00 leak falls in the middle of the walk.
  let s = send(day(810), "report", lie([at("hostel")]));
  s = run(s, 9, stay("cafe"));
  assert.equal(s.chase?.stage, "coming");
  s = run(s, 3, stay("cafe"));
  assert.ok(s.minute > 840);
  assert.equal(s.leakPending, false);
  assert.deepEqual(s.leaksDone, []);
  s = until(s, stay("cafe"), arrived);
  s = tick(s, 0.1, stay("cafe"));
  assert.ok(s.leaksDone.includes(840));
  // The lie was already punished in person.
  assert.equal(s.leakPending, false);
});

test("chase: a leak before the warning judges the lie and nobody sets off", () => {
  let s = send(day(825), "report", lie([at("hostel")]));
  s = until(s, stay("cafe"), (x) => x.leakPending);
  s = reckon(s).state;
  s = run(s, 10, stay("cafe"));
  assert.equal(s.chase, null);
  assert.equal(s.chases, 0);
  assert.equal(s.receipts.length, 1);
});

test("chase: the day ending while they walk calls it off and the leak judges the lie", () => {
  let s = send(day(1200), "report", lie([at("hostel")]));
  s = run(s, 9, stay("cafe"));
  assert.equal(s.chase?.stage, "coming");
  // Skip the clock to closing time while they are still on the way.
  s = { ...s, minute: 1259.9, tasks: s.tasks.map((t): Task => ({ ...t, status: "done" })) };
  s = tick(s, 0.1, stay("cafe"));
  assert.equal(s.chase, null);
  assert.equal(s.leakPending, true);
  const end = reckon(s).state;
  assert.equal(end.receipts.length, 1);
  assert.equal(end.over, "won");
  // Too close to the end: nobody sets off at all.
  let late = send(day(1230), "report", lie([at("hostel")]));
  late = run(late, 9, stay("cafe"));
  assert.equal(late.chase, null);
});

test("chase: restart and the rooms view (no tile)", () => {
  const fresh = newGame("normal", 1);
  assert.equal(chaseOf(fresh), null);
  assert.equal(fresh.chases, 0);
  let s = send(day(), "report", lie([at("hostel")]));
  s = run(s, 9, { place: "cafe", working: false });
  assert.equal(chaseOf(s)?.phase, "warned");
  s = until(s, { place: "hostel", working: false }, arrived);
  assert.equal(chaseOf(s)?.text, "Oh. You are here.");
});

test("chase: the walking person never stands on a door when they arrive", () => {
  for (const map of ["classroom", "hostel", "cafe", "campus", "gym"] as MapId[]) {
    const claimed: PlaceId = map === "hostel" ? "cafe" : "hostel";
    for (let y = 0; y < VIEW[map].h; y++) {
      for (let x = 0; x < VIEW[map].w; x++) {
        if (!open(map, { x, y }) || VIEW[map].doors.some((d) => d.at.x === x && d.at.y === y)) continue;
        const place: Where = map === "campus" || map === "gym" ? "outside" : map;
        const input = { place, working: false, map, tile: { x, y } };
        let s = send(day(700, place), "report", lie([at(claimed)]));
        s = until(s, input, arrived);
        s = run(s, 2, input);
        const c = chaseOf(s)!;
        assert.equal(c.map, map);
        assert.ok(!VIEW[map].doors.some((d) => d.at.x === c.at.x && d.at.y === c.at.y), `${map} ${x},${y}`);
      }
    }
  }
});

// Walks the real movement code along the shortest path, one held direction at a time.
function walkThere(game: GameState, map: MapId, tile: Tile, claimed: PlaceId): GameState {
  const path = route({ map, tile }, (n) => n.map === claimed)!;
  let session: Session = createSession(MAPS, { map, tile, facing: "down" });
  let s = game;
  let next = 1;
  for (let i = 0; i < 2000 && !arrived(s); i++) {
    const m = session.mover;
    while (next < path.length && path[next - 1].map === m.map && path[next].map === m.map
      && path[next].tile.x === m.tile.x && path[next].tile.y === m.tile.y) next++;
    const held: Dir[] = [];
    if (next < path.length && m.map !== claimed) {
      // The direction from the tile the mover stands on (or is stepping to) toward the next node.
      const here = path.findIndex((n) => n.map === m.map && n.tile.x === m.tile.x && n.tile.y === m.tile.y);
      const to = path[here + 1];
      if (here >= 0 && to) {
        const door = VIEW[m.map].doors.find((d) => d.to === to.map && d.spawn.x === to.tile.x && d.spawn.y === to.tile.y);
        const goal = to.map === m.map ? to.tile : door!.at;
        held.push(goal.x > m.tile.x ? "right" : goal.x < m.tile.x ? "left" : goal.y > m.tile.y ? "down" : "up");
      }
    }
    const res = frame(session, VIEW, s, 50, { held, ePressed: false, space: false, frozen: false });
    session = res.session;
    // Door fades give dt 0, exactly as in the game.
    if (res.dt > 0) s = tick(s, res.dt, { place: res.place, working: false, map: session.mover.map, tile: session.mover.tile });
  }
  assert.ok(arrived(s), `never arrived: ${map} ${tile.x},${tile.y} -> ${claimed}`);
  return s;
}

test("chase: every room pair, from every tile, a player who leaves at once gets there first", () => {
  let tried = 0;
  for (const map of ["classroom", "hostel", "cafe", "campus", "gym"] as MapId[]) {
    const place: Where = map === "campus" || map === "gym" ? "outside" : map;
    for (const claimed of ROOMS) {
      if (claimed === place) continue;
      for (let y = 0; y < VIEW[map].h; y++) {
        for (let x = 0; x < VIEW[map].w; x++) {
          const tile = { x, y };
          if (!open(map, tile) || VIEW[map].doors.some((d) => d.at.x === x && d.at.y === y)) continue;
          if (!route({ map, tile }, (n) => n.map === claimed)) continue;
          let s = send(day(700, place), "report", lie([at(claimed)]));
          s = until(s, { place, working: false, map, tile }, (g) => g.chase?.stage === "coming");
          // Two seconds to read the warning, then straight there.
          s = run(s, 2, { place, working: false, map, tile });
          s = walkThere(s, map, tile, claimed);
          assert.equal(chaseOf(s)?.text, "Oh. You are here.", `${map} ${x},${y} -> ${claimed}`);
          assert.equal(s.receipts.length, 0);
          tried++;
        }
      }
    }
  }
  assert.ok(tried > 1000, `only ${tried} starts`);
  assert.ok(travelSeconds("hostel", "cafe") >= travelSeconds("hostel", "cafe", "cafe", { x: 4, y: 4 }));
});

// ---- claim board ----

test("board: exact words and the real state, newest first, at most four", (t) => {
  const prev = FLAGS.claimBoard;
  FLAGS.claimBoard = true;
  t.after(() => { FLAGS.claimBoard = prev; });
  let s = send(day(), "poster", lie([almost]));
  s = send(s, "report", lie([at("hostel"), { type: "task_done", value: "report", quote: "report is done" }]));
  assert.deepEqual(claimBoard(s).map((c) => [c.personId, c.quote, c.real, c.status]), [
    ["iyer", "at the hostel", "real: you were at the cafe", "open"],
    ["iyer", "report is done", "real: 0%", "open"],
    ["kavya", "almost done", "real: 0%", "open"],
  ]);
  s = send(s, "lab", lie([at("classroom")]));
  s = send(s, "deck", lie([almost]));
  assert.equal(claimBoard(s).length, 4);
  assert.equal(claimBoard(s)[0].personId, "arjun");
  assert.equal(claimBoard(newGame("normal", 1)).length, 0);
});

test("board: made true before the leak is green, and the leak agrees", (t) => {
  const prev = FLAGS.claimBoard;
  FLAGS.claimBoard = true;
  t.after(() => { FLAGS.claimBoard = prev; });
  let s = send(day(), "poster", lie([almost]));
  s = setProgress(s, "poster", 0.75);
  assert.deepEqual(claimBoard(s).map((c) => [c.status, c.real]), [["true", "You made it true."]]);
  const { state, receipts } = reckon(s);
  assert.equal(receipts[0].verdict, "CLOSE_CALL");
  assert.equal(receipts[0].trustChange, 0);
  assert.match(receipts[0].fact, /was at 0% when you said this .* You made it true$/);
  assert.equal(claimBoard(state)[0].status, "true");
});

test("board: finished after the leak stays BUSTED", (t) => {
  const prev = FLAGS.claimBoard;
  FLAGS.claimBoard = true;
  t.after(() => { FLAGS.claimBoard = prev; });
  let s = send(day(), "poster", lie([almost]));
  s = reckon(s).state;
  assert.equal(claimBoard(s)[0].status, "busted");
  assert.equal(claimBoard(setProgress(s, "poster", 1))[0].status, "busted");
});

test("board: a place claim cannot be made true; another false claim in the lie still busts", (t) => {
  const prev = FLAGS.claimBoard;
  FLAGS.claimBoard = true;
  t.after(() => { FLAGS.claimBoard = prev; });
  let s = send(day(), "poster", lie([almost, at("hostel")]));
  s = { ...setProgress(s, "poster", 0.8), place: "hostel" };
  assert.deepEqual(claimBoard(s).map((c) => c.status), ["true", "open"]);
  const { state, receipts } = reckon(s);
  assert.equal(receipts[0].verdict, "BUSTED");
  assert.deepEqual(claimBoard(state).map((c) => c.status), ["true", "busted"]);
});

test("board: a close call is never stamped BUSTED for another claim in the same text", (t) => {
  const prev = FLAGS.claimBoard;
  FLAGS.claimBoard = true;
  t.after(() => { FLAGS.claimBoard = prev; });
  const s = send(setProgress(day(), "poster", 0.5), "poster", lie([almost, at("hostel")]));
  const { state, receipts } = reckon(s);
  assert.equal(receipts[0].quote, "at the hostel");
  assert.deepEqual(claimBoard(state).map((c) => [c.quote, c.status]), [["at the hostel", "busted"]]);
});

test("claimBoard off: work finished before the leak changes no verdict", (t) => {
  const prev = FLAGS.claimBoard;
  FLAGS.claimBoard = false;
  t.after(() => { FLAGS.claimBoard = prev; });
  const s = setProgress(send(day(), "poster", lie([almost])), "poster", 0.75);
  const { state, receipts } = reckon(s);
  assert.equal(receipts[0].verdict, "BUSTED");
  assert.doesNotMatch(receipts[0].fact, /made it true/);
  assert.deepEqual(state.lies[0].madeTrue, []);
});

// ---- loud reactions ----

test("reactions: one per reply, with the trust change and a short reason", () => {
  assert.equal(reactions(newGame("normal", 1)), null);
  const honest = send(day(), "report", result({ tag: "honest" }));
  assert.deepEqual([reactions(honest)?.delta, reactions(honest)?.reason], [-4, "Honest. +1 hour."]);
  assert.equal(reactions(send(day(), "report", lie([])))?.reason, "They believed you.");
  const s = day();
  const silent = expire({ ...s, activeText: { ...s.script[0] } });
  assert.deepEqual([reactions(silent)?.delta, reactions(silent)?.reason], [-10, "Left on read."]);
  assert.equal(reactions(send(day(), "report", result({ followup: true }))), null);
});

test("missed and due soon: named, with the cost, 30 game minutes ahead", () => {
  let s = day(700);
  s = { ...s, tasks: s.tasks.map((t) => (t.id === "poster" ? { ...t, deadline: 735 } : t)) };
  assert.equal(dueSoon(s), null);
  s = tick(s, 2, { place: "outside", working: false });
  assert.equal(dueSoon(s), "poster");
  s = run(s, 10, { place: "outside", working: false });
  assert.equal(dueSoon(s), null);
  assert.equal(missed(s)?.text, "Kavya's poster: missed. -35 trust");
  assert.equal(missed(s)?.taskId, "poster");
});

test("flags off: nothing new is reported", (t) => {
  const prev = { ...FLAGS };
  const keys = ["firstMinute", "loudReactions", "claimBoard", "caughtInPerson"] as const;
  for (const k of keys) FLAGS[k] = false;
  t.after(() => { Object.assign(FLAGS, prev); });
  const s = send(day(), "report", lie([at("hostel")]));
  assert.equal(s.chase, null);
  assert.equal(reactions(s), null);
  assert.deepEqual(claimBoard(s), []);
  assert.equal(newGame("normal", 1, { firstRun: true }).tutorial, null);
});

// ---- first minute ----

test("first run: no text until 5 s of desk work, then the first with 25 s to answer", () => {
  let s = newGame("normal", 1, { firstRun: true });
  assert.equal(tutorialHint(s), "Walk to the desk");
  s = run(s, 15, { place: "hostel", working: false, map: "hostel", tile: { x: 4, y: 4 } });
  assert.equal(s.activeText, null);
  assert.equal(s.banner ?? null, null);
  const desk: In = { place: "hostel", working: false, map: "hostel", tile: { x: 5, y: 6 } };
  s = tick(s, 0.1, desk);
  assert.equal(tutorialHint(s), "Hold SPACE to work");
  s = run(s, 4.8, { ...desk, working: true });
  assert.equal(s.activeText, null);
  s = run(s, 0.3, { ...desk, working: true });
  assert.equal(s.activeText?.id, "text-1");
  assert.equal(tutorialHint(s), "Someone is waiting. Reply.");
  assert.equal(fuseSeconds(s), 25);
  s = answer(s, "honestly not started", result({ tag: "honest" }));
  assert.equal(tutorialHint(s), null);
  // Later texts as today.
  s = until({ ...s, minute: s.script[1].at - 1 }, desk, (g) => g.activeText !== null);
  assert.equal(fuseSeconds(s), 12);
});

test("not a first run: the first text comes on time, and restart does not repeat the tutorial", () => {
  const s = run(newGame("normal", 1), 7, { place: "hostel", working: false });
  assert.equal(s.activeText?.id, "text-1");
  assert.equal(fuseSeconds(s), 12);
  assert.equal(tutorialHint(s), null);
});

// ---- audit fixes ----

test("chase: only the caught lie is stamped, and a held chase stamps nothing", () => {
  const caught = until(send(day(), "report", lie([at("hostel")])), stay("cafe"), arrived);
  assert.equal(chaseHeld(caught), false);
  assert.equal(caughtReceipt(caught)?.lieId, caught.chase?.lieId);
  const old = { ...caughtReceipt(caught)!, lieId: "older" };
  assert.equal(caughtReceipt({ ...caught, receipts: [old] }), null);
  const held: GameState = { ...caught, chase: { ...caught.chase!, held: true } as GameState["chase"], receipts: [old] };
  assert.equal(chaseHeld(held), true);
  assert.equal(caughtReceipt(held), null);
});

test("chase: no walkable way in means nobody sets off", (t) => {
  assert.ok(walkTo("hostel"));
  // Wall off the spot they would stand on; the hostel grid is shared with chase.ts's view.
  const row = MAPS.hostel.solid[4];
  const was = row[5];
  row[5] = true;
  t.after(() => { row[5] = was; });
  assert.equal(walkTo("hostel"), null);
  const pending = { lieId: "l", personId: "iyer" as const, claimed: "hostel" as const, warnAt: 0, stage: "pending" as const };
  assert.deepEqual(advance(pending, 1, 700, { place: "cafe" }), { chase: null, event: null });
});

test("route: at the task's own desk it says to work, not to walk there", () => {
  const task = newGame("normal", 1).tasks.find((x) => x.id === "report")!;
  const st = MAPS[task.place].stations.find((x) => x.taskId === task.id)!;
  const beside = { x: st.at.x, y: st.at.y + 1 };
  assert.equal(routeTo(task, task.place, task.place, beside), "Work on it here");
  assert.equal(routeTo(task, task.place, task.place, { x: st.at.x, y: st.at.y + 3 }), `Walk to the ${task.title} desk`);
});

test("first run: a player who never works gets the first text after 60 game minutes", () => {
  for (const input of [stay("hostel"), { place: "hostel", working: false } as In]) {
    let s = newGame("normal", 1, { firstRun: true });
    const start = s.minute;
    s = until(s, input, (g) => g.minute >= start + 59);
    assert.equal(s.tutorial?.released, false);
    assert.equal(s.activeText, null);
    s = until(s, input, (g) => g.activeText !== null);
    assert.equal(s.activeText?.id, "text-1");
    assert.ok(s.minute >= start + 60 && s.minute < start + 62, `${s.minute}`);
  }
});

import {
  CLASS_EARLY_MINUTES, CLASS_MINUTES, CLASS_SIGN_MINUTES, CLASS_STARTS, END_MINUTE, MINUTES_PER_SECOND, PEOPLE, PLACES, START_MINUTE, START_TRUST,
  STAT_TASK_PREFIX, doneAsk, makeScript, makeTasks,
} from "./content.ts";
import { FLAGS } from "./flags.ts";
import { CHASE_FROM_MINUTE, MAX_CHASES, WARN_AFTER, advance, chaseText } from "./campus/chase.ts";
import { isCloseCall, isFalse, madeTrue } from "./campus/claims.ts";
import type { PctClaim } from "./campus/claims.ts";
import { MAPS } from "./over/maps.ts";
import type { MapId, Tile } from "./over/types.ts";
import { PIP_COST } from "./boss/contract.ts";
import type { Pips, Stats } from "./boss/contract.ts";
import type { PropEffect } from "./over/props.ts";
import { formatTime, pct } from "./progress.ts";
import type {
  Claim, ClaimSnapshot, DoneNotice, ExcuseType, GameState, Lie, Mode, NpcId, PersonId, PlaceId, Receipt, ReplyResult, Task, TaskId, TextPrompt, Verdict, Where,
} from "./types.ts";

const EPS = 1e-6;
const FIRST_LEAK_SECONDS = 15;
const FIXED_LEAKS = [840, 1080];
const HONEST_LIMIT = 2;
const MAX_PIPS: Pips = 2;

export const WEEK = {
  FAVOURS_PER_DAY: 1,
  GOODWILL: 3,
  COVER_SHARE: 0.5,
  DEADLINE_SHIFT: 60,
  REPAIR_TRUST: 30,
};

const clean = (x: number) => Math.round(x * 1e9) / 1e9;

const NO_PIPS = (): Stats => ({ food: 0, strength: 0, focus: 0 });
const NO_STAT_WORK = (): Record<keyof Stats, number> => ({ food: 0, strength: 0, focus: 0 });

// Foresight (focus) is earned by attending class. A class can be started from CLASS_EARLY_MINUTES
// before to CLASS_EARLY_MINUTES after its start. Once started (progress > 0) attending may run on
// until the 45 minutes are done, so the window then ends at start + early + CLASS_MINUTES.
export function focusOpen(minute: number, progress: number): boolean {
  return CLASS_STARTS.some((s) => (progress > EPS
    ? minute >= s - CLASS_EARLY_MINUTES && minute <= s + CLASS_EARLY_MINUTES + CLASS_MINUTES
    : minute >= s - CLASS_EARLY_MINUTES && minute <= s + CLASS_EARLY_MINUTES));
}

// The next class that can still be sat down for, as a game minute (null after the last one).
export function nextClassStart(minute: number): number | null {
  const next = CLASS_STARTS.find((s) => minute < s + CLASS_EARLY_MINUTES);
  return next ?? null;
}

// True in the 15 minutes before a class: the classroom door shows the sign.
export function classSoon(minute: number): boolean {
  return CLASS_STARTS.some((s) => minute >= s - CLASS_SIGN_MINUTES && minute < s);
}

// "stat:food" -> "food". Anything else is not a day-stat station.
export function statOf(taskId: TaskId | null | undefined): keyof Stats | null {
  if (!taskId?.startsWith(STAT_TASK_PREFIX)) return null;
  const key = taskId.slice(STAT_TASK_PREFIX.length);
  return key === "food" || key === "strength" || key === "focus" ? key : null;
}

// The game as the overworld sees it: each stat that is not maxed out appears as an open station
// task, so the normal work controls (E / Space) can run it. View only: never store this object.
export function withStatTasks(s: GameState): GameState {
  const pips = s.pips ?? NO_PIPS();
  const extra: Task[] = (["food", "strength", "focus"] as const)
    .filter((k) => pips[k] < MAX_PIPS)
    .map((k) => ({
      id: `${STAT_TASK_PREFIX}${k}`,
      title: k,
      owner: "iyer",
      place: "classroom",
      deadline: Infinity,
      workMinutes: PIP_COST[k],
      progress: 0,
      optional: true,
      status: "open",
    }));
  return { ...s, tasks: [...s.tasks, ...extra] };
}

export function newGame(mode: Mode, seed: number, opts: { firstRun?: boolean } = {}): GameState {
  return {
    reaction: null,
    missedNotice: null,
    chase: null,
    chases: 0,
    tutorial: opts.firstRun && FLAGS.firstMinute ? { worked: 0, atDesk: false, released: false } : null,
    pips: NO_PIPS(),
    statWork: NO_STAT_WORK(),
    mode,
    seed,
    minute: START_MINUTE,
    realSeconds: 0,
    place: "outside",
    trust: { iyer: START_TRUST, kavya: START_TRUST, arjun: START_TRUST },
    tasks: makeTasks(seed, mode),
    script: makeScript(seed, mode),
    nextText: 0,
    activeText: null,
    followupUsed: false,
    honestUsed: 0,
    lies: [],
    firstLieAtSeconds: null,
    leaksDone: [],
    leakPending: false,
    receipts: [],
    over: null,
    doneNotices: [],
    npcHelped: [],
    chaiBoost: false,
    chaiTaskId: null,
    honestTasks: [],
    keptWordTasks: [],
    lastFeedback: null,
  };
}

const NPC_HELP_PLACE: Record<"rohan" | "meera", PlaceId> = {
  rohan: "hostel",
  meera: "classroom",
};

function helpTarget(s: GameState, place: PlaceId): Task | undefined {
  return s.tasks
    .filter((t) => t.status === "open" && t.place === place && t.progress < 0.9 * t.workMinutes - EPS)
    .sort((a, b) => a.deadline - b.deadline)[0];
}

export function canNpcHelp(s: GameState, npcId: NpcId): boolean {
  if (s.over || s.npcHelped?.includes(npcId)) return false;
  if (npcId === "chotu") return s.tasks.some((t) => t.status === "open");
  return helpTarget(s, NPC_HELP_PLACE[npcId]) !== undefined;
}

export function applyNpcHelp(s: GameState, npcId: NpcId): GameState {
  if (!canNpcHelp(s, npcId)) return s;
  const npcHelped: NpcId[] = [...(s.npcHelped ?? []), npcId];
  if (npcId === "chotu") {
    return { ...s, npcHelped, chaiBoost: true, chaiTaskId: null };
  }
  const target = helpTarget(s, NPC_HELP_PLACE[npcId]);
  if (!target) return s;
  const cap = clean(0.9 * target.workMinutes);
  const nextProgress = clean(Math.min(target.progress + 0.2 * target.workMinutes, cap));
  return {
    ...s,
    npcHelped,
    tasks: s.tasks.map((t) => (t.id === target.id ? { ...t, progress: nextProgress } : t)),
  };
}

function addTrust(trust: Record<PersonId, number>, person: PersonId, change: number): Record<PersonId, number> {
  return { ...trust, [person]: Math.min(100, Math.max(0, trust[person] + change)) };
}

const SHORT_NAMES: Record<string, string> = { report: "report", poster: "poster", playlist: "playlist", lab: "lab record", deck: "deck" };
const TUTORIAL_WORK_SECONDS = 5;
const TUTORIAL_MAX_MINUTES = 60; // then the texts start anyway

const missedLine = (t: Task) =>
  `${PEOPLE[t.owner].name}'s ${SHORT_NAMES[t.id] ?? t.title.toLowerCase()}: missed.${t.optional ? "" : " -35 trust"}`;

// Standing next to a desk. With no tile (the rooms view) being in a room is enough.
function atDesk(place: Where, map?: MapId, tile?: Tile): boolean {
  if (!map || !tile) return place !== "outside";
  return MAPS[map].stations.some((st) => Math.abs(st.at.x - tile.x) + Math.abs(st.at.y - tile.y) === 1);
}

const anyZero = (trust: Record<PersonId, number>) => Object.values(trust).some((t) => t <= 0);
const isLost = (trust: Record<PersonId, number>, week?: boolean) =>
  week ? Object.values(trust).every((t) => t <= 0) : anyZero(trust);

// Nothing can be due after the day ends, however far it was extended.
const due = (t: Task) => Math.min(t.deadline, END_MINUTE);

// Spends `minutes` of work on the open tasks here, earliest deadline first (or only `taskId` if given).
function work(
  tasks: Task[],
  place: Where,
  minutes: number,
  taskId?: TaskId | null,
  chaiBoost = false,
  chaiTaskId: TaskId | null = null,
): { tasks: Task[]; chaiBoost: boolean; chaiTaskId: TaskId | null } {
  const out = [...tasks];
  const here = out
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.status === "open" && t.place === place && (taskId == null || t.id === taskId))
    .sort((a, b) => a.t.deadline - b.t.deadline);
  let left = minutes;
  let boost = chaiBoost;
  let boostTask = chaiTaskId;
  for (const { t, i } of here) {
    if (left <= EPS) break;
    if (boost) {
      boostTask = boostTask ?? t.id;
      if (boostTask === t.id) {
        const used = Math.min(left * 1.5, t.workMinutes - t.progress);
        const progress = clean(t.progress + used);
        const done = progress >= t.workMinutes - EPS;
        out[i] = done
          ? { ...t, progress: t.workMinutes, status: "done" }
          : { ...t, progress };
        left -= used / 1.5;
        if (done) {
          boost = false;
          boostTask = null;
        }
        continue;
      }
      boost = false;
      boostTask = null;
    }
    const used = Math.min(left, t.workMinutes - t.progress);
    const progress = clean(t.progress + used);
    out[i] = progress >= t.workMinutes - EPS
      ? { ...t, progress: t.workMinutes, status: "done" }
      : { ...t, progress };
    left -= used;
  }
  return { tasks: out, chaiBoost: boost, chaiTaskId: boostTask };
}

type PromptAction = "open" | "done" | "skip";

function promptAction(prompt: TextPrompt, tasks: Task[]): { action: PromptAction; owner: PersonId } {
  const task = tasks.find((t) => t.id === prompt.taskId);
  if (task?.status === "done") return { action: "done", owner: task.owner };
  if (task?.status === "dropped") return { action: "skip", owner: task.owner };
  return { action: "open", owner: task?.owner ?? prompt.personId };
}

function applyDoneNotice(next: GameState, owner: PersonId, taskId: TaskId, id: string, minute: number): void {
  const alreadyRewarded = next.keptWordTasks?.includes(taskId) ?? false;
  if (!alreadyRewarded) {
    const wasHonest = FLAGS.honestyPays && (next.honestTasks?.includes(taskId) ?? false);
    const bonus = wasHonest ? 10 : 5;
    next.trust = addTrust(next.trust, owner, bonus);
    if (FLAGS.honestyPays) {
      next.keptWordTasks = [...(next.keptWordTasks ?? []), taskId];
      if (wasHonest) {
        next.lastFeedback = { text: "You kept your word. +10 trust.", kind: "kept", at: minute };
      }
    }
  }
  const notice: DoneNotice = { id, personId: owner, taskId, text: doneAsk(taskId), minute };
  next.doneNotices = [...(next.doneNotices ?? []), notice];
}

export function tick(
  s: GameState,
  dt: number,
  input: { place: Where; working: boolean; taskId?: TaskId | null; deferTexts?: boolean; map?: MapId; tile?: Tile; speed?: number },
): GameState {
  if (s.activeText || s.leakPending || s.over || !(dt > 0)) return s;

  let cur = s;
  if (!input.working && input.taskId?.startsWith("help:")) {
    const npcId = input.taskId.slice(5) as NpcId;
    if (npcId === "rohan" || npcId === "meera" || npcId === "chotu") {
      cur = applyNpcHelp(cur, npcId);
    }
  }

  // dt arrives already multiplied by a fast-forward; real-time timers must not speed up with it.
  const speed = input.speed ?? 1;
  // A long step stops at the next event so that nothing is skipped over.
  const stops = [END_MINUTE];
  if (cur.nextText < cur.script.length) stops.push(cur.script[cur.nextText].at);
  // Sitting in class: stop at each window edge so the attending check is exact.
  if (input.working && statOf(input.taskId) === "focus") {
    for (const s of CLASS_STARTS) {
      stops.push(s - CLASS_EARLY_MINUTES, s + CLASS_EARLY_MINUTES, s + CLASS_EARLY_MINUTES + CLASS_MINUTES);
    }
  }
  if (cur.banner && (cur.bannerLeft ?? 0) > EPS) stops.push(cur.minute + cur.bannerLeft! * MINUTES_PER_SECOND);
  for (const at of FIXED_LEAKS) if (!cur.leaksDone.includes(at)) stops.push(at);
  for (const t of cur.tasks) if (t.status === "open") stops.push(due(t));
  if (cur.firstLieAtSeconds !== null && !cur.leaksDone.includes(0)) {
    stops.push(cur.minute + (cur.firstLieAtSeconds + FIRST_LEAK_SECONDS - cur.realSeconds) * MINUTES_PER_SECOND * speed);
  }
  const chaseAt = cur.chase?.stage === "pending" ? cur.chase.warnAt
    : cur.chase?.stage === "coming" ? cur.chase.arriveAt : cur.chase?.until;
  if (chaseAt !== undefined) stops.push(cur.minute + (chaseAt - cur.realSeconds) * MINUTES_PER_SECOND * speed);
  const ahead = stops.map((at) => at - cur.minute).filter((d) => d > EPS);
  const step = Math.min(dt * MINUTES_PER_SECOND, ...ahead);

  let minute = clean(cur.minute + step);
  if (Math.abs(minute - Math.round(minute)) < EPS) minute = Math.round(minute);
  const realDt = step / MINUTES_PER_SECOND / speed;
  const realSeconds = clean(cur.realSeconds + realDt);

  // Day stats: game minutes spent at a stat station (same clock as tasks) fill the next pip.
  let pips = cur.pips ?? NO_PIPS();
  let statWork = cur.statWork ?? NO_STAT_WORK();
  const stat = input.working ? statOf(input.taskId) : null;
  // Attending counts only inside a class window. Steps stop at every window edge, so the start of
  // the step decides for the whole step.
  const attending = stat !== "focus" || focusOpen(cur.minute, statWork.focus);
  if (stat && pips[stat] < MAX_PIPS && step > 0 && attending) {
    const acc = clean(statWork[stat] + step);
    if (acc >= PIP_COST[stat] - EPS) {
      pips = { ...pips, [stat]: (pips[stat] + 1) as Pips };
      statWork = { ...statWork, [stat]: 0 };
    } else {
      statWork = { ...statWork, [stat]: acc };
    }
  }
  // Partial attending is lost once the class window has closed.
  if (statWork.focus > 0 && !focusOpen(minute, statWork.focus)) {
    statWork = { ...statWork, focus: 0 };
  }

  const worked = input.working
    ? work(cur.tasks, input.place, step, input.taskId, cur.chaiBoost ?? false, cur.chaiTaskId ?? null)
    : { tasks: cur.tasks, chaiBoost: cur.chaiBoost ?? false, chaiTaskId: cur.chaiTaskId ?? null };
  let tasks = worked.tasks;
  let trust = cur.trust;
  let keptWordTasks = cur.keptWordTasks ?? [];
  let lastFeedback = cur.lastFeedback ?? null;
  if (FLAGS.honestyPays) {
    const honestTasks = cur.honestTasks ?? [];
    for (const t of tasks) {
      if (t.status !== "done") continue;
      const wasOpen = cur.tasks.find((p) => p.id === t.id)?.status === "open";
      if (wasOpen && honestTasks.includes(t.id) && !keptWordTasks.includes(t.id)) {
        trust = addTrust(trust, t.owner, 10);
        keptWordTasks = [...keptWordTasks, t.id];
        lastFeedback = { text: "You kept your word. +10 trust.", kind: "kept", at: minute };
      }
    }
  }
  const justMissed: Task[] = [];
  tasks = tasks.map((t): Task => {
    if (t.status !== "open" || minute < due(t) - EPS) return t;
    if (!t.optional) trust = addTrust(trust, t.owner, -35);
    justMissed.push(t);
    return { ...t, status: "missed" };
  });

  const next: GameState = {
    ...cur,
    minute,
    realSeconds,
    place: input.place,
    tasks,
    trust,
    chaiBoost: worked.chaiBoost,
    chaiTaskId: worked.chaiTaskId,
    pips,
    statWork,
    keptWordTasks,
    lastFeedback,
  };
  if (justMissed.length && FLAGS.loudReactions) {
    next.missedNotice = {
      id: `missed-${justMissed.map((t) => t.id).join("-")}`,
      taskId: (justMissed.find((t) => !t.optional) ?? justMissed[0]).id,
      text: justMissed.map(missedLine).join(" "),
    };
  }
  if (isLost(trust, cur.week)) return { ...next, over: "lost", chase: null };

  const dayDone = minute >= END_MINUTE - EPS;
  if (next.chase) walk(next, dayDone, input);
  if (next.over) return next;

  if (next.tutorial && !next.tutorial.released) {
    const worksDesk = input.working && !stat && worked.tasks.some((t, i) => t.progress > cur.tasks[i].progress);
    const seconds = clean(next.tutorial.worked + (worksDesk ? realDt : 0));
    const released = seconds >= TUTORIAL_WORK_SECONDS - EPS || minute >= START_MINUTE + TUTORIAL_MAX_MINUTES - EPS;
    next.tutorial = { worked: seconds, atDesk: atDesk(input.place, input.map, input.tile), released };
    // The first text arrives now; a slow start pushes the later ones back so they do not pile up.
    if (released) next.script = cur.script.map((p, i) => ({ ...p, at: i === 0 ? minute : Math.max(p.at, minute + 45 * i) }));
  }

  const fired: number[] = [];
  if (!cur.week) {
    // While somebody is on the way over, no leak starts. It comes right after.
    const waiting = next.chase?.stage === "coming" && !dayDone;
    if (!waiting && cur.firstLieAtSeconds !== null && !cur.leaksDone.includes(0)
      && realSeconds >= next.firstLieAtSeconds! + FIRST_LEAK_SECONDS - EPS) fired.push(0);
    for (const at of FIXED_LEAKS) if (!waiting && !cur.leaksDone.includes(at) && minute >= at - EPS) fired.push(at);
  }
  const unpunished = !cur.week && (fired.length > 0 || dayDone) ? hasLeakContent(next) : false;
  if (fired.length) {
    next.leaksDone = [...cur.leaksDone, ...fired];
    next.leakPending = unpunished;
  }

  // At the end of the day leftover lies are judged by reckon(), which then decides the result.
  if (dayDone) {
    return unpunished ? { ...next, leakPending: true } : { ...next, over: "won" };
  }

  if (cur.banner) {
    const res = promptAction(cur.banner, tasks);
    if (res.action === "done") {
      applyDoneNotice(next, res.owner, cur.banner.taskId, cur.banner.id, minute);
      next.banner = null;
      next.bannerLeft = 0;
    } else if (res.action === "skip") {
      next.banner = null;
      next.bannerLeft = 0;
    } else {
      const bannerLeft = Math.max(0, clean((cur.bannerLeft ?? 0) - realDt));
      if (bannerLeft <= EPS && !next.leakPending && !next.over && !next.activeText) {
        next.activeText = cur.banner;
        next.followupUsed = false;
        next.banner = null;
        next.bannerLeft = 0;
      } else {
        next.bannerLeft = bannerLeft;
      }
    }
  }

  const holding = next.tutorial && !next.tutorial.released;
  if (!holding && !next.leakPending && !next.activeText && cur.nextText < next.script.length && minute >= next.script[cur.nextText].at - EPS) {
    const prompt = next.script[cur.nextText];
    const res = promptAction(prompt, tasks);
    if (res.action === "done") {
      applyDoneNotice(next, res.owner, prompt.taskId, prompt.id, minute);
      next.tutorial = null;
    } else if (res.action === "open") {
      if (input.deferTexts && cur.nextText > 0) {
        next.banner = prompt;
        next.bannerLeft = 8;
      } else {
        next.activeText = prompt;
        next.followupUsed = false;
      }
    }
    next.nextText = cur.nextText + 1;
  }
  return next;
}

function hasLeakContent(s: GameState): boolean {
  return s.lies.some((l) => !l.punished) || reckon(s).receipts.length > 0;
}

// Moves the person on their way over, and judges the lie when they get there. Mutates the fresh state `next`.
function walk(next: GameState, dayDone: boolean, input: { place: Where; map?: MapId; tile?: Tile }): void {
  const chase = next.chase!;
  const lie = next.lies.find((l) => l.id === chase.lieId);
  // The day has ended, or the leak got there first: nobody comes.
  if (chase.stage !== "arrived" && (dayDone || !lie || lie.punished)) {
    next.chase = null;
    return;
  }
  const res = advance(chase, next.realSeconds, next.minute, input);
  next.chase = res.chase;
  if (res.event === "warned") next.chases = (next.chases ?? 0) + 1;
  // The lie held: the first leak, if still to come, starts its 15 seconds again.
  if (res.event === "held" && !next.leaksDone.includes(0)) next.firstLieAtSeconds = next.realSeconds;
  if (res.event !== "caught" || !lie) return;

  const claim = lie.claims.find((c) => c.type === "place" && c.value === chase.claimed)!;
  const receipt: Receipt = {
    lieId: lie.id, personId: lie.personId, quote: claim.quote,
    claim: `Said they were ${whereWords(chase.claimed)}`,
    fact: `Was ${whereWords(lie.actualPlace)}`,
    verdict: "BUSTED", trustChange: -30,
  };
  next.trust = addTrust(next.trust, lie.personId, receipt.trustChange);
  next.lies = next.lies.map((l) => (l.id === lie.id ? { ...l, punished: true, madeTrue: heldClaims(l, next.tasks, next.week) } : l));
  next.receipts = [...next.receipts, receipt];
  next.lastFeedback = { text: `BUSTED. ${receipt.trustChange} trust.`, kind: "lie", at: next.minute };
  if (FLAGS.loudReactions) {
    next.reaction = { id: `caught-${next.seed}-${lie.id}`, personId: lie.personId, delta: receipt.trustChange, reason: chaseText(res.chase!) };
  }
  if (isLost(next.trust, next.week)) next.over = "lost";
}

const heldClaims = (lie: Lie, tasks: Task[], week?: boolean) => (FLAGS.claimBoard || week ? madeTrue(lie, tasks) : []);

const TASK_PATTERNS: [TaskId, RegExp][] = [
  ["report", /\breport\b/i],
  ["poster", /\bposter\b/i],
  ["playlist", /\bplaylist\b/i],
  ["lab", /\blab(?:\s+record)?\b/i],
  ["deck", /\bdeck\b/i],
];

function namedTasks(s: string): TaskId[] {
  return TASK_PATTERNS.filter(([, re]) => re.test(s)).map(([id]) => id);
}

function resolveProgressTask(text: string, quote: string, askedTaskId: TaskId): TaskId | null {
  const clauses = text.split(/[,;.!?\n]+|\s+(?:but|so)\s+/gi).map((c) => c.trim()).filter(Boolean);
  const qLower = quote.toLowerCase();
  const clause = qLower ? clauses.find((c) => c.toLowerCase().includes(qLower)) : undefined;
  if (clause) {
    const inClause = namedTasks(clause);
    if (inClause.length === 1) return inClause[0];
    if (inClause.length >= 2) return null;
  }
  const inText = namedTasks(text);
  if (inText.length === 1) return inText[0];
  if (inText.length >= 2) return null;
  return askedTaskId;
}

// "100% done" / "60% done" about a named task, read from the player's own words so that it
// counts whatever the model tagged or returned. Negated, future, asked or retracted ones do not.
const PCT_DONE = /\b(\d{1,3})\s*(?:%|percent\b)\s*(?:done|complete[d]?|finished|ready)\b/i;
const PCT_NOT_CLAIMED = /\b(not|no|never|nahi|nahin|will|shall|gonna|going to|once|when|if|until)\b|n['\u2019]t\b|['\u2019]ll\b/i;
const PCT_RETRACTED = /\b(lied|i\s+(?:said|told))\b/i;

function pctClaims(text: string, askedTaskId: TaskId): { taskId: TaskId; said: number; quote: string }[] {
  if (PCT_RETRACTED.test(text)) return [];
  const out: { taskId: TaskId; said: number; quote: string }[] = [];
  for (const [sentence] of text.matchAll(/[^.!?\n]+[.!?]*/g)) {
    if (sentence.includes("?")) continue;
    for (const clause of sentence.split(/[,;]|\b(?:and|but|so)\b/i)) {
      const m = PCT_DONE.exec(clause);
      if (!m || PCT_NOT_CLAIMED.test(clause)) continue;
      const named = namedTasks(clause);
      const taskId = named.length === 1 ? named[0] : named.length ? null : resolveProgressTask(text, m[0], askedTaskId);
      if (taskId) out.push({ taskId, said: Number(m[1]), quote: m[0] });
    }
  }
  return out;
}

function makeSnapshot(task: Task, place: Where, minute: number): ClaimSnapshot {
  const done = task.status === "done";
  return {
    taskId: task.id,
    taskName: task.title,
    pct: done ? 100 : pct(task),
    progress: done ? 1 : task.workMinutes > 0 ? clean(task.progress / task.workMinutes) : 0,
    place,
    minute,
  };
}

// The face pop-up, and whether they come to check in person.
export function answer(s: GameState, text: string, result: ReplyResult): GameState {
  const prompt = s.activeText;
  let next = settle(s, text, result);
  // Unchanged, or they are only asking again.
  if (!prompt || next === s || next.activeText) return next;
  if (next.tutorial && prompt.id === s.script[0]?.id) next = { ...next, tutorial: null };
  const lie = next.lies.length > s.lies.length ? next.lies[next.lies.length - 1] : null;

  if (FLAGS.loudReactions) {
    const delta = next.trust[prompt.personId] - s.trust[prompt.personId];
    const kind = next.lastFeedback !== s.lastFeedback ? next.lastFeedback?.kind : undefined;
    const reason = lie ? (s.mode === "nolies" ? "Caught lying." : "They believed you.")
      : kind === "honest" ? (next.lastFeedback!.text.includes("+1 hour") ? "Honest. +1 hour." : "Honest. No extra time.")
      : kind === "decline" ? "You said no."
      : kind === "ignored" ? "Left on read."
      : kind === "vague" ? "That told them nothing."
      : delta < 0 ? "Not what they wanted." : "That checks out.";
    next = { ...next, reaction: { id: `reply-${s.seed}-${prompt.id}`, personId: prompt.personId, delta, reason } };
  }

  if (FLAGS.caughtInPerson && lie && s.mode !== "nolies" && !next.over && !next.chase
    && (next.chases ?? 0) < MAX_CHASES && s.minute >= CHASE_FROM_MINUTE) {
    const claim = lie.claims.find((c) => c.type === "place" && c.value !== "outside" && c.value !== lie.actualPlace);
    if (claim?.type === "place") {
      next = {
        ...next,
        chase: { stage: "pending", lieId: lie.id, personId: lie.personId, claimed: claim.value as PlaceId, warnAt: next.realSeconds + WARN_AFTER },
      };
    }
  }
  return next;
}

function settle(s: GameState, text: string, result: ReplyResult): GameState {
  const prompt = s.activeText;
  if (!prompt || s.over) return s;

  const isUnclearResult = result.followup || (FLAGS.gibberishGuard && result.tag === "unclear");
  if (isUnclearResult && !s.followupUsed) {
    const ask = FLAGS.gibberishGuard ? "What does that mean?" : result.reply;
    return { ...s, activeText: { ...prompt, ask }, followupUsed: true };
  }
  // A second follow up counts as vague/ignored, and unclear text is never held against the player.
  const unclear = isUnclearResult;
  const rawClaims = unclear ? [] : result.claims;
  const claims: Claim[] = [];
  for (const c of rawClaims) {
    if (c.type === "progress") {
      const tid = resolveProgressTask(text, c.quote, prompt.taskId);
      if (tid === null) continue;
      const t = s.tasks.find((x) => x.id === tid);
      if (!t) continue;
      claims.push({ ...c, snapshot: c.snapshot ?? makeSnapshot(t, s.place, s.minute) });
    } else if (c.type === "task_done") {
      const t = s.tasks.find((x) => x.id === c.value) ?? s.tasks.find((x) => x.id === prompt.taskId);
      claims.push(t ? { ...c, snapshot: c.snapshot ?? makeSnapshot(t, s.place, s.minute) } : c);
    } else {
      claims.push(c);
    }
  }

  let falsePct = false;
  // Only a false percentage is added; a true one leaves the other claims as they are.
  for (const p of unclear ? [] : pctClaims(text, prompt.taskId)) {
    const t = s.tasks.find((x) => x.id === p.taskId);
    if (!t) continue;
    const snapshot = makeSnapshot(t, s.place, s.minute);
    const claim: PctClaim = p.said >= 100
      ? { type: "task_done", value: t.id, quote: p.quote, snapshot }
      : { type: "progress", value: "almost", quote: p.quote, snapshot, said: p.said };
    if (!isFalse(claim, { actualPlace: s.place, doneTaskIds: [] })) continue;
    for (let i = claims.length - 1; i >= 0; i--) {
      const c = claims[i];
      if ((c.type === "progress" || c.type === "task_done") && c.snapshot?.taskId === t.id) claims.splice(i, 1);
    }
    claims.push(claim);
    falsePct = true;
  }

  const task = s.tasks.find((t) => t.id === prompt.taskId);
  const snapProgress = claims.find((c): c is Extract<Claim, { snapshot?: ClaimSnapshot }> =>
    (c.type === "progress" || c.type === "task_done") && Boolean(c.snapshot)
  )?.snapshot?.progress;
  const taskProgress = snapProgress ?? (task && task.workMinutes > 0 ? clean(task.progress / task.workMinutes) : 0);
  // The truth is frozen at the moment of sending.
  const truth = {
    actualPlace: s.place,
    doneTaskIds: s.tasks.filter((t) => t.status === "done").map((t) => t.id),
    taskProgress,
  };
  const hasFalse = claims.some((c) => isFalse(c, truth));
  const hasCloseCall = claims.some((c) => isCloseCall(c, truth));
  const hasReason = claims.some((c) => c.type === "reason") || (result.excuse_type != null && result.excuse_type !== "other");
  const hasTrueAlmost = claims.some(
    (c) => c.type === "progress" && c.value === "almost" && !isFalse(c, truth) && !isCloseCall(c, truth),
  );
  if (hasTrueAlmost && !hasReason && !hasFalse && !hasCloseCall) {
    // No cost and no extra hour, but it counts as a straight answer: finishing keeps their word.
    const said = claims.flatMap((c) => (c.type === "progress" && c.value === "almost" ? [c] : []))[0]?.snapshot?.taskId ?? prompt.taskId;
    const honestTasks = s.honestTasks ?? [];
    return {
      ...s,
      activeText: null,
      followupUsed: false,
      honestTasks: honestTasks.includes(said) ? honestTasks : [...honestTasks, said],
      lastFeedback: FLAGS.honestyPays ? { text: "True. They believe you.", kind: "honest", at: s.minute } : s.lastFeedback,
    };
  }
  // Only true, checkable statements and no reason given: not an excuse, so no lie.
  const allTrue = result.tag === "excuse" && (result.excuse_type ?? "other") === "other" && claims.length > 0
    && claims.every((c) => c.type !== "reason" && !isFalse(c, truth) && !isCloseCall(c, truth));
  const taskDone = truth.doneTaskIds.includes(prompt.taskId);
  const tag = unclear || (allTrue && taskDone)
    ? "vague"
    : allTrue
      ? "honest"
      : (result.tag === "honest" && (hasFalse || hasCloseCall)) || (result.tag === "vague" && ((hasCloseCall && !hasFalse) || falsePct))
        ? "excuse"
        : result.tag;

  let trust = s.trust;
  let honestUsed = s.honestUsed;
  let extend = 0;
  let drop = false;
  let honestTasks = s.honestTasks ?? [];
  let lastFeedback = s.lastFeedback ?? null;
  let favourUsed = s.favourUsed ?? false;
  let coverBoost = 0;

  if (tag === "honest") {
    if (!honestTasks.includes(prompt.taskId)) {
      honestTasks = [...honestTasks, prompt.taskId];
    }
    if (FLAGS.honestyPays) {
      if (honestUsed < HONEST_LIMIT && task?.status === "open") {
        trust = addTrust(trust, prompt.personId, -4);
        honestUsed += 1;
        extend = 60;
        lastFeedback = { text: "Honest. -4 trust, +1 hour.", kind: "honest", at: s.minute };
      } else {
        trust = addTrust(trust, prompt.personId, -6);
        lastFeedback = { text: "Honest. -6 trust, no extra hour.", kind: "honest", at: s.minute };
      }
    } else {
      trust = addTrust(trust, prompt.personId, -10);
      if (honestUsed < HONEST_LIMIT && task?.status === "open") {
        honestUsed += 1;
        extend = 60;
      }
    }
    if (s.week && !favourUsed && task?.status === "open") {
      favourUsed = true;
      trust = addTrust(trust, prompt.personId, WEEK.GOODWILL);
      if (
        task.deadline + extend + WEEK.DEADLINE_SHIFT <= END_MINUTE &&
        (task.deadline - s.minute <= 120 || task.workMinutes - task.progress <= 30)
      ) {
        extend += WEEK.DEADLINE_SHIFT;
        lastFeedback = { text: `Favour — ${PEOPLE[prompt.personId].name} moved ${task.title} back an hour.`, kind: "honest", at: s.minute };
      } else {
        const remaining = task.workMinutes - task.progress;
        coverBoost = remaining > 1 ? Math.min(remaining - 1, Math.round(remaining * WEEK.COVER_SHARE)) : 0;
        lastFeedback = { text: `Favour — ${PEOPLE[prompt.personId].name} covered half of ${task.title}.`, kind: "honest", at: s.minute };
      }
    }
  } else if (tag === "excuse") {
    extend = 90;
    if (FLAGS.honestyPays) {
      lastFeedback = { text: "+1h 30m. They believed you.", kind: "lie", at: s.minute };
    }
  } else if (tag !== "vague" || hasFalse
    || !claims.some((c) => c.type === "task_done" && !isFalse(c, truth))) {
    trust = addTrust(trust, prompt.personId, -10);
    drop = tag === "decline";
    if (FLAGS.honestyPays) {
      lastFeedback = unclear
        ? { text: "Left on read. -10 trust.", kind: "ignored", at: s.minute }
        : drop
          ? { text: task?.optional ? "Dropped. -10 trust." : "Refused. -10 trust.", kind: "decline", at: s.minute }
          : { text: "Vague reply. -10 trust.", kind: "vague", at: s.minute };
    }
  }

  const tasks = s.tasks.map((t): Task => {
    if (t.id !== prompt.taskId || t.status !== "open") return t;
    if (drop && t.optional) return { ...t, status: "dropped" };
    return {
      ...t,
      ...(extend ? { deadline: t.deadline + extend } : {}),
      ...(coverBoost ? { progress: t.progress + coverBoost } : {}),
    };
  });

  const lied = tag === "excuse" || hasFalse || hasCloseCall;
  if (lied && FLAGS.honestyPays) {
    lastFeedback = { text: "+1h 30m. They believed you.", kind: "lie", at: s.minute };
  }

  let next: GameState = {
    ...s,
    trust,
    honestUsed,
    tasks,
    activeText: null,
    followupUsed: false,
    honestTasks,
    lastFeedback,
    ...(favourUsed ? { favourUsed: true } : {}),
  };
  if (lied) {
    const reason = claims.find((c) => c.type === "reason");
    const lie: Lie = {
      id: `lie-${s.lies.length + 1}`,
      at: s.minute,
      personId: prompt.personId,
      taskId: prompt.taskId,
      text,
      excuseType: (unclear ? null : result.excuse_type) ?? reason?.value ?? null,
      claims,
      ...truth,
      punished: false,
    };
    next = { ...next, lies: [...s.lies, lie], firstLieAtSeconds: s.firstLieAtSeconds ?? s.realSeconds };
    if (s.mode === "nolies") return { ...reckon(next).state, over: "lost" };
  } else if (s.week === true) {
    const checkable = claims.filter((c) => c.type === "place" || c.type === "task_done" || c.type === "progress");
    if (checkable.length > 0) {
      const entry: Lie = {
        id: `true-${(s.trueClaims?.length ?? 0) + 1}`,
        at: s.minute,
        personId: prompt.personId,
        taskId: prompt.taskId,
        text,
        excuseType: null,
        claims: checkable,
        ...truth,
        punished: false,
      };
      next = { ...next, trueClaims: [...(s.trueClaims ?? []), entry] };
    }
  }
  if (isLost(next.trust, s.week)) return { ...next, over: "lost" };
  return next;
}

export function expire(s: GameState): GameState {
  if (!s.activeText || s.over) return s;
  // Silence is final: no follow up after the fuse runs out.
  const next = answer(s, "", {
    tag: "vague", excuse_type: null, claims: [], reply: "", followup: false, offline: true,
  });
  const reaction = next.reaction && next.reaction !== s.reaction ? { ...next.reaction, reason: "Left on read." } : next.reaction;
  return FLAGS.honestyPays
    ? { ...next, reaction, lastFeedback: { text: "Left on read. -10 trust.", kind: "ignored", at: s.minute } }
    : { ...next, reaction };
}

const EXCUSE_WORDS: Record<ExcuseType, string> = {
  wifi: "wifi",
  health: "health",
  family: "family",
  transport: "transport",
  other_work: "other work",
  tech: "tech trouble",
  other: "something else",
};

const whereWords = (w: Where) => (w === "outside" ? "outside" : `at the ${PLACES[w].name.toLowerCase()}`);

// One receipt per lie, plus one for every further false claim in the same message.
function judge(lie: Lie, all: Lie[], tasks: Task[], doneClaims?: ReadonlySet<string>, week?: boolean): Receipt[] {
  const receipt = (verdict: Verdict, trustChange: number, claim: string, fact: string, quote?: string): Receipt => ({
    lieId: lie.id, personId: lie.personId, quote: quote || lie.text, claim, fact, verdict, trustChange,
  });
  const title = (id: string) => (tasks.find((t) => t.id === id)?.title ?? id).toLowerCase();
  const progressClaim = (value: "almost" | "started") =>
    value === "almost" ? "Said it was almost done" : "Said they were on it";
  const progressFact = (
    snap: ClaimSnapshot | undefined,
    fallbackId: string,
    fallbackPct: number,
    fallbackMinute: number,
  ) => {
    const id = snap?.taskId ?? fallbackId;
    const t = tasks.find((x) => x.id === id);
    const name = snap?.taskName ?? t?.title ?? id;
    const atPct = snap?.pct ?? fallbackPct;
    const atTime = formatTime(snap?.minute ?? fallbackMinute);
    const nowPct = t ? (t.status === "done" ? 100 : pct(t)) : atPct;
    const diff = Math.abs(nowPct - atPct);
    return `${name} was at ${atPct}% when you said this (${atTime})${diff >= 10 ? `, now ${nowPct}%` : ""}`;
  };

  // A claim made true before the leak reached it is not held against the player.
  // A message costs trust once: if walk() already punished it in person, remaining false claims are 0-trust.
  const held = heldClaims(lie, tasks, week);
  const busted: Receipt[] = [];
  const subjects = new Set<string>();
  for (let i = 0; i < lie.claims.length; i++) {
    const c = lie.claims[i];
    if (c.type === "reason" || held.includes(i) || !isFalse(c, lie)) continue;
    const subject = c.type === "place"
      ? `place:${c.value}`
      : `task:${c.snapshot?.taskId ?? (c.type === "task_done" ? c.value : lie.taskId)}`;
    if (subjects.has(subject)) continue;
    let claimText: string;
    let factText: string;
    if (c.type === "place") {
      claimText = `Said they were ${whereWords(c.value)}`;
      factText = `Was ${whereWords(lie.actualPlace)}`;
    } else if (c.type === "task_done") {
      claimText = `Said the ${title(c.snapshot?.taskId ?? c.value)} was done`;
      factText = progressFact(c.snapshot, c.value, lie.doneTaskIds.includes(c.value) ? 100 : 0, lie.at);
    } else {
      const said = (c as PctClaim).said;
      claimText = said != null
        ? `Said the ${title(c.snapshot?.taskId ?? lie.taskId)} was ${said}% done`
        : progressClaim(c.value);
      factText = progressFact(c.snapshot, lie.taskId, Math.round((lie.taskProgress ?? 0) * 100), lie.at);
    }
    if (doneClaims?.has(claimText)) continue;
    subjects.add(subject);
    const cost = !lie.punished && busted.length === 0 ? -30 : 0;
    busted.push(receipt("BUSTED", cost, claimText, factText, c.quote));
  }
  if (busted.length) return busted;
  if (lie.punished) return [];

  const quote = (lie.claims.find((c) => c.type === "reason") ?? lie.claims[0])?.quote;
  const type = lie.excuseType;
  const said = type ? `Blamed ${EXCUSE_WORDS[type]}` : "Gave an excuse";
  if (type && type !== "other") {
    const idx = all.findIndex((o) => o.id === lie.id);
    const others = all.filter((o) => o.personId !== lie.personId && o.excuseType && o.excuseType !== "other");
    const earlierDiff = others.find((o) => o.excuseType !== type && all.indexOf(o) < idx);
    if (earlierDiff) {
      return [receipt("BUSTED", -30, said,
        `Told ${PEOPLE[earlierDiff.personId].name} it was ${EXCUSE_WORDS[earlierDiff.excuseType!]}`, quote)];
    }
    const laterDiff = others.find((o) => o.excuseType !== type && all.indexOf(o) > idx);
    if (laterDiff) {
      return [receipt("CONTRADICTED", 0, said,
        `Told ${PEOPLE[laterDiff.personId].name} it was ${EXCUSE_WORDS[laterDiff.excuseType!]}`, quote)];
    }
    if (others.length) {
      return [receipt("WIFI_AGAIN", -15, said,
        `Told ${PEOPLE[others[0].personId].name} the same thing`, quote)];
    }
  }
  const close = lie.claims.find((c, i) => !held.includes(i) && isCloseCall(c, lie));
  if (close?.type === "progress") {
    return [receipt("CLOSE_CALL", 0, progressClaim(close.value),
      progressFact(close.snapshot, lie.taskId, Math.round((lie.taskProgress ?? 0) * 100), lie.at),
      close.quote)];
  }
  const made = lie.claims[held[0]];
  if (made?.type === "progress" || made?.type === "task_done") {
    const snap = made.snapshot!;
    return [receipt("CLOSE_CALL", 0, made.type === "task_done" ? `Said the ${title(snap.taskId)} was done` : progressClaim(made.value),
      `${snap.taskName} was at ${snap.pct}% when you said this (${formatTime(snap.minute)}). You made it true`, made.quote)];
  }
  return [receipt("CLOSE_CALL", 0, said, "Nobody can prove otherwise", quote)];
}

// Judges every lie not judged yet, and any remaining unreceipted false claims on lies caught in person.
export function reckon(s: GameState): { state: GameState; receipts: Receipt[] } {
  const receipts = s.lies.flatMap((l) => {
    const done = new Set(s.receipts.filter((r) => r.lieId === l.id).map((r) => r.claim));
    return judge(l, s.lies, s.tasks, done, s.week);
  });
  const trust = receipts.reduce((t, r) => addTrust(t, r.personId, r.trustChange), s.trust);
  let over = s.over;
  if (!over && isLost(trust, s.week)) over = "lost";
  if (!over && s.minute >= END_MINUTE - EPS) over = "won";
  return {
    state: {
      ...s,
      trust,
      lies: s.lies.map((l) => (l.punished ? l : { ...l, punished: true, madeTrue: heldClaims(l, s.tasks, s.week) })),
      chase: s.chase?.stage === "arrived" || s.minute < END_MINUTE - EPS ? s.chase : null,
      receipts: [...s.receipts, ...receipts],
      leakPending: false,
      over,
    },
    receipts,
  };
}

export function score(s: GameState): number {
  return Math.max(0,
    s.tasks.filter((t) => t.status === "done").length
    + Object.values(s.trust).reduce((a, b) => a + b, 0)
    - 15 * s.lies.length);
}

// Applies a prop's game effect to the run. Pure: returns a new state. Foresight never drops below 0.
// The lab record gains `labPct` percent of its work, never past 90% (a finished record is left alone).
export function applyPropEffect(s: GameState, effect: PropEffect): GameState {
  let next = s;
  if (effect.foresight !== undefined) {
    const pips = s.pips ?? NO_PIPS();
    next = { ...next, pips: { ...pips, focus: Math.max(0, pips.focus - 1) as Pips } };
  }
  if (effect.minutes !== undefined) {
    next = { ...next, minute: Math.min(END_MINUTE, next.minute + effect.minutes) };
  }
  if (effect.labPct !== undefined) {
    next = {
      ...next,
      tasks: next.tasks.map((t) => {
        if (t.id !== "lab" || t.status !== "open") return t;
        const cap = t.workMinutes * 0.9;
        return { ...t, progress: Math.max(t.progress, Math.min(cap, t.progress + (t.workMinutes * effect.labPct!) / 100)) };
      }),
    };
  }
  return next;
}

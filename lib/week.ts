// Pure week/rumor state machine for Finals Week (W2). No DOM, no side effects.
// TS rules: explicit ".ts" import extensions, erasable syntax only.

import { PEOPLE, PLACES, START_TRUST } from "./content.ts";
import { WEEK, newGame, reckon } from "./rules.ts";
import { isCloseCall, isFalse, madeTrue } from "./campus/claims.ts";
import { offlineReply } from "./offline.ts";
import type { Claim, GameState, Lie, PersonId, Receipt, Task, Where } from "./types.ts";

import type { ReportState } from "./report.ts";
export type { ReportState };

export type Step = "morning" | "day" | "leak" | "duel" | "night" | "done";
export type CardKind = "place" | "done" | "progress";
export type CardState = "OPEN" | "TRUE_NOW" | "OWNED" | "BUSTED";

export type Card = {
  id: string;
  day: number;
  quote: string;
  heardBy: PersonId;
  kind: CardKind;
  truth: string;
  checkBy: PersonId;
  checkDay: number;
  state: CardState;
  knownBy: PersonId[];
  wasTrue: boolean;
  becameTrue?: boolean;
  source?: string;
  claim?: Claim;
  snapshotTruth?: { actualPlace: Where; doneTaskIds: string[]; taskProgress?: number };
};

export type DaySnapshot = {
  game: GameState;
  said: string[];
  chats: unknown;
  props: unknown;
};

export type Week = {
  v: 1;
  seed: number;
  day: number;
  step: Step;
  trust: Record<PersonId, number>;
  cards: Card[];
  morning: { trust: Record<PersonId, number>; cards: Card[] };
  current: DaySnapshot | null;
  retries?: number; // how often today was lost and replayed
  leak?: { receipts: Receipt[]; lies: Lie[] } | null;
  duel?: { left: number; hp: number };
  report?: ReportState | null;
  plays?: number;
  paid?: string[];
  repairs?: Partial<Record<PersonId, number>>;
  zeroTonight?: PersonId[];
};

export function sourceKey(lieId: string, day: number): string {
  return `${day}:${lieId}`;
}

export type CheckResult = {
  cardId: string;
  state: CardState;
  trustChange: number;
  text: string;
};

const PEOPLE_IDS = Object.keys(PEOPLE) as PersonId[];
const CARD_ID_RE = /^d[1-7]-lie-([1-9]\d*)$/;

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function hash(a: number, b: number | string): number {
  const s = `${a}|${b}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, n));
}

function clampTrust(trust: Record<PersonId, number>): Record<PersonId, number> {
  const out = {} as Record<PersonId, number>;
  for (const p of PEOPLE_IDS) out[p] = clamp100(trust[p] ?? 0);
  return out;
}

function cardNum(id: string): number {
  const m = CARD_ID_RE.exec(id);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

function cardKey(day: number, quote: string): string {
  return `${day}|${quote}`;
}

/** What a card says once it is settled. True claims never read like a lie that got away. */
export function settledLine(card: Card): string {
  if (card.state === "BUSTED") return "It didn't hold up.";
  if (card.state === "OWNED") return "You owned it before the check came.";
  if (card.state !== "TRUE_NOW") return "";
  if (card.wasTrue) return "It was true. Nothing to carry.";
  const days = Math.max(1, card.checkDay - card.day);
  return `You made it true in time. You still carried it for ${days} day${days === 1 ? "" : "s"}.`;
}

// Only lies weigh on the player: a true claim is never busted, however many are open.
function capOpenCards(w: Week): void {
  const openByAge = w.cards
    .filter((c) => c.state === "OPEN" && !c.wasTrue && !c.becameTrue)
    .sort((a, b) => a.day - b.day || cardNum(a.id) - cardNum(b.id));
  if (openByAge.length <= 5) return;
  for (const c of openByAge.slice(0, openByAge.length - 5)) {
    c.state = "BUSTED";
  }
}

function whereLabel(w: Where): string {
  return w === "outside" ? "outside" : `at the ${PLACES[w].name.toLowerCase()}`;
}

function truthSnapshotText(claim: Claim, lie: Lie): string {
  if (claim.type === "place") {
    return `Was ${whereLabel(lie.actualPlace)}`;
  }
  if (claim.type === "task_done") {
    if (claim.snapshot) return `${claim.snapshot.taskName} was at ${claim.snapshot.pct}%`;
    return lie.doneTaskIds.includes(claim.value) ? "Was done" : "Not done yet";
  }
  if (claim.type === "progress") {
    if (claim.snapshot) return `${claim.snapshot.taskName} was at ${claim.snapshot.pct}%`;
    return `Was at ${Math.round((lie.taskProgress ?? 0) * 100)}%`;
  }
  return "";
}

function claimKind(claim: Claim): CardKind {
  if (claim.type === "place") return "place";
  if (claim.type === "task_done") return "done";
  return "progress";
}

function isClaimMadeTrueNow(card: Card, tasks: readonly Task[]): boolean {
  if (card.kind === "place" || !card.claim) return false;
  if (card.claim.type !== "task_done" && card.claim.type !== "progress") return false;
  if (card.claim.snapshot && card.snapshotTruth) {
    const synthetic: Lie = {
      id: card.id,
      at: 0,
      personId: card.heardBy,
      taskId: card.claim.type === "task_done" ? card.claim.value : card.claim.snapshot.taskId,
      text: card.quote,
      excuseType: null,
      claims: [card.claim],
      actualPlace: card.snapshotTruth.actualPlace,
      doneTaskIds: [...card.snapshotTruth.doneTaskIds],
      taskProgress: card.snapshotTruth.taskProgress,
      punished: false,
    };
    return madeTrue(synthetic, tasks).length > 0;
  }
  if (card.claim.type === "task_done") {
    return tasks.some((t) => t.id === card.claim!.value && t.status === "done");
  }
  return false;
}

const OWN_REPLIES: Record<PersonId, string> = {
  iyer: "Noted. I prefer this version.",
  kavya: "ok ouch!! but thank you for saying it",
  arjun: "respect. painful, but respect",
};

/** Fresh week: day 1, morning, everyone at START_TRUST, no cards. */
export function newWeek(seed: number): Week {
  const trust = {} as Record<PersonId, number>;
  for (const p of PEOPLE_IDS) trust[p] = START_TRUST;
  return {
    v: 1,
    seed,
    day: 1,
    step: "morning",
    trust: { ...trust },
    cards: [],
    morning: { trust: { ...trust }, cards: [] },
    current: null,
  };
}

/** Build today's game from the week state; idempotent while step === "day". */
export function startDay(w: Week): { week: Week; game: GameState } {
  if (w.step === "day" && w.current) {
    return { week: w, game: w.current.game };
  }
  const next = deepClone(w);
  const g = newGame("normal", hash(next.seed, next.day));
  g.week = true;
  g.trust = clampTrust(next.trust);
  g.tasks = g.tasks.map((t) => ((g.trust[t.owner] ?? 0) <= 0 ? { ...t, status: "dropped" } : t));

  next.step = "day";
  next.current = { game: g, said: [], chats: null, props: null };
  return { week: next, game: g };
}

/** Run due morning checks for OPEN cards; busts liars, clears the honest. */
export function checks(w: Week): { week: Week; results: CheckResult[] } {
  const results: CheckResult[] = [];
  if (w.step !== "morning") return { week: w, results };

  const next = deepClone(w);
  const tasks: Task[] = next.current?.game.tasks ?? [];
  const preTrust: Record<PersonId, number> = { ...next.trust };
  const paid = new Set(next.paid ?? []);

  for (const card of next.cards) {
    if (card.state !== "OPEN" || card.checkDay !== next.day) continue;

    const pass =
      card.kind === "place"
        ? card.wasTrue
        : card.wasTrue || card.becameTrue === true || isClaimMadeTrueNow(card, tasks);

    if (pass) {
      card.state = "TRUE_NOW";
      results.push({
        cardId: card.id,
        state: card.state,
        trustChange: 0,
        text: settledLine(card),
      });
    } else {
      card.state = "BUSTED";
      if (card.source && paid.has(card.source)) {
        results.push({
          cardId: card.id,
          state: card.state,
          trustChange: 0,
          text: `${PEOPLE[card.checkBy].name} checked. Already settled.`,
        });
      } else {
        next.trust[card.checkBy] = clamp100((next.trust[card.checkBy] ?? 0) - 30);
        if (card.source) paid.add(card.source);
        results.push({
          cardId: card.id,
          state: card.state,
          trustChange: -30,
          text: `${PEOPLE[card.checkBy].name} checked. It didn't hold up. -30 trust.`,
        });
      }
    }
  }

  if (paid.size > 0) next.paid = [...paid];

  // If this morning's check charges wiped everyone out, refund them (keeping card states)
  // so the day can still be played without an unrecoverable loop.
  if (PEOPLE_IDS.every((p) => (next.trust[p] ?? 0) <= 0)) {
    for (const p of PEOPLE_IDS) next.trust[p] = preTrust[p] ?? 0;
  }

  next.morning = deepClone({ trust: next.trust, cards: next.cards });
  return { week: next, results };
}

/** Own up to an OPEN card at night or morning; costs trust with heardBy. */
export function own(
  w: Week,
  cardId: string,
  text: string,
): { week: Week; ok: boolean; cost: number; reply: string } {
  const card = w.cards.find((c) => c.id === cardId);
  if (!card || card.state !== "OPEN" || (w.step !== "night" && w.step !== "morning")) {
    return { week: w, ok: false, cost: 0, reply: "You can't own that right now." };
  }

  if (card.wasTrue || card.becameTrue) {
    return { week: w, ok: false, cost: 0, reply: "That one was true. There is nothing to own." };
  }

  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { week: w, ok: false, cost: 0, reply: "Say it out loud if you mean it." };
  }

  const r = offlineReply({ personId: card.heardBy, taskId: "report", text, ask: "Be honest." });
  if (r.tag !== "honest") {
    return { week: w, ok: false, cost: 0, reply: r.reply };
  }

  const next = deepClone(w);
  const target = next.cards.find((c) => c.id === cardId)!;
  const diff = next.day - target.day;
  const cost = diff <= 0 ? 5 : diff === 1 ? 10 : 20;
  next.trust[target.heardBy] = clamp100((next.trust[target.heardBy] ?? 0) - cost);
  target.state = "OWNED";
  if (target.source) {
    const paid = new Set(next.paid ?? []);
    paid.add(target.source);
    next.paid = [...paid];
  }
  return { week: next, ok: true, cost, reply: OWN_REPLIES[target.heardBy] ?? r.reply };
}

/** Fold the played game back into the week: trust, new cards, cap 5, step "leak" (day 1) or "night". */
export function endDay(w: Week, game: GameState): Week {
  if ((w.step === "leak" && w.leak) || w.step === "night") return w;

  const next = deepClone(w);
  const paid = new Set(next.paid ?? []);
  const isMonday = next.day === 1;

  let finalGame = game;
  const exposedLieIds = new Set<string>();
  const inPersonReceipts = (game.receipts ?? []).map((r) => ({ ...r, trustChange: 0 }));
  for (const r of inPersonReceipts) {
    paid.add(sourceKey(r.lieId, next.day));
  }

  if (isMonday) {
    const reckoned = reckon({ ...game, week: true });
    finalGame = reckoned.state;
    const leakReceipts: Receipt[] = [...inPersonReceipts, ...reckoned.receipts];
    next.leak = { receipts: leakReceipts, lies: deepClone(reckoned.state.lies) };
    for (const r of leakReceipts) {
      if (r.trustChange < 0 || r.verdict === "BUSTED" || r.verdict === "WIFI_AGAIN") {
        exposedLieIds.add(r.lieId);
        paid.add(sourceKey(r.lieId, next.day));
      }
    }
  }

  for (const p of PEOPLE_IDS) {
    const t = finalGame.trust[p];
    if (typeof t === "number" && Number.isFinite(t)) {
      next.trust[p] = clamp100(t);
    }
  }

  const receipts = finalGame.receipts ?? [];
  const bustedLieIds = new Set(receipts.filter((r) => r.verdict === "BUSTED").map((r) => r.lieId));
  const seen = new Set(next.cards.map((c) => cardKey(c.day, c.quote)));

  let maxN = 0;
  for (const c of next.cards) {
    if (c.day === next.day) {
      const m = CARD_ID_RE.exec(c.id);
      if (m) maxN = Math.max(maxN, Number(m[1]));
    }
  }

  const ingest = (entries: readonly Lie[], allTrueSource: boolean): void => {
    for (const lie of entries) {
      const caught = !allTrueSource && (lie.punished === true || bustedLieIds.has(lie.id));
      if (caught) paid.add(sourceKey(lie.id, next.day));
      const madeTrueIdx = new Set(lie.madeTrue ?? []);
      const src = sourceKey(lie.id, next.day);
      for (let i = 0; i < lie.claims.length; i++) {
        const claim = lie.claims[i];
        if (claim.type !== "place" && claim.type !== "task_done" && claim.type !== "progress") continue;
        const quote = claim.quote || lie.text;
        const key = cardKey(next.day, quote);
        const becameTrueNow = !allTrueSource && madeTrueIdx.has(i);
        const wasExposed = !allTrueSource && (exposedLieIds.has(lie.id) || (!isMonday && caught));
        if (seen.has(key)) {
          if (wasExposed && !becameTrueNow) {
            const existing = next.cards.find((c) => c.day === next.day && c.quote === quote);
            if (existing && existing.state === "OPEN" && !existing.wasTrue && !existing.becameTrue) existing.state = "BUSTED";
          }
          continue;
        }
        seen.add(key);
        maxN += 1;
        const id = `d${next.day}-lie-${maxN}`;
        const checkDay = Math.min(7, next.day + ((hash(next.seed, id) & 1) ? 2 : 1));
        const checkBy = PEOPLE_IDS[hash(next.seed, `${id}:by`) % PEOPLE_IDS.length];
        const wasTrue = allTrueSource || (!isFalse(claim, lie) && !isCloseCall(claim, lie));
        const state: CardState = becameTrueNow
          ? "TRUE_NOW"
          : wasExposed && !wasTrue
            ? "BUSTED"
            : "OPEN";
        next.cards.push({
          id,
          day: next.day,
          quote,
          heardBy: lie.personId,
          kind: claimKind(claim),
          truth: truthSnapshotText(claim, lie),
          checkBy,
          checkDay,
          state,
          knownBy: [],
          wasTrue,
          ...(becameTrueNow ? { becameTrue: true } : {}),
          source: src,
          claim: deepClone(claim),
          snapshotTruth: {
            actualPlace: lie.actualPlace,
            doneTaskIds: [...lie.doneTaskIds],
            ...(lie.taskProgress !== undefined ? { taskProgress: lie.taskProgress } : {}),
          },
        });
      }
    }
  };

  ingest(finalGame.lies ?? [], false);
  ingest(finalGame.trueClaims ?? [], true);

  // Update becameTrue for all OPEN non-place cards against today's final tasks.
  for (const card of next.cards) {
    if (card.state === "OPEN" && !card.wasTrue && card.kind !== "place") {
      if (isClaimMadeTrueNow(card, finalGame.tasks)) {
        card.becameTrue = true;
      }
    }
  }

  if (paid.size > 0) next.paid = [...paid];
  capOpenCards(next);
  next.step = isMonday ? "leak" : "night";
  next.current = null;
  next.zeroTonight = PEOPLE_IDS.filter((p) => (next.trust[p] ?? 0) <= 0);
  return next;
}

/** Advance from Monday leak to the duel step. */
export function finishLeak(w: Week): Week {
  if (w.step !== "leak") return w;
  return { ...deepClone(w), step: "duel" };
}

/** Advance from Monday duel to the night step (a lost duel costs nothing). */
export function finishDuel(w: Week): Week {
  if (w.step !== "duel") return w;
  const next = deepClone(w);
  delete next.duel;
  next.step = "night";
  return next;
}

/** People at 0 trust who have not had their one repair scene yet (day >= 2). */
export function repairDue(w: Week): PersonId[] {
  return PEOPLE_IDS.filter(
    (p) => w.day >= 2 && (w.trust[p] ?? 0) <= 0 && w.repairs?.[p] === undefined,
  );
}

/** One-time morning repair scene for someone at 0 trust. */
export function repair(
  w: Week,
  person: PersonId,
  text: string,
): { week: Week; ok: boolean; reply: string } {
  if (
    w.step !== "morning" ||
    w.day < 2 ||
    (w.trust[person] ?? 0) > 0 ||
    w.repairs?.[person] !== undefined
  ) {
    return { week: w, ok: false, reply: "Nothing to repair right now." };
  }

  if (text.trim().length === 0) {
    return { week: w, ok: false, reply: "Say it out loud if you mean it." };
  }

  const r = offlineReply({ personId: person, taskId: "report", text, ask: "Say what happened." });
  const next = deepClone(w);
  next.repairs = { ...(next.repairs ?? {}), [person]: next.day };

  if (r.tag === "honest") {
    next.trust[person] = WEEK.REPAIR_TRUST;
    next.morning = deepClone({ trust: next.trust, cards: next.cards });
    return { week: next, ok: true, reply: OWN_REPLIES[person] ?? r.reply };
  }
  return { week: next, ok: false, reply: r.reply };
}

const MAX_RETRIES = 2;
const RETRY_FLOOR = 40; // enough to survive one missed deadline
const PASS_FLOOR = 20;

// Whoever still talked to him this morning gives him at least this much.
function lift(trust: Record<PersonId, number>, floor: number): Record<PersonId, number> {
  const out = { ...trust };
  for (const p of PEOPLE_IDS) if ((out[p] ?? 0) > 0) out[p] = Math.max(out[p], floor);
  return out;
}

/** Advance the night: spread a rumor, cap 5, recover trust, next morning (or "done"). */
export function sleep(w: Week): Week {
  if (w.step === "done") return w;

  const next = deepClone(w);

  if (PEOPLE_IDS.every((p) => (next.trust[p] ?? 0) <= 0)) {
    const retries = (next.retries ?? 0) + 1;
    if (retries <= MAX_RETRIES) {
      next.retries = retries;
      next.trust = lift(next.morning.trust, RETRY_FLOOR);
      next.cards = deepClone(next.morning.cards);
      if (next.paid) {
        const prefix = `${next.day}:`;
        next.paid = next.paid.filter((s) => !s.startsWith(prefix));
      }
      delete next.leak;
      delete next.plays;
      delete next.report;
      next.morning = deepClone({ trust: next.trust, cards: next.cards });
      next.current = null;
      next.step = "morning";
      return next;
    }
    // Two replays did not help: the day counts as lived, so a week can always be finished.
    next.trust = lift(next.morning.trust, PASS_FLOOR);
  }
  delete next.retries;

  const spread = next.cards.find(
    (c) =>
      c.state === "OPEN" &&
      !c.wasTrue &&
      !c.becameTrue &&
      PEOPLE_IDS.some((p) => p !== c.heardBy && !c.knownBy.includes(p)),
  );
  if (spread) {
    const fresh = PEOPLE_IDS.filter((p) => p !== spread.heardBy && !spread.knownBy.includes(p));
    const pick = fresh[hash(next.seed, spread.id) % fresh.length];
    if (pick) spread.knownBy.push(pick);
  }

  capOpenCards(next);

  for (const p of PEOPLE_IDS) {
    const t = next.trust[p] ?? 0;
    // recovery only lifts: trust earned above the starting level is kept
    if (t > 0 && t < START_TRUST) next.trust[p] = Math.min(START_TRUST, t + 5);
  }

  if (next.day >= 7) {
    next.step = "done";
  } else {
    next.day += 1;
    next.step = "morning";
    delete next.plays;
    delete next.report;
    next.morning = deepClone({ trust: next.trust, cards: next.cards });
  }
  return next;
}

/** Short status line for the week screen / bot. */
export function botSummary(w: Week): string {
  const count = (state: CardState): number => w.cards.filter((c) => c.state === state).length;
  const due = w.cards.filter((c) => c.state === "OPEN" && c.checkDay === w.day).length;
  const trust = PEOPLE_IDS.map((p) => `${p} ${w.trust[p] ?? 0}`).join(", ");
  const cards = `${count("OPEN")} open, ${count("TRUE_NOW")} cleared, ${count("OWNED")} owned, ${count("BUSTED")} busted`;
  if (w.step === "done") return `Week over. Trust: ${trust}. Cards: ${cards}.`;
  const dueNote = w.step === "morning" && due > 0 ? ` ${due} check${due === 1 ? "" : "s"} due today.` : "";
  return `Day ${w.day} (${w.step}). Trust: ${trust}. Cards: ${cards}.${dueNote}`;
}

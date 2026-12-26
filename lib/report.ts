// lib/report.ts — core state machine + math for the "Hostel Water Usage" REPORT minigame.
// Pure, deterministic, seeded; ReportState is plain JSON and restores mid-play.

const SENTENCE_COUNT = 14;
const FACT_COUNT = 7;
const PLAY_COUNT = 5; // play index 0..4
const MIN_RUN_SEC = 24;
const MAX_RUN_SEC = 38;
const MIN_FALL_SEC = 3.2;
const MAX_FALL_SEC = 4.8;
const RUSH_FACTOR = 0.5;
const STAR3_CORRECT = 13;
const STAR2_CORRECT = 11;
const STAR1_CORRECT = 8;

export type ReportKind = "fact" | "filler";
export type SentenceStatus = "pending" | "falling" | "landed" | "slashed";

export type ReportSentence = {
  readonly id: string;
  readonly kind: ReportKind;
  readonly text: string;
};

export type ReportSet = {
  readonly play: 0 | 1 | 2 | 3 | 4;
  readonly wrinkle: string;
  readonly hint: string;
  readonly sentences: readonly ReportSentence[];
};

export type SentenceState = {
  readonly id: string;
  readonly kind: ReportKind;
  readonly text: string;
  readonly x: number; // horizontal lane in [0.22, 0.78]
  readonly spawnAt: number; // seconds after run start
  readonly fallSec: number; // seconds to travel y: 0 -> 1
  readonly y: number; // 0..1
  readonly status: SentenceStatus;
  readonly resolvedAt: number | null;
};

export type ReportState = {
  readonly seed: number;
  readonly play: number;
  readonly rushed: boolean;
  readonly wrinkle: string;
  readonly hint: string;
  readonly t: number;
  readonly endAt: number | null;
  readonly promptAt: number;
  readonly replied: boolean;
  readonly sentences: readonly SentenceState[];
};

export type ReportResult = {
  stars: 0 | 1 | 2 | 3;
  progress: number;
  seconds: number;
};

export const REPORT_SETS: readonly ReportSet[] = [
  {
    play: 0,
    wrinkle: "baseline",
    hint: "Warm-up: plain numbers land, plain padding gets cut.",
    sentences: [
      { id: "p0-01", kind: "fact", text: "Hostel A used 420,000 litres in March." },
      { id: "p0-02", kind: "fact", text: "Showers take 65% of total water." },
      { id: "p0-03", kind: "fact", text: "Average student uses 110 litres daily." },
      { id: "p0-04", kind: "fact", text: "Meter readings taken every Monday at 8am." },
      { id: "p0-05", kind: "fact", text: "Laundry room consumed 9,500 litres last term." },
      { id: "p0-06", kind: "fact", text: "Leaks caused 12% of March usage." },
      { id: "p0-07", kind: "fact", text: "Kitchen used 5,200 litres in February." },
      { id: "p0-08", kind: "filler", text: "Water is very important for everyone." },
      { id: "p0-09", kind: "filler", text: "The committee met and discussed things." },
      { id: "p0-10", kind: "filler", text: "Students generally like having hot water." },
      { id: "p0-11", kind: "filler", text: "More research would definitely be helpful." },
      { id: "p0-12", kind: "filler", text: "Everyone agrees this topic matters a lot." },
      { id: "p0-13", kind: "filler", text: "The report aims to explore further." },
      { id: "p0-14", kind: "filler", text: "Overall things were going quite well." },
    ],
  },
  {
    play: 1,
    wrinkle: "number bait",
    hint: "Loads, tons, millions: big quantity words, no data.",
    sentences: [
      { id: "p1-01", kind: "fact", text: "Block C averaged 8,900 litres per day." },
      { id: "p1-02", kind: "fact", text: "Tank holds 30,000 litres when full." },
      { id: "p1-03", kind: "fact", text: "Showers logged 4,100 uses this semester." },
      { id: "p1-04", kind: "fact", text: "Toilets used 24 litres per person daily." },
      { id: "p1-05", kind: "fact", text: "April meter read 410 cubic metres." },
      { id: "p1-06", kind: "fact", text: "Fixing tap 7 saved 300 litres daily." },
      { id: "p1-07", kind: "fact", text: "Rain harvest added 2,400 litres in May." },
      { id: "p1-08", kind: "filler", text: "Millions of litres flow somewhere somehow." },
      { id: "p1-09", kind: "filler", text: "Loads of water get wasted daily." },
      { id: "p1-10", kind: "filler", text: "A ton of showers happen nightly." },
      { id: "p1-11", kind: "filler", text: "Countless taps drip endless litres everywhere." },
      { id: "p1-12", kind: "filler", text: "Way too many buckets get filled." },
      { id: "p1-13", kind: "filler", text: "Tons of students love long showers." },
      { id: "p1-14", kind: "filler", text: "Billions of drops add up fast." },
    ],
  },
  {
    play: 2,
    wrinkle: "hedged facts",
    hint: "About, roughly, nearly: hedges can still carry numbers.",
    sentences: [
      { id: "p2-01", kind: "fact", text: "Roughly 115 litres used per student." },
      { id: "p2-02", kind: "fact", text: "About 15% of water is hot." },
      { id: "p2-03", kind: "fact", text: "Canteen used about 6,800 litres in March." },
      { id: "p2-04", kind: "fact", text: "Showers lasted around 9 minutes on average." },
      { id: "p2-05", kind: "fact", text: "Approximately 40 taps in the building." },
      { id: "p2-06", kind: "fact", text: "Some 500 litres lost each weekend." },
      { id: "p2-07", kind: "fact", text: "Nearly 70% of usage before noon." },
      { id: "p2-08", kind: "filler", text: "Usage patterns vary from time to time." },
      { id: "p2-09", kind: "filler", text: "Several factors influence water consumption levels." },
      { id: "p2-10", kind: "filler", text: "The situation could improve with effort." },
      { id: "p2-11", kind: "filler", text: "Various stakeholders share responsibility here." },
      { id: "p2-12", kind: "filler", text: "Findings suggest room for improvement." },
      { id: "p2-13", kind: "filler", text: "Future studies should explore this more." },
      { id: "p2-14", kind: "filler", text: "In conclusion, water remains essential overall." },
    ],
  },
  {
    play: 3,
    wrinkle: "hearsay",
    hint: "Quotes and rumours sound big but name no measurement.",
    sentences: [
      { id: "p3-01", kind: "fact", text: "Sub-meter B logged 7,300 litres weekly." },
      { id: "p3-02", kind: "fact", text: "Showers peaked at 11 litres per minute." },
      { id: "p3-03", kind: "fact", text: "Washing machines ran 340 loads this term." },
      { id: "p3-04", kind: "fact", text: "Overnight flow measured 60 litres hourly." },
      { id: "p3-05", kind: "fact", text: "Reservoir level fell 15 cm in April." },
      { id: "p3-06", kind: "fact", text: "Drinking water: 3,100 litres dispensed weekly." },
      { id: "p3-07", kind: "fact", text: "Garden irrigation took 2,200 litres monthly." },
      { id: "p3-08", kind: "filler", text: "Warden says students waste so much." },
      { id: "p3-09", kind: "filler", text: "My neighbour claims showers are wasteful." },
      { id: "p3-10", kind: "filler", text: "Everyone knows laundry uses too much." },
      { id: "p3-11", kind: "filler", text: "Somebody mentioned a huge hidden leak." },
      { id: "p3-12", kind: "filler", text: "The prefect thinks bills feel unfair." },
      { id: "p3-13", kind: "filler", text: "Rumour says the tank is old." },
      { id: "p3-14", kind: "filler", text: "Mum always said to save water." },
    ],
  },
  {
    play: 4,
    wrinkle: "fact-shaped openers",
    hint: "Studies show… what? No number, nothing checkable.",
    sentences: [
      { id: "p4-01", kind: "fact", text: "Meter 3 recorded 5,600 litres total." },
      { id: "p4-02", kind: "fact", text: "Per-capita usage fell 8% since January." },
      { id: "p4-03", kind: "fact", text: "Bucket baths averaged 18 litres each." },
      { id: "p4-04", kind: "fact", text: "Showers exceeded 20 minutes on Sundays." },
      { id: "p4-05", kind: "fact", text: "Pump ran 6 hours daily in March." },
      { id: "p4-06", kind: "fact", text: "Storage loss measured 400 litres overnight." },
      { id: "p4-07", kind: "fact", text: "Filter station processed 11,000 litres this term." },
      { id: "p4-08", kind: "filler", text: "Studies show water usage is significant." },
      { id: "p4-09", kind: "filler", text: "Research proves students value cleanliness." },
      { id: "p4-10", kind: "filler", text: "Data indicates patterns worth studying." },
      { id: "p4-11", kind: "filler", text: "Evidence strongly supports further action." },
      { id: "p4-12", kind: "filler", text: "Reports suggest rising consumption trends." },
      { id: "p4-13", kind: "filler", text: "Analysis reveals interesting usage dynamics." },
      { id: "p4-14", kind: "filler", text: "Experts agree conservation is important." },
    ],
  },
];

function mix32(x: number): number {
  let h = x >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function hash32(a: number, b: number, c: number): number {
  return mix32(Math.imul((a | 0) ^ 0x1b873593 ^ (b | 0), 0x85ebca6b) ^ (c | 0));
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(rng: () => number, items: readonly T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j] as T;
    arr[j] = tmp as T;
  }
  return arr;
}

function sweep(prev: readonly SentenceState[], t: number): {
  sentences: SentenceState[];
  unresolved: number;
  lastAt: number;
} {
  let unresolved = 0;
  let lastAt = 0;
  const sentences = prev.map((sn): SentenceState => {
    if (sn.status === "landed" || sn.status === "slashed") {
      const r = sn.resolvedAt ?? sn.spawnAt + sn.fallSec;
      if (r > lastAt) lastAt = r;
      return sn;
    }
    const landAt = sn.spawnAt + sn.fallSec;
    if (t >= landAt) {
      if (landAt > lastAt) lastAt = landAt;
      return { ...sn, y: 1, status: "landed", resolvedAt: landAt };
    }
    unresolved += 1;
    if (t >= sn.spawnAt) {
      return { ...sn, y: (t - sn.spawnAt) / sn.fallSec, status: "falling" };
    }
    return { ...sn, y: 0, status: "pending" };
  });
  return { sentences, unresolved, lastAt };
}

export function newReport(seed: number, play: number, rushed: boolean): ReportState {
  const seedI = Number.isFinite(seed) ? Math.trunc(seed) | 0 : 0;
  const playI = Number.isFinite(play)
    ? Math.min(PLAY_COUNT - 1, Math.max(0, Math.trunc(play)))
    : 0;
  const isRushed = rushed === true;
  const set = REPORT_SETS[playI] ?? REPORT_SETS[0];
  if (!set) throw new Error("report: missing set");

  const rng = mulberry32(hash32(seedI, playI, 1));
  const rush = isRushed ? RUSH_FACTOR : 1;

  const runSec = (MIN_RUN_SEC + rng() * (MAX_RUN_SEC - MIN_RUN_SEC)) * rush;
  const fallSec = (MIN_FALL_SEC + rng() * (MAX_FALL_SEC - MIN_FALL_SEC)) * rush;
  const gap = (runSec - fallSec) / (SENTENCE_COUNT - 1);

  const facts = shuffled(
    rng,
    set.sentences.filter((x) => x.kind === "fact"),
  );
  const fillers = shuffled(
    rng,
    set.sentences.filter((x) => x.kind === "filler"),
  );

  // Pin a fact in the final slot so completion is anchored at runSec for any play.
  const lastFact = facts[FACT_COUNT - 1];
  const rest = shuffled(rng, [...facts.slice(0, FACT_COUNT - 1), ...fillers]);
  const ordered = lastFact ? [...rest, lastFact] : rest;

  const fresh: SentenceState[] = ordered.map((sn, i) => ({
    id: sn.id,
    kind: sn.kind,
    text: sn.text,
    x: 0.24 + rng() * 0.52,
    spawnAt: i * gap,
    fallSec,
    y: 0,
    status: "pending",
    resolvedAt: null,
  }));

  const sw = sweep(fresh, 0);
  return {
    seed: seedI,
    play: playI,
    rushed: isRushed,
    wrinkle: set.wrinkle,
    hint: set.hint,
    t: 0,
    endAt: sw.unresolved === 0 ? sw.lastAt : null,
    promptAt: 0.45 * runSec,
    replied: false,
    sentences: sw.sentences,
  };
}

export function step(s: ReportState, dtSeconds: number): ReportState {
  if (s.endAt !== null) return s;
  const dt = Number(dtSeconds);
  if (!Number.isFinite(dt) || dt <= 0) return s;
  const t2 = s.t + dt;
  const sw = sweep(s.sentences, t2);
  if (sw.unresolved === 0) {
    return { ...s, t: sw.lastAt, endAt: sw.lastAt, sentences: sw.sentences };
  }
  return { ...s, t: t2, sentences: sw.sentences };
}

export function slash(s: ReportState, id: string): ReportState {
  if (s.endAt !== null) return s;
  const target = s.sentences.find((sn) => sn.id === id);
  if (target === undefined || target.status !== "falling") return s;

  const sentences = s.sentences.map((sn): SentenceState =>
    sn.id === id ? { ...sn, status: "slashed", resolvedAt: s.t } : sn,
  );
  let unresolved = 0;
  let lastAt = 0;
  for (const sn of sentences) {
    if (sn.status === "landed" || sn.status === "slashed") {
      const r = sn.resolvedAt ?? sn.spawnAt + sn.fallSec;
      if (r > lastAt) lastAt = r;
    } else {
      unresolved += 1;
    }
  }
  if (unresolved === 0) {
    return { ...s, t: lastAt, endAt: lastAt, sentences };
  }
  return { ...s, sentences };
}

export function done(s: ReportState): boolean {
  return s.endAt !== null;
}

export function result(s: ReportState): ReportResult {
  let correct = 0;
  for (const sn of s.sentences) {
    if (
      (sn.kind === "fact" && sn.status === "landed") ||
      (sn.kind === "filler" && sn.status === "slashed")
    ) {
      correct += 1;
    }
  }
  let stars: 0 | 1 | 2 | 3 =
    correct >= STAR3_CORRECT ? 3
    : correct >= STAR2_CORRECT ? 2
    : correct >= STAR1_CORRECT ? 1
    : 0;
  if (s.rushed && stars > 1) stars = 1;

  const accuracy = correct / SENTENCE_COUNT;
  const rawProgress = s.rushed ? 0.1 + 0.25 * accuracy : 0.15 + 0.35 * accuracy;
  const progress = Math.round(Math.min(1, Math.max(0, rawProgress)) * 1000) / 1000;

  return {
    stars,
    progress,
    seconds: Math.round((s.endAt ?? s.t) * 100) / 100,
  };
}

export function shouldPromptReply(s: ReportState): boolean {
  return !s.replied && s.endAt === null && s.t >= s.promptAt;
}

export function markReplied(s: ReportState): ReportState {
  return s.replied ? s : { ...s, replied: true };
}

export function lowestActiveId(s: ReportState): string | null {
  let best: SentenceState | null = null;
  for (const sn of s.sentences) {
    if (sn.status !== "falling") continue;
    if (best === null || sn.y > best.y || (sn.y === best.y && sn.spawnAt < best.spawnAt)) {
      best = sn;
    }
  }
  return best === null ? null : best.id;
}

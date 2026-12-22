import type { Mode, PersonId, PlaceId, Task, TextPrompt } from "./types.ts";

export const START_MINUTE = 540; // 09:00
export const END_MINUTE = 1260; // 21:00
export const MINUTES_PER_SECOND = 4;
export const START_TRUST = 60;

export const PEOPLE: Record<PersonId, { name: string; style: string; color: string }> = {
  iyer: { name: "Prof Iyer", style: "dry, formal, short sentences, never uses slang", color: "#5b6ee1" },
  kavya: { name: "Kavya", style: "cheerful and terrifying, exclamation marks, remembers everything", color: "#e0567a" },
  arjun: { name: "Arjun", style: "all startup jargon, synergy, ship it, circle back", color: "#2f9e6d" },
};

export const PLACES: Record<PlaceId, { name: string }> = {
  classroom: { name: "Classroom" },
  hostel: { name: "Hostel desk" },
  cafe: { name: "Cafe" },
};

// mulberry32: small seeded generator, used only by Daily mode.
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Balance notes: report + poster need 290 minutes of work but are both due within
// 285 minutes of 09:00 at the latest, so all 5 cannot be finished without negotiating.
// `jitter` is the largest number of 15 minute steps Daily mode may add to a deadline.
const TASKS: (Omit<Task, "progress" | "status"> & { jitter: number })[] = [
  { id: "report", title: "Project report", owner: "iyer", place: "hostel", deadline: 780, workMinutes: 180, optional: false, jitter: 1 },
  { id: "poster", title: "Fest poster", owner: "kavya", place: "cafe", deadline: 810, workMinutes: 110, optional: false, jitter: 1 },
  { id: "playlist", title: "Party playlist", owner: "kavya", place: "classroom", deadline: 930, workMinutes: 90, optional: true, jitter: 2 },
  { id: "lab", title: "Lab record", owner: "iyer", place: "classroom", deadline: 1020, workMinutes: 120, optional: false, jitter: 2 },
  { id: "deck", title: "Pitch deck", owner: "arjun", place: "cafe", deadline: 1140, workMinutes: 120, optional: false, jitter: 2 },
];

export function makeTasks(seed: number, mode: Mode): Task[] {
  const rand = rng(seed);
  const tasks = TASKS.map(({ jitter, ...t }): Task => ({
    ...t,
    deadline: t.deadline + (mode === "daily" ? Math.floor(rand() * (jitter + 1)) * 15 : 0),
    progress: 0,
    status: "open",
  }));
  return mode === "daily" ? shuffle(tasks, rand) : tasks;
}

type Draft = Omit<TextPrompt, "id" | "at" | "ask"> & { asks: string[] };

const REPORT: Draft = {
  personId: "iyer",
  taskId: "report",
  asks: ["Started the report?"],
  starters: [
    "Honestly, I have not started it yet.",
    "I am at the hostel desk working on it now.",
    "On it.",
  ],
};

const POSTER: Draft = {
  personId: "kavya",
  taskId: "poster",
  asks: ["Poster check! How is my favourite poster doing?", "Hiii! Can I see the poster yet?"],
  starters: [
    "Not started yet, I need more time.",
    "At the cafe doing it right now!",
    "Soon, promise.",
  ],
};

const DECK_FIRST: Draft = {
  personId: "arjun",
  taskId: "deck",
  asks: ["Quick sync. Where are we on the deck?", "Ping! Can we align on the deck today?"],
  starters: [
    "Truth is I have not opened it yet.",
    "Already finished the deck, just polishing.",
    "Circling back later.",
  ],
};

const PLAYLIST: Draft = {
  personId: "kavya",
  taskId: "playlist",
  asks: ["You are still doing the party playlist, right?", "Playlist time! You did say yes, remember?"],
  starters: [
    "I have not started it, honestly.",
    "Yes! I am in the classroom picking songs.",
    "I can't do the playlist, sorry.",
  ],
};

const LAB: Draft = {
  personId: "iyer",
  taskId: "lab",
  asks: ["Is your lab record complete?", "I have not received your lab record. Status?"],
  starters: [
    "It is not complete yet, sir.",
    "The lab record is done, sir.",
    "I will look into it.",
  ],
};

const DECK_SECOND: Draft = {
  personId: "arjun",
  taskId: "deck",
  asks: ["Investors love speed. Is the deck shipped?", "Need the deck in my inbox. Are we shipped?"],
  starters: [
    "Not shipped. I am behind on it.",
    "I am at the cafe finishing the last slide.",
    "Almost there.",
  ],
};

const SLOTS = [560, 650, 740, 860, 960, 1100];

export function makeScript(seed: number, mode: Mode): TextPrompt[] {
  // A different stream from makeTasks so the two do not move together.
  const rand = rng(seed ^ 0x5f3759df);
  const daily = mode === "daily";
  const early = [POSTER, DECK_FIRST];
  const late = [LAB, DECK_SECOND];
  const order = [REPORT, ...(daily ? shuffle(early, rand) : early), PLAYLIST, ...(daily ? shuffle(late, rand) : late)];
  return order.map(({ asks, starters, ...d }, i): TextPrompt => ({
    ...d,
    id: `text-${i + 1}`,
    // The first text is always at real second 5. Later ones drift a little in Daily mode.
    at: SLOTS[i] + (daily && i > 0 ? Math.floor(rand() * 5) * 5 - 10 : 0),
    ask: asks[daily ? Math.floor(rand() * asks.length) : 0],
    starters: [...starters],
  }));
}

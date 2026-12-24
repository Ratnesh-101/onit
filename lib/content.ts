import { FLAGS } from "./flags.ts";
import type { Mode, PersonId, PlaceId, Task, TextPrompt } from "./types.ts";

export const START_MINUTE = 540; // 09:00
export const END_MINUTE = 1260; // 21:00
export const MINUTES_PER_SECOND = 3;
export const START_TRUST = 60;

// Day stats are worked at stations with ids like "stat:food". They are not tasks: no deadline, no trust.
export const STAT_TASK_PREFIX = "stat:";
export const STAT_NAMES: Record<"food" | "strength" | "focus", string> = {
  food: "FOOD",
  strength: "STRENGTH",
  focus: "FORESIGHT",
};
// What each stat does in the fight, shown next to its name on the day HUD.
export const STAT_EFFECTS: Record<"food" | "strength" | "focus", string> = {
  food: "hearts",
  strength: "damage",
  focus: "see attacks",
};

// Classes (the classroom timetable). Game minutes since 00:00. You can sit down up to
// CLASS_EARLY_MINUTES before or after the start; once seated, one class is CLASS_MINUTES of attending.
export const CLASS_STARTS = [600, 780, 960] as const; // 10:00, 13:00, 16:00
export const CLASS_EARLY_MINUTES = 20;
export const CLASS_MINUTES = 45;
export const CLASS_SIGN_MINUTES = 15;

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

// Balance notes: the report needs 185 minutes and is due 180 minutes after 09:00, and the
// poster cannot follow it in time either, so both need more time. The playlist is due before
// the lab record in the same room, so it eats the lab's time unless it is declined.
// `jitter` is the largest number of 15 minute steps the seed may add to a deadline. Both modes use
// the seed. Report and poster stay fixed: the report cannot move before 12:00, and the poster cannot
// move later without the day stopping being a squeeze at all. Later deadlines keep 75+ minutes apart.
const TASKS: (Omit<Task, "progress" | "status"> & { jitter: number })[] = [
  { id: "report", title: "Project report", owner: "iyer", place: "hostel", deadline: 720, workMinutes: 150, optional: false, jitter: 0 },
  { id: "poster", title: "Fest poster", owner: "kavya", place: "cafe", deadline: 795, workMinutes: 120, optional: false, jitter: 0 },
  { id: "playlist", title: "Party playlist", owner: "kavya", place: "classroom", deadline: 930, workMinutes: 15, optional: true, jitter: 2 },
  { id: "lab", title: "Lab record", owner: "iyer", place: "classroom", deadline: 1035, workMinutes: 20, optional: false, jitter: 2 },
  { id: "deck", title: "Pitch deck", owner: "arjun", place: "cafe", deadline: 1230, workMinutes: 20, optional: false, jitter: 0 },
];

// The seed decides everything. `_mode` is kept so callers do not change; Normal is random per run
// because the caller picks a random seed, Daily is the same for everyone on the same IST date.
export function makeTasks(seed: number, _mode: Mode): Task[] {
  const rand = rng(seed);
  const tasks = TASKS.map(({ jitter, ...t }): Task => ({
    ...t,
    deadline: t.deadline + Math.floor(rand() * (jitter + 1)) * 15,
    progress: 0,
    status: "open",
  }));
  return shuffle(tasks, rand);
}

type Draft = Omit<TextPrompt, "id" | "at" | "ask"> & { asks: string[] };

// Starters are always: the straight answer, the tempting lie, the shrug.
const REPORT: Draft = {
  personId: "iyer",
  taskId: "report",
  asks: ["Started the report?"],
  starters: [
    "Honestly sir, I have barely started it.",
    "Hostel wifi is down, sir. I am at the cafe doing it.",
    "On it.",
  ],
};

const POSTER: Draft = {
  personId: "kavya",
  taskId: "poster",
  asks: [
    "I told everyone the poster is nearly ready! It is nearly ready, right?!",
    "Printer closes soon! Tell me my poster exists!",
    "Half the group already asked for the poster link. Is it nearly ready?",
  ],
  starters: [
    "Honestly, it is not ready. I need one more hour.",
    "My laptop crashed! I am in the classroom borrowing one.",
    "Soon, promise.",
  ],
};

const PLAYLIST: Draft = {
  personId: "kavya",
  taskId: "playlist",
  asks: [
    "You are still doing the party playlist too, right? You said on it!",
    "Playlist time! I have your on it in writing, remember?",
  ],
  starters: [
    "I can't do the playlist, sorry. Please ask someone else.",
    "I have a fever, I am in my hostel room. Tonight, I swear!",
    "Yes yes, on it.",
  ],
};

const DECK_FIRST: Draft = {
  personId: "arjun",
  taskId: "deck",
  asks: [
    "Investor call moved up. Where are we on the deck?",
    "Quick sync. Give me one real number on the deck.",
    "Board wants a status on the deck before lunch. Where is it?",
  ],
  starters: [
    "Truth is, I am running behind on the deck.",
    "Cafe wifi died, so I am at the hostel desk building it.",
    "Will circle back soon.",
  ],
};

const LAB: Draft = {
  personId: "iyer",
  taskId: "lab",
  asks: ["Is your lab record complete? Yes or no.", "I have every lab record but yours. Explain.", "Lab record. Done or not done?"],
  starters: [
    "Not complete yet, sir. I am behind.",
    "The lab record is done, sir. I will bring it tomorrow.",
    "I will look into it.",
  ],
};

const DECK_SECOND: Draft = {
  personId: "arjun",
  taskId: "deck",
  asks: ["I pitch tonight. Is the deck shipped?", "Room is booked, investors confirmed. Is the deck shipped?"],
  starters: [
    "Not shipped. I am still behind on it.",
    "The deck is done, check your inbox.",
    "Almost there.",
  ],
};

const DONE_ASKS: Record<string, string> = {
  report: "Got the report. Good work.",
  poster: "Saw the poster! Looks great!",
  playlist: "Got the playlist! Love it!",
  lab: "Got the record. Good work.",
  deck: "Got the deck. Solid ship, let's roll.",
};

export const doneAsk = (taskId: string): string => DONE_ASKS[taskId] ?? "Got it. Good work.";

/** Index in `log` where older messages (`m.minute < currentMinute`) end and new ones/typing begin, or -1 if no divider is needed. */
export function earlierTodayIndex(
  log: readonly { minute: number }[],
  currentMinute: number,
  typing: boolean,
): number {
  const firstNew = log.findIndex((m) => m.minute >= currentMinute);
  const boundary = firstNew === -1 ? (typing ? log.length : -1) : firstNew;
  return boundary > 0 ? boundary : -1;
}

const SLOTS = [START_MINUTE + 6 * MINUTES_PER_SECOND, 650, 750, 890, 970, 1095];
const LATE_LAST_SLOT = 1160; // FLAGS.lateLastText; the deck is due 20:30, so the reply still counts

export function makeScript(seed: number, _mode: Mode): TextPrompt[] {
  // A different stream from makeTasks so the two do not move together.
  const rand = rng(seed ^ 0x5f3759df);
  // The first three stay in order: each must land while its answer can still change the plan.
  // The report is always first and always asks "Started the report?".
  const late = shuffle([DECK_FIRST, LAB], rand);
  const order = [REPORT, POSTER, PLAYLIST, ...late, DECK_SECOND];
  return order.map(({ asks, starters, ...d }, i): TextPrompt => ({
    ...d,
    id: `text-${i + 1}`,
    // The first text is always at real second 6. Later ones drift up to 10 minutes either way.
    at: (FLAGS.lateLastText && i === order.length - 1 ? LATE_LAST_SLOT : SLOTS[i]) + (i > 0 ? Math.floor(rand() * 5) * 5 - 10 : 0),
    ask: asks[Math.floor(rand() * asks.length)],
    starters: [...starters],
  }));
}

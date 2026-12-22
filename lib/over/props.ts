// Interactive props around the campus, hostel, classroom, cafe and gym maps.
// Pure logic: no DOM, no I/O except the best-count helpers, which are guarded.
// Positions are NOT here; the maps agent adds them.
// Foresight is the player's focus pip (game.pips.focus, 0..2). Effects are deltas for the caller to apply.

import type { GameState } from "../types.ts";

export type PropMap = "campus" | "hostel" | "classroom" | "cafe" | "gym";

export const PROP_IDS = [
  "campfire",
  "diary",
  "bed",
  "mirror",
  "laundry",
  "wardrobe",
  "cat",
  "noticeboard",
  "register",
  "notes",
  "clock",
  "chair",
  "fridge",
  "menu",
  "treadmill",
  "cooler",
] as const;

export type PropId = (typeof PROP_IDS)[number];

export type PropEffect = {
  foresight?: -1;
  minutes?: number;
  labPct?: number;
  scorchSeconds?: number;
};

export type PropDef = {
  id: PropId;
  map: PropMap;
  verb: string;
  lines: string[];
  effect?: PropEffect;
};

export const PROPS: readonly PropDef[] = [
  {
    id: "campfire",
    map: "campus",
    verb: "Touch fire",
    lines: ["It was hot. You knew that.", "Still hot.", "You are the reason labels exist."],
    effect: { foresight: -1, scorchSeconds: 10 },
  },
  {
    id: "diary",
    map: "hostel",
    verb: "Read",
    lines: [
      "Day 41. He said he'd clean the room. He said 'on it'.",
      "Day 42. The room is not clean.",
      "Day 43. He is reading this right now. Hi.",
    ],
  },
  {
    id: "bed",
    map: "hostel",
    verb: "5 min nap",
    lines: ["You closed your eyes for 5 minutes. It has been 40."],
    effect: { minutes: 40 },
  },
  {
    id: "mirror",
    map: "hostel",
    verb: "Look",
    lines: ["You look like someone who said yes to everything."],
  },
  {
    id: "laundry",
    map: "hostel",
    verb: "Smell",
    lines: ["It has a deadline too. It passed."],
  },
  {
    id: "wardrobe",
    map: "hostel",
    verb: "Open",
    lines: ["One shirt for interviews. One for apologies. Same shirt."],
  },
  {
    id: "cat",
    map: "campus",
    verb: "Pet",
    lines: ["The cat has never once said 'on it'. The cat is thriving."],
  },
  {
    id: "noticeboard",
    map: "campus",
    verb: "Read",
    lines: ["LOST: my free time. Last seen: first semester."],
  },
  {
    id: "register",
    map: "classroom",
    verb: "Check",
    lines: ["Your name. Absent. Absent. Absent. 'On the way'. Absent."],
  },
  {
    id: "notes",
    map: "classroom",
    verb: "Peek",
    lines: ["Colour coded. You feel judged by a highlighter."],
    effect: { labPct: 10 },
  },
  {
    id: "clock",
    map: "classroom",
    verb: "Check",
    lines: ["It's 9:05. It has been 9:05 since 2019."],
  },
  {
    id: "chair",
    map: "classroom",
    verb: "Sit",
    lines: ["For one second, you are the deadline."],
  },
  {
    id: "fridge",
    map: "cafe",
    verb: "Open",
    lines: ["A cake labelled 'DO NOT EAT - ARJUN'. There is a bite. There is a sticky note: 'pivoted'."],
  },
  {
    id: "menu",
    map: "cafe",
    verb: "Read",
    lines: ["Chai 10. Strong chai 15. Chai with advice 0. You can't afford the advice."],
  },
  {
    id: "treadmill",
    map: "gym",
    verb: "Run",
    lines: ["You ran 2 km and are in exactly the same place. Relatable."],
    effect: { minutes: 10 },
  },
  {
    id: "cooler",
    map: "gym",
    verb: "Listen",
    lines: ["Bunty's gossip corner. Today's gossip is you."],
  },
];

// Presses per prop. Key present with count > 0 = discovered.
export type PropState = {
  presses: Partial<Record<PropId, number>>;
};

export type PropResult = {
  line: string;
  state: PropState;
  firstUse: boolean;
  effect: PropEffect;
  hasMore: boolean;
};

export const PROP_COUNT = PROPS.length;
export const BEST_KEY = "over-props-best-secrets";
export const MIRROR_LIE_LINE = "Something behind you waves.";
export const CAMPFIRE_EMPTY_LINE = "Nothing left to lose up there.";

export function newPropState(): PropState {
  return { presses: {} };
}

function findProp(id: PropId): PropDef {
  const def = PROPS.find((p) => p.id === id);
  if (!def) throw new Error(`unknown prop: ${id}`);
  return def;
}

// Press a prop. Pure: never mutates `state` or `game`.
// - Repeat presses step through `lines` and stay on the last one.
// - Campfire at focus 0 always says CAMPFIRE_EMPTY_LINE; its foresight delta is omitted (never below 0).
// - Mirror adds MIRROR_LIE_LINE as a further line once the player has 1+ lies.
// - Effects marked "once" (bed, notes) only fire on first use; others fire on every press.
export function usePropt(id: PropId, state: PropState, game: GameState): PropResult {
  const def = findProp(id);
  const before = state.presses[id] ?? 0;
  const firstUse = before === 0;
  const focus = game.pips?.focus ?? 0;

  let lines = def.lines;
  if (id === "mirror" && game.lies.length >= 1) lines = [...def.lines, MIRROR_LIE_LINE];

  let line: string;
  if (id === "campfire" && focus <= 0) {
    line = CAMPFIRE_EMPTY_LINE;
  } else {
    line = lines[Math.min(before, lines.length - 1)];
  }

  const effect: PropEffect = {};
  const eff = def.effect ?? {};
  if (eff.foresight !== undefined && focus > 0) effect.foresight = -1;
  if (eff.scorchSeconds !== undefined) effect.scorchSeconds = eff.scorchSeconds;
  if (eff.minutes !== undefined && (id !== "bed" || firstUse)) effect.minutes = eff.minutes;
  if (eff.labPct !== undefined && firstUse) effect.labPct = eff.labPct;

  const hasMore = !(id === "campfire" && focus <= 0) && before + 1 < lines.length;

  return {
    line,
    state: { presses: { ...state.presses, [id]: before + 1 } },
    firstUse,
    effect,
    hasMore,
  };
}

// Number of distinct props pressed at least once.
export function secretsCount(state: PropState): number {
  return PROPS.filter((p) => (state.presses[p.id] ?? 0) > 0).length;
}

export function endCardLine(n: number): string {
  return `SECRETS ${n}/${PROP_COUNT}`;
}

// Best secrets count in localStorage. Missing, invalid or blocked storage reads as 0.
export function loadBestSecrets(): number {
  try {
    const raw = globalThis.localStorage?.getItem(BEST_KEY);
    const n = Number(raw);
    return raw !== null && raw !== undefined && Number.isInteger(n) && n >= 0 ? Math.min(n, PROP_COUNT) : 0;
  } catch {
    return 0;
  }
}

// Stores max(current best, n). Storage failures are ignored.
export function saveBestSecrets(n: number): void {
  try {
    const best = Math.max(loadBestSecrets(), Math.min(Math.max(0, Math.floor(n)), PROP_COUNT));
    globalThis.localStorage?.setItem(BEST_KEY, String(best));
  } catch {
    // storage unavailable: nothing to save
  }
}

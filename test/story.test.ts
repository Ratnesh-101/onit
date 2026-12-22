import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ARJUN_BANNER,
  beat,
  endingLine,
  introSeen,
  markIntroSeen,
  resetBeats,
} from "../lib/story.ts";
import type { GameState, Lie } from "../lib/types.ts";

function makeState(overrides: Partial<GameState> = {}): GameState {
  return {
    mode: "normal",
    seed: 1,
    minute: 540,
    realSeconds: 0,
    place: "hostel",
    trust: { iyer: 80, kavya: 80, arjun: 80 },
    tasks: [],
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
    over: null,
    ...overrides,
  };
}

function makeLie(overrides: Partial<Lie> = {}): Lie {
  return {
    id: "lie-1",
    at: 600,
    personId: "iyer",
    taskId: "report",
    text: "on it",
    excuseType: null,
    claims: [],
    actualPlace: "hostel",
    doneTaskIds: [],
    punished: false,
    ...overrides,
  };
}

function withStorage(
  mock: Storage | undefined | (() => Storage),
  fn: () => void,
) {
  const g = globalThis as unknown as { localStorage?: Storage };
  const hadOwn = Object.prototype.hasOwnProperty.call(g, "localStorage");
  const prevDesc = Object.getOwnPropertyDescriptor(g, "localStorage");
  try {
    if (typeof mock === "function") {
      Object.defineProperty(g, "localStorage", {
        configurable: true,
        get: mock,
      });
    } else if (mock === undefined) {
      delete g.localStorage;
    } else {
      Object.defineProperty(g, "localStorage", {
        configurable: true,
        writable: true,
        value: mock,
      });
    }
    fn();
  } finally {
    if (hadOwn && prevDesc) {
      Object.defineProperty(g, "localStorage", prevDesc);
    } else {
      delete g.localStorage;
    }
  }
}

test("ARJUN_BANNER matches exact copy", () => {
  assert.equal(ARJUN_BANNER, "need the deck, bro. you're my rockstar");
});

test("introSeen and markIntroSeen persist for replay auto-skip", () => {
  const store = new Map<string, string>();
  const mockStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    key(i: number) {
      return Array.from(store.keys())[i] ?? null;
    },
    removeItem(k: string) {
      store.delete(k);
    },
    setItem(k: string, v: string) {
      store.set(k, v);
    },
  } satisfies Storage;

  withStorage(mockStorage, () => {
    assert.equal(introSeen(), false);
    markIntroSeen();
    assert.equal(introSeen(), true);
  });
});

test("introSeen and markIntroSeen never throw when storage is blocked or missing", () => {
  withStorage(undefined, () => {
    assert.equal(introSeen(), false);
    assert.doesNotThrow(() => markIntroSeen());
    assert.equal(introSeen(), false);
  });

  const throwingStorage = {
    get length() {
      return 0;
    },
    clear() {},
    getItem() {
      throw new Error("SecurityError: blocked");
    },
    key() {
      return null;
    },
    removeItem() {},
    setItem() {
      throw new Error("QuotaExceededError: blocked");
    },
  } satisfies Storage;

  withStorage(throwingStorage, () => {
    assert.equal(introSeen(), false);
    assert.doesNotThrow(() => markIntroSeen());
  });

  withStorage(() => {
    throw new Error("SecurityError: localStorage disabled");
  }, () => {
    assert.equal(introSeen(), false);
    assert.doesNotThrow(() => markIntroSeen());
  });
});

test("beat returns null when state conditions are false", () => {
  resetBeats();
  const clean = makeState({ lies: [] });
  assert.equal(beat(780, clean), null);
  assert.equal(beat(960, clean), null);
  assert.equal(beat(1140, clean), null);

  // Lie to Iyer with task_done does not trigger Meera's 16:00 Kavya beat.
  const iyerLie = makeState({
    lies: [
      makeLie({
        personId: "iyer",
        claims: [{ type: "task_done", value: "report", quote: "done" }],
      }),
    ],
  });
  // Consume 13:00 first so we can isolate 16:00.
  assert.equal(beat(780, iyerLie), "One chai. And how many people behind you?");
  assert.equal(beat(960, iyerLie), null);
});

test("beat fires each eligible line once and preserves exact text", () => {
  resetBeats();
  const state = makeState({
    lies: [
      makeLie({
        personId: "kavya",
        taskId: "poster",
        claims: [{ type: "task_done", value: "poster", quote: "its done" }],
      }),
    ],
  });

  assert.equal(beat(779, state), null);
  assert.equal(beat(780, state), "One chai. And how many people behind you?");
  assert.equal(beat(800, state), null);

  assert.equal(beat(960, state), "You told Kavya it's done. She told me. It isn't.");
  assert.equal(beat(1000, state), null);

  assert.equal(beat(1140, state), "just tell them, bro. worst case, they know.");
  assert.equal(beat(1200, state), null);

  // After resetBeats(), beats can fire again.
  resetBeats();
  assert.equal(beat(780, state), "One chai. And how many people behind you?");
});

test("endingLine handles 0, 1, and multiple annoyed people when no lies", () => {
  assert.equal(
    endingLine(makeState({ trust: { iyer: 60, kavya: 80, arjun: 90 } })),
    "0 people were annoyed. Everyone slept.",
  );
  assert.equal(
    endingLine(makeState({ trust: { iyer: 59, kavya: 60, arjun: 90 } })),
    "1 person was annoyed. Everyone slept.",
  );
  assert.equal(
    endingLine(makeState({ trust: { iyer: 30, kavya: 45, arjun: 90 } })),
    "2 people were annoyed. Everyone slept.",
  );
});

test("endingLine distinguishes mostly-true claims vs mostly lies", () => {
  const mostlyTrue = makeState({
    lies: [
      makeLie({
        actualPlace: "cafe",
        taskProgress: 0.8,
        doneTaskIds: ["poster"],
        claims: [
          { type: "place", value: "cafe", quote: "at cafe" },
          { type: "progress", value: "almost", quote: "almost" },
          { type: "reason", value: "wifi", quote: "wifi down" },
        ],
      }),
    ],
  });
  assert.equal(endingLine(mostlyTrue), "Some of it was true. They're checking which.");

  const mostlyLies = makeState({
    lies: [
      makeLie({
        actualPlace: "hostel",
        taskProgress: 0,
        doneTaskIds: [],
        claims: [
          { type: "place", value: "cafe", quote: "at cafe" },
          { type: "task_done", value: "report", quote: "done" },
        ],
      }),
    ],
  });
  assert.equal(endingLine(mostlyLies), "11:58 PM.");

  const noClaims = makeState({
    lies: [makeLie({ claims: [] })],
  });
  assert.equal(endingLine(noClaims), "11:58 PM.");
});

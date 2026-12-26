// Persistence for Week state: serialize / parse / load / save / clear.
// `parse` treats its input as completely untrusted and never throws.
// TS rules: explicit ".ts" import extensions, erasable syntax only.

import type { Week, Card, Step, DaySnapshot } from "./week.ts";
import { PEOPLE } from "./content.ts";

export const SAVE_KEY = "onit.week.v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const TRUST_KEYS: readonly string[] = Object.keys(PEOPLE);
const STEPS: readonly string[] = ["morning", "day", "leak", "duel", "night", "done"];
const CARD_KINDS: readonly string[] = ["place", "done", "progress"];
const CARD_STATES: readonly string[] = ["OPEN", "TRUE_NOW", "OWNED", "BUSTED"];
const CURRENT_GAME_KEYS: readonly string[] = [
  "seed",
  "minute",
  "trust",
  "tasks",
  "lies",
  "receipts",
];

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

const CARD_ID_RE = /^d[1-7]-lie-[1-9]\d*$/;
const MAX_RAW_LENGTH = 10_000_000;
const MAX_CARDS = 500;
const MAX_OPEN_CARDS = 5;
const MAX_KNOWN_BY = 3;
const MAX_SCAN_NODES = 1_000_000;

const PERSON_IDS: ReadonlySet<string> = new Set(TRUST_KEYS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteInt(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
}

function isDayNumber(value: unknown): boolean {
  return isFiniteInt(value) && value >= 1 && value <= 7;
}

function isStep(value: unknown): value is Step {
  return typeof value === "string" && STEPS.includes(value);
}

function isOneOf(list: readonly string[], value: unknown): boolean {
  return typeof value === "string" && list.includes(value);
}

function isPersonId(value: unknown): boolean {
  return typeof value === "string" && PERSON_IDS.has(value);
}

const POLLUTION = Symbol("onit.week-save.forbidden-key");

function pollutionReviver(_key: string, value: unknown): unknown {
  if (value !== null && typeof value === "object") {
    const names = Object.getOwnPropertyNames(value);
    for (let i = 0; i < names.length; i++) {
      if (FORBIDDEN_KEYS.has(names[i])) throw POLLUTION;
    }
  }
  return value;
}

function isJsonSafe(value: unknown): boolean {
  const stack: unknown[] = [value];
  let visited = 0;
  while (stack.length > 0) {
    if (++visited > MAX_SCAN_NODES) return false;
    const cur = stack.pop();
    if (cur === null) continue;
    const kind = typeof cur;
    if (kind === "string" || kind === "boolean") continue;
    if (kind === "number") {
      if (!Number.isFinite(cur)) return false;
      continue;
    }
    if (kind !== "object") return false;
    if (Array.isArray(cur)) {
      for (let i = 0; i < cur.length; i++) stack.push(cur[i]);
      continue;
    }
    if (!isPlainObject(cur)) return false;
    const names = Object.getOwnPropertyNames(cur);
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      if (FORBIDDEN_KEYS.has(name)) return false;
      stack.push(cur[name]);
    }
  }
  return true;
}

function isValidTrustMap(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const names = Object.getOwnPropertyNames(value);
  if (names.length !== TRUST_KEYS.length) return false;
  for (const key of TRUST_KEYS) {
    const n = value[key];
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 100) return false;
  }
  for (const name of names) {
    if (!TRUST_KEYS.includes(name)) return false;
  }
  return true;
}

function isValidCard(value: unknown): value is Card {
  if (!isPlainObject(value)) return false;
  const id = value["id"];
  if (typeof id !== "string" || !CARD_ID_RE.test(id)) return false;
  if (!isDayNumber(value["day"])) return false;
  if (typeof value["quote"] !== "string") return false;
  if (!isPersonId(value["heardBy"])) return false;
  if (!isOneOf(CARD_KINDS, value["kind"])) return false;
  if (typeof value["truth"] !== "string") return false;
  if (!isPersonId(value["checkBy"])) return false;
  if (!isDayNumber(value["checkDay"])) return false;
  if (!isOneOf(CARD_STATES, value["state"])) return false;

  const knownBy = value["knownBy"];
  if (!Array.isArray(knownBy) || knownBy.length > MAX_KNOWN_BY) return false;
  for (let i = 0; i < knownBy.length; i++) {
    if (!isPersonId(knownBy[i])) return false;
  }

  const wasTrue = value["wasTrue"];
  if (wasTrue !== undefined && typeof wasTrue !== "boolean") return false;
  const becameTrue = value["becameTrue"];
  if (becameTrue !== undefined && typeof becameTrue !== "boolean") return false;
  const source = value["source"];
  if (source !== undefined && (typeof source !== "string" || source.length === 0)) return false;
  return true;
}

const RECEIPT_STRING_KEYS = ["lieId", "quote", "claim", "fact", "verdict"] as const;

function isValidReceipt(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  for (const key of RECEIPT_STRING_KEYS) {
    if (typeof value[key] !== "string") return false;
  }
  return isPersonId(value["personId"]) && typeof value["trustChange"] === "number" && Number.isFinite(value["trustChange"]);
}

function isValidLeak(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const receipts = value["receipts"];
  const lies = value["lies"];
  if (!Array.isArray(receipts) || !receipts.every(isValidReceipt)) return false;
  if (!Array.isArray(lies) || !lies.every(isPlainObject)) return false;
  return true;
}

function isValidDuel(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const keys = Object.getOwnPropertyNames(value);
  if (keys.length !== 2) return false;
  const left = value["left"];
  const hp = value["hp"];
  return (
    typeof left === "number" && Number.isFinite(left) && left >= 0 &&
    typeof hp === "number" && Number.isFinite(hp) && hp >= 0
  );
}

function isValidRepairs(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  for (const key of Object.getOwnPropertyNames(value)) {
    if (!isPersonId(key)) return false;
    if (!isDayNumber(value[key])) return false;
  }
  return true;
}

function isValidCardArray(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > MAX_CARDS) return false;
  let openCount = 0;
  const seenIds = new Set<string>();
  for (let i = 0; i < value.length; i++) {
    const card = value[i];
    if (!isValidCard(card)) return false;
    if (seenIds.has(card.id)) return false;
    seenIds.add(card.id);
    if (card.state === "OPEN" && card.wasTrue !== true && card.becameTrue !== true) { // only lies count toward the limit
      openCount++;
      if (openCount > MAX_OPEN_CARDS) return false;
    }
  }
  return true;
}

function asDaySnapshot(value: unknown): DaySnapshot | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isPlainObject(value)) return undefined;

  const game = value["game"];
  if (!isPlainObject(game)) return undefined;
  const gameNames = Object.getOwnPropertyNames(game);
  for (const key of CURRENT_GAME_KEYS) {
    if (!gameNames.includes(key)) return undefined;
  }

  const said = value["said"];
  if (!Array.isArray(said)) return undefined;
  for (let i = 0; i < said.length; i++) {
    if (typeof said[i] !== "string") return undefined;
  }

  if (value["chats"] === undefined || value["props"] === undefined) return undefined;
  return value as unknown as DaySnapshot;
}

export function serialize(w: Week): string {
  try {
    const json = JSON.stringify(w);
    return typeof json === "string" ? json : "";
  } catch {
    return "";
  }
}

export function parse(raw: string): { ok: true; week: Week } | { ok: false; reason: string } {
  try {
    if (typeof raw !== "string") return { ok: false, reason: "input-not-string" };
    if (raw.length > MAX_RAW_LENGTH) return { ok: false, reason: "input-too-large" };

    let value: unknown;
    try {
      value = JSON.parse(raw, pollutionReviver);
    } catch (err) {
      return { ok: false, reason: err === POLLUTION ? "forbidden-key" : "invalid-json" };
    }

    if (!isPlainObject(value)) return { ok: false, reason: "root-not-object" };
    const root = value;

    if (!isJsonSafe(root)) return { ok: false, reason: "not-json-safe" };

    if (root["v"] !== 1) return { ok: false, reason: "invalid-v" };
    if (!isFiniteInt(root["seed"])) return { ok: false, reason: "invalid-seed" };
    if (!isDayNumber(root["day"])) return { ok: false, reason: "invalid-day" };
    if (!isStep(root["step"])) return { ok: false, reason: "invalid-step" };
    if (!isValidTrustMap(root["trust"])) return { ok: false, reason: "invalid-trust" };
    if (!isValidCardArray(root["cards"])) return { ok: false, reason: "invalid-cards" };

    const morning = root["morning"];
    if (!isPlainObject(morning)) return { ok: false, reason: "invalid-morning" };
    if (!isValidTrustMap(morning["trust"])) return { ok: false, reason: "invalid-morning-trust" };
    if (!isValidCardArray(morning["cards"])) return { ok: false, reason: "invalid-morning-cards" };

    const current = asDaySnapshot(root["current"]);
    if (current === undefined) return { ok: false, reason: "invalid-current" };

    const leak = root["leak"];
    if (root["step"] === "leak") {
      if (!isValidLeak(leak)) return { ok: false, reason: "invalid-leak" };
    } else if (leak !== undefined && leak !== null && !isValidLeak(leak)) {
      return { ok: false, reason: "invalid-leak" };
    }

    const duel = root["duel"];
    if (duel !== undefined && !isValidDuel(duel)) return { ok: false, reason: "invalid-duel" };

    const report = root["report"];
    if (report !== undefined && report !== null && !isPlainObject(report)) {
      return { ok: false, reason: "invalid-report" };
    }

    const plays = root["plays"];
    if (plays !== undefined && (!isFiniteInt(plays) || plays < 0 || plays > 5)) {
      return { ok: false, reason: "invalid-plays" };
    }

    const paid = root["paid"];
    if (
      paid !== undefined &&
      (!Array.isArray(paid) || paid.length > 500 || !paid.every((s) => typeof s === "string" && s.length > 0))
    ) {
      return { ok: false, reason: "invalid-paid" };
    }

    const repairs = root["repairs"];
    if (repairs !== undefined && !isValidRepairs(repairs)) {
      return { ok: false, reason: "invalid-repairs" };
    }

    const zeroTonight = root["zeroTonight"];
    if (
      zeroTonight !== undefined &&
      (!Array.isArray(zeroTonight) || zeroTonight.length > TRUST_KEYS.length || !zeroTonight.every(isPersonId))
    ) {
      return { ok: false, reason: "invalid-zero-tonight" };
    }

    return { ok: true, week: root as unknown as Week };
  } catch {
    return { ok: false, reason: "unexpected-error" };
  }
}

function usableStore(candidate: unknown): candidate is StorageLike {
  return (
    candidate !== null &&
    typeof candidate === "object" &&
    typeof (candidate as StorageLike).getItem === "function" &&
    typeof (candidate as StorageLike).setItem === "function" &&
    typeof (candidate as StorageLike).removeItem === "function"
  );
}

function resolveStore(store?: StorageLike): StorageLike | null {
  if (store !== undefined && store !== null) return store;
  try {
    const candidate: unknown = (globalThis as unknown as { localStorage?: unknown }).localStorage;
    if (usableStore(candidate)) return candidate;
  } catch {
    // Merely touching localStorage can throw in restricted environments.
  }
  return null;
}

// "no-save" means there is nothing to open; any other reason is a save that would not load.
export function load(store?: StorageLike): { ok: true; week: Week } | { ok: false; reason: string } {
  try {
    const target = resolveStore(store);
    if (target === null) return { ok: false, reason: "no-save" };
    const raw = target.getItem(SAVE_KEY);
    if (typeof raw !== "string") return { ok: false, reason: "no-save" };
    return parse(raw);
  } catch {
    return { ok: false, reason: "no-save" }; // blocked storage: play without saving
  }
}

export function save(w: Week, store?: StorageLike): boolean {
  try {
    const data = serialize(w);
    if (data === "") return false;
    const target = resolveStore(store);
    if (target === null) return false;
    target.setItem(SAVE_KEY, data);
    return true;
  } catch {
    return false;
  }
}

export function clear(store?: StorageLike): boolean {
  try {
    const target = resolveStore(store);
    if (target === null) return false;
    target.removeItem(SAVE_KEY);
    return true;
  } catch {
    return false;
  }
}

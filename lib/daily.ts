import type { Mode } from "./types.ts";

const KOLKATA = "Asia/Kolkata";

function istParts(now: Date): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: KOLKATA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? NaN);
  return { y: get("year"), m: get("month"), d: get("day") };
}

// The IST calendar date as YYYY-MM-DD, the label shown on Daily share cards.
export function istDateLabel(now: Date = new Date()): string {
  const { y, m, d } = istParts(now);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// Normal: a fresh random seed every run. Daily: the IST date as yyyymmdd, so everyone on the
// same IST date gets the same game, whatever their device's timezone.
export function seedFor(mode: Mode, now: Date = new Date()): number {
  if (mode !== "daily") return Math.floor(Math.random() * 2 ** 31);
  const { y, m, d } = istParts(now);
  return y * 10000 + m * 100 + d;
}

// Reads the date back out of a Daily seed, so a share made after midnight still shows the day played.
export function dateFromSeed(seed: number): string {
  const y = Math.floor(seed / 10000);
  const m = Math.floor(seed / 100) % 100;
  const d = seed % 100;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

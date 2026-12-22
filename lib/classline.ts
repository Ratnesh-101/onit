import { CLASS_EARLY_MINUTES, CLASS_STARTS } from "./content.ts";

export type ClassLine = { text: string; open: boolean };

function hhmm(minuteOfDay: number): string {
  const m = Math.floor(minuteOfDay);
  const h = Math.floor(m / 60);
  const min = m % 60;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function classLine(minute: number, pips: number, seated: boolean): ClassLine {
  if (pips >= 2) {
    return { text: "Full", open: false };
  }
  if (seated) {
    return { text: "In class...", open: false };
  }
  const openStart = CLASS_STARTS.find(
    (s) => minute >= s - CLASS_EARLY_MINUTES && minute <= s + CLASS_EARLY_MINUTES,
  );
  if (openStart !== undefined) {
    return {
      text: `CLASS OPEN until ${hhmm(openStart + CLASS_EARLY_MINUTES)}: go to Classroom`,
      open: true,
    };
  }
  const next = CLASS_STARTS.find((s) => minute < s - CLASS_EARLY_MINUTES);
  if (next !== undefined) {
    return { text: `Next class ${hhmm(next)}, Classroom`, open: false };
  }
  return { text: "No more classes today", open: false };
}

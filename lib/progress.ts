import type { Task } from "./types.ts";

/** Integer percentage 0..100 for a task's progress, floored consistently across UI, rules, and receipts. */
export function pct(task: Pick<Task, "progress" | "workMinutes">): number {
  if (task.workMinutes <= 0) return task.progress > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, Math.floor((100 * task.progress) / task.workMinutes + 1e-9)));
}

/** Formats game minutes since 00:00 as 12-hour clock, e.g. 850 -> "2:10 PM". */
export function formatTime(minute: number): string {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const min = m % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(min).padStart(2, "0")} ${ampm}`;
}

import type { PlaceId, TaskId } from "../types.ts";

export type LogKind = "enter" | "leave" | "work";

export type LogEntry = {
  kind: LogKind;
  place: PlaceId;
  taskId?: TaskId;
  minute: number;
};

export type Log = readonly LogEntry[];

const KIND_ORDER: Record<LogKind, number> = {
  enter: 0,
  work: 1,
  leave: 2,
};

export function createLog(): Log {
  return [];
}

export function appendLog(log: Log, entry: LogEntry): Log {
  return [...log, entry];
}

export function wasThere(log: Log, place: PlaceId, minute: number): boolean {
  const entries = log
    .filter((entry) => entry.place === place)
    .sort((a, b) => a.minute - b.minute || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);

  let open = false;
  for (const entry of entries) {
    if (entry.kind === "enter") {
      if (minute >= entry.minute) open = true;
    } else if (entry.kind === "leave") {
      if (open) {
        if (minute <= entry.minute) return true;
        open = false;
      }
    } else if (entry.kind === "work" && entry.minute === minute) {
      return true;
    }
  }

  return open;
}

export function workedAt(log: Log, place: PlaceId): boolean {
  return log.some((entry) => entry.kind === "work" && entry.place === place);
}

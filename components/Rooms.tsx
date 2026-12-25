"use client";

import { useEffect, useRef, useState } from "react";
import { createGate, isConfirmKey, isTyping } from "../lib/confirm.ts";
import { FLAGS } from "../lib/flags.ts";
import { PIP_COST } from "../lib/boss/contract.ts";
import type { Stats } from "../lib/boss/contract.ts";
import {
  CLASS_EARLY_MINUTES,
  PEOPLE,
  PLACES,
  STAT_EFFECTS,
  STAT_NAMES,
} from "../lib/content.ts";
import { classSoon, focusOpen, nextClassStart, statOf } from "../lib/rules.ts";
import type { MapId } from "../lib/over/types.ts";
import type { PersonId, PlaceId, Task, TaskId, Where } from "../lib/types.ts";
import Avatar from "./Avatar.tsx";
import styles from "./Rooms.module.css";

export type RoomId = PlaceId | "gym";

type Props = {
  tasks: Task[];
  paused: boolean;
  onState: (place: Where, working: boolean, taskId?: TaskId | null) => void;
  minute?: number;
  pips?: Stats;
  statWork?: Record<keyof Stats, number>;
  // Someone walking over to find the player: their face sits on the room they are in.
  chaser?: { personId: PersonId; map: MapId; phase?: "warned" | "walking" | "arrived"; text?: string } | null;
};

const ROOM_IDS: RoomId[] = ["classroom", "hostel", "cafe", "gym"];

const ROOM_NAMES: Record<RoomId, string> = {
  classroom: PLACES.classroom.name,
  hostel: PLACES.hostel.name,
  cafe: PLACES.cafe.name,
  gym: "Gym",
};

type StatStation = {
  stat: keyof Stats;
  taskId: TaskId;
  label: string;
  cost: number;
};

const STATIONS: Partial<Record<RoomId, StatStation>> = {
  cafe: { stat: "food", taskId: "stat:food", label: "Eat at counter", cost: PIP_COST.food },
  gym: { stat: "strength", taskId: "stat:strength", label: "Lift at bench", cost: PIP_COST.strength },
  classroom: { stat: "focus", taskId: "stat:focus", label: "Front-row seat", cost: PIP_COST.focus },
};

const STAT_IN_USE: Record<keyof Stats, string> = {
  strength: "LIFTING... 45 min",
  food: "EATING... 30 min",
  focus: "IN CLASS... 45 min",
};

const STAT_GAIN_MSG: Record<keyof Stats, string> = {
  strength: "+1 STRENGTH: you hit harder tonight",
  food: "+1 FOOD: +1 heart tonight",
  focus: "+1 FORESIGHT: you see attacks coming",
};

const STAT_MAX_MSG: Record<keyof Stats, string> = {
  food: "You're full.",
  strength: "Any more and you'll pull something.",
  focus: "You've had enough class for today.",
};

const ZERO_PIPS: Stats = { food: 0, strength: 0, focus: 0 };
const ZERO_WORK: Record<keyof Stats, number> = { food: 0, strength: 0, focus: 0 };
const TAP_MS = 250;

function clock(minute: number): string {
  const m = Math.floor(minute);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function roomToWhere(room: RoomId): Where {
  return room === "gym" ? "outside" : room;
}

export default function Rooms({ tasks, paused, onState, minute, pips, statWork, chaser = null }: Props) {
  const [room, setRoom] = useState<RoomId>("hostel");
  const [heldId, setHeldId] = useState<TaskId | null>(null);
  const [tappedId, setTappedId] = useState<TaskId | null>(null);
  const [feedback, setFeedback] = useState("");
  const [touchOrNarrow, setTouchOrNarrow] = useState(false);

  const downRef = useRef<{ id: TaskId; at: number } | null>(null);
  const curPips = pips ?? ZERO_PIPS;
  const curWork = statWork ?? ZERO_WORK;
  const prevPipsRef = useRef<Stats>(curPips);

  useEffect(() => {
    const check = () => {
      setTouchOrNarrow(
        window.matchMedia("(pointer: coarse)").matches ||
          navigator.maxTouchPoints > 0 ||
          window.innerWidth < 700,
      );
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  const roomTasks = room === "gym"
    ? []
    : tasks
        .filter((t) => t.status === "open" && t.place === room)
        .sort((a, b) => a.deadline - b.deadline);

  const station = STATIONS[room] ?? null;

  const isStationBlocked = (st: StatStation): string | null => {
    if (curPips[st.stat] >= 2) return STAT_MAX_MSG[st.stat];
    if (st.stat === "focus" && minute !== undefined && !focusOpen(minute, curWork.focus)) {
      const next = nextClassStart(minute);
      return next !== null
        ? `Next class ${clock(next)}. Come at ${clock(next - CLASS_EARLY_MINUTES)}.`
        : "No more classes today.";
    }
    return null;
  };

  const canWorkId = (id: TaskId | null): id is TaskId => {
    if (!id) return false;
    if (station && station.taskId === id) {
      return isStationBlocked(station) === null;
    }
    return roomTasks.some((t) => t.id === id);
  };

  const candidateId = heldId ?? tappedId;
  const activeId = canWorkId(candidateId) ? candidateId : null;
  const working = !paused && activeId !== null;
  const activeStat = working ? statOf(activeId) : null;

  useEffect(() => {
    onState(roomToWhere(room), working, activeId);
  }, [room, working, activeId, onState]);

  // A key or tap held through a pause must be pressed again.
  useEffect(() => {
    if (paused) {
      setHeldId(null);
      setTappedId(null);
      downRef.current = null;
    }
  }, [paused]);

  // Stop working and announce when a day-stat pip is gained.
  useEffect(() => {
    const prev = prevPipsRef.current;
    for (const k of ["food", "strength", "focus"] as const) {
      if (curPips[k] > prev[k]) {
        setHeldId(null);
        setTappedId(null);
        downRef.current = null;
        setFeedback(STAT_GAIN_MSG[k]);
      }
    }
    prevPipsRef.current = curPips;
  }, [curPips.food, curPips.strength, curPips.focus]);

  useEffect(() => {
    if (!feedback || paused) return;
    const timer = setTimeout(() => setFeedback(""), 3500);
    return () => clearTimeout(timer);
  }, [feedback, paused]);

  const defaultWorkId = roomTasks[0]?.id ?? station?.taskId ?? null;
  const defaultWorkRef = useRef<TaskId | null>(defaultWorkId);
  defaultWorkRef.current = activeId ?? defaultWorkId;

  useEffect(() => {
    if (FLAGS.confirmEverywhere) return;
    const down = (e: KeyboardEvent) => {
      if (e.code !== "KeyE" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (defaultWorkRef.current) setHeldId(defaultWorkRef.current);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "KeyE") setHeldId(null);
    };
    const release = () => {
      setHeldId(null);
      downRef.current = null;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, []);

  const switchRoom = (next: RoomId) => {
    if (next === room) return;
    setRoom(next);
    setHeldId(null);
    setTappedId(null);
    downRef.current = null;
  };

  const handleActionDown = (id: TaskId, blockedMsg: string | null) => {
    if (paused) return;
    if (blockedMsg) {
      setFeedback(blockedMsg);
      return;
    }
    downRef.current = { id, at: performance.now() };
    setHeldId(id);
  };

  const handleActionUp = (id: TaskId) => {
    const down = downRef.current;
    if (!down || down.id !== id) return;
    const elapsed = performance.now() - down.at;
    downRef.current = null;
    setHeldId(null);
    if (elapsed < TAP_MS) {
      setTappedId((prev) => (prev === id ? null : id));
    } else {
      setTappedId(null);
    }
  };

  const handleActionCancel = (id: TaskId) => {
    if (downRef.current?.id === id) {
      downRef.current = null;
      setHeldId(null);
    }
  };

  // SPACE or ENTER is the first work button: hold to work, tap to start or stop.
  const keyRef = useRef({ down: () => {}, up: () => {}, paused, room });
  const keyIdRef = useRef<TaskId | null>(null);
  keyRef.current = {
    paused,
    room,
    down: () => {
      const id = activeId ?? defaultWorkId;
      if (!id) return;
      keyIdRef.current = id;
      handleActionDown(id, station && station.taskId === id ? isStationBlocked(station) : null);
    },
    up: () => {
      if (keyIdRef.current) handleActionUp(keyIdRef.current);
      keyIdRef.current = null;
    },
  };

  useEffect(() => {
    if (!FLAGS.confirmEverywhere) return;
    const gate = createGate(performance.now());
    // A focused button that is not a work button or this room keeps its own Space / Enter.
    const native = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (el?.tagName !== "BUTTON") return false;
      const id = el.dataset.testid ?? "";
      return !id.startsWith("work-") && id !== `room-${keyRef.current.room}`;
    };
    const down = (e: KeyboardEvent) => {
      if (!isConfirmKey(e) || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (keyRef.current.paused || native(e.target)) return;
      e.preventDefault(); // no scroll, and no second click on a focused button
      if (gate.down(e, performance.now())) keyRef.current.down();
    };
    const up = (e: KeyboardEvent) => {
      gate.up(e);
      // Release even if focus moved into a text box while the key was held.
      if (!isConfirmKey(e)) return;
      if (!isTyping(e.target) && !keyRef.current.paused && !native(e.target)) e.preventDefault();
      keyRef.current.up();
    };
    const release = () => {
      setHeldId(null);
      downRef.current = null;
      keyIdRef.current = null;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, []);

  const statusText = feedback || (activeStat ? STAT_IN_USE[activeStat] : "");

  return (
    <div className={styles.rooms}>
      <div className={styles.row}>
        {ROOM_IDS.map((id) => {
          const openHere = id === "gym" ? [] : tasks.filter((t) => t.place === id && t.status === "open");
          const showClassSoon = id === "classroom" && minute !== undefined && classSoon(minute);
          const roomStation = STATIONS[id];
          return (
            <button
              key={id}
              type="button"
              className={id === room ? styles.here : styles.room}
              disabled={paused}
              onClick={() => switchRoom(id)}
              data-testid={`room-${id}`}
            >
              <b>{ROOM_NAMES[id]}</b>
              {showClassSoon && <span className={styles.badge}>CLASS IN 15 MIN</span>}
              {openHere.map((t) => (
                <span key={t.id}>{t.title}</span>
              ))}
              {roomStation && (
                <span className={styles.stationHint}>
                  {roomStation.label} ({curPips[roomStation.stat]}/2)
                </span>
              )}
              {(chaser?.map === id || (id === "gym" && chaser?.map === "campus" && chaser.phase === "arrived")) && (
                <span className={styles.chaser} data-testid="chaser">
                  <Avatar who={chaser.personId} size={28} />
                  {PEOPLE[chaser.personId].name} is here
                </span>
              )}
              {id === room && <em>You are here</em>}
            </button>
          );
        })}
      </div>

      {chaser && !ROOM_IDS.includes(chaser.map as RoomId) && (
        <div className={styles.feedback} role="status" data-testid="chaser-outside">
          {chaser.phase === "arrived"
            ? (chaser.text ?? `${PEOPLE[chaser.personId].name} is here.`)
            : `${PEOPLE[chaser.personId].name} is crossing campus.`}
        </div>
      )}

      {statusText && (
        <div className={styles.feedback} role="status" data-testid="station-feedback">
          {statusText}
        </div>
      )}

      <div className={styles.actions}>
        {roomTasks.map((t) => {
          const isWorking = working && activeId === t.id;
          const pct = Math.min(100, Math.round((t.progress / Math.max(1, t.workMinutes)) * 100));
          return (
            <button
              key={t.id}
              type="button"
              className={isWorking ? `${styles.work} ${styles.active}` : styles.work}
              disabled={paused}
              onPointerDown={() => handleActionDown(t.id, null)}
              onPointerUp={() => handleActionUp(t.id)}
              onPointerLeave={() => handleActionCancel(t.id)}
              onPointerCancel={() => handleActionCancel(t.id)}
              onContextMenu={(e) => e.preventDefault()}
              data-testid={`work-${t.id}`}
            >
              <span>
                {isWorking
                  ? `Working: ${t.title} (${pct}%)${tappedId === t.id ? " — tap to stop" : ""}`
                  : touchOrNarrow
                    ? `Hold or tap: ${t.title} (${pct}%)`
                    : !FLAGS.confirmEverywhere
                      ? `Hold E or tap: ${t.title} (${pct}%)`
                      : t.id === defaultWorkId
                        ? `Hold SPACE or tap: ${t.title} (${pct}%)`
                        : `Hold or tap: ${t.title} (${pct}%)`}
              </span>
              <span className={styles.progress} aria-hidden="true">
                <i className={styles.progressFill} style={{ width: `${pct}%` }} />
              </span>
            </button>
          );
        })}

        {station && (() => {
          const blockedMsg = isStationBlocked(station);
          const isWorking = working && activeId === station.taskId;
          const pipCount = curPips[station.stat];
          const workMins = Math.min(station.cost, Math.floor(curWork[station.stat]));
          const pct = pipCount >= 2 ? 100 : Math.min(100, Math.round((curWork[station.stat] / station.cost) * 100));
          return (
            <button
              key={station.taskId}
              type="button"
              className={isWorking ? `${styles.work} ${styles.station} ${styles.active}` : `${styles.work} ${styles.station}`}
              disabled={paused}
              onPointerDown={() => handleActionDown(station.taskId, blockedMsg)}
              onPointerUp={() => handleActionUp(station.taskId)}
              onPointerLeave={() => handleActionCancel(station.taskId)}
              onPointerCancel={() => handleActionCancel(station.taskId)}
              onContextMenu={(e) => e.preventDefault()}
              data-testid={`work-${station.taskId}`}
            >
              <span>
                {isWorking
                  ? `${STAT_IN_USE[station.stat]} (${workMins}/${station.cost}m)`
                  : pipCount >= 2
                    ? `${station.label} — ${STAT_NAMES[station.stat]} 2/2 (Max)`
                    : `${station.label} — ${STAT_NAMES[station.stat]} (${STAT_EFFECTS[station.stat]}) ${pipCount}/2`}
              </span>
              <span className={styles.progress} aria-hidden="true">
                <i className={styles.progressFill} style={{ width: `${pct}%` }} />
              </span>
            </button>
          );
        })()}

        {roomTasks.length === 0 && !station && (
          <button type="button" className={styles.work} disabled>
            Nothing to work on here
          </button>
        )}
      </div>
    </div>
  );
}

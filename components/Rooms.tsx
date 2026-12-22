"use client";

// Plain fallback for the campus map: click a room, hold E (or the button) to work.
import { useEffect, useState } from "react";
import { PLACES } from "../lib/content.ts";
import type { PlaceId, Task, Where } from "../lib/types.ts";
import styles from "./Rooms.module.css";

type Props = { tasks: Task[]; paused: boolean; onState: (place: Where, working: boolean) => void };

const IDS: PlaceId[] = ["classroom", "hostel", "cafe"];

export default function Rooms({ tasks, paused, onState }: Props) {
  const [place, setPlace] = useState<PlaceId>("hostel");
  const [held, setHeld] = useState(false);
  const [touchOrNarrow, setTouchOrNarrow] = useState(false);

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
  const task = tasks
    .filter((t) => t.status === "open" && t.place === place)
    .sort((a, b) => a.deadline - b.deadline)[0];
  const working = held && !paused && !!task;

  useEffect(() => {
    onState(place, working);
  }, [place, working, onState]);

  // A key held through a pause must be pressed again.
  useEffect(() => {
    if (paused) setHeld(false);
  }, [paused]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== "KeyE" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement) return;
      setHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "KeyE") setHeld(false);
    };
    const release = () => setHeld(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, []);

  return (
    <div className={styles.rooms}>
      <div className={styles.row}>
        {IDS.map((id) => (
          <button key={id} type="button" className={id === place ? styles.here : styles.room}
            disabled={paused} onClick={() => setPlace(id)}>
            <b>{PLACES[id].name}</b>
            {tasks.filter((t) => t.place === id && t.status === "open").map((t) => (
              <span key={t.id}>{t.title}</span>
            ))}
            {id === place && <em>You are here</em>}
          </button>
        ))}
      </div>
      <button type="button" className={styles.work} disabled={paused || !task}
        onPointerDown={() => setHeld(true)} onPointerUp={() => setHeld(false)}
        onPointerLeave={() => setHeld(false)} onPointerCancel={() => setHeld(false)}
        onContextMenu={(e) => e.preventDefault()}>
        {!task
          ? "Nothing to work on here"
          : working
            ? `Working: ${task.title}`
            : touchOrNarrow
              ? `Hold to work on: ${task.title}`
              : `Hold E to work on: ${task.title}`}
      </button>
    </div>
  );
}

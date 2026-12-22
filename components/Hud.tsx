"use client";

import { PEOPLE, PLACES } from "../lib/content.ts";
import type { GameState, PersonId, Task } from "../lib/types.ts";
import Avatar from "./Avatar.tsx";
import styles from "./Hud.module.css";

const IDS: PersonId[] = ["iyer", "kavya", "arjun"];

export function clock(minute: number): string {
  const m = Math.floor(minute);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function note(t: Task, minute: number): string {
  if (t.status === "done") return "Done";
  if (t.status === "missed") return "Missed";
  if (t.status === "dropped") return "Dropped";
  return `Due ${clock(Math.min(t.deadline, 1260))}${t.deadline - minute <= 60 ? " soon" : ""}`;
}

export default function Hud({ game, offline }: { game: GameState; offline: boolean }) {
  const tasks = [...game.tasks].sort(
    (a, b) => Number(a.status !== "open") - Number(b.status !== "open") || a.deadline - b.deadline,
  );
  return (
    <aside className={styles.hud}>
      <div className={styles.top}>
        <b className={styles.clock} data-testid="clock">{clock(game.minute)}</b>
        <div className={styles.counts}>
          <span>Texts left: {game.script.length - game.nextText}</span>
          <span>Honest extensions: {Math.max(0, 2 - game.honestUsed)}</span>
          {offline && <span className={styles.offline}>offline mode</span>}
        </div>
      </div>

      <section className={styles.box}>
        <h2>Trust</h2>
        {IDS.map((id) => (
          <div key={id} className={styles.person} data-testid={`trust-${id}`}>
            <Avatar who={id} size={28} />
            <span>{PEOPLE[id].name}</span>
            <div className={styles.meter}>
              <i style={{ width: `${Math.min(100, game.trust[id])}%`, background: game.trust[id] <= 30 ? "var(--red)" : PEOPLE[id].color }} />
            </div>
            <b>{game.trust[id]}</b>
          </div>
        ))}
      </section>

      <section className={styles.box}>
        <h2>Tasks</h2>
        {tasks.map((t) => (
          <div key={t.id} className={`${styles.task} ${t.status === "open" ? "" : styles.closed}`}>
            <div className={styles.line}>
              <b>{t.title}{t.optional ? " (optional)" : ""}</b>
              <span className={t.status === "open" && t.deadline - game.minute <= 60 ? styles.soon : t.status === "done" ? styles.done : ""}>
                {note(t, game.minute)}
              </span>
            </div>
            <div className={styles.line}>
              <small>{PEOPLE[t.owner].name}, {PLACES[t.place].name}</small>
              <small>{Math.floor((t.progress / t.workMinutes) * 100)}%</small>
            </div>
            <div className={styles.meter}>
              <i style={{ width: `${Math.min(100, (t.progress / t.workMinutes) * 100)}%` }} />
            </div>
          </div>
        ))}
      </section>
    </aside>
  );
}

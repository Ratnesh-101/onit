"use client";

import type { Mode } from "../lib/types.ts";
import Avatar from "./Avatar.tsx";
import styles from "./Title.module.css";

const PEOPLE = [
  { who: "iyer" as const, name: "Prof Iyer", line: "Dry and formal. Keeps a record of every deadline." },
  { who: "kavya" as const, name: "Kavya", line: "Cheerful. Runs the group chat. Terrifying." },
  { who: "arjun" as const, name: "Arjun", line: "Speaks only in startup jargon. Wants a quick sync." },
];

export default function Title({ onStart }: { onStart: (mode: Mode) => void }) {
  return (
    <main className={styles.title}>
      <h1>ON IT</h1>
      <p className={styles.pitch}>You told everyone &quot;on it&quot;. You started none of it. Survive the day.</p>

      <section className={styles.people} aria-label="The people you owe">
        {PEOPLE.map((p) => (
          <div key={p.who} className={styles.person}>
            <Avatar who={p.who} size={64} />
            <b>{p.name}</b>
            <span>{p.line}</span>
          </div>
        ))}
      </section>

      <div className={styles.modes}>
        <button type="button" data-testid="start-normal" onClick={() => onStart("normal")} autoFocus>
          <b>Normal</b>
          <span>One day, 09:00 to 21:00, three real minutes.</span>
        </button>
        <button type="button" onClick={() => onStart("daily")}>
          <b>Daily</b>
          <span>Same day for everyone, changes at midnight.</span>
        </button>
      </div>

      <section className={styles.how} aria-label="How to play">
        <h2>How to play</h2>
        <ul>
          <li>Walk with WASD or Arrow keys. Tap E at a station to work or talk to people. Hold Space to fast-forward.</li>
          <li>When your phone buzzes, type your own reply. You have 12 seconds.</li>
          <li>Time stops while your phone is open. Press Enter to send.</li>
          <li>Lies buy time, but the group compares notes. Your exact words get quoted back to you.</li>
          <li>Press R to restart (when the phone is closed).</li>
        </ul>
      </section>
    </main>
  );
}

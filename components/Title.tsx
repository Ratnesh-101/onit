"use client";

import type { Mode } from "../lib/types.ts";
import styles from "./Title.module.css";

export default function Title({ onStart }: { onStart: (mode: Mode) => void }) {
  return (
    <main className={styles.title}>
      <h1>ON IT</h1>
      <p className={styles.pitch}>You told everyone &quot;on it&quot;. You started none of it. Survive the day.</p>
      <div className={styles.modes}>
        <button type="button" onClick={() => onStart("normal")} autoFocus>
          <b>Normal</b>
          <span>One day, 09:00 to 21:00, three real minutes.</span>
        </button>
        <button type="button" onClick={() => onStart("daily")}>
          <b>Daily</b>
          <span>Same day for everyone, changes at midnight.</span>
        </button>
      </div>
      <ul className={styles.how}>
        <li>Walk with WASD, hold E to work.</li>
        <li>When your phone buzzes, type your own reply. You get 12 seconds.</li>
        <li>Lies buy time. People also compare notes.</li>
        <li>Press R to restart.</li>
      </ul>
    </main>
  );
}

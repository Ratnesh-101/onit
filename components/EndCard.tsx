"use client";

import { useState } from "react";
import type { Card } from "../lib/leak.ts";
import styles from "./EndCard.module.css";

type Props = { card: Card; won: boolean; onRestart: () => void; onTitle: () => void };

export default function EndCard({ card, won, onRestart, onTitle }: Props) {
  const [copied, setCopied] = useState<"" | "yes" | "no">("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(card.text);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  }

  return (
    <div className={styles.screen}>
      <div className={styles.card}>
        <p className={won ? styles.won : styles.lost}>{won ? "You survived the day" : "You lost the day"}</p>
        <h1>{card.rank}</h1>
        <blockquote className={styles.quote}>&quot;{card.worstQuote}&quot;</blockquote>
        <dl>
          <dt>Caught by</dt>
          <dd>{card.caughtBy}</dd>
          <dt>Score</dt>
          <dd>{card.score}</dd>
        </dl>
        <div className={styles.buttons}>
          <button type="button" onClick={copy}>{copied === "yes" ? "Copied" : "Copy result"}</button>
          <button type="button" onClick={onRestart}>Again</button>
          <button type="button" onClick={onTitle}>Title</button>
        </div>
        <span className={styles.status} role="status" aria-live="polite">
          {copied === "yes" ? "copied to clipboard" : copied === "no" ? "copy failed, select the text below" : ""}
        </span>
        {copied === "no" && <pre className={styles.manual}>{card.text}</pre>}
        <p className={styles.hint}>R to restart</p>
      </div>
    </div>
  );
}

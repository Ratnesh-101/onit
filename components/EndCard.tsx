"use client";

import { useEffect, useState } from "react";
import type { Card } from "../lib/leak.ts";
import { endCardLine, loadBestSecrets, saveBestSecrets } from "../lib/over/props.ts";
import styles from "./EndCard.module.css";

type Props = {
  card: Card;
  secrets: number; // props pressed this run, 0..16
  won: boolean;
  ending: string;
  onRestart: () => void;
  onTitle: () => void;
  onWatchIntro: () => void;
  onFaceHim?: () => void; // lost day only
};

const LIAR_ENDING = "11:58 PM.";

export default function EndCard({
  card,
  secrets,
  won,
  ending,
  onRestart,
  onTitle,
  onWatchIntro,
  onFaceHim,
}: Props) {
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const [best, setBest] = useState(0);
  const liarEnding = ending === LIAR_ENDING;
  const secretLine = endCardLine(secrets);
  const shareText = `${card.text}\n${secretLine}`;

  useEffect(() => {
    saveBestSecrets(secrets);
    setBest(loadBestSecrets());
  }, [secrets]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  }

  return (
    <div className={liarEnding ? `${styles.screen} ${styles.liarScreen}` : styles.screen}>
      <div className={liarEnding ? `${styles.card} ${styles.liar}` : styles.card}>
        <p className={won ? styles.won : styles.lost}>{won ? "You survived the day" : "You lost the day"}</p>
        <p className={styles.ending}>{ending}</p>
        <p className={styles.hint} data-testid="secrets">{secretLine} · best {best}</p>
        <h1>{card.rank}</h1>
        <blockquote className={styles.quote}>&quot;{card.worstQuote}&quot;</blockquote>
        <dl>
          <dt>Caught by</dt>
          <dd>{card.caughtBy}</dd>
          <dt>Score</dt>
          <dd>{card.score}</dd>
        </dl>
        <div className={styles.buttons}>
          {onFaceHim && (
            <button type="button" className={styles.face} onClick={onFaceHim}>FACE HIM ANYWAY</button>
          )}
          <button type="button" onClick={copy}>{copied === "yes" ? "Copied" : "Copy result"}</button>
          <button type="button" onClick={onRestart}>Again</button>
          <button type="button" onClick={onWatchIntro}>Watch intro</button>
          <button type="button" onClick={onTitle}>Title</button>
        </div>
        <span className={styles.status} role="status" aria-live="polite">
          {copied === "yes" ? "copied to clipboard" : copied === "no" ? "copy failed, select the text below" : ""}
        </span>
        {copied === "no" && <pre className={styles.manual}>{shareText}</pre>}
        <p className={styles.hint}>R to restart</p>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useConfirm } from "../lib/confirm.ts";
import { FLAGS } from "../lib/flags.ts";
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

  // Press the focused button; "Again" has the focus to begin with. Arrows move it.
  const row = useRef<HTMLDivElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  useConfirm(() => {
    const at = [...(row.current?.querySelectorAll("button") ?? [])].find((b) => b === document.activeElement);
    (at ?? again.current)?.click();
  }, { enabled: FLAGS.confirmEverywhere });
  useEffect(() => {
    if (!FLAGS.confirmEverywhere) return;
    again.current?.focus({ preventScroll: true });
    const onArrow = (e: KeyboardEvent) => {
      const step = e.code === "ArrowRight" || e.code === "ArrowDown" ? 1 : e.code === "ArrowLeft" || e.code === "ArrowUp" ? -1 : 0;
      const buttons = [...(row.current?.querySelectorAll("button") ?? [])];
      if (!step || e.ctrlKey || e.metaKey || e.altKey || !buttons.length) return;
      e.preventDefault();
      const from = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[from < 0 ? 0 : (from + step + buttons.length) % buttons.length].focus();
    };
    window.addEventListener("keydown", onArrow);
    return () => window.removeEventListener("keydown", onArrow);
  }, []);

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
        <div className={styles.buttons} ref={row}>
          {onFaceHim && (
            <button type="button" className={styles.face} onClick={onFaceHim}>FACE HIM ANYWAY</button>
          )}
          <button type="button" onClick={copy}>{copied === "yes" ? "Copied" : "Copy result"}</button>
          <button type="button" ref={again} onClick={onRestart}>Again</button>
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

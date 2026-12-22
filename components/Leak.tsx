"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GROUP_NAME, NAMES } from "../lib/leak.ts";
import type { ChatLine } from "../lib/leak.ts";
import type { PersonId, Receipt, Verdict } from "../lib/types.ts";
import styles from "./Leak.module.css";

type Props = { lines: ChatLine[]; receipts: Receipt[]; title?: string; onDone(): void };

const STAMP: Record<Verdict, string> = { BUSTED: "BUSTED", WIFI_AGAIN: "WIFI AGAIN?", CLOSE_CALL: "CLOSE CALL" };

function Avatar({ who }: { who: PersonId }) {
  return (
    <span className={`${styles.avatar} ${styles[who]}`} aria-hidden>
      {NAMES[who].replace("Prof ", "")[0]}
    </span>
  );
}

export default function Leak({ lines, receipts, title = GROUP_NAME, onDone }: Props) {
  const [shown, setShown] = useState(0);
  const [panel, setPanel] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const finished = useRef(false);
  const typing = shown < lines.length;
  const next = lines[shown];

  const advance = useCallback(() => {
    if (shown < lines.length) setShown(shown + 1);
    else setPanel(true);
  }, [shown, lines.length]);

  // Messages arrive on their own; the receipts open after a beat.
  useEffect(() => {
    if (panel) return;
    const delay = next ? Math.min(1700, 550 + next.text.length * 16) : 900;
    const timer = setTimeout(advance, delay);
    return () => clearTimeout(timer);
  }, [advance, next, panel]);

  const done = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    onDone();
  }, [onDone]);

  const ready = !typing && (panel || receipts.length === 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.key !== "Enter") return;
      e.preventDefault();
      if (e.repeat) return;
      // Space only speeds up, so mashing it never skips past the receipts.
      if (e.key === "Enter" && ready) done();
      else if (!ready) advance();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance, done, ready]);

  useEffect(() => {
    const el = feed.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown]);

  return (
    <div className={styles.overlay} onClick={advance} role="dialog" aria-modal="true" aria-label={title}>
      <section className={styles.phone}>
        <header className={styles.header}>
          <div className={styles.stack}>
            <Avatar who="kavya" />
            <Avatar who="iyer" />
            <Avatar who="arjun" />
          </div>
          <div>
            <h2>{title}</h2>
            <p>{typing ? `${NAMES[next.who]} is typing` : "Kavya, Prof Iyer, Arjun"}</p>
          </div>
        </header>

        <div className={styles.feed} ref={feed} aria-live="polite">
          <div className={styles.system}>Kavya created the group &quot;{GROUP_NAME}&quot;</div>
          {lines.slice(0, shown).map((line, i) => (
            <div className={styles.row} key={i}>
              <Avatar who={line.who} />
              <div className={styles.bubble}>
                <b className={styles[`${line.who}Name`]}>{NAMES[line.who]}</b>
                {line.quote && (
                  <blockquote className={styles.quote}>
                    <span>You</span>
                    {line.quote}
                  </blockquote>
                )}
                <p>{line.text}</p>
              </div>
            </div>
          ))}
          {typing && (
            <div className={styles.row}>
              <Avatar who={next.who} />
              <div className={`${styles.bubble} ${styles.dots}`} aria-label={`${NAMES[next.who]} is typing`}>
                <i />
                <i />
                <i />
              </div>
            </div>
          )}
        </div>

        <footer className={styles.footer}>
          {ready ? (
            <button
              type="button"
              className={styles.button}
              onClick={(e) => {
                e.stopPropagation();
                done();
              }}
            >
              CONTINUE (Enter)
            </button>
          ) : (
            <span>Click or press Space to speed up</span>
          )}
        </footer>
      </section>

      {panel && receipts.length > 0 && (
        <aside className={styles.receipts}>
          <h3>RECEIPTS</h3>
          <ol>
            {receipts.map((r, i) => (
              <li key={`${r.lieId}-${i}`} style={{ animationDelay: `${i * 0.25}s` }}>
                <dl>
                  <dt>You told {NAMES[r.personId]}</dt>
                  <dd className={styles.words}>{r.quote ? `"${r.quote}"` : "Something too vague to quote"}</dd>
                  <dt>Claim</dt>
                  <dd>{r.claim}</dd>
                  <dt>Actual fact</dt>
                  <dd className={styles.fact}>{r.fact}</dd>
                </dl>
                <div className={`${styles.stamp} ${styles[r.verdict]}`} style={{ animationDelay: `${i * 0.25 + 0.3}s` }}>
                  {STAMP[r.verdict]}
                  {r.trustChange !== 0 && <small>{r.trustChange} trust</small>}
                </div>
              </li>
            ))}
          </ol>
        </aside>
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Face from "./Avatar.tsx";
import { GROUP_NAME, NAMES, pace } from "../lib/leak.ts";
import type { ChatLine } from "../lib/leak.ts";
import type { PersonId, Receipt, Verdict } from "../lib/types.ts";
import styles from "./Leak.module.css";

type Props = { lines: ChatLine[]; receipts: Receipt[]; title?: string; onDone(): void };

const STAMP: Record<Verdict, string> = {
  BUSTED: "BUSTED",
  WIFI_AGAIN: "WIFI AGAIN?",
  CLOSE_CALL: "CLOSE CALL",
  CONTRADICTED: "CONTRADICTED",
};

function Avatar({ who }: { who: PersonId }) {
  return (
    <span className={`${styles.avatar} ${styles[who]}`} aria-hidden>
      <Face who={who} size={36} />
    </span>
  );
}

const proofIn = (line: ChatLine, receipts: Receipt[]) =>
  receipts.find((r) => r.verdict !== "CLOSE_CALL" && r.personId === line.who && r.quote.trim() && line.quote?.includes(r.quote.trim()))
    ?.quote.trim();

// Once the reply lands, the words that gave the player away light up inside their own message.
function Quote({ text, proof }: { text: string; proof?: string }) {
  const at = proof ? text.indexOf(proof) : -1;
  return (
    <blockquote className={styles.quote} dir="auto">
      <span>You</span>
      {proof && at >= 0 ? (
        <>
          {text.slice(0, at)}
          <mark>{proof}</mark>
          {text.slice(at + proof.length)}
        </>
      ) : (
        text
      )}
    </blockquote>
  );
}

const ARM_MS = 700;

export default function Leak({ lines, receipts, title = GROUP_NAME, onDone }: Props) {
  // Messages already on screen are kept here, so late banter can only change what is still to come.
  const [seen, setSeen] = useState<ChatLine[]>([]);
  const [dots, setDots] = useState(false);
  const [panel, setPanel] = useState(false);
  const [ready, setReady] = useState(false);
  const [bustedFreeze, setBustedFreeze] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const finished = useRef(false);
  const next = lines[seen.length] as ChatLine | undefined;
  const prev = seen.at(-1);
  const total = receipts.reduce((sum, r) => sum + r.trustChange, 0);
  const hasBusted = receipts.some((r) => r.verdict === "BUSTED");

  const advance = useCallback(() => {
    setDots(false);
    if (next) setSeen([...seen, next]);
    else setPanel(true);
  }, [next, seen]);

  const skip = useCallback(() => {
    if (panel) return;
    setSeen(lines);
    setDots(false);
    setPanel(true);
  }, [lines, panel]);

  // Silence to read the last message, then dots, then the next one. The receipts open after a beat.
  useEffect(() => {
    if (panel) return;
    if (!next) {
      const timer = setTimeout(advance, receipts.length ? 1300 : 300);
      return () => clearTimeout(timer);
    }
    const { pause, typing } = pace(prev, next);
    const start = setTimeout(() => setDots(true), pause);
    const land = setTimeout(advance, pause + typing);
    return () => {
      clearTimeout(start);
      clearTimeout(land);
    };
  }, [advance, next, panel, prev, receipts.length]);

  // Continue unlocks a moment after the end, so mashing a key never skips the receipts.
  useEffect(() => {
    if (!panel) return;
    if (hasBusted) {
      setBustedFreeze(true);
    }
    const freezeTimer = hasBusted ? setTimeout(() => setBustedFreeze(false), 450) : null;
    const timer = setTimeout(() => setReady(true), ARM_MS);
    return () => {
      if (freezeTimer) clearTimeout(freezeTimer);
      clearTimeout(timer);
    };
  }, [hasBusted, panel]);

  const done = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    onDone();
  }, [onDone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.key !== "Enter") return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.key === "Enter" && ready) done();
      else if (!panel) advance();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance, done, panel, ready]);

  useEffect(() => {
    const el = feed.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [seen, dots]);

  return (
    <div
      className={`${styles.overlay} ${bustedFreeze ? styles.bustedZoom : ""}`}
      onClick={panel ? undefined : skip}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <section className={styles.phone}>
        <header className={styles.header}>
          <div className={styles.stack}>
            <Avatar who="kavya" />
            <Avatar who="iyer" />
            <Avatar who="arjun" />
          </div>
          <div>
            <h2>{title}</h2>
            <p>{dots && next ? `${NAMES[next.who]} is typing` : "Kavya, Prof Iyer, Arjun"}</p>
          </div>
        </header>

        <div className={styles.feed} ref={feed} aria-live="polite">
          <div className={styles.system}>Kavya created the group &quot;{GROUP_NAME}&quot;</div>
          {seen.map((line, i) => (
            <div className={styles.row} key={i}>
              <Avatar who={line.who} />
              <div className={styles.bubble}>
                <b className={styles[`${line.who}Name`]}>{NAMES[line.who]}</b>
                {line.quote && <Quote text={line.quote} proof={i < seen.length - 1 ? proofIn(line, receipts) : undefined} />}
                <p>{line.text}</p>
              </div>
            </div>
          ))}
          {dots && next && (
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
            <span>{panel && receipts.length ? "Reading the receipts" : "Click or press Space to speed up"}</span>
          )}
        </footer>
      </section>

      {panel && receipts.length > 0 && (
        <aside className={styles.receipts}>
          <h3>RECEIPTS</h3>
          <ol>
            {receipts.map((r, i) => (
              <li key={`${r.lieId}-${i}`} style={{ animationDelay: `${i * 0.45}s` }}>
                <dl>
                  <dt>Your words to {NAMES[r.personId]}</dt>
                  <dd className={styles.words} dir="auto">{r.quote.trim() ? `"${r.quote}"` : "Something too vague to quote"}</dd>
                  <dt>What you claimed</dt>
                  <dd>{r.claim}</dd>
                  <dt>What was true</dt>
                  <dd className={r.verdict === "CLOSE_CALL" || r.verdict === "CONTRADICTED" ? undefined : styles.fact}>{r.fact}</dd>
                </dl>
                <div className={`${styles.stamp} ${styles[r.verdict]}`} style={{ animationDelay: `${i * 0.45 + 0.3}s` }}>
                  {STAMP[r.verdict]}
                  <small>{r.trustChange === 0 ? "no trust lost" : `${NAMES[r.personId]} ${r.trustChange} trust`}</small>
                </div>
              </li>
            ))}
          </ol>
          <p className={styles.total}>{total === 0 ? "NOTHING PROVED. THIS TIME." : `TOTAL ${total} TRUST`}</p>
        </aside>
      )}

      {bustedFreeze && (
        <div className={styles.bustedStamp} aria-hidden="true">
          BUSTED
        </div>
      )}
    </div>
  );
}

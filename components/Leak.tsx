"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirm } from "../lib/confirm.ts";
import { FLAGS } from "../lib/flags.ts";
import Face from "./Avatar.tsx";
import { GROUP_NAME, NAMES, pace } from "../lib/leak.ts";
import type { ChatLine } from "../lib/leak.ts";
import type { PersonId, Receipt, Verdict } from "../lib/types.ts";
import styles from "./Leak.module.css";

type Props = {
  lines: ChatLine[];
  receipts: Receipt[];
  title?: string;
  doneLabel?: string;
  full?: string; // the player's whole typed message
  onDone(): void;
};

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

// The text with one part of it highlighted; null when that part is not in it.
function marked(text: string, part?: string) {
  const at = part ? text.indexOf(part) : -1;
  if (!part || at < 0) return null;
  return (
    <>
      {text.slice(0, at)}
      <mark>{part}</mark>
      {text.slice(at + part.length)}
    </>
  );
}

// Once the reply lands, the words that gave the player away light up inside their own message.
// With the whole message to hand, it is shown in full with the caught part highlighted.
function Quote({ text, proof, full }: { text: string; proof?: string; full?: string }) {
  return (
    <blockquote className={styles.quote} dir="auto">
      <span>You</span>
      {(proof && marked(full ?? text, proof)) || full || text}
    </blockquote>
  );
}

const ARM_MS = 700;
const GUARD_MS = 300; // presses this soon after CONTINUE appears are ignored

export default function Leak({ lines, receipts, title = GROUP_NAME, doneLabel, full, onDone }: Props) {
  // Messages already on screen are kept here, so late banter can only change what is still to come.
  const [seen, setSeen] = useState<ChatLine[]>([]);
  const [dots, setDots] = useState(false);
  const [panel, setPanel] = useState(false);
  const [ready, setReady] = useState(false);
  const [bustedFreeze, setBustedFreeze] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const finished = useRef(false);
  const readyAt = useRef(0);
  const mountedAt = useRef(0);
  const next = lines[seen.length] as ChatLine | undefined;
  const prev = seen.at(-1);
  const total = receipts.reduce((sum, r) => sum + r.trustChange, 0);
  const hasBusted = receipts.some((r) => r.verdict === "BUSTED");

  useEffect(() => {
    mountedAt.current = performance.now();
  }, []);

  const advance = useCallback(() => {
    setDots(false);
    if (next) setSeen([...seen, next]);
    else setPanel(true);
  }, [next, seen]);

  const onOverlayClick = useCallback(() => {
    if (panel || performance.now() - mountedAt.current < GUARD_MS) return;
    advance();
  }, [advance, panel]);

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
    const timer = setTimeout(() => {
      setReady(true);
    }, ARM_MS);
    return () => {
      if (freezeTimer) clearTimeout(freezeTimer);
      clearTimeout(timer);
    };
  }, [hasBusted, panel]);

  useEffect(() => {
    if (ready) readyAt.current = performance.now();
  }, [ready]);

  const done = useCallback(() => {
    if (finished.current || readyAt.current === 0 || performance.now() - readyAt.current < GUARD_MS) return;
    finished.current = true;
    onDone();
  }, [onDone]);

  // One press: the next message while the chat runs, Continue once the button is up.
  useConfirm(() => {
    if (ready) done();
    else if (!panel) advance();
  }, { enabled: FLAGS.confirmEverywhere, guardMs: GUARD_MS, screenKey: ready ? "ready" : panel ? "receipts" : "chat" });

  useEffect(() => {
    if (FLAGS.confirmEverywhere) return;
    const ours = (e: KeyboardEvent) => e.code === "Space" || e.key === "Enter";
    const onKey = (e: KeyboardEvent) => {
      if (!ours(e)) return;
      e.preventDefault(); // the focused button must not also click itself
      if (e.repeat) return;
      if (ready) done();
      else if (!panel) advance();
    };
    // Some browsers click a focused button when Space is released.
    const onKeyUp = (e: KeyboardEvent) => {
      if (ours(e)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [advance, done, panel, ready]);

  useEffect(() => {
    const el = feed.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [seen, dots]);

  return (
    <div
      className={`${styles.overlay} ${bustedFreeze ? styles.bustedZoom : ""}`}
      onClick={panel ? undefined : onOverlayClick}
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
                {line.quote && <Quote text={line.quote} full={full} proof={i < seen.length - 1 ? proofIn(line, receipts) : undefined} />}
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
              autoFocus
              onClick={(e) => {
                e.stopPropagation();
                done();
              }}
            >
              {doneLabel ?? (FLAGS.confirmEverywhere ? "CONTINUE (SPACE)" : "CONTINUE (Enter)")}
            </button>
          ) : (
            <span>{panel && receipts.length ? "Reading the receipts" : `Click or press ${FLAGS.confirmEverywhere ? "SPACE" : "Space"} to speed up`}</span>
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
                  <dd className={styles.words} dir="auto">
                    {full && marked(full, r.quote.trim()) ? (
                      <span className={styles.full}>&quot;{marked(full, r.quote.trim())}&quot;</span>
                    ) : r.quote.trim() ? (
                      `"${r.quote}"`
                    ) : (
                      "Something too vague to quote"
                    )}
                  </dd>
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
          <p className={styles.total}>{total === 0 ? (hasBusted ? "NO FURTHER TRUST LOST." : "NOTHING PROVED. THIS TIME.") : `TOTAL ${total} TRUST`}</p>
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

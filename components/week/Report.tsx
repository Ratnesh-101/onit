"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ReportState,
  type SentenceState,
  done as isDone,
  lowestActiveId,
  markReplied,
  result,
  shouldPromptReply,
  slash,
  step,
} from "../../lib/report.ts";
import { setMood } from "../../lib/score.ts";
import styles from "./Report.module.css";

type Props = {
  state: ReportState;
  percent: number; // true % of report now (0..100)
  onChange(s: ReportState): void;
  onReply(text: string): void; // the "how far?" answer
  onDone(s: ReportState): void;
  paused?: boolean;
};

const QUICK_REPLIES = ["halfway", "nearly done", "just started"] as const;
const FX_MS = 280;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export default function Report({
  state,
  percent,
  onChange,
  onReply,
  onDone,
  paused = false,
}: Props) {
  const [draft, setDraft] = useState("");
  const [fx, setFx] = useState<{ key: number; x: number; y: number } | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const promptOpen = shouldPromptReply(state);
  const finished = isDone(state);
  const promptRef = useRef(promptOpen);
  promptRef.current = promptOpen;

  const inputRef = useRef<HTMLInputElement | null>(null);
  const fxTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doneRef = useRef(false);
  const repliedRef = useRef(false);

  const pct = clamp(Math.round(Number.isFinite(percent) ? percent : 0), 0, 100);

  useEffect(() => {
    setMood("text", { room: "hostel" });
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const s = stateRef.current;
      if (pausedRef.current || document.hidden || promptRef.current || isDone(s)) return;
      onChangeRef.current(step(s, dt));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const doSlash = useCallback(
    (s: ReportState, id: string) => {
      const target = s.sentences.find((it) => it.id === id && it.status === "falling");
      if (fxTimer.current !== null) clearTimeout(fxTimer.current);
      if (target) {
        setFx({
          key: Date.now(),
          x: clamp(target.x * 100, 18, 82),
          y: clamp(target.y * 84 + 8, 8, 92),
        });
        fxTimer.current = setTimeout(() => setFx(null), FX_MS);
      } else {
        setFx(null);
      }
      onChange(slash(s, id));
    },
    [onChange],
  );

  const doSlashRef = useRef(doSlash);
  doSlashRef.current = doSlash;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "j" && e.key !== "J") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable)
      ) {
        return;
      }
      const s = stateRef.current;
      if (pausedRef.current || promptRef.current || isDone(s)) return;
      const id = lowestActiveId(s);
      if (id !== null) doSlashRef.current(s, id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(
    () => () => {
      if (fxTimer.current !== null) clearTimeout(fxTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (promptOpen) inputRef.current?.focus();
  }, [promptOpen]);

  const send = (raw: string) => {
    if (repliedRef.current || stateRef.current.replied) return;
    const text = raw.trim();
    if (text === "") return;
    repliedRef.current = true;
    onReply(text);
    onChange(markReplied(state));
    setDraft("");
  };

  const res = finished ? result(state) : null;
  const active: SentenceState[] = state.sentences.filter((sn) => sn.status === "falling");

  return (
    <section className={styles.report} aria-label="Hostel Water Usage report">
      <header className={styles.hud}>
        <span className={styles.hudLabel}>REPORT</span>
        <span className={pct < 25 ? `${styles.hudPct} ${styles.hudPctLow}` : styles.hudPct}>
          {pct}
          <span className={styles.pctSign}>%</span>
        </span>
        <span className={styles.bar}>
          <span className={styles.fill} style={{ width: `${pct}%` }} />
        </span>
      </header>

      <div className={styles.wrinkleBar}>
        <span className={styles.wrinkleTag}>{state.wrinkle}</span>
        <span className={styles.wrinkleHint}>{state.hint}</span>
      </div>

      <div className={styles.playfield}>
        {active.map((sn) => (
          <button
            key={sn.id}
            type="button"
            className={styles.sentence}
            style={{
              left: `${clamp(sn.x * 100, 28, 72)}%`,
              top: `${clamp(sn.y * 84 + 8, 8, 92)}%`,
            }}
            onClick={() => doSlash(state, sn.id)}
            aria-label={`Slash: ${sn.text}`}
          >
            {sn.text}
          </button>
        ))}

        {fx && (
          <span
            key={fx.key}
            className={styles.slashFx}
            style={{ left: `${fx.x}%`, top: `${fx.y}%` }}
            aria-hidden="true"
          />
        )}

        {finished && res && (
          <div className={styles.doneLayer}>
            <div className={styles.card}>
              <p className={styles.doneTitle}>report draft updated</p>
              <p className={styles.stars} aria-label={`${res.stars} of 3 stars`}>
                {[0, 1, 2].map((i) => (
                  <span key={i} className={i < res.stars ? styles.starOn : styles.starOff}>
                    ★
                  </span>
                ))}
              </p>
              <p className={styles.doneLine}>
                progress gained: <b>+{Math.round(res.progress * 100)}%</b>
              </p>
              <p className={styles.doneLine}>
                time: <b>{Math.round(res.seconds)}s</b>
              </p>
              <button
                type="button"
                className={styles.continue}
                onClick={() => {
                  if (doneRef.current) return;
                  doneRef.current = true;
                  onDone(state);
                }}
              >
                Continue
              </button>
            </div>
          </div>
        )}
      </div>

      <footer className={styles.hint}>
        tap filler to slash · let facts land · <kbd>J</kbd> lowest
      </footer>

      {promptOpen && (
        <div
          className={styles.overlay}
          role="dialog"
          aria-modal="true"
          aria-label="How far are you?"
        >
          <div className={styles.card}>
            <div className={styles.cardHead}>
              <span className={styles.bubble}>how far?</span>
              <span className={styles.chip}>{pct}%</span>
            </div>
            <div className={styles.quickRow}>
              {QUICK_REPLIES.map((q) => (
                <button key={q} type="button" className={styles.quickBtn} onClick={() => send(q)}>
                  {q}
                </button>
              ))}
            </div>
            <form
              className={styles.form}
              onSubmit={(e) => {
                e.preventDefault();
                send(draft);
              }}
            >
              <input
                ref={inputRef}
                className={styles.input}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="type an answer…"
                maxLength={140}
                enterKeyHint="send"
                aria-label="Your answer"
              />
              <button type="submit" className={styles.send} disabled={draft.trim() === ""}>
                Send
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

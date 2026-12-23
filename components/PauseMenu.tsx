"use client";

// The pause screen for the day and the boss fight. Mounted only while paused.
import { useEffect, useRef, useState } from "react";
import { duck } from "../lib/score.ts";
import { resetSaved } from "../lib/settings.ts";
import type { DayRow } from "../lib/settings.ts";
import Volume from "./Volume.tsx";
import styles from "./PauseMenu.module.css";

type Props = {
  screen: "day" | "boss";
  rows: DayRow[];
  controls: { keys: string[]; label: string }[];
  onResume(): void;
  onRestartDay?(): void;
  onReplayTutorial?(): void;
  onQuit?(): void;
};

type Risky = "restart" | "quit" | "reset";

export default function PauseMenu({ screen, rows, controls, onResume, onRestartDay, onReplayTutorial, onQuit }: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const resume = useRef<HTMLButtonElement>(null);
  const [armed, setArmed] = useState<Risky | null>(null);
  const [resets, setResets] = useState(0); // remounts the sliders so they read the cleared values
  const latest = useRef({ screen, onResume });
  latest.current = { screen, onResume };

  useEffect(() => {
    // capture on the window, so no game listener sees a key; default actions still happen
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key === "Escape" || (e.code === "KeyP" && latest.current.screen === "boss")) {
        e.preventDefault();
        if (!e.repeat) latest.current.onResume();
      } else if (e.key === "Tab") {
        e.preventDefault();
        const items = Array.from(dialog.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)") ?? []);
        const at = items.indexOf(document.activeElement as HTMLElement);
        const next = at < 0 ? (e.shiftKey ? items.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + items.length) % items.length;
        items[next]?.focus();
      } else if (e.key === "Enter" && e.repeat) {
        e.preventDefault(); // a held Enter must not confirm a second click
      }
    };
    const before = document.activeElement as HTMLElement | null;
    window.addEventListener("keydown", onKey, true);
    resume.current?.focus();
    duck(true, "pause");
    return () => {
      window.removeEventListener("keydown", onKey, true);
      duck(false, "pause");
      before?.focus?.();
    };
  }, []);

  // first click arms the button, second click does it
  const armedAt = useRef(0);
  const confirm = (what: Risky, run: () => void) => () => {
    if (armed !== what) {
      armedAt.current = performance.now();
      return setArmed(what);
    }
    // a double click or double tap has not read the warning
    if (performance.now() - armedAt.current < 500) return;
    setArmed(null);
    run();
  };
  const plain = (run: () => void) => () => {
    setArmed(null);
    run();
  };
  const risky = (what: Risky) => (armed === what ? `${styles.btn} ${styles.armed}` : styles.btn);

  return (
    <div ref={dialog} className={styles.menu} role="dialog" aria-modal="true" aria-labelledby="pause-title" tabIndex={-1} data-testid="pause-menu">
      <div className={styles.sheet}>
        <header className={styles.head}>
          <div>
            <p className={styles.over}>ON IT / BREAK</p>
            <h2 id="pause-title" className={styles.title}>Paused</h2>
          </div>
          <button ref={resume} type="button" className={`${styles.btn} ${styles.primary}`} onClick={plain(onResume)} data-testid="resume">
            Resume <kbd className={`${styles.cap} ${styles.keyHint}`}>Esc</kbd>
          </button>
        </header>

        <div className={styles.actions}>
          <button type="button" className={styles.btn} onClick={plain(onResume)}>Resume</button>
          {onRestartDay && (
            <button type="button" className={risky("restart")} onClick={confirm("restart", onRestartDay)}>
              {armed === "restart" ? "Sure? You lose this day" : "Restart day"}
            </button>
          )}
          {onReplayTutorial && (
            <button type="button" className={styles.btn} onClick={plain(onReplayTutorial)}>Replay tutorial</button>
          )}
          {onQuit && (
            <button type="button" className={risky("quit")} onClick={confirm("quit", onQuit)}>
              {armed === "quit" ? "Sure? You lose this day" : "Back to title"}
            </button>
          )}
        </div>

        <div className={styles.columns}>
          <section className={`${styles.box} ${styles.sound}`}>
            <h3 className={styles.heading}>Sound</h3>
            <Volume key={resets} />
          </section>
          <section className={`${styles.box} ${styles.keyHint}`}>
            <h3 className={styles.heading}>Controls while playing</h3>
            <ul className={styles.controls}>
              {controls.map((c) => (
                <li key={c.label}>
                  <span className={styles.keys}>
                    {c.keys.map((k) => <kbd key={k} className={styles.cap}>{k}</kbd>)}
                  </span>
                  <span>{c.label}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className={styles.box}>
          <h3 className={styles.heading}>{screen === "boss" ? "Your final build" : "Your day"}</h3>
          <dl className={styles.day}>
            {rows.map((r) => (
              <div key={r.label}>
                <dt>{r.label}</dt>
                <dd className={styles.value}>{r.value}</dd>
                <dd className={styles.gives}>{r.gives}</dd>
              </div>
            ))}
          </dl>
        </section>

        <footer className={styles.foot}>
          <button type="button" className={risky("reset")} onClick={confirm("reset", () => { resetSaved(); setResets((n) => n + 1); })}>
            {armed === "reset" ? "Sure? Clear saved settings" : "Reset saved settings"}
          </button>
          <span role="status">{resets > 0 ? "Saved settings cleared." : ""}</span>
        </footer>
      </div>
    </div>
  );
}

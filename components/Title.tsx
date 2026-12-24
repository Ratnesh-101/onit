"use client";

import { useEffect, useRef, useState } from "react";
import { useConfirm } from "../lib/confirm.ts";
import { FLAGS } from "../lib/flags.ts";
import { isMusicMuted } from "../lib/music.ts";
import { setMood } from "../lib/score.ts";
import { isMuted } from "../lib/sound.ts";
import type { Mode } from "../lib/types.ts";
import styles from "./Title.module.css";

const PX = 16;

const GLYPHS: Record<string, string[]> = {
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  N: ["10001", "11001", "11001", "10101", "10011", "10011", "10001"],
  I: ["111", "010", "010", "010", "010", "010", "111"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  " ": ["000", "000", "000", "000", "000", "000", "000"],
};

type Cell = { x: number; y: number; hot: boolean };

const LOGO_CELLS: Cell[] = (() => {
  const cells: Cell[] = [];
  let cursor = 0;
  let hot = false;
  for (const ch of "ON IT") {
    if (ch === " ") hot = true;
    const glyph = GLYPHS[ch] ?? GLYPHS[" "];
    glyph.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx += 1) {
        if (row[rx] === "1") cells.push({ x: cursor + rx, y: ry, hot });
      }
    });
    cursor += glyph[0].length + 1;
  }
  return cells;
})();

const SPARKS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 26, y: 2 },
  { x: 12, y: 1 },
];

function Logo() {
  return (
    <svg
      className={styles.logo}
      viewBox="0 0 448 136"
      role="img"
      aria-label="ON IT"
      shapeRendering="crispEdges"
    >
      <g transform={`translate(${PX} ${PX})`}>
        <g transform={`scale(${PX})`} fill="var(--line)">
          {LOGO_CELLS.map((c) => (
            <rect key={`sh-${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} />
          ))}
        </g>
      </g>
      <g transform={`scale(${PX})`}>
        {LOGO_CELLS.map((c) => (
          <rect
            key={`${c.x}-${c.y}`}
            x={c.x}
            y={c.y}
            width={1}
            height={1}
            fill={c.hot ? "var(--lime)" : "var(--gold)"}
          />
        ))}
        {SPARKS.map((s, i) => (
          <g
            key={`spark-${i}`}
            className={styles.spark}
            style={{ animationDelay: `${i * 0.9}s` }}
          >
            <rect x={s.x} y={s.y - 1} width={1} height={3} />
            <rect x={s.x - 1} y={s.y} width={3} height={1} />
          </g>
        ))}
      </g>
    </svg>
  );
}

export default function Title({ onStart }: { onStart: (mode: Mode) => void }) {
  // Browsers block sound until a gesture, so say so. Set after mount: the mute choice lives in the browser.
  const [hint, setHint] = useState(false);
  // Menu items in order: NORMAL, DAILY, 90-SECOND STORY. Arrows move focus between them;
  // Enter and Space then press the focused button (one activation, no double fire).
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  // Press the focused mode, or NORMAL if focus is elsewhere.
  useConfirm(() => {
    const at = items.current.find((b) => b === document.activeElement);
    (at ?? items.current[0])?.click();
  }, { enabled: FLAGS.confirmEverywhere });
  useEffect(() => {
    const onArrow = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const buttons = items.current.filter((b): b is HTMLButtonElement => !!b);
      if (buttons.length === 0) return;
      e.preventDefault();
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = at < 0 ? (step > 0 ? 0 : buttons.length - 1) : (at + step + buttons.length) % buttons.length;
      buttons[next].focus();
    };
    window.addEventListener("keydown", onArrow);
    return () => window.removeEventListener("keydown", onArrow);
  }, []);
  useEffect(() => {
    setHint(!isMusicMuted() && !isMuted());
    setMood("title"); // heard from the first click or key
    const startOnGesture = () => {
      setHint(false);
      window.removeEventListener("pointerdown", startOnGesture);
      window.removeEventListener("keydown", startOnGesture);
    };
    window.addEventListener("pointerdown", startOnGesture);
    window.addEventListener("keydown", startOnGesture);
    return () => {
      window.removeEventListener("pointerdown", startOnGesture);
      window.removeEventListener("keydown", startOnGesture);
    };
  }, []);

  return (
    <main className={styles.title}>
      <div className={styles.inner}>
        <Logo />
        <p className={styles.pitch}>You text people &quot;on it&quot; when you haven&apos;t started. Then the group chat posts the receipts.</p>

        <div className={styles.modes} role="group" aria-label="Choose a mode">
          <button
            type="button"
            data-testid="start-normal"
            autoFocus
            ref={(el) => { items.current[0] = el; }}
            className={styles.modeBtn}
            onClick={() => onStart("normal")}
          >
            NORMAL: a new day every run
          </button>
          <button
            type="button"
            data-testid="start-daily"
            ref={(el) => { items.current[1] = el; }}
            className={`${styles.modeBtn} ${styles.daily}`}
            onClick={() => onStart("daily")}
          >
            DAILY: same day for everyone. Compare scores.
          </button>
          <button
            type="button"
            data-testid="start-tour"
            ref={(el) => { items.current[2] = el; }}
            className={`${styles.modeBtn} ${styles.tour}`}
            onClick={() => window.location.assign("/?tour=1")}
          >
            90-SECOND STORY: one lie, one boss, one truth.
          </button>
        </div>

        <p className={styles.controls}>
          {FLAGS.confirmEverywhere
            ? "WASD/Arrows move · S/Down duck · SPACE interact · hold SPACE to speed up work · Enter send · R restart"
            : "WASD/Arrows move · S/Down duck · E interact · Space fast-forward · Enter send · R restart"}
        </p>
        {/* visibility, not removal, so nothing jumps */}
        <p className={styles.soundHint} style={{ visibility: hint ? "visible" : "hidden" }} data-testid="sound-hint">
          ♪ Click anywhere for sound
        </p>
      </div>
    </main>
  );
}

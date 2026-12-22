"use client";

import { useEffect, useState } from "react";
import type { Mode } from "../lib/types.ts";
import Avatar from "./Avatar.tsx";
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
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (revealed) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
      }
      setRevealed(true);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [revealed]);

  return (
    <main
      className={revealed ? styles.title : `${styles.title} ${styles.ready}`}
      onClick={() => {
        if (!revealed) setRevealed(true);
      }}
    >
      <div className={styles.scene} aria-hidden="true">
        <div className={styles.stars} />
        <div className={`${styles.stars} ${styles.starsB}`} />
        <span className={`${styles.bigStar} ${styles.s1}`} />
        <span className={`${styles.bigStar} ${styles.s2}`} />
        <span className={`${styles.bigStar} ${styles.s3}`} />
        <div className={styles.moon}>
          <span className={styles.craterA} />
          <span className={styles.craterB} />
        </div>
        <div className={styles.skyline}>
          <span className={`${styles.bld} ${styles.f1}`} />
          <span className={`${styles.bld} ${styles.f2}`} />
          <span className={`${styles.bld} ${styles.f3}`} />
          <span className={`${styles.bld} ${styles.f4}`} />
          <span className={`${styles.bld} ${styles.b1}`}>
            <span className={styles.win} />
          </span>
          <span className={`${styles.bld} ${styles.b2}`}>
            <span className={styles.win} />
          </span>
          <span className={`${styles.bld} ${styles.b3}`}>
            <span className={`${styles.win} ${styles.winCool}`} />
          </span>
          <span className={`${styles.bld} ${styles.b4}`} />
          <span className={`${styles.bld} ${styles.b5}`}>
            <span className={styles.win} />
          </span>
          <span className={`${styles.bld} ${styles.b6}`}>
            <span className={`${styles.win} ${styles.winFlick}`} />
          </span>
        </div>
        <span className={`${styles.lamp} ${styles.lampA}`}>
          <span className={styles.pool} />
        </span>
        <span className={`${styles.lamp} ${styles.lampB}`}>
          <span className={styles.pool} />
        </span>
        <div className={styles.ground} />
        <div className={styles.caravan}>
          <span className={`${styles.bubble} ${styles.lie3}`}>wifi died</span>
          <span className={`${styles.bubble} ${styles.lie2}`}>in class rn</span>
          <span className={`${styles.bubble} ${styles.lie1}`}>almost done</span>
          <div className={styles.walker}>
            <Avatar who="you" />
          </div>
        </div>
      </div>

      <div className={styles.inner}>
        <Logo />
        <p className={styles.pitch}>You told everyone you&apos;re on it. You&apos;re not.</p>

        {revealed ? (
          <div className={styles.modes} role="group" aria-label="Choose a mode">
            <button
              type="button"
              data-testid="start-normal"
              autoFocus
              className={styles.modeBtn}
              onClick={() => onStart("normal")}
            >
              Normal
            </button>
            <button
              type="button"
              data-testid="start-daily"
              className={`${styles.modeBtn} ${styles.daily}`}
              onClick={() => onStart("daily")}
            >
              Daily
            </button>
          </div>
        ) : (
          <p className={styles.pressKey}>Press any key · or click / tap</p>
        )}

        <p className={styles.controls}>
          WASD/Arrows move · E interact · Space fast-forward · Enter send · R restart
        </p>
      </div>
    </main>
  );
}

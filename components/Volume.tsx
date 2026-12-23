"use client";

// Music and Effects sliders. Saved by lib/score.ts.
import { useEffect, useState } from "react";
import type { KeyboardEvent } from "react";
import { getVolume, setVolume } from "../lib/score.ts";
import type { Volume as Kind } from "../lib/score.ts";
import styles from "./Volume.module.css";

const ROWS: [Kind, string][] = [["music", "Music"], ["effects", "Effects"]];

// The game listens on the window: the slider's own keys must not move the player or restart the day.
function keepKeys(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === "Escape") e.currentTarget.blur();
  else if (e.key !== "Tab") e.stopPropagation();
}

export default function Volume() {
  const [level, setLevel] = useState({ music: 1, effects: 1 });
  // read after mount: the server has no saved value
  useEffect(() => setLevel({ music: getVolume("music"), effects: getVolume("effects") }), []);

  return (
    <div className={styles.volume} data-testid="volume">
      {ROWS.map(([kind, label]) => (
        <label key={kind} className={styles.row}>
          <span>{label}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(level[kind] * 100)}
            onKeyDown={keepKeys}
            onPointerUp={(e) => e.currentTarget.blur()}
            onChange={(e) => {
              const v = Number(e.target.value) / 100;
              setVolume(kind, v);
              setLevel((now) => ({ ...now, [kind]: v }));
            }}
          />
        </label>
      ))}
    </div>
  );
}

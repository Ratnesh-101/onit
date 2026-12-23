"use client";

// Master, Music and Effects sliders and the all-mute. Saved by lib/score.ts.
import { useEffect, useState } from "react";
import type { KeyboardEvent } from "react";
import { getVolume, isAllMuted, onMuteChange, setVolume, toggleAllMuted } from "../lib/score.ts";
import type { Volume as Kind } from "../lib/score.ts";
import styles from "./Volume.module.css";

const ROWS: [Kind, string][] = [["master", "Master"], ["music", "Music"], ["effects", "Effects"]];

// The game listens on the window: the control's own keys must not move the player or restart the day.
function keepKeys(e: KeyboardEvent<HTMLElement>) {
  if (e.key === "Escape") e.currentTarget.blur();
  else if (e.key !== "Tab") e.stopPropagation();
}

export default function Volume() {
  const [level, setLevel] = useState({ master: 1, music: 1, effects: 1 });
  const [muted, setMuted] = useState(false);
  // read after mount (the server has no saved value), and again on every mute change or reset
  useEffect(() => {
    const read = () => {
      setLevel({ master: getVolume("master"), music: getVolume("music"), effects: getVolume("effects") });
      setMuted(isAllMuted());
    };
    read();
    return onMuteChange(read);
  }, []);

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
            onChange={(e) => {
              const v = Number(e.target.value) / 100;
              setVolume(kind, v);
              setLevel((now) => ({ ...now, [kind]: v }));
            }}
          />
          <output aria-hidden="true">{Math.round(level[kind] * 100)}</output>
        </label>
      ))}
      <button type="button" className={styles.mute} aria-pressed={muted} onKeyDown={keepKeys} onClick={() => toggleAllMuted()}>
        {muted ? "☑" : "☐"} Mute all sound
      </button>
    </div>
  );
}

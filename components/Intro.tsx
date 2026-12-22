"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { play, type SoundName } from "../lib/sound.ts";
import styles from "./Intro.module.css";

export interface IntroProps {
  onDone(): void;
  taskTitles: string[];
}

type Beat = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const BEAT_MS: Record<Beat, number> = {
  1: 2200,
  2: 3000,
  3: 3000,
  4: 3200,
  5: 2000,
  6: 2200,
  7: 1800,
};

function safePlay(name: SoundName): void {
  try {
    play(name);
  } catch {
    // Browser may block audio before user gesture.
  }
}

export default function Intro({ onDone, taskTitles }: IntroProps) {
  const [beat, setBeat] = useState<Beat>(1);
  const [bubbles, setBubbles] = useState<number>(0);
  const [fadingBubbles, setFadingBubbles] = useState<boolean>(false);
  const [eyesOpen, setEyesOpen] = useState<boolean>(false);
  const [declinedMsg, setDeclinedMsg] = useState<boolean>(false);
  const [shakeKey, setShakeKey] = useState<number>(0);
  const [slammedCount, setSlammedCount] = useState<number>(0);

  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDoneRef.current();
  }, []);

  const reply = useCallback(() => {
    if (doneRef.current) return;
    if (beat === 2) {
      safePlay("pop");
      safePlay("chime");
      setBubbles((b) => Math.max(b, 1));
      setBeat(3);
    } else if (beat === 3) {
      safePlay("pop");
      safePlay("chimeLow");
      setBubbles((b) => Math.max(b, 2));
      setBeat(4);
    } else if (beat === 4) {
      safePlay("pop");
      safePlay("chime");
      setBubbles((b) => Math.max(b, 3));
      setEyesOpen(true);
      setBeat(5);
    }
  }, [beat]);

  const handleDeclineClick = useCallback(() => {
    setDeclinedMsg(true);
    setShakeKey((k) => k + 1);
  }, []);

  // Sound cues on beat entry + fading bubbles / eyes state.
  useEffect(() => {
    if (beat === 2 || beat === 3) {
      safePlay("buzz");
    } else if (beat === 5) {
      setEyesOpen(true);
    } else if (beat === 6) {
      safePlay("alarm");
      setFadingBubbles(true);
    }
  }, [beat]);

  // Task titles slam in one by one during beat 6.
  useEffect(() => {
    if (beat !== 6) return;
    setSlammedCount(0);
    if (taskTitles.length === 0) return;
    const stepMs = Math.max(180, Math.floor(1500 / taskTitles.length));
    const timers: number[] = [];
    taskTitles.forEach((_, idx) => {
      const t = window.setTimeout(() => {
        setSlammedCount(idx + 1);
        safePlay("tick");
      }, 220 + idx * stepMs);
      timers.push(t);
    });
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [beat, taskTitles]);

  // Auto-advance timer per beat (~17s total if untouched).
  useEffect(() => {
    const ms = BEAT_MS[beat];
    const timer = window.setTimeout(() => {
      if (beat === 1) {
        setBeat(2);
      } else if (beat === 2) {
        setBubbles((b) => Math.max(b, 1));
        setBeat(3);
      } else if (beat === 3) {
        setBubbles((b) => Math.max(b, 2));
        setBeat(4);
      } else if (beat === 4) {
        setBubbles((b) => Math.max(b, 3));
        setEyesOpen(true);
        setBeat(5);
      } else if (beat === 5) {
        setBeat(6);
      } else if (beat === 6) {
        setBeat(7);
      } else if (beat === 7) {
        finish();
      }
    }, ms);
    return () => window.clearTimeout(timer);
  }, [beat, finish]);

  // Keyboard shortcuts: Esc skips from frame 1; E replies on beats 2-4.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === "Escape") {
        e.preventDefault();
        finish();
        return;
      }
      if (e.key === "e" || e.key === "E") {
        if (beat === 2 || beat === 3 || beat === 4) {
          e.preventDefault();
          reply();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [beat, finish, reply]);

  const isMorning = beat >= 6;

  return (
    <div
      className={`${styles.overlay} ${isMorning ? styles.morning : styles.night}`}
      role="dialog"
      aria-label="Game intro"
    >
      {beat === 6 && <div className={styles.flash} aria-hidden="true" />}

      <button
        type="button"
        className={styles.skipBtn}
        onClick={finish}
        aria-label="Skip intro"
      >
        Skip [Esc]
      </button>

      {/* Promise bubbles floating behind the player; fade at 9:00 AM */}
      <div
        className={`${styles.bubbles} ${fadingBubbles ? styles.bubblesFade : ""}`}
        aria-hidden="true"
      >
        {Array.from({ length: bubbles }).map((_, i) => (
          <span
            key={i}
            className={styles.bubble}
            style={{ animationDelay: `${i * 0.12}s` }}
          >
            👍
          </span>
        ))}
      </div>

      {/* Hostel room backdrop: snoring Rohan + glowing eyes */}
      <div className={styles.room} aria-hidden="true">
        {beat <= 5 && (
          <div className={styles.rohanBed}>
            <span className={styles.snore}>
              {beat <= 4 ? "Zzz..." : ""}
            </span>
            <div className={styles.eyesRow}>
              {[0, 1, 2].map((idx) => (
                <span
                  key={idx}
                  className={`${styles.eyePair} ${
                    eyesOpen ? styles.eyesOpen : styles.eyesShut
                  }`}
                >
                  <i className={styles.eye} />
                  <i className={styles.eye} />
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className={styles.stage}>
        {beat === 1 && (
          <div className={styles.fadeIn}>
            <div className={styles.phoneGlow} />
            <p className={styles.caption}>Last night. 11:58 PM.</p>
          </div>
        )}

        {beat === 2 && (
          <div className={styles.phoneCard}>
            <div className={styles.sender}>Kavya</div>
            <p className={styles.msg}>
              poster by tomorrow? you&apos;re the best!!
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.yesBtn}
                onClick={reply}
              >
                [E] on it 👍
              </button>
            </div>
          </div>
        )}

        {beat === 3 && (
          <div className={styles.phoneCard}>
            <div className={styles.sender}>Prof Iyer</div>
            <p className={styles.msg}>The report. Tomorrow. Yes?</p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.yesBtn}
                onClick={reply}
              >
                [E] on it 👍
              </button>
            </div>
          </div>
        )}

        {beat === 4 && (
          <div className={styles.phoneCard}>
            <div className={styles.sender}>Rohan</div>
            <p className={styles.msg}>
              bro. party playlist. you&apos;re on it na?
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.yesBtn}
                onClick={reply}
              >
                [E] on it 👍
              </button>
              <button
                key={shakeKey}
                type="button"
                className={`${styles.greyBtn} ${
                  shakeKey > 0 ? styles.shake : ""
                }`}
                onClick={handleDeclineClick}
              >
                {declinedMsg ? "not tonight" : "honestly, I can't"}
              </button>
            </div>
          </div>
        )}

        {beat === 5 && (
          <div className={styles.darkBeat}>
            <p className={styles.caption}>You meant it every time.</p>
          </div>
        )}

        {beat === 6 && (
          <div className={styles.alarmBeat}>
            <p className={styles.clock}>9:00 AM</p>
            <ul className={styles.taskList}>
              {taskTitles.slice(0, slammedCount).map((title, idx) => (
                <li key={`${title}-${idx}`} className={styles.taskSlam}>
                  {title}
                </li>
              ))}
            </ul>
          </div>
        )}

        {beat === 7 && (
          <div className={styles.titleBeat}>
            <h1 className={styles.title}>ON IT</h1>
            <p className={styles.rohanLine}>
              Rohan: &ldquo;bro. who did you NOT say yes to?&rdquo;
            </p>
            <p className={styles.hint}>Move: WASD / arrows. Work: E.</p>
          </div>
        )}
      </div>
    </div>
  );
}

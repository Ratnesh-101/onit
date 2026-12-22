"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { play, type SoundName } from "../lib/sound.ts";
import styles from "./Intro.module.css";

export interface IntroProps {
  onDone(): void;
  taskTitles: string[];
}

type Beat = 1 | 2 | 3 | 4 | 5 | 6 | 7;

// Every screen waits for the player. The line on screen types out first.
const TYPE_MS = 25;
const GUARD_MS = 250; // the key that opened a screen must not skip it
const LINES: Record<Beat, string> = {
  1: "Last night. 11:58 PM.",
  2: "poster by tomorrow? you're the best!!",
  3: "The report. Tomorrow. Yes?",
  4: "bro. party playlist. you're on it na?",
  5: "You meant it every time.",
  6: "",
  7: "Rohan: \u201Cbro. who did you NOT say yes to?\u201D",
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
  const [typing, setTyping] = useState<{ beat: Beat; n: number }>({ beat: 1, n: 0 });
  const shownAt = useRef(0);
  const slamTimers = useRef<number[]>([]);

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
    slamTimers.current = timers;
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

  const typed = typing.beat === beat ? typing.n : 0;
  const complete = beat === 6 ? slammedCount >= taskTitles.length : typed >= LINES[beat].length;
  const line = LINES[beat].slice(0, typed);

  useEffect(() => {
    shownAt.current = performance.now();
    setTyping({ beat, n: 0 });
    const timer = window.setInterval(() => {
      setTyping((s) => (s.beat === beat && s.n < LINES[beat].length ? { beat, n: s.n + 1 } : s));
    }, TYPE_MS);
    return () => window.clearInterval(timer);
  }, [beat]);

  // One press: finish what is appearing, otherwise go to the next screen.
  const advance = useCallback(() => {
    if (doneRef.current || performance.now() - shownAt.current < GUARD_MS) return;
    if (!complete) {
      if (beat === 6) {
        for (const timer of slamTimers.current) window.clearTimeout(timer);
        setSlammedCount(taskTitles.length);
      } else {
        setTyping({ beat, n: LINES[beat].length });
      }
      return;
    }
    shownAt.current = performance.now();
    if (beat === 1) setBeat(2);
    else if (beat <= 4) reply();
    else if (beat === 5) setBeat(6);
    else if (beat === 6) setBeat(7);
    else finish();
  }, [beat, complete, finish, reply, taskTitles]);

  // Space or Enter goes on, E replies on beats 2 to 4, Esc skips from the first frame.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish();
        return;
      }
      const go = e.code === "Space" || e.key === "Enter";
      const yes = (e.key === "e" || e.key === "E") && beat >= 2 && beat <= 4;
      if (!go && !yes) return;
      e.preventDefault(); // also stops a focused button being clicked as well
      if (!e.repeat) advance();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [beat, finish, advance]);

  const isMorning = beat >= 6;

  return (
    <div
      className={`${styles.overlay} ${isMorning ? styles.morning : styles.night}`}
      role="dialog"
      aria-label="Game intro"
      onClick={advance}
    >
      <style>{"@keyframes introBlink{50%{opacity:.2}}@keyframes introPulse{50%{transform:scale(1.08);filter:brightness(1.2)}}"}</style>
      {complete && (beat < 2 || beat > 4) && (
        <div aria-hidden="true" data-testid="intro-next" style={{ position: "absolute", right: 24, bottom: 20, color: "#ffd166", fontSize: 14, textAlign: "center", zIndex: 5, animation: "introBlink 1s infinite" }}>
          <div>▼</div>
          <div>SPACE</div>
        </div>
      )}
      {beat === 6 && <div className={styles.flash} aria-hidden="true" />}

      <button
        type="button"
        className={styles.skipBtn}
        onClick={(e) => {
          e.stopPropagation();
          finish();
        }}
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
            <p className={styles.caption}>{line}&nbsp;</p>
          </div>
        )}

        {beat === 2 && (
          <div className={styles.phoneCard}>
            <div className={styles.sender}>Kavya</div>
            <p className={styles.msg}>{line}&nbsp;</p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.yesBtn}
                style={complete ? { animation: "introPulse 0.9s infinite" } : undefined}
              >
                SPACE on it 👍
              </button>
            </div>
          </div>
        )}

        {beat === 3 && (
          <div className={styles.phoneCard}>
            <div className={styles.sender}>Prof Iyer</div>
            <p className={styles.msg}>{line}&nbsp;</p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.yesBtn}
                style={complete ? { animation: "introPulse 0.9s infinite" } : undefined}
              >
                SPACE on it 👍
              </button>
            </div>
          </div>
        )}

        {beat === 4 && (
          <div className={styles.phoneCard}>
            <div className={styles.sender}>Rohan</div>
            <p className={styles.msg}>{line}&nbsp;</p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.yesBtn}
                style={complete ? { animation: "introPulse 0.9s infinite" } : undefined}
              >
                SPACE on it 👍
              </button>
              <button
                key={shakeKey}
                type="button"
                className={`${styles.greyBtn} ${
                  shakeKey > 0 ? styles.shake : ""
                }`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleDeclineClick();
                }}
              >
                {declinedMsg ? "not tonight" : "honestly, I can't"}
              </button>
            </div>
          </div>
        )}

        {beat === 5 && (
          <div className={styles.darkBeat}>
            <p className={styles.caption}>{line}&nbsp;</p>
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
            <p className={styles.rohanLine}>{line}&nbsp;</p>
            <p className={styles.hint}>Move: WASD / arrows. Work: SPACE.</p>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useRef } from "react";
import type { PersonId } from "../lib/types.ts";
import Avatar from "./Avatar.tsx";
import styles from "./IntroCard.module.css";

const INTRO_DURATION_MS = 1200;

interface Intro {
  name: string;
  title: string;
  quote: string;
}

const INTROS: Record<PersonId, Intro> = {
  iyer: {
    name: "Prof Iyer",
    title: "The Deadline",
    quote:
      "Extensions are granted in the same spirit as time travel: theoretically, and never.",
  },
  kavya: {
    name: "Kavya",
    title: "The Smiling Threat",
    quote:
      "No rush at all! I already told the whole team it's done! They're SO proud of you!",
  },
  arjun: {
    name: "Arjun",
    title: "The Pivot",
    quote:
      "Let's circle back, double-click the pivot, and 10x our synergy before EOD.",
  },
};

export default function IntroCard({
  who,
  onDone,
}: {
  who: PersonId;
  onDone(): void;
}) {
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDoneRef.current();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      finish();
    };

    const timer = window.setTimeout(finish, INTRO_DURATION_MS);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", finish);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", finish);
    };
  }, []);

  const intro = INTROS[who];

  return (
    <div
      className={styles.card}
      role="dialog"
      aria-label={`${intro.name} - ${intro.title}`}
    >
      <div className={styles.frame}>
        <div className={styles.avatarWrap}>
          <Avatar who={who} size={120} />
        </div>
        <h2 className={styles.name}>{intro.name}</h2>
        <p className={styles.title}>{intro.title}</p>
        <p className={styles.quote}>{intro.quote}</p>
        <div className={styles.timer} aria-hidden="true" />
      </div>
      <p className={styles.hint} aria-hidden="true">
        Tap or press any key to skip
      </p>
    </div>
  );
}

"use client";

import { useEffect, useRef } from "react";
import { useConfirm } from "../lib/confirm.ts";
import { FLAGS } from "../lib/flags.ts";
import styles from "./BustedFlash.module.css";

type BustedFlashProps = {
  quote: string;
  onDone(): void;
};

const TOTAL_DURATION_MS = 1600;

export default function BustedFlash({ quote, onDone }: BustedFlashProps) {
  const firedRef = useRef(false);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const finish = (): void => {
      if (firedRef.current) return;
      firedRef.current = true;
      onDoneRef.current();
    };

    const handlePointerDown = (): void => finish();
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.repeat) return;
      finish();
    };

    window.addEventListener("pointerdown", handlePointerDown);
    if (!FLAGS.confirmEverywhere) window.addEventListener("keydown", handleKeyDown);

    const timer = window.setTimeout(finish, TOTAL_DURATION_MS);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useConfirm(() => {
    if (firedRef.current) return;
    firedRef.current = true;
    onDoneRef.current();
  }, { enabled: FLAGS.confirmEverywhere });

  return (
    <div
      className={styles.overlay}
      role="alertdialog"
      aria-modal="true"
      aria-label="Busted!"
    >
      <blockquote className={styles.quote}>{quote}</blockquote>
      <div className={styles.stamp} aria-hidden="true">
        BUSTED
      </div>
    </div>
  );
}

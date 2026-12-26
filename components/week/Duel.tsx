"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BossFight from "../boss/BossFight.tsx";
import { BOSS } from "../../lib/boss/contract.ts";
import type { Attack, FightSetup } from "../../lib/boss/contract.ts";
import { setMood } from "../../lib/score.ts";

const DUEL_SECONDS = 60;
const DUEL_ATTACKS: Attack[] = ["thumb", "excuses", "deadline"];

type Props = {
  seed: number;
  left?: number;
  hp?: number;
  onTick(left: number, hp: number): void;
  onEnd(): void;
};

const noop = () => {};

function formatTime(secs: number): string {
  const s = Math.max(0, Math.ceil(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function Duel({ seed, left, hp, onTick, onEnd }: Props) {
  const setup = useMemo<FightSetup>(
    () => ({
      stats: { food: 1, strength: 1, focus: 1 },
      weapon: "common",
      lies: [],
      cracks: 0,
      chaiBonus: 0,
      seed,
      duel: { seconds: DUEL_SECONDS, attacks: DUEL_ATTACKS },
    }),
    [seed],
  );

  const doneRef = useRef(false);
  const pausedRef = useRef(false);
  const hpRef = useRef(hp ?? BOSS.baseHp);
  const secsRef = useRef(left !== undefined ? Math.max(0, Math.min(DUEL_SECONDS, left)) : DUEL_SECONDS);

  const resumeFinished = (left !== undefined && left <= 0) || (hp !== undefined && hp <= 0);
  const [phase, setPhase] = useState<"fight" | "outro">(resumeFinished ? "outro" : "fight");
  const [shownLeft, setShownLeft] = useState(() => Math.ceil(secsRef.current));

  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  const end = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onTickRef.current(0, hpRef.current);
    setPhase("outro");
  }, []);

  const handleHp = useCallback(
    (next: number) => {
      hpRef.current = next;
      if (next <= 0) end();
    },
    [end],
  );

  const handleDuelEnd = useCallback(() => end(), [end]);

  const handlePauseChange = useCallback((paused: boolean) => {
    pausedRef.current = paused;
  }, []);

  useEffect(() => {
    if (phase !== "fight") return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let shown = Math.ceil(secsRef.current);

    const step = (t: number) => {
      raf = requestAnimationFrame(step);
      const dt = Math.min((t - last) / 1000, 0.1);
      last = t;
      if (pausedRef.current || doneRef.current) return;

      secsRef.current = Math.max(0, secsRef.current - dt);
      acc += dt;
      const ceilLeft = Math.ceil(secsRef.current);
      if (ceilLeft !== shown) {
        shown = ceilLeft;
        setShownLeft(ceilLeft);
      }
      if (acc >= 1) {
        acc = 0;
        onTickRef.current(ceilLeft, hpRef.current);
      }
      if (secsRef.current <= 0) end();
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [phase, end]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden" && !doneRef.current) {
        onTickRef.current(secsRef.current, hpRef.current);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (phase === "outro") setMood("day");
  }, [phase]);

  if (phase === "fight") {
    return (
      <div style={{ touchAction: "none", position: "relative" }}>
        <BossFight
          setup={setup}
          duelHp={hp}
          onHp={handleHp}
          onDuelEnd={handleDuelEnd}
          onPauseChange={handlePauseChange}
          onDone={noop}
        />
        <div
          aria-live="off"
          style={{
            position: "fixed",
            top: 10,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 6,
            padding: "4px 10px",
            borderRadius: 6,
            background: "rgba(12, 12, 18, 0.85)",
            border: "1px solid #e9e4d8",
            color: "#ffe7a3",
            fontFamily: "ui-monospace, Consolas, monospace",
            fontSize: 14,
            fontWeight: 700,
            pointerEvents: "none",
          }}
        >
          {formatTime(shownLeft)}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        touchAction: "none",
        position: "fixed",
        inset: 0,
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "#050508",
        color: "#e9e4d8",
        fontFamily: "ui-monospace, Consolas, monospace",
      }}
    >
      <div
        style={{
          display: "grid",
          justifyItems: "center",
          gap: 18,
          textAlign: "center",
          maxWidth: 360,
        }}
      >
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5 }}>
          He checks his watch, smiles, and walks out.
        </p>
        <button
          type="button"
          autoFocus
          onClick={onEnd}
          style={{
            minHeight: 44,
            minWidth: 44,
            padding: "10px 22px",
            borderRadius: 8,
            border: "2px solid #e9e4d8",
            background: "transparent",
            color: "#e9e4d8",
            font: "inherit",
            fontSize: 15,
            cursor: "pointer",
          }}
        >
          Continue
        </button>
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import type { OwnedLie } from "../lib/finale.ts";
import { useConfirm } from "../lib/confirm.ts";
import { FLAGS } from "../lib/flags.ts";
import { play } from "../lib/sound.ts";
import type { Lie, PersonId } from "../lib/types.ts";
import Avatar from "./Avatar.tsx";
import styles from "./Meeting.module.css";

type Props = {
  lies: Lie[];
  onResolve: (ownedIds: string[]) => void;
};

type Phase = "typing" | "sending" | "hitstop" | "resolved";

const MAX_CHARS = 240;
const TIMER_SECONDS = 40;
const REQUEST_TIMEOUT_MS = 10000;
const HITSTOP_MS = 150;
const HOLD_FOCUS_MS = 3000;
const EYE_RANGE = 5;
const CAST: readonly PersonId[] = ["iyer", "kavya", "arjun"];

function clipQuote(text: string, max = 68): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const sliced = clean.slice(0, max);
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace > Math.floor(max * 0.5) ? sliced.slice(0, lastSpace) : sliced).trim();
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function hash01(i: number, salt: number): number {
  const s = Math.sin(i * 127.1 + salt * 311.7 + 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function bubbleVars(i: number, total: number): CSSProperties {
  const r1 = hash01(i, 1);
  const r2 = hash01(i, 2);
  const rot = (r1 * 2 - 1) * 3.5;

  // Fly in from left, right, or top edges.
  const fromTop = i % 3 === 2;
  const fromLeft = i % 2 === 0;
  const flyX = fromTop
    ? `${((r1 - 0.5) * 40).toFixed(1)}vw`
    : fromLeft
      ? "calc(-48vw - 120px)"
      : "calc(48vw + 120px)";
  const flyY = fromTop
    ? "calc(-36vh - 100px)"
    : `${((r2 - 0.5) * 24).toFixed(1)}vh`;

  return {
    "--fly-x": flyX,
    "--fly-y": flyY,
    "--rot": `${rot.toFixed(2)}deg`,
    "--delay": `${Math.min(i, 8) * 70}ms`,
    "--z": String(total - (i % 3) + 1),
  } as CSSProperties;
}

export default function Meeting({ lies, onResolve }: Props) {
  const [message, setMessage] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(TIMER_SECONDS);
  const [phase, setPhase] = useState<Phase>("typing");
  const [ownedIds, setOwnedIds] = useState<string[]>([]);
  const [reply, setReply] = useState("");
  const [offline, setOffline] = useState(false);

  const submitted = useRef(false);
  const resolved = useRef(false);
  const roomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const continueBtnRef = useRef<HTMLButtonElement>(null);

  const zeroLies = lies.length === 0;
  const ownedSet = useMemo(() => new Set(ownedIds), [ownedIds]);
  const allOwned = !zeroLies && phase === "resolved" && ownedIds.length >= lies.length;
  const noneOwned = !zeroLies && phase === "resolved" && ownedIds.length === 0;
  const remainingCount =
    phase === "hitstop" || phase === "resolved"
      ? lies.filter((l) => !ownedSet.has(l.id)).length
      : lies.length;

  useEffect(() => {
    if (!zeroLies && phase === "typing") {
      inputRef.current?.focus();
    }
  }, [zeroLies, phase]);

  // Pointer eye-tracking via rAF-coalesced CSS variables without re-renders.
  useEffect(() => {
    const room = roomRef.current;
    if (!room) return;
    let raf = 0;
    let cx = 0;
    let cy = 0;

    const paint = () => {
      raf = 0;
      const rect = room.getBoundingClientRect();
      const nx = (cx - rect.left) / Math.max(rect.width, 1) - 0.5;
      const ny = (cy - rect.top) / Math.max(rect.height, 1) - 0.5;
      room.style.setProperty("--eye-x", `${clamp(nx * EYE_RANGE * 2, -EYE_RANGE, EYE_RANGE).toFixed(2)}px`);
      room.style.setProperty("--eye-y", `${clamp(ny * EYE_RANGE * 2, -EYE_RANGE, EYE_RANGE).toFixed(2)}px`);
    };

    const onMove = (e: MouseEvent) => {
      cx = e.clientX;
      cy = e.clientY;
      if (!raf) raf = requestAnimationFrame(paint);
    };

    room.addEventListener("mousemove", onMove, { passive: true });
    return () => {
      room.removeEventListener("mousemove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Hitstop (150ms) -> resolved, and hold result 3s before focusing Continue.
  useEffect(() => {
    if (phase === "hitstop") {
      const t = window.setTimeout(() => setPhase("resolved"), HITSTOP_MS);
      return () => clearTimeout(t);
    }
    if (phase === "resolved") {
      const t = window.setTimeout(() => continueBtnRef.current?.focus(), HOLD_FOCUS_MS);
      return () => clearTimeout(t);
    }
  }, [phase]);

  const finishResolution = useCallback((ids: string[], text: string, isOffline: boolean) => {
    setOwnedIds(ids);
    setReply(text);
    setOffline(isOffline);
    if (ids.length > 0) {
      play("chime");
      play("chimeLow");
      setPhase("hitstop");
    } else {
      play("busted");
      setPhase("resolved");
    }
  }, []);

  const submitMessage = useCallback(
    async (text: string) => {
      if (submitted.current || zeroLies) return;
      submitted.current = true;
      setPhase("sending");

      const payload = {
        message: text.slice(0, MAX_CHARS),
        lies: lies.map((l) => ({
          id: l.id,
          personId: l.personId,
          text: l.text,
          excuseType: l.excuseType,
        })),
      };

      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), REQUEST_TIMEOUT_MS);
      try {
        const res = await fetch("/api/meeting", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
          signal: ctl.signal,
        });
        if (!res.ok) throw new Error("meeting request failed");
        const data = (await res.json()) as {
          owned?: OwnedLie[];
          reply?: string;
          offline?: boolean;
        };
        const ids = Array.isArray(data.owned)
          ? Array.from(new Set(data.owned.map((o) => o.lie_id).filter((id) => typeof id === "string")))
          : [];
        const textReply =
          typeof data.reply === "string" && data.reply.trim()
            ? data.reply.trim()
            : ids.length > 0
              ? "At least you put it on the record."
              : "Nobody bought that.";
        finishResolution(ids, textReply, Boolean(data.offline));
      } catch {
        finishResolution([], "The room stayed quiet. You can still continue.", true);
      } finally {
        clearTimeout(timer);
      }
    },
    [finishResolution, lies, zeroLies],
  );

  // 40-second countdown; expiry means owning nothing.
  useEffect(() => {
    if (zeroLies || phase !== "typing") return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          if (!submitted.current) {
            submitted.current = true;
            finishResolution([], "Time ran out before you said anything.", false);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [finishResolution, phase, zeroLies]);

  const handleContinue = useCallback(() => {
    if (resolved.current) return;
    resolved.current = true;
    onResolve(ownedIds);
  }, [onResolve, ownedIds]);

  // Continue only: while the text box is up, SPACE types and ENTER sends.
  useConfirm(handleContinue, { enabled: FLAGS.confirmEverywhere && (zeroLies || phase === "resolved"), screenKey: phase });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (phase !== "typing") return;
    void submitMessage(message);
  };

  const sizeClass =
    lies.length === 1 ? styles.sizeSmall : lies.length === 2 ? styles.sizeMedium : styles.sizeWide;

  const shrinkScale =
    remainingCount === 0
      ? 0.65
      : remainingCount < lies.length
        ? Math.max(0.72, 0.72 + (remainingCount / Math.max(lies.length, 1)) * 0.28)
        : 1;

  const roomClass = [
    styles.room,
    zeroLies || allOwned ? styles.warm : "",
    phase === "hitstop" ? styles.hitstop : "",
    phase === "resolved" && ownedIds.length > 0 ? styles.shake : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (zeroLies) {
    return (
      <div ref={roomRef} className={roomClass} data-testid="meeting">
        <div className={styles.lamp} aria-hidden>
          <div className={styles.lampCord} />
          <div className={styles.lampShade} />
          <div className={styles.lampBeam} />
        </div>
        <div className={styles.stage}>
          <div className={styles.header}>
            <h2>THE MEETING</h2>
            <span className={styles.clock}>21:00</span>
          </div>
          <div className={styles.emptyRoom}>
            <div className={styles.emptyChair} aria-hidden />
            <div className={styles.youSeat}>
              <Avatar who="you" size={56} />
            </div>
            <div className={styles.emptyChair} aria-hidden />
          </div>
          <p className={styles.early}>You&apos;re early.</p>
          <p className={styles.sub}>No excuses followed you here. The lights stay warm.</p>
          <div className={styles.actions}>
            <button
              ref={continueBtnRef}
              type="button"
              className={styles.continueBtn}
              onClick={handleContinue}
            >
              Continue
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={roomRef} className={roomClass} data-testid="meeting">
      <div className={styles.lamp} aria-hidden>
        <div className={styles.lampCord} />
        <div className={styles.lampShade} />
        <div className={styles.lampBeam} />
      </div>

      <div className={styles.stage}>
        <div className={styles.header}>
          <h2>THE MEETING</h2>
          <span className={phase === "typing" && secondsLeft <= 10 ? styles.urgent : styles.clock}>
            {phase === "typing" ? `${secondsLeft}s` : "21:00"}
          </span>
        </div>

        <div className={styles.tableArea}>
          <div className={styles.cast}>
            {CAST.map((person) => (
              <div key={person} className={styles.seat}>
                <Avatar who={person} size={52} />
              </div>
            ))}
          </div>
          <div className={styles.table} aria-hidden />
        </div>

        <div className={styles.arena}>
          <div
            className={[
              styles.monsterWrap,
              sizeClass,
              allOwned ? styles.burst : "",
              noneOwned ? styles.inChair : "",
            ]
              .filter(Boolean)
              .join(" ")}
            style={{ "--shrink": String(shrinkScale) } as CSSProperties}
          >
            <div className={styles.monster}>
              <div
                className={[
                  styles.monsterEyes,
                  phase === "resolved" && remainingCount > 0 ? styles.eyesStaring : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-hidden
              >
                <div className={styles.eyeSocket}>
                  <span className={`${styles.brow} ${styles.browLeft}`} />
                  <div className={styles.eye}>
                    <span className={styles.pupil} />
                  </div>
                </div>
                <div className={styles.eyeSocket}>
                  <span className={`${styles.brow} ${styles.browRight}`} />
                  <div className={styles.eye}>
                    <span className={styles.pupil} />
                  </div>
                </div>
              </div>

              <div className={styles.monsterBody}>
                {lies.map((lie, i) => {
                  const isOwned = ownedSet.has(lie.id) && (phase === "hitstop" || phase === "resolved");
                  const isStaring = !ownedSet.has(lie.id) && phase === "resolved";
                  return (
                    <div
                      key={lie.id}
                      className={[
                        styles.bubble,
                        isOwned ? styles.exploded : "",
                        isStaring ? styles.staring : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      style={bubbleVars(i, lies.length)}
                    >
                      <span className={styles.bubbleText}>&quot;{clipQuote(lie.text)}&quot;</span>
                      {isOwned && (
                        <span className={styles.confetti} aria-hidden>
                          <i />
                          <i />
                          <i />
                          <i />
                          <i />
                          <i />
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className={styles.monsterMouth} aria-hidden>
                <span className={styles.fang} />
                <span className={styles.fang} />
                <span className={styles.fang} />
              </div>

              <div className={styles.monsterLegs} aria-hidden>
                <span className={`${styles.leg} ${styles.legLeft}`} />
                <span className={`${styles.leg} ${styles.legRight}`} />
              </div>
            </div>
          </div>
        </div>

        <div className={styles.youRow}>
          <div className={styles.yourChair}>
            <div className={styles.chairBack} aria-hidden />
            <div className={styles.youSeat}>
              <Avatar who="you" size={44} />
            </div>
          </div>
          {noneOwned && <span className={styles.chairNote}>It took your chair.</span>}
        </div>

        {phase === "typing" ? (
          <form className={styles.form} onSubmit={handleSubmit}>
            <label className={styles.prompt} htmlFor="meeting-input">
              Say one thing to the room before they speak.
            </label>
            <textarea
              id="meeting-input"
              ref={inputRef}
              className={styles.input}
              maxLength={MAX_CHARS}
              rows={2}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submitMessage(message);
                }
              }}
              placeholder="Own up to what you actually faked."
            />
            <div className={styles.formFooter}>
              <span className={styles.count}>
                {message.length}/{MAX_CHARS}
              </span>
              <div className={styles.actions}>
                <button type="submit" className={styles.sendBtn}>
                  Speak
                </button>
                <button
                  ref={continueBtnRef}
                  type="button"
                  className={styles.continueBtn}
                  onClick={handleContinue}
                >
                  Continue
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className={styles.outcome}>
            <p className={styles.reply} role="status">
              {phase === "sending" ? "Everyone is listening." : reply}
            </p>
            {offline && phase === "resolved" && <span className={styles.offlineTag}>offline</span>}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.cantBtn}
                disabled={!allOwned}
                onClick={handleContinue}
              >
                honestly, I can&apos;t
              </button>
              <button
                ref={continueBtnRef}
                type="button"
                className={styles.continueBtn}
                onClick={handleContinue}
              >
                Continue
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

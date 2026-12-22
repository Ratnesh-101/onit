"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { OwnedLie } from "../lib/finale.ts";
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
const HITSTOP_MS = 180;
const CAST: readonly PersonId[] = ["iyer", "kavya", "arjun"];

function clipQuote(text: string, max = 54): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 3)}...`;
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
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const zeroLies = lies.length === 0;
  const ownedSet = useMemo(() => new Set(ownedIds), [ownedIds]);
  const allOwned = !zeroLies && phase === "resolved" && ownedIds.length >= lies.length;
  const noneOwned = !zeroLies && phase === "resolved" && ownedIds.length === 0;

  useEffect(() => {
    if (!zeroLies && phase === "typing") {
      inputRef.current?.focus();
    }
  }, [zeroLies, phase]);

  const finishResolution = useCallback((ids: string[], text: string, isOffline: boolean) => {
    setOwnedIds(ids);
    setReply(text);
    setOffline(isOffline);
    if (ids.length > 0) {
      play("done");
      setPhase("hitstop");
      setTimeout(() => setPhase("resolved"), HITSTOP_MS);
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
        const textReply = typeof data.reply === "string" && data.reply.trim()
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

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (phase !== "typing") return;
    void submitMessage(message);
  };

  // Scale wobbling monster by lie count.
  const monsterScale = Math.min(1.35, 0.92 + lies.length * 0.08);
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
      <div className={roomClass} data-testid="meeting">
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
            <button type="button" className={styles.continueBtn} onClick={handleContinue}>
              Continue
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={roomClass} data-testid="meeting">
      <div className={styles.stage}>
        <div className={styles.header}>
          <h2>THE MEETING</h2>
          <span className={phase === "typing" && secondsLeft <= 10 ? styles.urgent : styles.clock}>
            {phase === "typing" ? `${secondsLeft}s` : "21:00"}
          </span>
        </div>

        <div className={styles.cast}>
          {CAST.map((person) => (
            <div key={person} className={styles.seat}>
              <Avatar who={person} size={48} />
            </div>
          ))}
        </div>

        <div
          className={`${styles.monsterWrap} ${allOwned ? styles.burst : ""} ${noneOwned ? styles.inChair : ""}`}
          style={{ transform: `scale(${monsterScale})` }}
        >
          <div className={styles.monster}>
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
                  style={{ animationDelay: `${(i % 5) * 0.12}s` }}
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
                  {isStaring && <span className={styles.eyes} aria-hidden>oo</span>}
                </div>
              );
            })}
          </div>
        </div>

        <div className={styles.youRow}>
          <div className={styles.youSeat}>
            <Avatar who="you" size={48} />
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
              placeholder="Own up to what you actually faked..."
            />
            <div className={styles.formFooter}>
              <span className={styles.count}>
                {message.length}/{MAX_CHARS}
              </span>
              <div className={styles.actions}>
                <button type="submit" className={styles.sendBtn}>
                  Speak
                </button>
                <button type="button" className={styles.continueBtn} onClick={handleContinue}>
                  Continue
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className={styles.outcome}>
            <p className={styles.reply} role="status">
              {phase === "sending" ? "Everyone is listening..." : reply}
            </p>
            {offline && phase === "resolved" && <span className={styles.offlineTag}>offline</span>}
            <div className={styles.actions}>
              <button type="button" className={styles.continueBtn} onClick={handleContinue}>
                Continue
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

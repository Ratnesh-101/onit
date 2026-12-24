"use client";

// After the story: one more text, and the Yes-Man answers it with the player's own words.
// Sits under the recap buttons, never steals focus and never delays them. Nothing leaves the page.
import { useEffect, useRef, useState } from "react";
import { draftReply, lastLine } from "../../lib/yesman/draft.ts";
import styles from "./OneMore.module.css";

const ARRIVES_MS = 1200;
const FUSE_MS = 5000;
const STEP_MS = 50;
const AUTO_STOPS_MS = 2500;
const AUTO_REPLY = "No. I haven't started it.";

type Stage = "soon" | "drafting" | "typing" | "sent" | "skipped";

export default function OneMore({ said, caught, autopilot }: { said: string; caught: string | null; autopilot: boolean }) {
  const [draft] = useState(() => draftReply(said, caught));
  const [stage, setStage] = useState<Stage>("soon");
  const [ms, setMs] = useState(0); // time he has been drafting, only counted while the tab is visible
  const [own, setOwn] = useState("");
  const [sent, setSent] = useState<{ by: "him" | "you"; text: string } | null>(null);
  const [calm, setCalm] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);

  useEffect(() => setCalm(window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);

  useEffect(() => {
    if (stage !== "soon") return;
    const timer = setTimeout(() => setStage("drafting"), ARRIVES_MS);
    return () => clearTimeout(timer);
  }, [stage]);

  useEffect(() => {
    if (stage !== "drafting") return;
    card.current?.scrollIntoView({ block: "nearest" });
    const timer = setInterval(() => {
      if (!document.hidden) setMs((t) => t + STEP_MS);
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [stage]);

  function send(by: "him" | "you", text: string) {
    // the box or button about to disappear must not drop focus onto the page
    hadFocus.current = !!card.current?.contains(document.activeElement);
    setSent({ by, text });
    setStage("sent");
  }

  useEffect(() => {
    if (stage !== "drafting") return;
    if (autopilot && ms >= AUTO_STOPS_MS) send("you", AUTO_REPLY);
    else if (ms >= FUSE_MS) send("him", draft.text);
  }, [stage, ms, autopilot]);

  useEffect(() => {
    if (stage === "typing") box.current?.focus();
    if (stage === "sent" && hadFocus.current) result.current?.focus();
  }, [stage]);

  // Esc skips; S stops him, so a keyboard never has to hunt for the button.
  useEffect(() => {
    if (stage === "skipped" || stage === "sent") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.key === "Escape") setStage("skipped");
      else if (e.code === "KeyS" && stage === "drafting" && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault(); // the letter must not land in the box
        setStage("typing");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stage]);

  // mounted from the start, so a screen reader hears the text arrive and how it ends
  const spoken = (
    <p className={styles.spoken} role="status">
      {stage === "drafting" ? "Prof Iyer: one more thing? The Yes-Man is typing for you. Press S to stop him, Escape to skip." : ""}
      {stage === "sent" && sent ? `${sent.by === "him" ? "He sent" : "You sent"}: ${sent.text.replace(/\.$/, "")}. ${lastLine(sent.by, sent.text)}` : ""}
    </p>
  );
  if (stage === "soon" || stage === "skipped") return spoken;

  const letters = Array.from(draft.text);
  const shown = calm ? draft.text : letters.slice(0, Math.ceil((letters.length * ms) / (FUSE_MS * 0.7))).join("");

  return (
    <div ref={card} className={styles.card} data-testid="one-more">
      {spoken}
      {draft.example && <p className={styles.tag}>EXAMPLE LIE</p>}
      <p className={styles.them}>
        <b>Prof Iyer</b> one more thing?
      </p>

      {stage === "drafting" && (
        <>
          <p className={styles.typing}>The Yes-Man is typing for you</p>
          <p className={styles.draft} dir="auto">{shown}</p>
          <progress className={styles.fuse} max={FUSE_MS} value={ms} aria-label="He sends when this fills" />
          <div className={styles.row}>
            <button type="button" className={styles.stop} onClick={() => setStage("typing")}>
              Stop him <kbd>S</kbd>
            </button>
            <button type="button" className={styles.skip} onClick={() => setStage("skipped")}>
              Skip <kbd>Esc</kbd>
            </button>
          </div>
        </>
      )}

      {stage === "typing" && (
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault();
            if (own.trim()) send("you", own.trim());
          }}
        >
          <input
            ref={box}
            className={styles.input}
            value={own}
            maxLength={200}
            aria-label="Your own reply"
            placeholder="say it your way"
            onChange={(e) => setOwn(e.target.value)}
          />
          <button type="submit" className={styles.stop} disabled={!own.trim()}>
            send
          </button>
          <button type="button" className={styles.skip} onClick={() => setStage("skipped")}>
            Skip <kbd>Esc</kbd>
          </button>
        </form>
      )}

      {stage === "sent" && sent && (
        <div
          ref={result}
          tabIndex={-1}
          onKeyDown={(e) => {
            // a second Enter after sending must not press "Play the full day"
            if (e.key === "Enter" || e.key === " " || e.code === "KeyE") e.stopPropagation();
          }}
        >
          <p className={styles.who}>{sent.by === "him" ? "He sent" : "You sent"}</p>
          <p className={styles.draft} dir="auto">{sent.text}</p>
          <p className={styles.line}>{lastLine(sent.by, sent.text)}</p>
        </div>
      )}
    </div>
  );
}

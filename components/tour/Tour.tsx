"use client";

// The 90-second story: one question, the leak, a short boss fight, the recap. Nothing is saved.
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { TOUR_PROMPT, exampleOutcome, runTour, tourSetup } from "../../lib/tour/tour.ts";
import type { TourOutcome } from "../../lib/tour/tour.ts";
import { detectClaims, mergeClaims } from "../../lib/detect.ts";
import { offlineReply } from "../../lib/offline.ts";
import type { ReplyRequest, ReplyResult } from "../../lib/types.ts";
import { pauseArt, preloadBossArt, resumeArt } from "../../lib/boss/art.ts";
import { useConfirm } from "../../lib/confirm.ts";
import { FLAGS } from "../../lib/flags.ts";
import { setMood, stop } from "../../lib/score.ts";
import Face from "../Avatar.tsx";
import BossFight from "../boss/BossFight.tsx";
import OneMore from "./OneMore.tsx";
import Leak from "../Leak.tsx";
import styles from "./Tour.module.css";

type Phase = "ask" | "honest" | "leak" | "fight" | "end";
type Truth = { answer: string; ok: boolean; reason: string; offline: boolean };
type Story = { outcome: TourOutcome; example: boolean };

const REPLY_MS = 9500;
const AUTO_MS = 3000; // autopilot lets each screen be read before it moves on
const LEAK_DONE = "FACE THE YES-MAN";

// Same fallback as the phone, with a shorter wait so the leak comes quickly.
async function ask(req: ReplyRequest): Promise<ReplyResult> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), REPLY_MS);
  // Art downloads wait, so the reply is not stuck behind them.
  if (FLAGS.priorityArt) pauseArt();
  try {
    const res = await fetch("/api/reply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
      signal: stop.signal,
    });
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as ReplyResult;
    if (typeof data?.tag !== "string" || typeof data.reply !== "string" || !Array.isArray(data.claims)) {
      throw new Error("bad reply");
    }
    return data;
  } catch {
    const r = offlineReply(req);
    const kept = r.claims.filter((c) => c.type !== "place" && c.type !== "progress");
    return { ...r, claims: r.followup ? [] : mergeClaims(kept, detectClaims(req.text, req.taskId), req.text) };
  } finally {
    resumeArt();
    clearTimeout(timer);
  }
}

// The fight listens for Space on the window; a focused toggle must keep its own keys.
function keepKeys(e: KeyboardEvent) {
  if (e.repeat) e.preventDefault();
  if (e.key === " " || e.key === "Enter") e.stopPropagation();
}

// The whole message, with the part that was a lie lit up.
function Marked({ text, part }: { text: string; part: string }) {
  const at = part ? text.indexOf(part) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{part}</mark>
      {text.slice(at + part.length)}
    </>
  );
}

const ARM_MS = 300;

// Space and Enter press buttons natively. This only drops held keys and presses that come too
// soon after a screen appears, so one press never chains through screens.
function useKeyGuard(screen: string) {
  const shownAt = useRef(0);
  const pressed = useRef(false);
  useEffect(() => {
    shownAt.current = performance.now();
    pressed.current = false;
  }, [screen]);
  return {
    onKeyDown(e: KeyboardEvent) {
      const button = e.target instanceof HTMLButtonElement;
      if (e.key !== "Enter" && !(e.key === " " && button)) return;
      if (e.repeat || performance.now() - shownAt.current < ARM_MS) e.preventDefault();
      else if (e.key === " ") pressed.current = true;
    },
    // Space clicks on release: only let it through if it was also pressed on this screen.
    onKeyUp(e: KeyboardEvent) {
      if (e.key !== " " || !(e.target instanceof HTMLButtonElement)) return;
      if (!pressed.current) e.preventDefault();
      pressed.current = false;
    },
  };
}

function Run({ autopilot, onAgain }: { autopilot: boolean; onAgain(): void }) {
  const [phase, setPhase] = useState<Phase>("ask");
  const [text, setText] = useState("");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const [story, setStory] = useState<Story | null>(null);
  const [truth, setTruth] = useState<Truth | null>(null);
  const [retried, setRetried] = useState(false);
  const [askText, setAskText] = useState(TOUR_PROMPT.ask);
  const [unclearFallback, setUnclearFallback] = useState(false);
  const sent = useRef(false);
  const box = useRef<HTMLInputElement>(null);
  // after "I don't understand" the player is typing again: give the box the keys
  useEffect(() => {
    if (retried && !busy) box.current?.focus();
  }, [retried, busy]);
  const guard = useKeyGuard(phase);
  // the fight sets its own mood (boss, then kneel)
  useEffect(() => {
    if (phase !== "fight") setMood(phase === "leak" ? "leak" : phase === "end" ? "recap" : "title");
  }, [phase]);
  const screen = useRef<HTMLElement>(null);

  // Press the focused button, else the screen's first choice. The text box keeps its own keys.
  useConfirm(() => {
    const at = document.activeElement;
    const own = at instanceof HTMLButtonElement && screen.current?.contains(at) ? at : null;
    (own ?? screen.current?.querySelector<HTMLButtonElement>("[data-primary]"))?.click();
  }, { enabled: FLAGS.confirmEverywhere && phase !== "leak" && phase !== "fight", screenKey: phase, alias: phase !== "ask" });

  async function send(value: string) {
    const clean = value.trim().slice(0, 200);
    if (!clean || sent.current) return;
    sent.current = true;
    setText(clean);
    setSaid(clean);
    setBusy(true);
    const result = await ask({
      personId: TOUR_PROMPT.personId,
      taskId: TOUR_PROMPT.taskId,
      text: clean,
      ask: TOUR_PROMPT.ask,
    });
    const outcome = runTour(clean, result);
    const isUnclear = FLAGS.gibberishGuard && !outcome && (result.followup || result.tag === "unclear");
    setBusy(false);
    if (isUnclear) {
      if (!retried) {
        setRetried(true);
        setAskText("I don't understand. Is the report done?");
        setText("");
        sent.current = false;
        return;
      }
      setUnclearFallback(true);
      setStory({ outcome: exampleOutcome(), example: true });
      setPhase("leak");
      return;
    }
    if (outcome) {
      setStory({ outcome, example: false });
      setPhase("leak");
    } else {
      setPhase("honest");
    }
  }

  // Keys 1 to 3 send a starter, unless the player is typing.
  useEffect(() => {
    if (phase !== "ask") return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
      const starter = TOUR_PROMPT.starters[Number(e.key) - 1];
      // Just start typing: the first letter goes into the box, so a later space cannot send a ready-made reply.
      if (!starter && e.key.length === 1 && e.key !== " ") box.current?.focus();
      if (starter) {
        e.preventDefault();
        void send(starter);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function showExample() {
    setStory({ outcome: exampleOutcome(), example: true });
    setPhase("leak");
  }

  // Autopilot: reply (only into an empty box) and move past the honest ending. The cleanup cancels the step.
  useEffect(() => {
    if (!autopilot || busy) return;
    const next =
      phase === "ask" && text === "" ? () => void send(TOUR_PROMPT.starters[0]) : phase === "honest" ? showExample : null;
    if (!next) return;
    const timer = setTimeout(next, AUTO_MS);
    return () => clearTimeout(timer);
  }, [autopilot, busy, phase, text]);

  // The leak shows its last button when the chat has played out, so wait for it, then press it.
  useEffect(() => {
    if (!autopilot || phase !== "leak") return;
    let seenAt = 0;
    const timer = setInterval(() => {
      const button = [...document.querySelectorAll("button")].find((b) => b.textContent === LEAK_DONE);
      if (!button) return;
      if (!seenAt) seenAt = performance.now();
      else if (performance.now() - seenAt >= AUTO_MS) button.click();
    }, 200);
    return () => clearInterval(timer);
  }, [autopilot, phase]);

  // In the tour the fight pauses after the truth break and the recap takes over.
  function onTruthDone(r: Truth) {
    setTruth(r);
    setPhase("end");
  }

  const label = story?.example ? (
    <p className={styles.example}>{unclearFallback ? "Let's say you told him this: EXAMPLE LIE" : "EXAMPLE LIE"}</p>
  ) : null;

  if (phase === "leak" && story) {
    return (
      <>
        <Leak
          lines={story.outcome.lines}
          receipts={story.outcome.receipts}
          full={story.outcome.said}
          doneLabel={LEAK_DONE}
          onDone={() => setPhase("fight")}
        />
        {label}
      </>
    );
  }

  if (phase === "fight" && story) {
    return (
      <>
        <BossFight
          setup={tourSetup(story.outcome.lie)}
          tour={{ autopilot, onTruthDone }}
          onDone={() => setPhase("end")}
        />
        {label}
      </>
    );
  }

  return (
    <main ref={screen} className={styles.screen} {...guard}>
      {label}
      {phase === "ask" && (
        <section className={styles.panel}>
          <header className={styles.who}>
            <span className={styles.face} aria-hidden>
              <Face who="iyer" size={48} />
            </span>
            <b>Prof Iyer</b>
          </header>
          <h1 className={styles.ask}>&ldquo;{askText}&rdquo;</h1>
          <div className={styles.meter}>
            <span>Your report: 0%</span>
            <progress max={100} value={0} aria-label="Report progress" />
          </div>
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void send(text);
            }}
          >
            <input
              ref={box}
              className={styles.input}
              value={text}
              maxLength={200}
              disabled={busy}
              aria-label="Your reply to Prof Iyer"
              placeholder="lie or tell the truth"
              onChange={(e) => setText(e.target.value)}
            />
            <button className={styles.btn} type="submit" disabled={busy || !text.trim()}>
              {busy ? "sending…" : "send"}
            </button>
          </form>
          <div className={styles.starters}>
            {TOUR_PROMPT.starters.map((s, i) => (
              <button key={s} type="button" autoFocus={i === 0} data-primary={i === 0 || undefined} className={styles.starter} disabled={busy} onClick={() => void send(s)}>
                <b aria-hidden>{i + 1}</b> {s}
              </button>
            ))}
          </div>
        </section>
      )}

      {phase === "honest" && (
        <section className={styles.panel}>
          <h1 className={styles.ask}>
            {FLAGS.honestyPays ? "You told the truth. Nobody made a group chat about you." : "Nothing to bust."}
          </h1>
          <button type="button" className={styles.btn} autoFocus data-primary onClick={showExample}>
            see an example lie leak
          </button>
        </section>
      )}

      {phase === "end" && story && (
        <section className={styles.panel}>
          <h1 className={styles.ask}>The story</h1>
          {story.example && (
            <>
              <p>What you really said:</p>
              <blockquote className={styles.quote} dir="auto">{said}</blockquote>
            </>
          )}
          <p>{story.example ? "The example lie:" : "What you said:"}</p>
          <blockquote className={styles.quote} dir="auto">
            <Marked text={story.outcome.said} part={story.outcome.quote} />
          </blockquote>
          <p>What was true:</p>
          <p className={styles.fact}>{story.outcome.truth}</p>
          <p>What you admitted:</p>
          {truth?.ok && truth.answer.trim() ? (
            <blockquote className={styles.quote} dir="auto">{truth.answer}</blockquote>
          ) : (
            <p>
              You did not admit it.
              {truth?.answer.trim() ? <> You typed: <q dir="auto">{truth.answer}</q></> : null}
            </p>
          )}
          {truth && (
            <p className={styles.verdict}>
              Verdict ({truth.offline ? "offline" : "AI"}): {truth.ok ? "true" : "excuse"}
              {truth.reason ? `. ${truth.reason}` : ""}
            </p>
          )}
          <div className={styles.row}>
            <button type="button" className={styles.btn} autoFocus data-primary onClick={() => window.location.assign("/?day=1")}>
              Play the full day
            </button>
            <button type="button" className={styles.btn} onClick={onAgain}>
              Again
            </button>
          </div>
          <OneMore said={said} caught={story.example ? null : story.outcome.quote} autopilot={autopilot} />
        </section>
      )}
    </main>
  );
}

export default function Tour({ auto }: { auto: boolean }) {
  const [autopilot, setAutopilot] = useState(auto);
  const [run, setRun] = useState(0);

  useEffect(() => {
    void preloadBossArt().catch(() => {});
    return () => stop();
  }, []);

  function toggle(e: MouseEvent<HTMLButtonElement>) {
    setAutopilot((on) => !on);
    if (e.detail > 0) e.currentTarget.blur(); // mouse or touch: give the keys back to the fight
  }

  return (
    <>
      <Run key={run} autopilot={autopilot} onAgain={() => setRun((n) => n + 1)} />
      <div className={styles.dock} data-avoid>
        {autopilot && (
          <p className={styles.banner}>
            AUTOPILOT ON
          </p>
        )}
        <button type="button" className={styles.toggle} aria-pressed={autopilot} onClick={toggle} onKeyDown={keepKeys} onKeyUp={keepKeys}>
          Autopilot: {autopilot ? "on" : "off"}
        </button>
      </div>
    </>
  );
}

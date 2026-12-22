"use client";

// The 90-second story: one question, the leak, a short boss fight, the recap. Nothing is saved.
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { TOUR_PROMPT, exampleOutcome, runTour, tourSetup } from "../../lib/tour/tour.ts";
import type { TourOutcome } from "../../lib/tour/tour.ts";
import { detectClaims, mergeClaims } from "../../lib/detect.ts";
import { offlineReply } from "../../lib/offline.ts";
import type { ReplyRequest, ReplyResult, Verdict } from "../../lib/types.ts";
import Face from "../Avatar.tsx";
import BossFight from "../boss/BossFight.tsx";
import Leak from "../Leak.tsx";
import styles from "./Tour.module.css";

type Phase = "ask" | "honest" | "leak" | "busted" | "fight" | "end";
type Truth = { answer: string; ok: boolean; reason: string; offline: boolean };
type Story = { outcome: TourOutcome; example: boolean };

const REPLY_MS = 6000;

const HEADLINE: Record<Verdict, string> = {
  BUSTED: "BUSTED",
  WIFI_AGAIN: "WIFI AGAIN?",
  CLOSE_CALL: "CLOSE CALL: nobody can prove otherwise",
  CONTRADICTED: "CONTRADICTED",
};

// Same fallback as the phone, with a shorter wait so the leak comes quickly.
async function ask(req: ReplyRequest): Promise<ReplyResult> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), REPLY_MS);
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
    clearTimeout(timer);
  }
}

// The fight listens for Space on the window; a focused toggle must keep its own keys.
function keepKeys(e: KeyboardEvent) {
  if (e.key === " " || e.key === "Enter") e.stopPropagation();
}

function Run({ autopilot, onAgain }: { autopilot: boolean; onAgain(): void }) {
  const [phase, setPhase] = useState<Phase>("ask");
  const [text, setText] = useState("");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const [story, setStory] = useState<Story | null>(null);
  const [truth, setTruth] = useState<Truth | null>(null);
  const sent = useRef(false);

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
    setBusy(false);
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

  // In the tour the fight pauses after the truth break and the recap takes over.
  function onTruthDone(r: Truth) {
    setTruth(r);
    setPhase("end");
  }

  const label = story?.example ? <p className={styles.example}>EXAMPLE LIE</p> : null;

  if (phase === "leak" && story) {
    return (
      <>
        <Leak lines={story.outcome.lines} receipts={story.outcome.receipts} onDone={() => setPhase("busted")} />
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
    <main className={styles.screen}>
      {label}
      {phase === "ask" && (
        <section className={styles.panel}>
          <header className={styles.who}>
            <span className={styles.face} aria-hidden>
              <Face who="iyer" size={48} />
            </span>
            <b>Prof Iyer</b>
          </header>
          <h1 className={styles.ask}>&ldquo;{TOUR_PROMPT.ask}&rdquo;</h1>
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
              <button key={s} type="button" className={styles.starter} disabled={busy} onClick={() => void send(s)}>
                <b aria-hidden>{i + 1}</b> {s}
              </button>
            ))}
          </div>
        </section>
      )}

      {phase === "honest" && (
        <section className={styles.panel}>
          <h1 className={styles.ask}>Nothing to bust.</h1>
          <button type="button" className={styles.btn} autoFocus onClick={showExample} onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }}>
            see an example lie leak
          </button>
        </section>
      )}

      {phase === "busted" && story && (
        <section className={styles.panel}>
          <h1
            className={story.outcome.receipts[0].verdict === "BUSTED" ? styles.busted : styles.ask}
          >
            {HEADLINE[story.outcome.receipts[0].verdict]}
          </h1>
          <p>{story.example ? "The example lie said:" : "You said:"}</p>
          <blockquote className={styles.quote} dir="auto">{story.example ? story.outcome.quote : said}</blockquote>
          <p>What was true:</p>
          <p className={styles.fact}>{story.outcome.truth}</p>
          <button type="button" className={styles.btn} autoFocus onClick={() => setPhase("fight")} onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }}>
            face the Yes-Man (boss fight)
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
          <blockquote className={styles.quote} dir="auto">{story.example ? story.outcome.quote : said}</blockquote>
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
            <button type="button" className={styles.btn} autoFocus onClick={() => window.location.assign("/")} onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }}>
              Play the full day
            </button>
            <button type="button" className={styles.btn} onClick={onAgain}>
              Again
            </button>
          </div>
        </section>
      )}
    </main>
  );
}

export default function Tour({ auto }: { auto: boolean }) {
  const [autopilot, setAutopilot] = useState(auto);
  const [run, setRun] = useState(0);

  function toggle(e: MouseEvent<HTMLButtonElement>) {
    setAutopilot((on) => !on);
    if (e.detail > 0) e.currentTarget.blur(); // mouse or touch: give the keys back to the fight
  }

  return (
    <>
      <Run key={run} autopilot={autopilot} onAgain={() => setRun((n) => n + 1)} />
      <div className={styles.dock}>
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

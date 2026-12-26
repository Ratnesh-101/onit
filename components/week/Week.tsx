"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type Card,
  type DaySnapshot,
  type Step,
  type Week,
  checks,
  endDay,
  newWeek,
  own,
  settledLine,
  sleep,
  startDay,
} from "../../lib/week.ts";
import { clear, load, save } from "../../lib/week-save.ts";
import { PEOPLE } from "../../lib/content.ts";
import { newPropState } from "../../lib/over/props.ts";
import type { PropState } from "../../lib/over/props.ts";
import { setMood, stop } from "../../lib/score.ts";
import type { GameState, PersonId } from "../../lib/types.ts";
import Game from "../Game.tsx";
import type { Chats } from "../Phone.tsx";
import styles from "./Week.module.css";

type CheckResult = ReturnType<typeof checks>["results"][number];
type OwnFeedback = Omit<ReturnType<typeof own>, "week">;
type Screen = Step | "boot" | "broken";

type SessionData = {
  game: GameState;
  said: string[];
  chats: Chats;
  props: PropState;
};

const PEOPLE_IDS = Object.keys(PEOPLE) as PersonId[];
const CHECKS_PREFIX = "week-checks:";

const emptyChats = (): Chats => ({ iyer: [], kavya: [], arjun: [] });

function isNoSaveReason(reason: string): boolean {
  return reason === "no-save"; // any other reason is a broken save: show it, never overwrite it
}

function toSession(snap: DaySnapshot): SessionData {
  const raw = snap as unknown as Partial<SessionData>;
  return {
    game: raw.game as GameState,
    said: Array.isArray(raw.said) ? raw.said : [],
    chats: raw.chats && typeof raw.chats === "object" && !Array.isArray(raw.chats) ? raw.chats : emptyChats(),
    props: raw.props && typeof raw.props === "object" && !Array.isArray(raw.props) ? raw.props : newPropState(),
  };
}

function checksCacheKey(week: Week): string {
  return `${CHECKS_PREFIX}${week.seed}:${week.day}`;
}

function readChecksCache(week: Week): CheckResult[] | null {
  try {
    const raw = window.sessionStorage.getItem(checksCacheKey(week));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CheckResult[]) : null;
  } catch {
    return null;
  }
}

function writeChecksCache(week: Week, results: CheckResult[]): void {
  try {
    window.sessionStorage.setItem(checksCacheKey(week), JSON.stringify(results));
  } catch {
    // Storage unavailable: the in-memory ref guard still applies.
  }
}

function clearChecksCache(): void {
  try {
    const stale: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key !== null && key.startsWith(CHECKS_PREFIX)) stale.push(key);
    }
    for (const key of stale) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage failures.
  }
}

function TrustPanel({ week }: { week: Week }) {
  return (
    <section className={styles.panel} aria-label="Trust">
      <h2 className={styles.sectionTitle}>Trust</h2>
      <ul className={styles.trustList}>
        {PEOPLE_IDS.map((pid) => {
          const person = PEOPLE[pid];
          const value = week.trust[pid] ?? 0;
          const pct = Math.max(0, Math.min(100, value));
          const ghosting = value <= 0;
          return (
            <li
              key={pid}
              className={ghosting ? styles.trustRowGhost : styles.trustRow}
              title={person.style}
            >
              <span className={styles.trustName} style={{ color: person.color }}>
                {person.name}
              </span>
              <span
                className={styles.trustBar}
                role="img"
                aria-label={`${person.name} trust: ${value}`}
              >
                <span
                  className={styles.trustFill}
                  style={{ width: `${pct}%`, backgroundColor: person.color }}
                />
              </span>
              <span className={styles.trustValue}>{value}</span>
              {ghosting ? <span className={styles.ghostTag}>ghosting today</span> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type CardRowProps = {
  card: Card;
  showOwn: boolean;
  draft: string;
  feedback: OwnFeedback | undefined;
  onDraftChange: (cardId: string, value: string) => void;
  onOwn: (cardId: string, text: string) => void;
};

function CardRow({ card, showOwn, draft, feedback, onDraftChange, onOwn }: CardRowProps) {
  const heardName = PEOPLE[card.heardBy]?.name ?? String(card.heardBy);
  const badgeLabel =
    card.state === "OPEN"
      ? "open"
      : card.state === "TRUE_NOW"
        ? card.wasTrue ? "true" : "true now"
        : card.state === "OWNED"
          ? "owned"
          : "busted";
  const badgeClass =
    card.state === "OPEN"
      ? styles.badgeOpen
      : card.state === "TRUE_NOW"
        ? styles.badgeTrue
        : card.state === "OWNED"
          ? styles.badgeOwned
          : styles.badgeBusted;

  return (
    <li className={styles.cardItem}>
      <div className={styles.cardTop}>
        <p className={styles.quote}>“{card.quote}”</p>
        <span className={`${styles.badge} ${badgeClass}`}>{badgeLabel}</span>
      </div>
      <p className={styles.meta}>
        {`Heard by ${heardName} · day ${card.day} · ${card.kind}`}
        {card.state === "OPEN" ? ` · ${PEOPLE[card.checkBy].name} checks on day ${card.checkDay}` : null}
      </p>
      <p className={styles.meta}>{`What was true: ${card.truth}`}</p>

      {card.state === "TRUE_NOW" ? (
        <p className={styles.trueNow}>
          {settledLine(card)}
        </p>
      ) : null}
      {card.state === "OWNED" ? (
        <p className={styles.ownedLine}>{settledLine(card)}</p>
      ) : null}
      {card.state === "BUSTED" ? (
        <p className={styles.bustedLine}>{settledLine(card)}</p>
      ) : null}

      {showOwn && card.state === "OPEN" ? (
        <form
          className={styles.ownForm}
          onSubmit={(event) => {
            event.preventDefault();
            const text = draft.trim();
            if (!text) return;
            onOwn(card.id, text);
          }}
        >
          <label className={styles.ownLabel} htmlFor={`own-input-${card.id}`}>
            Own it
          </label>
          <div className={styles.ownRow}>
            <input
              id={`own-input-${card.id}`}
              className={styles.ownInput}
              type="text"
              value={draft}
              placeholder="Say it yourself…"
              autoComplete="off"
              enterKeyHint="send"
              onChange={(event) => onDraftChange(card.id, event.target.value)}
            />
            <button type="submit" className={styles.smallBtn} disabled={!draft.trim()}>
              Own it
            </button>
          </div>
        </form>
      ) : null}

      {feedback ? (
        <p className={feedback.ok ? styles.ownReply : styles.ownError} role="status">
          {feedback.reply}
          {feedback.ok && feedback.cost > 0 ? <span className={styles.cost}> · cost {feedback.cost}</span> : null}
        </p>
      ) : null}
    </li>
  );
}

type LedgerProps = {
  cards: Card[];
  showOwn: boolean;
  drafts: Record<string, string>;
  feedback: Record<string, OwnFeedback>;
  onDraftChange: (cardId: string, value: string) => void;
  onOwn: (cardId: string, text: string) => void;
  emptyText: string;
};

function Ledger({ cards, showOwn, drafts, feedback, onDraftChange, onOwn, emptyText }: LedgerProps) {
  if (cards.length === 0) {
    return <p className={styles.empty}>{emptyText}</p>;
  }
  return (
    <ul className={styles.ledger}>
      {cards.map((card) => (
        <CardRow
          key={card.id}
          card={card}
          showOwn={showOwn}
          draft={drafts[card.id] ?? ""}
          feedback={feedback[card.id]}
          onDraftChange={onDraftChange}
          onOwn={onOwn}
        />
      ))}
    </ul>
  );
}

export default function WeekScreen() {
  const [screen, setScreen] = useState<Screen>("boot");
  const [week, setWeek] = useState<Week | null>(null);
  const [session, setSession] = useState<SessionData | null>(null);
  const [checkResults, setCheckResults] = useState<CheckResult[]>([]);
  const [ownDrafts, setOwnDrafts] = useState<Record<string, string>>({});
  const [ownFeedback, setOwnFeedback] = useState<Record<string, OwnFeedback>>({});
  const [brokenReason, setBrokenReason] = useState("");

  const weekRef = useRef<Week | null>(null);
  const snapRef = useRef<DaySnapshot | null>(null);
  const checksDoneRef = useRef<number | null>(null);

  const applyWeek = useCallback((next: Week, persist = true) => {
    weekRef.current = next;
    setWeek(next);
    if (persist) {
      try {
        save(next);
      } catch {
        // Persistence failure is non-fatal; in-memory state stays usable.
      }
    }
  }, []);

  const flushAutosave = useCallback(() => {
    const w = weekRef.current;
    const snap = snapRef.current;
    if (!w || w.step !== "day" || !snap) return;
    const merged: Week = { ...w, current: snap };
    weekRef.current = merged;
    try {
      save(merged);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const enterDay = useCallback(
    (base: Week) => {
      const started = startDay(base);
      const w = started.week;
      const snap = w.current ?? null;
      snapRef.current = snap;
      setSession(
        snap
          ? toSession(snap)
          : { game: started.game, said: [], chats: emptyChats(), props: newPropState() },
      );
      applyWeek(w);
      setScreen("day");
    },
    [applyWeek],
  );

  const startFresh = useCallback(() => {
    try {
      clear();
    } catch {
      // Ignore storage failures.
    }
    clearChecksCache();
    const fresh = newWeek((Date.now() % 1_000_000) || 1);
    snapRef.current = null;
    checksDoneRef.current = null;
    setSession(null);
    setOwnDrafts({});
    setOwnFeedback({});
    setCheckResults([]);
    applyWeek(fresh);
    setScreen(fresh.step);
  }, [applyWeek]);

  const handleStartDay = useCallback(() => {
    const w = weekRef.current;
    if (!w || w.step !== "morning") return;
    enterDay(w);
  }, [enterDay]);

  const handleRestartDay = useCallback(() => {
    const w = weekRef.current;
    if (!w) return;
    // Restart only today from the morning snapshot; never reset the week.
    enterDay({
      ...w,
      step: "morning",
      current: null,
      trust: w.morning.trust,
      cards: w.morning.cards,
    });
  }, [enterDay]);

  const handleDayEnd = useCallback(
    (finalGame: GameState, extras?: { said: string[]; chats: Chats; props: PropState }) => {
      const w = weekRef.current;
      if (!w || w.step !== "day") return;
      const snap = snapRef.current;
      const base: Week = snap
        ? { ...w, current: snap }
        : extras
          ? { ...w, current: { game: finalGame, said: extras.said, chats: extras.chats, props: extras.props } }
          : w;
      const ended = endDay(base, finalGame);
      snapRef.current = null;
      setSession(null);
      applyWeek(ended);
      setScreen(ended.step);
    },
    [applyWeek],
  );

  const handleAutosave = useCallback((snap: DaySnapshot) => {
    if (!snap || typeof snap !== "object") return;
    snapRef.current = snap;
    const w = weekRef.current;
    if (w && w.step === "day") {
      weekRef.current = { ...w, current: snap };
    }
  }, []);

  const handleBackToTitle = useCallback(() => {
    flushAutosave();
    window.location.href = "/";
  }, [flushAutosave]);

  const handleOwn = useCallback(
    (cardId: string, text: string) => {
      const w = weekRef.current;
      if (!w || (w.step !== "morning" && w.step !== "night")) return;
      const trimmed = text.trim();
      if (!trimmed) return;
      const result = own(w, cardId, trimmed);
      setOwnFeedback((prev) => ({
        ...prev,
        [cardId]: { ok: result.ok, cost: result.cost, reply: result.reply },
      }));
      if (result.ok) {
        setOwnDrafts((prev) => ({ ...prev, [cardId]: "" }));
      }
      applyWeek(result.week);
    },
    [applyWeek],
  );

  const handleDraftChange = useCallback((cardId: string, value: string) => {
    setOwnDrafts((prev) => ({ ...prev, [cardId]: value }));
  }, []);

  const handleSleep = useCallback(() => {
    const w = weekRef.current;
    if (!w || w.step !== "night") return;
    const next = sleep(w);
    snapRef.current = null;
    setSession(null);
    setOwnFeedback({});
    applyWeek(next);
    setScreen(next.step);
  }, [applyWeek]);

  // Boot: restore the saved week (auto-start fresh when none exists).
  useEffect(() => {
    let loaded: ReturnType<typeof load>;
    try {
      loaded = load();
    } catch (error) {
      setBrokenReason(error instanceof Error ? error.message : String(error));
      setScreen("broken");
      return;
    }
    if (loaded.ok) {
      const restored = loaded.week;
      weekRef.current = restored;
      setWeek(restored);
      if (restored.step === "day" && restored.current) {
        snapRef.current = restored.current;
        setSession(toSession(restored.current));
        setScreen("day");
      } else if (restored.step === "day") {
        enterDay({
          ...restored,
          step: "morning",
          current: null,
          trust: restored.morning.trust,
          cards: restored.morning.cards,
        });
      } else {
        setScreen(restored.step);
      }
      return;
    }
    if (isNoSaveReason(loaded.reason)) {
      startFresh();
      return;
    }
    setBrokenReason(loaded.reason);
    setScreen("broken");
  }, [enterDay, startFresh]);

  // Morning checks: run once per day; cached results survive a reload.
  useEffect(() => {
    if (screen !== "morning" || !week || week.step !== "morning") return;
    if (checksDoneRef.current === week.day) return;
    checksDoneRef.current = week.day;
    const cached = readChecksCache(week);
    if (cached) {
      setCheckResults(cached);
      return;
    }
    const result = checks(week);
    setCheckResults(result.results);
    writeChecksCache(week, result.results);
    applyWeek(result.week);
  }, [screen, week, applyWeek]);

  // Autosave the day every 4s and when the page is hidden.
  useEffect(() => {
    if (screen !== "day") return;
    const interval = window.setInterval(flushAutosave, 4000);
    const onPageHide = () => flushAutosave();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [screen, flushAutosave]);

  // Sound only via setMood: title on morning/night, recap when done.
  useEffect(() => {
    if (screen === "morning" || screen === "night") {
      setMood("title");
    } else if (screen === "done") {
      setMood("recap");
    }
  }, [screen]);

  useEffect(() => {
    return () => stop();
  }, []);

  if (screen === "broken") {
    return (
      <main className={styles.shell}>
        <section className={styles.panel}>
          <p className={styles.kicker}>Saved week</p>
          <h1 className={styles.title}>This save won’t open</h1>
          <p className={styles.errorText}>
            {`The saved week is corrupt or invalid.${brokenReason ? ` (${brokenReason})` : ""} Start a fresh week, or go back to the title.`}
          </p>
          <div className={styles.actions}>
            <button type="button" className={styles.primaryBtn} onClick={startFresh}>
              Start a fresh week
            </button>
            <button type="button" className={styles.secondaryBtn} onClick={handleBackToTitle}>
              Back to title
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (screen === "day") {
    if (!session) {
      return (
        <main className={styles.shell}>
          <p className={styles.empty}>Resuming the day…</p>
        </main>
      );
    }
    return (
      <Game
        week={{
          game: session.game,
          said: session.said,
          chats: session.chats,
          props: session.props,
          onDayEnd: handleDayEnd,
          onAutosave: handleAutosave,
          onRestartDay: handleRestartDay,
          onBackToTitle: handleBackToTitle,
        }}
      />
    );
  }

  if (screen === "morning" && week) {
    return (
      <main className={styles.shell}>
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>{week.retries ? "Everyone stopped replying. Same morning, one more try." : "Morning"}</p>
            <h1 className={styles.title}>Day {week.day} of 7</h1>
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={handleBackToTitle}>
            Back to title
          </button>
        </header>

        <TrustPanel week={week} />

        {checkResults.length > 0 ? (
          <section className={styles.panel} aria-label="This morning’s checks">
            <h2 className={styles.sectionTitle}>This morning’s checks</h2>
            <ul className={styles.resultsList}>
              {checkResults.map((result) => (
                <li key={result.cardId} className={styles.resultItem}>
                  <span className={styles.resultText}>{result.text}</span>
                  <span className={styles.resultMeta}>
                    <span className={styles.resultState}>{result.state.toLowerCase()}</span>
                    {result.trustChange !== 0 ? (
                      <span className={result.trustChange > 0 ? styles.deltaUp : styles.deltaDown}>
                        {result.trustChange > 0 ? "+" : ""}
                        {result.trustChange} trust
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className={styles.panel} aria-label="Ledger">
          <h2 className={styles.sectionTitle}>Ledger</h2>
          <Ledger
            cards={week.cards}
            showOwn
            drafts={ownDrafts}
            feedback={ownFeedback}
            onDraftChange={handleDraftChange}
            onOwn={handleOwn}
            emptyText="Nothing in the ledger yet."
          />
        </section>

        <div className={styles.actions}>
          <button type="button" className={styles.primaryBtn} onClick={handleStartDay}>
            Start the day
          </button>
        </div>
      </main>
    );
  }

  if (screen === "night" && week) {
    const addedToday = week.cards.filter((card) => card.day === week.day);
    const earlier = week.cards.filter((card) => card.day !== week.day);
    return (
      <main className={styles.shell}>
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>Night</p>
            <h1 className={styles.title}>Day {week.day} complete</h1>
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={handleBackToTitle}>
            Back to title
          </button>
        </header>

        <section className={styles.panel} aria-label="Added today">
          <h2 className={styles.sectionTitle}>Added today</h2>
          <Ledger
            cards={addedToday}
            showOwn
            drafts={ownDrafts}
            feedback={ownFeedback}
            onDraftChange={handleDraftChange}
            onOwn={handleOwn}
            emptyText="No new cards today."
          />
        </section>

        <TrustPanel week={week} />

        <section className={styles.panel} aria-label="Earlier days">
          <h2 className={styles.sectionTitle}>Earlier days</h2>
          <Ledger
            cards={earlier}
            showOwn
            drafts={ownDrafts}
            feedback={ownFeedback}
            onDraftChange={handleDraftChange}
            onOwn={handleOwn}
            emptyText="Nothing from earlier days."
          />
        </section>

        <div className={styles.actions}>
          <button type="button" className={styles.primaryBtn} onClick={handleSleep}>
            Go to bed
          </button>
        </div>
      </main>
    );
  }

  if (screen === "done" && week) {
    return (
      <main className={styles.shell}>
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>The week is over</p>
            <h1 className={styles.title}>Day 7 complete</h1>
          </div>
        </header>

        <TrustPanel week={week} />

        <section className={styles.panel} aria-label="Final ledger">
          <h2 className={styles.sectionTitle}>Final ledger</h2>
          <Ledger
            cards={week.cards}
            showOwn={false}
            drafts={ownDrafts}
            feedback={ownFeedback}
            onDraftChange={handleDraftChange}
            onOwn={handleOwn}
            emptyText="The ledger is empty."
          />
        </section>

        <div className={styles.actions}>
          <button type="button" className={styles.primaryBtn} onClick={startFresh}>
            Start a fresh week
          </button>
          <button type="button" className={styles.secondaryBtn} onClick={handleBackToTitle}>
            Back to title
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.shell}>
      <p className={styles.empty}>Opening the week…</p>
    </main>
  );
}

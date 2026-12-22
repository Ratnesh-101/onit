"use client";

import { Component, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { PEOPLE } from "../lib/content.ts";
import { buildCard, buildEnding, buildLeak, GROUP_NAME } from "../lib/leak.ts";
import type { ChatLine } from "../lib/leak.ts";
import { answer, expire, newGame, reckon, tick } from "../lib/rules.ts";
import { isMuted, play, setMuted } from "../lib/sound.ts";
import type { GameState, Mode, PersonId, Receipt, ReplyResult, Where } from "../lib/types.ts";
import CampusMap from "./CampusMap.tsx";
import EndCard from "./EndCard.tsx";
import Hud from "./Hud.tsx";
import Leak from "./Leak.tsx";
import Phone from "./Phone.tsx";
import type { Chats, Msg } from "./Phone.tsx";
import Rooms from "./Rooms.tsx";
import Title from "./Title.tsx";
import styles from "./Game.module.css";

const TICK_MS = 100;
const BANTER_MS = 2500;

type Overlay = null | { lines: ChatLine[] | null; receipts: Receipt[] }; // lines null = banter loading

// If the canvas map ever throws, the clickable rooms take over.
class MapBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function seedFor(mode: Mode): number {
  if (mode !== "daily") return Math.floor(Math.random() * 2 ** 31);
  const d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

async function getBanter(receipts: Receipt[]): Promise<string[] | undefined> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), BANTER_MS);
  try {
    const res = await fetch("/api/banter", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ receipts }),
      signal: stop.signal,
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { lines?: string[] };
    return Array.isArray(data.lines) ? data.lines : undefined;
  } catch {
    return undefined; // buildLeak falls back to templates
  } finally {
    clearTimeout(timer);
  }
}

const emptyChats = (): Chats => ({ iyer: [], kavya: [], arjun: [] });

export default function Game() {
  const [game, setGame] = useState<GameState | null>(null);
  const [runId, setRunId] = useState(0);
  const [chats, setChats] = useState<Chats>(emptyChats);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [showCard, setShowCard] = useState(false);
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState("");
  const [quiet, setQuiet] = useState(false);
  const [plain, setPlain] = useState(false);

  const input = useRef<{ place: Where; working: boolean }>({ place: "hostel", working: false });
  const said = useRef<string[]>([]);
  const run = useRef(0);
  const frozen = useRef(false);
  const before = useRef<GameState | null>(null);
  frozen.current = overlay !== null;

  const start = useCallback((mode: Mode) => {
    run.current += 1;
    input.current = { place: "hostel", working: false };
    said.current = [];
    before.current = null;
    setRunId(run.current);
    setPlain(new URLSearchParams(window.location.search).has("rooms"));
    setQuiet(isMuted());
    setChats(emptyChats());
    setOverlay(null);
    setShowCard(false);
    setOffline(false);
    setNotice("");
    setGame({ ...newGame(mode, seedFor(mode)), place: "hostel" });
  }, []);

  const toTitle = useCallback(() => {
    run.current += 1;
    setOverlay(null);
    setGame(null);
  }, []);

  const onState = useCallback((place: Where, working: boolean) => {
    input.current = { place, working };
  }, []);

  const playing = game !== null && !game.over;
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (!frozen.current) setGame((g) => (g ? tick(g, dt, input.current) : g));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, runId]);

  // Leak: judge at once, then fetch banter while the world stays frozen.
  useEffect(() => {
    if (!game?.leakPending || game.over) return;
    const { state, receipts } = reckon(game);
    setGame(state);
    if (receipts.length === 0) return;
    frozen.current = true;
    setOverlay({ lines: null, receipts });
    const id = run.current;
    void getBanter(receipts).then((banter) => {
      if (run.current !== id) return;
      if (receipts.some((r) => r.verdict === "BUSTED")) play("busted");
      setOverlay({ lines: buildLeak(receipts, state.lies, banter), receipts });
    });
  }, [game?.leakPending]);

  // Short notes on what just changed, so the cost of each choice is visible.
  useEffect(() => {
    const old = before.current;
    before.current = game;
    if (!game || !old) return;
    const notes: string[] = [];
    for (const t of game.tasks) {
      const was = old.tasks.find((o) => o.id === t.id);
      if (!was) continue;
      if (was.status !== t.status) {
        notes.push(`${t.title}: ${t.status}`);
        if (t.status === "done") play("done");
      } else if (t.deadline > was.deadline) {
        notes.push(`${t.title}: ${t.deadline - was.deadline} more minutes`);
      }
    }
    for (const id of Object.keys(game.trust) as PersonId[]) {
      const change = game.trust[id] - old.trust[id];
      if (change) notes.push(`${PEOPLE[id].name} trust ${change}`);
    }
    if (notes.length) setNotice(notes.join(". "));
    if (game.over && !old.over) play(game.over === "won" ? "win" : "lose");
  }, [game]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  // R restarts, except while the phone is open (a late keystroke must not wipe the run).
  const mode = game?.mode;
  const phoneOpen = !!game?.activeText && !game.over;
  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyR" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || phoneOpen) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      start(mode);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, phoneOpen, start]);

  const onMessage = useCallback((person: PersonId, msg: Msg) => {
    if (msg.offline) setOffline(true);
    setChats((c) => ({ ...c, [person]: [...c[person], msg] }));
  }, []);

  const onAnswer = useCallback((text: string, result: ReplyResult) => {
    said.current.push(text);
    setGame((g) => (g ? answer(g, text, result) : g));
  }, []);

  const onExpire = useCallback(() => setGame((g) => (g ? expire(g) : g)), []);

  const ended = !!game?.over && !overlay;
  const ending = useMemo(() => (ended && game ? buildEnding(game, said.current) : []), [ended, runId]);

  if (!game) return <Title onStart={start} />;

  if (ended && showCard) {
    return (
      <EndCard key={runId} card={buildCard(game, said.current)} won={game.over === "won"}
        onRestart={() => start(game.mode)} onTitle={toTitle} />
    );
  }

  const paused = !!game.activeText || game.leakPending || !!overlay || !!game.over;
  const rooms = <Rooms key={runId} tasks={game.tasks} paused={paused} onState={onState} />;

  return (
    <main className={styles.game}>
      <header className={styles.bar}>
        <b>ON IT</b>
        <span className={styles.notice} role="status">{notice}</span>
        <button type="button" onClick={(e) => {
          setMuted(!quiet);
          setQuiet(!quiet);
          e.currentTarget.blur();
        }}>
          {quiet ? "Sound off" : "Sound on"}
        </button>
        <span>R restarts</span>
      </header>

      <div className={styles.world}>
        <div className={styles.map}>
          {plain ? rooms : (
            <MapBoundary key={runId} fallback={rooms}>
              <CampusMap tasks={game.tasks} paused={paused} onState={onState} />
            </MapBoundary>
          )}
        </div>
        <Hud game={game} offline={offline} />
      </div>

      {phoneOpen && game.activeText && (
        <Phone key={`${runId}:${game.activeText.id}`} prompt={game.activeText} followupUsed={game.followupUsed}
          minute={game.minute} chats={chats} onMessage={onMessage} onAnswer={onAnswer} onExpire={onExpire} />
      )}

      {overlay && !overlay.lines && <div className={styles.buzz} role="status">Your phone is buzzing. A new group.</div>}
      {overlay?.lines && (
        <Leak lines={overlay.lines} receipts={overlay.receipts} title={GROUP_NAME} onDone={() => setOverlay(null)} />
      )}
      {ended && (
        <Leak key={runId} lines={ending} receipts={[]} title={GROUP_NAME} onDone={() => setShowCard(true)} />
      )}
    </main>
  );
}

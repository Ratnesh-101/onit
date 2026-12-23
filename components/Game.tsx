"use client";

import { Component, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  caughtReceipt, chaseHeld, chaseOf, claimBoard, dueSoon, fuseSeconds, isFirstRun, markFirstRunDone, missed, reactions, tutorialHint,
} from "../lib/campus/api.ts";
import type { Reaction } from "../lib/campus/api.ts";
import { makeTasks, PEOPLE } from "../lib/content.ts";
import type { MapId, Tile } from "../lib/over/types.ts";
import { FLAGS } from "../lib/flags.ts";
import { applyOwned } from "../lib/finale.ts";
import { buildCard, buildEnding, buildLeak, GROUP_NAME } from "../lib/leak.ts";
import type { ChatLine } from "../lib/leak.ts";
import { seedFor } from "../lib/daily.ts";
import { setDuck, setLayers, setScene, setTick, startMusic, stopMusic, toggleMute } from "../lib/music.ts";
import { answer, applyPropEffect, expire, newGame, reckon, tick } from "../lib/rules.ts";
import { newPropState, secretsCount } from "../lib/over/props.ts";
import type { PropResult, PropState } from "../lib/over/props.ts";
import { isMuted, play, setMuted } from "../lib/sound.ts";
import { ARJUN_BANNER, beat, endingLine, introSeen, markIntroSeen, resetBeats } from "../lib/story.ts";
import type { GameState, Mode, PersonId, Receipt, ReplyResult, TaskId, Where } from "../lib/types.ts";
import { BATTLE_UI } from "../lib/battle.ts";
import { YESMAN } from "../lib/boss/contract.ts";
import type { FightSetup } from "../lib/boss/contract.ts";
import { casesFrom, rarityFor, statsFrom } from "../lib/boss/rarity.ts";
import BossIntro from "../lib/boss/intro/Intro.tsx";
import BossFight from "./boss/BossFight.tsx";
import Battle from "./Battle.tsx";
import BustedFlash from "./BustedFlash.tsx";
import { ClaimButton, Hint, ReactionPop, Toast } from "./campus/Campus.tsx";
import { routeTo } from "./campus/route.ts";
import campus from "./campus/Campus.module.css";
import EndCard from "./EndCard.tsx";
import Hud from "./Hud.tsx";
import Intro from "./Intro.tsx";
import Leak from "./Leak.tsx";
import Meeting from "./Meeting.tsx";
import OverGame from "./over/OverGame.tsx";
import Phone from "./Phone.tsx";
import type { Chats, Msg } from "./Phone.tsx";
import Rooms from "./Rooms.tsx";
import Title from "./Title.tsx";
import styles from "./Game.module.css";

const TICK_MS = 100;
const BANTER_MS = 2500;
const NO_RECEIPTS: Receipt[] = [];

const RESTART_WINDOW_MS = 2000;
const TIMEOUT_GRACE_MS = 2000;
const POP_MS = 1500;
const MISSED_MS = 3500;
const DUE_MS = 6000;
const CHASE_MS = 6000;

export type RestartGate = {
  endCard: boolean;
  dayOver: boolean;
  banner: boolean;
  phoneOpen: boolean;
  msSinceReplyTimeout: number | null;
  msSinceArm: number | null;
};

export function decideRestart(g: RestartGate): "restart" | "arm" | "ignore" {
  if (g.endCard) return "restart";
  if (g.dayOver || g.phoneOpen || g.banner) return "ignore";
  if (g.msSinceReplyTimeout !== null && g.msSinceReplyTimeout < TIMEOUT_GRACE_MS) return "ignore";
  if (g.msSinceArm !== null && g.msSinceArm <= RESTART_WINDOW_MS) return "restart";
  return "arm";
}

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

async function getBanter(receipts: Receipt[]): Promise<string[] | undefined> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), BANTER_MS);
    try {
      const res = await fetch("/api/banter", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ receipts }),
        signal: stop.signal,
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { lines?: string[] };
      if (Array.isArray(data.lines)) return data.lines;
    } catch {
      // retry once on abort or network failure, then fall back to template
    } finally {
      clearTimeout(timer);
    }
  }
  return undefined; // buildLeak falls back to templates
}

const emptyChats = (): Chats => ({ iyer: [], kavya: [], arjun: [] });

export default function Game() {
  const [game, setGame] = useState<GameState | null>(null);
  const [pendingIntroMode, setPendingIntroMode] = useState<Mode | null>(null);
  const [runId, setRunId] = useState(0);
  const [chats, setChats] = useState<Chats>(emptyChats);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [meetingDone, setMeetingDone] = useState(false);
  const [showCard, setShowCard] = useState(false);
  const [offline, setOffline] = useState(false);
  const [flashed, setFlashed] = useState<Receipt[] | null>(null);
  const [notice, setNotice] = useState("");
  const [storyNotice, setStoryNotice] = useState("");
  const [doneToast, setDoneToast] = useState("");
  const [arjunBanner, setArjunBanner] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [plain, setPlain] = useState(false);
  // THE YES-MAN flag. Default is the contract constant; ?yesman=1 / ?yesman=0 overrides it (client only).
  const [yesman, setYesman] = useState(YESMAN);
  const [bossStage, setBossStage] = useState<null | "intro" | "fight">(null);
  // A lost day can still face the boss from the end card; the day's result stays as it was.
  const [facing, setFacing] = useState(false);
  // Interactive props: presses per prop, and the real-clock second the scorch mark fades (0 = none).
  const [propState, setPropState] = useState<PropState>(newPropState);
  const [scorchUntil, setScorchUntil] = useState(0);

  // Campus update pop-ups: each is shown once, then clears itself.
  const [pop, setPop] = useState<Reaction | null>(null);
  const [missedNote, setMissedNote] = useState<{ taskId: string; text: string; personId?: PersonId } | null>(null);
  const [dueNote, setDueNote] = useState<string | null>(null);
  const [chaseNote, setChaseNote] = useState<{ personId: PersonId; text: string; bad: boolean } | null>(null);
  const [caught, setCaught] = useState<Receipt | null>(null);
  const [claimsOpen, setClaimsOpen] = useState(false);
  const shown = useRef(new Set<string>());

  useEffect(() => {
    const flag = new URLSearchParams(window.location.search).get("yesman");
    if (flag === "1") setYesman(true);
    if (flag === "0") setYesman(false);
  }, []);

  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)");
    const check = () => {
      setPlain(
        coarse.matches ||
          navigator.maxTouchPoints > 0 ||
          window.innerWidth < 700 ||
          new URLSearchParams(window.location.search).has("rooms"),
      );
    };
    check();
    window.addEventListener("resize", check);
    coarse.addEventListener("change", check);
    return () => {
      window.removeEventListener("resize", check);
      coarse.removeEventListener("change", check);
    };
  }, []);

  // map and tile are only known on the walking map, not in the rooms view.
  const input = useRef<{ place: Where; working: boolean; taskId?: TaskId | null; map?: MapId; tile?: Tile }>({ place: "hostel", working: false });
  const said = useRef<string[]>([]);
  const run = useRef(0);
  const frozen = useRef(false);
  const before = useRef<GameState | null>(null);
  const openPhone = useRef(""); // key of the phone allowed to answer, "" = none
  const seenDoneNotices = useRef<Set<string>>(new Set());
  const [restartHint, setRestartHint] = useState(false);
  const armedAtRef = useRef<number | null>(null);
  const armTimerRef = useRef<number | null>(null);
  const lastExpireAtRef = useRef<number | null>(null);
  frozen.current = overlay !== null || caught !== null;

  const disarmRestart = useCallback(() => {
    armedAtRef.current = null;
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
    setRestartHint(false);
  }, []);

  const start = useCallback((mode: Mode) => {
    run.current += 1;
    input.current = { place: "hostel", working: false };
    said.current = [];
    before.current = null;
    openPhone.current = "";
    lastExpireAtRef.current = null;
    disarmRestart();
    seenDoneNotices.current = new Set();
    shown.current = new Set();
    setPop(null);
    setMissedNote(null);
    setDueNote(null);
    setChaseNote(null);
    setCaught(null);
    setClaimsOpen(false);
    resetBeats();
    setRunId(run.current);
    setQuiet(isMuted());
    setChats(emptyChats());
    setOverlay(null);
    setFlashed(null);
    setMeetingDone(false);
    setBossStage(null);
    setFacing(false);
    setShowCard(false);
    setOffline(false);
    setNotice("");
    setStoryNotice("");
    setDoneToast("");
    setArjunBanner(true);
    setLayers(0);
    startMusic();
    setPropState(newPropState());
    setScorchUntil(0);
    setGame({ ...newGame(mode, seedFor(mode), { firstRun: isFirstRun() }), place: "hostel" });
  }, []);

  const requestStart = useCallback(
    (mode: Mode) => {
      if (!introSeen()) {
        setPendingIntroMode(mode);
        return;
      }
      start(mode);
    },
    [start],
  );

  const toTitle = useCallback(() => {
    run.current += 1;
    openPhone.current = "";
    lastExpireAtRef.current = null;
    disarmRestart();
    seenDoneNotices.current = new Set();
    setScene("campus");
    setQuiet(isMuted());
    startMusic();
    setOverlay(null);
    setMeetingDone(false);
    setBossStage(null);
    setFacing(false);
    setPendingIntroMode(null);
    setArjunBanner(false);
    setStoryNotice("");
    setDoneToast("");
    setGame(null);
  }, []);

  // A prop press: its state is kept for the end card, its effect goes into the run.
  const onProp = useCallback((result: PropResult, realSeconds: number) => {
    setPropState(result.state);
    if (result.effect.scorchSeconds !== undefined) setScorchUntil(realSeconds + result.effect.scorchSeconds);
    setGame((g) => (g ? applyPropEffect(g, result.effect) : g));
  }, []);

  const onState = useCallback((place: Where, working: boolean, taskId?: TaskId | null) => {
    input.current = { place, working, taskId };
  }, []);

  const onFrame = useCallback(
    (dtSeconds: number, place: Where, working: boolean, taskId: string | null, map: MapId, tile: Tile, speed: number) => {
      input.current = { place, working, map, tile };
      if (dtSeconds > 0 && !frozen.current && !document.hidden) {
        setGame((g) =>
          g
            ? tick(g, dtSeconds, {
                place,
                working,
                taskId: taskId ?? undefined,
                deferTexts: true,
                map,
                tile,
                speed,
              })
            : g,
        );
      }
    },
    [],
  );

  const playing = game !== null && !game.over;
  useEffect(() => {
    if (!playing || !plain) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      // A hidden tab pauses the day: the map stops there too, so the clock must not run on alone.
      if (!frozen.current && !document.hidden) setGame((g) => (g ? tick(g, dt, input.current) : g));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, plain, runId]);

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
      let lines: ChatLine[] = [];
      try {
        lines = buildLeak(receipts, state.lies, banter);
      } catch {
        // The receipts still open without the chat, and the day goes on.
      }
      setOverlay({ lines, receipts });
    });
  }, [game?.leakPending]);

  // Reply reactions, missed deadlines and the half-hour warning, each once per id.
  useEffect(() => {
    if (!game || game.over || overlay || game.activeText) return;
    const once = (key: string) => !shown.current.has(key) && !!shown.current.add(key);
    const r = reactions(game);
    if (r && once(`r:${r.id}`)) {
      setPop(r);
      play(r.delta < 0 ? "chimeLow" : "chime");
    }
    const m = missed(game);
    if (m && once(`m:${m.id}`)) {
      setMissedNote({ taskId: m.taskId, text: m.text, personId: game.tasks.find((t) => t.id === m.taskId)?.owner });
      play("busted");
    }
    const d = dueSoon(game);
    if (d && once(`d:${d}`)) {
      setDueNote(d);
      play("tick");
    }
  }, [game, overlay]);

  useEffect(() => {
    if (!pop || caught) return; // the BUSTED flash goes first
    const timer = setTimeout(() => setPop(null), POP_MS);
    return () => clearTimeout(timer);
  }, [pop, caught]);

  useEffect(() => {
    if (!missedNote) return;
    const timer = setTimeout(() => setMissedNote(null), MISSED_MS);
    return () => clearTimeout(timer);
  }, [missedNote]);

  useEffect(() => {
    if (!dueNote) return;
    const timer = setTimeout(() => setDueNote(null), DUE_MS);
    return () => clearTimeout(timer);
  }, [dueNote]);

  // The person walking over: their line shows once each time the wording changes.
  // Being caught can also end the day: they still say it, and the stamp still comes first.
  const chase = game && (!game.over || game.chase?.stage === "arrived") ? chaseOf(game) : null;
  const chaseText = chase?.text ?? "";
  useEffect(() => {
    if (!game || !chase || !chaseText) return;
    setChaseNote({ personId: chase.personId, text: chaseText, bad: !chaseHeld(game) });
    play("buzz");
    if (chase.phase !== "arrived") return;
    // Caught in person: the lie is stamped there and then.
    const receipt = caughtReceipt(game);
    if (receipt && !shown.current.has(`c:${receipt.lieId}`)) {
      shown.current.add(`c:${receipt.lieId}`);
      setCaught(receipt);
      play("busted");
    }
  }, [chaseText]);

  useEffect(() => {
    if (!chaseNote) return;
    const timer = setTimeout(() => setChaseNote(null), CHASE_MS);
    return () => clearTimeout(timer);
  }, [chaseNote]);

  // Short notes on what just changed, so the cost of each choice is visible.
  useEffect(() => {
    const old = before.current;
    before.current = game;
    if (!game || !old) return;
    if (FLAGS.honestyPays) {
      for (const t of game.tasks) {
        const was = old.tasks.find((o) => o.id === t.id);
        if (was && was.status !== t.status && t.status === "done") play("done");
      }
      if (game.lastFeedback && game.lastFeedback !== old.lastFeedback) {
        setNotice(game.lastFeedback.text);
        return;
      }
    }
    const notes: string[] = [];
    for (const t of game.tasks) {
      const was = old.tasks.find((o) => o.id === t.id);
      if (!was) continue;
      if (was.status !== t.status) {
        notes.push(`${t.title}: ${t.status}`);
        if (!FLAGS.honestyPays && t.status === "done") play("done");
      } else if (t.deadline > was.deadline) {
        notes.push(`${t.title}: ${t.deadline - was.deadline} more minutes`);
      }
    }
    for (const id of Object.keys(game.trust) as PersonId[]) {
      const change = game.trust[id] - old.trust[id];
      if (change) notes.push(`${PEOPLE[id].name} trust ${change}`);
    }
    if (notes.length) setNotice(notes.join(". "));
  }, [game]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), FLAGS.honestyPays ? 3000 : 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!arjunBanner) return;
    const timer = setTimeout(() => setArjunBanner(false), 6000);
    return () => clearTimeout(timer);
  }, [arjunBanner]);

  useEffect(() => {
    if (!game || game.over) return;
    const line = beat(game.minute, game);
    if (line) setStoryNotice(line);
  }, [game]);

  useEffect(() => {
    if (!storyNotice) return;
    const timer = setTimeout(() => setStoryNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [storyNotice]);

  useEffect(() => {
    const list = game?.doneNotices;
    if (!list?.length) return;
    let latest = "";
    for (const n of list) {
      if (seenDoneNotices.current.has(n.id)) continue;
      seenDoneNotices.current.add(n.id);
      setChats((c) => ({
        ...c,
        [n.personId]: [...c[n.personId], { from: "them", text: n.text, minute: n.minute }],
      }));
      play("message");
      latest = `${PEOPLE[n.personId].name}: ${n.text}`;
    }
    if (latest) setDoneToast(latest);
  }, [game?.doneNotices]);

  useEffect(() => {
    if (!doneToast) return;
    const timer = setTimeout(() => setDoneToast(""), 4000);
    return () => clearTimeout(timer);
  }, [doneToast]);

  // R restarts: single R on end card; while a day is running, R must be pressed twice within 2 s
  // and never counts while a text banner or phone is open or just after a timeout.
  const mode = game?.mode;
  const dayOver = !!game?.over;
  const phoneOpen = !!game?.activeText && !dayOver;
  const bannerUp = !!game?.banner && !dayOver;
  const caughtLast = game?.over === "lost" && game.chase?.stage === "arrived" && !game.chase.held
    && !shown.current.has(`c:${game.chase.lieId}`);
  const ended = !!game?.over && !overlay && !caught && !caughtLast;
  const endCardOpen = ended && showCard && !facing;

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyR" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLElement && e.target.isContentEditable)) return;

      const now = Date.now();
      const decision = decideRestart({
        endCard: endCardOpen,
        dayOver,
        banner: bannerUp,
        phoneOpen,
        msSinceReplyTimeout: lastExpireAtRef.current === null ? null : now - lastExpireAtRef.current,
        msSinceArm: armedAtRef.current === null ? null : now - armedAtRef.current,
      });
      if (decision === "ignore") {
        disarmRestart();
        return;
      }
      e.preventDefault();
      if (decision === "arm") {
        armedAtRef.current = now;
        setRestartHint(true);
        if (armTimerRef.current !== null) window.clearTimeout(armTimerRef.current);
        armTimerRef.current = window.setTimeout(disarmRestart, RESTART_WINDOW_MS);
        return;
      }
      lastExpireAtRef.current = null;
      disarmRestart();
      start(mode);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (armTimerRef.current !== null) {
        window.clearTimeout(armTimerRef.current);
        armTimerRef.current = null;
      }
    };
  }, [mode, endCardOpen, dayOver, phoneOpen, bannerUp, start, disarmRestart]);

  useEffect(() => {
    if (!mode || dayOver || phoneOpen || bannerUp) disarmRestart();
  }, [mode, dayOver, phoneOpen, bannerUp, disarmRestart]);

  // Every phone gets handlers tied to its own text. Once that text is settled, expired or
  // wiped by a restart, anything it still sends is ignored.
  const phoneKey = phoneOpen && game?.activeText ? `${runId}:${game.activeText.id}` : "";
  useEffect(() => {
    openPhone.current = phoneKey;
  }, [phoneKey]);

  const onMessage = (person: PersonId, msg: Msg) => {
    if (run.current !== runId) return;
    if (msg.offline) setOffline(true);
    setChats((c) => ({ ...c, [person]: [...c[person], msg] }));
  };

  const onAnswer = (text: string, result: ReplyResult) => {
    if (!phoneKey || openPhone.current !== phoneKey) return;
    // Only a first follow up keeps the phone open.
    if (!result.followup || game?.followupUsed) openPhone.current = "";
    said.current.push(text);
    markFirstRunDone();
    // The map may have moved one last frame after the final tick: record where the player stands now.
    const { place } = input.current;
    setGame((g) => (g ? answer({ ...g, place }, text, result) : g));
  };

  const onExpire = () => {
    if (!phoneKey || openPhone.current !== phoneKey) return;
    openPhone.current = "";
    lastExpireAtRef.current = Date.now();
    markFirstRunDone();
    disarmRestart();
    setGame((g) => (g ? expire(g) : g));
  };

  const showMeeting = ended && game?.over === "won" && !meetingDone;
  const showEndingChat = ended && !showMeeting && !showCard;

  // One track at a time, picked from what is on screen.
  const scene = !game ? (pendingIntroMode ? "intro" : "campus") : overlay ? "leak" : game.activeText ? "text" : game.over ? (game.over === "won" ? "win" : "lose")
    : game.place === "outside" ? "campus" : game.place;
  const urgent = !!game && game.tasks.some((t) => t.status === "open" && t.deadline - game.minute < 30);
  useEffect(() => {
    setScene(scene);
    setTick(urgent);
    setDuck(false);
  }, [scene, urgent]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyM" && !(e.target instanceof HTMLInputElement)) toggleMute();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    setLayers(game ? game.lies.length : 0);
  }, [game?.lies.length]);

  useEffect(() => {
    return () => stopMusic();
  }, []);

  // Played once the last leak is closed, so the sound never gives the result away early.
  useEffect(() => {
    if (ended) {
      stopMusic();
      play(game?.over === "won" ? "win" : "lose");
    }
  }, [ended, runId]);

  const ending = useMemo(() => (showEndingChat && game ? buildEnding(game, said.current) : []), [showEndingChat, runId]);

  // THE YES-MAN: the won day becomes the boss fight (intro, then fight) instead of the Meeting.
  const showBoss = yesman && (showMeeting || facing) && !!game;
  const bossSetup = useMemo((): FightSetup | null => {
    if (!showBoss || !game) return null;
    const { weapon, cracks } = rarityFor(game.tasks, game.lies);
    return { stats: statsFrom(game), weapon, cracks, lies: casesFrom(game.lies, game.tasks), chaiBonus: 0, seed: runId + 1 };
  }, [showBoss, runId]);

  if (!game) {
    if (pendingIntroMode) {
      const introMode = pendingIntroMode;
      return (
        <Intro
          taskTitles={makeTasks(0, introMode).map((t) => t.title)}
          onDone={() => {
            markIntroSeen();
            setPendingIntroMode(null);
            start(introMode);
          }}
        />
      );
    }
    return <Title onStart={requestStart} />;
  }

  const bossLayer = showBoss && bossSetup && (
    <div className={styles.layer} data-testid="boss-layer">
      {(bossStage ?? "intro") === "intro" ? (
        <BossIntro
          setup={bossSetup}
          tasks={game.tasks.map((t) => ({ title: t.title, done: t.status === "done" }))}
          food={bossSetup.stats.food}
          strength={bossSetup.stats.strength}
          lies={game.lies.length}
          onDone={() => setBossStage("fight")}
        />
      ) : (
        <BossFight
          key={runId}
          setup={bossSetup}
          onDone={() => {
            if (facing) {
              setFacing(false);
              setBossStage(null);
            } else setMeetingDone(true);
          }}
        />
      )}
    </div>
  );

  if (ended && showCard) {
    // Only the boss is drawn here, so the finished day underneath is never restarted or touched.
    if (facing) return <main className={styles.game}>{bossLayer}</main>;
    return (
      <div data-testid="end-card">
        <EndCard
          key={runId}
          card={buildCard(game, said.current)}
          secrets={secretsCount(propState)}
          won={game.over === "won"}
          ending={endingLine(game)}
          onRestart={() => start(game.mode)}
          onTitle={toTitle}
          onFaceHim={yesman && game.over !== "won" ? () => {
            setBossStage(null);
            setFacing(true);
          } : undefined}
          onWatchIntro={() => {
            const watchMode = game.mode;
            stopMusic();
            setOverlay(null);
            setMeetingDone(false);
            setFacing(false);
            setShowCard(false);
            setArjunBanner(false);
            setStoryNotice("");
            setGame(null);
            setPendingIntroMode(watchMode);
          }}
        />
      </div>
    );
  }

  const paused = !!game.activeText || game.leakPending || !!overlay || !!caught || !!game.over;
  const rooms = <Rooms key={runId} tasks={game.tasks} paused={paused} onState={onState} chaser={chase}
    minute={game.minute} pips={game.pips} statWork={game.statWork} />;
  const hint = game.over ? null : tutorialHint(game);
  // First run: while a hint is up and no text is open, no other text is shown.
  const hushed = hint !== null && !game.activeText;
  const claims = claimBoard(game);
  const dueTask = game.tasks.find((t) => t.id === dueNote && t.status === "open");

  return (
    <main className={styles.game}>
      <header className={styles.bar}>
        <b>ON IT</b>
        <span className={styles.notice} role="status">{restartHint ? "Press R again to restart" : hushed ? "" : notice}</span>
        <ClaimButton lines={claims} open={claimsOpen} onToggle={setClaimsOpen} />
        <button type="button" onClick={(e) => {
          setMuted(!quiet);
          setQuiet(!quiet);
          e.currentTarget.blur();
        }}>
          {quiet ? "Sound off" : "Sound on"}
        </button>
        <span>R restarts</span>
      </header>

      {arjunBanner && !hushed && (
        <div className={styles.arjunBanner} role="status" data-testid="arjun-banner">
          <b>Arjun:</b> {ARJUN_BANNER}
        </div>
      )}

      {storyNotice && !hushed && (
        <div className={styles.storyBeat} role="status" data-testid="story-beat">
          {storyNotice}
        </div>
      )}

      {doneToast && !hushed && (
        <div className={styles.storyBeat} role="status" data-testid="done-notice" style={storyNotice ? { top: 88, bottom: "auto" } : undefined}>
          {doneToast}
        </div>
      )}

      <div className={styles.world}>
        <div className={styles.map}>
          {plain ? rooms : (
            <MapBoundary key={runId} fallback={rooms}>
              <OverGame key={`${runId}:${yesman}`} game={game} paused={paused} onFrame={onFrame} runId={runId} yesman={yesman}
                propState={propState} onProp={onProp} scorched={scorchUntil > game.realSeconds} />
            </MapBoundary>
          )}
        </div>
        <Hud game={game} offline={offline} yesman={yesman} shakeId={missedNote?.taskId} dueId={dueNote}
          map={plain ? null : input.current.map} tile={input.current.tile} />
      </div>

      {hint && <Hint text={plain && hint === "Hold SPACE to work" ? "Hold the task to work" : hint} />}
      {pop && !caught && !overlay && !game.over && <ReactionPop reaction={pop} trust={game.trust[pop.personId]} />}
      {!hushed && !overlay && !game.over && (
        <div className={campus.toasts}>
          {chaseNote && <Toast who={chaseNote.personId} text={chaseNote.text} bad={chaseNote.bad} />}
          {missedNote && <Toast who={missedNote.personId} text={missedNote.text} bad />}
          {dueTask && (
            <Toast who={dueTask.owner} text={`${dueTask.title}: under 30 min. ${routeTo(dueTask, plain ? null : input.current.map ?? null, game.place, input.current.tile)}.`} />
          )}
        </div>
      )}
      {caught && !overlay && <BustedFlash quote={caught.quote} onDone={() => setCaught(null)} />}

      {phoneOpen && game.activeText && (
        <div className={styles.layer} data-testid="phone">
          {BATTLE_UI ? (
            <Battle key={phoneKey} game={{ ...game, place: input.current.place }} prompt={game.activeText} followupUsed={game.followupUsed}
              minute={game.minute} chats={chats} onMessage={onMessage} onAnswer={onAnswer} onExpire={onExpire} seconds={fuseSeconds(game)} />
          ) : (
            <Phone key={phoneKey} prompt={game.activeText} followupUsed={game.followupUsed}
              minute={game.minute} chats={chats} onMessage={onMessage} onAnswer={onAnswer} onExpire={onExpire} seconds={fuseSeconds(game)} />
          )}
        </div>
      )}

      {overlay && (
        <div className={styles.layer} data-testid="leak">
          {overlay.lines && flashed !== overlay.receipts && overlay.receipts.some((r) => r.verdict === "BUSTED") ? (
            <BustedFlash quote={overlay.receipts.find((r) => r.verdict === "BUSTED")!.quote}
              onDone={() => setFlashed(overlay.receipts)} />
          ) : overlay.lines ? (
            <Leak lines={overlay.lines} receipts={overlay.receipts} title={GROUP_NAME} onDone={() => setOverlay(null)} />
          ) : (
            <div className={styles.buzz} role="status">Your phone is buzzing. A new group.</div>
          )}
        </div>
      )}
      {bossLayer}
      {showMeeting && !yesman && game && (
        <div className={styles.layer} data-testid="meeting-layer">
          <Meeting
            key={runId}
            lies={game.lies}
            onResolve={(ownedIds) => {
              setGame((g) => (g ? applyOwned(g, ownedIds) : g));
              setMeetingDone(true);
            }}
          />
        </div>
      )}
      {showEndingChat && (
        <div className={styles.layer} data-testid="leak">
          {/* In No Lies the first lie ends the run on the spot, so its receipt is shown here. */}
          <Leak key={runId} lines={ending} receipts={game.mode === "nolies" ? game.receipts : NO_RECEIPTS}
            title={GROUP_NAME} onDone={() => setShowCard(true)} />
        </div>
      )}
    </main>
  );
}

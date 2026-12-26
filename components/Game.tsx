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
import { isAllMuted, onMuteChange, setMood, stop, toggleAllMuted } from "../lib/score.ts";
import type { Room } from "../lib/score.ts";
import { buildRows, canPause } from "../lib/settings.ts";
import { answer, applyPropEffect, expire, newGame, reckon, tick } from "../lib/rules.ts";
import { newPropState, secretsCount } from "../lib/over/props.ts";
import type { PropResult, PropState } from "../lib/over/props.ts";
import { play } from "../lib/sound.ts";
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
import { newReport, result as reportResult } from "../lib/report.ts";
import type { ReportState } from "../lib/report.ts";
import { offlineReply } from "../lib/offline.ts";
import Report from "./week/Report.tsx";
import Meeting from "./Meeting.tsx";
import PauseMenu from "./PauseMenu.tsx";
import OverGame from "./over/OverGame.tsx";
import Phone from "./Phone.tsx";
import type { Chats, Msg } from "./Phone.tsx";
import Rooms from "./Rooms.tsx";
import Title from "./Title.tsx";
import styles from "./Game.module.css";

const TICK_MS = 100;
const BANTER_MS = 2500;
const NO_RECEIPTS: Receipt[] = [];

// The keys that work on each day view (see OverGame.tsx and Rooms.tsx).
const SHARED_KEYS = [
  { keys: ["M"], label: "Mute all sound" },
  { keys: ["R", "R"], label: "Restart day" },
  { keys: ["Esc"], label: "Pause and resume" },
];
const MAP_KEYS = [
  { keys: ["W", "A", "S", "D", "↑", "←", "↓", "→"], label: "Walk" },
  { keys: ["Space", "Enter"], label: "Talk, use, work" },
  { keys: ["Space"], label: "Hold while working to speed up" },
  ...SHARED_KEYS,
];
const ROOM_KEYS = [{ keys: ["Space", "Enter"], label: "Hold to work, tap to start or stop" }, ...SHARED_KEYS];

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
class MapBoundary extends Component<{ fallback: ReactNode; children: ReactNode; onFail(): void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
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

export type WeekDayProps = {
  game: GameState;
  said: string[];
  chats: Chats;
  props: PropState;
  report?: ReportState | null;
  plays?: number;
  onReportChange?(report: ReportState | null, plays?: number): void;
  onDayEnd(game: GameState, extras: { said: string[]; chats: Chats; props: PropState }): void;
  onAutosave(snapshot: { game: GameState; said: string[]; chats: Chats; props: PropState }): void;
  onRestartDay?(): void;
  onBackToTitle?(): void;
};

export default function Game({ week }: { week?: WeekDayProps }) {
  const [game, setGame] = useState<GameState | null>(() => (week ? week.game : null));
  const [pendingIntroMode, setPendingIntroMode] = useState<Mode | null>(null);
  const [runId, setRunId] = useState(0);
  const [chats, setChats] = useState<Chats>(() => (week ? week.chats : emptyChats()));
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [meetingDone, setMeetingDone] = useState(false);
  const [showCard, setShowCard] = useState(false);
  const [offline, setOffline] = useState(false);
  const [flashed, setFlashed] = useState<Receipt[] | null>(null);
  const [notice, setNotice] = useState("");
  const [storyNotice, setStoryNotice] = useState("");
  const [doneToast, setDoneToast] = useState("");
  const [arjunBanner, setArjunBanner] = useState(false);
  const [muted, setMuted] = useState(false);
  const [menu, setMenu] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  // Read by the Esc handler: it still says "open" during the key press that closes a campus dialogue.
  const dialogueRef = useRef(false);
  const onDialogue = useCallback((open: boolean) => {
    dialogueRef.current = open;
  }, []);
  const [plain, setPlain] = useState(false);
  // THE YES-MAN flag. Default is the contract constant; ?yesman=1 / ?yesman=0 overrides it (client only).
  const [yesman, setYesman] = useState(YESMAN);
  const [bossStage, setBossStage] = useState<null | "intro" | "fight">(null);
  // A lost day can still face the boss from the end card; the day's result stays as it was.
  const [facing, setFacing] = useState(false);
  // Interactive props: presses per prop, and the real-clock second the scorch mark fades (0 = none).
  const [propState, setPropState] = useState<PropState>(() => (week ? week.props : newPropState()));
  const [scorchUntil, setScorchUntil] = useState(0);

  // Campus update pop-ups: each is shown once, then clears itself.
  const [pop, setPop] = useState<Reaction | null>(null);
  const [missedNote, setMissedNote] = useState<{ taskId: string; text: string; personId?: PersonId } | null>(null);
  const [dueNote, setDueNote] = useState<string | null>(null);
  const [chaseNote, setChaseNote] = useState<{ personId: PersonId; text: string; bad: boolean } | null>(null);
  const [caught, setCaught] = useState<Receipt | null>(null);
  const [claimsOpen, setClaimsOpen] = useState(false);
  const [reportState, setReportState] = useState<ReportState | null>(() => (week?.report ?? null));
  const [plays, setPlays] = useState<number>(() => (week?.plays ?? 0));
  const [atHostelDesk, setAtHostelDesk] = useState<boolean>(false);
  const shown = useRef(new Set<string>());
  const lastReportHintRef = useRef(0);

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
  const said = useRef<string[]>(week ? week.said : []);
  const run = useRef(0);
  const frozen = useRef(false);
  const before = useRef<GameState | null>(null);
  const openPhone = useRef(""); // key of the phone allowed to answer, "" = none
  const seenDoneNotices = useRef<Set<string>>(new Set());
  const [restartHint, setRestartHint] = useState(false);
  const armedAtRef = useRef<number | null>(null);
  const armTimerRef = useRef<number | null>(null);
  const lastExpireAtRef = useRef<number | null>(null);
  frozen.current = overlay !== null || caught !== null || menu || reportState !== null;

  const disarmRestart = useCallback(() => {
    armedAtRef.current = null;
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
    setRestartHint(false);
  }, []);

  const restartToday = useCallback(() => {
    if (!week) return;
    run.current += 1;
    input.current = { place: week.game.place ?? "hostel", working: false };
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
    setMenu(false);
    setOverlay(null);
    setFlashed(null);
    setNotice("");
    setStoryNotice("");
    setDoneToast("");
    setArjunBanner(false);
    setScorchUntil(0);
    if (week.onRestartDay) {
      week.onRestartDay();
      return;
    }
    said.current = [];
    setChats(emptyChats());
    setPropState(newPropState());
    setRunId(run.current);
    setGame(week.game);
  }, [week, disarmRestart]);

  const weekGame = week?.game;
  const weekBooted = useRef(false);
  useEffect(() => {
    if (!week) return;
    if (!weekBooted.current) {
      weekBooted.current = true;
      return;
    }
    run.current += 1;
    input.current = { place: week.game.place ?? "hostel", working: false };
    said.current = week.said;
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
    setMenu(false);
    setOverlay(null);
    setFlashed(null);
    setNotice("");
    setStoryNotice("");
    setDoneToast("");
    setArjunBanner(false);
    setScorchUntil(0);
    setChats(week.chats);
    setPropState(week.props);
    setReportState(week.report ?? null);
    setPlays(week.plays ?? 0);
    setAtHostelDesk(false);
    setRunId(run.current);
    setGame(week.game);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekGame]);

  const start = useCallback((mode: Mode) => {
    if (week) {
      restartToday();
      return;
    }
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
    setMenu(false);
    setMapFailed(false);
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
    setPropState(newPropState());
    setScorchUntil(0);
    setGame({ ...newGame(mode, seedFor(mode), { firstRun: isFirstRun() }), place: "hostel" });
  }, [week, restartToday, disarmRestart]);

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

  // ?day=1 (the story's "Play the full day") goes straight into a normal day, once: the URL is
  // cleaned first, so a reload opens the title.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("day") !== "1") return;
    url.searchParams.delete("day");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    requestStart("normal");
  }, [requestStart]);

  const toTitle = useCallback(() => {
    if (week?.onBackToTitle) {
      week.onBackToTitle();
      return;
    }
    run.current += 1;
    openPhone.current = "";
    lastExpireAtRef.current = null;
    disarmRestart();
    seenDoneNotices.current = new Set();
    setMenu(false);
    setOverlay(null);
    setMeetingDone(false);
    setBossStage(null);
    setFacing(false);
    setPendingIntroMode(null);
    setArjunBanner(false);
    setStoryNotice("");
    setDoneToast("");
    setGame(null);
  }, [week, disarmRestart]);

  // A prop press: its state is kept for the end card, its effect goes into the run.
  const onProp = useCallback((result: PropResult, realSeconds: number) => {
    setPropState(result.state);
    if (result.effect.scorchSeconds !== undefined) setScorchUntil(realSeconds + result.effect.scorchSeconds);
    setGame((g) => (g ? applyPropEffect(g, result.effect) : g));
  }, []);

  const updateAtDesk = useCallback(
    (place: Where, tile?: Tile) => {
      if (!week) return;
      const nearDesk =
        place === "hostel" &&
        (plain || mapFailed || (tile ? Math.abs(tile.x - 6) + Math.abs(tile.y - 6) <= 1 : false));
      setAtHostelDesk((prev) => (prev === nearDesk ? prev : nearDesk));
    },
    [week, plain, mapFailed],
  );

  const hintReport = useCallback(() => {
    const now = Date.now();
    if (now - lastReportHintRef.current < 2500) return;
    lastReportHintRef.current = now;
    setNotice("Open Report at the desk to work on it.");
  }, []);

  const isReportWorkBlocked = useCallback(
    (g: GameState, place: Where, working: boolean, taskId?: TaskId | null): boolean => {
      if (!week || !working || place !== "hostel") return false;
      if (taskId === "report") return true;
      if (taskId != null) return false;
      const firstOpen = g.tasks
        .filter((t) => t.status === "open" && t.place === "hostel")
        .sort((a, b) => a.deadline - b.deadline)[0];
      return firstOpen?.id === "report";
    },
    [week],
  );

  const onState = useCallback(
    (place: Where, working: boolean, taskId?: TaskId | null) => {
      input.current = { place, working, taskId };
      updateAtDesk(place);
    },
    [updateAtDesk],
  );

  const onFrame = useCallback(
    (dtSeconds: number, place: Where, working: boolean, taskId: string | null, map: MapId, tile: Tile, speed: number) => {
      input.current = { place, working, taskId, map, tile };
      updateAtDesk(place, tile);
      if (dtSeconds > 0 && !frozen.current && !document.hidden) {
        setGame((g) => {
          if (!g) return g;
          const blocked = isReportWorkBlocked(g, place, working, taskId);
          if (blocked) hintReport();
          return tick(g, dtSeconds, {
            place,
            working: blocked ? false : working,
            taskId: taskId ?? undefined,
            deferTexts: true,
            map,
            tile,
            speed,
          });
        });
      }
    },
    [updateAtDesk, isReportWorkBlocked, hintReport],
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
      if (!frozen.current && !document.hidden) {
        setGame((g) => {
          if (!g) return g;
          const cur = input.current;
          const blocked = isReportWorkBlocked(g, cur.place, cur.working, cur.taskId);
          if (blocked) hintReport();
          return tick(g, dt, blocked ? { ...cur, working: false } : cur);
        });
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, plain, runId, isReportWorkBlocked, hintReport]);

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

  const toastPaused = menu || !!game?.activeText || !!game?.leakPending;

  useEffect(() => {
    if (!pop || caught || toastPaused) return; // the BUSTED flash and pause menu go first
    const timer = setTimeout(() => setPop(null), POP_MS);
    return () => clearTimeout(timer);
  }, [pop, caught, toastPaused]);

  useEffect(() => {
    if (!missedNote || toastPaused) return;
    const timer = setTimeout(() => setMissedNote(null), MISSED_MS);
    return () => clearTimeout(timer);
  }, [missedNote, toastPaused]);

  useEffect(() => {
    if (!dueNote || toastPaused) return;
    const timer = setTimeout(() => setDueNote(null), DUE_MS);
    return () => clearTimeout(timer);
  }, [dueNote, toastPaused]);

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
    if (!chaseNote || toastPaused) return;
    const timer = setTimeout(() => setChaseNote(null), CHASE_MS);
    return () => clearTimeout(timer);
  }, [chaseNote, toastPaused]);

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
    if (!notice || toastPaused) return; // a message is not lost behind the pause screen
    const timer = setTimeout(() => setNotice(""), FLAGS.honestyPays ? 3000 : 3500);
    return () => clearTimeout(timer);
  }, [notice, toastPaused]);

  useEffect(() => {
    if (!arjunBanner || toastPaused) return; // a message is not lost behind the pause screen
    const timer = setTimeout(() => setArjunBanner(false), 6000);
    return () => clearTimeout(timer);
  }, [arjunBanner, toastPaused]);

  useEffect(() => {
    if (!game || game.over) return;
    const line = beat(game.minute, game);
    if (line) setStoryNotice(line);
  }, [game]);

  useEffect(() => {
    if (!storyNotice || toastPaused) return; // a message is not lost behind the pause screen
    const timer = setTimeout(() => setStoryNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [storyNotice, toastPaused]);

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
    if (!doneToast || toastPaused) return; // a message is not lost behind the pause screen
    const timer = setTimeout(() => setDoneToast(""), 4000);
    return () => clearTimeout(timer);
  }, [doneToast, toastPaused]);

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

  const showMeeting = !week && ended && game?.over === "won" && !meetingDone;
  const showEndingChat = !week && ended && !showMeeting && !showCard;

  const dayEndRun = useRef<number | null>(null);
  useEffect(() => {
    if (!week || !ended || !game) return;
    if (dayEndRun.current === runId) return;
    dayEndRun.current = runId;
    week.onDayEnd(game, { said: said.current, chats, props: propState });
  }, [week, ended, runId, game, chats, propState]);

  const weekSnapRef = useRef<{ game: GameState; said: string[]; chats: Chats; props: PropState } | null>(null);
  weekSnapRef.current = week && game ? { game, said: said.current, chats, props: propState } : null;

  useEffect(() => {
    if (!week) return;
    const flush = () => {
      if (weekSnapRef.current) week.onAutosave(weekSnapRef.current);
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [week]);

  useEffect(() => {
    if (!week || !playing) return;
    const id = window.setInterval(() => {
      if (weekSnapRef.current) week.onAutosave(weekSnapRef.current);
    }, 3000);
    return () => window.clearInterval(id);
  }, [week, playing]);

  // The mood is picked from what is on screen. The boss screens and the title set their own.
  const bossOnScreen = yesman && (showMeeting || facing) && !!game;
  const mood = !game ? (pendingIntroMode ? "title" : null) : bossOnScreen ? null
    : overlay ? "leak" : (game.activeText || reportState) ? "text" : game.over ? "recap" : "day";
  const room: Room = !game || game.place === "outside" ? "campus" : game.place;
  const urgent = !!game && game.tasks.some((t) => t.status === "open" && t.deadline - game.minute < 30);
  const layers = game ? game.lies.length : 0;
  useEffect(() => {
    if (mood) setMood(mood, { room, layers, tick: urgent });
  }, [mood, room, layers, urgent]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyM" && !e.repeat && !(e.target instanceof HTMLInputElement)) toggleAllMuted();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    return () => stop();
  }, []);

  useEffect(() => {
    setMuted(isAllMuted());
    return onMuteChange(() => setMuted(isAllMuted()));
  }, []);

  // Played once the last leak is closed, so the sound never gives the result away early.
  useEffect(() => {
    if (ended) {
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

  // The day can pause; texts, the leak, endings and the boss cannot (the fight has its own pause).
  const pauseState = game
    ? { over: !!game.over, text: !!game.activeText, leak: game.leakPending || !!overlay || !!caught, boss: showBoss }
    : null;
  const pausable = !!pauseState && canPause({ ...pauseState, dialogue: false });
  const menuOpen = menu && pausable;

  const openMenu = useCallback(() => {
    disarmRestart();
    setMenu(true);
  }, [disarmRestart]);

  useEffect(() => {
    if (!pausable) setMenu(false);
  }, [pausable]);

  useEffect(() => {
    if (!pausable || !pauseState) return;
    const onKey = (e: KeyboardEvent) => {
      // In a campus dialogue Esc only closes the dialogue, whichever listener runs first.
      if (e.code !== "Escape" || e.repeat || e.defaultPrevented) return;
      if (!canPause({ ...pauseState, dialogue: dialogueRef.current })) return;
      e.preventDefault();
      openMenu();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pausable, openMenu]);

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
    // NORMAL always opens with the phone scene (Esc skips it). Again and R go straight back into the day.
    return <Title onStart={(mode) => (mode === "normal" ? setPendingIntroMode(mode) : requestStart(mode))} />;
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
          onQuit={toTitle}
          tasks={{ done: game.tasks.filter((t) => t.status === "done").length, total: game.tasks.length }}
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

  if (!week && ended && showCard) {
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
        />
      </div>
    );
  }

  const reportTask = game.tasks.find((t) => t.id === "report");
  const reportPercent = reportTask && reportTask.workMinutes > 0
    ? Math.round((reportTask.progress / reportTask.workMinutes) * 100)
    : 0;

  const reportStateRef = useRef<ReportState | null>(reportState);
  reportStateRef.current = reportState;

  const openReport = (rushed: boolean) => {
    if (!week || !reportTask || reportTask.status !== "open" || reportState || reportStateRef.current || game.over || plays >= 5) return;
    const next = newReport(game.seed + plays, plays, rushed);
    const nextPlays = plays + 1;
    setPlays(nextPlays);
    reportStateRef.current = next;
    setReportState(next);
    week.onReportChange?.(next, nextPlays);
  };

  const handleReportChange = (next: ReportState) => {
    setReportState(next);
    week?.onReportChange?.(next);
  };

  const handleReportReply = (text: string) => {
    const raw = offlineReply({ personId: "iyer", taskId: "report", text, ask: "How far?" });
    const res = {
      ...raw,
      followup: false,
      tag: raw.tag === "unclear" ? ("vague" as const) : raw.tag,
    };
    said.current.push(text);
    setGame((g) =>
      g
        ? answer(
            {
              ...g,
              place: input.current.place,
              activeText: {
                id: "report-check",
                personId: "iyer",
                taskId: "report",
                ask: "How far?",
                starters: ["halfway", "nearly done", "just started"],
                at: g.minute,
              },
            },
            text,
            res,
          )
        : g,
    );
  };

  const handleReportDone = (finalState: ReportState) => {
    if (!reportStateRef.current) return;
    reportStateRef.current = null;
    const res = reportResult(finalState);
    setGame((g) => {
      if (!g) return g;
      return {
        ...g,
        tasks: g.tasks.map((t) => {
          if (t.id !== "report" || t.status !== "open") return t;
          const progress = Math.min(t.workMinutes, t.progress + res.progress * t.workMinutes);
          const done = progress >= t.workMinutes - 0.001;
          return done ? { ...t, progress: t.workMinutes, status: "done" as const } : { ...t, progress };
        }),
      };
    });
    setReportState(null);
    week?.onReportChange?.(null);
  };

  const paused = !!game.activeText || game.leakPending || !!overlay || !!caught || !!game.over || menuOpen || !!reportState;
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
        <span className={styles.notice} role="status">{restartHint ? "Press R again to restart" : hushed || game.over ? "" : notice}</span>
        <ClaimButton lines={claims} open={claimsOpen} onToggle={setClaimsOpen} />
        {week && atHostelDesk && !game.over && reportTask?.status === "open" && !reportState && (
          plays < 5 ? (
            <>
              <button
                type="button"
                data-testid="open-report"
                style={{ minHeight: 44 }}
                onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") e.stopPropagation(); }}
                onClick={(e) => {
                  if (e.detail) e.currentTarget.blur();
                  openReport(false);
                }}
              >
                Work on report
              </button>
              <button
                type="button"
                data-testid="rush-report"
                style={{ minHeight: 44 }}
                onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") e.stopPropagation(); }}
                onClick={(e) => {
                  if (e.detail) e.currentTarget.blur();
                  openReport(true);
                }}
              >
                Rush report
              </button>
            </>
          ) : (
            <button type="button" data-testid="open-report" style={{ minHeight: 44 }} disabled>
              Report (5/5)
            </button>
          )
        )}
        <button type="button" onClick={(e) => {
          toggleAllMuted();
          e.currentTarget.blur();
        }}>
          {muted ? "Sound off" : "Sound on"}
        </button>
        {/* the game takes Space and Enter from the window; the button keeps its own */}
        <button type="button" disabled={!pausable} data-testid="settings"
          onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") e.stopPropagation(); }}
          onClick={(e) => {
            if (e.detail) e.currentTarget.blur(); // a pointer press must not leave Space on the button
            openMenu();
          }}>
          Settings
        </button>
        <span>R restarts</span>
      </header>

      {arjunBanner && !hushed && !game.over && (
        <div className={styles.arjunBanner} role="status" data-testid="arjun-banner">
          <b>Arjun:</b> {ARJUN_BANNER}
        </div>
      )}

      {storyNotice && !hushed && !game.over && (
        <div className={styles.storyBeat} role="status" data-testid="story-beat">
          {storyNotice}
        </div>
      )}

      {doneToast && !hushed && !game.over && (
        <div className={styles.storyBeat} role="status" data-testid="done-notice" style={storyNotice ? { top: 88, bottom: "auto" } : undefined}>
          {doneToast}
        </div>
      )}

      <div className={styles.world}>
        <div className={styles.map}>
          {plain ? rooms : (
            <MapBoundary key={runId} fallback={rooms} onFail={() => setMapFailed(true)}>
              <OverGame key={`${runId}:${yesman}`} game={game} paused={paused} onFrame={onFrame} runId={runId} yesman={yesman}
                propState={propState} onProp={onProp} onDialogue={onDialogue} scorched={scorchUntil > game.realSeconds} />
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
      {reportState && reportTask && (
        <div className={styles.layer} data-testid="report-layer">
          <Report
            state={reportState}
            percent={reportPercent}
            onChange={handleReportChange}
            onReply={handleReportReply}
            onDone={handleReportDone}
            paused={menuOpen}
          />
        </div>
      )}
      {menuOpen && (
        <PauseMenu
          screen="day"
          rows={buildRows(statsFrom(game), rarityFor(game.tasks, game.lies).weapon,
            { done: game.tasks.filter((t) => t.status === "done").length, total: game.tasks.length })}
          controls={plain || mapFailed ? ROOM_KEYS : MAP_KEYS}
          onResume={() => setMenu(false)}
          onRestartDay={() => {
            disarmRestart();
            start(game.mode);
          }}
          onQuit={toTitle}
        />
      )}
    </main>
  );
}

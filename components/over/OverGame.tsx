"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { chaseOf, tutorialHint } from "../../lib/campus/api.ts";
import { canNpcHelp, focusOpen, nextClassStart, statOf, withStatTasks } from "../../lib/rules.ts";
import { CLASS_EARLY_MINUTES, CLASS_SIGN_MINUTES, CLASS_STARTS, PEOPLE } from "../../lib/content.ts";
import { greet, whatsGoingOn } from "../../lib/over/dialogue.ts";
import { appendLog, createLog } from "../../lib/over/log.ts";
import type { Log } from "../../lib/over/log.ts";
import { CLASSROOM_DOOR_TILE, GYM_DOOR_TILE, MAPS, PROP_SPOTS, withDayStats } from "../../lib/over/maps.ts";
import { PROPS, usePropt } from "../../lib/over/props.ts";
import type { PropId, PropResult, PropState } from "../../lib/over/props.ts";
import { facingTile } from "../../lib/over/move.ts";
import { npcProfile } from "../../lib/over/npc.ts";
import { createSession, facedNpc, facedStation, FAST_FORWARD, frame } from "../../lib/over/session.ts";
import type { Session } from "../../lib/over/session.ts";
import {
  checkNpcReadLie,
  createTrainState,
  updateTrainState,
  visibleFollowers,
} from "../../lib/over/train.ts";
import type { TrainState } from "../../lib/over/train.ts";
import type { Dir, MapId, NpcId, Tile, TileMap } from "../../lib/over/types.ts";
import { useConfirm } from "../../lib/confirm.ts";
import { FLAGS } from "../../lib/flags.ts";
import { play } from "../../lib/sound.ts";
import type { GameState, Where } from "../../lib/types.ts";
import Overworld from "./Overworld.tsx";
import styles from "./OverGame.module.css";

type Props = {
  game: GameState;
  paused: boolean;
  onFrame(dtSeconds: number, place: Where, working: boolean, taskId: string | null, map: MapId, tile: Tile, speed: number): void; // speed: fast-forward factor already in dtSeconds
  runId: number;
  yesman: boolean; // day-stat stations, their tasks and the Rohan food line only exist with the flag on
  propState: PropState; // presses per prop, kept by the parent for the end card
  onProp(result: PropResult, realSeconds: number): void; // the parent applies the effect to the run
  scorched: boolean; // a campfire scorch is still on (10 real seconds)
};

type DialogueState = null | {
  kind: "npc";
  npcId: NpcId;
  line: string;
  askedInfo: boolean;
  selected: 0 | 1;
} | {
  kind: "prop";
  propId: PropId;
  line: string;
  hasMore: boolean;
  askedInfo: true;
  selected: 0 | 1;
};

const STAT_IN_USE: Record<"food" | "strength" | "focus", string> = {
  strength: "LIFTING... 45 min",
  food: "EATING... 30 min",
  focus: "IN CLASS... 45 min",
};

const STAT_GAIN_MSG: Record<"food" | "strength" | "focus", string> = {
  strength: "+1 STRENGTH: you hit harder tonight",
  food: "+1 FOOD: +1 heart tonight",
  focus: "+1 FORESIGHT: you see attacks coming",
};

const STAT_MAX_MSG: Record<"food" | "strength" | "focus", string> = {
  food: "You're full.",
  strength: "Any more and you'll pull something.",
  focus: "You've had enough class for today.",
};

function clock(minute: number): string {
  const m = Math.floor(minute);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

const START = { map: "hostel" as const, tile: { x: 4, y: 4 }, facing: "down" as const };

// The day view: the gym building, the day-stat stations (cafe counter, bench, front-row seat).
const VIEW_MAPS = withDayStats(MAPS);

// Rohan at 9 AM, once, after the "talk to people" tip has gone.
const ROHAN_FOOD_LINE = "eat at the cafe. lift at the gym. class at 10, 1 and 4. tonight's going to be bad.";

// Door signs on campus. Classroom door shows countdown before class, then CLASS OPEN.
const GYM_SIGN = { map: "campus" as MapId, tile: GYM_DOOR_TILE, text: "GYM" };
function daySigns(minute: number): { map: MapId; tile: Tile; text: string }[] {
  const out = [GYM_SIGN];
  for (const s of CLASS_STARTS) {
    if (s <= minute && minute <= s + CLASS_EARLY_MINUTES) {
      out.push({ map: "campus", tile: CLASSROOM_DOOR_TILE, text: "CLASS OPEN" });
      break;
    }
    if (s - CLASS_SIGN_MINUTES <= minute && minute < s) {
      out.push({ map: "campus", tile: CLASSROOM_DOOR_TILE, text: `CLASS IN ${Math.ceil(s - minute)} MIN` });
      break;
    }
  }
  return out;
}
const TIP_MS = 4500;

const DIR_KEYS: Record<string, Dir> = {
  ArrowUp: "up",
  KeyW: "up",
  ArrowDown: "down",
  KeyS: "down",
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
};

function pushHeldDir(held: readonly Dir[], dir: Dir): Dir[] {
  const next = held.filter((d) => d !== dir);
  next.push(dir);
  return next;
}

function removeHeldDir(held: readonly Dir[], dir: Dir): Dir[] {
  return held.filter((d) => d !== dir);
}

function sameTile(a: Tile, b: Tile): boolean {
  return a.x === b.x && a.y === b.y;
}

// The prop the mover faces, if a confirm press would open it. A task station or an NPC on that tile always wins.
function facedProp(s: Session, maps: Record<MapId, TileMap>): { id: PropId } | null {
  if (s.work !== null || s.mover.stepping || s.fade > 0) return null;
  const target = facingTile(s.mover);
  const here = maps[s.mover.map];
  if (here.stations.some((st) => sameTile(st.at, target)) || here.npcs.some((n) => sameTile(n.at, target))) return null;
  const spot = PROP_SPOTS.find((p) => p.map === s.mover.map && sameTile(p.at, target));
  return spot ? { id: spot.id as PropId } : null;
}

function isInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export default function OverGame({ game, paused, onFrame, runId, yesman, propState, onProp, scorched }: Props) {
  const [session, setSession] = useState<Session>(() => createSession(MAPS, START));
  const [dialogue, setDialogue] = useState<DialogueState>(null);
  const [npcShout, setNpcShout] = useState<{ npcId: NpcId; line: string; untilMs: number } | null>(null);
  const [stationMsg, setStationMsg] = useState<{ text: string; untilMs: number } | null>(null);
  const [sparkleKey, setSparkleKey] = useState(0);
  const [sparkling, setSparkling] = useState(false);

  const sessionRef = useRef<Session>(session);
  const trainRef = useRef<TrainState>(createTrainState(START.map, START.tile));
  const latestRef = useRef({ game, paused, onFrame, dialogue, npcShout, stationMsg, onProp });
  latestRef.current = { game, paused, onFrame, dialogue, npcShout, stationMsg, onProp };
  const propRef = useRef<PropState>(propState);
  useEffect(() => {
    propRef.current = propState;
  }, [propState]);

  const heldRef = useRef<Dir[]>([]);
  const spaceRef = useRef(false);
  const ePressedRef = useRef(false);
  const pendingHelpRef = useRef<NpcId | null>(null);
  const rohanTipShownRef = useRef(false);
  const rohanTipUntilRef = useRef(0);
  const rohanFoodShownRef = useRef(false);
  const logRef = useRef<Log>(createLog());
  const prevPlaceRef = useRef<Where>("hostel");
  const prevWorkRef = useRef<{ place: Where; taskId: string | null }>({ place: "hostel", taskId: null });
  const prevStatWorkRef = useRef<string | null>(null);
  const prevPipsRef = useRef<{ food: number; strength: number; focus: number }>({
    food: game.pips?.food ?? 0,
    strength: game.pips?.strength ?? 0,
    focus: game.pips?.focus ?? 0,
  });

  const chooseWhatsGoingOn = useCallback(() => {
    setDialogue((prev) => {
      if (!prev || prev.askedInfo || prev.kind !== "npc") return prev;
      const curGame = latestRef.current.game;
      // Bunty never gets this choice; the typed check keeps the help lookup to the three helpers.
      if (prev.npcId !== "bunty" && canNpcHelp(curGame, prev.npcId)) {
        pendingHelpRef.current = prev.npcId;
      }
      return {
        ...prev,
        line: whatsGoingOn(prev.npcId, curGame),
        askedInfo: true,
        selected: 1,
      };
    });
  }, []);

  const closeDialogue = useCallback(() => {
    setDialogue(null);
  }, []);

  // Press E on a prop: the next line (or the first), the effect goes to the parent, first use sparkles.
  const pressProp = useCallback((id: PropId) => {
    const { game: g, onProp: send } = latestRef.current;
    const res = usePropt(id, propRef.current, g);
    propRef.current = res.state;
    send(res, g.realSeconds);
    if (res.firstUse) setSparkleKey((k) => k + 1);
    setDialogue({ kind: "prop", propId: id, line: res.line, hasMore: res.hasMore, askedInfo: true, selected: 1 });
  }, []);

  useEffect(() => {
    if (sparkleKey === 0) return;
    setSparkling(true);
    const timer = setTimeout(() => setSparkling(false), 900);
    return () => clearTimeout(timer);
  }, [sparkleKey]);

  // Reset session, dialogue, train, and log on new run.
  useEffect(() => {
    const fresh = createSession(MAPS, START);
    sessionRef.current = fresh;
    trainRef.current = createTrainState(START.map, START.tile);
    setSession(fresh);
    setDialogue(null);
    setNpcShout(null);
    setStationMsg(null);
    heldRef.current = [];
    spaceRef.current = false;
    ePressedRef.current = false;
    pendingHelpRef.current = null;
    rohanTipShownRef.current = false;
    rohanTipUntilRef.current = 0;
    rohanFoodShownRef.current = false;
    logRef.current = createLog();
    prevPlaceRef.current = "hostel";
    prevWorkRef.current = { place: "hostel", taskId: null };
    prevStatWorkRef.current = null;
    prevPipsRef.current = { food: 0, strength: 0, focus: 0 };
  }, [runId]);

  // Detect pip gains: announce, chime, and stop working automatically so E is pressed again for the next pip.
  useEffect(() => {
    const cur = {
      food: game.pips?.food ?? 0,
      strength: game.pips?.strength ?? 0,
      focus: game.pips?.focus ?? 0,
    };
    const prev = prevPipsRef.current;
    for (const k of ["food", "strength", "focus"] as const) {
      if (cur[k] > prev[k]) {
        setStationMsg({ text: STAT_GAIN_MSG[k], untilMs: performance.now() + 3500 });
        play("chime");
        if (sessionRef.current.work === `stat:${k}`) {
          const stopped = { ...sessionRef.current, work: null, fast: false };
          sessionRef.current = stopped;
          setSession(stopped);
        }
      }
    }
    prevPipsRef.current = cur;
  }, [game.pips?.food, game.pips?.strength, game.pips?.focus]);

  // Clear held keys whenever paused or dialogue opens.
  useEffect(() => {
    if (paused || dialogue !== null) {
      heldRef.current = [];
      spaceRef.current = false;
      ePressedRef.current = false;
    }
  }, [paused, dialogue]);

  // One press, one action. The open dialogue takes it; otherwise the world does.
  useConfirm(
    () => {
      if (!dialogue) return;
      if (dialogue.kind === "prop") {
        if (dialogue.hasMore) pressProp(dialogue.propId);
        else closeDialogue();
      } else if (dialogue.selected === 0 && !dialogue.askedInfo) {
        chooseWhatsGoingOn();
      } else {
        closeDialogue();
      }
    },
    // A new line is a new box, so its guard starts again.
    { enabled: FLAGS.confirmEverywhere && dialogue !== null && !paused, screenKey: dialogue ? `${dialogue.kind}:${dialogue.line}` : "" },
  );
  useConfirm(() => {
    ePressedRef.current = true;
  }, { enabled: FLAGS.confirmEverywhere && dialogue === null && !paused, guardMs: 0 });

  // Keyboard listeners for movement, E tap, Space fast-forward, and dialogue navigation.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isInputTarget(e.target)) return;

      const dlg = latestRef.current.dialogue;
      if (dlg !== null) {
        if (e.code === "Escape") {
          e.preventDefault();
          closeDialogue();
          return;
        }
        if (FLAGS.confirmEverywhere) {
          // Confirm keys are handled above; only the choice moves here.
          const dir = DIR_KEYS[e.code];
          if (dir === "up" || dir === "down") {
            e.preventDefault();
            if (!dlg.askedInfo && !e.repeat) {
              setDialogue((prev) => (prev ? { ...prev, selected: prev.selected === 0 ? 1 : 0 } : prev));
            }
          }
          return;
        }
        if (dlg.kind === "prop") {
          // A prop's box steps through its lines on each E / Enter / Space press, then closes after the last.
          if (e.code === "Enter" || e.code === "Space" || e.code === "KeyE") {
            e.preventDefault();
            if (!e.repeat) {
              if (dlg.hasMore) pressProp(dlg.propId);
              else closeDialogue();
            }
          }
          return;
        }
        if (e.code === "ArrowUp" || e.code === "KeyW" || e.code === "ArrowDown" || e.code === "KeyS") {
          e.preventDefault();
          if (!dlg.askedInfo) {
            setDialogue((prev) => (prev ? { ...prev, selected: prev.selected === 0 ? 1 : 0 } : prev));
          }
          return;
        }
        if ((e.code === "Enter" || e.code === "Space" || e.code === "KeyE") && !e.repeat) {
          e.preventDefault();
          if (dlg.selected === 0 && !dlg.askedInfo) {
            chooseWhatsGoingOn();
          } else {
            closeDialogue();
          }
          return;
        }
        return;
      }

      if (latestRef.current.paused) return;

      const dir = DIR_KEYS[e.code];
      if (dir) {
        if (e.code.startsWith("Arrow")) e.preventDefault();
        heldRef.current = pushHeldDir(heldRef.current, dir);
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        // With one button, only a fresh press counts as a hold.
        if (FLAGS.confirmEverywhere && e.repeat) return;
        spaceRef.current = true;
        return;
      }

      if (!FLAGS.confirmEverywhere && e.code === "KeyE" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        ePressedRef.current = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const dir = DIR_KEYS[e.code];
      if (dir) {
        heldRef.current = removeHeldDir(heldRef.current, dir);
        return;
      }
      if (e.code === "Space") {
        spaceRef.current = false;
      }
    };

    const onBlur = () => {
      heldRef.current = [];
      spaceRef.current = false;
      ePressedRef.current = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [chooseWhatsGoingOn, closeDialogue, pressProp]);

  // Single rAF loop per runId.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dtMs = document.hidden ? 0 : Math.min(100, Math.max(0, now - last));
      last = now;

      const { game: g, paused: p, onFrame: cb, dialogue: dlg } = latestRef.current;

      if (!p && !dlg && !rohanTipShownRef.current && tutorialHint(g) === null) {
        rohanTipShownRef.current = true;
        setNpcShout({ npcId: "rohan", line: "talk to people, bro. they help.", untilMs: now + TIP_MS });
        rohanTipUntilRef.current = now + TIP_MS;
      }

      let ePressed = ePressedRef.current;
      ePressedRef.current = false;

      if (ePressed && !p && !dlg) {
        const maps = yesman ? VIEW_MAPS : MAPS;
        // Task station before NPC before prop.
        const npc = FLAGS.confirmEverywhere && facedStation(sessionRef.current, maps) ? null : facedNpc(sessionRef.current, maps);
        if (npc) {
          ePressed = false;
          // Bunty has one line and no questions: the dialogue opens on Leave.
          setDialogue({
            kind: "npc",
            npcId: npc.id,
            line: greet(npc.id),
            askedInfo: npc.id === "bunty",
            selected: npc.id === "bunty" ? 1 : 0,
          });
        } else {
          const spot = facedProp(sessionRef.current, maps);
          if (spot) {
            ePressed = false;
            pressProp(spot.id);
          } else {
            const station = facedStation(sessionRef.current, maps);
            if (station) {
              const st = statOf(station.taskId);
              if (st !== null) {
                if ((g.pips?.[st] ?? 0) >= 2) {
                  setStationMsg({ text: STAT_MAX_MSG[st], untilMs: now + 3000 });
                  ePressed = false;
                } else if (st === "focus" && !focusOpen(g.minute, g.statWork?.focus ?? 0)) {
                  const next = nextClassStart(g.minute);
                  const msg = next !== null
                    ? `Next class ${clock(next)}. Come at ${clock(next - CLASS_EARLY_MINUTES)}.`
                    : "No more classes today.";
                  setStationMsg({ text: msg, untilMs: now + 3500 });
                  ePressed = false;
                } else if (sessionRef.current.fade > 0) {
                  setStationMsg({ text: STAT_IN_USE[st], untilMs: now + 1500 });
                }
              } else {
                const task = g.tasks.find((t) => t.id === station.taskId);
                if (!task || task.status !== "open") {
                  const msg = task?.status === "done" ? `${station.label}: already done.` : `${station.label}: no longer open.`;
                  setStationMsg({ text: msg, untilMs: now + 3000 });
                  ePressed = false;
                } else {
                  setStationMsg({ text: `Working: ${station.label}`, untilMs: now + 2000 });
                }
              }
            }
          }
        }
      }

      const frozen = p || dlg !== null || document.hidden;
      const res = frame(sessionRef.current, yesman ? VIEW_MAPS : MAPS, yesman ? withStatTasks(g) : g, dtMs, {
        held: heldRef.current,
        ePressed,
        space: spaceRef.current,
        frozen,
      });

      if (res.session !== sessionRef.current) {
        sessionRef.current = res.session;
        setSession(res.session);
      }

      const activeStatId = res.working && statOf(res.taskId) !== null ? res.taskId : null;
      if (activeStatId !== null && prevStatWorkRef.current !== activeStatId) {
        play("pop");
      }
      prevStatWorkRef.current = activeStatId;

      if (latestRef.current.stationMsg !== null && now >= latestRef.current.stationMsg.untilMs) {
        setStationMsg(null);
      }

      const trainUpd = updateTrainState(trainRef.current, res.session.mover, g.lies, now);
      trainRef.current = trainUpd.state;
      if (trainUpd.spawned > 0) {
        play("pop");
      }

      const npcCheck = checkNpcReadLie(trainRef.current, res.session.mover, MAPS, g.lies, now);
      if (npcCheck.shout !== null) {
        trainRef.current = npcCheck.state;
        setNpcShout({ ...npcCheck.shout, untilMs: now + 2000 });
      } else if (latestRef.current.npcShout !== null && now >= latestRef.current.npcShout.untilMs) {
        setNpcShout(null);
      }

      // Runs after the shout clean-up above, so this line is the one left on screen.
      if (yesman && !p && !dlg && rohanTipShownRef.current && !rohanFoodShownRef.current
        && now >= rohanTipUntilRef.current && npcCheck.shout === null) {
        rohanFoodShownRef.current = true;
        setNpcShout({ npcId: "rohan", line: ROHAN_FOOD_LINE, untilMs: now + 5000 });
      }

      const minute = Math.floor(g.minute);
      const prevPlace = prevPlaceRef.current;
      if (res.place !== prevPlace) {
        if (prevPlace !== "outside") {
          logRef.current = appendLog(logRef.current, { kind: "leave", place: prevPlace, minute });
        }
        if (res.place !== "outside") {
          logRef.current = appendLog(logRef.current, { kind: "enter", place: res.place, minute });
        }
        prevPlaceRef.current = res.place;
      }

      const prevWork = prevWorkRef.current;
      const curTaskId = res.working ? res.taskId : null;
      // Day-stat work is not a task, so it stays out of the log.
      if (curTaskId !== null && statOf(curTaskId) === null && (prevWork.taskId !== curTaskId || prevWork.place !== res.place)) {
        if (res.place !== "outside") {
          logRef.current = appendLog(logRef.current, {
            kind: "work",
            place: res.place,
            taskId: curTaskId,
            minute,
          });
        }
      }
      prevWorkRef.current = { place: res.place, taskId: curTaskId };

      let frameTaskId = res.taskId;
      if (!frozen && res.dt > 0 && !res.working && pendingHelpRef.current !== null) {
        frameTaskId = `help:${pendingHelpRef.current}`;
        pendingHelpRef.current = null;
      }

      cb(res.dt, res.place, res.working, frameTaskId, res.session.mover.map, res.session.mover.tile,
        res.session.fast ? FAST_FORWARD : 1);
      raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [runId, pressProp]);

  const { followers, extra: extraFollowers } = visibleFollowers(
    trainRef.current,
    game.lies,
    game.receipts,
  );

  const helpableNpcs = (["rohan", "meera", "chotu"] as const).filter((id) => canNpcHelp(game, id));
  const propSpot = dialogue === null && !paused ? facedProp(session, yesman ? VIEW_MAPS : MAPS) : null;
  const propVerb = propSpot ? PROPS.find((p) => p.id === propSpot.id)?.verb ?? "" : "";
  const activeStat = session.work ? statOf(session.work) : null;
  const statusText = activeStat !== null ? STAT_IN_USE[activeStat] : stationMsg?.text ?? null;

  const chase = chaseOf(game);
  // First run: nothing else is written on screen while a hint is up.
  const hinting = tutorialHint(game) !== null;

  return (
    <div className={styles.wrap} style={scorched ? { boxShadow: "inset 0 0 60px rgba(255, 90, 20, 0.45)" } : undefined} data-testid="over" data-map={session.mover.map} data-x={session.mover.tile.x} data-y={session.mover.tile.y} data-facing={session.mover.facing} data-work={session.work ?? ""} data-step={session.mover.stepping ? 1 : 0}>
      <Overworld
        maps={yesman ? VIEW_MAPS : MAPS}
        mover={session.mover}
        tasks={game.tasks}
        minute={game.minute}
        workingTaskId={session.work}
        fast={session.fast}
        fade={session.fade}
        followers={followers}
        extraFollowers={extraFollowers}
        lieCount={game.lies.length}
        npcShout={npcShout ? { npcId: npcShout.npcId, line: npcShout.line } : null}
        helpableNpcs={helpableNpcs}
        signs={yesman ? daySigns(game.minute) : []}
        seatOpen={focusOpen(game.minute, game.statWork?.focus ?? 0)}
        pips={game.pips}
        statWork={game.statWork}
        chaser={chase}
      />

      {game.banner && (
        <div className={styles.banner} role="status" aria-live="polite" data-testid="text-banner">
          <div className={styles.bannerHead}>
            <strong>New text: {PEOPLE[game.banner.personId].name}</strong>
            {typeof game.bannerLeft === "number" && (
              <span className={styles.bannerTimer}>{Math.max(0, Math.ceil(game.bannerLeft))}s</span>
            )}
          </div>
          <p className={styles.bannerAsk}>{game.banner.ask}</p>
        </div>
      )}

      {statusText && !hinting && (
        <div className={styles.stationStatus} role="status" aria-live="polite" data-testid="station-status">
          {statusText}
        </div>
      )}

      {propSpot && (
        <div role="status" data-testid="prop-prompt" style={{ position: "absolute", left: "50%", bottom: 12, transform: "translateX(-50%)", background: "rgba(0, 0, 0, 0.75)", color: "#fff", padding: "4px 10px", fontSize: 14, whiteSpace: "nowrap", pointerEvents: "none" }}>
          {FLAGS.confirmEverywhere ? "SPACE" : "E"}: {propVerb}
        </div>
      )}

      {sparkling && (
        <div aria-hidden style={{ position: "absolute", left: "50%", top: "40%", transform: "translate(-50%, -50%)", color: "#ffe98a", fontSize: 28, textShadow: "0 0 8px #fff3b0", pointerEvents: "none" }}>
          ✦ ✧ ✦
        </div>
      )}

      {dialogue && (
        <div className={styles.dialogue} role="dialog" aria-label={dialogue.kind === "npc" ? npcProfile(dialogue.npcId).name : "You"} data-testid="npc-dialogue">
          <div className={styles.dialogueSpeaker}>{dialogue.kind === "npc" ? npcProfile(dialogue.npcId).name : "You"}</div>
          <p className={styles.dialogueLine}>{dialogue.line}</p>
          <div className={styles.dialogueChoices}>
            {!dialogue.askedInfo && (
              <button
                type="button"
                className={dialogue.selected === 0 ? `${styles.choice} ${styles.choiceActive}` : styles.choice}
                onClick={chooseWhatsGoingOn}
              >
                What&apos;s going on?
              </button>
            )}
            <button
              type="button"
              className={dialogue.selected === 1 ? `${styles.choice} ${styles.choiceActive}` : styles.choice}
              onClick={closeDialogue}
            >
              Leave
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

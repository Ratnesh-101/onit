"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { canNpcHelp, classSoon, focusOpen, statOf, withStatTasks } from "../../lib/rules.ts";
import { PEOPLE } from "../../lib/content.ts";
import { greet, whatsGoingOn } from "../../lib/over/dialogue.ts";
import { appendLog, createLog } from "../../lib/over/log.ts";
import type { Log } from "../../lib/over/log.ts";
import { CLASSROOM_DOOR_TILE, GYM_DOOR_TILE, MAPS, withDayStats } from "../../lib/over/maps.ts";
import { npcProfile } from "../../lib/over/npc.ts";
import { createSession, facedNpc, frame } from "../../lib/over/session.ts";
import type { Session } from "../../lib/over/session.ts";
import {
  checkNpcReadLie,
  createTrainState,
  updateTrainState,
  visibleFollowers,
} from "../../lib/over/train.ts";
import type { TrainState } from "../../lib/over/train.ts";
import type { Dir, MapId, NpcId, Tile } from "../../lib/over/types.ts";
import { play } from "../../lib/sound.ts";
import type { GameState, Where } from "../../lib/types.ts";
import Overworld from "./Overworld.tsx";
import styles from "./OverGame.module.css";

type Props = {
  game: GameState;
  paused: boolean;
  onFrame(dtSeconds: number, place: Where, working: boolean, taskId: string | null): void;
  runId: number;
  yesman: boolean; // day-stat stations, their tasks and the Rohan food line only exist with the flag on
};

type DialogueState = null | {
  npcId: NpcId;
  line: string;
  askedInfo: boolean;
  selected: 0 | 1;
};

const START = { map: "hostel" as const, tile: { x: 4, y: 4 }, facing: "down" as const };

// The day view: the gym building, the day-stat stations (cafe counter, bench, front-row seat).
const VIEW_MAPS = withDayStats(MAPS);

// Rohan at 9 AM, once, after the "talk to people" tip has gone.
const ROHAN_FOOD_LINE = "eat. lift. go to class. tonight's going to be bad.";

// Door signs on campus. The classroom sign only shows in the 15 minutes before a class.
const GYM_SIGN = { map: "campus" as MapId, tile: GYM_DOOR_TILE, text: "GYM" };
function daySigns(minute: number): { map: MapId; tile: Tile; text: string }[] {
  const out = [GYM_SIGN];
  if (classSoon(minute)) out.push({ map: "campus", tile: CLASSROOM_DOOR_TILE, text: "CLASS IN 15 MIN" });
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

function isInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export default function OverGame({ game, paused, onFrame, runId, yesman }: Props) {
  const [session, setSession] = useState<Session>(() => createSession(MAPS, START));
  const [dialogue, setDialogue] = useState<DialogueState>(null);
  const [npcShout, setNpcShout] = useState<{ npcId: NpcId; line: string; untilMs: number } | null>(null);

  const sessionRef = useRef<Session>(session);
  const trainRef = useRef<TrainState>(createTrainState(START.map, START.tile));
  const latestRef = useRef({ game, paused, onFrame, dialogue, npcShout });
  latestRef.current = { game, paused, onFrame, dialogue, npcShout };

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

  const chooseWhatsGoingOn = useCallback(() => {
    setDialogue((prev) => {
      if (!prev || prev.askedInfo) return prev;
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

  // Reset session, dialogue, train, and log on new run.
  useEffect(() => {
    const fresh = createSession(MAPS, START);
    sessionRef.current = fresh;
    trainRef.current = createTrainState(START.map, START.tile);
    setSession(fresh);
    setDialogue(null);
    setNpcShout(null);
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
  }, [runId]);

  // Clear held keys whenever paused or dialogue opens.
  useEffect(() => {
    if (paused || dialogue !== null) {
      heldRef.current = [];
      spaceRef.current = false;
      ePressedRef.current = false;
    }
  }, [paused, dialogue]);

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
        spaceRef.current = true;
        return;
      }

      if (e.code === "KeyE" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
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
  }, [chooseWhatsGoingOn, closeDialogue]);

  // Single rAF loop per runId.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dtMs = document.hidden ? 0 : Math.min(100, Math.max(0, now - last));
      last = now;

      const { game: g, paused: p, onFrame: cb, dialogue: dlg } = latestRef.current;

      if (!p && !dlg && !rohanTipShownRef.current) {
        rohanTipShownRef.current = true;
        setNpcShout({ npcId: "rohan", line: "talk to people, bro. they help.", untilMs: now + TIP_MS });
        rohanTipUntilRef.current = now + TIP_MS;
      }

      let ePressed = ePressedRef.current;
      ePressedRef.current = false;

      if (ePressed && !p && !dlg) {
        const npc = facedNpc(sessionRef.current, yesman ? VIEW_MAPS : MAPS);
        if (npc) {
          ePressed = false;
          // Bunty has one line and no questions: the dialogue opens on Leave.
          setDialogue({
            npcId: npc.id,
            line: greet(npc.id),
            askedInfo: npc.id === "bunty",
            selected: npc.id === "bunty" ? 1 : 0,
          });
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

      cb(res.dt, res.place, res.working, frameTaskId);
      raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [runId]);

  const { followers, extra: extraFollowers } = visibleFollowers(
    trainRef.current,
    game.lies,
    game.receipts,
  );

  const helpableNpcs = (["rohan", "meera", "chotu"] as const).filter((id) => canNpcHelp(game, id));

  return (
    <div className={styles.wrap} data-testid="over" data-map={session.mover.map} data-x={session.mover.tile.x} data-y={session.mover.tile.y} data-facing={session.mover.facing} data-work={session.work ?? ""} data-step={session.mover.stepping ? 1 : 0}>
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

      {dialogue && (
        <div className={styles.dialogue} role="dialog" aria-label={npcProfile(dialogue.npcId).name} data-testid="npc-dialogue">
          <div className={styles.dialogueSpeaker}>{npcProfile(dialogue.npcId).name}</div>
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

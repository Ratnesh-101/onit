"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import styles from "./BossFight.module.css";
import { createFight, resolveTruth, step, withCheckpoint } from "../../lib/boss/engine.ts";
import { ding, sfx } from "../../lib/boss/audio.ts";
import { lastWordsLine, stopVoice, voiceFrame } from "../../lib/boss/voice.ts";
import { MAX_ANSWER, judgeOffline } from "../../lib/boss/judge.ts";
import { autoInput } from "../../lib/boss/auto.ts";
import { statusLine } from "../../lib/boss/status.ts";
import { after, before, clearMemory, createCoach, placePrompt, press, view } from "../../lib/boss/coach.ts";
import type { Action, Coach, View } from "../../lib/boss/coach.ts";
import { draw, lessonBox, noteEvents, resetFightFx, setFinale } from "../../lib/boss/render.ts";
import { bossArtComplete, bossArtProgress, bossArtVisible, pauseArt, preloadBossArt, resumeArt } from "../../lib/boss/art.ts";
import { BOSS_GUARD_MS, isConfirmKey, useConfirm } from "../../lib/confirm.ts";
import { FLAGS } from "../../lib/flags.ts";
import { BOSS_FLAGS } from "../../lib/boss/flags.ts";
import { fightMood, setMood } from "../../lib/score.ts";
import PauseMenu from "../PauseMenu.tsx";
import { buildRows, canPauseFight } from "../../lib/settings.ts";
import { resumeAudio, setLoopMix } from "../../lib/boss/intro/loop.ts";
import { diamonds, musicMix, shownHp } from "../../lib/boss/twofx.ts";
import { BOSS, CHECKPOINT_TEXT, HZ, P, WEAPONS } from "../../lib/boss/contract.ts";
import type { Fight, FightSetup, Input, LieCase } from "../../lib/boss/contract.ts";

type Result = { won: boolean; hearts: number; seconds: number };
type TruthDone = { answer: string; ok: boolean; reason: string; offline: boolean };
type TourProps = { autopilot: boolean; onTruthDone: (r: TruthDone) => void };
type Props = {
  setup: FightSetup;
  onDone: (result: Result) => void;
  tour?: TourProps;
  onQuit?: () => void;
  tasks?: { done: number; total: number };
};
type Verdict = { ok: boolean; quote: string; reason: string; offline: boolean };
type Overlay = "none" | "truth" | "dead" | "win" | "card";
type WinStage = "kneel" | "ready" | "slashed" | "silence" | "drop";

const TRUTH_SECONDS = BOSS.truthSeconds;
const TOUR_TRUTH_SECONDS = 30;
// Autopilot's own answer in the story: its one lie is always about the report, which is at 0%.
const AUTO_ANSWER = "I haven't started the report, sir. It is at 0%.";
const AUTO_TYPE_MS = 2000;
const AUTO_PRESS_MS = 3000;
const STATUS_MS = 1000;
const JUDGE_TIMEOUT_MS = 9500; // longer than the server's 8.5 s provider chain
const RETRY_MS = 2000;
const PRESS_GUARD_MS = 300; // a key or tap meant for the screen before must not press a new button
const ART_HOLD_MS = 12000; // the fight starts by now, whatever is still downloading
const ART_RETRY_MS = 3000; // before the fight starts
const ART_HEAL_MS = [3000, 6000, 12000, 30000]; // during it
const STEP = 1 / HZ;
const BREAK_SEEN_KEY = "onit_boss_break"; // after the first time, the break between the bars is short

function breakSeen(): boolean {
  try {
    return !!localStorage.getItem(BREAK_SEEN_KEY);
  } catch {
    return false;
  }
}
const KEYCAP: Record<Action, string> = { left: "A", right: "D", down: "S", jump: "SPACE", slash: "J", dash: "K", chai: "E", other: "" };
const ACT_OF: Partial<Record<string, Action>> = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowDown: "down", KeyS: "down",
  Space: "jump", KeyW: "jump", ArrowUp: "jump", KeyJ: "slash", KeyX: "slash",
  KeyK: "dash", ShiftLeft: "dash", ShiftRight: "dash", KeyE: "chai",
};
// the keys read in onKey below
const CONTROLS = [
  { keys: ["A", "D", "←", "→"], label: "Move" },
  { keys: ["S", "↓"], label: "Duck" },
  { keys: ["W", "↑", "Space"], label: "Jump" },
  { keys: ["J", "X"], label: "Slash / Parry (time J on blue circle; also parries the final attack)" },
  { keys: ["K", "Shift"], label: "Dash" },
  { keys: ["E"], label: "Chai" },
  { keys: ["M"], label: "Mute all sound" },
  { keys: ["Esc", "P"], label: "Pause" },
];

// Puts the prompt by the player, inside what can be seen of the arena and off the boss, attacks and HUD.
function movePrompt(el: HTMLElement | null, f: Fight) {
  const fit = el?.parentElement;
  if (!el || !fit) return;
  const box = fit.getBoundingClientRect();
  const k = box.width / 960;
  const at = (x: number, y: number, w: number, h: number) => ({ x: x * k, y: y * k, w: w * k, h: h * k });
  const left = Math.max(0, -box.left);
  const top = Math.max(0, -box.top);
  const arena = { x: left, y: top, w: Math.min(box.width, window.innerWidth - box.left) - left, h: Math.min(box.height, window.innerHeight - box.top) - top };
  const p = f.player;
  const avoid = [
    at(f.boss.x - 95, f.boss.y - 335, 190, 335),
    at(14, 12, f.player.maxHearts * 34 + 14, 68), // hearts and chai
    at(744, 12, 204, 68), // strength, foresight, weapon
    at(244, 482, 472, 38), // his health
    ...f.hazards.filter((h) => h.warn <= 0 || h.kind !== "excuse").map((h) => {
      const r = lessonBox(h);
      return at(r.x, r.y, r.w, r.h);
    }),
  ];
  for (const other of document.querySelectorAll("[data-avoid]")) {
    const r = other.getBoundingClientRect();
    if (r.width) avoid.push({ x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height });
  }
  const spot = placePrompt(el.offsetWidth, el.offsetHeight, arena, at(p.x - P.w / 2 - 6, p.y - P.h - 14, P.w + 12, P.h + 14), avoid);
  el.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
  el.style.setProperty("--tail", `${Math.round(spot.tailAt)}px`);
  el.dataset.tail = spot.tail;
}

// "10" = first bar gone, second left; "" = a single bar.
function diamondKey(f: Fight | null): string {
  return (f && diamonds(f)?.map((gone) => (gone ? "1" : "0")).join("")) ?? "";
}

// +1 heart after 2 deaths, +2 max.
function bonusFor(deaths: number): number {
  return Math.min(2, Math.floor(deaths / 2));
}

function bossPhase(hp: number, maxHp: number): 1 | 2 | 3 {
  const frac = hp / maxHp;
  if (frac >= BOSS.notifyBelow) return 1;
  if (frac >= BOSS.replyAllBelow) return 2;
  return 3;
}

function mmss(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// POST /api/truth. Unsure (no ok:false) or down = the player wins the point.
async function askJudge(answer: string, lie: LieCase | null): Promise<Verdict> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), JUDGE_TIMEOUT_MS);
  pauseArt(); // the answer goes before background art
  try {
    const res = await fetch("/api/truth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answer, lie }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const data = (await res.json()) as Partial<Verdict>;
    return { ok: data.ok !== false, quote: data.quote ?? lie?.quote ?? "", reason: data.reason ?? "", offline: data.offline !== false };
  } catch {
    const off = judgeOffline(answer, lie);
    return { ok: off.ok !== false, quote: lie?.quote ?? "", reason: off.reason ?? "", offline: true };
  } finally {
    resumeArt();
    clearTimeout(timer);
  }
}

export default function BossFight({ setup, onDone, tour, onQuit, tasks }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fightRef = useRef<Fight | null>(null);
  if (fightRef.current === null) {
    let firstFight = false;
    let reducedMotion = false;
    if (typeof window !== "undefined") {
      reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
      try {
        if (!localStorage.getItem("onit_boss_seen")) {
          firstFight = true;
          localStorage.setItem("onit_boss_seen", "1");
        }
      } catch {
        // storage unavailable
      }
    }
    fightRef.current = createFight({
      ...setup,
      firstFight: setup.firstFight ?? firstFight,
      reducedMotion: setup.reducedMotion ?? reducedMotion,
      seenBreak: setup.seenBreak ?? (typeof window !== "undefined" && breakSeen()),
    });
  }

  const setupRef = useRef(setup);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const tourRef = useRef(tour);
  tourRef.current = tour;
  const submittedRef = useRef(""); // what the person actually sent in this truth break
  const tourDone = useRef(false);
  const tourTruth = useRef<TruthDone | null>(null); // an accepted truth, held until the ending has played
  const mainBtn = useRef<HTMLButtonElement | null>(null);
  const armedAt = useRef(Infinity); // when the tour's current main button became pressable
  const pressMainRef = useRef(() => {});
  const confirmOpen = useRef(false); // an overlay button owns Space/Enter/E
  const copyBtn = useRef<HTMLButtonElement | null>(null);
  const statusShown = useRef("");
  const statusAt = useRef(-STATUS_MS);

  const keys = useRef({ left: false, right: false, down: false, jumpHeld: false });
  const touch = useRef({ left: false, right: false, down: false, jumpHeld: false });
  const edges = useRef({ jump: false, slash: false, dash: false, chai: false });

  const lastMode = useRef<Fight["mode"] | null>(null);
  const lastPhase = useRef<1 | 2 | 3 | null>(null);
  const deaths = useRef(0);
  const bonus = useRef(setup.chaiBonus);
  const retryAt = useRef(0);
  const artReady = useRef(false); // the world waits until preloadBossArt settles
  const truthMs = useRef(0); // truth-break time left, counted in fixed steps (hidden tabs do not run it)
  const truthLeftShown = useRef(TRUTH_SECONDS);
  const truthOpenedAt = useRef(0);
  const verdictRef = useRef<Verdict | null>(null);
  const busyRef = useRef(false);
  const answerRef = useRef("");
  const playerTyped = useRef(false); // the player touched this truth box: autopilot leaves it alone
  const timers = useRef<number[]>([]);
  const winStageRef = useRef<WinStage>("kneel");
  const cardRef = useRef<{ hearts: number; seconds: number } | null>(null);

  const [overlay, setOverlay] = useState<Overlay>("none");
  const overlayRef = useRef<Overlay>("none");
  overlayRef.current = overlay;
  const [truthIdx, setTruthIdx] = useState(-1);
  const [truthLeft, setTruthLeft] = useState(TRUTH_SECONDS);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [deathNote, setDeathNote] = useState("");
  const coachRef = useRef<Coach | null>(null);
  const promptEl = useRef<HTMLDivElement | null>(null);
  const [prompt, setPrompt] = useState<(View & { shake: number }) | null>(null);
  const promptKey = useRef("");
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const [touchScreen, setTouchScreen] = useState(false);
  const [retryLeft, setRetryLeft] = useState(2);
  const [winStage, setWinStage] = useState<WinStage>("kneel");
  const [copied, setCopied] = useState(false);
  const [card, setCard] = useState<{ hearts: number; seconds: number } | null>(null);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(() => !bossArtProgress(setup.weapon).ready);
  const [loadPct, setLoadPct] = useState(0);
  const [portrait, setPortrait] = useState(false);
  const [rotateDismissed, setRotateDismissed] = useState(false);
  // the fight waits while the "turn your phone" prompt is up
  const rotatePrompt = useRef(false);
  rotatePrompt.current = BOSS_FLAGS.phoneLayout && portrait && !rotateDismissed;
  const [compact, setCompact] = useState(false);
  const compactRef = useRef(false);
  const [domHud, setDomHud] = useState(() => ({
    hearts: fightRef.current?.player.hearts ?? 3,
    maxHearts: fightRef.current?.player.maxHearts ?? 3,
    chai: fightRef.current?.player.chai ?? 0,
    bossHp: fightRef.current?.boss.hp ?? BOSS.baseHp,
    bossMax: fightRef.current?.boss.maxHp ?? BOSS.baseHp,
    bars: diamondKey(fightRef.current),
  }));
  const [finalAttack, setFinalAttack] = useState(false); // only J does anything
  const isTour = !!tour;
  const mainReady = isTour && ((overlay === "truth" && verdict !== null) || (overlay === "win" && winStage === "ready"));

  useEffect(() => {
    setTouchScreen(window.matchMedia("(pointer: coarse)").matches);
  }, []);

  function newCoach(): Coach {
    return createCoach(fightRef.current!, {
      story: !!tourRef.current,
      auto: !!tourRef.current?.autopilot,
      calm: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    });
  }

  function setPause(on: boolean) {
    keys.current = { left: false, right: false, down: false, jumpHeld: false };
    touch.current = { left: false, right: false, down: false, jumpHeld: false };
    edges.current = { jump: false, slash: false, dash: false, chai: false };
    pausedRef.current = on;
    setPaused(on);
  }

  // never during a truth break, a death, the kneel, the win card or loading
  function canOpen() {
    return canPauseFight({ mode: fightRef.current?.mode ?? "", overlay: overlayRef.current, loading: !artReady.current });
  }

  function replayTutorial() {
    clearMemory();
    coachRef.current = newCoach();
    setPause(false);
  }

  // A fresh press: during a lesson only the shown key gets through.
  function allow(act: Action): boolean {
    const c = coachRef.current;
    const f = fightRef.current;
    return !c || !f || f.mode !== "fight" || press(c, f, act);
  }

  // Browser checks only, on the ?boss=1 practice page: where things are on the canvas, and what time is doing.
  useEffect(() => {
    if (tourRef.current || new URLSearchParams(window.location.search).get("boss") !== "1") return;
    const rects = () => {
      const f = fightRef.current!;
      const box = canvasRef.current!.parentElement!.querySelector('[data-testid="arena"]')!.getBoundingClientRect();
      const k = box.width / 960;
      const at = (x: number, y: number, w: number, h: number) => ({ x: box.left + x * k, y: box.top + y * k, width: w * k, height: h * k });
      return {
        boss: at(f.boss.x - BOSS.w / 2, f.boss.y - BOSS.h, BOSS.w, BOSS.h),
        player: at(f.player.x - P.w / 2, f.player.y - P.h, P.w, P.h),
        hearts: at(17, 17, f.player.maxHearts * 34, 34),
        hazard: f.hazards.filter((h) => h.warn <= 0 || h.kind === "slam").map((h) => at(h.rect.x, h.rect.y, h.rect.w, h.rect.h)),
      };
    };
    const w = window as unknown as { __tutorialTest?: object };
    w.__tutorialTest = {
      getRects: rects,
      setPlayerPos(pos: "left" | "middle" | "right" | "near") {
        const f = fightRef.current!;
        f.player.x = { left: 40, middle: 480, right: 920, near: f.boss.x - 90 }[pos];
        if (pos === "near") f.player.face = 1;
        if (coachRef.current) coachRef.current.startX = f.player.x;
        if (coachRef.current?.active) coachRef.current.active.t = 0; // a moved player gets the full 4 seconds again
      },
      isSlowMo: () => (coachRef.current?.scale ?? 1) < 1,
      isPaused: () => pausedRef.current,
      getPlayerHp: () => fightRef.current!.player.hearts,
      getState: () => ({ lesson: coachRef.current?.active?.lesson ?? null, timeScale: coachRef.current?.scale ?? 1, paused: pausedRef.current }),
      // skips the move and slash-him prompts, so the next one is a slow-mo lesson
      knowBasics() {
        const c = coachRef.current;
        if (c) c.mem.done.move = c.mem.done.hit = true;
      },
    };
    return () => {
      delete w.__tutorialTest;
    };
  }, []);

  useEffect(() => {
    if (!BOSS_FLAGS.phoneLayout) return;
    const syncViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const isPhone = w <= 920 || window.matchMedia("(pointer: coarse)").matches;
      setPortrait(isPhone && h > w);
      const isCompact = w < 1024 || h < 600;
      compactRef.current = isCompact;
      setCompact(isCompact);
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    window.addEventListener("orientationchange", syncViewport);
    return () => {
      window.removeEventListener("resize", syncViewport);
      window.removeEventListener("orientationchange", syncViewport);
    };
  }, []);

  // Tour: each new main button takes focus and starts its own short guard.
  useEffect(() => {
    armedAt.current = mainReady ? performance.now() : Infinity;
    if (mainReady) mainBtn.current?.focus();
  }, [mainReady]);

  useEffect(() => {
    const later = (ms: number, fn: () => void) => {
      timers.current.push(window.setTimeout(fn, ms));
    };

    const onMode = (f: Fight, now: number) => {
      setMood(fightMood(f.mode)); // the song plays on through a death, a retry and a truth break
      if (f.mode === "truth") {
        keys.current = { left: false, right: false, down: false, jumpHeld: false };
        edges.current = { jump: false, slash: false, dash: false, chai: false };
        truthOpenedAt.current = performance.now();
        const seconds = tourRef.current ? TOUR_TRUTH_SECONDS : TRUTH_SECONDS;
        truthMs.current = seconds * 1000;
        truthLeftShown.current = seconds;
        setTruthIdx(f.truthIndex);
        setTruthLeft(seconds);
        submittedRef.current = "";
        answerRef.current = "";
        playerTyped.current = false;
        setAnswer("");
        verdictRef.current = null;
        setVerdict(null);
        busyRef.current = false;
        setBusy(false);
        setOverlay("truth");
      } else if (f.mode === "won") {
        setFinale("kneel");
        winStageRef.current = "kneel";
        setWinStage("kneel");
        setOverlay("win");
        later(1500, () => {
          winStageRef.current = "ready";
          setWinStage("ready");
        });
      } else if (f.mode === "dead") {
        deaths.current += 1;
        const next = bonusFor(deaths.current);
        const cpNote = BOSS_FLAGS.checkpoints && f.boss.truthDone > 0 ? CHECKPOINT_TEXT : "";
        const chaiNote = next > bonus.current ? "Rohan slides in a chai. +1 heart." : "";
        setDeathNote([cpNote, chaiNote].filter(Boolean).join(" "));
        bonus.current = next;
        retryAt.current = now + RETRY_MS;
        setRetryLeft(2);
        setOverlay("dead");
      } else {
        // back from a truth break: nothing held or buffered may fire as the fight resumes
        keys.current = { left: false, right: false, down: false, jumpHeld: false };
        edges.current = { jump: false, slash: false, dash: false, chai: false };
        setOverlay("none");
      }
    };

    const onKey = (e: KeyboardEvent, down: boolean) => {
      const target = e.target as HTMLElement | null;
      // keyup still goes through, so a key released while typing is not left held
      if (down && target && ((target.tagName === "INPUT" && (target as HTMLInputElement).type !== "range") || target.tagName === "TEXTAREA")) return;
      // the confirm hook handles these; they must not also jump or drink when the fight resumes
      if (down && confirmOpen.current && isConfirmKey(e)) return;
      // tour: Space and Enter press the main button, focused or not; keyup is stopped too, so it cannot click twice
      const mode = fightRef.current?.mode;
      if (
        !FLAGS.confirmEverywhere &&
        tourRef.current &&
        (e.code === "Space" || e.key === "Enter") &&
        ((mode === "truth" && verdictRef.current) || (mode === "won" && !cardRef.current))
      ) {
        keys.current.jumpHeld = false;
        e.preventDefault();
        if (down && !e.repeat) pressMainRef.current();
        return;
      }
      // a focused button (truth "say it") keeps Space, so the keyboard can press it
      if (e.code === "Space" && target?.tagName === "BUTTON" && (tourRef.current || FLAGS.confirmEverywhere) && fightRef.current?.mode === "truth") {
        keys.current.jumpHeld = false;
        return;
      }
      // the pause menu takes every keydown while it is up, and closes itself
      if (pausedRef.current) return;
      if (down && !e.repeat && (e.code === "Escape" || e.code === "KeyP") && canOpen()) {
        e.preventDefault();
        setPause(true);
        return;
      }
      const k = keys.current;
      const ed = edges.current;
      let handled = true;
      // any other key is a wrong key too; browser shortcuts are left alone
      const act = ACT_OF[e.code] ?? (e.ctrlKey || e.metaKey || e.altKey || /^(F\d|Tab)/.test(e.code) ? undefined : "other");
      if (down && !e.repeat && act && mode === "fight" && !allow(act)) {
        e.preventDefault();
        return;
      }
      switch (e.code) {
        case "ArrowLeft":
        case "KeyA":
          k.left = down;
          break;
        case "ArrowRight":
        case "KeyD":
          k.right = down;
          break;
        case "ArrowDown":
        case "KeyS":
          k.down = down;
          break;
        case "Space":
        case "KeyW":
        case "ArrowUp":
          k.jumpHeld = down;
          if (down && !e.repeat) ed.jump = true;
          break;
        case "KeyJ":
        case "KeyX":
          if (down && !e.repeat) ed.slash = true;
          break;
        case "KeyK":
        case "ShiftLeft":
        case "ShiftRight":
          if (down && !e.repeat) ed.dash = true;
          break;
        case "KeyE":
          if (down && !e.repeat) ed.chai = true;
          break;
        default:
          handled = false;
      }
      if (handled) e.preventDefault();
    };
    const down = (e: KeyboardEvent) => onKey(e, true);
    const up = (e: KeyboardEvent) => onKey(e, false);
    const blur = () => {
      keys.current = { left: false, right: false, down: false, jumpHeld: false };
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    // iPhone: sound stays locked until a gesture, and the intro may have had none
    const gestures = ["touchend", "pointerup", "keydown"] as const;
    for (const type of gestures) window.addEventListener(type, resumeAudio, true);

    // `real` is this step's share of wall-clock time: the tutorial's 4 seconds stay 4 seconds on a slow machine
    const tick = (now: number, real: number) => {
      const f = fightRef.current;
      if (!f) return;
      const k = keys.current;
      const t = touch.current;
      const ed = edges.current;
      const c = (coachRef.current ??= newCoach());
      c.auto = !!tourRef.current?.autopilot;
      // during a lesson the hero stands still until the right key
      const waiting = !!c.active && !c.auto && !c.calm;
      const help = c.assist;
      const manual: Input = waiting
        ? { left: false, right: false, down: false, jump: false, jumpHeld: false, slash: false, dash: false, chai: false }
        : {
            left: k.left || t.left || !!help?.left,
            right: k.right || t.right || !!help?.right,
            down: k.down || t.down || !!help?.down,
            jump: ed.jump,
            jumpHeld: k.jumpHeld || t.jumpHeld || !!help?.jumpHeld,
            slash: ed.slash,
            dash: ed.dash,
            chai: ed.chai,
          };
      ed.jump = ed.slash = ed.dash = ed.chai = false;
      before(c, f);
      step(f, c.auto && f.mode === "fight" ? autoInput(f) : manual, STEP * c.scale);
      after(c, f, real);
      if (c.ding) {
        c.ding = false;
        ding();
      }
      const shown = view(c, f);
      const key = shown ? `${shown.ok}:${shown.label}:${shown.acts.join()}:${c.shake}` : "";
      if (key !== promptKey.current) {
        promptKey.current = key;
        setPrompt(shown && { ...shown, shake: c.shake });
      }

      if (FLAGS.BOSS_VOICE) voiceFrame(f, verdictRef.current);

      if (f.events.length) {
        for (const ev of f.events) sfx(ev);
        noteEvents(f.events, f);
        for (const ev of f.events) {
          if (ev.type !== "beat" || ev.beat !== "resume") continue;
          try {
            localStorage.setItem(BREAK_SEEN_KEY, "1");
          } catch {
            // storage unavailable
          }
          setupRef.current = { ...setupRef.current, seenBreak: true };
        }
        f.events.length = 0;
      }

      if (f.mode === "fight" || f.mode === "truth") {
        const m = musicMix(f);
        setLoopMix(m.level, m.rate);
      }
      setFinalAttack(!!f.ult); // React skips an unchanged value

      if (f.mode !== lastMode.current) {
        lastMode.current = f.mode;
        onMode(f, now);
      }

      if (f.mode === "truth" && !verdictRef.current) {
        truthMs.current -= STEP * 1000;
        const left = Math.max(0, Math.ceil(truthMs.current / 1000));
        if (left !== truthLeftShown.current) {
          truthLeftShown.current = left;
          setTruthLeft(left);
        }
        // time is up with no answer: an excuse
        if (truthMs.current <= 0 && !verdictRef.current && !busyRef.current) {
          const v = { ok: false, quote: "", reason: "Time's up. That's an excuse.", offline: true };
          verdictRef.current = v;
          setVerdict(v);
        }
      }

      // the readable boss: changed text only, at most once a second
      if (now - statusAt.current >= STATUS_MS) {
        const line = statusLine(f);
        if (line !== statusShown.current) {
          statusShown.current = line;
          statusAt.current = now;
          setStatus(line);
        }
      }

      if (compactRef.current) {
        setDomHud((prev) =>
          prev.hearts === f.player.hearts &&
          prev.maxHearts === f.player.maxHearts &&
          prev.chai === f.player.chai &&
          prev.bossHp === Math.ceil(shownHp(f)) &&
          prev.bossMax === f.boss.maxHp &&
          prev.bars === diamondKey(f)
            ? prev
            : {
                hearts: f.player.hearts,
                maxHearts: f.player.maxHearts,
                chai: f.player.chai,
                bossHp: Math.ceil(shownHp(f)),
                bossMax: f.boss.maxHp,
                bars: diamondKey(f),
              },
        );
      }

      if (f.mode === "dead" && now >= retryAt.current) {
        const b = bonusFor(deaths.current);
        resetFightFx();
        const nextSetup = withCheckpoint(setupRef.current, f.boss);
        setupRef.current = nextSetup;
        fightRef.current = createFight({ ...nextSetup, chaiBonus: b, deaths: deaths.current, firstFight: false, reducedMotion: f.setup.reducedMotion });
        coachRef.current = newCoach();
        bonus.current = b;
        lastMode.current = null;
        setDeathNote("");
      }
    };

    resetFightFx();
    setMood("boss"); // the film's loop is the fight music; heard once the browser allows audio
    artReady.current = false;
    let gone = false;
    const begin = () => {
      if (gone || artReady.current) return;
      edges.current = { jump: false, slash: false, dash: false, chai: false };
      artReady.current = true;
      setLoading(false);
    };
    const preload = () => preloadBossArt(setupRef.current.weapon);
    if (FLAGS.priorityArt) {
      // Starts when the art is in, or at 12 s with plain shapes. Missing art is asked for again until it arrives.
      later(ART_HOLD_MS, begin);
      resumeArt(); // a pause left over from the screen before must not hold the fight
      let heals = 0;
      const load = () => {
        void preload().catch((e) => console.warn("boss art unavailable", e)).then(() => {
          if (gone) return;
          if (bossArtVisible()) begin();
          if (bossArtComplete()) return;
          later(artReady.current ? ART_HEAL_MS[Math.min(heals++, ART_HEAL_MS.length - 1)] : ART_RETRY_MS, load);
        });
      };
      load();
    } else {
      // one retry if the manifest fails, then fight with whatever can be drawn
      void preload().catch(preload).catch((e) => console.warn("boss art unavailable", e)).then(begin);
    }
    const canvas = canvasRef.current;
    let raf = 0;
    let last = -1;
    let acc = 0;
    let drawFailed = false;
    const loop = (ms: number) => {
      raf = requestAnimationFrame(loop); // first, so an error below cannot end the loop
      // The world waits for the art: nothing may hurt a player who cannot see it yet.
      if (artReady.current && pausedRef.current && !rotatePrompt.current) {
        last = -1;
        return;
      }
      if (!artReady.current || rotatePrompt.current) {
        const p = bossArtProgress(setupRef.current.weapon);
        setLoadPct(p.total ? Math.floor((p.loaded / p.total) * 100) : 0);
        last = -1;
        return;
      }
      if (last < 0) last = ms;
      const wall = Math.min(500, ms - last) / 1000; // capped, so a hidden tab costs at most half a second
      acc += Math.min(250, ms - last) / 1000;
      last = ms;
      const share = wall / Math.max(1, Math.min(6, Math.floor(acc / STEP)));
      let n = 0;
      const now = performance.now();
      while (acc >= STEP && n < 6) {
        tick(now, share);
        acc -= STEP;
        n++;
      }
      if (n === 6) acc = 0;
      const f = fightRef.current;
      const ctx = canvas?.getContext("2d");
      if (ctx && f && artReady.current) {
        try {
          const c = coachRef.current;
          const lesson = c?.active && !c.auto && !c.calm ? { id: c.active.id, dim: Math.min(1, 1 - c.scale) } : undefined;
          draw(ctx, f, ms / 1000, { compact: compactRef.current, lesson });
          movePrompt(promptEl.current, f);
        } catch (e) {
          // one bad frame must not stop the loop: undo half-finished canvas state and go on
          for (let i = 0; i < 8; i++) ctx.restore();
          if (!drawFailed) console.warn("boss frame", e);
          drawFailed = true;
        }
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      for (const type of gestures) window.removeEventListener(type, resumeAudio, true);
      timers.current.forEach((id) => window.clearTimeout(id));
      timers.current = [];
      if (FLAGS.BOSS_VOICE && lastMode.current !== "won") stopVoice(); // his last words may finish over the next screen
    };
  }, []);

  // ---- truth break ----
  function submitTruth() {
    const f = fightRef.current;
    if (!f || f.mode !== "truth" || busyRef.current || verdictRef.current) return;
    const text = answerRef.current.trim();
    if (!text) return;
    if (f.truthIndex < 0) {
      // no lies left: he asks for one more favour, a "no"
      if (!/^no\b/i.test(text)) return;
      submittedRef.current = text;
      verdictRef.current = { ok: true, quote: "", reason: "", offline: true };
      setVerdict(verdictRef.current);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    submittedRef.current = text;
    const lie = setupRef.current.lies[f.truthIndex] ?? null;
    void askJudge(text, lie).then((v) => {
      busyRef.current = false;
      setBusy(false);
      const cur = fightRef.current;
      if (cur && cur.mode === "truth" && !verdictRef.current) {
        verdictRef.current = v;
        setVerdict(v);
      }
    });
  }

  function continueTruth() {
    const f = fightRef.current;
    const v = verdictRef.current;
    if (!f || !v) return;
    const t = tourRef.current;
    if (t) {
      if (tourDone.current) return;
      tourDone.current = true;
      const result = { answer: submittedRef.current, ok: v.ok, reason: v.reason, offline: v.offline };
      if (v.ok) {
        // the truth beats him: play the real ending, then hand over (see pressHonestly)
        tourTruth.current = result;
        f.boss.hp = 0;
        resolveTruth(f, true);
      } else {
        // the fight stays paused and the parent takes over
        t.onTruthDone(result);
      }
      return;
    }
    resolveTruth(f, v.ok);
    verdictRef.current = null;
    setVerdict(null);
    answerRef.current = "";
    setAnswer("");
  }

  // ---- win sequence ----
  function pressHonestly() {
    if (winStageRef.current !== "ready") return;
    winStageRef.current = "slashed";
    setWinStage("slashed");
    setFinale("slash");
    lastWordsLine();
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
    at(400, () => {
      setFinale("silence");
      winStageRef.current = "silence";
      setWinStage("silence");
    });
    at(1600, () => {
      setFinale("drop");
      winStageRef.current = "drop";
      setWinStage("drop");
    });
    at(2600, () => {
      const f = fightRef.current;
      if (!f) return;
      if (tourRef.current && tourTruth.current) {
        const result = tourTruth.current;
        tourTruth.current = null;
        tourRef.current.onTruthDone(result);
        return;
      }
      const c = { hearts: f.player.hearts, seconds: f.time };
      cardRef.current = c;
      setCard(c);
      setMood("recap");
      setOverlay("card");
    });
  }

  function finish() {
    const c = cardRef.current;
    if (c) onDoneRef.current({ won: true, hearts: c.hearts, seconds: c.seconds });
  }

  // Tour only: Space, Enter and tap all come through here.
  function pressMain() {
    if (performance.now() - armedAt.current < PRESS_GUARD_MS || armedAt.current === Infinity) return;
    if (fightRef.current?.mode === "truth") continueTruth();
    else pressHonestly();
  }
  pressMainRef.current = pressMain;

  function copyResult() {
    const f = fightRef.current;
    if (!f) return;
    const text = `THE YES-MAN: ${WEAPONS[setup.weapon].name}, ${f.player.hearts} hearts, ${mmss(f.time)}, ${setup.lies.length} lies`;
    void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => setCopied(false));
  }

  // ---- tour autopilot ----
  // One pending step at a time; turning autopilot off, or the screen changing, cancels it.
  const auto = !!tour?.autopilot;
  // type the truth, then say it
  useEffect(() => {
    if (!auto || overlay !== "truth" || verdict || busy || playerTyped.current) return;
    const mine = truthIdx >= 0 ? AUTO_ANSWER : "no";
    const timer = window.setTimeout(() => {
      if (playerTyped.current) return;
      if (answerRef.current === mine) return submitTruth();
      answerRef.current = mine;
      setAnswer(mine);
    }, AUTO_TYPE_MS);
    return () => window.clearTimeout(timer);
  }, [auto, overlay, verdict, busy, answer, truthIdx]);
  // "see the story" and "honestly, I can't"
  useEffect(() => {
    if (!auto || !mainReady) return;
    const timer = window.setTimeout(() => pressMainRef.current(), AUTO_PRESS_MS);
    return () => window.clearTimeout(timer);
  }, [auto, mainReady, overlay]);
  // an upright phone holds the fight behind the "turn your phone" prompt
  useEffect(() => {
    if (!auto || !portrait || rotateDismissed) return;
    const timer = window.setTimeout(() => setRotateDismissed(true), AUTO_PRESS_MS);
    return () => window.clearTimeout(timer);
  }, [auto, portrait, rotateDismissed]);

  // ---- Space / Enter on the overlay buttons ----
  const confirmTarget = !FLAGS.confirmEverywhere
    ? null
    : overlay === "truth" && verdict
      ? "truth"
      : overlay === "win" && winStage === "ready"
        ? "win"
        : overlay === "card"
          ? "card"
          : null;
  confirmOpen.current = confirmTarget !== null;
  useConfirm(
    () => {
      if (confirmTarget === "card") {
        if (document.activeElement === copyBtn.current) copyResult(); // tabbed to "copy"
        else finish();
      } else if (tour) pressMain();
      else if (confirmTarget === "truth") continueTruth();
      else pressHonestly();
    },
    { enabled: confirmTarget !== null, guardMs: BOSS_GUARD_MS, screenKey: confirmTarget ?? "" },
  );

  // ---- touch ----
  const holdBtn = (k: "left" | "right" | "down" | "jumpHeld", on: boolean) => {
    if (on && k !== "jumpHeld" && !allow(k)) return;
    touch.current[k] = on;
  };
  const tapBtn = (k: "jump" | "slash" | "dash" | "chai") => {
    if (!allow(k)) return;
    edges.current[k] = true;
  };
  const showPrompt = prompt && overlay === "none" && !loading && !paused && !(BOSS_FLAGS.phoneLayout && portrait && !rotateDismissed);
  // touch screens have the buttons themselves: the right one pulses, no keycap
  const keyClass = (act: Action) => (showPrompt && touchScreen && prompt.acts.includes(act) ? `${styles.key} ${styles.pulse}` : styles.key);
  const btnProps = (onDownFn: () => void, onUpFn: () => void) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      e.preventDefault();
      onDownFn();
    },
    onPointerUp: onUpFn,
    onPointerLeave: onUpFn,
    onPointerCancel: onUpFn,
  });

  const f = fightRef.current;
  const lie = truthIdx >= 0 ? setup.lies[truthIdx] : null;
  const finalCard = card ?? cardRef.current;

  return (
    <div className={styles.root}>
      <div className={styles.stage}>
        <canvas ref={canvasRef} width={1920} height={1080} className={styles.canvas} />

        <div className={styles.fit} data-testid="arena">
          {showPrompt && (prompt.ok || !touchScreen) && (
            <div
              key={prompt.shake}
              ref={(el) => {
                promptEl.current = el;
                if (el && fightRef.current) movePrompt(el, fightRef.current);
              }}
              className={[styles.prompt, prompt.ok ? styles.done : "", prompt.shake && !prompt.ok ? styles.shake : ""].join(" ")}
              data-testid="keycap"
              data-key={prompt.ok ? undefined : KEYCAP[prompt.acts[0]].toLowerCase()}
              data-lesson={prompt.lesson ?? undefined}
              data-state={prompt.ok ? "success" : prompt.shake ? "shake" : "prompt"}
              aria-live="polite"
            >
              {prompt.ok ? (
                <span aria-label="done" data-testid="tick">✓</span>
              ) : (
                <>
                  {prompt.acts.map((a) => (
                    <kbd key={a} className={styles.cap}>{KEYCAP[a]}</kbd>
                  ))}
                  <span>{prompt.label}</span>
                </>
              )}
              <i aria-hidden="true" />
            </div>
          )}
          {overlay === "none" && !loading && !paused && (
            <button
              type="button"
              className={styles.settings}
              data-avoid
              onClick={(e) => {
                e.currentTarget.blur();
                if (canOpen()) setPause(true);
              }}
            >
              Settings
            </button>
          )}
        </div>

        {loading && (
          <div className={styles.overlay} data-testid="boss-loading">
            <p className={styles.loading}>He heard you. Loading... {loadPct}%</p>
            <progress className={styles.loadBar} max={100} value={loadPct} aria-label="Loading the fight" />
          </div>
        )}
        {BOSS_FLAGS.phoneLayout && compact && !loading && (
          <div className={styles.phoneHud} data-testid="phone-hud" data-avoid>
            <span>♥ {domHud.hearts}/{domHud.maxHearts} · chai {domHud.chai}</span>
            <span>
              THE YES-MAN{" "}
              {domHud.bars && <span aria-hidden="true">{[...domHud.bars].map((gone) => (gone === "1" ? "◇" : "◆")).join("")} </span>}
              {Math.ceil(domHud.bossHp)}/{domHud.bossMax}
            </span>
          </div>
        )}

        {BOSS_FLAGS.phoneLayout && portrait && !rotateDismissed && (
          <div className={styles.rotateOverlay} data-testid="rotate-overlay">
            <div className={styles.panel}>
              <p className={styles.rotateText}>Turn your phone sideways for the fight</p>
              <button
                type="button"
                className={styles.rotateAnyway}
                onClick={() => setRotateDismissed(true)}
              >
                play anyway
              </button>
            </div>
          </div>
        )}

        {overlay === "truth" && (
          <div className={styles.overlay}>
            <div className={styles.panel}>
              <p className={styles.title}>TRUTH BREAK · {truthLeft}s</p>
              {lie ? (
                <>
                  <p className={styles.text}>You said &ldquo;{lie.quote}&rdquo;</p>
                  <p className={styles.text}>{lie.question}</p>
                  <p className={styles.dim}>logged: {lie.fact}</p>
                </>
              ) : (
                <p className={styles.text}>One more favour. Type a no.</p>
              )}
              {verdict ? (
                <>
                  <p className={styles.text}>
                    {tour
                      ? verdict.ok ? "True." : "Excuse."
                      : f?.boss.phase === "down"
                        ? verdict.ok ? "True. He comes back weaker." : `Excuse. He comes back whole. ${verdict.reason}`
                        : verdict.ok
                        ? "True. 8 damage. The quote shatters."
                        : `Excuse. He heals 4. ${verdict.reason}`}
                  </p>
                  {tour && (
                    <p className={styles.text}>
                      {verdict.offline ? "offline" : "AI"}: {verdict.reason || "no reason given"}
                    </p>
                  )}
                  {!tour && verdict.ok && verdict.quote && <p className={styles.dim}>&ldquo;{verdict.quote}&rdquo;</p>}
                  <div className={styles.btnRow}>
                    <button
                      className={styles.btn}
                      ref={mainBtn}
                      onClick={tour ? pressMain : continueTruth}
                    >
                      {tour ? "see the story" : "continue"}
                    </button>
                  </div>
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitTruth();
                  }}
                >
                  <input
                    className={styles.input}
                    maxLength={MAX_ANSWER}
                    autoFocus
                    value={answer}
                    disabled={busy}
                    placeholder={lie ? "type the truth" : "no"}
                    onKeyDown={(e) => {
                      // swallow stray fight keys (a last J from slashing) as the box opens
                      const typing = e.key.length === 1 || e.key === "Backspace" || e.key === "Delete";
                      if (typing && performance.now() - truthOpenedAt.current < 300) e.preventDefault();
                    }}
                    onChange={(e) => {
                      playerTyped.current = true;
                      answerRef.current = e.target.value;
                      setAnswer(e.target.value);
                    }}
                  />
                  <div className={styles.btnRow}>
                    <button className={styles.btn} type="submit" disabled={busy || answer.trim() === ""}>
                      {busy ? "checking…" : "say it"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {overlay === "dead" && (
          <div className={styles.overlay}>
            <div className={styles.bubble}>on it 👍</div>
            {deathNote && <p className={styles.text}>{deathNote}</p>}
            <p className={styles.dim}>retry in {retryLeft}</p>
          </div>
        )}

        {overlay === "win" && (winStage === "kneel" || winStage === "ready") && (
          <div className={styles.overlay}>
            <div className={styles.panel}>
              <p className={styles.text}>He kneels.</p>
              <p className={styles.bubble}>They&apos;ll be disappointed.</p>
              <div className={styles.btnRow}>
                <button
                  className={styles.btn}
                  ref={mainBtn}
                  disabled={winStage !== "ready"}
                  onClick={tour ? pressMain : pressHonestly}
                >
                  honestly, I can&apos;t
                </button>
              </div>
            </div>
          </div>
        )}

        {overlay === "card" && finalCard && f && (
          <div className={styles.overlay}>
            <div className={styles.card}>
              <p className={styles.title}>YOU WON</p>
              <div className={styles.stat}>
                <span>weapon</span>
                <span className={styles.weapon} style={{ color: WEAPONS[setup.weapon].color }}>
                  {WEAPONS[setup.weapon].name}
                </span>
              </div>
              <div className={styles.stat}>
                <span>hearts left</span>
                <span>{finalCard.hearts}</span>
              </div>
              <div className={styles.stat}>
                <span>time</span>
                <span>{mmss(finalCard.seconds)}</span>
              </div>
              <div className={styles.stat}>
                <span>lies</span>
                <span>{setup.lies.length}</span>
              </div>
              <div className={styles.btnRow}>
                <button className={styles.btn} ref={copyBtn} onClick={copyResult}>
                  {copied ? "copied" : "copy"}
                </button>
                <button className={styles.btn} onClick={finish}>
                  continue
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <p className={styles.status} role="status">
        {status}
      </p>

      <div className={finalAttack ? `${styles.touch} ${styles.onlySlash}` : styles.touch} hidden={paused}>
        <div className={styles.touchLeft}>
          <button data-avoid className={keyClass("left")} {...btnProps(() => holdBtn("left", true), () => holdBtn("left", false))}>
            ←
          </button>
          <button data-avoid className={keyClass("right")} {...btnProps(() => holdBtn("right", true), () => holdBtn("right", false))}>
            →
          </button>
          <button data-avoid className={keyClass("down")} {...btnProps(() => holdBtn("down", true), () => holdBtn("down", false))}>
            ↓ duck
          </button>
        </div>
        <div className={styles.touchRight}>
          <button
            data-avoid
            className={keyClass("jump")}
            {...btnProps(
              () => {
                tapBtn("jump");
                holdBtn("jumpHeld", true);
              },
              () => holdBtn("jumpHeld", false),
            )}
          >
            jump
          </button>
          <button data-avoid className={keyClass("slash")} data-slash="" {...btnProps(() => tapBtn("slash"), () => undefined)}>
            slash
          </button>
          <button data-avoid className={keyClass("dash")} {...btnProps(() => tapBtn("dash"), () => undefined)}>
            dash
          </button>
          <button data-avoid className={keyClass("chai")} {...btnProps(() => tapBtn("chai"), () => undefined)}>
            chai
          </button>
        </div>
      </div>

      {paused && (
        <PauseMenu
          screen="boss"
          rows={buildRows(setup.stats, setup.weapon, tasks, bonus.current)}
          controls={CONTROLS}
          onResume={() => setPause(false)}
          onReplayTutorial={replayTutorial}
          onQuit={onQuit ?? (() => window.location.assign("/"))}
        />
      )}
    </div>
  );
}

"use client";

// Film (public/boss/film/intro.mp4), forging scene, title film, then the loop. Esc / Skip moves one step on.
import { useEffect, useRef, useState } from "react";
import { BOSS_GUARD_MS, useConfirm } from "../../confirm.ts";
import { FLAGS } from "../../flags.ts";
import type { FightSetup, Pips } from "../contract.ts";
import { preloadBossArt } from "../art.ts";
import { forgeNote } from "../audio.ts";
import { VOICE_TEXT, fightClipIds, loadClip, pickIntroLine, playClip, preloadVoice, stopVoice } from "../voice.ts";
import { duck, getVolume, onMuteChange, setMood, stop } from "../../score.ts";
import { isMuted } from "../../sound.ts";
import {
  FLY, LATE, LAUGH, VOICE_FADE_DOWN, VOICE_FADE_LEVEL, VOICE_FADE_UP, fadeLevel, forgePlan, reactionTimes, truthSub,
} from "./film.ts";
import { drawForge, drawSubtitle } from "./draw.ts";
import { loadLoop, resumeAudio } from "./loop.ts";
import { createIntroAudio } from "./sfx.ts";
import styles from "./Intro.module.css";

type Props = {
  setup: FightSetup;
  tasks: { title: string; done: boolean }[];
  food: Pips;
  strength: Pips;
  lies: number;
  short?: boolean;
  onDone(): void;
};

type Step = "film" | "forge" | "title" | "done";

const SHORT_TITLE = 2; // seconds of the title film on a retry
const WAIT_NOTE = 0.7; // after this long without a moving picture, say so instead of showing black
const STALL = 4; // a film that does not move for this long is skipped

export default function Intro(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const filmRef = useRef<HTMLVideoElement>(null);
  const titleRef = useRef<HTMLVideoElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const skip = useRef<() => void>(() => {});
  // A new step is a new screen: the guard starts again and a held key must be released.
  const [screen, setScreen] = useState(0);
  useConfirm(() => skip.current(), { enabled: FLAGS.confirmEverywhere, guardMs: BOSS_GUARD_MS, screenKey: screen });

  useEffect(() => {
    const c = canvasRef.current?.getContext("2d");
    const film = filmRef.current!;
    const title = titleRef.current!;
    const { setup, tasks, food, strength, lies, short } = latest.current;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const foresight = setup.stats.focus;
    const plan = forgePlan(tasks, strength, foresight);
    const subs = [LATE, truthSub(food, strength, foresight, lies)];
    const audio = createIntroAudio();
    const laughId = LAUGH[setup.weapon] ? `laugh-${setup.weapon}` : null;
    const lineId = short ? "" : pickIntroLine(setup.weapon, lies);
    const seconds = new Map<string, number>();
    const length = (id: string) => seconds.get(id) ?? Math.max(1.2, (VOICE_TEXT[id]?.length ?? 0) * 0.07);

    try {
      stopVoice();
      stop(); // the films carry their own sound
    } catch {
      // music is optional
    }
    preloadBossArt(setup.weapon).catch(() => {});
    loadLoop();
    // intro clips first, fight clips after
    const clips = short ? [] : [...(laughId ? [laughId] : []), lineId, ...subs.map((s) => s.voice)];
    for (const id of clips)
      void loadClip(id).then((buf) => {
        if (buf) seconds.set(id, buf.duration);
      });
    void preloadVoice([...clips, ...fightClipIds()]);

    let step: Step = "film";
    let dead = false;
    let raf = 0;
    let clock = 0; // seconds in this step
    let still = 0; // seconds the current film has not moved
    let seen = -1;
    let noted = false; // "Loading..." is on the canvas
    let last = performance.now();
    let cut = () => {};
    // in playing order; `at` is read on every check, so a clip that loads late moves its cues
    let cues: { at(): number; run(): void }[] = [];
    const spoken = new Set<string>();
    const say = (id: string, onMissing?: () => void) => {
      cut();
      cut = playClip(id, onMissing);
    };
    // the reaction shot, with the clip lengths known so far
    const times = () => reactionTimes(setup.weapon, plan.reactAt, length(lineId), laughId ? length(laughId) : 0);
    const reaction = () => ({ lineAt: times().lineAt, caption: FLAGS.BOSS_VOICE ? (VOICE_TEXT[lineId] ?? "") : "" });
    const synthLaugh = () => {
      const stop = audio.laugh();
      const clip = cut;
      cut = () => {
        clip();
        stop();
      };
    };

    // Play with sound, else muted, else move on.
    const play = (video: HTMLVideoElement, src: string, mine: Step) => {
      video.src = src;
      video.muted = isMuted();
      video.volume = getVolume("master") * Math.max(getVolume("music"), getVolume("effects")); // speech and music in one track; ignored on iPhone
      video.style.visibility = "visible";
      video.play().catch(() => {
        if (dead || step !== mine) return;
        video.muted = true;
        video.play().catch(() => {
          if (!dead && step === mine) advance();
        });
      });
    };

    const hide = (video: HTMLVideoElement) => {
      video.volume = 1;
      video.pause();
      video.style.visibility = "hidden";
    };

    const enter = (next: Step) => {
      step = next;
      setScreen((n) => n + 1);
      clock = 0;
      still = 0;
      seen = -1;
      cut();
      duck(false, "intro");
      c?.clearRect(0, 0, 960, 540);
      if (next === "film") play(film, "/boss/film/intro.mp4", "film");
      else if (next === "forge") {
        hide(film);
        if (c) drawForge(c, 0, plan, setup.weapon, calm);
        cues = [
          // finished tasks ring, one rising note each; missed ones stay silent
          ...plan.items.filter((i) => i.done).map((i) => ({ at: () => i.at + FLY, run: () => forgeNote(i.note) })),
          { at: () => plan.slamAt, run: () => audio.play("slam") },
          // the slam rings out, then everything but the voice drops
          { at: () => plan.reactAt - VOICE_FADE_DOWN, run: () => duck(true, "intro") },
          ...(laughId ? [{ at: () => plan.reactAt, run: () => say(laughId, synthLaugh) }] : []),
          { at: () => times().lineAt, run: () => say(lineId) },
          { at: () => times().end - 0.2, run: () => duck(false, "intro") },
        ];
      } else if (next === "title") {
        hide(film);
        play(title, "/boss/film/title.mp4", "title");
      } else {
        dead = true;
        cancelAnimationFrame(raf);
        hide(title);
        setMood("boss"); // the same beat as the end of the title film
        latest.current.onDone();
      }
    };

    const advance = () => {
      if (dead) return;
      enter(step === "film" ? "forge" : step === "forge" ? "title" : "done");
    };
    skip.current = () => {
      resumeAudio();
      advance();
    };

    film.onended = () => step === "film" && advance();
    title.onended = () => step === "title" && advance();

    const frame = (now: number) => {
      try {
        paint(now);
      } catch (e) {
        console.warn("intro frame", e); // one bad frame must not stop the sequence on black
      }
      if (!dead) raf = requestAnimationFrame(frame);
    };
    const paint = (now: number) => {
      // a hidden tab pauses the sequence instead of jumping through it
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      clock += dt;
      if (isMuted()) cut(); // muted: silent at once, subtitles stay
      if (step === "forge") {
        while (cues.length && cues[0].at() <= clock) cues.shift()!.run();
        if (c) drawForge(c, clock, plan, setup.weapon, calm, reaction());
        if (clock >= times().end) advance();
      } else {
        const video = step === "film" ? film : title;
        const t = video.currentTime;
        still = t === seen ? still + dt : 0;
        seen = t;
        if (step === "film") {
          c?.clearRect(0, 0, 960, 540);
          // a caption stays as long as its recording
          const spans = subs.map((s) => ({ ...s, to: Math.max(s.to, s.from + (seconds.get(s.voice) ?? 0)) }));
          film.volume = isMuted() ? 0 : fadeLevel(t, spans);
          const sub = spans.filter((s) => t >= s.from && t < s.to).pop();
          if (sub) {
            if (c) drawSubtitle(c, sub.text);
            if (!spoken.has(sub.voice)) {
              spoken.add(sub.voice);
              say(sub.voice);
            }
          }
        }
        if (FLAGS.priorityArt && c && still > WAIT_NOTE) {
          if (step === "title") c.clearRect(0, 0, 960, 540);
          noted = true;
          drawSubtitle(c, "Loading...");
        } else if (noted) {
          noted = false;
          if (step === "title") c?.clearRect(0, 0, 960, 540);
        }
        if (still > STALL || (short && step === "title" && t >= SHORT_TITLE)) advance();
      }
    };

    // the first gesture unlocks sound if the browser held it back
    const unlock = () => {
      resumeAudio();
      for (const video of [film, title]) video.muted = isMuted();
    };
    const onKey = (e: KeyboardEvent) => {
      unlock();
      if (e.key !== "Escape" && (FLAGS.confirmEverywhere || (e.key !== "Enter" && e.key !== " "))) return;
      e.preventDefault();
      if (!e.repeat && clock >= 0.3) advance();
    };
    window.addEventListener("keydown", onKey);
    // iOS counts the end of a touch as a gesture, not its start
    const gestures = ["pointerdown", "pointerup", "touchend"] as const;
    for (const type of gestures) window.addEventListener(type, unlock);

    enter(short ? "title" : "film");
    raf = requestAnimationFrame(frame);

    // M can be handled after this component's own listener: follow the state itself
    const offMute = onMuteChange(() => {
      for (const video of [film, title]) video.muted = isMuted();
    });

    return () => {
      const finished = step === "done";
      offMute();
      dead = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      for (const type of gestures) window.removeEventListener(type, unlock);
      film.onended = title.onended = null;
      film.pause();
      title.pause();
      // after a natural finish the last line may ring out
      if (!finished) cut();
      duck(false, "intro");
    };
  }, []);

  return (
    <div className={styles.root}>
      <div className={styles.stage}>
        <video ref={filmRef} className={styles.film} preload="auto" playsInline />
        <video ref={titleRef} className={styles.film} preload="auto" playsInline />
        <canvas ref={canvasRef} className={styles.canvas} width={960} height={540} role="img" aria-label="Boss introduction: the Yes-Man" />
      </div>
      <button type="button" className={styles.skip} onClick={() => skip.current()}>
        skip ▸
      </button>
    </div>
  );
}

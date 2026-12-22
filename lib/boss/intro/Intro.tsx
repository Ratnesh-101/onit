"use client";

import { useEffect, useRef } from "react";
import type { FightSetup, Pips } from "../contract.ts";
import { bossMusic, forgeNote } from "../audio.ts";
import { stopMusic } from "../../music.ts";
import { T, TOTAL, SHORT_TOTAL, FLIGHT, cues, forgeSchedule } from "./timeline.ts";
import { drawIntro, type Scene } from "./scenes.ts";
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

/** Short version: weapon slam and his reaction for 1 s, then the title card. */
function shortTime(t: number): number {
  return t < 0.85 ? T.slam + t : t < 0.95 ? T.black : T.title + (t - 0.95);
}

export default function Intro(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const finish = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    const c = canvas?.getContext("2d");
    const { setup, tasks, food, strength, lies, short } = latest.current;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const scene: Scene = { setup, forge: forgeSchedule(tasks), food, strength, lies, calm };
    const audio = createIntroAudio();

    // One ordered list of everything that makes a sound, in intro time.
    const events: { at: number; run(): void }[] = [
      ...cues(setup.weapon).map((q) => ({ at: q.at, run: () => audio.play(q.id, q.i) })),
      // finished tasks ring, one rising note each; missed ones stay silent
      ...scene.forge.filter((f) => f.done).map((f) => ({ at: f.at + FLIGHT, run: () => forgeNote(f.note) })),
    ].sort((a, b) => a.at - b.at);

    try {
      stopMusic();
      bossMusic("off");
    } catch {
      // music is optional
    }

    let raf = 0;
    let done = false;
    let clock = 0;
    let last = performance.now();
    let next = 0;
    // the short version starts at the slam, so earlier cues never fire
    if (short) while (next < events.length && events[next].at < T.slam) next++;

    const end = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      latest.current.onDone();
    };
    finish.current = end;

    const frame = (now: number) => {
      // a hidden tab pauses the sequence instead of jumping through it
      clock += Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const t = short ? shortTime(clock) : clock;
      while (next < events.length && events[next].at <= t) events[next++].run();
      if (c) drawIntro(c, t, scene);
      if (clock >= (short ? SHORT_TOTAL : TOTAL)) end();
      else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || clock < 0.3) return;
      if (e.key !== "Escape" && e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      end();
    };
    window.addEventListener("keydown", onKey);

    return () => {
      done = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      // let the closing bass hit ring out after a natural finish
      setTimeout(() => audio.close(), 900);
    };
  }, []);

  return (
    <div className={styles.root}>
      <canvas ref={canvasRef} className={styles.canvas} width={960} height={540} role="img" aria-label="Boss introduction: the Yes-Man" />
      <button type="button" className={styles.skip} onClick={() => finish.current()}>
        skip ▸
      </button>
    </div>
  );
}

// The only owner of sound: one AudioContext, three buses (music, effects, voice) into one
// limiter, and the mood the game is in. Components call setMood(), duck() and stop().
// Safe on the server: nothing touches window at load, and nothing here throws.

import { setColour, setLayers, setScene, setTick, startMusic, stopMusic } from "./music.ts";
import { startLoop, stopLoop } from "./boss/intro/loop.ts";
import { isMuted, onMuteChange, setMuted } from "./sound.ts";
import type { SceneName } from "./tracks.ts";

export type Mood = "title" | "day" | "text" | "leak" | "boss" | "kneel" | "recap";
export type Room = "campus" | "hostel" | "classroom" | "cafe";
export type MoodOptions = { room?: Room; layers?: number; tick?: boolean };
export type Volume = "master" | "music" | "effects";

export const FADE = 0.8;
export const QUIET_FADE = 1.5; // into quiet moments
const HIDE_FADE = 0.25;
const DUCK_LEVEL = 0.5;
const KNEE = 0.7; // untouched below this level
const HEADROOM = 0.18; // above the knee the signal bends toward 0.88 (-1.1 dBFS), never past it

// Level of each synth mood, set from rendered measurements (about -24 LUFS each).
export const MOOD_LEVEL = { title: 3.1, day: 2.24, leak: 3.13, recap: 2.54 };
const TEXT_SHARE = 0.4;
const OPEN_TONE = 18000;
const ROOM_TONE: Record<Room, number> = { campus: OPEN_TONE, hostel: 2800, classroom: 5000, cafe: 8000 };
const TEXT_TONE = 700;
const RECAP_TONE = 2600;

type Graph = { c: any; out: any; master: any; music: any; effects: any; voice: any; duck: any; musicVol: any; fxVol: any; voiceVol: any };

let graph: Graph | null = null;
let ctorUsed: unknown = null;
let wanted: Mood | null = null;
let options: MoodOptions = {};
let playing: Mood | null = null; // the mood whose song has been started
let shown = ""; // mood and room the colour was last set for
const talking = new Set<string>(); // who is asking for the music to dip
let hookedWindow: unknown = null;
let hookedDocument: unknown = null;
let primed: unknown = null;
let suspendTimer: any = null;
let followingMute = false;
const volumes: Record<Volume, number> = { master: readVolume("master"), music: readVolume("music"), effects: readVolume("effects") };

function readVolume(which: Volume): number {
  try {
    const raw = globalThis.localStorage?.getItem(`onit.volume.${which}`);
    const v = raw === null || raw === undefined ? 1 : Number(raw);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
  } catch {
    return 1;
  }
}

export function getVolume(which: Volume): number {
  return volumes[which];
}

export function setVolume(which: Volume, v: number): void {
  try {
    volumes[which] = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
    if (graph) {
      const nodes = which === "master" ? [] : which === "music" ? [graph.musicVol] : [graph.fxVol, graph.voiceVol];
      // a short ramp, so dragging the slider does not click
      for (const n of nodes) ramp(n.gain, volumes[which], 0.05, graph.c.currentTime);
      if (which === "master") applyOut();
    }
    globalThis.localStorage?.setItem(`onit.volume.${which}`, String(volumes[which]));
  } catch {
    // Storage can be blocked. The level still holds for this session.
  }
}

export { isMuted as isAllMuted, onMuteChange, setMuted as setAllMuted } from "./sound.ts";

export function toggleAllMuted(): boolean {
  setMuted(!isMuted());
  return isMuted();
}

// Master volume and mute sit on their own node, so the hidden-tab fade on `master` is left alone.
function outLevel(): number {
  return isMuted() ? 0 : volumes.master;
}

function applyOut(): void {
  try {
    if (graph) ramp(graph.out.gain, outLevel(), 0.05, graph.c.currentTime);
  } catch {
    // Audio is decoration.
  }
}

/** The limiter's transfer curve. Its largest value is below -1 dBFS whatever comes in. */
export function limiterCurve(n = 4097): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(n);
  // the shaper only sees -1..1, so the input is halved before it and doubled inside the curve
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(x);
    curve[i] = a <= KNEE ? x : Math.sign(x) * (KNEE + HEADROOM * Math.tanh((a - KNEE) / HEADROOM));
  }
  return curve;
}

function gain(c: any, value: number, into: any): any {
  const g = c.createGain();
  g.gain.value = value;
  g.connect(into);
  return g;
}

function build(c: any): Graph {
  let limiter = c.destination;
  if (typeof c.createWaveShaper === "function") {
    const shaper = c.createWaveShaper();
    shaper.curve = limiterCurve();
    shaper.connect(c.destination);
    limiter = gain(c, 0.5, shaper);
  }
  // subscribed here, not at load: sound.ts and this file import each other
  if (!followingMute) {
    followingMute = true;
    onMuteChange(applyOut);
  }
  const out = gain(c, outLevel(), limiter);
  const master = gain(c, 1, out);
  const musicVol = gain(c, volumes.music, master);
  const duckNode = gain(c, talking.size ? DUCK_LEVEL : 1, musicVol);
  const fxVol = gain(c, volumes.effects, master);
  const voiceVol = gain(c, volumes.effects, master);
  return {
    c,
    out,
    master,
    musicVol,
    fxVol,
    voiceVol,
    duck: duckNode,
    music: gain(c, 1, duckNode),
    effects: gain(c, 1, fxVol),
    voice: gain(c, 1, voiceVol),
  };
}

export function isHidden(): boolean {
  try {
    return !!(globalThis as any).document?.hidden;
  } catch {
    return false;
  }
}

/** The shared context and its buses, made on first use. Null without a browser or before a gesture. */
export function mixer(): Graph | null {
  try {
    const g: any = globalThis as any;
    if (typeof g.window === "undefined") return null;
    const Ctor = g.AudioContext || g.webkitAudioContext;
    if (!Ctor) return null;
    hook();
    if (graph && ctorUsed === Ctor) return graph;
    // a context made before the first click or key would only be refused
    if (g.navigator?.userActivation?.hasBeenActive === false) return null;
    graph = build(new Ctor());
    ctorUsed = Ctor;
    playing = null;
    shown = "";
    return graph;
  } catch {
    graph = null;
    return null;
  }
}

/** Wakes a suspended (or iOS "interrupted") context. Never while the tab is hidden. */
export function resume(): void {
  try {
    const c = graph?.c;
    if (!c || isHidden() || c.state === "running" || c.state === "closed") return;
    c.resume?.()?.catch?.(() => {});
  } catch {
    // Browsers may refuse before a gesture.
  }
}

// iOS unlocks only when something is started inside the gesture itself.
function onGesture(): void {
  try {
    const m = mixer();
    if (!m) return;
    resume();
    if (primed !== m.c && typeof m.c.createBufferSource === "function") {
      primed = m.c;
      const src = m.c.createBufferSource();
      src.buffer = m.c.createBuffer(1, 1, m.c.sampleRate || 44100);
      src.connect(m.effects);
      src.start();
    }
    apply();
  } catch {
    // Audio is decoration.
  }
}

function ramp(param: any, to: number, seconds: number, now: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(to, now + seconds);
}

// A hidden tab fades out and then suspends everything; coming back fades in.
function onVisibility(): void {
  try {
    if (!graph) return;
    const { c, master } = graph;
    clearTimeout(suspendTimer);
    if (isHidden()) {
      ramp(master.gain, 0, HIDE_FADE, c.currentTime);
      suspendTimer = setTimeout(() => {
        if (isHidden()) c.suspend?.()?.catch?.(() => {});
      }, HIDE_FADE * 1000 + 50);
      suspendTimer?.unref?.();
    } else {
      resume();
      ramp(master.gain, 1, FADE, c.currentTime);
    }
  } catch {
    // Audio is decoration.
  }
}

function hook(): void {
  try {
    const g: any = globalThis as any;
    if (g.window !== hookedWindow && typeof g.window?.addEventListener === "function") {
      for (const type of ["pointerdown", "pointerup", "touchend", "keydown"]) g.window.addEventListener(type, onGesture, true);
      hookedWindow = g.window;
    }
    if (g.document !== hookedDocument && typeof g.document?.addEventListener === "function") {
      g.document.addEventListener("visibilitychange", onVisibility);
      hookedDocument = g.document;
    }
  } catch {
    // Never throws.
  }
}

const SYNTH: Record<"title" | "day" | "text" | "leak" | "recap", { scene: SceneName; level(): number; tone(): number }> = {
  title: { scene: "intro", level: () => MOOD_LEVEL.title, tone: () => OPEN_TONE },
  day: { scene: "campus", level: () => MOOD_LEVEL.day, tone: () => ROOM_TONE[options.room ?? "campus"] ?? OPEN_TONE },
  text: { scene: "campus", level: () => MOOD_LEVEL.day * TEXT_SHARE, tone: () => TEXT_TONE },
  leak: { scene: "leak", level: () => MOOD_LEVEL.leak, tone: () => OPEN_TONE },
  recap: { scene: "hostel", level: () => MOOD_LEVEL.recap, tone: () => RECAP_TONE },
};

// Brings the sound to the wanted mood. A song that is already playing is never restarted.
function apply(): void {
  try {
    if (!wanted || !mixer()) return;
    const fade = wanted === "text" || wanted === "kneel" || wanted === "recap" ? QUIET_FADE : FADE;
    if (wanted === "boss") {
      if (playing !== "boss") stopMusic(FADE);
      // ignored while the loop is playing; tries again if the file failed to load.
      // From silence it starts at once, on the beat the title film ends on.
      startLoop(playing === null ? undefined : FADE);
    } else if (wanted === playing && shown === `${wanted}:${options.room}`) {
      return; // every click and key lands here: leave the ramps alone
    } else if (wanted === "kneel") {
      stopMusic(QUIET_FADE);
      stopLoop(QUIET_FADE);
    } else {
      const song = SYNTH[wanted];
      if (playing === "boss") stopLoop(fade);
      setScene(song.scene, fade);
      setColour(song.level(), song.tone(), fade);
      startMusic(fade);
    }
    playing = wanted;
    shown = `${wanted}:${options.room}`;
  } catch {
    // Audio is decoration.
  }
}

/** The mood on screen. Setting the same one again changes nothing but its colour, layers and tick. */
export function setMood(mood: Mood, opts: MoodOptions = {}): void {
  try {
    wanted = mood;
    options = opts;
    setLayers(opts.layers ?? 0);
    setTick(opts.tick ?? false);
    hook();
    apply();
  } catch {
    // Audio is decoration.
  }
}

/** What a fight mode sounds like. A death, a retry and a truth break all keep the boss song. */
export function fightMood(mode: string): Mood {
  return mode === "won" ? "kneel" : "boss";
}

/** Dips the music while someone talks. */
export function duck(on: boolean, who = "voice"): void {
  try {
    if (on) talking.add(who);
    else talking.delete(who);
    if (graph) ramp(graph.duck.gain, talking.size ? DUCK_LEVEL : 1, 0.15, graph.c.currentTime);
  } catch {
    // Audio is decoration.
  }
}

/** Fades all music out. */
export function stop(seconds = FADE): void {
  try {
    wanted = null;
    playing = null;
    shown = "";
    stopMusic(seconds);
    stopLoop(seconds);
  } catch {
    // Audio is decoration.
  }
}

export function scoreDebugState(): { wanted: Mood | null; playing: Mood | null; ducked: boolean } {
  return { wanted, playing, ducked: talking.size > 0 };
}

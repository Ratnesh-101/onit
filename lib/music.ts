// Procedural WebAudio chiptune engine. No asset files.
// Two pulse waves (25% and 50% duty, via PeriodicWave), a triangle bass and
// noise drums, driven by the note data in lib/tracks.ts.
// Safe to import and call on the server; nothing here throws.

import { isMuted } from "./sound.ts";
import { TRACKS, type SceneName, type Track } from "./tracks.ts";

export type { SceneName, Track };

const MASTER_LEVEL = 0.35; // music sits at about a third of the effects level
const DUCK_FACTOR = 0.5; // multiplier on the master while dialogue plays
const PULSE1_PEAK = 0.05;
const PULSE2_PEAK = 0.035;
const BASS_PEAK = 0.09;
const LOOKAHEAD = 0.12; // seconds of audio scheduled ahead of the clock
const WAKE_MS = 25; // the timer only wakes the scheduler; audio time comes from the context
const FADE = 0.3; // crossfade length between scenes, seconds
const FADE_OUT_STOP = 0.05; // quick ramp when the music stops
const MAX_LAYERS = 4;
const HARMONICS = 32;
const MUTE_KEY = "onit.musicMuted";
const DEFAULT_SCENE: SceneName = "intro";

interface Live {
  name: SceneName;
  track: Track;
  gain: any; // per-track GainNode, feeds the master
  pos: number; // total 16th-note steps played (not wrapped)
  done: boolean; // a non-looping track has played all its steps
  ends: number; // audio time after which the gain node can be disconnected
}

let ac: any = null;
let ctorUsed: unknown = null;
let master: any = null;
let noiseBuf: any = null;
let pulse25: any = null;
let pulse50: any = null;

let running = false;
let paused = false; // set while the document is hidden
let duck = false;
let fast = false;
let tickOn = false;
let layers = 0;
let musicMuted = readStoredMute();
let sceneName: SceneName = DEFAULT_SCENE;
let current: Live | null = null;
let lives: Live[] = []; // every track whose gain node is not yet disconnected
let nextTime = 0;
let campusPos = 0; // campus resumes where it left off
let timer: any = null;
let visibilityHooked = false;

function readStoredMute(): boolean {
  try {
    return globalThis.localStorage?.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeStoredMute(m: boolean): void {
  try {
    globalThis.localStorage?.setItem(MUTE_KEY, m ? "1" : "0");
  } catch {
    // Storage can be blocked. The mute still holds for this session.
  }
}

function silent(): boolean {
  return musicMuted || isMuted();
}

function levelNow(): number {
  if (silent()) return 0;
  return MASTER_LEVEL * (duck ? DUCK_FACTOR : 1);
}

function applyLevel(): void {
  try {
    if (!ac || !master) return;
    const t = ac.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.linearRampToValueAtTime(levelNow(), t + 0.05);
  } catch {
    // Never throws.
  }
}

// PeriodicWave for a pulse of the given duty (fraction of the period high).
// Fourier series of a 0..D pulse: a_n = sin(2πnD)/(nπ), b_n = (1 - cos(2πnD))/(nπ).
function makePulse(c: any, duty: number): any {
  const real = new Float32Array(HARMONICS + 1);
  const imag = new Float32Array(HARMONICS + 1);
  for (let n = 1; n <= HARMONICS; n++) {
    const x = 2 * Math.PI * n * duty;
    real[n] = Math.sin(x) / (n * Math.PI);
    imag[n] = (1 - Math.cos(x)) / (n * Math.PI);
  }
  return c.createPeriodicWave(real, imag);
}

function makeNoise(c: any): any {
  const len = Math.max(1, Math.floor((c.sampleRate || 44100) * 0.5));
  const buf = c.createBuffer(1, len, c.sampleRate || 44100);
  const data: Float32Array = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function resetGraph(): void {
  running = false;
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  for (const l of lives) {
    try {
      l.gain.disconnect();
    } catch {
      // ignore
    }
  }
  lives = [];
  current = null;
  ac = null;
  master = null;
}

// Creates the AudioContext on first use, only when a browser exposes one.
function getContext(): any {
  try {
    const g: any = globalThis as any;
    if (typeof g.window === "undefined") return null;
    const Ctor = g.AudioContext || g.webkitAudioContext;
    if (!Ctor) return null;
    if (ac && ctorUsed === Ctor) return ac;
    resetGraph();
    const c = new Ctor();
    master = c.createGain();
    master.gain.setValueAtTime(levelNow(), c.currentTime);
    master.connect(c.destination);
    pulse25 = makePulse(c, 0.25);
    pulse50 = makePulse(c, 0.5);
    noiseBuf = makeNoise(c);
    ac = c;
    ctorUsed = Ctor;
    return c;
  } catch {
    ac = null;
    return null;
  }
}

function midiToHz(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

function shift(m: number | null | undefined, semitones: number): number | null {
  return typeof m === "number" && Number.isFinite(m) ? m + semitones : null;
}

// One pitched note. Envelope starts and ends at silence, so loop points do not click.
function note(c: any, dest: any, midi: number | null | undefined, t: number, dur: number, peak: number, wave: any): void {
  if (typeof midi !== "number" || !Number.isFinite(midi)) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  if (wave === "triangle") osc.type = "triangle";
  else osc.setPeriodicWave(wave);
  osc.frequency.setValueAtTime(midiToHz(midi), t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.006);
  g.gain.setValueAtTime(peak, Math.max(t + 0.006, t + dur - 0.02));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.01);
}

function noise(c: any, dest: any, t: number, dur: number, peak: number, highpass: number): void {
  const src = c.createBufferSource();
  const filter = c.createBiquadFilter();
  const g = c.createGain();
  src.buffer = noiseBuf;
  filter.type = "highpass";
  filter.frequency.setValueAtTime(highpass, t);
  g.gain.setValueAtTime(peak, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter);
  filter.connect(g);
  g.connect(dest);
  src.start(t);
  src.stop(t + dur + 0.01);
}

function drum(c: any, dest: any, kind: "k" | "s" | "h", t: number): void {
  if (kind === "k") {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + 0.13);
  } else if (kind === "s") {
    noise(c, dest, t, 0.12, 0.12, 1500);
  } else if (kind === "h") {
    noise(c, dest, t, 0.04, 0.04, 7000);
  }
}

function tickClick(c: any, dest: any, t: number): void {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "square";
  o.frequency.setValueAtTime(1800, t);
  g.gain.setValueAtTime(0.02, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
  o.connect(g);
  g.connect(dest);
  o.start(t);
  o.stop(t + 0.02);
}

function stepSeconds(track: Track): number {
  const bpm = Math.max(40, Number(track.bpm) || 120);
  const base = 60 / bpm / 4; // 16th notes
  return fast ? base / 1.25 : base;
}

function scheduleStep(live: Live, t: number, dur: number): void {
  const tr = live.track;
  const steps = Math.max(1, tr.steps | 0);
  const i = live.pos % steps;
  if (!silent()) {
    const c = ac;
    const dest = live.gain;
    const p1 = tr.pulse1?.[i] ?? null;
    const p2 = tr.pulse2?.[i] ?? null;
    const b = tr.bass?.[i] ?? null;
    note(c, dest, p1, t, dur, PULSE1_PEAK, pulse25);
    note(c, dest, p2, t, dur, PULSE2_PEAK, pulse50);
    note(c, dest, b, t, dur, BASS_PEAK, "triangle");
    const d = tr.drums?.[i] ?? null;
    if (d) drum(c, dest, d, t);
    // Extra layers, one per lie (max 4): doublings an octave up, then offbeat hats.
    if (layers >= 1) note(c, dest, shift(p1, 12), t, dur, PULSE1_PEAK * 0.5, pulse25);
    if (layers >= 2 && i % 2 === 1) noise(c, dest, t, 0.03, 0.02, 7000);
    if (layers >= 3) note(c, dest, shift(b, 12), t, dur, BASS_PEAK * 0.4, "triangle");
    if (layers >= 4) note(c, dest, shift(p2, 12), t, dur, PULSE2_PEAK * 0.5, pulse50);
    if (tickOn && i % 4 === 0) tickClick(c, dest, t);
  }
  live.pos += 1;
}

// Disconnects tracks that have faded out.
function reap(now: number): void {
  lives = lives.filter((l) => {
    if (l !== current && now >= l.ends) {
      try {
        l.gain.disconnect();
      } catch {
        // ignore
      }
      return false;
    }
    return true;
  });
}

function startLive(name: SceneName, now: number, pos: number): Live {
  const g = ac.createGain();
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(1, now + FADE);
  g.connect(master);
  const l: Live = { name, track: TRACKS[name], gain: g, pos, done: false, ends: Infinity };
  lives.push(l);
  nextTime = now + 0.05;
  return l;
}

function fadeOut(l: Live, now: number, seconds: number): void {
  const p = l.gain.gain;
  p.cancelScheduledValues(now);
  p.setValueAtTime(p.value, now);
  p.linearRampToValueAtTime(0, now + seconds);
  l.ends = now + seconds + 0.05;
}

// Lookahead scheduler. Runs on a timer, but schedules by AudioContext time.
function pump(): void {
  try {
    if (!running || paused || !ac) return;
    const now: number = ac.currentTime;
    reap(now);
    const live = current;
    if (!live || live.done) return;
    if (nextTime < now) nextTime = now + 0.02;
    const dur = stepSeconds(live.track);
    while (nextTime < now + LOOKAHEAD && !live.done) {
      scheduleStep(live, nextTime, dur * 0.9);
      nextTime += dur;
      if (!live.track.loop && live.pos >= Math.max(1, live.track.steps | 0)) live.done = true;
    }
  } catch {
    // Music is decoration. Never throw into the game.
  }
}

function hookVisibility(): void {
  if (visibilityHooked) return;
  try {
    const doc: any = (globalThis as any).document;
    if (!doc || typeof doc.addEventListener !== "function") return;
    doc.addEventListener("visibilitychange", () => {
      try {
        if (doc.hidden) {
          paused = true;
          const p = ac?.suspend?.();
          p?.catch?.(() => {});
        } else {
          paused = false;
          const p = ac?.resume?.();
          p?.catch?.(() => {});
        }
      } catch {
        // Never throws.
      }
    });
    visibilityHooked = true;
  } catch {
    // Never throws.
  }
}

function sceneStart(name: SceneName): number {
  return name === "campus" ? campusPos : 0;
}

function isScene(name: unknown): name is SceneName {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(TRACKS, name);
}

// Call only after a key press or click. Safe to call repeatedly.
export function startMusic(): void {
  try {
    if (running) return;
    const c = getContext();
    if (!c) return;
    running = true;
    paused = false;
    hookVisibility();
    if (c.state === "suspended" && typeof c.resume === "function") {
      c.resume()?.catch?.(() => {});
    }
    const now: number = c.currentTime;
    reap(now);
    for (const l of lives) {
      // A stop leaves old tracks silent; cut them now so a restart never overlaps.
      try {
        l.gain.disconnect();
      } catch {
        // ignore
      }
    }
    lives = [];
    current = startLive(sceneName, now, sceneStart(sceneName));
    applyLevel();
    pump();
    timer = setInterval(pump, WAKE_MS);
    timer?.unref?.();
  } catch {
    running = false;
  }
}

export function stopMusic(): void {
  try {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    if (current && current.name === "campus") campusPos = current.pos;
    running = false;
    paused = false;
    if (ac) {
      const now: number = ac.currentTime;
      for (const l of lives) fadeOut(l, now, FADE_OUT_STOP);
      const h: any = setTimeout(() => {
        try {
          reap(Number.POSITIVE_INFINITY);
        } catch {
          // ignore
        }
      }, 100);
      h?.unref?.();
    }
    current = null;
  } catch {
    // Never throws.
  }
}

export function setScene(name: SceneName): void {
  try {
    if (!isScene(name)) return;
    sceneName = name;
    if (!running || !ac) return;
    if (current && current.name === name && !current.done) return;
    const now: number = ac.currentTime;
    reap(now);
    if (current) {
      if (current.name === "campus") campusPos = current.pos;
      fadeOut(current, now, FADE);
    }
    // Scenes changed mid-fade: drop any older fade at once, so at most two tracks
    // (the one fading out and the one fading in) exist at any time.
    lives = lives.filter((l) => {
      if (l === current) return true;
      try {
        l.gain.disconnect();
      } catch {
        // ignore
      }
      return false;
    });
    current = startLive(name, now, sceneStart(name));
  } catch {
    // Never throws.
  }
}

export function setLayers(n: number): void {
  try {
    const v = Number.isFinite(n) ? Math.floor(n) : 0;
    layers = v < 0 ? 0 : v > MAX_LAYERS ? MAX_LAYERS : v;
  } catch {
    // Never throws.
  }
}

export function setFast(b: boolean): void {
  try {
    fast = !!b;
  } catch {
    // Never throws.
  }
}

export function setTick(b: boolean): void {
  try {
    tickOn = !!b;
  } catch {
    // Never throws.
  }
}

export function setDuck(b: boolean): void {
  try {
    duck = !!b;
    applyLevel();
  } catch {
    // Never throws.
  }
}

export function toggleMute(): boolean {
  try {
    musicMuted = !musicMuted;
    writeStoredMute(musicMuted);
    applyLevel();
  } catch {
    // Never throws.
  }
  return musicMuted;
}

export function isMusicMuted(): boolean {
  return musicMuted;
}

// Test hook: a snapshot of the engine state. Reaps faded tracks first.
export function musicDebugState(): {
  running: boolean;
  scene: SceneName;
  current: SceneName | null;
  currentPos: number;
  live: number;
  layers: number;
  campusPos: number;
  muted: boolean;
  fast: boolean;
  duck: boolean;
  tick: boolean;
} {
  if (ac) reap(ac.currentTime);
  return {
    running,
    scene: sceneName,
    current: current ? current.name : null,
    currentPos: current ? current.pos : 0,
    live: lives.length,
    layers,
    campusPos,
    muted: musicMuted,
    fast,
    duck,
    tick: tickOn,
  };
}

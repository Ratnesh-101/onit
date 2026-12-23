// Procedural WebAudio chiptune engine. No asset files.
// Two pulse waves (25% and 50% duty, via PeriodicWave), a triangle bass and
// noise drums, driven by the note data in lib/tracks.ts.
// Safe to import and call on the server; nothing here throws.

import { isMuted } from "./sound.ts";
import { TRACKS, type SceneName, type Track } from "./tracks.ts";
import { mixer, resume } from "./score.ts";

export type { SceneName, Track };

const MASTER_LEVEL = 0.5; // music sits at about half the effects level
const DUCK_FACTOR = 0.5; // multiplier on the master while dialogue plays
const PULSE1_PEAK = 0.05;
const PULSE2_PEAK = 0.035;
const BASS_PEAK = 0.09;
const LOOKAHEAD = 0.12; // seconds of audio scheduled ahead of the clock
const WAKE_MS = 25; // the timer only wakes the scheduler; audio time comes from the context
const FADE = 0.3; // crossfade length between scenes, seconds
const FADE_OUT_STOP = 0.05; // quick ramp when the music stops
const OPEN_TONE = 18000; // lowpass frequency that changes nothing audible
const MAX_LAYERS = 4;
const HARMONICS = 32;
const MUTE_KEY = "onit.musicMuted";
const DEFAULT_SCENE: SceneName = "intro";

interface Live {
  name: SceneName;
  track: Track;
  gain: any; // per-track GainNode for fading in and out
  level: any; // mood level, after the fade
  tone: any; // lowpass that colours the song (rooms, texts)
  next: number; // audio time of the next step
  born: number; // audio time the song was made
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
let duck = false;
let fast = false;
let tickOn = false;
let layers = 0;
let musicMuted = readStoredMute();
let sceneName: SceneName = DEFAULT_SCENE;
let current: Live | null = null;
let lives: Live[] = []; // every track whose gain node is not yet disconnected
let mixLevel = 1;
let applied = -1; // last level written to the master
let mixTone = OPEN_TONE;
let campusPos = 0; // campus resumes where it left off
let timer: any = null;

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
    applied = levelNow();
    master.gain.cancelScheduledValues(t);
    master.gain.linearRampToValueAtTime(applied, t + 0.05);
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
  for (const l of lives) unplug(l);
  lives = [];
  current = null;
  ac = null;
  master = null;
}

// The shared context, with this engine's master on the music bus.
function getContext(): any {
  try {
    const m = mixer();
    if (!m) return null;
    const c = m.c;
    if (ac === c) return ac;
    resetGraph();
    master = c.createGain();
    master.gain.setValueAtTime(levelNow(), c.currentTime);
    master.connect(m.music);
    pulse25 = makePulse(c, 0.25);
    pulse50 = makePulse(c, 0.5);
    noiseBuf = makeNoise(c);
    ac = c;
    return c;
  } catch {
    ac = null;
    return null;
  }
}

function unplug(l: Live): void {
  for (const n of [l.gain, l.level, l.tone]) {
    try {
      n?.disconnect();
    } catch {
      // ignore
    }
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
      unplug(l);
      return false;
    }
    return true;
  });
}

function ramp(param: any, to: number, seconds: number, now: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(to, now + seconds);
}

function startLive(name: SceneName, now: number, pos: number, fade: number): Live {
  const g = ac.createGain();
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(1, now + fade);
  const level = ac.createGain();
  level.gain.setValueAtTime(mixLevel, now);
  g.connect(level);
  let tone: any = null;
  if (typeof ac.createBiquadFilter === "function") {
    tone = ac.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.setValueAtTime(mixTone, now);
    level.connect(tone);
    tone.connect(master);
  } else level.connect(master);
  const l: Live = { name, track: TRACKS[name], gain: g, level, tone, born: now, next: now + 0.05, pos, done: false, ends: Infinity };
  lives.push(l);
  return l;
}

function fadeOut(l: Live, now: number, seconds: number): void {
  ramp(l.gain.gain, 0, seconds, now);
  l.ends = now + seconds + 0.05;
}

// Lookahead scheduler. Runs on a timer, but schedules by AudioContext time. A fading
// track is scheduled until its fade ends, so a change of song is a real crossfade.
function pump(): void {
  try {
    if (!ac) return;
    const now: number = ac.currentTime;
    reap(now);
    // "Sound on" only flips a flag elsewhere: follow it
    if (levelNow() !== applied) applyLevel();
    for (const live of lives) {
      if (live.done) continue;
      if (live.next < now) live.next = now + 0.02;
      const dur = stepSeconds(live.track);
      while (live.next < Math.min(now + LOOKAHEAD, live.ends) && !live.done) {
        scheduleStep(live, live.next, dur * 0.9);
        live.next += dur;
        if (!live.track.loop && live.pos >= Math.max(1, live.track.steps | 0)) live.done = true;
      }
    }
    if (!running && !lives.length && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  } catch {
    // Music is decoration. Never throw into the game.
  }
}

function sceneStart(name: SceneName): number {
  return name === "campus" ? campusPos : 0;
}

function isScene(name: unknown): name is SceneName {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(TRACKS, name);
}

function colour(l: Live, fade: number, now: number): void {
  const pairs: [any, number][] = [[l.level.gain, mixLevel]];
  if (l.tone) pairs.push([l.tone.frequency, mixTone]);
  for (const [param, to] of pairs) {
    // a song just made has nothing to ramp from: its .value is still the node's default.
    // The tolerance is for the audio clock, which can move within one task.
    if (now - l.born < 0.05) {
      param.cancelScheduledValues(now);
      param.setValueAtTime(to, now);
    } else ramp(param, to, fade, now);
  }
}

// A song still fading out is brought back where it is; otherwise it starts.
function bringIn(name: SceneName, now: number, fade: number): Live {
  const old = lives.find((l) => l.name === name && !l.done && now < l.ends);
  if (!old) return startLive(name, now, sceneStart(name), fade);
  ramp(old.gain.gain, 1, fade, now);
  colour(old, fade, now); // the mood may have changed while it was fading
  old.ends = Infinity;
  return old;
}

// Call only after a key press or click. Safe to call repeatedly.
export function startMusic(fade = FADE): void {
  try {
    if (running) return;
    const c = getContext();
    if (!c) return;
    running = true;
    resume();
    const now: number = c.currentTime;
    reap(now);
    // a quick stop leaves a tail that is all but silent: drop it, so a restart never overlaps
    lives = lives.filter((l) => {
      if (l.name === sceneName || l.ends > now + 0.15) return true;
      unplug(l);
      return false;
    });
    current = bringIn(sceneName, now, fade);
    applyLevel();
    pump();
    if (timer === null) {
      timer = setInterval(pump, WAKE_MS);
      timer?.unref?.();
    }
  } catch {
    running = false;
  }
}

export function stopMusic(fade = FADE_OUT_STOP): void {
  try {
    if (current && current.name === "campus") campusPos = current.pos;
    running = false;
    current = null;
    if (!ac) return;
    const now: number = ac.currentTime;
    for (const l of lives) if (l.ends > now + fade) fadeOut(l, now, fade);
    const h: any = setTimeout(() => {
      reap(ac ? ac.currentTime : Number.POSITIVE_INFINITY);
    }, fade * 1000 + 100);
    h?.unref?.();
  } catch {
    // Never throws.
  }
}

export function setScene(name: SceneName, fade = FADE): void {
  try {
    if (!isScene(name)) return;
    sceneName = name;
    if (!running || !ac) return;
    if (current && current.name === name && !current.done) return;
    const now: number = ac.currentTime;
    reap(now);
    if (current) {
      if (current.name === "campus") campusPos = current.pos;
      fadeOut(current, now, fade);
    }
    current = bringIn(name, now, fade);
    // a long run of quick changes: drop the oldest fades, which are nearly silent by now
    while (lives.length > 4) unplug(lives.splice(lives[0] === current ? 1 : 0, 1)[0]);
  } catch {
    // Never throws.
  }
}

// Level and lowpass of the song in front; songs fading out keep their own colour.
export function setColour(level: number, tone: number, fade = FADE): void {
  try {
    mixLevel = level;
    mixTone = tone;
    if (!ac || !current) return;
    colour(current, fade, ac.currentTime);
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

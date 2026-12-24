// THE YES-MAN voice. Pre-rendered lines in public/voice/<id>.mp3 (made by scripts/voice.ts, never at runtime).
// Subtitles are always sent to the subtitle handler, even when audio is off or a file is missing.
// Safe on the server: nothing touches window at load, and nothing throws.
//
// API (intro and fight call these):
//   setSubtitleHandler(fn)        fn(null | { id, text }) on every line start and end
//   beginFight(retry)             call at fight start; retry = true skips intro lines and resets throttles
//   introGeneric()                one of the five general intro lines (call after the rarity slam/title hit)
//   introRarity(rarity)           the rarity line; call only after the slam/title hit, not during it
//   attackCall(attack)            on the first use of each attack, then 1 in 3
//   hitBoss() / hitPlayer() / chaiLine()   hit reactions, at most one per 6 s, never the same twice running
//   phaseLine(60 | 25)            phase change line
//   truthStart(0 | 1), truthQuote(), truthVerdict("true" | "excuse" | "no")
//   deathLine(deathCount)         3rd death and later use the recurring line
//   defeatLine(), lastWordsLine() last words wait 2 s of silence before playing, quietly
//   setVoiceEnabled(on), muteAll(on)   muteAll also mutes sound and music; subtitles stay on

import type { Attack, Rarity } from "./contract.ts";
import { isMuted, setMuted } from "../sound.ts";
import { isMusicMuted, setDuck, toggleMute } from "../music.ts";
import { duckBoss } from "./audio.ts";

export type Subtitle = { id: string; text: string } | null;

// Every line of the Yes-Man. File: public/voice/<id>.mp3
export const VOICE_TEXT: Record<string, string> = {
  "intro-late": "You're late. I already told them yes.",
  "intro-lunch": "You skipped lunch for them.",
  "intro-standing": "You can barely stand.",
  "intro-built": "You built most of me today.",
  "intro-almost": "You almost didn't come.",
  "intro-mythical": "...you actually finished?",
  "intro-legendary": "Hm.",
  "intro-thatsit": "That's it?",
  "intro-adorable": "Oh. Oh, that's adorable.",
  "atk-thumb-1": "Sounds good!",
  "atk-thumb-2": "Approved.",
  "atk-excuses-1": "Wifi died!",
  "atk-excuses-2": "Almost done!",
  "atk-deadline": "End of day?",
  "atk-notify-1": "Quick question.",
  "atk-notify-2": "Just bumping this.",
  "atk-replyall": "Looping everyone in!",
  "hitboss-1": "Per my last message.",
  "hitboss-2": "No worries if not!",
  "hitboss-3": "Let's take this offline.",
  "hitboss-4": "You said you were free.",
  "hitplayer-1": "Noted.",
  "hitplayer-2": "That's fair feedback.",
  "hitplayer-3": "I felt that. Professionally.",
  "chai": "Oh, NOW you eat.",
  "truth-careful": "Careful. They'll be upset.",
  "truth-say-on-it": "Just say you're on it. It's two words.",
  "truth-quote": "You typed this. With your hands.",
  "truth-why": "Why would you TELL them that?",
  "truth-excuse": "THERE he is. I missed you.",
  "truth-no": "No? What do you mean, no? What is that?",
  "phase-60": "Okay. Let's circle back. To your face.",
  "phase-25": "I can do Sunday. I can do SUNDAY!",
  "death-1": "I'll let them know you're on it.",
  "death-2": "Rest up! Call at nine.",
  "death-3": "Great energy today.",
  "death-recur": "We should make this recurring.",
  "defeat": "They'll be disappointed.",
  "defeat-cant": "...you can just say that?",
};

const PRIO = { hit: 1, attack: 2, phase: 3, story: 4 } as const;
const HIT_GAP_MS = 6000;
const LAST_WORDS_DELAY_MS = 2000;
const VOICE_RATE = 0.94; // slightly down in pitch
const QUIET_COPY_DELAY = 0.02; // quiet doubled copy, 20 ms behind
const QUIET_COPY_GAIN = 0.3;
const VOICE_LEVEL = 0.9;
const LINE_FALLBACK_PER_CHAR = 0.07; // seconds per character when no audio plays
const LINE_FALLBACK_MIN = 1.2;

const ATTACK_LINES: Record<Attack, string[]> = {
  thumb: ["atk-thumb-1", "atk-thumb-2"],
  excuses: ["atk-excuses-1", "atk-excuses-2"],
  deadline: ["atk-deadline"],
  notify: ["atk-notify-1", "atk-notify-2"],
  replyall: ["atk-replyall"],
};
const HIT_BOSS_LINES = ["hitboss-1", "hitboss-2", "hitboss-3", "hitboss-4"];
const HIT_PLAYER_LINES = ["hitplayer-1", "hitplayer-2", "hitplayer-3"];
const DEATH_LINES = ["death-1", "death-2", "death-3"];
const INTRO_GENERIC = ["intro-late", "intro-lunch", "intro-standing", "intro-built", "intro-almost"];
const RARITY_LINE: Record<Rarity, string> = {
  mythical: "intro-mythical",
  legendary: "intro-legendary",
  epic: "intro-thatsit",
  rare: "intro-thatsit",
  common: "intro-adorable",
  broken: "intro-adorable",
};

let subtitle: (s: Subtitle) => void = () => {};
let voiceOn = true;
let retryMode = false;
let seq = 0;
let current: { prio: number; token: number; timer: any; sources: any[] } | null = null;
let ducked = false;
let lastHitAt = Number.NEGATIVE_INFINITY;
let lastHitId: string | null = null;
let usedAttacks = new Set<string>();
let lastGeneric: string | null = null;
let lastDeath: string | null = null;
let lastWordsTimer: any = null;

// Web Audio, created on first use. Mirrors lib/sound.ts: nothing at load time.
let ctx: any = null;
let ctorUsed: unknown = null;
let master: any = null;
let echoIn: any = null;
let graphCtx: any = null;
const buffers = new Map<string, Promise<any | null>>();

export function setSubtitleHandler(fn: (s: Subtitle) => void): void {
  try {
    subtitle = typeof fn === "function" ? fn : () => {};
  } catch {
    // Never throws.
  }
}

function getContext(): any {
  try {
    const g: any = globalThis as any;
    if (typeof g.window === "undefined") return null;
    const Ctor = g.AudioContext || g.webkitAudioContext;
    if (!Ctor) return null;
    if (ctx && ctorUsed === Ctor) return ctx;
    ctx = new Ctor();
    ctorUsed = Ctor;
    buffers.clear();
    return ctx;
  } catch {
    ctx = null;
    return null;
  }
}

function ensureGraph(c: any): void {
  if (graphCtx === c && master) return;
  master = c.createGain();
  master.gain.value = VOICE_LEVEL;
  master.connect(c.destination);
  // Short room echo: a delayed, fed-back, darkened copy of the dry voice.
  echoIn = c.createGain();
  echoIn.gain.value = 0.22;
  const delay = c.createDelay(1);
  delay.delayTime.value = 0.11;
  const fb = c.createGain();
  fb.gain.value = 0.3;
  const dark = c.createBiquadFilter();
  dark.type = "lowpass";
  dark.frequency.value = 2500;
  echoIn.connect(delay);
  delay.connect(fb);
  fb.connect(delay);
  delay.connect(dark);
  dark.connect(master);
  graphCtx = c;
}

function audible(): boolean {
  return voiceOn && !isMuted();
}

function loadBuffer(id: string): Promise<any | null> {
  const cached = buffers.get(id);
  if (cached) return cached;
  const p: Promise<any | null> = (async () => {
    try {
      const c = getContext();
      if (!c || typeof fetch !== "function") return null;
      const res = await fetch(`/voice/${id}.mp3`);
      if (!res.ok) return null;
      const data = await res.arrayBuffer();
      return await c.decodeAudioData(data);
    } catch {
      return null;
    }
  })().then((b) => {
    if (!b) buffers.delete(id); // a missing file may appear later; a failed decode may succeed on retry
    return b;
  });
  buffers.set(id, p);
  return p;
}

function setDucked(on: boolean): void {
  try {
    if (ducked === on) return;
    ducked = on;
    setDuck(on); // lib/music.ts halves the normal music
    duckBoss(on); // the boss theme dips to 60%
  } catch {
    // Never throws.
  }
}

function stopSources(): void {
  if (!current) return;
  if (current.timer !== null) clearTimeout(current.timer);
  for (const s of current.sources) {
    try {
      s.stop();
    } catch {
      // already stopped
    }
  }
  current = null;
}

function finishAfter(token: number, seconds: number): void {
  if (!current || current.token !== token) return;
  const t: any = setTimeout(() => {
    if (current && current.token === token) {
      current = null;
      setDucked(false);
      subtitle(null);
    }
  }, Math.max(0.2, seconds) * 1000);
  t?.unref?.();
  current.timer = t;
}

function playBuffer(buf: any, token: number, volume: number): void {
  const c = getContext();
  if (!c) return;
  ensureGraph(c);
  if (c.state === "suspended" && typeof c.resume === "function") c.resume()?.catch?.(() => {});
  const now: number = c.currentTime + 0.01;
  const dry = c.createGain();
  dry.gain.value = volume;
  dry.connect(master);
  dry.connect(echoIn);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = VOICE_RATE;
  src.connect(dry);
  src.start(now);
  const quiet = c.createGain();
  quiet.gain.value = QUIET_COPY_GAIN * volume;
  quiet.connect(master);
  const copy = c.createBufferSource();
  copy.buffer = buf;
  copy.playbackRate.value = VOICE_RATE;
  copy.connect(quiet);
  copy.start(now + QUIET_COPY_DELAY);
  if (current && current.token === token) current.sources = [src, copy];
  setDucked(true);
  finishAfter(token, buf.duration / VOICE_RATE + QUIET_COPY_DELAY + 0.1);
}

// Shows the subtitle, then plays the file if audio is on. Returns false when a louder line is playing.
function speak(id: string, prio: number, volume = 1): boolean {
  try {
    const text = VOICE_TEXT[id];
    if (!text) return false;
    if (current && prio < current.prio) return false;
    stopSources();
    const token = ++seq;
    current = { prio, token, timer: null, sources: [] };
    subtitle({ id, text });
    const fallback = Math.max(LINE_FALLBACK_MIN, text.length * LINE_FALLBACK_PER_CHAR);
    if (!audible()) {
      finishAfter(token, fallback);
      return true;
    }
    loadBuffer(id)
      .then((buf) => {
        if (!current || current.token !== token) return;
        if (!buf) {
          finishAfter(token, fallback); // missing file: subtitles only
          return;
        }
        if (!audible()) {
          finishAfter(token, fallback);
          return;
        }
        playBuffer(buf, token, volume);
      })
      .catch(() => {
        if (current && current.token === token) finishAfter(token, fallback);
      });
    return true;
  } catch {
    return false;
  }
}

function pickNot(pool: string[], last: string | null): string {
  const options = pool.length > 1 ? pool.filter((x) => x !== last) : pool;
  return options[Math.floor(Math.random() * options.length)];
}

export function beginFight(retry: boolean): void {
  try {
    retryMode = !!retry;
    lastHitAt = Number.NEGATIVE_INFINITY;
    lastHitId = null;
    usedAttacks = new Set<string>();
    lastDeath = null;
  } catch {
    // Never throws.
  }
}

// Intro lines are skipped on a retry, so nobody sits through them twice.
export function introGeneric(): boolean {
  try {
    if (retryMode) return false;
    const id = pickNot(INTRO_GENERIC, lastGeneric);
    lastGeneric = id;
    return speak(id, PRIO.story);
  } catch {
    return false;
  }
}

export function introRarity(rarity: Rarity): boolean {
  try {
    if (retryMode) return false;
    const id = RARITY_LINE[rarity];
    return id ? speak(id, PRIO.story) : false;
  } catch {
    return false;
  }
}

export function attackCall(attack: Attack): boolean {
  try {
    const pool = ATTACK_LINES[attack];
    if (!pool) return false;
    if (usedAttacks.has(attack) && Math.random() >= 1 / 3) return false;
    const ok = speak(pool[Math.floor(Math.random() * pool.length)], PRIO.attack);
    if (ok) usedAttacks.add(attack);
    return ok;
  } catch {
    return false;
  }
}

function hitLine(pool: string[]): boolean {
  try {
    const now = Date.now();
    if (now - lastHitAt < HIT_GAP_MS) return false;
    const id = pickNot(pool, lastHitId);
    if (!speak(id, PRIO.hit)) return false;
    lastHitAt = now;
    lastHitId = id;
    return true;
  } catch {
    return false;
  }
}

export function hitBoss(): boolean {
  return hitLine(HIT_BOSS_LINES);
}

export function hitPlayer(): boolean {
  return hitLine(HIT_PLAYER_LINES);
}

export function chaiLine(): boolean {
  try {
    if (Date.now() - lastHitAt < HIT_GAP_MS) return false;
    if (!speak("chai", PRIO.hit)) return false;
    lastHitAt = Date.now();
    lastHitId = "chai";
    return true;
  } catch {
    return false;
  }
}

export function phaseLine(pct: 60 | 25): boolean {
  return speak(pct === 60 ? "phase-60" : "phase-25", PRIO.phase);
}

export function truthStart(which: 0 | 1): boolean {
  return speak(which === 0 ? "truth-careful" : "truth-say-on-it", PRIO.story);
}

export function truthQuote(): boolean {
  return speak("truth-quote", PRIO.story);
}

export function truthVerdict(kind: "true" | "excuse" | "no"): boolean {
  const id = kind === "true" ? "truth-why" : kind === "excuse" ? "truth-excuse" : "truth-no";
  return speak(id, PRIO.story);
}

export function deathLine(deathCount: number): boolean {
  try {
    if (deathCount >= 3) return speak("death-recur", PRIO.phase);
    const id = pickNot(DEATH_LINES, lastDeath);
    lastDeath = id;
    return speak(id, PRIO.phase);
  } catch {
    return false;
  }
}

export function defeatLine(): boolean {
  return speak("defeat", PRIO.story);
}

// After "honestly, I can't": two seconds of silence, then the quiet line.
export function lastWordsLine(): void {
  try {
    if (lastWordsTimer !== null) clearTimeout(lastWordsTimer);
    lastWordsTimer = setTimeout(() => {
      lastWordsTimer = null;
      speak("defeat-cant", PRIO.story, 0.6);
    }, LAST_WORDS_DELAY_MS);
    lastWordsTimer?.unref?.();
  } catch {
    // Never throws.
  }
}

// Cuts the current line (audio and subtitle), e.g. on leaving the fight.
export function stopVoice(): void {
  try {
    stopSources();
    setDucked(false);
    subtitle(null);
  } catch {
    // Never throws.
  }
}

// Voice toggle, separate from the mute. Subtitles stay on either way.
export function setVoiceEnabled(on: boolean): void {
  try {
    voiceOn = !!on;
    if (!voiceOn) stopSources();
    if (!voiceOn) setDucked(false);
  } catch {
    // Never throws.
  }
}

// M key: mutes everything (sound, music and voice audio). Subtitles stay on.
export function muteAll(on: boolean): void {
  try {
    const m = !!on;
    setMuted(m);
    if (isMusicMuted() !== m) toggleMute();
    if (m) {
      stopSources();
      setDucked(false);
    }
  } catch {
    // Never throws.
  }
}

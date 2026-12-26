// THE YES-MAN voice. Pre-rendered lines in public/voice/<id>.mp3 (pre-rendered, never at runtime).
// Subtitles are always sent to the subtitle handler, even when audio is off or a file is missing.
// Safe on the server: nothing touches window at load, and nothing throws.
//
// API:
//   voiceFrame(fight, verdict)    the fight calls this once per step, before it clears fight.events
//   playClip(id), loadClip(id), preloadVoice(ids), pickIntroLine(weapon, lies)   the intro
//   voiceLine(id)                 any line by id; an unknown id does nothing
//   setSubtitleHandler(fn)        fn(null | { id, text }) on every line start and end; default draws a caption
//   beginFight(retry)             call at fight start; retry = true skips intro lines and resets throttles
//   introGeneric()                one of the five general intro lines (call after the rarity slam/title hit)
//   introRarity(rarity)           a weapon line; call only after the slam/title hit, not during it
//   attackCall(attack)            on the first use of each attack, then 1 in 3
//   hitBoss() / hitPlayer() / chaiLine()   hit reactions, at most one per 6 s, never the same twice running
//   phaseLine(60 | 25)            phase change line
//   truthStart(0 | 1), truthQuote(), truthVerdict("true" | "excuse" | "no")
//   deathLine(deathCount)         3rd death and later use the recurring line
//   defeatLine(), lastWordsLine() last words wait 2 s of silence before playing, quietly
//   setVoiceEnabled(on), muteAll(on)   muteAll also mutes sound and music; subtitles stay on

import { BOSS } from "./contract.ts";
import { BOSS_FLAGS } from "./flags.ts";
import type { Fight, Rarity } from "./contract.ts";
import { isMuted, setMuted } from "../sound.ts";
import { FLAGS } from "../flags.ts";
import { isMusicMuted, toggleMute } from "../music.ts";
import { duck, isHidden, mixer, resume } from "../score.ts";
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
  "intro-broken-1": "You brought... that?",
  "intro-broken-2": "Nothing finished. My favorite kind of day.",
  "intro-common-1": "You call that a day?",
  "intro-common-2": "Barely anything done. Should I clap?",
  "intro-rare-1": "Halfway. Like everything you do.",
  "intro-rare-2": "You finished some of it. How brave.",
  "intro-epic-1": "So you can finish things. Interesting.",
  "intro-epic-2": "Better than usual. Still not enough.",
  "intro-legendary-1": "You've been working. I don't like that.",
  "intro-legendary-2": "Who taught you to finish things?",
  "intro-mythical-1": "No. No, you always say almost.",
  "intro-mythical-2": "Put that down. Please.",
  "intro-nolies": "You didn't lie today. Then what am I made of?",
  "intro-manylies": "Every word of me is yours.",
  "atk-copy": "Same excuse. Different person.",
  "atk-reschedule": "Can we push this?",
  "atk-typing": "I'm typing...",
  "atk-calendar": "You're double booked.",
  "atk-mute": "You're on mute.",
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
const UNLOCK_WAIT_MS = 300;

const ATTACK_LINES: Record<string, string[]> = {
  thumb: ["atk-thumb-1", "atk-thumb-2"],
  excuses: ["atk-excuses-1", "atk-excuses-2"],
  deadline: ["atk-deadline"],
  notify: ["atk-notify-1", "atk-notify-2"],
  replyall: ["atk-replyall"],
  typing: ["atk-typing"],
  calendar: ["atk-calendar"],
  reschedule: ["atk-reschedule"],
  copy: ["atk-copy"],
};
const HIT_BOSS_LINES = ["hitboss-1", "hitboss-2", "hitboss-3", "hitboss-4"];
const HIT_PLAYER_LINES = ["hitplayer-1", "hitplayer-2", "hitplayer-3", "atk-mute"];
const DEATH_LINES = ["death-1", "death-2", "death-3"];
const INTRO_GENERIC = ["intro-late", "intro-lunch", "intro-standing", "intro-built", "intro-almost"];
const INTRO_LAST_KEY = "yesman.intro";

// The lines that can open the reaction shot for a weapon.
export function introPool(weapon: Rarity): string[] {
  const pool = [`intro-${weapon}-1`, `intro-${weapon}-2`];
  return weapon === "legendary" || weapon === "mythical" ? [`intro-${weapon}`, ...pool] : pool;
}

let lastIntro: string | null = null; // also kept when storage is blocked

/** Random line for this weapon and lie count, never the one heard last time. */
export function pickIntroLine(weapon: Rarity, lies: number): string {
  let last = lastIntro;
  try {
    last = lastIntro ?? localStorage.getItem(INTRO_LAST_KEY);
  } catch {
    // no storage: remembered until the page closes
  }
  const special =
    lies === 0 && Math.random() < 1 / 2 ? "intro-nolies" : lies >= 3 && Math.random() < 1 / 3 ? "intro-manylies" : null;
  const id = special && special !== last ? special : pickNot(introPool(weapon), last);
  lastIntro = id;
  try {
    localStorage.setItem(INTRO_LAST_KEY, id);
  } catch {
    // no storage
  }
  return id;
}

let subtitle: (s: Subtitle) => void = showCaption;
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
let master: any = null;
let echoIn: any = null;
let graphCtx: any = null;
const buffers = new Map<string, Promise<any | null>>();

let captionEl: any = null;

// Fight subtitles. The intro draws its own on its canvas.
function showCaption(s: Subtitle): void {
  try {
    const doc: any = (globalThis as any).document;
    if (!doc?.body) return;
    if (!s) {
      captionEl?.remove();
      captionEl = null;
      return;
    }
    if (!captionEl) {
      captionEl = doc.createElement("div");
      captionEl.setAttribute("data-testid", "boss-caption");
      captionEl.setAttribute("aria-live", "polite");
      captionEl.style.cssText =
        "position:fixed;left:50%;top:14vh;transform:translateX(-50%);z-index:200;pointer-events:none;width:max-content;" +
        "max-width:88vw;padding:6px 12px;border-radius:6px;background:rgba(0,0,0,.85);color:#f4f4f6;" +
        "font:700 clamp(14px,2.2vw,22px) ui-monospace,monospace;text-align:center";
      doc.body.appendChild(captionEl);
    }
    captionEl.textContent = s.text;
  } catch {
    // Captions are decoration.
  }
}

export function setSubtitleHandler(fn: (s: Subtitle) => void): void {
  try {
    subtitle = typeof fn === "function" ? fn : () => {};
  } catch {
    // Never throws.
  }
}

function getContext(): any {
  try {
    const c = mixer()?.c ?? null;
    if (c && ctx !== c) {
      ctx = c;
      buffers.clear();
    }
    return c;
  } catch {
    return null;
  }
}

function ensureGraph(c: any): void {
  if (graphCtx === c && master) return;
  master = c.createGain();
  master.gain.value = VOICE_LEVEL;
  master.connect(mixer()!.voice);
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
  return FLAGS.BOSS_VOICE && voiceOn && !isMuted() && !isHidden();
}

/** Fetches and decodes public/voice/<id>.mp3 once. Null when voice is off, or no file/audio. */
export function loadClip(id: string): Promise<any | null> {
  if (!FLAGS.BOSS_VOICE) return Promise.resolve(null);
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

let loading: Promise<unknown> = Promise.resolve();

/** Loads clips one after another, in the order asked: intro clips first, fight clips after. */
export function preloadVoice(ids: string[]): Promise<unknown> {
  if (!FLAGS.BOSS_VOICE) return Promise.resolve();
  for (const id of ids) loading = loading.then(() => loadClip(id));
  return loading;
}

export const fightClipIds = (): string[] => Object.keys(VOICE_TEXT).filter((id) => !id.startsWith("intro-"));

let activeClipCut: (() => void) | null = null;

/** Plays one intro clip, dry. Returns a function that cuts it within 0.1 s. */
export function playClip(id: string, onMissing?: () => void): () => void {
  if (!FLAGS.BOSS_VOICE) return () => {};
  let cut = false;
  let src: any = null;
  let gain: any = null;
  stopVoice(); // one voice at a time
  if (audible()) {
    loadClip(id)
      .then(async (buf) => {
        if (cut || !audible()) return;
        const c = getContext();
        if (!buf || !c) return void onMissing?.();
        if (c.state !== "running") {
          // sound still locked by the browser: a line that would start after its caption is dropped
          const asked = Date.now();
          await c.resume?.();
          if (cut || !audible() || Date.now() - asked > UNLOCK_WAIT_MS) return;
        }
        gain = c.createGain();
        gain.connect(mixer()!.voice);
        src = c.createBufferSource();
        src.buffer = buf;
        src.connect(gain);
        src.start();
      })
      .catch(() => {});
  }
  const cutClip = () => {
    if (activeClipCut === cutClip) activeClipCut = null;
    cut = true;
    try {
      const c = getContext();
      if (!c) return;
      const now = c.currentTime;
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + 0.05);
      src.stop(now + 0.06);
    } catch {
      // nothing was playing
    }
  };
  activeClipCut = cutClip;
  return cutClip;
}

function setDucked(on: boolean): void {
  try {
    if (ducked === on) return;
    ducked = on;
    duck(on, "voice"); // the music bus dips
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
      stopSources(); // while the browser locks sound, started lines wait and would all play at once later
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
  resume();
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

/** Shows a subtitle-only line without attempting to fetch an audio file. */
export function subtitleOnly(id: string, text: string, prio = PRIO.story): boolean {
  try {
    if (current && prio < current.prio) return false;
    stopSources();
    const token = ++seq;
    current = { prio, token, timer: null, sources: [] };
    subtitle({ id, text });
    const fallback = Math.max(LINE_FALLBACK_MIN, text.length * LINE_FALLBACK_PER_CHAR);
    finishAfter(token, fallback);
    return true;
  } catch {
    return false;
  }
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
    loadClip(id)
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
    return speak(pickNot(introPool(rarity), null), PRIO.story);
  } catch {
    return false;
  }
}

export function attackCall(attack: string): boolean {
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

// A line by id, for callers that have no function of their own. Unknown ids do nothing.
export function voiceLine(id: string): boolean {
  return speak(id, PRIO.attack);
}

// ---- the fight ----
let fight: Fight | null = null;
let lastMode: Fight["mode"] | null = null;
let deaths = 0;
let breaks = 0; // the number of the latest truth break, taken from the fight so a retry does not start over
let judged = false;
let lastStand = false; // the final attack's line has been said
let queued: (() => boolean)[] = []; // lines that wait for him to finish

/** Once per fixed step, before fight.events is cleared. `verdict` is the truth break's, once it is in. */
export function voiceFrame(f: Fight, verdict: { ok: boolean } | null = null): void {
  try {
    if (f !== fight) {
      const retry = lastMode === "dead";
      if (!retry) deaths = 0;
      fight = f;
      lastMode = f.mode;
      breaks = 0;
      lastStand = false;
      queued = [];
      beginFight(retry);
      if (!retry && !f.setup.bossHp && (f.setup.weapon === "legendary" || f.setup.weapon === "mythical")) {
        subtitleOnly("intro-prepared", "You came prepared. So did I.");
      }
      void preloadVoice(fightClipIds());
    }
    for (const e of f.events) {
      if (e.type === "warn") attackCall(e.attack);
      else if (e.type === "hurt") hitPlayer();
      else if (e.type === "hit") hitBoss();
      else if (e.type === "chai") chaiLine();
      else if (e.type === "break" || (e.type === "beat" && e.beat === "silence")) hush();
      else if (e.type === "beat" && e.beat === "line") phaseLine(60);
      else if (e.type === "clone" && e.what === "in") speak("atk-replyall", PRIO.attack);
    }
    if (f.mode !== lastMode) {
      const before = lastMode;
      lastMode = f.mode;
      queued = [];
      if (f.mode === "truth") {
        judged = false;
        breaks = f.boss?.truthDone || breaks + 1;
        truthStart(breaks === 1 ? 0 : 1);
        if (f.truthIndex >= 0) queued.push(truthQuote);
      } else if (f.mode === "dead") deathLine(++deaths);
      else if (f.mode === "won") defeatLine();
      else if (before === "truth") {
        // two bars: silence after the first break (his line comes on its beat); the second bar's "25" is the final attack's
        if (f.boss?.phase === "down") hush();
        else if (f.boss?.bar !== 2 || !BOSS_FLAGS.ULTIMATE) queued.push(() => phaseLine(breaks === 1 ? 60 : 25));
      }
    }
    // read from the fight, not an event: an answer that finishes him starts this outside a step
    if (f.ult?.stage === "stop" && !lastStand) {
      lastStand = true;
      hush();
      phaseLine(25);
    }
    if (f.mode === "truth" && verdict && !judged) {
      judged = true;
      queued = [];
      truthVerdict(f.truthIndex < 0 ? "no" : verdict.ok ? "true" : "excuse");
    }
    if (!current) queued.shift()?.();
    else if (!audible()) {
      // muted mid-line: silent at once, the subtitle stays for its time
      for (const s of current.sources) s.stop();
      current.sources = [];
    }
  } catch {
    // Voice is decoration. Never throw into the game.
  }
}

// Silence inside the fight: the line stops and nothing waits to be said.
function hush(): void {
  queued = [];
  stopSources();
  setDucked(false);
  subtitle(null);
}

// Cuts the current line (audio and subtitle), e.g. on leaving the fight.
export function stopVoice(): void {
  try {
    activeClipCut?.();
    if (lastWordsTimer !== null) clearTimeout(lastWordsTimer);
    lastWordsTimer = null;
    queued = [];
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

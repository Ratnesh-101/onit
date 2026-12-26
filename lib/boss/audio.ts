// THE YES-MAN boss audio. Procedural Web Audio only, no asset files.
// bossMusic: an original minor-key chiptune theme that thickens each phase
// (more layers, faster tempo, a sawtooth bass and a harmony lead in phase 3).
// sfx: one sound per fight event, and a distinct warning sound per attack.
// forgeNote: a rising pentatonic note for each forged task.
// Safe to import and call on the server: nothing touches window or
// AudioContext at module load, and nothing here throws.

import type { BossAttack, FightEvent } from "./contract.ts";
import { isMuted } from "../sound.ts";
import { isMusicMuted, stopMusic } from "../music.ts";
import { mixer, resume } from "../score.ts";
import { parryCue } from "./parrysound.ts";

type ActivePhase = 1 | 2 | 3;

const BOSS_LEVEL = 0.4; // bus level for the boss theme
const SFX_PEAK = 0.07; // effects are quiet by design, like lib/sound.ts
const LOOKAHEAD = 0.12; // seconds of audio scheduled ahead of the clock
const WAKE_MS = 25; // the timer only wakes the scheduler
const FADE_OUT = 0.08; // seconds to ramp the boss bus to silence
const STOP_DELAY_MS = 150; // disconnect the old bus after the ramp
const FORGE_MAX = 14; // forged-task notes stop rising here
const CHORD_ROOTS = [45, 41, 48, 43]; // A2 F2 C3 G2: Am F C G, one per bar
const LEAD_BASE = 69; // A4
const MOTIF = [0, 3, 7, 5, 3, 0, -2, 0];
const MOTIF_LOW = [-5, -2, 2, 0, -2, -5, -7, -5];
const MOTIF_END = [7, 5, 3, 0, -2, -4, -5, -2];
const MELODY = [MOTIF, MOTIF, MOTIF_LOW, MOTIF_END]; // per bar, 8 notes each
const ARP = [0, 3, 7, 12];
const FORGE_SCALE = [0, 2, 4, 7, 9]; // major pentatonic

let ac: any = null;
let noiseBuf: any = null;
let noiseFor: any = null;

let phase: 0 | 1 | 2 | 3 = 0; // 0 = off
let timer: any = null;
let bus: any = null;
let waves: { lead: any; arp: any } | null = null;
let step = 0;
let nextTime = 0;

function mtof(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

// PeriodicWave for a pulse of the given duty (same series as lib/music.ts).
function makePulse(c: any, duty: number): any {
  const n = 32;
  const real = new Float32Array(n + 1);
  const imag = new Float32Array(n + 1);
  for (let k = 1; k <= n; k++) {
    const x = 2 * Math.PI * k * duty;
    real[k] = Math.sin(x) / (k * Math.PI);
    imag[k] = (1 - Math.cos(x)) / (k * Math.PI);
  }
  return c.createPeriodicWave(real, imag);
}

function getNoise(c: any): any {
  if (noiseBuf && noiseFor === c) return noiseBuf;
  const rate = c.sampleRate || 44100;
  const len = Math.max(1, Math.floor(rate * 0.5));
  const buf = c.createBuffer(1, len, rate);
  const data: Float32Array = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  noiseBuf = buf;
  noiseFor = c;
  return buf;
}

// The shared context. A different one invalidates any running boss track.
function getContext(): any {
  try {
    const m = mixer();
    if (!m) return null;
    if (ac !== m.c) {
      halt();
      ac = m.c;
    }
    return ac;
  } catch {
    ac = null;
    return null;
  }
}

// The shared context is managed by lib/score.ts (mixer()).
// One tone with a short attack and release, so nothing clicks.
function tone(c: any, dest: any, at: number, freq: number, dur: number, wave: any, peak: number, glideTo?: number): void {
  const o = c.createOscillator();
  const g = c.createGain();
  if (typeof wave === "string") o.type = wave;
  else o.setPeriodicWave(wave);
  o.frequency.setValueAtTime(freq, at);
  if (glideTo !== undefined) o.frequency.exponentialRampToValueAtTime(glideTo, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g);
  g.connect(dest);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function noiseBurst(c: any, dest: any, at: number, dur: number, peak: number, filter: string, freq: number): void {
  const src = c.createBufferSource();
  const f = c.createBiquadFilter();
  const g = c.createGain();
  src.buffer = getNoise(c);
  f.type = filter;
  f.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(peak, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f);
  f.connect(g);
  g.connect(dest);
  src.start(at);
  src.stop(at + dur + 0.02);
}

// Warning sounds: each attack has its own shape, so the player can tell them apart by ear.
function warnSound(c: any, dest: any, t: number, attack: BossAttack): void {
  switch (attack) {
    case "thumb": case "reschedule": // deep thud
      tone(c, dest, t, 110, 0.5, "sine", 0.35, 40);
      noiseBurst(c, dest, t, 0.12, 0.2, "lowpass", 400);
      break;
    case "excuses": case "copy": // two quick chirps
      tone(c, dest, t, 1400, 0.07, "triangle", 0.12);
      tone(c, dest, t + 0.12, 1400, 0.07, "triangle", 0.12);
      break;
    case "deadline": case "calendar": // ticking clock
      for (let k = 0; k < 6; k++) tone(c, dest, t + k * 0.09, 2200, 0.02, "square", 0.05);
      break;
    case "notify": case "typing": // falling bell pair
      tone(c, dest, t, 1318.5, 0.18, "triangle", 0.14);
      tone(c, dest, t + 0.16, 987.8, 0.3, "triangle", 0.14);
      break;
    case "replyall": // rising then falling siren
      tone(c, dest, t, 500, 0.6, "sawtooth", 0.08, 1000);
      tone(c, dest, t + 0.6, 1000, 0.6, "sawtooth", 0.08, 500);
      break;
    default:
      tone(c, dest, t, 600, 0.1, "square", 0.08);
  }
}

// Boss music. Density by phase:
//   1: kick, snare, sparse bass, quarter-note lead
//   2: + offbeat hats, eighth-note bass, sixteenth arpeggio, lead on eighths
//   3: + sawtooth bass with octave jumps, harmony lead, hat roll, faster tempo
function stepSeconds(ph: ActivePhase): number {
  const bpm = ph === 1 ? 132 : ph === 2 ? 148 : 164;
  return 60 / bpm / 4; // sixteenth notes
}

function scheduleStep(c: any, dest: any, ph: ActivePhase, n: number, t: number, dur: number): void {
  const w = waves;
  if (!w) return;
  const s = n % 16;
  const bar = Math.floor(n / 16) % 4;
  const root = CHORD_ROOTS[bar];

  // Bass
  if (ph === 1) {
    if (s === 0 || s === 8) tone(c, dest, t, mtof(root), dur * 7, "triangle", 0.09);
  } else if (s % 2 === 0) {
    if (ph === 2) tone(c, dest, t, mtof(root), dur * 1.8, "triangle", 0.09);
    else tone(c, dest, t, mtof(root + (s % 4 === 2 ? 12 : 0)), dur * 1.8, "sawtooth", 0.035);
  }

  // Lead (pulse 12.5%). Phase 1 plays quarter notes, later phases eighths.
  if (ph === 1 ? s % 4 === 0 : s % 2 === 0) {
    const off = MELODY[bar][s / 2];
    const len = ph === 1 ? dur * 3 : dur * 1.8;
    tone(c, dest, t, mtof(LEAD_BASE + off), len, w.lead, 0.05);
    if (ph === 3) tone(c, dest, t, mtof(LEAD_BASE + off + 7), len, w.lead, 0.03);
  }

  // Arpeggio (phase 2 and up)
  if (ph >= 2) tone(c, dest, t, mtof(root + 24 + ARP[n % 4]), dur * 0.9, w.arp, 0.025);

  // Drums
  const kicks = ph === 1 ? [0, 8] : ph === 2 ? [0, 6, 8, 14] : [0, 6, 8, 10, 14];
  if (kicks.indexOf(s) >= 0) tone(c, dest, t, 150, 0.12, "sine", 0.3, 40);
  if (s === 4 || s === 12) noiseBurst(c, dest, t, 0.12, 0.12, "highpass", 1500);
  if (ph >= 2 && s % 2 === 1) noiseBurst(c, dest, t, 0.04, 0.035, "highpass", 7000);
  if (ph === 3) {
    if (s % 2 === 0) noiseBurst(c, dest, t, 0.03, 0.02, "highpass", 7000);
    if (s === 14 || s === 15) noiseBurst(c, dest, t, dur * 0.8, 0.06, "highpass", 2500);
  }
}

// Lookahead scheduler. Runs on a timer, schedules by AudioContext time.
function pump(): void {
  try {
    const c = ac;
    if (!c || !bus || phase === 0) return;
    const ph: ActivePhase = phase;
    const now: number = c.currentTime;
    if (nextTime < now) nextTime = now + 0.02;
    const silent = isMusicMuted() || isMuted();
    while (nextTime < now + LOOKAHEAD) {
      const dur = stepSeconds(ph);
      // Muted steps still advance, so unmuting lands on the right bar.
      if (!silent) scheduleStep(c, bus, ph, step, nextTime, dur * 0.9);
      step += 1;
      nextTime += dur;
    }
  } catch {
    // Music is decoration. Never throw into the game.
  }
}

// Ramps the boss bus to silence and stops the scheduler. Safe to call anytime.
function halt(): void {
  try {
    phase = 0;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    const b = bus;
    bus = null;
    waves = null;
    if (b && ac) {
      const now: number = ac.currentTime;
      b.gain.cancelScheduledValues(now);
      b.gain.setValueAtTime(b.gain.value, now);
      b.gain.linearRampToValueAtTime(0, now + FADE_OUT);
      const h: any = setTimeout(() => {
        try {
          b.gain.disconnect();
        } catch {
          // ignore
        }
      }, STOP_DELAY_MS);
      h?.unref?.();
    }
  } catch {
    // Never throws.
  }
}

// Phase 1-3 starts or changes the boss theme and stops the normal music.
// "off" silences the boss theme. The normal music is left to the caller.
export function bossMusic(p: 1 | 2 | 3 | "off"): void {
  try {
    if (p !== 1 && p !== 2 && p !== 3) {
      halt();
      return;
    }
    stopMusic();
    if (isMusicMuted()) {
      halt();
      return;
    }
    const c = getContext();
    if (!c) return;
    resume();
    if (!bus) {
      bus = c.createGain();
      bus.gain.setValueAtTime(0, c.currentTime);
      bus.gain.linearRampToValueAtTime(BOSS_LEVEL, c.currentTime + 0.1);
      bus.connect(mixer()!.music);
      waves = { lead: makePulse(c, 0.125), arp: makePulse(c, 0.5) };
      step = 0;
      nextTime = c.currentTime + 0.05;
    }
    phase = p;
    if (timer === null) {
      pump();
      timer = setInterval(pump, WAKE_MS);
      timer?.unref?.();
    }
  } catch {
    halt();
  }
}

// Dips the boss theme (to 60%) while the Yes-Man talks. Safe to call anytime.
export function duckBoss(on: boolean): void {
  try {
    if (!bus || !ac) return;
    const now: number = ac.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(on ? BOSS_LEVEL * 0.6 : BOSS_LEVEL, now + 0.1);
  } catch {
    // Never throws.
  }
}

// One sound per fight event. Respects the sound mute.
export function sfx(e: FightEvent): void {
  try {
    if (!e || isMuted()) return;
    const c = getContext();
    if (!c) return;
    resume();
    const d = mixer()!.effects;
    const t: number = c.currentTime + 0.005;
    switch (e.type) {
      case "jump":
        tone(c, d, t, 300, 0.08, "square", SFX_PEAK, 600);
        break;
      case "dash":
        noiseBurst(c, d, t, 0.18, SFX_PEAK, "bandpass", 2500);
        break;
      case "slash":
        noiseBurst(c, d, t, 0.08, SFX_PEAK, "highpass", 3000);
        tone(c, d, t, 900, 0.06, "triangle", SFX_PEAK, 400);
        break;
      case "hit":
        tone(c, d, t, 200, 0.12, "square", SFX_PEAK, 80);
        noiseBurst(c, d, t, 0.06, SFX_PEAK, "highpass", 1000);
        break;
      case "hurt":
        tone(c, d, t, 300, 0.25, "sawtooth", SFX_PEAK, 120);
        break;
      case "chai":
        tone(c, d, t, 523.25, 0.06, "triangle", SFX_PEAK);
        tone(c, d, t + 0.07, 659.25, 0.06, "triangle", SFX_PEAK);
        tone(c, d, t + 0.14, 783.99, 0.1, "triangle", SFX_PEAK);
        break;
      case "wave":
        tone(c, d, t, 150, 0.25, "sawtooth", SFX_PEAK, 320);
        break;
      case "reflect":
        tone(c, d, t, 1200, 0.1, "square", SFX_PEAK, 1800);
        tone(c, d, t + 0.08, 2400, 0.06, "square", SFX_PEAK * 0.6);
        break;
      case "win":
        tone(c, d, t, 523.25, 0.12, "triangle", SFX_PEAK);
        tone(c, d, t + 0.12, 659.25, 0.12, "triangle", SFX_PEAK);
        tone(c, d, t + 0.24, 783.99, 0.12, "triangle", SFX_PEAK);
        tone(c, d, t + 0.36, 1046.5, 0.4, "triangle", SFX_PEAK);
        break;
      case "death":
        tone(c, d, t, 400, 0.6, "sawtooth", SFX_PEAK, 40);
        break;
      case "warn":
        warnSound(c, d, t, e.attack);
        break;
      case "truth":
        tone(c, d, t, 440, 0.12, "triangle", SFX_PEAK);
        tone(c, d, t + 0.18, 440, 0.12, "triangle", SFX_PEAK);
        tone(c, d, t + 0.36, 660, 0.3, "triangle", SFX_PEAK);
        break;
      case "shatter":
        noiseBurst(c, d, t, 0.2, SFX_PEAK, "highpass", 4000);
        tone(c, d, t, 2000, 0.15, "triangle", SFX_PEAK * 0.7, 800);
        break;
      case "break": // the floor drops out
        tone(c, d, t, 220, 0.9, "sine", SFX_PEAK * 2, 40);
        noiseBurst(c, d, t, 0.5, SFX_PEAK, "lowpass", 900);
        break;
      case "beat":
        if (e.beat === "phone") {
          for (const at of [0, 0.22]) tone(c, d, t + at, 150, 0.16, "square", SFX_PEAK);
        } else if (e.beat === "typed") {
          for (let k = 0; k < 4; k++) tone(c, d, t + k * 0.06, 1700 + k * 60, 0.025, "square", SFX_PEAK * 0.6);
        } else if (e.beat === "refill") {
          tone(c, d, t, 180, 0.8, "sawtooth", SFX_PEAK, 1100);
          tone(c, d, t, 360, 0.8, "triangle", SFX_PEAK, 2200);
        }
        break;
      case "dull":
        tone(c, d, t, 110, 0.07, "sine", SFX_PEAK * 1.5, 70);
        break;
      case "clone":
        if (e.what === "in") tone(c, d, t, 90, 0.5, "sawtooth", SFX_PEAK, 260);
        else if (e.what === "out") tone(c, d, t, 260, 0.35, "triangle", SFX_PEAK, 60);
        else noiseBurst(c, d, t, 0.15, SFX_PEAK, "bandpass", 900);
        break;
      case "ult":
        switch (e.beat) {
          case "stop":
            tone(c, d, t, 70, 1.2, "sine", SFX_PEAK * 2, 35);
            break;
          case "charge":
            tone(c, d, t, 80, 2.4, "sawtooth", SFX_PEAK, 640);
            break;
          case "throw":
            noiseBurst(c, d, t, 0.3, SFX_PEAK, "bandpass", 1400);
            break;
          case "thud":
            tone(c, d, t, 130, 0.18, "sine", 0.3, 45);
            break;
          case "flash":
            tone(c, d, t, 1760, 0.12, "square", SFX_PEAK * 1.4);
            break;
          case "receipt":
            for (const f of [523.25, 659.25, 783.99, 1046.5]) tone(c, d, t, f, 0.9, "triangle", SFX_PEAK);
            parryCue("perfect");
            break;
          case "normal":
            parryCue("ting");
            break;
          case "miss":
            tone(c, d, t, 260, 0.4, "sawtooth", SFX_PEAK * 1.3, 60);
            break;
          case "shatter":
            noiseBurst(c, d, t, 0.6, SFX_PEAK * 1.5, "highpass", 3000);
            tone(c, d, t, 2200, 0.3, "triangle", SFX_PEAK, 500);
            break;
          default:
            break;
        }
        break;
      case "parrySignal":
        parryCue("chime");
        break;
      case "redWarn":
        parryCue("thud");
        break;
      case "parry":
        parryCue(e.outcome === "perfect" ? "perfect" : "ting");
        break;
      default:
        break;
    }
  } catch {
    // Audio is decoration. Never throw into the game.
  }
}

// The soft note for a lesson done.
export function ding(): void {
  try {
    if (isMuted()) return;
    const c = getContext();
    if (!c) return;
    resume();
    tone(c, mixer()!.effects, c.currentTime + 0.005, 1046.5, 0.18, "sine", 0.08);
  } catch {
    // Never throws.
  }
}

// The rising note for each forged task. Index 0 is the lowest; it rises on a pentatonic scale.
export function forgeNote(i: number): void {
  try {
    if (isMuted()) return;
    const c = getContext();
    if (!c) return;
    resume();
    const raw = Number.isFinite(i) ? Math.floor(i) : 0;
    const n = Math.min(FORGE_MAX, Math.max(0, raw));
    const midi = 72 + 12 * Math.floor(n / 5) + FORGE_SCALE[n % 5];
    const t: number = c.currentTime + 0.005;
    tone(c, mixer()!.effects, t, mtof(midi), 0.14, "triangle", 0.1);
    tone(c, mixer()!.effects, t, mtof(midi) * 2, 0.06, "square", 0.02);
  } catch {
    // Never throws.
  }
}

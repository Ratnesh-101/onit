import { isHidden, mixer, resume } from "./score.ts";

// Tiny WebAudio 8-bit synth. No asset files. Safe to import on the server:
// nothing touches window or AudioContext at module load, and play() never throws.

export type SoundName =
  | "message"
  | "send"
  | "typing"
  | "busted"
  | "tick"
  | "done"
  | "win"
  | "lose"
  | "pop"
  | "chime"
  | "chimeLow"
  | "alarm"
  | "buzz";

type Wave = "square" | "triangle" | "sawtooth";

// One note: start (s from now), frequency (Hz), end frequency for a glide (Hz, optional), duration (s), wave.
interface Note {
  at: number;
  freq: number;
  glideTo?: number;
  dur: number;
  wave: Wave;
}

// Quiet by design: peak gain per note is kept low.
const PEAK = 0.06;

const SOUNDS: Record<SoundName, Note[]> = {
  message: [
    { at: 0, freq: 880, dur: 0.07, wave: "square" },
    { at: 0.08, freq: 1320, dur: 0.1, wave: "square" },
  ],
  send: [{ at: 0, freq: 523, glideTo: 784, dur: 0.12, wave: "square" }],
  typing: [{ at: 0, freq: 220, dur: 0.02, wave: "triangle" }],
  busted: [
    { at: 0, freq: 420, glideTo: 90, dur: 0.35, wave: "sawtooth" },
    { at: 0.36, freq: 60, dur: 0.12, wave: "square" },
  ],
  tick: [{ at: 0, freq: 1000, dur: 0.02, wave: "square" }],
  done: [
    { at: 0, freq: 523, dur: 0.09, wave: "square" },
    { at: 0.09, freq: 659, dur: 0.09, wave: "square" },
    { at: 0.18, freq: 784, dur: 0.09, wave: "square" },
    { at: 0.27, freq: 1047, dur: 0.18, wave: "square" },
  ],
  win: [
    { at: 0, freq: 523, dur: 0.12, wave: "square" },
    { at: 0.12, freq: 659, dur: 0.12, wave: "square" },
    { at: 0.24, freq: 784, dur: 0.12, wave: "square" },
    { at: 0.36, freq: 1047, dur: 0.12, wave: "square" },
    { at: 0.48, freq: 784, dur: 0.1, wave: "square" },
    { at: 0.58, freq: 1047, dur: 0.35, wave: "square" },
  ],
  lose: [
    { at: 0, freq: 392, dur: 0.18, wave: "sawtooth" },
    { at: 0.18, freq: 349, dur: 0.18, wave: "sawtooth" },
    { at: 0.36, freq: 311, dur: 0.18, wave: "sawtooth" },
    { at: 0.54, freq: 262, dur: 0.4, wave: "sawtooth" },
  ],
  pop: [{ at: 0, freq: 340, glideTo: 680, dur: 0.08, wave: "triangle" }],
  // Warm ascending chime (C5-E5-G5-C6)
  chime: [
    { at: 0.0, freq: 523.25, dur: 0.35, wave: "triangle" },
    { at: 0.12, freq: 659.25, dur: 0.35, wave: "triangle" },
    { at: 0.24, freq: 783.99, dur: 0.35, wave: "triangle" },
    { at: 0.36, freq: 1046.5, dur: 0.6, wave: "triangle" },
  ],
  // Lower chime an octave down (C4-E4-G4-C5)
  chimeLow: [
    { at: 0.0, freq: 261.63, dur: 0.4, wave: "triangle" },
    { at: 0.14, freq: 329.63, dur: 0.4, wave: "triangle" },
    { at: 0.28, freq: 392.0, dur: 0.4, wave: "triangle" },
    { at: 0.42, freq: 523.25, dur: 0.65, wave: "triangle" },
  ],
  // Insistent triple-beep alarm, two bursts (A5)
  alarm: [
    { at: 0.0, freq: 880, dur: 0.12, wave: "square" },
    { at: 0.18, freq: 880, dur: 0.12, wave: "square" },
    { at: 0.36, freq: 880, dur: 0.12, wave: "square" },
    { at: 0.72, freq: 880, dur: 0.12, wave: "square" },
    { at: 0.9, freq: 880, dur: 0.12, wave: "square" },
    { at: 1.08, freq: 880, dur: 0.12, wave: "square" },
  ],
  // Phone-vibration style double buzz
  buzz: [
    { at: 0.0, freq: 130, glideTo: 105, dur: 0.15, wave: "sawtooth" },
    { at: 0.24, freq: 130, glideTo: 105, dur: 0.15, wave: "sawtooth" },
  ],
};

// The one mute state: music, effects, voice and the boss song all read it.
const MUTE_KEY = "onit.musicMuted";
let muted = readStoredMute();
const listeners = new Set<() => void>();

function readStoredMute(): boolean {
  try {
    return globalThis.localStorage?.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setMuted(m: boolean): void {
  muted = !!m;
  try {
    globalThis.localStorage?.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Storage can be blocked. The mute still holds for this session.
  }
  // told even when unchanged: a settings reset uses this to redraw
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Never throws.
    }
  }
}

export function onMuteChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function isMuted(): boolean {
  return muted;
}

export function play(name: SoundName): void {
  try {
    if (muted) return;
    const notes = SOUNDS[name];
    if (!notes) return;
    const out = mixer();
    if (!out || isHidden()) return;
    const ac = out.c;
    // Browsers suspend contexts until a user gesture; resuming is best-effort.
    resume();
    const now: number = ac.currentTime;
    for (const n of notes) {
      const start = now + n.at;
      const end = start + n.dur;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = n.wave;
      osc.frequency.setValueAtTime(n.freq, start);
      if (n.glideTo !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(n.glideTo, end);
      }
      // Short attack and release avoid clicks.
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(PEAK, start + 0.005);
      gain.gain.setValueAtTime(PEAK, Math.max(start + 0.005, end - 0.02));
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain);
      gain.connect(out.effects);
      osc.start(start);
      osc.stop(end + 0.01);
    }
  } catch {
    // Audio is decoration. Never throw into the game.
  }
}

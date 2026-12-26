// lib/boss/parrysound.ts: parry cues. Procedural Web Audio, no asset files.
// Silent when muted (lib/sound.ts). Safe to import on the server; nothing here throws.

import { isMuted } from "../sound.ts";

export type ParryCue = "chime" | "thud" | "ting" | "perfect";

/** Vibration per cue in ms; warning cues do not vibrate. */
export const PARRY_VIBRATE: Partial<Record<ParryCue, number>> = { ting: 15, perfect: 30 };

type Note = { at: number; freq: number; dur: number; wave: "sine" | "triangle" | "square"; peak: number; glideTo?: number };

const NOTES: Record<ParryCue, Note[]> = {
  // soft chime: parryable
  chime: [
    { at: 0, freq: 1046.5, dur: 0.18, wave: "sine", peak: 0.05 },
    { at: 0.04, freq: 1568, dur: 0.2, wave: "sine", peak: 0.035 },
  ],
  // low thud: dodge
  thud: [{ at: 0, freq: 120, glideTo: 45, dur: 0.25, wave: "sine", peak: 0.25 }],
  // metal ting: inharmonic partials
  ting: [
    { at: 0, freq: 2400, dur: 0.12, wave: "triangle", peak: 0.08 },
    { at: 0, freq: 3730, dur: 0.08, wave: "square", peak: 0.02 },
  ],
  // deeper TING, longer ring
  perfect: [
    { at: 0, freq: 1200, dur: 0.45, wave: "triangle", peak: 0.12 },
    { at: 0, freq: 1865, dur: 0.3, wave: "square", peak: 0.025 },
    { at: 0, freq: 600, dur: 0.35, wave: "sine", peak: 0.1 },
  ],
};

let ac: any = null;
let ctorUsed: unknown = null;

function getContext(): any {
  const g: any = globalThis as any;
  if (typeof g.window === "undefined") return null;
  const Ctor = g.AudioContext || g.webkitAudioContext;
  if (!Ctor) return null;
  if (ac && ctorUsed === Ctor) return ac;
  ac = new Ctor();
  ctorUsed = Ctor;
  return ac;
}

function vibrate(ms: number | undefined): void {
  try {
    const n: any = (globalThis as any).navigator;
    if (ms && typeof n?.vibrate === "function") n.vibrate(ms);
  } catch {
    // Unsupported or blocked: ignore.
  }
}

/** Plays one cue and, for parries, vibrates if the device supports it (mute does not stop vibration). */
export function parryCue(cue: ParryCue): void {
  vibrate(PARRY_VIBRATE[cue]);
  try {
    if (isMuted()) return;
    const c = getContext();
    if (!c) return;
    if (c.state === "suspended") c.resume?.()?.catch?.(() => {});
    const t: number = c.currentTime + 0.005;
    for (const n of NOTES[cue]) {
      const o = c.createOscillator();
      const g = c.createGain();
      const at = t + n.at;
      o.type = n.wave;
      o.frequency.setValueAtTime(n.freq, at);
      if (n.glideTo !== undefined) o.frequency.exponentialRampToValueAtTime(n.glideTo, at + n.dur);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(n.peak, at + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, at + n.dur);
      o.connect(g);
      g.connect(c.destination);
      o.start(at);
      o.stop(at + n.dur + 0.02);
    }
  } catch {
    // Audio is decoration. Never throw into the game.
  }
}

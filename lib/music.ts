// Tiny procedural WebAudio 8-bit background loop. No asset files.
// Safe to import and call on the server; never throws.

import { isMuted } from "./sound.ts";

type Wave = "square" | "triangle" | "sawtooth";

const STEP_MS = 220;
const MAX_LAYERS = 4;

const BASS_PATTERN = [110, 110, 130.81, 98, 110, 110, 146.83, 130.81];
const PAD_PATTERN = [220, 261.63, 293.66, 246.94, 220, 261.63, 329.63, 293.66];
const ARP_PATTERN = [440, 523.25, 659.25, 523.25, 440, 587.33, 659.25, 587.33];
const TENSION_PATTERN = [880, 0, 783.99, 0, 880, 987.77, 783.99, 0];

let running = false;
let layers = 0;
let step = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let ctx: any = null;

function getContext(): any {
  if (ctx) return ctx;
  try {
    const g: any = globalThis as any;
    if (typeof g.window === "undefined") return null;
    const Ctor = g.AudioContext || g.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    return ctx;
  } catch {
    return null;
  }
}

function playVoice(ac: any, freq: number, dur: number, peak: number, wave: Wave): void {
  if (freq <= 0) return;
  const now: number = ac.currentTime;
  const end = now + dur;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peak, now + 0.01);
  gain.gain.setValueAtTime(peak, Math.max(now + 0.01, end - 0.03));
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(end + 0.01);
}

function tick(): void {
  try {
    if (!running || isMuted()) return;
    const ac = getContext();
    if (!ac) return;
    if (ac.state === "suspended" && typeof ac.resume === "function") {
      ac.resume().catch(() => {});
    }

    const idx = step % BASS_PATTERN.length;
    step += 1;

    // Base layer: quiet bass pulse
    playVoice(ac, BASS_PATTERN[idx], 0.18, 0.025, "triangle");

    // Layer 1+: gentle pad
    if (layers >= 1) {
      playVoice(ac, PAD_PATTERN[idx], 0.2, 0.018, "triangle");
    }
    // Layer 2+: arpeggio
    if (layers >= 2) {
      playVoice(ac, ARP_PATTERN[idx], 0.12, 0.015, "square");
    }
    // Layer 3+: tension counter-pulse
    if (layers >= 3) {
      playVoice(ac, TENSION_PATTERN[idx], 0.09, 0.014, "square");
    }
    // Layer 4: urgent offbeat octave tick
    if (layers >= 4 && idx % 2 === 1) {
      playVoice(ac, 1046.5, 0.06, 0.012, "sawtooth");
    }
  } catch {
    // Music is decoration. Never throw into the game.
  }
}

export function startMusic(): void {
  try {
    if (running) return;
    running = true;
    step = 0;
    tick();
    timer = setInterval(tick, STEP_MS);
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

export function stopMusic(): void {
  try {
    running = false;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    step = 0;
  } catch {
    // Never throws.
  }
}

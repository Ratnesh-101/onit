// Intro-only synth cues (no asset files). Never throws; silent when the game is muted.
import { isMuted } from "../../sound.ts";
import { isHidden, mixer, resume } from "../../score.ts";
import type { CueId } from "./timeline.ts";

export type IntroAudio = {
  play(id: CueId, i?: number): void;
  /** The synth laugh that stands in for a missing voice file. Returns a function that cuts it. */
  laugh(): () => void;
};

export function createIntroAudio(): IntroAudio {
  let ac: AudioContext | null = null;
  let dest: AudioNode | null = null; // the effects bus, faded while he speaks
  let noise: AudioBuffer | null = null;

  const get = (): AudioContext | null => {
    const c: AudioContext | null = mixer()?.c ?? null;
    if (!c || c === ac) return c;
    ac = c;
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ac;
  };

  const env = (a: AudioContext, at: number, dur: number, peak: number): GainNode => {
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    g.connect(mixer()!.effects);
    return g;
  };

  const tone = (type: OscillatorType, from: number, to: number, dur: number, peak: number, delay = 0) => {
    const a = ac!;
    const at = a.currentTime + delay;
    const o = a.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + dur);
    o.connect(env(a, at, dur, peak));
    o.start(at);
    o.stop(at + dur + 0.02);
  };

  const hiss = (filter: BiquadFilterType, freq: number, dur: number, peak: number, delay = 0) => {
    const a = ac!;
    const at = a.currentTime + delay;
    const s = a.createBufferSource();
    s.buffer = noise;
    const f = a.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    s.connect(f);
    f.connect(env(a, at, dur, peak));
    s.start(at, Math.random() * 0.4);
    s.stop(at + dur + 0.02);
  };

  const sounds: Record<CueId, (i: number) => void> = {
    nine: () => { tone("sine", 660, 660, 0.5, 0.08); tone("sine", 440, 440, 0.6, 0.06, 0.12); },
    lamp: (i) => { hiss("bandpass", 1800 - i * 180, 0.07, 0.12); tone("sine", 190 - i * 15, 60, 0.14, 0.1); },
    buzz: () => { tone("sawtooth", 125, 100, 0.2, 0.16); tone("square", 63, 55, 0.2, 0.1); },
    fold: () => { tone("sine", 220, 40, 1.6, 0.12); hiss("lowpass", 400, 1.4, 0.07); },
    step: () => hiss("lowpass", 240, 0.11, 0.16),
    tap: (i) => { hiss("highpass", 2600, 0.025, 0.09); tone("square", 900 + (i % 4) * 90, 700, 0.025, 0.02); },
    door: () => tone("sine", 80, 45, 0.35, 0.2),
    voice: () => { for (let k = 0; k < 9; k++) tone("triangle", 150 - (k % 3) * 14, 118, 0.08, 0.07, k * 0.11); },
    chair: () => { tone("sawtooth", 210, 320, 0.5, 0.025); tone("sawtooth", 330, 180, 0.7, 0.025, 0.55); },
    stand: () => tone("sawtooth", 45, 95, 1.0, 0.09),
    cloth: () => { for (let k = 0; k < 8; k++) tone("triangle", 500 + k * 70, 900 + k * 70, 0.06, 0.05, k * 0.07); },
    snap: () => { hiss("highpass", 1500, 0.05, 0.3); tone("square", 1400, 300, 0.04, 0.1); },
    crack: () => { for (let k = 0; k < 4; k++) hiss("highpass", 3000, 0.04, 0.22, k * 0.035); tone("sine", 110, 50, 0.3, 0.18); },
    rise: () => tone("sine", 180, 720, 1.2, 0.04),
    slam: () => { tone("sine", 140, 35, 0.6, 0.45); hiss("lowpass", 900, 0.25, 0.3); tone("square", 523, 523, 0.3, 0.05); tone("square", 784, 784, 0.4, 0.05); },
    laugh: () => { for (let k = 0; k < 3; k++) tone("sawtooth", 135 - k * 14, 80 - k * 8, 0.2, 0.13, k * 0.25); },
    hm: () => tone("triangle", 150, 120, 0.35, 0.12),
    bass: () => { tone("sine", 95, 28, 1.2, 0.7); tone("triangle", 190, 40, 0.5, 0.25); hiss("lowpass", 300, 0.4, 0.3); },
  };

  return {
    play(id, i = 0) {
      try {
        if (isMuted() || isHidden() || !get()) return;
        resume();
        sounds[id](i);
      } catch {
        // Audio is decoration.
      }
    },
    laugh() {
      try {
        if (isMuted() || isHidden() || !get()) return () => {};
        resume();
        sounds.laugh(0);
      } catch {
        // Audio is decoration.
      }
      return () => {};
    },
  };
}

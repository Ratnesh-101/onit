// The fight loop (public/boss/audio) and the intro's voice clips, on the shared mixer (lib/score.ts).
// Only score.ts starts and stops the loop. Nothing here throws.
import { FLAGS } from "../../flags.ts";
import { isMuted } from "../../sound.ts";
import { isMusicMuted } from "../../music.ts";
import { duck, mixer, resume } from "../../score.ts";

export const LOOP_LEVEL = 0.22; // the file itself is loud, -9.4 LUFS; measured in the mix
const FADE = 0.005;
const FILES = ["/boss/audio/loop.ogg", "/boss/audio/loop.wav"];

let loop: Promise<AudioBuffer | null> | null = null;
let node: { src: AudioBufferSourceNode; gain: GainNode; duck: GainNode; timer: ReturnType<typeof setInterval> } | null = null;
let generation = 0;
let pending = false;

const context = (): AudioContext | null => mixer()?.c ?? null;

/** Call from a key or pointer handler: browsers keep audio suspended until then. */
export const resumeAudio = resume;

async function decode(url: string): Promise<AudioBuffer | null> {
  try {
    const c = context();
    if (!c) return null;
    const res = await fetch(url);
    return res.ok ? await c.decodeAudioData(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** Fetches and decodes the loop ahead of time (ogg, else wav). */
export function loadLoop(): Promise<AudioBuffer | null> {
  loop ??= (async () => {
    const buf = (await decode(FILES[0])) ?? (await decode(FILES[1]));
    if (!buf) loop = null; // try again next time
    return buf;
  })();
  return loop;
}

function halt(fade: number): void {
  if (!node) return;
  const old = node;
  node = null;
  clearInterval(old.timer);
  try {
    const c = context();
    if (c && fade > 0) {
      const g = old.gain.gain;
      g.cancelScheduledValues(c.currentTime);
      g.setValueAtTime(g.value, c.currentTime);
      g.linearRampToValueAtTime(0, c.currentTime + fade);
      old.src.stop(c.currentTime + fade);
      old.src.onended = () => old.gain.disconnect();
    } else {
      old.src.stop();
      old.gain.disconnect();
    }
  } catch {
    // already stopped
  }
}

export function stopLoop(fade = 0): void {
  generation++; // cancels a start that is still waiting for the decode
  pending = false;
  halt(fade);
}

/** Starts the loop from its first sample. A loop that is already playing is left alone. */
export function startLoop(fadeIn = FADE): void {
  if (node || pending) return;
  pending = true;
  const mine = ++generation;
  const begin = (buf: AudioBuffer | null) => {
    if (mine !== generation) return;
    pending = false;
    const c = context();
    if (!buf || !c) return;
    try {
      resume();
      const level = () => (isMusicMuted() || isMuted() ? 0 : LOOP_LEVEL);
      const gain = c.createGain();
      gain.gain.setValueAtTime(0, c.currentTime);
      gain.gain.linearRampToValueAtTime(level(), c.currentTime + fadeIn);
      gain.connect(mixer()!.music);
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(gain);
      src.start();
      let was = level();
      const timer = setInterval(() => {
        if (level() !== was) gain.gain.value = was = level();
      }, 250);
      (timer as any)?.unref?.();
      node = { src, gain, timer } as any;
    } catch {
      // no music
    }
  };
  loadLoop().then(begin).catch(() => {
    if (mine === generation) pending = false;
  });
}

export function loopPlaying(): boolean {
  return !!node || pending;
}

/** Compat shim for twofx/boss-parry callers; score.ts owns the mix. */
export function setLoopMix(_level: number, _speed: number): void {}
/** Plays public/voice/<id>.mp3 if it exists and BOSS_VOICE is enabled. Returns a function that cuts it. */
export function playClip(id: string): () => void {
  if (!FLAGS.BOSS_VOICE) return () => {};
  let cut = false;
  let src: AudioBufferSourceNode | null = null;
  if (!isMuted()) {
    decode(`/voice/${id}.mp3`).then((buf) => {
      const c = context();
      if (cut || !buf || !c) return;
      resume();
      src = c.createBufferSource();
      src.buffer = buf;
      src.connect(mixer()!.voice);
      src.onended = () => duck(false, "clip");
      duck(true, "clip");
      src.start();
    }).catch(() => {});
  }
  return () => {
    cut = true;
    if (src) duck(false, "clip");
    try {
      src?.stop();
    } catch {
      // already stopped
    }
  };
}

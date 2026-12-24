// The fight loop (public/boss/audio) and the intro's voice clips, on one Web Audio context.
// The loop outlives the intro: whoever owns the fight calls stopLoop(). Nothing here throws.
import { isMuted } from "../../sound.ts";
import { isMusicMuted } from "../../music.ts";

const LEVEL = 0.6;
const FADE = 0.005;
const FILES = ["/boss/audio/loop.ogg", "/boss/audio/loop.wav"];

let ac: AudioContext | null = null;
let loop: Promise<AudioBuffer | null> | null = null;
let node: { src: AudioBufferSourceNode; gain: GainNode; timer: ReturnType<typeof setInterval> } | null = null;
let generation = 0;

function context(): AudioContext | null {
  try {
    if (!ac && typeof window !== "undefined" && window.AudioContext) ac = new window.AudioContext();
    return ac;
  } catch {
    return null;
  }
}

/** Call from a key or pointer handler: browsers keep audio suspended until then. */
export function resumeAudio(): void {
  try {
    if (ac?.state === "suspended") ac.resume().catch(() => {});
  } catch {
    // Audio is decoration.
  }
}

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

function halt(): void {
  if (!node) return;
  clearInterval(node.timer);
  try {
    node.src.stop();
    node.gain.disconnect();
  } catch {
    // already stopped
  }
  node = null;
}

export function stopLoop(): void {
  generation++; // cancels a start that is still waiting for the decode
  halt();
}

/** Starts (or restarts) the loop from its first sample with a 5 ms fade-in. */
export function startLoop(): void {
  stopLoop();
  const mine = generation;
  const begin = (buf: AudioBuffer | null) => {
    const c = context();
    if (!buf || !c || mine !== generation) return;
    try {
      resumeAudio();
      const level = () => (isMusicMuted() ? 0 : LEVEL);
      const gain = c.createGain();
      gain.gain.setValueAtTime(0, c.currentTime);
      gain.gain.linearRampToValueAtTime(level(), c.currentTime + FADE);
      gain.connect(c.destination);
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(gain);
      src.start();
      let was = level();
      const timer = setInterval(() => {
        if (level() !== was) gain.gain.value = was = level();
      }, 250);
      node = { src, gain, timer };
    } catch {
      // no music
    }
  };
  loadLoop().then(begin).catch(() => {});
}

/** Plays public/voice/<id>.mp3 if it exists. Returns a function that cuts it. */
export function playClip(id: string): () => void {
  let cut = false;
  let src: AudioBufferSourceNode | null = null;
  if (!isMuted()) {
    decode(`/voice/${id}.mp3`).then((buf) => {
      const c = context();
      if (cut || !buf || !c) return;
      resumeAudio();
      src = c.createBufferSource();
      src.buffer = buf;
      src.connect(c.destination);
      src.start();
    }).catch(() => {});
  }
  return () => {
    cut = true;
    try {
      src?.stop();
    } catch {
      // already stopped
    }
  };
}

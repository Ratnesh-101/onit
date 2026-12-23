import { useEffect } from "react";
import { toggleMute } from "../lib/music.ts";

// M mutes the music on the screens outside a day (the day has its own handler in Game.tsx).
export function useMuteKey(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyM" && !e.repeat && !(e.target instanceof HTMLInputElement)) toggleMute();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

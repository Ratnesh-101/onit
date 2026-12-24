import { useEffect } from "react";
import { toggleAllMuted } from "../lib/score.ts";

// M mutes all sound on the screens outside a day (the day has its own handler in Game.tsx).
export function useMuteKey(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyM" && !e.repeat && !(e.target instanceof HTMLInputElement)) toggleAllMuted();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

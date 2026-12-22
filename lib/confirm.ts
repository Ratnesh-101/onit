// One button: SPACE or ENTER confirms (E is a hidden alias). Every screen uses this, so one press is one action.
// The most recently mounted active handler owns the key; the ones underneath stay quiet until it closes.
import { useEffect, useRef } from "react";

export const GUARD_MS = 250;
export const BOSS_GUARD_MS = 500;

export type KeyLike = { code: string; repeat?: boolean };

export function isConfirmKey(e: KeyLike, alias = true): boolean {
  return e.code === "Space" || e.code === "Enter" || e.code === "NumpadEnter" || (alias && e.code === "KeyE");
}

// Pure press gate. A press counts once: not a repeat, not inside the guard, and not a key already held
// when the screen opened (it has to be released first).
export function createGate(openedAt: number, guardMs: number = GUARD_MS, heldAtOpen: Iterable<string> = []) {
  const stale = new Set<string>(heldAtOpen);
  return {
    down(e: KeyLike, now: number): boolean {
      if (e.repeat || stale.has(e.code) || now - openedAt < guardMs) return false;
      stale.add(e.code);
      return true;
    },
    up(e: KeyLike): void {
      stale.delete(e.code);
    },
    // the window lost focus: a keyup may never arrive
    clear(): void {
      stale.clear();
    },
  };
}

export function isTyping(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable === true);
}

type Owner = object;
const owners: Owner[] = [];
const held = new Set<string>();
let tracking = false;

function track(): void {
  if (tracking || typeof window === "undefined") return;
  tracking = true;
  window.addEventListener("keydown", (e) => held.add(e.code), true);
  window.addEventListener("keyup", (e) => queueMicrotask(() => held.delete(e.code)), true);
  window.addEventListener("blur", () => held.clear());
}

export type ConfirmOptions = {
  enabled?: boolean;
  guardMs?: number;
  alias?: boolean; // also accept E
  screenKey?: string | number; // change it when a new screen appears inside the same component
};

export function useConfirm(onConfirm: () => void, options: ConfirmOptions = {}): void {
  const { enabled = true, guardMs = GUARD_MS, alias = true, screenKey } = options;
  const run = useRef(onConfirm);
  run.current = onConfirm;
  if (typeof window !== "undefined") track();

  useEffect(() => {
    if (!enabled) return;
    const me: Owner = {};
    owners.push(me);
    const gate = createGate(performance.now(), guardMs, held);
    const mine = () => owners[owners.length - 1] === me;
    const down = (e: KeyboardEvent) => {
      if (!isConfirmKey(e, alias) || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || !mine()) return;
      e.preventDefault(); // no scroll, and no second click on a focused button
      if (gate.down(e, performance.now())) run.current();
    };
    const up = (e: KeyboardEvent) => {
      if (isConfirmKey(e, alias) && !isTyping(e.target) && mine()) e.preventDefault();
      gate.up(e);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", gate.clear);
    return () => {
      window.removeEventListener("blur", gate.clear);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      owners.splice(owners.indexOf(me), 1);
    };
  }, [enabled, guardMs, alias, screenKey]);
}

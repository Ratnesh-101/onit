"use client";

// /?tour=1&auto=0|1 opens the 90-second story.
// /?boss=1&food=0-2&str=0-2&focus=0-2&lies=0-3&weapon=...&intro=0|1 opens the fight directly.
// Testing: &at=bar2 starts at the second bar, &at=ult at the final attack, &hp=N gives the first bar shown N health.
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { FLAGS } from "../../lib/flags.ts";
import { RARITY_ORDER } from "../../lib/boss/contract.ts";
import type { FightSetup, LieCase, Pips, Rarity } from "../../lib/boss/contract.ts";
import Intro from "../../lib/boss/intro/Intro.tsx";
import BossFight from "./BossFight.tsx";
import Tour from "../tour/Tour.tsx";
import { useMuteKey } from "../useMuteKey.ts";

const SAMPLE_LIES: LieCase[] = [
  { id: "s1", personId: "iyer", quote: "I'm in class rn", question: "You said 'I'm in class rn'. Where were you?", fact: "1:50 PM: you were at the Cafe" },
  { id: "s2", personId: "kavya", quote: "almost done", question: "You said 'almost done'. How far was it really?", fact: "3:10 PM: the poster was at 10%" },
  { id: "s3", personId: "arjun", quote: "the wifi died", question: "You said 'the wifi died'. What actually happened?", fact: "5:40 PM: you told Iyer it was a fever" },
];

const pips = (v: string | null, fallback: Pips): Pips => (v === "0" || v === "1" || v === "2" ? (Number(v) as Pips) : fallback);

function read(q: URLSearchParams): FightSetup {
  const weapon = q.get("weapon") as Rarity;
  const lies = Math.max(0, Math.min(3, Number(q.get("lies") ?? 3) || 0));
  return {
    stats: { food: pips(q.get("food"), 1), strength: pips(q.get("str"), 1), focus: pips(q.get("focus"), 1) },
    weapon: RARITY_ORDER.includes(weapon) ? weapon : "epic",
    lies: SAMPLE_LIES.slice(0, lies),
    cracks: 0,
    chaiBonus: 0,
    seed: 1,
    ...testStart(q),
  };
}

// Preview links. They never touch the maximum health, and they always show the break in full.
export function testStart(q: URLSearchParams): Partial<FightSetup> {
  const at = q.get("at");
  const hp = Number(q.get("hp"));
  return {
    ...(at === "bar2" ? { bar: 2 as const, restartTruthDone: 1 } : {}),
    ...(at === "ult" ? { bar: 2 as const, restartTruthDone: 2, atUltimate: true } : {}),
    ...(hp > 0 ? { startHp: hp } : {}),
    ...(at || hp > 0 ? { seenBreak: false } : {}),
  };
}

const TASKS = ["Project report", "Fest poster", "Lab record", "Pitch deck", "Party playlist"];
const DONE: Record<Rarity, number> = { mythical: 5, legendary: 4, epic: 3, rare: 2, common: 1, broken: 0 };

export default function BossGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<null | "game" | { tour: true; auto: boolean } | { setup: FightSetup; intro: boolean }>(null);
  useMuteKey(state !== null && state !== "game"); // the day has its own M handler
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("tour") === "1") {
      setState({ tour: true, auto: q.get("auto") === "1" });
      return;
    }
    setState(q.get("boss") === "1" ? { setup: read(q), intro: q.get("intro") !== "0" } : "game");
  }, []);
  if (state === null) {
    // the page as sent, before any script runs: never an empty dark screen
    return FLAGS.priorityArt ? (
      <main style={{ minHeight: "100vh", display: "grid", placeContent: "center", textAlign: "center" }}>
        <p style={{ fontSize: 32, fontWeight: 700 }}>ON IT</p>
        <p>Loading...</p>
        <noscript>This game needs JavaScript.</noscript>
      </main>
    ) : null;
  }
  if (state === "game") return <>{children}</>;
  if ("tour" in state) return <Tour auto={state.auto} />;
  const { setup, intro } = state;
  if (intro) {
    return (
      <Intro setup={setup} tasks={TASKS.map((title, i) => ({ title, done: i < DONE[setup.weapon] }))}
        food={setup.stats.food} strength={setup.stats.strength} lies={setup.lies.length}
        onDone={() => setState({ setup, intro: false })} />
    );
  }
  return <BossFight setup={setup} onDone={() => { window.location.href = "/"; }} />;
}

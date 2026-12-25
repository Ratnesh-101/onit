"use client";

import { WEAPONS } from "../lib/boss/contract.ts";
import { claimBoard } from "../lib/campus/api.ts";
import { rarityFor, statsFrom } from "../lib/boss/rarity.ts";
import { classLine } from "../lib/classline.ts";
import { PEOPLE, PLACES, STAT_EFFECTS, STAT_NAMES } from "../lib/content.ts";
import type { MapId, Tile } from "../lib/over/types.ts";
import { pct } from "../lib/progress.ts";
import type { GameState, PersonId, Task } from "../lib/types.ts";
import Avatar from "./Avatar.tsx";
import { ClaimList } from "./campus/Campus.tsx";
import { routeTo } from "./campus/route.ts";
import styles from "./Hud.module.css";

const IDS: PersonId[] = ["iyer", "kavya", "arjun"];
const STAT_KEYS = ["food", "strength", "focus"] as const;
const STAT_COLORS: Record<(typeof STAT_KEYS)[number], string> = {
  food: "#e05252",
  strength: "#e8923c",
  focus: "#5a8fd8",
};

// Small blade for the weapon line; coloured by the weapon's rarity.
function Blade({ color }: { color: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" style={{ color, flex: "none" }}>
      <path d="M2 14 L4.5 11.5 L11 5 L13.5 1.5 L14.5 2.5 L11 5 L11.5 4.5 L12 5 L5.5 11.5 L3 14 Z" fill="currentColor" />
      <path d="M4.5 11.5 L6 13" stroke="currentColor" strokeWidth="1.2" fill="none" />
    </svg>
  );
}

export function clock(minute: number): string {
  const m = Math.floor(minute);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function note(t: Task, minute: number): string {
  if (t.status === "done") return "Done";
  if (t.status === "missed") return "Missed";
  if (t.status === "dropped") return "Dropped";
  return `Due ${clock(Math.min(t.deadline, 1260))}${t.deadline - minute <= 60 ? " soon" : ""}`;
}

type Props = {
  game: GameState;
  offline: boolean;
  yesman: boolean;
  shakeId?: string | null; // a task that was just missed
  dueId?: string | null; // a task about to be due: pulses once and shows the way
  map?: MapId | null; // the player's map; null in the rooms view
  tile?: Tile;
};

export default function Hud({ game, offline, yesman, shakeId = null, dueId = null, map = null, tile }: Props) {
  const claims = claimBoard(game);
  const tasks = [...game.tasks].sort(
    (a, b) => Number(a.status !== "open") - Number(b.status !== "open") || a.deadline - b.deadline,
  );
  return (
    <aside className={styles.hud}>
      <div className={styles.top}>
        <b className={styles.clock} data-testid="clock">{clock(game.minute)}</b>
        <div className={styles.counts}>
          <span>Texts left: {game.script.length - game.nextText}</span>
          <span>Honest extensions: {Math.max(0, 2 - game.honestUsed)}</span>
          {offline && <span className={styles.offline}>offline mode</span>}
        </div>
      </div>

      <section className={styles.box}>
        <h2>Trust</h2>
        {IDS.map((id) => (
          <div key={id} className={styles.person} data-testid={`trust-${id}`}>
            <Avatar who={id} size={28} />
            <span>{PEOPLE[id].name}</span>
            <div className={styles.meter}>
              <i style={{ width: `${Math.min(100, game.trust[id])}%`, background: game.trust[id] <= 30 ? "var(--red)" : PEOPLE[id].color }} />
            </div>
            <b>{game.trust[id]}</b>
          </div>
        ))}
      </section>

      {yesman && <section className={styles.box} data-testid="day-stats">
        <h2>Day stats</h2>
        {STAT_KEYS.map((k) => {
          const level = statsFrom(game)[k];
          const color = STAT_COLORS[k];
          const hint =
            k === "food"
              ? { text: level >= 2 ? "Full" : "Eat at: Cafe counter", open: false }
              : k === "strength"
                ? { text: level >= 2 ? "Full" : "Lift at: Gym bench", open: false }
                : classLine(game.minute, level, (game.statWork?.focus ?? 0) > 0);
          return (
            <div key={k} data-testid={`stat-${k}`}>
              <div className={styles.line}>
                <span><b>{STAT_NAMES[k]}</b> <small>{STAT_EFFECTS[k]}</small></span>
                <span aria-label={`${level} of 2`} style={{ display: "inline-flex", gap: 4, marginLeft: "auto" }}>
                  {[0, 1].map((i) => (
                    <i
                      key={i}
                      style={
                        i < level
                          ? { width: 16, height: 8, borderRadius: 2, boxSizing: "border-box", background: color }
                          : { width: 16, height: 8, borderRadius: 2, boxSizing: "border-box", background: "transparent", border: `2px solid ${color}` }
                      }
                    />
                  ))}
                </span>
              </div>
              <small className={hint.open ? `${styles.statHint} ${styles.classOpenPulse}` : styles.statHint}>
                {hint.text}
              </small>
            </div>
          );
        })}
        {(() => {
          const weapon = rarityFor(game.tasks, game.lies).weapon;
          return (
            <div className={styles.line} data-testid="weapon" style={{ marginTop: 6 }}>
              <span><b>WORK</b> <small>weapon</small></span>
              <span style={{ display: "inline-flex", gap: 6, alignItems: "center", color: WEAPONS[weapon].color }}>
                <Blade color={WEAPONS[weapon].color} />
                <b>{WEAPONS[weapon].name}</b>
              </span>
            </div>
          );
        })()}
      </section>}

      <section className={`${styles.box} ${styles.tasks}`}>
        <h2>Tasks</h2>
        {tasks.map((t) => (
          <div key={t.id} data-testid={`task-${t.id}`}
            className={[styles.task, t.id === shakeId ? styles.shake : t.status === "open" ? (t.id === dueId ? styles.pulse : "") : styles.closed].join(" ")}>
            <div className={styles.line}>
              <b>{t.title}{t.optional ? " (optional)" : ""}</b>
              <span className={t.status === "open" && t.deadline - game.minute <= 60 ? styles.soon : t.status === "done" ? styles.done : ""}>
                {note(t, game.minute)}
              </span>
            </div>
            <div className={styles.line}>
              <small>{PEOPLE[t.owner].name}, {PLACES[t.place].name}</small>
              <small>{pct(t)}%</small>
            </div>
            <div className={styles.meter}>
              <i style={{ width: `${pct(t)}%` }} />
            </div>
            {t.id === dueId && t.status === "open" && (
              <small className={styles.route}>{routeTo(t, map, game.place, tile)}</small>
            )}
          </div>
        ))}
      </section>

      {claims.length > 0 && (
        <section className={`${styles.box} ${styles.told}`} data-testid="claim-board">
          <h2>What you told them</h2>
          <ClaimList lines={claims} />
        </section>
      )}
    </aside>
  );
}

"use client";

// The campus update's on-screen pieces: hints, face pop-ups, toasts and "What you told them".
import { PEOPLE } from "../../lib/content.ts";
import type { ClaimLine, Reaction } from "../../lib/campus/api.ts";
import type { PersonId } from "../../lib/types.ts";
import Avatar from "../Avatar.tsx";
import styles from "./Campus.module.css";

export function Hint({ text }: { text: string }) {
  return <div key={text} className={styles.hint} role="status" data-testid="tutorial-hint">{text}</div>;
}

// The person's face, large, with what the reply did to their trust and why.
export function ReactionPop({ reaction, trust }: { reaction: Reaction; trust: number }) {
  const { personId, delta, reason } = reaction;
  const color = trust <= 30 ? "var(--red)" : PEOPLE[personId].color;
  return (
    <div className={styles.pop} role="status" data-testid="reaction">
      <Avatar who={personId} size={144} />
      <b className={delta < 0 ? styles.down : delta > 0 ? styles.up : undefined}>
        {delta === 0 ? "Trust same" : `${delta > 0 ? "+" : ""}${delta} trust`}
      </b>
      <div className={styles.bar} aria-label={`${PEOPLE[personId].name} trust ${trust}`}>
        <i style={{ width: `${Math.max(0, Math.min(100, trust))}%`, background: color }} />
      </div>
      <span>{reason}</span>
    </div>
  );
}

// A short line over the game. With a face when a person is behind it.
export function Toast({ text, who, bad }: { text: string; who?: PersonId; bad?: boolean }) {
  return (
    <div className={bad ? `${styles.toast} ${styles.bad}` : styles.toast} role="status">
      {who && <Avatar who={who} size={32} />}
      <span>{text}</span>
    </div>
  );
}

export function ClaimList({ lines }: { lines: ClaimLine[] }) {
  return (
    <ul className={styles.claims}>
      {lines.slice(0, 4).map((c) => (
        <li key={c.id} className={c.status === "busted" ? styles.busted : undefined} data-status={c.status}>
          <Avatar who={c.personId} size={24} />
          <div>
            <q>{c.quote}</q>
            <small className={c.status === "true" ? styles.up : undefined}>
              {c.status === "true" ? "You made it true." : c.real}
            </small>
          </div>
          {c.status === "busted" && <strong className={styles.stamp}>BUSTED</strong>}
        </li>
      ))}
    </ul>
  );
}

// Narrow screens have no room for the panel: a small button with the count opens it.
export function ClaimButton({ lines, open, onToggle }: { lines: ClaimLine[]; open: boolean; onToggle(open: boolean): void }) {
  if (!lines.length) return null;
  return (
    <>
      <button type="button" className={styles.claimButton} data-testid="claim-button" aria-expanded={open}
        onClick={(e) => { onToggle(!open); e.currentTarget.blur(); }}>
        Told ({lines.length})
      </button>
      {open && (
        <div className={styles.sheet} role="dialog" aria-label="What you told them" data-testid="claim-sheet">
          <div>
            <h2>What you told them</h2>
            <ClaimList lines={lines} />
            <button type="button" onClick={() => onToggle(false)}>Close</button>
          </div>
        </div>
      )}
    </>
  );
}

"use client";

// The chat overlay. The world is frozen for as long as this is open.
import { useEffect, useRef, useState } from "react";
import { PEOPLE } from "../lib/content.ts";
import { offlineReply } from "../lib/offline.ts";
import { play } from "../lib/sound.ts";
import type { PersonId, ReplyRequest, ReplyResult, TextPrompt } from "../lib/types.ts";
import Avatar from "./Avatar.tsx";
import { clock } from "./Hud.tsx";
import styles from "./Phone.module.css";

export type Msg = { from: "me" | "them" | "note"; text: string; minute: number; offline?: boolean };
export type Chats = Record<PersonId, Msg[]>;

const FUSE_MS = 12000;
const INCOMING_MS = 700;
const READ_MS = 2800;
const FETCH_MS = 10000;
const IDS: PersonId[] = ["iyer", "kavya", "arjun"];

async function getReply(req: ReplyRequest): Promise<ReplyResult> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), FETCH_MS);
  try {
    const res = await fetch("/api/reply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
      signal: stop.signal,
    });
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as ReplyResult;
    if (typeof data?.tag !== "string" || typeof data.reply !== "string" || !Array.isArray(data.claims)) {
      throw new Error("bad reply");
    }
    return data;
  } catch {
    return offlineReply(req);
  } finally {
    clearTimeout(timer);
  }
}

type Props = {
  prompt: TextPrompt;
  followupUsed: boolean;
  minute: number;
  chats: Chats;
  onMessage: (person: PersonId, msg: Msg) => void;
  onAnswer: (text: string, result: ReplyResult) => void;
  onExpire: () => void;
};

type Stage = "incoming" | "compose" | "waiting" | "closing";

export default function Phone({ prompt, followupUsed, minute, chats, onMessage, onAnswer, onExpire }: Props) {
  const person = prompt.personId;
  const [stage, setStage] = useState<Stage>("incoming");
  const [text, setText] = useState("");
  const [left, setLeft] = useState(FUSE_MS);
  const [viewing, setViewing] = useState<PersonId>(person);
  const finish = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      onMessage(person, { from: "them", text: prompt.ask, minute });
      play("message");
      setStage("compose");
    }, INCOMING_MS);
    return () => clearTimeout(timer);
    // Runs once: the parent remounts the phone for every new text.
  }, []);

  // The fuse.
  useEffect(() => {
    if (stage !== "compose") return;
    setViewing(person);
    setLeft(FUSE_MS);
    inputRef.current?.focus();
    const end = performance.now() + FUSE_MS;
    const timer = setInterval(() => {
      const remaining = end - performance.now();
      setLeft(Math.max(0, remaining));
      if (remaining > 0) return;
      clearInterval(timer);
      onMessage(person, { from: "note", text: "Too slow. No reply sent.", minute });
      finish.current = onExpire;
      setStage("closing");
    }, 100);
    return () => clearInterval(timer);
  }, [stage]);

  // Leave the last message up long enough to read, then hand back to the game.
  useEffect(() => {
    if (stage !== "closing") return;
    const timer = setTimeout(close, READ_MS);
    return () => clearTimeout(timer);
  }, [stage]);

  function close() {
    const done = finish.current;
    finish.current = null;
    done?.();
  }

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [chats, viewing, stage]);

  async function send() {
    const body = text.trim().slice(0, 200);
    if (stage !== "compose" || !body) return;
    setStage("waiting");
    setText("");
    play("send");
    onMessage(person, { from: "me", text: body, minute });
    const result = await getReply({ personId: person, taskId: prompt.taskId, text: body, ask: prompt.ask });
    if (!alive.current) return;
    onMessage(person, { from: "them", text: result.reply, minute, offline: result.offline });
    play("message");
    if (result.followup && !followupUsed) {
      // The character asks again: nothing is judged and the fuse starts over.
      onAnswer(body, result);
      setStage("compose");
    } else {
      finish.current = () => onAnswer(body, result);
      setStage("closing");
    }
  }

  const log = chats[viewing];
  const typing = viewing === person && (stage === "incoming" || stage === "waiting");

  return (
    <div className={styles.shade}>
      <div className={styles.phone} role="dialog" aria-label={`Chat with ${PEOPLE[person].name}`}>
        <nav className={styles.contacts}>
          {IDS.map((id) => (
            <button key={id} type="button" className={id === viewing ? styles.on : ""} onClick={() => setViewing(id)}>
              <Avatar who={id} size={24} />
              <span>{PEOPLE[id].name}</span>
            </button>
          ))}
        </nav>
        <header className={styles.head}>
          <Avatar who={viewing} size={36} />
          <div>
            <b>{PEOPLE[viewing].name}</b>
            <small>{typing ? "typing" : "online"}</small>
          </div>
          <time>{clock(minute)}</time>
        </header>

        <div className={styles.log} ref={logRef} aria-live="polite">
          {log.length === 0 && !typing && <p className={styles.note}>No messages yet</p>}
          {log.map((m, i) =>
            m.from === "note" ? (
              <p key={i} className={styles.note}>{m.text}</p>
            ) : (
              <div key={i} className={m.from === "me" ? styles.me : styles.them}>
                <p>{m.text}</p>
                <small>
                  {m.offline && <span className={styles.offline}>offline mode </span>}
                  {clock(m.minute)}
                </small>
              </div>
            ),
          )}
          {typing && (
            <div className={`${styles.them} ${styles.dots}`} aria-label="typing">
              <i /><i /><i />
            </div>
          )}
        </div>

        <div className={styles.fuse}>
          {stage === "compose" && (
            <i style={{ width: `${(left / FUSE_MS) * 100}%`, background: left < 4000 ? "var(--red)" : "var(--lime)" }} />
          )}
        </div>

        {stage === "closing" ? (
          <button type="button" className={styles.back} onClick={close} autoFocus>Back to the day</button>
        ) : (
          <>
            <div className={styles.starters}>
              {prompt.starters.map((s) => (
                <button key={s} type="button" disabled={stage !== "compose"}
                  onClick={() => {
                    setText(s);
                    inputRef.current?.focus();
                  }}>
                  {s}
                </button>
              ))}
            </div>
            <form className={styles.form} onSubmit={(e) => { e.preventDefault(); void send(); }}>
              <input ref={inputRef} value={text} maxLength={200} autoComplete="off"
                disabled={stage !== "compose"} placeholder="Type your reply" aria-label="Your reply"
                onChange={(e) => setText(e.target.value)} />
              <button type="submit" disabled={stage !== "compose" || !text.trim()}>Send</button>
            </form>
            <div className={styles.meta}>
              <span>{stage === "compose" ? `${Math.ceil(left / 1000)}s to reply` : "World paused"}</span>
              <span>{text.length}/200</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

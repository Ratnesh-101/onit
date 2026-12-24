"use client";

// The chat overlay. The world is frozen for as long as this is open.
import { Fragment, useEffect, useRef, useState } from "react";
import { PEOPLE, earlierTodayIndex } from "../lib/content.ts";
import { detectClaims, mergeClaims } from "../lib/detect.ts";
import { offlineReply } from "../lib/offline.ts";
import { useConfirm } from "../lib/confirm.ts";
import { FLAGS } from "../lib/flags.ts";
import { play } from "../lib/sound.ts";
import type { PersonId, ReplyRequest, ReplyResult, TextPrompt } from "../lib/types.ts";
import Avatar from "./Avatar.tsx";
import { clock } from "./Hud.tsx";
import styles from "./Phone.module.css";
import hints from "./PauseMenu.module.css";

export type Msg = { from: "me" | "them" | "note"; text: string; minute: number; offline?: boolean };
export type Chats = Record<PersonId, Msg[]>;

const FUSE_MS = 12000;
const INCOMING_MS = 700;
const READ_MS = 2800;
const SEEN_MS = 500;
const RED_MS = 4000;
const FETCH_MS = 10000;
const IDS: PersonId[] = ["iyer", "kavya", "arjun"];

export async function getReply(req: ReplyRequest): Promise<ReplyResult> {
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
    const r = offlineReply(req);
    const kept = r.claims.filter((c) => c.type !== "place" && c.type !== "progress");
    return { ...r, claims: r.followup ? [] : mergeClaims(kept, detectClaims(req.text, req.taskId), req.text) };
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
  seconds?: number; // the reply fuse for this text
};

type Stage = "incoming" | "compose" | "waiting" | "closing";

export default function Phone({ prompt, followupUsed, minute, chats, onMessage, onAnswer, onExpire, seconds }: Props) {
  const fuseMs = seconds ? seconds * 1000 : FUSE_MS;
  const person = prompt.personId;
  const [stage, setStage] = useState<Stage>("incoming");
  const [text, setText] = useState("");
  const [left, setLeft] = useState(fuseMs);
  const [viewing, setViewing] = useState<PersonId>(person);
  const [seen, setSeen] = useState(false);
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
    setLeft(fuseMs);
    inputRef.current?.focus();
    const end = performance.now() + fuseMs;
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

  // Ticks turn blue a beat after sending, before the reply lands.
  useEffect(() => {
    setSeen(false);
    if (stage !== "waiting") return;
    const timer = setTimeout(() => setSeen(true), SEEN_MS);
    return () => clearTimeout(timer);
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

  useConfirm(close, { enabled: FLAGS.confirmEverywhere && stage === "closing" });

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [chats, viewing, stage]);

  async function send() {
    const body = text.trim().slice(0, 200);
    if (stage !== "compose" || !body) return;
    setStage("waiting");
    setText("");
    setViewing(person);
    play("send");
    onMessage(person, { from: "me", text: body, minute });
    const result = await getReply({ personId: person, taskId: prompt.taskId, text: body, ask: prompt.ask });
    if (!alive.current) return;
    const isUnclear = result.followup || (FLAGS.gibberishGuard && result.tag === "unclear");
    const replyText = isUnclear && !followupUsed && FLAGS.gibberishGuard ? "What does that mean?" : result.reply;
    onMessage(person, { from: "them", text: replyText, minute, offline: result.offline });
    play("message");
    if (isUnclear && !followupUsed) {
      // The character asks again: nothing is judged and the fuse starts over.
      onAnswer(body, { ...result, reply: replyText });
      setStage("compose");
    } else {
      finish.current = () => onAnswer(body, result);
      setStage("closing");
    }
  }

  const log = chats[viewing];
  const typing = viewing === person && (stage === "incoming" || stage === "waiting");
  const lastReply = log.reduce((last, m, i) => (m.from === "them" ? i : last), -1);
  const offline = IDS.some((id) => chats[id].some((m) => m.offline));
  const urgent = left < RED_MS;
  const dividerAt = earlierTodayIndex(log, minute, typing);
  const divider = (
    <p className={styles.divider} role="separator">
      <span>Earlier today</span>
    </p>
  );

  return (
    <div className={styles.shade}>
      <div className={styles.phone} data-testid="phone-panel" role="dialog" aria-label={`Chat with ${PEOPLE[person].name}`}>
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
          <div className={styles.status}>
            <time>{clock(minute)}</time>
            {offline && <span className={styles.offline}>offline mode</span>}
          </div>
        </header>

        <div className={styles.log} ref={logRef} aria-live="polite">
          {log.length === 0 && !typing && <p className={styles.note}>No messages yet</p>}
          {log.map((m, i) => {
            const sep = i === dividerAt ? divider : null;
            if (m.from === "note") {
              return (
                <Fragment key={i}>
                  {sep}
                  <p className={styles.note}>{m.text}</p>
                </Fragment>
              );
            }
            // Read once they answered it, or while they are busy answering it.
            const read = i < lastReply || (seen && viewing === person && i === log.length - 1);
            return (
              <Fragment key={i}>
                {sep}
                <div className={m.from === "me" ? styles.me : styles.them}>
                  <p>{m.text}</p>
                  <small>
                    <time>{clock(m.minute)}</time>
                    {m.from === "me" && (
                      <span className={read ? styles.read : styles.sent} role="img" aria-label={read ? "read" : "delivered"}>
                        {"\u2713\u2713"}
                      </span>
                    )}
                  </small>
                </div>
              </Fragment>
            );
          })}
          {dividerAt === log.length && divider}
          {typing && (
            <div className={`${styles.them} ${styles.dots}`} aria-label="typing">
              <i /><i /><i />
            </div>
          )}
        </div>

        <div className={urgent && stage === "compose" ? `${styles.fuse} ${styles.urgent}` : styles.fuse}>
          <div className={styles.track}>
            {stage === "compose" && <i style={{ width: `${(left / fuseMs) * 100}%` }} />}
          </div>
          <span role="timer">{stage === "compose" ? `${Math.ceil(left / 1000)}s` : "paused"}</span>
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
              <input ref={inputRef} data-testid="reply-input" value={text} maxLength={200} autoComplete="off" autoFocus
                disabled={stage !== "compose"} placeholder="Type your reply" aria-label="Your reply"
                onChange={(e) => setText(e.target.value)}
                // A movement key still held from walking must not fill the reply.
                onKeyDown={(e) => { if (e.repeat && !text) e.preventDefault(); }} />
              <button type="submit" data-testid="send" disabled={stage !== "compose" || !text.trim()}>Send</button>
            </form>
            <div className={styles.meta}>
              {stage === "compose" ? <span><span className={hints.keyHint}>Enter to send</span></span> : <span>World paused</span>}
              <span>{text.length}/200</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

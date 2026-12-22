"use client";

// The reply phone, staged as a battle. Same messages, fuse and hand-back as Phone.tsx:
// the rules decide what a reply did, this only plays it out.
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { HONEST_LIMIT, poseFor, resolveMove } from "../lib/battle.ts";
import type { Resolve } from "../lib/battle.ts";
import { PEOPLE } from "../lib/content.ts";
import { startMusic, stopMusic } from "../lib/music.ts";
import { answer, expire } from "../lib/rules.ts";
import { play } from "../lib/sound.ts";
import type { SoundName } from "../lib/sound.ts";
import type { GameState, PersonId, ReplyResult, TextPrompt } from "../lib/types.ts";
import Arena from "./battle/Arena.tsx";
import { Back, Foe } from "./battle/sprites.tsx";
import { clock } from "./Hud.tsx";
import { getReply } from "./Phone.tsx";
import type { Chats, Msg } from "./Phone.tsx";
import styles from "./Battle.module.css";

const ENTER_MS = 800;
const FUSE_MS = 12000;
const RED_MS = 4000;
const RESOLVE_MS = 2500;
const MAX_TRAIN = 5;

const TITLES: Record<PersonId, string> = {
  iyer: "The Deadline",
  kavya: "The Smiling Threat",
  arjun: "The Pivot",
};
const SOUNDS: Record<Resolve["fx"], SoundName> = {
  honest: "chime", excuse: "pop", no: "buzz", ok: "typing", followup: "message",
};

type Props = {
  game: GameState; // read only: the state the reply will be judged against
  prompt: TextPrompt;
  followupUsed: boolean;
  minute: number;
  chats: Chats;
  onMessage: (person: PersonId, msg: Msg) => void;
  onAnswer: (text: string, result: ReplyResult) => void;
  onExpire: () => void;
  seconds?: number; // the reply fuse for this text
};

type Stage = "enter" | "compose" | "waiting" | "resolve";

function Lie({ text, slot, flying }: { text: string; slot: number; flying?: boolean }) {
  return (
    <div className={`${styles.lie} ${flying ? styles.flying : ""}`} style={{ "--slot": slot } as CSSProperties}>
      <p>{text}</p>
      <i /><i />
    </div>
  );
}

export default function Battle({ game, prompt, followupUsed, minute, chats, onMessage, onAnswer, onExpire, seconds }: Props) {
  const fuseMs = seconds ? seconds * 1000 : FUSE_MS;
  const person = prompt.personId;
  const { name, color } = PEOPLE[person];
  const [stage, setStage] = useState<Stage>("enter");
  const [text, setText] = useState("");
  const [sent, setSent] = useState("");
  const [line, setLine] = useState(prompt.ask);
  const [again, setAgain] = useState(false);
  const [move, setMove] = useState<Resolve | null>(null);
  const [left, setLeft] = useState(fuseMs);
  const finish = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  const now = useRef(game);
  now.current = game;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    alive.current = true;
    stopMusic();
    play("buzz");
    return () => {
      alive.current = false;
    };
  }, []);

  // Entry. Any fresh key or tap skips it; the key must not land in the reply.
  useEffect(() => {
    if (stage !== "enter") return;
    const open = () => {
      onMessage(person, { from: "them", text: prompt.ask, minute });
      play("message");
      setStage("compose");
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      open();
    };
    const timer = setTimeout(open, ENTER_MS);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", open);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", open);
    };
  }, [stage]);

  // The fuse.
  useEffect(() => {
    if (stage !== "compose") return;
    setLeft(fuseMs);
    inputRef.current?.focus();
    const end = performance.now() + fuseMs;
    const timer = setInterval(() => {
      const remaining = end - performance.now();
      setLeft(Math.max(0, remaining));
      if (remaining > 0) return;
      clearInterval(timer);
      onMessage(person, { from: "note", text: "Too slow. No reply sent.", minute });
      const silence: ReplyResult = { tag: "vague", excuse_type: null, claims: [], reply: "", followup: false, offline: true };
      setSent("");
      setLine("");
      resolve({ ...resolveMove(now.current, expire(now.current), silence, person, prompt.taskId), line1: "Too slow. No reply sent." }, onExpire);
    }, 100);
    return () => clearInterval(timer);
  }, [stage]);

  function resolve(result: Resolve, done: () => void) {
    play(SOUNDS[result.fx]);
    finish.current = done;
    setMove(result);
    setStage("resolve");
  }

  function close() {
    const done = finish.current;
    finish.current = null;
    if (!done) return;
    // Before the hand-back: if this reply ended the day, the game stops the music again.
    startMusic();
    done();
  }

  useEffect(() => {
    if (stage !== "resolve") return;
    const timer = setTimeout(close, RESOLVE_MS);
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyE" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [stage]);

  async function send() {
    const body = text.trim().slice(0, 200);
    if (stage !== "compose" || !body) return;
    setStage("waiting");
    setText("");
    setSent(body);
    play("send");
    onMessage(person, { from: "me", text: body, minute });
    const result = await getReply({ personId: person, taskId: prompt.taskId, text: body, ask: prompt.ask });
    if (!alive.current) return;
    onMessage(person, { from: "them", text: result.reply, minute, offline: result.offline });
    setLine(result.reply);
    if (result.followup && !followupUsed) {
      // They ask again: nothing is judged and the fuse starts over.
      play("message");
      setAgain(true);
      onAnswer(body, result);
      setStage("compose");
    } else {
      const before = now.current;
      resolve(resolveMove(before, answer(before, body, result), result, person, prompt.taskId), () => onAnswer(body, result));
    }
  }

  const fx = move?.fx;
  const trust = Math.max(0, game.trust[person] + (move?.trust ?? 0));
  const honestLeft = Math.max(0, HONEST_LIMIT - (move?.honestUsed ?? game.honestUsed));
  const pose = poseFor(game.trust[person], game.lies.filter((l) => l.personId === person).length, stage === "waiting", fx ?? null);
  const joining = fx === "excuse";
  const train = game.lies.slice(-(joining ? MAX_TRAIN - 1 : MAX_TRAIN));
  const offline = Object.values(chats).some((log) => log.some((m) => m.offline));
  const urgent = stage === "compose" && left < RED_MS;

  return (
    <div className={styles.shade}>
      <div className={`${styles.screen} ${fx ? styles[fx] : ""}`} data-testid="phone-panel" data-stage={stage} data-fx={fx ?? ""}
        role="dialog" aria-label={`Text battle with ${name}`} style={{ "--foe": color } as CSSProperties}>
        <div className={styles.stage}>
          <div className={styles.arena}><Arena who={person} /></div>

          <div className={`${styles.card} ${styles.foeCard}`}>
            <b>{name}</b>
            <em>{TITLES[person]}</em>
            <div className={styles.trust}>
              <span>TRUST</span>
              <div role="meter" aria-label="Trust" aria-valuenow={trust} aria-valuemin={0} aria-valuemax={100}>
                <i className={trust <= 25 ? styles.low : ""} style={{ width: `${Math.min(100, trust)}%` }} />
              </div>
              <span>{trust}</span>
            </div>
          </div>

          <div className={styles.foe}>
            <div className={`${styles.foeSprite} ${styles[pose]}`}><Foe who={person} pose={pose} name={name} /></div>
            <div className={styles.desk} />
          </div>

          {stage === "waiting" && <div className={`${styles.speech} ${styles.dots}`} role="status" aria-label={`${name} is typing`}><i /><i /><i /></div>}
          {stage === "resolve" && line && <p className={styles.speech}>{line}</p>}

          {train.map((l, i) => <Lie key={l.id} text={l.text} slot={i} />)}

          <div className={styles.me}><Back /></div>
          <div className={`${styles.card} ${styles.meCard}`}>
            <b>You</b>
            <span className={honestLeft ? styles.honestLeft : styles.spent}>HONEST x{honestLeft}</span>
          </div>

          {fx === "excuse" && <Lie text={sent} slot={train.length} flying />}
          {fx === "honest" && <><p className={styles.words}>{sent}</p><div className={styles.hit} /><div className={styles.warm} /></>}
          {fx === "ok" && <p className={`${styles.words} ${styles.flop}`}>{sent || "..."}</p>}
          {fx === "no" && <div className={styles.shield}><span>NO</span></div>}
          {move?.shatter && (
            <div className={styles.shatter} aria-hidden="true">
              {[0, 1, 2, 3].map((i) => <span key={i}>{move.shatter}</span>)}
            </div>
          )}
        </div>

        <div className={urgent ? `${styles.fuse} ${styles.urgent}` : styles.fuse}>
          <div className={styles.track}>
            {stage === "compose" && <i style={{ width: `${(left / fuseMs) * 100}%` }} />}
          </div>
          <span role="timer">{stage === "compose" ? `${Math.ceil(left / 1000)}s` : "paused"}</span>
        </div>

        <div className={styles.box}>
          {move ? (
            <div className={styles.result} role="status">
              <b>{move.line1}</b>
              <p>{move.line2}</p>
              <button type="button" onClick={close}>Skip (E)</button>
            </div>
          ) : (
            <>
              <p className={styles.message} aria-live="polite">
                <b>{stage === "waiting" ? "You" : name}</b>
                {stage === "enter" ? "" : stage === "waiting" ? sent : line}
              </p>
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
                <input ref={inputRef} data-testid="reply-input" value={text} maxLength={200} autoComplete="off"
                  disabled={stage !== "compose"} placeholder={again ? "They did not follow that. Say it again." : "Type your reply"} aria-label="Your reply"
                  onChange={(e) => setText(e.target.value)}
                  // A movement key still held from walking must not fill the reply.
                  onKeyDown={(e) => { if (e.repeat && !text) e.preventDefault(); }} />
                <button type="submit" data-testid="send" disabled={stage !== "compose" || !text.trim()}>Send</button>
              </form>
              <div className={styles.meta}>
                <span>{clock(minute)}{offline ? " · offline mode" : ""}</span>
                <span>{text.length}/200</span>
              </div>
            </>
          )}
        </div>

        {stage === "enter" && (
          <div className={styles.enter} aria-hidden="true">
            <div className={styles.flash} />
            <div className={styles.swipe} />
          </div>
        )}
      </div>
    </div>
  );
}

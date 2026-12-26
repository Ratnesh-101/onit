// The fight tutorial: "slow down, show one key". No DOM in here; BossFight draws what view() says.
// Each lesson is taught once per player. Time scale is for the caller: step the fight with dt * scale.
import { FLAGS } from "../flags.ts";
import { ARENA, P } from "./contract.ts";
import type { Fight, Hazard, LessonAttack, Rect } from "./contract.ts";

export type Lesson = "move" | "hit" | LessonAttack;
export type Action = "left" | "right" | "down" | "jump" | "slash" | "dash" | "chai" | "other";
export const ATTACK_LESSONS: LessonAttack[] = ["text", "duck", "away", "jump", "parry"];

export const SLOW = 0.15;
export const WAIT_SECONDS = 4; // no key: the lesson lets go, real time
export const MAX_SHOWS = 2;
export const FIRST_ATTACK_BY = 6; // fight seconds
export const TICK_SECONDS = 0.6;
const MOVED = 24; // px
const IN_REACH = 130; // px from the boss centre: any closer to him than this and a slash lands
// seconds to impact: when the lesson starts, and where the world stops so the right key still works
const START: Record<LessonAttack, number> = { text: 0.2, duck: 0.5, away: 0.45, jump: 0.2, parry: 0.2 };
const STOP: Record<LessonAttack, number> = { text: 0.05, duck: 0.15, away: 0.25, jump: 0.12, parry: 0.08 };
const EARLY = 1.5; // no slow-mo (autopilot, reduced motion): the keycap comes this early

export type Memory = { done: Partial<Record<Lesson, boolean>>; shown: Partial<Record<Lesson, number>> };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const KEY = "onit.tutorial.v1";
let kept: Memory = { done: {}, shown: {} }; // used when storage is blocked: lasts as long as the page

function browserStore(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function loadMemory(store: Store | undefined = browserStore()): Memory {
  try {
    const raw = store?.getItem(KEY);
    if (raw) {
      const m = JSON.parse(raw) as Partial<Memory>;
      kept = { done: { ...m.done }, shown: { ...m.shown } };
    }
  } catch {
    // blocked or broken: use what this page remembers
  }
  return kept;
}

export function saveMemory(m: Memory, store: Store | undefined = browserStore()): void {
  kept = m;
  try {
    store?.setItem(KEY, JSON.stringify(m));
  } catch {
    // blocked: the page still remembers
  }
}

export function clearMemory(store: Store | undefined = browserStore()): Memory {
  // emptied in place: a running fight holds this same object and saves it again later
  kept.done = {};
  kept.shown = {};
  try {
    store?.removeItem(KEY);
  } catch {
    // blocked
  }
  return kept;
}

type Active = { lesson: LessonAttack; id: number; act: Action; t: number };
type Assist = { left: boolean; right: boolean; down: boolean; jumpHeld: boolean; until: number };

export type Coach = {
  mem: Memory;
  story: boolean; // the 90-second story forces only the text lesson
  auto: boolean; // autopilot: keycaps only, nothing remembered
  calm: boolean; // reduced motion: keycaps only
  scale: number;
  active: Active | null;
  tick: number; // real seconds of green tick left
  shake: number; // counts wrong keys
  ding: boolean; // caller plays it and clears it
  assist: Assist | null; // finishes the move the right key started
  moved: boolean;
  hit: boolean;
  startX: number;
  handled: Set<number>; // hazards already dealt with
  save: (m: Memory) => void;
};

export function createCoach(f: Fight, opts: { story?: boolean; auto?: boolean; calm?: boolean; mem?: Memory; save?: (m: Memory) => void } = {}): Coach {
  return {
    mem: opts.mem ?? loadMemory(), story: !!opts.story, auto: !!opts.auto, calm: !!opts.calm,
    scale: 1, active: null, tick: 0, shake: 0, ding: false, assist: null,
    moved: false, hit: false, startX: f.player.x, handled: new Set(), save: opts.save ?? saveMemory,
  };
}

const slows = (c: Coach) => !c.auto && !c.calm;

function learn(c: Coach, lesson: Lesson): void {
  if (c.auto || c.mem.done[lesson]) return;
  c.mem.done[lesson] = true;
  c.save(c.mem);
}

function miss(c: Coach, lesson: LessonAttack): void {
  if (c.auto) return;
  const n = (c.mem.shown[lesson] ?? 0) + 1;
  c.mem.shown[lesson] = n;
  if (n >= MAX_SHOWS) c.mem.done[lesson] = true;
  c.save(c.mem);
}

export function lessonOf(h: Hazard): LessonAttack | null {
  if (h.kind === "excuse") return h.rect.y > ARENA.floorY - 60 ? "text" : null; // the high one needs no key
  if (h.kind === "hand") return "duck";
  if (h.kind === "slam") return "away";
  if (h.kind === "shockwave") return "jump";
  return null;
}

/** Seconds until h reaches the player; Infinity when it will not. */
export function timeToHit(h: Hazard, f: Fight): number {
  const x = f.player.x;
  const left = h.rect.x - (x + P.w / 2);
  const right = x - P.w / 2 - (h.rect.x + h.rect.w);
  if (left < 0 && right < 0) return h.warn;
  if (left >= 0 && h.vx < 0) return h.warn + left / -h.vx;
  if (right >= 0 && h.vx > 0) return h.warn + right / h.vx;
  return Infinity;
}

function wants(f: Fight, lesson: LessonAttack): Action {
  if (lesson === "text" || lesson === "parry") return "slash";
  if (lesson === "duck") return "down";
  if (lesson === "jump") return "jump";
  return f.player.x - 100 >= 40 ? "left" : "right"; // away from the slam, and never into the boss or a wall
}

/** Call before each step: tells the boss to wait, or which lesson to set up next. */
export function before(c: Coach, f: Fight): void {
  const done = c.mem.done;
  const lessons: LessonAttack[] = c.story
    ? ["text"]
    : FLAGS.PARRY_ON
      ? ATTACK_LESSONS
      : ATTACK_LESSONS.filter((l) => l !== "parry");
  const next = lessons.find((l) => !done[l]) ?? null;
  const hold = (!done.move || !done.hit) && !(c.moved && c.hit) && f.time < FIRST_ATTACK_BY;
  f.coach = hold || next ? { hold, next } : undefined;
}

function end(c: Coach): void {
  c.active = null;
  c.scale = 1;
}

/** Call after each step, before the events are cleared. `real` is wall-clock seconds, `dt` fight seconds. */
export function after(c: Coach, f: Fight, real: number): void {
  c.tick = Math.max(0, c.tick - real);
  if (c.assist && f.time >= c.assist.until) c.assist = null;
  if (f.mode !== "fight") {
    end(c); // a truth break, a death or the end drops the lesson; nothing is counted
    c.assist = null;
    return;
  }
  const p = f.player;
  if (Math.abs(p.x - c.startX) > MOVED) {
    c.moved = true;
    learn(c, "move");
  }
  if (f.events.some((e) => e.type === "hit")) {
    c.hit = true;
    learn(c, "hit");
  }

  // until a lesson is taught, its attack cannot hurt
  if (slows(c)) for (const h of f.hazards) {
    let l = lessonOf(h);
    if (l === "text" && c.mem.done.text && !c.story && FLAGS.PARRY_ON && !c.mem.done.parry) l = "parry";
    if (l && !c.mem.done[l]) h.soft = true;
  }

  const a = c.active;
  if (a) {
    a.t += real;
    const h = f.hazards.find((x) => x.id === a.id);
    const tth = h ? timeToHit(h, f) : Infinity;
    if (!h || (!slows(c) && tth === Infinity)) {
      if (!slows(c)) miss(c, a.lesson);
      end(c);
    } else if (slows(c)) {
      if (a.t >= WAIT_SECONDS) {
        h.soft = true; // becomes harmless after 4s
        miss(c, a.lesson);
        end(c);
      } else if (tth <= STOP[a.lesson]) c.scale = 0;
      else c.scale += (SLOW - c.scale) * Math.min(1, real * 14);
    }
    return;
  }
  if (c.tick > 0) return; // one prompt at a time

  let best: { h: Hazard; lesson: LessonAttack; tth: number } | null = null;
  for (const h of f.hazards) {
    let lesson = lessonOf(h);
    if (lesson === "text" && c.mem.done.text && !c.story && FLAGS.PARRY_ON && !c.mem.done.parry) lesson = "parry";
    if (!lesson || c.mem.done[lesson] || c.handled.has(h.id) || h.reflected || h.life <= 0) continue;
    // only the slam is taught while it is still a warning: it lands the moment the warning ends
    if (slows(c) && h.warn > 0 && lesson !== "away") continue;
    const tth = timeToHit(h, f);
    if (tth > (slows(c) ? START[lesson] : EARLY)) continue;
    if (!best || tth < best.tth) best = { h, lesson, tth };
  }
  if (!best) return;
  const { h, lesson } = best;
  if (slows(c) && (lesson === "jump" || lesson === "duck") && !p.grounded) {
    if (lesson === "jump") {
      c.handled.add(h.id);
      learn(c, "jump"); // already in the air over it
    }
    return;
  }
  c.handled.add(h.id);
  c.active = { lesson, id: h.id, act: wants(f, lesson), t: 0 };
  if (slows(c)) {
    for (const x of f.hazards) x.soft = true; // no key can get through but the right one, so nothing may hurt
    p.chaiT = 0;
  }
}

/** A fresh key or button press. False = swallow it (wrong key during a lesson). */
export function press(c: Coach, f: Fight, act: Action): boolean {
  const a = c.active;
  if (!a) return true;
  if (act !== a.act) {
    c.shake += 1;
    return !slows(c);
  }
  const h = f.hazards.find((x) => x.id === a.id);
  if (slows(c)) {
    const p = f.player;
    if (act === "slash") {
      p.slashCd = 0;
      if (a.lesson === "parry") f.lastJAt = undefined; // tutorial parry never fails due to calm cooldown
      if (h) p.face = h.rect.x + h.rect.w / 2 >= p.x ? 1 : -1;
    }
    const span = act === "down" ? 0.7 : act === "jump" ? 0.35 : 0.3;
    if (act !== "slash") c.assist = { left: act === "left", right: act === "right", down: act === "down", jumpHeld: act === "jump", until: f.time + span };
  }
  learn(c, a.lesson);
  c.ding = true;
  c.tick = TICK_SECONDS;
  end(c);
  return true;
}

export type View = { ok: boolean; lesson: Lesson | null; acts: Action[]; label: string };
const LABEL: Record<LessonAttack, string> = { text: "SLASH", duck: "DUCK", away: "STEP", jump: "JUMP", parry: "PARRY" };

/** The one prompt to show now, or null. */
export function view(c: Coach, f: Fight): View | null {
  if (f.mode !== "fight") return null;
  if (c.tick > 0) return { ok: true, lesson: null, acts: [], label: "" };
  if (c.active) return { ok: false, lesson: c.active.lesson, acts: [c.active.act], label: LABEL[c.active.lesson] };
  if (!c.mem.done.move && !c.moved) return { ok: false, lesson: "move", acts: ["left", "right"], label: "MOVE" };
  if (!c.mem.done.hit && !c.hit) {
    // a slash from too far off, or turned away, does nothing: say what does
    const dx = f.boss.x - f.player.x;
    const toward: Action = dx >= 0 ? "right" : "left";
    if (Math.abs(dx) > IN_REACH) return { ok: false, lesson: "hit", acts: [toward], label: "CLOSER" };
    if (dx * f.player.face < 0) return { ok: false, lesson: "hit", acts: [toward], label: "TURN" };
    return { ok: false, lesson: "hit", acts: ["slash"], label: "SLASH" };
  }
  return null;
}

// ---- where the prompt goes ----
export type Spot = { x: number; y: number; tail: "down" | "up" | "left" | "right"; tailAt: number; overlap: number };
export const MARGIN = 17; // at least 16 on screen after rounding

function cover(a: Rect, b: Rect): number {
  return Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
}

/**
 * Screen pixels. Puts a w x h box by the player, at least MARGIN inside the arena, off everything in `avoid`.
 * Above the head first; then higher, beside, below, and at last anywhere free.
 */
export function placePrompt(w: number, h: number, arena: Rect, player: Rect, avoid: Rect[]): Spot {
  const gap = 12;
  const cx = player.x + player.w / 2;
  const mid = player.y + player.h / 2;
  const tries: [number, number][] = [];
  for (const up of [0, 0.7, 1.4, 2.2, 3]) {
    for (const side of [0, -0.6, 0.6, -1.2, 1.2]) tries.push([cx - w / 2 + side * w, player.y - gap - h - up * h]);
  }
  tries.push([player.x - gap - w, mid - h / 2], [player.x + player.w + gap, mid - h / 2], [cx - w / 2, player.y + player.h + gap]);
  for (let gy = 0; gy <= 8; gy++) for (let gx = 0; gx <= 8; gx++) tries.push([arena.x + (gx / 8) * arena.w, arena.y + (gy / 8) * arena.h]);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const all = [...avoid, player];
  let best: { x: number; y: number; overlap: number; cost: number } | null = null;
  for (let i = 0; i < tries.length; i++) {
    const x = clamp(tries[i][0], arena.x + MARGIN, arena.x + arena.w - MARGIN - w);
    const y = clamp(tries[i][1], arena.y + MARGIN, arena.y + arena.h - MARGIN - h);
    const overlap = all.reduce((s, r) => s + cover({ x, y, w, h }, r), 0);
    // the grid is a last resort: there, nearest wins
    const cost = i < 28 ? i : 1000 + Math.hypot(x + w / 2 - cx, y + h / 2 - mid);
    if (!best || overlap < best.overlap || (overlap === best.overlap && cost < best.cost)) best = { x, y, overlap, cost };
  }
  const { x, y, overlap } = best!;
  const tail = y + h <= player.y ? "down" : y >= player.y + player.h ? "up" : x >= cx ? "left" : "right";
  const flat = tail === "down" || tail === "up";
  const tailAt = flat ? clamp(cx - x, 12, w - 12) : clamp(mid - y, 10, h - 10);
  return { x, y, tail, tailAt, overlap };
}

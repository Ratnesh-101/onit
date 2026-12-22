import type { NpcId } from "./types.ts";
import type { GameState, PersonId, PlaceId, Where } from "../types.ts";
import { PEOPLE } from "../content.ts";
import { workedAt, type Log } from "./log.ts";
import { NPCS } from "./npc.ts";

export const CHOICES = ["What's going on?", "Cover for me", "Leave"] as const;
export type DialogueChoice = (typeof CHOICES)[number];

function say(npc: NpcId, line: string): string {
  const who = NPCS[npc]?.name ?? npc;
  return `${who}: ${line}`;
}

function formatClock(mins: number): string {
  const total = Math.max(0, Math.floor(mins));
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  const hh = String(h).padStart(2, "0");
  const mm = String(m).padStart(2, "0");
  return `${hh}:${mm}`;
}

function angriestName(state: GameState): string {
  const ids = Object.keys(state.trust) as PersonId[];
  let worst: PersonId | undefined;
  let low = Infinity;
  for (const id of ids) {
    const v = state.trust[id];
    if (typeof v !== "number") {
      continue;
    }
    if (v < low) {
      low = v;
      worst = id;
    }
  }
  if (worst === undefined) {
    return "no one";
  }
  return PEOPLE[worst]?.name ?? "someone";
}

function nextDeadlineText(state: GameState): string | null {
  let best: number | null = null;
  for (const task of state.tasks) {
    if (task.status !== "open") {
      continue;
    }
    const when = task.deadline;
    if (typeof when !== "number") {
      continue;
    }
    if (best === null || when < best) {
      best = when;
    }
  }
  if (best === null) {
    return null;
  }
  return formatClock(best);
}

export function greet(npc: NpcId): string {
  if (npc === "rohan") {
    return say(npc, `Yo bro! You look half asleep. Rough night?`);
  }
  if (npc === "meera") {
    return say(npc, `Hello. You missed the lecture again, didn't you?`);
  }
  return say(npc, `Arre, beta! Come, sit. Chai is fresh.`);
}

export function whatsGoingOn(npc: NpcId, state: GameState): string {
  const angry = angriestName(state);
  const due = nextDeadlineText(state);
  const lies = state.lies.length;
  const lieWord = lies === 1 ? `lie` : `lies`;
  const parts: string[] = [];
  if (npc === "rohan") {
    parts.push(`Bro, ${angry} is angry with you.`);
    if (due === null) {
      parts.push(`You have no open tasks, relax.`);
    } else {
      parts.push(`Next thing is due at ${due}, so move.`);
    }
    if (lies === 0) {
      parts.push(`You are keeping it honest so far, good stuff.`);
    } else {
      parts.push(`You are at ${lies} ${lieWord} already.`);
      parts.push(`Not cool, man.`);
    }
  } else if (npc === "meera") {
    parts.push(`You should know that ${angry} is very angry.`);
    if (due === null) {
      parts.push(`You have no open tasks right now.`);
    } else {
      parts.push(`The next deadline is at ${due}.`);
    }
    if (lies === 0) {
      parts.push(`You have been completely honest so far. Keep it up.`);
    } else {
      parts.push(`Also, you have told ${lies} ${lieWord}.`);
      parts.push(`Please be careful.`);
    }
  } else {
    parts.push(`Arre, ${angry} is angry with you, beta.`);
    if (due === null) {
      parts.push(`There are no open tasks today.`);
    } else {
      parts.push(`Next work is due at ${due}.`);
    }
    if (lies === 0) {
      parts.push(`No tall tales today, beta. Good job.`);
    } else {
      parts.push(`And ${lies} ${lieWord}, hmm? Careful now.`);
    }
  }
  return parts.join(" ");
}

function cutLieQuote(text: string): string {
  return text.length <= 28 ? text : `${text.slice(0, 28)}...`;
}

export function readLieAloud(npc: NpcId, lieText: string, place: Where): string {
  const quote = cutLieQuote(lieText);
  const placeName = place === "outside" ? "campus" : place;
  if (npc === "rohan") {
    return `It says '${quote}'. Bro, you are in my ${placeName}.`;
  }
  if (npc === "meera") {
    return `It says '${quote}'. You are in my ${placeName}.`;
  }
  return `It says '${quote}'. Beta, you are in my ${placeName}.`;
}

export function canCover(used: boolean): boolean {
  return !used;
}

export function canVouch(log: Log, place: PlaceId, used: boolean): boolean {
  return !used && workedAt(log, place);
}

export function coverLine(npc: NpcId): string {
  if (npc === "rohan") {
    return say(npc, `Say no more, bro. You were here all night.`);
  }
  if (npc === "meera") {
    return say(npc, `Understood. You were studying with me all day.`);
  }
  return say(npc, `Arre, don't worry. You were helping me here, beta.`);
}

export function vouchLine(
  npc: NpcId,
  log: Log,
  place: PlaceId,
  used: boolean,
): string | null {
  if (!canVouch(log, place, used)) {
    return null;
  }
  if (npc === "rohan") {
    return say(npc, `True, bro. I saw you busy at ${place}. I will say so.`);
  }
  if (npc === "meera") {
    return say(npc, `I confirm it. You were working at ${place}. I saw you.`);
  }
  return say(npc, `I saw you work at ${place}, beta. Ask anyone here.`);
}

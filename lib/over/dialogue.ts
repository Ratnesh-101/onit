import type { NpcId } from "./types.ts";
import type { GameState, PersonId, PlaceId, Where } from "../types.ts";
import { PEOPLE } from "../content.ts";
import { canNpcHelp } from "../rules.ts";
import { workedAt, type Log } from "./log.ts";
import { npcProfile } from "./npc.ts";

export const CHOICES = ["What's going on?", "Cover for me", "Leave"] as const;
export type DialogueChoice = (typeof CHOICES)[number];

function say(npc: NpcId, line: string): string {
  const who = npcProfile(npc).name;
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
  if (npc === "bunty") {
    return say(npc, `One more rep. Unlike you, I mean it when I say it.`);
  }
  if (npc === "rohan") {
    return say(npc, `Yo bro! You look half asleep. Rough night?`);
  }
  if (npc === "meera") {
    return say(npc, `Hello. You missed the lecture again, didn't you?`);
  }
  return say(npc, `Arre, beta! Come, sit. Chai is fresh.`);
}

const HELP_LINE: Record<NpcId, string> = {
  rohan: "I fixed your formatting. You're welcome.",
  meera: "Take my notes. Don't tell anyone.",
  chotu: "Chai. Now go.",
  bunty: "One more rep.",
};

export function whatsGoingOn(npc: NpcId, state: GameState): string {
  // Bunty has nothing to say about the day: the dialogue skips this choice for him.
  if (npc === "bunty") {
    return say(npc, `One more rep.`);
  }
  const angry = angriestName(state);
  const due = nextDeadlineText(state);
  const lies = state.lies.length;
  const lieWord = lies === 1 ? `lie` : `lies`;
  const parts: string[] = [];

  if (lies > 0) {
    const duePart = due === null ? "" : ` (${due})`;
    if (npc === "rohan") {
      parts.push(`Bro, ${angry} is angry${duePart} and you have ${lies} ${lieWord} out.`);
    } else if (npc === "meera") {
      parts.push(`${angry} is upset${duePart}, and you have ${lies} ${lieWord}.`);
    } else {
      parts.push(`Arre, ${angry} is angry${duePart} and ${lies} ${lieWord} out, beta.`);
    }
  } else if (npc === "rohan") {
    parts.push(due === null ? `Bro, ${angry} is chill. No open tasks.` : `Bro, ${angry} is waiting. Next task is due at ${due}.`);
  } else if (npc === "meera") {
    parts.push(due === null ? `${angry} has no open tasks.` : `${angry} is watching. Next deadline is at ${due}.`);
  } else {
    parts.push(due === null ? `Arre, ${angry} is fine, beta. No open tasks.` : `Arre, ${angry} is waiting, beta. Next due at ${due}.`);
  }

  if (canNpcHelp(state, npc)) {
    parts.push(HELP_LINE[npc]);
  } else if (npc === "rohan") {
    parts.push(`Keep moving, bro.`);
  } else if (npc === "meera") {
    parts.push(`Stay focused.`);
  } else {
    parts.push(`Keep going, beta.`);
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

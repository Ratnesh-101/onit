import type { NpcId } from "./types.ts";
import type { PlaceId } from "../types.ts";

export type NpcProfile = {
  id: NpcId;
  name: string;
  role: string;
  place: PlaceId;
  voice: string;
};

export const NPCS: Record<NpcId, NpcProfile> = {
  rohan: {
    id: "rohan",
    name: "Rohan",
    role: "Roommate",
    place: "hostel",
    voice:
      "Sleepy hostel bro. Talks in short casual bursts, calls people bro, says chill a lot, and turns out to be surprisingly helpful once he is actually awake.",
  },
  meera: {
    id: "meera",
    name: "Meera",
    role: "Topper",
    place: "classroom",
    voice:
      "Crisp and sharp topper. Speaks in tidy organized sentences, sticks to facts and timelines, and has little patience for vague answers.",
  },
  chotu: {
    id: "chotu",
    name: "Chotu Bhaiya",
    role: "Cafe owner",
    place: "cafe",
    voice:
      "Warm cafe owner. Calls students beta, remembers faces and usual orders, notices small details around the cafe, and talks slowly over the sound of the kettle.",
  },
};

const NPC_IDS: NpcId[] = ["rohan", "meera", "chotu"];

export function getNpc(id: NpcId): NpcProfile {
  return NPCS[id];
}

export function npcAtPlace(place: PlaceId): NpcProfile {
  for (const id of NPC_IDS) {
    const npc: NpcProfile = NPCS[id];
    if (npc.place === place) {
      return npc;
    }
  }
  throw new Error("No npc found at that place.");
}

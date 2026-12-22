import { PLACES } from "../../lib/content.ts";
import type { MapId } from "../../lib/over/types.ts";
import type { Task } from "../../lib/types.ts";

// How to get to a task's desk from where the player is. map is null in the clickable rooms view.
export function routeTo(task: Task, map: MapId | null, here: string): string {
  const room = PLACES[task.place].name;
  if (map === null) return here === task.place ? `Work on it here` : `Tap ${room}`;
  if (map === task.place) return `Walk to the ${task.title} desk`;
  if (map === "campus") return `Go in the ${room} door`;
  return `Leave by the bottom door, then ${room}`;
}

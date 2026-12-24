import { PLACES } from "../../lib/content.ts";
import { MAPS } from "../../lib/over/maps.ts";
import type { MapId, Tile } from "../../lib/over/types.ts";
import type { Task } from "../../lib/types.ts";

// How to get to a task's desk from where the player is. map is null in the clickable rooms view.
export function routeTo(task: Task, map: MapId | null, here: string, tile?: Tile): string {
  const room = PLACES[task.place].name;
  if (map === null) return here === task.place ? `Work on it here` : `Tap ${room}`;
  const atIt = map === task.place && tile && MAPS[map].stations.some(
    (s) => s.taskId === task.id && Math.abs(s.at.x - tile.x) + Math.abs(s.at.y - tile.y) === 1);
  if (atIt) return `Work on it here`;
  if (map === task.place) return `Walk to the ${task.title} desk`;
  if (map === "campus") return `Go in the ${room} door`;
  return `Leave by the bottom door, then ${room}`;
}

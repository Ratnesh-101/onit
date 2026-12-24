// Keeps the screen-space labels (prompt, names, speech) off each other.
import type { Rect } from "./train.ts";

/** A label centred on cx, cy. */
export type Label = { cx: number; cy: number; w: number; h: number; text: string; prompt?: boolean };

const GAP = 2;

/**
 * Labels come in priority order: each stays where it asked to be unless an earlier one
 * (or an obstacle) is there, then it moves up, or down if there is no room above.
 */
export function placeLabels(labels: readonly Label[], obstacles: readonly Rect[], viewW: number): Label[] {
  const taken: Rect[] = [...obstacles];
  return labels.map((label) => {
    const { w, h } = label;
    const cx = Math.max(w / 2 + GAP, Math.min(viewW - w / 2 - GAP, label.cx));
    const hit = (cy: number): Rect | undefined =>
      taken.find(
        (r) =>
          cx - w / 2 < r.x + r.w + GAP && r.x < cx + w / 2 + GAP &&
          cy - h / 2 < r.y + r.h + GAP && r.y < cy + h / 2 + GAP,
      );
    let cy = label.cy;
    for (let r = hit(cy); r; r = hit(cy)) cy = r.y - GAP - h / 2;
    if (cy < label.cy && cy - h / 2 < 0) {
      cy = label.cy;
      for (let r = hit(cy); r; r = hit(cy)) cy = r.y + r.h + GAP + h / 2;
    }
    taken.push({ x: cx - w / 2, y: cy - h / 2, w, h });
    return { ...label, cx, cy };
  });
}

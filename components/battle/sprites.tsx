import type { Pose } from "../../lib/battle.ts";
import type { PersonId } from "../../lib/types.ts";

// Sprites are painted onto a small grid, then outlined, then drawn as SVG strips.
type Grid = (string | null)[][];
type Paint = (x: number, y: number, w: number, h: number, c: string) => void;

const OUT = "#1d1b26";
const HAIR = "#2b2130";
const HAIR_HI = "#4a3a52";
const WHITE = "#ffffff";

function canvas(w: number, h: number): { grid: Grid; r: Paint } {
  const grid: Grid = Array.from({ length: h }, () => Array<string | null>(w).fill(null));
  const r: Paint = (x, y, rw, rh, c) => {
    for (let j = Math.max(0, y); j < Math.min(h, y + rh); j++) {
      for (let i = Math.max(0, x); i < Math.min(w, x + rw); i++) grid[j][i] = c;
    }
  };
  return { grid, r };
}

function outline(grid: Grid): Grid {
  return grid.map((row, y) => row.map((c, x) => {
    if (c) return c;
    const near = grid[y - 1]?.[x] || grid[y + 1]?.[x] || row[x - 1] || row[x + 1];
    return near ? OUT : null;
  }));
}

const LOOK: Record<PersonId, { sleeve: string; dark: string; body: string }> = {
  iyer: { sleeve: "#3f4a8f", dark: "#2f3870", body: "#3f4a8f" },
  kavya: { sleeve: "#f2b705", dark: "#c98f00", body: "#f2b705" },
  arjun: { sleeve: "#3a6ea5", dark: "#2a4f7a", body: "#2f9e6d" },
};

function paintFoe(who: PersonId, pose: Pose): Grid {
  const { grid, r } = canvas(44, 46);
  const mad = pose === "furious";
  const sly = pose === "suspicious";
  const skin = mad ? "#e8815f" : "#dda06c";
  const shade = mad ? "#c25a43" : "#b97c4c";
  const { sleeve, dark, body } = LOOK[who];

  // Long hair sits behind everything.
  if (who === "kavya") {
    r(17, 2, 10, 5, HAIR); r(18, 1, 8, 1, HAIR); r(19, 3, 3, 1, HAIR_HI);
    r(11, 9, 22, 19, HAIR); r(10, 13, 24, 13, HAIR);
  }

  // Body
  r(19, 24, 6, 5, shade);
  r(13, 28, 18, 2, body); r(10, 30, 24, 16, body); r(9, 32, 26, 14, body);
  if (who === "iyer") {
    r(18, 28, 8, 3, WHITE); r(19, 31, 6, 5, WHITE); r(20, 36, 4, 4, WHITE);
    r(21, 29, 2, 10, "#c9414a"); r(20, 29, 4, 2, "#c9414a");
    r(16, 29, 2, 6, dark); r(26, 29, 2, 6, dark); r(18, 35, 1, 5, dark); r(25, 35, 1, 5, dark);
    r(12, 37, 4, 1, WHITE); r(13, 35, 1, 2, "#e14b4b");
  } else if (who === "kavya") {
    r(18, 28, 8, 2, skin); r(19, 30, 6, 1, skin);
    r(16, 30, 1, 8, "#e0567a"); r(27, 30, 1, 8, "#e0567a"); r(17, 38, 10, 1, "#e0567a");
    r(19, 39, 6, 6, WHITE); r(20, 40, 4, 2, "#e0567a"); r(20, 43, 4, 1, "#9a9aa8");
    r(10, 42, 24, 1, dark);
  } else {
    r(17, 28, 10, 2, sleeve); r(20, 30, 4, 16, sleeve); r(19, 30, 1, 5, WHITE); r(24, 30, 1, 5, WHITE);
    for (const y of [34, 38, 42]) { r(9, y, 11, 1, "#23784f"); r(24, y, 11, 1, "#23784f"); }
    r(12, 31, 5, 1, "#5fd39c");
  }

  // Head
  r(14, 9, 16, 14, skin); r(13, 11, 18, 10, skin); r(16, 23, 12, 1, skin);
  r(28, 11, 3, 10, shade); r(26, 21, 4, 2, shade); r(17, 24, 10, 1, shade);
  r(11, 14, 2, 4, skin); r(31, 14, 2, 4, shade);

  // Hair
  if (who === "iyer") {
    r(14, 5, 16, 4, "#a9abb8"); r(12, 7, 4, 7, "#a9abb8"); r(28, 7, 4, 7, "#8b8d9c");
    r(16, 5, 8, 1, "#d4d6e0"); r(17, 8, 10, 1, skin);
  } else if (who === "kavya") {
    r(13, 7, 18, 4, HAIR); r(12, 9, 5, 5, HAIR); r(27, 9, 5, 4, HAIR); r(16, 7, 7, 1, HAIR_HI);
    r(17, 6, 10, 1, "#e0567a"); r(11, 18, 2, 2, "#ffd166"); r(31, 18, 2, 2, "#ffd166");
  } else {
    r(13, 6, 18, 4, HAIR); r(15, 4, 14, 2, HAIR); r(19, 2, 11, 2, HAIR); r(25, 1, 6, 2, HAIR);
    r(13, 9, 2, 4, HAIR); r(29, 9, 2, 4, HAIR); r(20, 3, 7, 1, HAIR_HI); r(16, 6, 8, 1, HAIR_HI);
    r(10, 11, 3, 8, "#5fd39c"); r(9, 12, 1, 6, "#444857"); r(31, 11, 3, 8, "#444857");
    r(11, 5, 2, 6, "#444857"); r(31, 5, 2, 6, "#444857"); r(12, 3, 3, 2, "#444857");
    r(11, 19, 1, 3, "#444857"); r(12, 22, 4, 1, "#444857"); r(16, 21, 2, 2, OUT);
  }

  // Eyes: open, narrowed to one side, or small and fixed
  const eye = (x: number) => {
    if (mad) { r(x, 14, 4, 3, WHITE); r(x + 1, 15, 2, 2, OUT); }
    else if (sly) { r(x, 15, 4, 2, WHITE); r(x, 14, 4, 1, shade); r(x, 15, 2, 2, OUT); }
    else { r(x, 13, 4, 4, WHITE); r(x + 1, 14, 2, 3, OUT); r(x + 1, 14, 1, 1, WHITE); }
  };
  eye(15); eye(24);
  const brow = who === "iyer" ? "#777a8c" : HAIR;
  if (mad) {
    r(14, 11, 2, 2, brow); r(16, 12, 2, 2, brow); r(18, 13, 2, 2, brow);
    r(28, 11, 2, 2, brow); r(26, 12, 2, 2, brow); r(24, 13, 2, 2, brow);
  } else if (sly) {
    r(15, 13, 5, 1, brow); r(24, 10, 5, 1, brow); r(28, 11, 1, 1, brow);
  } else {
    r(15, 11, 4, 1, brow); r(25, 11, 4, 1, brow);
  }
  if (who === "iyer") {
    for (const x of [14, 23]) { r(x, 12, 6, 1, OUT); r(x, 17, 6, 1, OUT); r(x, 12, 1, 6, OUT); r(x + 5, 12, 1, 6, OUT); }
    r(20, 14, 3, 1, OUT);
    if (mad) { r(12, 9, 5, 2, brow); r(27, 9, 5, 2, brow); }
  }
  r(21, 16, 2, 3, shade);

  // Mouth. Kavya never stops smiling.
  if (who === "kavya") {
    if (mad) { r(15, 19, 14, 5, OUT); r(16, 20, 12, 1, WHITE); r(16, 21, 12, 1, "#c22f4e"); r(16, 22, 12, 1, WHITE); }
    else if (sly) { r(16, 20, 12, 2, WHITE); r(15, 19, 1, 2, OUT); r(28, 18, 1, 3, OUT); r(16, 22, 12, 1, OUT); for (const x of [19, 22, 25]) r(x, 20, 1, 2, "#d5d5df"); }
    else { r(15, 19, 14, 1, OUT); r(16, 20, 12, 2, WHITE); r(17, 22, 10, 1, "#c22f4e"); r(18, 23, 8, 1, OUT); }
  } else {
    if (mad) { r(17, 20, 10, 4, OUT); r(18, 20, 8, 1, WHITE); r(19, 22, 6, 1, "#c22f4e"); }
    else if (sly) { r(18, 21, 6, 1, OUT); r(24, 20, 2, 1, OUT); }
    else if (who === "arjun") { r(18, 20, 8, 1, OUT); r(19, 21, 6, 1, WHITE); r(19, 22, 6, 1, OUT); }
    else r(18, 21, 8, 1, OUT);
    if (who === "iyer") { r(17, 19, 10, 1, "#a9abb8"); r(16, 20, mad ? 2 : 3, 1, "#a9abb8"); r(mad ? 26 : 25, 20, mad ? 2 : 3, 1, "#a9abb8"); }
  }

  // Arms and what they hold
  if (mad) {
    r(5, 23, 5, 12, sleeve); r(8, 31, 4, 6, sleeve); r(4, 17, 6, 6, skin); r(4, 19, 6, 1, shade); r(5, 34, 4, 1, dark);
    r(34, 23, 5, 12, sleeve); r(32, 31, 4, 6, sleeve); r(34, 17, 6, 6, skin); r(34, 19, 6, 1, shade); r(35, 34, 4, 1, dark);
    if (who === "iyer") for (let i = 0; i < 15; i++) r(39 - (i >> 2), 16 - i, 1, 1, "#e8c98a");
    if (who === "kavya") { r(1, 5, 11, 13, "#8a5a3c"); r(2, 7, 9, 10, WHITE); r(4, 4, 5, 2, "#c9ccd8"); for (const y of [9, 11, 13]) r(3, y, 7, 1, "#c22f4e"); }
    if (who === "arjun") { r(35, 8, 6, 10, OUT); r(36, 9, 4, 7, "#ff6b5f"); }
  } else if (sly) {
    r(6, 31, 4, 9, sleeve); r(8, 38, 18, 4, sleeve); r(8, 41, 18, 1, dark); r(24, 38, 5, 4, skin);
    r(34, 31, 4, 9, sleeve); r(29, 36, 8, 4, sleeve); r(27, 28, 5, 9, sleeve); r(31, 28, 1, 9, dark);
    r(26, 24, 5, 4, skin); r(25, 23, 3, 2, skin); r(27, 26, 4, 1, shade);
  } else {
    r(5, 31, 5, 13, sleeve); r(9, 32, 1, 12, dark); r(5, 43, 5, 3, skin);
    r(34, 31, 5, 9, sleeve); r(34, 32, 1, 8, dark);
    if (who === "iyer") { r(35, 38, 5, 4, skin); for (let i = 0; i < 22; i++) r(37 + (i >> 2), 40 - i, 1, 1, "#e8c98a"); }
    else if (who === "kavya") { r(28, 33, 11, 13, "#8a5a3c"); r(29, 35, 9, 11, WHITE); r(31, 32, 5, 2, "#c9ccd8"); for (const y of [37, 39, 41, 43]) r(31, y, 6, 1, "#e0567a"); r(37, 40, 4, 4, skin); }
    else { r(34, 28, 6, 10, OUT); r(35, 29, 4, 7, "#7fe0ff"); r(35, 37, 5, 4, skin); }
  }
  return outline(grid);
}

function paintBack(): Grid {
  const { grid, r } = canvas(44, 44);
  const hood = "#7d6bb0";
  const hoodDark = "#5c4d88";
  // Shoulders, hood, arms
  r(11, 24, 22, 3, hood); r(8, 27, 28, 17, hood); r(6, 30, 32, 14, hood);
  r(6, 30, 3, 14, hoodDark); r(35, 30, 3, 14, hoodDark);
  r(13, 21, 18, 5, hoodDark); r(15, 25, 14, 2, hoodDark);
  // Head from behind
  r(19, 18, 6, 4, "#b97c4c");
  r(10, 12, 2, 4, "#dda06c"); r(32, 12, 2, 4, "#dda06c");
  r(13, 4, 18, 15, HAIR); r(12, 6, 20, 11, HAIR); r(15, 19, 14, 1, HAIR);
  r(11, 3, 4, 3, HAIR); r(17, 1, 4, 4, HAIR); r(24, 2, 5, 3, HAIR); r(30, 4, 4, 3, HAIR); r(32, 9, 2, 2, HAIR);
  r(16, 5, 7, 1, HAIR_HI); r(14, 7, 2, 4, HAIR_HI); r(25, 7, 4, 1, HAIR_HI); r(20, 9, 3, 1, HAIR_HI); r(22, 13, 1, 4, HAIR_HI);
  // Backpack
  r(13, 28, 18, 16, "#d9633f"); r(12, 30, 20, 14, "#d9633f"); r(19, 26, 6, 2, "#a8452a");
  r(13, 28, 18, 2, "#ef8259"); r(12, 35, 20, 1, "#a8452a"); r(15, 37, 14, 7, "#c0532f"); r(15, 37, 14, 1, "#ef8259");
  r(21, 34, 2, 4, "#ffd166"); r(27, 31, 3, 3, "#7fe0ff"); r(14, 31, 2, 2, "#ffd166");
  return outline(grid);
}

function Sprite({ grid, label }: { grid: Grid; label: string }) {
  const strips: { x: number; y: number; w: number; c: string }[] = [];
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const c = row[x];
      let w = 1;
      while (x + w < row.length && row[x + w] === c) w++;
      if (c) strips.push({ x, y, w, c });
      x += w;
    }
  });
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${grid[0].length} ${grid.length}`} width="100%"
      shapeRendering="crispEdges" style={{ display: "block" }}>
      {strips.map((s) => <rect key={`${s.x}-${s.y}`} x={s.x} y={s.y} width={s.w} height={1} fill={s.c} />)}
    </svg>
  );
}

const cache = new Map<string, Grid>();
function cached(key: string, make: () => Grid): Grid {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}

export function Foe({ who, pose, name }: { who: PersonId; pose: Pose; name: string }) {
  return <Sprite grid={cached(`${who}-${pose}`, () => paintFoe(who, pose))} label={`${name}, ${pose}`} />;
}

export function Back() {
  return <Sprite grid={cached("back", paintBack)} label="You, from behind" />;
}

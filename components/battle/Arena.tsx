import type { ReactNode } from "react";
import type { PersonId } from "../../lib/types.ts";

type Box = [x: number, y: number, w: number, h: number, fill: string];
const boxes = (list: Box[]) => list.map(([x, y, w, h, fill], i) => <rect key={i} x={x} y={y} width={w} height={h} fill={fill} />);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

// 240 x 110, cropped to fit. The middle third stays visible on a phone.
const ROOMS: Record<PersonId, ReactNode> = {
  // Lecture hall: board, clock, tiers of benches running down to the player
  iyer: boxes([
    [0, 0, 240, 110, "#c9b48a"], [0, 0, 240, 5, "#8d7448"], [0, 5, 240, 2, "#a88d5c"],
    [22, 11, 150, 40, "#6b4a2b"], [25, 14, 144, 34, "#24503f"], [25, 14, 144, 2, "#1b3f31"],
    [32, 21, 34, 1, "#cfe3d6"], [32, 26, 48, 1, "#8fb5a2"], [32, 31, 40, 1, "#8fb5a2"], [32, 36, 22, 1, "#8fb5a2"],
    [92, 20, 1, 20, "#cfe3d6"], [92, 40, 34, 1, "#cfe3d6"], [96, 36, 4, 4, "#ffd166"], [103, 31, 4, 9, "#ffd166"], [110, 25, 4, 15, "#ffd166"], [117, 20, 4, 20, "#e2694a"],
    [60, 50, 12, 2, "#e9e4d4"], [76, 50, 5, 2, "#ffd166"],
    [190, 13, 20, 20, "#5a4022"], [192, 15, 16, 16, "#fbf6e6"], [199, 17, 2, 7, "#1d1b26"], [200, 22, 6, 2, "#c9414a"],
    [0, 60, 240, 4, "#8d7448"], [0, 64, 240, 46, "#a9814f"],
    ...range(3).flatMap((i): Box[] => [[0, 70 + i * 14, 240, 5, "#c79a60"], [0, 75 + i * 14, 240, 7, "#7c5630"], [0, 82 + i * 14, 240, 2, "#5e3f22"]]),
    ...range(3).flatMap((i) => range(9).map((k): Box => [10 + k * 28 + i * 5, 75 + i * 14, 2, 7, "#5e3f22"])),
  ]),
  // An office where everything that could be pink is pink
  kavya: boxes([
    [0, 0, 240, 110, "#ff9ec4"], ...range(20).map((i): Box => [i * 12, 0, 6, 62, "#ffadd0"]),
    [0, 0, 240, 4, "#e0567a"],
    ...range(12).flatMap((i): Box[] => { const c = ["#ffd166", "#ffffff", "#e0567a"][i % 3]; return [[4 + i * 20, 4, 11, 3, c], [6 + i * 20, 7, 7, 3, c], [8 + i * 20, 10, 3, 2, c]]; }),
    [22, 18, 46, 32, "#ffffff"], [24, 20, 42, 28, "#ffe3ef"], [24, 38, 42, 10, "#ffc2da"], [44, 18, 2, 32, "#ffffff"], [28, 23, 8, 3, "#ffffff"], [52, 27, 9, 3, "#ffffff"],
    [86, 18, 44, 30, "#c43d63"], [88, 20, 40, 26, "#fff4f8"],
    ...range(3).flatMap((r) => range(5).map((c): Box => [91 + c * 7, 23 + r * 7, 5, 5, r * 5 + c < 11 ? "#e0567a" : "#ffd3e3"])),
    [150, 20, 22, 20, "#ffffff"], [153, 24, 6, 6, "#e0567a"], [161, 24, 6, 6, "#e0567a"], [153, 28, 14, 4, "#e0567a"], [156, 32, 8, 3, "#e0567a"], [158, 35, 4, 2, "#e0567a"],
    [0, 60, 240, 3, "#ffffff"], [0, 63, 240, 47, "#e8729b"],
    ...range(4).flatMap((r) => range(11).map((c): Box => [c * 24 + (r % 2) * 12, 63 + r * 12, 12, 12, "#f084aa"])),
    [6, 44, 10, 16, "#ffffff"], [8, 32, 6, 12, "#ff5c93"], [3, 36, 5, 8, "#ff7dab"], [14, 35, 5, 9, "#ff7dab"],
  ]),
  // Startup at night: neon, racks, a floor grid that never sleeps
  arjun: (
    <>
      {boxes([
        [0, 0, 240, 110, "#3a2f6b"], ...range(8).map((i): Box => [i * 32, 0, 1, 60, "#4b3d86"]), [0, 20, 240, 1, "#4b3d86"], [0, 40, 240, 1, "#4b3d86"],
        [18, 12, 52, 34, "#0b0c18"],
        ...range(6).map((i): Box => [21 + i * 8, 24 - (i % 3) * 4, 6, 22 + (i % 3) * 4, "#262a4d"]),
        ...range(10).map((i): Box => [22 + ((i * 17) % 44), 28 + ((i * 7) % 15), 1, 1, "#ffd166"]),
        [172, 10, 28, 50, "#0b0c18"], ...range(6).flatMap((i): Box[] => [[174, 13 + i * 8, 24, 5, "#262a4d"], [176, 15 + i * 8, 2, 1, "#5fffb0"], [180, 15 + i * 8, 2, 1, i % 2 ? "#ff4fa3" : "#5fffb0"], [186, 15 + i * 8, 9, 1, "#3c4270"]]),
        [0, 58, 240, 2, "#5fffb0"], [0, 60, 240, 50, "#251f4a"],
        ...[64, 70, 79, 92, 108].map((y): Box => [0, y, 240, 1, "#2fa87b"]),
      ])}
      {range(15).map((i) => <line key={i} x1={120 + (i - 7) * 16} y1={60} x2={120 + (i - 7) * 44} y2={110} stroke="#2fa87b" strokeWidth={0.8} />)}
      <g fill="none" strokeWidth={2} shapeRendering="auto" strokeLinejoin="round">
        <path d="M78 50 L92 38 L104 45 L128 32 M116 31 H129 V42" stroke="#ff4fa3" opacity={0.35} strokeWidth={6} />
        <path d="M78 50 L92 38 L104 45 L128 32 M116 31 H129 V42" stroke="#ff8cc6" />
        <path d="M138 36 H158 M138 43 H152" stroke="#5fffb0" opacity={0.35} strokeWidth={6} />
        <path d="M138 36 H158 M138 43 H152" stroke="#baffdc" />
      </g>
    </>
  ),
};

export default function Arena({ who }: { who: PersonId }) {
  return (
    <svg viewBox="0 0 240 110" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" shapeRendering="crispEdges" aria-hidden="true">
      {ROOMS[who]}
    </svg>
  );
}

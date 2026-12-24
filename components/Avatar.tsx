import type { PersonId } from "../lib/types.ts";

// One shared palette. Every face is drawn from these keys.
// "." is transparent. Each grid row must be exactly 12 characters.
export const PALETTE: Record<string, string> = {
  k: "#1d1b26", // outline
  s: "#f2c79b", // skin
  S: "#d9a074", // skin shade
  h: "#2b2118", // dark hair
  g: "#9a9a9a", // grey hair
  w: "#ffffff", // white (eyes, teeth, shirt collar)
  b: "#111111", // pupil
  m: "#8a2b2b", // mouth
  f: "#4a4a5a", // formal jacket
  Y: "#f2b705", // yellow top
  c: "#3a6ea5", // hoodie
  C: "#2a4f7a", // hoodie shade
  H: "#444857", // headset
  B: "#7a6a8a", // tired bags under eyes
  u: "#6b5b95", // grey-purple hoodie
};

export const FACES: Record<PersonId | "you", { label: string; rows: string[] }> = {
  iyer: {
    label: "Prof Iyer",
    rows: [
      "............",
      "...kkkkkk...",
      "..kggggggk..",
      ".kggggggggk.",
      ".kggssssggk.",
      ".kkbkkkbksk.",
      ".ksssSssssk.",
      ".kssmmmmssk.",
      "..kSssssSk..",
      ".kffkwwkffk.",
      ".kffffwwffk.",
      ".kkkkkkkkkk.",
    ],
  },
  kavya: {
    label: "Kavya",
    rows: [
      ".....hh.....",
      "...khhhhk...",
      "..khhhhhhk..",
      ".khhhhhhhhk.",
      ".khsssssssk.",
      ".kwbsswbssk.",
      ".kwwwwwwwwk.",
      ".kkwwwwwwkk.",
      "..kmmmmmmk..",
      ".kYYYYYYYYk.",
      ".kYYYYYYYYk.",
      ".kkkkkkkkkk.",
    ],
  },
  arjun: {
    label: "Arjun",
    rows: [
      "....HHHH....",
      "...HhhhhH...",
      "..khhhhhhk..",
      ".khhhhhhhhk.",
      "Hkhsssssssk.",
      "Hkssbssbssk.",
      ".kssssSsssk.",
      ".kssmmmmssk.",
      "..kSssssSk..",
      ".kcccccccck.",
      ".kcCcccccck.",
      ".kkkkkkkkkk.",
    ],
  },
  you: {
    label: "You",
    rows: [
      "............",
      "...khhhhk...",
      "..khhhhhhk..",
      ".khhhhhhhhk.",
      ".khsssssssk.",
      ".kkkkskkkkk.",
      ".kBsssssBsk.",
      ".ksssssssk..",
      "..kSssmmSk..",
      ".kuuuuuuuuk.",
      ".kuuuuuuuuk.",
      ".kkkkkkkkkk.",
    ],
  },
};

export default function Avatar({
  who,
  size = 48,
}: {
  who: PersonId | "you";
  size?: number;
}) {
  const face = FACES[who];
  const cells: { x: number; y: number; fill: string }[] = [];
  face.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === ".") continue;
      cells.push({ x, y, fill: PALETTE[ch] });
    }
  });

  return (
    <svg
      role="img"
      aria-label={face.label}
      viewBox="0 0 12 12"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      data-avatar="idle"
      style={{
        display: "block",
        animation: "onit-avatar-bounce 2.2s ease-in-out infinite",
      }}
    >
      <style>{`
        @keyframes onit-avatar-bounce {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-2px); }
        }
        @media (prefers-reduced-motion: reduce) {
          [data-avatar="idle"] { animation: none !important; }
        }
      `}</style>
      <title>{face.label}</title>
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />
      ))}
    </svg>
  );
}

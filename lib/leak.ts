// The leaked group chat. Code owns every fact and verdict; banter is decoration.
import { dateFromSeed } from "./daily.ts";
import { score as scoreOf } from "./rules.ts";
import type { GameState, Lie, PersonId, Receipt } from "./types.ts";

export type ChatLine = { who: PersonId; text: string; quote?: string };
export type Card = { rank: string; worstQuote: string; caughtBy: string; score: number; text: string };

export const GROUP_NAME = "people waiting on him";
export const NAMES: Record<PersonId, string> = { iyer: "Prof Iyer", kavya: "Kavya", arjun: "Arjun" };

// Banter line N is spoken by BANTER_ORDER[N].
export const BANTER_ORDER: PersonId[] = ["kavya", "arjun", "iyer", "kavya"];

const PEOPLE_IDS: PersonId[] = ["iyer", "kavya", "arjun"];
type Voices = Record<PersonId, string[]>;

const pick = <T>(list: T[], i: number): T => list[i % list.length];
const fill = (s: string, words: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => words[k] ?? "");
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

// A further false claim from a message that has already paid for its first one.
const isExtra = (r: Receipt) => r.verdict === "BUSTED" && r.trustChange === 0;
// In a leak, the first receipt of each message leads. After being caught in person the paid one is
// already spent, so a free one has to lead or his words would never reach the chat.
const followsUp = (r: Receipt, all: Receipt[]) =>
  isExtra(r) && r !== (all.find((x) => x.lieId === r.lieId && !isExtra(x)) ?? all.find((x) => x.lieId === r.lieId));

// The wording judge() uses for a progress fact.
const PROGRESS_FACT = /^(.+?) was at (\d+%) when you said this \(.*?\)(?:, now (\d+%))?$/i;
const theItem = (name: string) => (/^the /i.test(name) ? lowerFirst(name) : `the ${lowerFirst(name)}`);

// Turns a receipt fact ("Was outside", "Report was at 0% when you said this") into a clause
// that reads on its own in the chat, where he is talked about and never addressed.
// `short` leaves out when it was, for the tight one-liners.
function clause(fact: string, short = false): string {
  const f = fact.trim().replace(/[.!?]+$/, "");
  if (/^was /i.test(f)) return `he ${lowerFirst(f)}`;
  if (/^told /i.test(f)) return `he ${lowerFirst(f)}`;
  const m = f.match(PROGRESS_FACT);
  if (!m) return lowerFirst(f);
  const [, name, at, now] = m;
  if (short) return `${theItem(name)} was at ${at}`;
  return `${theItem(name)} was at ${at} when he sent that${now ? `, though it is ${now} now` : ""}`;
}
const visible = (s: string | undefined) => (s && /[\p{L}\p{N}\p{P}\p{S}]/u.test(s) ? s.trim() : "");

const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;
const BANNED_LINE = /https?:|www\.|\bbusted\b|\bverdict\b|\btrust\b|close call/i;

function sanitizeSnippet(raw: string | undefined, maxWords: number, maxChars: number): string {
  const cleaned = visible(raw)
    .replace(EMOJI, "")
    .replace(/\s*(?:\u2026|\.{2,})/g, ".")
    .replace(/\s*[\u2012-\u2015]\s*|\s+-+\s+|--+/g, ", ")
    .replace(/["{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || BANNED_LINE.test(cleaned)) return "";
  let out = cleaned.split(/\s+/).slice(0, maxWords).join(" ");
  if (out.length > maxChars) {
    out = out.slice(0, maxChars);
    const cut = out.lastIndexOf(" ");
    if (cut >= 4) out = out.slice(0, cut);
  }
  return out.replace(/[.,;:!?]+$/, "").trim();
}

function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

// ---------- variety ----------
// Each new leak or run takes the next number, so two in a row never pick the same lines.
// Rebuilding with the same objects (a re-render, or banter arriving late) keeps its number.

let turn = Math.floor(Math.random() * 1000);
const turns = new WeakMap<object, number>();

function turnFor(key: object | undefined): number {
  if (!key) return 0;
  const known = turns.get(key);
  if (known !== undefined) return known;
  turns.set(key, ++turn);
  return turn;
}

// ---------- banter ----------

function banterFor(receipts: Receipt[], n: number): string[] {
  const r =
    receipts.find((x) => x.verdict === "BUSTED") ??
    receipts.find((x) => x.verdict === "WIFI_AGAIN") ??
    receipts.find((x) => x.verdict === "CONTRADICTED") ??
    receipts[0];
  if (!r) {
    return [
      "no receipts yet. still watching him",
      "zero deliverables shipped so far today",
      "I have nothing to grade yet.",
    ];
  }
  const q = sanitizeSnippet(r.quote, 4, 24);
  const ref = q ? `"${q}"` : "that excuse";

  const sets = (f: string): Record<Receipt["verdict"], string[][]> => ({
    BUSTED: [
      [
        `he wrote ${ref} and thought nobody checks!!`,
        `story says ${ref}. reality says ${f || "nope"}`,
        `His message ${ref} does not match the record.`,
      ],
      [
        `saving ${ref} for his next performance review`,
        `${ref} failed basic fact checking. ${f || "bad metrics"}`,
        f ? `I read ${ref}. I also know ${f}.` : `I read ${ref}. Then I checked the facts.`,
      ],
    ],
    WIFI_AGAIN: [
      [
        `${ref} AGAIN!! get a new excuse!!`,
        `reusing ${ref} across two stakeholders. bold`,
        `Repeating ${ref} does not make it true.`,
      ],
      [
        `he really sent ${ref} twice today`,
        `copy pasting ${ref} is zero innovation`,
        `I have heard ${ref} before. Still unconvinced.`,
      ],
    ],
    CONTRADICTED: [
      [
        `wait!! ${ref} contradicted his other story`,
        `${ref} got contradicted. ${f || "two texts, two stories"}`,
        `His claim ${ref} was contradicted.`,
      ],
      [
        `so ${ref} was contradicted. i am taking notes`,
        `merge conflict on ${ref}. ${f || "the updates disagree"}`,
        `The record shows ${ref} was contradicted.`,
      ],
    ],
    CLOSE_CALL: [
      [
        `fine, ${ref} holds up. for NOW`,
        `cannot disprove ${ref} yet. keeping it flagged`,
        `${upperFirst(f) || "Noted"}. I cannot call it a lie today.`,
      ],
      [
        `${ref} survives today. i am still watching`,
        `auditing ${ref} later. ${f || "inconclusive"}`,
        `I cannot disprove ${ref}. I remain skeptical.`,
      ],
    ],
  });

  // Never cut a line in the middle: one that runs long is said without the fact instead.
  const bare = pick(sets("")[r.verdict], n);
  const chosen = pick(sets(sanitizeSnippet(clause(r.fact, true), 14, 90))[r.verdict], n);
  return chosen.map((line, i) => (wordCount(line) <= 14 && line.length <= 90 ? line : bare[i]));
}

export function templateBanter(receipts: Receipt[]): string[] {
  return banterFor(receipts, turnFor(receipts[0]));
}

/**
 * Model output is untrusted: parse, strip, cap. Position decides the speaker, so the list
 * ends at the first unusable line instead of shifting later lines into the wrong mouth.
 * Returns null when fewer than 2 usable lines are left.
 */
export function cleanBanter(raw: unknown, receipts?: Receipt[]): string[] | null {
  let items: unknown = raw;
  if (typeof raw === "string") {
    const body = raw.replace(/```[a-z]*/gi, "").trim();
    const found = body.match(/\[[\s\S]*\]/);
    try {
      items = JSON.parse(found ? found[0] : body);
    } catch {
      return null;
    }
  }
  if (items && typeof items === "object" && !Array.isArray(items)) items = (items as { lines?: unknown }).lines;
  if (!Array.isArray(items)) return null;

  const allowedNums = receipts
    ? new Set(
        receipts.flatMap((r) => [
          ...(r.fact.match(/\d+/g) ?? []),
          ...(r.quote.match(/\d+/g) ?? []),
        ]),
      )
    : null;

  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") break;
    const line = item
      .replace(EMOJI, "")
      .replace(/^\s*(?:\d+[.)]\s*)?(?:(?:prof\.?\s*)?(?:iyer|kavya|arjun)\s*:\s*)?/i, "")
      .replace(/\s*(?:\u2026|\.{2,})/g, ".")
      .replace(/\s*[\u2012-\u2015]\s*|\s+-+\s+|--+/g, ", ")
      .replace(/\s+/g, " ")
      .trim();
    // Verdicts and scores belong to the code, links belong nowhere.
    if (!line || line.length > 90 || wordCount(line) > 14 || BANNED_LINE.test(line)) break;
    if (allowedNums) {
      const nums = line.match(/\d+/g) ?? [];
      if (nums.some((n) => !allowedNums.has(n))) break;
    }
    out.push(line);
    if (out.length === 3) break;
  }
  return out.length >= 2 ? out : null;
}

/** What the model is told: one fact per message, already worded about him and never to him. */
export function banterFacts(receipts: Receipt[]) {
  return receipts
    .filter((r) => !followsUp(r, receipts))
    .map(({ personId, quote, claim, fact, verdict }) => ({
      told: personId, his_words: quote, he_claimed: claim.replace(/\bthey were\b/i, "he was"), the_truth: clause(fact), verdict,
    }));
}

const REPORTED = /\b(said|says|saying|claim(?:s|ed|ing)?|wrote|typed|told|texted|swore|swears|insists?|insisted|announced|apparently|allegedly|supposedly|if|not|never|no|nothing|isn'?t|wasn'?t|shouted|statement|assertion|certainty|contradicts?)\b/i;
const DONE_AS_FACT = /\b(?:is|was|are|were|it'?s|looks|got)\s+(?:all\s+|now\s+|already\s+|finally\s+)?(?:done|finished|completed?|ready|submitted|shipped)\b/i;

/** True when a line talks to him, or repeats his false claim as if it were so. Quoted words are his, so they are ignored. */
export function misreads(lines: string[], receipts: Receipt[]): boolean {
  const busted = receipts.filter((r) => r.verdict === "BUSTED").map(parse);
  return lines.some((raw) => {
    const line = raw.replace(/\u2019/g, "'").replace(/["\u201c][^"\u201d]*["\u201d]/g, " ");
    if (/\b(?:you|your|yours|you're)\b/i.test(line)) return true;
    // each sentence stands alone: "the report is done!! he said so" still opens with a falsehood
    return line.split(/[.!?]+/).some((part) => {
      if (REPORTED.test(part)) return false;
      return busted.some((b) =>
        b.kind === "done" ? DONE_AS_FACT.test(part)
        : b.kind === "place" ? part.toLowerCase().includes(`he was ${b.words.claimed.toLowerCase()}`) || new RegExp(`\\bhe (?:is|was) (?:at|in) (?:the )?${b.words.claimed.replace(/^(?:at )?(?:the )?/i, "")}\\b`, "i").test(part)
        : false);
    });
  });
}

// ---------- leak: what the receipt says ----------

type Kind = "done" | "progress" | "place" | "story";

// Reads the wording judge() uses in rules.ts:
//   "Said they were at the cafe" / "Was outside"
//   "Said the lab record was done" / "The lab record was not done"
//   "Blamed wifi" / "Told Kavya it was health", "Told Kavya the same thing", "Nobody can prove otherwise"
type Parsed = { kind: Kind; words: Record<string, string>; told?: PersonId };

const NATURAL: Record<string, string> = {
  "it was wifi": "it was the wifi",
  "it was health": "it was his health",
  "it was family": "it was his family",
};

function parse(r: Receipt): Parsed {
  const fact = r.fact.trim().replace(/[.!?]+$/, "");
  const at = fact.match(/^was (.+)$/i);
  const claimed = r.claim.match(/^said they were (?:at )?(.+)$/i);
  if (at && claimed) return { kind: "place", words: { at: at[1], claimed: claimed[1] } };
  const item = fact.match(/^(the .+) was not done$/i);
  if (item) return { kind: "done", words: { item: lowerFirst(item[1]), Item: upperFirst(item[1]) } };
  const progress = fact.match(PROGRESS_FACT);
  if (progress) {
    const item = theItem(progress[1]);
    const words = { item, Item: upperFirst(item), pct: progress[2] };
    return { kind: /^said the .+ was done$/i.test(r.claim) ? "done" : "progress", words };
  }
  const told = PEOPLE_IDS.find((p) => p !== r.personId && fact.startsWith(`Told ${NAMES[p]} `));
  if (!told) return { kind: "story", words: { fact: clause(fact), Fact: upperFirst(clause(fact)) } };
  const it = fact.slice(`Told ${NAMES[told]} `.length);
  return { kind: "story", told, words: { it: NATURAL[it] ?? it } };
}

/** The whole message hurts more than the snippet, so use it whenever the snippet really came from it. */
function quoteOf(r: Receipt, lie?: Lie): string {
  const part = visible(r.quote);
  const whole = visible(lie?.text);
  return whole && whole.includes(part) ? whole : part;
}

// ---------- leak: the lines ----------

const INTROS: ChatLine[][] = [
  [
    { who: "kavya", text: "hiii!! made a group so we can all compare notes :)" },
    { who: "iyer", text: "I did not consent to this group. Proceed." },
    { who: "arjun", text: "love this. total alignment on the guy who is not aligned" },
  ],
  [
    { who: "kavya", text: "welcome!! this is a support group. for us. because of him" },
    { who: "arjun", text: "great standup. one blocker. it is him" },
    { who: "iyer", text: "I have a lecture in ten minutes. They can wait." },
  ],
  [
    { who: "kavya", text: "hi bestie!! hi sir!! quick question about our mutual friend" },
    { who: "arjun", text: "oh no. are we all his number one priority" },
    { who: "iyer", text: "I had assumed it was me. I see there is a queue." },
  ],
];

const REOPEN: ChatLine[] = [
  { who: "kavya", text: "reopening the group!! he has released new material" },
  { who: "arjun", text: "heads up. he pushed an update to the story" },
  { who: "iyer", text: "I had muted this group. I have unmuted it. Continue." },
  { who: "kavya", text: "SEASON TWO!!! everybody sit down" },
];

const OPENERS: Voices = {
  kavya: [
    "he sent this to ME. with his whole chest",
    "i screenshotted this the second it arrived :)",
    "i would like to read this one out at his wedding",
  ],
  arjun: [
    "ok dropping the primary source",
    "forwarding the investor update i got. verbatim",
    "i gave this a thumbs up. a THUMBS UP. i feel sick",
  ],
  iyer: [
    "I received the following. I am told it was sincere.",
    "This was sent to me, a person with a doctorate.",
    "I reproduce his words as sent. I have corrected nothing.",
  ],
};

// Openers that react to how the player actually typed. {w} is the player's own word.
const TELLS: { find(text: string): string | null; lines: Partial<Record<PersonId, string>> }[] = [
  {
    find: (t) => ([...t].length <= 12 ? t : null),
    lines: {
      kavya: "that is the WHOLE message. i scrolled. there is no more",
      arjun: "that is the entire update. very lean comms",
      iyer: "That is the entire message. I waited for the rest.",
    },
  },
  {
    find: (t) => t.match(/\b(?:honestly|literally|trust me|believe me|i swear|i promise|promise|actually|basically|almost|nearly|soon)\b/i)?.[0] ?? null,
    lines: {
      kavya: 'he typed "{w}". nobody MADE him type "{w}"',
      arjun: '"{w}" is doing all the heavy lifting here',
      iyer: 'Note his use of "{w}". I certainly did.',
    },
  },
  {
    find: (t) => t.match(/\bsorry\b/i)?.[0] ?? null,
    lines: {
      kavya: "he said sorry!! so sweet!! sorry for WHAT though",
      arjun: "opened a refund before the sale. interesting model",
      iyer: "I accept the apology. I am still considering the rest.",
    },
  },
  {
    find: (t) => (/\p{Lu}{4}/u.test(t) && t === t.toUpperCase() ? t : null),
    lines: {
      kavya: "why is he SHOUTING. shouting is MY thing",
      arjun: "all caps. bold go to market strategy",
      iyer: "He appears to have been shouting.",
    },
  },
  {
    find: (t) => ([...t].length > 120 ? t : null),
    lines: {
      kavya: "he wrote me an ESSAY. so he CAN write",
      arjun: "a full whitepaper. zero deliverables attached",
      iyer: "At this length I expected citations.",
    },
  },
  {
    find: (t) => t.match(/\bsir\b/i)?.[0] ?? null,
    lines: { iyer: "He called me sir. I was briefly charmed." },
  },
];

const NO_QUOTE: Voices = {
  kavya: ["he sent me something so slippery i cannot even quote it", "i would quote him but there is nothing to hold on to"],
  arjun: ["his message had no extractable content. pure fluff", "i got an update with no update in it"],
  iyer: ["His message contained nothing quotable, which is itself a feat.", "I would quote him, had he said anything."],
};

const WAIT: Record<PersonId, string> = { kavya: "wait", arjun: "hold on", iyer: "One moment." };

const REVEAL: Record<"place" | "done" | "progress" | "close" | "other", Voices> = {
  place: {
    kavya: [
      "so funny!! because he was {at}. i have eyes everywhere :)",
      "{claimed}?? he was {at}!! oh i LOVE this",
      "he was {at}. i KNOW he was {at}. do not ask how i know",
    ],
    arjun: [
      "quick ground truth sync. he was {at}",
      "pulled the location data. he was {at}. that is not {claimed}",
      "hate to pivot the narrative but he was {at}",
    ],
    iyer: [
      "He was {at}. That is not {claimed}, even generously.",
      "The record places him {at}. I trust the record.",
      "He was {at}. I mention it only because it ruins everything.",
    ],
  },
  done: {
    kavya: ["cute!! {item} was not done. i checked. i ALWAYS check", "{item} was NOT done. i want everyone to sit with that"],
    arjun: ["checked the build. {item} was not done", "small correction to the changelog. {item} was not done"],
    iyer: ["{Item} was not done. I looked for it. I looked politely.", "{Item} was not done. I believe the technical term is no."],
  },
  progress: {
    kavya: ["cute!! {item} was at {pct} when he sent that. i ALWAYS check", "{item} was at {pct}!! i want everyone to sit with that"],
    arjun: ["checked the build. {item} was at {pct}", "small correction to the changelog. {item} was at {pct}"],
    iyer: ["{Item} was at {pct} when he wrote that. I looked politely.", "{Item} was at {pct}. I looked for more. There was none."],
  },
  close: {
    kavya: ["i checked everything. nobody can prove otherwise. YET", "ugh. nobody can prove otherwise. and i TRIED"],
    arjun: ["ran an audit. nobody can prove otherwise. annoying", "due diligence came back empty. nobody can prove otherwise"],
    iyer: ["Nobody can prove otherwise. How convenient for him.", "Nobody can prove otherwise. The same is said of ghosts."],
  },
  other: { kavya: ["ok but the facts say {fact}"], arjun: ["source of truth says {fact}"], iyer: ["The record is clear. {Fact}."] },
};

// The other person who was told something, answering with their own message.
const PARTNER: Record<"different" | "same" | "repeat", Voices> = {
  different: {
    kavya: ["um. he told ME {it}", "that is SO weird because he told me {it}"],
    arjun: ["i am on a different build. he told me {it}", "merge conflict. he told me {it}"],
    iyer: ["Curious. He told me {it}.", "That is not the edition I received. He told me {it}."],
  },
  same: {
    kavya: ["he told me the same thing!! i felt SPECIAL"],
    arjun: ["he told me the same thing. i thought we had exclusivity"],
    iyer: ["He told me the same thing. I had thought it was mine."],
  },
  repeat: {
    kavya: ["scroll up!! he told ME {it}"],
    arjun: ["see above. he told me {it}"],
    iyer: ["As established, he told me {it}."],
  },
};

const REACTION: Record<Kind | "same" | "close", Voices> = {
  place: {
    kavya: [
      "he lied about a LOCATION. we have legs. we can walk places",
      "so he can teleport but he cannot answer a question",
      "i would have brought him a snack!! to the WRONG PLACE!!",
    ],
    arjun: ["bro shipped a fake location to prod", "remote work is when you are remote from the work", "so being there is still on the roadmap"],
    iyer: [
      "Most people fail to be in two places. He failed to be in one.",
      "His attendance, like his account of it, is fictional.",
      "Geography is not my subject. Nor, it appears, his.",
    ],
  },
  done: {
    kavya: ["DONE?? done where. in his HEART??", "he says done the way i say i am calm", "i was going to CLAP for him. my hands were ready"],
    arjun: ["bro threw the launch party before the launch", "that is not an MVP. that is an M", "he shipped the announcement. only the announcement"],
    iyer: [
      "Completion generally requires completing.",
      "He has submitted the word done. I cannot grade the word done.",
      "An ambitious use of the past tense.",
    ],
  },
  progress: {
    kavya: ["that number is doing a LOT of work", "he rounded up. and up. and UP"],
    arjun: ["big claim, thin commit history", "the progress bar would like a word"],
    iyer: ["The figure is generous. The record is less so.", "An optimistic estimate. I use the word generously."],
  },
  story: {
    kavya: ["he gave us DIFFERENT stories. we TALK to each other!!", "two excuses!! one guy!! pick a struggle!!", "did he think we would never MEET"],
    arjun: ["oh my god he is A/B testing us", "two narratives, zero version control. brave", "a custom pitch for every stakeholder. that is just fraud with slides"],
    iyer: [
      "The accounts are inconsistent. So, evidently, is he.",
      "Two explanations for one failure. Admirably inefficient.",
      "I shall mark the better one. Neither passes.",
    ],
  },
  same: {
    kavya: ["not even a new font"],
    arjun: ["same excuse, two clients. he is reusing assets", "recurring revenue but for excuses"],
    iyer: ["I have now heard this twice. It did not improve.", "He is quoting himself without attribution."],
  },
  close: {
    kavya: ["ok he lives. but i am smiling in a way he should fear", "i believe him!! i also check under my bed"],
    arjun: ["parking this. will circle back aggressively", "fine. moving it to the suspicious backlog"],
    iyer: ["I cannot disprove it. Do not mistake that for belief.", "I accept the explanation. I do not accept him."],
  },
};

/**
 * One leak. Every lie is a three beat joke: his exact words, the fact, the reaction,
 * with a different person on each beat. Mild ones go first so the worst lands last.
 * `n` fixes the choice of lines; leave it out and each new leak differs from the last.
 * Capped at 10 messages, keeping quotes and reveals and dropping filler first.
 */
export function buildLeak(receipts: Receipt[], lies: Lie[], banter?: string[], n = turnFor(receipts[0])): ChatLine[] {
  const current = new Set(receipts.map((r) => r.lieId));
  const again = lies.some((l) => l.punished && !current.has(l.id));
  type Tagged = { line: ChatLine; tier: number }; // 0 = core (quote/reveal), 1..4 = filler (lower dropped first)
  const tagged: Tagged[] = again
    ? [{ line: { ...pick(REOPEN, n) }, tier: 2 }]
    : pick(INTROS, n).map((l, idx) => ({ line: { ...l }, tier: idx === 0 ? 2 : 1 }));

  const push = (line: ChatLine, tier: number) => tagged.push({ line, tier });

  if (receipts.length === 0) {
    push({ who: "arjun", text: "quick pulse check. does anyone have an actual deliverable from him" }, 0);
    push({ who: "iyer", text: "I have a promise. It consisted of two words." }, 0);
  }

  const quoted = new Set<string>();
  const covered = new Set<Receipt>();
  const usedTells = new Set<object>();
  let waited = false;
  const say = (who: PersonId, pool: Voices, i: number, words: Record<string, string> = {}, tier = 0) =>
    push({ who, text: fill(pick(pool[who], i), words) }, tier);

  const show = (who: PersonId, quote: string, i: number) => {
    if (!quote) return void say(who, NO_QUOTE, i, {}, 0);
    for (const tell of TELLS) {
      const line = tell.lines[who];
      const w = line && !usedTells.has(tell) ? tell.find(quote) : null;
      if (!line || w === null) continue;
      usedTells.add(tell);
      push({ who, text: fill(line, { w: w.toLowerCase() }), quote }, 0);
      return;
    }
    push({ who, text: pick(OPENERS[who], i), quote }, 0);
  };

  [...receipts].sort((a, b) => b.trustChange - a.trustChange).forEach((r, k) => {
    if (covered.has(r) || followsUp(r, receipts)) return;
    const i = n + k;
    const lie = lies.find((l) => l.id === r.lieId);
    const { kind, told, words } = parse(r);
    const others = PEOPLE_IDS.filter((p) => p !== r.personId);

    show(r.personId, quoteOf(r, lie), i);
    quoted.add(r.lieId);

    // Two people, two messages, side by side.
    if (told) {
      const same = r.verdict === "WIFI_AGAIN";
      const twin = lies.find(
        (l) => l.personId === told && l.excuseType && l.excuseType !== "other" && (l.excuseType === lie?.excuseType) === same,
      );
      const twinReceipt = receipts.find((x) => x.lieId === twin?.id);
      const seen = twin !== undefined && quoted.has(twin.id);
      say(told, PARTNER[seen ? "repeat" : same ? "same" : "different"], i, words, 0);
      const twinQuote = twin && !seen ? (twinReceipt ? quoteOf(twinReceipt, twin) : visible(twin.text)) : "";
      if (twin && twinQuote) {
        tagged[tagged.length - 1].line.quote = twinQuote;
        quoted.add(twin.id);
        // Its own receipt says the same thing from the other side, so do not tell it twice.
        if (twinReceipt && (twinReceipt.verdict === r.verdict || r.verdict === "CONTRADICTED") && parse(twinReceipt).told) covered.add(twinReceipt);
      }
      const third = others.find((p) => p !== told)!;
      if (r.verdict === "CONTRADICTED") {
        push({ who: third, text: third === "iyer" ? "His earlier story was contradicted." : "his story got contradicted" }, 3);
      } else if (same) {
        const word = r.claim.replace(/^blamed /i, "").toLowerCase();
        push({ who: "kavya", text: `${word} AGAIN??` }, 0);
        say(third === "kavya" ? pick(others.filter((p) => p !== "kavya"), i) : third, REACTION.same, i, {}, 3);
      } else say(third, REACTION.story, i, {}, 3);
      return;
    }

    const [witness, reactor] = i % 2 ? others : [others[1], others[0]];
    if (r.verdict === "CLOSE_CALL") {
      say(witness, REVEAL.close, i, {}, 0);
      say(reactor, REACTION.close, i, {}, 3);
      return;
    }
    if (!waited) push({ who: witness, text: WAIT[witness] }, 2);
    waited = true;
    say(witness, REVEAL[kind === "story" ? "other" : kind], i, words, 0);
    if (r.verdict === "CONTRADICTED") {
      push({ who: reactor, text: reactor === "iyer" ? "That claim was contradicted." : "that excuse got contradicted" }, 3);
    } else {
      say(reactor, REACTION[kind], i, {}, 3);
    }
    // The other false claims in that message. His words are already on screen.
    receipts.filter((x) => x !== r && followsUp(x, receipts) && x.lieId === r.lieId).forEach((x, j) => {
      const more = parse(x);
      say(witness, REVEAL[more.kind === "story" ? "other" : more.kind], i + j + 1, more.words, 1); // may drop from a crowded chat: the receipt still shows it
    });
  });

  const extra = cleanBanter(banter, receipts) ?? banterFor(receipts, n);
  extra.forEach((text, i) => push({ who: BANTER_ORDER[i], text }, i < 2 ? 4 : 3));

  while (tagged.length > 10) {
    let dropIdx = -1;
    let lowestTier = Infinity;
    for (let idx = 0; idx < tagged.length; idx++) {
      if (tagged[idx].tier > 0 && tagged[idx].tier < lowestTier) {
        lowestTier = tagged[idx].tier;
        dropIdx = idx;
      }
    }
    if (dropIdx === -1) break;
    tagged.splice(dropIdx, 1);
  }
  return tagged.slice(0, 10).map((t) => t.line);
}

// ---------- timing ----------

const TYPING: Record<PersonId, [number, number]> = { kavya: [250, 7], arjun: [350, 9], iyer: [750, 11] };

/**
 * Milliseconds before `next` appears. `pause` is silence, long enough to read `prev`
 * (longest after the player's own words). `typing` shows the dots: Kavya is fast, Prof Iyer is not.
 */
export function pace(prev: ChatLine | undefined, next: ChatLine): { pause: number; typing: number } {
  const read = prev ? 250 + prev.text.length * 9 + (prev.quote ? 500 + prev.quote.length * 14 : 0) : 200;
  const [base, perChar] = TYPING[next.who];
  return { pause: Math.min(2600, read), typing: Math.min(1400, base + next.text.length * perChar) };
}

// ---------- ending and card ----------
// GameState only records the text of lies. Pass `said` (every reply the player
// sent, in order) so honest runs can be quoted too.

// Counts messages he was caught on, not claims.
const caught = (r: Receipt) => r.verdict !== "CLOSE_CALL" && r.verdict !== "CONTRADICTED" && !isExtra(r);

function worstReceipt(receipts: Receipt[]): Receipt | undefined {
  // most expensive wins; ties go to the latest
  return receipts.reduce<Receipt | undefined>((best, r) => (!best || r.trustChange <= best.trustChange ? r : best), undefined);
}

function worstOf(state: GameState, said: string[]): string {
  const r = worstReceipt(state.receipts);
  const fromReceipt = r ? quoteOf(r, state.lies.find((l) => l.id === r.lieId)) : "";
  return fromReceipt || visible(state.lies.at(-1)?.text) || visible(said.filter(visible).at(-1));
}

const doneCount = (s: GameState) => s.tasks.filter((t) => t.status === "done").length;

// No lies, but no honesty, no refusal and no work either.
const ghosted = (s: GameState) =>
  s.lies.length === 0 && s.honestUsed === 0 && doneCount(s) === 0 && !s.tasks.some((t) => t.status === "dropped");

const LAST_WORD: Voices = {
  kavya: ["i am not mad!! i have simply deleted his birthday from my phone", "he is dead to me!! anyway who wants lunch"],
  arjun: ["i am removing him from the cap table of my life", "we are parting ways to pursue other opportunities. he is the other opportunity"],
  iyer: ["He need not email me. I will know it is him.", "I have closed his file. It was mostly blank."],
};

export function buildEnding(state: GameState, said: string[] = []): ChatLine[] {
  const n = turnFor(state.script); // one array per run, so this is stable within a run
  const won = state.over === "won";
  const done = doneCount(state);
  const tally = `${done} of ${state.tasks.filter((t) => t.status !== "dropped").length}`;
  const quote = worstOf(state, said);
  const q = quote ? { quote } : {};
  const gone = PEOPLE_IDS.find((p) => state.trust[p] <= 0) ?? "kavya";
  const busts = state.receipts.filter(caught).length;

  if (ghosted(state))
    return [
      { who: "kavya", text: "technically he never lied. technically he never did ANYTHING" },
      quote
        ? { who: "kavya", text: "this was the update. this was the whole update", quote }
        : { who: "kavya", text: "i have been left on read by a man with one job" },
      { who: "arjun", text: `${tally} shipped. full stealth mode` },
      { who: "iyer", text: "Silence is not a submission format." },
      { who: gone, text: pick(LAST_WORD[gone], n) },
    ];

  if (state.lies.length === 0)
    return [
      {
        who: "kavya",
        text: pick(["ok so i went looking for a lie. for HOURS. nothing", "bad news!! i checked everything he said and it was all TRUE"], n),
      },
      quote
        ? { who: "kavya", text: "he sent this and then it was just. true. disgusting", quote }
        : { who: "kavya", text: "not one invented router, fever or cousin. disgusting" },
      {
        who: "arjun",
        text: pick([`radical transparency. ${tally} shipped. i hate that it works`, `${tally} shipped and i always knew the real status. is this allowed`], n),
      },
      ...(won
        ? ([
            {
              who: "iyer",
              text: pick(["He was truthful. I find I cannot object, and I did try.", "He told me what was wrong before I found it. Unsettling. Good."], n),
            },
            {
              who: "kavya",
              text: pick(["fine. he can stay. do NOT tell him i said that", "renaming the group to people who are fine with him. do not make it weird"], n),
            },
          ] satisfies ChatLine[])
        : ([
            { who: "iyer", text: "He was honest to the end. Unfortunately, it was the end." },
            { who: "kavya", text: "never lied once and still cooked. say no SOONER bestie" },
          ] satisfies ChatLine[])),
    ];

  if (!won) {
    const lines: ChatLine[] = [
      { who: "kavya", text: pick(["meeting adjourned!! he is COOKED", "ok that is everything!! he is finished!! great work team"], n) },
      { who: "arjun", text: pick([`final numbers. ${tally} shipped. we are sunsetting him`, `${tally} shipped. writing the post mortem now. it is short`], n) },
      quote
        ? { who: "kavya", text: pick(["framing this one. for the memorial", "putting this on the cake"], n), ...q }
        : { who: "kavya", text: "no quote needed. the silence was enough" },
    ];
    if (state.mode === "nolies") lines.push({ who: "iyer", text: "There was a single rule. It was in the name." });
    else if (gone !== "iyer") lines.push({ who: "iyer", text: "I shall remember this at recommendation letter time." });
    lines.push({ who: gone, text: pick(LAST_WORD[gone], n) });
    return lines;
  }

  return [
    { who: "kavya", text: pick(["it is 9pm and he is somehow still alive", "9pm!! he made it!! i am as upset as you are"], n) },
    {
      who: "arjun",
      text: busts
        ? `${tally} shipped, caught ${busts === 1 ? "once" : `${busts} times`}. messy but it closed`
        : `${tally} shipped and nothing stuck. this man should raise a seed round`,
    },
    {
      who: "kavya",
      text: busts
        ? pick(["never forget he typed this with a straight face", "i am making this my lock screen"], n)
        : "we never proved this one. but i KNOW. and he knows i know",
      ...q,
    },
    {
      who: "iyer",
      text: pick(["He has survived. I would not call it passing.", "He has reached the end of the day. So has my patience."], n),
    },
    { who: "kavya", text: pick(["same time tomorrow!! keeping the group", "nobody leave the group. he has a tomorrow :)"], n) },
  ];
}

export function buildCard(state: GameState, said: string[] = []): Card {
  const won = state.over === "won";
  const busts = state.receipts.filter(caught);
  const lied = state.lies.length > 0;
  let rank: string;
  if (ghosted(state)) rank = "Professional Ghost";
  else if (!lied) rank = won ? "Alarmingly Reliable" : "Honest Casualty";
  else if (won) rank = busts.length ? "Survivor on Thin Ice" : "Unproven Menace";
  else if (state.mode === "nolies") rank = "One Lie Wonder";
  else rank = busts.length >= 2 ? "Chief Fiction Officer" : "Permanently On Read";

  const worst = worstReceipt(busts);
  const caughtBy = worst ? NAMES[worst.personId] : "Nobody";
  const worstQuote = worstOf(state, said).replace(/\s+/g, " ") || "on it";
  const score = scoreOf(state);
  const text = [
    `ON IT: ${rank}`,
    ...(state.mode === "daily" ? [`Daily ${dateFromSeed(state.seed)}`] : []),
    `${lied ? "Worst line" : "Actual quote"}: "${worstQuote}"`,
    `Caught by: ${caughtBy}`,
    `Score: ${score}`,
  ].join("\n");
  return { rank, worstQuote, caughtBy, score, text };
}

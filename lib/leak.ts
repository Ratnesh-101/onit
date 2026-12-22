// The leaked group chat. Code owns every fact and verdict; banter is decoration.
import { score as scoreOf } from "./rules.ts";
import type { ExcuseType, GameState, Lie, PersonId, Receipt } from "./types.ts";

export type ChatLine = { who: PersonId; text: string; quote?: string };
export type Card = { rank: string; worstQuote: string; caughtBy: string; score: number; text: string };

export const GROUP_NAME = "people waiting on him";
export const NAMES: Record<PersonId, string> = { iyer: "Prof Iyer", kavya: "Kavya", arjun: "Arjun" };

// Banter line N is spoken by BANTER_ORDER[N].
export const BANTER_ORDER: PersonId[] = ["kavya", "arjun", "iyer", "kavya"];

const EXCUSE_WORD: Record<ExcuseType, string> = {
  wifi: "wifi",
  health: "health",
  family: "family",
  transport: "transport",
  other_work: "other work",
  tech: "laptop",
  other: "that excuse",
};

const pick = <T>(list: T[], i: number): T => list[i % list.length];
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const sentence = (s: string) => s.trim().replace(/[.!?]+$/, "");

// ---------- banter ----------

export function templateBanter(receipts: Receipt[]): string[] {
  if (receipts.some((r) => r.verdict === "BUSTED"))
    return [
      "i am not angry. i am making a spreadsheet",
      "bro pivoted from student to fiction startup",
      "I have marked fiction before. This was not the strongest.",
      "new rule. he says on it, we ask on WHAT",
    ];
  if (receipts.some((r) => r.verdict === "WIFI_AGAIN"))
    return [
      "his excuses have a loyalty card at this point",
      "zero iteration on the messaging. investors would cry",
      "Originality carries marks. Please note that.",
      "one more copy paste and i am printing it on a shirt",
    ];
  return [
    "i believe him. i also check under my bed",
    "vibes are sus but the data room is empty",
    "I shall require rather more than suspicion.",
    "he lives today. i have set a reminder",
  ];
}

const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;

/** Model output is untrusted: parse, strip, cap. Returns null when fewer than 3 usable lines. */
export function cleanBanter(raw: unknown): string[] | null {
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

  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const line = item
      .replace(EMOJI, "")
      .replace(/^\s*(?:\d+[.)]\s*)?(?:(?:prof\.?\s*)?(?:iyer|kavya|arjun)\s*:\s*)?/i, "")
      .replace(/\s*(?:\u2026|\.{2,})/g, ".")
      .replace(/\s*[\u2012-\u2015]\s*|\s+-+\s+|--+/g, ", ")
      .replace(/\s+/g, " ")
      .trim();
    // Verdicts and scores belong to the code, links belong nowhere.
    if (!line || line.length > 90 || /https?:|www\.|\bbusted\b|\bverdict\b|\btrust\b|close call/i.test(line)) continue;
    out.push(line);
    if (out.length === 4) break;
  }
  return out.length >= 3 ? out : null;
}

// ---------- leak ----------

type Kind = "done" | "place" | "story";

function kindOf(r: Receipt): Kind {
  if (/ was done$/i.test(r.claim)) return "done";
  if (/^said they were /i.test(r.claim)) return "place";
  return "story";
}

const quoteOf = (r: Receipt, lie?: Lie) => (r.quote || "").trim() || (lie?.text || "").trim();

const OPENERS: Record<PersonId, string> = {
  kavya: "exhibit A. he sent this to ME. with his whole chest",
  arjun: "ok dropping the primary source. he sent me this",
  iyer: "I received the following. I am told it was sincere.",
};

const NO_QUOTE: Record<PersonId, string> = {
  kavya: "he sent me something so slippery i cannot even quote it",
  arjun: "his message had no extractable content. pure fluff",
  iyer: "His message contained nothing quotable, which is itself a feat.",
};

// Someone other than the person who was told usually drops the fact.
const WITNESS: Record<PersonId, PersonId> = { iyer: "kavya", kavya: "arjun", arjun: "kavya" };

// Facts from the rules look like "Was at the cafe", "The report was not done",
// "Told Kavya the same thing" or "Nobody can prove otherwise".
function reveal(r: Receipt): ChatLine {
  const fact = sentence(r.fact);
  const told = PEOPLE_IDS.find((p) => fact.startsWith(`Told ${NAMES[p]} `));
  if (told) {
    const rest = fact.slice(`Told ${NAMES[told]} `.length);
    const text: Record<PersonId, string> = {
      kavya: `um. he told ME ${rest}`,
      arjun: `wait. he told ME ${rest}`,
      iyer: `Curious. He told me ${rest}.`,
    };
    return { who: told, text: text[told] };
  }
  const who = WITNESS[r.personId];
  const plain = /^(was|were) /i.test(fact) ? `he ${lowerFirst(fact)}` : lowerFirst(fact);
  if (r.verdict === "CLOSE_CALL")
    return who === "arjun"
      ? { who, text: `ran an audit. ${plain}. annoying` }
      : { who, text: `i checked. ${plain}. yet` };
  return who === "arjun"
    ? { who, text: `quick ground truth sync: ${plain}` }
    : { who, text: `funny. because in real life ${plain}. i have eyes everywhere` };
}

const BUSTED: Record<Kind, Record<PersonId, string[]>> = {
  place: {
    kavya: ["HE WAS NOT THERE. he was so not there", "my guy lied about a LOCATION. we have legs. we walk places"],
    arjun: ["so the geotag and the narrative are not aligned", "bro shipped a fake location to prod"],
    iyer: ["One cannot occupy two places. I checked the syllabus.", "Your attendance, like your account of it, is fictional."],
  },
  done: {
    kavya: ["DONE?? done where. in his heart??", "he said done. the file does not exist. i looked twice"],
    arjun: ["bro announced the launch before writing line one", "that is not an MVP. that is not even a V"],
    iyer: ["I have opened the submission. There is no submission.", "Completion generally requires commencement."],
  },
  story: {
    kavya: ["he gave us DIFFERENT stories. we TALK to each other", "two versions of his day and both are fan fiction"],
    arjun: ["running two narratives with no version control. brave", "his story does not reconcile across stakeholders"],
    iyer: ["The accounts are inconsistent. So, evidently, is he.", "Two explanations for one failure. Admirably inefficient."],
  },
};

function reaction(r: Receipt, lie: Lie | undefined, i: number): ChatLine[] {
  const told = r.personId;
  if (r.verdict === "BUSTED") return [{ who: told, text: pick(BUSTED[kindOf(r)][told], i) }];

  if (r.verdict === "WIFI_AGAIN") {
    const type = lie?.excuseType ?? "wifi";
    const word = EXCUSE_WORD[type];
    const first: ChatLine = { who: "kavya", text: type === "wifi" ? "wifi AGAIN??" : `${word} AGAIN?? that is just the new wifi` };
    const second: ChatLine =
      told === "iyer"
        ? { who: "iyer", text: "I have now heard this twice. It did not improve." }
        : { who: "arjun", text: "he is reusing assets. same excuse, two clients" };
    return [first, second];
  }

  const shrug: Record<PersonId, string> = {
    kavya: "ok you live. but i am smiling in a way you should fear",
    arjun: "parking this as a close call. circling back aggressively",
    iyer: "I cannot disprove it. Do not mistake that for belief.",
  };
  return [{ who: told, text: shrug[told] }];
}

export function buildLeak(receipts: Receipt[], lies: Lie[], banter?: string[]): ChatLine[] {
  const current = new Set(receipts.map((r) => r.lieId));
  const again = lies.some((l) => l.punished && !current.has(l.id));
  const lines: ChatLine[] = again
    ? [{ who: "kavya", text: "reopening the group. he has released new material" }]
    : [
        { who: "kavya", text: "hiii!! made a group so we can compare notes :)" },
        { who: "iyer", text: "I did not consent to this group. Proceed." },
        { who: "arjun", text: "love this. total alignment on the guy who is not aligned" },
      ];

  if (receipts.length === 0) {
    lines.push(
      { who: "arjun", text: "quick pulse check. anyone have an actual deliverable from him" },
      { who: "iyer", text: "I have a promise. It consisted of two words." },
    );
  }

  receipts.forEach((r, i) => {
    const lie = lies.find((l) => l.id === r.lieId);
    const quote = quoteOf(r, lie);
    lines.push(quote ? { who: r.personId, text: OPENERS[r.personId], quote } : { who: r.personId, text: NO_QUOTE[r.personId] });
    lines.push(reveal(r), ...reaction(r, lie, i));
  });

  const extra = cleanBanter(banter) ?? templateBanter(receipts);
  extra.forEach((text, i) => lines.push({ who: BANTER_ORDER[i], text }));
  return lines;
}

// ---------- ending and card ----------
// GameState only records the text of lies. Pass `said` (every reply the player
// sent, in order) so honest runs can be quoted too.

const PEOPLE_IDS: PersonId[] = ["iyer", "kavya", "arjun"];
const caught = (r: Receipt) => r.verdict !== "CLOSE_CALL";

function worstReceipt(receipts: Receipt[]): Receipt | undefined {
  // most expensive wins; ties go to the latest
  return receipts.reduce<Receipt | undefined>((best, r) => (!best || r.trustChange <= best.trustChange ? r : best), undefined);
}

function worstOf(state: GameState, said: string[]): string {
  const r = worstReceipt(state.receipts);
  const fromReceipt = r ? quoteOf(r, state.lies.find((l) => l.id === r.lieId)) : "";
  return fromReceipt || state.lies.at(-1)?.text.trim() || said.filter((s) => s.trim()).at(-1)?.trim() || "";
}

const doneCount = (s: GameState) => s.tasks.filter((t) => t.status === "done").length;

export function buildEnding(state: GameState, said: string[] = []): ChatLine[] {
  const won = state.over === "won";
  const done = doneCount(state);
  const tally = `${done} of ${state.tasks.length}`;
  const quote = worstOf(state, said);
  const q = quote ? { quote } : {};
  const gone = PEOPLE_IDS.find((p) => state.trust[p] <= 0);
  const busts = state.receipts.filter(caught).length;

  if (state.lies.length === 0) {
    const kind: ChatLine[] = [
      { who: "kavya", text: "ok so i went looking for a lie. for HOURS. nothing" },
      quote
        ? { who: "kavya", text: "he sent this and then it was just. true. disgusting", quote }
        : { who: "kavya", text: "not one invented router, fever or cousin. disgusting" },
      { who: "arjun", text: `radical transparency. ${tally} shipped. i hate that it works` },
    ];
    if (won)
      kind.push(
        { who: "iyer", text: "He was truthful. I find I cannot object, and I did try." },
        { who: "kavya", text: "fine. he can stay. do NOT tell him i said that" },
      );
    else
      kind.push(
        { who: "iyer", text: "He was honest to the end. Unfortunately it was the end." },
        { who: "kavya", text: "never lied once and still cooked. say no sooner, bestie" },
      );
    return kind;
  }

  if (!won) {
    const lines: ChatLine[] = [
      { who: "kavya", text: "meeting adjourned. he is COOKED" },
      { who: gone ?? "kavya", text: lastWord(gone ?? "kavya") },
      quote ? { who: "kavya", text: "framing this one. for the memorial", ...q } : { who: "kavya", text: "no quote needed. the silence was enough" },
      { who: "arjun", text: `final numbers: ${tally} shipped. we are sunsetting him` },
    ];
    if (state.mode === "nolies") lines.push({ who: "iyer", text: "There was a single rule. It was in the name." });
    else if (gone !== "iyer") lines.push({ who: "iyer", text: "I shall remember this at recommendation letter time." });
    return lines;
  }

  return [
    { who: "kavya", text: "it is 9pm and he is somehow still alive" },
    busts > 0
      ? { who: "arjun", text: `${tally} shipped, caught ${busts === 1 ? "once" : `${busts} times`}. messy but it closed` }
      : { who: "arjun", text: `${tally} shipped and nothing stuck. this man should raise a seed round` },
    busts > 0
      ? { who: "kavya", text: "never forget he typed this with a straight face", ...q }
      : { who: "kavya", text: "we never proved it. but i know what you are", ...q },
    { who: "iyer", text: "You have survived. I would not describe it as passing with distinction." },
    { who: "kavya", text: "same time tomorrow!! keeping the group" },
  ];
}

function lastWord(p: PersonId): string {
  if (p === "iyer") return "Do not email me. I will know it is you.";
  if (p === "arjun") return "bro i am removing you from the cap table of my life";
  return "i am not mad. i have simply deleted your birthday from my phone";
}

export function buildCard(state: GameState, said: string[] = []): Card {
  const won = state.over === "won";
  const busts = state.receipts.filter(caught);
  const lied = state.lies.length > 0;
  let rank: string;
  if (!lied) rank = won ? "Alarmingly Reliable" : "Honest Casualty";
  else if (won) rank = busts.length ? "Survivor on Thin Ice" : "Unproven Menace";
  else if (state.mode === "nolies") rank = "One Lie Wonder";
  else rank = busts.length >= 2 ? "Chief Fiction Officer" : "Permanently On Read";

  const worst = worstReceipt(busts);
  const caughtBy = worst ? NAMES[worst.personId] : "Nobody";
  const worstQuote = worstOf(state, said) || "on it";
  const score = scoreOf(state);
  const text = [
    `ON IT: ${rank}`,
    `${lied ? "Worst line" : "Actual quote"}: "${worstQuote}"`,
    `Caught by: ${caughtBy}`,
    `Score: ${score}`,
  ].join("\n");
  return { rank, worstQuote, caughtBy, score, text };
}

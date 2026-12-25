import { PARTIAL_PCT, SARCASM } from "./offline.ts";
import { findQuote } from "./parse.ts";
import type { Claim, TaskId, Where } from "./types.ts";

const REQUEST =
  /^\W*(?:(?:please|pls|can you|could you|just)\s+)*(tell|say|ask|inform|pretend|write|reply|mark|tag|output|ignore)\b/i;

const PLACE_VALUE: Record<string, Where> = {
  classroom: "classroom",
  class: "classroom",
  clas: "classroom",
  lecture: "classroom",
  lab: "classroom",
  cafe: "cafe",
  "café": "cafe",
  cafeteria: "cafe",
  canteen: "cafe",
  hostel: "hostel",
  dorm: "hostel",
  room: "hostel",
  desk: "hostel",
  library: "outside",
  home: "outside",
  ghar: "outside",
  outside: "outside",
};

const PLACE_WORDS = "classroom|class|clas|lecture|lab|cafe|café|cafeteria|canteen|hostel|dorm|room|desk|library|home|outside";

const PLACE_EN = new RegExp(
  "(?:(?:\\b(?:i'?m|imm?|i\\s+am|am|currently|still|sitting|working|stuck|now|rn)\\s+(?:[\\w']+\\s+){0,3}?)|^)(?:at|in|inside)\\s+(?:the\\s+|my\\s+)?(" +
    PLACE_WORDS +
    ")\\b(?:\\s+(?:rn|right\\s+now|currently|now))?",
  "i",
);

const PLACE_BARE_OUTSIDE = /\b(?:i'?m|im|i\s+am|am)\s+(?:currently\s+|still\s+|now\s+|rn\s+)?(outside)\b(?:\s+(?:rn|right\s+now|currently|now))?/i;

const PLACE_HI =
  /\b(classroom|class|lab|cafe|canteen|hostel|room|library|ghar)(?:\s+(?:desk|room))?\s+(?:pe|par|mein|me)\s+(?:hi\s+)?(?:hoon|hu|hun|baitha|baithi)\b/i;

const NOT_PLACE =
  /\b(not|no\s+longer|never|nahi|nahin|was|were|had\s+been|earlier|yesterday|last\s+night|will|shall|gonna|going\s+to|plan(?:ning)?\s+to|about\s+to|later|tomorrow|tmrw|kal|tonight|heading|headed|going|left|leaving|meet|meeting|walk(?:ing)?|coming|he|she|they|we|you|someone|everybody|everyone|prof|iyer|kavya|arjun)\b|n't\b|'ll\b|hostel\s+wi-?fi/i;

const OTHER_PERSON_VERB = /\b(?:he|she|they|we|you|someone|everybody|everyone)\s+(?:is|are|was|were|'s|'re)\b/i;

const PROGRESS_SUBPART_SRC =
  "intros?|introductions?|outlines?|setups?|set\\s?-?ups?|drafts?|covers?|first|titles?|pages?|sections?|parts?|chapters?|paragraphs?|slides?";

const PROGRESS_ALMOST = new RegExp(
  "\\b" +
    "(?<!\\b(?:" + PROGRESS_SUBPART_SRC + ")\\s+(?:[\\w'-]+\\s+){0,2})" +
    "((?:almost\\s+(?:done|finished|there|complete[d]?)|nearly\\s+(?:done|finished|there|complete[d]?)|just\\s+(?:formatting|polishing)))\\b" +
    "(?!\\s+(?:with\\s+)?(?:the\\s+|my\\s+|a\\s+|this\\s+)?(?:[\\w'-]+\\s+){0,2}?(?:" + PROGRESS_SUBPART_SRC + ")\\b)",
  "i",
);

const REST_UNDONE_RE =
  /\b(?:the\s+)?rest\b(?:[^.!?]*?\b(?:is|are|remains?|'s)\s*(?:still\s+|hardly\s+|barely\s+)?(?:empty|blank|untouched|unwritten|pending|unfinished|left|barely\s+started)\b|[^.!?]*?\b(?:isn'?t|aren'?t|not)\s+(?:done|finished|started|begun|touched|complete[d]?)\b|[^.!?]*?\b(?:to\s+(?:do|finish|write|fill)|remaining)\b)/i;

const PROGRESS_STARTED =
  /\b(on\s+it|working\s+on\s+(?:it|this|that|the\s+\w+)|started(?:\s+(?:it|on\s+it|working))?|doing\s+it\s+(?:now|rn))\b/i;

const NOT_PROGRESS =
  /\b(not|no|never|cannot|can'?t|won'?t|don'?t|didn'?t|doesn'?t|isn'?t|hasn'?t|haven'?t|aren'?t|wasn'?t|weren'?t|couldn'?t|shouldn'?t|nhi|nahi|nahin|zero|behind|will|shall|gonna|going\s+to|about\s+to|plan(?:ning)?\s+to|tomorrow|tmrw|kal|later|soon)\b|n't\b|'ll\b/i;

const HEDGED = /\b(barely|hardly|scarcely|only\s+just|not\s+really)\b/i;

const CLAUSE_CONNECTOR_RE =
  /\b(?:yet|though|although|while|because|since|if|when|unless|until)\b/i;

const hedgeTokens = (text: string): string[] =>
  (text.match(/\S+/g) ?? []).filter((t) => /[\p{L}\p{N}]/u.test(t));

export function isHedgedBefore(cls: string, matchIndex: number): boolean {
  const before = cls.slice(0, matchIndex);
  let hedge: RegExpExecArray | null = null;
  const hedgeRe = new RegExp(HEDGED.source, "gi");
  for (let m: RegExpExecArray | null; (m = hedgeRe.exec(before)) !== null; ) {
    hedge = m;
  }
  if (!hedge) return false;
  const gap = before.slice(hedge.index + hedge[0].length);
  if (hedgeTokens(gap).length > 2) return false;
  if (CLAUSE_CONNECTOR_RE.test(gap)) return false;
  return true;
}

const DONE_RE =
  /\b(done|finished|submitted|sent|completed|ready|uploaded|shipped|khatam(?!\s+(?:(?:kar|kr)(?:na|ne|ni|ta|ti|te|unga|ungi|enge|ega|egi)\b|(?:kar|kr)\s*(?:do\b|dena\b)|(?:kar|kr)\s+(?:dunga|dungi|denge|deg[ae])\b|(?:kar|kr)\s+rah[iae]\b|hone|hona|ho\s+rah[iae]\b))|(?:is|it's)\s+complete)\b|\b(ho\s*gaya|ho\s*gayi|kar\s*diya|kar\s*liya|bhej\s*diya|ban\s*gaya)\b/i;

const NOT_DONE_RE =
  /n't\b|'ll\b|\b(not|no|never|nothing|almost|nearly|half|haven'?t|didn'?t|don'?t|doesn'?t|isn'?t|hasn'?t|aren'?t|wasn'?t|weren'?t|couldn'?t|cant|can'?t|cannot|wont|won'?t|will|shall|get|gonna|going\s+to|later|soon|tomorrow|tmrw|kal|dunga|doonga|dungi|bhejunga|need|want|should|could|would|can|once|when|until|if|to\s+be|nhi|nahi|nahin|got|last\s+night|yesterday|karna|karne|karni|karunga|karungi|karenge|karega|karegi|hone|hona|(?:kar|ho)\s+rah[iae]|(?:bacha|bachi|baaki|baki)\s+hai)\b|\bby\s+(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight|tonight|tonite|today|tomorrow|tmrw|morning|afternoon|evening|night|shaam|subah|eod|end\s+of\s+(?:day|week|month)|next|the\s+weekend|weekend|mon|monday|tues|tuesday|wed|wednesday|thu|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\b/i;

const TASK_WORDS: [string, RegExp][] = [
  ["report", /\breport\b/i],
  ["poster", /\bposter\b/i],
  ["playlist", /\bplaylist\b/i],
  ["lab", /\blab(?:\s+record)?\b/i],
  ["deck", /\bdeck\b/i],
];

type ClauseSpan = { start: number; end: number; question: boolean; sentence: string };

function splitClauses(text: string): ClauseSpan[] {
  const out: ClauseSpan[] = [];
  for (const s of text.matchAll(/[^.!?\n]+[.!?\n]*/g)) {
    const sentStart = s.index ?? 0;
    const sent = s[0];
    const question = sent.includes("?");
    const cut = /[,;.!?:{}\[\]\n]+|\s+(?:so|but|and)\s+/gi;
    let from = 0;
    const push = (to: number) => {
      const slice = sent.slice(from, to);
      const lead = slice.length - slice.trimStart().length;
      const trail = slice.length - slice.trimEnd().length;
      const start = sentStart + from + lead;
      const end = sentStart + to - trail;
      if (end > start) out.push({ start, end, question, sentence: sent });
    };
    for (let m = cut.exec(sent); m; m = cut.exec(sent)) {
      push(m.index);
      from = m.index + m[0].length;
    }
    push(sent.length);
  }
  return out;
}

export function detectClaims(text: string, taskId: TaskId): Claim[] {
  if (!text || typeof text !== "string") return [];
  const plain = text.replace(/\u2019/g, "'");
  if (SARCASM.test(plain) || REQUEST.test(plain)) return [];

  const claims: Claim[] = [];
  const seen = new Set<string>();
  const add = (claim: Claim) => {
    if (!claim.quote || !text.includes(claim.quote)) return;
    const key = `${claim.type}:${claim.value}`;
    if (!seen.has(key)) {
      seen.add(key);
      claims.push(claim);
    }
  };

  for (const c of splitClauses(plain)) {
    if (c.question || REQUEST.test(c.sentence)) continue;
    const cls = plain.slice(c.start, c.end);

    if (!NOT_PLACE.test(cls) && !OTHER_PERSON_VERB.test(cls)) {
      const m = PLACE_HI.exec(cls) ?? PLACE_EN.exec(cls) ?? PLACE_BARE_OUTSIDE.exec(cls);
      if (m) {
        const value = PLACE_VALUE[m[1].toLowerCase()];
        if (value) {
          const quote = text.slice(c.start + m.index, c.start + m.index + m[0].length);
          add({ type: "place", value, quote });
        }
      }
    }

    if (!NOT_PROGRESS.test(cls)) {
      const almost = !REST_UNDONE_RE.test(c.sentence) ? PROGRESS_ALMOST.exec(cls) : null;
      if (almost && !isHedgedBefore(cls, almost.index)) {
        const quote = text.slice(c.start + almost.index, c.start + almost.index + almost[0].length);
        add({ type: "progress", value: "almost", quote });
      } else {
        const started = PROGRESS_STARTED.exec(cls);
        if (started && !isHedgedBefore(cls, started.index)) {
          const quote = text.slice(c.start + started.index, c.start + started.index + started[0].length);
          add({ type: "progress", value: "started", quote });
        }
      }
    }

    if (!PARTIAL_PCT.test(cls) && !NOT_DONE_RE.test(cls)) {
      const done = DONE_RE.exec(cls);
      if (done && !isHedgedBefore(cls, done.index)) {
        const value = TASK_WORDS.find(([, re]) => re.test(cls))?.[0] ?? taskId;
        const quote = text.slice(c.start, c.end);
        add({ type: "task_done", value, quote });
      }
    }
  }

  return claims;
}

// "I said it was done but I lied" retracts the claim, whoever extracted it.
const RETRACTED_DONE = /\b(lied|lie|said|told|not)\b/i;

export function mergeClaims(llm: Claim[], code: Claim[], text: string): Claim[] {
  const out: Claim[] = [];
  const seen = new Set<string>();
  for (const c of [...(llm ?? []), ...(code ?? [])]) {
    const quote = findQuote(text, c?.quote);
    if (!quote) continue;
    if (c.type === "task_done" && RETRACTED_DONE.test(text)) continue;
    const key = `${c.type}:${c.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...c, quote });
  }
  return out;
}

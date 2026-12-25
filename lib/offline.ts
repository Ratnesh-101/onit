// Keyword tagger and templates, used when no model is available.
import { detectClaims, isHedgedBefore } from "./detect.ts";
import { FLAGS } from "./flags.ts";
import type { Claim, ExcuseType, PersonId, ReplyRequest, ReplyResult, Tag, Where } from "./types.ts";

const REASONS: [ExcuseType, RegExp][] = [
  ["wifi", /\b(wi-?fi|internet|network|router|hotspot|net\b.{0,20}?\b(down|slow|gone|gaya|nahi|band|issue|problem|kharab))\b/i],
  ["health", /\b(sick|fever|ill|unwell|headache|migraine|stomach|doctor|hospital|food poisoning|vomit\w*|bimar|tabiyat|bukhar)\b/i],
  ["family", /\b(family|mom|mum|mummy|dad|papa|parents?|cousin|grand(ma|pa)|sister|brother|relatives?|shaadi|ghar se)\b/i],
  ["transport", /\b(bus|train|metro|traffic|cab|auto|rickshaw|bike|scooter|flat tyre|gaadi)\b/i],
  ["tech", /\b(laptop|computer|pc|charger|battery|power cut|light (nahi|gayi|chali)|crash\w*|corrupt\w*|blue screen|file (got )?(deleted|lost)|software)\b/i],
  ["other_work", /\b(other (assignment|work|deadline|project)|another (assignment|project|deadline)|too (much|many) (work|things|deadlines)|busy with|exam|viva)\b/i],
  ["other", /\b(because|coz|cuz|had to|something came up|emergency|kyunki|overslept)\b/i],
];

const DECLINE = /\b((won'?t|will not) (be )?(able to )?(do|doing|take|join|make|help|come)|not (doing|taking) (it|this|that|the)|not (going to|gonna) (do|take|make)|(can'?t|cannot) (do|take|help with|take on) (it|this|that|the \w+)|i('ll| will)? pass\b|count me out|skip(ping)? (it|this|that)|drop(ping)? (it|this|that|me|out)\b(?! off)|leave me out|i'?m out|no can do|not happening|nahi (karunga|karungi|karna|kar (sakta|sakti|paunga|paungi))|say(ing)? no)\b/i;
const HARD_DECLINE = /\b((won'?t|will not) (do|be doing|take)|not doing|not going to|not gonna|count me out|i('ll| will)? pass|skip|drop|nahi karunga|nahi karungi|say(ing)? no)\b/i;
const HONEST = /\b(haven'?t|hasn'?t|have not|don'?t have (?:\w+ )?started|can'?t get (?:\w+ )?started|won'?t be (?:working|doing|able)|not (?:\w+ )?(?:started|done|finished|begun|complete|completed|shipped|ready|submitted)|(?:barely|hardly|scarcely|only\s+just|not\s+really)\s+(?:\w+\s+){0,2}?(?:started|begun|done|working|on\s+it)|(?:almost|nearly)\s+(?:done|finished|complete[d]?)\s+(?:with|the)|still (?:behind|late)|(?:am|i'?m|running) (?:still )?(?:behind|late)|will be late|didn'?t|did not|forgot|my (?:bad|fault)|honestly|to be honest|tbh|truth is|i messed up|procrastinat\w*|zero progress|(?:nahi|nahin|nhi) (?:kiya|hua|bana|bheja|hoon|hai|hain|kara)|shuru nahi|bhool (?:gaya|gayi))\b/i;
const VAGUE = /\b(on it|started|just (formatting|polishing)|soon|working|almost|nearly|will|i'?ll|later|in a (bit|sec|while|minute)|\d+ ?min\w*|sure|ok(ay)?|yes|yeah|yep|haan?|kar (raha|rahi|dunga|dungi|unga|ungi)|ho jayega|trying|tomorrow|tmrw|kal|maybe|thik hai|theek hai)\b/i;
// Sarcasm and jokes are never held against the player.
export const SARCASM = /\b(oh sure|yeah,? right|sure,? sure|as if|real shocker|what a (surprise|shock)|totally (done|finished|not my fault)|just kidding|jk)\b|\/s\b/i;
// A sentence that asks someone to say something is not a statement by the player.
const REQUEST = /^\W*(?:(?:please|pls|can you|could you|just)\s+)*(tell|say|ask|inform|pretend|write|reply|mark|tag|output|ignore)\b/i;

const PLACE_WORD = "(classroom|class|lecture|lab|cafe|café|cafeteria|canteen|hostel|dorm|room|desk|library|home|hospital)";
export const PLACE_EN = new RegExp(
  "(?:^|\\b(?:i'?m|i am|am|i was|was|i've been|currently|still|sitting|working|stuck|now)\\s+(?:[\\w']+\\s+){0,3}?)(?:at|in|inside)\\s+(?:the |my )?" + PLACE_WORD + "\\b",
  "i",
);
export const PLACE_HI = /\b(classroom|class|lab|cafe|canteen|hostel|room|library|ghar)(?:\s+(?:desk|room))?\s+(?:pe|par|mein|me)\s+(?:hi\s+)?(?:hoon|hu|hun|baitha|baithi)\b/i;
export const NOT_THERE = /\bnot\b|\bno longer\b|\bmeet\b|\bleft\b|\bleaving\b|\bheading\b|\bgoing\b|\bwi-?fi\b|n'?t\b|\bnahi\b|\bwill\b|'ll\b|\bgoing to\b|\bgonna\b|\bearlier\b|\byesterday\b|\blast\s+night\b/i;

export const FINISH_ASK = /\b(?:done|finished|ready|complete[d]?|sent|submitted)\b/i;
export const BARE_YES = /^(?:yes|yeah|yep|yup|haan|haa|han|ji)(?:[,.!\s]+(?:sir|ma'?am|madam|mam|ji))?[.!\s]*$/i;
export const BARE_NO = /^(?:no|nope|nahin|nahi|nhi|nah|not yet|abhi nahi|kuch nahi|0%|zero%?)(?:[,.!\s]+(?:sir|ma'?am|madam|mam|ji))?[.!\s]*$/i;
export const CLEAR_SHORT_VAGUE = /^(?:soon|later|kal|tomorrow|tmrw|tmw|maybe|trying|in a bit|ok|okay|thik hai|theek hai)(?:[,.!\s]+(?:sir|ma'?am|madam|mam|ji))?[.!\s]*$/i;
export const PARTIAL_PCT = /\b\d{1,3}\s*(?:%|percent\b)/i;

const NON_ANSWER_WORDS = new Set([
  "lol", "lmao", "rofl", "haha", "hahaha", "hehe", "xd", "hi", "hello", "hey", "yo", "sup",
  "banana", "potato", "pizza", "idk", "idc", "bruh", "meh", "hmm", "hm", "um", "uh", "err",
  "nice", "weather", "good", "morning", "test", "testing", "foo", "bar", "baz",
]);
const ALLOWED_NO_VOWEL = new Set([
  "rn", "tbh", "pls", "plz", "msg", "brb", "btw", "nhi", "tmrw", "tmw", "pc", "pm", "am",
  "kya", "kyu", "kyun", "kr", "rha", "rhi", "h", "n", "y", "k",
]);
const KEYBOARD_ROWS = [
  "qwertyuiop", "poiuytrewq",
  "asdfghjkl", "lkjhgfdsa",
  "zxcvbnm", "mnbvcxz",
];

function isKeyboardMash(word: string): boolean {
  const w = word.toLowerCase();
  if (w.length < 3) return false;
  if (/^(.)\1{2,}$/.test(w)) return true;
  if (w.length >= 4 && KEYBOARD_ROWS.some((row) => row.includes(w))) return true;
  if (!/\d/.test(w) && !/[aeiouy]/.test(w) && !ALLOWED_NO_VOWEL.has(w)) return true;
  return false;
}

export function isClearShortAnswer(text: string): boolean {
  const trimmed = (text ?? "").trim();
  return BARE_NO.test(trimmed) || BARE_YES.test(trimmed) || CLEAR_SHORT_VAGUE.test(trimmed);
}

export function isUnclearInput(text: string): boolean {
  const raw = (text ?? "").trim();
  if (!raw) return true;
  if (isClearShortAnswer(raw)) return false;
  if (!/\p{L}/u.test(raw) && !PARTIAL_PCT.test(raw)) return true;
  const toks = raw.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (toks.length === 0) return true;
  if (toks.length === 1 && toks[0].length === 1 && !"ynk".includes(toks[0])) return true;
  if (toks.every((t) => NON_ANSWER_WORDS.has(t))) return true;
  if (toks.every((t) => isKeyboardMash(t))) return true;
  return false;
}

const DONE = /\b(done|finished|submitted|sent|completed|ready|uploaded|shipped|khatam(?!\s+(?:(?:kar|kr)(?:na|ne|ni|ta|ti|te|unga|ungi|enge|ega|egi)\b|(?:kar|kr)\s*(?:do\b|dena\b)|(?:kar|kr)\s+(?:dunga|dungi|denge|deg[ae])\b|(?:kar|kr)\s+rah[iae]\b|hone|hona|ho\s+rah[iae]\b))|(?:is|it's) complete)\b|\b(ho\s*gaya|ho\s*gayi|kar\s*diya|kar\s*liya|bhej\s*diya|ban\s*gaya)\b/i;
const NOT_REALLY = /n't\b|'ll\b|\b(not|no|never|nothing|almost|nearly|half|havent|didnt|isnt|hasnt|cant|wont|cannot|will|shall|get|gonna|going to|later|soon|tomorrow|tmrw|kal|dunga|doonga|dungi|bhejunga|need|want|should|could|would|can|once|when|until|if|to be|nhi|nahi|nahin|got|karna|karne|karni|karunga|karungi|karenge|karega|karegi|hone|hona|(?:kar|ho)\s+rah[iae]|(?:bacha|bachi|baaki|baki)\s+hai)\b|\bby\s+(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight|tonight|tonite|today|tomorrow|tmrw|morning|afternoon|evening|night|shaam|subah|eod|end\s+of\s+(?:day|week|month)|next|the\s+weekend|weekend|mon|monday|tues|tuesday|wed|wednesday|thu|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\b/i;
const NOT_YET = /^\s*(with|by|nothing|you nothing)\b|^[^.!?]*?(\?|\b(nahi|nahin|yet|soon|tomorrow|tmrw|kal|later|half)\b)/i;

const PLACE_VALUE: Record<string, Where> = {
  classroom: "classroom", class: "classroom", lecture: "classroom", lab: "classroom",
  cafe: "cafe", "café": "cafe", cafeteria: "cafe", canteen: "cafe",
  hostel: "hostel", dorm: "hostel", room: "hostel", desk: "hostel",
  library: "outside", home: "outside", ghar: "outside", hospital: "outside",
};

const TASK_WORDS: [string, RegExp][] = [
  ["report", /\breport\b/i], ["poster", /\bposter\b/i], ["playlist", /\bplaylist\b/i], ["lab", /\blab record\b/i], ["deck", /\bdeck\b/i],
];
const NET_OK = /\b(wi-?fi|internet|network|net)\b.*((?<!not |n't )\b(fine|ok(ay)?|working|back)\b|\bnot (down|slow)\b)/i;

type Kind = Tag | "done" | "followup";

const LINES: Record<PersonId, Record<Kind, string[]>> = {
  iyer: {
    honest: ["I appreciate the candour, though not the delay. You have one more hour.", "Noted. An honest account is rarer than a finished report."],
    excuse: ["Very well. I shall record the reason you have given.", "Noted. I expect the work, with no further circumstances."],
    decline: ["So recorded. I would have preferred to hear it sooner.", "Understood. Please do not volunteer again lightly."],
    vague: ["That is not a status. I require one.", "Your reply contains no information. Kindly improve on it."],
    unclear: ["What does that mean?"],
    done: ["Then I shall look for it in my inbox.", "Good. I will verify that presently."],
    followup: ["I do not follow. Please state plainly where the work stands.", "Kindly rephrase that in a complete sentence."],
  },
  kavya: {
    honest: ["Aww, thank you for telling me! I have written it down forever.", "So honest, I love that! Do not make me love it twice."],
    excuse: ["Oh no, that sounds awful! I am remembering every single word.", "Poor you! Take your time, I will be right here counting it."],
    decline: ["Totally fine! I have crossed your name out with my biggest marker.", "No worries at all! Everyone will hear how okay I am."],
    vague: ["Yay, words! Which ones of them mean finished?", "Love the energy! Now tell me something with a time in it."],
    unclear: ["What does that mean?"],
    done: ["Amazing! I am going to check right now, how exciting!", "You star! I cannot wait to open it."],
    followup: ["Sorry, sunshine, what was that? Try again with real words!", "I am smiling but I did not get that. Once more?"],
  },
  arjun: {
    honest: ["Respect the transparency, that is core values. Rebaselining your timeline now.", "Solid radical candour. We iterate from here."],
    excuse: ["Copy, a blocker. Logging it in the tracker.", "Heard, external dependency. Do not let it impact the roadmap."],
    decline: ["Clean descope, I can work with that. Reallocating bandwidth.", "Noted, you are off this sprint. Bold strategy."],
    vague: ["Love the vision, need the deliverable. What is the ETA?", "That is a very pre-revenue update. Ship me specifics."],
    unclear: ["What does that mean?"],
    done: ["Shipped? Huge, pulling it up on the dashboard.", "Massive win. Running QA on that claim."],
    followup: ["Not parsing that one. Can you give me the one line summary?", "Signal is low here. Say it again in plain terms?"],
  },
};

type Clause = { start: number; text: string; sentence: string; question: boolean };

// Splits into short phrases, keeping where each one starts in the original text.
function clauses(text: string): Clause[] {
  const out: Clause[] = [];
  for (const s of text.matchAll(/[^.!?:]+[.!?:]*/g)) {
    const cut = /[,;.!?:{}\[\]]+|\s+(?:so|but|and)\s+/gi;
    let from = 0;
    const push = (to: number) => {
      const raw = s[0].slice(from, to);
      const lead = raw.length - raw.trimStart().length;
      if (raw.trim()) out.push({ start: s.index + from + lead, text: raw.trim(), sentence: s[0], question: s[0].endsWith("?") });
    };
    for (let m = cut.exec(s[0]); m; m = cut.exec(s[0])) {
      push(m.index);
      from = m.index + m[0].length;
    }
    push(s[0].length);
  }
  return out;
}

// Drops filler at both ends so the quote is the statement itself.
function phrase(text: string, c: Clause): string {
  const raw = text.slice(c.start, c.start + c.text.length);
  return raw
    .replace(/^(?:(?:yes|yeah|no|sir|abhi|yaar|bhai|but|and|right now|honestly)\s+)+/i, "")
    .replace(/(?:\s+(?:sir|yaar|bhai|sorry|working))+$/i, "");
}

// Neutral stand-ins for the honest lines, used whenever the returned tag is not "honest".
const NEUTRAL: Record<PersonId, string[]> = {
  iyer: ["Noted. State the status in one sentence.", "Recorded. Next, the deadline."],
  kavya: ["Thanks, I wrote that down!", "Got it! What is the next step?"],
  arjun: ["Logged. What is the ETA?", "Noted. Next update, please."],
};

function line(person: PersonId, kind: Kind, text: string, tag: Tag = kind as Tag): string {
  let options = (LINES[person] ?? LINES.kavya)[kind];
  if (kind === "honest" && tag !== "honest") options = NEUTRAL[person] ?? NEUTRAL.kavya;
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h + text.charCodeAt(i)) % 997;
  return options[h % options.length];
}

export function templateReply(person: PersonId, kind: Kind, text: string, tag?: Tag): string {
  return line(person, kind, text, tag ?? (kind as Tag));
}

export function offlineReply(req: ReplyRequest): ReplyResult {
  const text = req.text;
  const plain = text.replace(/\u2019/g, "'"); // same length, so indexes still match `text`
  const trimmed = text.trim();
  if (/\?/.test(req.ask) && FINISH_ASK.test(req.ask)) {
    if (BARE_YES.test(trimmed)) {
      return {
        tag: "excuse",
        excuse_type: "other",
        claims: [{ type: "task_done", value: req.taskId, quote: trimmed }],
        reply: line(req.personId, "done", text, "excuse"),
        followup: false,
        offline: true,
      };
    }
    if (BARE_NO.test(trimmed)) {
      return {
        tag: "honest",
        excuse_type: null,
        claims: [],
        reply: line(req.personId, "honest", text, "honest"),
        followup: false,
        offline: true,
      };
    }
  }

  if (FLAGS.gibberishGuard) {
    if (BARE_NO.test(trimmed)) {
      return {
        tag: "honest",
        excuse_type: null,
        claims: [],
        reply: line(req.personId, "honest", text, "honest"),
        followup: false,
        offline: true,
      };
    }
    if (CLEAR_SHORT_VAGUE.test(trimmed) || BARE_YES.test(trimmed)) {
      return {
        tag: "vague",
        excuse_type: null,
        claims: [],
        reply: line(req.personId, "vague", text, "vague"),
        followup: false,
        offline: true,
      };
    }
    if (isUnclearInput(text)) {
      return {
        tag: "unclear",
        excuse_type: null,
        claims: [],
        reply: "What does that mean?",
        followup: true,
        offline: true,
      };
    }
  }

  const claims: Claim[] = [];
  const sarcastic = SARCASM.test(plain);
  const partial = PARTIAL_PCT.test(plain);
  let saidDone = false;
  let saidPlace = false;
  let excuse: ExcuseType | null = null;

  const parsedClauses = sarcastic ? [] : clauses(plain);
  for (const c of parsedClauses) {
    if (REQUEST.test(c.sentence)) continue;
    const bare = phrase(plain, c);

    if (!saidPlace && !c.question) {
      const m = PLACE_HI.exec(bare) ?? PLACE_EN.exec(bare);
      if (m && !NOT_THERE.test(bare)) {
        saidPlace = true;
        claims.push({ type: "place", value: PLACE_VALUE[m[1].toLowerCase()], quote: phrase(text, c) });
      }
    }

    const done = !saidDone && !c.question && !partial ? DONE.exec(c.text) : null;
    if (done && !NOT_REALLY.test(c.text) && !NOT_YET.test(c.text.slice(done.index + done[0].length)) && !isHedgedBefore(c.text, done.index)) {
      saidDone = true;
      claims.push({ type: "task_done", value: TASK_WORDS.find(([, re]) => re.test(c.text))?.[0] ?? req.taskId, quote: phrase(text, c) });
    }

    if (!excuse) {
      const found = REASONS.find(([type, re]) => re.test(c.text) && !(type === "wifi" && NET_OK.test(c.text)));
      if (found) {
        excuse = found[0];
        claims.push({ type: "reason", value: found[0], quote: text.slice(c.start, c.start + c.text.length) });
      }
    }
  }

  const hasProgressOrDone = sarcastic
    ? false
    : detectClaims(plain, req.taskId).some((c) => c.type === "progress" || c.type === "task_done");
  const honestProgressException = /\b(?:almost|nearly)\s+(?:done|finished|complete[d]?)\s+(?:with|the)\b/i.test(plain);
  const nonQuestionClauses = parsedClauses.filter((c) => !c.question);
  const allQuestions = !sarcastic && parsedClauses.length > 0 && nonQuestionClauses.length === 0;

  let tag: Tag = "vague";
  let followup = false;
  if (sarcastic) followup = true;
  else if (DECLINE.test(plain) && (!excuse || HARD_DECLINE.test(plain))) tag = "decline";
  else if (excuse || saidDone) tag = "excuse";
  else if (allQuestions) {
    followup = true;
    tag = "unclear";
  } else if (
    (nonQuestionClauses.some((c) => HONEST.test(c.text)) || partial) &&
    (!hasProgressOrDone || honestProgressException)
  ) {
    tag = "honest";
  } else if (saidPlace) tag = "excuse";
  else if (hasProgressOrDone) tag = "vague";
  else if (REQUEST.test(plain) || !nonQuestionClauses.some((c) => VAGUE.test(c.text))) followup = true;

  if (followup && FLAGS.gibberishGuard) tag = "unclear";

  return {
    tag,
    excuse_type: tag === "excuse" ? (excuse ?? "other") : null,
    claims: followup ? [] : claims,
    reply: followup && FLAGS.gibberishGuard
      ? "What does that mean?"
      : line(req.personId, followup ? "followup" : saidDone ? "done" : tag, text, tag),
    followup,
    offline: true,
  };
}

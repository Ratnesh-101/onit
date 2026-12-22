// Keyword tagger and templates, used when no model is available.
import type { Claim, ExcuseType, PersonId, ReplyRequest, ReplyResult, Tag, Where } from "./types.ts";

const REASONS: [ExcuseType, RegExp][] = [
  ["wifi", /\b(wi-?fi|internet|network|router|hotspot|net (is |was )?(down|slow|gone|gaya))\b/i],
  ["health", /\b(sick|fever|ill|unwell|headache|migraine|stomach|doctor|hospital|food poisoning|vomit\w*|bimar|tabiyat|bukhar)\b/i],
  ["family", /\b(family|mom|mum|mummy|dad|papa|parents?|cousin|grand(ma|pa)|sister|brother|relatives?)\b/i],
  ["transport", /\b(bus|train|metro|traffic|cab|auto|rickshaw|bike|scooter|flat tyre)\b/i],
  ["tech", /\b(laptop|computer|pc|charger|battery|power cut|crash\w*|corrupt\w*|blue screen|file (got )?(deleted|lost)|software)\b/i],
  ["other_work", /\b(other (assignment|work|deadline|project)|another (assignment|project|deadline)|too (much|many) (work|things|deadlines)|busy with|exam|viva)\b/i],
  ["other", /\b(because|coz|cuz|had to|have to|something came up|emergency|kyunki|overslept)\b/i],
];

const DECLINE = /\b((won'?t|will not) (be )?(able to )?(do|doing|take|join|make|help|come|be)|not (doing|going to|gonna|taking)|(can'?t|cannot) (do|take|help with|take on) (it|this|that|the \w+)|i('ll| will)? pass\b|count me out|skip(ping)? (it|this|that)|drop(ping)? (it|this|that|me|out)|leave me out|i'?m out|no can do|not happening|nahi (karunga|karungi|karna|kar (sakta|sakti|paunga|paungi))|say(ing)? no)\b/i;
const HARD_DECLINE = /\b(won'?t|will not|not doing|not going to|not gonna|count me out|i('ll| will)? pass|skip|drop|nahi karunga|nahi karungi|say(ing)? no)\b/i;
const HONEST = /\b(haven'?t|have not|not (yet )?(started|done|finished|begun|complete|completed|shipped|ready|submitted)|(am|i'm|running) (behind|late)|didn'?t|did not|forgot|my (bad|fault)|honestly|to be honest|tbh|truth is|i messed up|procrastinat\w*|zero progress|nahi (kiya|hua)|shuru nahi|bhool (gaya|gayi))\b/i;
const VAGUE = /\b(on it|soon|working|almost|nearly|will|i'?ll|later|in a (bit|sec|while|minute)|\d+ ?min\w*|sure|ok(ay)?|yes|yeah|yep|haan?|kar (raha|rahi|dunga|dungi)|ho jayega|trying|tomorrow|kal)\b/i;
const PLACE = /\b(?:i'?m|i am|am|currently|still|sitting|working)?\s*(?:at|in|inside) (?:the |my )?(classroom|class|lecture|lab|cafe|café|cafeteria|canteen|hostel|dorm|room|desk|library|home|hospital)\b|\b(hostel|class|cafe|library|canteen|ghar) (?:pe|mein|me) (?:hoon|hu|hun)\b/i;
const DONE = /(?:\b(?:i'?ve|i have|i|it'?s|its|it is|already|all|just)\s+)*\b(?:done|finished|submitted|sent|completed|uploaded)\b(?: (?:it|that|everything))?|\b(?:ho gaya|kar (?:diya|liya))(?: hai)?/i;
const NOT_REALLY = /(\bnot\b|n'?t\b|\balmost\b|\bnearly\b|\bwill\b|'ll\b|\bget\b|\bgonna\b|\bgoing to\b|\bonce\b|\bwhen\b|\buntil\b|\bto be\b|\bnahi\b|\bnever\b|\bhalf\b)/i;

const PLACE_VALUE: Record<string, Where> = {
  classroom: "classroom", class: "classroom", lecture: "classroom", lab: "classroom",
  cafe: "cafe", "café": "cafe", cafeteria: "cafe", canteen: "cafe",
  hostel: "hostel", dorm: "hostel", room: "hostel", desk: "hostel",
  library: "outside", home: "outside", ghar: "outside", hospital: "outside",
};

type Kind = Tag | "done" | "followup";

const LINES: Record<PersonId, Record<Kind, string[]>> = {
  iyer: {
    honest: ["I appreciate the candour, though not the delay. You have one more hour.", "Noted. An honest account is rarer than a finished report."],
    excuse: ["Very well. I shall record the reason you have given.", "Noted. I expect the work, with no further circumstances."],
    decline: ["So recorded. I would have preferred to hear it sooner.", "Understood. Please do not volunteer again lightly."],
    vague: ["That is not a status. I require one.", "Your reply contains no information. Kindly improve on it."],
    done: ["Then I shall look for it in my inbox.", "Good. I will verify that presently."],
    followup: ["I do not follow. Please state plainly where the work stands.", "Kindly rephrase that in a complete sentence."],
  },
  kavya: {
    honest: ["Aww, thank you for telling me! I have written it down forever.", "So honest, I love that! Do not make me love it twice."],
    excuse: ["Oh no, that sounds awful! I am remembering every single word.", "Poor you! Take your time, I will be right here counting it."],
    decline: ["Totally fine! I have crossed your name out with my biggest marker.", "No worries at all! Everyone will hear how okay I am."],
    vague: ["Yay, words! Which ones of them mean finished?", "Love the energy! Now tell me something with a time in it."],
    done: ["Amazing! I am going to check right now, how exciting!", "You star! I cannot wait to open it."],
    followup: ["Sorry, sunshine, what was that? Try again with real words!", "I am smiling but I did not get that. Once more?"],
  },
  arjun: {
    honest: ["Respect the transparency, that is core values. Rebaselining your timeline now.", "Solid radical candour. We iterate from here."],
    excuse: ["Copy, a blocker. Logging it in the tracker.", "Heard, external dependency. Do not let it impact the roadmap."],
    decline: ["Clean descope, I can work with that. Reallocating bandwidth.", "Noted, you are off this sprint. Bold strategy."],
    vague: ["Love the vision, need the deliverable. What is the ETA?", "That is a very pre-revenue update. Ship me specifics."],
    done: ["Shipped? Huge, pulling it up on the dashboard.", "Massive win. Running QA on that claim."],
    followup: ["Not parsing that one. Can you give me the one line summary?", "Signal is low here. Say it again in plain terms?"],
  },
};

function clauseAt(text: string, index: number): string {
  let start = 0;
  let end = text.length;
  const cut = /[.,;!?]+|\s+(?:so|but|and)\s+/gi;
  for (let m = cut.exec(text); m; m = cut.exec(text)) {
    if (m.index + m[0].length <= index) start = m.index + m[0].length;
    else if (m.index > index) {
      end = m.index;
      break;
    }
  }
  return text.slice(start, end).trim();
}

function line(person: PersonId, kind: Kind, text: string): string {
  const options = (LINES[person] ?? LINES.kavya)[kind];
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h + text.charCodeAt(i)) % 997;
  return options[h % options.length];
}

export function offlineReply(req: ReplyRequest): ReplyResult {
  const text = req.text;
  const plain = text.replace(/\u2019/g, "'"); // same length, so indexes still match `text`
  const claims: Claim[] = [];

  const place = PLACE.exec(plain);
  if (place && !/(\bnot|n't)\s*$/i.test(plain.slice(0, place.index))) {
    const word = (place[1] ?? place[2]).toLowerCase();
    claims.push({ type: "place", value: PLACE_VALUE[word], quote: text.slice(place.index, place.index + place[0].length).trim() });
  }

  const done = DONE.exec(plain);
  let saidDone = false;
  if (done) {
    const before = plain.slice(0, done.index).split(/[.,;!?]|\bbut\b/i).pop() ?? "";
    const after = plain.slice(done.index + done[0].length);
    if (!NOT_REALLY.test(before) && !/^\s*(nahi|yet|half|\?)/i.test(after)) {
      saidDone = true;
      claims.push({ type: "task_done", value: req.taskId, quote: text.slice(done.index, done.index + done[0].length) });
    }
  }

  let excuse: ExcuseType | null = null;
  for (const [type, re] of REASONS) {
    const m = re.exec(plain);
    if (!m) continue;
    excuse = type;
    claims.push({ type: "reason", value: type, quote: clauseAt(text, m.index) });
    break;
  }

  let tag: Tag = "vague";
  let followup = false;
  if (DECLINE.test(plain) && (!excuse || HARD_DECLINE.test(plain))) tag = "decline";
  else if (excuse && !saidDone) tag = "excuse";
  else if (saidDone) tag = "vague";
  else if (HONEST.test(plain)) tag = "honest";
  else if (!place && !VAGUE.test(plain)) followup = true;

  return {
    tag,
    excuse_type: tag === "excuse" ? excuse : null,
    claims: followup ? [] : claims,
    reply: line(req.personId, followup ? "followup" : saidDone ? "done" : tag, text),
    followup,
    offline: true,
  };
}

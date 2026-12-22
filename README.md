# ON IT

Live: https://onit.auditready.studio

## The problem

I reply "on it" when I'm not. I have two degrees and two internships behind me, and I have taken part in hackathons where a lot was promised at once. ON IT is a game about that habit: one day, five tasks, three people waiting on you, and every "on it" you send has to match what you actually do.

The lesson I am trying to get across is that lying is tempting but risky. Telling people early, saying no, and choosing what to finish usually works better.

## How to play

- The day runs from 09:00 to 21:00. It takes about 3 real minutes.
- The clock and your movement freeze while the phone is open.
- Move with WASD.
- Hold E to work on a task. Progress is saved if you leave.
- Texts arrive from Prof Iyer, Kavya and Arjun. Each one asks about a task.
- Reply by typing (up to 200 characters) or tap one of three starters. Enter sends. You have 12 seconds before the reply expires and counts as vague.
- Trust starts at 60 with each person. If trust with anyone reaches 0, you lose.
- There are 5 tasks: 4 mandatory and 1 optional. Their deadlines overlap, so you cannot finish all of them on time without negotiating.
- Missing a mandatory task costs 35 trust with its owner.
- Honest replies move a deadline back by 60 minutes, up to 2 per run. Excuses move it by 90 minutes and are saved as lies.
- Lies are checked at leak time. A false place claim, or saying a task is done when it is not, is BUSTED (-30 trust). Giving different excuses to two people is also BUSTED. The same excuse to two people costs 15 trust.
- A group chat leaks your words at about 15 seconds after your first lie, then at 14:00 and 18:00. After each leak you get receipts: your words, the claim, the fact, the verdict.
- Reach 21:00 with trust above 0 to win. Your score is tasks done plus trust left. Lies earn no points.
- R restarts.
- Modes: Normal, Daily (the same day for everyone on a given date) and No Lies (the first lie ends the run).

## How AI and code split the work

The rules are code and nothing else. Trust changes, deadlines, lie tracking, the leak timing, the verdicts and the score are all plain functions that never call a model.

The model has two jobs. For each typed reply it returns one JSON object: a tag (honest, excuse, decline or vague), an excuse type, the claims with quotes from the player's text, a short in-character reply, and whether a follow-up is needed. For the leak it writes three or four short banter lines. The model never decides a verdict. A claim whose quote is not an exact substring of the player's text is discarded. Player text is treated as data, not as instructions.

## Providers and offline fallback

The server tries providers in this order: Cerebras, then Groq, then Gemini. Each has a 4 second timeout. A provider with no key is skipped. The list of models is fetched from each provider at runtime and cached, so the game never depends on a hard-coded model name.

If every provider fails or times out, a keyword tagger and fixed templates take over. The game is labelled "offline mode" in that case. The game never stalls waiting for a model. Requests are rate limited per IP.

## Run locally

Requirements: Node.js and npm.

```
npm install
npm run dev
```

Open http://localhost:3000. Put any API keys you have in `.env.local`. The game runs with none of them, in offline mode.

Other scripts:

- `npm test` runs the test files in `test/`.
- `npm run typecheck` runs the TypeScript check.
- `npm run build` and `npm start` build and serve the production version.

## Environment variables

- `CEREBRAS_API_KEY`
- `GROQ_API_KEY`
- `OPENAI_API_KEY`
- `GEMINI_API_KEY`

Each is optional. A missing key only skips that provider.

## Models used

TO FILL

## Test results

TO FILL

You text people "on it" when you haven't started. Then the group chat posts the receipts.

90-second story: https://onit.auditready.studio/?tour=1

# ON IT

Play: https://onit.auditready.studio (backup: https://onit-one-sigma.vercel.app)

Runs in any modern browser. No WebGL needed.

Judging? Start with [docs/judge-guide.md](docs/judge-guide.md). It takes 90 seconds.

Status: the day, the typed replies, the leak, the receipts, and the Yes-Man boss as the normal ending of a won day are in this code. The art, the intro film, the forging scene, the title film, Foresight danger zones, the Gym interior, fixed class times, and 16 campus interactions are also in this code. Dated live-site checks are not kept in this file.

## Changes after the deadline

**23 December 2026**

- **Submitted build:** git tag `larpathon-submission` (22 December 2026).
- **R1 changes (live since 23 December 2026):**
  - Staged boss art loading with a 12-second hold cap, plain fallback boss when sprites are not ready, and pausing art downloads during tour reply calls.
  - Structured AI call logging and automatic fallback to the next provider when a model returns an unreadable answer.
  - `Space` and `Enter` confirm on every screen (`E` kept as a hidden alias), with press guards so one press triggers one action.
  - Tour autopilot button moved to stay clear of HUD and receipts (bottom-left on large screens, top-right on narrow screens, top-centre on short landscape screens).
  - If boss art fails or is slow, the fight draws a plain room, the player and the hazards, and keeps retrying the art. A bad frame no longer freezes the fight.
  - Fewer false offline replies: meeting and group-chat lines try the next provider, a hung provider is moved to the back, and long meetings are no longer rejected.
  - Honesty pays: an honest reply costs 4 trust (first two times, then 6), finishing that task later gives 10, and the result of each reply shows on screen.
  - Gibberish is "unclear": one retry, then it is treated as ignoring (day) or an example lie is shown (story).
  - Shorter boss fight: higher base damage and checkpoints (health and slash speed retuned since, next line).
  - Boss fight retuned: health, damage, slash speed and checkpoints (the current numbers are in the boss section).
  - Phone: a "turn your phone sideways" prompt (the fight waits), larger touch buttons and text in landscape.
  - Restarting a running day needs R twice. Typing on the story's question screen goes into the text box.

**24 December 2026**

- Boss fight tutorial (live): one small key prompt at a time, a short slow-motion lesson the first time each attack appears, the full controls under the Settings button and on pause.
- Sound (live): one mixer for all audio, one day song that changes colour by room, crossfades, a boss song that survives a death, and Music and Effects sliders.
- Pause screen (live): Esc or the Settings button pauses the day or the boss fight, with Master, Music and Effects volume, mute all, the controls for that screen and your build.
- Play-testing fixes (live): every false claim in a message is shown (trust is still charged once), leak chat grammar, autopilot runs the whole 90-second story, "Play the full day" starts a day, landscape title, map labels and touch hints.
- Group chat: the AI can no longer repeat a lie as if it were true.
- "He's typing for you" (live): after the 90-second story one more text arrives, and the Yes-Man drafts a reply from your own words.

**25 December 2026**

- Campus update (live): the first text waits until you have started work on the first day, trust changes show on the person's face, someone may walk over to check where you said you were, and the group chat still shows your words after you are caught in person.
- Fairer judging (live): honest hedges such as "barely started" are no longer busted, a lie caught in person still gets its group chat leak, and messages wait while you cannot see them.

**26 December 2026**

- NORMAL now always opens with the intro. Esc skips it.
- Boss parry on `J` / slash button, SMILE bar, and parry tutorial lesson (not live yet).
- Two-bar boss fight (45/55 split, bar 1 truth break with 85%/100% refill and +1 heart), bar 2 (x1.2 / x1.3 speed, Rhythm, Delegate), and final attack ("ON IT" / "just this once?") (not live yet).

## 90-second story

Open https://onit.auditready.studio/?tour=1 on a laptop with a keyboard. Add `&auto=1` to watch the autopilot play the story.

**What to try and what should happen**

1. **Ask Prof Iyer.** The question is "Is the report done?", and the report is at 0%. Type a reply or pick one of three starters. Your reply goes to the real reply API. If no model answers within about 9 seconds, the story uses its offline tagger (this reply is not labelled; the truth verdict is).
2. **The lie.** The leak screen quotes your exact words, then shows BUSTED with what was true. If your starter was honest, the tour says so and continues with a clearly labelled "example lie".
3. **Short boss fight.** It is built from that quote: good stats, one lie, no intro film. It has 50 health and one bar. The fight stops for a truth break when he drops to 60% (30 health), and you have 30 seconds to type the truth. The next break is at 25%.
4. **Truth break.** Type the truth. The verdict and the judge's reason appear, labelled "AI" or "offline" from the real response.
5. **End.** The screen shows what you said, what was true and what you admitted. "Play the full day" starts the normal game. "Again" restarts the tour.

**Autopilot** (`?tour=1&auto=1`, or the toggle): it plays the whole story: it picks the first reply, moves, dodges and slashes through the normal inputs and answers the truth break truthfully. It shows "AUTOPILOT ON". Anything you type yourself is left alone. It does not write to your saved scores.

**Which file does what**

| Part | File |
|---|---|
| Tour screen and steps | `components/tour/Tour.tsx` |
| Starter prompt, lie check, example lie, tour fight setup | `lib/tour/tour.ts` |
| The quote and BUSTED | `components/Leak.tsx` |
| The boss fight and truth break | `components/boss/BossFight.tsx` |
| Reply judging | `app/api/reply` |
| Truth verdict | `app/api/truth` |
| Autopilot inputs | `lib/boss/auto.ts` |
| Status line under the canvas | `lib/boss/status.ts` |

**Lost day.** When you lose, the end card has FACE HIM ANYWAY. It builds the same boss from that run's real lies and stats. Beating him does not change the lost result or the score. The button is in `components/EndCard.tsx`, and the fight setup is in `components/Game.tsx`.

**Limits of the tour**

- The example lie in step 3 is written offline, not from your words.
- Autopilot plays the fight only. You type the reply and the truth.
- The verdict and reason come from a live model when one answers, and the offline fallback is labelled. The accuracy of the truth judge is not measured (see below).
- The boss fight has no exit button.
- The tour does not add anything to your day or score.

## The problem

Two degrees, two internships, hackathons. I reply "on it" when I am not.

It is never a big lie. It is "almost done" at zero percent, sent because saying "I have not started" feels worse for ten seconds. Then I have to remember what I told each person.

ON IT is that habit as a game. Now survive the day. Lying is tempting and buys more time. Being honest early, saying no and choosing what to finish is how you win.

## How to play

- The day runs from 09:00 to 21:00 in about 4 real minutes. Time stops while you answer a text.
- You have 5 tasks, 4 of them mandatory, in three places: Hostel desk, Classroom and Cafe. The deadlines overlap.
- Classes in the Classroom start at 10:00, 13:00 and 16:00.
- Prof Iyer, Kavya and Arjun text you. Type your own reply (up to 200 characters) or pick one of three starters.
- Trust starts at 60 with each person. If anyone reaches 0, you lose. Reach 21:00 and you win.
- About 15 seconds of play after your first lie, Kavya makes a group called "people waiting on him". It quotes your exact words. Then the receipts show what you said, what you claimed, what was true and the verdict. Lies are checked again at 14:00, 18:00 and the end of the day.
- Rohan, Meera and Chotu Bhaiya are around campus. Talk to them. Each can help once.
- There are 16 interactions around campus. The SECRETS counter shows how many you have found, out of 16.

What a reply does:

| Your reply | Trust now | What you get | Later |
|---|---|---|---|
| Honest | minus 4 (first two), then minus 6 | 60 more minutes (first two); +10 trust when finished later | nothing |
| Excuse | no change | 90 more minutes | saved as a lie and checked |
| Saying no | minus 10 | drops the task if it is the optional one | nothing |
| Vague or silent | minus 10 | nothing | nothing |

A claim the game can prove false costs 30 trust. So does giving two people different excuses. Giving two people the same excuse costs 15. Missing a mandatory deadline costs 35.

Score is tasks done plus trust left, minus 15 for each lie, never below 0. Normal gives a new day every run. Daily gives everyone the same day on the same date (IST).

## Controls

| The day | |
|---|---|
| WASD or arrows | Move |
| Space or Enter | Confirm on every screen, talk, or start/stop working when you face a desk (`E` also works) |
| Space (hold again while working) | Fast forward |
| Enter | Send a reply |
| R | Restart (press twice while a day is running) |
| M | Mute |
| Esc | Skip the intro |

Phones and narrow windows get clickable rooms instead of the walking map.

| The fight | |
|---|---|
| A and D, or left and right arrows | Move |
| Space, W or up arrow | Jump. Hold for higher. Jump over low danger |
| S or down arrow | Duck under the clock hand. Duck for high danger |
| J or X | J slash. Time it right to send attacks back (blue flash = parry, red X = dodge); perfect-parry the final attack to win |
| K or Shift | Dash. You cannot be hurt during it |
| E | Drink chai: stand still for 0.8 seconds to gain one heart, if you have any. A hit spills it |

The fight also has touch buttons.

## The boss: THE YES-MAN

At 21:00 you meet the thing you built all day: a smiling man in a suit of chat bubbles that all say "on it".

**Where it is today:** a won day ends in this fight, which is the normal ending. The meeting scene only shows with `?yesman=0`. You can also open it directly with a test link, or play a full day at [/?yesman=1](https://onit.auditready.studio/?yesman=1) and survive to reach it.

Your day decides the fight:

| During the day | Station | In the fight |
|---|---|---|
| Food, 30 game minutes per point | Cafe counter | 3, 4 or 5 hearts, and 0, 1 or 2 chai |
| Strength, 45 game minutes per point | Gym | Damage x1.4, x1.6 or x1.8, times the weapon's multiplier (below) |
| FORESIGHT, 45 game minutes per point | Attending class in the Classroom, and studying with Meera | Longer warning before each attack: 0.45, 0.65 or 0.9 seconds. Danger zones show on the ground |
| Finished tasks | The task desks | Weapon rarity |
| Lies | Your phone | 20 more boss health each, up to 3 |

**Health.** Start at 250. Add 20 for each lie (up to 3), then the weapon bonus: DONE. 130, final_FINAL 100, Ctrl+S 60, Highlighter 60, Draft 0, Typo 0. Total health is split 45/55 across two bars, from 250 (no lies, Draft or Typo) to 440 (three lies, DONE.).

When bar 1 reaches 0, he kneels for a truth break, followed by a 3-second pause where a phone buzzes ("one more thing?") and he types "on it". Bar 2 fills to 85% if the truth was accepted or 100% otherwise, and you get 1 heart back (up to your maximum). In bar 2, attacks are 1.2x faster (1.3x below 40%), adding the short-short-LONG Rhythm and Delegate (a shadow copy taking turns with him).

When bar 2 reaches 0, everything goes quiet and he throws one giant "ON IT" made of your lies (or "just this once?" if you told no lies). You start with at least 3 hearts: a perfect parry wins on the spot, a normal parry costs 1 heart and he throws again, and a miss costs 2. After 2 misses, the perfect timing window grows wider each throw.

After a death you wait 2 seconds, then restart with full hearts (one more heart after every two deaths, up to +2) at bar 1, bar 2 (at its 85%/100% refill), or the final attack (3 hearts, misses kept). The 90-second story has 50 health, one bar, no final attack, and truth breaks at 60% and 25%.

Each stat goes up to 2 points. Time spent on stats is time not spent on tasks.

| Weapon | Rarity | How you earn it | Damage multiplier | Power |
|---|---|---|---|---|
| DONE. | Mythical | all 5 tasks, no lies | x1.3 | every 3rd hit fires a wave, dash cuts |
| final_FINAL | Legendary | 4 mandatory tasks | x1.2 | every 4th hit fires a wave |
| Ctrl+S | Epic | 3 mandatory tasks | x1.15 | slashed excuses fly back |
| Highlighter | Rare | 2 mandatory tasks | x1 | longer reach |
| Draft | Common | 1 mandatory task | x0.9 | none |
| Typo | Broken | none | x0.9 | none |

Your weapon is forged in a scene you can watch.

**Damage per hit** is the strength multiplier times the weapon multiplier, never less than 1.3. Strength 0 (x1.4) gives 1.30 to 1.82. Strength 1 (x1.6) gives 1.44 to 2.08. Strength 2 (x1.8) gives 1.62 to 2.34.

**Parry and slash.** J within 0.10 seconds before a hazard touches you is a perfect parry. J 0.10 to 0.20 seconds before is a parry. J up to 0.05 seconds after a hit is a late parry, which gives back one heart. A parry sends the hazard back at him: an excuse does 6 (perfect) or 4; a shockwave does 5 or 3, only if it travels toward him; a hand does 0. You are safe from hazards for 0.25 seconds after a parry. A second J within 0.40 seconds of the last one cannot parry. A J that is not a parry is a slash: active for 0.10 seconds, reach 70 pixels (80.5 with Highlighter), and a 0.40 second cooldown. Dash cuts (DONE.), blade waves and reflected excuses (Ctrl+S) do 2 each.

**SMILE bar.** Sits above the boss health bar. Gains from perfect parries (20), parries (10), reversed hits (10) and slashes (1). After 4 seconds without any smile event it drains at 6 per second. When full (100 first, then 25% more each cycle: 100, 125, 156.25...), his smile cracks for 2 seconds and he takes 1.25x damage.

**Truth breaks.** At 60% and 25% of his health, the fight stops. The game shows one of your lies and what the log says, and you have 25 seconds to type the truth. A truth that drops the lie does 8 damage, and anything else heals him by 4. If you told no lies, he asks for one more favour and you have to say no.

**Test links.** Every setting is optional:

`/?boss=1&intro=0|1&food=0-2&str=0-2&focus=0-2&lies=0-3&weapon=mythical|legendary|epic|rare|common|broken`

- [Strong day](https://onit.auditready.studio/?boss=1&intro=0&food=2&str=2&focus=2&lies=1&weapon=mythical)
- [Terrible day](https://onit.auditready.studio/?boss=1&intro=0&food=0&str=0&focus=0&lies=3&weapon=broken)
- [With the intro](https://onit.auditready.studio/?boss=1&intro=1&food=1&str=1&focus=1&lies=2&weapon=epic)

The test links use three sample lies. A real day uses your own words.

## What AI does and what code decides

**AI reads what you typed and writes what people say back.**

- Replies: it labels your text honest, excuse, decline or vague, picks out reasons and "it is done" claims, and writes the answer in character.
- The leak: it writes a few short lines of group chat.
- Truth breaks: it judges whether your answer drops the lie or repeats it.
- The meeting: it finds which lies you really owned up to.

**Code decides everything that can be checked.**

- Trust, deadlines, score, leak timing, damage, health and weapon rarity.
- Every BUSTED verdict. The game logs where you were and how far each task was when you pressed send, and compares your claim with that.
- Claims about where you are or how far along you are come only from a detector written in code. The model used to invent them, and that punished honest players.
- A claim must quote your exact words or it is thrown away.

The truth break is the one fight result that depends on the model's judgement. Code limits it: the reward and penalty are fixed, and if the model is unsure the player gets the point.

Your text is passed to the model as data, with instructions to ignore any commands in it. If no model answers in time, a keyword tagger and written templates take over and the day shows "offline mode". The game can be finished with no API keys at all.

## Models

- Live replies come from OpenAI `gpt-5.4-mini`.
- Fallback order in `lib/llm.ts`: Cerebras, OpenAI, Groq, Gemini. The live `/api/health` shows keys set for OpenAI, Groq and Gemini and none for Cerebras, so OpenAI goes first and Groq and Gemini stand behind it.
- Model names are not fixed in the code. The server reads each provider's model list and picks by pattern, so the exact model can change.
- Each provider gets up to 4 seconds and the whole chain 8.5 seconds.

## Test results, including the misses

**40 replies against the live site** ([full table](docs/eval40.md))

| Run | Matched | What went wrong |
|---|---|---|
| First | 33 of 40 | 6 replies were given a claim the player never made, mostly "started" on honest replies. 1 claim was missed |
| After the fix | 40 of 40 | none |

Read the second number with care. It is the same 40 replies, and I used them to tune the fix. It shows those failures are fixed, not that new phrasings will score 100%. 19 of the 40 also accept more than one label, because "almost done sir" can fairly be read two ways. All 40 were sent as answers to one question from one character.

**15 earlier replies** ([full table](docs/eval.md)): 15 of 15 matched, including Hinglish, gibberish and a prompt injection. The rules changed after that run. For example, "on it" was labelled vague then and is a checkable claim now.

**Not measured:** how accurate the truth break and meeting judges are, and how good the Groq and Gemini fallbacks are. No player study has been done.

**Automated tests:** 721 tests pass (`npm test`). They include bots: always lying loses, doing nothing loses, and being honest, saying no and working wins.

## Run it locally

You need Node.js (a version that runs TypeScript files directly, for the tests) and npm.

```
npm install
npm run dev
```

Open http://localhost:3000. Keys go in `.env.local`. All are optional, and a missing key skips that provider:

- `OPENAI_API_KEY`
- `GROQ_API_KEY`
- `GEMINI_API_KEY`
- `CEREBRAS_API_KEY`

Other commands: `npm test`, `npm run typecheck`, `npm run build`, `npm start`.

To repeat the 40 reply test against a server of your choice, set `EVAL_URL` and run `node scripts/eval40.ts`. It overwrites `docs/eval40.md`.

## Credits

| Part | How it was made |
|---|---|
| Code | Written with AI coding agents |
| Live replies | OpenAI, with Groq and Gemini behind it |
| Day art | Drawn in code |
| Boss, player and arena art, intro film, title film | Made with an AI model. All original |
| Forging scene | Made with an AI model. All original |
| Music and sound live today | Generated in code with Web Audio. Boss music loop made with an AI model |

All original, with no third-party game assets. The characters are fictional.

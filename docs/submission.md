# ON IT: Devpost text

Text for the form starts below. Lines marked TODO are for the author and must be settled or removed before pasting.

## Two sentences

I reply "on it" when I am not, so I made a game where you type your own excuses and a leaked group chat checks them against what you really did. Survive the day by being honest early, saying no and choosing what to finish, because every lie makes the final boss stronger.

TODO: the boss is live at `/?yesman=1` and the test links, not in the normal game. If that is still true at submission, end the second sentence at "choosing what to finish."

## Links

- Play: https://onit.auditready.studio
- Backup: https://onit-one-sigma.vercel.app
- 90 second guide: https://github.com/Ratnesh-101/onit/blob/main/docs/judge-guide.md (TODO: check it opens after the push)
- Code: https://github.com/Ratnesh-101/onit
- Video: TODO

## The problem

Two degrees, two internships, hackathons. I reply "on it" when I am not. It buys ten seconds of relief, and then I have to remember what I told each person.

## What it does

You have one day, about four real minutes, and five tasks you already said yes to. Prof Iyer, Kavya and Arjun text you, and you type back whatever you want.

Honesty costs a little trust and buys an hour. An excuse costs nothing now and buys more. But the game remembers. Soon a group called "people waiting on him" appears, quotes your exact words, and shows a receipt: what you said, what was true, BUSTED.

At the end waits the Yes-Man, a smiling boss in a suit of chat bubbles. Food gives you hearts, the gym gives you damage, studying gives you more warning, and finished work forges your weapon. Each lie gives him health. Twice, the fight stops and you have to type the truth about a lie you told.

TODO: the Yes-Man is behind a link today. Say so in the form if that has not changed.

## How I built it

Next.js, TypeScript and plain canvas, with no game engine. The game was written with AI coding agents, with worker drafts through ASI:One.

A language model reads the typed replies and writes the characters' answers. OpenAI answers live, with Groq and Gemini behind it. Code keeps the log and decides trust, deadlines, score and every BUSTED verdict. If every model fails, a keyword tagger and templates take over, so the game can still be finished.

The music live today is generated in code. TODO: if the art pack is live, add the supplied boss art, film and music loop here, and the tool that made them.

## What went wrong

I sent 40 replies to the live game. The first run matched 33. In 6 of the misses the model gave the player a claim they never made, mostly "started" on an honest reply, so honest players could be punished for lying. Now only code may claim where you are or how far along you are. The same 40 then matched 40 out of 40. I used those replies to tune the fix, so this is not a score for new phrasings.

## What I learned

A model is good at reading a messy excuse. It should not be the one deciding whether you lied when a log can answer that.

## What is next

Test on new replies the fix has never seen, and measure the judge in the boss fight, which has no accuracy test yet.

TODO: move anything here that did not ship: painted boss art, intro film, danger zones, voice.

## Built with

Next.js, React, TypeScript, Canvas, Web Audio, OpenAI, Groq, Gemini, ASI:One, Vercel

## Re-check at 16:45

- [ ] Does a won day in the normal game end in the fight, or still in the meeting? Fix the two sentence version to match.
- [ ] Are the art, film, danger zones and voice live? Fix "What it does", "How I built it" and "What is next".
- [ ] Art pack tool named, and rights confirmed.
- [ ] `/api/health` still shows OpenAI, Groq and Gemini.
- [ ] The day is still about four minutes.
- [ ] Every link opens in a private window, including the video.
- [ ] No TODO left in the pasted text.

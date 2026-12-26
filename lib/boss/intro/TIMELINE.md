# Boss introduction: timeline

| Step | Picture | Sound |
|---|---|---|
| film | `/boss/film/intro.mp4` (17 s). Subtitles 7.4-9.3 and 11.6-13.0 | the film's own, plus `/voice/<id>.mp3` if present |
| forge | From the last frame's cursor (480, 247, 150 tall). Tasks fly in 0.35 s apart, the blade climbs the rarities; missed tasks flicker and die; STRENGTH / FORESIGHT sparks if earned; rarity slam; reaction shot with the boss: laugh (broken, common, rare) then his line, ending 0.2 s after it | one rising note per finished task, slam, reaction |
| title | `/boss/film/title.mp4` (2.5 s, 2 s with `short`) | the film's own |
| done | `onDone` | `audio/loop.ogg` (else `loop.wav`), looped, 5 ms fade-in |

`short` plays the title step only. Skip button, Esc, Enter or Space move one step on (keys ignored for the first 0.3 s).
A film that cannot play (also muted) or stalls for 4 s is skipped.

The loop keeps playing after the intro. The fight stops it with `stopLoop()` and restarts it with `startLoop()`
(both exported by `loop.ts` and `Intro.tsx`). `timeline.ts` still holds the easing, reactions and slam text;
`scenes.ts` (the old drawn intro) is no longer imported.

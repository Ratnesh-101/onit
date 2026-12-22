# Boss introduction: timeline

960x540 canvas. Numbers live in `timeline.ts` (`T`, `SHAKES`, `TAPS`, `cues`). Full run 19.6 s, short run 2 s.
Skip: button, Esc, Enter or Space (keys ignored for the first 0.3 s). A hidden tab pauses it.
`prefers-reduced-motion`: no shake, no rarity flash.

Easing: `easeOut` = 1-(1-k)^3, `easeIn` = k^3, `easeInOut` = cubic both ends, `backOut` = small overshoot.
Shake is `peak px, decay s`, falling linearly.

| Time (s) | Picture | Easing | Camera / light | Shake | Sound |
|---|---|---|---|---|---|
| 0.00 | Music stops. Top-down lane, "9:00 PM" | linear fade 0.25 s | static, lamp pools | - | two-note chime |
| 0.45-1.60 | 7 lamps go out, far end toward the player | hard cut | lamps are the light | - | relay clunk per lamp, falling pitch |
| 1.05 / 1.40 / 1.75 | "bzz" x3 | rise | static | 5 / 7 / 10 px, 0.22 s | three phone buzzes |
| 2.00-3.10 | Floor plan tips flat into the floor line | easeInOut | plane collapses downward | - | falling tone, air |
| 3.10-3.90 | Corridor walls stand up, one lit door | backOut | door is the only light | - | - |
| 4.00-7.00 | Player walks in silhouette, rim lit | walk easeInOut | track 420 px | - | footsteps every 0.42 s |
| 4.15-6.75 | Lie ghosts run ahead looking back, typing the real quotes; each tap writes "on it 👍" | easeOut in, easeIn flee | same | - | key tick per tap |
| 6.40-7.00 | Door swings open | easeOut | - | - | door thud at 7.00 |
| 7.00-9.00 | Chair, back turned. Typing has stopped | - | push 1.00 to 1.08, one overhead cone | - | real silence |
| 7.45 | "You're late. I already told them yes." | typed, up to 0.7 s | hold | - | low murmured voice |
| 9.00-10.20 | Chair turns: your face, smiling | easeInOut | - | - | two chair creaks |
| 9.00-11.00 | Push in on the face. Mouth is one fixed curve | easeInOut | zoom to 1.70 | - | silence |
| 11.10-13.00 | One true line (food 0, strength 0, 2+ lies, else) | typed | creep +0.06 | - | silence |
| 13.00-14.00 | He stands and keeps growing; bubbles wrap into a suit | easeInOut, bubbles easeOut | pull back to 1.00 | 6 px, 1 s | rising drone, bubble blips |
| 13.85 | One button snaps shut, ring flash | backOut | hold | 8 px, 0.2 s | snap |
| 14.00 | Phone cracks (5 + 2 per crack) | easeOut 0.25 s | cut to black, phone and cursor | 14 px, 0.35 s | glass ticks |
| 14.20-14.90 | Cursor rises out of the phone | easeOut | cursor glow is the light | - | rising sine |
| 14.50-16.70 | Finished tasks fly in by name (cursor grows); missed ones flicker, sag, die | easeIn flight 0.45 s | he waits, dimmed | - | `forgeNote(n)` per finished task; missed are silent |
| 17.00 | Rarity colour locks, "LEGENDARY: final_FINAL" slams | easeIn 0.14 s from 3x | colour flash 0.12 s | 18 px, 0.45 s | slam + fifth |
| 17.75-18.50 | Reaction. mythical: smile drops 0.22 s, "...you actually finished?"; legendary "Hm."; epic/rare "That's it?"; common/broken "HA HA HA", shoulders heave | cut | he comes into the light | - | "hm" or slow laugh; mythical silent |
| 18.50-18.60 | Black frame | cut | - | - | silence |
| 18.60 | "THE YES-MAN", rule, subtitle | easeOut 0.18 s from 1.35x | black | 22 px, 0.55 s | bass hit |
| 19.60 | `onDone` | | | | one beat after the hit; its tail rings on |

Short (2 s): 0-0.85 rarity slam and reaction, 0.85-0.95 black, 0.95 title and bass, 2.00 `onDone`.

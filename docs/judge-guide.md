# Only have 90 seconds? Do this

Use a laptop with a keyboard. If the site is slow, swap the address for https://onit-one-sigma.vercel.app.

**1. Tell a lie (about 45 seconds).** Open [the game](https://onit.auditready.studio), choose NORMAL and press Esc to skip the intro. Wait a few seconds for Prof Iyer's text. Type `Report is done sir, printing it now` and press Enter, then go back to the day. Do nothing. Soon the group chat quotes you and the receipt says BUSTED.

**2. Fight after a good day (about 25 seconds).** Open [the strong build](https://onit.auditready.studio/?boss=1&intro=0&food=2&str=2&focus=2&lies=1&weapon=mythical). Move right with D and slash with J. Jump with Space, dash with K. When the fight stops, type the truth: `I was at the cafe, not in class`. It does 8 damage.

**3. Fight after a bad day (about 15 seconds).** Open [the weak build](https://onit.auditready.studio/?boss=1&intro=0&food=0&str=0&focus=0&lies=3&weapon=broken). No food, no gym, no study, three lies. Same boss, much worse evening.

**4. Got four more minutes?** Play [the full day with the boss at the end](https://onit.auditready.studio/?yesman=1). Answer honestly, say no to the playlist, finish what you can. Watch Day stats on the right: that is what you take into the fight. You must survive until 21:00 to reach it.

## Good to know

- The replies are live, so the wording changes each time. The BUSTED verdict comes from code that logged what you really did.
- Steps 2 and 3 use sample lies. Step 4 uses your own words.
- Change the fight yourself: `/?boss=1&intro=0|1&food=0-2&str=0-2&focus=0-2&lies=0-3&weapon=mythical|legendary|epic|rare|common|broken`
- More detail, including where the AI got it wrong: [README](../README.md)

## Not live yet

- TODO: the boss as the ending of the normal game. Today it needs the links above.
- TODO: painted boss art, intro film and the Yes-Man's voice. The live fight uses simple shapes drawn in code.
- TODO: danger zones on the ground at Foresight 1 and 2. Today Foresight (shown as Focus) only makes the warning longer.

## Claims to re-check at 16:45

- [ ] Step 1 still ends in BUSTED in under a minute.
- [ ] Step 2 still reaches the truth break, and that sentence is accepted.
- [ ] Step 3 loads and is clearly harder.
- [ ] Step 4: a won day at `/?yesman=1` reaches the fight on the live site. The code does this, but no full live run was done for this guide.
- [ ] Fight keys and test link settings are unchanged.
- [ ] Each "Not live yet" line is still true. Remove what has shipped, here and in the README.
- [ ] README numbers: warning times, 360 tests, models in `/api/health`, 4 minute day.
- [ ] The backup address shows the same version.

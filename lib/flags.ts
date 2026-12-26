// One line switches a feature off.
export const FLAGS = {
  priorityArt: true, // the fight waits only for the art it needs first
  confirmEverywhere: true, // Space and Enter confirm on every screen (E is a hidden alias)
  bossVariety: true, // attack variations, new attacks, combos (never in the 90-second story)
  fairWeakBuild: true, // minimum damage floor so weak builds aren't a 340-hit slog
  honestyPays: true, // honest -4/-6 trust, +10 on completing honest tasks, 3s reply feedback, never reveal lies early
  gibberishGuard: true, // "unclear" result for gibberish/symbols/non-answers, 1 retry in story/day, short real answers never unclear
  firstMinute: true, // first run: no text until 5 s of desk work, three short hints, 25 s on the first reply
  loudReactions: true, // face pop-up after a reply, loud missed deadlines, 30-minute pulse
  claimBoard: false, // off: the panel lists only lies, so it gives away what the leak will catch
  caughtInPerson: true, // after a false place claim they may walk over and check
  lateLastText: true, // the last text lands about 19:20, not 18:15, so the evening is not empty
  PARRY_ON: true, // parry on J, SMILE bar, harder boss scaling, and new-player rules; off = unchanged fight
  BOSS_VOICE: false, // off: no /voice/* fetch, no voice captions required for play, no 404s
};

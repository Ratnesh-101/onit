// Boss-fight-scoped feature flags (lib/flags.ts is owned by another job).
export type BossFlags = {
  fairWeakBuild: boolean; // whether P.minHitDamage (1.3) floor applies
  checkpoints: boolean; // restart at last truth break passed (100%, 60%, 25% HP)
  phoneLayout: boolean; // portrait prompt & landscape touch layout
  TWO_BARS: boolean; // two health bars with a break between them; off = single bar fight (never in the story)
  ULTIMATE: boolean; // final attack "ON IT" when bar 2 reaches 0
};

export const BOSS_FLAGS: BossFlags = {
  fairWeakBuild: true,
  checkpoints: true,
  phoneLayout: true,
  TWO_BARS: false,
  ULTIMATE: false,
};

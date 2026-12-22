// Boss-fight-scoped feature flags (lib/flags.ts is owned by another job).
export type BossFlags = {
  fairWeakBuild: boolean; // whether P.minHitDamage (1.8) floor applies
  checkpoints: boolean; // restart at last truth break passed (100%, 60%, 25% HP)
  phoneLayout: boolean; // portrait prompt & landscape touch layout
};

export const BOSS_FLAGS: BossFlags = {
  fairWeakBuild: false,
  checkpoints: true,
  phoneLayout: true,
};

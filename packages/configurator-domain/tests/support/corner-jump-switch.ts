// Whether `moveColumn` writes a jump yet. Until the pair is re-sited, a corner side that passes every refusal is
// still refused `MOVE_TOWARD_CORNER`, so the tests that need an accepted jump stay skipped and the ones that judge the
// refusals expect that interim answer. The guard in `move-across-corner.adversarial.test.ts` fails with the flip to
// make if this constant and the command disagree, so the switch cannot go stale in either direction.
export const THE_JUMP_IS_WRITTEN = false as boolean;

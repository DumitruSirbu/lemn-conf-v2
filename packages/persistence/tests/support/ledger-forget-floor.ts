/**
 * The first migration that re-runs without seeding a tenant table. `0009` to `0035` insert into tenant tables naming no
 * organization, which `0055` made fail 23502, so forgetting one of them leaves a ledger the runner can never complete
 * unless the column default is restored in the same transaction (the M18 W9 plan, D5; `prepareSeedReapply`). `0036` to
 * `0055` hold no tenant DML. `migrate.test.ts` and `migration-ledger-probe.test.ts` write the same number for their own
 * arms; `ledger-forget-floor.test.ts` fails when any of them disagrees with this one.
 */
export const FIRST_SEEDLESS_VERSION = 36;

/** Throws, naming each version, when a raw forget would reach a seed file. Pure, so it runs before any connection. */
export function assertNoSeedVersionIsForgotten(
  versions: readonly number[],
): void {
  const seeded = versions.filter((version) => version < FIRST_SEEDLESS_VERSION);
  if (seeded.length > 0) {
    throw new Error(
      `forgetAppliedMigrations refuses version ${seeded.join(", ")}: a version below ${String(FIRST_SEEDLESS_VERSION)} ` +
        `re-runs a seed file that names no organization, so it must go through prepareSeedReapply`,
    );
  }
}

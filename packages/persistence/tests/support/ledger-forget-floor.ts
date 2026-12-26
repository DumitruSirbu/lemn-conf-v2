/**
 * The first migration that re-runs without seeding a tenant table. `0009` to `0035` insert into tenant tables naming no
 * organization, which `0055` made fail 23502, so forgetting one of them leaves a ledger the runner can never complete
 * unless the column default is restored in the same transaction (the M18 W9 plan, D5; `prepareSeedReapply`). `0036` to
 * `0056` hold no tenant DML. `0057` seeds two rows of `organization_settings`, each under its own organization's context
 * (`set_config('app.org_id', …, true)` before the insert), so a re-run meets the forced table with a context that passes its
 * policy and a no-op `on conflict`, and the floor stays 36. `0058`, `0059`, `0060`, `0061` and `0062` hold no tenant DML.
 * The one definition: `migrate.test.ts` and `migration-ledger-probe.test.ts` import it.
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

/**
 * Throws unless `versions` is one unbroken run ending at `lastVersion`, the highest file on disk and, the ledger being
 * complete, the highest applied. The runner refuses a ledger with a hole (`planPendingMigrations`), so `[40]` or
 * `[36, 38]` would strand every later run. Empty forgets nothing and passes. `seed-reapply.ts`
 * applies the same `isContiguousSuffix` to a seed forget.
 */
export function assertForgetIsContiguousSuffix(
  versions: readonly number[],
  lastVersion: number,
): void {
  if (versions.length > 0 && !isContiguousSuffix(versions, lastVersion)) {
    throw new Error(
      `forgetAppliedMigrations refuses versions [${versions.join(", ")}]: a forget must be every version from one ` +
        `version up to ${String(lastVersion)}, or the ledger keeps a hole and no later run is accepted`,
    );
  }
}

/** True when `versions`, de-duplicated, are every version from their lowest up to `lastVersion`; false when empty. */
export function isContiguousSuffix(
  versions: readonly number[],
  lastVersion: number,
): boolean {
  const sorted = [...new Set(versions)].sort((a, b) => a - b);
  const first = sorted[0];
  return (
    first !== undefined &&
    sorted.length === lastVersion - first + 1 &&
    sorted.every((version, index) => version === first + index)
  );
}

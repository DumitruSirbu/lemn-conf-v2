# M23: the database checks that are owed

**None of these has been run.** M23's waves W1, W2, W3 and the integration slice I were built with no database at all
(2026-12-23). They need one empty test database, `lemn_conf_m23_test`, which does not exist: creating it is the owner's
decision (parent plan Q1). Never use `lemn_conf_m18_test`, which M18's CI uses. Expected results that depend on Postgres
are inference until a line here is run and quoted.

Three variables, by name only, set in the shell of the run that needs them and never printed: `MIGRATION_DATABASE_URL`
(owner, the runner), `TEST_DATABASE_URL` (owner, the live files), `DATABASE_URL` (the application role). Quote the guard's
`reached database ... as role ...` line with every run. Commands of steps 5 and 6 run from `packages/persistence`.

## Before the test database: read-only, on every environment with published texts

List organization 2's published overrides in the newest `translation_versions` row, `ro` and `ru`, of
`submissionResult.whatsappMessageToShop`, `accountKitchens.hideBody`, `accountRegister.legal`, `brand`, and the 18 mail
keys of the W2b plan, section 8. None: go on. Any: stop, because an override that lacks `{brand}` stops applying and one
of `brand` changes the wording of Lemnaria's mail. Check that organization 2's `display_name` is exactly `Lemnaria`.
At merge time, confirm that the file texts of those keys are still the ones the listing was compared with.

## On the test database, in this order

1. **Preflight.** `select to_regclass('public.organization_settings'), to_regclass('public.platform_rate_limit_counters')`
   answers null, null. `migrate:status <label>` reads `behind`.
2. **Apply.** `pnpm --filter @lemnaria/persistence run migrate <label>`, then `migrate:status <label>`: level, version 58.
3. **Grants**, as the owner: every earlier grant section of the grants runbook in its order, then the two of the `0057`
   and `0058` section. Without the earlier ones the privilege file is red for unrelated reasons.
4. **Read-back:** step 3 of that section.
5. **Owner files** (`TEST_DATABASE_URL`):
   - `pnpm exec vitest run tests/migration-0056.live.test.ts tests/neon-organization-directory.live.test.ts`
   - `pnpm exec vitest run tests/migration-0057.live.test.ts tests/neon-organization-settings-store.live.test.ts tests/organization-settings-backup.live.test.ts`
   - `pnpm exec vitest run tests/migration-0058.live.test.ts tests/neon-platform-rate-limit-store.live.test.ts tests/platform-rate-limit-prune.live.test.ts`
   - `pnpm exec vitest run tests/no-default.live.test.ts tests/migration-0054-catalogue.live.test.ts tests/migrate.test.ts`
   - `pnpm exec vitest run tests/qa-m18-w8b-guard-drift-and-break-glass.live.test.ts tests/qa-m18-w8a-price-dashboard-job-counts.live.test.ts tests/test-organization-cleanup.live.test.ts tests/qa-m18-w7-prune-job-counts.live.test.ts tests/neon-rate-limit-totals.live.test.ts tests/delete-rate-limit-counters-for-tests.live.test.ts tests/qa-8e-rate-limit-live.adversarial.test.ts tests/neon-rate-limit-store.test.ts`
6. **Application-role files** (`DATABASE_URL` as well):
   `pnpm exec vitest run tests/application-role-privileges.test.ts tests/rls-isolation-property.application-role.test.ts tests/rls-organization-isolation.application-role.test.ts tests/no-default.application-role.test.ts`.
   The four new arms (settings privileges, platform counter privileges, the platform statements planned as the role, the
   host directory with `is_canonical`) must run and pass, not skip.
7. **Settings restore drill**, by hand from a real export file, as `docs/runbooks/design-db-restore.md` says. Then its
   "never run" mark goes.
8. **The whole e2e run** on M23's own database, no host source, the e2e flag as the suite sets it, from `apps/web`:
   `pnpm run test:e2e`. The edited
   `qa-8m-whatsapp.adversarial.e2e.spec.ts` has been edited and not run.
9. **A production build** with `TRUSTED_HOST_SOURCE=host` in that shell and the fake sender: an organization that offers
   only `ru` redirects `/ro/...`; two further organizations with their own settings and canonical host each get only their
   own mail, and Lemnaria's inbox only its own; the 401st mail of a UTC day answers `quota-spent` for both.
   W1's part, on the same build (W1 plan, section 12 step 3): a mapped host serves; set to `suspended` it answers `503`
   within 30 s, and serves again after it is set back; the first directory ask is timed against W1's D7; with the proxy
   failing open, `/ro/account/login` on a suspended host, asked as a document and with RSC headers, holds no page payload.
10. **Owner:** `maxDuration` for the digest from Vercel's documentation; one real mail from an organization's own identity,
    to see what Gmail does with the display name and Reply-To.

## What the first run may correct

Written from reading, not seen on Postgres: that each store call is its own autocommit connection (the concurrency and
deadlock tests rely on it); that the counter's upsert raises `23514` with the constraint's name; that the restore block runs
as one multi-statement query; that an empty `locales` is refused by `organization_settings_default_is_offered` first.

## Not database checks, owed as well

- W2's visual pass; `pnpm check` and `pnpm ci:local`. The mutation sweeps have run (W2b `13a410f3`, W2 and W3 `cbb730c7`);
  two census-planting mutants that need a live edit are still owed, and the early W4 sweep has run (`911d152e`).
- Everything M23 waits for, in one place: [`M23-blocked-and-owner-questions.md`](M23-blocked-and-owner-questions.md).
- **Two protections of this branch come off before M23 merges, in two places.** `3f06f390` (S0) is reverted, **and**
  `SHARED_TEST_DATABASE_NAMES` with the `lemn_conf_m18_` refusal in `packages/persistence/src/migration-target.ts` is
  removed by hand: it came with `3c602423`, so the revert leaves it in place, and with it `migrate` refuses the shared
  test databases. M18's `eb4eb104` deletes the list on its side, so the file ends as M18 has it. `ALLOWED_TEST_DATABASE_NAMES` in `test-database-url.ts` is widened back; the revert should do that, so
  check it.

W4's provisioning probes P0 to P8 are not in this list: they need the owner's role and stay with the parent plan's E3 and E7.

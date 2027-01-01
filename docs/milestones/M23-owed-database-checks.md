# M23: the database checks that are owed

**`0001` to `0060` are applied on `lemn_conf_m23_test`, and steps 1 to 6 have run there** (2026-12-23 and 2026-12-24, by
the coordinator, with the owner's direct word for this one database; PostgreSQL 18.7). Results are in the two sections
below. **Step 8 has run too.** **Still owed:** steps 7, 9 and 10. Never use `lemn_conf_m18_test`, which M18's CI
uses. `0059`'s bytes are frozen from commit `37942d45` on.

## Results of 2026-12-24 and 25, at version 60

[run] Preflight as the runbook expects (no function, no trigger, 59 and 59, no open transaction). `migrate test` at
`3fe0445c`: *"applied 0060_guard_provisioning_inserts.sql against lemn_conf_m23_test (59 already applied)"*;
`migrate:status test`: level. Read back: ten `provisioning_insert_guard` triggers, enabled, type 7; the function `security
invoker` with an empty `search_path`; no member of `app_provisioning` that inherits. **`0060`'s bytes are frozen from
`3fe0445c` on.**

[run] **82 files, 2,287 passed, 0 failed, 3 skipped after two reruns**, every live and application-role file but
`migration-0057.live` (one of its tests creates a role; it needs the owner's yes each time):

- as the provisioning role: `migration-0060` 15, `qa-m23-w4-0060` 15, `qa-m23-w4-provisioning-store` 12,
  `neon-provisioning-store` 65 and 2 skipped (they need an exact clock);
- nine application-role files and `neon-platform-rate-limit-store`: 330;
- 68 files as the owner. Two failed on the first run and pass now. `qa-m18-w1-organization-tables.adversarial` said that no
  role but the owner may insert into `organizations` or use its sequence; it now admits exactly `app_provisioning`'s
  `INSERT` and `USAGE`. `neon-catalogue-availability-store.live` (6 of 33) needs free numbers below Lemnaria's availability
  revision, which this database lacked on that run; it passed unchanged on the next. **On a new database it can fail once.**

Afterwards: organizations 1 and 2 only, no sign-up, account or host left.

## Results of 2026-12-24, at version 59

[run] Before it was applied, `0059`'s live file passed 78 of 79 in its rolled-back scratch schema (one skipped for want of
the real table). `migrate test` at `37942d45`: *"applied 0059_create_organization_signups.sql against lemn_conf_m23_test (58
already applied)"*; `migrate:status test`: level. The three grants were issued to `app_m18`. Read back: no row security, 13
checks and 16 constraints, `SELECT` on three columns, `INSERT` on nine, `UPDATE` on none.

[run] **Every file of steps 5 and 6 but `migration-0057.live` ran again: 25 files, 705 passed, 0 failed, 0 skipped.**
`migration-0059.live` 79, `application-role-privileges` 108; every other file has the count of the table below.
`migration-0057.live` was left out because one of its tests creates a role; with the owner's yes it ran after them, and
**37 of 37 passed**. No role was left behind [run]. The section *What `0059`'s live file is owed* is
met by this run, except where it names a file that did not run.

[run] **The sign-up store** (`NeonPublicSignUpStore`, unwired), 2026-12-24: `neon-public-sign-up-store.live` 16 passed, 1
skipped (it needs an exact clock, which a real database does not give); `qa-m23-w4-signup-store.live` 6 passed (competing
holds, a takeover during a confirmation, prunes at once); `neon-public-sign-up-store.application-role` 4 passed.

[run] **Step 8, the whole browser suite**, 2026-12-24 at `a4821fbd`, on a production build with no host source: **1,675
passed, 27 skipped, 0 failed, exit 0, 28 minutes**. The server connected as `app_m18`, the fixtures as the owner, the mail
sender was the fake one. The edited `qa-8m-whatsapp` spec is in it and passed. The translation-override suite: 6 passed.

## Results of 2026-12-23, at version 58

[run] `migrate:status test`: *"test (lemn_conf_m23_test) — level"*, ledger 1 to 58. `pg_default_acl` was empty, 78 grant
statements of the grants runbook were issued to `app_m18`, and the read-back matched: row security t/t and f/f, one policy,
two settings rows (Lemnaria's three flags true, organization 1's false), two organizations, no table grant to `PUBLIC`.

| Files | Passed |
| --- | --- |
| `migration-0056.live` / `neon-organization-directory.live` | 19 / 10 |
| `migration-0057.live` | **36 of 37, 1 failed** |
| `neon-organization-settings-store.live` / `organization-settings-backup.live` | 13 / 9 |
| `migration-0058.live` / `neon-platform-rate-limit-store.live` / `platform-rate-limit-prune.live` | 24 / 25 / 4 |
| `no-default.live` / `migration-0054-catalogue.live` / `migrate` | 29 / 12 / 30 |
| `migration-0051-0052-foreign-keys.live` / `qa-m18-w1-organization-tables.adversarial` | 12 / 27 |
| `qa-m18-w8b-guard-drift-and-break-glass.live` / `qa-m18-w8a-price-dashboard-job-counts.live` | 24 / 11 |
| `test-organization-cleanup.live` / `qa-m18-w7-prune-job-counts.live` | 25 / 7 |
| `neon-rate-limit-totals.live` / `delete-rate-limit-counters-for-tests.live` | 4 / 5 |
| `qa-8e-rate-limit-live.adversarial` / `neon-rate-limit-store` | 96 / 32 |
| `application-role-privileges` / `rls-isolation-property` (as `app_m18`) | 106 / 8 |
| `rls-organization-isolation` / `no-default.application-role` (as `app_m18`) | 89 / 3 |

- **The failure is in the test, not in `0057`:** it creates a role inside a transaction it rolls back and then becomes it,
  which PostgreSQL 16 and later refuse without a grant (`permission denied to set role`). The missing grant is written and
  rerun on 2026-12-24 with the owner's yes: passed. No role was left behind [run].
- `qa-m18-w1-organization-tables` first failed, because its list of indexes lacked `organization_settings_pkey`; it passed
  once the list named it. `no-default.live` first lost its connection midway (11 failed) and passed whole when run again;
  the cause of the drop is not known.
- The three `*.application-role` files need `MIGRATION_DATABASE_URL` beside `DATABASE_URL`.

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

1. **Preflight.** `select to_regclass('public.organization_settings')`, the same for `platform_rate_limit_counters` and for
   `organization_signups`, each answers null. `migrate:status <label>` reads `behind`.
2. **Apply.** `pnpm --filter @lemnaria/persistence run migrate <label>`, then `migrate:status <label>`: level, version 60.
   The run applies every file the ledger lacks through `0060`; the runner has no "up to" flag. Step 1's preflight is for a
   database that has none of them. On one that is at 59, only `0060` runs and the preflight of the runbook's `0060`
   section replaces it. Its read-back is used in both cases.
3. **Grants**, as the owner: every earlier grant section of the grants runbook in its order, then the two of the `0057`
   and `0058` section, then the three of the `0059` section, then `app_provisioning`'s own section. Without the earlier ones the privilege file is red for unrelated reasons.
4. **Read-back:** step 3 of that section.
5. **Owner files** (`TEST_DATABASE_URL`):
   - `pnpm exec vitest run tests/migration-0056.live.test.ts tests/neon-organization-directory.live.test.ts`
   - `pnpm exec vitest run tests/migration-0057.live.test.ts tests/neon-organization-settings-store.live.test.ts tests/organization-settings-backup.live.test.ts`
   - `pnpm exec vitest run tests/migration-0058.live.test.ts tests/neon-platform-rate-limit-store.live.test.ts tests/platform-rate-limit-prune.live.test.ts`
   - `pnpm exec vitest run tests/migration-0059.live.test.ts`
   - `pnpm exec vitest run tests/no-default.live.test.ts tests/migration-0054-catalogue.live.test.ts tests/migrate.test.ts`
   - `pnpm exec vitest run tests/migration-0051-0052-foreign-keys.live.test.ts tests/qa-m18-w1-organization-tables.adversarial.test.ts`:
     their catalogue lists now name `organization_signups` (a nullable `organization_id` and a plain key to `organizations`).
     `test-organization-cleanup.live.test.ts` (in the next line) also plants a consumed row of the table for each test
     organization. **Every live suite that removes test organizations now deletes from `organization_signups` first, so it
     is red against a database that lacks `0059`.**
   - `pnpm exec vitest run tests/qa-m18-w8b-guard-drift-and-break-glass.live.test.ts tests/qa-m18-w8a-price-dashboard-job-counts.live.test.ts tests/test-organization-cleanup.live.test.ts tests/qa-m18-w7-prune-job-counts.live.test.ts tests/neon-rate-limit-totals.live.test.ts tests/delete-rate-limit-counters-for-tests.live.test.ts tests/qa-8e-rate-limit-live.adversarial.test.ts tests/neon-rate-limit-store.test.ts`
6. **Application-role files** (`DATABASE_URL` as well):
   `pnpm exec vitest run tests/application-role-privileges.test.ts tests/rls-isolation-property.application-role.test.ts tests/rls-organization-isolation.application-role.test.ts tests/no-default.application-role.test.ts`.
   The six new arms (settings privileges, platform counter privileges, sign-up table privileges, the platform statements
   planned as the role, the sign-up form's statements planned as the role, the host directory with `is_canonical`) must
   run and pass, not skip.
   **As the provisioning role** (`PROVISIONING_DATABASE_URL` as well): 
   `pnpm exec vitest run tests/migration-0060.provisioning-role.live.test.ts tests/qa-m23-w4-0060.provisioning-role.live.test.ts tests/qa-m23-w4-provisioning-store.provisioning-role.live.test.ts`, then on its own
   `pnpm exec vitest run tests/neon-provisioning-store.provisioning-role.live.test.ts` (probes P6 to P8; its contract
   prunes every expired sign-up in the table).
7. **Settings restore drill**, by hand from a real export file on a copy, as `docs/runbooks/design-db-restore.md` says. The
   step itself passes on `lemn_conf_m23_test` (`organization-settings-backup.live.test.ts`, 9 passed, 2026-12-26). **Owner:**
   the drill needs an export from production's Blob store and a new throwaway database.
8. **The whole e2e run** on M23's own database, no host source, the e2e flag as the suite sets it, from `apps/web`:
   `pnpm run test:e2e`. The edited
   `qa-8m-whatsapp.adversarial.e2e.spec.ts` ran in it and passed.
9. **Done 2026-12-26** at `83bd19f4` (an agent's run, [its result below](#the-two-organization-run-2026-12-26)). **A production build** with `TRUSTED_HOST_SOURCE=host` in that shell and the fake sender: an organization that offers
   only `ru` redirects `/ro/...`; two further organizations with their own settings and canonical host each get only their
   own mail, and Lemnaria's inbox only its own; the 401st mail of a UTC day answers `quota-spent` for both.
   W1's part, on the same build (W1 plan, section 12 step 3): a mapped host serves; set to `suspended` it answers `503`
   within 30 s, and serves again after it is set back; the first directory ask is timed against W1's D7; with the proxy
   failing open, `/ro/account/login` on a suspended host, asked as a document and with RSC headers, holds no page payload.
10. **Owner:** `maxDuration` for the digest from Vercel's documentation; one real mail from an organization's own identity,
    to see what Gmail does with the display name and Reply-To.

## What `0059`'s live file is owed, which only a database shows

Written from reading, not seen on Postgres, and each is a line of `migration-0059.live.test.ts` that must be seen to pass:

- That every case there breaks one check and is reported under that check's name. PostgreSQL fires a table's checks in the
  alphabetical order of their names, so a row that breaks two is reported under the first. Two cases are not alone, and
  say so: an empty list of languages also breaks `organization_signups_default_is_offered` and is reported under it; a
  malformed default language is implied by the other two language checks, so with every check in place it is reported
  under its own (`organization_signups_default_locale_shape` sorts first), with the languages check beside it, and its own
  check is then shown alone with those two dropped inside the rolled-back transaction.
- That the table, unlike `organization_settings`, refuses a language named twice (`organization_signups_locales_are_distinct`,
  seven comparisons of a position with the later ones up to the eighth), takes eight different ones, and that a range of
  positions past the end of a shorter list is empty and matches nothing (the slices of a one- and a two-language list pass).
  Also that a list whose lower bound is not 1 (`[0:1]={ro,ru}`, `[2:3]={ro,ru}`) is refused by it while
  `organization_settings` accepts it, and that an empty list is left to `organization_signups_locales_shape`.
- That lengths count characters (120 and 254 four-byte characters accepted, one more refused), that a trailing newline is no
  part of a slug or a token hash, that a row expiring at this instant is expired, and that the prune takes a
  consumed row at exactly 168 hours and keeps one at 167.
- That `public.organization_signups.organization_id` is a nullable bigint with no default (the catalogue tests set the
  table aside by name and read nothing of it).
- That the two-way check refuses each of the nine half-consumed or address-keeping rows, and accepts the two whole shapes,
  and that the real consume statement meets it.
- That the foreign key is a plain one (no action on delete and on update), that a consume naming a missing organization
  fails whole, and that an organization with a consumed sign-up row cannot be deleted until that row is.
- That the partial index refuses a second unconsumed row of a slug, lets consumed rows stand beside it, and still holds the
  name of an expired row; and that the store's own hold statements free the name (delete, then insert) and leave a live row
  alone.
- That the prune deletes an expired unconsumed row and a consumed row past its hours, and no live row.
- That the three grants are enough for the form's real statements: the hold's delete and insert, the name's check and the
  prune, planned as the role (the second privilege arm).
- That `application-role-privileges.test.ts` finds exactly `DELETE` at table level, `INSERT` on the nine columns and
  `SELECT` on `slug`, `expires_at` and `consumed_at`, once the owner has issued the three grants of the runbook section.

## What the first run may correct

Written from reading, not seen on Postgres: that each store call is its own autocommit connection (the concurrency and
deadlock tests rely on it); that the counter's upsert raises `23514` with the constraint's name; that the restore block runs
as one multi-statement query; that an empty `locales` is refused by `organization_settings_default_is_offered` first.

## The two-organization run, 2026-12-26

By a QA agent on `lemn_conf_m23_test`, production build of `83bd19f4`, `TRUSTED_HOST_SOURCE=host`, mail caught by a local
SMTP double behind the real Gmail adapter (the fake sender cannot be read from a production build). Its own rows removed,
0 left; organization 1 identical before and after.

- **Hosts:** own name, languages and phone rule each; the `ru`-only one redirects `/ro/...`; an untaken one-label host `404`.
  The bare apex and deeper hosts answer the fallback, as `admissionForHost` says: owner question Q-H-1.
- **Data:** designs, share links, sessions, requests and verify links of one are refused on the others, by address and by
  replayed cookie, each with a positive control.
- **Mail:** six messages, each to its own recipient under its own name. The 400th of the day went out; the next one was
  `quota-spent` for both organizations.
- **Suspended:** `503` after 25.1 s; serving again after 29.4 to 30.8 s (the bound is the 30 s snapshot, so a poll can see
  slightly more). Failing open, the login document (`500`) and the RSC answer (`200`,
  an error payload) hold no page content.
- **D7:** first ask 159 ms on a warm database. With a slowed ask a page answered after 10.3 s, not 5; fixed the
  same day (5.3 s) and the separation checks repeated. A page that fails still takes 10.4 s: backlog 425.
- **Not covered:** the digest job, a cold database, a real mail.

## Not database checks, owed as well

- W2's visual pass ran on Lemnaria's settings only (2026-12-26, 390, 360 and 1280 px, `ro` and `ru`: no defect of M23); not
  seen: the staff panel and signed-in account pages, a comparison with the mockups. Two test organizations, one without a
  phone and one with `ru` alone, were seen at 390 and 1280 px the same day: right name, no phone or call link where there
  is none, only the offered language, no "Lemnaria". `pnpm check` and `pnpm ci:local`. The mutation sweeps have run (W2b `13a410f3`, W2 and W3 `cbb730c7`);
  two census-planting mutants that need a live edit are still owed, and the early W4 sweep has run (`911d152e`).
- Everything M23 waits for, in one place: [`M23-blocked-and-owner-questions.md`](M23-blocked-and-owner-questions.md).
- **Done 2026-12-26, when the branch took `main`; what follows is the instruction as written. Two protections of this branch come off before M23 merges, in two places.** `3f06f390` (S0) is reverted, **and**
  `SHARED_TEST_DATABASE_NAMES` with the `lemn_conf_m18_` refusal in `packages/persistence/src/migration-target.ts` is
  removed by hand: it came with `3c602423`, so the revert leaves it in place, and with it `migrate` refuses the shared
  test databases. M18's `eb4eb104` deletes the list on its side, so the file ends as M18 has it. `ALLOWED_TEST_DATABASE_NAMES` in `test-database-url.ts` is widened back; the revert should do that, so
  check it.

W4's probes P0 to P5 passed on 2026-12-24 ([report](../research/2026-12-platform/m23-w0/REPORT.md)); P6 to P8 are step 6's two provisioning files.

## Owed by M20 wave W4, slice S1 (added 2026-12-31; one file has run, the application-role file has not)

`0063` adds two columns to `organization_settings`. Both files are under `packages/persistence/`, and both skip without
their connections. Only the application-role file needs the owner to name a database. CI runs
`migration-0063.live.test.ts` automatically on the pull request, after it has migrated `0063`; running it once on a
listed test database before the pull request opens is still advisable.

- `tests/migration-0063.live.test.ts`: as the owner of a listed test database (`TEST_DATABASE_URL`). It applies `0036`,
  `0057` and `0063` in a scratch schema it rolls back, so the database need not hold `0063`.
  **Run once, 2026-12-31**, on `lemn_conf_m23_test` with the owner's yes, at commit `aacb0468`: 26 of 26 passed
  [reported by the caller; not re-run by the scribe]. Scratch schema, rolled back; `0063` was not applied to that
  database. A temporary allowlist line was added for the run, removed afterwards and not committed.
- `tests/organization-settings-update.application-role.test.ts`: needs `0063` and its column grant, with `DATABASE_URL`
  and `MIGRATION_DATABASE_URL`. **Not run.** The privilege test with `DATABASE_URL` has not run either.

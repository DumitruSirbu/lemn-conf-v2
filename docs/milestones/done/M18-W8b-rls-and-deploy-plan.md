# M18 W8b — Policies, break-glass and the deploy blocker (wave plan)

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

> **STATUS (updated 2026-12-15, W8b close): IMPLEMENTED, QA'd and REVIEWED (logic, clean-code, security: no blockers), NOT
> MERGED; branch `m18-w8b-rls`, HEAD `e7f93f79`.** The close is §16; the rulings after Q7 are in §13; D5, D8, D10 and R1.4
> carry dated amendments below their rows (§5 end). The paragraph below is the planning-day banner, kept as written.
>
> **Planned 2026-12-15, nothing built.** Wave plan for M18 wave W8b (`docs/WORKFLOW.md` step 1). The coordinator's
> rulings on Q1–Q7 (2026-12-15) are recorded in §13 and already folded into the D-rows, criteria and slices. The
> parent plan is [`M18-multi-tenant-foundation.md`](M18-multi-tenant-foundation.md). The sections used are:
> - §5.1, row `0054`;
> - §5.4, the deploy order and its 2026-12-15 amendment;
> - §6, the W8b row and *ADR amendments owed* (W8b → 0008);
> - §7, W8-2 to W8-5 and the milestone-wide M-rows;
> - §8, *W8a–W9*.
>
> The W8a hand-offs come from [`M18-W8a-contract-plan.md`](M18-W8a-contract-plan.md): D1, D8, D9, §5.1, §5.2 and
> §15. Governing records: ADR 0197 (d2, d5, d7, d8, d9, d11, d12, and the W0 note), ADR 0096 d5, ADR 0008, ADR 0042 d4,
> ADR 0006 and ADR 0151.
>
> Branch `m18-w8b-rls`, base `ee0ca75e` (= `m18-multi-tenant-foundation`), plus `f8d9066a` (W8b-0, the allowlist,
> **revert at W8b's merge**). **Tier: Full + security reviewer** (persistence, row security, the deploy pipeline,
> customer data). The parent plan wins wherever this file disagrees with it. A disagreement found while working goes back
> to the architect; it is not re-decided in place. §15 lists the places where this plan departs from a record, each
> with a quote.

**Evidence tiers.**
- **[src]**: read by the architect at `ee0ca75e`/`f8d9066a` on 2026-12-15, with file and line.
- **[doc]**: quoted from a named document.
- **[coord]**: measured by the coordinator session on 2026-12-15 with read-only probes and relayed to the architect. The
  architect did not re-run it.
- **[pg-live]**: a PostgreSQL behaviour the coordinator measured on `lemn_conf_m18_w8a` on 2026-12-15, on a temporary
  table, with nothing persisted.
- **[pg]**: the PostgreSQL 18 manual, `CREATE POLICY`, as quoted in the coordinator's brief. The architect did not
  re-fetch the page.
- **[inf]**: the architect's reasoning, stated with what would falsify it.

## 1. Goal

Turn on the backstop layer of ADR 0197 decision 2 on every one of the 27 tenant tables: row security enabled and forced,
and exactly one policy, `organization_isolation`. This is one **attended** migration, `0054`. Prove it as the
application role, the only role whose results count (§3.1).

The wave also ships the deploy-time machinery that lets M18 ship:
- the pipeline refuses a **pending** attended file and runs normally once the owner has applied it (option (c), the M18
  deploy blocker);
- the runbook for the merge-time order of §5.4;
- the break-glass runbook, drilled and timed;
- the restore scripts made correct under forced row security.

**Nothing Lemnaria's users see changes.** M18 code already sends the organization in every statement and sets
`app.org_id` in every scoped transaction (ADR 0197 d7). The policy is a second layer under that.

## 2. Scope

**In.**
- `0054_enable_row_level_security.sql` (§4) and its offline text test; it is appended to the attended list.
- Option (c) (§6): the attended list becomes one exported `src` constant; the static screen checks files against it;
  a new CLI does the pending check against the ledger; `deploy.yml` runs it before `Migrate`.
- The live proofs on `lemn_conf_m18_w8a`:
  - W8-2 (catalogue);
  - W8-4 (privileges);
  - the app-role isolation file;
  - the ON CONFLICT cases (D5);
  - the existing live suites as regression evidence.
- `docs/runbooks/m18-deploy-order.md` (new): §5.4 steps 0–5, W8-3's pre-checks, W8a §5.2's five rows, the pre-flight by
  path plus the identity row.
- `docs/runbooks/m18-break-glass.md` (new): procedures (a) and (b).
- `docs/runbooks/design-db-restore.md`: the restore scripts set the context, and the position-index prose is corrected
  (D12).
- The drill W8-5 on `lemn_conf_m18_w8a` (Q2), timed.

**Out (named so nobody builds them here).**
- `0055` and the drill's repetition after it. W9-1's property suite (fast-check, random pairs, random operation orders):
  S3's app-role file is a fixed-example proof and W9-1 extends it. W9-3's CI catalogue check on every push. W9-4's
  static check over later migrations. W9-5's web host-swap tests.
- Any grant, any new role, any `BYPASSRLS` role (parent §2 *Out*). An endpoint that reports the deployed commit (D14).
- Applying anything to `lemn_conf_m18_test`, `lemn_conf_m18_dev`, preview or production. The coordinator applies to
  `m18_test` and runs its drill at the merge (Q2). Preview and production belong to the owner, under §5.4.
- Any change to `apps/web/src`. Any change to a store's error mapping (D5 records the consequence; it changes no code).
- `docs/runbooks/m18-contract-preflight.sql` and `m18-test-preflight-remediation.sql`. Both are W8a's and both are
  frozen here (D8).

**Must not happen.**
- **A live run from this checkout that reaches `lemn_conf_m18_test`.** That database is still in
  `ALLOWED_TEST_DATABASE_NAMES` [src: `test-database-url.ts:20-30`]. Every live file calls `runMigrations` in
  `beforeAll`, so one such run applies `0054` there (its ledger is at 53 [coord]; §15 item 11) and breaks every
  branch not rebased (W8a §2). Every report
  quotes the guard line naming the database its runs reached.
- **Any push by W8b.** As in W8a (its Q7 ruling): `.githooks/pre-push` runs the live suites wherever the env points.
- **An owner-run result cited as evidence of row security** (D4). That covers a green live suite, a pre-flight count, a
  restore, or an e2e run as the owner.
- A check whose table list is read from the migration it checks, or from the catalogue it is compared with (parent §8).
- **A break-glass that leaves one table forced or enabled** (parent §8). A re-enable that leaves one table unforced.
- **A test that counts a missing-grant refusal as a row-security refusal.** Both answer 42501, so every row-security
  refusal also asserts the message names row-level security (W8b-6).
- A test organization with id 2, or a write into organization 2 outside an existing Lemnaria arm (ADR 0151).
- An agent touching preview or production, or recording S0.1 as met (Q4).
- A printed connection string or secret, and a resource removed or overwritten.

## 3. Facts the wave rests on

### 3.1 The owner bypasses row security; only `app_m18` exercises it [coord] (load-bearing)

| Role @ database | `rolsuper` | `rolbypassrls` | `rolcreaterole` | Member of | Owns |
| --- | --- | --- | --- | --- | --- |
| `staging-boss` @ `lemn_conf_m18_test`, `lemn_conf_m18_w8a` | false | **true** | true | `neon_superuser`, `app_m18` | all 30 `public` tables |
| `app_m18` @ both | false | false | — | — | — |

Ledger maximum on both databases: 53.

Consequences:
- `FORCE` binds a table owner that does not bypass row security (ADR 0197 d8, quoting report 01). The staging owner is
  exempt **only** because it holds `BYPASSRLS`. It follows that the live suites, e2e in test mode, the pre-flight, the
  restore scripts and every owner read-back prove **nothing** about the policy. Only `app_m18` runs do.
- W8-4 is therefore load-bearing. Today the privilege test checks only `rolsuper`, `rolcreatedb` and `rolcreaterole`
  [src: `application-role-privileges.test.ts:1411-1424`]. W8b adds `rolbypassrls`, ownership and schema scope (W8b-7).
- Preview's and production's owner and application roles are **not measured** (ADR 0197 W0 note: *"Preview and
  production … are owner-run and not measured"*). Whether production's migration role bypasses row security decides
  two things: whether a later migration's DML sees every organization's rows (I2), and whether the restore scripts and
  the pre-flight read every row there. Hence D11, the identity row (D8) and Q4.

### 3.2 The tenant table inventory: 27 [src]

These are the tables of `0051_organization_foreign_keys.sql`'s `<table>_organization_id_fkey` adds (lines 11–198), in
that file's order:

- **Designs:** `designs`, `design_share_links`, `design_thumbnails`, `design_notes`, `design_request_states`,
  `design_staff_seen`, `design_price_notices`.
- **Accounts:** `accounts`, `account_sessions`, `account_email_tokens`.
- **Contact and staff:** `contact_submissions`, `contact_submission_views`, `staff_audit_events`,
  `staff_change_digest_rounds`, `staff_change_digest_entries`.
- **Price dashboard:** `price_book_versions`, `price_book_draft`, `catalogue_availability_head`,
  `catalogue_availability_changes`, `kitchen_defaults`.
- **Presets and translations:** `presets`, `preset_working_copies`, `translation_versions`, `translation_draft`.
- **Telemetry:** `rate_limit_counters`, `csp_reports`, `csp_report_cursor`.

The same 27 are hand-written, by family, in `tests/support/tenant-tables.ts` (`TENANT_TABLES`), with `PLATFORM_TABLES` =
`organizations`, `organization_domains` and `schema_migrations` [src]. 27 + 3 = 30, which equals the owner's 30 tables
in §3.1 [coord].

`organization_domains` has an `organization_id` column but is a platform table: it is read before any organization is
known (ADR 0197 d9). It is the one named exclusion in Q7's catalogue rule.

### 3.3 The policy's normalized text [pg-live]

Measured as `staging-boss` on `lemn_conf_m18_w8a`, for `organization_isolation`, from `pg_policies`:
- `cmd` is `ALL`;
- `roles` is `{public}`;
- `permissive` is `PERMISSIVE`;
- `qual` and `with_check` are both exactly:

```
(organization_id = ( SELECT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::bigint AS "nullif"))
```

The source text written in the migration is the parent's §5.1:

```
organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint)
```

The `nullif` is load-bearing: without it an empty setting fails with 22P02 (ADR 0197 W0 note, S0.3 [doc]).

### 3.4 `INSERT … ON CONFLICT DO UPDATE` under a policy errors; it does not skip [pg]

From the PostgreSQL 18 `CREATE POLICY` page [pg]:
- If the existing row fails the UPDATE `USING` expression, an error is thrown. The update path is never silently
  avoided.
- When there is an arbiter, rows proposed for insertion are also checked against the SELECT policies, again with an
  error rather than a skip.

The guarded upserts that a cross-organization conflict reaches [src: `git grep excluded.organization_id`]:
- `design-thumbnail-statements.ts:50`;
- `kitchen-change-statements.ts:97`;
- `price-notice-statements.ts:117`;
- `rate-limit-statements.ts:39`;
- `staff-kitchen-actions-statements.ts:167`.

`ON CONFLICT DO NOTHING` under a policy was **not** quoted, so its behaviour is [inf] until measured (W8b-9).

### 3.5 The executor answers `unavailable` for every 42501 [src]

`scoped-executor.ts:264` maps 42501 (missing grant, `neon-row-guards.ts:4`) and 42P01 (missing table) to the failure
`unavailable` (the type at `:86-90`), through `isMissingGrantOrTable` (`neon-row-guards.ts:17`). A row-security refusal is SQLSTATE 42501 too. So under `0054` a
policy refusal reaches a store as `ScopedExecutorError` `unavailable`, the same answer as a missing grant [inf].

That is falsified if W8b-9's measured `failure` differs. The SQLSTATE alone cannot tell the two apart. The message can,
but ADR 0146 keeps only the SQLSTATE.

### 3.6 Who opens a connection [src]

Every `neon(`, `openDatabase(` and `openApplicationDatabase(` site in `packages/persistence/src` and `apps/web/src`
(`git grep`, 2026-12-15) is one of:
- `scoped-executor.ts:228`;
- `job-scoped-executor.ts:55`;
- `neon-organization-directory.ts:126,128` (platform tables only);
- `migrate-status.ts:83`;
- `open-database.ts:65`, via `open-application-database.ts:15-16`;
- `test-database-url.ts:101,163`.

The `*-for-tests.ts` helpers use the owner's test URL, which bypasses row security. The census is pinned by
`connection-opening-census.test.ts`. S2's CLI therefore reuses `readDeployedSchema` (`migrate-status.ts:79`) and adds
no opening site (D7).

### 3.7 The pipeline today [src]

- `deploy.yml` is manual-only and inert until the owner acts (`:10-14`). It runs these steps in order:
  1. the placeholder gate;
  2. the credential assertion;
  3. `migrate:unattended-check` (`:109-110`);
  4. `migrate:status` before, `continue-on-error`;
  5. `Migrate`;
  6. `migrate:status` as the gate;
  7. the deploy hook.
- The screen's CLI calls `unattendedMigrationRefusals(readMigrationFiles())` over **every** file and exits 1 on any
  refusal (`migration-safety.ts:647-656`). So from `0048` on, every run stops (W8a D1, consequence).
- `ATTENDED_MIGRATIONS` lives only in `tests/migration-safety.test.ts:20-27` (six names).
- `apps/web/tests/shop/qa-8m2-launch-gate.adversarial.test.ts:256` reads `deploy.yml` to pin that the placeholder gate
  runs before any database is opened. The new step must come after it.

### 3.8 What the tests pin in `design-db-restore.md` [src]

| Test | What it extracts or pins |
| --- | --- |
| `support/runbook-file-refusal.ts` | The `// begin file-refusal` … `// end file-refusal` block, evaluated. Each script is located by its first line, `// restore-designs-from-backup.mts` or `// restore-presets-from-backup.mts` |
| `design-restore-file-refusal.test.ts:124-135` | The order of `fileRefusalOf(rows, organization)` < `process.env["RESTORE_DATABASE_URL"]` < `neon(connectionUrl)` < `insert into designs` |
| `preset-restore-file-refusal.test.ts:115-129` | The same order in the presets script, plus the two scripts' refusal blocks byte-equal |
| `qa-m18-w7-runbook-preset-insert.test.ts` | `class PresetOfAnotherOrganizationError` and `async function insertPreset(`, evaluated against a recording `sql` **tag with no `.transaction`**. `templateAfter(script, "const inserted")` (pattern `const inserted = await sql\``) and `const holder = await sql\`…\`` must equal the live round trip's transcription |
| `neon-preset-order.adversarial.live.test.ts:740-760` | The text after `"const inserted = await sql\`"` inside `## Restoring the \`presets\` table`, with every `${…}` expression known by name |
| `qa-m18-w7-presets-restore-round-trip.live.test.ts` | A transcription of the presets insert and the holder lookup |
| `backup-restore-round-trip.adversarial.test.ts:11-112` | A copy of the designs restore statement |
| `preset-row-source.statements.test.ts:206-208` | `POSITION_INDEXES.includes(failure.constraint ?? "")` and the literal `"presets_sort_position_unique"` |
| `design-row-source.statements.test.ts`, `presets-delete-grant-runbook.test.ts`, `qa-m13-w6a-grant-state-and-runbook…`, apps/web `backup-designs.test.ts`, `qa-m13-w5b-backup-restore-round-trip…` | Read the runbook too. S4a's implementer greps each one for what it extracts before editing, and lists them |

## 4. `0054_enable_row_level_security.sql`

The header comment says: ADR 0197 d2 and d11; attended (ADR 0096 d5); frozen once applied anywhere. The body, per
tenant table, in §3.2's order, is three statements:

```sql
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'designs'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: designs holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'designs'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) = '<§3.3 text, single quotes doubled>'
                 and pg_get_expr(polwithcheck, polrelid) = '<§3.3 text, single quotes doubled>') then
    drop policy if exists organization_isolation on designs;
    create policy organization_isolation on designs as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table designs enable row level security;
alter table designs force row level security;
```

- Inside the literal, the §3.3 text has its single quotes doubled:
  `'(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'`.
- `polroles = '{0}'` is `to public`.
- `pg_get_expr(polqual, polrelid)` is what `pg_policies.qual` shows [inf]. That is falsified if S3's apply re-creates the
  policy on a re-run, which W8b-4 detects as a changed policy oid.
- `enable` and `force` are idempotent in PostgreSQL.
- No `schema`, `function`, `grant`, `security definer` or DML (parent §5.1, review M2).

## 5. Decisions (all dated 2026-12-15)

| # | Decision | Alternatives rejected | Why |
| --- | --- | --- | --- |
| **D1** | **One policy per table, `organization_isolation` (Q7), `as permissive for all to public`. `using` and `with check` are the parent's inline expression** (§4). The literal table list is §3.2's 27, in `0051`'s order | (a) A loop over an array with `format('%I')`. Rejected: the expression becomes a string inside `format`, so the text test, W9-4's static check and a reviewer would all read a template instead of SQL. (b) `to app_m18`. Rejected: the role differs per environment (`app_designs` on preview and production), and `public` binds every non-bypass role, a future one included | ADR 0197 d2 as written. One literal statement per table can be compared exactly |
| **D2** | **Re-runnable and drift-proof (Q7).** A drifted `organization_isolation` is dropped and re-created. A policy of any other name on a listed table aborts the file (`raise exception`), which enforces W8-2's "exactly one" at apply time. The comparison text is §3.3's measured form [pg-live]. The proof is W8b-4's sabotage | (a) Guard on `polname` + `polrelid` only (the brief's first form). Rejected: a policy altered to `using (true)` survives every reapply. (b) An unconditional `drop policy if exists` + `create`. Rejected on the coordinator's ruling that the guard compares text; it also re-creates 27 policies on every `migrate.test.ts` reapply. (c) Dropping unknown policies. Rejected: a migration does not delete what it did not create | `migrate.test.ts` forgets and re-applies every file (ADR 0042 d4, W8a D3). If PostgreSQL ever deparses differently, the guard mismatches and re-creates an identical policy, which is harmless. A false *match* would need equal text, so it cannot happen. **Consequence:** P2, if it adds a policy (a super-admin path), amends this guard and W8-2 |
| **D3** | **The list is literal, and three independent sources must agree:** the migration's 27; `TENANT_TABLES` (hand-written test support); `0051`'s organization foreign keys. The live catalogue is a fourth source, compared with the list both ways. `organizations`, `organization_domains` and `schema_migrations` are excluded (ADR 0197 d9). Every `public` table with an `organization_id` column is in the list, except `organization_domains` (Q7) | Read the list from the catalogue at apply time. Rejected: a table created later without `organization_id` would silently stay unprotected, and the check would agree with itself | Parent §8: a check whose list and catalogue come from one source cannot fail |
| **D4** | **No owner-run result is evidence about row security** (§3.1, Q-ruling *Load-bearing finding*). Every RLS criterion names `app_m18` (wrapper mode `w8a-app`). Every owner run is labelled *regression evidence*. S3 includes an **owner control arm**: the owner with no context sees B's planted rows. That makes the bypass a tested fact, not a stated one | Treat the green owner suites as coverage. Rejected: they pass identically with or without `0054` | ADR 0197 d8 and d12 say so in principle; §3.1 measures it |
| **D5** | **ON CONFLICT under the policy answers an error, not 0 rows (§3.4). Accepted; no code change in W8b.** For the five guarded upserts, a conflict on a row of another organization now errors 42501. §3.5 makes the store's answer `ScopedExecutorError` `unavailable`, not the former 0-rows answer [inf until W8b-9].<br>**Odds.** A random 21-character id collision across organizations is negligible. `designs.id` is a global primary key, so a design-keyed row (thumbnail, staff seen, request state, price notice) collides across organizations only when **a caller supplies another organization's known id**. The rate-limit key digests the organization (W1b), so a collision there needs a digest collision.<br>**So the reachable case is a foreign id the primary layer failed to reject.** Under the policy it becomes a fail-closed error (500-class) instead of a not-found [inf] | (a) Map an RLS 42501 to its own failure kind. Rejected for W8b: it needs driver message text, which ADR 0146 forbids, and it changes store contracts outside this wave's scope. (b) Pre-check existence under the context before each upsert. Rejected: it is an extra round trip on hot paths to soften an answer that only fires when the primary layer is already wrong | The backstop firing **means** the primary layer leaked. Failing closed and loudly is the intended answer. QA measures each site (W8b-9). A route-level answer that changes for a *legitimate* input goes back to planning as a contract gap |
| **D6** | **The attended list becomes one exported `src` constant** (`ATTENDED_MIGRATIONS` in a new `packages/persistence/src/attended-migrations.ts`). The CLI and the tests import it. `0054` is its seventh entry | Keep it in the test (W8a D1). Rejected: the pipeline now needs it (option (c)) | One reviewed list. The screen's refusals are still compared with it in both directions, so the screen and the list stay independent |
| **D7** | **Option (c)'s pending half is a new CLI, `migrate:attended-pending-check <environment>`**, in `src/attended-pending-check.ts`.<br>• It reuses `readDeclaredEnvironment`, the `MIGRATION_DATABASE_URL` requirement, `assertDeclaredEnvironmentReaches`, `readDeployedSchema` (ledger only; no new opening site, §3.6) and `planPendingMigrations`.<br>• The decision is a pure function (files, applied, attended) → refusals.<br>• An absent ledger means every file is pending.<br>• A `planPendingMigrations` throw is exit 1 and never a pass.<br>• It runs in `deploy.yml` after *Read the schema back before migrating* and before *Migrate*, with no `continue-on-error` | (a) Fold it into `migrate:status`. Rejected: that command is the gate after `Migrate` and must stay a read-back. (b) Fold it into `migrate.ts`. Rejected: the runner is also the owner's hand tool, and it must apply attended files | W8a §5.1 (c), as specified there. The refusal names each pending attended file, `docs/runbooks/m18-deploy-order.md` and ADR 0096 d5.<br>**Consequence, recorded:** at §5.4 step 2 the ledger is at `0047` and `0048`–`0054` are pending and attended, so a `deploy.yml` run from the merge commit refuses before `Migrate`. The pipeline therefore cannot be the step-2 deploy path. That is harmless today: the hook is absent and Vercel's Git integration deploys on merge [src: `deploy.yml:10-14`, `:136-156`]. If the owner activates the hook before M18 ships (ADR 0096 d2), M18 has no pipeline path that deploys its code ahead of its contract. §7.1 step 2 says so; risk row and Q8 |
| **D8** | **The pre-flight is referenced by path, never pasted.** The deploy runbook tells the owner to open `docs/runbooks/m18-contract-preflight.sql` at the merge commit. It adds an **identity row** run first in the same SQL editor session:<br>`select current_user, r.rolbypassrls, (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relrowsecurity) as tables_with_row_security from pg_roles r where r.rolname = current_user`<br>**The pre-flight's answer counts only if `rolbypassrls` is true or `tables_with_row_security` is 0.** The `.sql` file is not edited | Paste the file into the runbook. Rejected: two copies drift, and `m18-contract-preflight-text.test.ts` pins only one. Add the row as a third statement in the file. Rejected: W8a-9 pins *"two statements"* | Before `0054` any role with `SELECT` sees every row. After it, only a bypassing role does. The row makes a 0-violation answer from the wrong role visibly invalid instead of quietly clean |
| **D9** | **Break-glass (a), deliberate cross-organization work.**<br>• Within one organization: work inside that organization's context, an explicit `begin`, then `set_config('app.org_id', '<id>', true)` (ADR 0197 d5's first path).<br>• Only across organizations: the owner, after the identity row shows `rolbypassrls` true. If it is false, stop: the owner is bound by `FORCE`.<br>• Every session is one explicit transaction whose first statement is `set local application_name = 'break-glass:<ticket>'`. `set local` takes effect only inside a transaction (Q5).<br>• The audit trail is a dated entry appended to the runbook's *Record* section and committed. It holds the ticket, date, operator, reason and the statements only: no row data, no personal data, no URL, and literal ids only where they are not personal data (Q5).<br>• `staff_audit_events` is a tenant table, so it is not used | (a) `staff_audit_events`. Rejected: it is tenant data, and a cross-organization act has no single owner organization. (b) A new `BYPASSRLS` role. Rejected: parent §2 *Out* and ADR 0197 d5 (P2) | ADR 0197 d5 permits acting inside a named organization's context. Cross-organization work by the **existing** owner creates no role. §15 item 9 records the tension |
| **D10** | **Break-glass (b), the emergency disable, generated from the catalogue at run time (Q5).**<br>• A `select` lists every `public` table with `relrowsecurity` or `relforcerowsecurity`, together with whether it has an `organization_id` column. **STOP** if that set differs from `0054`'s literal list, in either direction.<br>• Otherwise it emits, per table: `alter table t no force row level security; alter table t disable row level security;` and **after `0055` only** `alter table t alter column organization_id set default 2;`.<br>• The emitted text is run in one transaction, timed.<br>• Policies are **left in place**; disabled, they are inert.<br>• **Re-enable** is the owner executing `0054`'s **file text** directly, in one transaction. The ledger already holds 54, so the runner would apply nothing; the ledger and the file are untouched (ADR 0042: no edit, no checksum change). D2's guard makes the policy half a no-op. After `0055`, re-enable also executes `0055`'s text | Disable by dropping the policies. Rejected: re-enable would then depend on re-creating 27 policies under pressure, and a forgotten one would stay open. A hand-written table list. Rejected: it can miss a table added later | Parent W8-5 and §5.4: disabling returns M18 to application scoping alone, the layer F-1 proved. `set default 2` is meaningful only once W9 drops the default, so the runbook has a *before `0055`* and an *after `0055`* form |
| **D11** | **The restore scripts set the context in the same transaction as each tenant statement.** Each is `sql.transaction([sql\`select set_config('app.org_id', ${organization}, true)\`, <statement>])`. This covers the designs insert, the presets insert and the presets **holder lookup**. A separate `await sql\`select set_config…\`` is its own HTTP transaction and scopes nothing (ADR 0197 W0 note, S0.2).<br>• `drill-counts.mts` deliberately counts **across** organizations, so it gets the identity check instead. It prints `current_user` and `rolbypassrls` and refuses when the role does not bypass while any tenant table has row security.<br>• The two export scripts already read through `openJobScopedExecutor` [src], which sets and checks the context, so they are unchanged | Leave the scripts as they are, because the staging owner bypasses. Rejected: production's owner is unmeasured (§3.1). Without context, a non-bypass role's restore fails every `with check`, and the holder lookup reads an own row as "another organization's" | A script must be correct for the role that runs it, not lucky in the role. The owner-run round trips cannot prove this, so the evidence is a recording-driver test (W8b-19) |
| **D12** | **`POSITION_INDEXES` keeps `presets_sort_position_unique`; the prose at `design-db-restore.md:809-814` and `:925-927` is corrected.** It should say the `0031` name exists only on a target that has not applied `0050`, and that a target holding `0050` reports only `0047`'s name | Remove the name (W8a §14 S1's framing, *"a name no database reports after `0050`"*). Rejected: a restore target can be **before** `0050`: §5.4's step-0 restore point (PITR), the drill database `lemn_conf_m18_drill` at `0047` [doc: runbook D3], and any environment before step 3. There, a collision on the old index would become a skipped row instead of *restored unplaced*. `preset-row-source.statements.test.ts:208` pins the name [src] | The list must cover every target a restore can meet. Only the prose is wrong |
| **D13** | **Live database staging (Q1, Q2, Q3).**<br>• All live work runs on `lemn_conf_m18_w8a`, allowlisted by `f8d9066a`, which is reverted at the merge.<br>• Wrapper modes: `w8a` (owner, no `DATABASE_URL`), `w8a-app` (`DATABASE_URL` = `app_m18`) and `w8a-e2e-app` (`TEST_DATABASE_URL` = `app_m18@w8a`, `MIGRATION_DATABASE_URL` = owner@w8a).<br>• One live runner at a time.<br>• `lemn_conf_m18_test` is untouched until the coordinator's merge | Create a fresh `_w8b`. Rejected by Q1 | W8a's database is at 53, with its grants mirrored and its population done (W8a §15) |
| **D14** | **The deployed commit is read back by the owner from Vercel; nothing is built for it.** The runbook step: the owner opens the production (or preview) deployment Vercel reports as current, reads its Git commit SHA, and compares it with `git rev-parse <merge commit>`. **Stop** if they differ or the deployment is not *Ready* | Add an endpoint or a header that reports the commit. Rejected: there is none in the repository [src: `git grep VERCEL_GIT_COMMIT_SHA` and "deployed commit" over `apps/web/src`, `docs/runbooks`, `docs/best-practices`: no hit], and a new public surface is outside W8b | W8-3 asks for the read-back. The owner performs §5.4 anyway |
| **D15** | **S0.1 stays open when W8b closes (Q4).** W8b's close report and STATUS name it as an **open M18 gate**, owed before §5.4 runs on preview or production. W8b does not mark it met | Hold W8b open until the owner measures. Rejected by Q4 | The rows are owner-only, and agents never touch preview or production. **This departs from ADR 0197's W0 note** (§15 item 2), so a dated 0197 note is owed (§11) |
| **D16** | **The W8-5 drill runs on `lemn_conf_m18_w8a` (Q2).** It is timed; then `0054`'s text is re-executed and W8-2 re-checked. The coordinator runs the `m18_test` drill at the merge | Drill on `m18_test` (parent W8-5's text). Rejected: applying `0054` there before the merge breaks every un-rebased branch | **It departs from parent W8-5 and §6** (§15 item 1), so a parent amendment is owed |
| **D17** | **`migration-0051-0052-foreign-keys.application-role.test.ts` sets the stamped organization's context in each probe transaction.** Its probes insert with no context [src: header and `INSERT_STATEMENTS`]. After `0054`, `with check` refuses them 42501 before the foreign key is checked [inf: row-security checks precede the deferred FK triggers], which would turn the file red or, worse, let a 42501 stand in for the 23503 it asserts | Leave it red as "flipped by design". Rejected: the file proves W8-1 as the application role, and that proof must survive `0054` | The context equals the row's stamp, so the policy passes and only the foreign key can refuse |
| **D18** | **The app-role e2e (Q3) is evidence only with owner counts around it.** Run as the application role with no context, a teardown deletes 0 rows and still "succeeds". So the coordinator reads the owner counts of the marked test rows before and after. A failure seen only as the app role is classified as a *privilege* error (42501 from a missing grant) or a *policy* failure, and goes to the coordinator first. Grants are not widened | Trust the teardown's exit status | `FORCE` makes a missing context look like success (parent §8, W1b's QA focus) |

### Dated amendments to §5 (2026-12-15, W8b close; the rows above are not edited)

Every figure below is **[coord, relayed]**: coordinator-run on `lemn_conf_m18_w8a`, 2026-12-15; the scribe re-ran nothing.

**D5, rewritten from the measured results.** The row's *"`ScopedExecutorError` `unavailable`"* and *"500-class"* wording
was [inf until W8b-9]. As `app_m18` after `0054`, measured:
- An `INSERT … ON CONFLICT DO UPDATE` naming another organization's row answers **42501** (an error, not a skip).
- The price-notice store turns it into `DashboardStoreError` `unavailable`; the route answers 503 `unavailable`.
- The rate-limit store turns it into `RateLimitStoreError`; writes fail closed with 503, reads fail open.
- Thumbnails and `markSeen` reach no conflict at all: the CTE reads only A's designs, so there is no error and B is
  unchanged.
- Staff `saveStatus` raises **22003**, not 42501.
- `ON CONFLICT (id) DO NOTHING` on presets naming B's id under A gives 0 rows and no error.
- B's rows were byte-identical afterwards (on-conflict file 14/14).

| Site | Normal path? | Before 0054 | After 0054 | User sees |
| --- | --- | --- | --- | --- |
| Thumbnails | Unreachable | n/a | n/a | none (the store has no consumer in `apps/web/src` yet) |
| Price notices | Only if the edit-credential layer fails | n/a | 42501 | 503 `unavailable` |
| Staff `saveStatus` | Unreachable | 22003 | 22003 | 503 |
| `markSeen` | Unreachable | 404 | 404 | 404 |
| Rate limit | Only on a digest collision | n/a | 42501 | write 503, read fails open |

Source: the S3 developer's reading of the call sites [coord, relayed]. **No site turns a normal-path input into a
user-visible failure.** 42501 is not retried. The `n/a` cells are cells the relayed table left as a dash. This replaces
the row's `500-class` wording; the fail-closed decision itself (Q10) stands.

**D8, amended.** The runbook keeps only *`rolbypassrls` true* as the validity rule. That is **stricter** than the row's
*"`rolbypassrls` is true or `tables_with_row_security` is 0"* (R1.1).

**D10, amended.** Re-enable runs in **one transaction**. The drill ran it that way on `w8a` (§16: 441 ms, 27/27, digest
unchanged).

**R1.4.** `0054`'s header says *"the W8b plan's section 5.4"* but means the **parent plan's** §5.4. The file stays frozen,
deliberately (ADR 0042: no edit, no checksum change); this record is the correction.

## 6. The deploy blocker, option (c) (W8a §5.1, D6, D7)

**Static half (no database).** `migrate:unattended-check` keeps its name, its step in `deploy.yml` and its *"says so on
the clean path"* line. Its rule becomes: every file in the checkout either clears the screen or is listed in
`ATTENDED_MIGRATIONS`. It refuses, naming the file, for:
1. a file the screen refuses that is **not listed**: a new destructive file cannot slip through unlisted;
2. a **listed** file the screen **clears**: the list cannot carry a stale or wrong name;
3. a **listed** name with **no file**: a typo or a rename.

Exit 0 on the current checkout, `0001`–`0054`.

**Pending half (ledger).** `migrate:attended-pending-check "$TARGET_ENVIRONMENT"`:
- It computes `planPendingMigrations(readMigrationFiles(), ledger)`, keeps the files in `ATTENDED_MIGRATIONS`, and
  exits 1 when that set is non-empty.
- The message names each file, says *"apply these by hand per `docs/runbooks/m18-deploy-order.md` (ADR 0096 decision
  5), then re-run this workflow"*, and prints the reached database through `printReachedDatabaseName`, never the URL.
- When nothing attended is pending, it exits 0 and prints a line saying so.

**`deploy.yml`.**
- A new step, *Refuse a pending migration that needs an operator*, sits between *Read the schema back before migrating*
  and *Migrate*.
- The comment on the static step changes to describe its new rule. Nothing else in the file changes.

**ADR 0096 d5.** Decision 5's mechanism is amended (§11). Option (c) is so far a coordinator ruling relayed from W8a, and
ADR 0096's W8a note says *"**not an owner ruling**"*. Q8 asks the owner; implementation does not wait.

## 7. Runbooks

### 7.1 `docs/runbooks/m18-deploy-order.md` (new)

Per environment, in one attended session (Q6 of the parent):

- **Pre-check A (before step 0).** Run `migrate:status <env>` from the `m18-expand` tag. **Stop** unless the ledger ends
  at `0035`, or at the cut's last pre-M18 file, named in the runbook from STATUS (W8-3).
- **Step 0.** The restore point: the PITR instant and the three exports, names and counts quoted (§5.4). Also M-3's
  before-counts. **Stop** at step 1 unless step 0's instant and counts are written in the session record.
- **Step 1.** `migrate <env>` from `m18-expand`; then `migrate:status`, which must show the ledger ends at `0047`.
- **Step 1b.** The column grants, owner-run, from the grants runbook sections named in parent §7 *Column grants*.
- **Step 2.** Merge and deploy **through the merge (Vercel's Git integration), not `deploy.yml`**: at this point
  `0048`–`0054` are pending and attended, so a `deploy.yml` run is expected to refuse before `Migrate` (D7,
  consequence). **Pre-check B:** the deployed commit read back (D14). **Stop** on a mismatch.
- **Window note, between step 2 and step 3.** W8a §5.2's quoted block, **verbatim** (the five rows and the two lines
  around them).
- **Pre-check C (before steps 3–5).**
  1. `migrate:status <env>` from the merge commit: **stop** unless the ledger ends at `0047` and the files pending are
     exactly `0048`–`0054` (`0055` once W9 lands).
  2. `migrate:attended-pending-check <env>` names exactly those files.
  3. The identity row (D8), then `m18-contract-preflight.sql` opened from the merge commit: every name row as expected
     and every violation 0. A non-zero row means **stop**; delete nothing; the owner decides.
- **Steps 3–5.** One runner invocation from the merge commit, with output and duration quoted.
- **After.**
  - `migrate:status` is level.
  - The W8-2 catalogue query (the runbook carries the select) shows 27 tables enabled and forced, each with one
    `organization_isolation` policy of §3.3's text.
  - M-3's after-counts are taken `where organization_id = 2`, read by a bypassing owner (identity row first).
- **If M18 code misbehaves under the policies:** go to the break-glass runbook, procedure (b). A data loss goes to
  step 0. A code rollback means re-deploying M18 code, never pre-M18 code (§5.4).

### 7.2 `docs/runbooks/m18-break-glass.md` (new)

- **Preconditions:** the identity row; the ticket; the operator.
- **Procedure (a)** per D9.
- **Procedure (b)** per D10:
  - the generator `select`, with its literal 27-name list and its STOP comparison;
  - the emitted statements;
  - the timed transaction;
  - the post-check: every listed table `relrowsecurity` false and `relforcerowsecurity` false, and after `0055`
    `organization_id` default `2`;
  - re-enable by executing `0054`'s (and after W9 `0055`'s) file text;
  - the W8-2 post-check.
- **Before-`0055` and after-`0055` columns.**
- **Record** section: dated entries (D9). The W8-5 drill's timings are the first entry.

### 7.3 `docs/runbooks/design-db-restore.md`

- D11 applies to the designs and presets restore scripts and to `drill-counts.mts`.
- The prose under *An id that already exists in the target under another organization is skipped* gains this: as a
  role that does not bypass row security, that conflict errors (§3.4) and is still counted as skipped.
- D12's prose correction.
- The W7 drill sections keep their `NOT RUN` banner and gain one line: the scripts changed in W8b, so ADR 0013's re-drill
  is owed. The owner owes it at M18's close, as the drill section already says.

## 8. Acceptance criteria

The meaning of *live* is fixed for every criterion below:
- **Owner runs:** *live* means a run on `lemn_conf_m18_w8a` as the owner (`w8a`). It is labelled **regression evidence**
  (D4).
- **App-role runs:** **App role** means `w8a-app`, and only those runs are RLS evidence.
- **Test organizations:** they come from `createTestOrganizations`, with ids ≥ 3, never 2 (ADR 0151).
- **Plants:** they are made by the owner, marked, asserted non-zero, and removed by id afterwards.
- **App-role writes:** each runs in a transaction forced to fail (`select 1/0` last), so nothing persists.

**Migration (offline unless said)**
- **W8b-1 (the file).**
  - Exactly one new file exists, `0054_enable_row_level_security.sql`, contiguous after `0053`.
  - Its `executableStatementsOf` is 81 statements: per table, in §3.2's order, the guard block, `enable`, `force`.
  - The text test compares the file's 27 table names, both ways, with `TENANT_TABLES` and with `0051`'s
    `<t>_organization_id_fkey` tables (parsed from `0051`). It does not compare with anything derived from `0054`
    itself.
  - No platform table appears.
  - Each `create policy` is exactly D1's text. Each guard carries §3.3's text with its quotes doubled, `polcmd = '*'`,
    `polpermissive` and `polroles = '{0}'::oid[]`.
  - No statement begins with `insert`, `update`, `delete`, `grant`, `revoke`, `truncate`, `create function` or
    `create schema`. No `security definer`, `bypassrls` or `concurrently` appears, and no `to <role>` other than
    `public`.
  - **The guard literal is checked against the file's raw bytes**, not through `executableStatementsOf` (which
    lowercases). It keeps `SELECT`, `NULLIF`, `::text` and `AS "nullif"` exactly as `pg_get_expr` returns them
    (§3.3). A lowercased literal would never match, so every reapply would silently drop and re-create the policy.
  - **Must not:** a 26-table file passes, or a file naming `organization_domains` passes, or a guard literal differing
    from §3.3 by case passes. A sabotage arm removes one table, adds `organization_domains`, and lowercases one guard
    literal; each must turn the test red.
- **W8b-2 (attended).**
  - `ATTENDED_MIGRATIONS` ends with `0054`.
  - The screen refuses `0054`, and every refusal begins with `"0054_enable_row_level_security.sql" `.
  - The screen's refused set equals `ATTENDED_MIGRATIONS` in both directions.
  - Every other shipped file clears.
  - `migration-files.test.ts` and `migrate.test.ts` list `0054`. This is static fallout by design; S1 quotes the
    offline red set before and after, and every red is classified.
- **W8b-3 (list agreement, Q7).**
  - Live: every `public` table that has an `organization_id` column is in `TENANT_TABLES` or is `organization_domains`.
  - Every `TENANT_TABLES` table has `organization_id bigint not null`.
  - A pure function over catalogue rows reports, offline, a planted 28th table with `organization_id` and a listed table
    with the column removed.
- **W8b-4 (re-run and drift, live, owner, rolled back).**
  - **Re-run:** applying `0054` twice (`migrate.test.ts`'s forget-and-reapply arm, run alone after S3) leaves every
    policy's oid, text, `relrowsecurity` and `relforcerowsecurity` identical. Policy oids unchanged proves D2's guard
    skipped.
  - **Drift:** in one transaction that is always rolled back, `alter policy organization_isolation on designs using
    (true)`, then execute `0054`'s text. Read back in the same transaction, `designs`' qual equals §3.3.
  - **Foreign policy:** in one transaction that is always rolled back, `create policy stray on presets using (true)`,
    then execute `0054`'s text. It raises, naming `presets`.
  - **Must not:** the drifted policy survives; the stray one passes silently.

**Catalogue and isolation (live)**
- **W8b-5 (W8-2).**
  - For every table in `TENANT_TABLES`, compared both ways with the catalogue's set of tables with row security:
    `relrowsecurity` and `relforcerowsecurity` are true, and there is exactly one row in `pg_policies`.
  - That row has `policyname` `organization_isolation`, `cmd` `ALL`, `roles` `{public}`, `permissive` `PERMISSIVE`, and
    `qual` and `with_check` equal to §3.3's text character for character.
  - No platform table has row security.
  - The comparing function runs offline over synthetic rows too: `force` false on one table, a second policy, `qual`
    off by one character. Each must be reported (no "cannot fail").
- **W8b-6 (RLS as the app role, the fixed-example proof).** Per tenant table, with A's and B's rows planted by the
  owner:
  - **No context** (none, and `''`): a select of the planted ids returns 0. An insert is refused 42501 wherever the
    role holds `INSERT`. An update or delete affects 0 rows wherever it is granted.
  - **Context A:** A's planted ids exactly, never B's. B's rows: 0 affected by update and delete. An insert naming B is
    refused 42501. An update moving A's row to B is refused 42501.
  - **Context B, the wrong organization for A's rows:** symmetric.
  - **Refusal evidence:** every refusal asserts SQLSTATE 42501 **and** a message matching `/row-level security/`, so a
    missing grant cannot pass as a policy refusal. Operations the role is not granted are not tested; their list is read
    from the catalogue at run time (`has_table_privilege` / `has_column_privilege` as `app_m18`) and printed. The
    per-table probe statements and the cannot-insert list move from
    `migration-0051-0052-foreign-keys.application-role.test.ts` into `tests/support/` (they cannot come from the
    privilege test, whose sets are not importable without registering its suite [src: that file's header]), so both
    files import one copy, still pinned offline to `TENANT_TABLES`.
  - **Owner control arm:** the owner with no context sees B's planted rows (D4).
  - **Must not:** a table skipped silently. The run prints the 27 names it covered and fails if the count is not 27.
- **W8b-7 (W8-4, app role).** `application-role-privileges.test.ts` adds:
  - `rolbypassrls` false, beside the three attributes at `:1411-1424`;
  - **owns no relation** in any schema (`pg_class.relowner`);
  - **no privilege on any schema except `public`**: for every non-system schema other than `public`, `has_schema_privilege`
    `USAGE` and `CREATE` are false, and there is no table or column grant outside `public`.
  - The whole file passes as `app_m18` on `w8a` after `0054`, with the count quoted, and its existing grant set is
    unchanged.
  - **Must not:** the guard lets an owner URL run it, so a sabotage run with an owner URL must be refused by the guard.
- **W8b-8 (fallout, live).** The coordinator runs each part:
  1. the whole persistence live suite as owner, green, counts quoted (regression evidence);
  2. `migration-0051-0052-foreign-keys.application-role.test.ts` (D17), green as the app role, each refusal still 23503
     with its constraint name;
  3. the new RLS file and the privilege file as the app role.

  Every red is classified as flipped by design (the owning slice is named), a defect, or test fidelity, with no count
  inferred.
- **W8b-9 (D5, app role; also QA's charge).**
  - For each guarded upsert in §3.4: B holds a row under the key, and A's store sends the upsert naming that key.
  - Measure and record SQLSTATE, `ScopedExecutorError.failure` and the store's answer. B's row must be byte-identical
    (owner `row_to_json`).
  - Also run the Neon two-organization same-id contract cases of those families as the app role, and record any
    answer that differs from the owner run.
  - `on conflict … do nothing` under the policy is measured once (§3.4 [inf]).
  - **Must not:** a cross-organization write lands; a changed answer is fixed inside W8b. It goes back to the architect.
- **W8b-10 (Q3, the coordinator runs it).**
  - The full e2e suite runs with the server as `app_m18` on `w8a` after `0054` (`w8a-e2e-app`); ports 4320 and 4330
    are checked free first.
  - Owner counts of marked rows are taken before and after (D18).
  - Every failure is classified as privilege or policy. No grant is widened.

**Pipeline (offline, except one live arm)**
- **W8b-11 (static).**
  - `migrate:unattended-check` exits 0 on the checkout, printing its clean line.
  - The pure function refuses, naming the file, each of §6's three cases over synthesised file lists.
  - The CLI's exit 1 on a refusal is spawned once (`spawn-persistence-cli.ts`) over a fixture directory, or the
    function is tested and the CLI's wiring is pinned by text. S2 chooses and says which.
  - **Must not:** an unlisted refusing file passes because another file is listed.
- **W8b-12 (pending).** The pure function returns:
  - the pending attended files, for ledger 1…47 → `0048`–`0054`;
  - none, for ledger 1…54;
  - all attended files, for an absent ledger;
  - a throw, which is exit 1 with no clean line, for a ledger ahead of the checkout or with a gap.

  The CLI:
  - exits 1 before any read when `MIGRATION_DATABASE_URL` is unset, when no environment is declared, and when the
    declared environment does not reach the database (ADR 0169);
  - prints no URL in any message (a planted URL with a password appears in no output);
  - **live:** exits 0 against `w8a` at 54.
  - The read-only run against `m18_test` (ledger 53 [coord]) expecting exit 1 naming `0054` alone waits on Q9.
- **W8b-13 (workflow).**
  - In `deploy.yml` the new step comes after *Read the schema back before migrating* and before *Migrate*.
  - It has no `continue-on-error` and no `if`.
  - The static step is unchanged in position.
  - `qa-8m2-launch-gate.adversarial.test.ts` stays green.
  - A text test pins the order of the step names.
  - `connection-opening-census.test.ts` is unchanged and green (no new opening site).

**Runbooks (S4)**
- **W8b-14 (deploy order, W8-3).** The runbook holds §7.1's steps in order, and each stop condition is a sentence
  beginning **Stop**. A text test asserts:
  - the runbook names `docs/runbooks/m18-contract-preflight.sql` and that file exists;
  - the identity row's `select` and its validity rule are present;
  - the W8a §5.2 block is present verbatim (compared with a copy committed in the test, reviewed once).
- **W8b-15 (break-glass text).** An offline test parses the generator `select`'s literal list and compares it, both ways,
  with `TENANT_TABLES`. It asserts:
  - the STOP comparison is present;
  - `set default 2` appears only in the after-`0055` form;
  - `set local application_name` appears inside an explicit `begin` … `commit`;
  - the Record section's template has no field for row data.
- **W8b-16 (W8-5 drill, the coordinator, `w8a`, timed).**
  - **Before:** W8b-5 is green.
  - **Disable:** run procedure (b) as written. Afterwards all 27 tables have `relrowsecurity` and `relforcerowsecurity`
    false and the default is 2. The app role with no context now **sees** B's planted rows, which proves the disable
    took. The F-1 two-organization contract cases pass as owner.
  - **Re-enable:** execute `0054`'s text. W8b-5 and W8b-6 are green again.
  - Both timings are quoted.
  - **Must not:** any table left forced after disable, or unforced after re-enable.
- **W8b-17 (S0.1 gate, D15).** W8b's close report and STATUS name *"S0.1 on preview and production, owner-run, owed
  before §5.4 runs there"* as open. No agent touches either environment.

**Restore (S4a)**
- **W8b-18 (pins kept).** Every test in §3.8 is green after S4a's edits, with each extraction pinning the same text it
  pinned before plus the context statement. The changed list is quoted in S4a's report.
- **W8b-19 (context in the same transaction).** A new test evaluates the designs and presets scripts' statement functions,
  taken from the markdown, against a recording driver whose `sql.transaction` records its arguments. It asserts:
  - every tenant statement is sent inside a `transaction` call whose **element 0** is `select set_config('app.org_id', …,
    true)`, bound to the script's organization argument;
  - the insert or lookup is element 1;
  - no tenant statement is sent through a bare tag call.
  - **Sabotage:** a planted copy with a separate `await sql\`select set_config…\`` before the insert turns it red, and
    so does one with `false` as the third argument.
- **W8b-20 (`drill-counts`).** The script's identity check is evaluated against a recording driver:
  - `rolbypassrls` false with a table under row security → refusal, with no count printed;
  - `rolbypassrls` true → counts printed.
- **W8b-21 (D12).** `POSITION_INDEXES` still holds both names. The corrected prose names `0050` as the boundary.
  `preset-row-source.statements.test.ts` is green.

**Process**
- **W8b-22.** `ALLOWED_TEST_DATABASE_NAMES` in W8b's merge commit equals its value at `ee0ca75e` (`f8d9066a` reverted).
- **W8b-23.** No `apps/web/src` file, grant, role, `@vercel/*` import or `vercel.json` key is changed (`git diff
  --name-only ee0ca75e`).
- **W8b-24.** Every slice report names the database its live runs reached, quoting the guard line. No report shows
  `lemn_conf_m18_test`, except Q9's read-only CLI run if ruled.

## 9. Slices

At most five must-fix items each. Excess production files are declared. Every slice:
- bans `git stash`, `git checkout -- .`, `git reset --hard` and `git clean`;
- leads its report with the complete changed-file list;
- names the database its live runs reached;
- never pushes.

| Slice | Items | Production files | Paired tests | Reading |
| --- | --- | --- | --- | --- |
| **S1 `0054` (offline)** | (1) the file per §4 and D1–D3; (2) `migration-0054-text.test.ts` (W8b-1, with its sabotage arms); (3) append `0054` to the test's attended list (S2 moves it); (4) the static fallout (`migration-files.test.ts`, `migrate.test.ts`, any W8a text test pinning "files after `0047`"), with the whole persistence suite run **offline** and the red set quoted before and after; (5) W8b-3's pure function and its offline arms. **No live run, no wrapper, no database env** | `0054_enable_row_level_security.sql` | the text test (new); `migration-safety.test.ts`; `migration-files.test.ts`; `migrate.test.ts`; the W8b-3 function's test | This plan §2, §3.2, §3.3, §4, D1–D3, W8b-1 to -3; parent §5.1 (`0054`), §8; ADR 0197 d2, d9, d11; ADR 0096 d5; ADR 0042 d4 and its 2026-12-15 note; `0051_organization_foreign_keys.sql`; `tests/support/tenant-tables.ts`; `migration-safety.ts` (read only); `tests/migration-0048-0053-text.test.ts` (pattern); [pg] CREATE POLICY, ALTER TABLE … ROW LEVEL SECURITY |
| **S2 Option (c) (offline)** | (1) `attended-migrations.ts` exporting the seven names; the test imports it; (2) the screen's CLI applies §6's static rule (W8b-11); (3) `attended-pending-check.ts`: the pure function plus the CLI (D7, W8b-12, offline arms); (4) the `package.json` script; (5) the `deploy.yml` step and its order test (W8b-13) | `attended-migrations.ts` (new), `migration-safety.ts`, `attended-pending-check.ts` (new), `packages/persistence/package.json`, `.github/workflows/deploy.yml` | `migration-safety.test.ts`; `attended-pending-check.test.ts` (new); a `deploy.yml` order test (new, or an extension of an existing one); `connection-opening-census.test.ts` (unchanged, run) | This plan §3.6, §3.7, §6, D6, D7, W8b-11 to -13; W8a plan D1, §5.1; ADR 0096 d3, d4, d5 and its 2026-12-15 note; ADR 0169; ADR 0013 (the clean line); ADR 0146 (no driver text); `migrate-status.ts`; `migration-plan.ts`; `migration-target.ts` (exports); `spawn-persistence-cli.ts`; `qa-8m2-launch-gate.adversarial.test.ts:256-300`; `ci-and-local-gates.md` (*the `deploy.yml` activation list*) |
| **M1 mini-review** | Logic and security read S1's SQL and S2's refusal rules before any database sees `0054`: D2's guard, the 27 names, and that the static rule cannot pass an unlisted refusal | — | — | This plan §4, §6, D1–D3, D6, D7; parent §5.1; the S1 and S2 diffs |
| **S3 Live proofs (`w8a`)** | (1) apply `0054` with **one** runner invocation from this branch (`w8a`), output and duration quoted; then `migrate.test.ts`'s reapply arm alone (W8b-4 re-run); (2) `migration-0054-catalogue.live.test.ts`: W8b-3 live, W8b-4 drift and foreign policy, W8b-5; (3) `rls-organization-isolation.application-role.test.ts`: W8b-6 with the owner control arm; (4) the W8b-7 additions to the privilege test; (5) D17's edit, then W8b-8 (1) to (3), with the pending CLI's live `w8a` arm (W8b-12) | none expected | the two new files; `application-role-privileges.test.ts`; `migration-0051-0052-foreign-keys.application-role.test.ts` | This plan §2 *Must not happen*, §3.1, §3.3, D3, D4, D13, D17, W8b-3 to -8, W8b-12, W8b-24; parent §7 W8-2, W8-4, §8; ADR 0197 d2, d8, d12, W0 note (S0.3); ADR 0008; ADR 0006, 0151; `tests/support/test-organizations.ts`, `tenant-tables.ts`, `m18-contract-catalogue.ts`, `table-privileges.ts`, `live-test-database.ts`; `migration-0051-0052-foreign-keys.application-role.test.ts` (the forced-failure pattern); `environments-and-resources.md` *M18 databases*; `agent-coordination.md` (one live runner) |
| **S4a Restore scripts** | (1) D11 in the designs script, after extracting its inline insert from `main()` into a named function (the presets `insertPreset` pattern) so W8b-19 can evaluate it; `backup-restore-round-trip`'s copied statement moves with it; (2) D11 in the presets insert and holder lookup; (3) `drill-counts.mts`'s identity check (W8b-20); (4) D12's prose and §7.3's notes; (5) every §3.8 pin updated (W8b-18) and W8b-19's new test | `docs/runbooks/design-db-restore.md` | `restore-scripts-set-context.test.ts` (new); `qa-m18-w7-runbook-preset-insert.test.ts`; `neon-preset-order.adversarial.live.test.ts`; `qa-m18-w7-presets-restore-round-trip.live.test.ts`; `backup-restore-round-trip.adversarial.test.ts`; `design-restore-file-refusal.test.ts`; `preset-restore-file-refusal.test.ts`; `support/runbook-file-refusal.ts`; any other §3.8 reader the grep finds | This plan §3.4, §3.8, D11, D12, §7.3, W8b-18 to -21; ADR 0197 d7 and the W0 note (S0.2: a separate call scopes nothing); ADR 0013; ADR 0146; W8a plan §14 (S1); `design-db-restore.md:215-460, 654-930, 935-1360`; `job-scoped-executor.ts` (read only) |
| **S4b Deploy-order and break-glass runbooks** | (1) `m18-deploy-order.md` per §7.1 (W8b-14); (2) `m18-break-glass.md` per §7.2, D9, D10 (W8b-15); (3) the generator `select`, run once **read-only** on `w8a` as the owner, with the output quoted (it must emit 27 tables and no STOP); (4) the two text tests; (5) the catalogue query used in §7.1 *After*, run once on `w8a` | `docs/runbooks/m18-deploy-order.md` (new), `docs/runbooks/m18-break-glass.md` (new) | `m18-deploy-order-runbook.test.ts` (new); `m18-break-glass-runbook.test.ts` (new) | This plan §5 (D8, D9, D10, D14, D15), §7.1, §7.2, W8b-14, -15; parent §5.4 with its 2026-12-15 amendment, §7 W8-3, W8-5; W8a plan D8, §5.2; ADR 0197 d5, d11; ADR 0096 d5; ADR 0012, ADR 0013; `m18-contract-preflight.sql` (header); `design-db-restore.md` Path 1 |
| **S5 Drill (the coordinator, `w8a`)** | W8b-16, timed, recorded in the break-glass runbook's Record section by the scribe | — | the app-role and catalogue files re-run | §7.2, D10, D16, W8b-16 |
| **QA** | Adversarial QA of S1–S5 (Reading below). Gates review. Includes W8b-9 and W8b-10 (the coordinator runs W8b-10) | — | — | below |
| **Review** | Logic, clean-code and **security** in parallel (Full + security) | — | — | below |

**Dependencies.**
- S1 → S2 → M1 → S3.
- S4a and S4b can start after M1. Both are offline, except S4b items (3) and (5), which wait for S3's apply.
- S5 needs S3 and S4b.
- QA needs S1 to S5 green.
- The scribe's close needs Review. The merge belongs to the coordinator (revert `f8d9066a`, apply to `m18_test`, the
  `m18_test` drill).

The coordinator owns the shared files: `live-suite-census.test.ts` (it registers S3's two live files),
`tenant-store-census.test.ts` (no change expected), persistence `index.ts` (S2 exports, if any).

**QA reading.**
- This plan §2 (*Must not happen*), §3, §4, D1–D18 and §8.
- Parent §5.4, §7 W8-2 to W8-5, §8 (*W8a–W9*).
- ADR 0197 d2, d5, d8, d9, d12, and the W0 note; ADR 0096 d5; ADR 0042 d4 and its note; ADR 0006, 0151.
- `engineering-conventions.md`: *Coverage an adversarial pass owes*; *Three guards that look thorough and cannot fail*.
- `tests/support/tenant-tables.ts`, `test-organizations.ts`.

**QA's specific charge.**
- An owner-run green offered as RLS evidence.
- A table list compared with itself.
- A 42501 from a missing grant counted as a policy refusal.
- A context set in a separate HTTP call.
- A guard that keeps a drifted policy.
- A break-glass leaving one table forced.
- The static rule passing an unlisted refusing file.
- The pending CLI passing on a throw.
- A restore pin that no longer pins anything.
- W8b-9's sites as the app role.
- An app-role teardown that "succeeded" over 0 rows.
- A live run that reached `lemn_conf_m18_test`.

**Logic reviewer reading.**
- This plan §3, §5, §6, §7, §8.
- ADR 0197 d2, d5, d7–d12, and the W0, W7 and W8a notes; ADR 0096 d5 and its note; ADR 0042 d4 and its note; ADR 0013.
- Parent §5.1, §5.4, §7 W8-2 to W8-5.
- W8a plan D1, D8, §5.1, §5.2.

**Clean-code reviewer reading.**
- `best-practices/engineering-conventions.md`.
- The wave's diff.
- This plan D6, D7 (the module split).

**Security reviewer reading.**
- This plan §2, §3.1, §3.4, §3.5, D2, D4, D5, D9, D10, D11, §6, §7.2.
- ADR 0197 d2, d5–d8, d13; ADR 0008; ADR 0096 d4, d5; ADR 0146.
- Parent §8; research 01 §2, §3.1, §3.3, §7; research 03 §6.2 *Data layer*.
- The diffs of S1, S2 and S4b.

## 10. Risks

| Risk | Mitigation |
| --- | --- |
| A live run from this checkout reaches `lemn_conf_m18_test` (still allowlisted) and applies `0054` | §2 *Must not happen*; wrapper mode named in every command (§12); W8b-24's quoted guard line; S1 and S2 are offline |
| An owner green is read as RLS evidence | D4; every RLS criterion names the app role; the owner control arm makes the bypass visible |
| Production's owner or migration role does not bypass row security (unmeasured, §3.1) | D8's identity row before every owner read; D11; Q4's open gate; `drill-counts` refuses |
| **The reapply arm (`migrate.test.ts`) depends on the test owner's `BYPASSRLS` after `0054`.** The seed inserts of `0009`, `0024`, `0025`, `0029`, `0034` and `0035` re-applied with no context would fail `with check` for a non-bypass owner [inf] | Recorded on ADR 0042's note (§11) beside W9's `0055` limit; W9 decides both together |
| A store's answer changes from not-found to `unavailable` for a foreign id (D5) | W8b-9 measures every site; a legitimate-input change goes back to planning |
| D2's guard text differs on another PostgreSQL version | Harmless (an identical re-create); W8b-4 re-run shows it as a changed policy oid |
| A restore-pin test keeps extracting text but no longer pins the transaction shape | W8b-19's recording driver and its two sabotage copies |
| The app-role e2e has a teardown that passes over 0 rows | D18's owner counts |
| `drop policy` inside the guard, on a shared database at the merge, takes an exclusive lock | Only on drift; the coordinator's `m18_test` apply quotes the duration |
| Option (c) is not owner-ruled (ADR 0096 note) | Q8; the implementation is reversible and the amendment waits for the answer |
| **The pipeline cannot deploy M18's code ahead of its contract** (D7, consequence): if the deploy hook is activated before M18 ships, step 2 has no pipeline path | §7.1 step 2 deploys through the merge; Q8 puts it to the owner with option (c) |

## 11. ADR amendments and notes owed (scribe, at W8b's close)

- **ADR 0197, dated note.** It records:
  - §3.1's measurement: the owner is exempt only by `BYPASSRLS`, so no owner-run result is RLS evidence (D4);
  - **the discrepancy with the W0 note's *"owns no table in `public`"*** (§15 item 3);
  - D5, and §3.5's `unavailable` classification;
  - D9's consistency with d5;
  - D15, the S0.1 gate moved from W8b's close to before §5.4 runs on preview and production;
  - D16, the drill on `w8a`.
- **ADR 0096, amendment to decision 5** (owed when option (c) ships; W8a §10). It records the static list rule, the
  pending refusal before `Migrate`, and that the pipeline runs normally once an attended file is applied. It records
  Q8's answer, or states that the choice is the coordinator's and the owner has not ruled.
- **ADR 0008, dated note** (parent §6). The application role is asserted to hold no `BYPASSRLS`, to own no relation and
  to have no grant outside `public` (W8b-7). The policy needs no grant (W0 S0.4).
- **ADR 0042, dated note.** `0054` is re-runnable by D2's text guard. The reapply arm relies on the test owner's
  `BYPASSRLS` after `0054` (§10).
- **ADR 0013, note.** The restore scripts changed (D11), so the drills of `design-db-restore.md` are owed again. The owner
  owes them at M18's close.
- **Parent plan, dated amendments.**
  - W8-5 and the §6 W8b row: the drill is on `w8a`, and `m18_test`'s drill is at the merge (D16).
  - §5.4: the runbook is `m18-deploy-order.md`, and the pre-flight's validity rule (D8) applies.
  - §7 *W0 S0.1*: open, owed before §5.4 runs on preview and production (D15).
- **`docs/best-practices/ci-and-local-gates.md:746`.** The unattended check's description gains the static list rule
  and the new pending command.
- **`environments-and-resources.md` *M18 databases*.** `lemn_conf_m18_w8a` is reused by W8b (Q1); wrapper mode
  `w8a-e2e-app`.

## 12. Verification (each slice runs its own; output quoted with `rtk proxy`)

```bash
# Offline (S1, S2, S4a/S4b text tests). Both must print nothing:
rtk proxy ls -a "$(git rev-parse --show-toplevel)" | rtk proxy grep -E '^\.env.*local$'
rtk proxy printenv | rtk proxy grep -E 'DATABASE_URL|M18_' | rtk proxy cut -d= -f1   # names only, never values
cd packages/persistence && rtk proxy pnpm exec vitest run --config vitest.config.ts   # live files skip
rtk proxy pnpm --filter @lemnaria/persistence typecheck && rtk proxy pnpm --filter @lemnaria/persistence lint
rtk proxy pnpm --filter @lemnaria/persistence run migrate:unattended-check            # expect exit 0, clean line
rtk proxy pnpm exec vitest run --config apps/web/vitest.config.ts apps/web/tests/shop/qa-8m2-launch-gate.adversarial.test.ts

# S3 onward: live on lemn_conf_m18_w8a only; one runner at a time
cd packages/persistence && <withm18.sh> w8a rtk proxy pnpm run migrate test   # applies 0054 once; w8a is a `test` name
cd packages/persistence && <withm18.sh> w8a rtk proxy pnpm exec vitest run --config vitest.config.ts <files>
cd packages/persistence && <withm18.sh> w8a-app rtk proxy pnpm exec vitest run --config vitest.config.ts \
  tests/application-role-privileges.test.ts tests/rls-organization-isolation.application-role.test.ts \
  tests/migration-0051-0052-foreign-keys.application-role.test.ts
<withm18.sh> w8a rtk proxy pnpm --filter @lemnaria/persistence run migrate:attended-pending-check test   # expect exit 0
# W8b-10 (coordinator): ports first, then the e2e as the app role
rtk proxy lsof -i :4320 -i :4330
<withm18.sh> w8a-e2e-app <the e2e command of ci-and-local-gates.md>

# Wave close
rtk proxy pnpm format:check
rtk proxy git diff --name-only ee0ca75e | rtk proxy grep -E '^apps/web/src/|vercel\.json'   # must print nothing
```

## 13. Coordinator rulings, 2026-12-15

Recorded from the coordinator's messages of 2026-12-15 [doc: coordinator]. All seven are **yes**.

| Q | Ruling | Folded into |
| --- | --- | --- |
| **Finding** | The owner role has `BYPASSRLS`. No owner-run result counts as RLS evidence; only `app_m18` runs do. This goes into the plan and an ADR 0197 note. ON CONFLICT error-not-skip is a recorded decision, and QA proves it as the app role after `0054` | §3.1, §3.4, D4, D5, W8b-6, W8b-9, §11 |
| **Q1** | Reuse `lemn_conf_m18_w8a`. It is re-added to the allowlist in its own commit, named for revert: `f8d9066a` (*"W8b-0 … REVERT AT W8b's MERGE"*), and the coordinator reverts it at the merge. Wrapper modes `w8a` and `w8a-app`. One live runner at a time. `m18_test` is untouched until the merge | D13, W8b-22, W8b-24, §12 |
| **Q2** | The drill runs on `w8a`: timed, then `0054` re-applied, then W8-2 re-checked, with timings recorded. The coordinator runs `m18_test`'s drill at the merge | D16, W8b-16, S5 |
| **Q3** | Mode `w8a-e2e-app`. The coordinator runs it after `0054`. A fixture or teardown failing only as the app role is reported as a privilege error, not widened, and goes to the coordinator first. Ports 4320 and 4330 are checked first | D18, W8b-10 |
| **Q4** | S0.1 on preview and production is not recorded. W8b closes with that gate open and named in STATUS and the close report. Agents never touch preview or production | D15, W8b-17 |
| **Q5** | Both procedures. For (a), the committed record holds ticket, date, operator, reason and statements only, and `set local application_name` works only inside a transaction. For (b), the statements are generated from the catalogue at run time, with a STOP on a set differing from `0054`'s list; `set default 2` is covered before and after `0055` | D9, D10, §7.2, W8b-15 |
| **Q6** | W8-3 is runbook pre-checks with explicit stop conditions, plus option (c)'s gate, whose refusal path is tested offline | §7.1, W8b-12, W8b-14 |
| **Q7** | The name is `organization_isolation`. The migration test checks every listed table has `organization_id`. The catalogue test fails on a `public` table with `organization_id` that is not listed (the exclusion is `organization_domains`). The guard compares the policy text, and a test proves it. The normalized text was measured [pg-live] and the guard compares against it | D1–D3, §3.3, §4, W8b-3, W8b-4 |

### Later rulings (coordinator, 2026-12-15; added at W8b close)

Q8 to Q11 answer §14's questions; the rest were made while the wave ran. Relayed by the coordinator and recorded from the
coordinator's notes; none is a quotation.

| Q | Ruling | Folded into |
| --- | --- | --- |
| **Q8** | Option (c) is accepted as ADR 0096 d5's amended mechanism. It is a **coordinator ruling under the owner's standing delegation (2026-12-15), not an explicit owner ruling**, and is to be surfaced to the owner at close | ADR 0096 note, §16 |
| **Q9** | No run on `m18_test`. Merge note: the coordinator runs `migrate:attended-pending-check test` read-only on `m18_test` before applying `0054` there, expecting exit 1 naming `0054` alone | STATUS, §16 |
| **Q10** | Fail-closed `unavailable` accepted, `rate-limit-statements.ts:39` included. D5 states what the user sees per upsert, and any site that turns a cross-organization id collision into a user-visible failure on a normal path is flagged, not fixed silently | D5 amendment |
| **Q11** | W0's database is recorded as **unknown**. Both readings are recorded with database and date, and go to the open S0.1 gate | ADR 0197 note, STATUS |
| **Cleanup** | After the first app-role e2e, the coordinator said yes to deleting the test rows it left (counts in §16) | §16 |
| **2a** | `E2E_SERVER_DATABASE_URL` (commit `5d4e8c51`), wrapper mode `w8a-e2e-split`: the server and the fixtures run as different roles | §16 |
| **R1.7** | The deploy runbook's after-counts read *"nothing that existed at step 0 was lost or moved"*, in three classes classified from the code: **exact 14, weaker 10, pruned 3** [coord, relayed]. Dated amendment of the parent's M-3: *"coordinator ruling 2026-12-15; the equality rule cannot hold on a live site"* | parent M-3 amendment |
| **Cascade** | A test that a delete of a pruned table cannot cascade into an exact one (`cf2a4e9e`), plus a live arm: `pg_constraint`'s on-delete-cascade keys equal the five the offline test names (`e7f93f79`) | §16 |
| **Census** | Census scanner's guarded-opener gap: **option (a)**, implemented and committed as `3f7952f6`. `openDatabase` and `openDatabaseSession` were added to `CONNECTION_OPENERS`; a new field `constructsWithoutConnecting` requires a reason, and the exempt set is pinned to exactly `test-database-connection-errors.test.ts`. Mutation-proved [coord-run]: removing the openers gave 4 failed; removing the field gave 2 failed; an empty reason gave 1 failed; a second exemption gave 2 failed; restored 45/45. Option (d), enrolling any opener-calling file as database-reaching, is an item for the M18 test audit, not W8b scope | backlog entry 399 |

## 14. Questions still open

| # | For | Question | Recommendation |
| --- | --- | --- | --- |
| Q8 | Owner | Option (c) is the coordinator's choice. ADR 0096's W8a note says it is *"not an owner ruling"*. Does the owner accept (c) as the amended mechanism of decision 5? | Yes. It is d5's intent exactly. The implementation does not wait; the amendment records the answer |
| Q9 | Coordinator | May S3 run `migrate:attended-pending-check test` **read-only** against `lemn_conf_m18_test`, expecting exit 1 naming `0054` alone? (Ledger 53 per the 2026-12-15 measurement; W8a §15 still says 47, §15 item 11. If the run finds 47, it must name `0048`–`0054`, and that is reported.) It reads the ledger only and runs no runner, like W8a's read-only pre-flight there | Yes. It is the only database where the refusal path meets a real ledger before the merge |
| Q10 | Coordinator | D5: a known foreign design id now answers `unavailable` instead of not-found at the five upserts. Accept it as fail-closed, or open a later wave to distinguish a policy refusal? | Accept for M18. W8b-9's measurements decide whether any route needs it |
| Q11 | Coordinator | The ADR 0197 W0 note says `staging-boss` *"owns no table in `public`"*, while the 2026-12-15 measurement says it owns all 30. Which database did W0 read? | The coordinator states it, so the 0197 note records both with their databases |

*Answered 2026-12-15 (W8b close): Q8 to Q11 are ruled in §13, *Later rulings*. The table above is the planning-day text.*

## 15. Where this plan departs from a record, or the brief from one

1. **Drill target.** Parent §7 W8-5: *"The break-glass runbook, run on `lemn_conf_m18_test`, … its time is quoted"*. The
   §6 W8b row: *"**drilled on `lemn_conf_m18_test` and timed**"*. Q2 moves it to `w8a` (D16). A parent amendment is
   owed.
2. **S0.1 gate.** ADR 0197 W0 note: *"the owner's preview and production S0.1 rows are owed **before W8b closes**, and
   W8b's close is the gate"*. Q4 closes W8b with it open (D15). That overrides an ADR note, so a dated 0197 note is owed.
   `WORKFLOW.md` step 7, *"an unmet gate keeps it open"*, is about a phase: the gate moves to M18's close, named in
   STATUS.
3. **Table ownership.** ADR 0197 W0 note: *"the staging owner `staging-boss` — `rolbypassrls` and `rolcreaterole`
   **true**, member of `neon_superuser`, owns no table in `public`"*. Measured 2026-12-15 on `m18_test` and `w8a`: *"It
   owns all 30 public tables"* [coord]. The two were probably different databases; they are not reconciled here (Q11).
4. **Option (c)'s authority.** ADR 0096 W8a note: *"[relayed from the coordinator; **not an owner ruling**, and the owner
   has not been recorded as choosing an option]"*. The brief treats (c) as decided (Q8).
5. **The guard.** The brief's scope item 1 says *"`create policy` guarded on pg_policy by name and polrelid"*. The Q7
   ruling and the coordinator's message (*"The 0054 guard compares against this normalized text"*) supersede it (D2).
6. **W8-3 is wider than the brief.** Parent W8-3 also says: *"refuses step 1 unless the ledger ends at `0035` … and step
   0's restore point is recorded"*. §7.1 carries both, and step 1b.
7. **The restore index name.** The brief says to *fix* `:809-814` and `:925-927`, which *"still name the dropped
   `presets_sort_position_unique`"* (as W8a §14 S1 says, *"a name no database reports after `0050`"*). A restore target
   can be before `0050`, and `preset-row-source.statements.test.ts:208` pins the name. Only the prose changes (D12).
8. **The pre-flight's header.** `m18-contract-preflight.sql:18`: *"Run it as the database owner, or another role that
   bypasses row security, before 0054"*. Under `FORCE`, the owner is bound unless it holds `BYPASSRLS` (ADR 0197 d8:
   *"under `FORCE` the owner is still bound"*). Before `0054` the wording is harmless. D8's identity row is the
   correction, and the frozen file is not edited.
9. **ADR 0197 d5 and parent §2.** *"P1 creates no `BYPASSRLS` role"*, and *Out*: *"the platform super-admin and any
   `BYPASSRLS` role (P2)"*. The staging owner **already** holds `BYPASSRLS` (§3.1). Break-glass (a) uses it and creates
   nothing. D9 records why that is consistent; the 0197 note says so.
10. **The brief's census of guarded upserts** names thumbnails, price notices, staff actions and kitchen-change. The grep
    also finds `rate-limit-statements.ts:39` (§3.4); it is included in W8b-9.
11. **`lemn_conf_m18_test`'s ledger.** W8a §15: *"`m18_test` is still at ledger 47"*. The brief, 2026-12-15:
    *"`staging-boss@lemn_conf_m18_test` and `@lemn_conf_m18_w8a` … Ledger max 53"* [coord]. W8a is merged into the
    foundation (`06f604ba`), so 53 is plausibly current and W8a §15 and STATUS (*"NOT merged"*) lag. This plan uses 53
    (§2, §10, W8b-12, Q9). If Q9's run finds 47, that is reported, not absorbed.

    *Settled 2026-12-15 (W8b close):* W8a was merged as `06f604ba` and pushed at `ee0ca75e`, and `m18_test` is at ledger
    53, not 47 [coord, relayed].

## 16. W8b close (2026-12-15, scribe)

**Status:** implemented, QA'd, reviewed (logic, clean-code, security: no blockers). **Not merged.** Branch `m18-w8b-rls`,
HEAD `e7f93f79`. **Every figure below is [coord, relayed]**: coordinator-run on `lemn_conf_m18_w8a` unless noted; the
scribe re-ran nothing and calculated nothing. `pnpm check` was run at `e7f93f79`; every commit was made with `--no-verify`.

**Commits.** `f8d9066a` (allowlist, **revert at merge**), `b4ba6d02` plan, `66aa801e` S1, `2244a61d` S4a, `c3f97382` S2,
`c32befb5` M1 fixes, `01c316d1` S4b, `3f8346c2` S3, `cd73ef1c` QA, `f2868c5d` QA fixes, `5d4e8c51` e2e override,
`f96cebed` R1 code round, `ff3f04b3` / `99113445` / `cf2a4e9e` runbook fixes (merged as `97a71224`), `e7f93f79` cascade arm.

**Migration apply and ledger.**
- Before the apply: `migrate:status` said *"behind by 1 migration(s): 0054_enable_row_level_security.sql"*, and the pending
  check refused, naming `0054`.
- The apply said *"applied 0054_enable_row_level_security.sql against lemn_conf_m18_w8a (53 already applied)"*, in 13.6 s.
  Status then read level; the pending check exits 0 (*"no attended migration is pending"*).

**Catalogue and policy.**
- W8-2 catalogue query: 27/27 `is_as_expected`; the generator emitted 54 lines and no STOP.
- Catalogue file: 10/10, including the live cascade arm (the `pg_constraint` cascades equal the 5 named). Digest
  `821b91108848b98a`, unchanged after `migrate.test.ts` 27/27 re-applied everything.
- Post-`0055` default check today: 0 rows.

**Application-role and isolation tests.**
- Before D17's fix, as the app role: 29 failed | 103 passed (a 42501 where a 23503 was expected).
- After: privilege + foreign keys 134/134; isolation 86/86 (the no-context insert per table gets 42501,
  `rls-organization-isolation.application-role.test.ts` around `:129-182`); on-conflict 14/14.
- Final re-run after review: app-role files 245/245; owner QA guard-drift + migrate 48/48.
- QA live: guard-drift 21/21, do-nothing 11/11.

**Full suites and gates.**
- Full persistence suite as owner: 380 passed | 4 skipped files; 12964 passed | 235 skipped tests; exit 0. This is
  regression evidence, not RLS evidence (D4).
- `pnpm check` (offline) exit 0: domain 15954; persistence 10512 (2838 skipped); 4660; web 39645 (2 skipped).

**Drill (W8b-16, on `w8a` by D16).**
- Disable: 211 ms. After it, 0 tables with RLS and 0 forced; the app role sees 1320 price-book versions.
- F-1 as owner while disabled: 94/94.
- Re-enable: 441 ms, 27/27, digest unchanged.

**E2E.**
- First app-role run (`w8a-e2e-app`): 791 failed | 515 passed. Every database error was a "permission denied" from fixtures
  running as the app role (QA1.1); none mentioned row-level security. The server wrote correctly: 936 org-2 designs, 31
  CSP reports, 31 contacts, 487 rate-limit counters.
  - **Cleanup** (coordinator yes): 936 designs (plus 111 share links by cascade), 31 CSP reports, 31 contacts, 481
    rate-limit counters. The coordinator expected 487 counters; the 6 whose windows closed before the run were left
    (deviation).
- Split run (`w8a-e2e-split`, at `5d4e8c51`, ruling 2a): 2 failed | 27 skipped | 1617 passed (30.9 min). Zero RLS, 42501 or
  "permission denied" messages. The two reds were `cabinet-canvas-handles.desktop` timing budgets (1491 and 1884 ms
  against 1200); a re-run alone passed 14/14.
  - Owner counts afterwards were back to 0 for test organizations, designs, share links, org-2 accounts and org-2 CSP
    reports. Contacts went 2 to 3 and rate-limit counters 6 to 15: pre-existing behaviour (backlog 398).

**Raw-driver openers (the close-report list).** Every one in W8b's own files was fixed to use the guarded opener, and a
source test now forbids raw openers in those nine files. About 350 pre-existing raw calls were left, mostly in
`application-role-privileges.test.ts`, plus `src/migrate-status.ts`. The runbook scripts in
`docs/runbooks/design-db-restore.md` (lines 346, 790, 1121) use `neon(` by design. The census scanner's gap was closed by option (a), `3f7952f6` (§13); option (d) is backlog 399, for the M18 test audit.

**Deviations, with rationale.**
- Drill on `w8a`, not `m18_test` (Q2, D16): applying `0054` on the shared database before the merge breaks every un-rebased
  branch. The `m18_test` drill is the coordinator's at merge.
- D5 rewritten from measurement (above); D8's validity rule is stricter; R1.4's wrong section reference left frozen.
- Cleanup left 6 rate-limit counters (above).
- M-3's equality rule replaced (R1.7; parent amendment).
- Option (c) rests on Q8, a coordinator ruling and not an owner ruling.

**Open gates and deferred work.**
- **S0.1 on preview and production** (owner-run). W0's database is recorded as unknown; both readings of `staging-boss`
  are in ADR 0197's note. Owed before §5.4 runs there (D15).
- **`m18_test`**: the coordinator applies `0054` and runs the drill at merge. First run `migrate:attended-pending-check
  test` read-only and expect exit 1 naming `0054` alone (Q9).
- **At merge:** revert `f8d9066a`.
- **Owner to be told:** option (c) as d5's mechanism is not an owner ruling (Q8).
- **W9:** `0055`, and the reapply arm's reliance on the owner's `BYPASSRLS` (ADR 0042 note).
- **Backlog 398 to 400** (new, no owner yet).
- ADR 0013's note (restore scripts changed, D11): the drills are owed by the owner at M18's close.

**Documentation updated:** this file (banner, §5 amendments, §13, §14, §15 item 11, §16); the parent plan (three dated
amendments); ADR 0096, 0197, 0008 and 0042 (dated notes); `docs/STATUS.md`; `docs/BACKLOG.md` and `docs/backlog/open.md`
(398 to 400); the W8a plan's §15 (one dated line). Not touched: the runbooks, `docs/milestones/done`, `docs/archive`, any
code or test.
**Done by the coordinator of this wave, not the scribe:**
- `ci-and-local-gates.md`: the unattended check's two halves, done in S2 (`c3f97382`).
- `environments-and-resources.md`, *M18 databases*: the W8b use of `w8a`.
- ADR 0013: the dated note.

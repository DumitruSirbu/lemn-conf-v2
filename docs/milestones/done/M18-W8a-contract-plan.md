# M18 W8a — Contract and foreign keys (wave plan)

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

> **STATUS (amended 2026-12-15): implemented, QA'd and reviewed on branch `claude/m18-w8a-contract-fks-02c6ac` at
> `422d98d2`; NOT MERGED. Closed: the close gates and W8a-29 have run; see §15.** *(Original banner, kept:)*
> **PLANNED 2026-12-14, nothing built.** Wave plan for M18 wave W8a (`docs/WORKFLOW.md` step 1). The parent
> plan is [`M18-multi-tenant-foundation.md`](M18-multi-tenant-foundation.md): §5.1 (rows `0048`–`0053`), §5.4, §6 (the
> W8a row and *ADR amendments owed*), §7 (F-1, F-3, F-5 to F-8, *The expand window*, *Column grants*, T-5, W7-1, W7-2,
> W8-1) and §8 (*W8a–W9*). Governing records: ADR 0197 (d10, d11), ADR 0096 (d5, d8), ADR 0042 (d4), ADR 0008, ADR 0162.
> Branch `claude/m18-w8a-contract-fks-02c6ac`, base `ab32b1f9` (= `m18-multi-tenant-foundation`). **Tier: Full +
> mini-review** (persistence, schema, customer data). The parent plan wins wherever this file disagrees with it; a
> disagreement found while working goes back to the architect and is not re-decided in place.

**Evidence tiers.** **[src]** = read at `ab32b1f9` on 2026-12-14 (file and line). **[doc]** = quoted from a document,
named. **[inf]** = the architect's reasoning, given with what would falsify it. **[git]** = a `git` or `gh` command run by
the architect on 2026-12-14. **[pg]** = the PostgreSQL 18 manual, fetched 2026-12-14 from
`postgresql.org/docs/18/sql-altertable.html` and `…/protocol-error-fields.html`.

## 1. Goal

Make every key that ADR 0197 d10 calls per-organization **only** per-organization. Give every tenant table a foreign
key to `organizations`. Make every foreign key that references a tenant table include `organization_id`. All of this is
in six **attended** migrations, `0048`–`0053`, applied in one runner invocation (§5.4 step 3).

Then remove the expand-window code that W4a–W6b wrote for the old keys. Flip every test arm that pinned an
expand-window state. Run the success arms that could not run before the contracts: F-1 with B's singletons and draft,
F-3, F-5's same-key cases, F-6, F-7, F-8.3, T-5, the digest's Neon success arm, and W7's two deferred job arms.

**Nothing Lemnaria's users see changes.** Organization 2's rows, answers and conflict behaviour stay as they are; only
the keys under them become per organization.

## 2. Scope

**In.**
- Migrations `0048`–`0053` (§3), their text tests, the attended-file mechanism (D1) and the static test fallout (§4.1).
- The pre-flight query (D8) and its tests.
- A rolled-back rehearsal of `0001`–`0053` in a scratch schema (D9). Then a live apply on the database the
  coordinator approves (Q1).
- W8-1 (parent §7), checked against the catalogue and an independent table list.
- Persistence code: the expand-window handling of W5 (C4, K2, K4) and the matcher name sets of W4b, W6a, W6b and W5
  (§3.8).
- Every item earlier waves deferred to W8a. Each is listed in §6 with its criterion, or with the reason it is dropped.

**Out (named so nobody builds them here).**
- `0054` (policies, W8b) and `0055` (no default, W9). The deploy-order runbook section and the break-glass runbook
  (W8b). The pre-flight is **embedded** by W8b's section, not written there (D8).
- **New foreign keys between tenant tables that have none today.** This covers the draft or head to versions, the
  working copies to presets, the head to changes, and the six shape-checked tables of ADR 0197 d10 (`design_notes`,
  `design_request_states`, `design_staff_seen`, `design_price_notices`, `preset_working_copies`,
  `staff_audit_events`). None of these exists in source: the only foreign keys in `migrations/` are `0006:61`,
  `0010:43`, `0013:45`, `0014:41`, `0027:78`, `0030:51` and `0036:39` [src]. ADR 0197 d10 says adding one *"is a new
  behaviour (it blocks deletes) and is not decided here"* [doc]. So W6a's notice cross-stamp (W6a Q8), F-8.1 and F-8.2
  stay as their waves left them.
- Any change to `migration-safety.ts`, the `migrate:unattended-check` CLI or `deploy.yml` (D1).
- Any grant. W8a changes no column or table privilege (W8a-25).
- ~~`it.fails("sends no mail at all")` (W4b-11 b, pending an equal-work ruling) and the four census-evasion `it.fails`
  (coordinator-assigned). Both are left untouched; see Q9.~~ *Amended 2026-12-14 (coordinator):* the four census-evasion `it.fails`
  (coordinator-assigned) are left untouched. `it.fails("sends no mail at all")` is moot (Q9 ruling, §13). If it now
  passes, and so turns red, W8a deletes it and records why: `0048` makes its premise unreachable, so it protects
  nothing. If it still fails as expected, it is left alone and noted for the test audit.
- Applying anything to `lemn_conf_m18_test`, `lemn_conf_m18_dev`, preview or production. That is the coordinator's
  call (Q1, Q7, Q8) or the owner's (§5.4).

**Must not happen.**
- A live suite run in a checkout holding `0048` while the run reaches `lemn_conf_m18_test`. Every live file calls
  `runMigrations` in `beforeAll` (e.g. `migrate.test.ts:168`, `qa-m18-w4a-share-issue-over-foreign-link…:53` [src]),
  so one such run applies `0048`–`0053` there and breaks W7 and every pre-W8a branch.
- ~~**A push of a commit holding `0048` before Q7, unless no database env is present.**~~ *Amended 2026-12-14 (coordinator):* **Any push by
  W8a.** W8a never pushes (Q7 ruling, §13); the coordinator merges it into M18 once W7 has merged and the pre-flight
  is clean. The hazard below is why a push from a checkout holding `0048` is dangerous, whoever makes it: `.githooks/pre-push` runs
  `scripts/local-ci.sh`, whose `test` and `e2e` gates (`:127`, `:143` [src]) run the persistence suites. Those suites
  read `TEST_DATABASE_URL` from the process env, or from `.env.test.local` at the checkout's root (`load-env.ts`
  [src]). The push would therefore apply `0048` wherever that env points.
- A test whose expected FK or table list is derived from the migration it checks (parent §8).
- A pre-flight that counts 0 because nothing was planted.
- A matcher left accepting a name no database can report after W8a.
- A W7-touched file edited before W7 merges (§7, *W7 overlap*).
- A test writing into organization 2 outside an existing Lemnaria arm. A test organization with id 2 (ADR 0151).

## 3. The migrations

### 3.1 Facts the SQL rests on

**Key and constraint names.** Each name below must be read from the catalogue before any apply (W8a-2). An **[inf]**
name is PostgreSQL's default and is not spelled out in its file.

| Object | Name | Kind | Source |
| --- | --- | --- | --- |
| accounts e-mail key | `accounts_email_normal_form_is_unique` | constraint (inline `unique`) | `0012` [src] |
| the three singleton PKs | `price_book_draft_pkey`, `catalogue_availability_head_pkey`, `kitchen_defaults_pkey` | PK | `0024`, `0025`, `0029` [inf] |
| price version sequence | `price_book_versions_sequence_number_is_unique` | constraint | `0023` [src] |
| availability change PK | `catalogue_availability_changes_pkey` | PK | `0025` [inf] |
| preset sort position | `presets_sort_position_unique` | **index**, not a constraint (`create unique index`) | `0031` [src] |
| translation sequence | `translation_versions_sequence_number_is_unique` | constraint | `0034` [src] |
| translation PK | `translation_versions_pkey` | PK | `0034` [inf] |
| translation draft PK | `translation_draft_pkey` | PK | `0035` [inf] |
| contact PK | `contact_submissions_pkey` | PK | `0008` [inf] |
| contact reference | `contact_submissions_reference_is_unique` | constraint | `0008` [src] |
| digest round PK | `staff_change_digest_rounds_pkey` | PK | `0027` [inf] |
| digest entry PK | `staff_change_digest_entries_pkey` | PK, named in the file | `0027` [src] |
| CSP ring PK, cursor PK | `csp_reports_pkey`, `csp_report_cursor_pkey` | PK | `0009` [inf; asserted live by `qa-m18-w1-organization-tables…:257-264` [src]] |
| share-link FK | `design_share_links_design_id_fkey` | FK | `0006` [inf] |
| thumbnail FK | `design_thumbnails_design_id_fkey` | FK, named in the file | `0030` [src] |
| session FK, token FK | `account_sessions_account_id_fkey`, `account_email_tokens_account_id_fkey` | FK | `0013`, `0014` [inf] |
| view FK | `contact_submission_views_client_request_id_fkey` | FK | `0010` [inf] |
| digest entry FK | `staff_change_digest_entries_day_key_fkey` | FK | `0027` [inf] |
| expand indexes | the 16 of `0043`–`0047` and the 2 of `0042` | unique indexes | [src; listed in `qa-m18-w1-organization-tables…:55-75`] |

**What PostgreSQL does** [pg]:
- `ADD [CONSTRAINT name] PRIMARY KEY USING INDEX index_name`: *"If a constraint name is provided then the index will be
  renamed to match the constraint name. Otherwise the constraint will be named the same as the index."*
- The index *"cannot have expression columns nor be a partial index"*.
- *"If PRIMARY KEY is specified, and the index's columns are not already marked NOT NULL, then this command will
  attempt to do ALTER COLUMN SET NOT NULL against each such column."*
- *"DROP CONSTRAINT … drops the specified constraint on a table, along with any index underlying the constraint."*
- In an error report, *"Constraint name … (For this purpose, indexes are treated as constraints, even if they weren't
  created with constraint syntax.)"*. So a violation of a unique index that is not a constraint reports the index's name.

**Which FKs block a drop.** Six foreign keys exist [src, above]. Only two reference a key that W8a drops:
- views → `contact_submissions (client_request_id)`;
- entries → `staff_change_digest_rounds (day_key)`.

Both are in `0052`. The four in `0051` reference `designs (id)` and `accounts (id)`, which stay (ADR 0197 d10). They
are replaced because a foreign-key check bypasses row security (d10 [doc]), not because their target goes.

**Not yet measured** [inf, each falsified by the rehearsal, D9]:
- A foreign key may reference a plain unique index; `0043`'s header assumes so.
- A unique index that a foreign key already references can be promoted to a primary key.
- On PostgreSQL 18.7, `singleton` keeps or loses `attnotnull` when its primary key is dropped. PostgreSQL 18 moved
  `NOT NULL` into `pg_constraint` (release notes [pg]); the manual read does not settle it.

### 3.2 Rules every file follows (D2, D3, D5, D6)

- **Promotion takes no `CONSTRAINT` clause**, so each new PK keeps its expand index's name (D2).
- **Every statement is re-runnable** (D3):
  - `drop constraint if exists` or `drop index if exists`;
  - each promotion and each new FK inside a `DO` block guarded on `pg_constraint` by `conname` **and**
    `conrelid = '<table>'::regclass`.

  The `conrelid` clause is load-bearing. Without it, a scratch-schema rehearsal would see `public`'s constraint of the
  same name and skip its own.
- Per table, the order is: add the composite FK beside the old one; drop the old FK; drop the old key; promote. FKs
  are added **valid**: no `not valid` (D5).
- `on delete`: `no action` for every FK to `organizations`. Each composite keeps its old FK's action: `cascade` on four,
  `no action` on the digest entries (D6).
- Each header states: attended (ADR 0096 d5); applied only by the runner in §5.4 step 3's one invocation; frozen once
  applied anywhere; and, for `0052` and `0053`, *pre-M18 code does not tolerate it*.

### 3.3 `0048_accounts_keys_contract.sql`

```sql
alter table accounts drop constraint if exists accounts_email_normal_form_is_unique;
```

After it, `accounts_organization_email_normal_form_unique` (`0044`) is the only e-mail key. It stays an index, and its
name is what a violation reports [pg].

### 3.4 `0049_price_dashboard_keys_contract.sql`

```sql
alter table price_book_draft drop constraint if exists price_book_draft_pkey;
alter table price_book_draft alter column singleton set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'price_book_draft_organization_unique'
                 and conrelid = 'price_book_draft'::regclass) then
    alter table price_book_draft add primary key using index price_book_draft_organization_unique;
  end if;
end $$;
-- the same three statements for catalogue_availability_head (…_organization_unique)
-- and kitchen_defaults (…_organization_unique)
alter table price_book_versions drop constraint if exists price_book_versions_sequence_number_is_unique;
alter table catalogue_availability_changes drop constraint if exists catalogue_availability_changes_pkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'catalogue_availability_changes_organization_revision_unique'
                 and conrelid = 'catalogue_availability_changes'::regclass) then
    alter table catalogue_availability_changes
      add primary key using index catalogue_availability_changes_organization_revision_unique;
  end if;
end $$;
```

The `singleton` column, its default `true` and its `check (singleton)` stay (parent §5.1;
`price-book-statements.ts:411` returns it). `set not null` makes "the column is never null" hold whatever PG 18.7 does
to `attnotnull` on the PK drop (D7). `price_book_versions_organization_sequence_number_unique` stays a unique index.

### 3.5 `0050_presets_and_translations_keys_contract.sql`

```sql
drop index if exists presets_sort_position_unique;
alter table translation_versions drop constraint if exists translation_versions_sequence_number_is_unique;
alter table translation_versions drop constraint if exists translation_versions_pkey;
do $$ … add primary key using index translation_versions_organization_id_unique … $$;   -- guarded as in 3.4
alter table translation_draft drop constraint if exists translation_draft_pkey;
alter table translation_draft alter column singleton set not null;
do $$ … add primary key using index translation_draft_organization_unique … $$;
```

`presets_organization_sort_position_unique` is partial, so it cannot be promoted [pg]. It stays the per-organization
sort key as an index; no statement uses `sort_position` as a conflict target (W6b D3 d [doc]).

### 3.6 `0051_organization_foreign_keys.sql`

One guarded `DO` block per foreign key, so a re-run skips it. For each of the 27 tables in
`tests/support/tenant-tables.ts` [src]:

```sql
do $$ begin
  if not exists (select 1 from pg_constraint where conname = '<table>_organization_id_fkey'
                 and conrelid = '<table>'::regclass) then
    alter table <table> add constraint <table>_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
```

Then the four composites, each followed by the drop of the FK it replaces:

| New FK (guarded add) | Columns → parent | On delete | Then drop |
| --- | --- | --- | --- |
| `design_share_links_organization_design_fkey` | `(organization_id, design_id)` → `designs (organization_id, id)` | cascade | `design_share_links_design_id_fkey` |
| `design_thumbnails_organization_design_fkey` | same → `designs (organization_id, id)` | cascade | `design_thumbnails_design_id_fkey` |
| `account_sessions_organization_account_fkey` | `(organization_id, account_id)` → `accounts (organization_id, id)` | cascade | `account_sessions_account_id_fkey` |
| `account_email_tokens_organization_account_fkey` | same → `accounts (organization_id, id)` | cascade | `account_email_tokens_account_id_fkey` |

The parents' keys are `0043`'s `designs_organization_id_unique` and `0044`'s `accounts_organization_id_unique`. Both
stay unique indexes, and `designs_pkey (id)` and `accounts_pkey (id)` stay global (ADR 0197 d10; SEC S5). The longest
name here is `catalogue_availability_changes_organization_id_fkey`, at 51 characters; the text test asserts that every
name is at most 63.

### 3.7 `0052_contact_and_digest_keys_contract.sql`

```sql
do $$ … add constraint contact_submission_views_organization_request_fkey
        foreign key (organization_id, client_request_id)
        references contact_submissions (organization_id, client_request_id) on delete cascade … $$;
alter table contact_submission_views drop constraint if exists contact_submission_views_client_request_id_fkey;
alter table contact_submissions drop constraint if exists contact_submissions_pkey;
alter table contact_submissions drop constraint if exists contact_submissions_reference_is_unique;
do $$ … add primary key using index contact_submissions_organization_client_request_id_unique … $$;
do $$ … add constraint staff_change_digest_entries_organization_day_fkey
        foreign key (organization_id, day_key)
        references staff_change_digest_rounds (organization_id, day_key) … $$;   -- no action, as 0027's
alter table staff_change_digest_entries drop constraint if exists staff_change_digest_entries_day_key_fkey;
alter table staff_change_digest_entries drop constraint if exists staff_change_digest_entries_pkey;
do $$ … add primary key using index staff_change_digest_entries_organization_day_design_unique … $$;
alter table staff_change_digest_rounds drop constraint if exists staff_change_digest_rounds_pkey;
do $$ … add primary key using index staff_change_digest_rounds_organization_day_key_unique … $$;
```

`contact_submissions_organization_reference_unique` stays an index. It is now the only reference key.

**Fallback order (D5),** used only if the rehearsal shows PostgreSQL refusing to promote an index that a foreign key
references:
1. drop the old FK;
2. drop the old key;
3. promote;
4. add the composite FK.

The file is still one transaction, so no other session sees the state between the steps.

### 3.8 `0053_csp_keys_contract.sql`

```sql
alter table csp_reports drop constraint if exists csp_reports_pkey;
do $$ … add primary key using index csp_reports_organization_slot_unique … $$;
alter table csp_report_cursor drop constraint if exists csp_report_cursor_pkey;
alter table csp_report_cursor alter column singleton set not null;
do $$ … add primary key using index csp_report_cursor_organization_unique … $$;
```

The ring's checks stay: `slot` between 0 and 9 999, and `slot = report_number % 10000` [src: `0009`]. So each
organization's ring holds at most 10,000 rows (ADR 0162, parent §5.1).

### 3.9 Matchers after W8a: each accepts exactly one name (D2)

| Matcher | File [src] | Accepted after W8a | Dropped |
| --- | --- | --- | --- |
| E4 `isAddressTakenViolation` | `neon-account-email-change.ts:50-53,177-186` | `accounts_organization_email_normal_form_unique` | `accounts_email_normal_form_is_unique` |
| C5 reference redraw | `neon-contact-submission-store.ts:70-73,236-242` | `contact_submissions_organization_reference_unique` | `contact_submissions_reference_is_unique` |
| C4 lost same-id race | `neon-contact-submission-store.ts:83-84,244-250` | **removed**: the composite PK is the arbiter | the constant and `LOST_SAME_ID_RACE` |
| K2 lost same-day race | `neon-kitchen-change-store.ts:76-77,251-258` | **removed** | the constant and `LostSameDayRace` |
| Price publish sequence | `price-book-statements.ts:31-41`, `neon-price-book-store.ts:280-287` | `price_book_versions_organization_sequence_number_unique` | `SEQUENCE_NUMBER_IS_UNIQUE` |
| Translation publish sequence | `translation-statements.ts:27-36`, `neon-translation-store.ts:84,295-300` | `translation_versions_organization_sequence_number_unique` | `TRANSLATION_SEQUENCE_NUMBER_IS_UNIQUE` |

The W5 close record speaks of *"the `MAX_REFERENCE_PROPOSALS` handling of `contact_submissions_pkey`"* (W5 plan
§14.4–14.5 [doc]). HEAD differs. Source handles the race as `LOST_SAME_ID_RACE` on the **per-organization** index
name. The name `contact_submissions_pkey` appears only in `neon-contact-submission-store.driver.test.ts` [src: grep].
The checklist item is therefore read as "remove C4's race re-send", which is the row above. The driver test's fixture
is updated with it.

No production matcher reads `catalogue_availability_changes_pkey`, `staff_change_digest_rounds_pkey` or
`translation_versions_pkey`. They appear only as fixture strings in mocked-driver tests [src: grep], which keep passing
because the name is not read.

## 4. Fallout and inventory

### 4.1 Static tests that go red when `0048` exists [src; S1 measures the full set, R4]

- `migration-safety.test.ts:29-37` — every file clears the screen → replaced by D1's test.
- `migration-files.test.ts:23-27` and its file-name list — versions 1..47 → append 48–53.
- `migrate.test.ts`, `ALL_MIGRATION_FILE_NAMES` (`:61-109`) → append six names.
- `migration-0043-0047-text.test.ts:226` — `version >= 43` has no upper bound → bound it at 47. The bound narrows
  the selection; it does not weaken the assertion.
- `migration-0008-text.test.ts:31-40,273-290` — the tripwire: `0051` and `0052` name `contact_submissions`. Both are
  read against ADR 0153 d1: no constraint may read `notified_at` or a personal column. Then they are added to
  `LATER_MIGRATIONS_READ_AGAINST_THE_RULE`, with a check per file as for the earlier entries.
- `qa-m13-w5c-working-copy-table.adversarial.test.ts:80-89` — "named by no other migration but 0041". `0051` names
  `preset_working_copies` → the test gains `0051` with a check that its one statement on the table is the FK to
  `organizations`.

**Checked and clear** [src]: `support/migration-ledger-probe.ts:75-86` and `support/synthesised-migration-file.ts:15-27`
compute the highest version. `qa-m18-w1-directory…:146` is bounded to 36–42; `qa-m18-w1-organization-tables…:47` to
36–42. `neon-configuration-repository.revision-migration.test.ts:120` filters `>= 4` and is dynamic.
`qa-7t-s3-schema-status` is dynamic. `presets-delete-grant-runbook.test.ts:213` looks for `delete from presets` and
`grant`, neither of which appears.

### 4.2 Live tests that the contract turns red (by design, flipped in S3 and S4)

This is a first list, not the whole one; S2b measures the rest. One plant per migration:
- **`0049`** — W6a-11's expand-window seed arm and `dashboard-contract-support.ts:57-72` (`rivalOf` skips).
- **`0050`** — W6b's band arms (D3 b, c).
- **`0051`** — `qa-m18-w5-cross-linked-rows…:383-470` (mixed session);
  `support/qa-m18-w4a-share-cross-stamp-contract.ts`; `qa-m18-w4a-share-issue-over-foreign-link…`;
  `support/qa-m18-w3-cross-stamp-contract.ts` live runner (thumbnail ruling e).
- **`0052`** — `qa-m18-w5-cross-linked-rows…:344-385` (an entry on A's round) and `:499-535` (the two-organization
  claim race); D-2 in `neon-kitchen-change-store.live.test.ts`; `neon-contact-submission-store.test.ts:161`;
  `support/sent-kitchen-view-repository-contract.ts:210-260` (R7 / A-14).
- **`0053`** — `qa-m18-w1-organization-tables…:213-264`, which asserts the old `csp_*_pkey` and `is_primary: false`.

`qa-m18-w1-organization-tables…:198-211` asserts the 18 index names touching `organization_id`. Under D2 it stays green.
Under the rejected alternative of D2 it would not.

### 4.3 Comment drift to correct (each is wrong today) [src]

- `qa-m18-w4a-mint-foreign-id…:52` reads *"`designs.id` is a global key until `0052`"*. It is global permanently
  (ADR 0197 d10; SEC S5).
- `price-notice-statements.ts:9-12` reads *"Both conflict clauses are owed to W8a … until `0049`"*. No migration
  changes `design_price_notices`' key, so the clauses are permanent.
- `sent-kitchen-view-statements.ts:7`, `contact-parent-of-organization.ts:19` and
  `fake-sent-kitchen-view-repository.test.ts:147` read *"until `0051`"*. The view and request keys change in `0052`.
  The W4a plan's R7 *"closed by 0051"* is likewise `0052`.
- `application-role-privileges.test.ts:2400` reads *"before `0049`"* for the translation draft. It is `0050`.

## 5. Decisions (all dated 2026-12-14)

| # | Decision | Alternatives rejected | Why |
| --- | --- | --- | --- |
| **D1** | **Attended files are recorded by name in the test; the screen is unchanged.** `migration-safety.test.ts` hard-codes `ATTENDED_MIGRATIONS` = the six file names. It asserts:<br>• the set of files the screen refuses **equals** that list, in both directions;<br>• every refusal of an attended file begins with its file name;<br>• every other shipped file clears.<br>`migration-safety.ts` and the CLI are untouched. From the commit holding `0048`, `migrate:unattended-check` exits 1 naming the six; `deploy.yml:110` stops there, and the owner applies the files by hand per §5.4 (ADR 0096 d5: *"The pipeline must **refuse** such a file rather than run it"* [doc]). `0054` and `0055` will append to the list | (a) An allowlist inside the screen: it bends the screen into accepting `drop`. (b) A list derived from the refusals: it cannot fail. (c) Screening only pending files: it needs a database read in a static check. That is a pipeline design, not a contract, so it is routed (Q5) | ADR 0096 d5 is satisfied as written. The test is independent of the screen's output, so a screen that started accepting a contract, or refusing an expand, goes red |
| **D1, consequence** | The screen reads **every** file in the checkout, not the pending ones (`migration-safety.ts:648`; the CLI calls `unattendedMigrationRefusals(readMigrationFiles())` [src]). So `deploy.yml`'s check fails on **every** run from `0048` on, even after the owner has applied the files. `deploy.yml` is manual-only and inert (parent §3), so nothing breaks today. ~~Recorded on ADR 0096 (§10) and put to the owner (Q5)~~<br>*Amended 2026-12-14 (coordinator):* this is an **M18 deploy blocker** (Q5 ruling): a pipeline that refuses every run from `0048` means M18 cannot ship. W8a changes neither `deploy.yml` nor the screen. The problem and the fix options are in §5.1; the coordinator raises it with the owner | — | `0048` is the first attended file the repository has ever had (the test asserts `0001`–`0047` all clear [src]), so no earlier record covers this |
| **D2** | **Promote with no `CONSTRAINT` clause; keep every expand index's name.** Each new PK is named after its index [pg]. Every matcher keeps exactly its per-organization name (§3.9). `qa-m18-w1`'s 18-name index census stays valid | Name each new PK `<table>_pkey`. Rejected on three counts:<br>• A re-run's `drop constraint if exists <table>_pkey` would then drop the **new** key, defeating D3.<br>• It renames 10 indexes that tests and matchers already name.<br>• `contact_submissions_pkey` would silently change meaning from `(client_request_id)` to `(organization_id, client_request_id)` (ADR 0121: a thing is identified by what it is) | One name per matcher, with no re-run hazard and no name whose meaning changes |
| **D3** | **The attended files are re-runnable** (§3.2). Criterion W8a-3 applies the six twice and compares the catalogue | Plain `drop` and `add`. Rejected: `migrate.test.ts` forgets versions 2..N and re-applies every file (`:256-270`); a second run would fail and wedge the shared database | ADR 0042 d4's adoption by re-run, and the test that exercises it, must keep working. **Known limit, recorded:** re-running `0031` re-creates the global `presets_sort_position_unique` before `0050` drops it again. That re-creation fails if two organizations hold the same positioned `sort_position`, which becomes legal after `0050`. On the test database only organization 2 holds positions between files (test organizations are removed after each file) [inf: falsified by a leftover test organization's positioned preset]. ADR 0042 d4's *"safe for this file set"* claim therefore gains a dated note (§10) |
| **D4** | **The FK inventory is 27 plus six, from source** (§3.1, §3.6–3.7). No FK is added between tenant tables that have none (§2 *Out*) | The coordinator's brief lists draft→versions, working copies→presets and head→changes. None exists in source, and d10 rules adding one undecided | ADR 0197 d10 [doc] |
| **D5** | **Order: the composite FK beside the old FK, then drop the old FK, drop the old key, promote. FKs are added valid.** The rehearsal measures the order; §3.7's fallback applies only if PostgreSQL refuses | `not valid` plus a later `validate`. Rejected: each file is one transaction (`migrate.ts:163-171` [src]), so the lock is held until commit either way, and the tables are small. An FK left unvalidated would be a silent gap, which W8a-7 forbids. The pre-flight (D8) answers "would validation fail?" before the apply | Integrity is never weaker inside the transaction, and the apply either validates every row or aborts |
| **D6** | **`no action` on every FK to `organizations`; each composite keeps its old action** | `cascade` from `organizations`. Rejected: a mistaken organization delete would erase a tenant silently. P2's purge deletes children first (backlog 348) | Deleting an organization that still has rows fails loudly. That is also the test-cleanup tripwire |
| **D7** | **`set not null` on each `singleton` column whose PK is dropped** (`0049`, `0050`, `0053`) | Rely on whatever PG 18.7 does with `attnotnull`. Rejected: `check (singleton)` passes a NULL, so the column's meaning would hang on an unmeasured behaviour | The result is deterministic, and on a one-row table it costs nothing |
| **D8** | **The pre-flight ships with W8a; W8b's runbook section embeds it.** It is a new file, `docs/runbooks/m18-contract-preflight.sql`, with two read-only `select` statements:<br>(1) the **name check**: for every name `0048`–`0053` drops or promotes, whether it exists, resolved by `to_regclass` and `pg_constraint … conrelid = '<t>'::regclass`;<br>(2) the **violation counts**: one row per future FK (27 + six), each the count of rows that would fail it. Two kinds of row are counted: an `organization_id` with no `organizations` row, and a child whose `(organization_id, key)` has no parent | (a) W8b writes it. Rejected: S2 needs it before W8b exists, and W8a's own apply would go unchecked. (b) A persistence CLI. Rejected: more production code than a file the owner pastes into the Neon SQL editor. It can follow if W8b wants one | W8b owns "the deploy-order runbook section" (parent §6), and this keeps one writer per section. A violation aborts the runner partway through the invocation, and the pre-flight is what prevents that on a shared database.<br>*Amended 2026-12-14 (M1 review):* (R1.8) the W8b hand-off states that the pre-flight runs **before `0054`, as the owner** (a role that bypasses row security). Under forced RLS, a non-bypassing role reads every count as 0, so a clean result from such a role is not evidence |
| **D9** | **Database staging.**<br>*Amended 2026-12-14 (coordinator):* items (1) and (3) are superseded by the Q1 and Q2 rulings (§13); the original text stays struck through below.<br>• **(1′)** The rolled-back rehearsal runs in a scratch schema on **`lemn_conf_m18_w8a`**, not on `lemn_conf_m18_test`.<br>• **(2′)** The read-only pre-flight (`select`s only) runs against `lemn_conf_m18_test` through `withm18.sh owner`, and its counts are quoted.<br>• **(3′)** `lemn_conf_m18_w8a` exists. The coordinator created it on the test endpoint with the owner's approval. It is allowlisted on this branch by commit `d87dce9d` and migrated `0001`–`0047` from this branch before `0048` existed: *"applied 0001…0047 against lemn_conf_m18_w8a (0 already applied)"*; status *"level, ledger [1…47]"*. `app_m18`'s grants were mirrored from `m18_test` (*"source 198, target 198, missing 0, extra 0"*), and the privilege test before the contract gave *"Tests 100 passed (100)"* (`withm18.sh w8a-app`) [doc: the coordinator's ruling]. Wrapper modes: `withm18.sh w8a` (owner; sets no `DATABASE_URL`) and `withm18.sh w8a-app`.<br>~~(1) A **rolled-back rehearsal** on `lemn_conf_m18_test`, in a scratch schema inside one transaction that is always rolled back. It writes nothing that survives, and it reads and writes no ledger. This is `qa-m18-w1-organization-tables…:84-98`'s `inScratchSchema` pattern [src], and it needs Q2.<br>(2) A **read-only** pre-flight against `lemn_conf_m18_test`'s `public`, because the test organizations' orphans live there.<br>(3) The **live apply** on a fresh `lemn_conf_m18_w8a` (Q1), allowlisted on this branch only and removed in W8a's merge commit (W8a-27)~~ | Apply to `lemn_conf_m18_test` now. Rejected: it breaks W7 (open) and every pre-W8a branch, because the runner refuses a checkout older than the ledger (parent §4) | The offline work and the rehearsal run now; nothing shared changes until the coordinator rules |
| **D10** | **Matchers are trimmed to one name now (§3.9), and the expand-window handling is removed.**<br>**Consequence:** M18 code deploys at §5.4 step 2, onto a database holding only `0036`–`0047`. Until step 3 runs, a same-organization **race** reports the old key's name, or meets the old key as a non-arbiter 23505. In that window:<br>• the e-mail confirm answers a store error, not `invalid`;<br>• a same-id contact race loser answers a store error, not a replay;<br>• a same-day digest claim race fails loudly, not "already claimed";<br>• a same-organization publish race answers `database`, not `changed-meanwhile`.<br>The single-request paths are unchanged: each composite target has its index since `0045` [inf: the arbiter is inferred from a matching unique index, falsified by the rehearsal]. The window is minutes long and attended (Q6 [doc]) | Keep both names until the archive commit. Rejected unless the coordinator prefers it (Q4): every matcher then accepts a name that no database can report after step 3, which §2 forbids | The coordinator's brief asks for one name each. The window's cost is four rare race answers in one attended session; parent §5.4's *"M18 code tolerates? Yes"* at steps 1 and 2 gains this footnote (§10).<br>*Amended 2026-12-14 (coordinator):* accepted (Q4 ruling). The four races and their answers go into the deploy runbook's step notes. That section is W8b's, so W8a hands W8b the text in §5.2<br>*Amended 2026-12-15 (QA1.2):* the single-request claim is **falsified for C5**. A rehearsal probe at `0047` shows a held reference refused under `0008`'s global `contact_submissions_reference_is_unique`, not `0045`'s name, so one request that draws a held reference answers a store error in the window. Its odds are about one in 10¹² per stored request (40 random bits). It is §5.2's fifth row; the other single-request paths stand as [inf] |
| **D11** | **C4 drops its `do update` guard when its target becomes `(organization_id, client_request_id)`** | Keep it. Rejected: with an organization in the target, the guard is always true. Parent §5.2 asks for the guard only on a global key | Dead logic is removed |
| **D12** | **A test that plants a state the contract forbids:**<br>• its **Neon** arm asserts the plant is refused 23503, naming the new FK;<br>• its **fake** arm stays (the fakes model no FK) and is re-titled *"a state the database refuses since `00NN`; the fake keeps it to pin the join"* | Delete both arms. Rejected: the fake arm still guards the statement rule (a join naming the organization on both sides) | The Neon arm becomes proof that the contract closed the state. The fake arm still catches a join that drops the organization |

### 5.1 The deploy blocker: the screen refuses every run from `0048` (Q5)

*Amended 2026-12-14 (coordinator):* added for the Q5 ruling.

**The problem** [src]:
- `deploy.yml:110` runs `migrate:unattended-check`.
- The CLI screens `readMigrationFiles()`, which is every file in the checkout, not the pending ones
  (`migration-safety.ts:648`).
- From the commit holding `0048`, every deploy run therefore stops at that step, including runs made after the owner
  has applied `0048`–`0053` by hand.
- So the pipeline can never migrate or deploy M18 or anything after it.

ADR 0096 d5's intent is narrower [doc]: the pipeline must **refuse to run** a file that needs an operator. Once that
file is applied, there is nothing left to refuse.

W8a changes neither `deploy.yml` nor the screen (D1). The coordinator raises this with the owner. The fix belongs to
whichever wave the owner names, before M18's §5.4 runs.

| Option | What it does | Cost |
| --- | --- | --- |
| **(a) Screen only pending files, via the ledger** | The check reads `schema_migrations` through the migration credential `deploy.yml` already holds for `migrate:status` (`:117-124`). It screens `planPendingMigrations`'s result instead of every file | The screen gains a database read, and with it a connection-failure path. A static run with no credential (the persistence test) can no longer tell "clean" from "unread" without a second mode |
| **(b) An attended-range acknowledgement on the workflow** | A `workflow_dispatch` input names the attended files the owner has already applied by hand, e.g. `0048-0055`. The check then passes those names and still refuses any other | A typed input can be wrong. The input is not evidence that the files were applied, so it must be cross-checked against the ledger, which is option (a) again |
| **(c) Split the check in two (recommended)** | **(1) Static, no database:** every file is either clear or on a recorded attended list (D1's list, moved from the test into one exported constant both use). A file in neither fails, so a new destructive file cannot slip through unlisted. **(2) Pending, with the ledger:** in `deploy.yml`, just before `Migrate`, refuse if any **pending** file is attended. The message names the files and §5.4's runbook | Two commands instead of one. The attended list becomes production data, though still hand-written and reviewed |

**Recommendation: (c).** It is exactly ADR 0096 d5: the pipeline refuses to run an attended file and runs normally
once the owner has applied it. The static half keeps today's "no unreviewed destructive file" guarantee with no
database. The pending half reuses the ledger reading that `migrate:status` already does in the same job.

(a) alone loses the static guarantee. (b) trusts a typed value.

Whichever option is chosen amends ADR 0096 d5's mechanism, and that amendment is recorded as such (§10).

### 5.2 Hand-off to W8b: the four races and one single-request case in §5.4's step notes (Q4)

*Amended 2026-12-14 (coordinator):* added for the Q4 ruling. The deploy runbook's step section is W8b's (parent §6). W8a gives W8b
the text below, and W8b's runbook section carries it between step 2 (M18 code live) and step 3 (`0048`–`0053`). W8a
writes it into no runbook.

> **Between step 2 and step 3** (M18 code on the expand-only schema, minutes, attended), four same-organization
> **races** answer a store error instead of their normal answer, and so does one single-request case: a contact
> request whose freshly drawn reference is already held (fifth row) [live: QA1.2 probe].
>
> | Race | Normal answer | Answer in the window | Why |
> | --- | --- | --- | --- |
> | A confirmation or a revert of an e-mail change racing any write that takes the same address (another confirmation, a revert, a registration) | `invalid` | `AccountStoreError` (the route's store-failure answer) | `accounts_email_normal_form_is_unique` fires first, and the matcher accepts only `0044`'s name |
> | Two records of one contact request id | the replay | `ContactSubmissionStoreError` | the old PK `contact_submissions_pkey` is a non-arbiter, so 23505 |
> | Two digest claims of one day | `already-claimed` | the claim fails loudly (`DIGEST_CLAIM_FAILED`) | the old PK `staff_change_digest_rounds_pkey` is a non-arbiter, so 23505 |
> | Two publishes at one sequence number (price book or translations) | `changed-meanwhile` | `database` | the old global sequence constraint fires first, and the matcher accepts only the per-organization name |
> | A single contact request whose drawn reference is already held (40 random bits, so about one chance in 10¹² per stored request) | a new draw, then the recording | `ContactSubmissionStoreError` | `contact_submissions_reference_is_unique` (`0008`) fires first, and the matcher accepts only `0045`'s name |
>
> None writes a wrong row; each is a refused request. Run step 3 immediately after step 2 is verified, and do not
> treat a store error seen in that window as a defect without first checking whether it is one of these five.

## 6. Deferred items, one by one

| From | Item | Disposition | Criterion |
| --- | --- | --- | --- |
| W4a | Share `issue` statement (3), "on both arms" | Read as the fake and Neon arms of A-9 (R5). Their plant (B's link on **B's own** design under hash T) stays legal, because `token_hash` stays global (d10). Both are re-run unchanged after `0051` | W8a-21 |
| W4a | Mint's two targetless inserts | Stay targetless. After W8a, `designs`' unique indexes are exactly `designs_pkey (id)` and `designs_organization_id_unique` (catalogue); both are random-id keys | W8a-7 |
| W4a | The view insert | `on conflict (token_hash) do nothing` stays. A-13 stays green: the arbiter conflict skips the row before the FK check [inf]. A-14 / R7 flips (next row) | W8a-21 |
| W4a | R6, the cross-stamped share links | Neon arms assert 23503 on `design_share_links_organization_design_fkey`. Fake arms are kept and re-titled (D12). `qa-m18-w4a-share-issue-over-foreign-link` asserts the plant is refused | W8a-21 |
| W4a | R7, a view naming another organization's request | Closed by **`0052`** (not `0051`, §4.3). The Neon arm of A-14 answers `SentKitchenViewRepositoryError` and stores nothing, matching the fake's answer (W4a R7 [doc]) | W8a-21 |
| W4a / W3 | Thumbnail ruling (e) | The Neon plant is refused 23503 on `design_thumbnails_organization_design_fkey`. The fake arm is kept (D12) | W8a-21 |
| W4b | F-3 on Neon; W4b-11(b)'s Neon arm | A persistence live arm on test organizations | W8a-14 |
| W4b | `it.fails` flips | E-mail-change confirm (`email-change-cross-organization.test.ts:347-380`): the spy is deleted and the test becomes `it`. **A7 `address-taken`** is not an `it.fails` in source. It is the fake intercept describe at `organization-gate-…:439-476`, left untouched; F-3's Neon arm is the evidence. ~~The `it.fails("sends no mail")` inside that describe is not W8a's (Q9)~~ *Amended 2026-12-14 (coordinator):* that `it.fails` is moot (Q9 ruling): deleted with its reason if it now turns red; otherwise left and noted for the test audit | W8a-22 |
| W4b | A9, E1, S1 safe while the PK is the only unique index | Re-checked. W8a adds no unique index to `account_email_tokens` or `account_sessions`; the catalogue census lists exactly their PKs (plus `0006`'s partial index, which is not on these tables) | W8a-7 |
| W4b | K8's targetless `on conflict` | As for the mint: the `designs` unique-index census | W8a-7 |
| W4b | E4's 0044 name fired live; the old name dropped | Fired live; the old name is dropped (D10) | W8a-13 |
| W5 | Remove the expand-window handling | C4, K2, K4 and the C4 race. K1 and A2 stay permanent | W8a-12 |
| W5 | Flip: the claim race, `sent_count`, mixed session, D-2 | Each flipped (§4.2) | W8a-16, W8a-21 |
| W5 | `designs.id` stays global (SEC S5) | Catalogue check plus a live refusal | W8a-11 |
| W5 | F-5's same-key cases; F-8.3 | Live and fake | W8a-15 |
| W5 | D-2 replaced by the digest's Neon success arm | Store level | W8a-16 |
| W6a | Singleton success arms: F-6, F-1 with B's singletons | `rivalOf` throws instead of skipping; the Neon worlds supply a rival | W8a-17, W8a-18 |
| W6a | The notice acknowledgement under a test organization; the seed's success arm | Live | W8a-17 |
| W6a | `append-price-version-for-tests.ts`, per organization | `max(sequence_number)` filtered by `organization_id` | W8a-17 |
| W6a | The old name dropped from §5.3's accepted set | §3.9 | W8a-13 |
| W6a | The backup job's Neon arm (W7-2) | S5 | W8a-23 |
| W6b | F-1 with B's draft; F-7 | Live | W8a-18, W8a-19 |
| W6b | The publish's accepted sequence names | §3.9 | W8a-13 |
| W6b | D3(b)/(c) bands | Replaced by same-value plants. The "organization 2 holds no positioned preset" precondition is removed | W8a-19 |
| W6b | Orphans of removed test organizations | Pre-flight, then remediation by the owner (Q6). *Amended 2026-12-14 (coordinator):* remediation is not decided now (Q6 ruling). W8a writes an id-bound delete script and does **not** run it; at merge the coordinator takes the counts and ids to the owner | W8a-9 |
| W7 | Neon arms of `staff-change-digest` (after `0052`) and `backup-price-dashboard` (after `0049`) | S5, after W7 merges | W8a-23 |
| — | §5.4's pre-M18 tolerance claim for `0048`–`0051` | QA re-greps **`origin/main`** (pre-M18 code), not this branch | W8a-28 |

## 7. Acceptance criteria

"Live" means a Neon run as the **owner credential** on the approved database, unless "app role" is said. Every owner
read-back first asserts that the planted count is non-zero, and reads under the planted organization's context (parent
§7). Test organizations come from `createTestOrganizations` (ids ≥ 3, never 2; ADR 0151). Property tests use
fast-check, seeded.

**Migrations and their text (offline unless said)**
- **W8a-1.** Exactly six new files exist, `0048`–`0053`, named as in parent §5.1, contiguous after `0047`. Each
  file's `executableStatementsOf` equals §3's statements in order (text test). No executable statement **begins**
  with `insert`, `update`, `delete`, `grant`, `revoke` or `truncate`. No file contains `concurrently`, `create table`
  or `not valid`. `0051` and `0052` legitimately contain `on delete cascade`, so `delete` is judged by
  `migration-safety.ts`'s own rule: `rewritesExistingRows` strips an `on delete <action>` clause before testing [src:
  `:605-624`]. The text test removes `on delete (cascade|restrict|no action|set null|set default)` and then asserts
  that no `\bdelete\b` and no `\bupdate\b` remain. That rule excludes the bare word `on update`, which no W8a FK uses.
- **W8a-2.** **Before any apply**, the pre-flight's name check (D8 1) reports every name in §3.1 as present on the
  target database (quoted). This holds for the rehearsal's scratch schema, the approved database, and
  `lemn_conf_m18_test`'s `public` (read-only). A missing name stops the apply and goes back to S1.
- **W8a-2b (the apply runs over rows, never over empty tables).** In the rehearsal the sequence is:
  1. apply `0001`–`0047`;
  2. plant rows for organization 2 and two test organizations in **every table §3 touches**: each singleton (the seeds
     give organization 2's), the translation seed, a positioned preset, a price version, an availability change, a
     contact request with a view, a digest round with entries, a share link, a thumbnail, a session, an e-mail token
     and a CSP report with its cursor;
  3. assert each planted count is non-zero;
  4. apply `0048`–`0053`.

  Each planted row is still present afterwards (`row_to_json` before equals after), and every FK validated over it.
  An empty-table apply is not evidence for this criterion (parent §8).
- **W8a-3 (re-run).** In the rehearsal, over W8a-2b's populated tables, applying `0048`–`0053` a second time leaves
  the catalogue identical to after the first application. The catalogue is compared over:
  - `pg_constraint` (`conname`, `contype`, `conkey`, `confrelid`, `confkey`, `confdeltype`, `convalidated`);
  - `pg_index` (index name, `indisprimary`, `indisunique`, columns, predicate);
  - `attnotnull` of every column §3 touches.

  On the approved database, `migrate.test.ts`'s forget-and-reapply arm passes.

  D3's known limit is **measured, not inferred**, in the rehearsal. With two test organizations holding the same
  positioned `sort_position` after `0050`, `0001`–`0053` are re-applied. The expectation is that the re-run fails at
  `0031` with 23505. The measured outcome is quoted either way, and ADR 0042's note records what was measured, not
  the expectation.
- **W8a-4 (attended, D1).**
  - The set of files the screen refuses equals the hand-written six, in both directions.
  - Every refusal of those six starts with `"<fileName>"`, **including the double quotes**
    (`migration-safety.ts:161` builds it as `` `"${file.fileName}" ${refusal}` `` [src]). It is asserted with
    `startsWith`, never `toContain`.
  - Every other file's refusals are `[]`.
  - `migrate:unattended-check` exits 1 and names exactly the six (output quoted).
  - `git diff ab32b1f9 -- packages/persistence/src/migration-safety.ts .github/workflows/deploy.yml` is empty.
- **W8a-5 (names, D2).** After apply:
  - each promoted PK's `conname` equals its expand index's name;
  - no constraint named `price_book_draft_pkey`, `catalogue_availability_head_pkey`, `kitchen_defaults_pkey`,
    `catalogue_availability_changes_pkey`, `translation_versions_pkey`, `translation_draft_pkey`,
    `contact_submissions_pkey`, `staff_change_digest_rounds_pkey`, `staff_change_digest_entries_pkey`,
    `csp_reports_pkey` or `csp_report_cursor_pkey` exists;
  - no index named `presets_sort_position_unique` exists, and no constraint named
    `accounts_email_normal_form_is_unique`, `*_sequence_number_is_unique` or
    `contact_submissions_reference_is_unique` exists;
  - every name in §3.1 that W8a does not touch is unchanged.

**Foreign keys (W8-1 and around it)**
- **W8a-6 (W8-1, both directions, cannot pass vacuously).** One check function, parameterised by schema, compares the
  catalogue with the hand-written lists:
  - the set of base tables in the schema with an `organization_id` column equals `TENANT_TABLES`
    (`tests/support/tenant-tables.ts`, written out and not read from a migration [src]) **plus `organization_domains`
    exactly**. That table is the one hand-written exception: a platform host map whose `organization_id` points at an
    organization rather than stamping a tenant row (`0036:39` [src]). The exception mirrors
    `qa-m18-w1-organization-tables…:169-181`, which expects `[...TENANT_TABLES, "organization_domains"]` [src]. Of the
    other `PLATFORM_TABLES`, neither `organizations` nor `schema_migrations` has the column;
  - every tenant table has exactly one FK with `conkey = {organization_id}` to `organizations (id)`;
  - the set of FKs whose `confrelid` is a tenant table equals a hand-written `EXPECTED_COMPOSITE_FKS` of six entries
    (child, columns, parent, parent columns, on delete). It is checked in both directions, and in each,
    `organization_id` sits at the same position in `conkey` and `confkey`;
  - `organization_domains`' only FK is `0036`'s to `organizations (id)` (name read from the catalogue), and it is the
    only FK to `organizations` that is not one of the 27.

  The function runs once against the approved database's `public`, where it must find nothing missing. It also runs
  once against the rehearsal's scratch schema after a sabotage that drops one organization FK and adds one global FK to
  a tenant table, where it must report both (R6). A check that reports nothing under sabotage fails the criterion.
- **W8a-7.**
  - Every FK in the schema has `convalidated = true`.
  - The four `0051` composites and the views composite have `confdeltype = 'c'`; the entries composite and every FK to
    `organizations` have `'a'`.
  - The six d10 tables gain no FK other than the one to `organizations`.
  - Unique-index census: `designs` has exactly `designs_pkey (id)` and `designs_organization_id_unique`;
    `account_sessions` and `account_email_tokens` each have only their `token_hash` PK. This keeps A9, E1, S1, K8 and
    the mint safe.
- **W8a-8 (refusal, property).** For each of the six composite FKs, and for random distinct test organizations A and B:
  a child row stamped B that names A's parent is refused 23503, and the constraint is that composite. A row naming an
  `organization_id` absent from `organizations` is refused 23503 by `<table>_organization_id_fkey`.
  - **Every refusal asserts SQLSTATE 23503 and the exact constraint name**, never "refused".
  - The owner arm covers all 33 FKs.
  - The application-role arm covers only the tables `app_m18` may insert into, read from the privilege test's
    expected grant set; it cannot insert into the singletons or the CSP cursor. There, a 42501 would pass a bare
    "refused" vacuously. Each insert lists only columns the role holds `INSERT` on.
  - FK checks bind both roles, so the §8 anti-invariant holds.
  - Nothing persists.
- **W8a-9 (pre-flight).**
  - Both statements are `select`-only: `executableStatementsOf` shows two statements, both starting `select`.
  - The violation rows cover exactly the 27 + six future FKs, by a hand-written list.
  - In the rehearsal, one planted orphan (an `organization_id` deleted from `organizations`) and one planted
    cross-stamped share link each count **1**, against the FK they would break. Applying `0051` with those rows
    present raises 23503, and the transaction leaves no `0051` constraint.
  - Before any apply to `lemn_conf_m18_test`, the counts read there (read-only) are quoted. ~~A non-zero row is
    remediated only per Q6, then read again.~~ *Amended 2026-12-14 (coordinator):* for every non-zero row, W8a writes
    `docs/runbooks/m18-test-preflight-remediation.sql`, an id-bound delete script that is ready to run and that W8a
    does **not** run:
    - it names each row by its exact key, as read;
    - it counts before and after;
    - it aborts unless the before-count equals the count the pre-flight read;
    - its header says it needs the owner's explicit yes.

    The coordinator takes those counts and ids to the owner at merge (Q6 ruling). If the counts are all zero, no
    script is written, and that is stated.
- **W8a-10.** After apply, each of the ~~four~~ *Amended 2026-12-14 (M1 review):* (R1.4) **five** `singleton` columns has
  `attnotnull = true` and its `check (singleton)`. The five are three in `0049` (`price_book_draft`,
  `catalogue_availability_head`, `kitchen_defaults`), one in `0050` (`translation_draft`) and one in `0053`
  (`csp_report_cursor`). S2a asserts all five.
  Each holds organization 2's row unchanged, by an owner `row_to_json` before and after.
- **W8a-11 (`designs.id` stays global, SEC S5).**
  - `designs_pkey` is `(id)` alone; `design_staff_seen_pkey` and `design_request_states_pkey` are `(design_id)`
    alone.
  - A design row of B planted with an id that A holds is refused 23505 on `designs_pkey`.
  - `qa-m18-w4a-mint-foreign-id` stays green with its comment corrected.
  - *Amended 2026-12-14 (coordinator, W7 QA handover):* `accounts_pkey` is `(id)` alone after `0048`–`0053` (no W8a
    file touches it; `0051`'s composite target is the `0044` unique index `accounts_organization_id_unique`), and an
    account row of B planted with an id that A holds is refused 23505 on `accounts_pkey`. W7's module-state census
    allowlists `ACCOUNTS_COUNTING` on exactly this invariant, so a W8a change to it would have to be reported to W7.

**Code (S3)**
- **W8a-12 (W5's expand window removed).**
  - C4's target is `(organization_id, client_request_id)`, with no guard (D11).
  - `EXPAND_WINDOW_NON_ARBITER_NAME`, `LOST_SAME_ID_RACE` and `hasResentAfterRace` are gone from the contact store.
  - K2's target is `(organization_id, day_key)` and **named** (never targetless); the store's `LostSameDayRace`
    re-send is gone.
  - K4's target is `(organization_id, day_key, design_id)`; `foreign_entries` is gone from the statement and the store.
  - Statement tests pin the exact texts.
  - **Sabotage (R6):** restoring any one old target turns a live S4 test red. QA quotes the run.
- **W8a-13 (one name each).** Each matcher in §3.9 accepts exactly its one name:
  - a unit test feeds each dropped name and gets the non-matching answer (`AccountStoreError`, `database`, or no
    redraw);
  - live, a same-organization collision reports the kept name. For E4, the collision must reach the database (not the
    predicate) and `confirmEmailChange` answers `invalid`. Price and translation publish races answer
    `changed-meanwhile`;
  - the W6a §5.3 publish table and W6b D3(d) read one name.
- **W8a-14 (F-3, live).**
  - The same e-mail registers in test organizations A and B as two accounts.
  - A second registration in A answers `address-taken`, as before.
  - A's answer for an address B holds equals its answer for an unknown address.
  - B's row is byte-identical afterwards.
- **W8a-15 (F-5 same-key, F-8.3; live and fake).**
  - The same `reference` (forced proposer) and the same `client_request_id` are stored in A and B, each `isNew: true`.
  - A's record of B's `client_request_id` stores A's own row and leaves B's byte-identical.
  - A's repeat answers `isNew: false`.
  - A day key is claimed once per organization: A's second claim is `already-claimed`, and B's first is `claimed`.
- **W8a-16 (digest, live).** D-2's expand-window arm is replaced by the success arm on `aDayNobodyClaimed()`:
  - A, then B, each claim and record their own round;
  - the owner read shows exactly two rounds for the day, one each, with no organization 2;
  - each round's `sent_count` counts only its own entries.

  `qa-m18-w5-cross-linked-rows`' claim-race arm becomes: both organizations win their own day, and none answers
  `already-claimed`.
- **W8a-17 (price dashboard after `0049`, live).** F-6:
  - A's first-publish seed seeds version 1 at sequence 1 while B holds versions and a draft (both planted by the owner);
  - **A's own draft row is planted by the owner first**, as P2's onboarding would seed it. The seed's `based` CTE is
    `update price_book_draft … where organization_id = $org` (`price-book-statements.ts:~440-445` [src]), so with no
    draft row it updates 0 rows and A's book is seeded with no draft pointing at it. A second arm pins exactly that
    answer for an A with no draft, asserted against what the statement returns and not assumed;
  - A's draft's `base_version_id` is A's version 1 afterwards; B's draft is byte-identical;
  - organization 2's existing contract passes unedited.

  A test organization's notice acknowledgement answers `ok` with A's row. `appendPriceVersionForTests` numbers per
  organization: two organizations may both hold 1.
- **W8a-18 (F-1 with B's singletons and draft, live).**
  - `rivalOf` throws when no rival is supplied; it no longer skips.
  - Every Neon dashboard and translation contract run supplies a rival whose draft, head and defaults are planted.
  - The run reports **0 skipped** cases in those files (vitest output quoted).
  - A's writes leave B's singletons byte-identical.
- **W8a-19 (F-7, live).**
  - A's and B's preset positions both run 1..n.
  - Translation sequence 1 and the seed id `translationVersion001` exist in both A and B.
  - Organization 2's order and overlay are unchanged.
  - W6b's band plants are replaced by same-value plants.
- **W8a-20 (T-5 after `0053`, live).**
  - A and B each own a cursor (owner-planted).
  - A's report advances only A's cursor.
  - A and B hold the same slot at once.
  - A wraparound (report number 10 001) overwrites slot 1 within A only.
  - The catalogue shows the PK `(organization_id, slot)` and both ring checks.
  - Organization 2's ring is touched only by writer-marked rows the test removes (ADR 0162).
- **W8a-21 (plants the contract forbids, D12).** Every arm listed in §4.2 for `0051`/`0052` either:
  - asserts 23503 naming its new FK (Neon); or
  - is a fake arm re-titled per D12.

  A grep of the test tree for "expand window" afterwards lists only comments that a reviewer accepted as history.
- **W8a-22.**
  - The e-mail-change confirm arm is `it`, with no spy, and passes.
  - ~~`it.fails("sends no mail at all")` and the census-evasion `it.fails` are byte-identical to the base.~~
    *Amended 2026-12-14 (coordinator):* the census-evasion `it.fails` are byte-identical to the base. `it.fails("sends no mail at
    all")` is run once after S3b, and the result is quoted:
    - if it now passes (so the `it.fails` is red), it is deleted, and its commit and the close record give the
      reason: `0048` makes its premise unreachable, so it protects nothing;
    - if it still fails as expected, it is left byte-identical and noted for the test audit.
- **W8a-23 (S5, after W7 merges).** `staff-change-digest` and `backup-price-dashboard` run on Neon over two test
  manufacturers, with a directory listing only them (never organization 2). Each per-organization count equals the
  non-zero owner count under that organization's context. One injected failure leaves the other done, and the run
  answers failure (W7-1, W7-2).

**Process and privilege**
- **W8a-24.** Every drift in §4.3 is corrected.
- **W8a-25.** After the apply, `application-role-privileges.test.ts` passes **as the application role** with no
  expectation edited. It plans C4, K2 and K4's new targets. The grant set is unchanged, and no `REFERENCES` privilege
  is granted (`0036`'s header rule).
  *Amended 2026-12-15 (Review 1, N3):* one deviation from "no expectation edited". Two probes
  (`application-role-privileges.test.ts`, the C4 and K4 `insertTail`s) also name `organization_id` as an explicit
  column. The composite conflict target needs that column in the row; the grant asserted is unchanged.
- **W8a-26.** `git diff --name-only` of each slice committed before W7 merges contains no path in W7's diff
  (`git diff --name-only ab32b1f9...<W7 head>`).
- **W8a-27.** If `lemn_conf_m18_w8a` is used, `ALLOWED_TEST_DATABASE_NAMES` in W8a's merge commit equals its value at
  `ab32b1f9`.
- **W8a-28.** `rtk proxy git grep -n "on conflict" origin/main -- packages/persistence/src` shows no statement whose
  target or arbiter is a key `0048`–`0051` drops. This re-checks parent §5.4's pre-M18 tolerance claim for those files.
  Expected: only `0052` and `0053` are intolerable.
  *Amended 2026-12-14 (M1 review):* (R1.3) the re-check also greps `origin/main` for the **dropped names**: every constraint and
  index name `0048`, `0049`, `0050` and `0052` drop (§3.1), not only `on conflict`. The review found matchers on those
  names at four places on `origin/main`: `neon-account-email-change.ts:34`, `price-book-statements.ts:30`,
  `translation-statements.ts:25` and `neon-contact-submission-store.ts:56` [doc: M1 review, R1.3]. Pre-M18 code that
  reaches a contracted preview through another branch's preview therefore degrades the same-organization races
  exactly as D10 describes. The grep output is quoted, and every hit is listed against D10's four races.
- **W8a-29 (M-1 at W8a's close).** ~~The full e2e suite runs green against `lemn_conf_m18_dev`, which is still at `0047`,
  with W8a's code. No spec is edited except to pass an organization. This is exactly §5.4's step-2 window (M18 code
  on an expand-only schema), so it is also the evidence for D10's claim that single-request paths are unchanged
  there. `lemn_conf_m18_dev` receives `0048`–`0053` only per Q8, after the merge.~~
  *Amended 2026-12-14 (coordinator):* the full e2e suite runs green against `lemn_conf_m18_dev` **at `0053`**, with W8a's code. No
  spec is edited except to pass an organization. The coordinator migrates `lemn_conf_m18_dev` to `0053` after W7's
  e2e at `0047` and before this run; W8a tells the coordinator when it is ready (Q8 ruling).
  - **Consequence:** this run no longer covers §5.4's step-2 window, so D10's claim that single-request paths are
    unchanged on an expand-only schema has **no evidence in this plan**. It reverts to [inf].
  - That is reported to the coordinator, not re-decided here (§13, Q8).

## 8. Slices

At most five must-fix items each. Excess production files are declared. Every slice:
- bans `git stash`, `git checkout -- .`, `git reset --hard` and `git clean`;
- leads its report with the complete changed-file list;
- names the database its live runs reached, quoting the guard's line.

**Before W7 merge OK** means the slice's files are absent from W7's diff (§7 W8a-26; checked at dispatch).

| Slice | W7 | Items | Production files | Paired tests | Reading |
| --- | --- | --- | --- | --- | --- |
| **S1 Migrations (offline)** | before W7 merge OK | (1) the six files per §3; (2) `migration-0048-0053-text.test.ts`: exact statements, guard shape (`conname` + `conrelid`), names ≤ 63, `on delete` per FK, the W8a-1 bans; (3) D1's attended test; (4) §4.1's fallout, then the **whole persistence suite offline**, with the red set quoted before and after; (5) `docs/runbooks/m18-contract-preflight.sql` and its offline text test (W8a-9's first two points). **No live run, no `withm18.sh`, no database env** (§2 *Must not happen*) | 6 migrations + 1 SQL file (excess declared: they are the wave's subject) | the text test (new); `migration-safety.test.ts`, `migration-files.test.ts`, `migrate.test.ts`, `migration-0043-0047-text.test.ts`, `migration-0008-text.test.ts`, `qa-m13-w5c-working-copy-table.adversarial.test.ts` | This plan §2, §3, §4.1, D1–D8, W8a-1, -4, -5, -9; parent §5.1, §5.4, §7 W8-1, §8; ADR 0096 d5, d8; ADR 0042 d4; ADR 0197 d10, d11; ADR 0153 d1; migrations `0006`, `0008`–`0010`, `0012`–`0014`, `0023`–`0025`, `0027`, `0029`–`0031`, `0034`–`0047`; `migration-safety.ts` (read only), `migration-files.ts`; `tests/support/tenant-tables.ts`; [pg] ALTER TABLE *ADD table_constraint_using_index*, *DROP CONSTRAINT* |
| **M1 mini-review** | — | Logic and clean-code read S1's SQL against §3.1's catalogue names, D2–D7 and the re-run rule, before any database sees it | — | — | This plan §3, D2–D8; parent §5.1; the S1 diff |
| **S2a Rehearsal (rolled back)** | before W7 merge OK | (1) `migration-0048-0053-rehearsal.live.test.ts`: apply `0001`–`0047` into a scratch schema in one always-rolled-back transaction, **populate per W8a-2b**, then apply `0048`–`0053`. It **calls no `runMigrations`** and runs alone, by file name. *Amended 2026-12-14 (M1 review):* (R1.9) `search_path` is set to the scratch schema **only**, never with `public` after it. `0050`'s `drop index if exists` resolves through the path, so a re-run with `public` on it would drop `public`'s index. The rehearsal asserts `current_schemas(false)` equals the scratch schema alone before each apply; (2) measure §3.1's *not yet measured* facts and W8a-2b, -3 (including D3's limit), -5, -7 and -10 in scratch, over the populated rows; (3) W8a-9's plants and the `0051` abort; (4) W8a-6's sabotage half; (5) the read-only pre-flight against `lemn_conf_m18_test`'s `public`, owner, output quoted (no write). ~~**Needs Q2**~~<br>*Amended 2026-12-14 (coordinator):* (Q2 ruling) the rehearsal runs on **`lemn_conf_m18_w8a`** through `withm18.sh w8a`. Item (5) runs `select`s only against `lemn_conf_m18_test` through `withm18.sh owner`, with counts quoted. (Q6 ruling) Item (5) also writes the id-bound delete script of W8a-9 for any non-zero count and does **not** run it | none (the SQL fallback of §3.7 goes back to S1 if needed) | the rehearsal file (new; census entry appended by the coordinator) | This plan §3, D3, D5, D7–D9, W8a-2, -3, -5, -6, -7, -9, -10; `qa-m18-w1-organization-tables.adversarial.test.ts:29-140` (pattern); `tests/support/live-test-database.ts`, `test-organizations.ts`; ADR 0006, 0151; `environments-and-resources.md` *M18 databases*; `agent-coordination.md` (shared test database) |
| **S2b Live apply and W8-1** | before W7 merge OK | ~~(1) if Q1 is yes: `lemn_conf_m18_w8a` appended to `ALLOWED_TEST_DATABASE_NAMES` (branch-only, W8a-27); (2) rehearse W8-3's "ledger ends at `0047`" path: migrate the approved database to `0047` **from `ab32b1f9`** (a scratch worktree, as W7 D8 did; nothing committed), populate it by running the existing live suites from that base (the allowlist edit stays uncommitted in that worktree, as in W7 D8), then run the name check and the pre-flight, then **one** runner invocation of `0048`–`0053` from this branch, output and duration quoted;~~<br>*Amended 2026-12-14 (coordinator):* (Q1 ruling) **(1′)** done: the allowlist entry is commit `d87dce9d`, and the database is at `0047` (*"level, ledger [1…47]"*).<br>**(2′)** Populate, then apply. The files now exist in this checkout, and any live file run from it applies `0048` in `beforeAll`, so population must not run from this checkout through a file that calls the runner. In order:<br>(a) from a **scratch worktree at `ab32b1f9`**, with `lemn_conf_m18_w8a` added to the allowlist **uncommitted** (as W7 D8 did; the worktree is removed afterwards), run the existing live suites through `withm18.sh w8a`. Those files hold no `0048`, so the ledger stays at 47. They leave organization 2's seeded singletons and whatever rows they keep;<br>(b) plant W8a-2b's row set in `public` for organization 2 and two test organizations, with marked ids. The planting uses an owner script in the session scratchpad (not committed) that calls no runner, through `withm18.sh w8a`. It asserts each count non-zero and quotes it, then re-reads `migrate:status` and quotes *"ledger [1…47]"*;<br>(c) run the name check and the pre-flight on `lemn_conf_m18_w8a`; every count must be 0 except the rows (b) planted deliberately, if any;<br>(d) run **one** runner invocation of `0048`–`0053` from this branch, with output and duration quoted. This is W8-3's "ledger ends at `0047`" path. Before it, nothing in this checkout may run live against `w8a`;<br>(e) afterwards, the marked rows of (b) are read back unchanged (W8a-2b's live half), then removed by id; (3) `migration-0051-0052-foreign-keys.live.test.ts` (W8a-6's `public` half, W8a-7, -8, -11); (4) the whole persistence live suite once (owner, `withm18.sh w8a`) and the privilege test (app role, `withm18.sh w8a-app`). *Amended 2026-12-14 (M1 review):* (R1.5) **then** run `migrate.test.ts`'s forget-and-reapply arm once more, alone, and quote it. It catches positioned presets left behind by a cleanup that failed with 23503; **Every red is classified** — flipped by design (owner slice named), defect, or test fidelity — with no count inferred (R4); (5) §4.2's `0053` arm in `qa-m18-w1-organization-tables` updated to the contracted state. ~~**Needs Q1**~~ *Amended 2026-12-14 (coordinator):* Q1 is done | ~~`test-database-url.ts` (if Q1)~~ none (`d87dce9d` already holds the allowlist entry) | the FK live test (new); `qa-m18-w1-organization-tables.adversarial.test.ts` | This plan D9, W8a-2, -5 to -8, -11, -25, -27; parent §7 W8-1, §8; `test-database-url.ts:15-30`; `migrate.ts:155-180`; `migration-target.ts:100-130`; `application-role-privileges.test.ts` (header); `live-suite-census.test.ts` (registration rule only); `tests/support/tenant-tables.ts` |
| **S3a Contact and digest** | before W7 merge OK | (1) C4 target and guard (D11), the race re-send removed; (2) the reference name set (§3.9); (3) K2 target, the re-send removed; (4) K4 target, `foreign_entries` removed; (5) the fakes' expand-window comments brought to the contracted state. Statement tests pin the texts, offline. Live arms wait for S2b | `contact-submission-statements.ts`, `neon-contact-submission-store.ts`, `kitchen-change-statements.ts`, `neon-kitchen-change-store.ts`, `fake-contact-submission-store.ts` (+ `fake-kitchen-change-store.ts` comment only, declared) | `contact-submission-statements.test.ts`, `neon-contact-submission-store.test.ts`, `.driver.test.ts`, `neon-kitchen-change-store.statements.test.ts`, `.live.test.ts` | W5 plan §4.1 (C4, C5, K2, K4), §7 F-5, D-2, §14.3 A1–A2, §14.4, §14.5 (W8a row); ADR 0197 note 2026-12-13 (W5); ADR 0178 A-13; ADR 0145; this plan §3.9, D10, D11, W8a-12 |
| **S3b Accounts and price matchers** | before W7 merge OK | (1) E4 to one name, fired live (W8a-13); (2) F-3 live (W8a-14); (3) the e-mail-confirm `it.fails` flip (W8a-22); (4) the price sequence set to one name; (5) A9/E1/S1/K8's catalogue census (W8a-7 last point) | `neon-account-email-change.ts`, `price-book-statements.ts`, `neon-price-book-store.ts` | `account-email-change-statements.test.ts`, `neon-account-email-change.two-organizations.live.test.ts`, `support/account-two-organization-contract.ts`, `apps/web/tests/app/api/account/email-change-cross-organization.test.ts`, `neon-price-book-store.statements.test.ts`, `seed-price-book.test.ts` | W4b plan §3 E4, §5 (A7, A9, E1, E3, S1, K8), §7 W4b-5, W4b-7, W4b-11(b), *Deferred*; W6a plan §5.2, §5.3, W6a-4, W6a-9; ADR 0172 (W4b amendment); this plan §3.9, D10, W8a-7, -13, -14, -22 |
| **S3c Translation matcher** | **after W7 merge** (`neon-translation-store.statements.test.ts` is in W7's diff) | (1) the translation sequence set to one name; (2) the W6b-9 error table updated; (3) a live same-organization publish race (W8a-13) | `translation-statements.ts`, `neon-translation-store.ts` | `neon-translation-store.statements.test.ts`, `.executor.test.ts`, `qa-m18-w6b-translation-error-mapping.adversarial.test.ts` | W6b plan D3(d), W6b-9; this plan §3.9 |
| **M2 mini-review** | — | Logic and clean-code read S3a to S3c together: every target named, no dead name, no surviving expand-window comment | — | — | This plan §3.9, D10, D11; W5 plan §4.1; the diff |
| **S4a Price dashboard success arms** | before W7 merge OK, **except** an edit to `price-dashboard-row-source.test.ts` (W7), which waits | (1) `rivalOf` throws; the Neon worlds plant B's singletons (W8a-18); (2) F-6 and the seed success arm, replacing W6a-11's expand-window arm; (3) the notice acknowledgement under A, plus the comment fix at `price-notice-statements.ts:9-12`; (4) `appendPriceVersionForTests` per organization; (5) W8a-17's owner read-backs | `append-price-version-for-tests.ts`, `price-notice-statements.ts` (comment) | `support/dashboard-contract-support.ts`, `support/neon-singleton-rows.ts`, `support/neon-price-book-rows.ts`, `neon-price-book-store.live.test.ts`, `neon-kitchen-defaults-store.live.test.ts`, `neon-catalogue-availability-store.live.test.ts`, `neon-price-notice-store.live.test.ts`, `seed-price-book.test.ts` | W6a plan §5.2, §5.9, W6a-7 to W6a-11; parent F-1, F-6; ADR 0178 (W6a amendment); this plan W8a-17, -18 |
| **S4b Presets, translations, CSP** | **after W7 merge** (`preset-row-source.statements.test.ts` and `apps/web/tests/app/api/csp-reports/route-organization.test.ts` are in W7's diff) | (1) F-7 (W8a-19); (2) F-1 with B's draft; (3) W6b's D3(b)/(c) bands replaced, and the fake preset repository's sort-position check made per organization; (4) T-5 (W8a-20); (5) the `0050`/`0053` comment drift in tests and fakes | `fake-preset-repository.ts` (`requireFreePosition` per organization), `fake-csp-report-store.ts` (comment only) | `neon-preset-order*.live.test.ts`, `neon-staff-preset-store.cross-organization.live.test.ts`, `neon-translation-store{,.cross-organization}.live.test.ts`, `support/csp-report-store-contract.ts`, `neon-csp-report-store.test.ts`, `count-/delete-csp-reports-for-tests.live.test.ts` | W6b plan D3, D11, D12, W6b-8; parent F-1, F-7, T-5; ADR 0162; ADR 0186, 0188 (W6b amendments); this plan W8a-18 to -20 |
| **S4c Contact same-key, cross-stamp flips, `designs.id`** | before W7 merge OK | (1) F-5's same-key cases and F-8.3 (W8a-15); (2) D-2's success arm, the claim race and `sent_count` (W8a-16); (3) R6, R7 / A-14, thumbnail (e) and mixed session flipped per D12 (W8a-21); (4) W8a-11's live refusal and the mint comment; (5) §4.3's remaining comment drift | `sent-kitchen-view-statements.ts` (comment) | `qa-m18-w5-cross-linked-rows.live.adversarial.test.ts`, `support/contact-submission-store-contract.ts`, `support/kitchen-change-store-contract.ts`, `support/qa-m18-w4a-share-cross-stamp-contract.ts`, `qa-m18-w4a-share-issue-over-foreign-link.live.adversarial.test.ts`, `support/qa-m18-w3-cross-stamp-contract.ts`, `support/sent-kitchen-view-repository-contract.ts`, `qa-m18-w4a-mint-foreign-id.live.adversarial.test.ts`, `support/contact-parent-of-organization.ts`, `fake-sent-kitchen-view-repository.test.ts` | W4a plan R5–R7, A-9, A-10, A-13, A-14; parent W3 ruling (e); W5 plan §7 F-5, F-8.3, D-2, §14.5; ADR 0197 d10; this plan D12, W8a-11, -15, -16, -21 |
| **QA1** | — | Adversarial QA of S1–S4c (Reading below). Gates review | — | — | below |
| **Review 1** | — | Logic and clean-code in parallel (Full) | — | — | below |
| **S5 W7's deferred job arms** | **after W7 merge** | (1) `qa-m18-w8a-digest-job-counts.live.test.ts`; (2) `qa-m18-w8a-price-dashboard-job-counts.live.test.ts`. Both follow W7's `qa-m18-w7-*-job-counts.live.test.ts` and `job-scoped-executor.ts` (W7 D1) [git: W7's diff] | none expected | the two files | W7 plan D1, D2, §9.2; parent §7 W7-1, W7-2, *The expand window*; W5 plan D-1, D-3; W6a-16; this plan W8a-23 |
| **QA2 + M3 mini-review** | — | QA of S5, then one combined logic and clean-code pass | — | — | as QA1, limited to S5 |

**Dependencies.**
- S1 → M1 → S2a.
- ~~S2b needs Q1 and S2a.~~ *Amended 2026-12-14 (coordinator):* S2b needs S2a (Q1 is done).
- S3a and S3b can start after M1, offline. Their live arms need S2b.
- S3c and S4b wait for W7's merge. S4a and S4c need S2b.
- QA1 needs S1 to S4c green.
- S5 needs W7 merged and S2b.
- ~~W8a-29 (M-1's e2e on `lemn_conf_m18_dev` at `0047`) runs at the wave's close, after Review 1 and before the
  merge (Q7).~~ *Amended 2026-12-14 (coordinator):* W8a-29 runs at the wave's close, after Review 1 and S5, on `lemn_conf_m18_dev`
  at `0053`.
  - First W8a tells the coordinator it is ready. The coordinator then migrates dev to `0053`, after W7's e2e at
    `0047` (Q8 ruling).
- *Amended 2026-12-14 (coordinator):* the merge into M18 comes after W7 has merged and the pre-flight on `lemn_conf_m18_test` is clean,
  or the owner has ruled on its rows (Q6). The coordinator does it. **W8a never pushes** (Q7 ruling, binding).

The coordinator owns the shared files: appends to `live-suite-census.test.ts` and `tenant-store-census.test.ts` (both
also edited by W7), `index.ts`, and the grants runbook (no change expected).

**QA reading (QA1).**
- This plan §2 (*Must not happen*), §3, §4, D1–D12 and §7.
- Parent §5.4, §7 F-rows, *The expand window*, W8-1 and §8 (*W8a–W9*).
- ADR 0197 d10, d11; ADR 0096 d5; ADR 0042 d4; ADR 0006, 0151.
- `engineering-conventions.md`, *Coverage an adversarial pass owes* and *Three guards that look thorough and cannot
  fail*.
- `tests/support/tenant-tables.ts`, `test-organizations.ts`, `recording-scoped-executor.ts`.

QA's specific charge:
- a check whose expected list is read from the migration it checks;
- the pre-flight or W8-1 passing over an empty or unsabotaged set;
- a re-run that is not identical;
- a matcher still accepting a dead name;
- a targetless `on conflict` introduced;
- a Neon arm still planting a forbidden state;
- an owner-only test where the application role must be proved (W8a-25);
- a live run that reached `lemn_conf_m18_test` with `0048` present;
- a test organization deleted before its rows (now 23503 at cleanup);
- W8a-28 run against `origin/main`.

**Logic reviewer reading.**
- This plan §3, §5, §6 and §7.
- ADR 0197 (d2, d4, d10, d11, d12, and the dated notes of 2026-12-13); ADR 0096 d5, d8; ADR 0042 d4; ADR 0162; ADR 0153
  d1; ADR 0178 A-13.
- Parent §5.1, §5.4, §7 F-1, F-3, F-5 to F-8, T-5, W8-1.
- W5 plan §14.4–14.5; W4a plan R5–R7; W4b plan §7 W4b-7.

**Clean-code reviewer reading.**
- `best-practices/engineering-conventions.md`.
- The wave's diff.
- This plan §3.2 (the statement rules) and §3.9.

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| A live run from this branch applies `0048`–`0053` to `lemn_conf_m18_test` early | S1 bans live runs. S2a's file calls no runner and runs alone. Every report quotes the database its live runs reached |
| **Merging W8a and pushing applies the contracts to `lemn_conf_m18_test` through CI.** `ci.yml:14-16` triggers on pull requests into main, and PR #28 (M18, draft) is open [git: `gh pr list`]. Every other branch's live suites against that database are then refused | The merge waits for the coordinator (Q7): W7 merged, other open wave branches merged or rebased, pre-flight and Q6 done first. *Amended 2026-12-14 (coordinator):* binding: W8a never pushes, and the coordinator merges only after W7 has merged and the pre-flight is clean |
| An old FK or PK name differs from the [inf] default, so `drop … if exists` silently skips it | W8a-2's name check before any apply. W8a-5 and W8a-6 after it. A skipped PK drop fails the promotion loudly anyway |
| PostgreSQL refuses to promote an index that an FK references | Measured in S2a. §3.7's fallback order |
| An orphan or a cross-stamped row on a shared database aborts the invocation partway | The pre-flight (D8), quoted, before every apply. W8b's runbook embeds it |
| ADR 0042 d4's re-run of `0031` fails once two organizations share a sort position (D3) | Recorded on ADR 0042. Test organizations are removed after each file. QA checks for leftovers. *Amended 2026-12-14 (M1 review):* (R1.5) **linked to the cleanup risk below.** A cleanup that fails with 23503 leaves the organization's positioned presets behind, and the next forget-and-reapply then fails at `0031` with 23505. S2b runs the reapply arm after the full live suite to catch exactly this |
| Race answers degrade between §5.4 steps 2 and 3 (D10) | An attended window of minutes. Q4 offers the alternative. Parent §5.4 gains a footnote |
| Cleanup that deletes an organization before its rows now fails with 23503 | Measured in S2b's full live run, and fixed in the owning helper (`removeMarkedOrganizations` deletes children first [src: `contact-and-staff-organization-rows.ts:12,136`]). *Amended 2026-12-14 (M1 review):* (R1.5) the failed cleanup's leftovers feed the `0031` reapply risk above (`no action` on the FKs to `organizations`, D6) |
| W7 overlap | Per-slice W7 column, W8a-26, and S3c, S4b and S5 placed after the merge |
| Lock time of the invocation on a shared database | S2b quotes the measured duration on the approved database. Tables are small [inf] |

## 10. ADR amendments and notes owed (scribe, at W8a's close)

*Checklist marked 2026-12-15 (scribe).* **[x]** = written and dated 2026-12-15 in the named file. **[ ]** = still owed.
- **[x]** ADR 0096 note. **[x]** ADR 0162 amendment. **[x]** ADR 0197 note. **[x]** ADR 0042 note.
- **[x]** Parent plan §5.4 amendment, and the W4a plan's R7 line (`0052`).
- **[ ] ADR 0096 amendment to decision 5:** owed when option (c) ships in W8b, not before (§5.1).
- **ADR 0136:** this section owes nothing. The scribe read the record; it exempts migration SQL comments, so no note.
- **[ ]** W9's decision on how ADR 0042 d4's re-run survives `0055` (the second limit, R1.10), recorded on that note.

- **ADR 0096, dated note** (parent §6):
  - the step-ordered numbering (`0036`–`0047` expand, `0048`–`0053` contract, `0054`, `0055`) and the single
    `m18-expand` tag of §5.4;
  - `0048`–`0053` are the repository's first attended files, recorded by name in `migration-safety.test.ts` (D1);
  - the screen reads every file, so from `0048` on `deploy.yml` refuses every run until the screen considers only
    pending files (D1 consequence; ~~Q5's answer~~). *Amended 2026-12-14 (coordinator):* this is recorded as an **M18 deploy blocker**,
    with the option the owner chooses (§5.1). If that option changes what decision 5 asks of the pipeline, the record
    is an amendment, not a note.
- **ADR 0162, dated amendment** (parent §6): after `0053`, the ring's key is `(organization_id, slot)` and the cursor's
  is `organization_id`. Each organization's ring holds at most 10,000 rows. The `singleton` column stays, `not null`
  with its check. A new organization's cursor is seeded by the platform path (P2, backlog 343).
- **ADR 0197, dated note.** The FK inventory (27 + six, none added among d10's tables), D2's naming rule, D3's
  re-runnable attended files, D5's order, and D10's consequence.
- **ADR 0042, dated note.** D3's known limit on decision 4's re-run claim. *Amended 2026-12-14 (M1 review):* (R1.10) the same
  note records a second limit. After `0055` drops the default, the seed inserts in `0009`, `0024`, `0025`, `0029`,
  `0034` and `0035` name no `organization_id`, so a forget-and-reapply fails `not null` at `0009`. This is forwarded to
  W9 as a hand-off. W9 must decide how decision 4's re-run, and `migrate.test.ts`'s reapply arm, survive `0055` before
  it lands.
- **Parent plan, dated amendments** (scribe):
  - §5.4: D10's footnote on "M18 code tolerates?" at steps 1 and 2, and the pre-flight before step 3; *Amended 2026-12-14 (coordinator):* the
    four races' step notes go into W8b's deploy runbook section, from §5.2's hand-off text;
  - §7 F-5 and the W4a plan's R7: *"closed by `0052`"*;
  - *Amended 2026-12-14 (M1 review):* (R1.3) §5.4's step-3 row: D10 footnoted onto the *"yes"* for `0048`, `0049` and `0050`.
    `origin/main`'s matchers on the dropped names (W8a-28) mean pre-M18 code tolerates those files only with D10's
    degraded same-organization race answers.

## 11. Verification (each slice runs its own; output quoted with `rtk proxy`)

```bash
# Offline: no database env reaches the run (S1, S3 statement tests). Both must print nothing
# (the shell loads the user's profile, so the process env is checked as well as the files):
rtk proxy ls -a "$(git rev-parse --show-toplevel)" | rtk proxy grep -E '^\.env.*local$'
rtk proxy printenv | rtk proxy grep -E 'DATABASE_URL|M18_' | rtk proxy cut -d= -f1   # names only, never values
cd packages/persistence && rtk proxy pnpm exec vitest run --config vitest.config.ts   # S1: whole suite, live files skip
rtk proxy pnpm --filter @lemnaria/persistence typecheck
rtk proxy pnpm --filter @lemnaria/persistence lint
rtk proxy pnpm --filter @lemnaria/persistence run migrate:unattended-check            # expect exit 1, six files named

# ~~S2a: the rehearsal alone, on lemn_conf_m18_test (Q2), through the coordinator's wrapper (W6a plan §10)~~
# Amended 2026-12-14 (coordinator): the rehearsal alone runs on lemn_conf_m18_w8a (Q2 ruling)
cd packages/persistence && <withm18.sh> w8a \
  rtk proxy pnpm exec vitest run --config vitest.config.ts tests/migration-0048-0053-rehearsal.live.test.ts
# S2a item (5): the read-only pre-flight on lemn_conf_m18_test, selects only (no vitest file, no runner)
<withm18.sh> owner <one-off scratchpad script that runs docs/runbooks/m18-contract-preflight.sql>

# S2b onward: live files on lemn_conf_m18_w8a, owner; then the privilege test as the application role
# Amended 2026-12-14 (coordinator): wrapper modes are `w8a` (owner, no DATABASE_URL) and `w8a-app` (Q1 ruling)
cd packages/persistence && <withm18.sh> w8a \
  rtk proxy pnpm exec vitest run --config vitest.config.ts <the slice's files>
cd packages/persistence && <withm18.sh> w8a-app \
  rtk proxy pnpm exec vitest run --config vitest.config.ts tests/application-role-privileges.test.ts

# apps/web (S3b, S4b): affected files, typecheck, lint
cd apps/web && rtk proxy pnpm exec vitest run --config vitest.config.ts <files>
rtk proxy pnpm --filter @lemnaria/web typecheck && rtk proxy pnpm --filter @lemnaria/web lint

# W7 overlap (W8a-26), at each commit before W7 merges
rtk proxy git diff --name-only ab32b1f9...claude/m18-w7-cross-check-85309c > w7.txt   # scratchpad
rtk proxy git diff --name-only HEAD~1 | rtk proxy grep -Fx -f w7.txt                    # must print nothing

# Wave close
rtk proxy pnpm format:check
```

## 12. Questions only the coordinator or the owner can answer

*Amended 2026-12-14 (coordinator):* every question below is answered; the rulings are in §13 and override the recommendation column.

| # | For | Question | Recommendation |
| --- | --- | --- | --- |
| Q1 | Owner (resource) and coordinator | May a fresh `lemn_conf_m18_w8a` be created inside `lemn-conf-v2-staging` (add-only), with `app_m18`'s `CONNECT` and the production grant set? It would be allowlisted on this branch only | Yes. S2b to S4c need a database at `0053`, and none exists |
| Q2 | Coordinator | May S2a run its always-rolled-back scratch-schema transaction on `lemn_conf_m18_test` (W1 QA's precedent), plus a read-only pre-flight there? | Yes. Nothing persists and no ledger row is read or written |
| Q3 | Coordinator | Pre-flight: W8a ships the query file; W8b's runbook section embeds it (D8)? | Yes |
| Q4 | Coordinator | Trim each matcher to one name now, accepting D10's four degraded race answers between §5.4 steps 2 and 3? Or keep both names until the archive commit? | Trim now |
| Q5 | Owner | After `0048`, `deploy.yml`'s screen refuses every run forever, until it screens only pending files (D1 consequence). Accept it, and route the pipeline change to the backlog or M9? | Accept and route |
| Q6 | Owner | If the pre-flight on `lemn_conf_m18_test` finds orphans or cross-stamped pairs, may the owner delete exactly those rows (test organizations' rows, ids ≥ 3; ADR 0151), with counts quoted before and after? | Yes, only those rows |
| Q7 | Coordinator | When may W8a merge and push? The push applies `0048`–`0053` to `lemn_conf_m18_test` through PR #28's CI | After W7 merges, other open M18 wave branches are merged or rebased, and Q6 is done |
| Q8 | Coordinator | `lemn_conf_m18_dev` needs `0048`–`0053` for M-1's e2e at W8a's close. Who applies it, and when? | The coordinator, right after Q7's merge |
| Q9 | Coordinator | `0048` makes the premise of `organization-gate-…:439-476` unreachable: A's insert reading B's address as taken. Is the pending "sends no mail" ruling closed as moot, and the describe retired? | Retire it in a follow-up once ruled. W8a leaves it untouched |


## 13. Coordinator rulings, 2026-12-14

Recorded from the coordinator's message of 2026-12-14 [doc: coordinator]. Each ruling's forced edits are marked
*"Amended 2026-12-14 (coordinator)"* where they fall; superseded text is struck through, not erased.

| Q | Ruling | Edits it forces |
| --- | --- | --- |
| **Q1** | **Done.** `lemn_conf_m18_w8a` exists. The coordinator created it on the test endpoint with the owner's approval. It is allowlisted on this branch by commit `d87dce9d`, and it was migrated `0001`→`0047` from this branch: *"applied 0001…0047 against lemn_conf_m18_w8a (0 already applied)"*; status *"level, ledger [1…47]"*. `app_m18`'s grants were mirrored from `m18_test`: *"source 198, target 198, missing 0, extra 0"*. The privilege test before the contract gave *"Tests 100 passed (100)"* (`withm18.sh w8a-app`). Wrapper modes: `withm18.sh w8a` (owner; sets no `DATABASE_URL`) and `w8a-app`. Population before the contract is still owed | D9 (3′); S2b items (1′) and (2′), which add the population method (a scratch worktree at `ab32b1f9` with the allowlist edit uncommitted, as W7 D8 did, then a scratchpad owner script that calls no runner); S2b's production files; Dependencies; §11 |
| **Q2** | **Yes, with a changed target.** The rolled-back rehearsal runs in a scratch schema on **`lemn_conf_m18_w8a`**, not on `m18_test`. The read-only pre-flight (`select`s only) runs against `lemn_conf_m18_test` through `withm18.sh owner`, with counts quoted | D9 (1′) and (2′); S2a; §11 |
| **Q3** | **Agreed**, per D8 | none |
| **Q4** | **Accepted:** each matcher keeps one name (D10). The four races and their store-error answers go into the deploy runbook's step notes. That section is W8b's, so W8a hands over the text | D10; §5.2 (the hand-off text); §10 |
| **Q5** | **An M18 deploy blocker**, not M9 and not the backlog: a pipeline that refuses every run from `0048` means M18 cannot ship. The coordinator is raising it with the owner. W8a changes neither `deploy.yml` nor the screen | D1 consequence; §5.1 (problem, three options, recommendation (c)); §10 |
| **Q6** | **Not decided now.** At merge, the coordinator takes the pre-flight counts and the exact row ids to the owner. Any delete on `m18_test` needs the owner's explicit yes. W8a writes an id-bound delete script, ready to run, with counts before and after, and **does not run it** | §6 (W6b orphans row); W8a-9; S2a item (5) |
| **Q7** | **Agreed, and binding.** W8a merges into M18 only after W7 has merged and the pre-flight is clean. **W8a never pushes** | §2 *Must not happen*; Dependencies; §9 |
| **Q8** | The coordinator migrates `lemn_conf_m18_dev` to `0053`, after W7's e2e at `0047` and before W8a's close-time M-1 e2e. W8a tells the coordinator when it is ready. W8a-29's e2e runs against dev **at `0053`, not `0047`** | W8a-29; Dependencies |
| **Q9** | **Moot.** If that `it.fails` now passes, and so turns red, W8a deletes it and records the reason: `0048` makes its premise unreachable, so it protects nothing. If it still fails as expected, leave it and note it for the test audit | §2 *Out*; §6 (W4b row); W8a-22 |

**What the rulings make unmeetable.**
- **W8a-29 no longer evidences D10's claim.** The claim is that single-request paths are unchanged on the expand-only
  schema of §5.4's step-2 window. With dev at `0053`, no run in this plan executes W8a's code against a `0047` schema,
  so the claim reverts to [inf].
- Options, for the coordinator:
  - accept it as [inf];
  - add a rehearsal arm that runs W8a's C4, K2 and K4 statements once for organization 2 in the scratch schema
    between `0047` and `0048`;
  - run the e2e once against `lemn_conf_m18_w8a` before its contract. This is not possible now, since S2b applies
    `0048` there.

No other criterion becomes unmeetable.

## 14. Review 1 (2026-12-15): findings not fixed in W8a

Logic review and clean-code review at `ec0f8c45` found no blockers. Fix rounds A and B land the rest. Not fixed here:

- **S1 (logic): `docs/runbooks/design-db-restore.md:809-814, :925-927`.** The restore recipe still lists
  `presets_sort_position_unique`, a name no database reports after `0050`, and its prose still says "one preset per
  position across the whole table". The behaviour is correct, because the per-organization name is in the list. The
  file is W7's, so the coordinator assigns it (QA1.4 found the same line).
- **N2 (logic): the pre-flight's index rows do not check the column list or the ordering.** A wrong index would still
  fail loudly inside the runner's one transaction, so this is recorded as a limit, not changed.
- **Clean-code 3, 7 and 10 (structure).** These are deferred to the M18 test audit and are not correctness issues:
  - a per-table valid-row builder to replace the hand-copied inserts in five files;
  - moving W7/W8a's job-count scaffolding into one support module;
  - splitting the rehearsal file into a suite and support, with table-driven remediation arms.

## 15. W8a close (2026-12-15, scribe)

**State: implemented, QA'd and reviewed on `claude/m18-w8a-contract-fks-02c6ac` at `2a3a0a9d`. Not merged.** Merge waits
on the close gates and on the coordinator (Q7: W7 merged and the pre-flight on `lemn_conf_m18_test` clean first; W8a never
pushes). Tiers: **[doc]** the coordinating session's close brief, every run on `lemn_conf_m18_w8a` and none re-run by the
scribe; **[src]** read by the scribe at `2a3a0a9d`; **[inf]**.

**Shipped** (what exists in the tree, not what was run):
- `0048` to `0053` exist in `packages/persistence/src/migrations/` [src: `0052` and `0053` read in full; the other four
  were not opened by the scribe]. Each promotion in `0052` and `0053` has no `CONSTRAINT` clause (D2). Every drop is
  `if exists` and every add is guarded on `conname` and `conrelid` (D3). `0052` adds the composite foreign key before it
  drops the old one, so the plan's fallback order (§3.7) was not needed in `0052` [src].
- The text test `migration-0048-0053-text.test.ts` and the rehearsal `migration-0048-0053-rehearsal.live.test.ts` exist
  [src: glob]. `docs/runbooks/m18-contract-preflight.sql` and `docs/runbooks/m18-test-preflight-remediation.sql` exist
  [src: glob; their contents were not read, so whether the second was needed is **not in the evidence**].
- Everything else the slices S1 to S4c list is reported by the coordinator as done through QA1 and Review 1; the scribe
  verified none of it individually.

**Verification run** [doc: coordinating session, on `lemn_conf_m18_w8a`; quoted as given]:

| Run | Result |
| --- | --- |
| Migrations `0048`-`0053`, one runner invocation | "applied 0048…0053 … (47 already applied)"; status level [1…53] |
| Pre-flight on w8a | 73/0 not-as-expected; 33 FKs, 0 violations |
| Rehearsal (`migration-0048-0053-rehearsal.live.test.ts`) | 31/31 |
| FK live file | 13/13 |
| App-role FK file | 32/32 (22 tables, six composites; probes sent in a transaction forced to fail) |
| Privilege test, application role | 100/100 |
| Cleanup | 8/8, 0 orphans |

- **QA1.2** [doc]: at `0047`, a held C5 reference is refused under `0008`'s `contact_submissions_reference_is_unique`.
  That falsifies D10's "single requests are unaffected" for C5 and is recorded as §5.2's fifth row. About 1 in 10¹² per
  stored request.
- **Review 1** [doc]: logic and clean code, no blockers. Fixes landed in `597069ec`, `6c11c9de` and `2a3a0a9d`. Findings
  not fixed are §14.
- D3's known limit is **asserted** in the rehearsal (first refusal at `0031`, SQLSTATE 23505;
  `migration-0048-0053-rehearsal.live.test.ts:906-922` [src]); it is part of the 31/31. The logged output was not seen.

**Deviations, with rationale** (all dated in the body): (1) D10's single-request claim falsified for C5 (QA1.2); (2) W8a-25
reads "no expectation edited" with one exception, the C4 and K4 `insertTail`s name `organization_id` because the
composite conflict target needs it in the row (Review 1, N3); (3) W8a-29 moved to dev at `0053` (Q8), so D10's
single-request claim on a `0047` schema has no run behind it and stays [inf] apart from the C5 case; (4) the §5.2 row for
e-mail widened to reverts and registrations (Review 1).

**Close gates (2026-12-15, at `422d98d2`)** [doc: coordinating session]:
- **Full persistence live suite** on w8a: "Test Files 371 passed | 2 skipped (373)", "Tests 12802 passed | 133 skipped
  (12935)", exit 0.
- **Privilege test plus the app-role foreign-key file**, as the application role: 132/132.
- **Pre-flight on the contracted w8a:** 33 foreign keys, 0 violations. The name check finds 55 of 73 rows not as
  expected: 21 dropped constraints absent, 33 new foreign keys present and 1 dropped partial index absent. That is the
  post-contract state.
- **`pnpm check`**, offline: format, boundary, lint and typecheck pass. Tests: "1 failed | 15952 passed". The red is
  `pricing-seams.test.ts` in `configurator-domain`, inherited from M21/M22 (`b5f2d9fc`) and owned by the coordinator.
  `ci:local` was not run, because W8a does not push.
- **W8a-29** ran on **`lemn_conf_m18_w8a`, not dev**, as the owner. The coordinator chose this rather than routing
  around the test-database allowlist; dev is at `0053` all the same. Result: "2 failed, 27 skipped, 2 did not run, 1615
  passed (31.5m)". Neither red is W8a's:
  - `cabinet-canvas-handles.desktop…:1060` went over its outline time budget, and re-run on its own it passed. The
    coordinator accepts it as a timing flake.
  - `qa-8q-failed-render…:103` (ro) fails with "production-policy server was not ready in time". The coordinator got the
    same failure at the foundation tip `fcd49ed0` on `lemn_conf_m18_test`. It is an M18 defect: the spec came in with W1b
    (`cd7fffb1`), and the coordinator owns it. A failed run also leaves its second server orphaned on the port, so a
    re-run inherits a stale server.
- **Teardown:** test organizations, designs, organization-2 accounts and organization-2 CSP rows on w8a were 0 before the
  run and 0 after.

**Further runs** [doc: coordinating session, `lemn_conf_m18_w8a` unless named; added after the scribe's pass]:
- S5 / W8a-23, the digest and price-dashboard job-count files: 29/29.
- S3 and S4 arms, re-run by the coordinating session after each slice: S4b's 11 files gave 393/393. S4a's 6 files gave
  417/418; the one red was an assumption that A's id is below B's, fixed in `b3e214b0`, and the price-book file then
  gave 130/130 three times. S4c's 17 files gave 511/511 on a quiet database. The FK and cleanup files gave 21/21.
- `lemn_conf_m18_test`, read-only pre-flight through the owner: 73/0 on the name check. Four FKs had non-zero counts,
  32 orphan rows in all. The coordinator ran `docs/runbooks/m18-test-preflight-remediation.sql` with the owner's yes,
  and the pre-flight was then 73/0 and 33/0. `m18_test` is still at ledger 47.
  *Correction 2026-12-15 (W8b close): `m18_test` is at ledger 53, not 47, and W8a was merged as `06f604ba` and pushed at
  `ee0ca75e` [coord, relayed]. The line above is kept as written.*
- W8a-22: `it.fails("sends no mail at all")` still fails as expected (it is spy-driven), so it stays (Q9) and goes to
  the test audit.
- Not run: W8a-28's `origin/main` grep, which belongs to the merge. W8a-27's allowlist entry for `lemn_conf_m18_w8a`
  stays on the branch until the merge removes it.

**Handed on.**
- **W8b:** (1) the `deploy.yml` unattended check refuses every run from `0048`: an **M18 deploy blocker**; option (c)
  ships in W8b, §5.1 as its spec. (2) §5.2's step notes. (3) Embed `docs/runbooks/m18-contract-preflight.sql`, run **as
  owner before `0054`**.
- **W9:** the `0055` seed-reapply limit (ADR 0042 note, limit 2; §10 R1.10).
- **Backlog 397:** the test-organization marker sweep is not run-scoped (BACKLOG records the live repro).
- **W7's runbook:** `docs/runbooks/design-db-restore.md:809-814, :925-927` still name `presets_sort_position_unique`
  (§14 S1; coordinator to assign).
- **The M18 test audit:** clean-code 3, 7 and 10 (§14); the Q9 `it.fails`; whether the two preset files' census lock can be
  `shared`.

**Documentation updated 2026-12-15:** ADR 0042, 0096, 0162 and 0197 (dated notes or amendment); the parent plan's §5.4
amendment; the W4a plan's R7; this file's banner and §10; `docs/STATUS.md`. Not touched: `docs/archive`,
`docs/milestones/done`, any code, test or SQL.

# M18 W5 — Contact and staff (wave plan)

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

**Status:** Planned, 2026-12-12. Written by the architect at `WORKFLOW.md` step 1, in worktree
`claude/m18-w5-contact-staff-766a43`, at `6bf9eaee` (the expands commit `4cf9edf7` is on it).
**Parent plan:** [M18-multi-tenant-foundation.md](M18-multi-tenant-foundation.md), referred to below as **the plan**. W5 is one of
the plan's §6 waves. This file does not amend the parent plan, STATUS or any ADR, because five waves are being planned in
parallel and would conflict on those files. The coordinator folds the results in at W5's close.
**Tier:** Full + mini-review (two mini-reviews, M1 and M2, below).

Each load-bearing claim carries its evidence: **[src]** means read at `6bf9eaee` (file:line), **[doc]** means quoted from a
named document, **[inf]** means inference, with what would falsify it.

---

## 1. Goal

Every statement that the five contact and staff stores send names its organization. Each store runs only under a
`ScopedExecutor` bound to one organization. Every `apps/web` getter for these stores takes the organization. The
changed-count cache keys by organization. The staff change digest runs once per manufacturer, through the
`OrganizationDirectory`. Lemnaria (organization 2) sees no change. Two test organizations (ids ≥ 3) cannot read or write
each other's contact requests, notes, statuses, seen marks, audit rows or digest rounds, by the statement rule alone,
with no policy present (plan §7 F-1).

## 2. Scope

**In.**
- **Five stores (Neon and fake).** `NeonContactSubmissionStore`, `NeonStaffKitchenReader`, `NeonStaffKitchenActionsStore`,
  `NeonKitchenChangeStore` and `NeonStaffAuditStore`, with their fakes. Each statement becomes a pure builder over
  `StatementScope`, as W1b's builders are (`rate-limit-statements.ts`, `csp-report-statements.ts` [src]).
- **The two contact test helpers.** `delete-contact-submissions-for-tests.ts` and `count-contact-submissions-for-tests.ts`
  name the organization, following W1b's `delete-rate-limit-counters-for-tests.ts:25,40` [src].
- **Five `apps/web` getters and the cache.** The getters become per-organization `Map`s, following W1b's
  `csp-report-store-instance.ts` [src]. The cache is `changed-count-cache.ts`.
- **Call sites.** Every caller of those getters and of `commitAuditRow`, plus the staff write routes that do not yet
  resolve the organization (§4.3).
- **The staff change digest.** It iterates `kind = 'manufacturer'` through an injected `OrganizationDirectory`, one
  organization per unit (plan §5.3).
- **The W5 column grants.** These are `SELECT (organization_id)` on `contact_submissions` and `INSERT (organization_id)`
  on six tables. They go in as a grants-runbook section (plan §5.4 step 1b), plus privilege-test assertions for **W5's
  tables only**.
- **The census.** The W5 entries are removed from `tenant-store-census.test.ts`.

**Out (named so that nobody builds them here).**
- **Migrations.** `0045_contact_and_digest_keys_expand` was written and applied by the coordinator (`4cf9edf7` [src]), and
  W5 writes no migration. `0051` (foreign keys) and `0052` (the contact and digest contract) belong to **W8a**.
- **The same-key cases (W8a, after `0052`).** The same `reference` or `client_request_id` in A and B, a retry in A
  carrying B's `client_request_id`, and the same `day_key` claimed once per organization (plan §7 F-5, second sentence).
  So is the digest's Neon *success* arm, which replaces W5's expand-window arm (plan §6 W8a item 5).
- **Other waves' stores.** `contact_submission_views` is written and read by `sent-kitchen-view-repository.ts`, which is
  **W4a**'s (census `owedTo("W4a", …)` [src]). `design_notes` is also read by `account-kitchen-notes-statement.ts`
  (**W4b**). `staff_audit_events` is also written by the price, availability, defaults, translation and preset statements
  (**W6a**, **W6b**). W5 converts none of those statements; it provides only the `staff_audit_events` grant they rely on
  (plan §7 *Column grants*).
- **Per-organization mail.** The digest recipient, sender and link origin per organization are P2 (ADR 0197's table rows
  for 0154 and 0165 [doc]). See risk R6.
- **Copy.** The digest's copy, keyed by organization, belongs to W6b (`effective-messages.ts`; plan §6 W6b).
- **ADR text.** The scribe writes it at close: the 0153 amendment and notes on 0150, 0157, 0173, 0180 and 0185 (plan §6,
  *ADR amendments owed*).

## 3. What 0045 gives this wave [src: `migrations/0045_contact_and_digest_keys_expand.sql`]

These are unique **indexes**, not constraints. Conflict targets therefore use column lists, never `on conflict on
constraint`.

| Index | Table, columns | Old key that stays until `0052` |
| --- | --- | --- |
| `contact_submissions_organization_client_request_id_unique` | `contact_submissions (organization_id, client_request_id)` | PK `client_request_id` |
| `contact_submissions_organization_reference_unique` | `contact_submissions (organization_id, reference)` | `contact_submissions_reference_is_unique` |
| `staff_change_digest_rounds_organization_day_key_unique` | `staff_change_digest_rounds (organization_id, day_key)` | PK `day_key` |
| `staff_change_digest_entries_organization_day_design_unique` | `staff_change_digest_entries (organization_id, day_key, design_id)` | PK `(day_key, design_id)` |

Live tests run against `lemn_conf_m18_test`, whose ledger is at 47. **No slice waits on 0045.** The wave applies its own
grants to `app_m18` there (owner credential; idempotent; add-only), per the coordinator's note of 2026-12-12.

## 4. Source census

### 4.1 Statements (every statement the five stores send)

**Key to the *Change* column.**
- **ins**: `organization_id` joins the insert column list, with `${organizationId}::bigint` in the values or select.
- **where**: `t.organization_id = ${organizationId}::bigint`, in the `where` of that table and of every sub-select.
- **on**: the organization goes in the `ON` clause of a join, **never** in `where`, so that a left join stays a left join.
  Both sides are named: `x.organization_id = ${organizationId}::bigint and x.id = …`.
- **ct**: the conflict target gains the organization.
- **guard**: a `do update` on a global key gains `where <t>.organization_id = excluded.organization_id`.

**Flags.** ⚠count = whole-table count; ⚠exists = whole-table exists or not exists; ⚠update = update by key alone;
⚠join = join; ⚠oc = on conflict.

| # | Statement (file:line, today) | Tables | Change | Grant it needs (app role) | Flags |
| --- | --- | --- | --- | --- | --- |
| C1 | `selectByClientRequestId`, `neon-contact-submission-store.ts:149-160` | `contact_submissions` | where | `SELECT (organization_id)` **new** | |
| C2 | `selectLatestSentReference`, `:162-175` | `contact_submissions` | where | `SELECT (organization_id)` **new** | |
| C3 | `updateNotifiedAt`, `:177-184` | `contact_submissions` | where | `SELECT (organization_id)` **new** (a column in `where` needs `SELECT`); `UPDATE (notified_at)` held | ⚠update |
| C4 | `upsert`, `:186-208` (`on conflict (client_request_id)` at `:201`) | `contact_submissions` | ins; ct → `(organization_id, client_request_id)`; the composite target scopes the `do update`, so no extra guard is needed | `INSERT` table-level, held (runbook `:58`); `SELECT (organization_id)` **new** for the conflict target (W0 S0.4, measured) | ⚠oc |
| C5 | reference-collision recognizer, `:55-56`, `:232-242` | — | Must recognise `contact_submissions_reference_is_unique` **and** `contact_submissions_organization_reference_unique`. It reads `.code` and `.constraint` from the executor's error (§4.4) | — | survives `0052` |
| T1 | `deleteContactSubmissionsForTests`, `delete-contact-submissions-for-tests.ts:29-31` | `contact_submissions` | where (organization first, W1b precedent) | owner credential (test database only) | |
| T2 | `countContactSubmissionsForTests`, `count-contact-submissions-for-tests.ts:27-29` | `contact_submissions` | where | owner credential | ⚠count |
| R1 | `staffKitchenListStatement`, `staff-kitchen-statements.ts:65-145` | `contact_submissions` (CTE `latest_submission` `:76-81`), `designs` (`:82-89`, `:90-113`, lateral `:139`), `accounts` `:97`, `design_request_states` `:98`, `design_staff_seen` `:85`, `:99` | where on `cs` in the CTE and on `d` in `changed` and `matching`; on for `seen`, `a`, `s`, `kitchen` (`:139`) | `SELECT (organization_id)` on `contact_submissions` **new**; the rest table-level, held | ⚠count (`total`, `changed_count` `:114`), ⚠join ×6 |
| R2 | `staffChangedCountStatement`, `:151-171` | `contact_submissions`, `designs`, `design_staff_seen` | where on `cs` and `d`; on for `seen` | as R1 | ⚠count |
| R3 | `staffKitchenStatement`, `:179-254` | `designs`, `accounts` ×2 (`:210`, `:249`), `contact_submissions` (lateral `:211-239`), `contact_submission_views` (lateral `:240-246`), `design_request_states` `:247`, `design_staff_seen` `:248` | where on `d` (`:250`), `cs` (`:236`) and `csv` (`:243`); on for `a`, `changer`, `s` and `seen` | as R1; `contact_submission_views` `SELECT` table-level, held (runbook `:226`) | ⚠join ×6 |
| R4 | `staffKitchenNotesStatement`, `:257-274` | `design_notes`, `accounts` | where on `n`; on for `author` | table-level `SELECT`, held | ⚠join |
| A1 | `addNoteStatement`, `staff-kitchen-actions-statements.ts:50-104` | `account_sessions`, `accounts` (liveness, `:64-73`), `designs` `:75-80`, `design_notes` (insert `:82-86`), `accounts` (author `:102`) | where on `s` and `d`; on for `a` (both joins); ins on `design_notes` | `INSERT (organization_id)` on `design_notes` **new** | ⚠join ×2; liveness copy (§4.5) |
| A2 | `saveStatusStatement`, `:112-176` (`on conflict (design_id)` at `:150`) | sessions, accounts, `designs`, `design_request_states`, `accounts` (changer) | where; on; ins; **guard**: `… where design_request_states.status = ${expectedStored}::text and design_request_states.organization_id = excluded.organization_id` | `INSERT (organization_id)` on `design_request_states` **new**; `UPDATE` cols held, no `UPDATE (organization_id)` | ⚠oc (global `design_id`), ⚠join |
| A3 | `unhideStatement`, `:184-217` (`update designs` at `:196-203`) | `designs` | where on the CTE **and** on the `update designs` | `designs` table-level `SELECT, INSERT, UPDATE` (ADR 0008 `:40`) | ⚠update (by random global id) |
| A4 | `statusFactsStatement`, `:225-260` | sessions, accounts, `designs`, `design_request_states`, `accounts` (changer) | where; on | held | ⚠exists (liveness `exists`), ⚠join ×3 |
| A5 | `staffAuditInsertStatement`, `neon-staff-audit-store.ts:179-207` (shared: the actions batch and `record`) | `staff_audit_events` (insert), `account_sessions`, `accounts` | ins; where on `s`; on for `a` | `INSERT (organization_id)` on `staff_audit_events` **new** (also serves the W6a and W6b inserts) | ⚠join |
| A6 | the actions batch, `neon-staff-kitchen-actions-store.ts:223-238` (`sql.transaction([audit, write], BATCH_OPTIONS)`, `BATCH_OPTIONS = { isolationLevel: "ReadCommitted" }` at `:87`) | — | `executor.queryAll((scope) => [A5, write], { repeat: "never" })`; the isolation level is open question Q2 | — | |
| S1 | `NeonStaffAuditStore.record`, `:80-86` | via A5 | sent with `{ repeat: "never" }` (today it is not retried, `:75-79`) | as A5 | |
| S2 | `pageRows`, `:111-162` | `staff_audit_events`, `accounts` ×3, `designs`, `presets` | where on `e` in the `filtered` CTE; on for all five joins, including `presets` (`:153`, a W6b table) | table-level `SELECT`, held (runbook `:1107`; presets `GRANT SELECT, INSERT (…)` `:384`, so `SELECT` is table-level) | ⚠count (`total`), ⚠join ×5 |
| K1 | `markSeenStatement`, `kitchen-change-statements.ts:31-98` (`on conflict (design_id) do update` at `:73`) | sessions, accounts, `designs`, `contact_submissions` (CTE `latest`, `:56-62`), `design_staff_seen` (upsert), `staff_audit_events` (insert `:81-86`) | where on `s`, `d` and `cs`; on for `a`; ins on both inserts; **guard** `where seen.organization_id = excluded.organization_id`; the `audited` source is open question Q6 | `INSERT (organization_id)` on `design_staff_seen` and `staff_audit_events` **new**; `SELECT (organization_id)` on `contact_submissions` **new** | ⚠oc (global `design_id`), ⚠exists ×3 (CTE-scoped), ⚠join |
| K2 | `claimDigestDayStatement`, `:104-114` (`on conflict (day_key) do nothing` at `:111`) | `staff_change_digest_rounds` | ins; ct → `(organization_id, day_key)`. **It stays targeted, never targetless** (§7 D-2) | `INSERT (organization_id)` on rounds **new**; `SELECT` table-level, held, which covers the conflict target | ⚠oc |
| K3 | `listDigestEligibleStatement`, `:142-187` | `designs`, `accounts`, `design_request_states`, `design_staff_seen`, `contact_submissions` (lateral), `staff_change_digest_entries` (`not exists`, `:178-184`) | where on `d`, `cs` and `entry`; on for `a`, `s` and `seen` | `SELECT (organization_id)` on `contact_submissions` **new** | ⚠exists (entries sub-select), ⚠join ×4 |
| K4 | `recordDigestedStatement`, `:202-231` (`on conflict (day_key, design_id) do nothing` at `:217`) | rounds (CTE `:207-211`, update `:220-226`), entries (insert `:212-219`, count `:222`) | where on the round CTE and the `update`; ins on entries; ct → `(organization_id, day_key, design_id)`; the `held` sub-select gains `held.organization_id = r.organization_id` | `INSERT (organization_id)` on entries **new**; `UPDATE (sent_count)` held | ⚠oc, ⚠update, ⚠count (`held`) |

**Builder signatures.** Every builder changes from `(sql: StatementTag<S>, …)` to `(scope: StatementScope<S>, …)`. The
liveness text (§4.5) and `STAFF_VISIBLE_PREDICATE` / `EFFECTIVE_SEEN_REVISION` (`staff-kitchen-statements.ts:46-58`) stay
**byte-identical**. The organization goes in as separate conjuncts outside those constants, because tests compare every
copy of each constant both ways [src: `staff-kitchen-statements.ts:43-44`, `:54-55`].

### 4.2 Grants W5 adds (and what it verified it does not need) [src: grants runbook]

| Table | Held today (runbook line) | W5 adds |
| --- | --- | --- |
| `contact_submissions` | `INSERT` table; `SELECT (7 cols)` `:59-61`; `SELECT (priced)` `:1220`; `UPDATE (notified_at)` `:62` | `GRANT SELECT (organization_id) ON TABLE public.contact_submissions TO app_designs;` |
| `staff_audit_events` | `SELECT` table `:1107`; `INSERT (6 cols)` `:1108` | `GRANT INSERT (organization_id) ON TABLE public.staff_audit_events TO app_designs;` |
| `design_notes` | `SELECT` table `:1111`; `INSERT (4 cols)` `:1112` | `GRANT INSERT (organization_id) ON TABLE public.design_notes TO app_designs;` |
| `design_request_states` | `SELECT` table `:1114`; `INSERT (3)` `:1115`; `UPDATE (3)` `:1116` | `GRANT INSERT (organization_id) ON TABLE public.design_request_states TO app_designs;` |
| `design_staff_seen` | `SELECT` table `:1217`; `INSERT (3)` `:1218`; `UPDATE (3)` `:1219` | `GRANT INSERT (organization_id) ON TABLE public.design_staff_seen TO app_designs;` |
| `staff_change_digest_rounds` | `SELECT` table `:1221`; `INSERT (day_key)` `:1222`; `UPDATE (sent_count)` `:1223` | `GRANT INSERT (organization_id) ON TABLE public.staff_change_digest_rounds TO app_designs;` |
| `staff_change_digest_entries` | `SELECT` table `:1224`; `INSERT (3)` `:1225` | `GRANT INSERT (organization_id) ON TABLE public.staff_change_digest_entries TO app_designs;` |
| `contact_submission_views` | `INSERT, SELECT` table `:226` | **none**: table-level covers the column; W4a's store writes it |
| `designs`, `accounts`, `account_sessions`, `presets` (joined or updated by W5 statements) | `designs` `SELECT, INSERT, UPDATE` table (ADR 0008 `:40`); `accounts` `SELECT` table `:627`; `account_sessions` `SELECT, INSERT` table `:634`; `presets` `SELECT` table `:384` | **none** from W5. The `accounts` `INSERT (organization_id)` is W4b's |

No `UPDATE (organization_id)` and no table-wide grant (plan §7 *Column grants*, last sentence [doc]). On M18's databases
the role is `app_m18` (runbook `:2278-2281` [doc]).

The runbook still records the 0026/0027 grants as "exact grant text pending" (`:1189`) [src]. W5 adds its statements to a
new section and does not edit that one.

### 4.3 `apps/web`: getters, cache, call sites, routes [src]

| Module | Today | W5 change |
| --- | --- | --- |
| `staff/staff-kitchen-reader-instance.ts` | `let` singleton, `getStaffKitchenReader()` | `Map<OrganizationId, StaffKitchenReader>`; `getStaffKitchenReader(organization)`, built over `openScopedExecutor(organization)` |
| `staff/staff-kitchen-actions-store-instance.ts` | `let` singleton | the same pattern |
| `staff/kitchen-change-store-instance.ts` | `let` singleton | the same pattern |
| `staff/staff-audit-store-instance.ts` | `let` singleton | the same pattern |
| `contact/contact-submission-store-instance.ts` | `let` singleton | the same pattern (still typed `ContactSubmissionStore & SentReferenceReader`) |
| `staff/changed-count-cache.ts` | `WeakMap<StaffKitchenReader, SharedCount>` (`:18`) | keyed **by `OrganizationId`** (M-6); a failed read is still never kept; still bounded by the poll interval |
| `staff/staff-changed-count.ts` | has `organization` (`:25`) and calls `getStaffKitchenReader()` (`:50`) | passes it to the getter and the cache |
| `staff/staff-kitchens.ts` | has `organization` (`:54`); `getStaffKitchenReader()` at `:127`, `:154`, `:165`; calls `commitAuditRow` | passes it |
| `staff/staff-audit-log.ts` | has `organization` (`:39`); `getStaffAuditStore()` at `:86`; calls `commitAuditRow` | passes it |
| `staff/staff-audit-commit.ts` | `commitAuditRow(cookies, read)`: **no organization** (`:25-36`) | takes the organization. Callers: `staff-kitchens.ts`, `staff-audit-log.ts` and **`price-dashboard/price-dashboard-service.ts:312` (W6a's file)** |
| `staff/staff-kitchen-actions.ts` | `addNoteAsStaff` / `setStatusAsStaff` / `unhideKitchenAsStaff`: **no organization**; getter at `:197` | the request objects gain `organization` |
| `staff/staff-kitchen-seen.ts` | `markKitchenSeenAsStaff`: **no organization**; getter at `:60` | gains `organization` |
| `contact/contact-production-ports.ts` | has `organization` (`:83`); `store: getContactSubmissionStore()` at `:87` | passes it |
| `contact/sent-reference.ts` | `readSentReference(request, options)`: **no organization** (`:28-45`) | takes it. Callers: `app/[locale]/d/[id]/contact/page.tsx:25` and `…/done/page.tsx:21`, **neither of which resolves an organization today** (W4a converts `loadOwnedDesign` in those pages) |
| `staff/staff-kitchen-preset.ts:176` (**W6b's file**) | `getStaffKitchenReader().readOne(designId)`; `organization` is in scope (`:114`) | a one-line edit, `getStaffKitchenReader(organization)` (open question Q4) |
| `staff/run-staff-change-digest.ts` | one run, `openStore: () => KitchenChangeStore` | a per-manufacturer driver (§5 S9) |
| `app/api/cron/staff-change-digest/route.ts` | `openStore: getKitchenChangeStore` | hands over the Neon directory and `portsOf(organization)` |

**Routes.** The coordinator's premise was that W1b resolves the organization in every staff route. That premise **does not
hold for four routes** [src: grep for `readRouteOrganization|readOrganizationOrRefuse|resolveRequestOrganization`].
`app/api/staff/kitchens/[id]/notes`, `/status`, `/unhide` and `/seen` resolve none, because they have no limiter. The
routes that already resolve through `readRouteOrganization` (`account/route-organization.ts`) are `kitchens`,
`kitchens/[id]`, `kitchens/[id]/3d`, `kitchens/[id]/preset`, `kitchens/changed-count` and `audit`. The contact route
resolves inside `contact-production-ports.ts` (`:34`). W5 adds `readRouteOrganization` to the four routes, first thing
after the cross-site check where the route has one, matching `app/api/staff/kitchens/route.ts`.

### 4.4 Cross-cutting conversion traps [src]

1. **Refusals are read from the executor's error.** `ScopedExecutor` wraps every failure as
   `ScopedExecutorError(failure, { cause: ReducedCause, constraint })`, and it has no `.code`
   (`scoped-executor.ts:70-90`, `:203-219`). Today the stores read `.code` and `.constraint` off the driver error:
   - the contact collision, `neon-contact-submission-store.ts:232-242`;
   - the actions refusals, 22003, 2201E and 2201F, via `writeRefusalOf` → `reducedCauseOf` (`neon-staff-kitchen-actions-store.ts:285-290`);
   - 22012 → `not-recorded` and 42501/42P01 → `unavailable` in `staffAuditStoreErrorFrom` (`neon-staff-audit-store.ts:225-245`);
   - the kitchen-change store, through `neon-dashboard-store-support.ts:108-130` (W6a-shared), which calls `staffAuditStoreErrorFrom`.

   Unconverted, a 404 or 409 refusal becomes 503 and a collision is never drawn again. **Rule:** `staffAuditStoreErrorFrom`
   learns to read a `ScopedExecutorError`'s `cause.code` and `constraint`. The change is **additive and the signature is
   unchanged** (W6a's and W6b's stores import it: `neon-translation-store.ts:16`, `neon-dashboard-store-support.ts:16`,
   `neon-staff-preset-store.ts:18`). The same reading goes into the contact store and `writeRefusalOf`, following
   `neon-rate-limit-store.ts:140-147` (`isWindowEndConflict`). **W5 does not edit `neon-dashboard-store-support.ts`.**
2. **Repeat policy is kept per call.** The executor's default is `any-transient` (`repeat-policy.ts:16`). Each converted
   call keeps today's behaviour:

   | Call | Policy |
   | --- | --- |
   | the audit `record` | `never` |
   | the actions batch | `never` |
   | `markSeen`, `claimDigestDay`, `recordDigested` | `never` (`writeRows` sends once, `neon-dashboard-store-support.ts:160-176`) |
   | `listDigestEligible`, the reader's reads, the audit page, `statusFacts` | default |
   | the contact `lookUp`, `record` (the upsert, ADR 0145, `:90-96`), `markNotified`, `findSentReference` | default |

   Each is asserted per call in a statement test.
3. **Left joins stay left joins.** For a joined table the organization goes in `ON`, never in `where`. A visitor-sent
   kitchen (`account_id` null) must keep appearing in the list, the count and the digest.
4. **Executor reads are one statement per transaction.** `readOne` runs two reads in parallel today (`:106-117`). It may
   become one `queryAll` of both statements, or two `queryOne` calls. Either is acceptable, and neither changes the
   answer.

### 4.5 The session-liveness copy (cross-wave)

A1, A2, A4, A5 and K1 each hold `NeonSessionStore.findLive`'s liveness test word for word. Tests extract the text from
`from account_sessions s` to `interval '1 second') > now()` and compare it with `findLive`'s
(`neon-staff-kitchen-actions-store.statements.test.ts:84-90`, `:233-249`; `neon-staff-audit-store.statements.test.ts:183-261`;
`neon-kitchen-change-store.statements.test.ts:216-225`) [src]. Those tests construct
`new NeonSessionStore(WELL_FORMED_UNREACHABLE_VALUE)`. **W4b converts `NeonSessionStore` concurrently**, and W6a's and W6b's
statements hold the same copy. The organization clause therefore needs one spelling and one position across W4b, W5, W6a
and W6b, or these tests go red at merge. See open question Q1.

## 5. Slices

Slices run in this order, one developer at a time. Each slice owns its files, and no two slices own the same file. At most
five must-fix items per slice. Fakes live in `src/` and count as production files. "Paired tests" are the slice's own test
files. They do not count toward the file limit.

| Slice | Items (≤ 5) | Production files (owned) | Paired tests | Reading |
| --- | --- | --- | --- | --- |
| **S1 Staff audit store** | (1) A5 over `StatementScope`: ins, liveness scoped (§4.5, per Q1), and the divide-by-zero guard unchanged. (2) S2's page statement extracted to `staff-audit-statements.ts` and scoped (where on `e`; on for 5 joins). (3) The store takes `ScopedExecutor<NeonStatement>`; `record` is `repeat: "never"`, `page` default. (4) `staffAuditStoreErrorFrom` reads `ScopedExecutorError` additively, signature unchanged (§4.4.1). (5) `FakeStaffAuditStore(organizationId, tables?)` partitions events and sees only its organization's directory rows | `neon-staff-audit-store.ts`, `staff-audit-statements.ts` (new), `fake-staff-audit-store.ts`; plus, per Q5, `staff-fixtures-for-tests.ts`, limited to an optional `organizationId` on W5's own planters (request, state, note, audit event). It is a shared hotspot, and every changed line is listed | `neon-staff-audit-store.statements.test.ts`, `neon-staff-audit-store.live.test.ts`, `fake-staff-audit-store.test.ts`, the `qa-l3-s3-*` / `qa-l3-s5-*` files that call `staffAuditInsertStatement(sql, …)`, and an F-1/F-8 two-organization case appended to `tests/support/staff-audit-store-contract.ts` | Plan §5.2 (statement rule), §7 F-1, F-2, *Column grants*; ADR 0197 d7, d10, d12; ADR 0173; this file §4.1 (A5, S1, S2), §4.4, §4.5; `scoped-executor.ts`; `rate-limit-statements.ts`; `neon-rate-limit-store.ts:128-147`; `staff-audit-store.ts` (shapes only) |
| **S2 Staff kitchen actions** | (1) A1, A2, A3 and A4 over the scope (where / on / ins). (2) A2's `do update` guard. (3) The batch (A6) through `executor.queryAll`, `repeat: "never"`, with the isolation level per Q2. (4) `writeRefusalOf` reads the executor's error, so 22003→not found, 2201E→wrong state, 2201F→moved and 22012→not recorded, exactly as today. (5) `FakeStaffKitchenActionsStore(organizationId, tables?)` partitions kitchens, states and notes | `staff-kitchen-actions-statements.ts`, `neon-staff-kitchen-actions-store.ts`, `fake-staff-kitchen-actions-store.ts` | `neon-staff-kitchen-actions-store.statements.test.ts`, `.live.test.ts`, `fake-staff-kitchen-actions-store.test.ts`, a two-organization case appended to `tests/support/staff-kitchen-actions-store-contract.ts` | Plan §5.2, §7 F-1, F-8; ADR 0197 d10; ADR 0173 (refusal order, fail-closed audit); this file §4.1 (A1–A6), §4.4, §4.5; S1's `staffAuditInsertStatement` |
| **S3 Staff kitchen reader** | (1) R1 scoped: the CTE where on `cs`, where on `d`, on for 5 joins; constants byte-identical. (2) R2 scoped (a whole-table count). (3) R3 and R4 scoped, including the `csv` lateral. (4) The reader over the executor (default repeat). (5) `FakeStaffKitchenReader(organizationId, tables?)` partitions accounts, kitchens, requests, statuses, notes and seen marks | `staff-kitchen-statements.ts`, `neon-staff-kitchen-reader.ts`, `fake-staff-kitchen-reader.ts` | `neon-staff-kitchen-reader.statements.test.ts`, `.live.test.ts`, `fake-staff-kitchen-reader.test.ts`, a two-organization case appended to `tests/support/staff-kitchen-reader-contract.ts` | Plan §5.2, §7 F-1, F-5 (first sentence); ADR 0178 A-12; ADR 0173; ADR 0180; ADR 0185; this file §4.1 (R1–R4), §4.4.3 |
| **S4 Contact submission store** | (1) C1–C4 extracted to `contact-submission-statements.ts` as builders over the scope. (2) C4: ins, and the conflict target `(organization_id, client_request_id)`. (3) C5: both reference index names, read from the executor's error, still at most `MAX_REFERENCE_PROPOSALS` draws; repeat policy per §4.4.2. (4) `FakeContactSubmissionStore(organizationId, tables?)` keyed by `(organization, client_request_id)` and `(organization, reference)`. (5) T1 and T2 take `organizationId` first, refusing nothing else they refuse today | `contact-submission-statements.ts` (new), `neon-contact-submission-store.ts`, `fake-contact-submission-store.ts`, `delete-contact-submissions-for-tests.ts`, `count-contact-submissions-for-tests.ts` | `contact-submission-statements.test.ts`, `neon-contact-submission-store.test.ts`, `.driver.test.ts`, `contact-submission-store-check.test.ts`, `fake-contact-submission-store.test.ts`, `delete-/count-contact-submissions-for-tests{,.live}.test.ts`, `qa-8i-contact-submission-live.adversarial.test.ts`, `qa-8k-contact-test-only.adversarial.test.ts`, a two-organization case appended to `tests/support/contact-submission-store-contract.ts`. **Excess (call sites of T1 and T2, test code):** `apps/web/tests/e2e/support/contact-run.ts` (+ `contact-run.test.ts`), `contact-submission-route.e2e.spec.ts`, `qa-8k-contact-live.adversarial.e2e.spec.ts`, passing `LEMNARIA_ORGANIZATION_ID` (`apps/web/tests/support/lemnaria-organization.ts:7`); `packages/persistence/tests/require-test-runner.test.ts`; `apps/web/tests/lib/server/rate-limit/no-test-only-reach-in-source.test.ts`; and **`packages/persistence/tests/sent-kitchen-view-repository.live.test.ts` (W4a's, being converted concurrently: hotspot, Q4)** | Plan §5.2, §7 F-1, F-5, *Column grants*, *The expand window* (contact bullet); ADR 0197 d10; ADR 0153 (personal columns are never selected); ADR 0157; ADR 0145; ADR 0151; this file §3, §4.1 (C1–C5, T1–T2), §4.4.1–2; `delete-rate-limit-counters-for-tests.ts` |
| **S5 Kitchen change store** | (1) K1 scoped, with the `design_staff_seen` guard. When the guard blocks, the answer is `not-found` and **no audit row is written** (Q6). (2) K2: ins, `on conflict (organization_id, day_key) do nothing`, **targeted**; a unique violation is **not** mapped to `already-claimed`. (3) K3 scoped, including the entries `not exists`. (4) K4 scoped: the round CTE, the `update`, the `held` count, and the conflict target `(organization_id, day_key, design_id)`. (5) `FakeKitchenChangeStore(organizationId, tables?)` keyed by `(organization, day)` for rounds, `(organization, day, design)` for entries and `(organization, design)` for marks; every write `repeat: "never"` | `kitchen-change-statements.ts`, `neon-kitchen-change-store.ts`, `fake-kitchen-change-store.ts` | `neon-kitchen-change-store.statements.test.ts`, `.live.test.ts`, `fake-kitchen-change-store.test.ts`, a two-organization case appended to `tests/support/kitchen-change-store-contract.ts` (do not edit `DashboardStaffWorld`, which is W6a-shared) | Plan §5.2, §5.3 (*Jobs*), §7 F-1, F-8, *The expand window*; ADR 0178 A-12, A-13 and its 2026-10-27 amendment; ADR 0197 d10; this file §3, §4.1 (K1–K4), §4.4; `neon-dashboard-store-support.ts:108-176` (read, do not edit) |
| **M1 mini-review** | Logic and clean-code read S1–S5 together, against §4.1 row by row: every statement scoped, every left join still left, every guard present, every repeat policy, both reference names, K2 targeted. No live run is needed for the review | — | — | This file §4, §7 F-rows; the S1–S5 diff |
| **S6 Grants, privilege test, census** | (1) A runbook section, "M18 W5 column grants (§5.4 step 1b)", with the seven statements of §4.2, pre- and post-grant `has_column_privilege` probes, and the `app_m18` note. (2) The wave applies them to `app_m18` on `lemn_conf_m18_test` (owner, idempotent, add-only) and quotes the probe output. (3) The privilege test asserts, for **W5's seven tables only**, the exact `INSERT` and `SELECT` column sets including `organization_id`. (4) The privilege test **plans every converted W5 statement as the application role**, built under `statementsBuiltUnder(PROBE_ORGANIZATION, …)`: C1–C4, R1–R4, A1–A5, S2, K1–K4. (5) The five `owedTo("W5", …)` lines are deleted from `tenant-store-census.test.ts`, and any new live file is listed in `live-suite-census.test.ts` | none (shared files only, every changed line listed in the close-out per §8 Q3): `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md` (new section appended), `packages/persistence/tests/application-role-privileges.test.ts`, `tests/support/contact-submission-columns.ts`, `tests/tenant-store-census.test.ts`, `tests/live-suite-census.test.ts` | the privilege test itself (run as `app_m18`) | Plan §5.4 (step 1b), §7 *Column grants*, W8-4; ADR 0153; ADR 0008; ADR 0197 d8 and the 2026-12-11 W0 note (S0.4); runbook `:20-40`, `:42-63`, `:933-1117`, `:1189-1225`, `:2266-2376`; `application-role-privileges.test.ts:700-770`, `:815-1160`, `:1366-1400`, `:2185-2320` |
| **S7 Staff reads and audit per organization** | (1) `getStaffAuditStore(organization)` as a per-organization Map. (2) `commitAuditRow` takes the organization, plus its W6a call site (one line, Q4). (3) `getStaffKitchenReader(organization)`, plus its W6b call site (one line, Q4). (4) `changed-count-cache.ts` keyed by `OrganizationId`. (5) `staff-kitchens.ts`, `staff-audit-log.ts` and `staff-changed-count.ts` pass the organization they already hold | `staff-audit-store-instance.ts`, `staff-audit-commit.ts`, `staff-audit-log.ts`, `staff-kitchen-reader-instance.ts`, `staff-kitchens.ts`, `changed-count-cache.ts`, `staff-changed-count.ts`. **Excess, declared:** 7 files, against about 5; two of them are ≤ 20-line getter modules. They are kept together because changing `commitAuditRow` and the getter is not type-correct without every caller. Plus one line each in `price-dashboard/price-dashboard-service.ts:312` (W6a) and `staff/staff-kitchen-preset.ts:176` (W6b) | `changed-count-cache.test.ts` (the two-organization case), `staff-audit-query.test.ts`, `staff-page.test.ts`, and tests of each getter (F-2); `apps/web/tests/support/staff-world.ts` gains per-organization worlds (append) | Plan §5.3 (*Store getters*, *Caches*), §7 F-2, M-6; ADR 0197 d6, d7; ADR 0178 A-12 (the poll and its no-audit exemption); `csp-report-store-instance.ts`; `read-organization-or-refuse.ts`; this file §4.3 |
| **S8 Staff actions per organization** | (1) `getStaffKitchenActionsStore(organization)`. (2) `addNoteAsStaff`, `setStatusAsStaff` and `unhideKitchenAsStaff` take `organization`. (3) The notes, status and unhide routes call `readRouteOrganization` first (503 / framework 404 per W3 rulings (a)–(d)) | `staff-kitchen-actions-store-instance.ts`, `staff-kitchen-actions.ts`. **Excess, declared:** `app/api/staff/kitchens/[id]/{notes,status,unhide}/route.ts` | tests of those routes; `qa-m18-w1b-route-census.adversarial.test.ts` must stay green unedited | Plan §5.3; §7 W3 rulings (a)–(d); ADR 0173; `account/route-organization.ts`; `app/api/staff/kitchens/route.ts` (the pattern); this file §4.3 *Routes* |
| **S9 Kitchen change: seen mark and the digest per manufacturer** | (1) `getKitchenChangeStore(organization)`. (2) `markKitchenSeenAsStaff` takes `organization`; the seen route calls `readRouteOrganization`. (3) A per-manufacturer driver following `pruneEveryOrganization`: it receives `Pick<OrganizationDirectory, "listOrganizations">`; filter `{ kinds: ["manufacturer"], statuses: <Q7> }`; it runs the unchanged single-organization `runStaffChangeDigest` once per organization, with `portsOf(organization)`; a store that cannot be made fails that organization only. (4) The run answers failure if any organization failed, the list was empty or the list threw; per-organization outcomes carry the id and never a cause. (5) The cron route passes the Neon directory and `portsOf`, answers 503 on run failure, and logs per organization | `kitchen-change-store-instance.ts`, `staff-kitchen-seen.ts`, `run-staff-change-digest.ts` (or a new `run-staff-change-digest-for-manufacturers.ts` beside it), `app/api/cron/staff-change-digest/route.ts`. **Excess, declared:** `app/api/staff/kitchens/[id]/seen/route.ts` | `run-staff-change-digest.test.ts`, `qa-k4-digest-run.adversarial.test.ts`, the cron route's test, a new driver test (fakes, D-1), and the Neon expand-window arm (D-2) | Plan §5.3 (*Jobs*), §7 *The expand window*, W7-1, W7-2; ADR 0178 A-13 and *Digest hardening (F6)*; ADR 0197 d6; `prune-rate-limits.ts:73-160` (the pattern); `organization-directory.ts:84-112`; `cron-auth.ts`; `mail-sender.ts:6-12` (one inbox) |
| **S10 Contact per organization** | (1) `getContactSubmissionStore(organization)`. (2) `contact-production-ports.ts` passes the organization it holds. (3) `readSentReference` takes the organization; the contact and done pages pass the one they resolve (W4a hotspot, Q4) | `contact-submission-store-instance.ts`, `contact-production-ports.ts`, `sent-reference.ts`. **Excess, declared:** `app/[locale]/d/[id]/contact/page.tsx`, `app/[locale]/d/[id]/done/page.tsx` | `contact-page-sent-reference.test.ts`, `contact-page-gate.test.ts`, `done-page-gate.test.ts`, the contact route tests | Plan §5.3; §7 F-2, F-5; ADR 0157; ADR 0160 d5 (the page's read deadline); this file §4.3 |
| **M2 mini-review** | Logic and clean-code read S7–S10: no getter without an organization, no module-level instance serving two organizations, the cache keyed by organization, every route resolving before the store, and the digest driver's failure isolation | — | — | This file §4.3, §7 F-2, M-6, D-1; the S7–S10 diff |

**Order and dependencies.**
- S1 → S2: S2 consumes the converted `staffAuditInsertStatement`.
- S1 → S5: S5's error mapping relies on S1's executor-aware `staffAuditStoreErrorFrom`.
- S3 and S4 depend only on the executor, but run after S1 so that the error-reading rule lands once.
- M1 follows S5.
- S6 needs S1–S5, because it plans their builders.
- S7–S10 need S1–S5. S9 needs S5 and S6, because the Neon digest arm runs as owner but the route's planned statements
  need S6's grants.
- M2 follows S10. Then wave QA, then the reviews.

**Expected red between slices.** The census (`tenant-store-census.test.ts`) is red from S1 until S6 deletes the W5
entries, as its own header says (converting turns it red until the entry is deleted [src: `:18-21`]).

Persistence typecheck is red from the end of S1 until the end of S2, because `neon-staff-kitchen-actions-store.ts:230`
calls `staffAuditInsertStatement(this.sql, …)`, which S1 changes. `apps/web` typecheck is red from the end of S1, when
`staff-audit-store-instance.ts`'s `new NeonStaffAuditStore()` no longer compiles, until S10. **An implementer does not
fix red outside their slice's files.** The slices are sequential, and QA gates on the end state.

## 6. Must not happen

- A statement on any of the seven W5 tables, or a join to `designs`, `accounts`, `account_sessions` or `presets` inside a
  W5 statement, that does not name `organization_id`.
- A left join turned into an inner join by an organization predicate in `where`.
- A claim of the digest day written as a targetless `on conflict do nothing`, or a unique violation on claim read as
  `already-claimed`. Either is the silent skip that plan §7 forbids.
- A `do update` over `design_id` (seen mark, request state) that rewrites another organization's row.
- A seen mark that writes an audit row when it marked nothing.
- A write that starts retrying, or a read that stops retrying.
- A refusal (404 or 409 on the staff actions, `not-recorded` on the audit) that becomes a 503.
- A getter that serves two organizations from one instance, or a changed count of B answering A.
- A test that writes into organization 2, apart from the Lemnaria e2e flows that already do and remove their own rows by
  id or marker (ADR 0151). A Neon digest run that lists organization 2.
- A test that plants B with A's value of `client_request_id`, `reference` or `day_key` before `0052` (plan §8). Those are
  the keys `0052` makes per organization. `design_id` on `design_staff_seen` and `design_request_states` stays global for
  good, and planting B under A's `design_id` is exactly what F-8.1 and F-8.2 require.
- A grant beyond §4.2: no `UPDATE (organization_id)`, nothing table-wide.
- Any edit to `STAFF_VISIBLE_PREDICATE`, `EFFECTIVE_SEEN_REVISION` or the liveness text beyond Q1's ruling.
- Any edit to `neon-dashboard-store-support.ts`, `fake-dashboard-support.ts` or `DashboardStaffWorld` (W6a-shared), or a
  change to the signature of `staffAuditStoreErrorFrom` or `requireOneAuditRowInserted`.

## 7. Acceptance criteria

**Where each criterion runs.**
- **Fake.** Fake store and contract arm, run under `pnpm --filter @lemnaria/persistence run test` or the `apps/web` suite.
- **Neon (owner).** A live contract arm against `lemn_conf_m18_test` under the owner credential with **no policy present**,
  so it passes by the statement rule alone.
- **Neon (app role).** The privilege test as `app_m18`.

All Neon arms are runnable now, because 0045 is applied. Test organizations come from `createTestOrganizations` (ids ≥ 3,
`kind = 'manufacturer'`, `tests/support/test-organizations.ts` [src]). Fakes use `FAKE_ORGANIZATION_A` and `_B` (3, 4).
Every owner read-back first asserts that its planted count is non-zero (plan §7 [doc]).

### F-1: application scoping (each store; fake and Neon (owner))

**F-1.0, applies to F-1.1 to F-1.5.** Every arm first plants B's rows in **every tenant table the store's statements
touch** (§4.1 *Tables* column). Where a key is still global, B's values are distinct from A's. Then A operates. The
assertions are:
- A's reads contain none of B's rows;
- every row of B's is byte-identical afterwards, read back as owner;
- every row A wrote carries A's id.

| # | Store | What A does | Must hold | Must not happen |
| --- | --- | --- | --- | --- |
| **F-1.1** | Contact | `lookUp` and `findSentReference` | They answer `absent` / `none` for B's ids and B's design revision | — |
| | | `record` | Creates A's row only | — |
| | | `markNotified` on B's `client_request_id` | Fails as a missing row does today; B's `notified_at` is unchanged | — |
| **F-1.2** | Staff reader | `listPage` (every segment, the status filter, search, `onlyChanged`), `countChanged`, `readOne` on B's design id, notes | `total`, `changed_count` and the rows count A's kitchens only; `readOne(B's id)` is `none` | — |
| | | — | A visitor-sent kitchen of A's (`account_id` null) is listed and counted | A predicate in `where` that drops it |
| **F-1.3** | Staff actions | Note, status and unhide on B's design id | Each answers `kitchen-not-found` and writes no row, audit row included | — |
| | | Note, status and unhide on A's design | Writes only A-stamped rows in `design_notes`, `design_request_states`, `staff_audit_events` | — |
| | | Unhide | Clears only A's `hidden_by_client_at` | — |
| **F-1.4** | Kitchen change | `markSeen(B's id)` | `not-found` | — |
| | | `listDigestEligible` | Excludes B's kitchens and is not held back by B's entries | — |
| | | `claimDigestDay(dA)` with B holding a round on a different day | Claims A's round only | — |
| | | `recordDigested` | Counts only A's entries in `sent_count` | — |
| **F-1.5** | Staff audit | `page` | Lists A's events only; `total` counts A's only | — |
| | | Page joins | Resolve only A's accounts, designs and presets | B's same-named rows appear |
| | | `record` | Writes an A-stamped row | — |

**F-1.P (property, fake).** fast-check, seeded. For any interleaving of up to N operations by A and B on one shared fake
world (writes and reads of the five stores), every read under A equals the read the same operations would give in a world
holding only A's operations. Each failure is shrunk to its interleaving.

### F-2: getters (`apps/web`; fake)

- **F-2.1.** `getStaffKitchenReader`, `getStaffKitchenActionsStore`, `getKitchenChangeStore`, `getStaffAuditStore` and
  `getContactSubmissionStore` each require an `OrganizationId`. A `@ts-expect-error` call without one is a compile
  error, checked in the test.
- **F-2.2.** `get…(A) === get…(A)`, and `get…(A) !== get…(B)`. Each store is built over `openScopedExecutor` with exactly
  its organization, asserted by mocking `openScopedExecutor` and reading the id it received.
- _Amended 2026-12-13 (W5 close): F-2.3 covers only the five W5 getters; see close record, amendment A3._
- **F-2.3.** No module under `apps/web/src/lib/server/{staff,contact}` keeps a `let` store binding. A source scan lists
  the five modules and finds a `Map<OrganizationId, …>` in each.

### F-5: W5 part (fake and Neon (owner)); same-key cases are W8a's

- **F-5.1.** Staff of A list only A's kitchens, as in F-1.2. This includes the web path: `GET /api/staff/kitchens` on A's
  host, with `TRUSTED_HOST_SOURCE=host` and fakes, returns A's kitchens and not B's.
- **F-5.2.** A contact retry in A creates or updates only A's row. The same `client_request_id` sent twice in A answers
  `stored`, `isNew: false` the second time. B's rows are byte-identical. B's ids are distinct values (the expand window).
- **F-5.3.** The reference redraw recognises the per-organization index too.
  - With a proposer forced to collide in A, the store draws again and stores a fresh reference.
  - Proven on Neon (owner) against a pre-planted A row with that reference. The planted row is A's own, so this is not a
    cross-organization reuse.
  - Proven on a statement test that feeds a `ScopedExecutorError` naming each index in turn. **Both** names cause a
    redraw; any other constraint name does not.

### F-8: every `do update` (fake and Neon (owner))

- **F-8.1, the seen mark.** Setup: B's `design_staff_seen` row is planted under the `design_id` of a design of A's (no
  foreign key exists or is planned, ADR 0197 d10 [doc]). A marks that design.
  - Answer: `not-found` (Q6).
  - B's row is byte-identical.
  - **No `staff_audit_events` row** was written by A's call. The owner counts A's audit rows before and after, and the
    "before" count is non-zero.
- **F-8.1b, the case a naive Q6 rewrite breaks (fake and Neon (owner)).** Staff X marks A's design at revision R. Staff Y
  then marks it at R, and again at a lower revision.
  - Each of Y's marks answers `ok` and writes one audit row whose `actor_account_id` is **Y**.
  - The seen row keeps `seen_by_account_id = X` (ADR 0178 A-12).
- **F-8.2, the request status.** Setup: B's `design_request_states` row is planted under A's `design_id`. A saves a
  status.
  - A's answer is the ordinary `moved` refusal (2201F), and the batch aborts.
  - B's row is byte-identical, and A's audit row did not commit.
- **F-8.3, the contact upsert.** Its conflict target is the composite. A plant of B under A's `client_request_id` is a
  same-key case: **W8a, not W5**. QA must not write it before `0052`.

### Digest (D-rows)

- **D-1 (fakes): the success arm and failure isolation.** The directory lists A then B, both `manufacturer`; a fake sender
  accepts.
  - Each organization claims its own round for the same day key, and the run is `sent` or `nothing-to-send` per
    organization.
  - The driver asks the directory for `kinds: ["manufacturer"]` only. With a consumer organization in the fake directory,
    no store is opened for it.
  - An injected failure in A (a store that cannot be made, or a claim that throws) leaves B done, and the run answers
    failure.
  - An empty list answers failure, and so does a list that throws.
  - Per-organization outcomes carry the organization id and the existing `DigestFailureCode`. No cause text or exception
    message reaches the log line or the body (ADR 0178 F6).
  - **Property (fast-check, seeded):** for any list of 0–6 organizations, each with an injected outcome from
    {ok, nothing, claim-fails, store-fails}, the run answers failure exactly when the list is empty or any organization
    failed. Every listed organization appears exactly once in the outcomes, in list order.
- **D-2 (Neon (owner)): the expand-window arm. It turns red at W8a by design.**
  - _Amended 2026-12-13 (W5 close): the claim rejects with `DashboardStoreError` `unexpected-answer`, not SQLSTATE
    `23505`, and the Neon arm lives at the persistence store level. See the W5 close record, amendment A1._
  - **Setup:**
    - The directory is a fake listing only the test pair, in fixed order: A, then B.
    - The stores are real `NeonKitchenChangeStore`s over `openScopedExecutor(A, testUrl)` and `openScopedExecutor(B, testUrl)`.
    - The sender is fake.
    - `now` is injected on a day key that the owner reads as having **0** rounds before the run (`aDayNobodyClaimed()`
      exists in `kitchen-change-store-contract.ts:1401` [src]). This keeps an organization-2 round from making A fail too.
  - **Assert:**
    - A's outcome is not `failed`.
    - B's outcome is `failed` with `errorCode: "DIGEST_CLAIM_FAILED"`. **It is not `already-claimed`**: that difference
      is what catches a targetless `on conflict do nothing`.
    - The run answers failure.
    - Read as owner: exactly one round exists for that day, and its `organization_id` is A's.
    - The store-level cause of B's failure carries SQLSTATE `23505`. This is asserted on the store call directly:
      `claimDigestDay` rejects with a `DashboardStoreError` whose cause code is `23505`. It must not resolve
      `{ kind: "already-claimed" }`.
  - **Cleanup:** removes the pair's rounds through `removeMarkedOrganizations(…, ["staff_change_digest_entries",
    "staff_change_digest_rounds"])`. Organization 2's rows are never named.
- **D-3: no test run writes into organization 2.** Every Neon digest test hands over a directory listing test
  organizations only. A static check in the test file fails if `NeonOrganizationDirectory` is constructed there.

### M-6: cache (fake)

- **M-6.1.**
  - **Setup:** **the same reader instance** stands for A and B, and its `countChanged` answers differently per call.
  - **Assert:** within one poll interval, `readSharedChangedCount(A)` then `readSharedChangedCount(B)` asks the reader
    twice. B's held count never answers A, and the reverse.
  - A reader-keyed cache fails this test.
- **M-6.2.** A failed read for A is not kept, and B's held count survives it. A clock that steps back makes only that
  organization's entry stale.
- **M-6.3 (property, fast-check, seeded).** For any sequence of polls `(organization ∈ {A, B, C}, nowMs)`, every answer
  equals the value of the most recent read **of the same organization** that is within the interval, or a fresh read.

### Column grants (Neon (app role); S6)

- **G-1.** For each of `staff_audit_events`, `design_notes`, `design_request_states`, `design_staff_seen`,
  `staff_change_digest_rounds` and `staff_change_digest_entries`, the `INSERT` column set equals today's set plus
  `organization_id`, exactly. `UPDATE` sets are unchanged, and none contains `organization_id`.
- **G-2.** On `contact_submissions`:
  - `SELECT` columns equal the seven, plus `priced`, plus `organization_id`, exactly;
  - `INSERT` stays table-level;
  - `UPDATE` stays `notified_at` alone;
  - every personal column (`PERSONAL_COLUMNS`) stays unreadable, proved by the existing per-column refused probes
    (ADR 0153).
- **G-3.** Every statement in §4.1 (C1–C4, R1–R4, A1–A5, S2, K1–K4) is built under `PROBE_ORGANIZATION` by its own
  builder and **planned (`explain`) as `app_m18` without a 42501**. Without the S6 grants, at least C4 and K2 are refused
  42501. This red-before-grant run is quoted, so the test is shown able to fail. S6 runs in this order:
  1. write the arms;
  2. run them as `app_m18` and quote the red;
  3. apply the grants;
  4. re-run them and quote green.

  Grants are add-only, so **nothing is revoked** to show the red again. If a grant is already present when S6 starts, the
  close-out records that the red arm could not be shown for that table.
- **G-4.** The privilege test asserts nothing about tables outside W5, and no whole-database exact set. Sibling waves'
  grants land on the same role concurrently.
- **G-5.** The runbook section lists exactly the seven statements of §4.2. Its post-grant probe shows only those columns
  changing. It is marked as executed only on `lemn_conf_m18_test` as `app_m18`, with the quoted output.

### Census

- **CEN-1.** `tenant-store-census.test.ts` has no `owedTo("W5", …)` block, and passes. None of the five Neon store files
  imports a raw opener: `openApplicationDatabase`, `openDatabase`, `openDatabaseSession` or `neon` (W3 ruling (g)).
- **CEN-2.** `live-suite-census.test.ts` passes with every new or renamed live file listed.

### Lemnaria unchanged (M-1, W5 slice of it)

- **L-1.** The existing W5 contract suites pass under organization 2 semantics, with only the store construction and
  fixture organization changed. The full e2e suite against `lemn_conf_m18_dev` passes with no spec edited except to pass
  an organization to a fixture (plan M-1).
- **L-2.** Every refusal mapping is preserved, asserted in the statement tests:
  - 22003, 2201E, 2201F and 22012 map to the same results as before;
  - 42501 and 42P01 map to `unavailable`;
  - a reference collision is drawn again.
- **L-3.** Repeat policy per call matches §4.4.2, asserted per call on a recording executor
  (`tests/support/recording-scoped-executor.ts` [src]).

## 8. Open questions (each with a recommendation; the coordinator rules before the named slice)

| # | Question | Recommendation | Before |
| --- | --- | --- | --- |
| **Q1** | **Liveness text across W4b, W5, W6a and W6b (§4.5).** Five W5 statements and the W6a and W6b statements must match `findLive` word for word, and W4b is changing `findLive` now. | The coordinator fixes one spelling now and sends it to all four waves. The recommended spelling is `from account_sessions s join accounts a on a.organization_id = s.organization_id and a.id = s.account_id where s.organization_id = ${org}::bigint and s.token_hash = …`. It puts the organization inside the extracted span, before the existing predicates, which stay unchanged. Until W4b merges, W5's comparison tests compare against that recorded string. At merge they compare against the converted `findLive` again. | S1 |
| **Q2** | **The isolation level.** The executor's driver `transaction(statements)` passes no options (`scoped-executor.ts:183` [src]). `@neondatabase/serverless` 1.1.0 sends `Neon-Batch-Isolation-Level` only when `isolationLevel` is given (`index.mjs:~1285-1290` [src]), so the database default applies. The actions batch names `ReadCommitted` today (`:87`), as W4a's, W4b's and W6b's stores do (`share-link-repository.ts:145`, `neon-account-store.ts:552`, `neon-staff-preset-store.ts:96` [src]). | `scoped-executor.ts` gains an isolation option, or always sends `ReadCommitted`. This is one coordinator-owned change for every wave. The alternative is to accept the database default and add a privilege-test assertion that `app_m18`'s `default_transaction_isolation` is `read committed` [inf: the Postgres default; the runbook `:150` already warns about a raised default]. | S2 |
| **Q3** | **"Append only" cannot hold for two shared test files.** `application-role-privileges.test.ts` has exact-set arms that list W5 tables' `insertable` columns (`STAFF_TABLE_GRANTS` `:815-1100`) and the contact readable set (`:1366-1395`, `READABLE_COLUMNS_WITH_0026`). It also has explain arms that call W5 builders as `(recordedStatement, …)` (`:2185-2320`). `tests/support/contact-submission-columns.ts` defines `READABLE_COLUMNS`, which the contact statement test also reads. | Allow in-place edits to exactly these lines: the six `insertable` arrays gain `"organization_id"`; a new `COLUMNS_ADDED_BY_M18_W5 = ["organization_id"]` joins the contact readable set; the W5 explain arms switch to `statementsBuiltUnder`. S6 lists each changed line in the close-out. | S6 |
| **Q4** | **Call sites in sibling-owned files.** `price-dashboard-service.ts:312` (W6a: `commitAuditRow`), `staff-kitchen-preset.ts:176` (W6b: `getStaffKitchenReader()`), the contact and done pages (W4a: `readSentReference`; W4a also converts `loadOwnedDesign` there), and `packages/persistence/tests/sent-kitchen-view-repository.live.test.ts` (W4a: it calls `deleteContactSubmissionsForTests`, whose signature S4 changes). Also W4b's `admitStaff` change touches W5's staff modules. | W5 makes the one-line edits in W6a's and W6b's files and declares them. In the pages, W5 passes the organization the page already resolves if W4a has landed; otherwise it calls `resolveRequestOrganization()` there and the coordinator keeps one call at merge. W5 threads `organization` through its request objects so that W4b's later `admitStaff` edit is only an argument. | S7, S10 |
| **Q5** | **Two-organization Neon fixtures.** F-1 needs designs, accounts and sessions planted in test organizations. Their planters in `staff-fixtures-for-tests.ts` (`plantStaffDesignForTests` `:167`, `plantStaffAccountForTests` `:93`) are W4a's and W4b's surface, and the file is a shared hotspot. | W5 adds a **new** file, `tests/support/contact-and-staff-organization-rows.ts` (an append under `tests/support/**`), which plants under an explicit organization through the owner URL. W5 changes `staff-fixtures-for-tests.ts` only to add an optional `organizationId` to its own planters (request, state, note, audit event); the default keeps today's callers unchanged. | S1 |
| **Q6** | **The seen mark when the F-8 guard blocks.** Today `audited` inserts from `admitted` (`kitchen-change-statements.ts:81-86`), so a mark the guard skipped still commits an audit row, and the store throws `unexpected-answer` (`neon-kitchen-change-store.ts:174-179`). | `audited` still inserts `from admitted m`, so the actor stays the session's account. It gains `where exists (select 1 from marked)`. **Do not take the actor from `marked`**: it returns only `seen_revision`, and `seen_by_account_id` keeps the earlier account when the displayed revision is not greater. A visible kitchen with `marked_rows = 0` answers `not-found`. In every reachable case today `marked` returns exactly one row whenever `admitted` does [inf: falsified by any existing contract case where `admitted` and `marked` differ], so Lemnaria's behaviour is unchanged. The logic reviewer checks this against ADR 0178 A-12 ("conditional on the same admission"). | S5 |
| **Q7** | **The digest's status filter.** Plan §5.3 names only `kind = 'manufacturer'`, but `OrganizationFilter` requires explicit `statuses` (I1, `organization-directory.ts:99-102`). | `statuses: EVERY`, the literal reading of §5.3, written as a named constant with the reason, as `prune-rate-limits.ts:84-90` does. The coordinator confirms that a suspended manufacturer still gets a digest. | S9 |

## 9. Contradictions with the parent plan or the coordinator's brief (reported, not re-decided)

1. **Routes [src].** The brief says W1b resolves the organization in each staff route. Four staff write routes (notes,
   status, unhide, seen) and the contact and done pages resolve none. W5 adds the four routes (S8, S9). The pages depend
   on W4a (Q4).
2. **The plan §6 W5 row lists `0045` as a W5 item.** The coordinator wrote and applied it (`4cf9edf7`). W5 is code-only,
   per the brief's constraint 1. This is not a conflict, but the W5 row should be amended at close.
3. **"Exact new set" (plan §7 *Column grants*) and "do not assert a whole-database exact set" (the brief).** These are
   compatible: G-1 and G-2 assert exact per-table sets for W5's seven tables only. W8-4's whole-database exact set stays
   W8b's.
4. **The executor cannot express an isolation level** that four waves' stores rely on today (Q2). This is a gap in W3's
   executor contract, not in this plan.
5. **One mail inbox, many manufacturers (R6).** Plan §5.3 makes the digest iterate every manufacturer, but the shop path
   sends to "the configured shop inbox … the only recipient there is" (`mail-sender.ts:6-12` [src]). With a second
   manufacturer present, its kitchens and customer names would be mailed to Lemnaria's inbox.

## 10. Risks

| # | Risk | Mitigation |
| --- | --- | --- |
| R1 | An organization predicate in `where` on a left-joined table hides visitor-sent kitchens, and the counts drop silently | §4.1 key *on*; F-1.2's visitor-kitchen clause; M1 reads every join |
| R2 | Refusal SQLSTATEs are lost behind `ScopedExecutorError`, so 404 and 409 become 503 | §4.4.1; L-2 per SQLSTATE; S1 lands the reading once |
| R3 | A write starts retrying through the executor's default and lands twice (an audit row, a note) | §4.4.2; L-3 per call |
| R4 | The digest's expand-window arm passes by accident: an organization-2 round on the same day fails A too, or a targetless claim reads as `already-claimed` | D-2's 0-rounds pre-read, its `DIGEST_CLAIM_FAILED` ≠ `already-claimed` assertion, and the store-level 23505 assertion |
| R5 | Merge conflicts with W4a, W4b, W6a and W6b in the liveness text, the shared test files and the sibling call sites | Q1, Q3, Q4 and Q5 ruled before the slices; every shared-file line listed |
| R6 | **Cross-tenant mail.** A second manufacturer in any deployed directory has its kitchens mailed to Lemnaria's inbox | Not fixed here: per-organization recipients are P2. **Gate (recommended, to be recorded by the coordinator beside backlog 388):** no environment holds a second `manufacturer` row until the digest's recipient is per organization. On M18's databases the test organizations are `manufacturer` (`test-organizations.ts:8`, `:45` [src]), but no cron runs there, and every test hands over its own directory (D-3) |
| R7 | The staff audit page now filters by organization while its index `staff_audit_events_newest_first_idx` has no organization column. One organization's page scans past others' rows | P1 holds one organization (so no change). Recorded for P2 scale. No index is added in W5 (no migration) |
| R8 | `markSeen` under Q6 changes a statement ADR 0178 describes | Q6 ruling; logic review; F-8.1; the existing K1 contract cases unchanged |

## 11. Verification method

These are run by the coordinator at close. Each output is quoted. Filtered output is not evidence for an absence
(`rtk-proxy.md`).
- `rtk proxy pnpm --filter @lemnaria/persistence run typecheck`, and the same for `@lemnaria/web`.
- **Persistence.** `rtk proxy pnpm --filter @lemnaria/persistence run test:exclusive-lock` and `test:non-exclusive-lock`
  against `lemn_conf_m18_test` (owner). Quote the pass/skip counts. The W5 live files must have **run**, not skipped.
- **Privilege test.** `DATABASE_URL=<app_m18 URL> rtk proxy pnpm --filter @lemnaria/persistence exec vitest run
  tests/application-role-privileges.test.ts`. Quote the line `reached database "…" as role "…"`. Also quote G-3's red run
  before the grants (S6 item 2).
- **Web.** `rtk proxy pnpm --filter @lemnaria/web run test` (affected files at minimum, per WORKFLOW's 2026-12-11
  narrowing). The e2e suite against `lemn_conf_m18_dev` (M-1).
- `rtk proxy pnpm --filter @lemnaria/persistence exec vitest run tests/tenant-store-census.test.ts
  tests/live-suite-census.test.ts`.
- **Statement check.** A `rtk proxy grep` per §4.1 row confirms that `organization_id` appears in each statement text. QA
  does not trust this alone, and checks the planned statement through G-3.
- **eslint and prettier.** `rtk proxy` on every changed file.

## 12. QA and review dispatch lines

- **QA reading.** Plan §2 *Must not happen*, §5.2 (statement rule), §5.4 (step 1b), §7 F-1, F-2, F-5, F-8, *Column
  grants*, *The expand window*, §8 (W4–W6 bullet); ADR 0197 (decisions 7, 10, 12 and the W0 note); ADR 0006; ADR 0151;
  ADR 0153; ADR 0178 A-12 and A-13; `engineering-conventions.md`, *Coverage an adversarial pass owes*; this file §4, §6,
  §7.

  **Attack list.**
  - A whole-table `exists`, `update` or `count` still unscoped (⚠ rows of §4.1).
  - A join with the organization in `where`.
  - A conflict target without the organization, or a `do update` without its guard.
  - A targetless claim, or a 23505 read as `already-claimed`.
  - A refusal that became 503.
  - A write that retries.
  - The cache answering across organizations with one reader instance.
  - A digest that skips the second manufacturer silently.
  - A converted statement whose grant is missing but whose test runs only as owner.
  - A test planting a reused still-global key before `0052`.
  - Any test reaching organization 2.
- **Logic reviewer reading.** ADR 0197 (decisions 6, 7, 10, 12), ADR 0153, 0157, 0173, 0178 (A-12, A-13, F6), 0180 and
  0185; plan §5.3 and §7 (F-rows, *Column grants*, *The expand window*); this file §4, §7, §8 (Q1, Q2, Q6, Q7 as ruled)
  and §9; the wave diff.
- **Clean-code reviewer reading.** `best-practices/engineering-conventions.md`; the wave diff. The checks are:
  - builders are pure over `StatementScope`;
  - error reading is consolidated rather than copied a fourth time;
  - the per-organization getter pattern is reused, not re-invented;
  - functions stay at most 20 lines.
- **Mini-reviews.** **M1** after S5 (persistence); **M2** after S10 (web). Each is a logic and clean-code pass on that
  half's diff with its §7 rows, before the next half starts.
- **Security reviewer.** Not in the plan's §6 tier for W5. The coordinator may add one for R6 and for the
  `contact_submissions` grant (ADR 0153's personal-column boundary). The architect recommends it for S6 only.

## 13. Close-out owed (for the coordinator and scribe)

- **Parent plan.** §6 W5 row: `0045` landed in `4cf9edf7`; Q1–Q7 rulings; R6's gate. §7: the W5 status block, in W1b's
  form.
- **ADRs.** The 0153 amendment (the `SELECT (organization_id)` grant, with personal columns still unreadable); notes on
  0150 and 0157 (the book is the organization's), and on 0173, 0180 and 0185 (staff see their organization's kitchens).
- **Runbook.** The new section, marked as executed on `lemn_conf_m18_test` only.
- **STATUS and the backlog.** R6's gate and R7's index note.

## 14. W5 close record, 2026-12-13

Evidence tiers: **doc-quoted** (the coordinator's open-items list and the logic review of this wave, both read by the
scribe), **source-verified** (read in the repository by the scribe), **inference**. The wave commit is `43d770fd`
(`feat(m18): wave W5 — contact and staff stores per organization`); the wave's earlier commits, newest first, are
`c56de9e5` (review fix round R1), `197a1455` (adversarial QA tests), `e4af6dd2` (M2 fixes), `6727a5dc` (S10 contact per
organization) [source-verified: recent log in the session context]. Not committed by the scribe.

### 14.1 Shipped scope (doc-quoted, logic review)

- The contact flow names the organization at every hop: ports, upsert (old key plus guard), `markNotified`, sent
  reference, staff list and read, seen mark (K1), changed count (cache keyed by organization), digest (K3, K4).
- The digest runs once per manufacturer row at one instant, and the mail key is `staff-change-digest/<org>/<day>`.
- Lemnaria (organization 2) keeps its behaviour (M-1). The one byte-visible change is its provider idempotency key,
  `staff-change-digest/<day>` to `staff-change-digest/2/<day>` (R1.L5); harmless, because the round claim prevents a
  resend on deploy day.
- In production the directory lists only organization 2: migration 0036 seeds organization 1 as `consumer`, so it is
  filtered out.

### 14.2 Verification evidence

- **Figures, doc-quoted: commit message of `43d770fd`, coordinator-run** (the scribe re-ran nothing): "persistence W5
  files owner 43/47 then the 4 lock-timed-out files re-run green (3 files 266 tests; kitchen change live 80/80);
  privilege test as app_m18 78/84, the 6 reds are W6a/W6b tables only (presets, price_book_versions,
  catalogue_availability_changes, design_price_notices, preset_working_copies x2); apps/web 10809 passed, 1
  pre-existing flaky (qa-m10-r4a4, green on re-run: 12 passed); tsc both packages 0; eslint and pnpm format:check
  clean. Intermediate wip commits were made with --no-verify; 43d770fd ran the pre-commit hook."
- The wave changed 156 files against `m18-multi-tenant-foundation`; the full list is in
  the output of `git diff --name-status m18-multi-tenant-foundation...43d770fd`
  [doc-quoted: coordinator].
- Privilege test as `app_m18`: 78 of 84 arms pass; the 6 red arms are W6a/W6b tables (presets,
  `price_book_versions`, `catalogue_availability_changes`, `design_price_notices`, `preset_working_copies` x2). Their
  `organization_id` INSERT grants are already applied on `lemn_conf_m18_test`, and their test lines are owned by
  W6a/W6b [doc-quoted, open-items item 10].
- Coordinator rule for load failures: files that fail to load are not passes. The three-adapter and
  `configurator-domain` builds were S10's; S9's 19 files (including `staff-kitchen-changed.dom` and
  `qa-m11-w3b-version-agreement`) were re-run before QA; at close the web suite must load every file [doc-quoted].
- Flaky test, pre-dating W5: `qa-m10-r4a4-creation-draft-states.adversarial.test.ts:280` failed once with
  "expected '1dsi9ygtv6onmq3bxoklg' not to contain 'gtv'". A random 21-character id contained a 3-letter substring by
  chance; the test was last changed in `216d8fa1` (2026-11-09) and was green on re-run [doc-quoted]. **Proposed backlog
  item for the coordinator:** replace the substring assertion with one that cannot collide with a random id.

### 14.3 Amendments to this plan (dated 2026-12-13; the build differs from the plan)

- **A1, D-2.** The claim rejects with `DashboardStoreError` `unexpected-answer`, with no SQLSTATE and no `23505`
  (the K2 ruling, below). The driver maps any claim rejection to `DIGEST_CLAIM_FAILED`. The Neon expand-window arm
  lives at the persistence store level (`neon-kitchen-change-store.live.test.ts`: asserts `unexpected-answer` and a
  read-back of the own organization), because `apps/web` has no Postgres driver by design. The driver mapping is
  covered on fakes (the S9 D-1 arm). QA-W5-1: a run-level Neon arm is absent; accepted [doc-quoted, items 6, 11, 19].
- **A2, S5(2).** K2 is `on conflict (day_key) do nothing` plus a read-back of the round `where organization_id` is the
  own organization: an own row is "already claimed", no own row is a loud failure (`DIGEST_CLAIM_FAILED`). A targetless
  `do nothing` is forbidden: it would turn B's cross-organization `day_key` collision into a silent "already claimed"
  (§7). One re-send on 23505 of exactly the non-arbiter index, owed to W8a 0052 [doc-quoted, items 5, 17].
- **A3, F-2.3.** Covers the five W5 getters only. `staff-preset-store-instance.ts` (W6b) and
  `sent-mark-store-instance.ts` (W4b) remain singletons, and the sent-mark write is not organization-scoped until W4b
  [doc-quoted, item 16].
- **A4, rename.** `READABLE_COLUMNS_WITH_0026` is now `READABLE_COLUMNS_GRANTED` [doc-quoted, coordinator brief]. The
  readable set is the 7 columns plus `priced` plus `organization_id` (ADR 0153 amendment).
- **A5, cron body.** The digest response body is `{status, errorCode?, organizations: [...]}` (was one outcome), with
  new codes `DIGEST_NO_MANUFACTURER_LISTED` and `DIGEST_ORGANIZATIONS_UNAVAILABLE` [doc-quoted, item 13, R1.L1].
- **A6, ADR list (§13).** ADR 0178 was missing from §13 and is added (A-12, A-13, D-2).

### 14.4 Coordinator rulings and dispositions (doc-quoted, open-items)

- **S6 grant.** `GRANT INSERT (organization_id) ON staff_audit_events TO app_m18` was applied early on
  `lemn_conf_m18_test` by W6a (Q6 ruling). The privilege test expects it; this wave's runbook section owns it.
- **Rolled-back harnesses.** `qa-l3-s3`, `qa-l3-s4`, `m10-s4` and `m12-w6d` (on Postgres) bind organization 2 inside
  transactions that are rolled back. Accepted: nothing persists, and ADR 0151 concerns persisted rows.
  `qa-m10-k3-seen-at.live` is owed to S5 and was not run.
- **S4 blocker, expand-window race.** A concurrent same-organization, same-id contact record loser hits the non-arbiter
  old primary key (23505 `contact_submissions_pkey`). Fix: that exact constraint is treated like a reference collision
  within `MAX_REFERENCE_PROPOSALS`, only until W8a 0052 drops the old key. The same mechanism on digest rounds and
  entries (K2, K4) surfaces as a loud failure, accepted.
- **Expand-window rule (all waves).** Until W8a, `on conflict` targets the old key plus a guard
  (`where t.organization_id = excluded.organization_id`), or `do nothing` plus a read-back naming `organization_id`; a
  cross-organization conflict yields no row and is refused, never success. A non-arbiter-index race gets a bounded
  re-send (two attempts in total) on exactly that index.
- **Fakes.** Fakes key contact requests and rounds per organization, so B may reuse A's id or day in a fake where Neon
  refuses until 0052. Accepted per D-1 and F-8.3, §6 (M1-L8). K4 same-organization race on the non-arbiter entries
  index is a loud failure, not re-sent.
- **M2-L2.** Accepted (Q4, transitional): the contact and done pages resolve the organization outside
  `readSentReference`'s try and deadline; W4a moves the resolution earlier.
- **Digest mail key bug (fixed in the M2 round).** `staff-change-digest.ts` keyed mail by day only, the same for every
  manufacturer on a day, so provider dedupe could have dropped B's mail while B's entries were recorded digested. The
  key now includes the organization id.
- **Process incident.** QA ran `pkill -f "vitest run"` once, which may have killed other sessions' vitest runs; the
  coordinator was told. Rule: agents kill only their own PIDs, never by pattern.
- **Known stale guard.** `no-persistence-fake-in-source.test.ts:11` scans the literal `new FakeContactSubmissionStore()`;
  the new constructor signature weakens it (S10 to fix).

### 14.5 Deferred and owed work, with owner

| Owner | Item |
| ----- | ---- |
| **W8a** | Remove the expand-window handling: C4 `on conflict (client_request_id)` plus its non-arbiter re-send; K2 `on conflict (day_key)` plus re-send; K4 `on conflict (day_key, design_id)` plus the `foreign_entries` check; the `MAX_REFERENCE_PROPOSALS` handling of `contact_submissions_pkey`. K1 (`design_id`) and A2 targets are permanent. Flip the arms: two-organization claim race, `sent_count`, mixed-session (0051 refuses the plant), D-2 store arm (QA-W5-3). Assert `designs.id` stays globally unique, since the permanent K1/A2 targets rely on it (SEC S5). |
| **W4a** | Scope `loadOwnedDesign` and stamp `contact_submission_views` with the organization (until then a send on a mapped non-fallback host writes the request as A and the view as 2; unreachable in P1, covered by backlog 388); move organization resolution on the contact and done pages earlier (M2-L2). |
| **W4b** | Scope the staff session check by organization: closes QA-W5-2 (`GET /api/staff/kitchens/changed-count` admits any staff session on any host) and SEC S4 (foreign-organization session existence oracle in the 404/422 before audit commit); makes the sent-mark write organization-scoped (A3). Merge item R1.L3: five W5 copies of the liveness text (A1, A2, A4, A5, K1) adopt W4b's `liveSessionPredicate` fragment, or the statement-test extraction is rewired to the fragment's text. Backlog 388 gate refinements S1 and S2 and QA-W5-2 are closed by W4b at merge; the coordinator verifies at merge. |
| **W6a** | The organization's price book: `contact-production-ports.ts` `readTheRequestsBook()` still calls `readActivePriceBook()` with no organization, and ADR 0185's `estimatesOfKitchen` price comparison depends on it (R1.L2). |
| **W6b** | The unscoped preset store (SEC S2: from-kitchen preset path, W5 reader scoped, then W6b's store with session CTE and audit default organization 2). Added to backlog 388's gate list. `staff-preset-store-instance.ts` stays a singleton until then. |
| **W8b** | Assert the K1/A2 `do update` guard is evaluated before the row-security conflict check, so F-8.1 and F-8.2 stay `not-found` / `moved`, not 42501 (inference from `ExecOnConflictUpdate` order). |
| **Coordinator** | Backlog 388's fourth gate must read "no second manufacturer ROW", not "reachable organization" (SEC S1: the digest iterates manufacturer rows of any status, so a suspended or unmapped second row would send its customers' PII to Lemnaria's single inbox). Add the flaky-test backlog item (14.2). Deferred follow-ups: a generic per-organization getter helper across the six getters including W1b's CSP (M2-C1); a test-world registry helper if a fourth world appears (M2-C5). Nit R1.L6: derive the digest mail key and the store's organization from one argument; the run is serial, so cron time grows linearly (P2). Merge-tree conflicts expected with W4b, W4a, W6a and W6b (files in the logic review, R1.L3). |

### 14.6 Documentation updates

ADR notes appended (append only): 0153 (amendment), 0157, 0150, 0173, 0180, 0185, 0178, 0197 (decision 10). Not edited by
the scribe, by instruction: `docs/STATUS.md`, `docs/milestones/done/M18-multi-tenant-foundation.md`, `docs/BACKLOG.md`,
`docs/decisions/README.md`; the coordinator records W5 there at merge.

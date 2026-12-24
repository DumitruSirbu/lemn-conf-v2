# M18 W4a — Designs: wave plan

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

> **STATUS: PLANNED — 2026-12-12.** No code written. Branch `claude/m18-w4a-designs-33b152`, base `6bf9eaee`
> (`m18-multi-tenant-foundation`). The parent plan is [`M18-multi-tenant-foundation.md`](M18-multi-tenant-foundation.md)
> (§6 W4a row, §7 *W4a … W6b*). This plan has its own file because five sessions are editing the parent plan and
> `STATUS.md` at once. At the wave's close the scribe folds a short status note into the parent plan's §7. The parent
> keeps its acceptance criteria, and this file adds the W4a-specific ones.
>
> **Close-out, 2026-12-13.** Implemented, QA'd, reviewed and verified on this branch at HEAD `6a0d3042`, awaiting the
> coordinator's merge [coord]. Where shipped code differs from the text below, a **Superseded** note sits beside the stale
> text (R1/Appendix A, R2, R3, R9, R12); the ADR amendments of 2026-12-13 record what shipped.
>
> Tier: **Full + mini-review**, with the security reviewer added because the wave touches share links and persistence
> (`WORKFLOW.md` step 4). The developer dispatches run **one at a time in this one tree**.

**Evidence tiers.** **[src]** read at `6bf9eaee`, with file:line. **[doc]** a document in this repository.
**[coord]** the coordinator's brief or a coordinator message of 2026-12-12. **[inf]** the architect's reasoning, with
what would falsify it.

---

## 1. Goal

Put the designs family under the scoped executor with **no change Lemnaria's users can see**:

- the configuration repository, the share-link repository, the design row source and the sent-kitchen view repository;
- their fakes and contracts;
- their `apps/web` getters and every call site;
- the `backup-designs` cron.

At the close the four store files are off the census allowlist. Every statement they send names `organization_id` on
every table it reads or writes. No getter serves two organizations. A share or sent-kitchen token opens only on its own
organization's host. The backup writes one snapshot per organization under a per-organization prefix.

## 2. Scope

**In.**
- The executor hunk that hands `isRetry` to statement builders (R1).
- Four statement modules on `StatementScope`, and the four stores over `ScopedExecutor<NeonStatement>`.
- `FakeSentKitchenViewRepository`, `FakeConfigurationRepository` and `FakeDesignClaimRepository` partitioned by
  organization.
- The two-organization contract arms (F-1, the F-8 analogue of R5, and cross-stamp).
- The two `*-for-tests` design helpers name the organization.
- The six web getters, as per-organization maps (F-2), and every call site.
- `backup-designs` iterates organizations and its cron route maps the outcome.
- The restore runbook's *where the files are* section.
- Minimal edits to the census and the privilege test (§9).

**Out.**
- **Any migration.** `0043` is landed and applied: `create unique index if not exists designs_organization_id_unique
  on designs (organization_id, id)` (`0043_designs_keys_expand.sql:5` [src], commit `4cf9edf7` [coord]).
- **Any grant** (R13).
- `getPresetRepository` (W6b's), left byte-identical in `repository.ts` [coord constraint 3].
- `FakeHeldDesigns` (R14, assigned to W6a).
- The six tables with no foreign key (ADR 0197 d10).
- The restore **drill** and the restore procedure for the new layout. Those are W7 item 4. W4a updates only where the
  files are.
- W7's organization id on log lines (W7 item 3).
- The account kitchen store (W4b).
- Contact submission statements (W5).

## 3. What the code is today [src]

- **No store in the family is scoped.**
  - `NeonConfigurationRepository` takes a connection URL and runs 11 `retryOnTransientFailure` sites plus one
    unretried `this.sql` claim (`neon-configuration-repository.ts:310,456,502,539,569,602,655,669,689,715`; claim at
    `:743`).
  - `mint` and share `issue` pass `{ isolationLevel: "ReadCommitted" }` to `sql.transaction`
    (`neon-configuration-repository.ts:315`, `share-link-repository.ts:145`).
  - `issue` and both `saveAuthorized` arms read `isRetry` from the retry callback (`share-link-repository.ts:130`,
    `neon-configuration-repository.ts:456,502`).
- **The executor gives a builder no `isRetry`**, and its driver passes no transaction options:
  `transaction: (statements) => sql.transaction(statements)` (`scoped-executor.ts:182`; `send` at `:154`).
- **When no isolation level is set, the driver sends no isolation header.** It sets
  `Neon-Batch-Isolation-Level` only when `isolationLevel !== void 0` (`node_modules/@neondatabase/serverless/index.mjs:1285`).
- **W4a's conflicts are all `do nothing`; no W4a statement has a `do update`.** Instances:
  `on conflict (id) do nothing` (`neon-configuration-repository.ts:371,376`), `on conflict (token_hash) do nothing`
  (`share-link-repository.ts:196,247`; `sent-kitchen-view-repository.ts:191`).
- **Whole-table or unscoped predicates W4a must scope:**
  - the mint's rotate `update designs … where visitor_hash = $from` (`neon-configuration-repository.ts:352`);
  - the claim `update … where visitor_hash = $v and account_id is null` (`:743-747`);
  - share `issue` statement (2)'s `not exists (select 1 from design_share_links where token_hash = $t)`
    (`share-link-repository.ts:175-180`);
  - every `join designs d on d.id = s.design_id`;
  - the backup's `from designs order by id` (`design-row-source.ts:71-89`).
- **Grants are table-level for every W4a table:**
  - `designs`: `SELECT, INSERT, UPDATE` (`application-role-privileges.test.ts:1202-1215`);
  - `design_share_links`: the same (`:1299-1322`);
  - `contact_submission_views`: `GRANT INSERT, SELECT ON TABLE` (runbook
    `applying-a-table-migration-and-its-application-role-grant.md:226`; test `:1500`).
- **The backup.**
  - It writes `backups/designs/<ISO>-<8 hex>.ndjson` (`backup-designs.ts:15,316-319`) and rotates
    `list("backups/designs/")` (`:329`) with no filter on what it deletes.
  - `backup-presets.ts:257` does filter on deletion ("only pathnames under this export's own prefix").
  - The restore runbook says to list `--prefix backups/designs/` and pick the newest file (`design-db-restore.md:122-128`).
- **Consumers of W4a modules inside persistence.**
  - `design-thumbnail-statements.ts:4` and `design-thumbnail-store.ts:7` import the type `SaveCredential` from
    `neon-configuration-repository.ts`.
  - `neon-account-kitchen-store.ts` (W4b) imports nothing from a W4a module (imports `:1-44`). It only mentions
    `NeonShareLinkRepository.issue`'s isolation pin in a comment (`:386`).
  - `price-dashboard-row-source.ts:152` and `preset-row-source.ts:59` mention `createNeonDesignRowSource` in comments
    only.
- **`apps/web` consumes persistence through `dist`** (`packages/persistence/package.json` `exports` → `./dist/index.js`).
  No vitest alias exists, so web sees a persistence change only after `pnpm --filter @lemnaria/persistence build`.
- **Call sites** (`grep -rn` over `apps/web/src`, every production hit):
  - **Already hold the organization:**
    - `app/api/designs/route.ts:47-49`;
    - `app/api/designs/[id]/route.ts:114-116,191-193`;
    - `…/[id]/share/route.ts:58,97,133`;
    - `…/[id]/preset/route.ts:115,249`;
    - `app/api/account/claim/route.ts:69-71`;
    - `staff/staff-preset-working-copy.ts:55-68` (the caller of `mintPrivateDesign`, `:126-137`);
    - `contact/contact-production-ports.ts:83` (`makeContactPortsWithoutBook(organization, …)`);
    - both price-notice routes (`app/api/designs/[id]/price-notice/route.ts:36-38`, `…/acknowledge/route.ts:38-40`).
  - **Hold none:**
    - `app/[locale]/s/[token]/page.tsx:69-73`;
    - `lib/server/load-owned-design.ts:41-48`, called by four `d/[id]` pages and by `contact-production-ports.ts:96`;
    - `lib/server/visitor-resume.ts:54-81`;
    - `lib/server/account/claimable-designs.ts:41-47`, called by `account/sign-in.ts:208` and
      `account/verify-email.ts:139`, both W4b files;
    - `lib/server/price-notice.ts:93-96,131-134` (`PriceNoticeRequest` has no organization).
  - **Mocks:** 89 web test files mock `@/lib/server/repository`.

## 4. Decisions (dated 2026-12-12)

Each decision is recorded here and goes into the ADR amendments of §11 at close. None overturns an earlier record
without saying so.

**R1 — The executor hands `isRetry` to the builder. This is an agreed cross-wave shape.** [coord: ruling relayed
2026-12-12, settled with W4b; hunks in the coordinator's note `executor-isretry.md`, copied verbatim into Appendix A.]
- **The hunks are in Appendix A, verbatim.** **What changes.** `StatementScope` gains a third constructor parameter and an `isRetry` getter. `send` takes the
  `Attempt`. `sendRepeatedUnder` takes `(attempt: Attempt) => Promise<Result>`, and `never` calls
  `send({ isRetry: false })`. No `isolationLevel` option, and no other change to `scoped-executor.ts` or
  `repeat-policy.ts`.
- **W4b applies the same hunks byte-identically.** W4a merges first, so the merge is clean. **The S1 implementer copies
  the note's hunks verbatim and changes no line around them.**
- **Alternatives rejected:**
  - **(a) Two statement lists per call, a first-attempt list and a retry list.** It doubles every builder, and the
    executor would choose by attempt anyway.
  - **(b) Drop the retry relaxation.** It reintroduces ADR 0145's false conflict after a lost acknowledgement.
  - **(c) `issue` keeps `retryOnTransientFailure` around a `queryAll`.** That nests two retry loops and leaves the
    executor's policy meaningless.
- **Why.** It is the smallest change that keeps today's retry-only predicates (`landed` in `saveAuthorized`, the
  visitor relaxation in `issue`) exactly as they are.

**R2 — The retry policy per operation preserves today's behaviour one for one.** Every W4a executor call names its
`repeat` explicitly, so a reviewer can audit it. None inherits the default by omission.

| Store | Operation | Today [src] | `ExecutionOptions.repeat` | Why it is safe |
| --- | --- | --- | --- | --- |
| configuration | `mint` | retried (`:310`) | `any-transient` | The id is drawn **before** `queryAll` (`:306-308`) and the builder only uses it, so a repeat cannot insert a second row; `on conflict (id) do nothing`; the rotate moves nothing twice; the final select reads by id and visitor. |
| configuration | `saveAuthorized` (both arms) | retried, with `isRetry` (`:456,502`) | `any-transient`, `landed` reads `scope.isRetry` | ADR 0145: the first attempt's own write answers success on a repeat only. |
| configuration | `load`, `loadOwned`, `loadAuthorized`, `loadEditable` (both arms), `resume`, `countClaimable` | retried | `any-transient` | Reads. |
| configuration | `claimVisitorDesigns` | **one attempt, not retried** (`:743`, comment `:731-735`) | **`never`** | A repeat would find its own rows claimed and answer "none claimed" when everything was. |
| share link | `issue` | retried, with `isRetry` (`:130`) | `any-transient`, statement (4) reads `scope.isRetry` | The token hash is fixed before the call; (2) and (3) are idempotent; (4) ignores `revoked_at` (`:107-115`). |
| share link | `revoke` | retried | `any-transient` | Idempotent ("revoked" covers "nothing active"). |
| share link | `status`, `loadShared` | retried | `any-transient` | Reads. |
| row source | `fetchDesignPage` | retried (`:71`) | `any-transient` | Read. |
| sent-kitchen view | `record` | retried (`:220`) | `any-transient` | The read-back answers `recorded` for an earlier attempt's row (`:153-156`). |
| sent-kitchen view | `load` | retried | `any-transient` | Read. |

- **Alternative rejected:** `cold-start-only` for the claim. It would repeat after a cold-start refusal, which happens
  before any statement runs, so it is safe in principle. But it widens a decision ADR 0172 D8's comment records as
  "not retried", and that is a behaviour change W4a has no ruling for.
- **Load-bearing for `mint`.** The id must stay outside the builder (criterion A-4).
- **Superseded (2026-12-13, as shipped):** the `mint` row's `on conflict (id) do nothing` here, and in §3, is not what
  shipped. Mint's two inserts use a **targetless** `on conflict do nothing`, plus a read-back that names the organization
  and refuses a cross-organization hit (the coordinator's amended upsert rule). Share-link and sent-kitchen-view inserts
  keep `on conflict (token_hash) do nothing` on the global key. Owed to W8a: share `issue` (3) on both arms, mint's two
  inserts, the view insert, and thumbnail ruling (e).

**R3 — The `ReadCommitted` pin is dropped, and the isolation level is asserted by a test instead.**
**Superseded (2026-12-13, as shipped): the pin is not dropped.** `mint` and share `issue` keep
`isolation: "ReadCommitted"`, passed through the executor's option. The text below records the plan as written.
- **The ruling** [coord]: the executor has no `isolationLevel` option, so `mint` and `issue` lose the explicit pin.
- **What they run under now.** With no header, the driver leaves the level to the server's default, which is
  PostgreSQL's `read committed` unless `default_transaction_isolation` was changed [src: `index.mjs:1285`; inf].
- **Where the pin was recorded.** Only in code comments (`share-link-repository.ts:105-108,144`,
  `neon-configuration-repository.ts:313-314`, `neon-account-kitchen-store.ts:386`). `grep -i
  "isolation|ReadCommitted"` over ADR 0145 finds nothing [src]. So no ADR is overturned, and a dated note on ADR 0145
  records the move.
- **How it is pinned now.** A live probe through `openScopedExecutor` asserts `current_setting('transaction_isolation')
  = 'read committed'` inside the executor's transaction (A-3). If the server default ever changes, the test fails
  rather than `issue` colliding on `0006`'s one-active-link index.
- **Alternative rejected:** an `isolationLevel` option on the executor. The coordinator ruled it out, and W4b's hunk is
  identical.

**R4 — Each converted store gets a statements module built on `StatementScope`.** The modules are
`configuration-statements.ts`, `share-link-statements.ts`, `design-row-statements.ts` and
`sent-kitchen-view-statements.ts`, all new under `packages/persistence/src/`. They follow `design-thumbnail-statements.ts`.
- Each builder takes `(scope, input)` and reads the organization from `scope.organizationId` only.
- The privilege test and the statement tests plan and read **the store's own builders**. No copied text constant is
  allowed: the test file `tests/support/sent-kitchen-view-statements.ts` is deleted once nothing imports it.
- **Types stay where they are.** `SaveCredential` and every exported port type stay in
  `neon-configuration-repository.ts`, and the public index's names do not change, so the thumbnail modules and other
  waves see no import move.
- **The census verdict.** The four modules import no raw opener.

**R5 — W4a has no `do update`, so F-8 applies as its analogue: B's row is planted under the same global key.**
- **View `record`.** With B's view planted under token hash T, A's `record` of T answers `taken`. The `exists`
  read-back filters `organization_id`, so it never answers `recorded` from B's row. B's row is byte-identical.
- **Share `issue` with B's token.** With B's link row planted under token hash T on a design of B, A's `issue` of T on A's
  own design behaves as follows:
  1. Statement (2) is scoped to A: `not exists (select 1 from design_share_links where organization_id = $org and
     token_hash = $t)`. It therefore sees no row, and it **revokes A's active link**.
  2. Statement (3) conflicts on the global `token_hash` and inserts nothing.
  3. Statement (4), under A, finds nothing, and the answer is `refused`.

  B's row is byte-identical. **This outcome is accepted and pinned.** RLS would produce the same, token hashes are
  256-bit random digests that keep their global key (ADR 0197 d10), and unscoping the sub-select to "fix" it would
  break the statement rule. The criterion exists so that nobody makes that fix.
- **Mint with B's design id.** This is not plantable as a meaningful case: ids are server-drawn. The statement-text
  criterion (A-2) covers it.
- **Alternative rejected:** a composite conflict target `(organization_id, token_hash)`. No such unique index exists
  before W8a, and ADR 0197 d10 keeps token hashes global.

**R6 — Cross-stamped share links before `0051`.** A `design_share_links` row stamped B under a design id that A's
`designs` row holds opens on neither organization:
- `loadShared` in A is `none`, because the join names `organization_id` on both tables;
- `loadShared` in B is `none`;
- A's `status` reports `active: false` for it;
- A's `revoke` leaves it byte-identical.

This mirrors W3 ruling (e) and `qa-m18-w3-cross-stamp-contract.ts`. W8a's `0051` closes the state.

**R7 — A view naming another organization's contact request is accepted until `0051`.**
- **The state.** Before `0051` the foreign key `contact_submission_views → contact_submissions (client_request_id)` is
  global. A's `record` naming B's `client_request_id` therefore passes the reference and stores a row stamped A.
- **W4a does not guard it with a sub-select on `contact_submissions`.** Such a guard names
  `contact_submissions.organization_id` in a `where`. That needs `SELECT (organization_id)`, which is W5's grant (parent
  §7 *Column grants*), so it would be a 42501 for the application role in production.
- **Pinned behaviour.** On the fake, a request id unknown to A is refused as the repository error, because
  `isRequestStored` is per organization. On Neon, the cross-organization row is stored and stamped A. B's row and B's
  request are byte-identical, and B's `load` of A's token is `none`.
- **Closure.** W8a's composite foreign key closes it.
- *Amended 2026-12-15 (scribe, W8a close):* the closing migration is **`0052`**, not `0051`. `0052` adds
  `contact_submission_views_organization_request_fkey` over `(organization_id, client_request_id)` and drops the global
  one [source-verified: `packages/persistence/src/migrations/0052_contact_and_digest_keys_contract.sql:12-19`; doc-quoted:
  W8a plan §4.3]. The W8a branch is not merged. Thumbnails and share links (R6) are `0051`'s, as stated.
- **Alternative rejected:** wait for W5's grant. That would serialise W4a behind W5, against the parallel-waves
  amendment (parent §6, 2026-12-12).

**R8 — A token opens only on its organization's host.** This amends ADR 0002 and adds a note to ADR 0114.
- `loadShared` and the sent-kitchen `load` read under the executor's organization. A token issued in A therefore
  answers `none` on B's host, and the share page renders its existing not-found view. That view is indistinguishable
  from an unknown token, so it is no oracle.
- The ungated `load(id)` kept for live suites also names the organization. A live suite reads its own organization's
  raw row and never another's.
- **Alternative rejected:** resolve a share token across organizations and redirect to the owning host. That is a
  cross-tenant existence oracle, and P1 has one reachable organization anyway.

**R9 — Backup layout: `backups/organizations/<id>/designs/`.**
- **The layout.** Each organization's export is written to and rotated under
  `backups/organizations/<organization id>/designs/` (trailing slash). The pathname tail is unchanged:
  `<ISO>-<8 hex>.ndjson`.
- **The layout passes through the port.** The `BackupBlobClient` port's `list(prefix)` and the Vercel adapter are
  unchanged (§5.3 I7c).
- **Rotation deletes only what it listed under its own prefix.** It deletes only pathnames that start with that prefix,
  even if the listing returned others, as `backup-presets.ts:257` does.
- **Why the slash after the id is load-bearing.** Without it, organization 2's prefix would also match 20, 202 and so on.
- **Alternative considered: `backups/designs/<id>/`** (the coordinator's example), **rejected.**
  - It nests the new files under the legacy root. A pre-M18 deployment that is rolled back to
    (`runbooks/rolling-back-a-deploy.md`) still runs `rotateOldBackups` over `list("backups/designs/")`.
  - That rotation would count every organization's files toward its 30-file cap and delete the oldest by `uploadedAt`.
    That would include real per-organization recovery points, while it kept its own snapshots, which are empty under
    `FORCE` [inf: falsified if `rotateOldBackups` at `backup-designs.ts:325-337` filtered by depth, which it does not].
  - It also needs the slash for a second reason: legacy names begin `backups/designs/2026-…`, which
    `backups/designs/2` would match.
  - An organization-first root is disjoint from the legacy root, so old code can never see the new files.
- **The other families.** Recommended to W6a and W6b as `backups/organizations/<id>/presets/` and `…/price-dashboard/`.
  This is advice, not binding.
- **Legacy flat files age out by the same 14-day rule, in one run-level step.** They hold organization 2's pre-M18
  rows, and the export is personal data whose stated promise is `BACKUP_RETENTION_DAYS` (`design-row-source.ts:17-20`,
  `backup-designs.ts:22`). Leaving them unrotated would break that promise indefinitely.
  - **How.** Once per run, not per organization, the job lists `backups/designs/`. It deletes only pathnames with
    **no further `/` after that root** (`^backups/designs/[^/]+\.ndjson$`), and only those older than
    `BACKUP_RETENTION_DAYS` by `uploadedAt`. There is no count cap.
  - **What it never touches.** The per-organization rotation never lists the legacy root, and this step never sees a
    per-organization file: the roots are disjoint.
  - **The effect.** The last pre-M18 snapshot stays a valid recovery point for 14 days after the merge, then goes. No
    owner action is needed.
  - **Failure.** The step's failure is reported as `rotation-failed` (a warning), never as an export failure.
  - **Alternative rejected:** the owner removes them by hand after W7. That is open-ended and leaves personal data past
    its promised retention.
  - **Superseded (2026-12-13, as shipped; review fix):** old flat files are deleted only when every listed organization
    exported successfully, and never in a run that lists no organization.
- **Superseded (2026-12-13): "empty under `FORCE`" is false until RLS lands.** A rolled-back deployment writes complete
  flat files of every organization's rows to `backups/designs/`. The restore runbook now says so
  (`design-db-restore.md`, step 1). The argument for the disjoint root stands; the claim about what the rolled-back
  snapshots hold does not.

**R10 — `DesignBackupRow` carries `organization_id` (as text).**
- **What changes.** The row source selects `organization_id::text as organization_id`, and `DesignBackupRow` gains
  `readonly organization_id: string`.
- **Why.**
  - The type's own doc comment says it mirrors the table's columns one to one (`design-row-source.ts:5`).
  - After `0055` a restore that omits the column fails.
  - A file moved out of its folder still says whose rows it holds.
  - A legacy file is told apart by the field's absence: legacy means organization 2, pre-M18.
- **Text, not number.** A `bigint` arrives as the driver renders it, the same reason `revision::text` is used.
- **Alternative rejected:** the prefix alone. The file would not be self-describing, and the restore would depend on the
  path surviving a copy.
- **Tests that move with it:**
  - `backup-restore-round-trip.adversarial.test.ts` restores the column and asserts each restored row's organization;
  - `design-export-names-designs-alone.test.ts` still finds `designs` and no other table.

**R11 — The backup job copies the prune's shape, and the cron route maps the outcome.**
- **The job.** `backupEveryOrganization({ directory, rowSourceOf, blobClient, now, report })`:
  - it lists organizations with `{ kinds: EVERY, statuses: EVERY }` (parent §5.3: "every organization"; a suspended
    organization's designs still need a recovery point);
  - it runs **one organization per unit**, its row source made lazily inside the unit (as `lazyStoreOf` does in
    `prune-rate-limits.ts`);
  - it gives each organization its own `BackupResult` with `organizationId`;
  - one organization's failure does not skip the rest.
- **Overall status:**
  - `export-failed` if any organization's export failed, or the directory listed none, or listing threw;
  - otherwise `rotation-failed` if any rotation failed;
  - otherwise `ok`.
- **Route.** `503` for `export-failed`, `200` for `ok` and `rotation-failed`, the same table as
  `HTTP_STATUS_BY_BACKUP_STATUS` (`route.ts:21-25`). The body carries the per-organization results and a stable code,
  never a message.
- **Organization 1** is listed and writes a legitimate one-newline snapshot.
- **Tests** inject a directory listing only the test's organizations and a fake blob client. No test lists
  organization 2.
- **Alternative rejected:** `kind = 'manufacturer'` only. That would skip organization 1's legitimate empty snapshot,
  against §5.3.

**R12 — Web getters and threading: resolve once, then pass the organization down.**
- **Getters.** The six getters (`getRepository`, `getAuthorizedDesignRepository`, `getEditableDesignRepository`,
  `getShareLinkRepository`, `getSentKitchenViewRepository`, `getDesignClaimRepository`) each take
  `organization: OrganizationId`. Each keeps a module-level `Map<OrganizationId, Store>` over
  `openScopedExecutor(organization)`, as in `rate-limit-store-instance.ts`.
- **One store per organization behind the configuration ports.** `getRepository`, `getAuthorizedDesignRepository` and
  `getEditableDesignRepository` share one map of `NeonConfigurationRepository` instances. `getDesignClaimRepository`
  keeps its own module and map, because test files that mock `repository.ts` whole must not take the claim with it
  (`design-claim-instance.ts:8-12`).
- **Routes** pass the organization they already resolved.
- **Pages:**
  - the share page calls `resolveRequestOrganization()` once and passes the result to both the share-link and the view
    lookup. It resolves **outside** the `share-read` try/report guard (`page.tsx` around `:50-55`), so the framework's
    `notFound()` for an unmapped host is not caught and logged as a `share-read` failure;
  - `loadOwnedDesign(organization, id)`, with each of the four `d/[id]` pages resolving once;
  - `resumeVisitor` resolves once at its top. W4b may reuse that binding for its account read. Its contract is "every
    branch is a redirect" (`visitor-resume.ts:44-53`), so a resolver failure that is not a framework answer
    (`unstable_rethrow` lets `notFound()` through) is treated **as a lookup failure**: a redirect to Step 1 that leaves
    the visitor cookie untouched.
    **Superseded (2026-12-13, as shipped):** the redirect is a 307 and logs status 307. After the W4b merge the route
    resolves the organization and passes it into `resumeVisitor`, rather than the function resolving at its top.
- **Cross-family call sites** [coord constraint 3]. Only the lines that thread the organization change:
  - `contact-production-ports.ts`: `loadOwned: (designId) => loadOwnedDesign(organization, designId)` and
    `sentKitchenViewsOnFirstUse(organization)`;
  - `price-notice.ts`: `PriceNoticeRequest` gains `readonly organization: OrganizationId`, and the two price-notice
    routes pass the one they resolved;
  - `staff-preset-working-copy.ts`: `mintPrivateDesign` receives the caller's `organization`, grouped into one
    argument object (clean-code ≤ 2 arguments);
  - `claimable-designs.ts`: `ClaimableDesignsAsk` gains `organization`. `sign-in.ts` passes `request.organization`, and
    `verify-email.ts` passes the organization of its request. Both are **W4b files**: one line each, reported to the
    coordinator for the merge.
- **Alternative rejected:** a getter that resolves the organization itself. That violates F-2 and §5.3 ("No getter
  derives it implicitly") and resolves more than once per request.

**R13 — No grant in W4a.** Every W4a table holds table-level `SELECT` and `INSERT` (and `UPDATE` where written), so
`organization_id` in a `where`, a column list or a join is covered (§3; parent §7 *Column grants*). The privilege test
still **plans every converted statement as the application role** (appended cases), so a missing privilege would be a
42501 in a test. The runbook gains no section.

**R14 — No fake is invented; `FakeHeldDesigns` goes to W6a.**
- **No fake today for share links or the server configuration port** [src: `grep` finds no `Fake…ShareLink…` and
  `FakeConfigurationRepository` implements the domain's `ConfigurationRepository`]. Their F-1 runs on Neon, plus
  statement-text tests over the recording executor. Web tests keep mocking the getter.
- **`FakeHeldDesigns`'s only consumers are W6a's price fakes and the dashboard worlds** (`fake-price-book-store.ts`,
  `fake-kitchen-defaults-store.ts`, `price-book-test-seed.ts`, `fake-dashboard-world.ts`). W6a partitions it. W4a does
  not touch it. **The coordinator is told.**
- `FakeConfigurationRepository` and `FakeDesignClaimRepository` (persistence tests only) are partitioned: each instance
  is bound to an organization over a table shared with its rivals.

**R15 — The error surface stays the same.**
- **`NeonSentKitchenViewRepository` keeps wrapping every failure into `SentKitchenViewRepositoryError`.** It keeps the
  reduced cause, as the thumbnail store's `failureFrom` does, because `contact/sent-kitchen-link.ts:100` decides on
  `instanceof SentKitchenViewRepositoryError`.
- **The configuration and share-link stores** let `ScopedExecutorError` propagate. Its message is fixed text and its
  cause is a `ReducedCause` (ADR 0146).
- **The failure log keeps its SQLSTATE.** `design-failure-log.ts:469-475` (`errorCodeOf`) reads `error.code`, which
  `ScopedExecutorError` does not carry. W4a makes `errorCodeOf` fall back to the reduced cause's `code`, so a line still
  says `42P01` rather than `unavailable`. That is one production file in S4b.
- **Alternative rejected:** defer to W7 item 3. That would ship a diagnostic regression between W4a and W7.

**R16 — The two design test helpers name the organization.**
- **What changes.** `deleteDesignsForTests` and `findWriteTokenHashesForTests` (owner credential, `openTestDatabase`)
  take `organization: OrganizationId` and filter on it. The e2e support (`tests/e2e/support/minted-designs.ts`) passes
  Lemnaria's id from `apps/web/tests/support/lemnaria-organization.ts`, because e2e mints through the fallback.
- **Why.** This keeps §2's "no statement on a tenant table without its organization" with no exception, as W1b did for
  its helpers.

**R17 — Surfaces kept stable for other waves.**
- **W4b.** Its account kitchen store depends on nothing W4a changes [src]. W4a keeps `SaveCredential`, the port type
  names and the index export names stable, and applies R1's hunks byte-identically.
- **W5.** W5 does not convert `sent-kitchen-view-repository.ts`. The census assigns it to W4a, and the coordinator's
  session note says so.
- **W6a.** The `PriceNoticeRequest.organization` field name is shared with W6a, which needs it for `getPriceStores`. The
  coordinator merges W4a first.

## 5. Coordinate anchors, scaling rules, structural dependencies

This wave has no geometry. The structural dependencies are relational:
- `design_share_links.design_id → designs (id)` and `contact_submission_views.client_request_id → contact_submissions
  (client_request_id)` stay global until W8a's `0051`. R6 and R7 record what that permits meanwhile.
- `designs_organization_id_unique (organization_id, id)` (`0043`) is the future composite target, and the row source's
  keyset walk `where organization_id = $org and id > $after order by id` can use it [inf].

## 6. Acceptance criteria (W4a-specific; the parent's F-1, F-2, M-1 to M-7 also apply)

"The suite" is the slice's paired tests. Only the coordinator runs the full persistence suite and the migration
rollback suite (parent §6, 2026-12-12). Test organizations are made by `createTestOrganizations` (ids ≥ 3, never 2), and
cleaned with `removeMarkedOrganizations(url, marker, ["design_share_links", "design_thumbnails",
"contact_submission_views", "designs"])` (children first). Every owner read-back first asserts a non-zero planted count.

**Executor**
- **A-1 (R1)** In a new file `scoped-executor.is-retry.test.ts`, with a driver that fails transiently once:
  - the first build sees `scope.isRetry === false`;
  - the repeat sees `true`;
  - under `never` the builder runs exactly once and sees `false`.

  The diff of `scoped-executor.ts` and `repeat-policy.ts` equals Appendix A hunk for hunk (reviewer compares).
- **A-2 (statement rule, at text level, per module)** For each W4a statements module, a test builds every statement
  through `statementsBuiltUnder` (or the recording executor) for organization A. It asserts:
  - every alias of `designs`, `design_share_links` and `contact_submission_views` in the text appears in an
    `<alias>.organization_id = $n` predicate, or names `organization_id` in an `insert` column list, **where `$n` is
    the parameter holding A's id**;
  - the number of such occurrences equals the number of table references.

  A count of parameters alone does not satisfy this. **A planted builder that drops one join's predicate turns the
  test red** (proved by a fixture in the test, not by editing production code).
- **A-3 (R3)** A live test through `openScopedExecutor` reads `current_setting('transaction_isolation')` inside the
  executor's transaction and finds `read committed`. It lives in the share-link live suite (S3), the code that depends
  on it, not in the unit file of A-1.

**Configuration repository**
- **A-4 (mint id)** With `lose-the-first-reply` (the first reply lost after commit), one `mint` leaves exactly one
  `designs` row for its visitor in A, and answers that row's id and revision.
- **A-5 (F-1, non-key credential reuse)** Organization B's designs are planted **with the same `visitor_hash`, the same
  `write_token_hash` and the same `account_id`** that A's caller presents. These are not keys, so this is legal before
  `0052`. **Every arm presents B's own valid credential for B's row**, so it fails only if the statement omits the
  organization; an arm with A's own credentials would pass whether or not the organization is checked. Under A:
  - `resume`, `loadOwned` and `countClaimable` see only A's rows;
  - `claimVisitorDesigns` claims only A's rows;
  - a `mint` with `rotate` from that visitor hash moves only A's rows;
  - `loadEditable` and `loadAuthorized` on B's design id, **with B's write-token hash, visitor hash or account id**,
    answer `none`, exactly as for an unknown id;
  - `saveAuthorized` on B's design id, **with B's credential and B's current revision**, is
    `DesignWriteForbiddenError`, never a conflict and never a write.

  B's rows are byte-identical (owner read-back) and every row A wrote carries A's id. The same arms run on the
  partitioned fakes where the fake implements the operation.
- **A-6 (claim not repeated)** Under a driver that fails transiently once, `claimVisitorDesigns` sends exactly one
  transaction and rejects. `mint`, `saveAuthorized` and the reads are repeated.
- **A-7 (ungated load)** `load(B's id)` in A raises `DesignNotFoundError`.

**Share links**
- **A-8 (F-1)** With B's designs and links planted:
  - A's `issue`, `revoke` and `status` on B's design id, **presenting B's own credential pair or B's account id** (not
    keys, so legal before `0052`), answer exactly as for an unknown id (`refused`). The arm discriminates only because
    the credential is valid for B's row;
  - B's link rows are byte-identical;
  - A's own issue still revokes A's previous link and mints one (Lemnaria's behaviour unchanged).
- **A-9 (R5 issue analogue)** A's `issue` with B's token hash revokes A's active link and answers `refused`. B's row is
  byte-identical.
- **A-10 (R6 cross-stamp)** The four arms of R6 hold on Neon.
- **A-11 (R8 wrong host, persistence)** `loadShared(T)` in B, for a token T A issued, is `none`. In A it is `found`.
- **A-12 (R2 retry-only relaxation kept)** The existing retry suites (`retried-writes-leave-no-trace.test.ts`,
  `qa-ce-s4-retry.adversarial.test.ts`) pass re-pointed to an executor over a test organization, with no assertion
  weakened.

**Sent-kitchen view**
- **A-13 (F-1 / R5)** With B's view planted under token T and B's contact parent:
  - A's `record` of T **naming B's exact `client_request_id`** answers `taken`. The foreign key accepts B's parent until
    `0051` (R7), so only the read-back's organization filter turns `recorded` into `taken`; with a different request
    id, `taken` would be guaranteed whatever the filter;
  - A's `load(T)` is `none`;
  - B's row is byte-identical.

  The B parent is planted by a W4a-owned helper, `tests/support/contact-parent-of-organization.ts`, with a distinct
  `client_request_id`. W5's fixtures are not edited.
- **A-14 (R7)** On Neon, A's `record` naming B's `client_request_id` stores a row stamped A, and B's request and views
  are byte-identical. On the fake, a request id unknown to A is the repository error.
- **A-15 (R15)** A driver failure from either operation surfaces as `SentKitchenViewRepositoryError` with no driver text.

**Fakes**
- **A-16** `FakeSentKitchenViewRepository`, `FakeConfigurationRepository` and `FakeDesignClaimRepository`: an instance
  bound to A never reads, answers from, or changes a row of the instance bound to B over the same table. A property
  test (fast-check, seeded) runs random interleavings of A and B operations: A's answers equal those of an A-only run.

**Web**
- **A-17 (F-2)** Each of the six getters requires an `OrganizationId`. A `@ts-expect-error` fixture calling one with no
  argument compiles only because it is an error. Two organizations get two distinct instances; the same organization
  gets the same instance twice. No module-level non-map binding remains in `repository.ts` or `design-claim-instance.ts`
  except `presetRepository` (W6b).
- **A-18 (routes pass the resolved organization)** For each design, share, preset, claim and price-notice route, a test
  asserts the getter received the organization the route's resolver returned, and that the resolver ran once per
  request.
- **A-19 (R8 wrong host, web)** With `TRUSTED_HOST_SOURCE=host`, two mapped hosts and the fakes:
  - the share page on B's host for A's token renders the not-found view, byte-identical to an unknown token's;
  - on A's host it renders the design.

  The sent-kitchen fallback behaves the same.
- **A-20 (R15 log)** A `ScopedExecutorError` whose reduced cause has code `42P01` produces a `design-operation-failed`
  line with `errorCode: "42P01"`. A cause with no code still produces `unavailable`.
- **A-21 (Lemnaria unchanged, M-1)** The e2e suite runs green against `lemn_conf_m18_dev`. No spec is edited except to
  pass an organization to a fixture, and no message key changes. Coordinator-run at the wave's close.

**Backup**
- **A-22 (R9 prefix)**
  - Every pathname the job uploads matches `^backups/organizations/<id>/designs/<ISO>-[0-9a-f]{8}\.ndjson$` for its
    organization.
  - With a fake listing that holds organization 2's, organization 20's and **legacy flat** pathnames
    (`backups/designs/2026-…`), organization 2's rotation deletes only organization 2's expired or surplus files.
  - It never deletes a legacy file or another organization's file, **even when the fake `list` is made to return
    them**.
  - The run-level legacy step (R9) deletes exactly the legacy flat files older than 14 days, and no file with a `/`
    after `backups/designs/` (a planted `backups/designs/2/x.ndjson` and `backups/designs/sub/x.ndjson` survive). Its
    failure makes the run `rotation-failed`, never `export-failed`.
- **A-23 (R10)** Every exported row's `organization_id` equals its unit's organization, a property over planted rows of
  two test organizations. The round-trip test restores the column. The export still names `designs` alone.
- **A-24 (R11 job)**
  - Organizations A and B are listed and B's row source fails: A's snapshot is written and rotated, B's result is
    `export-failed`, and the overall status is `export-failed`.
  - A listing of zero organizations answers `export-failed`, not `ok`.
  - A listing that throws answers `export-failed`.
  - A rotation failure alone answers `rotation-failed`.
- **A-25 (R11 route)** The cron route answers `503` for `export-failed` (including zero listed) and `200` for `ok` and
  `rotation-failed`. Its body holds per-organization results and no message. It answers `401` unauthorised as before.
- **A-26 (census)** The four W4a files are off `tenant-store-census.test.ts`'s allowlist, and `"W4a"` is gone from its
  owners set. The census is green.

**Must not happen (each one turns some criterion above red)**
- A W4a statement with a table reference that does not name `organization_id`.
- A write that was single-attempt today becoming repeated.
- A getter that serves two organizations.
- A share or view token opening on another organization's host.
- A per-organization rotation that lists `backups/designs/`, or deletes outside its own prefix; a legacy step that
  deletes anything but an expired flat file.
- A backup run reporting `ok` over zero organizations.
- A test writing into organization 2; e2e's own mints through the fallback are the only exception, as today.
- A W4a statement naming `contact_submissions` (R7).
- An edit to `getPresetRepository`.

## 7. Slices: sequential developer dispatches

Order rationale:
- The executor hunk goes first because S2a and S3 need it.
- The configuration repository goes before share links, so the share suites can mint designs under a test organization
  through the converted repository instead of minting into organization 2 by the column default.
- The row source travels with its only consumer, the backup (S5).

**The state between slices** [inf, from §3's `dist` fact]:
- After S1 to S3, persistence's own suites are green.
- `apps/web` type-checks against the **old** `dist` until someone runs `pnpm --filter @lemnaria/persistence build`. S3
  ends by building. From then until S4a lands, the web typecheck is **expected red** at the getter files. The three web
  tests that construct `NeonConfigurationRepository` directly (`qa-7e2-create-design-round-trip.adversarial.test.ts`,
  `claim-over-generations.test.ts`, `persistence-imports.test.ts`) stay red until S4b. `backup-designs.ts` stays red
  until S5.
- QA does not bounce S1 to S3 for that.
- **Each slice that changes a constructor re-points every caller in the same slice**, by `grep -rln`. The lists below
  were taken at `6bf9eaee`; the implementer re-runs the grep and reports any addition.
- **The live-suite census.** `tests/support/live-suite-census-scanner.ts:67-75` lists `NeonConfigurationRepository` and
  `createNeonDesignRowSource` as connection openers, and not `openScopedExecutor`. Re-pointed suites still name
  `liveTestDatabaseUrl`, which the scanner's `DATABASE_URL_SOURCE` (`:60-61`) recognises, so they stay counted. S2a
  **appends** `openScopedExecutor` to `CONNECTION_OPENERS` and keeps the two old names, which are harmless. This is a
  shared support file, so the edit is reported to the coordinator.

| Slice | Items (≤ 5) | Production files | Paired tests | Reading |
| --- | --- | --- | --- | --- |
| **S1 Executor + sent-kitchen view** | (1) R1's hunks, verbatim; (2) `sent-kitchen-view-statements.ts` (src) and the Neon view store over the executor (R2, R15); (3) the fake partitioned (R14, A-16); (4) contract: two-organization arms A-13, A-14, A-15, plus W4a's B-parent helper; (5) privilege-test edit for the view statements and census entry removal (§9) | `scoped-executor.ts`, `repeat-policy.ts`, `sent-kitchen-view-repository.ts`, `sent-kitchen-view-statements.ts` (new), `fake-sent-kitchen-view-repository.ts` | `scoped-executor.is-retry.test.ts` (new, unit only; A-1); `sent-kitchen-view-repository.driver.test.ts` re-pointed to the recording executor; `sent-kitchen-view-repository.live.test.ts`; `support/sent-kitchen-view-repository-contract.ts` (two-organization arm); `support/contact-parent-of-organization.ts` (new); `fake-sent-kitchen-view-repository.test.ts`; statements test (A-2). Constructor callers re-pointed: `sent-kitchen-view-repository.driver.test.ts`, `.live.test.ts`; `support/sent-kitchen-view-statements.ts` deleted once unused | This plan §3, §4 R1–R4, R5 (view), R7, R13, R14, R15, §6 A-1, A-2, A-13–A-16; **Appendix A** (R1's hunks, verbatim); parent §5.2 statement rule, §7 F-1, *Column grants*, *The expand window*, W3 rulings (e)(f); ADR 0197 d2, d7, d10; ADR 0145, 0146, 0151; `scoped-executor.ts`, `repeat-policy.ts`, `retry-on-transient-failure.ts`; `design-thumbnail-statements.ts`, `neon-design-thumbnail-store.ts` (pattern); `tests/support/recording-scoped-executor.ts`, `test-organizations.ts`, `fake-organizations.ts`, `qa-m18-w3-cross-stamp-contract.ts`; `application-role-privileges.test.ts:120-130,1498-1565`; `contact/sent-kitchen-link.ts:100` |
| **S2a Configuration repository: conversion** | (1) `configuration-statements.ts` (all 11 operations; the rotate and claim `update`s and every `select` name the organization); (2) `NeonConfigurationRepository(executor)` with R2's per-operation policies, `mint`'s id outside the builder, `saveAuthorized`'s `landed` on `scope.isRetry`; (3) re-point the existing suites to an executor over a test organization (mechanical; no assertion weakened), the share suites' **constructor line only** included; (4) census entry removal | `neon-configuration-repository.ts`, `configuration-statements.ts` (new) | Re-pointed (every file constructing `NeonConfigurationRepository` at `6bf9eaee`): `neon-configuration-repository.test.ts`, `.adversarial`, `.editable` (mocked → recording executor), `.editable.live`, `.editable.adversarial`, `retried-writes-leave-no-trace`, `qa-ce-s4-retry.adversarial`, `s4-gate-predicate-census` (→ recording executor), `find-write-token-hashes-for-tests.live`, `qa-8b-connection-leaks.adversarial`, `connection-url-sites`, `retry-on-transient-failure.test.ts` (its repository case), `share-link-repository.test.ts`, `sent-kitchen-view-repository.live.test.ts`, `backup-restore-round-trip.adversarial.test.ts`, `design-row-source.test.ts` (constructor lines only in the last four); `support/live-suite-census-scanner.ts` (append `openScopedExecutor`); A-2 statements test; A-4; A-6 | This plan §3, §4 R2, R4, R8 (ungated load), R12 (port shapes), R17; §6 A-2, A-4, A-6, A-7, A-12; parent §5.2, §7 F-1; ADR 0197 d2, d7, d10; ADR 0145; ADR 0114 Amendments H1, H2, G4; ADR 0172 D8, D9; ADR 0178 Amendment 2026-11-08 items 1, 6; `neon-configuration-repository.ts` whole; `tests/support/lose-the-first-reply.ts`, `recording-scoped-executor.ts`, `test-organizations.ts`; `live-suite-census.test.ts:94-160,253` (lock classes; append-only) |
| **S2b Configuration repository: two organizations + fakes** | (1) the two-organization contract `support/configuration-repository-two-organizations.ts`, Neon arm (A-5, A-7); (2) `FakeConfigurationRepository` and `FakeDesignClaimRepository` partitioned, with the same arms where they implement the operation (A-5, A-16); (3) the privilege test appends the configuration statements, planned as the application role (R13); (4) `pnpm --filter @lemnaria/persistence build` | `fake-configuration-repository.ts`, `fake-design-claim-repository.ts` | The new contract and its two runners; `fake-configuration-repository.test.ts`, `.client-marks.test.ts`; a new `fake-design-claim-repository.test.ts`; appended privilege case | This plan §4 R5, R13, R14; §6 A-5, A-7, A-16; parent §7 F-1, *Owner read-backs never pass over an empty set*, §8 W4–W6; ADR 0197 d2, d12; ADR 0151; `support/design-thumbnail-store-contract.ts:396-540` (two-organization pattern); `support/neon-thumbnail-world.ts` (owner planting); `application-role-privileges.test.ts:2385-2440` (planning pattern) |
| **S3 Share links** | (1) `share-link-statements.ts`: `issue`'s four statements with (2)'s sub-select scoped and (4) on `scope.isRetry`; revoke, status and loadShared joins naming the organization on both tables; (2) `NeonShareLinkRepository(executor)` with R2's policies; (3) re-point the share suites, plus the two-organization arms A-8–A-11; (4) R16: the two `*-for-tests` helpers name the organization, and the e2e support passes Lemnaria's; (5) privilege append (share statements planned) and census entry removal; end with a persistence build | `share-link-repository.ts`, `share-link-statements.ts` (new), `delete-designs-for-tests.ts`, `find-write-token-hashes-for-tests.ts` | Re-pointed (every file constructing `NeonShareLinkRepository` at `6bf9eaee`): `share-link-repository.test.ts` (extended with A-3 and A-8–A-11), `support/flat-share-repository.ts`, `sent-kitchen-view-repository.live.test.ts`, `qa-8b-connection-leaks.adversarial.test.ts`, `qa-ce-s4-retry.adversarial.test.ts`, `retried-writes-leave-no-trace.test.ts`, `s4-gate-predicate-census.test.ts`, `connection-url-sites.test.ts`, `neon-configuration-repository.adversarial.test.ts`; a new `support/qa-m18-w4a-share-cross-stamp-contract.ts` with its live runner (A-10); A-2 statements test; `delete-designs-for-tests.test.ts`, `find-write-token-hashes-for-tests*.test.ts`; `apps/web/tests/e2e/support/minted-designs.ts` and its test | This plan §4 R2, R5 (issue), R6, R8, R13, R16; §6 A-2, A-3, A-8–A-12; parent §7 F-1, W3 ruling (e); ADR 0002 (*Security and backups*); ADR 0114 Amendments B, G4; ADR 0145; ADR 0172 D9; ADR 0151; `share-link-repository.ts` whole (the `issue` doc comment `:98-124` is the intent); `qa-m18-w3-cross-stamp-contract.ts`; `migrations/0006_*` (the one-active-link index) |
| **S4a Web getters, design routes and pages** | (1) the six getters as per-organization maps over `openScopedExecutor` (A-17); (2) the design, share and preset routes pass their resolved organization (A-18); (3) the share page resolves once and threads it to both lookups (A-19); (4) `loadOwnedDesign(organization, id)` and the four `d/[id]` pages; `resumeVisitor` resolves at its top | `repository.ts`, `account/design-claim-instance.ts`, `load-owned-design.ts`, `visitor-resume.ts`, `app/[locale]/s/[token]/page.tsx`. **Excess, declared:** `app/api/designs/route.ts`, `[id]/route.ts`, `[id]/share/route.ts`, `[id]/preset/route.ts`, and the four `d/[id]` pages (call-site lines only). Mini-review after this slice | New getter tests (F-2, the `@ts-expect-error` fixture); route tests asserting the organization passed; the share page wrong-host test (A-19); web tests that import or mock the touched modules, where they fail to compile or assert the call shape; `tests/support/design-routes-world.ts` append-only (report lines) | This plan §3 (call sites), §4 R8, R12, R17; §6 A-17–A-19; parent §5.3 (*Store getters*, *Caches (I4)*), §7 F-2, W3 rulings (a)(b); ADR 0197 d6; ADR 0114 decision 5, Amendment H2; ADR 0158 (a reload never offers an older copy: `loadOwnedDesign`'s contract unchanged); `rate-limit-store-instance.ts` (pattern); `design-route-organization.ts`, `organization/read-organization-or-refuse.ts`, `organization/request-organization.ts`; `apps/web/tests/support/lemnaria-organization.ts` |
| **S4b Claim, cross-family call sites, failure log** | (1) the claim route and `claimable-designs.ts` (`ClaimableDesignsAsk.organization`), with the one-line threading in W4b's `sign-in.ts` and `verify-email.ts`; (2) `contact-production-ports.ts`: two closures (R12); (3) `price-notice.ts`'s `PriceNoticeRequest.organization`, its two routes and `getEditableDesignRepository(organization)`; (4) `staff-preset-working-copy.ts`'s `mintPrivateDesign` receiving the organization; (5) `design-failure-log.ts`'s `errorCodeOf` falling back to the reduced cause's code (A-20) | `account/claimable-designs.ts`, `app/api/account/claim/route.ts`, `design-failure-log.ts`, `price-notice.ts`, `staff/staff-preset-working-copy.ts`. **Excess, declared** (organization-threading lines only): `contact/contact-production-ports.ts` (W5), `account/sign-in.ts`, `account/verify-email.ts` (W4b), both price-notice routes. Mini-review after this slice | `claim-over-generations.test.ts`, `qa-7e2-create-design-round-trip.adversarial.test.ts`, `persistence-imports.test.ts` re-pointed; claim, price-notice, staff-preset and contact-ports tests asserting the organization passed; the failure-log test (A-20) | This plan §3, §4 R12, R15, R17; §6 A-18, A-20; coordinator constraint 3; parent §5.3; ADR 0172 D8 (claim); ADR 0146; ADR 0178 Amendment 2026-11-08; `design-failure-log.ts:81-110,445-475`; `contact/sent-kitchen-link.ts`; the coordinator's session note `m18-w4a-designs.md` (cross-family touches) |
| **S5 Backup, row source, census close, runbook** | (1) `design-row-statements.ts` and `createNeonDesignRowSource(executor)`, with `organization_id::text` in the row (R10); (2) `backupEveryOrganization` (R11) over the existing per-organization `backupDesigns`, with prefix `backups/organizations/<id>/designs/` and deletion only under its own prefix (R9); (3) the cron route's mapping (A-25); (4) the census: last entry removed, `"W4a"` dropped from the owners set (§9); (5) `runbooks/design-db-restore.md`, *where the files are* only: the new prefix, the per-row `organization_id`, legacy flat files are organization 2's pre-M18 rows and age out 14 days after the merge (R9); the legacy step lives in item (2); end with `pnpm --filter @lemnaria/persistence build` and the `apps/web` typecheck | `design-row-source.ts`, `design-row-statements.ts` (new), `backup-designs.ts`, `app/api/cron/backup-designs/route.ts`; the runbook (documentation) | Re-pointed (every caller of `createNeonDesignRowSource` at `6bf9eaee`): `design-row-source.test.ts`, `.statements.test.ts` (→ recording executor; A-2), `backup-restore-round-trip.adversarial.test.ts`, `design-export-names-designs-alone.test.ts`, `qa-8b-connection-leaks.adversarial.test.ts`, `connection-url-sites.test.ts`; `apps/web/tests/lib/server/backup-designs.test.ts`; `apps/web/tests/app/api/cron/backup-designs/route.test.ts`; `tenant-store-census.test.ts` (§9 lines) | This plan §3 (backup), §4 R9–R11; §6 A-22–A-26; parent §5.3 (*Jobs never resolve by host*, *Backup layout behind the port (I7c)*), §7 W1b T-4 (the shape); ADR 0012 (whole, short); ADR 0002 *Security and backups*; ADR 0197 d6, d11; ADR 0151; `prune-rate-limits.ts` and `app/api/cron/prune-rate-limits/route.ts` (pattern); `backup-presets.ts:20-35,250-262` (deletion filter); `runbooks/design-db-restore.md:110-140`; `runbooks/rolling-back-a-deploy.md` |

**QA reading:**
- this plan §2, §4 and §6 (every criterion and every *must not happen*);
- parent §2 *Must not happen*, §5.2's statement rule, §5.4, §7 *W4a … W6b* (F-1, F-2, F-8, *Column grants*, *The expand
  window*, *Owner read-backs*), §8 W4–W6;
- ADR 0197 d2, d7, d10, d12; ADR 0006 and 0151;
- `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes* and *Three guards that look thorough
  and cannot fail*;
- `tests/support/recording-scoped-executor.ts`, `test-organizations.ts`, `qa-m18-w3-cross-stamp-contract.ts`.

QA's specific charge:
- a join or sub-select that names the organization on one side only;
- a test planting B with A's value of a still-global key (`designs.id`, `token_hash`, `client_request_id`), which is the
  wrong test before `0052`;
- a repeated claim;
- a getter shared across organizations;
- a backup rotation reaching a legacy or foreign pathname;
- a zero-organization run answering `ok`;
- any test writing into organization 2.

**Logic reviewer reading:**
- this plan §4 and §6;
- ADR 0197 (d2, d4, d6, d7, d10, d11, d12; table rows 0002, 0012, 0114);
- ADR 0002, 0012, 0114 (Amendments B, G4, H1, H2), 0145, 0146, 0158, 0172 D8 and D9;
- parent §5.2, §5.3, §7 *W4a … W6b* and W3 rulings (a)–(h);
- the wave's diff.

**Clean-code reviewer reading:**
- `best-practices/engineering-conventions.md`;
- `design-thumbnail-statements.ts` and `neon-design-thumbnail-store.ts` (the house pattern the new modules copy);
- the wave's diff.

**Security reviewer reading:**
- ADR 0197 d2, d5–d8, d10, d13; ADR 0002, ADR 0114 (Amendments B, G4, H2); ADR 0146;
- research 01 §2, §3, §7 and research 03 §6.2 *Data layer* (`docs/research/2026-12-platform/`);
- this plan R5–R9, R12, R15 and A-8 to A-11, A-19, A-22;
- the share and view statement modules;
- the backup prefix and deletion filter.

Particular attention:
- the token-on-wrong-host answer being indistinguishable from an unknown token;
- R7's accepted cross-organization view parent;
- R9's rollback argument.

## 8. Risks

1. **The web test blast radius.** 89 files mock `@/lib/server/repository`.
   - Factory mocks ignore the new argument at runtime. Files that assert `toHaveBeenCalledWith()` on a getter, or type
     a mocked getter, fail.
   - Mitigation: S4a runs every web test that imports or mocks a touched module (a `grep -rl` list in the dispatch), not
     the full suite. The coordinator runs the full apps/web suite before the wave's commit.
2. **W4b's files.** `sign-in.ts` and `verify-email.ts` are in flight in W4b. W4a changes one line in each. The merge
   order W4a then W4b (parent §6) means W4b rebases over them. The lines are reported in the S4b handoff.
3. **The W6a overlap on `price-notice.ts`.** Both waves add `organization` to `PriceNoticeRequest`. Identical field
   names make the conflict trivial. W4a touches only the request type, the `loadEditable` call and the two routes'
   argument.
4. **The isolation default** (R3). If a Neon project's `default_transaction_isolation` were set higher, `issue`'s second
   racer would hit `0006`'s index. A-3 makes that a red test, not a production incident.
5. **R5's revoke-on-collision.** A 2^-256 event revokes A's own link. It is accepted and pinned, and named so nobody
   "fixes" it by unscoping.
6. **Live-suite lock classes.** New live files must be appended to `live-suite-census.test.ts` with their lock class
   (coordinator-owned, append-only). A missing entry is a red census, not a silent skip.
7. **Legacy backup files** (R9). The run-level step lists the legacy root, so a wrong pattern could delete a file it
   should not. A-22 plants nested and per-organization lookalikes to prove it cannot. For 14 days after the merge both
   generations exist. The restore runbook says where each lives, so a restore never picks a stale legacy file as
   "newest".
8. **The inter-slice red typecheck in `apps/web`** (§7). It is a known state, and it ends with S4a (getters), S4b (the
   three direct-construction tests) and S5 (`backup-designs.ts`).

## 9. Coordinator-owned shared files: exact edits W4a will make (reported with line numbers in each handoff)

- **`packages/persistence/tests/tenant-store-census.test.ts`.**
  - Delete each converted file's line from the W4a block (`:52` S2a, `:53` S3, `:54` S5, `:55` S1). S5 deletes
    `owedTo("W4a", …)` (`:50-56`) as a whole once it is empty.
  - Delete `"W4a",` from the owners expectation (`:150`) in S5. This is a minimal edit, as the coordinator's constraint
    allows.
- **`packages/persistence/tests/application-role-privileges.test.ts`.**
  - **Edit** (S1): the imports of `LOAD_VIEW_STATEMENT_TEXT` and `RECORD_VIEW_STATEMENT_TEXT` (`:125-126`). The two
    `explainOfTheViewStatement(…)` calls (`:1548-1559`) are replaced by planning the statements the new
    `sent-kitchen-view-statements.ts` builds under a probe organization, through `statementsBuiltUnder`, as the
    thumbnail case does at `:2400-2420`.
  - **Append** (S2b, S3, S5): one planning case each for the configuration, share-link and row-source statements.
  - No grant assertion changes.
- **`packages/persistence/src/index.ts`.** No change is expected: the export names and constructors stay, and the
  constructors' parameter type changes behind the same names. If a slice needs a new export, it appends it and reports
  the lines.
- **`packages/persistence/tests/live-suite-census.test.ts`.** Append entries for new live files (S1, S2b, S3).
- **`apps/web/tests/support/**`.** Append-only (`design-routes-world.ts` if its factory needs the organization; S4a
  reports the lines). No edit to `vitest.setup*`.
- **The grants runbook.** Untouched (R13).

## 10. Verification method

- **Each slice runs its paired tests** and the persistence tests that import a touched module, live suites included
  (`TEST_DATABASE_URL`; `0043` is applied [coord]). It also runs `tsc --noEmit` for the package it touched, and eslint
  and prettier on changed files.
- **Commands.** Every command whose output is cited runs through `rtk proxy` (`WORKFLOW.md` R9). Exit codes are quoted.
- **After S3,** `pnpm --filter @lemnaria/persistence build`; S4a and S4b then type-check `apps/web`.
- **Before the wave's commit, the coordinator runs:**
  - the full persistence suite;
  - the full `apps/web` vitest;
  - the e2e suite against `lemn_conf_m18_dev` (A-21).
- **QA gates review** (`WORKFLOW.md` step 3).
- **Mini-reviews** follow S4a and S4b (excess files).

## 11. ADR amendments owed at the wave's close (scribe)

- **ADR 0002, dated amendment.** A share token resolves only on its organization's hosts (R8). The sent-kitchen view
  likewise. The ungated `load` names the organization.
- **ADR 0012, dated amendment.**
  - The export runs once per organization, under that organization's executor.
  - The layout is `backups/organizations/<id>/designs/`, passed through `BackupBlobClient` (R9).
  - Each row carries `organization_id` (R10).
  - Rotation deletes only under its own prefix.
  - Legacy flat files are organization 2's pre-M18 rows; one run-level step ages them out after 14 days, by age alone.
  - The job's status mapping follows R11.

  W7 adds the drill.
- **ADR 0114, dated note.** The cookie is unchanged. A design link opens only in its browser *and on its organization's
  hosts*.
- **ADR 0145, dated note** (R3). `mint` and share `issue` run under the server's default isolation through the scoped
  executor. `read committed` is asserted by A-3. The retry-only relaxations now read `scope.isRetry` (R1).
- **ADR 0197, dated note.** R1 is the agreed executor shape, shared with W4b. R5, R6 and R7 are accepted states until
  `0051`.

## Appendix A — R1, the executor hunks (verbatim from the coordinator's note of 2026-12-12)

Copied into the repository so the agreed cross-wave shape is reviewable in git. S1 applies these byte-identically, and
W4b applies the same. Anything below this line, down to the end of the file, is the note as received.

**Superseded in part (2026-12-13, as shipped; criterion A-1):** the executor `isRetry` hunk sits on the foundation's
newer `{ policy, signal }` shape, not on the literal text below. It behaves the same. The note is kept as received.

W4a (merges first) adopts W4b's proposal. Both sessions apply these hunks **byte-identically**, so the merge is clean.
No `isolationLevel` option. No other change to either file.

#### `packages/persistence/src/repeat-policy.ts`

```ts
import { isNeonDbError } from "./open-database.js";
import { retryOnTransientFailure } from "./retry-on-transient-failure.js";
import type { Attempt } from "./retry-on-transient-failure.js";
```

```ts
/** Runs `send` and repeats it as `policy` allows; a failure that is not repeated leaves exactly as `send` raised it. */
export function sendRepeatedUnder<Result>(
  policy: RepeatPolicy,
  send: (attempt: Attempt) => Promise<Result>,
): Promise<Result> {
  switch (policy) {
    case "never":
      return send({ isRetry: false });
    case "cold-start-only":
      return sendRepeatingAColdStartOnly(send);
    case "any-transient":
      return retryOnTransientFailure(send);
  }
}

// The cold-start refusal is a `NeonDbError`; the empty reply escapes the driver as a bare `SyntaxError`.
function sendRepeatingAColdStartOnly<Result>(
  send: (attempt: Attempt) => Promise<Result>,
): Promise<Result> {
  return retryOnTransientFailure(send, undefined, isNeonDbError);
}
```

#### `packages/persistence/src/scoped-executor.ts`

Add the import:

```ts
import type { Attempt } from "./retry-on-transient-failure.js";
```

`StatementScope` gains a third constructor parameter and a getter:

```ts
class StatementScope<Statement> {
  readonly #organizationId: OrganizationId;
  readonly #sql: StatementTag<Statement>;
  readonly #isRetry: boolean;

  constructor(
    organizationId: OrganizationId,
    sql: StatementTag<Statement>,
    isRetry: boolean,
  ) {
    this.#organizationId = organizationId;
    this.#sql = sql;
    this.#isRetry = isRetry;
  }

  get organizationId(): OrganizationId {
    return this.#organizationId;
  }

  get sql(): StatementTag<Statement> {
    return this.#sql;
  }

  /** Whether this build is a repeat of a send that failed, so a builder can drop a refusal its first attempt made. */
  get isRetry(): boolean {
    return this.#isRetry;
  }
}
```

`sendUnderPolicy` and `send` pass the attempt through:

```ts
      return await sendRepeatedUnder(policy, (attempt) =>
        this.send(organizationId, build, attempt),
      );
```

```ts
  /** The id is read once per call, so the context and the builder's statements cannot name different organizations. */
  private async send(
    organizationId: OrganizationId,
    build: StatementListBuilder<Statement>,
    { isRetry }: Attempt,
  ): Promise<SentTransaction> {
    const statements = build(
      new StatementScope(organizationId, this.driver.sql, isRetry),
    );
```

Tests: each side adds its own test file (no shared test file edited). W4a's pins that the first build sees
`isRetry === false` and a repeat after a transient failure sees `true`, and `never` sees `false` once.

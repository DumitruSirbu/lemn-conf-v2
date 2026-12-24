# M18 W6a — the price dashboard per organization (wave plan)

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

**Status:** planned 2026-12-12 (architect). This is the step 1 plan (`docs/WORKFLOW.md`) for the W6a row of
[`M18-multi-tenant-foundation.md`](M18-multi-tenant-foundation.md) §6. It does not amend that plan, `STATUS.md` or any ADR:
the scribe owns those, and the rulings below that need a dated record are listed in §11.
**Tier:** Full plus mini-reviews (logic and clean-code reviewers; no security reviewer, as §6 assigns).
**Base:** `claude/m18-w6a-price-dashboard-11a014` at `8dd28173`. The expands commit `4cf9edf7` is merged in, `0046` is
applied to `lemn_conf_m18_test`, and the executor takes `isolation`. **W6a writes and applies no migration.**

Evidence labels follow `WORKFLOW.md`: **[src]** means read at `6bf9eaee`. **[measured]** means a query run for this plan,
whose output is quoted. **[doc]** means quoted from a plan, an ADR or the coordinator. **[inf]** means inference.

---

## 1. Goal

Every statement of the price-dashboard family runs under one organization's scoped executor and names `organization_id`
on every tenant table it touches. Every fake partitions by organization. The web getter `getPriceStores` takes the
organization, and so do the two caches that hold price data. `backup-price-dashboard` runs once per manufacturer, under its
own executor and prefix. **Lemnaria's dashboard, prices, notices and backups behave exactly as before** (M-1).

## 2. Scope

**In scope.**
- **Persistence statement and store modules:**
  - price book, availability, defaults, notices;
  - the usage reader and its statements;
  - the dashboard row source;
  - the owner-run seed and the test-only append helper.
- **The fakes:** price book, availability, defaults, notices, the dashboard support and `FakeHeldDesigns` (W4a leaves
  `FakeHeldDesigns` to W6a [doc: W4a note, 2026-12-12]).
- **Contracts:** the contracts and live suites of those stores.
- **apps/web:** `price-stores.ts`, `price-book-test-seed.ts`, `deletion-facts.ts`, `new-kitchen-defaults.ts`, every caller of
  `getPriceStores`, `backup-price-dashboard.ts` and its cron route.
- **Grants:** the family's three `INSERT (organization_id)` grants, as a runbook section, applied to `app_m18` on
  `lemn_conf_m18_test`, and proved by the privilege test in app mode [doc: coordinator answer 1].

**Out of scope.**
- Every migration; `0046` is the coordinator's.
- The singleton success arms: F-6, and F-1 with B's singletons planted. Both are W8a's.
- The cache census, M-6's test. That is W7's; W6a converts its own caches and records allowlist candidates.
- Organization ids on log lines (W7 item 3).
- The executor itself (`scoped-executor.ts`, `repeat-policy.ts`). W4a and W4b hold agreed hunks there
  [doc: `executor-isretry.md`]; see Q1.
- `translation-store.ts`, `effective-messages.ts` and the body of `translation-created-rows.ts` (W6b).

## 3. What the code is today, and what that changes in the brief [src unless labelled]

1. **The family has no singleton upsert and no version-insert conflict target.**
   - A grep of the family's statement modules for `on conflict` finds only `price-notice-statements.ts:41`
     (`on conflict (design_id) do nothing`) and `:77` (`on conflict (design_id) do update`).
   - The three singletons are written by `update … where revision = $expected`.
   - Versions and log rows are plain inserts, and a collision raises 23505.
   - So item 2 of the brief reduces to the notice upsert's guard; see §5.2.
2. **Two more callers of `getPriceStores`, both passing it as a reference.** `price-notice.ts:138` calls
   `reached(getPriceStores)`, and `new-kitchen-defaults.ts:196` calls `attempt(getPriceStores)`. A grep for
   `getPriceStores(` cannot match these. That makes **11 production files** call it.
3. **A second cache that can answer across organizations.** `new-kitchen-defaults.ts:263` (`rememberedReading`) keeps the
   last whole reading of the customer's new-kitchen defaults. Its key is the availability head's revision alone, and two
   organizations can share a revision.
4. **Error mapping breaks silently through the executor.**
   - `sqlFactsOf` and `failureFrom` (`neon-dashboard-store-support.ts:108-130`) read `code` from the thrown value itself,
     through `reducedCauseOf`.
   - A `ScopedExecutorError` has no top-level `code`. Its SQLSTATE sits in `cause.code`, its constraint in `.constraint`
     and its kind in `.failure` (`scoped-executor.ts`).
   - A naive conversion would therefore answer a raced publish (`2201F`) as `database` instead of `changed-meanwhile`, and
     a missing grant (42501) as `database` instead of `unavailable`.
   - `neon-rate-limit-store.ts` (`isWindowEndConflict`) shows the correct reading.
5. **The usage reader's abort contract needs a signal the executor cannot take.**
   - `readRows` hands the caller's `AbortSignal` to `retryOnTransientFailure`, so no statement is re-sent after an abort.
     `neon-kitchen-usage-reader.abort-retry.adversarial.test.ts` pins this.
   - `ExecutionOptions` has only `repeat`.
   - An outer retry cannot help: `ScopedExecutorError` drops the message that `isTransientFailure` needs. See Q1.
6. **The actor CTE is compared word for word with `NeonSessionStore.findLive`.**
   `neon-price-book-store.statements.test.ts:412-424` compares the text from `from account_sessions s` to
   `interval '1 second') > now()`. W4b converts `findLive` in parallel. See §5.1 and Q3.
7. **Helpers shared with other families.**
   - `neon-dashboard-store-support.ts` is also imported by `neon-kitchen-change-store.ts` (W5: `readRows`, `writeRows`)
     and by `neon-translation-store.ts` (W6b: `sqlFactsOf`).
   - `fake-dashboard-support.ts`'s ledger feeds `FakeKitchenChangeStore` (W5).
   - `staffAuditStoreErrorFrom` lives in W5's file.
8. **The row source also reads W6b's tables.** `price-dashboard-row-source.ts` holds three translation reads, one of which
   joins `staff_audit_events`. W6b's own tests call `createNeonPriceDashboardRowSource(url)` at
   `neon-translation-store.live.test.ts:203` and `neon-translation-store.statements.test.ts:431`.
9. **The state of the test database [measured 2026-12-12, owner, `withm18.sh owner`, read-only]:**

   ```
   versions [{"organization_id":"2","mn":"1","mx":"621","n":621}]
   draft    [{"organization_id":"2","n":1}]
   head     [{"organization_id":"2","revision":"1008"}]
   defaults [{"organization_id":"2","n":1}]
   changes  [{"organization_id":"2","n":382,"mx":"1005"}]
   notices  [{"organization_id":"2","n":58}]
   idx: catalogue_availability_changes_organization_revision_unique, catalogue_availability_head_organization_unique,
        kitchen_defaults_organization_unique, price_book_draft_organization_unique,
        price_book_versions_organization_sequence_number_unique
   ```

   - Organization 2 holds sequence 1, so a test organization's first version collides with it on the still-global
     `price_book_versions_sequence_number_is_unique`.
   - About 626 revisions at or below the head carry no log row, so a free revision exists to plant B's log rows under
     (defaults saves leave such gaps by design).
10. **The mocked driver records a transaction apart from lone statements.**
    - `tests/support/mocked-neon-query-driver.ts` (`:9-24`, `:52-56`, `:99`) keeps `queryDriver.transactions` separately
      from `queryDriver.statements`, and `everySentQuery` merges the two.
    - Each executor call is one transaction whose first statement is the `set_config`.
    - So the family's `*.statements.test.ts` and adversarial files that assert on `queryDriver.statements`,
      `loneStatement()` or `toHaveLength(0|1)` need their **reading** moved to the transaction's statements after the
      `set_config`. That is **harness work in S2–S4**, inside each slice's paired tests, with no expected value changed.
    - The reference construction that compares the actor CTE against `findLive()` is left where it is (§5.1).
11. **`0046` creates unique indexes, not constraints** [doc: coordinator answer 2; [measured] above]. A 23505 on an index
    names the index as its constraint.

## 4. Module boundaries

- **Persistence (the only driver package).**
  - Statement builders take `StatementScope<Statement>` first and read the organization only from
    `scope.organizationId`.
  - Stores take a `ScopedExecutor<NeonStatement>` and never a connection string.
  - The seed and the append helper wrap their own connection in a `ScopedExecutor`.
  - No builder accepts an organization from its caller (ADR 0197 d7; W3-2).
- **Executor-aware dashboard helpers** go in a **new module**, `scoped-dashboard-rows.ts` (§5.3).
  `neon-dashboard-store-support.ts` and `fake-dashboard-support.ts` get **additive changes only**: no existing export
  changes signature or behaviour, so W5's and W6b's stores keep compiling. Q7 asks who merges any duplicates.
- **apps/web.** Only `getPriceStores(organization)` makes stores (F-2). Where the organization comes from is ruled in §5.5.
  No module under `app/api/cron` or `lib/server/backup-*` reaches a function that resolves by host (§5.3 of the M18 plan,
  "jobs never resolve by host").

## 5. Rulings

### 5.1 Builder signature and the predicates each statement gains (brief item 1)

`$org` below is `${scope.organizationId}::bigint`. "Both tables" means each side of a join is filtered on `$org`, which also
satisfies "names `organization_id` on both tables". Every `insert` lists `organization_id` first, with `$org` as its value.

| Module | Statement | Organization predicates and columns it gains |
| --- | --- | --- |
| `price-book-statements.ts` | `readActiveVersionStatement` | `where v.organization_id = $org` |
| | `readVersionStatement` | `v.organization_id = $org`; `is_active`'s `(select max(sequence_number) from price_book_versions where organization_id = $org)` |
| | `listVersionsStatement` | `count(*) … where organization_id = $org`; lateral `where v.organization_id = $org`; the `is_active` sub-select as above |
| | `readDraftStatement` | `where organization_id = $org` |
| | `writeDraftStatement` | actor (below); `moved`: `update price_book_draft … where organization_id = $org and revision = …`; `audited`: `insert into staff_audit_events (organization_id, …) select $org, …` |
| | `publishStatement` | actor; `active_book`: `v.organization_id = $org and v.sequence_number = …`; `in_use`: through the usage fragments (below); `draft_row`: `organization_id = $org and revision = … for update`; `moved_head`: `update catalogue_availability_head … where organization_id = $org and revision = …`, and its `(select coalesce(max(sequence_number), 0) from price_book_versions where organization_id = $org)`; `reset_draft`: `where organization_id = $org and revision = …`; `inserted_version`, `logged` and `audited` list `organization_id`; the final select's `is_sequence_current` sub-select filters on `$org` |
| | `seedPriceBookStatement` | the insert lists `organization_id`; `not exists (select 1 from price_book_versions where organization_id = $org)`; `exists (select 1 from accounts where organization_id = $org and id = …)`, both in the insert and in the reply's `is_owner_account`; `based`: `update price_book_draft … where organization_id = $org and exists (select 1 from seeded)`; the reply's `are_versions_present` filters on `$org` |
| `catalogue-availability-statements.ts` | `readCurrentAvailabilityStatement` | `from catalogue_availability_head h where h.organization_id = $org`; lateral `l.organization_id = $org and l.revision <= h.revision` |
| | `readAvailabilityAtStatement` | the same, plus `where h.organization_id = $org and $rev <= h.revision` |
| | `setItemActiveStatement` | actor; `moved_head … where organization_id = $org and revision = …`; `logged` and `audited` list `organization_id` |
| `kitchen-defaults-statements.ts` | `readKitchenDefaultsStatement` | `where k.organization_id = $org` |
| | `saveKitchenDefaultsStatement` | actor; `moved_head` where `$org`; both `exists (select 1 from kitchen_defaults k where k.organization_id = $org and k.revision = …)` copies; `saved`: `where kitchen_defaults.organization_id = $org and kitchen_defaults.revision = …`; `audited` lists `organization_id` |
| `price-notice-statements.ts` | `readAcknowledgedStatement` | `where organization_id = $org and design_id = …` |
| | `recordIfAbsentStatement` | lists `organization_id`; keeps `on conflict (design_id) do nothing` |
| | `recordAcknowledgedStatement` | `known`: `v.organization_id = $org`; `head`: `h.organization_id = $org`; `written` lists `organization_id`; `on conflict (design_id) do update … where notice.organization_id = excluded.organization_id` (§5.2) |
| `kitchen-usage-statements.ts` | `designChoosesTier`, `designPlacesBodies` (the fragments shared with the publish guard) | gain a required `organizationId: SqlFragment` operand and splice `d.organization_id = ${organizationId}`. The publish guard and the counts still read one text, so they cannot disagree on who uses an item |
| | `countDesignsChoosingTierStatement`, `countDesignsPlacingBodiesStatement` | take `scope` and pass `$org` to the fragment |
| | `readDesignPageStatement` | `d.organization_id = $org and d.deleted_by_client_at is null and d.id > …` |
| `price-dashboard-row-source.ts` | all seven reads | each read's one table gains `where <alias>.organization_id = $org`. This covers both keyset branches of the version, change and translation-version pages, the head, the defaults and the translation draft. The unaudited-translations cross-check filters `v.organization_id = $org` and its `staff_audit_events e` filters `e.organization_id = $org`. The statements move into builders, in a new `price-dashboard-row-statements.ts`, so the privilege test can plan them |
| `append-price-version-for-tests.ts` | the insert | lists `organization_id`. **It keeps the whole-table `coalesce(max(sequence_number), 0) + 1`** during the expand window, because the old key is global and that is what keeps every organization's numbers distinct. W8a narrows it after `0049` |

**The actor CTE** (four copies: `writeDraft`, `publish`, `setItemActive`, `saveKitchenDefaults`). The coordinator ruled
this on 2026-12-12; the ruling corrects an earlier message and supersedes it [doc: coordinator].

- **The join stays exactly as it is today:** `from account_sessions s join accounts a on a.id = s.account_id where
  s.token_hash = …`.
- **Append** ` and s.organization_id = ${scope.organizationId}::bigint and a.organization_id =
  ${scope.organizationId}::bigint` right after the terminator `… interval '1 second') > now()`, before
  `and a.role = 'administrator'`.
- **The comparison tests stay as they are.** W4b changes the reference-construction lines in W6a's `*.statements.test.ts`
  files that compare against `findLive()`, and the coordinator resolves those merge conflicts. **W6a must not restructure
  those tests**: it keeps the reference construction where it is, and adds a separate assertion that pins the appended pair
  in all four copies.

### 5.2 Conflict targets during the expand window (brief item 2)

- **Singletons, version inserts and log inserts: none, before or after W8a.**
  - Singleton rows are updated, never inserted. W6a inserts no singleton, and the application role holds no `INSERT` on
    them (ADR 0178's grant table; ADR 0197 says a new organization's rows are seeded by the platform path, P2).
  - Version and log inserts keep **no** `on conflict`. A collision stays a 23505 that the store reads (§5.3).
  - **W8a's `0049` changes no statement text.** This matches §5.4 row 3 of the M18 plan ("no statement names those keys in
    `on conflict`"). W8a may drop the old constraint name from the accepted set in §5.3; nothing else follows.
- **The notice upsert** keeps `on conflict (design_id)`. `design_id` is a server-generated random id and stays global
  (ADR 0197 d10). Its `do update` gains `where notice.organization_id = excluded.organization_id`.
  `recordIfAbsent` keeps its targeted `do nothing`, so A's first open of a design id whose marker B holds inserts nothing
  and leaves B's row byte-identical.
- **F-8's answer for the notice upsert: a conflict with the M18 plan, reported and not decided here (Q8).**
  - M18 §7 F-8 asks for A's "ordinary 'not found' or 'conflict' answer". `PriceNoticeStore.recordAcknowledged` has no such
    answer: its kinds are `ok`, `unknown-version` and `revision-ahead`.
  - Today a write that lands no row (`written_rows !== 1`) is a store error, `unexpected-answer`, which is not an ordinary
    answer.
  - **Pending the coordinator, the plan keeps today's check**, which fails closed. W6a-10 asserts B's row byte-identical
    and leaves the answer to Q8's ruling. W6a adds no new port kind.
  - The two precedents pull in opposite directions; both are set out below for Q8.
  - W3's ruling (e) answers success for a cross-stamped thumbnail. That is not followed here: a thumbnail is a cache whose
    miss is harmless, while a false `ok` would tell a customer an acknowledgement was recorded when it was not.
  - W1b's guard ("no trustworthy count", refused) is the precedent followed.
  - The case is reachable only through a cross-stamped design before `0051` [inf]. **Q8** asks the coordinator to confirm.

### 5.3 Errors through the executor, and how often each call is sent (brief item 3)

`scoped-dashboard-rows.ts` holds:

- `readScoped(operation, executor, build, signal?)`: the default `any-transient` repeat, as `readRows` does today.
- `writeScoped(operation, executor, build, refusalOf?)`: **`{ repeat: "never" }` passed explicitly** on every write, as
  `writeRows` sends once today.
- `scopedFailureOf(operation, failure)` and `scopedSqlFactsOf(failure)`. These read `failure.failure`, `failure.cause.code`
  and `failure.constraint` from a `ScopedExecutorError`.

What each kind of failure answers:

| What arrives | Store answers |
| --- | --- |
| `ScopedExecutorError` `unavailable` (42P01, 42501) | `DashboardStoreError(op, "unavailable")` (a route answers 503, as today) |
| `ScopedExecutorError` `unexpected-answer` | `DashboardStoreError(op, "unexpected-answer")` |
| publish: code `2201F` (`PUBLISH_RACED`) | `changed-meanwhile` |
| publish: code `23505` with constraint `price_book_versions_sequence_number_is_unique` **or** `price_book_versions_organization_sequence_number_unique` | `changed-meanwhile`. Both names are accepted: a same-organization race violates both indexes, and Postgres names whichever it checks first [inf] |
| any other `database` failure (a 23505 on the availability log's keys included, as today) | `DashboardStoreError(op, "database")` |

- **Cause.** The cause handed on is the executor's reduced cause, plus the constraint when present, as
  `staffAuditStoreErrorFrom` builds it today. No driver message survives (ADR 0146).
- **Repeats, unchanged.** Reads repeat on a transient failure (ADR 0145). Writes are never repeated: a publish must not be
  re-sent after an ambiguous reply.
- **Isolation: none named, so the executor's `isolation` option stays unset.**
  - No family store asked for an isolation level before M18 [src, at `8dd28173`: `rtk proxy grep -n "isolation\|ReadCommitted\|RepeatableRead\|Serializable\|readOnly\|deferrable"`
    over the nine store and helper modules and the five statement modules returned no match, exit 1].
  - Every write is one `with` statement, which is atomic on its own.
  - No W6a call passes `isolation`. A criterion pins that no call does (W6a-5).
- **Abort (the usage reader).** A count given up on must not re-send a statement. This needs the executor to take the
  signal; see Q1. **S3 is blocked until Q1 is answered.**

### 5.4 `getPriceStores(organization)` and the seeded fakes (brief item 4)

- **Signature.** `getPriceStores(organization: OrganizationId): Promise<PriceStores>`, with the argument required (F-2), as
  W6b already assumes [doc: W6b note].
- **Holding.**
  - Process-wide on `globalThis` under a **new** key, `Symbol.for("lemnaria.priceStoresByOrganization")`, holding a
    `Map<OrganizationId, Promise<PriceStores>>`.
  - `globalThis` is kept: ADR 0188's *Final state* records the hazard there as "unverified", and `price-stores.ts`'s own
    reason (a dev server loading the module twice would seed two worlds with two version ids) still holds per organization.
  - The new key name means a stale bare `Promise` under the old key can never be read as a map.
  - The map holds at most one entry per organization the directory has minted, as `rate-limit-store-instance.ts` does
    (I4).
  - A failed seeding evicts **that organization's** entry only.
- **Production.** One `openScopedExecutor(organization)` per organization, shared by its five stores.
- **No `DATABASE_URL`.** The five frozen `UNAVAILABLE_*` stores, for every organization.
  - They hold no data and answer every call `unavailable`, so they are not "a process-wide instance that serves two
    organizations" in F-2's sense. Recorded as an allowlist candidate for W7's census.
  - `absorbStoreFailure`'s identity check keeps working.
- **`selectPriceStores` is unchanged**, including its `VERCEL_ENV` veto, which ADR 0200 cites at `price-stores.ts:55-64`.
- **Seeded fakes: one seeded world per organization**, with nothing shared between organizations.
  - `seedFakePriceStores(organization)` builds that organization's fakes, bound to it, over their own tables, and
    publishes the sample book once for it on first use.
  - Why: a single shared world would let A's dev or e2e dashboard publish change B's prices.
  - `sessionsOfTheAppBeside` passes the organization to `getSessionStore` once W4b's signature lands (Q4).
- **Tests.**
  - `tests/support/held-price-stores.ts` (coordinator-owned) gains an organization argument; exact lines are in §7.
  - apps/web tests take organization 2 from `tests/support/lemnaria-organization.ts` (`LEMNARIA_ORGANIZATION_ID`, already
    used by `request-world.ts`), and a second organization from the request world. They never call
    `parseOrganizationId`, which is not public.
  - The 12 test files that use `PRICE_STORES_GLOBAL_KEY` directly move to the helper (listed in §7).
  - The 107 files that mock `@/lib/server/price-stores` whole need no change [inf: a mock ignores the argument].

### 5.5 Where each caller gets its organization (brief item 4, fan-out)

**Rule:**

- **(a)** Where the caller already holds the organization, it is passed down.
- **(b)** Otherwise the **request-entry reader** whose every caller is a page or a route handler calls
  `resolveRequestOrganization()` once, before any `try`, so a `notFound()` is not swallowed.
- **(c)** No function reachable from a cron or from `after()` resolves by host.

| Caller (11 production files) | Organization from |
| --- | --- |
| `price-dashboard-service.ts` — `readStateForWrite`, `performDiscard` and the plan/publish writes | (a) `runAdmittedStaffRequest` already resolves it (`:577`). `StaffAccount` (`:351`) gains `organization: OrganizationId`, filled from `caller.organization`, so `perform` receives it and nothing resolves twice |
| `price-dashboard-service.ts` — `listVersionsForStaff`, `readVersionForStaff` | (a) `admitReader` already resolves it (`:290`) and returns it in its `admitted` variant |
| `price-dashboard-service.ts` — `readDraftForAdmittedPage`, `readStateWire` (pages) | (b) |
| `kitchen-defaults-save.ts` (`performSave`), `catalogue-availability.ts` (`performSetActive`), `staff-item-usage.ts` (`countAndAnswer`) | (a) from `StaffAccount.organization` (all go through `runStaffWrite` or `runStaffRequest`) |
| `new-kitchen-defaults.ts` — `readNewKitchenDefaults` | (a) **gains `organization`**. Its two callers pass it: `app/api/designs/route.ts` (W4a's file, one line; it holds `organization` from `readDesignRouteOrganization`) and `app/[locale]/configurator/room/page.tsx` (resolves it, two lines) |
| `new-kitchen-defaults.ts` — `readKitchenDefaultsForAdmittedPage` | (b) page and `GET /api/staff/prices/defaults` |
| `deletion-facts.ts` — `readDeletionFactsOfPage` | (b) page sources only |
| `admitted-page-reads.ts` (three functions), `admitted-failure.ts` (`isStubUnavailable`) | (b) |
| `active-price-book.ts` — `readActivePriceBook(stores?)` | Signature unchanged (ADR 0062: "the book is a parameter"). Only the no-`stores` branch resolves (b). Its callers are pages, routes and two staff route modules. No caller from another wave changes |
| `price-notice.ts` | (a) **W4a adds `organization: OrganizationId` to `PriceNoticeRequest` and threads both routes** [doc: W4a note]. W6a uses `request.organization` in its two `priceStores()` call sites (`:112`, `:124`) and in `priceStores` (`:137-138`). W6a adds no second field and does not edit the routes. If W6a's slice runs before W4a merges, W6a adds the same field, with the same name, as a byte-identical hunk |
| `translation-created-rows.ts` (W6b's) | The `getPriceStores(` call line only (`:48`). It may **not** resolve by host: `loadEffectiveMessages` runs in crons and inside `after()` (`effective-messages.ts:458-466`). See **Q2** |

**Callers' callers that change:**
- `app/api/designs/route.ts` (one line);
- `app/[locale]/configurator/room/page.tsx`;
- the two notice routes, only if W4a has not landed.

No page source under `src/price-dashboard/` changes.

### 5.6 `deletion-facts.ts` and `new-kitchen-defaults.ts` caches (brief item 5, M-6)

- **`deletion-facts.ts`.** `let remembered` becomes `Map<OrganizationId, RememberedFacts>`: one latest answer per
  organization, bounded by the number of organizations. The existing key (draft revision, active sequence, availability
  revision), the store-identity check and the TTL stay. `forgetRememberedDeletionFacts()` clears every entry.
- **`new-kitchen-defaults.ts`.** `rememberedReading` becomes `Map<OrganizationId, { revision, settings }>`.
  `resetNewKitchenDefaultsBoundsForTests` clears it.
- **Allowlist candidates for W7's census, each with its reason:**
  - `windowByCause` (`new-kitchen-defaults.ts:374`): a log-line budget, which holds no tenant data.
  - `ACCOUNTS_COUNTING` (`staff-item-usage.ts:124`): account ids, which are global random ids (ADR 0197 d10), so they
    cannot collide across organizations.
  - `REPORTED_BY_THE_BUCKET` (`price-dashboard-service.ts:552`): a `WeakSet` of response objects.

### 5.7 `backup-price-dashboard` per manufacturer (brief item 6)

- **Iteration.** It runs per organization, as `prune-rate-limits.ts` does. It takes the injected
  `directory: Pick<OrganizationDirectory, "listOrganizations">` and calls
  `listOrganizations({ kinds: ["manufacturer"], statuses: EVERY })`.
- **Why `statuses: EVERY`.** M18 plan §5.3 and ADR 0197 d11 name the kind but leave the statuses open, so this is a new
  explicit ruling. A suspended manufacturer's history still needs a recovery point, as a suspended organization's counters
  still expire. It is recorded for the scribe (§11).
- **Each organization is one unit of work:**
  - `rowSourceOf(organization)` is called **inside** its unit, so a source that cannot be made fails that organization
    alone;
  - its own export;
  - its own rotation, under its own prefix.
- **Prefix.** `backups/organizations/<id>/price-dashboard/`, following W4a's `backups/organizations/<id>/designs/`
  [doc: W4a note]. The trailing slash keeps `…/3/` from matching `…/30/`. Rotation lists and deletes only under that
  organization's prefix.
- **Old files.** Root-level `backups/price-dashboard/*.ndjson` files are no longer rotated by M18 code. The agent deletes
  no resource; the owner removes them after the retention window, or W7's drill decides (Q5).
- **Answer.**
  - The run answers `export-failed` (HTTP 503) when no organization is listed, when the listing fails, or when any
    organization's export fails.
  - One organization's failure does not skip the rest.
  - The body lists each organization's outcome by id.
  - The translation cross-check runs per organization and reports per organization.
- **Neon arm.** In W6a it is **deferred**, as W7-2 already records: no test organization can hold the singletons before
  `0049`, and the job throws on any count other than one. Its job tests run on fakes. The row source's per-organization
  reads are proved on Neon by W6a-9.
- **Test directories.** Every test hands the job a directory that lists only test organizations, with ids 3 and up and
  never 2.

### 5.8 Fakes partitioned by organization (brief item 7)

- **Binding.**
  - Each price fake is constructed with an `OrganizationId`.
  - Passing another fake's tables makes it a second organization of the same database, as `FakeRateLimitStore` and
    `FakeDesignThumbnailStore` do.
  - Collections are keyed by organization.
  - The notice table keeps its global `design_id` key and stamps each row's organization, so a fake can show F-8.
  - `FakeHeldDesigns` stamps each design's organization, so usage counts only that organization's designs.
- **Fakes model the contracted state.** They hold one row per organization for each singleton, and per-organization
  sequence numbers and revisions; there is no old global key. That is F-1's success arm on the fakes, as W5's digest
  ruling does.
- **Ledger.** `FakeDashboardAuditLedger` stamps the organization additively. Its existing constructor and methods keep
  their signature and behaviour for `FakeKitchenChangeStore` (W5).
- **Contracts.** The `tests/support/*-contract.ts` files for price book, deletion guard, availability, defaults and notices
  each gain F-1's two-organization case. F-8 is added to the notice contract.
  - The worlds (`fake-dashboard-world.ts`, `neon-dashboard-world.ts`, `neon-usage-world.ts`) gain a second organization.
  - Changes there are additive, because W5's kitchen-change contract shares `fake-dashboard-world.ts`.

### 5.9 The Neon arms in the expand window, and which are deferred

Test organizations A and B have ids of 3 or more, come from `createTestOrganizations`, and are never 2.

- **Test-organization arm (A and B ≥ 3).** Covers:
  - every read: versions, draft-absent, availability-absent, defaults-absent, notices, usage counts, the design walk and
    the row source;
  - the notice first open, which really inserts;
  - the refusals of every singleton write.
- **Lemnaria arm (organization 2).**
  - Each store's existing single-organization contract keeps running bound to organization 2. The precedent is W1b's
    `count-csp-reports-for-tests.live.test.ts:24`, which names `parseOrganizationId(2)` in tests; M-4 covers `src` only.
  - It writes only what it wrote before: append-only versions, log and audit rows, and its own minted accounts (ADR 0151).
  - B's rows are planted **so that an unscoped statement would read them**:
    - versions with sequence numbers at a **large fixed offset** above organization 2's maximum, at least 10^9 above it, and
      **never adjacent**.
      - Organization 2's publish and `appendPriceVersionForTests` both take the whole-table `max + 1` under the still-global
        key, so a B version at org 2's maximum + 1 would take organization 2's next number. That is §8's "a value of a
        still-global key that A uses".
      - **No append for organization 2 runs while B's versions are planted**: the whole-table `max` would move organization
        2 into B's range, and its versions cannot be removed.
      - Each such suite calls `removeMarkedOrganizations` with `price_book_versions`, `catalogue_availability_changes`,
        `design_price_notices`, `designs`, `staff_audit_events`, `account_sessions` and `accounts` before planting and
        after the run.
      - Read isolation does not need B above organization 2; W6a-8's test-organization arm already catches an unscoped
        read. The offset exists only for the publish's `max()` falsifier.
    - log rows at free revisions at or below organization 2's head (§3.9);
    - B's designs naming the item a deletion asks about;
    - a marker of B's on B's own design id.
  - **Limit:** an `insert` that omitted `organization_id` would still land in 2 here. That is caught by W6a-2's statement
    text, and again by W8a.
- **Deferred to W8a, named so QA does not read them as dropped (M18 §8):**
  - every singleton write's F-1 success arm under a test organization;
  - the notice acknowledgement's success under a test organization;
  - the seed's success arm under a test organization;
  - the backup job on Neon (W7-2 lists it already);
  - `appendPriceVersionForTests`'s per-organization `max`.

### 5.10 The seed CLI

- **Usage.** `seed-price-book <environment> <organization-slug> <owner-account-id>`. The scribe notes the usage change.
- **Resolving the organization.** It reads `NeonOrganizationDirectory(connectionUrl).listOrganizations({ kinds:
  ["manufacturer"], statuses: EVERY })` and picks the matching slug. An `OrganizationId` is minted only from a directory
  row (W3 ruling h), and M-4 forbids a literal.
- **New refusal.** An unknown slug is `unknown-organization`.
- **Executor.** The statement runs through `openScopedExecutor(organization.id, connectionUrl)` over the migration
  connection, so the seed **leaves the tenant-store census** (no raw opener).
- **Owner account.** It must belong to that organization.
- **Draft row.** On an organization with no draft row, the seed inserts version 1 and updates no draft. That state is
  reachable only before P2's onboarding seeds singletons [inf].

## 6. Slices (sequential; disjoint production-file ownership)

Gates are per package:

- "P green" means the persistence typecheck, lint and the slice's paired tests are green.
- "W green" means the same for apps/web.

**apps/web is expected red from S1 to S6b**, because store constructors and fake constructors change before the getter's
callers do. Each web slice's developer quotes `tsc` output and shows that every remaining error is in a later slice's file.

| Slice | Items (at most 5) | Production files it owns | Reading | Gate after |
| --- | --- | --- | --- | --- |
| **S1 Fakes per organization** | (1) price fakes bound to an `OrganizationId` over shared tables; (2) `FakeHeldDesigns` and the ledger stamp organization, additively; (3) notice fake's global `design_id` key with stamped organization (F-8); (4) contract harness: worlds gain a second organization, and F-1/F-8 cases run on the fakes (Neon worlds supply theirs as each store converts in S2–S4) | `fake-price-book-store.ts`, `fake-catalogue-availability-store.ts`, `fake-kitchen-defaults-store.ts`, `fake-price-notice-store.ts`, `fake-dashboard-support.ts`, `fake-held-designs.ts` (**excess: 1**, `fake-held-designs.ts`) | This plan §3.7, §5.8, §5.9; M18 plan §5.2 *Fakes*, §7 F-1, F-8; ADR 0197 d10; `fake-rate-limit-store.ts` and `fake-design-thumbnail-store.ts` (the two-organization pattern); `tests/support/fake-dashboard-world.ts`, `dashboard-contract-support.ts`, the five dashboard contracts; `fake-kitchen-change-store.ts` (read only, so as not to break it) | P green (fake runs) |
| **S2 Availability and defaults on the executor** | (1) `scoped-dashboard-rows.ts`: read/write helpers and executor-aware failure and SQL facts (§5.3); (2) availability statements and store per §5.1; (3) defaults statements and store per §5.1; (4) actor CTE predicates placed per §5.1; (5) census: remove the two stores' lines | `scoped-dashboard-rows.ts` (new), `catalogue-availability-statements.ts`, `neon-catalogue-availability-store.ts`, `kitchen-defaults-statements.ts`, `neon-kitchen-defaults-store.ts` | This plan §3.4, §3.6, §5.1, §5.3, §5.9; M18 plan §5.2 *statement rule*, §7 F-1, *The expand window*; ADR 0197 d7, d10; ADR 0145, 0146, 0149 (repeat policies); ADR 0178 F1 (the head CAS); `scoped-executor.ts`, `repeat-policy.ts`, `neon-rate-limit-store.ts` (`storeFailureFrom`, `isWindowEndConflict`), `rate-limit-statements.ts`, `neon-dashboard-store-support.ts`; the two stores' statements, live and contract tests; `tests/support/test-organizations.ts` | P green; **mini-review MR1** (S1 and S2: the pattern every later slice copies) |
| **S3 Price book, usage and seed** (**blocked on Q1**) | (1) price-book statements and store per §5.1 and §5.3, including the publish error table; (2) usage fragments, counts and page take scope, and the reader goes on the executor with the abort contract kept; (3) seed statement and CLI per §5.10; (4) Neon arms per §5.9 for these stores, including the seed's expand-window arm; (5) census: remove the price book, usage reader and seed lines | `price-book-statements.ts`, `neon-price-book-store.ts`, `kitchen-usage-statements.ts`, `neon-kitchen-usage-reader.ts`, `seed-price-book.ts` | This plan §3.1–3.6, §3.9, §5.1, §5.3, §5.9, §5.10; M18 plan §7 F-1 (the seed sentence), F-6 (what is W8a's); ADR 0197 d7, d10; ADR 0178 A-10, A-17, A-18 and its 2026-11-04 amendment; ADR 0062 (seam); W3 ruling (h); `scoped-dashboard-rows.ts` (from S2); `neon-organization-directory.ts`; the deletion-guard contract; the usage reader's abort, parity and walk tests; `seed-price-book.test.ts` | P green |
| **S4 Notices, row source, append helper, grants** | (1) notice statements and store per §5.1 and §5.2, including F-8; (2) row source on the executor, statements moved to builders; (3) append helper per §5.1; (4) grants: runbook section, applied to `app_m18` on `lemn_conf_m18_test` with the output quoted, and the privilege test extended to plan every converted statement as the application role; (5) census: remove the last W6a lines and `"W6a"` from the owners list | `price-notice-statements.ts`, `neon-price-notice-store.ts`, `price-dashboard-row-source.ts`, `price-dashboard-row-statements.ts` (new), `append-price-version-for-tests.ts` | This plan §3.8, §5.1, §5.2, §5.7 (row source), §7; M18 plan §7 *Column grants*, F-8; ADR 0178 (grant table, A-11, F8); ADR 0012 (scoped export); the grants runbook (M10 section and the M18 `0036` section); `application-role-privileges.test.ts` (`statementsBuiltUnder`, the `insertable` lists at `:884`, `:1021`, `:1087`); the row-source tests and `tests/support/fake-price-dashboard-database.ts`; `neon-translation-store.live.test.ts:203`, `neon-translation-store.statements.test.ts:431` (call lines only) | P green, app mode included; **mini-review MR2** (persistence complete) |
| **S5 Getter, seeded worlds, caches** | (1) `getPriceStores(organization)` with per-organization holding (§5.4); (2) `seedFakePriceStores(organization)`; (3) the deletion-facts memo per organization; (4) the new-kitchen-defaults memo per organization, with `readNewKitchenDefaults(organization)` and its two callers' lines; (5) `held-price-stores.ts` and the 12 test files that use the key | `price-stores.ts`, `price-book-test-seed.ts`, `deletion-facts.ts`, `new-kitchen-defaults.ts`; one-line edits: `app/api/designs/route.ts`, `app/[locale]/configurator/room/page.tsx` (**excess: two one-line call sites**) | This plan §3.2, §3.3, §5.4, §5.5, §5.6; M18 plan §5.3 *Store getters*, *Caches (I4)*, §7 F-2, M-5, M-6; ADR 0188 *Final state*; ADR 0200 (around line 80); ADR 0151; `rate-limit-store-instance.ts`; `request-organization.ts`, `read-organization-or-refuse.ts`; `tests/support/vitest.setup.ts` (how tests resolve the organization) | W: only S6a and S6b files still red |
| **S6a Staff pipeline threading** | (1) `StaffAccount.organization` filled by `runAdmittedStaffRequest`; (2) `admitReader` returns the organization; (3) the writes in `price-dashboard-service.ts`, `kitchen-defaults-save.ts`, `catalogue-availability.ts` and `staff-item-usage.ts` pass it to `getPriceStores`; (4) the page reads in `price-dashboard-service.ts` resolve per §5.5 (b) | `price-dashboard-service.ts`, `kitchen-defaults-save.ts`, `catalogue-availability.ts`, `staff-item-usage.ts` | This plan §5.5; M18 plan §5.3; `price-dashboard-service.ts:280-600` | W: only S6b files still red |
| **S6b Request-entry readers** | (1) `readActivePriceBook`'s default branch; (2) `admitted-page-reads.ts` and `admitted-failure.ts`; (3) `price-notice.ts` per §5.5 (W4a's field); (4) `translation-created-rows.ts:48` per Q2's answer; (5) static check W6a-20 | `active-price-book.ts`, `admitted-page-reads.ts`, `admitted-failure.ts`, `price-notice.ts`, `translation-created-rows.ts` (one line) | This plan §5.5, Q2; ADR 0062 (seam 1); M18 plan §5.3 *Jobs never resolve by host*; `effective-messages.ts:440-480` (read only); W4a's note | **W green** (subject to Q2); **mini-review MR3** (S5–S6b) |
| **S7 Backup per manufacturer** | (1) iteration over the directory with the §5.7 filter; (2) per-organization row source, prefix and rotation; (3) per-organization result and route answer; (4) the translation cross-check per organization | `backup-price-dashboard.ts`, `app/api/cron/backup-price-dashboard/route.ts` | This plan §5.7; M18 plan §5.3 *Jobs*, *Backup layout*; §7 W7-1, W7-2, W7-3; ADR 0012, 0197 d11; `prune-rate-limits.ts` and its route; `backup-designs.ts` (types only); W4a's note (prefix) | W green, P green |

**Coordinator-owned shared files W6a edits.** Exact lines are reported at each slice's close.

- `tests/tenant-store-census.test.ts`:
  - S2 deletes `"neon-catalogue-availability-store.ts"` and `"neon-kitchen-defaults-store.ts"`;
  - S3 deletes `"neon-price-book-store.ts"`, `"neon-kitchen-usage-reader.ts"` and `"seed-price-book.ts"`;
  - S4 deletes the remaining `owedTo("W6a", …)` block and `"W6a"` from the expected-owners array.
- `tests/application-role-privileges.test.ts` (S4): appends only. `organization_id` is added to the three `insertable`
  lists, plus the new planned-statement arms.
- The grants runbook (S4): appends one section (§7).
- `packages/persistence/src/index.ts`: **no edit expected**. If S4 must export a new type, it is append-only and reported.
- `tests/live-suite-census.test.ts`: **no edit expected**. The Neon arms go inside the existing live files. A new live file
  is appended there, with a reason.
- apps/web `tests/support/held-price-stores.ts` (S5): `holdPriceStores(stores, organization)` writes into the map under the
  new key, and `forgetHeldPriceStores` deletes that key.

**Mini-review points.** MR1 after S2, MR2 after S4, MR3 after S6b, each by the logic and clean-code reviewers on that range's
diff. Then QA over the whole wave. Then the full review.

### Reading lines for QA and the reviewers (pasted verbatim by the coordinator)

- **QA:**
  - this plan, all of it;
  - M18 plan §2 *Must not happen*, §5.2 *statement rule*, §5.4, §7 *Milestone-wide* M-4, M-5, M-6, and §7 *W4a, W4b, W5,
    W6a, W6b* (F-1, F-2, F-6, F-8, *Column grants*, *The expand window*), §8 W4–W6;
  - ADR 0197 (d7, d10, d11, d12);
  - ADR 0006 and 0151 (which rows a test may delete);
  - ADR 0178 A-10, A-11, A-17, A-18;
  - `best-practices/engineering-conventions.md` *Coverage an adversarial pass owes*;
  - the W6a diff, with `scoped-executor.ts` and `neon-rate-limit-store.ts` for reference.
- **Logic reviewer:**
  - this plan §3, §5, §9;
  - ADR 0197 d7, d10, d11;
  - ADR 0062, 0148 (wording only), 0178 (A-10, A-11, A-17, A-18, grant table), 0188 *Final state*, 0145, 0146, 0149;
  - M18 plan §7 for W6a;
  - the diff of the range under review.
- **Clean-code reviewer:**
  - `best-practices/engineering-conventions.md`;
  - this plan §4 and §6;
  - the diff of the range under review.

## 7. The runbook section (S4 writes it; the owner runs it per environment at step 1b of M18 plan §5.4)

```sql
GRANT INSERT (organization_id) ON TABLE public.price_book_versions TO app_designs;
GRANT INSERT (organization_id) ON TABLE public.catalogue_availability_changes TO app_designs;
GRANT INSERT (organization_id) ON TABLE public.design_price_notices TO app_designs;
```

- **No other grants.** No `UPDATE (organization_id)` and no table-wide grant (M18 plan §7 *Column grants*).
- **On M18's databases** the role is `app_m18`. S4's developer applies the three statements there through
  `withm18.sh owner` and quotes the output.
- **Dependency.** Planning W6a's audited writes as the application role also needs W5's
  `INSERT (organization_id) ON staff_audit_events` on `app_m18` (Q6).
- **The 12 test files that use `PRICE_STORES_GLOBAL_KEY`** and move to the helper in S5. All are tests, so none counts
  toward the slice limit:
  - `tests/app/shared-design-page.test.ts`
  - `tests/app/qa-m10-w1-no-published-version-surfaces.adversarial.test.ts`
  - `tests/app/qa-r1-one-root.adversarial.test.ts`
  - `tests/app/api/staff/qa-m10-k3-current-estimate.adversarial.test.ts`
  - `tests/app/api/staff/qa-m10-k2b-kitchen-estimates-route.adversarial.test.ts`
  - `tests/app/api/staff/staff-kitchens-marks-reading.test.ts`
  - `tests/app/api/contact-submissions/qa-m10-w1-contact-and-logging.adversarial.test.ts`
  - `tests/app/api/contact-submissions/qa-r1-callback-needs-no-book.adversarial.test.ts`
  - `tests/app/api/contact-submissions/qa-8k-support.ts`
  - `tests/app/api/contact-submissions/route-through-the-orchestration.test.ts`
  - `tests/app/api/contact-submissions/qa-r1-book-read-order.adversarial.test.ts`
  - `tests/lib/server/qa-m10-w1-price-stores-wiring.adversarial.test.ts`

## 8. Acceptance criteria

**Arm labels:**
- **[T]** the statement text, or the store over a mocked driver through a real `ScopedExecutor`;
- **[F]** fakes;
- **[N]** Neon `lemn_conf_m18_test`, test organizations of id 3 or more, run as the owner credential (`0046` is applied, so
  these can run now);
- **[N2]** Neon, Lemnaria arm (§5.9);
- **[A]** application role (`withm18.sh app`);
- **[W8a]** deferred.

**Read-back rule.** An owner read-back first asserts that a non-zero number of planted rows exists (M18 §7).

- **W6a-1 (builder signature) [T].**
  - Every builder in §5.1 takes `StatementScope` first and reads no organization from any other parameter.
  - A `@ts-expect-error` fixture that passes a second organization to one builder of each module fails to compile.
- **W6a-2 (the statement rule, by census over built statements) [T].**
  - For every statement each builder emits, every reference to `price_book_versions`, `price_book_draft`,
    `catalogue_availability_head`, `catalogue_availability_changes`, `kitchen_defaults`, `design_price_notices`,
    `designs`, `accounts`, `account_sessions`, `staff_audit_events`, `translation_versions` and `translation_draft`
    carries an `organization_id` predicate, through its alias, bound to the executor's organization.
  - Every `insert` names `organization_id` in its column list, with that parameter as its value.
  - The census is proved able to fail by a planted fixture statement that omits one predicate (`engineering-conventions.md`,
    *guards that cannot fail*).
- **W6a-3 (no whole-table aggregate) [T][N][N2].**
  - Every `max(sequence_number)`, `count(*)`, `exists` and `not exists` over versions or accounts names the organization.
  - Falsified on Neon: with B's versions planted above organization 2's maximum, organization 2's `readActive`,
    `listVersions` total, `readVersion(...).state` and publish `is_sequence_current` are unchanged.
  - Under test organization A with no versions, `readActive` is `no-active-version` and `listVersions` totals 0.
- **W6a-4 (errors through the executor) [T].** Over a mocked driver:
  - `2201F` on publish answers `changed-meanwhile`;
  - 23505 with each of the two sequence names answers `changed-meanwhile`;
  - 23505 with any other constraint is `database`;
  - 42501 and 42P01 are `unavailable` on every store method;
  - a malformed reply is `unexpected-answer`;
  - no failure's message or cause holds driver text.
- **W6a-5 (repeat policy) [T].**
  - An empty reply on publish, `writeDraft`, `setActive`, the defaults save, `recordIfAbsent` and `recordAcknowledged` is
    sent **exactly once**.
  - A read meeting the same failure is repeated as today.
  - No W6a store passes `isolation` to the executor.
- **W6a-6 (abort) [T].**
  - The usage reader's existing abort and abort-retry tests stay green **with no assertion edited**. Only their
    construction of the reader over an executor changes.
  - A count aborted during a transient failure sends no further statement. (Blocked on Q1.)
- **W6a-7 (F-1 on fakes, every store) [F].** With B's rows planted in every collection the store touches, singletons
  included:
  - A's reads exclude B's rows;
  - every write of A's leaves B's rows deep-equal to before;
  - every row A writes carries A.
  - The seed seeds A's book while B already has versions and a draft, and leaves B's draft unchanged. This is F-6's
    statement on the fakes.
- **W6a-8 (F-1 on Neon, test-organization arm) [N].**
  - **Reads.** With B planted (versions, log rows, notices, designs, an administrator account and session), A's reads
    return none of B's: version reads, usage counts, the design walk, the row-source version and change pages, and
    `readAcknowledged`.
  - **First open.** A's first open of A's design writes a row whose `organization_id` reads back as A.
  - **Singleton writes.** A's `writeDraft`, `publish`, `setActive` and the defaults save are sent with A's live session
    **at organization 2's current revisions**. Each answers its refusal (`changed-meanwhile`, or
    `availability-changed-meanwhile` where the store says so) and writes nothing. Organization 2's draft, head and defaults
    rows and B's rows are byte-identical afterwards (owner read, `row_to_json`).
  - **Reads with no singleton.** A's `readDraft`, `readCurrent` and defaults `read` answer what the store answers today
    for a missing row (asserted against today's behaviour, not assumed).
- **W6a-9 (Lemnaria arm) [N2].**
  - Each store's existing live contract passes bound to organization 2, with no expectation edited.
  - With B planted as §5.9 says:
    - organization 2's `readCurrent` and `readAt` omit B's log rows at free revisions at or below its head;
    - its usage counts and publish deletion guard ignore B's designs;
    - its writes leave B's rows byte-identical.
  - A same-organization publish race is answered `changed-meanwhile`, whichever sequence name Postgres reports.
- **W6a-10 (F-8, the notice upsert) [F][N2].**
  - B holds the marker for design X. The acknowledgement of X by A (organization 2 on Neon) leaves B's row byte-identical.
    **What it answers is pending Q8.** Until Q8 is answered, the test asserts today's `unexpected-answer`.
  - `recordIfAbsent` for X leaves B's row byte-identical and returns as today.
  - [N] A test organization's acknowledgement success is **[W8a]**.
- **W6a-11 (the seed) [T][F][N].**
  - [T] The text per §5.1.
  - [N] Expand window, with B holding versions and A none: A's seed **never** answers `versions-exist`. It fails on
    `price_book_versions_sequence_number_is_unique`, because organization 2 holds sequence 1 [measured, §3 item 9]. It writes
    nothing, and B's rows are byte-identical.
  - [N] A's seed naming B's account is `unknown-owner-account`, and an unknown slug is `unknown-organization`.
  - The success arm is [F] here, and [N] in **[W8a]**.
- **W6a-12 (the actor belongs to the organization) [F][N].**
  - B's live administrator session, presented to any write under A's executor, finds no actor. The write answers
    `not-recorded`, writes nothing and adds no audit row.
  - The four actor copies' liveness window equals `findLive`'s word for word, and each carries both organization
    predicates [T].
- **W6a-13 (F-2, the getter) [T on apps/web].**
  - `getPriceStores()` with no argument does not compile (`@ts-expect-error`).
  - A and B hold distinct entries.
  - With seeded fakes, A's publish does not change B's active version id.
  - In production, the executor each store was built over is A's: asserted through the seam the test injects for
    `openScopedExecutor`, never by a database.
  - With no `DATABASE_URL`, every organization gets the `UNAVAILABLE_*` stores.
  - A failed seeding for A leaves B's held entry, and the next call for A seeds again.
- **W6a-14 (caches, M-6) [T on apps/web].**
  - With equal memo keys for A and B, B's remembered deletion facts never answer A's page read.
  - With equal head revisions, B's remembered new-kitchen defaults never answer A's read.
  - Each map holds at most one entry per organization.
- **W6a-15 (one resolution per staff request) [T on apps/web].**
  - A staff write or read through the pipeline asks the resolver exactly once.
  - The `getPriceStores` it reaches is called with that organization.
  - A request whose host resolves to organization B never reaches A's stores.
- **W6a-16 (backup per manufacturer) [F on apps/web].**
  - The directory is asked exactly `{ kinds: ["manufacturer"], statuses: EVERY }`.
  - Each organization's row source is made inside its own unit of work.
  - Each upload's path starts with `backups/organizations/<id>/price-dashboard/`.
  - Rotation for organization 3 never lists or deletes under `…/30/`.
  - One organization's failure (row source creation, export, or truncated walk) leaves the others' exports done, makes the
    run `export-failed` and the route 503.
  - An empty or failed listing is 503.
  - Test directories list only ids of 3 or more.
  - The Neon arm is **[W8a]** (W7-2).
- **W6a-17 (grants) [A].**
  - The privilege test asserts the exact `INSERT` column sets of the three tables, including `organization_id`.
  - It plans every statement of §5.1 that the application role sends, built by its own builder under the probe
    organization, with no 42501.
  - It asserts that no `UPDATE (organization_id)` and no table-wide grant exists on the family's tables.
  - The runbook section matches §7, and S4's apply output is quoted.
- **W6a-18 (census).**
  - `tenant-store-census.test.ts` is green with every W6a entry and `"W6a"` removed.
  - `seed-price-book.ts` imports no raw opener.
- **W6a-19 (M-4, M-5).**
  - `rtk proxy grep` over W6a's changed `src` files finds no organization id literal used as an organization.
  - No module-level mutable organization, and no `AsyncLocalStorage`.
- **W6a-20 (the backup never resolves by host) [T].**
  - A static check fails if `backup-price-dashboard.ts` or `app/api/cron/backup-price-dashboard/route.ts` imports, directly
    or transitively within `lib/server`, `request-organization`, `active-price-book`, `new-kitchen-defaults`,
    `price-notice` or `price-stores`. It is proved able to fail by a planted fixture.
  - The baseline is green at `8dd28173` [src: `rtk proxy grep` of those names in the backup, its route, `backup-designs.ts`
    and `cron-auth.ts` returned no match, exit 1].
  - **The digest cron is out of this criterion.** It reaches `price-stores` through mail, then `effective-messages`, then
    `translation-created-rows`, and that path is Q2's.
- **W6a-21 (M-1, no visible change).**
  - The existing apps/web suites are green, with edits limited to passing an organization to a fixture or helper.
  - The full e2e suite is green against `lemn_conf_m18_dev` (coordinator-run at close).
  - No message key changes.

**Must not happen** (each one is a failed wave):

- a statement on a family table without `organization_id`;
- a join that filters only one side;
- an `insert` without the column;
- a write repeated after an ambiguous reply;
- a raced publish answered `database`;
- a missing grant answered as anything but `unavailable`;
- a getter callable without an organization;
- a cache answering across organizations;
- a cron reaching host resolution;
- a test writing into organization 2 outside the Lemnaria arm;
- a two-organization test using organization 2 as A or B;
- a test planting B with a value of a still-global key that A uses (it fails on the old key and proves nothing; M18 §8);
- a deferred arm missing from §5.9's list.

## 9. Risks

1. **The Lemnaria arm cannot catch an omitted insert column**, because the default puts it in 2. W6a-2's census, and W8a's
   re-run with A of id 3 or more, are the guards. QA attacks W6a-2's census first.
2. **A failing W6a-8 or W6a-9 mutates organization 2's singletons** on the shared test database. That is the failure mode
   of a wrong statement, not of the test. Live suites stay exclusive-lock (existing `live-suite-census` reasons).
3. **apps/web is red across S1–S6b.** This is mitigated by per-slice `tsc` listings, and by keeping each slice's red set
   inside later slices' files.
4. **Cross-wave merge points:**
   - `price-notice.ts` (W4a);
   - `app/api/designs/route.ts` (W4a, one line);
   - `price-book-test-seed.ts` and `getSessionStore` (W4b, Q4);
   - the `findLive` text (W4b, Q3);
   - the shared dashboard helpers (W5, W6b; Q7);
   - `translation-created-rows.ts` and `effective-messages.ts` (W6b, Q2);
   - W6b's two test call lines;
   - the executor (W4a and W4b, Q1).
   The merge order is W4a, W4b, W5, W6a, W6b [doc: M18 §6 amendment 2026-12-12].
5. **Picking free revisions for B's log rows depends on gaps.** The test asserts it found the number it needs before it
   plants (§3.9 measured about 626 free).
6. **Request-entry readers that resolve internally (§5.5 b)** must be counted as "the page calls the resolver" by the W3
   gate's future census (backlog 388). This is noted for W7.

## 10. Verification (each command run by the slice that changes the files; output quoted)

```bash
# persistence: typecheck and lint
rtk proxy pnpm --filter @lemnaria/persistence typecheck
rtk proxy pnpm --filter @lemnaria/persistence lint

# persistence: the family's files, owner credential (live arms included)
cd packages/persistence && /private/tmp/claude-501/s/867538150314/scratchpad/withm18.sh owner \
  rtk proxy pnpm exec vitest run --config vitest.config.ts <the slice's test files> tests/tenant-store-census.test.ts

# persistence: the privilege test, application role (S4 and QA only)
cd packages/persistence && /private/tmp/claude-501/s/867538150314/scratchpad/withm18.sh app \
  rtk proxy pnpm exec vitest run --config vitest.config.ts tests/application-role-privileges.test.ts

# apps/web: affected files, then typecheck and lint (S5 onward)
cd apps/web && rtk proxy pnpm exec vitest run --config vitest.config.ts <affected test files>
rtk proxy pnpm --filter @lemnaria/web typecheck
rtk proxy pnpm --filter @lemnaria/web lint

# repository
rtk proxy pnpm format:check
# M-4: quote the glob (zsh refuses a bare *.ts with "no matches found", which reads like a clean result); expect exit 1
rtk proxy grep -rnE "\b(organization|Organization)[A-Za-z]*\s*[:=(]\s*2\b|parseOrganizationId\(2\)" apps/web/src packages/persistence/src --include='*.ts'; echo "exit $?"
```

Only the coordinator runs the full persistence suite and the migration-rollback suite [doc: M18 §6 amendment].

## 11. Decision sweep (WORKFLOW, *Sweep the decision records*)

| Record | What it says | How settled here |
| --- | --- | --- |
| ADR 0197 d7 | Builders get the organization from the executor, never their caller | Followed (§5.1, W6a-1) |
| ADR 0197 d10 | Sequence number, revision and singleton keys become per organization; random ids stay global with a `do update` guard | Followed. Only the notice upsert has a conflict target (§5.2) |
| ADR 0197 d11; M18 §5.3 *Jobs* | Jobs iterate by an explicit predicate on kind **and status**; the price-dashboard backup takes manufacturers | Kind followed. **Statuses `EVERY` is a new ruling** (§5.7): **dated record owed** (scribe; 0197 or 0012 note) |
| ADR 0178 A-10, F3 | The seed refuses when any version exists | Now **per organization**, and the CLI names the organization (§5.10). Already owed: 0178 amendment at W6a (M18 §6) |
| ADR 0178 grant table; 0197's table row for 0178 | Seeded singletons; no `INSERT`; per-organization rows by the platform path | Unchanged. W6a inserts no singleton |
| ADR 0178 F1 | Head CAS in one statement | Per organization, unchanged in shape |
| ADR 0188 *Final state* | The `globalThis` hazard in `price-stores.ts` is "unverified" | `globalThis` kept, per organization, new key (§5.4). Owed: 0188 note (W6b's list names 0188; the coordinator decides who writes it) |
| ADR 0062 | "The book is a parameter" | `readActivePriceBook(stores?)` keeps its parameter (§5.5) |
| ADR 0148 | "Nothing Lemnaria supplies" | Wording only (scribe; already owed at W6a). No code changes |
| ADR 0145, 0146, 0149 | Retry only what is safe; no driver text; narrower repeat policies | Reads any-transient, writes `never`, causes reduced (§5.3) |
| ADR 0187 d3 | `findLive` sent once, with a signal | Unaffected. The actor copies keep `findLive`'s window word for word (§5.1, Q3) |
| ADR 0200 (around line 80) | Relies on `selectPriceStores`'s `VERCEL_ENV` veto | Unchanged |
| ADR 0012; W4a's prefix | Separately scoped exports; per-organization prefix owed | `backups/organizations/<id>/price-dashboard/` (§5.7) |
| ADR 0151, 0006 | Tests own only the rows they mark | Test organizations of id 3 or more; the Lemnaria arm writes what it wrote before (precedent: W1b `count-csp-reports-for-tests.live.test.ts:24`); Q11 |
| M18 §7 F-8; W3 ruling (e); W1b's guard | F-8: A's "ordinary not found or conflict answer". (e): a cross-stamped thumbnail answers `stored`. W1b: a guarded miss is refused | **Conflict, reported:** the notice port has no such answer. The plan keeps today's fail-closed check pending Q8 (§5.2) |
| M18 §7 W3 ruling (h) | `OrganizationId` only from a directory row | Seed resolves the slug through the directory (§5.10) |

**One conflict with the M18 plan is reported, not decided:** F-8's "ordinary answer" for the notice upsert (Q8). Two of the
brief's premises do not hold in the code: there is no singleton upsert (§3.1), and 11 files call the getter, two of them by
reference (§3.2). Both are recorded here, not decided around.

## 12. Open questions for the coordinator

- **Q1 (blocks S3).**
  - The usage reader must not re-send after an abort, which needs `ExecutionOptions.signal`, threaded through
    `sendRepeatedUnder` into `retryOnTransientFailure`.
  - Either the coordinator lands it as an agreed hunk beside `isRetry` (recommended), or W6a's S3 writes it as a
    byte-agreed hunk shared with W4a and W4b.
  - The alternative, `repeat: "never"` whenever a signal is present, drops cold-start retries under a deadline. It would
    need a decision.
- **Q2 (blocks S6b's green).** `readActiveCreatedRows` has no organization, and its caller `loadEffectiveMessages` runs in
  crons and `after()`, so host resolution there is forbidden. What should W6a's one line pass, and how does the
  integration branch compile between W6a's merge and W6b's? Options:
  - W6b's loader threading lands on the M18 branch first;
  - or W6a's S6b closes with that one known error, resolved in the W6a+W6b merge.
- **Q3 (answered 2026-12-12).** The actor's predicates go after the liveness terminator, the join is unchanged, and W4b
  edits the reference construction (§5.1).
- **Q4.** W4b's `getSessionStore` signature, for `price-book-test-seed.ts`.
- **Q5.** Root-level `backups/price-dashboard/*.ndjson` files after the per-organization rotation: who removes them, and
  does W7's drill cover them?
- **Q6.** Is W5's `staff_audit_events` `INSERT (organization_id)` applied to `app_m18`? W6a-17's audited arms need it.
- **Q7.** Executor-aware helpers in `neon-dashboard-store-support.ts`: W5 (`readRows`, `writeRows`) and W6b (`sqlFactsOf`)
  need the same. W6a puts its own in `scoped-dashboard-rows.ts` and changes the shared file additively only. Who
  deduplicates at merge?
- **Q8 (conflict with M18 §7 F-8).** The notice port has no "not found" or "conflict" answer. Which should the guarded miss
  answer?
  - Today's `unexpected-answer` (fails closed; the W1b precedent; the plan keeps it pending your answer).
  - `ok`, as W3 (e) answers for a thumbnail.
  - A new port kind, which would need an ADR 0178 amendment.
- **Q9.** W6a converts the row source's three translation reads and edits W6b's two test call lines (§3.8). Please confirm
  W6b leaves those files to W6a.
- **Q10.** The Lemnaria arm (§5.9) binds the existing live contracts to organization 2. Please confirm this reading of
  "never 2", which W1b's tests already use.

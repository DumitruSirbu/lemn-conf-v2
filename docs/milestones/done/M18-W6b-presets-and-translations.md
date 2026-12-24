# M18 W6b — Presets and translations per organization (wave plan)

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

> **STATUS: CLOSED BY THE WAVE — 2026-12-14; merge into `m18-multi-tenant-foundation` pending (coordinator).** Wave plan for M18 wave W6b (`docs/WORKFLOW.md` step 1). The parent plan is
> [`M18-multi-tenant-foundation.md`](M18-multi-tenant-foundation.md): §5.1 (the `0047` row), §5.2, §5.3, §6 (the W6b row
> and its 2026-12-12 amendment: family waves run in parallel, expands first, the coordinator owns shared files), §7
> (*W4a, W4b, W5, W6a, W6b*, *Column grants*, *The expand window*) and §8. Governing record: ADR 0197. Branch
> `claude/m18-w6b-presets-translations-738c7d`; base `55535885`, with `m18-multi-tenant-foundation` at `6bf9eaee` merged in
> by the coordinator (it carries `0047`, already applied to `lemn_conf_m18_test`). **Tier: Full + mini-review** (persistence,
> public endpoints, customer data). The parent plan wins wherever this file disagrees with it. A disagreement found while
> working goes back to the architect. Nobody re-decides it in place.

**Evidence tiers** (as in the parent plan). **[src]** = read at this base on 2026-12-12. **[doc]** = quoted from a
document. **[inf]** = the architect's reasoning, given together with what would falsify it. **[coord]** = the
coordinator's message of 2026-12-12 to this session.

## 1. Goal

Every statement on `presets`, `preset_working_copies`, `translation_versions` and `translation_draft` runs through a
`ScopedExecutor` bound to the request's (or the job's) organization, and names `organization_id` as §5.2 requires. Every
getter takes the organization. Both translation caches, and every per-process store map, are keyed by organization. The
nightly preset backup runs once per organization behind its own prefix. Grants are as follows:
- the owner gains three `INSERT (organization_id)` grants;
- the privilege test plans the converted statements as the application role.

**Nothing Lemnaria's users see changes**, in any of these:
- Step 1's preset order and contents;
- the staff preset screen;
- the translation overlay;
- the panel;
- the backups' content.

## 2. Scope

**In.**
- **Persistence:** `preset-statements.ts`, `neon-preset-repository.ts`, `fake-preset-repository.ts`, `preset-row-source.ts`,
  `staff-preset-statements.ts`, `neon-staff-preset-store.ts` and `fake-staff-preset-store.ts`. Also
  `translation-statements.ts`, `neon-translation-store.ts`, `fake-translation-store.ts` and
  `append-translation-version-for-tests.ts`, plus one new W6b module that reads an executor failure (D6).
- **Tests:** their contracts in `tests/support/` and their statements, fake and live tests.
- **Web:** a new `preset-repository-instance.ts`; `staff-preset-store-instance.ts` and `translation-stores.ts` keyed by
  organization; every call site of those getters.
- **Caches:** `effective-messages.ts` and `translation-created-rows.ts` keyed by organization.
- **Backup:** `backup-presets.ts` and its cron route iterate organizations.
- **Shared files:** the grants runbook section, the privilege-test arms, and the census edits listed in §8.

**Out.**
- Migration `0047` (the coordinator's, landed in `4cf9edf7` [coord]).
- The contracts `0050`, which drops the global sort-position, sequence and draft keys, and `0051` (foreign keys). Both are
  W8a's.
- Criterion F-7, and F-1 with a second organization's draft. Both are W8a's (D3).
- `price-dashboard-row-source.ts`'s translation reads (lines 226–269). That file is W6a's, and W6a scopes it.
- `neon-staff-audit-store.ts:155`'s `left join presets`. That file is W5's, and W5 scopes both tables of that join.
- `scoped-executor.ts` (platform). The question in D1 goes to the coordinator.
- Organization id on structured log lines elsewhere (W7). Exception: D4 adds it to the overlay's own line.
- The M-6 cache census (W7). W6b leaves its maps ready for it.

**Must not happen (wave-specific, beside §2 of the parent plan).**
- A statement in this family that does not name `organization_id` on every tenant table it reads or writes. That includes
  `account_sessions`, `accounts` and `staff_audit_events`, which every staff write's actor CTE and audit branch touch.
- A test that plants organization B with a value of a key that is still global. Those keys are `presets_sort_position_unique`,
  `translation_versions_sequence_number_is_unique` and `translation_versions.id`.
- A test organization with id 2.
- A job that resolves an organization from a host.
- A Lemnaria preset backup that lands outside Lemnaria's prefix, or a rotation that deletes another organization's blob or a
  pre-M18 blob.
- Any edit to `price-stores.ts`, `scoped-executor.ts`, `neon-dashboard-store-support.ts`, `neon-staff-audit-store.ts` or
  `price-dashboard-row-source.ts`.

## 3. Decision-record sweep (WORKFLOW, *Sweep the decision records*)

| Record | What it says | How this wave settles it |
| --- | --- | --- |
| ADR 0142 d1 (2026-10-06) | Batches pass `{ isolationLevel: "ReadCommitted" }` explicitly, "so a change to the driver's default cannot silently change which outcome below the method gets" | **Kept.** Coordinator ruling, 2026-12-12 (`8dd28173`): the executor takes `{ isolation: TransactionIsolation }`, and the staff preset store passes `"ReadCommitted"` on every write, as it did before (D1). The stores that never named a level (translations, the public repository) still name none. A dated ADR 0142 note at close records that the explicit level survives under the executor |
| ADR 0145 | A retried write mints its id outside the retry | Kept. `NeonPresetRepository.record` keeps the default repeat policy, and its id is minted before the call (D1) |
| ADR 0112 (+ Amendment A d5) | The owner authors the presets. One public list route, cacheable 60 s | Becomes per organization (ADR 0197 table row 0112: dated amendment, W6b). The cache stays (D7) |
| ADR 0186 d3, d10 | One order (`PRESET_ORDER_SQL`), unique `sort_position`, a library bound of 200 live presets | Order, uniqueness and bound become per organization: dated amendment, W6b (ADR 0197 table row 0186). The text of the order is unchanged |
| ADR 0188 D1 *Final state* (2026-11-30) | The translation store is module-scope, deliberately not `globalThis` | Kept. The per-organization map is module-scope too (D5). It becomes one overlay and one draft per organization (ADR 0197 table row 0188) |
| ADR 0151 | A test deletes only rows tests added | Test organizations get ids ≥ 3. Lemnaria's translation write contract stays on organization 2 exactly as today (D11, flagged) |
| ADR 0012 | A second, separately scoped export per table | The per-organization prefix is W4a's amendment (parent §6). W6b follows W4a's layout, and the merge slice aligns it (D8) |
| ADR 0197 d7 | Builders receive the organization from the executor | Every builder in this family takes a `StatementScope` (D2) |

## 4. Decisions (all dated 2026-12-12)

| # | Decision | Alternatives considered | Why |
| --- | --- | --- | --- |
| **D1** | **Isolation level and the repeat policy.** *Revised 2026-12-12 for the coordinator's ruling (`8dd28173`; the executor's `ExecutionOptions` gains `isolation?: TransactionIsolation`).* (a) Every staff preset write (`setVisibility`, `moveTo`, `deletePreset`, `replaceContent`, `recordPresetFromKitchen`, `bindWorkingCopy`) is one `queryAll`/`queryOne` with `{ isolation: "ReadCommitted", repeat: "never" }`. That keeps today's `BATCH_OPTIONS` [src: `neon-staff-preset-store.ts:96,324`], whose `ReadCommitted` mapping to Neon's `isolationLevel` is now done by the executor [src: `scoped-executor.ts`, `modeOf`]. (b) Every translation write (`writeDraft`, `publish`, `restoreToDraft`) is `{ repeat: "never" }` with no isolation. Each is one statement and named no level before [src: `neon-translation-store.ts:333-346`]. Adding one would be a behaviour change this wave has no reason for. (c) Reads keep the default (`any-transient`, no isolation). `NeonPresetRepository.record` keeps the default repeat and names no level, as today, because its id is minted once before the call (ADR 0145). (d) A move and a delete stay three statements in one transaction. `queryAll` strips the context statement, so the reply indexes `COMPARE_REPLY_INDEX = 1` and `SETTLE_REPLY_INDEX = 2` keep their meaning [src]. (e) No store in this family has a read-then-write across two round trips. Each write's compare-and-set is inside its own statement [src]. Across a request, `preset-update-target.ts` reads twice and then writes, and the write's compare-and-set guards it. All three calls use one organization's store (W6b-5). | (i) Rely on the server default and drop the option. This was the first draft of this plan, and it is superseded by the ruling: it gave up ADR 0142 d1's explicit level. (ii) Send `set transaction isolation level read committed` as a statement. Rejected: the context statement must be first (W3-1). | ADR 0142 d1's intent is kept. Why the level matters: under `repeatable read`, a move that waited on `lockLivePresetsStatement`'s row lock would fail with 40001 instead of re-reading and answering `order-changed` [inf]. |
| **D2** | **Every statement that is whole-table or keyed only by a global id becomes per organization.** Table A below lists them by file and line. The actor CTE in each staff and translation write names `s.organization_id = $org` **and** `a.organization_id = $org`. Every `exists`/`count`/`max`/`array_agg`/`row_number` sub-select filters on the organization. Every insert lists `organization_id`. `lockLivePresetsStatement` locks only this organization's live rows. | Scope only the outer statement and leave the sub-selects. Rejected: a sub-select left unscoped is exactly §8's "whole-table `exists`/`count`" failure. `readNewestVersionId` unscoped would serve organization 2's texts as another organization's overlay. | Parent §5.2 statement rule. Parent §6 amendment: "each wave scopes its own joins, naming `organization_id` on both tables". |
| **D3** | **The singleton draft defers to W8a, and the expand window is enforced.** (a) F-1 with organization B's **draft** planted is deferred to W8a, like the price singletons. B cannot hold a draft before `0050`, because the draft's primary key is still `singleton` [src: `0035`]. On Neon, a test organization with no draft is asserted against today's behaviour (W6b-8), following W1b's T-5. (b) While the old keys stand, B's planted presets take `sort_position` null, or a value in the band 900–999. A's moves and deletes settle A's rows to `1..n` (n ≤ 250). A test asserts beforehand that organization 2 holds no positioned live preset on the test database, and fails (it does not skip) if it does. (c) Planted translation versions take explicit sequence numbers from 500 000 to 999 999, distinct per test. The table's upper bound is 1 000 000, and organization 2 holds `1..n` [src: `0034`]. They take minted ids, never `translationVersion001`. (d) No statement in this family uses `on conflict` on `sort_position`, so the partial predicate of `presets_organization_sort_position_unique` [coord] constrains no conflict target. The publish's error reading accepts both `translation_versions_sequence_number_is_unique` and `translation_versions_organization_sequence_number_unique` (a constraint name read from a violation, not an `on conflict` target; the coordinator's column-list rule is unaffected). | Plant B with A's values to "prove" per-organization keys now. Rejected: before the contracts that fails on the old key and proves nothing (parent §8). | Parent §7 F-1 and *The expand window*. |
| **D4** | **The caches.** *Amended 2026-12-12 (coordinator):* M20 later moves translations to the platform organization: organization 1's overlay, read by every organization. So the organization the overlay is read under is a parameter named once, `overlayOrganization`. It is passed through `loadEffectiveMessages(overlayOrganization, locale)`, the per-organization state map, `getTranslationStore(overlayOrganization)` and the created-rows reader. In M18 every caller passes the request's or job's own organization, and M20's change is a switch at that one place. The memo and back-off stay keyed by `overlayOrganization`, and M18 keys per organization as planned. (a) `effective-messages.ts` holds one state per organization, in a module-scope `Map<OrganizationId, OrganizationOverlay>`: the version memo (keyed by version id within the organization), the in-flight `texts` promise, the store back-off, the created-rows back-off, and the per-cause log throttle. The back-off **is per organization**. (b) The fallback line gains `organizationId`. (c) `translation-created-rows.ts` keys its book memo by organization and then by book version id, keeping `MEMOISED_BOOK_COUNT` per organization. `readActiveCreatedRows(organization, priceBookOf?)` takes an injected reader. Its default is one wiring line, `(organization) => getPriceStores(organization)`, and that line is the only reference to W6a's file. (d) Both maps hold at most one entry per organization the directory issued, which is the allowlist reason W7's M-6 census needs. | (i) One global back-off. Rejected: `fail()` also fires for a missing version and for unparseable texts, so one organization with no versions would put every organization on the files for 5 s per failure. (ii) Key by version id alone. Rejected: after W8a the seed id `translationVersion001` may exist in two organizations (F-7), so a version-id key would serve A's merge to B. | §5.3 *Caches (I4)*. [src: `effective-messages.ts:166-237`, `translation-created-rows.ts:38`] |
| **D5** | **Getter shapes.** <br>`getPresetRepository(organization)` moves to a new `preset-repository-instance.ts`. <br>`getStaffPresetStore(organization)` and `getTranslationStore(organization)` each keep a module-scope `Map<OrganizationId, …>` and open each store over `openScopedExecutor(organization)`, which is W1b's `rate-limit-store-instance.ts` pattern. `getTranslationStore` keeps its `UNREACHABLE_TRANSLATION_STORE` answer when `DATABASE_URL` is absent, and it is not on `globalThis` (ADR 0188 D1; its comment is kept). <br>W6b's only edit to `repository.ts` (shared with W4a) is to delete the preset lines `:8`, `:15`, `:41` and `:88-92`. That deletion is in the merge slice M if W4a has rewritten the file by then. | Keep `getPresetRepository` in `repository.ts`. Rejected: W4a rewrites every other getter in that file. | Least overlap. F-2. |
| **D6** | **Error mapping under the executor.** A converted failure arrives as a `ScopedExecutorError`: the SQLSTATE is in `.cause.code` and the constraint is in `.constraint` [src: `scoped-executor.ts:204-221`]. Today's readers (`staffAuditStoreErrorFrom`, `sqlFactsOf`) read `.code` on the error itself [src: `neon-staff-audit-store.ts:225-255`, `neon-dashboard-store-support.ts:120-130`]. Unchanged, they would turn 22012 into `database` instead of `not-recorded`, and 2201F or 23505 into a failure instead of `changed-meanwhile`, which is a change visible to Lemnaria. W6b adds **one new module of its own** (proposed `scoped-failure-facts.ts`) that reads `{ code, constraint }` from a `ScopedExecutorError` or from a raw driver error. It does not edit the W5 or W6a helpers. | Edit `sqlFactsOf` / `staffAuditStoreErrorFrom`. Rejected: they belong to W6a and W5, who edit them now. | Disjoint ownership. At merge the coordinator may fold it into one shared reader if W5 or W6a added the same (§10, merge task 6). |
| **D7** | **Public listing and image cache.** No `Vary`. `Cache-Control` stays `public, max-age=60` on a found listing and a found image, and `no-store` on every other answer. | (i) `Vary: Host`. Rejected: a conforming cache already keys on the target URI, which includes the host, so the header adds nothing there. Some CDNs ignore `Vary` or decline to cache it [inf, not checked per vendor]. (ii) `private`. Rejected: it changes ADR 0186's shared-cache minute for Lemnaria. (iii) An organization segment in the path. Rejected: P2 (ADR 0197 d6). | [src] The routes are `force-dynamic`. The organization comes from `readPresetRouteOrganization` → `resolveRequestOrganization()`, which reads only the `Host` through `TRUSTED_HOST_SOURCE`. W3 checked that `x-forwarded-host` is never read. Under the `host` source, the organization is therefore a function of the `Host` alone. [inf: RFC 9111 §2 as remembered, not re-read this session] The primary cache key is the method plus the target URI, and the URI includes the authority. What would falsify it is a cache in front that keys on the path only. P1 stays safe either way, because only organization 2 is reachable. With the source absent, every host resolves to the fallback, so no two organizations are reachable. **Residual, recorded for P2:** a forwarded-host source (an edge that rewrites `Host`) would make the organization depend on a header that is not in the client-visible URL. Before P2 adds one, these two routes need a cache review (§12 risk R3). |
| **D8** | **Backup layout.** Each organization exports to `backups/organizations/<organizationId>/presets/`, which adopts W4a's layout `backups/organizations/<id>/designs/` [coord, 2026-12-12; W4a's shared notes]. It is a separate root, so pre-M18 code's rotation over `backups/presets/` never lists a per-organization file. The ADR 0012 amendment is W4a's. The prefix always ends in `/`, so organization 3's rotation never lists organization 30's files. Retention (14 days, 30 files) is counted per organization. **Pre-M18 files under `backups/presets/` are never listed or deleted by any M18 run.** They are §5.4 step 0's restore point. The owner removes them by hand after M18 merges (one runbook line). | (o) `backups/presets/<id>/`. Rejected: it nests per-organization files inside the root that pre-M18 code rotates. During §5.4 steps 1–2, pre-M18 rotation over `backups/presets/` would count and delete them. (i) Organization 2's run also rotates the legacy flat files. Rejected: it would delete the restore point within 14 days of the merge. (ii) One file holding every organization. Rejected: parent §5.3 sets one organization per unit of work. | Parent §5.3 *Jobs* and I7c. W1b's `pruneEveryOrganization` shape. |
| **D9** | **The translation web half, and the four foreign callers of `loadEffectiveMessages`, run after W4b, W5 and W6a merge (Phase 2).** *Ruled 2026-12-12 by the coordinator: option A. No bridge, because a silent fallback default is the bug class M18 removes. W6b threads the organization through those callers itself (S7). The overlay's organization is named `overlayOrganization` (D4).* Those callers are: <br>• `contact-production-ports.ts:211` (W5); <br>• `staff-change-digest.ts:57` (W5, a cron); <br>• `queue-account-mail.ts:105` (W4b, inside `after()`); <br>• `romanian-cabinet-names.ts:21` (W6a). <br>In none of them is an organization in scope in this tree. In the digest job, resolving by host is forbidden (§5.3). Slices S6 and S7 start once W4b, W5 and W6a are merged into `m18-multi-tenant-foundation` and that branch is merged into this worktree. **S7 owns threading the organization through those four call chains.** By then the files are merged and no other wave writes them. Their owners have no reason to thread an organization the old loader never took, so W6b does not count on it. The constraints: <br>• the digest's copy takes the organization of the job's per-organization loop, never a host; <br>• account mail captures the organization before `after()` and never resolves inside it; <br>• the contact notice takes the route's organization; <br>• the price-dashboard names take the dashboard request's organization. <br>A line in the shared notes invites the owners to pre-thread. **Persistence slice S3 also runs in Phase 2**, because its constructor change cascades into `translation-stores.ts` and from there into those callers. | (i) A transitional bridge with the old signature `loadEffectiveMessages(locale)`, resolving the fallback organization from the directory, deleted by the merge slice. Rejected: it adds a second, implicit path to an organization, even if it lives only inside this wave's branch. If the coordinator prefers to overlap, this is the alternative, with a criterion that the bridge has no caller and no definition at the merge commit. (ii) W6b threads the organization through the four foreign files now. Rejected: it rewrites W4b, W5 and W6a code those waves are rewriting. | Disjoint ownership. The same dependency (`getPriceStores(organization)`, W6a) and the actor-text comparison (D10) both resolve against real merged code rather than an assumed shape. |
| **D10** | **The actor text.** *Corrected 2026-12-12 (coordinator, superseding the same day's earlier join ruling).* Every staff preset write and translation write keeps today's actor CTE text **unchanged** (`from account_sessions s join accounts a on a.id = s.account_id where s.token_hash = … and s.last_seen_at + (…) * interval '1 second') > now()`). Right after that terminator `… interval '1 second') > now()`, and before any `a.role` clause (translations have `and a.role = 'administrator'`), it appends exactly `and s.organization_id = ${org}::bigint and a.organization_id = ${org}::bigint`, where `org` is the scope's organization. This is W4b's canonical spelling. `neon-translation-store.statements.test.ts:125-134`'s `livenessPredicateOf` slices from `from account_sessions s` to the `a.role` terminator, so the appended clause falls inside the compared span on both sides. W4b also edits reference-construction lines in W6b's `*.statements.test.ts` files and in `qa-l3-s3`, and the coordinator resolves that merge. | Superseded drafts: the architect's `a.id = s.account_id and a.organization_id = ${org}::bigint`, and the coordinator's earlier `on a.organization_id = s.organization_id and a.id = s.account_id where s.organization_id = …` form. Phase-2 placement (D9) restores the verbatim comparison against W6a's converted builder, which appends the same clause. | ADR 0188 S9 requires the actor test to be the price book's, verbatim. One appended spelling across W4b, W5, W6a and W6b leaves nothing to align at merge. |
| **D11** | **Lemnaria's translation write contract on Neon.** It keeps running exactly as today: writing organization 2's draft and appending organization 2's versions, through an executor for the organization the directory's `resolveHost` returns as the fallback (no literal). Until W8a, organization 2 is the only organization that can hold a draft. The two-organization arms use test organizations ≥ 3 only (W6b-7, W6b-8). | Defer the whole write half on Neon to W8a. Rejected: Lemnaria's publish, restore and draft would then have no live regression in W6b (M-1's backstop). | The rows written are the same class today's suite already writes (append-only versions, ADR 0188). **Flagged for the coordinator** so W6a's price-book live contract makes the same choice (§11). |
| **D12** | **The fakes take an organization.** `FakePresetRepository`, `FakeStaffPresetStore` and `FakeTranslationStore` each take a required `organizationId` and an optional shared tables object, as `FakeDesignThumbnailStore` does. A fake translation organization holds version 1 and a draft only once a test seeds them (`seedLemnariaLikeOrganization`-style setup), which mirrors Neon, where only organization 2 has them before W8a. The staff fake's session check uses a session store bound to its own organization, so a B session token is not live under A. | A default organization in the fake. Rejected: M-4 forbids an organization literal in `packages/*/src`, and fakes live in `src`. | Parent §5.2 *Fakes*. The apps/web support edits are listed in §8.4. |
| **D13** | **Library bound per organization.** `PRESET_LIBRARY_BOUND` (200) counts the organization's own live presets. | Keep it global. Rejected: one organization could fill every organization's library. | ADR 0186 d10 is amended at close. |

### Table A — whole-table or global-key statements that become per organization [src]

| File:line | Statement | What changes |
| --- | --- | --- |
| `preset-statements.ts:49-53` | `room`: `count(*) … from presets where status in (…)` (library bound) | `and organization_id = $org` (D13) |
| `preset-statements.ts:55-67` | insert column list; `on conflict (id) do nothing` (global key) | lists `organization_id`; conflict on the global id stays a "not recorded" answer (W6b-4) |
| `preset-statements.ts:72-75`, `:83` | `recorded` / `is_library_full`: `exists (select 1 from presets where id = …)` | scoped, so B's row under the same id never reads as A's "recorded" |
| `preset-statements.ts:112-130`, `:137-142`, `:149-153` | published listing, published by id, image by id | scoped |
| `preset-row-source.ts:63-69`, `:70-78` | keyset walk over all of `presets` | scoped; on the executor |
| `staff-preset-statements.ts:76-82`, `:90-94` | `listLive`, `loadLiveImage` | scoped |
| `:106-115` | `loadLiveContent`: `row_number() over (…)` over every live row, then `join presets p` | both the sub-select and the join scoped (the position is the organization's) |
| `:149-159`, `:246-256`, `:319-329`, `:400-410`, `:456-466`, `:524-534`, `:605-615` | actor CTE: `account_sessions s join accounts a` | D10 on both tables |
| `:161-178`, `:190-204` | `replaceContent` update by id; `is_present`, `is_revision_current`, `is_room_the_documents` | scoped |
| `:181-185`, `:278-283`, `:421-425`, `:489-493`, `:564-568` | audit inserts into `staff_audit_events` | list `organization_id` (W5's grant serves them) |
| `:257-261`, `:263-275`, `:290` | `recordFromKitchen` bound count, insert + `on conflict (id) do nothing`, `is_library_full` | scoped / listed |
| `:331-337`, `:340` | `bindWorkingCopy` insert + `join presets p`; `on conflict (design_id) do nothing`; `is_preset_live` | listed; join scoped on both; probe scoped |
| `:355-358` | `bindingOf`: `preset_working_copies b join presets p` | both tables |
| `:371-377` | `lockLivePresetsStatement`: every live row `for update` | the organization's rows only |
| `:412-418`, `:429` | `setVisibility` update by id; `is_present` | scoped |
| `:467-471`, `:478-486` | move `live_order` (`array_agg` over every live row); `shifted` update by `id = any(…)` | scoped |
| `:535-539`, `:545-561`, `:571` | delete `live_order`; `removed`; `cleared`; `is_present` | scoped |
| `:617-619`, `:622-628` | settle `first_pass` reads `staff_audit_events` by id; `settled` update | scoped |
| `translation-statements.ts:31-36` | `readNewestVersionIdStatement`: newest of the whole table | scoped (else organization 2's texts become another's overlay) |
| `:44-48`, `:55-59`, `:67-74` (+ `:71`) | texts, reviews, version by id; `is_newest` = `max(sequence_number)` of the table | scoped, the `max` included |
| `:85-99` (`:88`, `:93`, `:94-96`) | list: `count(*)`, `max`, lateral page | each scoped |
| `:105-108` | `readDraftStatement`: no predicate (singleton) | `where organization_id = $org` |
| `:129-147`, `:150-154` | `writeDraft`: actor; `update translation_draft … where revision = …` (no key); audit | D10; `and organization_id = $org`; audit lists it |
| `:191-228` (`:209`, `:214-219`) | publish: actor; `reset_draft` with table-wide `max`; version insert; audit | D10; scoped `max` and update; insert lists it |
| `:265-293` (`:284`) | restore: actor; `moved` with table-wide `max`; audit | same |
| `append-translation-version-for-tests.ts:48-51` | `coalesce(max(sequence_number), 0) + 1 … from translation_versions` | takes the organization and an explicit sequence number (D3 c); no table-wide `max` |

## 5. Coordinates of this wave (what moves and what is anchored)

There is no geometry. The "anchors" are the keys:
- `organization_id` is supplied only by `StatementScope`;
- `sort_position` is renumbered `1..n` **within one organization**;
- `sequence_number` is the organization's own newest plus 1;
- `PRESET_ORDER_SQL`'s text is unchanged (`preset-order.test.ts` pins it).

Structural dependencies:
- the overlay depends on (organization, newest version, active price book of the same organization);
- a staff write depends on (organization, live session of that organization).

## 6. Acceptance criteria

"Fake" means the contract runs on the fake. "Neon" means it runs on `lemn_conf_m18_test` as the owner credential with no
policy, with `0047` applied. Two-organization tests create organizations A and B with the test marker and ids ≥ 3
(`tests/support/test-organizations.ts`). The owner read-back rule of parent §7 applies: assert the planted count is
non-zero before comparing.

- **W6b-1 (F-1, presets; fake and Neon).** B's rows are planted first, in `presets` and `preset_working_copies`, and on
  Neon also B's account, staff session and audit rows. Then, operating under A:
  - every read (listing near a room, by id, image, `listLive`, `loadLiveContent`, `loadImage`, `bindingOf`, the backup
    walk) returns none of B's rows;
  - `loadLiveContent`'s `position` counts A's rows only;
  - every A write leaves each of B's rows byte-identical: visibility, move, delete, replace, record, record-from-kitchen,
    bind;
  - every row A writes (preset, binding, audit) carries A's id.

  **Named discriminating cases:**
  - B holds more live presets than A, and B's are newer. A's listing and order are still A's alone.
  - B's planted preset has the same shape and document as A's request, under the id A's record is forced to mint. A's
    record answers the repository error, never "recorded" (Table A `:72-75`).
  - On Neon, A's move completes while a second connection holds `for update` on B's live rows inside an open
    transaction. The test fails if the move has not returned within a bound the test names, and the lock is released in
    `finally`. This proves `lockLivePresetsStatement` is scoped, because an unscoped lock waits on B's rows.
- **W6b-2 (F-1, staff actor).** A staff write under A with B's live administrator session token:
  - answers `not-recorded`;
  - writes nothing to `presets`, `preset_working_copies` or `staff_audit_events`.

  The same holds for each translation write under A with B's session (fake; and Neon for `writeDraft`, whose refusal does
  not need a draft row). This catches an actor CTE scoped on one table only. The plant is B's account and B's session.
  Today the same token passes under any organization.
- **W6b-3 (expand window, presets; Neon).** The precondition is asserted, not assumed: organization 2 holds no
  positioned live preset. Then:
  - with B's live presets planted at null and at positions 900–999, A moves and deletes, and its rows settle to `1..n`;
  - B's positions are unchanged;
  - no 23505 is raised.

  A deliberately wrong plant (B at a position A will write) is **not** a criterion (parent §8).
- **W6b-4 (F-8, this family's conflict targets).** There is no `do update` in this family [src]. Its global-key conflicts
  are `on conflict (id) do nothing` (record ×2) and `on conflict (design_id) do nothing` (bind). With B's row planted
  under that key:
  - A's write answers A's ordinary answer: the repository error for `record`; `unexpected-answer` for
    record-from-kitchen, as today for a taken id; `bindWorkingCopyResultOf({ boundCount: 0, … })` for bind;
  - B's row is byte-identical;
  - A's `bindingOf(designId)` answers `none`.
- **W6b-5 (F-2).** `getPresetRepository`, `getStaffPresetStore` and `getTranslationStore` each require an
  `OrganizationId`: a call without one does not compile (a `@ts-expect-error` fixture). The same organization returns the
  same instance. A and B return distinct instances whose executors are bound to A and B. No module-level single instance
  remains (a census grep over the three instance modules finds no `let … | undefined`). Within one request, every call in
  `presetToUpdateOf`, `presetUpdateCandidateOf` and the save-preset route uses the store of the request's organization
  (web test, two mapped hosts, `TRUSTED_HOST_SOURCE=host`, fakes).
- **W6b-6 (library bound per organization; fake and Neon).** B holds 200 live presets, and A, holding 199, records one
  (recorded). A's next record is `PresetLibraryFullError`. B's count is unchanged at each step. A hidden preset counts
  toward its own organization's bound only.
- **W6b-7 (F-1, translation reads; fake and Neon).** A's versions and B's versions are planted with distinct minted ids and
  sequence numbers (D3 c), and B's maximum is higher than A's. Under A:
  - `readNewestVersionId` answers A's newest;
  - `readVersion(A's newest).isNewest` is true;
  - `listVersions` reports A's total and A's rows only;
  - `readTexts`, `readReviews` and `readVersion` of B's id answer `VERSION_NOT_FOUND`.

  A test organization with no versions gets the store's existing answer for an empty table (asserted against today's
  `onlyRow` behaviour: `unexpected-answer`). It never gets organization 2's version 1.
- **W6b-8 (draft without a row; Neon, following W1b's T-5).** A test organization A has a live administrator session.
  Immediately before each call, the test reads organization 2's current draft revision and organization 2's newest
  sequence number as owner. It passes **both** as the call's expectations:
  - `writeDraft`'s `expectedDraftRevision`;
  - `publish`'s `expectedDraftRevision` and `expectedSequenceNumber`;
  - `restoreToDraft`'s `expectedDraftRevision` and `expectedNewestSequenceNumber`.

  With both pinned, an unscoped `update translation_draft` would match organization 2's row. So the arm goes red under
  that sabotage (R6), and the QA report shows the sabotage run. Each call answers what today's code answers for "the
  draft did not move": `changed-meanwhile`. For each of them:
  - organization 2's draft row is byte-identical afterwards;
  - organization 2's newest version is the same;
  - no version and no audit row was written.

  `readDraft` under A answers today's `unexpected-answer`. All of this is recorded as an interim. P2's onboarding seeds a
  draft (backlog 343's pattern). W8a's F-1 re-run plants B's draft.
- **W6b-9 (error mapping unchanged per store; statements tests with a recording executor).** Each store maps each
  SQLSTATE exactly as it did before the wave. The proof is a table of driver-error fixtures (22012, 2201F, 23505 with
  each constraint name, 23514, 42501, 42P01, 08006, a non-`NeonDbError`). Each fixture goes through the pre-wave mapping
  (the expected column, written from today's source) and through the converted store over a recording executor that
  throws it. The two answers must be equal. Today's mappings [src]:
  - **Staff preset store:** 22012 → `not-recorded`; 42501/42P01 → `unavailable`; anything else → `database`
    (`neon-staff-preset-store.ts:346-353`).
  - **Translation store:**
    - `publish` maps 2201F → `changed-meanwhile`, and maps 23505 → `changed-meanwhile` when its constraint is the
      sequence key (now either `translation_versions_sequence_number_is_unique` or
      `translation_versions_organization_sequence_number_unique`, D3 d).
    - Any other failure is `unavailable` for 42501/42P01 and `database` otherwise. That includes 22012
      (`neon-translation-store.ts:243-250`, `:349-357`).
    - The translation store's `not-recorded` comes from `is_session_live = false` in the row, not from an error.
  - **Preset repository:** every failure → the repository error with a built cause.

  In addition:
  - no driver text survives in the error or its cause;
  - a write is sent exactly once whatever fails (`repeat: "never"`);
  - reads are repeated as today.
- **W6b-10 (statement rule; recording executor).** For every builder in Table A (property over its inputs, fast-check,
  seeded):
  - the statement's parameters include the executor's organization;
  - each tenant table named in its text has an `<alias>.organization_id = $n` (or, in an insert, an `organization_id`
    column) whose `$n` is that organization.

  A planted builder that omits one table's predicate fails the check. That proves the check can fail
  (`engineering-conventions.md`, *Three guards…*).
- **W6b-11 (isolation, D1).**
  - **Recording executor.** Every staff preset write hands the driver `{ isolationLevel: "ReadCommitted" }`, and every
    staff read hands it none. Every translation write, translation read and public preset read hands it none. Removing
    the option from any one staff write turns the test red.
  - **Neon.** A scoped transaction sent with `{ isolation: "ReadCommitted" }` reads
    `current_setting('transaction_isolation')` = `read committed` on `lemn_conf_m18_test`, quoted. This proves the option
    reaches the batch.
- **W6b-12 (I4, overlay; fake-backed unit tests of `createEffectiveMessagesLoader`).**
  - Two organizations whose newest versions share one version id get two different catalogues, each its own. A's request
    never fetches B's texts, and the reverse.
  - Fifty concurrent requests for A at a new version cause one `readTexts` for A.
  - An A store that throws starts A's back-off only. B's next request still reads B's store, and B's catalogue carries B's
    texts.
  - A's fallback line carries A's id and is throttled per organization and cause.
  - With no failure, Lemnaria's (one organization's) behaviour equals today's suite: the existing
    `effective-messages` tests pass with only the organization added to a fixture.
- **W6b-13 (I4, created rows).** A and B have different active books. Their rows are memoised and answered per
  organization, B's never for A's request, even when the two book version ids are equal (a planted collision). An A book
  read that fails leaves B's memo and B's back-off untouched. `readActiveCreatedRows` with an injected reader never touches
  `getPriceStores` (a test that mocks `@/lib/server/price-stores` to throw stays green).
- **W6b-14 (cache, D7; web tests, fakes, `TRUSTED_HOST_SOURCE=host`, hosts A and B mapped).**
  - `GET /api/presets?<room>` on host A lists A's presets only, and on host B only B's. Each found listing carries exactly
    `Cache-Control: public, max-age=60`, and the answer carries no `Vary`, `s-maxage` or `CDN-Cache-Control`.
  - On host A, an added `x-forwarded-host: <B>` and an added `x-lemnaria-organization: <B's id>` each leave the body
    byte-identical to the plain host-A answer.
  - `GET /api/presets/<A's published id>/image` on host B answers the unknown-id `404`, byte-identical in status, body
    and headers (`no-store`). The same request on host A answers the image with `public, max-age=60`.
  - With the source absent, both hosts list the fallback's presets, which is today's behaviour.
- **W6b-15 (backup, D8; fake directory, fake blob client, fake row sources).**
  - Organizations 3 and 30 are listed (the prefix trap) with rows, and the run writes one export under each
    organization's prefix. Each export holds that organization's rows only (count = planted, non-zero).
  - Rotation deletes only within the organization's own prefix: 31 aged files of organization 3 lose the surplus, and
    organization 30's files and every pre-M18 file under `backups/presets/` (a planted fixture) remain. No run lists that root.
  - One organization's export failure leaves the others exported and makes the run answer failure (`503`).
  - An empty list, or a failing list, answers failure, never `ok`.
  - The result carries a per-organization entry (status, pathname, row count).
  - The directory is injected and the filter is `{ kinds: EVERY, statuses: EVERY }` (parent §5.3). No host is read: the
    route test passes a request whose `Host` maps to B, and the run still covers every listed organization.
  - On Neon, the row source under A exports A's rows only, with B planted (W6b-1's backup walk).
- **W6b-16 (grants).**
  - The three `GRANT INSERT (organization_id)` statements of §8.2 are applied to `app_m18` on `lemn_conf_m18_test`. The
    exact read-back is quoted from the privilege test's `reached database "lemn_conf_m18_test" as role "app_m18"` line.
  - The privilege test, run as `app_m18`, asserts the exact new column sets: `presets` insert = the existing set (`0011`'s 11 columns plus `0032`'s `finish`, runbook l.1707) plus `organization_id`; the arm reads the number, this plan does not state it (R4) — see §8.4
    including `organization_id`; `preset_working_copies` = 4; `translation_versions` = 7. Nothing else is granted: no
    `UPDATE (organization_id)` and no table-wide `INSERT`.
  - It **plans every converted builder of Table A as the application role**, built by `statementsBuiltUnder(PROBE_ORGANIZATION, …)`. A missing grant fails as 42501 there.
  - With the grants not yet applied, those arms are red and not skipped (the runbook's step 3 negative control).
  - **Order:** the statements that insert audit rows (every staff preset write and translation write) are planned only
    once W5's `GRANT INSERT (organization_id) ON public.staff_audit_events` is applied to `app_m18`. Until then, that
    sub-arm skips and names W5's grant as the reason, and the W6b grant arms run.
- **W6b-17 (census).**
  - `tenant-store-census.test.ts` passes with the four W6b entries removed and `"W6b"` removed from the owner set.
  - `neon-preset-repository.ts`, `neon-staff-preset-store.ts`, `preset-row-source.ts` and `neon-translation-store.ts`
    import no raw opener.
- **W6b-18 (Lemnaria unchanged, M-1).**
  - The existing preset, staff-preset and translation suites pass with no assertion weakened. The only edits are an
    organization passed to a fixture, a store built from an executor, or a builder called through `statementsBuiltUnder`.
    The diff of each changed test file is reviewed for exactly that.
  - Step 1's order on organization 2's data equals the pre-wave order (`preset-order.test.ts` and the live order suite).
  - The e2e preset and translation flows run green against `lemn_conf_m18_dev` (coordinator-run at wave close).
  - No Romanian or Russian message key changes.

## 7. Risks

| # | Risk | Mitigation |
| --- | --- | --- |
| R1 | A staff write loses its explicit read committed in the conversion, so moves answer 40001 | D1 (a); W6b-11's recording arm and its Neon arm; the privilege-test arm of §8.2 per environment |
| R2 | The error mapping regresses silently (22012 read as `database`) | D6, W6b-9 |
| R3 | A future forwarded-host source makes the listing's organization depend on a header outside the URL | Recorded as a P2 prerequisite (D7). W6b-14 pins today's independence |
| R4 | A test org's move collides with organization 2's positions on the shared global index | W6b-3's precondition fails loudly. The new live files take the `exclusive` lock (§8.5) |
| R5 | Merge-time breakage in shared and co-edited files | §9 lists every co-edited line. Slice M runs after W4a–W6a merge, with its own QA |
| R6 | Phase 2 waits on three other waves | Phase 1 (presets, backup) is most of the work. D9's alternative is open to the coordinator |
| R7 | The fakes' seeding diverges from Neon (an organization auto-holding version 1) | D12. W6b-7's empty-organization arm runs on both |
| R8 | `privilege` arms edited beyond "append" collide with other waves' edits of the same file | §8.4 names each edited arm by test name. The coordinator applies or approves (§11, item 2) |

## 8. Slices, reading and shared-file lines

Slices run **sequentially in this worktree** (R2, one writer per tree). Two pairs could run in parallel only in separate
worktrees with coordinator merges: S1 ∥ S2, and S4b ∥ S5. Between S1 and S4a, `apps/web` does not type-check (the
constructors change first). Each persistence slice verifies `pnpm --filter @lemnaria/persistence` type-check plus its named
tests only. **Never the full persistence suite or the live `migrate.test.ts`** [coord]. `apps/web` must type-check at the
end of S4b, S5 and S7.

### 8.1 Slice table

| Slice | Phase | Items (≤ 5) | Production files | Reading |
| --- | --- | --- | --- | --- |
| **S1 Public presets** | 1 | (1) `preset-statements.ts` builders take `StatementScope`, Table A rows; (2) `NeonPresetRepository(executor)`, default repeat for `record` (D1); (3) `createNeonPresetRowSource(executor)`; (4) `FakePresetRepository(organizationId, tables?)` (D12); (5) contract and live: W6b-1 (public reads, backup walk), W6b-4 (record), W6b-6, W6b-10 for these builders | `preset-statements.ts`, `neon-preset-repository.ts`, `preset-row-source.ts`, `fake-preset-repository.ts` | This plan §4 D1, D2, D3, D12, D13, Table A; parent §5.2, §7 F-1, F-8, *The expand window*; ADR 0197 d7; ADR 0112 Amendment A d5; ADR 0186 d3, d10; ADR 0145; source: `scoped-executor.ts`, `repeat-policy.ts`, the thumbnail pilot (`neon-design-thumbnail-store.ts`, `design-thumbnail-statements.ts`, `fake-design-thumbnail-store.ts`, `tests/support/design-thumbnail-store-contract.ts`, `tests/support/recording-scoped-executor.ts`, `tests/support/test-organizations.ts`); `preset-order.test.ts`, `preset-library-bound*.test.ts`, `preset-row-source.statements.test.ts` |
| **S2 Staff presets** | 1 | (1) `staff-preset-statements.ts` on `StatementScope`, Table A rows, D10 actor; (2) `NeonStaffPresetStore(executor)`, `repeat: "never"` writes, reply indexes (D1); (3) the new failure-facts module and the 22012 mapping (D6); (4) `FakeStaffPresetStore({ organizationId, sessions, … })` per organization (D12); (5) contracts and live: W6b-1 (staff), W6b-2, W6b-3, W6b-4 (record-from-kitchen, bind), W6b-6, W6b-9, W6b-10 | `staff-preset-statements.ts`, `neon-staff-preset-store.ts`, `fake-staff-preset-store.ts`, `scoped-failure-facts.ts` (new) | This plan §4 D1, D2, D3, D6, D10, D12, Table A; parent §5.2, §7 F-1, F-8, *The expand window*, *Column grants*; ADR 0186 (d3, d10, d11), 0142 d1, 0145, 0146, 0197 d7; source: as S1, plus `neon-staff-audit-store.ts:225-255` (read only), `staff-kitchen-actions-statements.ts` (`sessionStatementInputOf`, read only), `staff-fixtures-for-tests.ts`, `tests/support/staff-preset-store-contract.ts`, `staff-preset-content-contract.ts`, `staff-kitchen-preset-contract.ts`, `staff-preset-live-world.ts`, `fake-staff-preset-world.ts` |
| **S4a Preset getters and public routes** | 1 | (1) `preset-repository-instance.ts` (new, per-organization map); (2) `getStaffPresetStore(organization)`; (3) delete the preset getter from `repository.ts` (D5); (4) `/api/presets` and `/api/presets/[id]/image` pass the resolved organization; (5) W6b-5 (getters), W6b-14 | `preset-repository-instance.ts` (new), `staff-preset-store-instance.ts`, `repository.ts` (deletion only), `app/api/presets/route.ts`, `app/api/presets/[id]/image/route.ts` | D5, D7; parent §5.3; ADR 0186, 0112 A d5; W1b's `rate-limit-store-instance.ts`; `design-route-organization.ts`, `organization/read-organization-or-refuse.ts`, `organization/request-organization.ts`; parent §7 W3 rulings (a), (b) and the Next 16.4.6 source check |
| **S4b Preset call sites** (declared excess: call sites, mini-review) | 1 | (1) the save-preset route passes its organization to both getters; (2) `presetToUpdateOf` and `presetUpdateCandidateOf` resolve the request organization themselves through `resolveRequestOrganization()`, which is request-context only and TTL-cached. So W6b makes **no edit** to W4a's `app/api/designs/[id]/route.ts`, `d/[id]/page.tsx` or `redirect-update-candidate.ts`. `liveBindingOf` and `judgeUpdateTarget` take `organization` from those callers and from the save-preset route; (3) the four staff modules pass the organization they already resolve for the limiter (verify per file). In `staff-preset-working-copy.ts`, **W4a edits one line** (`mintPrivateDesign` → `getRepository(organization).mint`) [coord]. W6b edits only the `getStaffPresetStore(…)` call lines there and does not reflow W4a's line. That keeps both edits line-disjoint and mergeable; (4) the §8.7 test-file lines for S4a/S4b; (5) W6b-5's request-level arm | `app/api/designs/[id]/preset/route.ts` (co-edited with W4a: preset getter lines only), `preset/preset-update-target.ts`, `preset/preset-update-candidate.ts`, `staff/staff-presets.ts`, `staff/staff-preset-writes.ts`, `staff/staff-preset-working-copy.ts`, `staff/staff-kitchen-preset.ts` | D5; parent §5.3, §6 amendment (co-edited lines); ADR 0186 d2, d7; the files themselves |
| **S5 Preset backup** | 1 | (1) `backupEveryOrganization` with injected directory and `rowSourceOf(organization)`; (2) the per-organization prefix with a trailing `/`, rotation per prefix, legacy files untouched (D8); (3) the per-organization result and the failure semantics; (4) the cron route wiring (`getOrganizationDirectory`, `createNeonPresetRowSource(openScopedExecutor(id))`); (5) W6b-15 | `backup-presets.ts`, `app/api/cron/backup-presets/route.ts` | D8; parent §5.3 *Jobs*, *Backup layout*; ADR 0012, 0013, 0197 d6; W1b's `prune-rate-limits.ts` and its route; `backup-designs.ts` (types; read only, W4a's) |
| **S3 Translation persistence** | 2 | (1) `translation-statements.ts` on `StatementScope`, Table A rows, D10 actor (byte-compared to W6a's merged builder); (2) `NeonTranslationStore(executor)`, `repeat: "never"` writes, both sequence constraint names (D3 d), D6 reader; (3) `FakeTranslationStore` per organization, seeding only on request (D12); (4) `appendTranslationVersionForTests(organization, …, sequenceNumber)`; (5) W6b-2 (translation), W6b-7, W6b-8, W6b-9, W6b-10, and D11's Lemnaria contract on Neon | `translation-statements.ts`, `neon-translation-store.ts`, `fake-translation-store.ts`, `append-translation-version-for-tests.ts` | D2, D3, D6, D9, D10, D11, D12, Table A; parent §7 F-1, *The expand window*; ADR 0188 (D1, S1, S9, R2, R6, *Final state*), 0151, 0146; source: `0034`, `0035`; W6a's merged `price-book-statements.ts` (read only); `tests/support/translation-store-contract.ts`, `neon-translation-store.statements.test.ts:125-317` |
| **S6 Translation caches and stores** | 2 | (1) `getTranslationStore(organization)` (D5, ADR 0188 D1 comment kept); (2) `effective-messages.ts` per-organization state, `loadEffectiveMessages(organization, locale)` (D4); (3) `translation-created-rows.ts` per-organization memo and injected reader (D4 c); (4) W6b-12; (5) W6b-13 | `translations/translation-stores.ts`, `translations/effective-messages.ts`, `translations/translation-created-rows.ts` | D4, D5, D9; parent §5.3 *Caches (I4)*; ADR 0188 D3, R2, R6, *Final state*; ADR 0187 d3 (the 250 ms figure); W6a's merged `price-stores.ts` (read only) |
| **S7 Translation call sites** (declared excess: threading through four foreign call chains, mini-review) | 2 | (1) `translation-handlers.ts` resolves once per request and passes the organization to the store, created rows and messages; (2) `i18n/request.ts` passes the request's organization; (3) S7 threads the organization through the four foreign call chains under D9's constraints (digest: the job loop's organization; account mail: captured before `after()`; contact: the route's; price dashboard: the request's); (4) the panel-read and mail-preview modules if they call a store (verify); (5) M-1 rerun of the translation web suites | `translations/translation-handlers.ts`, `i18n/request.ts`, plus the call chains in `contact/contact-production-ports.ts`, `mail/staff-change-digest.ts` (and its job's call), `account/queue-account-mail.ts` and `price-dashboard/romanian-cabinet-names.ts` (and their callers as merged) | D9; parent §5.3 (*Jobs never resolve by host*); the four files as merged from W4b, W5 and W6a |
| **S8 Shared files** | after S3 | (1) the grants runbook section (§8.2); (2) privilege-test arms (§8.4); (3) census removal (§8.3); (4) live-census entries (§8.5); (5) `index.ts` appends, if any (§8.6) | none (docs and tests only) | parent §7 *Column grants*, §5.4 step 1b; runbook sections for `0011`, `0031`–`0035` and `0036`; `application-role-privileges.test.ts`; `tenant-store-census.test.ts`; `live-suite-census.test.ts` |
| **M Merge slice** | after W6a merges | §9's merge tasks | as listed in §9 | §9; the merged diffs of W4a–W6a for the co-edited files |

**QA reading.**
- This plan: §2 *Must not happen*, §4 (D1–D13, Table A), §6.
- Parent plan: §5.2 (the statement rule), §5.4 step 1b, §7 (*W4a…W6b* F-1, F-2, F-8, *Column grants*, *The expand window*)
  and §8 (W4–W6).
- ADRs: 0197 (d2, d6, d7, d10), 0151, 0006.
- `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes* and *Three guards that look thorough and
  cannot fail*.
- Source: Table A's files and `scoped-executor.ts`.
- **Live files QA may run** (and only these):
  - `neon-preset-order.live.test.ts`, `neon-preset-order.adversarial.live.test.ts`;
  - `neon-preset-library-bound.live.test.ts`, `neon-preset-library-bound.adversarial.live.test.ts`;
  - `neon-staff-preset-store.live.test.ts`, `neon-staff-preset-store.live-content-migration.test.ts`;
  - `qa-m13-w1b-neon-staff-preset-store.live.test.ts`, `neon-staff-preset-delete.live.test.ts`;
  - `neon-translation-store.live.test.ts`;
  - the new files of §8.5;
  - `application-role-privileges.test.ts` as `app_m18`.

**Logic reviewer reading.**
- This plan: §3, §4, §6.
- ADRs: 0197; 0112 Amendment A; 0186 (d3, d10, d11); 0188 (D1, S9, R2, R6, *Final state*); 0142 d1; 0145; 0146.
- Parent plan: §5.2, §5.3, §7 (the W6b criteria).
- The diff.

**Clean-code reviewer reading.**
- `best-practices/engineering-conventions.md`.
- This plan §4 D5, D6.
- The diff.

**Security reviewer (added for W6b-14 and the actor).**
- This plan: D7, D10, W6b-2, W6b-14.
- ADRs: 0197 (d6, d7); 0155.
- Parent plan: §7 W3 rulings and the Next 16.4.6 source check.

### 8.2 Grants (runbook section, appended; owner-run step 1b of parent §5.4)

New section `## For M18 wave W6b: the presets and translations organization column (added 2026-12-12)`, appended before
`## Why step 5 names the application role`. Its content:

- **Pre-check.** The `0036` section's column-level `PUBLIC` check, run on each of the three tables. Expect no rows.
- **Isolation read (D1, R1).** A new privilege-test arm, *"runs a scoped transaction at read committed as the
  application role"*. It sends `current_setting('transaction_isolation')` through `openScopedExecutor(…).queryOne(…,
  { isolation: "ReadCommitted" })`, W6b-11's Neon probe. The owner already runs that file as the application role in
  each environment (steps 5–7). Expect `read committed`. Anything else is a stop-and-report.
- **Step 4 statements** (preview first, then production, as the migration role; on M18's databases with `app_m18` in
  place of `app_designs`):

  ```sql
  GRANT INSERT (organization_id) ON TABLE public.presets TO app_designs;
  GRANT INSERT (organization_id) ON TABLE public.preset_working_copies TO app_designs;
  GRANT INSERT (organization_id) ON TABLE public.translation_versions TO app_designs;
  ```

  Never: `UPDATE (organization_id)`, table-wide `INSERT`, `WITH GRANT OPTION`, anything to `PUBLIC`. No `SELECT
  (organization_id)` is needed. `presets`, `preset_working_copies`, `translation_versions` and `translation_draft` hold
  table-level `SELECT` [src: runbook `0011` step 4, `0033` and `0034`/`0035` grants; parent §7 *Column grants*].
  `translation_draft` takes no `INSERT`. `staff_audit_events`' `INSERT (organization_id)` is W5's.
- **On `lemn_conf_m18_test`** the wave applies the same three statements with `app_m18` (idempotent, add-only) [coord],
  through the coordinator's owner helper,
  `/private/tmp/claude-501/s/867538150314/scratchpad/withm18.sh owner <cmd>` (`app <cmd>` for the privilege test as
  `app_m18`) [coord, 2026-12-12]. It sits outside the repository, and its values are never printed or quoted.

### 8.3 `tenant-store-census.test.ts` (removal, in scope)

Delete lines 81–87 (the `...owedTo("W6b", …)` block of four files), and delete `"W6b",` from the owner list at line 154.
No other line changes.

### 8.4 `application-role-privileges.test.ts`: appended arms, and edits that are **not** appends

**Appended** (new `guardedTest`s):
- "holds insert of organization_id on public.presets, public.preset_working_copies and public.translation_versions,
  and no update of it, once the W6b grants are issued";
- "can have every converted preset, staff preset and translation statement planned under one organization as the
  application role" (W6b-16).

**Edits beyond append that compilation or the new grants force** (approved by the coordinator 2026-12-12, §11 item 2):
- (a) `deleteStatementUnderProbe` (~l.503) and `staffPresetStatementsUnderProbe` (~l.590 onward): these build with
  `recordedStatement` and must build through `statementsBuiltUnder(PROBE_ORGANIZATION, …)`.
- (b) The translation arm "can have the translation store's statements planned, and the export's translation reads run,
  once the tables exist" (~l.2059): its builder calls get the same change.
- (c) The repository's preset statements wherever the file calls `insertUnlessHeldStatement` or `select…Statement` with
  `recordedStatement` (implementer lists the lines).
- (d) The `presets` arm "effectively holds select on public.presets, insert on exactly eleven named columns …" (~l.1613):
  the listed set gains `organization_id`. It is today's set (`0011`'s eleven plus `0032`'s `finish`, so likely thirteen with it [inf: count it from the arm]), and the test name changes with it.
- (e) The column-spec entries `insertable` for `public.translation_versions` (~l.941) and `public.preset_working_copies`
  (~l.1114) gain `organization_id`. So does the arm "holds exactly select and insert of design_id, preset_id and
  created_by_account_id on public.preset_working_copies …" (~l.2496), whose name changes with it.

### 8.5 `live-suite-census.test.ts` (appended entries; names provisional, the implementer confirms)

- `neon-preset-repository.cross-organization.live.test.ts`: `lock: "shared"`. Reason: "writes presets under two
  organizations it creates (ids from 3), at null positions only, deletes them by the ids it made and removes the
  organizations, asserts no whole-table figure and needs the schema intact (M18 wave W6b)".
- `neon-staff-preset-store.cross-organization.live.test.ts`: `lock: "exclusive"`. Reason: "moves and deletes renumber
  positions 1..n under the still-global `presets_sort_position_unique` until `0050`, so no other file may write a
  positioned preset while it runs; writes presets, accounts, sessions, audit rows and bindings under two organizations it
  creates (ids from 3), deletes them by the ids it made and removes the organizations (M18 wave W6b)".
- `neon-translation-store.cross-organization.live.test.ts`: `lock: "exclusive"`. Reason: "plants translation versions at
  sequence numbers it chooses under two organizations it creates (ids from 3) and reads organization 2's draft and newest
  version to assert they are unchanged, so no publish may run meanwhile; deletes the versions, sessions, accounts and
  audit rows it planted by their ids, as the owner, before it removes the organizations (M18 wave W6b)".
  - Append-only binds the application role, not the owner credential, and ADR 0151 lets a test delete its own rows.
  - **No planted row of any table may outlive its test organization.** A row whose `organization_id` names a removed
    organization would fail `0051`'s foreign-key validation on `lemn_conf_m18_test` (W8a).
  - This holds for every new live file here, and QA checks it with an owner count after each file:
    `where organization_id >= 3` and not in a live organization equals 0.
- `scoped-executor-isolation-level.live.test.ts` (W6b-11): `lock: "shared"`. Reason: "reads the transaction isolation
  level inside one scoped transaction under an organization it creates (ids from 3); writes nothing else (M18 wave W6b)".

Existing entries keep their lock modes and text.

### 8.6 `packages/persistence/src/index.ts` (appends only)

None expected. The constructors change shape, and the exports stay the same names. If S1–S3 add a shared fake tables
class used by `apps/web` tests, the appended lines are exactly
`export { FakePresetTables } from "./fake-preset-repository.js";`,
`export { FakeStaffPresetTables } from "./fake-staff-preset-store.js";` and
`export { FakeTranslationTables } from "./fake-translation-store.js";`. Each is added only if a web test imports it.

### 8.7 `apps/web` `tests/support/**` (coordinator-owned): edits forced by D12 (approved 2026-12-12, §11 item 2)

The fakes' constructors gain a required organization. These calls change (one line each):
- `tests/support/staff-preset-world.ts:42`;
- `tests/support/translation-world.ts:43`;
- `tests/support/preset-exemption-world.ts:56`, `:121`.

Outside support, the wave's own test edits are:
- `tests/app/api/designs/preset-update.adversarial.test.ts:102`, `:939`;
- `tests/app/api/designs/qa-l3a1-preset-authoring-gate.adversarial.test.ts:80`;
- `tests/app/api/designs/preset-save-route.test.ts:92`;
- `tests/app/api/staff/staff-presets-image-route.test.ts:66`;
- `tests/lib/server/translations/translation-restore-property.test.ts:104`;
- `tests/lib/server/translations/created-rows-panel.test.ts:87`;
- `tests/translations/panel-copy.test.ts:129`.

Getter mocks (`vi.mock` of the instance modules) keep working: an extra argument is ignored.

**Who makes these edits:**
- persistence test fixtures and contracts: S1, S2 and S3, each for its own store;
- the web test-file lines above: S4a and S4b (presets) and S6 (translations);
- the `tests/support/**` lines: S8, as coordinator-approved edits (§11 item 2).

`apps/web` `vitest.setup*`: no change.

## 9. Merge slice M (after W4a, W4b, W5 and W6a are merged; W6b merges last)

1. `repository.ts`: the preset getter lines are absent in the merged file (D5). Falsifiable:
   `rtk proxy grep -n "Preset" apps/web/src/lib/server/repository.ts` prints nothing.
2. `app/api/designs/[id]/preset/route.ts` and `staff/staff-preset-working-copy.ts`: W4a's lines and W6b's preset lines both
   stand. Type-check passes, and W6b-5's request arm passes.
3. Backup layout: `backups/organizations/<id>/presets/` matches W4a's merged `backups/organizations/<id>/designs/`. W6b-15 re-run.
4. `neon-translation-store.statements.test.ts`: the actor comparison is against W6a's converted `writeDraftStatement`
   built under a scope. It fails if the texts differ (D10).
5. `translation-created-rows.ts`'s default reader calls the merged `getPriceStores(organization)`, and that is its only
   reference to W6a's file.
6. If W5 or W6a added an executor-failure reader, fold D6's module into one, with W6b-9 unchanged.
7. The four foreign `loadEffectiveMessages` call chains (S7, Phase 2).
8. `tenant-store-census.test.ts`: the owner set after all five waves is `[PLATFORM]` only (or what W8 still owns). The
   coordinator resolves the list from five removals.

## 10. Which tests are fake-only and which are live

| Test | Runs on | Needs `0047` |
| --- | --- | --- |
| Statements tests (recording executor): W6b-9, W6b-10, the D10 comparison | no database | no |
| Fake contracts: W6b-1, -2, -4, -6, -7 (and the empty-organization arm) | fake | no |
| `effective-messages`, created rows, backup, routes: W6b-12 to W6b-15 | fakes (web) | no |
| Neon contracts: W6b-1, -2 (staff and `writeDraft`), -3, -4, -6, -7, -8, D11's Lemnaria contract, W6b-15's walk | `lemn_conf_m18_test`, owner credential, no policy | yes (applied [coord]) |
| W6b-11 isolation probe | `lemn_conf_m18_test` | no (but runs there) |
| W6b-16 privilege arms | `lemn_conf_m18_test` as `app_m18`, after §8.2 is applied | yes |
| Deferred to W8a: F-1 with B's draft, F-7 (positions and sequences restart per organization; the seed id in A and B) | — | `0050` |

## 11. Open questions for the coordinator (each blocks the claim named)

1. ~~**Isolation (D1 vs ADR 0142 d1).**~~ **Settled 2026-12-12 by the coordinator** (`8dd28173`): the executor takes
   `{ isolation }`, and the staff preset store keeps `ReadCommitted` through it (D1).
2. ~~**Shared-file edits that are not appends.**~~ **Approved 2026-12-12 by the coordinator.** S8 (and S1–S3 for their
   own fixtures) make the edits named in §8.4 (a–e) and §8.7 and list them in the slice report.
3. ~~**Phase 2 sequencing (D9).**~~ **Ruled 2026-12-12 by the coordinator: option A.** Translations wait until W4b, W5
   and W6a are merged, with no bridge. W6b threads the organization through their callers itself (S7). `overlayOrganization`
   is named for M20's later switch (D4).
4. ~~**The actor text (D10).**~~ **Settled 2026-12-12 by the coordinator.** Corrected the same day: today's actor text stays, and
   W4b's clause `and s.organization_id = ${org}::bigint and a.organization_id = ${org}::bigint` is appended after the
   liveness terminator (D10). The shared note is corrected. Still with the coordinator: whether W6a's price-book live contract makes
   D11's organization-2 choice.
5. ~~**The owner helper.**~~ **Settled 2026-12-12 by the coordinator.** `/private/tmp/claude-501/s/867538150314/scratchpad/withm18.sh
   owner|app <cmd>`. It lives outside the repository, and its values are never printed (§8.2).

## 12. Verification and close

- Per slice: its named tests and the persistence type-check (S1–S3), or the web type-check (S4b onward).
- At wave close, coordinator-run:
  - the named live files of §8.1's QA line;
  - `apps/web` vitest for the touched directories;
  - `pnpm format:check` whole-tree;
  - the e2e preset and translation specs against `lemn_conf_m18_dev`.
- Not run: the full persistence suite and `migrate.test.ts`, which belong to the coordinator [coord].
- ADR work owed at close (scribe):
  - dated amendments to 0112, 0186 (d3, d10: per organization) and 0188 (one overlay and one draft per organization; D1's
    module scope kept);
  - a dated note on 0142 d1: the explicit level survives under the executor's `isolation` option (D1).

## 13. Close record (2026-12-14)

Every claim below was run in this worktree on 2026-12-14 and its result line is quoted [src].

- **Slices.** S1, S2, S4a, S4b, S5 (presets) and S3, S6, S7 (translations) are committed, with QA, the logic and
  clean-code full rounds (the S7 mini-review inside the logic round) and their fix rounds. Foundation merged in twice
  (`0e9bda56`, `47e543fe`).
- **Gates.** `pnpm format:check`: "All matched files use Prettier code style!". apps/web and persistence `tsc --noEmit`:
  exit 0. apps/web vitest, whole: `Test Files 1597 passed (1597)`, `Tests 39101 passed | 2 skipped (39103)`. W6b's
  persistence non-live files with both censuses: `Test Files 35 passed (35)`, `Tests 1940 passed (1940)`. Privilege test
  as `app_m18` on `lemn_conf_m18_test`: `Tests 100 passed (100)`. W6b live files, shared lock: `Tests 27 passed (27)`;
  exclusive lock: `Tests 261 passed (261)`.
- **Grant applied** on `lemn_conf_m18_test` only: `GRANT INSERT (organization_id) ON TABLE public.translation_versions TO
  app_m18` (runbook section *the translations' organization column*). Preview and production are the owner's (§5.4 step
  1b).
- **Leftover rows.** Five organization-2 presets left by an earlier crashed staff-preset run were deleted by id, as the
  owner, with the owner's approval (5 rows). After the runs: 0 presets, 0 organizations from 3, 0 translation versions
  outside organization 2. Eleven `preset_working_copies` rows of organization 2 (orphans, created 2026-12-11 to
  2026-12-13, before this run) remain and were not touched.
- **Not done here.** The e2e preset and translation specs on `lemn_conf_m18_dev` (coordinator). The live W6b-8 sabotage
  run (it would write organization 2's draft; unit-level substitutes are in the QA files). The ADR amendments of §12
  (scribe).


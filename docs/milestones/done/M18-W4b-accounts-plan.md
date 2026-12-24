# M18 W4b — Accounts: wave plan

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

**Status:** Planned, 2026-12-12. Branch `claude/m18-w4b-accounts-7ebeb8`, at `2e4bdf61` (merge of
`m18-multi-tenant-foundation` carrying the expands commit `4cf9edf7` and the executor `isRetry` commit `d21339a9`).
**Parent:** [M18 plan](M18-multi-tenant-foundation.md) §6 (W4b row and the 2026-12-12 parallel amendment), §7
(*W3* "W4b note (logic S2)", *W4a, W4b, W5, W6a, W6b* F-1, F-2, F-4, F-8, *Column grants*, *The expand window*), §8
W4–W6. **Tier:** Full + mini-review, security reviewer added (auth, sessions, customer data).

**Evidence tiers.** **[src]** read in this branch's source at `2e4bdf61`; **[doc]** quoted from a document named
beside it; **[inf]** inference, with what would falsify it.

---

## 1. Goal

Move the four account-family stores onto the scoped executor so that every account, session, e-mail token and
account-kitchen statement names its organization, and so that an account in organization B is invisible from
organization A at every entry point. This closes the application-scoping half of backlog 388's second gate. That gate
says no second reachable organization while accounts are global [doc: M18 §7 W1b status, "security F2"].

## 2. Scope and non-goals

**In scope:**
- `NeonAccountStore`, the e-mail change module, `NeonSessionStore`, `NeonAccountKitchenStore` and
  `NeonSentMarkStore` move onto `ScopedExecutor<NeonStatement>`. `NeonSentMarkStore` is the second class in
  `neon-account-kitchen-store.ts:424`; the census entry for that file cannot be removed while it still opens a
  connection [src].
- The notes statement converts, with its fakes, contracts, getters and call sites.
- The executor's abort-signal gap (§3, fact E2).
- The tenant-store census: W4b's entries are removed, and a check is added for stores that take a
  `NeonQueryFunction` parameter.
- The `accounts` `INSERT (organization_id)` grant: an owner-run runbook section, plus the privilege test planning the
  converted statements as the application role.
- ADR 0187's 2026-12-12 amendment: "d5's staff exemption becomes 'only on their own organization's hosts' in W4b"
  [doc: ADR 0187, Amendment 2026-12-12].

**Non-goals:**
- **No migration.** `0044` is landed and applied to `lemn_conf_m18_test` by the coordinator [doc: commit `4cf9edf7`
  message; src: `0044_accounts_keys_expand.sql`].
- **No F-3.** The same e-mail in two organizations is W8a, after `0048`.
- **No policy and no RLS.** Those are W8b.
- **No per-call isolation option on the executor** (§3, fact E3).
- No change to `session-cookie.ts`. Cookies stay host-only `__Host-` [src: `session-cookie.ts:16`; doc: ADR 0197 d6].

## 3. Facts this plan rests on

**Coordinator facts, verified:**
- **F-a.** `0044` creates two **unique indexes, not constraints** [src]:
  - `accounts_organization_email_normal_form_unique` on `(organization_id, email_normal_form)`;
  - `accounts_organization_id_unique` on `(organization_id, id)`.

  Beside them stay the old `accounts_email_normal_form_is_unique` and the `id` primary key.
- **F-b.** `neon-account-email-change.ts` takes `type ApplicationSql = NeonQueryFunction<false, false>` and opens
  nothing (`:1`, `:27`) [src]. So W3's raw-opener census cannot see it.
- **F-c.** Grants [src: runbook `:627-638`]:
  - `account_sessions` INSERT is **table-level** (`GRANT SELECT, INSERT ON TABLE public.account_sessions`).
  - `account_email_tokens` INSERT is table-level too. Its later `GRANT INSERT (new_email, new_email_normal_form)` at
    `:862` adds nothing to it.
  - `accounts` INSERT is **by column**, on exactly eight columns: `id, email, email_normal_form, password_hash, locale,
    phone, phone_normal_form, privacy_notice_version`.

  So `accounts` is the only W4b table that needs a column grant.
- **F-d.** No W4b statement contains `do update`. The only conflict clauses are [src: grep `on conflict`]:
  - targetless `on conflict do nothing` (`neon-account-store.ts:269`);
  - `on conflict (token_hash) do nothing` (`neon-account-store.ts:341`, `neon-account-email-change.ts:84`,
    `neon-session-store.ts:68`);
  - `on conflict (id) do nothing` (`neon-account-kitchen-store.ts:276`).

  Every target is a server-generated random key, which stays global (ADR 0197 d10).
- **F-e.** The persistence `tests/support/` files are **not** on the coordinator's shared list. The list is
  persistence `index.ts`, the privilege test, the grants runbook, the two censuses, and web `vitest.setup` and
  `tests/support` [doc: M18 §6 amendment 2026-12-12].

**Executor gaps:**
- **E1. `isRetry` is landed.**
  - `StatementScope` has a read-only `isRetry` getter, set from the `Attempt`.
  - `sendRepeatedUnder` passes the `Attempt`, and `never` sends `{ isRetry: false }`.
  - Commit `d21339a9`, agreed with W4a ("hunks agreed byte-for-byte") [src; doc: commit message]. W4b-1 only re-checks
    it.
- **E2. There is no abort signal (new; the coordinator did not list it).**
  - `findLiveWithoutRetry` sends `sql.query(text, params, { fetchOptions: { signal } })` (`neon-session-store.ts:149`),
    as ADR 0187 d3 requires [src].
  - `ScopedDriver.transaction(statements)` takes no options [src: `scoped-executor.ts`], so a plain conversion would
    silently drop the abort.
  - The driver's `transaction(queries, opts)` accepts `fetchOptions` [doc: `@neondatabase/serverless@1.1.0`
    `index.d.ts:878`, "the same options … `arrayMode` `fullResults` and `fetchOptions` -- plus the transaction
    options"].
  - **Fix:** `ExecutionOptions.signal?: AbortSignal`, passed as `fetchOptions: { signal }` by `openScopedExecutor`.
  - The coordinator agrees the hunk with W4a, because `scoped-executor.ts` is touched by both waves.
- **E3. Isolation.**
  - **The facts.** Five W4b transactions pass `{ isolationLevel: "ReadCommitted" }` [src]:
    - `completeReset` (`neon-account-store.ts:552`);
    - `changePassword` (`:675`);
    - `confirmEmailChange` (`neon-account-email-change.ts:275`);
    - `revertEmailChange` (`:464`);
    - `markAndRevoke` (`neon-account-kitchen-store.ts:412`).

    Each says the level is load-bearing. A later statement must take a **fresh snapshot after an earlier statement
    waited on a row lock** (the comments at `:452-464`, `:116-122`, `:332-341`, `:378-386`) [src]. The driver sends
    `Neon-Batch-Isolation-Level` only when `isolationLevel` is given (`index.mjs`: `B!==void 0&&(fe["Neon-Batch-Isolation-Level"]=B)`)
    [src]. Without it the batch runs at the server default.
  - **The verdict per transaction [inf].** All five are safe **only if** `transaction_isolation` is `read committed`
    for the application role on every database.
    - PostgreSQL's default is read committed, unless a database or role sets `default_transaction_isolation`.
    - Under RepeatableRead each of the five would break: its snapshot would be taken at the executor's `set_config`,
      before the lock wait. That reopens the race the comments describe, or turns the updates into 40001.
    - **Falsified by** W4b-3's live read, or by an owner query finding an override.
    - If it fails, the wave stops and returns to planning; per the coordinator, it does **not** add a per-call option.
    - Optional for the coordinator, not built here: pinning RC once in `openScopedExecutor` is a one-line, stronger
      guarantee.
  - The read-only transactions and the one-statement methods do not depend on the level [inf].
- **E4. The unique-violation matcher.**
  - `isAddressTakenViolation` reads a `NeonDbError` and matches only `accounts_email_normal_form_is_unique`
    (`neon-account-email-change.ts:32-34, 300-310`) [src].
  - Under the executor, the failure arrives as `ScopedExecutorError`, with `constraint` (identifier-shaped) and a
    `ReducedCause` code [src: `scoped-executor.ts`, `failureFrom`].
  - After `0048` drops the old constraint, a same-organization collision reports the 0044 index's name.
    - PostgreSQL reports an index name in the constraint field for a unique-index violation [inf]. The live check of
      that name is possible only in W8a, so it is deferred there.
    - During the expand window the old constraint fires first [inf: index order by OID].
  - So the matcher must accept **both names**, or confirm and revert answer a store failure instead of `invalid` from
    W8a on.

**Cross-wave facts that shape the slices:**
- **X1. Eight statements tests copy the session liveness clause.** These persistence test files build
  `new NeonSessionStore(url).findLive(...)` and compare `findLive`'s text from `from account_sessions s` up to the
  terminator `interval '1 second') > now()` word for word against their own store's copy [src]:
  - `neon-catalogue-availability-store`, `neon-kitchen-change-store`, `neon-kitchen-defaults-store`,
    `neon-price-book-store`, `neon-staff-audit-store`, `neon-staff-kitchen-actions-store`, `neon-staff-preset-store`
    and `neon-translation-store`, each as `*.statements.test.ts`.
  - `neon-staff-audit-store` instead slices to `" returning id"`, or to the end.

  `qa-l3-s3-statements-on-postgres.adversarial.test.ts` overwrites the store's private `sql` with `Object.assign`. All
  nine belong to W5, W6a or W6b, which merge **after** W4b [doc: §6 amendment, merge order W4a, W4b, W5, W6a, W6b].
- **X2. Twenty-seven files construct the account-family fakes** [src: grep]. Among them:
  - in web `tests/support`: `account-world.ts`, `preset-author-world.ts`, `sent-mark-store-fake.ts`;
  - in other waves' persistence tests: `fake-staff-audit-store.test.ts`, `fake-staff-kitchen-actions-store.test.ts`,
    `qa-l3-s3-contract-parity…`, `qa-l3-s5…`, `qa-m13-w2c…`, `qa-x2…`, `support/fake-dashboard-world.ts` and
    `support/fake-staff-preset-world.ts`;
  - one production file: `apps/web/src/lib/server/price-book-test-seed.ts:49`.
- **X3. Web files that sit in other waves' areas** [src]. Each gets a minimal edit (pass or resolve the organization).
  The coordinator sequences them at merge.

  | File | Owning wave |
  | --- | --- |
  | `contact/contact-production-ports.ts` | W5 |
  | `app/api/contact-submissions/route.ts` | W5 |
  | `staff/staff-admission.ts` | W5/W6 |
  | `translations/translation-handlers.ts` | W6b |
  | `price-book-test-seed.ts` | W6a |
  | `preset/preset-authoring-policy.ts` | W6b |
  | `app/api/designs/[id]/route.ts` | W4a |
  | `account/design-reader.ts`, `account/design-owner.ts` | W4a's callers |

## 4. Rulings the coordinator must give before dispatch

| # | Ruling asked | Recommendation |
| --- | --- | --- |
| **C-1** | Where the organization goes in the session liveness clause (X1) | **Placement:** directly after the terminator: `… interval '1 second') > now() and s.organization_id = ${org}::bigint and a.organization_id = ${org}::bigint`. This applies to `findLive`, `findLiveWithoutRetry` and `touch`. W5, W6a and W6b put the same tail immediately after the same terminator in every copy, before any `a.role` clause. The seven comparisons sliced at the terminator then stay equal in W4b's branch. **The nine X1 files still change, because their reference breaks.** Each captures `findLive` as a lone statement through the mocked driver (`loneStatement()`; `queryDriver.transactions` empty) [src: e.g. `neon-price-book-store.statements.test.ts:413-425`]. Over the executor, `findLive` sends a transaction with `set_config` first. S2 therefore exports the liveness builder from `session-statements.ts`, and each file takes its reference through `statementsBuiltUnder(org, …)`. S2 checks that `recordedStatement`'s `?` rendering and each file's `normalised(…)` give the same text over the compared span. In `neon-staff-audit-store.statements.test.ts` S2 also ends the helper at the same terminator, and S2 rebuilds `qa-l3-s3` on an executor over its transaction client. Relay C-1 to W5, W6a and W6b now. |
| **C-2** | Abort signal in the executor (E2) | Agree the `scoped-executor.ts` hunk with W4a, as was done for `isRetry`. |
| **C-3** | Fakes require an organization (X2) | Required, positional, as in `FakeRateLimitStore` [src]. This permits S1a, S2 and S3 to change the fake-construction lines in X2's files. Each such line is listed in the slice report. The web `account-world.ts` call lines are **modified**, not appended; that needs the coordinator's leave. |
| **C-4** | Modifying coordinator-owned files (beyond appending) | (a) `tenant-store-census.test.ts`: delete the `owedTo("W4b", …)` block and drop `"W4b"` from the owners assertion. W4a's merge edits the same line. (b) `application-role-privileges.test.ts:2169`: plan `exportedKitchenNotesStatement` through `statementsBuiltUnder` instead of `recordedStatement`. (c) `account-world.ts`: the `create…Stores(…)` call lines. Everything else is appended. |
| **C-5** | Funnels serving only other waves' callers (X3, §6) | **PD-2:** `readSignedInPage`, `admitStaff`/`admitStaffWithoutKeepAlive` and `readSessionFailingClosed` resolve the organization themselves through `resolveRequestOrganization()`. That is the route or page entry point ADR 0197 d6 names. This spares 11 staff callers and 6 pages in other waves. A second resolution in a request asks the same host through the same host-keyed cache, so it answers the same organization in P1 [inf: falsified only by an `organization_domains` write mid-request, which no P1 path makes]. The owning waves may later thread their own organization in. The scribe records PD-2 at close. |

### Record of C-5 (PD-2), 2026-12-13

*Dated record; the table above is not edited.* [coord = the M18 coordinator's relayed ruling; the scribe did not
re-read the call sites.]

- **Ruling (coordinator, 2026-12-12) [coord].** `readSignedInPage`, `admitStaff`/`admitStaffWithoutKeepAlive` and
  `readSessionFailingClosed` resolve the organization themselves, through `resolveRequestOrganization()` or
  `readRouteOrganization`.
- **Why [coord].** These funnels serve only other waves' callers. Resolving inside them spares 11 staff routes and
  6 pages.
- **Cost [coord].** A request may resolve twice. Both resolutions read the host-keyed directory, so they agree in P1.
  On divergence the second read finds no session, which gives **less** access, not more.
- **Also recorded [coord].** `design-reader` and `design-owner` take the organization from their callers, and every
  design route resolves before it reads a credential. This is the "from callers" branch of the § 6 † row, not PD-2.
- **Where it is also recorded.** `docs/best-practices/documentation.md` names no rule that sends such a ruling to an
  ADR in place of the plan, so it is recorded here. [ADR 0197](../../decisions/0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
  d6 already requires each route or page to call the resolver itself; PD-2 is an application of it, so no ADR 0197
  note was added.

## 5. Statement inventory

`org` means `<alias>.organization_id = ${organizationId}::bigint`, with the id taken from `scope.organizationId`.
**FLAG** marks a predicate that today reads the whole table.

### 5.1 Account store (`neon-account-store.ts`)

| # | Method | Tables (aliases) | Where `organization_id` goes | Flags / notes |
| --- | --- | --- | --- | --- |
| A1 | `findByNormalForm` | `accounts a` | `where` | **Security gate:** sign-in, register, reset request |
| A2 | `findById` | `accounts a` | `where` | Translation directory, contact fill |
| A3 | `findProfile` | `accounts a` | `where` | |
| A4 | `updateProfile` | update `accounts` | `where` | |
| A5 | `fillProfileBlanks` | update `accounts` | `where` | ADR 0179's one statement |
| A6 | `findByLiveToken` | `account_email_tokens t` ⋈ `accounts a`; sub-select `newer` | `t`, `a`, `newer` | **Security gate:** token lookups |
| A7 | `createUnverified` | `reservation` CTE over `account_email_tokens r`; insert `accounts`; `holder` ×2; final select over `accounts` | `r`; **insert column list** (needs `INSERT (organization_id)`); both `holder`; final select | **FLAG** both `not exists holder` (per-organization e-mail). Targetless `on conflict do nothing` is unchanged: in the window the old global key arbitrates, so a reused e-mail reads `address-taken` (accepted, §7 *expand window*) |
| A8 | `replaceUnverifiedRegistration` | update `accounts` by `email_normal_form` | `where` | **FLAG** whole-table update by e-mail. Unscoped, A could overwrite B's unverified password hash (a cross-organization takeover) |
| A9 | `issueToken` | insert `account_email_tokens` from `accounts a` `for share`; `union` over `account_email_tokens` | insert list; `a`; the union arm | `on conflict (token_hash)`: global key, stays |
| A10 | `confirmEmail` | `locked` (`accounts`); `consumed` (tokens `t`); `newer`; `superseded` (tokens `s`); update `accounts`; retry arm `t` ⋈ `a` | all six references; the retry arm on both tables | Retry arm: build with `isRetry: true` |
| A11 | `completeReset` (tx, 2) | s1: tokens `t`, exists `accounts a`, `newer`, tokens `s`, update `accounts`, retry arm `t` ⋈ `a`; s2: update `account_sessions`, sub-select tokens `t` | every reference | RC load-bearing (E3) |
| A12 | `replacePasswordHash` | update `accounts`; retry arm `accounts` | both | |
| A13 | `changePassword` (tx, 3) | s1: update `accounts` + retry arm; s2: update `account_sessions` + exists `accounts a`; s3: update tokens + exists `accounts a` | every reference | RC load-bearing |

### 5.2 E-mail change (`neon-account-email-change.ts`)

New signature: `fn(executor: ScopedExecutor<NeonStatement>, input)`. This is fixed now, so S1a and S1b can run in
parallel.

| # | Function | Tables | Where `organization_id` goes | Flags / notes |
| --- | --- | --- | --- | --- |
| E1 | `issueEmailChangeToken` | insert tokens from `accounts a` `for share`; union over tokens | insert list; `a`; the union arm | `on conflict (token_hash)` global |
| E2 | `retireEmailChangeTokens` | update tokens | `where` | |
| E3 | `confirmEmailChange` (tx, 3) | s1: `accounts a` + sub-select tokens `t`; s2: `locked` (+ sub-select `t`), `consumed` (tokens `t` from `locked`), `newer`, `holder`, `reservation`, `superseded`, `reverted` insert, `previous_address` retry arm (`r` ⋈ `locked`), `changed`, final retry arm `t` ⋈ `a`, `account_id` sub-select; s3: update `account_sessions` + sub-select tokens | every reference; the `reverted` **insert column list** | **FLAG** `holder` and `reservation` are whole-table. The 23505 matcher is E4. RC load-bearing |
| E4 | `revertEmailChange` (tx, 3) | as E3: lock; `locked`, `consumed`, `holder`, `reservation`, `superseded` (from `consumed`), `changed`, `restored` retry arm `t` ⋈ `a`; s3 sessions | every reference | **FLAG** `holder`, `reservation`. E4 matcher. RC |
| E5 | `isAddressReserved` | tokens `reservation` | `where` | **FLAG** whole-table `exists` (reservation per organization) |
| E6 | `findRevertAddress` | tokens `t` ⋈ `accounts a`; `holder`; `reservation` | all four | **FLAG** `holder`, `reservation` |

### 5.3 Session store (`neon-session-store.ts`)

| # | Method | Tables | Where `organization_id` goes | Flags / notes |
| --- | --- | --- | --- | --- |
| S1 | `create` | insert `account_sessions` from `accounts a` `for share`; union over `account_sessions`; `stale` arm `accounts` ×2 | insert list (table-level grant); `a`; the union arm; both `stale` sub-selects | `on conflict (token_hash)` global |
| S2 | `findLive` | `account_sessions s` ⋈ `accounts a` | `s`, `a`, as C-1's tail | **F-4 core** |
| S3 | `findLiveWithoutRetry` | as S2, **built by the same builder** | as S2 | `repeat: "never"` plus `signal` (E2). The copied `FIND_LIVE_ONCE_STATEMENT` (`:223`) and `sql.query` are deleted |
| S4 | `touch` | update `account_sessions s` from `accounts a` | `s`, `a`, as C-1's tail | Today's third copy of the predicate, which no test pins (`:157-160`). It shares the builder's fragment |
| S5 | `revoke` | update `account_sessions` | `where` | |
| S6 | `revokeAllForAccount` | update `account_sessions` | `where` | |

### 5.4 Account kitchens (`neon-account-kitchen-store.ts`, `account-kitchen-notes-statement.ts`)

| # | Method | Tables | Where `organization_id` goes | Flags / notes |
| --- | --- | --- | --- | --- |
| K1, K2 | `listPage` (first, after) | `designs` ×2 (count, lateral) | both | |
| K3 | `countListed` | `designs` | `where` | |
| K4 | `measureExport` | `designs` | `where` | |
| K5 | `exportAll` | `designs` ×2 | both | |
| K6 | `exportNotes` (notes statement) | `designs d` ⋈ `unnest`; lateral `design_notes n` | `d`, `n` | The builder takes `scope`, not `sql`. `design_notes` is W5's table: scope the join here, do not wait |
| K7 | `rename` | update `designs` | `where` | |
| K8 | `duplicate` | insert `designs` from `designs`; union over `designs` | insert list; the source `where`; the union arm | `on conflict (id)` global |
| K9 | `hide` (tx, 2) | s1 `designs` `for update`; s2 update `designs`, update `design_share_links`, `designs d` ×2 | every reference, `design_share_links` included | RC load-bearing; uses `isRetry` |
| K10 | `markDeleted` (tx, 2) | K9 plus `delete from design_thumbnails` | every reference | RC |
| K11 | `NeonSentMarkStore.markSent` | update `designs` | `where` | Getter: `contact/sent-mark-store-instance.ts` |

**Totals.** 36 methods. There are 5 transactions whose isolation is load-bearing and 10 whole-table predicates to
scope. Four inserts use `do nothing` on a global key (A9, E1, S1, K8), plus A7's targetless `do nothing`. The E3
`reverted` insert has **no** conflict clause (`neon-account-email-change.ts:218-225`) [src]: a held revert hash raises
23505 on the token key and propagates, so the E4 matcher must not swallow it. There is no `do update`.

## 6. Where each web call site gets its organization

Source is read at `2e4bdf61`. W4a merges first, so the rows marked † are re-checked after the rebase.

| Call site | Store(s) | Organization source |
| --- | --- | --- |
| `sign-in.ts`, `register-account.ts`, `reset-password.ts`, `change-email.ts`, `change-password.ts`, `update-profile.ts`, `export-account.ts`, `kitchen-mutations.ts` | account / session / kitchens | Already an `organization: OrganizationId` parameter (W1b) [src] |
| `verify-email.ts`, `confirm-email-change.ts`, `revert-email-change.ts`, `account-kitchens.ts` | account / session / kitchens | New parameter. Their routes already hold it via `readRouteOrganization` [src: route greps] |
| `current-session.ts` (`readCurrentSession`, `…OrThrow`, `readSeenSessionOrThrow`, `touchCurrentSession`) | session | New first parameter `organization` |
| `session-lifecycle.ts` (`startSession`, `endSession`, `endAllSessions`) | session | New field, from callers |
| `own-account-session.ts`, `own-kitchen-session.ts` | via current-session | New field. Every caller route already holds it [src] |
| `signed-in-page.ts` (pages, `staff-page.ts`, `profile-page.ts`), `staff-admission.ts`, `preset-authoring-policy.ts` | via current-session | **PD-2:** resolves itself, with `unstable_rethrow`. `readSignedInPage` returns the organization, so `profile-page.ts` uses the same one |
| `design-reader.ts`, `design-owner.ts` † | via current-session | From callers if every caller holds one after W4a; otherwise PD-2. The implementer reports which |
| `app/api/account/logout`, `app/api/account/session` routes | via current-session | Add `readRouteOrganization` (neither has it [src]) |
| `claim`, `kitchens` routes; `designs/[id]` route † | via current-session | Already hold it [src] |
| `contact-submissions` route | `readCurrentSession` closure | Resolve in the route, or take it from the ports, which resolve it (`contact-production-ports.ts:50`) |
| `contact-production-ports.ts` (`profilesOnFirstUse`, `sentMarksOnFirstUse`) | account, sent mark | `id` already resolved in the same file [src] |
| `translation-handlers.ts` (`accountDirectory`) | account | Resolve once per handler, as `refusalOfBucket` already does [src] |
| `limit-exemption.ts` ← `limits-unless-exempt.ts` | session (no-retry) | Every `refusal…UnlessExempt` already takes `organization` [src] |
| `price-book-test-seed.ts` | session | From `price-stores.ts`, or resolved at the write. The implementer reports which |

## 7. Acceptance criteria

The test organizations follow ADR 0151 and M18 §7:
- Neon uses `createTestOrganizations` (ids ≥ 3, marked) and never names organization 2.
- The fakes use `FAKE_ORGANIZATION_A`/`B`.
- Owner read-backs first assert a non-zero count, and read under the planted organization's context.

**The cross-organization test shape (applies to W4b-6, W4b-11 and W4b-12).** In the expand window, ids, e-mails,
token hashes and session hashes are still globally unique. So **A is handed B's real identifiers**: B's e-mail, account
id, token hash, session hash or design id. Each such test asserts three things:
1. A's ordinary `none`, `invalid`, `refused` or `not-replaceable` answer;
2. B's rows byte-identical (owner read-back);
3. no mail sent.

**No test plants B with a value of a still-global key that A also uses** (M18 §8: such a test fails on the old key and
proves nothing). Parameter presence does not prove scoping: W3-1's property passes even when one sub-select is
unscoped.

**Executor**

- **W4b-1 `isRetry`** (landed `d21339a9`; QA re-checks).
  - Property over each policy and each count k ∈ {0, 1, 2} of transient failures before a success:
    - attempt *n*'s scope has `isRetry === (n > 1)`;
    - `never` sends exactly one attempt, with `isRetry` false;
    - every attempt sends `set_config` first, with the same organization.
  - A builder cannot set `isRetry` (a `@ts-expect-error` fixture).
- **W4b-2 Signal.**
  - `ExecutionOptions.signal` reaches the driver: `openScopedExecutor` passes `fetchOptions: { signal }` (a recording
    driver asserts it).
  - Under `repeat: "never"`:
    - a signal aborted before the call sends nothing;
    - an abort mid-flight rejects with the signal's reason, never a store error;
    - rows arriving after the abort are never answered.
  - The existing `neon-session-store.find-live-without-retry*.test.ts` assertions hold over the executor path. The
    `real-driver` file still proves the abort reaches `fetch`.
- **W4b-3 Isolation (E3).**
  - A live test through `openScopedExecutor`, as the application role on `lemn_conf_m18_test`, reads
    `current_setting('transaction_isolation')` = `read committed`.
  - The appended runbook section carries an owner query (`pg_db_role_setting`, `show default_transaction_isolation` as
    the application role), run at step 1b on **every** environment before the merge deploys. Any answer other than
    `read committed` is a stop-and-report, in the runbook's style. This is the only check that reaches preview and
    production.
  - Each of the five transactions' comments names that test in place of the removed `isolationLevel` pin.
  - If the read differs, the wave stops (§3, E3).

**Statement rule**

- **W4b-4.** Every statement of §5 names `organization_id` at every place its row lists.
  - It is proved per predicate by the cross-organization shape. Each **FLAG** gets a planted B row that would satisfy
    the unscoped predicate and leaves A's answer unchanged. For example, B holds a live undo link reserving address X,
    which no account holds, so X reuses no still-global key and the case is valid on Neon. A then registers X and gets
    `created`, not `address-reserved`. A's change to X likewise succeeds, and `isAddressReserved` in A answers `false`.
  - Insert column lists are proved by statement-text tests, plus "every row A writes carries A's id" (W4b-6).
  - **Every `isRetry` arm is built and asserted with `isRetry: true` and with `false`.** The recording executor
    scripts a transient failure first.
- **W4b-5 (F-8).** It holds vacuously: no `do update` exists (F-d), and **none is introduced** (a statement-text test
  over every W4b builder).
  - The four global-key `do nothing` inserts are A9, E1, S1 and K8. For each, A handed B's held key gets A's ordinary
    `refused`, and B's row stays byte-identical. K8 is covered by a statement test only, because the copy's id is
    generated inside the method.
  - The E3 `reverted` insert has no conflict clause. When A's confirm names a revert hash B already holds, it answers a
    store failure (`AccountStoreError`, not `invalid`), A's e-mail-change token is **not** consumed, and B's row stays
    byte-identical.

**F-1 contracts**

- **W4b-6.** There is one two-organization contract per store: account plus e-mail change, session, and kitchens plus
  notes plus sent mark. Each runs on the fake and on Neon, as the owner, with no policy.
  - It first plants B's rows in every table the store touches: `accounts`, `account_email_tokens`,
    `account_sessions`, `designs`, `design_share_links`, `design_thumbnails`, `design_notes`.
  - Then, for every port method:
    - A's reads exclude B;
    - A, handed B's identifiers, gets the ordinary answer;
    - every A write leaves B byte-identical;
    - every row A writes carries A's id.
  - The existing `profile-fill-contract.ts` and `account-kitchen-export-notes-contract.ts` gain the two-organization
    case.
  - Neon arms live in new `*.live.test.ts` files, each registered in `live-suite-census.test.ts` (an append). They
    delete only marked organizations' rows.
- **W4b-7 (E4 matcher).** A `ScopedExecutorError` with cause code `23505` and a `constraint` of either
  `accounts_email_normal_form_is_unique` or `accounts_organization_email_normal_form_unique`:
  - answers `invalid` from both `confirmEmailChange` and `revertEmailChange`;
  - any other constraint or code propagates as `AccountStoreError`.

  Unit tests plant one error for each name and one for a foreign name. No `NeonDbError` read remains in the file. The
  live firing of the 0044 name is W8a's, after `0048`, and is listed as deferred.
- **W4b-8 Fakes (C-3).**
  - Each fake is bound to one `OrganizationId`, given at construction (required, type-checked). Fakes of A and B can
    share one in-memory database, on the `FakeRateLimitTables` pattern.
  - A's sessions read only A's accounts (the joined factory).
  - Global keys (token hash, session hash, account id, design id) refuse across organizations, as the tables do.
  - The e-mail is per organization in the fake, but no shared contract case asserts a reused e-mail (W8a).

**Web**

- **W4b-9 (F-2).** `getAccountStore`, `getSessionStore`, `getAccountKitchenStore` and `getSentMarkStore` each take a
  required `organization`:
  - a call without it fails `tsc` (a `@ts-expect-error` fixture);
  - each keeps a `Map<OrganizationId, Store>`, as `rate-limit-store-instance.ts` does, and builds over
    `openScopedExecutor(organization)`;
  - the same organization gets the same instance, two organizations get two instances, and nothing is built at import.
  - The existing `…Module()` mock factories keep ignoring the argument. TypeScript accepts a function with fewer
    parameters, so the ~232 mocking files are untouched [inf: falsified by `tsc`].
- **W4b-10 (getter honesty).** For every entry point of W4b-11, an organization-aware mock (appended to
  `account-world.ts`) records the organization each getter was asked for. It equals the organization of the request's
  host. No literal `2` or `LEMNARIA` reaches a getter from production code.
- **W4b-11 Security gate (backlog 388, second gate).** Web tests run on partitioned fakes with
  `TRUSTED_HOST_SOURCE=host` and two mapped hosts (`directory-for-tests`). An account is planted in B; each request goes
  to A's host. Each case also has a **positive control**: the same request on B's host does what it does today.
  - **(a) Login** with B's e-mail and password: the same status, body and absent cookie as an unknown e-mail. No session
    row in either partition.
  - **(b) Register** with the e-mail of B's **unverified** account: B's row is byte-identical (hash unchanged), so
    `replaceUnverifiedRegistration` never touched it, and A gets A's own answer.
    - Fakes only. The Neon arm is W8a (F-3).
    - On Neon in the window, A reads `address-taken` while A's lookups see nothing. That inconsistent answer is tested
      on the fakes: `world.intercept("accounts.createUnverified", …)` answers `address-taken` while A holds no
      account. The route then answers its ordinary response, with a defined body, no 500 and no mail. No reused key is
      planted.
  - **(c) Password-reset request** for B's e-mail: identical to an unknown address. No mail, no token in B.
  - **(d) Password-reset complete** with B's live token: `invalid`. B's hash, sessions and tokens are unchanged.
  - **(e) Verify-email** with B's live token: `invalid`. B stays unverified.
  - **(f) E-mail-change confirm and revert** with B's tokens: `invalid`. B unchanged, no mail.
  - **(g)** B's undo link through the revert flow's lookup: `none`.
  - **(h)** The contact profile fill and the translation directory, handed B's account id: nothing filled, a `null`
    e-mail.
- **W4b-12 (F-4).** A web test with two mapped hosts on the fakes: A's live session cookie, presented on B's host, is
  anonymous.
  - `GET /api/account/session` answers anonymous.
  - An account page on B gives today's answer for a cookie that names no live session: the login page with
    `reason=session-expired` [src: `signed-in-page.ts:40-50`].
  - A staff route on B refuses A's staff session.
  - `touch` on B does not move A's `last_seen_at`.
  - Logout on B does not revoke A's session.
  - The positive control on A is signed in.
- **W4b-13 (ADR 0187 amendment).** B's staff session (holding `rate-limit.exempt`) on A's host is **counted** under A;
  on B's host it is exempt. Deadline and abort behaviour is unchanged (the existing exemption suites stay green).

**Census and grants**

- **W4b-14 Census.**
  - W4b's three entries are removed, and `"W4b"` is dropped from the owners assertion (C-4a).
  - An appended check finds every `src` file that takes a `NeonQueryFunction`, directly or through a **local type
    alias**, as a parameter, a constructor parameter or a class field.
    - It has its own owner-tagged allowlist: the platform openers, `test-database-url.ts`, `migrate-status.ts`,
      `neon-organization-directory.ts`, and the W5, W6a and W6b stores as at HEAD.
    - It has a "listed but no longer taking one" twin.
    - It fails on planted fixtures (direct type, alias, constructor parameter, method parameter) and passes a
      comment- or string-only mention.
  - The existing `neon-clean-store.ts` fixture assertion is unchanged.
  - The report lists the exact lines added and deleted.
- **W4b-15 Grants.**
  - An appended runbook section, *For M18 W4b: `INSERT (organization_id)` on `accounts`*, at step 1b. It is owner-run
    and gives `GRANT INSERT (organization_id) ON TABLE public.accounts TO app_designs` with before and after
    column-privilege queries. The coordinator or owner applies it to `app_m18` on M18's databases.
  - The privilege test (appended) asserts:
    - `accounts`' INSERT column set is exactly the eight columns plus `organization_id`;
    - there is no `UPDATE (organization_id)`;
    - `account_sessions` and `account_email_tokens` INSERT are table-level.
  - It **plans as the application role** A7, A9, E1, E3, E4, S1, K8 and the A11, A13 and K9/K10 transactions, built via
    `statementsBuiltUnder` with `isRetry` true where an arm exists. A7 is a 42501 without the grant.
- **W4b-16 No visible change.** Existing account, session, kitchen and exemption suites pass with only the organization
  added to fixtures. M-1's e2e account flows are green against `lemn_conf_m18_dev`.

**Must not happen:**
- A getter or store built without an organization.
- A W4b statement on a tenant table without `organization_id`.
- An `isRetry` arm left unscoped.
- A session readable on another organization's host.
- A mail sent to B from A's host.
- A test writing into organization 2.
- A test planting a reused still-global key.
- `NeonDbError` read in a converted store.
- Isolation changed silently.

## 8. Implementation slices

**Order.**
- `isRetry` is landed (`d21339a9`), so S1a, S1b and S3 start **now**, in parallel with S0. Only S2 needs S0's signal
  hunk. S0's `recording-scoped-executor.ts` change is an optional extra parameter and breaks no caller.
- S4 follows S1a to S3.
- The web slices start once S1a to S3 have landed. WA comes first, then WB, WC, WD and WE in parallel.
- **Only two pieces wait for W4a's merge**, because only they overlap W4a's call sites: WD item 4 (`design-reader.ts`,
  `design-owner.ts`) and WE's `designs/[id]` route line. Any other conflict is the coordinator's at merge (§6
  amendment).
- `tsc` is red between WA and the call-site slices by construction. It is gated at integration.
- Each slice runs its own and affected tests only. The coordinator runs the full persistence suite (§6 amendment).

File ownership is disjoint:
- `app/api/account/kitchens/route.ts` belongs to WC.
- `profile-page.ts` belongs to WD, because it is a page funnel that takes the organization `readSignedInPage` resolved
  (PD-2).

| Slice | Must-fix items (≤5) | Production files owned | Reading | Depends |
| --- | --- | --- | --- | --- |
| **S0 Executor signal** | (1) `ExecutionOptions.signal` → driver `fetchOptions`; (2) abort semantics (W4b-2); (3) `recording-scoped-executor.ts` accepts and records the options | `scoped-executor.ts` | This plan §3 E1–E2, W4b-1, W4b-2; ADR 0187 d3; ADR 0145; ADR 0146; `scoped-executor.ts`; `repeat-policy.ts`; `retry-on-transient-failure.ts`; `neon-session-store.ts:128-154, 237-252`; `tests/scoped-executor*.test.ts`; `tests/support/recording-scoped-executor.ts`; Neon `index.d.ts:470-495, 860-885` | C-2 |
| **S1a Account store** | (1) A1–A13 via builders in a new `account-statements.ts` and the executor; (2) the account fake partitioned (W4b-8); (3) statement tests, every `isRetry` arm both ways; (4) two-organization contract, fake + Neon (W4b-6), including A9's global-key case (W4b-5); (5) `profile-fill-contract.ts` two-organization case | `neon-account-store.ts`, `account-statements.ts` (new), `neon-account-rows.ts`, `fake-account-store.ts` | This plan §3, §5.1, §7 (W4b-3 to W4b-8); M18 §5.2 statement rule, §7 F-1, *Column grants*, *The expand window*; ADR 0197 d2, d4, d7, d10; ADR 0172 D1, D3, Amendments G and H; ADR 0179; ADR 0145; ADR 0146; ADR 0151; `design-thumbnail-statements.ts` and `neon-design-thumbnail-store.ts` (pattern); `scoped-executor.ts`; `fake-rate-limit-store.ts` (fake pattern); `tests/support/{test-organizations,fake-organizations,recording-scoped-executor,profile-fill-contract}.ts`; `tests/neon-account-store.*`, `tests/fake-account-store.test.ts` | None (`isRetry` landed) |
| **S1b E-mail change** | (1) E1–E6 to `fn(executor, input)` with builders; (2) the E4 matcher (W4b-7); (3) statement tests, every `isRetry` arm both ways, RC comment per E3; (4) two-organization cases in its own contract file, fake + Neon; (5) E1 and E3 global-key cases | `neon-account-email-change.ts`, `account-email-change-statements.ts` (new) | This plan §3 E3–E4, §5.2, §7; ADR 0172 Amendments G and H (reservation, oldest-wins undo); ADR 0197 d4, d10; ADR 0146; `0044_accounts_keys_expand.sql`; `neon-account-rows.ts`; `scoped-executor.ts` (`ScopedExecutorError`, `failureFrom`); `migration-errors.ts` (`ReducedCause`) | None (S1a's class calls the fixed signature) |
| **S2 Session store** | (1) S1–S6 via a new `session-statements.ts` (one liveness fragment, C-1 tail); (2) `findLiveWithoutRetry` = the S2 builder with `repeat: "never"` and `signal`, and the copied text deleted; (3) the session fake and `createFakeAccountAndSessionStores` partitioned; (4) two-organization contract plus the S1 global-key case; (5) X1's nine test files: reference construction only, plus the staff-audit helper terminator (C-1), and `qa-l3-s3` rebuilt on an executor over its transaction client. Each edited line is listed | `neon-session-store.ts`, `session-statements.ts` (new), `fake-session-store.ts` | This plan §3 E2, X1, §4 C-1, §5.3, §7 (W4b-2, W4b-4 to W4b-6, W4b-8); ADR 0172 D3; ADR 0187 d3; ADR 0197 d4; `neon-session-store.ts`; the nine X1 test files; `tests/neon-session-store.find-live-without-retry*.test.ts`; `tests/fake-session-store.find-live-without-retry.test.ts` | S0, S1a's fake shape |
| **S3 Account kitchens** | (1) K1–K10 via builders and the executor; (2) K11 `NeonSentMarkStore`; (3) the notes statement takes `scope` and scopes `design_notes`; (4) the kitchen fake and `FakeSentMarkStore` partitioned; (5) two-organization contract: hide and delete leave B's share links and thumbnails byte-identical; the notes contract's two-organization case; the K8 statement test | `neon-account-kitchen-store.ts`, `account-kitchen-notes-statement.ts`, `account-kitchen-statements.ts` (new), `fake-account-kitchen-store.ts` | This plan §3 E3, §5.4, §7; ADR 0197 d2, d10; ADR 0181 (thumbnail delete); ADR 0158; `share-link-repository.ts:140-150` (the RC reason cited at `:386`); `tests/neon-account-kitchen-store.*`, `tests/fake-account-kitchen-store*.test.ts`, `tests/support/account-kitchen-export-notes-contract.ts`; `neon-configuration-repository.editable.live.test.ts:360-410` (edited after W4a merges) | None |
| **S4 Persistence close-out** (coordinator-owned files) | (1) census edits plus the `NeonQueryFunction` check (W4b-14); (2) privilege test (W4b-15); (3) runbook section (W4b-15, W4b-3's owner query); (4) `live-suite-census` entries; (5) `index.ts` exports | none (tests, runbook, `index.ts`) | This plan §4 C-4, §7 W4b-3, W4b-14, W4b-15; M18 §7 *Column grants*, W3 ruling (g); `tests/tenant-store-census.test.ts`; `tests/support/raw-opener-scanner.ts`; `tests/application-role-privileges.test.ts` (`:700-720`, `:2160-2180`, `:2390-2440`); runbook `:511-690`, `:2266-2370`; `tests/live-suite-census.test.ts` | S1a, S1b, S2, S3 |
| **WA Getters + session core** | (1) four per-organization getters (W4b-9); (2) `current-session.ts` takes `organization`; (3) `session-lifecycle.ts` takes `organization`; (4) organization-aware factories appended to `account-world.ts`, with the C-3 call-line edits | `account/{account-store-instance,session-store-instance,account-kitchen-store-instance}.ts`, `contact/sent-mark-store-instance.ts`, `account/current-session.ts`, `account/session-lifecycle.ts` (6, declared) | This plan §6, §7 W4b-9, W4b-10; M18 §5.3; ADR 0197 d6; `rate-limit/rate-limit-store-instance.ts` (pattern); `organization/{request-organization,read-organization-or-refuse}.ts`; `account/route-organization.ts`; `tests/support/{account-world,lemnaria-organization}.ts`; `tests/lib/server/organization/directory-for-tests.ts` | S1a–S3; W4a merged |
| **WB Sign-in, register, reset, verify** | (1) pass `organization` to getters and `startSession`; (2) `verify-email.ts` takes it from its route; (3) W4b-11 (a) to (e) | `account/{sign-in,register-account,reset-password,verify-email}.ts`, `app/api/account/verify-email/route.ts` | This plan §6, §7 W4b-11; ADR 0172 D1, D3, D5, Amendment A; ADR 0197 d4; the four modules and their routes; `tests/support/request-world.ts`; `tests/app/api/account/route-organization.test.ts` (pattern) | WA |
| **WC E-mail change, password, profile, export, kitchens** | (1) `confirm-email-change.ts` and `revert-email-change.ts` take `organization`; (2) `change-email`, `change-password`, `update-profile`, `export-account`, `kitchen-mutations` pass it; (3) `account-kitchens.ts`, `own-account-session.ts` and `own-kitchen-session.ts` take it, and their routes pass it, `app/api/account/kitchens/route.ts` included; (4) W4b-11 (f) and (g) | the ten `account/*` modules named (declared excess: call sites; mini-review) plus route one-liners | This plan §6, §7 W4b-11; ADR 0172 Amendments G and H; ADR 0179; the named modules; `app/api/account/{email-change/**,password,profile,export,kitchens/**}/route.ts` | WA |
| **WD Session funnels (PD-2)** | (1) `readSignedInPage` resolves, and returns the organization it resolved so that `profile-page.ts` reads the profile under it; (2) `admitStaff` and `admitStaffWithoutKeepAlive` resolve; (3) `readSessionFailingClosed` resolves; (4) `design-reader.ts` and `design-owner.ts` per §6 † (**after W4a merges**); (5) W4b-12's page and staff arms; `notFound` and redirect pass through `unstable_rethrow` | `account/{signed-in-page,profile-page,design-reader,design-owner}.ts`, `staff/staff-admission.ts`, `preset/preset-authoring-policy.ts` (6, declared) | This plan §4 C-5, §6, §7 W4b-12; ADR 0197 d6; M18 §7 W3 rulings (a) to (c); `organization/request-organization.ts`; the five modules and their callers (read-only) | WA |
| **WE Routes and cross-area callers** | (1) `logout` and `session` routes add `readRouteOrganization`; (2) `claim`, `contact-submissions` and `designs/[id]` pass it (`designs/[id]` after W4a merges); (3) `limit-exemption.ts` and `limits-unless-exempt.ts` take it (W4b-13); (4) `contact-production-ports.ts`, `translation-handlers.ts` and `price-book-test-seed.ts` pass it (W4b-11 h); (5) the W4b-12 session-route test | `rate-limit/{limit-exemption,limits-unless-exempt}.ts`, `contact/contact-production-ports.ts`, `translations/translation-handlers.ts`, `price-book-test-seed.ts` plus the five route files (declared excess; mini-review) | This plan §3 X3, §6, §7 W4b-12, W4b-13; ADR 0187 d3, d5, Amendment 2026-12-12; ADR 0197 d6; the named files; `tests/support/{exemption-sessions,exemption-users}.ts` | WA |

**Reading for QA:**
- This plan, whole.
- M18 §2 *Must not happen* (and its 2026-12-12 gate amendment), §5.2 statement rule, §5.4, §7 (W3 "W4b note",
  *W4a…W6b* F-1, F-2, F-4, F-8, *Column grants*, *The expand window*), §8 W4–W6.
- ADR 0197 d2, d4, d6, d7, d10. ADR 0006 and 0151. ADR 0172 D3, Amendments G and H. ADR 0187 d3 and its 2026-12-12
  amendment. ADR 0145.
- `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes* and *Three guards that look
  thorough and cannot fail*.
- Focus:
  - an unscoped sub-select or retry arm;
  - a FLAG predicate still whole-table;
  - a planted reused still-global key;
  - a getter mock that hides a wrong organization;
  - a fake that lets A see B;
  - isolation drift.

**Reading for the logic reviewer:**
- ADR 0197 d2, d4, d6, d7, d10. ADR 0172 D1, D3, D5, Amendments G and H. ADR 0179. ADR 0187 d3, d5, Amendment
  2026-12-12. ADR 0145, 0146.
- This plan §3 to §7. M18 §7 *W4a…W6b*.

**Reading for the clean-code reviewer:**
- `best-practices/engineering-conventions.md`.
- The wave's diff.
- `design-thumbnail-statements.ts` and `neon-design-thumbnail-store.ts` as the landed pattern.

**Reading for the security reviewer:**
- ADR 0197 d2, d4, d5 to d8, d13. ADR 0172 D3, Amendment H. ADR 0187 d3, d5, Amendment 2026-12-12. ADR 0155.
- Research `01-multitenancy-and-custom-domains.md` §2, §3, §7. Research `03-gdpr-and-security.md` §6.2.
- Backlog 388.
- M18 §2's 2026-12-12 gate amendment.
- This plan §4 (C-1, C-5) and §7 (W4b-10 to W4b-13).

**Mini-reviews:** after WC and after WE. These are the declared call-site excesses.

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| **The retry predicates.** An `isRetry` arm runs only on a repeat, so a first-attempt test never renders it. An unscoped arm could answer A's success from B's row | W4b-4 builds each arm with `isRetry: true`. W4b-1 proves the flag, and that it is never true on a first attempt |
| **The expand window.** On Neon, A registering B's e-mail hits the old key and reads `address-taken`. A confirm to B's address raises the old constraint's 23505 | No test plants it (§7). The route's answer for it is stated (W4b-11 b). The matcher accepts both names (W4b-7). F-3 is W8a |
| **The isolation default** (E3) | W4b-3 is falsifiable. Stop on a mismatch |
| **The abort is silently lost** (E2) | S0 comes first. W4b-2 covers it |
| **X1's liveness copies diverge.** W5, W6a or W6b place the organization differently | C-1 is relayed now. W4b merges before them, and its edits set the reference |
| **Merge conflicts** in X2/X3 files, `recording-scoped-executor.ts` and the census owners line | Each edited line is listed. The coordinator merges in the order W4a, W4b, W5, W6a, W6b |
| **PD-2's double resolution** answers a different organization | P1 has no mid-request domain write [inf]. W4b-12's staff arm proves the funnel's own resolution |
| **Registration takeover** through A8 | FLAG plus W4b-11 (b), byte-identical on B's hash |
| **Owner-only tests pass a missing grant** | W4b-15 plans the converted statements as the application role |

## 10. Verification

- **Each slice runs**, through `rtk proxy` so the output can be quoted:
  - its paired tests, with `pnpm --filter @lemnaria/persistence exec vitest run <files>` or the web equivalent;
  - `tsc --noEmit` on the package;
  - `eslint` and `prettier --check` on changed files.
- **Live arms** run with the test database URL against `lemn_conf_m18_test`. Their skip or run status is quoted, never
  assumed.
- **The coordinator, at close**, runs:
  - the full persistence exclusive- and shared-lock suites;
  - the app-role privilege file as `app_m18`, after the W4b-15 grant;
  - the apps/web vitest suite;
  - M-1 e2e against `lemn_conf_m18_dev`.
- **QA** reruns every criterion's test and adds the adversarial cases in §8's focus list before review.

## 11. Close, 2026-12-13

*Appended; nothing above is edited.* Tiers: **[coord]** relayed by the M18 coordinator, not re-run by the scribe;
**[src]** read by the scribe in this worktree. No test counts are restated.

- **QA verdict [coord].** No cross-organization leak found. Three defects were found and fixed (the QA fix round).
- **Reviews [coord].** No blockers in logic, clean-code or security. Their should-fix items were fixed in round R1.
- **Documentation.** ADR 0187 and ADR 0172 each gained a dated 2026-12-13 amendment; §4 above gained the C-5 (PD-2)
  record. `STATUS.md` and the M18 plan are the coordinator's at merge.

**Deviation.** §2 and §3 E3 said no per-call isolation option would be added. The M18 coordinator ruled otherwise on
2026-12-12, in a message to W4b during implementation, after this plan was written: the executor gains
`ExecutionOptions.isolation`, and every store that asked for `ReadCommitted` before keeps it through that option. It
landed on `m18-multi-tenant-foundation` as commit `8dd28173`, merged into W4b as `334d9e59` [coord; src:
`scoped-executor.ts:122-123` shows the option]. W4b-3's live read of the server default is therefore **moot, not
unmet**. What is evidenced instead: QA observed all six transactions sending `ReadCommitted` on the first send and on
the repeat [coord: QA report].

**Deferred, with owner.**

| Item | Owner | Tier |
| --- | --- | --- |
| Dev-database grant (`INSERT (organization_id)` on `accounts`) and the e2e run against `lemn_conf_m18_dev` (W4b-15, W4b-16) | Coordinator's integration pass | [coord] |
| Expand-window statements: A7's `address-taken` and the e-mail-change confirm, each pinned by `it.fails` | W8a (flip at `0048`) | [coord] |
| A9, E1 and S1 stay safe only while the primary key is their table's only unique index | W8a (re-check at `0048`) | [coord] |
| K8 has a targetless `on conflict` | W8a | [coord] |
| Census-evasion gaps, marked `it.fails` | Coordinator to assign (M18 integration) | [coord] |
| F2: the executor has no pre-send abort check; the store guards it | Coordinator to assign (M18 integration) | [coord] |
| Live firing of the 0044 index name in the E4 matcher (§3 E4) | W8a | [src: this plan §7 W4b-7] |

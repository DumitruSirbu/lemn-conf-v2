# M21 W4 — The server checks: dispatch plan

> **Closed 2026-12-28, archived. Do not read this to act.** M21 is merged (PR #42, `b5eaa554`) and live on preview and
> production. Live knowledge: ADR 0204, ADR 0207, ADR 0197 (dated notes of 2026-12-27) and [`STATUS.md`](../../STATUS.md).

> **STATUS: DONE ON THE BRANCH, 2026-12-27. Not pushed, not merged, not on preview or production.** Planned
> 2026-12-26 at `44f45605`; built on `claude/m21-free-limits-aef6a8`. Outcome, evidence and deviations: §11. The text
> below is the plan as written, with the corrections marked *Corrected 2026-12-27* in §2.6, §2.7, §9 and §10.
> Parent: [the M21 plan](M21-consumer-organization-free-limits-and-premium-cabinet-types.md) (§2, §6.2–§6.5,
> §7 W4 row, §8 W4, §9, §10). W3: [`M21-W3-tables-plan.md`](M21-W3-tables-plan.md) (D4, D5, D7, R4, R5).
> **Tier: Full, with a security reviewer.** Four slices, one implementer, one tree, run in order.
> **No migration** (`0061` and `0062` are frozen, ADR 0204). **No new environment variable needs provisioning.**

**Evidence tiers.** **[src]** read in this tree at `44f45605`, cited `file:line`. **[doc]** a repository document.
**[inf]** reasoning, each with what would falsify it. Paths are under `apps/web/src/` unless they start with
`packages/` or `tests/`. Nothing here was run: no test counts are claimed.

## 1. Goal, and what must not happen

In organizations of kind `consumer` only (organization 1, ADR 0197 d3), the server:

- **(a)** requires a signed-in client account with a confirmed address to create a kitchen;
- **(b)** spends one unit of a daily free allowance for each new kitchen, at the mint and at the account copy route;
- **(c)** refuses a save that adds premium (or unresolved) placements the saver's account cannot use.

**Must not happen.**

- **A manufacturer organization (Lemnaria, id 2) sees any change.** It gets the same statuses, cookie names and
  attributes, and body shapes as today. Neither new store's getter is called, and no extra design read is made.
- **An account id is taken from the request.**
- **An organization is named by a numeric literal** (ADR 0197 d3, `:78`).
- **A save that adds a premium type is written unjudged**, through any interleaving.
- **The refusal answers a caller whose credential could not write the design.**
- **A refused or unjudgeable mint resolves a visitor, reads the defaults, writes a `designs` row, or sets, clears or
  rotates a cookie** (ADR 0155 §6; `route.ts:115-116`).
- **ADR 0147's per-network bucket is weakened or reordered.**
- **A new `console` writer.**
- **A fake store reachable from production code.**

## 2. Settled questions

### 2.1 Census: every writer of a design row or its document

This list was built by a grep of `insert into designs` and `update designs` over `packages/*/src`, `apps/web/src`,
`scripts/` and `apps/web/scripts`. That grep is the evidence; reading the three routes the parent plan names was not.
The scripts directories hold none [src]. An `rtk proxy grep` of `set document` finds only the two save statements.

| Writer | Statement [src] | Reached from | W4 |
| --- | --- | --- | --- |
| Mint | `configuration-statements.ts:38` `mintStatements` (insert `:67`, `:75`) | `app/api/designs/route.ts:144`; staff working copy `lib/server/staff/staff-preset-working-copy.ts:142` | Mint: **gated**. Working copy: **not gated**, see below |
| Copy | `account-kitchen-statements.ts:178-198` `duplicateStatement` | `lib/server/account/kitchen-mutations.ts:95`, from `app/api/account/kitchens/[id]/duplicate/route.ts:43` | **Gated** (allowance) |
| Save (the only document write) | `configuration-statements.ts:90` (token), `:140` (account), each `revision + 1` (`:108`, `:154`) | `saveAuthorized`, from `saveDesign`, which `PUT` (`[id]/route.ts:170`) and `PATCH` (`:177`) share | **Gated** (premium). Every save writes a stored revision; no path saves without one |
| Metadata only | visitor rotation `:51`, claim `:313`, rename / hide / delete / sent `account-kitchen-statements.ts:152,223,253,290`, staff unhide `staff-kitchen-actions-statements.ts:199` | contact send (`sent_at`), claim after sign-in, account kitchen list, staff actions | Not gated: they write no document and create no row |
| Share issue and revoke | `share-link-statements.ts:64-215` write `design_share_links` only | `[id]/share/route.ts` | Not gated: no design row, no document |
| Save-as-preset, staff preset edits | `preset-statements.ts:61`, `staff-preset-statements.ts:174,285,448` write `presets` only | `[id]/preset/route.ts`, `api/staff/presets/*` | Not gated in W4: a preset row is no kitchen; a preset holding a locked type is W5's (parent §6.4, Q7), and its copy is judged here |
| Test only | `staff-fixtures-for-tests.ts:188,291` (behind `requireTestRunner`, `:23`) | tests | Not gated |

The rest of the census:

- **Preset copy.** It is a mint followed by a `PUT` (`room/use-generation.ts:10`), so both of its halves are gated.
- **Undo, restore, admin writes.** The editor has no undo (parent §12.2 R11a). Design backups only read:
  `backup-designs.ts` holds no `insert` and no `update` [src].
- **Staff working copy: not gated** [decision]. It needs `preset.manage` (`staff-preset-working-copy.ts:59-67`). That
  capability is staff-only, and the route has its own bucket (`:70-76`). It mints with no account (`:130`), so there is
  nothing to count an allowance against.
  - Its later `PUT`s are judged by §2.7 with no pass. A staff member editing a working copy of a preset that holds
    premium adds nothing; adding a new premium body is refused.
  - **Falsifier:** a role without `preset.manage` that reaches `startWorkingCopyAsStaff`.

### 2.2 The account comes from the session; what "verified" means

- **The id is the server's session's.** `readCurrentSessionOrThrow` (`lib/server/account/current-session.ts:73-78`)
  reads the cookie and looks it up in the request's organization (`:89-92`). The answer is `SignedInSession.accountId`
  (`:25-32`).
- **What "verified" means.** The session holds `design.edit.own` under `isCapabilityHeld`
  (`require-capability.ts:34-43`): the role holds the capability, and the address is confirmed. Only `client` holds
  `design.edit.own`; operator and administrator do not
  (`packages/configurator-domain/src/account/capabilities.ts:26-31,56-65`).
- **Why the throwing reader.** `readCurrentSession` turns a store failure into "anonymous" (`:52-66`). That would answer
  "sign in" to a signed-in person, so consumer paths use `readCurrentSessionOrThrow`, and a throw answers 503.
- **How each store call gets its ids.** Row security separates organizations, not accounts. So:
  - every store is built over `openScopedExecutor(organization)`, from the organization resolved for the request;
  - every `accountId` passed to a store is the session's, or the save credential's account arm (which is itself the
    session's, `[id]/route.ts:270-271`);
  - the stores check only the id's shape (`packages/persistence/src/daily-allowance-store.ts:92-97`).
- **Staff, and an owner, signed in to organization 1:**
  - They hold no `design.edit.own`, so a mint there answers **403**. The copy route already refuses them
    (`own-kitchen-session.ts:42-56`).
  - **ADR 0187's exemption covers rate limits only.** It is the capability `rate-limit.exempt`, which a client never
    holds (ADR 0187 §1). So no session is both exempt and able to spend an allowance. The exemption does not touch the
    allowance, and nothing needs deciding. Q-W4-2 records the product consequence.

### 2.3 Order of checks at the mint, and when the pass is read

| # | Step | Today | Consumer only |
| --- | --- | --- | --- |
| 1 | Cross-site guard: 403, not counted (`route.ts:46`) | yes | — |
| 2 | Organization: 404 or 503 (`:48-49`), now also yielding the kind | yes | — |
| 3 | ADR 0147 limiter unless exempt: 429 `MINT_LIMIT_REACHED` or 503 (`:52-53`, `:74-100`) | yes | — |
| 4 | The figure (§2.5): misconfigured answers 503 `MINT_UNAVAILABLE` | — | yes |
| 5 | The session, throwing reader. A throw answers 503; no live session answers **401**; a session without `design.edit.own` answers **403** | — | yes |
| 6 | **Spend:** `spendOne({ accountId, day: allowanceDayOf(nowMs), figure })`. `refused` answers 429 `DAILY_ALLOWANCE_REACHED`; a throw answers 503 `MINT_UNAVAILABLE` | — | yes |
| 7 | Token, visitor, defaults (`:138-145`; `readNewKitchenDefaults` falls back rather than rejecting, `new-kitchen-defaults.ts:189-221`) | yes | yes |
| 8 | Insert, with the session's account as owner, then cookies (`:144-157`) | yes | yes |

**The apparent conflict in W4-2 is about which counter.**

- ADR 0155 §6 puts the per-network limiter before any session read. So an anonymous mint in organization 1 **is counted
  in ADR 0147's bucket**, exactly as every mint is today.
- It writes **no `designs` row and no `daily_allowance_usage` row**.
- A request the bucket refuses never reaches step 6, so it spends nothing. A refused spend resolves no visitor and reads
  no defaults (ADR 0155 §6).
- The criterion is corrected in §5.

**Organization 2 runs steps 1–3, 7 and 8 in today's order.**

- Today's `mint-limiter.test.ts` records that order, and it must pass unchanged.
- Organization 2 keeps `accountIdToOwnNewDesign` (`lib/server/account/design-owner.ts:16-25`), unchanged, at its
  place inside step 7 (`route.ts:140-143`).

**The pass is never read at the mint or the copy.** A pass does not change the figure
(`packages/configurator-domain/src/entitlement/resolve-entitlements.ts:42-52`). The entitlements used at step 6 come
from `resolveEntitlements({ organizationKind: "consumer", nowMs, freeNewKitchensPerDay })`, and the spend's figure is
their `newKitchensPerDay`.

**The copy's order (consumer).** Body, organization, session (401, 403; `duplicate/route.ts:28-42`), id shape and name
(`kitchen-mutations.ts:149-161`), the block bucket, the account copy bucket (`:199-220`), the figure, **existence**
(`loadEditable`, account arm, whose predicate is the copy's own, `configuration-statements.ts:250-261` against
`account-kitchen-statements.ts:186-189`): `none` answers 404 with nothing spent; then the spend, then `duplicate`.
Existence comes after the buckets, so it is never an uncounted document read. `loadEditable` migrates the stored
document: a kitchen this build cannot read, which copies today, answers 503 in organization 1 with nothing spent.

**The clock.** `nowMs = Date.now()` is read once per request. It gives the day key, the `Retry-After` (whole seconds to
the next UTC midnight, 1 to 86,400), and the pass judgement at the save.

### 2.4 Idempotency of the spend: no key

**Decision: no idempotency key.** The count errs high, never low, and that is accepted (parent §10; W3 D4 and R4).

**Facts [src]:**
- `spendOne` repeats only after a cold-start refusal (`neon-daily-allowance-store.ts:37-53`). An empty reply becomes a
  `DailyAllowanceStoreError`, which W4 answers with 503 (W3 D4).
- The browser drops a rejected mint and mints again on the next attempt
  (`persistence/fetch-configuration-repository.ts:239-249`).
- 503 is retryable for the browser (`persistence/design-request-errors.ts:135-141`).
- So at figure 1, a lost spend reply leads to: 503, then the browser's retry, then 429 `DAILY_ALLOWANCE_REACHED`, then
  `limited`. The day is spent and no kitchen exists.
- The same holds for an insert that fails for good after a counted spend. The insert itself repeats safely, with a fixed
  id (`neon-configuration-repository.ts:310-325`).

**Why no key.**
- A key needs a column or a table to hold it, which means a migration, and the migrations are frozen.
- A key taken from the client would also have to be bound to the account [inf].
- A refund on an unknown outcome would err low, which W3 refused (D4).
- Neither ADR 0147 (note of 2026-10-09) nor ADR 0155 §5 gives a hit back.

**Mitigation without a migration.** The spend (step 6) comes after every refusal that needs no store. Between it and
the insert lie only in-process work and the defaults read, which falls back rather than rejecting. So the insert is
the one step that can fail after a counted spend.

**Not a blocker.** It is recorded for support: a refused consumer who has no kitchen that day hit this case.
**Falsifier:** a mint test in which a 503 at step 6 is followed by a successful mint on the same day at figure 1.

### 2.5 Configuring the figure

- **Variable:** `CONSUMER_FREE_NEW_KITCHENS_PER_DAY`, optional, never provisioned.
- **Where:** a new pure reader, `lib/server/entitlement/free-allowance-figure.ts`, in the `selectNetworkSource`
  pattern (`lib/server/rate-limit/network-source.ts:41-52`): `freeNewKitchensPerDayOf(environment)`.
  - Absent as an own member: **5** (changed from 1 on 2026-12-27 by the owner's decision, commit `d4e97fc3`; the constant is
    `DEFAULT_FREE_NEW_KITCHENS_PER_DAY`. The sections below that reason "at figure 1" describe the figure as an
    administrator may still set it, not the default).
  - Present, and exactly a decimal string matching `^(0|[1-9][0-9]*)$` whose value is at most 2,147,483,647: that value.
    The bound is the store's `LARGEST_FIGURE` (`daily-allowance-store.ts:54`, `:74-89`).
  - Anything else present, including `""`, `" 1"`, `"1e3"`, `"01"`, `"-1"` and `"2147483648"`: **misconfigured**,
    naming the variable and never its value.
- **When it is read:** per request, from `process.env`, and only on a consumer path. It is never read at import or
  memoised, so no new module state is added.
- **Misconfigured** fails closed for the consumer mint, the copy and a save that needs entitlements, with a 503 and the
  route's existing unavailable line. It cannot affect organization 2, which never reads it.
- **`.env.example`** gains one commented, valueless line, `# CONSUMER_FREE_NEW_KITCHENS_PER_DAY=`, held by the
  `declarationsInEnvExample` / `isOnlyCommentedInEnvExample` test
  (`tests/lib/server/server-source-support.ts:23-36`, precedent `network-source.test.ts:268-277`).
  - *Coordinator:* if briefs forbid opening `.env*` files, name this tracked template explicitly or drop the line and
    its test. Nothing depends on it.

### 2.6 Failure modes

| Failure | Mint | Copy | Save |
| --- | --- | --- | --- |
| Organization unresolved | 404 or 503, unchanged | unchanged | unchanged |
| Kind outside the union | Not reachable from the directory, which types `kind` (`packages/persistence/src/organization-directory.ts:52-63`). Each route switches exhaustively after its limiter: `consumer` takes the new path, `manufacturer` today's, anything else **throws**. "Not consumer" never means ungated (parent §12.2 R5). *Corrected 2026-12-27 (source-verified at `7fe98cf9`): the plan said the throw answers the route's 503. It does not.* **Mint** (`route.ts:53-64`) and **save** (`[id]/route.ts:259-265`, through `designErrorResponse`, `design-errors.ts:91-92`): the failure is logged with `reportDesignFailure` and **rethrown**, so the platform answers its own **500**; nothing is written. **Copy**: `kitchen-mutations.ts:121-130` rejects the same way, and the route's `answerUnavailableOnFailure` (`account-request.ts:121-163`) catches it, logs `unavailable` and answers the account wire's **503**, with nothing copied (the throw is after both buckets and before the spend) | See the Mint cell | See the Mint cell |
| Figure misconfigured | 503 `MINT_UNAVAILABLE` | 503 `unavailable`; *added 2026-12-27 (source-verified, `kitchen-mutations.ts:168-178`):* logged as event `kitchen-duplicate`, outcome `unavailable`, after both buckets and before the existence read, nothing spent | 503 `SAVE_UNAVAILABLE`, only when step 4 of §2.7 is reached |
| Session store throws | 503 | 503, as today (`own-kitchen-session.ts:42`) | only for a write-token save with premium additions: 503 |
| Allowance store throws, or its getter throws | 503, nothing minted, `reportDesignFailure` line | 503 (`answerUnavailableOnFailure`) | not asked |
| Pass store throws | not asked | not asked | 503 `SAVE_UNAVAILABLE`, nothing written. Asked only when premium is added (lazy) |
| Account deleted mid-request | The spend row is orphaned and pruned within 35 days. The design is owned by a dead id, as today, since `designs.account_id` has no foreign key (`0015:14-18`) | same | Sessions cascade on account delete (`0051:220-228`); only a race remains, and it fails closed |
| Stored row unreadable (`InvalidDesignError`) | — | — | Only reached when the candidate holds gated bodies: 500 via `designErrorResponse` (`lib/server/design-errors.ts:88-89`) |

### 2.7 The save check

**Where it runs.** In `saveDesign`, after the body has validated (`[id]/route.ts:225-226`) and before `saveAuthorized`
(`:228`), for consumers only. Four steps, each lazier than the last:

1. **Does the candidate hold anything gated?** Compute `addedGatedPlacements({ stored: { ...candidate, placements: [] },
   candidate }, tiering)`. If it is empty, save exactly as today: no extra read, no figure, no session, no pass. Today
   every row is basic, and `validateDesignForCatalog` already refuses unknown ids (`:374-392`), so a consumer save
   costs nothing new.
2. **Load the stored row under the save's own credential.** Check `isDesignId(id)` first: a value Postgres cannot store
   raises (`neon-configuration-repository.ts:478-481`), and a malformed id goes on to today's path. Then call
   `getEditableDesignRepository(organization).loadEditable({ id, credential })` (`lib/server/repository.ts:73-77`).
   - It is readable **iff** `saveAuthorized` with the same credential would be authorised (`:242-246`), compare
     `configuration-statements.ts:236-261` with `:101-104`, `:147-150`.
   - *Corrected 2026-12-27 (source-verified, `premium-save-check.ts:83`):* a candidate that holds something gated and
     whose id is **not of a design id's shape** answers `writeForbiddenResponse` (403) **itself**, before any read, and
     goes no further; it does not "go on to today's path".
   - `none` answers `writeForbiddenResponse` (403) **directly**.
   - A loaded revision different from `x-expected-revision` answers `writeConflictResponse` (409) **directly**. These
     are the same builders `designErrorResponse` uses (`lib/server/design-errors.ts:79-84`).
   - **Never fall through unjudged.** Otherwise a client could send a premium body with expected N+1 while the row is
     at N, race it against a harmless save at N, and land unjudged.
3. **Compute the additions** against the loaded design. When the loaded revision equals the expected one, the update's
   own predicate `u.revision::text = $expected` (`:113`, `:159`) makes the compared document exactly the one replaced.
   Any concurrent write turns the save into today's 409.
   - Unresolved additions refuse whatever the entitlements (`lockedAdditionsOf`, `added-gated-placements.ts:47-55`).
   - With no premium and no unresolved addition, save.
4. **Only now, read whose pass counts: the signed-in saver's.**
   - Account arm: `credential.accountId`.
   - Write-token arm, same-site only: `readCurrentSessionOrThrow`. Its account counts if it holds `design.edit.own`.
     Otherwise there is no account, no pass, and the entitlements are free.
   - `NO_PREMIUM_PASS` maps to an absent expiry (`packages/persistence/src/premium-pass-store.ts:16`), and
     `expiresAt.getTime()` gives the milliseconds.
   - Then `resolveEntitlements` at the server's `nowMs` and `lockedAdditionsOf`. Any locked addition answers **422
     `PREMIUM_CABINET_LOCKED`**, and nothing is written.

**What the four steps guarantee.**
- **No oracle.** A 422 is given only after step 2 found the row under the very credential that could write it, at the
  revision the caller named. Every other caller gets today's 403 or 409.
- **Catalogue.** `buildKitchenLBodyCatalog(cabinetDepthMmOf(candidate))` and `cabinetTierOf` tier both revisions. W2-1
  proves a tier does not depend on depth. A stored id that is unresolved under the candidate's depth only raises the
  stored count, so it cannot create an addition [inf; falsified by an id whose tier differs between depths].
- **Malformed bodies** are refused earlier, by today's 400 or 413 (`:322-357`).
- **Organization 2 pays nothing.** The branch is on the kind, before any of this.

### 2.8 How tests inject a premium type

- **Production tiering lives in one module**, `lib/server/entitlement/cabinet-tiering.ts`, with
  `cabinetTieringOf(design): CabinetTiering`. It returns `{ catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  tierOf: cabinetTierOf }` and nothing else: no parameter, flag or variable.
- **Route tests replace it** with `vi.mock` of that module, which is the precedent in
  `organization-directory-instance.ts:8-14`.
- **The injected type is `wall-lift`** (Q5's candidate). Not `base-sink`: the seeded fixture holds `base-sink-800`, so
  every stored first revision would already hold one (parent §12.2 R11b). `wall-lift` is never generated and is not in
  the fixture.
- **Candidates are built with the domain's insert and swap commands**, so `validateDesignForCatalog` accepts them.
- **A sweep test pins the real module.** For every insertable id,
  `cabinetTieringOf(d).tierOf(id) === cabinetTierOf(id)`.

### 2.9 Refusals, and what today's browser does with each

| Route | Answer | Body | Log line | Today's browser |
| --- | --- | --- | --- | --- |
| Mint | 401 | `{ error, code: "SIGN_IN_REQUIRED" }` | `reportDesignRefusal`, code, status | Not retryable, so the hand-off fails (`fetch-configuration-repository.ts:149-156`); W5 adds the prompt |
| Mint | 403 | `{ error, code: "VERIFIED_CLIENT_ACCOUNT_REQUIRED" }` | same | same |
| Mint | 429 + `Retry-After` | `{ error, code: "DAILY_ALLOWANCE_REACHED" }` | same | **Needs W4's client change.** Today only `MINT_LIMIT_REACHED` reads as the day's limit (`:120-135`, `:262-264`; ADR 0155 §9), and any other 429 is retried. W4 maps the new code to `MintLimitReachedError`, so generation and preset copy show `limited` (`room/use-generation.ts:195`, `:372`). W5 owns the wording |
| Copy | 429 + `Retry-After` | `rateLimitedResponse(wait)`, `{ status: "rate-limited" }` (`account-responses.ts:301-312`) | `reportAccountEvent`, `kitchen-duplicate`, `refused`, `policy: "daily-allowance"` (`account-log.ts:94-105`) | The rate-limit notice with its wait (`account/account-answer.ts:219-226`) |
| Save | 422 | `{ error, code: "PREMIUM_CABINET_LOCKED" }`, naming no type | `reportDesignRefusal`, operation `save` | Not retryable, so a terminal save failure (`:161-172`). Not 403 ("cannot edit") or 409 (reload or overwrite). W5 prevents it in the UI |
| Any | 503 | the route's existing unavailable answer | existing | Retried, as today |

The 401 and 403 describe only the caller's own session, so they are no oracle about anyone else. **Organization 2
receives none of these.** The mint's 429 builder joins `rate-limit/rate-limited-response.ts`, whose private
`refusalResponse` and `requireWholeWait` it reuses (`:220-262`), with a longest wait of 86,400. The 401, 403 and 422
builders live in one new file, `lib/server/entitlement/entitlement-responses.ts`. The copy's log policy
`daily-allowance` matches `POLICY_NAME_SHAPE` (`account-log.ts:87`).
`DAILY_ALLOWANCE_REACHED_CODE` lives beside `MINT_LIMIT_REACHED_CODE` in `persistence/design-request-errors.ts:64-65`,
because the client compares it. **The client must read the 429's body once and compare it with both codes:**
`isLimitRefusal` calls `response.json()` (`fetch-configuration-repository.ts:120-135`), and a second call on the same
answer fails and reads as "not the limit" (coordinator).

### 2.10 Test shape

**Must pass unchanged** (organization 2), run by QA and the coordinator:

- `tests/app/api/designs/`: `mint-limiter`, `mint-exemption.world`, `qa-8f-refused-mint-through-the-route`,
  `qa-m13-w7a-mint-exemption`, `stamping-the-seeded-mint{,.world}`, `visitor-identity`,
  `qa-7e2-create-design-round-trip`, `write-authorization{,.adversarial}`, `payload-limits`, `qa-8g-save-limit`,
  `design-routes-exemption.world`, `qa-m13-w7b-design-routes-exemption`, `qa-m18-w1b-design-routes-organization`,
  `route-organization-unavailable`, `cross-site-refusal-organization`;
- `tests/app/api/account/kitchen-mutation-routes`, `own-account-organization`;
- `tests/persistence/qa-8f-mint-limit-code`, `mint-limit-reached`, `fetch-configuration-repository*`;
- `tests/app/qa-m10-r4b3-*`;
- `tests/lib/server/rate-limit/limit-line-callers-organization`. It mocks the resolver's answer with no kind
  (`:30-33`), but stubs `DIGEST_SECRET` short (`:38`), so its mint case answers 503 at the limiter (`:127-138`) before
  any kind is read.

**W4-1 for every suite.**

- `vitest.setup.ts` mocks both new store getters. Any organization a test has not registered as a consumer **throws**
  ("not a consumer: no allowance or pass store may be asked").
- So every existing organization-2 suite proves that no store is touched.
- W4's own files register organization 1's fakes (`FakeDailyAllowanceStore`, `FakePremiumPassStore`).

**New tests, per criterion in §5.** Sabotage runs in both directions (R6), on a green suite. Removing the behaviour
must turn the suite red; moving the correlate with the behaviour kept must leave it green.

- **Allowance, behaviour removed.** Delete the consumer spend: W4-2 and W4-3 go red. Run the spend for every kind:
  W4-1 goes red.
- **Allowance, correlate moved.** Set the figure to 3 through the variable with the spend kept: only the counts the
  tests expect at F = 3 change, and the F-parameterised cases stay green.
- **Save, behaviour removed.** Delete step 2's direct 409: W4-4's race case goes red. Read the pass before step 1:
  the laziness case goes red.
- **Save, correlate moved.** Place the injected `wall-lift` in a different column of the same kitchen: every W4-4 case
  stays green.
- **No client say.** Make `request-entitlements` read a header: W4-5 goes red.

**Properties.**

- **W4-5:** `fast-check` over extra header names and values, extra cookie names and values, query strings, and extra
  top-level body members. The arbitraries exclude the inputs the routes legitimately read: `cookie` names used by the
  session, token and visitor; `x-expected-revision`; `content-type`; `sec-fetch-site`; `origin`; `host` and the host
  source's header; and the network source's header.
  - **Random names alone cannot find a real leak** (coordinator). Mix in a fixed dictionary of names: `accountId`,
    `x-account-id`, `account_id`, `organizationKind`, `x-organization-kind`, `unlockedTiers`, `premiumPassExpiresAt`,
    `now`, `usedToday`, `newKitchensPerDay`. Mix in hostile values, one of them the id of a **second account that holds
    an unexpired pass and an unused allowance**. The "read a header" sabotage uses a name from this list.
- **W4-6 parity:**
  - For every `ms` from `Date.parse("0001-01-01T00:00:00.000Z")` to `Date.parse("9999-12-31T23:59:59.999Z")`,
    `allowanceDayOf(ms)` satisfies `requireAllowanceDay` **and** equals `new Date(ms).toISOString().slice(0, 10)`,
    run under a stubbed non-UTC `TZ` after a module reset (W2-6's method). Outside that range, the store's refusal
    becomes a 503.
  - `canUse(freeConsumerEntitlements(F), { kind: "new-kitchen", usedToday: u })` equals "`spendOne` with figure F
    spends", for F in 0..3 and u in 0..F+1.
    - Reach `u = F+1` by spending under figure F+1 first.
    - This is one case added to `packages/persistence/tests/support/daily-allowance-store-contract.ts`. It then runs on
      the fake offline and on Neon live.

**Live run: worthwhile and small.** The coordinator runs the one existing file
`neon-daily-allowance-store.live.test.ts`, in W3 §7's owner shape on `lemn_conf_m21_test`. It adds no live file and no
census entry. Nothing else in W4 needs a database (ADR 0006).

### 2.11 Static censuses the new files will meet

| Census [src] | Trips on | Action |
| --- | --- | --- |
| `tests/lib/server/module-state-census{.test,-entries}.ts` | the two new `storesByOrganization` maps | Two `storeMapOf` entries (shape `:118-123`), each with a getter test "answers the same instance for the same organization and another for another" |
| `tests/lib/server/log-organization-census*.ts` | any new module that writes `console` | None may: use `reportDesignRefusal`, `reportDesignFailure` and `reportAccountEvent` |
| `tests/lib/server/qa-m18-w7-no-default-organization.test.ts` | a numeric organization passed to `openScopedExecutor` or `getRepository`, or a `DEFAULT_ORG` name | Branch on kind; tests use the directory's organization |
| `tests/app/api/qa-m18-w1b-route-order.adversarial.test.ts` | a judge reached before the resolver | Unchanged order; new modules are handed `organization` |
| `tests/app/qa-m10-r4b3-r-d-allow-list.adversarial.test.ts` | `.save`, `.publish` or `getPriceStores` in `app/api/designs/route.ts` (`:18-19`) | Do not name them in the mint route |
| `tests/persistence/qa-8f-mint-limit-code.adversarial.test.ts` | a near miss of `MINT_LIMIT_REACHED` read as the limit | Unchanged; add the same near misses for the new code |
| route census `qa-m18-w1b-route-census` | a new route file | None added |
| `packages/persistence` write-site guard, predicate and live-suite censuses | new statements in `src/` or new live files | None added: W4 adds no persistence `src`, and the contract case rides the existing live files |
| `.env.example` tests | the new variable | The commented line of §2.5 |

## 3. Modules

New, under `lib/server/entitlement/`:

| File | Responsibility |
| --- | --- |
| `free-allowance-figure.ts` | §2.5 |
| `daily-allowance-store-instance.ts` | `getDailyAllowanceStore(organization)`: `NeonDailyAllowanceStore` over `openScopedExecutor`, one per organization (shape `lib/server/rate-limit/rate-limit-store-instance.ts`) |
| `premium-pass-store-instance.ts` | `getPremiumPassStore(organization)`, the same shape |
| `request-entitlements.ts` | `consumerEntitlementsOf({ nowMs, figure, passExpiresAtMs? })`; `spendNewKitchen({ organization, accountId, nowMs, entitlements })`; `passExpiryOf({ organization, accountId })`; `secondsToNextUtcDay(nowMs)` (1 to 86,400) |
| `cabinet-tiering.ts` | §2.8 |
| `premium-save-check.ts` | §2.7: answers `undefined` or the refusal |
| `entitlement-responses.ts` | §2.9: the 401, 403 and 422 builders |

Changed:

- `lib/server/organization/read-organization-or-refuse.ts`: the organization arm gains `organizationKind`, taken from
  the `Organization` that `resolveRequestOrganization` already returns (`request-organization.ts:25-27`). It is
  additive, and both wrappers pass it through.
- The mint and save routes, the duplicate route, `kitchen-mutations.ts`, `rate-limit/rate-limited-response.ts` (the
  429 builder), and the two client files.

## 4. Slices

One implementer, one tree, in order. Freeze the tree between slices (R1); never use `git stash`, `checkout --`,
`reset --hard` or `clean` (R2). Paired tests sit under `tests/` and mirror `src/`, and do not count toward the limit.

| Slice | Items (max 5) | Production files (exact ownership) | Paired tests and support | Reading |
| --- | --- | --- | --- | --- |
| **S1 Foundations** | (1) `organizationKind` on the resolver's answer; (2) the figure reader; (3) the two store instances; (4) `request-entitlements.ts`; (5) W4-6 parity | `organization/read-organization-or-refuse.ts`; `entitlement/free-allowance-figure.ts`, `daily-allowance-store-instance.ts`, `premium-pass-store-instance.ts`, `request-entitlements.ts` (new); `.env.example` (one commented line) | `tests/lib/server/entitlement/*` (new); `tests/support/{vitest.setup,request-world,request-world-state}.ts` (the throwing getters, §2.10); `tests/lib/server/organization/directory-for-tests.ts` (a consumer organization with id 1, `kind: "consumer"`, and a mapped host); `tests/lib/server/module-state-census-entries.ts`; `packages/persistence/tests/support/daily-allowance-store-contract.ts` (one case) | This plan §1, §2.2, §2.4–§2.6, §2.10, §2.11; parent §6.2, §6.5 (with corrections); W3 plan D4, D5, D6, R4, R5; ADR 0197 d3, d6, d7, d9; M18 §7 W3 rulings (f), (g), (h); `packages/persistence/src/{daily-allowance-store,premium-pass-store,neon-daily-allowance-store,fake-daily-allowance-store,fake-premium-pass-store}.ts`; `packages/configurator-domain/src/entitlement/{entitlements,resolve-entitlements,daily-allowance}.ts`; `rate-limit/{rate-limit-store-instance,network-source}.ts`; `store-per-organization.ts`; `organization/{read-organization-or-refuse,request-organization}.ts`; `tests/support/vitest.setup.ts`, `request-world*.ts`; `tests/lib/server/server-source-support.ts` |
| **S2 Mint** | (1) consumer order §2.3; (2) 401 and 403; (3) spend and 429; (4) 503s; (5) client maps `DAILY_ALLOWANCE_REACHED` to `MintLimitReachedError` | `app/api/designs/route.ts`; `rate-limit/rate-limited-response.ts` (the 429 builder); `entitlement/entitlement-responses.ts` (new; S2 writes 401 and 403); `persistence/design-request-errors.ts`; `persistence/fetch-configuration-repository.ts` | `tests/app/api/designs/consumer-mint*.test.ts` (new); `tests/persistence/daily-allowance-code.adversarial.test.ts` (new) | §2.2, §2.3, §2.4, §2.9; ADR 0147 (amendments of 2026-10-08, the 2026-10-09 note, 2026-12-12), ADR 0155 §5, §6, §7, §9, ADR 0172 D8, ADR 0187 §1; `route.ts`; `account/{design-owner,current-session,require-capability}.ts`; `rate-limit/{rate-limited-response,limit-exemption,utc-window}.ts`; `design-failure-log.ts:51-67,129-175`; `persistence/{fetch-configuration-repository,design-request-errors}.ts`; `room/use-generation.ts:1-13,46-55`; `tests/app/api/designs/mint-limiter.test.ts` (the order it pins) |
| **S3 Copy** | (1) the kind reaches `duplicateOwnKitchen`; (2) the order of §2.3, *The copy's order*: existence under the account after both buckets, 404 with no spend; (3) the spend; (4) 429 via `rateLimitedResponse`, plus the log policy; (5) a copy and a mint share one count | `app/api/account/kitchens/[id]/duplicate/route.ts`; `account/kitchen-mutations.ts` | `tests/app/api/account/consumer-copy*.test.ts` (new) | §2.1, §2.2, §2.6, §2.9; ADR 0147 (its intent, *"a copy is a mint"*, `rate-limit/limit-policy.ts:291`); ADR 0172 D7; `kitchen-mutations.ts`; `account/{own-kitchen-session,account-responses,account-log}.ts`; `repository.ts:61-77`; `packages/persistence/src/account-kitchen-statements.ts:165-198`; `configuration-statements.ts:249-261` |
| **S4 Save** | (1) `cabinet-tiering.ts` and its sweep; (2) the four lazy steps of §2.7; (3) the direct 403 and 409 of step 2; (4) whose pass, and 422; (5) a pass failure answers 503 | `entitlement/cabinet-tiering.ts`, `premium-save-check.ts` (new); `app/api/designs/[id]/route.ts`; `entitlement/entitlement-responses.ts` (S4 appends the 422 builder) | `tests/app/api/designs/consumer-save*.test.ts` (new); `tests/lib/server/entitlement/{cabinet-tiering,premium-save-check}.test.ts` (new) | §2.6–§2.9; parent §6.3 (with corrections), §12.2 R2–R4, R11; W2-1, W2-4; ADR 0019 d1, ADR 0114 H2, ADR 0172 D9, ADR 0178 (amended 2026-11-08, items 1 and 6); `[id]/route.ts`; `neon-configuration-repository.ts:79-121,223-246,334-395,474-509`; `configuration-statements.ts:90-177,236-261`; `design-errors.ts:40-100,137-195`; `packages/configurator-domain/src/entitlement/{added-gated-placements,placement-tier,cabinet-tier}.ts` |

**S4 is the riskiest slice** (four interleavings), so a mini-review follows it before QA (WORKFLOW, *Scope discipline*).
W4-1 and W4-5 are written as the slices land: S1 provides the throwing getters, and each later slice adds its own
property file.

## 5. Acceptance criteria (W4's own; corrections to the parent's W4-1…W4-5 listed after)

- **W4-1 (no change for organization 2).**
  - Under organization 2, the mint, the copy, `PUT` and `PATCH` answer anonymous, client, operator and administrator
    callers exactly as at `44f45605`: statuses, cookie names and attributes (values aside), and body shapes.
  - Neither store getter is called (the throwing getters of §2.10).
  - No `loadEditable` is made by a save.
  - **With `wall-lift` injected as premium, an organization 2 `PUT` and `PATCH` that add it answer 200**, with no
    `loadEditable`, no session read for entitlements and no pass getter call. Without the injection this proof is empty:
    every real type is basic, so step 1 of §2.7 returns before any getter. Sabotage: remove the kind gate on the save,
    and this case goes red (coordinator, 2026-12-26).
  - Every suite listed in §2.10 passes with no edit.
- **W4-2 (consumer mint).**
  - No session answers 401 `SIGN_IN_REQUIRED`. A session without `design.edit.own` (unconfirmed address, operator,
    administrator, exempt or not) answers 403. Either way: no `designs` row, no usage row, no cookie. ADR 0147's bucket
    counts it as it counts every mint.
  - A confirmed client's first mint of the UTC day answers 201 and stores that account. The (F+1)th answers 429
    `DAILY_ALLOWANCE_REACHED`, with `Retry-After` equal to the whole seconds to the next UTC midnight (1 to 86,400), and
    mints nothing.
  - F = 0 refuses the first mint.
  - A refused spend resolves no visitor, reads no defaults and sets no cookie.
  - A request ADR 0147's bucket refuses never calls `spendOne`.
  - A store throw, or a misconfigured figure, answers 503 `MINT_UNAVAILABLE` and mints nothing.
  - The day key changes at `T00:00:00.000Z`: a frozen clock either side.
- **W4-3 (copy counts).**
  - In organization 1, a copy spends the same count as a mint: mint then copy at F = 1 refuses the copy, and copy then
    mint refuses the mint.
  - At the figure, the copy answers 429 `{ status: "rate-limited" }` with the wait, and nothing is copied.
  - A copy of an unknown, foreign, hidden or deleted id answers 404 **without spending**.
  - Both copy buckets are asked before the spend.
- **W4-4 (save check, with `wall-lift` injected).**
  - A free account's `PUT` adding P answers 422 `PREMIUM_CABINET_LOCKED`. `saveAuthorized` is not called, and the
    stored revision is unchanged.
  - Saving a stored design that already holds P, with an unrelated edit or with P moved, answers 200.
  - Removing one P and adding a basic body answers 200.
  - With an unexpired pass, adding P answers 200. With `expiresAt = now` it is refused; with `now + 1 ms` it is accepted
    (frozen clock).
  - A save with a wrong credential, or a stale or future `x-expected-revision`, answers today's 403 or 409 even when it
    adds P (no oracle, no fall-through).
  - A candidate with no gated placement makes no `loadEditable`, no session read and no pass read. A candidate with
    gated placements and no premium addition makes no pass read.
  - A pass store throw on a save adding P answers 503, and nothing is written.
  - A write-token save from a signed-out browser adding P is refused, even if the design's owner holds a pass.
- **W4-5 (no client say).** Property, as in §2.10. No added header, cookie, query or body member changes any answer of
  W4-2 or W4-4. An added top-level body member is refused 400 by the strict schema, never accepted with premium.
- **W4-6 (parity).** The two properties of §2.10. Sabotage: dropping `timeZone: "UTC"` turns the day property red
  (through the `toISOString` equality, not the shape check); changing the fake's `used >= figure` to `used > figure`
  turns the count property red.
- **W4-7 (censuses).** Every row of §2.11 is green, with its action taken. The new modules import no `Fake*` from
  persistence: a source test over `lib/server/entitlement/`.

**Corrections to the parent plan (that file is not edited here); where its text and the source disagree.**

1. **§7 W4 row, files.** The kind is discarded today (`read-organization-or-refuse.ts:32-33`), so W4 also changes that
   file and the duplicate route. The browser needs
   `persistence/{design-request-errors,fetch-configuration-repository}.ts`.
2. **§6.5 *"shown as the existing `limited` hand-off"*** holds only with W4's client change (ADR 0155 §9; §2.9).
3. **W4-1** gains the copy route, `PATCH`, operator and administrator callers, "no pass-store call", and "no extra
   design read".
4. **W4-2.** *"Writes no counter"* becomes *"no allowance row"*, because ADR 0147's bucket counts it (§2.3). *"The
   sign-in refusal"* becomes 401 or 403.
5. **W4-3** gains the shared count and "no spend on 404".
6. **W4-4.** The injected type is `wall-lift`, not a type the fixture resolves to (§12.2 R11b). It gains the no-oracle,
   no-fall-through, laziness and whose-pass cases.
7. **The W4 note *"judge a save against the stored revision named by `x-expected-revision`"*** is safe only with §2.7
   step 2's direct 409; without it, a future revision lands unjudged.
8. **§10's regeneration risk** understates Step 1: each composition and each preset copy mints (§9).
9. **W4-6 and W4-7 are new.** They cover the W4 notes on parity, and the censuses.

## 6. Reading lines for QA and reviewers

- **QA:** this plan §1, §2, §5; parent §2 *Must not happen*, §6.3, §6.5, §12.2 R11;
  `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes* and *Three guards that look
  thorough and cannot fail*; ADR 0006, 0151, ADR 0155 §6 and §9; the slices' diffs and paired tests;
  `tests/support/vitest.setup.ts`; `tests/persistence/qa-8f-mint-limit-code.adversarial.test.ts`. QA writes the
  interleaving tests of §2.7 step 2 itself.
- **Logic reviewer:** this plan §2.2–§2.7; parent §6.2–§6.5 with their corrections; ADR 0147 (all amendments),
  ADR 0155 §5, §6, §9, ADR 0172 D7–D9, ADR 0187 §1, ADR 0197 d3, d4, d6, d9;
  `packages/configurator-domain/src/entitlement/*`; the diff.
- **Clean-code reviewer:** `best-practices/engineering-conventions.md`; this plan §3 and §4; the diff. Check the
  `selectNetworkSource` pattern, no flag argument in `mintDesignRow`, and organization 2's path unchanged where §2.3
  says so.
- **Security reviewer:** this plan §1, §2.2, §2.6, §2.7, §2.9; ADR 0019 d1, d5; ADR 0114 H2; ADR 0155 §5–§7;
  ADR 0172 D9; ADR 0178 (amended 2026-11-08); ADR 0197 d2, d6–d8; M18 §7 W3 rulings (a)–(h)
  (`milestones/done/M18-multi-tenant-foundation.md:551-575`); W3 plan D4, D5, D7; the diff. Ask whether any account id
  or entitlement input is reachable from the request, whether the 422 is an existence or content oracle, and whether
  any path writes unjudged.

## 7. Verification

QA, then the coordinator, run these with `rtk proxy`, each with its output quoted:

```sh
pnpm --filter @lemnaria/configurator-domain run build
pnpm --filter @lemnaria/persistence run build
pnpm --filter @lemnaria/web exec vitest run --config vitest.config.ts tests/lib/server tests/app/api \
  tests/app/qa-m10-r4b3-* tests/persistence
pnpm --filter @lemnaria/persistence exec vitest run --config vitest.config.ts \
  tests/fake-daily-allowance-store.test.ts   # the contract's fake arm; its Neon arm is neon-daily-allowance-store.live
pnpm --filter @lemnaria/web run typecheck && pnpm --filter @lemnaria/web run lint
pnpm --filter @lemnaria/persistence run typecheck
pnpm format:check
```

- The sabotage pairs of §2.10 are run on a green suite (R6).
- Live: the one file named in §2.10, in W3 §7's owner shape.
- `pnpm ci:local` waits for the milestone's end (WORKFLOW step 6, narrowed 2026-12-11).

## 8. For the scribe after W4 commits

- **ADR 0147, dated amendment.** In a `consumer` organization the mint and the account copy also spend one unit of a
  per-account daily allowance: figure `CONSUMER_FREE_NEW_KITCHENS_PER_DAY` (default 5 since 2026-12-27, was 1 when W4 was built; 0 to 2,147,483,647,
  misconfigured fails closed), UTC day, asked after this record's bucket and the account check and before the visitor,
  token, defaults and row. The bucket (20, Chișinău day, block, per organization) is unchanged; a request it refuses
  spends nothing. Beyond the figure: 429 `DAILY_ALLOWANCE_REACHED` (the copy: the account wire's `rate-limited`). The
  consumer mint needs a signed-in client with a confirmed address (401, 403). The count is of attempts, never given
  back; a lost spend reply or a failed insert costs one unit; no idempotency key (§2.4). ADR 0187's exemption covers
  the bucket only. Manufacturers are never asked.
- **ADR 0155 §9, dated note:** a mint 429 is the day's limit for `MINT_LIMIT_REACHED` or `DAILY_ALLOWANCE_REACHED`,
  compared exactly.
- **ADR 0172 D8, dated note:** in a consumer organization every mint stores its account; no anonymous mint.
- **Other records:** parent §7 W4 row, §8 W4 and §10, per §5 and §9 here; STATUS.

## 9. Risks

- **A lost spend reply, or an insert failure, costs one unit** (§2.4; the whole day only at figure 1, which was the
  default until 2026-12-27 and is now 5). The browser retries a 503 into `limited`. Accepted and recorded.
- **Each Step 1 composition and each preset copy mints a row** (`room/use-generation.ts:1-12`), and each still uses one
  unit. At the default of 1 a consumer composed once a day; **since 2026-12-27 the default is 5**, so five a day (owner
  decision; only the number changed). Parent §10's *"can regenerate inside one minted design without limit"* does not hold
  for Step 1 [src]. Whether any in-editor regeneration exists was not checked [inf].
- **A write-token save from a signed-out pass holder cannot add premium.** This fails closed; signing in fixes it.
- **The copy's existence check races a hide or a delete.** The spend lands and the copy answers 404. This is rare and
  errs high.
- **A copy carries premium bodies into a new row with no save check.** That follows §6.3's "additions relative to the
  stored revision": the copy adds nothing to its source. A lapsed pass holder can therefore multiply premium kitchens,
  one allowance unit each. See Q-W4-1.
- **The shared resolver type gains a field.** Every design and account route reads it; the call sites were not
  counted. The field is additive. The test mocks that omit it stop at the
  limiter (§2.10) or serve only refusals given before the kind is read (coordinator's grep, 2026-12-26).
- **Organization 1 is unreachable live** until the host gate opens (parent §10). W4 is proved on fakes and on one live
  store file.
- **A merge before the apply makes every consumer mint answer 503** (ADR 0204; W3 R3). Lemnaria is unaffected.
- **Known limit, added 2026-12-27: the allowance is per account, not per person.** One person with several confirmed
  accounts has several allowances. It is bounded by the per-network mint limit (ADR 0147's bucket) and by the
  registration limits, and changing networks avoids both. **Accepted for now by the owner, 2026-12-27** (§10, Q-W4-5).
- **Superseded 2026-12-27 (answered): the default of 1 refused a second composition.** The owner accepted the
  recommendation to raise it; the default is now 5 (§10, Q-W4-4).

## 10. Owner questions (none blocking; work proceeds on each recommendation)

| # | Question | Recommendation |
| --- | --- | --- |
| Q-W4-1 | May a free account copy its own kitchen that holds premium bodies from a lapsed pass? | **Yes:** a copy is neither an insert nor a swap (Q8). Revisit if abuse shows. |
| Q-W4-2 | May organization 1's staff or owner create kitchens through the consumer mint? | **No:** they hold no `design.edit.own`, so 403. They use the working copy. Revisit at M20 |
| Q-W4-3 | Whose pass judges a save: the signed-in saver's, or the design owner's? | **The saver's.** It needs no new read and fails closed. The owner's would need `loadEditable` to return `account_id`. Built so (ADR 0172, dated note on D9) |
| Q-W4-4 | **ANSWERED by the owner, 2026-12-27 ("yes I accept recomendations"): raise it; the default is now 5** (commit `d4e97fc3`, `DEFAULT_FREE_NEW_KITCHENS_PER_DAY` in `free-allowance-figure.ts`, no environment variable added or changed). Composing in Step 1 and copying a preset still each use one unit; only the number changed. The text of the row below is the question as put, kept as history. At the default figure of 1, should composing again be refused for the rest of the UTC day? | **Open to the owner; built at the default of 1.** Every Step 1 composition and every preset copy mints a kitchen, and a consumer mint spends the day's allowance. So after one composition, composing again, for instance after changing the room, answers 429 `DAILY_ALLOWANCE_REACHED`, the client shows `limited`, and nothing is offered again until the next UTC day. The same holds for a preset copy, and a mint and an account copy share one count. Source-verified: `apps/web/src/room/use-generation.ts:1-13` (a composition is a mint then a save; a preset copy is "the same mint-then-save"), `:226`, `:195`, `:372`; `consumer-mint.ts`; `free-allowance-figure.ts:4`. Whether the editor has an in-editor regeneration that avoids the mint was not checked. The figure is configuration, so a higher value needs no code. The owner may also rule that a composition inside one design is not a new kitchen |
| Q-W4-5 | **Accepted by the owner, 2026-12-27.** The allowance is per account, so one person with several confirmed accounts has several (§9) | **Accepted for now.** Bounded by the per-network mint limit and the registration limits |

## 11. Outcome (2026-12-27)

Evidence tiers: **[coord]** run by the coordinator and relayed to the scribe, who ran nothing; **[src]** read by the
scribe at the tree of `7fe98cf9`.

**Shipped on the branch** (not pushed, not merged, not on preview or production):

| Commit | Slice (named as §4 names the slices; the scribe did not read the diffs) |
| --- | --- |
| `99781625` | S1: the figure reader, the two store instances, the resolver's organization kind |
| `f1425be8` | S2: the consumer mint (401, 403, spend, 429) and the client's mapping of `DAILY_ALLOWANCE_REACHED` |
| `d4e78b0e` | S3: the account copy spends the same allowance |
| `09686340` | S4: a consumer organization's save may not add a premium cabinet its saver cannot use |
| `7fcfca8a` | QA: interleavings, wrong-organization reads and the retry count |
| `aff5f37e` | Review fixes: no gated save goes unjudged, one answer for a malformed allowance figure |
| `7fe98cf9` | Closing: QA's files split by concern and the review round's cases added (the only one of the seven with the commit hook on; the six before it used `--no-verify`) |

**Reviews:** logic, clean code and security; no blockers [coord].

**Verification [coord], at the tree of `7fe98cf9`:**
- `apps/web`, `tests/app`, `tests/lib/server`, `tests/persistence`, `tests/support`: 762 files, 19,310 passed, 2 skipped.
- Persistence fake allowance store: 56 passed.
- Builds, typechecks, web lint and `format:check`: exit 0.
- Live on `lemn_conf_m21_test`, owner shape: `neon-daily-allowance-store.live` 53 passed, `daily-allowance-concurrency.live`
  12 passed; the state summary before and after was identical.
- **Not run:** `pnpm check`, `pnpm ci:local`, e2e, CI, any browser check, the test audit (owed at the milestone's close).

**Deviations from this plan, with the reason:**
- A kind outside the union answers the platform's 500 on the mint and the save, not the route's 503 (§2.6): both
  handlers rethrow after logging. The copy answers 503.
- A gated save with an id not of a design id's shape answers 403 itself (§2.7), where §2.7 step 2 said it goes on to
  today's path. No row is read, and nothing is written.
- Corrections listed in §5 for the parent plan are applied to it (parent §7 W4 row, §8 W4, §10).

**Documentation updated:** ADR 0147 (amendment 2026-12-27), ADR 0155 (note on decision 9), ADR 0172 (notes on D8 and D9),
the parent plan, `docs/STATUS.md`.

**Deferred:** W5 (the editor: locks, the `limited` wording, no prices) and W6 (English), not started and not asked for; the
test audit and `pnpm ci:local` at the milestone's close; the owner's apply of `0061` and `0062` with grants before the
merge, and the undoing of the test-database guard (parent §11).

**Added 2026-12-27, after the closing commit (owner decisions; the text above is the outcome at `7fe98cf9`):** Q-W4-4
answered, the default figure is now 5 (`d4e97fc3`); Q-W4-5 accepted. Neither is owed before launch any more. W5 is
in progress (see `M21-W5-editor-plan.md`; no code yet), so "W5 not started" above is superseded. The coordinator ran
web `tests/lib/server/entitlement`, `tests/app/api/designs` and `tests/lib/server/account` after the change: 87 files,
2,614 passed [coord; relayed, the scribe ran nothing].

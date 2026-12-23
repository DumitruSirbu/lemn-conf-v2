# M23 W3 — The platform ceiling (dispatch plan)

> **STATE 2026-12-23: BUILT, DATABASE CHECKS PENDING. Not closed, not done; do not archive.** S1 to S3 are written,
> passed adversarial QA and review (logic, clean-code), with the review fixes in `6d11ccca`. Commits start at `233d4d90`
> on M23's local branch; nothing pushed [git: the branch's reflog]. The rest of this file is the dispatch plan as written.
> **Owed:** `0058` and its grant (slice I, not written); every live test (`migration-0058`, the Neon store, the prune);
> `pnpm check`, `pnpm ci:local`, a production build, e2e. **Deploy order:** `0058` and its grant first, then the code:
> before that every mail is sent uncounted with an error line each, and the nightly prune answers `503`. No W2 or W3 code
> is deployed before `0057`, `0058` and both grants are applied and checked. Gate numbers: [`STATUS.md`](../STATUS.md).
> **Open owner questions (§15): Q7's figures, D8's fail-open, the Chișinău day beside the UTC day: recommended, built
> on, owner has not ruled.** Dated notes written on ADR 0197 d13 and ADR 0187 d6.

> **PLANNED 2026-12-23. Runs in parallel with [W2](M23-W2-settings-and-languages-plan.md)**, at the coordinating
> session's request. Parent: [M23](M23-organization-sign-up.md) §5.5, §6 row W3, §7 W3-1 to W3-5; M18 Q7.
> **File ownership, the seam slice P0, the integration slice I and the run order for both waves are in
> [W2 §6](M23-W2-settings-and-languages-plan.md#6-joint-part-ownership-seams-integration-and-run-order-w2-and-w3)**,
> and only there. **No database exists for M23**: `0058` and every live test are written by I and not run, so W3 ends
> as **"built, database checks pending"** (§12). **Tier: Full** (parent). The parent wins where this file disagrees,
> except where §15 records a departure.

**Evidence tiers.** **[src]** read in this tree at `4bde7842`. **[doc]** a named record. **[inf]** the architect's
reasoning. Short paths: `PER` = `packages/persistence`, `WEB` = `apps/web/src`, `SRV` = `apps/web/src/lib/server`,
`WT` = `apps/web/tests`.

## 1. Goal

One count for resources that every organization shares. Beside each organization's own buckets, a second, higher bucket
is counted with no organization, so a client cannot multiply a limit by the number of organizations it can reach (M18
Q7, ADR 0197 d13). In W3 the ceiling guards every mail the platform sends, because one sender serves all organizations.
It also defines the sign-up and directory-miss ceilings that W4 and W5 wire. **Lemnaria's mail is unchanged below the
ceiling (M-1).**

## 2. Scope

**In:** the counter store (Neon, fake, contract); the platform key; a closed set of ceilings with their figures; the
judge; the mail ceiling at the two sender factories; the nightly prune of the platform table.

**Out**
- `0058`, its text and live tests, the grants and the live-suite registrations. They are in I
  ([W2 §6.3](M23-W2-settings-and-languages-plan.md#63-i--integration-last-one-owner-full-with-the-security-reviewer)),
  written from §5.
- The callers of the sign-up and miss ceilings, and the sign-up route's `429` (W4, W5).
- An organization's override of a figure (P2/P3, backlog 377). The preset, mint and save ceilings (M20 W7).
- Any edit to a sending path (`queue-account-mail.ts`, `contact-production-ports.ts`, the digest route): W2 and W2b own
  those.

**Must not happen**
- A ceiling's key that holds an organization, or a ceiling counted in `rate_limit_counters`.
- A ceiling judged through `effectiveFigureOf`, or an organization's policy judged as a ceiling.
- A mail the ceiling refused that is marked sent, recorded as digested, or queued a second time.
- A change to any member of a message the ceiling lets through, or to its outcome (M-1).
- Mail stopped because the counter cannot answer (D8).
- `0058` applied to any database from W3's worktree. It must follow `0057` in number order, and applying it first
  leaves a ledger the runner cannot complete.
- An edit to a file W2 owns, or a write outside the W3 worktree. A database touched, or an environment variable set,
  changed or removed.

## 3. Facts the wave rests on

- **Every production mail goes through one of two factories.** `createMailSender` serves the contact notice
  (`contact-production-ports.ts:91`) and the digest (`staff-change-digest/route.ts:181`). `createCustomerMailSender`
  serves account mail (`queue-account-mail.ts:80`). Only those two factories import an adapter or the fake [src: grep].
- **A refused send is already "not sent" on all three paths.**
  - The digest claims its day, sends, and records entries only after the send succeeds. A failed send answers
    `DIGEST_SEND_FAILED` and records nothing (`run-staff-change-digest.ts:114-140, 266-274`).
  - Account mail reports a failed outcome as `unavailable` and never queues it again (`queue-account-mail.ts`).
  - Both [src].
- **The outcome kinds are a closed list of seven, and one of them is `quota-spent`** (`mail-sender.ts`; ADR 0154 d1).
  ADR 0164 d8 says `quota-spent` is not retried automatically [src, doc].
- **No per-organization mail figure exists.** Every mail figure counts per address, 5 a day
  (`limit-policy.ts:180-191`). ADR 0164 d8 puts the sender's limit at "about 500 recipients a day" [src; doc, itself
  marked inf there].
- **Only `limit-policy.ts` may read `.figure` or a `*_FIGURE` constant** (`policy-figure-read-census.test.ts`) [src].
- **An organization's key digests its id** (`enforce-rate-limit.ts:173-190`), and `keyed-digest.ts` holds a closed list
  of purposes, each with exact fields [src].
- **The `RateLimitStore` port names no organization**, but `FakeRateLimitStore` and `rate-limit-store-contract.ts` are
  bound to one, and the contract needs a rival organization [src].
- **`0007`'s table keeps `window_end`**, because windows differ in length (a Chișinău day is 23 to 25 hours). The prune
  needs it [src].
- **`tenant-store-census.test.ts` lists every source file that opens a raw connection**, with the owner `platform` for
  non-tenant files [src].
- **Web tests replace each store instance in the shared setup** (`WT/support/vitest.setup.ts:66-80`), so a factory that
  counts would otherwise reach Neon in every mail test [src]. P0 gives W3 its own setup file
  ([W2 §6.2](M23-W2-settings-and-languages-plan.md#62-p0--seams-first-light-qa-plants)).

## 4. Decisions

| # | Decision | Why, and what was rejected |
| --- | --- | --- |
| D1 | **The `RateLimitStore` port is reused.** A new Neon store runs organization-free statements over a raw application connection (`openApplicationDatabase`, as the directory does). A new fake holds no organization. The contract's single-store half is extracted from `rate-limit-store-contract.ts` and runs on both; the two-organization half stays where it is | One port, one contract. Rejected: a second interface, which would duplicate ADR 0149's promises |
| D2 | **The statements mirror `rate-limit-statements.ts` without the organization guard**: rows in key order, the window-end conflict refused through the table's own check, the prune locking by key then start (ADR 0149). Hits repeat on a cold start only; the prune repeats on any transient failure | Same deadlock rule, same "may count high, never low" |
| D3 | **A new digest purpose, `platform-rate-limit-bucket`, with the fields `policyName`, `subjectKind` and `subject`**, and no organization | A ceiling's key cannot carry an organization even by mistake: the closed field list refuses it (`DigestFieldsError`) |
| D4 | **A closed set `PLATFORM_CEILINGS` of type `PlatformCeiling`, in `limit-policy.ts`**, apart from `ALL_LIMIT_POLICIES`. Its figure is read by `platformCeilingFigureOf` in the same file. No override applies | The figure census stays whole. `isOwnPolicy` answers false for a ceiling, and `isOwnCeiling` answers false for a policy |
| D5 | **Figures: §4.1.** The mail ceiling has an e2e twin, chosen by `LEMNARIA_E2E_RATE_LIMIT_POLICY` as the mint's is, refused beside `CLIENT_NETWORK_SOURCE` as `choosePolicy` refuses it | Q7's figures, recommended, built on, the owner has not ruled |
| D6 | **`enforcePlatformCeiling(request)` answers a `RateLimitDecision`**: it counts, then judges, with `enforceRateLimit`'s guards (a made subject, an own ceiling, a usable deadline) | The decision shape the `429` builders already read, so W5 adds no new response |
| D7 | **The mail ceiling is a decorator applied inside both factories, to whatever sender they build (the fake included), at every `send`.** It counts one hit in the platform mail bucket. If refused, it answers `quota-spent` and does not call the inner sender. If allowed, it passes the same message to the inner sender and returns its outcome | It reaches all three paths with no edit to them (§3), and no outcome kind is added, so ADR 0154 d1 is untouched. Rejected: wiring at the three paths (parent), which collides with W2 and W2b |
| D8 | **When the counter cannot answer** (rejects, or passes `PLATFORM_MAIL_CEILING_DEADLINE_MS`, 1,000 ms, the bound `submit-contact.ts:269` already gives the sent mark), **the mail is sent** and one line, `platform-ceiling-unavailable`, names the ceiling and the cause. As built, the same holds for every other way the judge can fail: the test flag set beside `CLIENT_NETWORK_SOURCE`, a missing digest secret, and anything thrown. The first two last until someone acts, with a line for each mail | M-1: if `0058` or its grant is late, Lemnaria's mail must not stop. The sender's own limit remains the backstop. Rejected: failing closed, which is ADR 0155's rule for the mint, where a write is at stake |
| D9 | **A refusal writes one line, `platform-ceiling-refused`, naming the ceiling.** Neither line names an organization or a recipient | Platform-wide by nature, so the log census allowlists it |
| D10 | **The prune gains one platform step** after the organizations, with the same cutoffs. A failed platform step answers `503` with the existing code and one line. The organizations are pruned whatever the platform step does, and the reverse. The answer's body always holds the platform's result (QA, 2026-12-23) | No organization to iterate (parent §5.5) |
| D11 | **One platform store per process**, made on first use, never at import | As `rate-limit-store-instance.ts`. The state census classes it as holding no tenant data |

### 4.1 The ceilings

| Ceiling | Counted per | Window | Figure | Source |
| --- | --- | --- | --- | --- |
| `platform-signup-submit-by-block` | network block | Chișinău day | 5 | Q7, recommended |
| `platform-signup-submit-by-address` | e-mail normal form | Chișinău day | 3 | Q7, recommended |
| `platform-signup-availability-by-block` | network block | 60 min | 60 | Q7, recommended |
| `platform-signup-verify-by-block` | network block | 60 min | 20 | **Proposed here** [inf]; Q7 has none |
| `platform-signup-page-by-block` | network block | 60 min | 300 | **Proposed here** [inf]; Q7 has none |
| `platform-directory-miss-by-block` | network block | 60 min | 60 | **Proposed here** [inf]; Q7 has none |
| `platform-mail-sent` | the whole platform (one bucket) | UTC day, as every mail figure | 400; e2e twin 10,000 | **Proposed here** [inf]: below ADR 0164 d8's about 500. Q7's "10× the per-organization figure" has no referent (§3) |

The six sign-up and miss ceilings have no production caller until W4 and W5. They are written now because the figures
are one owner question (Q7) and belong in one diff. The clean-code reviewer is told this.

## 5. Migration `0058` (a specification; slice I writes the file)

Name: `0058_create_platform_rate_limit_counters.sql`. **Unattended: it must clear the screen and is not in
`ATTENDED_MIGRATIONS`.** It is `0007`'s shape under new names, with the same header warnings (apply before the code;
the grant is a separate owner step; frozen once applied):

```sql
create table if not exists platform_rate_limit_counters (
  bucket_key text not null
    constraint platform_rate_limit_counters_bucket_key_is_sha256 check (bucket_key ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  window_end timestamptz not null,
  hits integer not null
    constraint platform_rate_limit_counters_hits_is_positive check (hits > 0),
  primary key (bucket_key, window_start),
  constraint platform_rate_limit_counters_window_is_not_empty check (window_end > window_start)
);
create index if not exists platform_rate_limit_counters_window_end
  on platform_rate_limit_counters (window_end);
```

- No `organization_id` and no policy (ADR 0197 d9, d13). I adds it to the live `PLATFORM_TABLES`, which W9-4 exempts.
  `tenant-table-agreement.ts` needs no exclusion, because the table has no `organization_id` column.
- **Grants (I's runbook section):** `grant select, insert, update, delete on platform_rate_limit_counters to
  app_designs;`. Delete is for the prune, which runs as `app_designs`.
- **Order:** after `0057`, which is attended. On the test database the runner applies both in number order.
  Elsewhere `0058` waits behind the owner's `0057`.
- **Preflight, owner, read-only:** `select to_regclass('public.platform_rate_limit_counters');` should return null.
  Anything else means stop.

## 6. Slices

**W3 owns** `PER/src/platform-rate-limit-statements.ts`, `neon-platform-rate-limit-store.ts`,
`fake-platform-rate-limit-store.ts`, `platform-rate-limit-exports.ts` (after P0); `SRV/rate-limit/bucket-subject.ts`,
`SRV/digest/keyed-digest.ts`, `SRV/rate-limit/limit-policy.ts`, `SRV/rate-limit/enforce-platform-ceiling.ts`,
`SRV/rate-limit/platform-rate-limit-store-instance.ts`, `SRV/mail/platform-mail-ceiling.ts`,
`SRV/mail/create-mail-sender.ts`, `SRV/mail/create-customer-mail-sender.ts`, `SRV/rate-limit/prune-rate-limits.ts`,
`WEB/app/api/cron/prune-rate-limits/route.ts`. Tests: `PER/tests/support/rate-limit-store-contract.ts`,
`PER/tests/tenant-store-census.test.ts`, every new W3 test, `WT/support/platform-ceiling.setup.ts`,
`WT/lib/server/platform-ceiling-census-entries.ts`, `WT/lib/server/platform-ceiling-log-entries.ts` (the last three
after P0), and the existing tests of the files above. **I writes for W3:** `0058`, `migration-0058-text.test.ts`,
`migration-0058.live.test.ts`, `neon-platform-rate-limit-store.live.test.ts` (the basics on Neon, and W3-2),
`platform-rate-limit-prune.live.test.ts` (W3-5), and W3's entries in I's shared files. Order: **S1 → S2 → S3**, each
gated by its QA; timing in [W2 §6.4](M23-W2-settings-and-languages-plan.md#64-run-order-at-most-three-agents-at-once).

| Slice | Work | Production files | Tests to write or change | Reading |
| --- | --- | --- | --- | --- |
| **S1 Counter store** | D1, D2 | `PER/src/platform-rate-limit-statements.ts`, `neon-platform-rate-limit-store.ts`, `fake-platform-rate-limit-store.ts`, `platform-rate-limit-exports.ts` | Extract the single-store half of `rate-limit-store-contract.ts` and run it on the new fake and on the mocked Neon driver; statement-text tests (only `platform_rate_limit_counters` is named, with no `organization_id` and no `app.org_id`); the `platform` entry in `tenant-store-census.test.ts` | §4 D1, D2; §5; ADR 0149; ADR 0019 d3, d5; `0007`; `rate-limit-statements.ts`; `neon-rate-limit-store.ts`; `neon-organization-directory.ts` (raw connection); `tests/support/mocked-neon-query-driver.ts` |
| **S2 Judge and ceilings** | D3 to D6, D11; §4.1 | `SRV/rate-limit/bucket-subject.ts` (a whole-platform subject), `SRV/digest/keyed-digest.ts`, `SRV/rate-limit/limit-policy.ts`, `SRV/rate-limit/enforce-platform-ceiling.ts` (new), `SRV/rate-limit/platform-rate-limit-store-instance.ts` (new) | Judge tests with W3-2's property and W3-3 at the judge; closed-set tests both ways (D4); the figure census green, with a planted read in the new judge failing it; `keyed-digest` tests for the new purpose; `WT/support/platform-ceiling.setup.ts` (a fresh fake per test); W3's state entries | §4 D3 to D6, D11, §4.1; M18 §5.2 *Rate limits*, Q7; ADR 0197 d13; ADR 0147; ADR 0155; `enforce-rate-limit.ts`; `limit-policy.ts:960-1076`; `keyed-digest.ts`; `policy-figure-read-census.test.ts` |
| **S3 Mail ceiling and prune** | D7 to D10 | `SRV/mail/platform-mail-ceiling.ts` (new), `SRV/mail/create-mail-sender.ts`, `SRV/mail/create-customer-mail-sender.ts`, `SRV/rate-limit/prune-rate-limits.ts`, `WEB/app/api/cron/prune-rate-limits/route.ts` | Decorator tests (refuse, allow, unavailable, deadline); the three paths on fakes (§9); the prune's platform step offline; W3's log entries; keep `create-mail-sender`, `select-mail-sender`, `qa-8n-*` and the prune route's tests green | §4 D7 to D10; ADR 0154 d1; ADR 0164 d8; ADR 0187 d6; `mail-sender.ts`; `customer-mail.ts`; `run-staff-change-digest.ts:84-140, 262-295`; `queue-account-mail.ts`; `prune-rate-limits.ts`; the prune route |

**Per slice: what must not happen, and the intent to state in the dispatch**

| Slice | Must not | Governing intent |
| --- | --- | --- |
| S1 | Name an organization; drop `window_end`; break ADR 0149's lock order | One counter for the platform, with the same promises as the organizations' counter |
| S2 | Read a figure outside `limit-policy.ts`; let a ceiling and a policy stand in for each other; digest an organization into a ceiling's key | A shared resource is counted once for everyone, beside, never instead of, each organization's own limit (ADR 0197 d13) |
| S3 | Edit a sending path; change a message; mark or queue a refused mail; stop mail when the counter fails | The ceiling stops what would exhaust the shared sender, and nothing else |

## 7. Parallel work and dependencies

W3 needs only P0. It shares no file with W2 (W2 §6.1). Within W3, S2 needs S1's exports, and S3 needs S2's judge and
store instance. W2b, after I, changes the two factories for per-organization identity. **It must keep the decorator**:
W3-4's tests fail if it does not, and W2b's plan is told so.

## 8. User-visible strings

None. A refused account mail is invisible, as today. A refused contact notice ends on the screen that already answers
`quota-spent` (ADR 0164 d8, frame 5B). The sign-up `429` arrives with W5.

## 9. QA counterexamples, with the expected answer

| Slice | Try | Expected |
| --- | --- | --- |
| S1 | Three hits on one key and window; a hit stating another end; one bucket twice in a request; no bucket | 1, 2, 3; refused, nothing counted; refused; refused |
| S1 | Prune at exactly a window's end | That window's rows go, and no later one |
| S1 | The same sequence on the fake and on the mocked Neon driver | Equal answers |
| S2 | Hits on organizations 3 and 4 from one network | One platform bucket holds their sum; each organization's own bucket holds its own |
| S2 | The sixth submit from one block in a Chișinău day; the fourth for one address (`A@x.md` and `a@x.md` as one) | Refused, waiting until the window ends |
| S2 | A ceiling passed to `enforceRateLimit`; a policy passed to `enforcePlatformCeiling` | `judgement-failed` both ways, nothing counted |
| S2 | A digest asked for `platform-rate-limit-bucket` with an `organizationId` field | `DigestFieldsError` |
| S2 | The e2e flag; the flag beside `CLIENT_NETWORK_SOURCE` | The twin; unavailable, as `choosePolicy` answers |
| S3 | 400 mails in organization 2, then account mail in organization 3 | `quota-spent`; the inner sender is not called; one `unavailable` account event; nothing queued again |
| S3 | A contact notice past the ceiling | The submission is stored without a notice, with today's `quota-spent` answer |
| S3 | A digest past the ceiling | `DIGEST_SEND_FAILED`; no entry recorded; the day stays claimed |
| S3 | The counter rejects; the counter never answers | The mail is sent, after at most 1,000 ms, with one line naming no organization |
| S3 | Lemnaria's confirmation mail below the ceiling | The inner sender gets a message equal in every member, and its outcome comes back unchanged |
| S3 | The platform prune step fails; an organization's step fails | `503` with the code and one line; the other side is still pruned |
| S3 | A rate-limit row of organization 2 and a platform row, both expired | Each removed by its own step only |

## 10. Acceptance criteria and their tests

| Criterion | Proved by |
| --- | --- |
| W3-1 No `organization_id`, no policy, listed for W9-4; an unlisted table still fails | I: `migration-0058-text.test.ts` and `later-migration-isolation.test.ts` once listed; **owed**: the catalogue in `migration-0058.live.test.ts` |
| W3-2 The ceiling counts across organizations, and each organization's bucket stays separate | S2's property on fakes; **owed**: on Neon in `neon-platform-rate-limit-store.live.test.ts` |
| W3-3 Sixth sign-up per network and fourth per address refused; availability and verify by their own figures | S2, at the judge. The `429` shape is W5's (§15) |
| W3-4 With the mail ceiling reached, mail is refused and logged in every organization, and nothing is queued twice | S3's three path tests on fakes |
| W3-5 The prune removes expired platform rows and no unexpired one, with non-zero counts before and after as owner | S3 offline; **owed**: `platform-rate-limit-prune.live.test.ts` |
| W3-6 (this plan) A failed counter never stops mail | S3's two unavailable cases |
| W3-7 (this plan) Lemnaria's mail is unchanged below the ceiling | S3's equality test; **owed**: Lemnaria's e2e |
| W3-8 (this plan) A ceiling and a policy cannot be judged as each other | S2's closed-set tests |

## 11. QA and reviewers: Reading

- **QA:** this file §2, §4, §9; parent §2 *Must not happen*, §5.5, §7 W3; ADR 0197 d9, d13; ADR 0149; ADR 0151;
  `engineering-conventions.md`, *Coverage an adversarial pass owes*.
- **Logic reviewer:** §4, §4.1, §5; M18 Q7 and §5.2 *Rate limits*; ADR 0154 d1, 0164 d8, 0187 d6, 0155; the diff.
- **Clean-code reviewer:** `engineering-conventions.md`; the diff. Told: the sign-up and miss ceilings have their callers
  in W4 and W5.
- **I's security reviewer:** W2 §11 applies. For W3, ask: can any role or statement reach the platform table beyond the
  four grants?

**Governing intent, to paste into each dispatch.** *What every organization shares is counted once for the whole
platform, beside each organization's own limit and never instead of it. A ceiling refuses only what would exhaust the
shared resource, and a broken counter never stops Lemnaria's mail.*

## 12. Verification, owed checks, commits

1. Per slice: paired tests and the affected suites, run by the coordinator and quoted (`cd packages/persistence &&
   pnpm exec vitest run <files>`; `cd apps/web && pnpm exec vitest run <files>`). Persistence runs are serialized across
   lanes ([W2 §12](M23-W2-settings-and-languages-plan.md#12-verification-owed-checks-commits) item 2).
2. At the close of lane W3: `pnpm check` in the W3 worktree, quoted.
3. **Owed database checks** (after I, and after W2's checks 1 and 2, on `lemn_conf_m23_test`; `TEST_DATABASE_URL` set
   only in the shell of that run and never printed; the guard's line quoted):
   1. Preflight §5 (owner, read-only).
   2. The runner applies `0058` (after `0057`); the owner runs the grant of I's runbook section.
   3. `cd packages/persistence && pnpm exec vitest run tests/migration-0058.live.test.ts tests/neon-platform-rate-limit-store.live.test.ts tests/platform-rate-limit-prune.live.test.ts tests/application-role-privileges.test.ts tests/migration-0054-catalogue.live.test.ts` (the last runs the table-list agreement on the live catalogue)
   4. Lemnaria's e2e on M23's dev database, with no host source (M-1), and the e2e flag set as the suite sets it (the
      twin applies).
   5. One production build against the test database: test organizations 3 and 4 share the mail bucket. The 401st send
      of a UTC day answers `quota-spent`. Count it with the fake sender, never a real one.
4. Commits: per slice, then review fixes. `0058` lands with I, never with web code.

## 13. Stop conditions

- A sending path (`queue-account-mail.ts`, `contact-production-ports.ts`, the digest route) needs an edit, or a third
  sender factory appears.
- The figure census needs an exception outside `limit-policy.ts`.
- The decorator cannot pass a message through unchanged.
- The screen refuses `0058`, or W9-4 flags it once it is listed (I).
- Anything would apply `0058` before `0057`.
- A slice needs a sixth production file, or a file W2 owns.

## 14. Risks

| Risk | Mitigation |
| --- | --- |
| W2b rewrites the factories and drops the decorator | W3-4's tests; W2b's dispatch names D7 |
| E2e runs fill the dev database's mail bucket | The e2e twin (D5); the figure is measured against the suite's own count at the owed run |
| One mail bucket is one hot row, written by every send | One upsert per mail; trivial at M23's volume [inf]. Revisit with a real provider (OD-3) |
| Failing open lets mail pass while the counter is down | Only a database fault opens it, and the sender's own limit stays (ADR 0164 d8) |
| The figures are provisional | Constants beside `limit-policy.ts`; the owner's answer changes numbers and no code |

## 15. Where this plan departs from the parent

- **The mail ceiling sits in the two factories, not at the three sending paths** (D7). The paths stay untouched, so W3
  shares no file with W2 or W2b.
- **W3 runs in parallel with W2 and before W2b**; parent §6 ordered W2 → W2b → W3.
- **`0058`, its tests and the grant are written by I** (W2 §6.3).
- **The table keeps `window_end`.** §5.5 listed `bucket_key`, `window_start`, `hits`, and the prune cannot work without
  the window's end.
- **The mail figure is proposed as 400 a UTC day.** "10× the per-organization mail figure" has no referent (§3).
- **Verify, page and miss get proposed figures** (§4.1). Q7 gave none.
- **W3-3 is proved at the judge.** Its `429` half moves to W5, the first wave with a sign-up route.
- **A failed counter lets mail through** (D8). The parent did not say.

- **Each slice needed one or two production files beyond its list**, which §13 names as a stop condition; it was not
  recorded when it happened (logic review, 2026-12-23). None is a file of W2's. S1: `rate-limit-replies.ts` (new, taken
  out of `neon-rate-limit-store.ts`, which it edits). S2: exports in `enforce-rate-limit.ts`. S3:
  `platform-prune-log.ts` (new), because the prune route's own writer must require an organization.

**For the owner, with Q7:** the ceiling counts attempts, not deliveries. Account mail, which anyone can trigger, spends
the same day's figure as the shop's own notices, so a flood of it could stop those until midnight UTC. Two UTC days meet
at midnight, so up to twice the figure can leave within minutes.

**Open questions (recommended, built on, owner has not ruled):** Q7's figures, including the four this plan proposes;
D8's fail-open; a Chișinău day for sign-up beside a UTC day for mail. Parent Q1 (`lemn_conf_m23_test`) is unanswered and
blocks every owed check.

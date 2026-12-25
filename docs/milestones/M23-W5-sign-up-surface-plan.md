# M23 W4 (second slice) and W5 — the sign-up surface (dispatch plan)

> **PLANNED 2026-12-25, at `cee0676c`. Nothing here is built.** Parent: [M23](M23-organization-sign-up.md) §5.1, §5.3,
> §5.4 step 3, §5.5, §5.6, §6 rows W4 and W5, §7 W4-4 to W4-8 and W5-1 to W5-6, and the three sections *W4: what the
> reviews require*, *W4: conditions before the Neon provisioning store is connected* and *W5: what the reviews of the
> early parts require*. Governing records: ADR 0201 with every dated note, ADR 0202 (Proposed), ADR 0172 (D1, D5,
> Amendment E). Every slice follows [`../WORKFLOW.md`](../WORKFLOW.md): QA gates review. **The parent wins where this
> file is silent; §13 lists where this file departs from it.**

**Settled, not reopened here:** the password and the terms are taken on the confirmation page (Q15, Q17); the link lives
24 h (Q16); the token travels in the URL fragment and only a `POST` provisions; ADR 0201's outcomes (d4); the trimmed form
(Q6); "go to login" creates no session.

**Evidence tiers.** **[src]** read in this tree at `cee0676c`, `file:line`. **[doc]** a record, `file:line`. **[inf]** this
plan's reasoning, with what would falsify it. Short paths: `PER` = `packages/persistence/src`, `PT` =
`packages/persistence/tests`, `WEB` = `apps/web/src`, `SRV` = `apps/web/src/lib/server`, `WT` = `apps/web/tests`.

## 1. What exists at HEAD, checked in the tree

| Part | State [src] |
| --- | --- |
| `NeonProvisioningStore` | Built, unexported. Takes `onAttemptFailure` (`PER/neon-provisioning-store.ts:83-94`). **No deadline**: "A read has no deadline" (`:123`), and reads pass `signal: undefined` (`:320`). Opens its connection on first use (`:326-329`) |
| `NeonPublicSignUpStore`, `NeonLiveNameDirectory` | Built, unexported. The live directory opens at construction and throws `misconfigured` without `DATABASE_URL` (`PER/neon-live-name-directory.ts:43-45, 75-86`); its read has retries and no deadline (`:50`) |
| `PROVISIONING_DATABASE_URL` | Read in `PER/open-provisioning-database.ts:38` only. The census allows exactly that reader and exactly `neon-provisioning-store.ts` as the opener's importer, and expects **no** importer of the store (`PT/provisioning-variable-census.test.ts:49-84`) |
| Package exports | Only `"."` (`packages/persistence/package.json:9-14`). `index.ts` exports none of the sign-up or provisioning stores; it exports the platform rate-limit store and fake (`PER/index.ts:735-736`) |
| Platform ceilings | Six sign-up and miss ceilings with figures, no caller (`SRV/rate-limit/limit-policy.ts:1144-1149`); mail 400 a UTC day, wired (`:1158`); judge `enforcePlatformCeiling` (`SRV/rate-limit/enforce-platform-ceiling.ts:63-84`); one store per process (`SRV/rate-limit/platform-rate-limit-store-instance.ts:13-16`) |
| Form and confirmation rules, availability judge, mail builder | Built, unwired: `WEB/signup/signup-form-model.ts`, `signup-confirmation-model.ts`, `SRV/organization/signup-availability.ts`, `SRV/mail/signup-verification-mail.ts`, `SRV/organization/platform-host-variables.ts`, `SRV/organization/tenant-subdomain-host.ts` (the miss path's host predicate) |
| Approved Romanian texts | `WEB/signup/signup-message-proposals.json` (33 entries; in no message file) |
| Migrations | `0056` to `0060` applied on `lemn_conf_m23_test` only [doc: `M23-owed-database-checks.md:1-20`] |

## 2. Goal and scope

**Goal.** On the sign-up host a manufacturer fills the form, receives the mail, opens the confirmation page, chooses a
password, accepts the terms and is sent to the login page of `https://<slug>.<TENANT_APEX>`, where the new host resolves
on the first request. Everywhere else nothing changes.

**In.** W4's second slice (exports, deadlines, the one-database check, the miss path, the nightly prune) and all of W5
(Turnstile per call, the host surface, availability, submit, confirmation, the browser suite and captures).

**Out.** The platform command and the two-organization e2e that signs in and prices a kitchen (W6). Any edit to
`.github/workflows/ci.yml`, `scripts/gates/e2e-shard-budget.*`, ADR 0105, or
`WT/e2e/selection-width-label.adversarial.e2e.spec.ts`. Any variable, role, DNS record, Turnstile hostname, deployment,
push or merge (§11).

**Must not happen** (adds to parent §2):
- a page, header, status or body on any existing host that differs from HEAD, a `/{locale}/signup*` or `/api/signup/*`
  request on such a host included (SU-1);
- the sign-up surface serving a sign-up page or handler when any of its conditions is missing (SU-2);
- a host under `TENANT_APEX` answered by the fallback organization (SU-6);
- a token, token hash, password, address, slug or company name in a log line, an error message or a URL (SU-8);
- a password hashed for a link that is not live (SU-4);
- a second module in `apps/web/src` that names `NeonProvisioningStore`, `NeonPublicSignUpStore` or
  `NeonLiveNameDirectory` (M-4);
- a test that adds a file under `WT/e2e/`.

## 3. Decisions

All are **recommended, owner has not ruled**, unless a record is cited as ruling them.

| # | Decision | Why; what was rejected |
| --- | --- | --- |
| D1 | **The surface is on only when all four hold:** `TRUSTED_HOST_SOURCE` names a header; `readPlatformSignupHost` and `readTenantApex` answer `configured`; persistence says the provisioning connection is configured **and passes D7's check**. One pure function decides the first three (`SRV/signup/signup-surface.ts`); the fourth is a predicate exported through the store module, because web code may not name the variable (census, `PT/provisioning-variable-census.test.ts:49-59`) and only the store may import the opener (`:62-72`) | With no host source the deployment has declared it does not route by `Host` (`SRV/organization/host-source.ts:22-27`), so production can never show sign-up by a stray variable. Rejected: the parent's "absent `PLATFORM_SIGNUP_HOST` = off" alone, which leaves a half-configured deployment half-on |
| D2 | **The request's host is normalised as the resolver does** (`normalizedHostOrUndefined`, `SRV/organization/organization-of-request.ts:94-99`: lower case, port and trailing dot removed) and compared whole with the sign-up host | `signup.x:4330` and `SIGNUP.x` are the same host. Whole hosts, never slugs (parent §5.1) |
| D3 | **`proxy.ts` branches on the sign-up host before the host pre-check, and only where a sign-up host can be recognised**: the host source is `host` (a misconfigured source keeps today's `503` for everything, `WEB/proxy.ts:161-162`; with none, no header is read and every host is answered as at HEAD) and `PLATFORM_SIGNUP_HOST` is `configured` (malformed counts as absent). On a request whose host is that host: sign-up paths pass on with the sign-up headers when `TENANT_APEX` is also configured; every other path, and every path when it is not, is an empty `404` there, never handed to the resolver. The provisioning predicate is checked by the pages and handlers (D4), not here. On every other host, `/{locale}/signup` and `/{locale}/signup/**` are **rewritten** to a path that falls to `[locale]/[...unmatched]`, so the tenant's own not-found page answers as it does today | Report 02 measured that `/ro/signup` matches the new group on every host [doc: `research/2026-12-platform/m23-w0/02-cloudflare-and-next-intl.md:171,175`]. Without the rewrite Lemnaria's `/ro/signup` would render the platform group's not-found: same status, different page |
| D4 | **Every sign-up page and handler checks the surface itself** (D1 with the predicate) and answers `notFound()` or an empty `404`. Handlers on a non-sign-up host answer exactly what `api/[...unmatched]/route.ts` answers | The proxy is never the only check (ADR 0197 d6), and the `[locale]` layout protects no page [doc: `M23-W1-host-gate-plan.md:407-411`] |
| D5 | **One wiring module, `SRV/signup/signup-services.ts`**, is the only `apps/web/src` file that names the three Neon classes. It builds each on first use, inside a `try` (the live directory throws at construction). Born in W4b-S4 with the public sign-up store; W5-S3 adds the other two | The census promised one wiring module (`PT/provisioning-variable-census.test.ts:74-84`); the prune needs the public store before W5 |
| D6 | **Deadlines live inside the Neon provisioning store**, one for the attempt (read, draw, send) and one for the settlement (the three settlement reads, and `readLink`), each its own `AbortSignal` passed to the executor (`PER/scoped-executor.ts:123-133, 281-288` accept a signal) and raced against the live directory's read. Proposed: attempt **10,000 ms**, settlement **5,000 ms** (the snapshot's figure, which "covers the read's own retries ... and a cold start", `SRV/organization/snapshot-organization-directory.ts:23-24`). A deadline that ends the attempt is reported through `onAttemptFailure` as stage plus `AttemptDeadlineError`; one that ends the settlement rejects the call | A race outside the store would cut off the settlement after a commit (parent W4 conditions, *Time limits*) |
| D7 | **The one-database check is in persistence**, in the opener module, run when the store first opens its connection from the variable: the two URLs must name the same database and the same Neon endpoint, with the pooled and direct host forms counted as one. A mismatch turns the surface off through D1's predicate (so nobody receives a link that can never work), and the store refuses again on its own as a read-stage failure, a typed error that names neither value | The repository says one database is reachable under several hostnames (`PER/test-database-url.ts:105-106`), and branches can share a database name [inf: Neon branches copy names; not re-read in Neon's docs]. Endpoint plus name is the strongest static test available; the owner's read-back (§11) is the dynamic one |
| D8 | **The verify page makes two kinds of `POST`:** a read on load (`/api/signup/verify/read`, calls only `readLink`) and the confirmation on submit (`/api/signup/verify/confirm`). Both count in `signup-verify-by-block` | The page must show name, address and host (parent §5.3 step 4) and the token is in the fragment, which no server sees. A read provisions nothing, so a scanner that runs script still confirms nothing |
| D9 | **The confirmation answers `200` JSON** `{ "outcome": "go-to-login", "loginUrl": "https://<host>/<locale>/account/login" }`, and the page calls `location.replace(loginUrl)` at once, with no screen of its own: the login page already offers the reset | `readGuardedBody` accepts JSON only (`SRV/account/account-request.ts:44-56`), and a script cannot follow a cross-origin `303` usefully. **Departs from W5-4's "303"** (§13) |
| D10 | **`verifyTurnstile` takes the expected hostname from its caller**, and both it and `isBreachedPassword` take a log scope that is an organization or the platform's sign-up | Both require an `OrganizationId` today (`SRV/account/turnstile-verification.ts:68-75`; `SRV/account/breached-password.ts:33-35`); sign-up has none. Account routes pass the organization's canonical host through the W2b origin (`SRV/organization/organization-mail-identity.ts:67-70, 210-222`); Lemnaria's stays `LEMNARIA_PUBLIC_ORIGIN`'s host (M-1). **When the organization's settings or entry cannot be read, the expected hostname is today's** (the host of `LEMNARIA_PUBLIC_ORIGIN`), so Lemnaria's login never depends on a settings read it does not need today; another organization's challenge then fails, as it does today on every host but Lemnaria's (`:210-218`). A test pins it under M-1. **As built (2026-12-25):** this holds for settings only. An entry that cannot be read refuses with `503`, so an outage never makes another organization accept Lemnaria's host; Lemnaria reads no entry. Lemnaria's judged login now waits up to 1 s when the settings hang |
| D11 | **The availability port asks one question**, `holdsSlugOrHost({ slug, host })`, the persistence type (`PER/live-name-directory.ts:16-18`) | The port asks two (`SRV/organization/signup-availability.ts:12-15`). One statement answers both (`PER/neon-live-name-directory.ts:22-32`). Rejected: an adapter that fakes a host to ask for a slug |
| D12 | **The miss path is a capability of the snapshot directory, with an admission port handed in per request** by `resolveOrganizationOfRequest`. It runs when the host is **not mapped in the snapshot** (not when the answer is `UNMAPPED_HOST`), only for a candidate (`judgeTenantSubdomainHost`), after the admission port allows it, and reads the whole host through a **new mapped-only read** (`HostDirectorySource.readHostEntry`). A hit is merged keeping the held snapshot's `askedAtMs`. A candidate host is never answered by the fallback (SU-6) | `resolveHost(host)` sees no headers, and the live directory's `resolveHost` answers the fallback for an unmapped host (`PER/neon-organization-directory.ts:49-61`), which would serve a new tenant as Lemnaria wherever a fallback exists. The limiter stays out of the resolver's static imports: the port is built in `organization-of-request.ts`, which the proxy already loads dynamically (`WEB/proxy.ts:349-361`) |
| D13 | **The nightly prune of sign-up rows is a step of the existing prune route**, after the platform counter step and independent of it; its failure is the route's `503` with its own stable code `SIGNUP_PRUNE_FAILED` and one line | Parent §5.5: "W4 adds the sign-up rows to the same step". The route already answers `503` with a code for "a status-only monitor and a log search" (`WEB/app/api/cron/prune-rate-limits/route.ts:28-30`) |
| D14 | **Logging and alerting use only what exists:** stable lines under the label `[signup]`, written by one platform-wide writer (as `SRV/rate-limit/platform-prune-log.ts:1-19`), allowlisted in the log census; and the cron's `503`. **The repository has no alert channel** [src: no alert mechanism under `apps/web/src`, `docs/runbooks`, `.github/workflows`; the cron routes' comments speak of "status-only monitoring" only, `WEB/app/api/cron/backup-designs/route.ts:12-20`]. A real alert on the lines is an owner action (§11) | Inventing a channel is out of scope; saying "alert" where only a log exists would be false |
| D15 | **Sign-up words go into `ro.json` and `ru.json` in one commit**, with a drafted Russian never marked approved (`docs/best-practices/engineering-conventions.md:66-120`, points 1 and 4; `WT/i18n/catalogue-parity.test.ts`). **Until the owner approves Russian, the proxy branch answers `/ru/signup/**` with a `307` to `/ro/signup/**`**, and a sign-up whose default language is `ru` gets the Romanian mail (as already decided [doc: `M23-blocked-and-owner-questions.md`, §C]) | The conventions allow one place for a visible string. Rejected: a separate sign-up catalogue (breaks point 1); Romanian words under `ru` (wrong plural forms) |
| D16 | **The inbox answer is a state of the form page**, never a URL holding the address | An address in a URL reaches logs and history |
| D17 | **A `holdName` whose reply is lost (or empty) is answered as held:** the mail is still sent and the visitor sees the inbox state, with one `[signup] hold-reply-lost` line. A refusal that says nothing ran (cold start) is repeated by the store itself (`PER/neon-public-sign-up-store.ts:33-36`); any other failure is `503` with `unavailableBody` | The row may have landed, and the public role cannot read it back (`PER/provisioning-sign-up-store.ts:46-50`). A dead link costs the visitor one more try; a name held 24 hours with no mail costs them the name. Rejected: "try again" (answers `already-held` for their own name) |
| D18 | **The miss path's admission count has its own deadline**, the read deadline of 300 ms (`RATE_LIMIT_READ_DEADLINE_MS`, `SRV/rate-limit/enforce-rate-limit.ts:34-35`); a late count admits nothing | The proxy stops waiting at 300 ms (`WEB/proxy.ts:123-126`) and the page then resolves again, so one first request can count twice; a bounded count keeps that to two |

## 4. The seams (task item 2)

### 4.1 The one module that constructs the provisioning store, and the censuses it changes

`SRV/signup/signup-services.ts` (D5) exports `readSignUpSurface()` (D1, using the persistence predicate) and
`getSignUpServices()` → `{ provisioning, signUps, liveNames, hosts }`. It passes:
`tenantApex`, `platformSignUpHost`, `directory: liveNames`, `onAttemptFailure: writeProvisioningAttemptFailure` (§4.2),
and the D6 deadlines' defaults (constants in persistence).

| Census | Change, and in which slice |
| --- | --- |
| `PT/provisioning-variable-census.test.ts` | W4b-S1: the store's importers become exactly `packages/persistence/src/index.ts`; **new case**: in every app `src`, the identifiers `NeonProvisioningStore`, `NeonPublicSignUpStore`, `NeonLiveNameDirectory` appear in no file (W4b-S1), then in exactly `SRV/signup/signup-services.ts` (W4b-S4 for the public store, W5-S3 for the other two). Planted second importer, re-export, `import type` and dynamic import each fail it |
| `PT/tenant-store-census.test.ts` | None: the three Neon files are already listed (`:40-54`) |
| `WT/lib/server/module-state-census-entries.ts` | W4b-S4, then W5-S3: the module-level bindings of `signup-services.ts`, classified "no tenant data" |
| `WT/lib/server/log-organization-census-entries.ts` (with its test) | W4b-S4 (prune), W5-S1 (Turnstile and breach under the platform scope), W5-S3 to S5 (provisioning and route lines): every `[signup]` line allowlisted as platform-wide with its reason |
| `WT/app/organization-census-allowlist.ts` | W5-S2, S4, S5: each sign-up layout, page, not-found and route, with the reason "sign-up host only; resolves no organization (parent §5.1)" |
| `WT/lib/server/mail/mail-origin-census-scan.ts` and its tests | W5-S4: the submit path's call of the mail builder (it reads `PLATFORM_SIGNUP_HOST`, never `LEMNARIA_PUBLIC_ORIGIN`) |

### 4.2 How failures are logged, and how an operator hears of them

| Event | Written by | Line (fields; nothing else) |
| --- | --- | --- |
| An attempt failed and the visitor was told "try again", or the settlement rejected | the store's `onAttemptFailure` → `writeProvisioningAttemptFailure` (synchronous `console.error`) | `[signup] provisioning-attempt-failed` stage, errorType, sqlState |
| `readLink` or `provisionOrganization` rejected | the route, from `reducedCauseOf` | `[signup] provisioning-unsettled` operation, errorType |
| A live link for the platform's own host reached provisioning (the hold should have refused it) | a second store hook, `onPlatformHostLink` (W4b-S1) | `[signup] platform-host-link-reached-provisioning` |
| The surface is configured but malformed (`malformed` from either reader, D7 mismatch) | `signup-services.ts`, once per process and reason | `[signup] surface-misconfigured` variable name only |
| The mail could not be built, or its send was refused or failed | the submit path | `[signup] verification-mail-not-sent` reason |
| The sign-up prune failed | the prune step | `[signup] signup-prune-failed` removedAtLeast; and the route's `503` `SIGNUP_PRUNE_FAILED` |

**An operator is alerted** by the cron's `503` (the prune) and by nothing else that the repository has. Provisioning
failures are visible only by searching the log for `[signup]`. A log alert on `provisioning-attempt-failed`,
`provisioning-unsettled` and `SIGNUP_PRUNE_FAILED` is prepared in §11 for the owner.

### 4.3 Deadlines

| Step | Deadline | Source |
| --- | --- | --- |
| A platform ceiling's count on a write | 3,000 ms (`RATE_LIMIT_DEADLINE_MS`) | `SRV/rate-limit/enforce-rate-limit.ts:30-32` [src] |
| `signup.page` count in the proxy | 300 ms, shared with the host check | `WEB/proxy.ts:123-126` [src] |
| Turnstile siteverify | 3,000 ms | `SRV/account/turnstile-verification.ts:37` [src] |
| Breach check | 1,500 ms | `SRV/account/breached-password.ts:20` [src] |
| `readLink` | settlement deadline, 5,000 ms | D6 [inf, proposed] |
| Provisioning attempt | 10,000 ms | D6 [inf, proposed] |
| Provisioning settlement | 5,000 ms | D6 [inf, proposed] |
| Miss lookup | 1,000 ms, as the settings reader's read (ADR 0202 d3) | D12 [inf, proposed] |
| The confirm route | `export const maxDuration = 30` | [inf]: the sum above is about 25 s plus the hash, which QA measures (R4) |

### 4.4 What each route answers when the surface is off (task item 2)

"Other host" means any host but `PLATFORM_SIGNUP_HOST`, Lemnaria's included.

| Request | `PLATFORM_SIGNUP_HOST` absent or malformed, or `TRUSTED_HOST_SOURCE` absent | Source `host` and sign-up host configured, but `TENANT_APEX` missing or malformed | Source `host`, both hosts configured, provisioning not configured or D7 mismatch |
| --- | --- | --- | --- |
| Any existing path, any other host | As at HEAD | As at HEAD | As at HEAD |
| `/{locale}/signup*` on another host | Proxy rewrite to the tenant catch-all where the proxy reads a host; the page's own check otherwise: the tenant's `404` page, as at HEAD (D3, D4) | Same | Same |
| `/api/signup/*` on another host | Empty `404`, equal to `api/[...unmatched]` (D4) | Same | Same |
| Any path on the would-be sign-up host | Not recognised: answered as any host is at HEAD | Empty `404` from the proxy branch | Sign-up paths: `notFound()` (page) or empty `404` (handler); other paths: empty `404` from the proxy |
| Anything, `TRUSTED_HOST_SOURCE` misconfigured | `503`, as at HEAD (`WEB/proxy.ts:161-162`) | Same | Same |

**How it is tested.** (1) **Baseline first**, before any production change in W5-S2: web tests record, at HEAD and through
`proxy()` and the route handlers, the status, headers (nonce normalised) and body of `/ro/signup`, `/ro/signup/verify`,
`/ru/signup/x`, `GET` and `POST /api/signup/availability`, `POST /api/signup/submit`, `POST /api/signup/verify/confirm`,
`/ro/account/login` on Lemnaria's host with no host source. (2) After W5-S2 the same requests give the same answers with
each sign-up variable unset in turn, and with all set but the request on another host. (3) An exhaustive test over the
108 combinations of `TRUSTED_HOST_SOURCE` {absent, `host`, misconfigured} × `PLATFORM_SIGNUP_HOST` {absent, `""`,
malformed, configured} × `TENANT_APEX` {absent, one label, configured} × provisioning {configured, not configured, D7
mismatch}, stated twice: **at the proxy**, each request answers as this table's column says; **at the pages and
handlers**, the surface is on in exactly one combination and every sign-up page and handler answers `404` in the other
107. The test is written in W5-S2 over the proxy and the layout, and each later slice adds its pages and handlers to it;
it closes in W5-S5. (4) The default e2e suite,
whose server sets none of the sign-up variables (`apps/web/playwright.config.ts:120-150`), runs green and unedited at W5's
close (M-1).

**As built, W4b-S3 (2026-12-25), where it differs from this plan.** No census entry for a failed miss: the line goes
through `organization-first-line.ts`, which is already classified, and it is written once per kind of failure for each
copy of the directory, not once per miss. At most 16 reads and 64 admissions wait at once, per copy of the module. A hit
that contradicts the snapshot is answered and not merged, so it is read and counted again until the next refresh, 30 s at
most. **Open, before `TENANT_APEX` is set in production:** one render resolves its organization several times, so a slow
first visit can count more than D18's two hits; with no `CLIENT_NETWORK_SOURCE` every visitor shares one bucket of 60 an
hour; and a slow miss can use up the proxy's one outage line of the process.

## 5. Rate limits, in order, with figures (task item 3)

Figures are W3's, **provisional, owner has not ruled** (Q7) [src: `SRV/rate-limit/limit-policy.ts:1138-1149`].

| Route | Order | Ceiling and figure | Counter store unreachable |
| --- | --- | --- | --- |
| Page reads on the sign-up host | proxy branch, before the page | `signup-page-by-block`, 300 an hour | **Served** after 300 ms, one line: a page is worth more than its count (as every page read, ADR 0156) |
| `POST /api/signup/availability` (on blur or 400 ms after typing stops, never per key) | surface → cross-site, JSON, body cap → ceiling → `judgeSignUpAvailability` (store first, then the live directory) | `signup-availability-by-block`, 60 an hour | `503`; the form shows `signUp.availability.unanswerable`, never "available" |
| `POST /api/signup/submit` | surface → cross-site, JSON, 8 KiB cap → **block ceiling** → Turnstile (expected host `PLATFORM_SIGNUP_HOST`) → `judgeSignUp` on the server → availability again (a taken name is answered here, the same for every address) → **address ceiling** on the e-mail's normal form → mint the token (256 bits, `SRV/account/email-token.ts:10-14, 42-45`) → build the mail → `holdName`, sent once (D17 for a lost reply) → `202` → mail queued after the response | block: 5 a Chișinău day; address: 3 a Chișinău day | `503`, nothing held, nothing sent (writes fail closed: ADR 0172 D5; `SRV/rate-limit/refusal-of-write-limit.ts:43-45`) |
| Past the address ceiling | — | — | The same `202` and inbox state; nothing held or sent (parent §5.3 step 3) |
| `POST /api/signup/verify/read` and `/confirm` | surface → cross-site, JSON, 8 KiB cap → **verify ceiling** → token shape (`isWellFormedEmailToken`) → `readLink` → (confirm only) `judgeConfirmation` against the row's address → terms version equal to the page's → breach check (platform scope) → **hash** → `provisionOrganization` | `signup-verify-by-block`, 20 an hour; read and confirm each count one | `503`, nothing read, judged or hashed |
| Verification mail | inside both mail factories | `mail-sent`, 400 a UTC day | **Sent uncounted**, one line (W3 D8; `SRV/mail/platform-mail-ceiling.ts:14`) |
| Directory miss | resolver, D12 | `directory-miss-by-block`, 60 an hour | **No lookup**: the candidate host answers `404` for that request; the next snapshot (≤ 30 s) serves it |

**Hashing cost.** argon2id, 19,456 KiB, 2 passes, 1 lane (`SRV/account/password-hash.ts:28-34`), through `hashPassword`
only. A made-up or dead token never reaches it: the read answers first (parent W5 requirements, *Verify, in this order*).
At most 20 confirmations an hour per network block reach the hash [inf: one hit per confirm]. QA times one hash on the
production build and quotes it.

**Two facts the figures rest on.** (1) With no `CLIENT_NETWORK_SOURCE` every request shares one bucket (the default e2e
relies on it, `apps/web/playwright.config.ts:132-135`): five sign-ups a day for everyone. (2) Behind Cloudflare the
address Vercel writes into `x-forwarded-for` may be Cloudflare's [inf, not measured]. Both are deployment prerequisites
(§11).

## 6. The miss path and the prune (task item 4)

**Miss path** (W4b-S2, W4b-S3; W4-6). On a request whose host is not mapped in the held snapshot:
1. `judgeTenantSubdomainHost(host, tenantApex)` is not a candidate → answered as at HEAD, no query.
2. Candidate → the admission port counts one `directory-miss-by-block` hit within 300 ms (D18). Refused, late or
   unavailable → `404`, no query.
3. Allowed → `readHostEntry(host)` (whole host, mapped only, one statement) within 1,000 ms. Late or failed → `404` and one
   `[organization]` line with no host. Absent → `404`. Present → merged into the shared snapshot slot (same `askedAtMs`,
   frozen plain data) and answered by its status (`active` served, `suspended` `503`).
4. A candidate host never falls back (SU-6). A refresh that lands later with an older read may drop the merged host; the
   next request asks again, counted.

**Prune** (W4b-S4; W4-8's caller). The prune route, after the platform counter step, calls `pruneExpired()` on the public
store (expired unconsumed rows, consumed rows after 168 hours [src: `PER/provisioning-sign-up-store.ts:10-19`]). Its
result is in the body beside the others; its failure is `503` `SIGNUP_PRUNE_FAILED` and `[signup] signup-prune-failed`,
and the organizations and the platform counter are still pruned. Until it runs nightly, ADR 0201 d6's "about 48 hours"
does not hold [doc: ADR 0201:203-207 and parent W4 requirements, *Operations*].

## 7. Slices

Order and lanes are in §8. Production-file counts exclude paired tests (WORKFLOW, *Scope discipline*).

| Slice | Work (items) | Production files | Depends | Tier | Reading |
| --- | --- | --- | --- | --- | --- |
| **W4b-S1 Store conditions** | (1) export the three Neon stores, the fakes and their types from `index.ts`; (2) D6 deadlines; (3) D7 one-database check and the configured predicate, re-exported through the store module; (4) `onPlatformHostLink` hook; (5) the draw also reads `session_user` and refuses unless both are `app_provisioning` | `PER/neon-provisioning-store.ts`, `PER/open-provisioning-database.ts`, `PER/provisioning-link-statements.ts`, `PER/index.ts` | — | Full + security | This §3 D5-D7, §4.1-4.3; parent W4 conditions (2026-12-24); ADR 0201 d1, d3, d4 and the notes of 2026-12-24 and 25; `PER/scoped-executor.ts:123-133, 281-288`; `PER/repeat-policy.ts`; `PER/test-database-url.ts:60-130`; `PT/provisioning-variable-census.test.ts`; `PT/support/mocked-neon-query-driver.ts` |
| **W4b-S2 One-host read** | (1) `HostDirectorySource.readHostEntry(host)`, mapped only; (2) Neon and fake; (3) contract case and a live test (owed) | `PER/organization-directory.ts`, `PER/neon-organization-directory.ts`, `PER/fake-organization-directory.ts` | — | Full | §3 D12, §6; parent §5.4 step 3; `PER/neon-organization-directory.ts:49-120`; backlog 388 |
| **W4b-S3 Miss path** | (1) the snapshot's miss capability and merge; (2) the admission port and its ceiling call; (3) the resolver hands the port in; (4) SU-6 | `SRV/organization/snapshot-organization-directory.ts`, `SRV/organization/organization-of-request.ts`, `SRV/organization/organization-directory-instance.ts`, `SRV/organization/host-miss-allowance.ts` (new) | S2 | Full + security | §3 D12, §6; parent §5.4 step 3, W4-6; `SRV/organization/tenant-subdomain-host.ts`; `WEB/proxy.ts:187-268, 349-361`; `SRV/rate-limit/enforce-platform-ceiling.ts`; report 02 §2e; `WT/support/vitest.setup.ts:63-90` |
| **W4b-S4 Prune and the wiring module** | (1) `signup-services.ts` with the public store; (2) `signup-log.ts`; (3) the prune step; (4) the route's body and `503` | `SRV/signup/signup-services.ts` (new), `SRV/signup/signup-log.ts` (new), `SRV/rate-limit/prune-rate-limits.ts`, `WEB/app/api/cron/prune-rate-limits/route.ts` | S1 | Full | §3 D5, D13, D14, §4.2, §6; W3 plan D10; ADR 0201 d6; `SRV/rate-limit/platform-prune-log.ts` |
| **W5-S1 Turnstile and breach check, baseline first** | (1) **first commit, tests only**: today's rule (siteverify `hostname` = host of `LEMNARIA_PUBLIC_ORIGIN`; any other refused); (2) expected hostname from the caller; (3) account routes pass the organization's canonical host; (4) the log scope for both checks | `SRV/account/turnstile-verification.ts`, `SRV/account/account-request.ts`, `SRV/account/breached-password.ts` | — | Full + security | §3 D10; parent §5.6 row *Turnstile*, W5-5; ADR 0172 D5 and Amendment E item 5; `SRV/account/turnstile-verification.ts:84-230`; `SRV/organization/organization-mail-identity.ts:53-222`; W2b plan §17 |
| **W5-S2 Host surface** | (1) baseline tests of §4.4 (first commit); (2) proxy branch, rewrite, `/ru` redirect, headers (form: account headers plus Turnstile frame sources; verify: plus `no-referrer`), page counting; (3) `i18n/request.ts` branch to `deployedCatalogueOf`; (4) root layout, no `generateStaticParams`, and `not-found.tsx` with its two words (§10); (5) `signup-surface.ts`; SU-2's test begins here | `WEB/proxy.ts`, `WEB/i18n/request.ts`, `WEB/app/(platform)/[locale]/signup/layout.tsx` (new), `.../signup/not-found.tsx` (new), `SRV/signup/signup-surface.ts` (new); **excess declared:** `WEB/i18n/content.ts`, `ro.json`, `ru.json` (draft), `ro.d.json.ts`, for the not-found words only | W4b-S1 (the predicate's name, for SU-2's matrix) | Full + security | §3 D1-D4, D15, §4.4; parent §5.1; report 02 §2c-2d; `WEB/proxy.ts:1-200`; `WEB/lib/security-headers.ts:95-120`; `SRV/organization/platform-host-variables.ts`; W1 plan §16 |
| **W5-S3 Wiring and availability** | (1) the provisioning store and live directory in `signup-services.ts`, `readSignUpSurface`; (2) D11 port; (3) availability route; (4) provisioning lines in `signup-log.ts`; (5) censuses of §4.1, the availability route's allowlist entry and its arm of SU-2 | `SRV/signup/signup-services.ts`, `SRV/signup/signup-log.ts`, `SRV/organization/signup-availability.ts`, `WEB/app/api/signup/availability/route.ts` (new) | W4b-S1, S4; W5-S2 | Full + security | §3 D5, D11, §4.1-4.2, §5 row availability; parent W5-1; `PER/neon-provisioning-store.ts:59-95`; `PER/live-name-directory.ts` |
| **W5-S4 Form and submit** | (1) `submit-sign-up.ts` in §5's order; (2) submit route; (3) form page (server shell, site key, nonce); (4) client form (availability on blur, inbox state); (5) the form's and the mail's words in `ro.json`, `ru.json` draft and `ro.d.json.ts`, read through `content.ts`; `PLURAL_NODES_PER_CATALOGUE` (`WT/i18n/catalogue-parity.test.ts:32`) rises by one for `signUp.mail.note`; the `signUp` namespace is kept out of Lemnaria's staff translations screen (its overrides never reach the sign-up host, and listing it would change that screen: M-1) | `SRV/signup/submit-sign-up.ts` (new), `WEB/app/api/signup/submit/route.ts` (new), `WEB/app/(platform)/[locale]/signup/page.tsx` (new), `WEB/signup/signup-form.tsx` (new); **excess declared:** `WEB/i18n/content.ts`, the three message files, the translations screen's namespace list if one exists, and any stylesheet | W5-S1, S3 | Full + security + visual | §3 D15, D16, §5 row submit, §10; parent §5.3 steps 1-3, W5 requirements; ADR 0172 D1, D5; `SRV/account/register-account.ts`; `SRV/mail/signup-verification-mail.ts`; `SRV/account/email-token.ts`; mockup `docs/design/mockups/platform/Main.dc.html` (trimmed, Q6); `engineering-conventions.md` *Localised copy* |
| **W5-S5 Confirmation** | (1) `confirm-sign-up.ts` in §5's order; (2) read and confirm routes; (3) verify page shell; (4) client page on the fragment-token pattern; (5) its words | `SRV/signup/confirm-sign-up.ts` (new), `WEB/app/api/signup/verify/read/route.ts` (new), `WEB/app/api/signup/verify/confirm/route.ts` (new), `WEB/app/(platform)/[locale]/signup/verify/page.tsx` (new), `WEB/signup/signup-confirmation.tsx` (new); **excess declared:** `WEB/i18n/content.ts`, the three message files and any stylesheet; SU-2 closes here | W5-S4 | Full + security + visual | §3 D6, D8, D9, §4.3, §5 row verify, §10; parent §5.3 step 4, W4-4, W4-7, W5-4, W5 requirements *Verify*, *Password*; ADR 0201 d4 and the Q15, Q17 notes; `WEB/account/fragment-token.ts`; `WEB/account/use-reset-password.ts`; `WEB/app/[locale]/account/reset-password/page.tsx` |
| **W5-S6 Browser suite and captures** | (0) **first, the host check of §9** (secure context and `upgrade-insecure-requests`); (1) `playwright.signup.config.ts`; (2) `WT/e2e-signup/*.signup.spec.ts` and support (row planting, marker cleanup); (3) script `test:e2e:signup`; (4) the 390×844 captures | No production file (config and tests) | W5-S5 | Light + visual | §9; `apps/web/playwright.translations-overrides.config.ts`; `docs/best-practices/browser-and-visual-qa.md`; ADR 0006, 0151 and its note of 2026-12-16 |

**Per slice: what must not happen, and the intent to paste into the dispatch**

| Slice | Must not | Intent |
| --- | --- | --- |
| W4b-S1 | A deadline that can cut off a settlement after a commit; a value in an error; a second reader of the variable | A lasting fault is heard, and a visitor is never told "taken" for their own name |
| W4b-S2, S3 | A query for a host that is not a candidate; a fallback answer merged or served for a candidate | A new organization resolves on its first request, and an invented host costs nothing |
| W4b-S4 | A live row deleted; a prune failure answered `200` | An unconfirmed address is kept about 48 hours, and a failure is seen |
| W5-S1 | Lemnaria's expected hostname changed; a challenge passed on another host's token | Each host proves its own visitors, and Lemnaria's check is unchanged |
| W5-S2 | Any change on an existing host; a sign-up host request reaching the resolver | The sign-up host is a world of its own, off unless fully configured |
| W5-S3 to S5 | Anything hashed or held before the limits; an answer that differs for a known address; a `GET` that provisions | Only a person who holds the inbox creates the organization, once |

## 8. Run order and parallel work

One writer per tree (R2): parallel slices run in **separate worktrees**, at most three agents at once, merged by the
coordinator in the order below. Persistence live runs are serialised on `lemn_conf_m23_test`.

| Group | Slices in parallel | Why they share no file |
| --- | --- | --- |
| 1 | W4b-S1, W4b-S2, W5-S1 | S1 alone edits `PER/index.ts` (S2's types are exported already); W5-S1 touches only `SRV/account/*` |
| 2 | W4b-S3, W5-S2 | S3 owns `log-organization-census-entries.ts` in this group; W5-S2 owns `organization-census-allowlist.ts` and must not touch the log entries |
| 3 | W4b-S4 | then serial: W5-S3 → W5-S4 → W5-S5 → W5-S6. S4 and S5 share the message files and the census allowlist |

**One tree, not three (2026-12-25).** A hook keeps this session's agents from writing in another worktree, so slices run
in this worktree. Two run at once only when one stays in `packages/persistence` and the other in `apps/web`; group 2 is
therefore serial.

**Conditions from the reviews of W4b-S1 and S2 (2026-12-25), for the slices that use them:**

- **W5-S3:** the wiring module passes the store only `tenantApex`, `platformSignUpHost`, `directory`, `onAttemptFailure`
  and `onPlatformHostLink`, and a test asserts it: `connectionUrl` skips the one-database check, `mintId` replaces the id
  generator, and the deadline options can switch the deadlines off. Hooks log the fact's three fields or a fixed line,
  never a `message`. A logged attempt failure does not prove that no organization was made: a batch can commit after the
  settlement has read the row, and the next submit then ends at the login.
- **W5-S4 and S5 (reviews of W5-S1):** pass `scope: THE_PLATFORM` and `expectedHost: { kind: "host", hostname }` from
  `readPlatformSignupHost`, never `public-origin` and never a request value. Map the outcomes as `refusalOfChallenge`
  does; `unreachable` goes on only with both ceilings running and failing closed. No bypass of any kind for sign-up. These
  two checks log under `[account]` with "the platform"; every other sign-up line is under `[signup]` (D14).
- **W4b-S3:** `readHostEntry` has no signal, so an abandoned read may repeat in the background; give it one, or accept the
  extra reads in writing. Call it only for a normalised candidate the admission port allowed, under the 1,000 ms limit;
  treat a suspended entry as the snapshot does; `unexpected-answer` is a failed read, never an absent host.

## 9. Tests: failures in web tests, and e2e on `lemn_conf_m23_test` (task item 5)

**Web tests.** A setup file `WT/support/signup.setup.ts` mocks `@/lib/server/signup/signup-services` per test, as the
shared setup mocks the other instance modules (`WT/support/vitest.setup.ts:63-90`). The in-memory store never rejects,
so failures come from three places:
- `FakeProvisioningStore` over `FakeProvisioningDatabase` with its injected failures (guard abort, unique violation,
  network, dropped reply: `PER/fake-provisioning-database.ts:30-34, 104-115`), for the settled outcomes;
- a scripted stand-in, `WT/support/scripted-provisioning-store.ts`, whose calls answer a given outcome, reject with a
  `ProvisioningStoreError`, or never settle, for the routes' `503`, logging and order tests;
- for the hook, a test that mocks the `NeonProvisioningStore` export and asserts `signup-services.ts` passes
  `writeProvisioningAttemptFailure`; a property test that the writer's line holds only stage, errorType and sqlState for
  generated facts. The store's own deadlines are tested in persistence on `PT/support/mocked-neon-query-driver.ts`, with a
  reply that never comes.

**E2E** (W5-S6), following the translations-overrides precedent (`apps/web/playwright.translations-overrides.config.ts`):
- its own config and directory (`WT/e2e-signup/`, `*.signup.spec.ts`), run by `pnpm --filter @lemnaria/web run
  test:e2e:signup`, never by CI (`ci.yml` is untouched, so the suite is not in CI; flagged);
- a production build on its own port; one mobile project at 390×844 with touch, one desktop project;
- server environment: `DATABASE_URL` as the default suite sets it, `TRUSTED_HOST_SOURCE=host`, `TENANT_APEX=lemnaria-e2e.test`,
  `PLATFORM_SIGNUP_HOST=signup.lemnaria-e2e.test`, the run secret, the fake mail flag and a loopback public origin.
  `PROVISIONING_DATABASE_URL` is **inherited from the shell**, never written in the config; the config refuses to start
  without it, naming the variable only. **No fake price-book flag**, so the new organization's book is the real template;
- the browser maps `*.lemnaria-e2e.test` to `127.0.0.1` (`--host-resolver-rules`). A `.localhost` name cannot be used: the
  mail builder refuses a loopback sign-up host (`SRV/mail/signup-verification-mail.ts:122-130`);
- **checked first, before any spec is written:** `http://*.test` is not a secure context as `localhost` is, and the
  enforced policy carries `upgrade-insecure-requests` outside development (`WEB/lib/security-headers.ts:141-143, 171`),
  which upgrades a non-loopback `next start` to HTTPS. The cross-site check trusts `Sec-Fetch-Site`
  (`SRV/cross-site-request.ts:11-24`), which the browser sends either way. S6 loads one sign-up page and posts one read
  on the mapped host and quotes what happened. If the upgrade or the context breaks it, S6 stops and returns to
  planning with the measurement (candidates: Chromium's `--unsafely-treat-insecure-origin-as-secure` for the run's
  origins; a report-only policy in the run's server only);
- the fake sender's mail stays in the server's memory, so the verify specs **plant a sign-up row** as the owner with the
  hash of a token the spec drew, then open `/ro/signup/verify#t=<token>`. The mail itself is covered by web tests;
- the login URL is `https://` with no port: the spec asserts it and does not follow it (signing in is W6);
- budget per run: the ceilings have no e2e twin, so at most 5 submits and 20 verify posts (a read and a confirm each);
- cleanup: every organization the run made (id ≥ 3, slug with the run's marker, ADR 0151 note of 2026-12-16) and its
  sign-up rows, as the owner, reporting the count; nothing of organizations 1 and 2 is touched.

**Shard budget.** `pnpm gate:e2e-shard-budget` lists the **default config only** (`scripts/gates/e2e-shard-budget.mjs`,
`listShardOfProject`), and no file under `WT/e2e/` changes, so its per-shard counts should equal HEAD's [inf]. It is run
before and after W5-S6, and both outputs are quoted. **Conflict:** if it reports a shard over budget, the fix it names
(raise `matrix.total` in `ci.yml` and `SHARDS_PER_PROJECT`) is forbidden here. The work stops and goes to the owner.

## 10. Visible texts — approved 2026-12-25

Romanian only; **Russian: not written** for every new row. "Reused" rows keep their words exactly and their existing
approval. The owner accepted the
new rows on 2026-12-25 ("I accept textx", read as "texts"; relayed by the M18 session), with the name of Q-B. A changed or
new sentence goes back to the owner first.

**The name.** `Furniture Builder` stands wherever the platform speaks for itself: the sign-up and confirmation pages and
their titles, and the sign-up mail's subject, body and sender name. It is one constant that the sign-up surface passes as
`{brand}`; no message file holds it, and `brand` in `ro.json` stays "Lemnaria". Three accepted sentences print it
(`signUp.mail.subject`, `signUp.mail.intro`, `accountMail.noReply`), and each reads correctly unchanged: "…pentru
configuratorul tău Furniture Builder", "…crearea unui configurator Furniture Builder…", "Trimis din configuratorul Furniture
Builder." So the mail needs an identity of its own in place of `DEPLOYMENT_MAIL_IDENTITY`
(`signup-verification-mail.ts:114`), with the same mailbox address (W5-S4), and a test that no sign-up page or mail says
"Lemnaria".

| Key (proposed) | Where | Romanian | Status |
| --- | --- | --- | --- |
| `signUp.inbox.title` | inbox state | reuse `accountCheckInbox.title`: "Verifică-ți e-mailul" | reused, live |
| `signUp.inbox.body` | inbox state | "Dacă datele sunt corecte, ți-am trimis un e-mail la <strong>{email}</strong>. Deschide link-ul din el ca să alegi parola și să creezi configuratorul." | approved 2026-12-25 |
| `signUp.inbox.validity` | inbox state | reuse `accountCheckInbox.validity`: "Link-ul este valabil 24 de ore." | reused, live |
| — | inbox state | reuse `accountForm.checkInboxHelpTitle`, `accountForm.checkInboxSpam` (not `checkInboxNewest`: a new sign-up does not replace the old link) | reused, live |
| `signUp.confirmation.metaTitle`, `.title` | verify page | "Confirmă crearea configuratorului" | approved 2026-12-25 |
| `signUp.confirmation.lead` | verify page | "Alege parola contului de administrator. Cu ea vei intra în configuratorul tău." | approved 2026-12-25 |
| summary labels | verify page | reuse `signUp.companyName.label` "Numele companiei", `signUp.email.label` "Adresa de e-mail", `signUp.subdomain.label` "Adresa configuratorului" | reused, approved |
| password | verify page | reuse `signUp.confirmation.password.label` "Parola", `.hint` "Cel puțin {minimum} caractere." | reused, approved as described |
| terms | verify page | reuse `signUp.confirmation.consent.label` | reused, approved |
| `signUp.confirmation.reading` | verify page | "Se verifică link-ul…" | approved 2026-12-25 |
| `signUp.confirmation.submit` | verify page | "Creează configuratorul" | approved 2026-12-25 |
| `signUp.confirmation.submitting` | verify page | "Se creează configuratorul…" | approved 2026-12-25 |
| errors | verify page | reuse `signUp.confirmation.errors.consentNotGiven`; password: `accountFieldErrors.passwordRequired`, `passwordTooShort`, `passwordTooLong`, `passwordIsEmail`, `passwordBreached`, `passwordNotText` | reused |
| `signUp.confirmation.errors.termsChanged` | verify page | "Termenii s-au schimbat. Reîncarcă pagina și citește-i din nou." | approved 2026-12-25 |
| limits, network | both pages | reuse `accountForm.rateLimited*`, `offlineTitle`, `offlineBody`, `requestFailedTitle`, `requestFailedTokenBody`, `retry` | reused, live |
| unavailable before any attempt | both pages | reuse `accountForm.unavailableTitle`, `unavailableBody` ("Nu am schimbat nimic…") | reused, live; **never after an attempt**, where it may be false |
| `signUp.confirmation.unsettledTitle` | after an attempt with no answer | "Nu știm încă dacă s-a terminat" | approved 2026-12-25 |
| `signUp.confirmation.unsettledBody` | same | "Așteaptă un minut și deschide din nou link-ul din e-mail. Dacă configuratorul a fost creat, vei ajunge la pagina de intrare." | approved 2026-12-25 |
| — | go-to-login | no text: the page navigates at once to the login page, which offers the reset (D9); nothing says the password was saved | — |
| `signUp.confirmation.tryAgainTitle` | try-again | "Nu am putut termina" | approved 2026-12-25 |
| `signUp.confirmation.tryAgainBody` | try-again | "Încearcă din nou cu același link." (it never says nothing was made: a batch cut off by the deadline may still commit) | approved 2026-12-25 |
| `signUp.confirmation.takenTitle` | address-taken | "Adresa a fost luată între timp" | approved 2026-12-25 |
| `signUp.confirmation.takenBody` | address-taken | "Altcineva folosește deja această adresă. Începe din nou și alege alta." | approved 2026-12-25 |
| `signUp.confirmation.expiredTitle` | link-expired, no token | reuse `accountReset.linkInvalidTitle` "Link-ul nu mai este valabil" | reused, live |
| `signUp.confirmation.expiredBody` | link-expired, no token | "A expirat sau nu este complet. Începe din nou ca să primești altul." | approved 2026-12-25 |
| `signUp.startAgain` | taken, expired | "Începe din nou" | approved 2026-12-25 |
| submit errors | form | reuse `signUp.availability.taken`; `accountForm.challengeLoading`, `challengeFailed`, `challengeUnavailable`, `challengeWaiting` | reused |
| `signUp.notFound.title` | sign-up not-found | reuse `accountNotFound.title` "Pagina nu există" | reused, live |
| `signUp.notFound.body` | sign-up not-found | "Adresa nu duce la nicio pagină de înregistrare." | approved 2026-12-25 |

## 11. Prepared only: what this branch cannot do (task item 7)

Owner or coordinator, never an implementer; variables are add-only and never printed.
1. **Preview and production:** `0059`, `0060` (attended), their grants and read-backs; the role `app_provisioning`; ADR
   0201 d5's order: every host that serves Lemnaria in `organization_domains` **before** `PROVISIONING_DATABASE_URL` **or
   `TENANT_APEX`** is set (from `TENANT_APEX` on, an unmapped host under the apex is never answered by the fallback, SU-6).
2. **The `sirbu.xyz` deployment only:** `TRUSTED_HOST_SOURCE=host`, `TENANT_APEX=sirbu.xyz`, `PLATFORM_SIGNUP_HOST`,
   `PROVISIONING_DATABASE_URL`, `CLIENT_NETWORK_SOURCE` (after checking which address reaches the origin behind
   Cloudflare). Production sets none of the sign-up variables (parent §5.1, Q4).
3. **Read-backs before the variable is set:** `select current_user, session_user, current_database()` over each
   connection (D7's dynamic half); `PLATFORM_SIGNUP_HOST` is in no `organization_domains` row.
4. **DNS** (E4): `signup` and the proxied wildcard; every explicit name of the zone in `reserved-subdomains.ts`.
5. **Turnstile** (E5): `sirbu.xyz` in the widget's hostnames; one siteverify answer observed on a subdomain.
6. **An alert** on `[signup] provisioning-attempt-failed`, `[signup] provisioning-unsettled` and `SIGNUP_PRUNE_FAILED`
   (Vercel log alert or drain), and on the prune cron's non-2xx.
7. **Deployment, push, merge**; the browser pass and captures on `sirbu.xyz` at 390×844 (parent §11).

## 12. Acceptance criteria

Parent criteria, mapped: **W4-4** W5-S5 (two concurrent confirms with two passwords: both answer go-to-login, the stored
hash is one of the two). **W4-5**: its database half (`readActivePriceBook` answers `active` for a provisioned
organization) is a live test in W4b-S1, owed on `lemn_conf_m23_test`; "on its own host" is W6-2. **W4-6** W4b-S2, S3.
**W4-7** W4b-S1 (deadline variants) and W5-S5 (the routes' answers). **W4-8** prune caller: W4b-S4. **W5-1** W5-S3, S4.
**W5-2** W5-S2, with zero directory and overlay calls counted on fakes in S4 and S5. **W5-3** W5-S4. **W5-4** W5-S5 (as
amended by D9). **W5-5** W5-S1 at the unit level; the browser half waits for E4, E5 and W6. **W5-6** W5-S6. **W3-3's
`429` half** W5-S4, S5. **M-1** §4.4. **M-4** W4b-S1, W5-S3.

This plan's own:
- **SU-1** Every request in §4.4's baseline answers byte-for-byte as at HEAD (nonce normalised), with the sign-up
  variables unset in turn and with all set but another host.
- **SU-2** Over the 108 combinations of §4.4: **at the proxy**, every request answers as §4.4's columns say (a
  misconfigured source `503`, an unrecognised sign-up host as at HEAD, an incomplete one an empty `404`); **at the pages
  and handlers**, exactly one combination turns the surface on, and in the other 107 every sign-up page and handler
  answers `404` and calls no store, directory or limiter.
- **SU-3** Submit runs in §5's order: a test per step shows the later steps not called when it refuses (spies counted),
  and the response for an e-mail with a pending sign-up, with an account in any organization, and with neither is equal
  in status, body and headers.
- **SU-4** No password is judged, breach-checked or hashed for a token that is malformed, absent, expired, consumed or
  taken (`hashPassword` spy count 0, property over link states).
- **SU-5** A deadline that ends the attempt after the batch committed still answers go-to-login; one that ends the
  settlement answers `503` with `unsettledTitle`, never "try again" and never "taken".
- **SU-6** With a fallback present and `TENANT_APEX` set, an unmapped candidate host is `404`, never the fallback; a
  non-candidate host is answered as at HEAD.
- **SU-7** With `DATABASE_URL` and `PROVISIONING_DATABASE_URL` naming different databases or endpoints, the surface is
  off (every sign-up page and handler `404`, one `surface-misconfigured` line naming neither value), and the store called
  directly still sends no batch; pooled and direct forms of one endpoint pass.
- **SU-8** Over generated inputs, no log line, error message, response body or URL holds the token, its hash, the
  password, the address, the slug or the company name, except the inbox state's own address, the confirmation page's
  summary, and the login URL's host.
- **SU-10** A `holdName` whose reply is lost answers the inbox state and sends the mail (D17); one refused by the
  database answers `503` and sends nothing.
- **SU-9** `/ru/signup/**` answers `307` to `/ro/signup/**` with the same query (parsed parameters compared).

## 13. Where this plan departs from the parent, and contradictions found

| # | Parent or record says | Code or this plan | Settled as |
| --- | --- | --- | --- |
| C1 | W5-4 and §5.3 step 4: verify answers a `303` [doc: `M23-organization-sign-up.md:285-286, 670`] | The confirm is a JSON `POST` (`SRV/account/account-request.ts:44-56`) | D9: `200` JSON with the login URL |
| C2 | "The page posts only when the visitor submits, never on load" [doc: `:707`] and "shows the company name, the address and the subdomain" [doc: `:282`] | The fragment is never sent to a server | D8: a read-only `POST` on load |
| C3 | The census expects "W5's one wiring module" as the store's importer (`PT/provisioning-variable-census.test.ts:74-84`) | The web imports the package root (`packages/persistence/package.json:9-14`), so the census would see `index.ts` only | §4.1: a by-name census |
| C4 | `SignUpDirectoryPort` asks two questions (`SRV/organization/signup-availability.ts:12-15`) | `LiveNameDirectory` answers one (`PER/live-name-directory.ts:16-18`) | D11 |
| C5 | Turnstile and the breach check are per organization (`SRV/account/turnstile-verification.ts:68-75`, `SRV/account/breached-password.ts:33-35`) | Sign-up has no organization | D10 |
| C6 | §5.1: the sign-up layout "offers every locale" [doc: `:175-176`] | No Russian sign-up text exists [doc: `M23-blocked-and-owner-questions.md` §C]; `catalogue-parity.test.ts` requires `ru` keys | D15 |
| C7 | W6: sign in on `<slug>.localhost` [doc: `:425`] | `readTenantApex` needs two labels (`SRV/organization/platform-host-variables.ts:25-28, 42-45`), and the mail builder refuses a loopback sign-up host (`SRV/mail/signup-verification-mail.ts:122-130`) | §9: `*.lemnaria-e2e.test`; W6's plan should do the same |
| C8 | §5.1: "an unknown host gets the fallback" between W1 and W4 [doc: `:198-199`] | With a fallback, a new tenant's host would be served as Lemnaria (`PER/neon-organization-directory.ts:49-61`) | D12, SU-6 |
| C9 | The deployed `brand` is "Lemnaria" (`WEB/messages/ro.json:2`) | The sign-up page and mail take `brand` from the deployed files, so a new manufacturer's mail reads "configuratorul tău Lemnaria" | Q-B, answered: the constant of §10 |
| C10 | Parent W5 row: two slices | About 20 production files | Six slices here, plus four for W4b |
| C11 | Parent §5.3 step 3: "Turnstile, the ceilings and a body cap come first" [doc: `:265-266`] | The Turnstile token is inside the body | §5: body guards, block ceiling, Turnstile, the form's rules, availability, then the address ceiling (which needs the parsed address; placed after availability so "taken" never depends on the address's count, W5-3) |
| C12 | W4-4: "both requests answer the redirect" [doc: `:552-553`] | With D9 there is no redirect status, only `go-to-login` | Both requests answer `go-to-login` with the same URL |

## 14. QA and reviewers

**Adversarial cases for QA, by slice** (each expected answer is in §3 to §6 and §12):
- **W4b-S1:** a batch that commits after the attempt deadline; a settlement read that never answers; the live
  directory hanging inside the settlement; `PROVISIONING_DATABASE_URL` on `-pooler` versus direct hosts of one endpoint,
  and on two endpoints with one database name; the role correct but `session_user` another; `onPlatformHostLink` and
  `onAttemptFailure` throwing or returning a rejected promise; an `index.ts` re-export renamed (`as`).
- **W4b-S2, S3:** `Acme.x`, `acme.x.`, `acme.x:443`, `a.b.x`, `xn--...`, a reserved label mapped by the owner, the apex
  itself; a host mapped to a suspended organization; 10,000 invented candidate hosts from one network (at most 60
  queries an hour); the miss ceiling's store down; a refresh landing after a merge; two module copies sharing the slot.
- **W4b-S4:** a live row, a row expiring at this instant, a consumed row at 167 and 168 hours; the prune store throwing;
  the platform step failing beside it.
- **W5-S1:** a token whose siteverify host is Lemnaria's, used on organization 3's host, and the reverse; the documented
  test secret off loopback; Lemnaria's expected host byte-identical before and after.
- **W5-S2:** each §4.4 request; `Host: SIGNUP.X`, `signup.x.`, `signup.x:4330`; `x-forwarded-host: signup.x` on a tenant
  host; `/ro/signup/../account/login`; `/ro/signup%2Fverify`; `/RO/signup`; `/ru/signup?a=1&a=2`; a sign-up host
  request with a misconfigured host source; zero calls to the resolver on the sign-up host.
- **W5-S3, S4:** an enumeration oracle (status, body, headers, timing within the mail being sent after the response);
  `ADMIN`, `signup` (the sign-up host itself), an expired holder's name, a name held between availability and hold; a
  lost hold reply; a company name with a line break or a direction mark; a body of 8 KiB plus one byte; a cross-site
  `POST`; the sixth submit and the fourth for one address (`A@x.md` and `a@x.md`); the counter store down.
- **W5-S5:** a made-up token (no hash, no breach call); two confirms at once with two passwords; a replay after success;
  an expired link; a changed terms version; a breached password (nothing consumed); the scripted store rejecting,
  hanging, answering each outcome; the login URL's host not ending in `.<apex>`.

**Reading.**
- **QA, every slice:** this file §2, §3, §12 and the slice's row of §7 and §14; parent §2 *Must not happen*, §5.0, §7 for
  the criteria named; ADR 0201 d4, d6 and its notes; ADR 0151; `engineering-conventions.md`, *Coverage an adversarial
  pass owes*.
- **Logic reviewer:** this file §3 to §6; parent §5.1, §5.3, §5.4, §5.5; ADR 0201; ADR 0172 D1, D5; the diff.
- **Clean-code reviewer:** `engineering-conventions.md`; the diff. Told: the six ceilings now get their callers.
- **Security reviewer (W4b-S1, S3; W5-S1 to S5):** parent §7 *W4 conditions* and *W5 requirements*; ADR 0201 d1, d5 and
  *What remains*; ADR 0197 d6; ADR 0172 D5 and Amendment E; §4.2, §5, SU-4, SU-8.
- **Visual reviewer (W5-S4 to S6):** `browser-and-visual-qa.md`; the mockup (trimmed per Q6); §10; captures at 390×844
  of the form, the inbox state, each verify end state, and the not-found page.

**Governing intent, to paste into each dispatch.** *Only the person who holds the inbox creates the organization, once,
and is never told something false about it. The sign-up host is off unless fully configured, and nothing changes on
any other host.*

## 15. Verification and stop conditions

1. Per slice, the coordinator runs the slice's tests and the affected suites and quotes them (WORKFLOW, narrowed
   2026-12-11). Persistence live files run on `lemn_conf_m23_test` with the guard's `reached database ... as role ...`
   line quoted; `PROVISIONING_DATABASE_URL` set only in that shell.
2. At W5's close: `pnpm gate:e2e-shard-budget` (quoted, before and after), the default e2e suite green and unedited (M-1),
   `test:e2e:signup` green on `lemn_conf_m23_test`, `pnpm format:check`, `pnpm check`. `pnpm ci:local` at the milestone's
   end.

**Stop and return to planning** if: a slice needs a sixth production file; an existing census needs an exception
outside §4.1; the baseline of §4.4 cannot be made equal; the shard gate reports over budget; a deadline cannot be
applied inside the store; Next cannot serve both root layouts as report 02 measured.

## 16. Owner questions

Only these block anything; the rest of §3 is recommended, owner has not ruled.

| # | Question | Recommendation | Blocks |
| --- | --- | --- | --- |
| Q-A | Approve the new rows of §10 | **Answered 2026-12-25: accepted as written** | nothing |
| Q-B | Which name do the sign-up page and its mail carry? | **Answered 2026-12-25: Furniture Builder** (§10, *The name*). It decides no domain, sender address, logo or Russian text | nothing |

**Recommended, owner has not ruled (not blocking):** D1 (sign-up needs a host source); D9 (JSON in place of `303`);
D12 and SU-6 (a host under the apex never falls back); D14 (no alert channel exists; one is prepared in §11); D15 (Russian
drafted, not served; `/ru/signup` redirects to `/ro`); D6's deadline figures; the verify ceiling counting the page's read;
a visitor who mistypes the address holds their own name for 24 hours (the inbox state offers no "wrong address" link).

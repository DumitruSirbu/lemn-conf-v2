# M23 W4 (second slice) and W5 — the sign-up surface (dispatch plan)

> **PLANNED 2026-12-25, at `cee0676c`. Nothing here is built.** Parent: [M23](M23-organization-sign-up.md) §5.1, §5.3,
> §5.4 step 3, §5.5, §5.6, §6 rows W4 and W5, §7 W4-4 to W4-8 and W5-1 to W5-6, and the three sections *W4: what the
> reviews require*, *W4: conditions before the Neon provisioning store is connected* and *W5: what the reviews of the
> early parts require*. Governing records: ADR 0201 with every dated note, ADR 0202 (Proposed), ADR 0172 (D1, D5,
> Amendment E). Every slice follows [`../WORKFLOW.md`](../WORKFLOW.md): QA gates review. **The parent wins where this
> file is silent; §13 lists where this file departs from it.**
>
> **Amended 2026-12-25 (§3a, A1-A6):** W5-S2 adds no route file and no words; W5-S4 is split into S4a (words, exclusion,
> submit) and S4b (form page and layout); SU-1 is restated; SU-11 is added.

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
  request on such a host included (SU-1), except the two differences of A3 (2026-12-25);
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
| D2 | **The request's host is normalised as the resolver does** (`normalizedHostOrUndefined`, `SRV/organization/organization-of-request.ts:112-117`: lower case, port and trailing dot removed) and compared whole with the sign-up host. **How, amended 2026-12-25: A5** | `signup.x:4330` and `SIGNUP.x` are the same host. Whole hosts, never slugs (parent §5.1) |
| D3 | **`proxy.ts` branches on the sign-up host before the host pre-check, and only where a sign-up host can be recognised**: the host source is `host` (a misconfigured source keeps today's `503` for everything, `WEB/proxy.ts:161-162`; with none, no header is read and every host is answered as at HEAD) and `PLATFORM_SIGNUP_HOST` is `configured` (malformed counts as absent). On a request whose host is that host: sign-up paths pass on with the sign-up headers when `TENANT_APEX` is also configured; every other path, and every path when it is not, is an empty `404` there, never handed to the resolver. The provisioning predicate is checked by the pages and handlers (D4), not here. On every other host, `/{locale}/signup` and `/{locale}/signup/**` are **rewritten** to a path that falls to `[locale]/[...unmatched]`, so the tenant's own not-found page answers as it does today. **Amended 2026-12-25: A2 (exact list), A3 (target), A4 (no host read), A6 (order)** | Report 02 measured that `/ro/signup` matches the new group on every host [doc: `research/2026-12-platform/m23-w0/02-cloudflare-and-next-intl.md:171,175`]. Without the rewrite Lemnaria's `/ro/signup` would render the platform group's not-found: same status, different page |
| D4 | **Every sign-up page and handler checks the surface itself** (D1 with the predicate) and answers `notFound()` or an empty `404`. Handlers on a non-sign-up host answer exactly what `api/[...unmatched]/route.ts` answers. **Amended 2026-12-25 (A4):** the page's check gives the `404` status only; its document is the sign-up group's, so the tenant's page on other hosts comes from the proxy's rewrite alone | The proxy is never the only check (ADR 0197 d6), and the `[locale]` layout protects no page [doc: `M23-W1-host-gate-plan.md:407-411`] |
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
| D15 | **Sign-up words go into `ro.json` and `ru.json` in one commit**, with a drafted Russian never marked approved (`docs/best-practices/engineering-conventions.md:66-120`, points 1 and 4; `WT/i18n/catalogue-parity.test.ts`). **Until the owner approves Russian, the proxy branch answers `/ru/signup/**` with a `307` to `/ro/signup/**`**, and a sign-up whose default language is `ru` gets the Romanian mail (as already decided [doc: `M23-blocked-and-owner-questions.md`, §C]). **Amended 2026-12-25:** the `307` is for the served pages only (A2); all of §10 lands in W5-S4a with its exclusion (A1) | The conventions allow one place for a visible string. Rejected: a separate sign-up catalogue (breaks point 1); Romanian words under `ru` (wrong plural forms) |
| D16 | **The inbox answer is a state of the form page**, never a URL holding the address | An address in a URL reaches logs and history |
| D17 | **A `holdName` whose reply is lost (or empty) is answered as held:** the mail is still sent and the visitor sees the inbox state, with one `[signup] hold-reply-lost` line. A refusal that says nothing ran (cold start) is repeated by the store itself (`PER/neon-public-sign-up-store.ts:33-36`); any other failure is `503` with `unavailableBody` | The row may have landed, and the public role cannot read it back (`PER/provisioning-sign-up-store.ts:46-50`). A dead link costs the visitor one more try; a name held 24 hours with no mail costs them the name. Rejected: "try again" (answers `already-held` for their own name) |
| D18 | **The miss path's admission count has its own deadline**, the read deadline of 300 ms (`RATE_LIMIT_READ_DEADLINE_MS`, `SRV/rate-limit/enforce-rate-limit.ts:34-35`); a late count admits nothing | The proxy stops waiting at 300 ms (`WEB/proxy.ts:123-126`) and the page then resolves again, so one first request can count twice; a bounded count keeps that to two |

### 3a. Amendments of 2026-12-25: six contradictions between this plan and the code

Found before W5-S2's production change. Each is engineering; none needs the owner. They amend D2-D4 and D15 and are
not a new ruling on what those decisions are for.

| # | Found | Ruling |
| --- | --- | --- |
| A1 | A `signUp` namespace in `ro.json` must be in `catalogue-groups.ts:93` (`satisfies Record<Namespace, GroupId>`), every leaf becomes `DEPLOYED_KEYS` (`WEB/translations/text-admission.ts:107-109`), so a row on the staff translations screen (`SRV/translations/translation-deployed.ts:30, 61`) and an admissible override, and `WT/translations/panel-copy.test.ts:48-53` then asks for a new place word. Also, `[locale]/layout.tsx:64` renders `<NextIntlClientProvider>` with no `messages`, which sends the whole catalogue to every page (`next-intl` 4.14.2, `react-server/NextIntlClientProviderServer.js:23`) [src] | **No words in W5-S2.** All of §10 lands in **W5-S4a**, in the same commit as: `DEPLOYED_KEYS` built without the `signUp` namespace (one exported constant in `text-admission.ts`); `catalogue-groups.ts` typed over the namespaces without it; `i18n/request.ts` removing it from every catalogue it returns for a request that is not on the sign-up host. Tests `panel-copy.test.ts:52` and `editor-fields.test.ts:137-139` compare against the namespaces without `signUp`. No place word, no new visible text |
| A2 | W5-S2 had a layout and not-found but no page, so a passed-on `/ro/signup` falls to `[locale]/[...unmatched]`, whose layout resolves an organization (`WEB/app/[locale]/layout.tsx:54`) [src] | **W5-S2 adds no file under `app/`.** On a recognised sign-up host the proxy passes on an **exact list** only, in `signup-surface.ts`: the four handlers `/api/signup/availability`, `/submit`, `/verify/read`, `/verify/confirm` from W5-S2 (until each is built, `api/[...unmatched]` answers an empty `404` and resolves nothing, `WEB/app/api/[...unmatched]/route.ts`), and each page **in the commit that adds its `page.tsx`**: `/ro/signup` in W5-S4b, `/ro/signup/verify` in W5-S5. A test holds every listed page to an existing `page.tsx`. Every other path there, `/ro/signup/x` and `/RO/signup` included, is the proxy's empty `404` (as `WEB/proxy.ts:261-264`), now and later. `/ru/<listed page>` is the `307` of D15; any other `/ru/...` is the empty `404`. Page headers, page counting and the `307` are written in W5-S2 for the two page kinds and apply once a page is listed |
| A3 | The rewrite turns HEAD's `x-middleware-next` into `x-middleware-rewrite`, so the proxy's answer cannot equal HEAD's in full [src: `WT/support/signup-surface-baseline.ts:245-253`] | **Target:** the same path with only its second segment replaced, `/ro/signup/verify` → `/ro/_unmatched/verify`, with the request's own query and request headers (nonce and policy), so nothing but that one segment differs from the path HEAD routed. `_unmatched` names no route: a `_` folder is private in Next, and a test holds that no route folder has the name. **The baseline rule** is §4.4 (restated) and SU-1. Two known differences on other hosts: a client-router (`RSC`) request for a rewritten path gets `x-nextjs-rewritten-path` (`next/dist/server/web/adapter.js:386-388`) [src]; the rendered 404's route data may carry `_unmatched` in place of `signup` [inf: not measured; QA measures it on a production build] |
| A4 | With no host source (production) the proxy reads no host (`WEB/proxy.ts:163-165`), so `/ro/signup` would reach the sign-up page, whose own `notFound()` renders the sign-up group's not-found, not the tenant's [src] | **The rewrite is decided from the path alone**, on every request the proxy does not recognise as a sign-up-host request: no host source, sign-up host absent or malformed, or another host. It reads no header. Paths: second segment exactly `signup`, first segment anything but `api` and `internal`, the two top-level folders with a catch-all of their own (a test holds the pair to `app/`'s listing). `app/configurator`, `app/d` and `app/s` hold no route, so `/xx/signup`, `/configurator/signup` and `/d/signup/verify` reach `[locale]` at HEAD and are rewritten; a customer path such as `/d/signup` never reaches the rewrite (A6). D4 stays as the backstop |
| A5 | `normalizedHostOrUndefined` is in a `server-only` module that imports the persistence root (`SRV/organization/organization-of-request.ts:1-4`), and `proxy()` may not import it statically or wait for it (`WT/proxy-page-read.test.ts:413-438`) [src] | **Extract, no dynamic import.** A new pure module `SRV/organization/host-normal-form.ts` (no `server-only`, no package import) holds the steps: lower case, port removed, `domainToASCII`, trailing dot removed. `organization-of-request.ts` keeps `normalizedHostOrUndefined` and its stored-shape check over it. The sign-up comparison needs no shape check: it compares with a host `readPlatformSignupHost` already validated. With a static pure import there is no import failure to answer. `signup-surface.ts` stays pure and imports only it, `host-source.ts` and `platform-host-variables.ts` |
| A6 | `/ru/signup/x` on a Romanian-only tenant answers `307` at HEAD (`WEB/proxy.ts:419-424`); the baseline does not record it (both organizations offer both languages, `WT/support/signup-surface-baseline.ts:110-111`) [src] | **The rewrite replaces only the pass-on at `WEB/proxy.ts:425-426`**, after the misspelled-locale `404` and the language rule's `307`. Order in `proxy()`: misconfigured source `503`, cron, the sign-up host branch, the host check, as at HEAD otherwise. A Romanian-only tenant's `/ru/signup/x` is added to the baseline before the production change |
| A7 | Page counting on the sign-up host needs a platform-ceiling judge, which `proxy()` can reach only through a new dynamic import; W5-S2 may add neither that nor a file (found while building W5-S2) | **Counting moves to W5-S4b**, with the first listed page: one new module `SRV/rate-limit/signup-page-count.ts`, one dynamic import in `WEB/proxy.ts` beside the page count of the tenant hosts, and the pinned number of dynamic imports in the route-tree test raised by one. Both files are declared excess there. No page is served uncounted: none is listed before S4b |
| A8 | `/api/csp-reports` is not on the exact list, so a policy report from a sign-up page ends at the proxy's empty `404` (found while building W5-S2) | **Accepted.** A stored report belongs to an organization and the sign-up host has none. W5-S4b leaves `report-uri` out of the sign-up pages' policy, so no browser posts to a dead address |
| A9 | The proxy's matcher skips paths that end like a file (`/ro/x.png`), so on the sign-up host they reached the tenant layout and the resolver, and a sign-up host outside the apex got Lemnaria's 404 page (found by QA on a production build) | **The resolver itself answers `not-found` for the sign-up host**, before any directory is asked (`organization-of-request.ts`, over `isSignUpHost` of `signup-surface.ts`). The matcher is not changed: it serves every existing host. Such a path answers the framework's bare `404` |
| A10 | §5's submit row made the mail after the address ceiling counted, so a deployment that could not send answered `503` to a new address and `202` to one past its ceiling (a difference an observer could use), and every `503` of ours spent a visitor's allowance. Review of W5-S4a (M1, L2) | **The token and the mail are made right after the name's availability, before either ceiling counts.** Both are made from memory (a random token, a catalogue read from the bundle, a sender built from the environment): no read, no write, no network, proven by the order test (nothing is recorded between the mint and the sender, and no request leaves). A fault of ours is then `503` for every address, and no ceiling has been spent. **A platform ceiling is added:** `signup-submit-by-platform`, counted per whole platform, **PROVISIONAL 100 a UTC day** (a quarter of the mail's 400), judged right after the address ceiling allows and before the hold, so that only a request that would send a mail is counted. Past it, or when it cannot be judged: `503` `unavailable` for every address, with `[signup] signup-platform-ceiling-reached` once per process (or `signup-ceiling-unavailable`). `0058` accepts it: its bucket key is a SHA-256 digest of the ceiling's name and subject, with no list of purposes in the table or in the stores, so `0056` to `0060` are unchanged. The owner's answer changes one constant |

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
| `WT/app/organization-census-allowlist.ts` | W5-S3, S4a, S4b, S5 (amended 2026-12-25, A2: W5-S2 adds no route file): each sign-up layout, page, not-found and route, with the reason "sign-up host only; resolves no organization (parent §5.1)" |
| `WT/lib/server/mail/mail-origin-census-scan.ts` and its tests | W5-S4a: the submit path's call of the mail builder (it reads `PLATFORM_SIGNUP_HOST`, never `LEMNARIA_PUBLIC_ORIGIN`) |

### 4.2 How failures are logged, and how an operator hears of them

| Event | Written by | Line (fields; nothing else) |
| --- | --- | --- |
| An attempt failed and the visitor was told "try again", or the settlement rejected | the store's `onAttemptFailure` → `writeProvisioningAttemptFailure` (synchronous `console.error`) | `[signup] provisioning-attempt-failed` stage, errorType, sqlState |
| `readLink` or `provisionOrganization` rejected | the route, from `reducedCauseOf` | `[signup] provisioning-unsettled` operation, errorType |
| A live link for the platform's own host reached provisioning (the hold should have refused it) | a second store hook, `onPlatformHostLink` (W4b-S1) | `[signup] platform-host-link-reached-provisioning` |
| The surface is configured but malformed (`malformed` from either reader, D7 mismatch) | `signup-services.ts`, once per process and reason | `[signup] surface-misconfigured` variable name only |
| The mail could not be built, or its send was refused or failed | the submit path | `[signup] verification-mail-not-sent` reason |
| A sign-up ceiling could not be judged, so the request was answered `503` | `signup-ceiling.ts`, once per process, purpose and cause | `[signup] signup-ceiling-unavailable` purpose, cause (a closed cause; a refusal past the ceiling writes nothing) |
| The availability answer was `unanswerable` | the availability route, once per process, question and error type | `[signup] availability-unanswerable` question (`sign-up-store` or `live-directory`), errorType (a clamped type name, or `late`; never a message; nothing when the answer is still `taken`) |
| The platform's share of sign-up mails for the day is spent (A10) | the submit route, once per process | `[signup] signup-platform-ceiling-reached`, the event alone. A platform ceiling that cannot be judged is the existing `signup-ceiling-unavailable` with purpose `signup-submit-by-platform` |
| A submission failed past its guards and was answered `503` (a hold the database refused, a store that could not be made, anything else) | the submit route, once per process and per stage, type name and SQLSTATE | `[signup] submission-failed` stage (`hold` or `other`), errorType (a clamped type name), sqlState (accepted by its shape, else `null`); never a message, a constraint name or a value; a framework control-flow throw is rethrown and written nowhere. Added 2026-12-25 after the review of the availability route rejected a silent `503` |
| The sign-up prune failed | the prune step | `[signup] signup-prune-failed` removedAtLeast; and the route's `503` `SIGNUP_PRUNE_FAILED` |
| The sign-up page's read could not be counted (W5-S4b, A7): the counter's module did not load, or the ceiling's judgement failed or did not answer within the 300 ms read deadline, and the page was served | `proxy.ts`, once per process whatever the failure | `[signup] page-count-unavailable` errorType (a type name; never a message). Written by the proxy and not by `signup-log.ts`, and a read the ceiling could not judge also writes the existing `signup-ceiling-unavailable` (purpose `signup-page-by-block`), so a counter that hangs can write two lines: this one at 300 ms and the ceiling's own at 3 s |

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
| `/{locale}/signup*` on another host, or on any host with no host source (A4) | Misspelled locale `404` and language `307` as at HEAD (A6); otherwise the proxy rewrites `signup` to `_unmatched` in the path (A3), read from the path alone: the tenant's `404` page, as at HEAD | Same | Same |
| `/api/signup/*` on another host | Empty `404`, equal to `api/[...unmatched]` (D4) | Same | Same |
| Any path on the would-be sign-up host | Not recognised: answered as any host is at HEAD, `/{locale}/signup*` rewritten as on every other host | Empty `404` from the proxy branch | Listed paths (A2): page `notFound()`, handler empty `404`, a handler not yet built `api/[...unmatched]`'s empty `404`; every other path, `/ro/signup/x` included: empty `404` from the proxy |
| Anything, `TRUSTED_HOST_SOURCE` misconfigured | `503`, as at HEAD (`WEB/proxy.ts:161-162`) | Same | Same |

**How it is tested.** (1) **Baseline first**, before any production change in W5-S2: web tests record, at HEAD and through
`proxy()` and the route handlers, the status, headers (nonce normalised) and body of `/ro/signup`, `/ro/signup/verify`,
`/ru/signup/x`, `GET` and `POST /api/signup/availability`, `POST /api/signup/submit`, `POST /api/signup/verify/confirm`,
`/ro/account/login` on Lemnaria's host with no host source. **Added 2026-12-25:** `/ru/signup/x` on a Romanian-only
tenant (`307`, A6). (2) **Restated 2026-12-25 (A3).** After W5-S2 the same requests, with each sign-up variable unset in
turn and with all set but the request on another host, give equal: status; response headers other than `x-middleware-*`
(nonce normalised); body; the request headers handed on; and the route that answers. Only the routing marker may change,
and only for the `/{locale}/signup*` pages: from pass-on to a rewrite whose exact target is asserted (`downstreamOf` in
`WT/support/signup-surface-baseline.ts:255-275` treats any non-API path as the catch-all, so the target is checked by
value). The two differences of A3 are the only accepted ones; QA requests `/ro/signup` on a production build at HEAD and
after, and quotes both 404 documents. (3) An exhaustive test over the
108 combinations of `TRUSTED_HOST_SOURCE` {absent, `host`, misconfigured} × `PLATFORM_SIGNUP_HOST` {absent, `""`,
malformed, configured} × `TENANT_APEX` {absent, one label, configured} × provisioning {configured, not configured, D7
mismatch}, stated twice: **at the proxy**, each request answers as this table's column says; **at the pages and
handlers**, the surface is on in exactly one combination and every sign-up page and handler answers `404` in the other
107. The test is written in W5-S2 over the proxy and `signup-surface.ts` (amended 2026-12-25: no layout exists yet);
handlers join in W5-S3, S4a and S5, the layout and pages in W5-S4b and S5; it closes in W5-S5. (4) The default e2e suite,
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
| `POST /api/signup/submit` | surface → cross-site, JSON, 8 KiB cap → **block ceiling** → Turnstile (expected host `PLATFORM_SIGNUP_HOST`) → `judgeSignUp` on the server → availability again (a taken name is answered here, the same for every address) → mint the token (256 bits, `SRV/account/email-token.ts:10-14, 42-45`) → build the mail and make the sender, from memory (A10) → **address ceiling** on the e-mail's normal form → **platform ceiling** (A10) → `holdName`, sent once (D17 for a lost reply) → `202` → mail queued after the response | block: 5 a Chișinău day; address: 3 a Chișinău day; platform: 100 a UTC day (provisional) | `503`, nothing held, nothing sent (writes fail closed: ADR 0172 D5; `SRV/rate-limit/refusal-of-write-limit.ts:43-45`) |
| Past the address ceiling | — | — | **Changed 2026-12-26 (owner, Q-S4a-2, relayed):** `429` `rate-limited` with the wait; nothing held or sent. Before: the same `202` and inbox state (parent §5.3 step 3) |
| Past the platform ceiling | — | — | `503` `unavailable` for every address; nothing held or sent; `[signup] signup-platform-ceiling-reached` once per process (A10) |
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

**As built, W4b-S4 (2026-12-25).** `removedAtLeast` and `status` of the night still speak of counters only; the sign-ups
have a member of their own. When only the sign-up step fails, the top `errorCode` is `SIGNUP_PRUNE_FAILED`; when the
counters fail too, it stays `RATE_LIMIT_PRUNE_FAILED` and `signUps.errorCode` names the other. Both codes are in the body
only, never in a log line: a **log** alert looks for `[signup] signup-prune-failed`. `tests/app/organization-census.test.ts`
pins the route's imports and gained the two modules. **Before this deploys**, `0059` and its grants must be on the
environment, or the cron answers `503` every night. **For W5-S3:** the three stores are built independently, so that a
provisioning store or live directory that cannot be made never fails the nightly prune. W5-S3 adds the test; today's pins the single store. D5's `try` is the caller's step.
**Known limit:**
no step of the night has a deadline, so a sign-up delete that never answers ends the request at the platform's own limit,
after every counter was pruned but with no body and no `[signup]` line; a hung platform step did the same before.

**As built, W5-S3 (2026-12-25).** A fifth production file, `SRV/signup/signup-ceiling.ts`, holds the count and judgement
of a sign-up ceiling, since the digest key may be imported from `lib/server` alone. `readSignUpSurface()` hands the two
hosts to its caller, so the services hold none. Each availability question has a deadline of its own, 2,000 ms,
**provisional**: neither store has one. The D7 line names `PROVISIONING_DATABASE_URL and DATABASE_URL` as a pair. The
route answers codes, no text, and every method but `POST` as `api/[...unmatched]` does, on every host. A link is built from
the configured sign-up host and never from the request: `Host: signup.x/anything` normalises to the sign-up host, so the
request's own spelling must not reach a link. The two lines added to §4.2 are written for every `503` of the route, once
for each cause or question.

**As built, W5-S4a part 2 (2026-12-25).** `POST /api/signup/submit` runs §5's order in `submit-sign-up.ts`; the hold and its
lost-reply rule are in `signup-hold.ts`, the mail's preparation, queueing and send in `signup-verification-delivery.ts`,
both ceilings in `signup-ceiling.ts` (`judgeBlockCeiling`, `judgeAddressCeiling`) and the availability ports in
`signup-availability-ports.ts`, which both routes use. The Turnstile action `signup` is in `src/signup/` so the S4b form
can import it. **The wire answers**, each a code with no sentence and `private, no-store`: `202 check-inbox` (a new
sign-up, an address past its ceiling, a lost hold reply, a failed or unqueued mail), `409 taken` (also a name taken
between the check and the hold), `400 invalid-input` with `issues` of `{ field, code }` (the form's reasons, `RESERVED` or
`INVALID` for the subdomain, `MALFORMED` for an address the mail cannot be written to), `403 challenge-failed`, `429
rate-limited` past the network's ceiling, `503 unavailable`. **The hold** is sent once and bounded by a **provisional**
5,000 ms (`SIGN_UP_HOLD_DEADLINE_MS`; the store has no deadline), and a reply later than that counts as lost. **Every
driver error with no SQLSTATE counts as a lost reply** (a refused connection, a proxy's 5xx and an exhausted cold-start
refusal included, though those ran nothing), because persistence keeps nothing that tells them apart; a flag from the
store would. **So do the SQLSTATEs that say the outcome is unknown** (amended 2026-12-25): class `08` (connection
exceptions), `40003`, `57P01`, `57P02` and `57P03`; every other SQLSTATE rolled the batch back and stays a refusal, `503`
with one `submission-failed` line. The visitor is then told `202`, the mail is sent and one `hold-reply-lost` line is
written. **The mail is
always Romanian**, in words and link, whatever the sign-up's default language (D15); the row keeps the chosen one.
**An address past its ceiling is not indistinguishable** from one that is held, since it skips the hold: it answers
faster, its name still reads `available` afterwards, and a repeat of the same name answers `202` and not `409`. All follow
from the order of §5. (Until A10 it also answered `202` in a mail outage where others got `503`; the mail is now made
before either ceiling counts, so that difference is gone, and a platform past its share is `503` for every address.) **What that shows** is that an address
had several sign-up attempts today, never whether it has an account (the ceiling counts hits whoever the address
belongs to). **Three submits silence an address's own sign-up for the day** (figure 3 per Chisinau day, D4): a visitor who
mistypes their name three times with the same address is answered `202` and sent nothing until the next day. The security
review of 2026-12-25 accepts both as documented; the owner may prefer an honest refusal (question in
`M23-blocked-and-owner-questions.md`). **Cloudflare being unreachable lets a request on**, as for every
account form (ADR 0172 Amendment E, item 5), because both of this route's ceilings run and fail closed. `verifyTurnstile`
keeps its loopback-e2e test-secret rule, which this slice neither adds nor removes. **The route's deadlines add up to
21 s** before the response (the network's ceiling 3 s, Cloudflare 3 s, the name's two questions asked one after the other
2 s each, the address's ceiling 3 s, the platform's 3 s and the hold's provisional 5 s) and the mail in `after()` adds 1 s
for the mail ceiling and up to 10 s for the send, which the function's limit also bounds: **32 s if every step ran to its
deadline and still succeeded**, under the route's `maxDuration = 60`. The deployment must allow 60, to be checked at
switch-on (§11). The availability
route needs none: its block ceiling (3 s) and its two questions (2 s each, one after the other) end within 7 s, far inside
any platform default. A failure of ours past the guards is `503` and one
`submission-failed` line; a failure value that breaks `unstable_rethrow` itself (a cause getter that throws, a cause that
loops, a trapping proxy) ends in that `503` as well, and only a throw that is the failure or one of its causes is
rethrown as the framework's signal.

### As built, W5-S4b (the form page)

What the slice built differs from, or adds to, what the sections above say:

- **`report-uri` is absent from the whole sign-up host, not only from its pages.** The policy built for any request on the
  sign-up host (pages, the four handlers and the `307`) carries no `report-uri`, since the report route answers an empty
  `404` on that host. A8 names only the pages; the wider reading was the simpler one to hold.
- **A page read is counted only where `CLIENT_NETWORK_SOURCE` names a network source.** Without one nothing is counted and
  `proxy()` stays synchronous. A read past the ceiling (`signup-page-by-block`, 300 an hour per network block) is answered
  `429` with the account forms' own rate-limit sentence.
- **The count includes every request the proxy passes on to the page**, a prefetch and a `HEAD` among them, since it
  counts what is served and not what a person opened. The counter's module is imported inside the 300 ms read deadline,
  so a slow import serves the page like a slow judgement.
- **A counter that hangs may write two lines**: `page-count-unavailable` at the 300 ms read deadline (§4.2) and the
  ceiling's own `signup-ceiling-unavailable` at its 3 s.
- **Only Romanian is preselected** as the chosen language and the default. Russian is offered as a checkbox, though
  `/ru/signup` answers a `307` to the Romanian page.
- **Titles reuse approved headings**: the form page is titled `signUp.title` and the not-found page its own heading
  (`accountNotFound.title`), with no platform name appended.
- **Words that do not exist, so are not on the page**: no lead sentence under the form heading, no meta description, no
  link onward from the not-found page and no "wrong address" action in the inbox state. The form links nowhere.
- **`accountForm.requestFailedBody` asks for a reload ("Reîncarcă pagina și încearcă din nou.") although the form keeps
  what was typed.** A reload loses it; no approved sentence says "try again" without it. Left as approved; an owner
  question.
- **The form's submit gives up after 35 s** (`SUBMIT_TIMEOUT_MS`, provisional, above the route's 32 s worst case of §6) and
  says the request failed, as it does after a status it does not know. An availability answer is asked once for each
  name for the life of the page (at most 16 names), and none is listened to once a submit has started.
- **Answered and built 2026-12-26 (owner, relayed):** an answer that leaves the outcome unknown (a server error that is not
  the exact `503`, a success the form cannot read, or the 35 s timeout) says "Nu știm dacă cererea a ajuns. Verifică-ți
  e-mailul înainte să încerci din nou." A connection that broke keeps "Conexiunea s-a întrerupt", which may also follow a
  request that arrived.
- **Structure**: the form is `signup-form.tsx` (composition only) with the state in `use-sign-up.ts`, the address's
  question in `use-availability.ts`, one file for each group of fields, the inbox state and the notices, and the pure
  decisions in `signup-wire.ts`, `signup-refusals.ts`, `signup-feedback.ts`, `signup-values.ts` and
  `signup-availability-state.ts`. The copy hooks are in `i18n/use-content.ts`; `TurnstileAction` includes the sign-up action.

### As built, W5-S5 (the confirmation)

What the slice built differs from, or adds to, what the sections above say:

- **The wire.** Every settled state is a `200` with `{ "outcome": <word> }`: `ready` (with `displayName`, `email`, `host`;
  the read only), `go-to-login` (with `loginUrl`, D9), `address-taken`, `link-expired`, `try-again` (the confirmation
  only). Every refusal is a `{ "status": <word> }`: `400 invalid-input` with `issues` of `{ field, code }` (the password's
  codes, `PASSWORD_BREACHED` included, and `consent` `NOT_GIVEN`), `409 terms-changed`, `429 rate-limited`, `503
  unavailable` (nothing was tried) and `503 unsettled` (the call to provisioning rejected, or its answer could not be made
  into a login address). The words are one module, `signup-confirmation-answer.ts`, which both ends import.
- **A made-up token is answered as an expired link** (`200 link-expired`), after the ceiling has counted it, with no read,
  no password rule, no breach call and no hash. A body that is no JSON object is counted and answered `400`.
- **Two nets.** Anything before `provisionOrganization` that fails (the store cannot be made, `readLink` rejects, the hash
  cannot be made) is `503 unavailable`. The call itself has a net of its own: its rejection, or a login address that is not
  one label of the apex with a served language, is `503 unsettled`, never `unavailable`. The route does not read the row
  again after a rejection: the store has already settled by reading it, and rejects only when that read failed too.
- **`provisioning-unsettled` (§4.2) gained two step words, `hash` and `other`**, and **is written once for the process
  and for each step and type name** (`reportProvisioningUnsettled`, one new module-level `Set`, in the module-state
  census; §4.2's row does not say "once", unlike its neighbours). `read-link` covers the store that could not be made;
  `other` is for any failure that no step named (the guards, the network's ceiling, the breach check, an answer that could
  not be made), so that no `503` of the routes is silent. A framework control-flow signal is passed on before any line is
  written, from every step including the call to provisioning (the store calls no framework function, so none can come
  from it; a response that is not ours reads on the page as a failed request, and the read that follows finds the
  organization if there is one).
- **The terms.** The page carries `currentPrivacyNoticeVersion()` (the first entry of the domain's list, a placeholder
  until G2) and sends it back as `consentVersion`; the server compares it with its own after the password and the terms
  have been judged and before the breach call.
- **The client.** `fragment-token` as the reset page uses it. The read goes out once on load (a ref guards Strict Mode, which
  would otherwise spend two of the 20 hourly hits). A late read answer never replaces a newer one (an attempt counter); a
  confirmation whose outcome is unknown (no answer, a request given up at 35 s, any other `5xx`, a `200` it cannot read, a
  login address that is not `https`, exactly one label under the apex, with the account login's path and nothing else,
  and a `200 ready`, which only a read can answer) ends in the `unsettled` screen, and so does a `503 unavailable` after a
  `try-again`, since the first batch may still commit. That screen **keeps the token** and offers the account forms' retry
  word, which reads the link again (the login if the organization was made, the form if the link is still live); the page
  remembers that an attempt may have committed, so no later `503 unavailable` says that nothing changed. Its mark shows a
  question mark (`aria-hidden`). A read given up on at 15 s is a failed request with a retry, not "the connection dropped" (it is not
  known to be down). The fields hold still while a confirmation is out, so an answer about the password that was sent is
  never shown beside another one; the password takes focus when the form first appears and after a retry.
  **The mail's link opened again in the tab that holds the page** (`hashchange`, an opt-in, `useReopenableFragmentToken`,
  so the reset and confirm-email pages are unchanged) takes the token out of the address at once and starts the page over
  with it: the password, the terms and the notice are cleared, a new read goes out, and older answers are ignored. While a
  confirmation is out the token is held and read after its answer, unless that answer sent the person to the login. A
  malformed fragment is removed too, and shows the expired screen only when no good token is held. **Terms that changed
  (`409 { status: "terms-changed", consentVersion }`)** carry the version in force: the page checks its shape (text, 1 to
  32 characters, otherwise a failed request), adopts it for the next confirmation, unticks the box, keeps the typed password
  and the usual button, and keeps the approved sentence beside the box until the box is ticked again. **The token never goes
  back into the address**, and the page is not reloaded. **An attempt belongs to the link it was sent for**: after a
  confirmation whose outcome is unknown, a read of the same link that is answered `503 unavailable` is the unsettled
  ending too (its words say nothing changed), and a different link opened in the tab starts clean. A read that got no
  answer says the connection broke and "open the link again", not that something typed was kept. The call to provisioning
  does not pass a framework signal on (it is answered unsettled, with its line): that step may follow a commit.
  `READ_TIMEOUT_MS` (15 s) and `CONFIRM_TIMEOUT_MS` (35 s) are **provisional** and lie above the routes' worst
  cases (read about 8 s, confirm `maxDuration = 30`); the read route names no `maxDuration`. The fetch keeps
  `referrerPolicy: "same-origin"` as every token page does (`send-account-request.ts`: under `no-referrer` a POST's
  `Origin` may read `null` and the cross-site guard refuses it); the page's own header is `no-referrer`, and the token is
  never in an address when the request goes.
- **Excess files, declared** (§7 named five): `framework-signal.ts` (`rethrowFrameworkSignal`, moved out of
  `submit-sign-up.ts` so that both routes use one), `require-sign-up-surface.ts` (the form page's surface check, moved out
  of its `page.tsx` for the same reason), `served-sign-up-hosts.ts` (the two routes' surface and host check), `signup-log.ts`,
  `signup-form.module.css`, and in `src/signup/`: `signup-confirmation-answer.ts`, `signup-confirmation-feedback.ts`,
  `signup-confirmation-parts.tsx`, `signup-confirmation-support.ts`, `signup-login-address.ts`, `use-sign-up-confirmation.ts`; and
  `account/fragment-token.ts` (the opt-in hook). The two earlier routes keep their own copy of the surface
  check; they were not touched.
- **Pins that moved:** the list is now two pages (`/ro/signup/verify` is no longer an empty `404` and its Russian twin is a
  `307`), four census files gained the three new entries, the 108-combination table of handlers gained the two routes
  (and counts the provisioning store's calls), and a 108-combination table exists for the verify page.
- **Still without words, for the owner:**
  - **Answered and built 2026-12-26 (owner, relayed):** changed terms say "Termenii s-au schimbat. Citește-i din nou și
    bifează acordul."; a page with no token in its address (a reload) says "Deschide din nou link-ul din e-mail." under
    the page's own title. An address that holds a damaged token keeps the "not complete" words, since opening the same
    link again mends nothing.
  - The `unsettled` screen's button uses the account forms' retry word ("Încearcă din nou"); no approved sentence says
    what it does.
  - The screen for a read that failed (a limit, an outage, no connection) has no heading of its own and uses the page's
    title above the notice.
- **Follow-up, not this slice's:** the reset and confirm-email pages still read the fragment once, so the mail's link
  opened again in the tab that holds them changes nothing there; they can adopt `useReopenableFragmentToken` (a separate
  change, with its own answers to a request that is out).
- **Not checked here:** the scroll clearance of the 503 notice's retry button at 1280 x 800 (the clearance went from 160 to
  168 px; no browser was run) and the missing focus ring on an ending's heading, a real browser, the 390 x 844 captures and the real hash's cost (W5-S6 and QA); the store's own
  deadlines (persistence tests); that the deployment allows `maxDuration = 30`.

## 7. Slices

Order and lanes are in §8. Production-file counts exclude paired tests (WORKFLOW, *Scope discipline*).

| Slice | Work (items) | Production files | Depends | Tier | Reading |
| --- | --- | --- | --- | --- | --- |
| **W4b-S1 Store conditions** | (1) export the three Neon stores, the fakes and their types from `index.ts`; (2) D6 deadlines; (3) D7 one-database check and the configured predicate, re-exported through the store module; (4) `onPlatformHostLink` hook; (5) the draw also reads `session_user` and refuses unless both are `app_provisioning` | `PER/neon-provisioning-store.ts`, `PER/open-provisioning-database.ts`, `PER/provisioning-link-statements.ts`, `PER/index.ts` | — | Full + security | This §3 D5-D7, §4.1-4.3; parent W4 conditions (2026-12-24); ADR 0201 d1, d3, d4 and the notes of 2026-12-24 and 25; `PER/scoped-executor.ts:123-133, 281-288`; `PER/repeat-policy.ts`; `PER/test-database-url.ts:60-130`; `PT/provisioning-variable-census.test.ts`; `PT/support/mocked-neon-query-driver.ts` |
| **W4b-S2 One-host read** | (1) `HostDirectorySource.readHostEntry(host)`, mapped only; (2) Neon and fake; (3) contract case and a live test (owed) | `PER/organization-directory.ts`, `PER/neon-organization-directory.ts`, `PER/fake-organization-directory.ts` | — | Full | §3 D12, §6; parent §5.4 step 3; `PER/neon-organization-directory.ts:49-120`; backlog 388 |
| **W4b-S3 Miss path** | (1) the snapshot's miss capability and merge; (2) the admission port and its ceiling call; (3) the resolver hands the port in; (4) SU-6 | `SRV/organization/snapshot-organization-directory.ts`, `SRV/organization/organization-of-request.ts`, `SRV/organization/organization-directory-instance.ts`, `SRV/organization/host-miss-allowance.ts` (new) | S2 | Full + security | §3 D12, §6; parent §5.4 step 3, W4-6; `SRV/organization/tenant-subdomain-host.ts`; `WEB/proxy.ts:187-268, 349-361`; `SRV/rate-limit/enforce-platform-ceiling.ts`; report 02 §2e; `WT/support/vitest.setup.ts:63-90` |
| **W4b-S4 Prune and the wiring module** | (1) `signup-services.ts` with the public store; (2) `signup-log.ts`; (3) the prune step; (4) the route's body and `503` | `SRV/signup/signup-services.ts` (new), `SRV/signup/signup-log.ts` (new), `SRV/rate-limit/prune-rate-limits.ts`, `WEB/app/api/cron/prune-rate-limits/route.ts` | S1 | Full | §3 D5, D13, D14, §4.2, §6; W3 plan D10; ADR 0201 d6; `SRV/rate-limit/platform-prune-log.ts` |
| **W5-S1 Turnstile and breach check, baseline first** | (1) **first commit, tests only**: today's rule (siteverify `hostname` = host of `LEMNARIA_PUBLIC_ORIGIN`; any other refused); (2) expected hostname from the caller; (3) account routes pass the organization's canonical host; (4) the log scope for both checks | `SRV/account/turnstile-verification.ts`, `SRV/account/account-request.ts`, `SRV/account/breached-password.ts` | — | Full + security | §3 D10; parent §5.6 row *Turnstile*, W5-5; ADR 0172 D5 and Amendment E item 5; `SRV/account/turnstile-verification.ts:84-230`; `SRV/organization/organization-mail-identity.ts:53-222`; W2b plan §17 |
| **W5-S2 Host surface** (amended 2026-12-25, §3a) | (1) baseline tests of §4.4 with A6's addition (first commit); (2) `host-normal-form.ts` extracted (A5); (3) `signup-surface.ts`: D1's first three conditions, the sign-up host judgement, the exact list (four handlers, no page, A2) and A4's path rule (second segment `signup`, first not `api` or `internal`); (4) proxy branch, the rewrite (A3, A4, A6), and for the two page kinds the headers (form: account headers plus Turnstile frame sources; verify: plus `no-referrer`), page counting and the `/ru` `307`, which apply once a page is listed; SU-2's proxy half begins. **No file under `app/`, no words** | `WEB/proxy.ts`, `SRV/signup/signup-surface.ts` (new), `SRV/organization/host-normal-form.ts` (new), `SRV/organization/organization-of-request.ts` | W4b-S1 (built) | Full + security | §3 D1-D4, §3a, §4.4; parent §5.1; report 02 §2c-2d; `WEB/proxy.ts:1-200, 412-429`; `WEB/lib/security-headers.ts:95-120`; `SRV/organization/platform-host-variables.ts`; `SRV/organization/organization-of-request.ts:85-120`; `WT/proxy-page-read.test.ts:409-438`; `WT/support/signup-surface-baseline.ts`; W1 plan §16 |
| **W5-S3 Wiring and availability** | (1) the provisioning store and live directory in `signup-services.ts`, `readSignUpSurface`; (2) D11 port; (3) availability route; (4) provisioning lines in `signup-log.ts`; (5) censuses of §4.1, the availability route's allowlist entry and its arm of SU-2 | `SRV/signup/signup-services.ts`, `SRV/signup/signup-log.ts`, `SRV/organization/signup-availability.ts`, `WEB/app/api/signup/availability/route.ts` (new) | W4b-S1, S4; W5-S2 | Full + security | §3 D5, D11, §4.1-4.2, §5 row availability; parent W5-1; `PER/neon-provisioning-store.ts:59-95`; `PER/live-name-directory.ts` |
| **W5-S4a Words and submit** (split 2026-12-25, A1) | (1) every §10 word in `ro.json`, `ru.json` (draft) and `ro.d.json.ts`, read through `content.ts`; `PLURAL_NODES_PER_CATALOGUE` (`WT/i18n/catalogue-parity.test.ts:32`) rises by one for `signUp.mail.note`; (2) in the same commit, A1's exclusion: `DEPLOYED_KEYS` and the group table without `signUp`, and no `signUp` in any catalogue a request off the sign-up host gets; (3) `submit-sign-up.ts` in §5's order; (4) submit route; (5) the mail's own identity (§10, *The name*); submit reads the mail's words from `deployedCatalogueOf(locale)`, never from `getTranslations` or the request config, which still resolves an organization until S4b | `SRV/signup/submit-sign-up.ts` (new), `WEB/app/api/signup/submit/route.ts` (new), `SRV/mail/signup-verification-mail.ts`, `WEB/translations/text-admission.ts`, `WEB/translations/catalogue-groups.ts`; **excess declared:** `WEB/i18n/request.ts` (the tenant catalogues must lose `signUp` in the commit that adds it), `WEB/i18n/content.ts` and the three message files (data, not logic) | W5-S1, S3 | Full + security | §3 D15, D17, §3a A1, §5 row submit, §10; parent §5.3 steps 1-3, W5 requirements; ADR 0172 D1, D5; `SRV/account/register-account.ts`; `SRV/mail/signup-verification-mail.ts`; `SRV/account/email-token.ts`; `SRV/translations/translation-deployed.ts`; `WT/translations/panel-copy.test.ts`; `WT/translations/editor-fields.test.ts`; `engineering-conventions.md` *Localised copy* |
| **W5-S4b Form page** (split 2026-12-25, A2) | (1) `/ro/signup` joins the list (A2); (2) `i18n/request.ts` branch to `deployedCatalogueOf` on the sign-up host: environment first, no header read under no host source, never the resolver; (3) root layout, no `generateStaticParams`, and `not-found.tsx` with its two words (§10); (4) form page (server shell, site key, nonce); (5) client form (availability on blur, inbox state); W5-S2's form headers, page counting and `/ru` `307` tested through `proxy()` now that the page is listed | `SRV/signup/signup-surface.ts`, `WEB/i18n/request.ts`, `WEB/app/(platform)/[locale]/signup/layout.tsx` (new), `.../signup/not-found.tsx` (new), `.../signup/page.tsx` (new); **excess declared:** `WEB/signup/signup-form.tsx` (new) and any stylesheet: the list entry, the layout and the page land together, since a listed path with no page falls to the tenant tree and a page that is not listed is unreachable | W5-S4a | Full + security + visual | §3 D1-D4, D16, §3a A2, A4, §10; parent §5.1, §5.3 steps 1-3; report 02 §2c-2d; `WEB/app/[locale]/layout.tsx`; mockup `docs/design/mockups/platform/Main.dc.html` (trimmed, Q6) |
| **W5-S5 Confirmation** | (1) `confirm-sign-up.ts` in §5's order; (2) read and confirm routes; (3) verify page shell; (4) client page on the fragment-token pattern; (5) `/ro/signup/verify` joins the list (A2), and W5-S2's verify headers, counting and `307` are tested through `proxy()`. Its words landed in W5-S4a | `SRV/signup/confirm-sign-up.ts` (new), `WEB/app/api/signup/verify/read/route.ts` (new), `WEB/app/api/signup/verify/confirm/route.ts` (new), `WEB/app/(platform)/[locale]/signup/verify/page.tsx` (new), `WEB/signup/signup-confirmation.tsx` (new); **excess declared (2026-12-25):** `SRV/signup/signup-surface.ts`, one list entry that must land with its page, and any stylesheet; SU-2 closes here | W5-S4b | Full + security + visual | §3 D6, D8, D9, §3a A2, §4.3, §5 row verify, §10; parent §5.3 step 4, W4-4, W4-7, W5-4, W5 requirements *Verify*, *Password*; ADR 0201 d4 and the Q15, Q17 notes; `WEB/account/fragment-token.ts`; `WEB/account/use-reset-password.ts`; `WEB/app/[locale]/account/reset-password/page.tsx` |
| **W5-S6 Browser suite and captures** | (0) **first, the host check of §9** (secure context and `upgrade-insecure-requests`); (1) `playwright.signup.config.ts`; (2) `WT/e2e-signup/*.signup.spec.ts` and support (row planting, marker cleanup); (3) script `test:e2e:signup`; (4) the 390×844 captures | No production file (config and tests) | W5-S5 | Light + visual | §9; `apps/web/playwright.translations-overrides.config.ts`; `docs/best-practices/browser-and-visual-qa.md`; ADR 0006, 0151 and its note of 2026-12-16 |

**Per slice: what must not happen, and the intent to paste into the dispatch**

| Slice | Must not | Intent |
| --- | --- | --- |
| W4b-S1 | A deadline that can cut off a settlement after a commit; a value in an error; a second reader of the variable | A lasting fault is heard, and a visitor is never told "taken" for their own name |
| W4b-S2, S3 | A query for a host that is not a candidate; a fallback answer merged or served for a candidate | A new organization resolves on its first request, and an invented host costs nothing |
| W4b-S4 | A live row deleted; a prune failure answered `200` | An unconfirmed address is kept about 48 hours, and a failure is seen |
| W5-S1 | Lemnaria's expected hostname changed; a challenge passed on another host's token | Each host proves its own visitors, and Lemnaria's check is unchanged |
| W5-S2 | Any change on an existing host other than A3's two; a sign-up-host request reaching the resolver or a tenant page; a file under `app/`; a dynamic import or a wait added to `proxy()` | The sign-up host is a world of its own, off unless fully configured |
| W5-S4a | A `signUp` key in a catalogue, a provider's messages, a staff row or an override off the sign-up host; a new visible text. **Amended 2026-12-25:** the staff translations screen's script bundle may carry `messages/ro.json` whole (its client modules import it, which predates this slice; the words are public text, no page shows them and no row or override can hold them), pinned to exactly the modules known today | The words exist only where sign-up is served |
| W5-S3 to S5 | Anything hashed or held before the limits; an answer that differs for a known address; a `GET` that provisions; a path listed before its page exists | Only a person who holds the inbox creates the organization, once |

## 8. Run order and parallel work

One writer per tree (R2): parallel slices run in **separate worktrees**, at most three agents at once, merged by the
coordinator in the order below. Persistence live runs are serialised on `lemn_conf_m23_test`.

| Group | Slices in parallel | Why they share no file |
| --- | --- | --- |
| 1 | W4b-S1, W4b-S2, W5-S1 | S1 alone edits `PER/index.ts` (S2's types are exported already); W5-S1 touches only `SRV/account/*` |
| 2 | W4b-S3, W5-S2 | S3 owns `log-organization-census-entries.ts` in this group; W5-S2 touches neither census file (amended 2026-12-25: it adds no route file) |
| 3 | W4b-S4 | then serial: W5-S3 → W5-S4a → W5-S4b → W5-S5 → W5-S6 (2026-12-25: S4 split, A1, A2). S4a alone edits the message files; S4b and S5 each add one entry to `signup-surface.ts`; S3 to S5 share the census allowlist |

**One tree, not three (2026-12-25).** A hook keeps this session's agents from writing in another worktree, so slices run
in this worktree. Two run at once only when one stays in `packages/persistence` and the other in `apps/web`; group 2 is
therefore serial.

**Conditions from the reviews of W4b-S1 and S2 (2026-12-25), for the slices that use them:**

- **W5-S3:** the wiring module passes the store only `tenantApex`, `platformSignUpHost`, `directory`, `onAttemptFailure`
  and `onPlatformHostLink`, and a test asserts it: `connectionUrl` skips the one-database check, `mintId` replaces the id
  generator, and the deadline options can switch the deadlines off. Hooks log the fact's three fields or a fixed line,
  never a `message`. A logged attempt failure does not prove that no organization was made: a batch can commit after the
  settlement has read the row, and the next submit then ends at the login.
- **W5-S4a and S5 (reviews of W5-S1):** pass `scope: THE_PLATFORM` and `expectedHost: { kind: "host", hostname }` from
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

**The host check, measured 2026-12-26 (Chromium, production build), and the ruling.** Over plain http on
`*.lemnaria-e2e.test` the served policy's `upgrade-insecure-requests` turns every script of the page into https and the
page never starts. With the policy bypassed, the browser sends no `Sec-Fetch-Site`, so the POSTs answer `403` cross-site.
Over local https with a self-signed certificate everything works with the policy as served. **Ruling:** the suite puts a
small https front (`node:https`, forwarding to `next start`, keeping `Host`, adding `x-forwarded-proto`) before the server,
with a certificate that the front makes at start with `openssl` into a temporary directory, reads and removes before its
first request; the browser takes `ignoreHTTPSErrors` and `--host-resolver-rules`. **Never** `bypassCSP`, **never** a forged
`Sec-Fetch-Site`. No private key is committed, and none stays on disk. The two candidates the plan named (an
insecure-origin switch, a report-only policy) are not used.

**As built, W5-S6 (2026-12-26).** `pnpm --filter @lemnaria/web run test:e2e:signup`, never CI (`ci.yml` untouched).
- **Files.** `apps/web/playwright.signup.config.ts` (also listed in `tsconfig.json`), `apps/web/tests/e2e-signup/`:
  `servers.ts` (ports, hosts, urls), `global-setup.ts` (whose returned function is the teardown), `*.signup.spec.ts` and
  `support/` (`run-environment.ts`, `owner-database.ts`, `sign-up-rows.ts`, `organization-facts.ts`, `fixtures.ts`,
  `budget.ts`, `raw-https.ts`, `https-front.mjs`, `outbound-stub.mjs`, `argon2-check.ts` and page helpers). No production file.
- **Servers.** `next start` on 4350 (override `E2E_SIGNUP_PORT`; 4320 to 4324 are refused) and the front on 4351, both from
  one `pnpm run build` (`E2E_SIGNUP_REUSE_BUILD=1` skips it for a developer). Server environment: the application role as
  `DATABASE_URL`, `TRUSTED_HOST_SOURCE=host`, `TENANT_APEX`, `PLATFORM_SIGNUP_HOST`, the fake mail flag, a loopback public
  origin, files-only translations, Cloudflare's documented always-pass site key and secret (accepted only beside the
  loopback origin), the run's digest secret. **No** fake price-book flag, no e2e rate-limit flag, no `CLIENT_NETWORK_SOURCE`
  (all three deleted from the runner's environment, so nothing inherited can set them).
- **Turnstile is faked at both ends, and no existing suite does it** (the plan's premise was wrong: `tests/e2e` never
  drives a Turnstile form). Browser: `context.route` answers Cloudflare's script with a double built through the DOM's
  API (no `style` attribute, which the policy would refuse); the page runs under its policy as served. Server:
  `outbound-stub.mjs` is loaded into `next start` alone (`NODE_OPTIONS=--import`, not into the build) and answers
  siteverify (as a success only for the configured secret and the one token the browser double hands out, `E2E_CHALLENGE_TOKEN`)
  and the breached-password range, passes loopback, the two database hosts and Neon's regional API host
  (`api.<region>.neon.tech`, where the driver's HTTP queries go), and refuses every other host by name, whether `fetch` or
  `node:http(s)` asks. Without that
  allowance every database read failed (measured: availability and verify answered `503`).
- **Database.** Needs `TEST_DATABASE_URL` (owner), `DATABASE_URL` or `E2E_SERVER_DATABASE_URL` (application role) and
  `PROVISIONING_DATABASE_URL`, and refuses to start without any, naming the variable only. Each must pass
  `assertSafeTestDatabaseUrl` before anything is written. That guard refuses a test database whose name `DATABASE_URL` also
  names, which is the case here by design (the server must run as the application role, on the test database), so the
  config moves `DATABASE_URL` to `E2E_SERVER_DATABASE_URL` and removes it from the runner's environment first; the server
  is then handed it explicitly. `loadEnvLocal` is not called.
- **Rows.** Every slug is `e2esu-<6 hex>-<name>`. The setup removes leftovers of earlier runs (prefix `e2esu-`, id of 3 or
  more, **only rows at least two hours old**, so a run in progress on the same database keeps its own), reads the content
  of organizations 1 and 2 table by table (a row count and an md5 of the rows, computed in the database), and refuses to
  run if a table names `organizations` that the suite's cleanup list lacks. The teardown (also after a failure) reads
  again, removes in one transaction by this run's marker, reads again, compares organizations 1 and 2 by content, and
  fails on any leftover, any change (naming the table) or any budget passed. **Exceptions, compared by row count only,
  because serving requests write them:** `rate_limit_counters`, `csp_reports`, `csp_report_cursor` (not yet seen to
  differ in a run: the list is a prediction, to be corrected by the first run that fails on another table). A failed run
  keeps a trace and a screenshot, which hold the test sign-up's token and password (throwaway values, on a test database). Platform
  rate-limit counters carry no slug: their keys are digests under the run's secret, so they stay (7 rows a run, reported)
  until the nightly prune.
- **Budget** (counted from the browser's own requests, by file, per run): 4 of 5 submits, 15 of 20 verify posts, 14 of 50
  availability posts. Confirmation specs run in the mobile project only; the desktop project confirms once, to have a shop
  to ask the host questions of.
- **Specs.** Form (mobile): load, fit and 44 px targets under the policy as served; availability free, reserved, invalid
  and taken (a planted sign-up) by the form and by the route; empty, malformed and unchosen values refused with no post; a
  real submit to the inbox state with the held row read as the owner, then the same name told `409 taken`; the server's
  own refusals (reserved `400`, no challenge `403`). Confirmation (mobile): the organization, its host, administrator
  and price book once, the login address `https` with no port (not followed); the same link again; expired; made-up and
  malformed tokens; refusals beside fields; two browsers and two passwords (one organization, one hash, argon2id checked
  against both); the link reopened in the same tab; back and forward; no token in any request URL or `Referer`. Host
  surface (desktop, from Node with a chosen `Host`, nothing forged): the two pages' headers, the empty `404` for every
  other path including a shop's, the `/ru` `307`s with the query, a shop made by the run refusing the sign-up paths, and
  an unmapped host under the apex answering `404`.
- **Captures** (390 x 844, written outside the tree, `E2E_SIGNUP_CAPTURES` or the system's temporary directory): the form
  empty, with refusals, with each address state, the inbox state; the confirmation ready, expired, without consent and with
  a short password.
- **Not covered.** The real Cloudflare widget and siteverify (a double stands in); the real breach range; the mail itself
  (web tests); signing in at the new login address (W6); `ru`; the desktop captures; the 429 ceilings (their figures
  would spend the day's budget); a database outage (see the report of this slice: a candidate host answered `200` while
  every database read failed, which this suite does not assert).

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
(`signup-verification-mail.ts:114`), with the same mailbox address (W5-S4a), and a test that no sign-up page or mail says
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
| `signUp.confirmation.errors.termsChanged` | verify page | "Termenii s-au schimbat. Citește-i din nou și bifează acordul." | approved 2026-12-26 (relayed; replaces the text of 2026-12-25) |
| `signUp.confirmation.reopenBody` | verify page, no token | "Deschide din nou link-ul din e-mail." | approved 2026-12-26 (relayed) |
| `signUp.outcomeUnknown.title`, `.body` | form, outcome unknown | "Nu știm dacă cererea a ajuns." / "Verifică-ți e-mailul înainte să încerci din nou." | approved 2026-12-26 (relayed) |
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

**As built, W5-S4a part 1 (2026-12-25).** 50 leaves under `signUp`. "Reused" rows point at the existing `account*` keys and
have no copy. The Russian is a **draft**, unapproved and unreachable (D15). `resolveSignUpCopy` in `content.ts` reads them.
**Still without words, for the owner before W5-S4b:** the browser title of the form page and of the not-found page.
**For W5-S4b:** the form's failed-request message is the live `accountForm.requestFailedBody`, not `requestFailedTokenBody`,
which speaks of a link the form does not have. **18 of the 50 were approved as described, not word for word**; the owner
sees them on the captures of W5-S6 before sign-up is switched on.

## 11. Prepared only: what this branch cannot do (task item 7)

Owner or coordinator, never an implementer; variables are add-only and never printed.
1. **Preview and production:** `0059`, `0060` (attended), their grants and read-backs; the role `app_provisioning`; ADR
   0201 d5's order: every host that serves Lemnaria in `organization_domains` **before** `PROVISIONING_DATABASE_URL` **or
   `TENANT_APEX`** is set (from `TENANT_APEX` on, an unmapped host under the apex is never answered by the fallback, SU-6).
2. **The `sirbu.xyz` deployment only:** `TRUSTED_HOST_SOURCE=host`, `TENANT_APEX=sirbu.xyz`, `PLATFORM_SIGNUP_HOST`,
   `PROVISIONING_DATABASE_URL`, `CLIENT_NETWORK_SOURCE` (after checking which address reaches the origin behind
   Cloudflare). Production sets none of the sign-up variables (parent §5.1, Q4).
3. **Read-backs before the variable is set:** `select current_user, session_user, current_database()` over each
   connection (D7's dynamic half); `PLATFORM_SIGNUP_HOST` is in no `organization_domains` row, and is no
   host that serves Lemnaria: a shop's own host named there answers an empty `404` on every page, with no log line. No code
   guards it: the live directory answers for a slug or a host, never a host alone, so this read-back is the only check.
4. **DNS** (E4): `signup` and the proxied wildcard; every explicit name of the zone in `reserved-subdomains.ts`.
5. **Turnstile** (E5): `sirbu.xyz` in the widget's hostnames; one siteverify answer observed on a subdomain.
6. **An alert** on `[signup] provisioning-attempt-failed`, `[signup] provisioning-unsettled` and `[signup] signup-prune-failed`
   (Vercel log alert or drain), and on the prune cron's non-2xx.
7. **Function limit** (W5-S4a, 2026-12-25): the submit route sets `maxDuration = 60` for a worst case of 32 s; read back at
   switch-on that the deployment's plan allows it.
8. **Deployment, push, merge**; the browser pass and captures on `sirbu.xyz` at 390×844 (parent §11).

## 12. Acceptance criteria

Parent criteria, mapped: **W4-4** W5-S5 (two concurrent confirms with two passwords: both answer go-to-login, the stored
hash is one of the two). **W4-5**: its database half (`readActivePriceBook` answers `active` for a provisioned
organization) is a live test in W4b-S1, owed on `lemn_conf_m23_test`; "on its own host" is W6-2. **W4-6** W4b-S2, S3.
**W4-7** W4b-S1 (deadline variants) and W5-S5 (the routes' answers). **W4-8** prune caller: W4b-S4. **W5-1** W5-S3, S4a, S4b.
**W5-2** W5-S2, with zero directory and overlay calls counted on fakes in S3, S4a, S4b and S5. **W5-3** W5-S4a. **W5-4** W5-S5 (as
amended by D9). **W5-5** W5-S1 at the unit level; the browser half waits for E4, E5 and W6. **W5-6** W5-S6. **W3-3's
`429` half** W5-S4a, S5. **M-1** §4.4. **M-4** W4b-S1, W5-S3.

This plan's own:
- **SU-1** (restated 2026-12-25, A3) Every request in §4.4's baseline answers as at HEAD in status, headers other than
  `x-middleware-*` (nonce normalised), body, the request headers handed on and the route that answers, with the sign-up
  variables unset in turn and with all set but another host. The routing marker changes only for the `/{locale}/signup*`
  pages, to the rewrite of A3, whose target is asserted by value; A3's two differences are the only others.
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
- **SU-9** (amended 2026-12-25, A2) On the sign-up host, `/ru/signup` and `/ru/signup/verify` answer `307` to the `/ro`
  page with the same query (parsed parameters compared) once that page is listed; any other `/ru/...` path is the
  proxy's empty `404`.
- **SU-11** (2026-12-25, A1) From W5-S4a, no `signUp` key is in `DEPLOYED_KEYS`, on the staff translations screen (its
  bundle may carry the file, §7, amended 2026-12-25), or in any catalogue `i18n/request.ts` returns off the sign-up host, which is the full catalogue less that namespace; an override for a `signUp` key
  is refused `unknown-key`.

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
  host; `/ro/signup/../account/login`; `/ro/signup%2Fverify`; `/RO/signup`; a sign-up host request with a misconfigured
  host source; zero calls to the resolver on the sign-up host. **Added 2026-12-25:** `/ro/signup/x`, `/ro/signup` and
  `/ru/signup` on the sign-up host (empty `404`: no page is listed yet); `/xx/signup` and `/d/signup` on another host
  (as at HEAD); `/ru/signup/x` on a Romanian-only tenant (`307`); `/ro/signup` with no host source and every sign-up
  variable set (rewritten); `/configurator/signup`, `/internal/signup`, `/d/signup/verify`, `/s/signup/verify` (rewritten but for `/internal`, as A4); `/ro/%73ignup` (QA establishes whether Next routes it to the sign-up page; if so, the rule compares the second segment decoded once, as `hasMisspelledLocalePrefix` does); a rewrite target other than A3's must fail the baseline; `proxy()` still neither
  `async` nor awaiting.
- **W5-S4a:** an override saved for `signUp.notFound.body`; the staff screen's row list and group filter; a tenant page's
  catalogue on `ro` and `ru`, and under the pseudo-locale.
- **W5-S4b:** `/ru/signup?a=1&a=2`; the form's headers and counting through `proxy()`; the layout under no host source; the i18n branch never calling the resolver.
- **W5-S5 (added 2026-12-25):** `/ru/signup/verify`; the verify headers (`no-referrer`) and counting through `proxy()`.
- **W5-S3, S4a:** an enumeration oracle (status, body, headers, timing within the mail being sent after the response);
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
- **Visual reviewer (W5-S4b to S6):** `browser-and-visual-qa.md`; the mockup (trimmed per Q6); §10; captures at 390×844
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

**Stop and return to planning** if: a slice needs a production file not listed or declared in §7 (2026-12-25: was "a sixth production file", which §7 already declared past); an existing census needs an exception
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

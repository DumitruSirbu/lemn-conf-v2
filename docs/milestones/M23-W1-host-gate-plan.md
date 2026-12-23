# M23 W1 — The host gate (dispatch plan)

> **STATE 2026-12-23: BUILT, DATABASE CHECKS PENDING. Not closed, not done.** Commits `a8ff24b5` to `3c602423` on M23's
> local branch (nothing pushed); P0 `e2951853` is on top. See *As built* at the end. The rest of this file is the
> dispatch plan as written.
>
> **Dispatched 2026-12-23.** Parent: [M23](M23-organization-sign-up.md) §5.1, §6 row W1, §7 W1-1 to
> W1-7. **Dispatched 2026-12-23 on M23's branch, stacked on M18** (owner, relayed: "continue with next milestone, dont
> stop and wait my approves"). E1 now gates merging and deploying, not writing. **No database is used**: `0056` is
> written and not applied, and every live proof is owed, so the wave ends as "built, database checks pending".
> **Tier: Full, with a security reviewer.** This wave decides which organization every request belongs to. A mistake
> shows one organization's data on another's address, or takes Lemnaria down. The parent wins where this file disagrees.

**Evidence tiers.** **[src]** read in this tree at `4cb7473e`; the web and persistence code is the same as at `2bdb50af`.
**[doc]** a named record. **[inf]** the architect's reasoning. Re-read every line number at dispatch: M18's merge may
move them. Short paths: `ORG` = `apps/web/src/lib/server/organization`, `WT` = `apps/web/tests`, `PER` =
`packages/persistence`.

## 1. Goal

`TRUSTED_HOST_SOURCE=host` becomes safe to set. After this wave a client cannot cause a database query by inventing a
host, a silent directory cannot hold a request, a suspended organization answers `503`, and a test fails when a new page
or route forgets the organization. **W1 sets no variable and turns no fallback off.** It closes gates one and three of
backlog 388. The fourth (the digest) closes in W2b.

## 2. Scope

**Already built by M18; keep it green, do not rebuild it** [src]
- The resolver and its three outcomes; the `404` for an unmapped host, from the proxy (`proxy.ts:190-205`) and a route.
- The cron exemption (`proxy.ts:148`, `isCronPath` `:161`).
- The strip of `x-lemnaria-organization*` headers.
- The counted read's 300 ms deadline (`proxy.ts:111`).
- A census that drives every `route.ts` under a failing resolver
  (`WT/app/api/qa-m18-w1b-route-census.adversarial.test.ts`). It covers no page and passes a route that never resolves.

**In:** the snapshot, both deadlines, suspension, the census, `0056`, the runbook step, the `x-forwarded-host` delete.

**Out**
- The miss path and `invalidate`: W4. Between W1 and W4 an unknown host is answered from the snapshot alone.
- Languages and the canonical host in what the directory returns: W2 and W2b.
- A neutral page for a suspended organization: parent §9 Q12. W1 answers an empty `503`, like the proxy's other refusals.
- A command to suspend: W6. In W1 only a test or the owner's SQL sets the status.
- Backlog 396 (failure lines re-resolve the organization). Its wait is bounded here; its design is not changed.

**Must not happen**
- An unmapped, suspended or unreadable organization served as the fallback organization.
- One organization's bad row, or one bad host, making every host fail.
- A stale snapshot served after its interval because the refresh failed.
- A shared slot that holds a promise, an error or an instance of one of our classes.
- A test world that sees another world's snapshot.
- A change in what Lemnaria's visitors get while `TRUSTED_HOST_SOURCE` is absent (M-1). D7 states the one exception.
- A cron run refused, or a suspended organization's backup skipped.
- A log line that holds a host, a header value or a driver's text.
- `0056` applied to the shared staging test database before the merge, or added to `ATTENDED_MIGRATIONS`.
- An environment variable set, changed or removed by an agent.

## 3. Facts the wave rests on

- **The cache is per host.** `ORG/host-resolution-cache.ts`: 30 s, 500 entries, no deadline, one cache per directory.
  Its only caller is `ORG/organization-of-request.ts:62` [src].
- **Tests replace the directory at one place**, `ORG/organization-directory-instance.ts` (`WT/support/vitest.setup.ts:78`
  and four test files) [src]. So a snapshot placed inside that module reaches no test that fakes the directory.
- **Many fakes are written by hand** as `{ resolveHost, listOrganizations }`. A new method on `OrganizationDirectory`
  would break them. The snapshot read therefore gets its own interface.
- **The proxy, the pages and the routes load separate copies of a module**, but see one `globalThis`
  ([report 02](../research/2026-12-platform/m23-w0/02-cloudflare-and-next-intl.md)). `price-stores.ts:132-154` is the
  pattern: a `Symbol.for` key, read on every call.
- **`app_designs` can already read every column the snapshot needs** (grants runbook, `0036` section, step 4) [doc].
- **The proxy fails open by design** (M18 W3 ruling c): when the check fails, the request continues and the route
  resolves again. This wave keeps that rule.
- **The proxy's rebuilt headers are what next-intl receives** (`proxy.ts`, `answerRequest`: `securedRequest` goes to
  `handleLocaleRouting`) [src]. So deleting a header there works.
- **No file under `apps/web/src` holds `"use server"`** [src]. So no server action compares origins with
  `x-forwarded-host`.
- **Cron jobs never resolve by host**, and the backup and prune jobs list organizations of every status
  ([re-check](../research/2026-12-platform/m23-w0/03-source-recheck-and-census.md)) [src].

## 4. Decisions

| # | Decision | Why, and what was rejected |
| --- | --- | --- |
| D1 | **The snapshot is a decorator**, `SnapshotOrganizationDirectory implements OrganizationDirectory`, made in `organization-directory-instance.ts`. The resolver calls `directory.resolveHost(host)` as today | Rejected: a slot read inside the resolver, which would leak one test's world into another. `listOrganizations` passes straight through, so jobs always read fresh |
| D2 | **`host-resolution-cache.ts` is deleted.** | Two 30 s layers would make a change take up to 60 s |
| D3 | **A narrow interface, `HostDirectorySource`, with one method, `readHostDirectory()`.** The Neon and fake directories implement it beside `OrganizationDirectory` | Rejected: a third method on `OrganizationDirectory` (about 26 web test files write or wrap that interface) |
| D4 | **The slot holds settled, plain data**: `{ directory, askedAtMs }` under `Symbol.for("lemnaria.hostDirectorySnapshot")`. The pending ask stays in the decorator instance. An answer replaces the slot only if its ask started later than the held one | A class instance fails `instanceof` in another module copy. A shared promise would tie copies together |
| D5 | **Interval 30 s, refreshed when a request finds it old.** At most one ask at a time per module copy. A failed ask is not kept | The same lifetime as today. A timer would keep a process awake. An `askedAtMs` in the future counts as old, so a clock step back cannot freeze it |
| D6 | **A bad organization row fails only its own hosts.** `resolveHost` throws `unexpected-answer` for them, as today; it never answers the fallback. A bad fallback row fails only unmapped hosts | One query for all organizations must not give one row the power to stop everyone (backlog 391 is the same mistake in a job) |
| D7 | **Deadline on the ask: 5,000 ms**, in the decorator, retries included. It rejects as `OrganizationDirectoryError("unavailable")`. A late answer may still fill the slot | One bound covers the proxy, pages, routes and `organization-of-failed-request.ts`, with no edit there. The retries alone wait 500 and 1,500 ms (`retry-on-transient-failure.ts:18`) [src], so a figure near 2,000 ms would cut them off. **It also applies to Lemnaria without a host source**: an ask slower than 5 s fails where today it would wait. This is a deliberate exception to M-1, for an outage only |
| D8 | **Deadline on the proxy's pre-check: the existing 300 ms**, started after the resolver's modules have loaded. Late means fail open, with today's one line per error name | A page read that is also counted waits at most twice that. The route then waits for D7 at most |
| D9 | **Suspension is a new outcome**, `{ status: "suspended" }`. Any status other than `active` and `suspended` stays `not-found` | A neutral `404` would tell search engines the shop is gone. `503` says it is temporary |
| D10 | **`503` comes from the proxy.** In code behind it, `organizationOfHeaders` throws `OrganizationSuspendedError` | A Next page cannot choose the status `503` [inf]. So in the fail-open window a page ends in the framework's server error and shows nothing, and a route answers `503` |
| D11 | **With no host source the proxy checks nothing**, so a suspended fallback organization would fail behind the proxy, page by page. W6's command refuses to suspend it | Adding a directory ask to every production request for a state that must not exist |
| D12 | **`x-forwarded-host` is deleted in S4; `x-forwarded-proto` stays** | The first lets a client write the alternates `Link` header. The second is probably what makes those links `https` behind a TLS proxy [inf]. It is live today and may land on main earlier, alone |
| D13 | **`0056` also adds one canonical host per organization** (a partial unique index) | W2b reads "the" canonical host. The table is empty now, so the rule costs nothing |

**What `readHostDirectory()` returns** (the contract between S1 and S2; plain data):

```ts
interface HostDirectoryEntry {
  readonly organization: Organization | "unreadable";
  readonly hosts: readonly string[];
  readonly isFallbackForUnmappedHosts: boolean;
}
type HostDirectory = readonly HostDirectoryEntry[];
```

The type only grows. **W2b adds `canonicalHost` to the entry.** Languages do not go here (parent §5.2).

**What each consumer does with a suspended organization**

| Consumer | Behaviour | Edit |
| --- | --- | --- |
| `proxy.ts` pre-check (`:190`) and counted read (`:454`) | `503`, empty, `X-Robots-Tag: noindex`; no limiter hit | S4 |
| `ORG/request-organization.ts` | Throws `OrganizationSuspendedError` | S3 |
| `ORG/read-organization-or-refuse.ts` (most routes) | `unavailable()` `503`, no failure line | S3 |
| `api/contact-submissions/route.ts:112` | `503`, nothing stored, no outage line | S3 |
| `account/signed-in-page.ts:97` | Rethrows, so no "unavailable" screen is shown | S3 |
| `i18n/request.ts:53-64` | Rethrows already: it catches only a directory failure | None; a test pins it |
| `visitor-resume.ts:47` | Its refusal redirects to the room page, which fails there. The cookie is kept | None; a test pins it |
| `answerFailureOf` (`account-request.ts:148`), `organization-of-failed-request.ts` | `503`, and one line naming `unresolved` | None. Reached only while the proxy fails open |
| `/api/cron/*` | Runs, and includes suspended organizations | None; W1-4's test pins it |

## 5. Migration `0056` (a specification, not a file)

Name: `0056_organization_host_and_id_checks.sql`. **Unattended; it must clear the screen, so it is not in
`ATTENDED_MIGRATIONS`.** One `do` block for each constraint, in the form of `0003`:

```sql
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'organization_domains_host_alphabet'
      and conrelid = 'organization_domains'::regclass
  ) then
    alter table organization_domains add constraint organization_domains_host_alphabet
      check (host ~ '^[a-z0-9_.-]+$');
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'organizations_id_is_positive'
      and conrelid = 'organizations'::regclass
  ) then
    alter table organizations add constraint organizations_id_is_positive
      check (id >= 1);
  end if;
end $$;

create unique index if not exists organization_domains_one_canonical
  on organization_domains (organization_id) where is_canonical;
```

What the screen requires (`PER/src/migration-safety.ts:565-608`) [src]: the same constraint name twice; the same
unqualified table name twice; no comment inside a body; no function call in the check, and `and (` reads as one; nothing
after the check but `); end if; end $$`. Backlog 384 also asked for a trailing-dot clause. `0036` has it already.

**Before applying, on each database, as the owner, read-only. Expect no rows from each:**

```sql
select host from public.organization_domains where host !~ '^[a-z0-9_.-]+$';
select id from public.organizations where id < 1;
select organization_id from public.organization_domains where is_canonical group by 1 having count(*) > 1;
```

A row means stop and report. The file would fail and roll back.

**Where it runs, in order**
1. M23's test database, by the runner, in S1, and only after S0 is committed. Then M23's dev database, before the e2e run.
2. **Nowhere else before the merge.** The runner refuses a database whose ledger is ahead of the checkout, so applying it
   to a shared database turns every other branch red (backlog 320). This holds for M23's own databases too: no other
   branch may still be using them.
3. At the merge: the shared staging test database, then the pipeline's preview and production, unattended.

## 6. Slices

One owner per file. **S0 → S1 → S2 → (S3, S4) → S5 closes last.**

**S0 Point the tests at M23's databases (first commit; before any live run).** M18's last commit before its merge puts
`lemnaria_test` and `lemn-conf-v2-staging` back in `ALLOWED_TEST_DATABASE_NAMES` (`PER/src/test-database-url.ts:21-27`),
and CI chooses M18's secret only when the branch is named `m18-multi-tenant-foundation`
(`.github/actions/m18-test-database/action.yml`), which is due to be removed after that merge [src]. So a branch cut
from main reaches the shared database, and the first live or CI run would apply `0056` there. S0 does this:
1. Narrow the allowlist to M23's test database (E2; recommended `lemn_conf_m18_test`), and nothing else.
2. Make the CI action choose that database's secret on M23's branches too, with the assertion script run there. If the
   archive commit already removed the action, its five callers and the script, bring them back. Every branch that carries
   `0056` needs this, slice worktrees included if they are pushed. The secret itself is the owner's.
3. Update the tests that pin the names: `migration-target.test.ts:70-124`,
   `qa-8b-test-database-guard.adversarial.test.ts:121-128`, `apps/web/tests/e2e/support/e2e-server-database-url.test.ts`,
   and the assertion script's own test. Search for both names again at dispatch.
4. Prove it: the guard refuses `lemnaria_test` and `lemn-conf-v2-staging`, and CI prints the line that names M23's
   database.

**Changed 2026-12-23.** M18's session confirmed that M18 keeps `lemn_conf_m18_test` until its PR is merged and archived,
and that `0056` there would stop its suites. So M23 needs a database of its own; the name proposed to the owner is
`lemn_conf_m23_test`, **not approved and not created**. Until then CI gives M23's branches an empty
`TEST_DATABASE_URL`, so their live jobs fail and reach nothing. Read "M23's test database" that way in this plan.

**S0 is reverted in M23's last commit before its merge to main**, named in the message as "REVERT BEFORE M23's MERGE".
Tier: Light, with the security reviewer reading the CI change. Reading: M18 plan `:831`; `environments-and-resources.md`,
*M18 databases* and *Test-database isolation*; ADR 0006, 0054; backlog 320.

| Slice | Work | Production files | Tests to write or change | Reading |
| --- | --- | --- | --- | --- |
| **S1 Persistence** | `0056`; `readHostDirectory()` on the Neon and fake directories: one statement over `organizations` left join `organization_domains`, with the fallback flag, retried like the others; a bad row is marked, not thrown | `PER/src/migrations/0056_….sql`, `organization-directory.ts`, `neon-organization-directory.ts`, `fake-organization-directory.ts`, `index.ts` | New `migration-0056-text.test.ts` (text, screen verdict, not attended) and live refusals (W1-3). Change `migration-files.test.ts:83` and `qa-m18-w1-organization-tables.adversarial.test.ts:439`, which compares the live tables with `0036` alone. Extend `organization-directory.test.ts`, `neon-organization-directory.test.ts` and its live file: both directories give one answer | §4 D3, D6, D13; §5; backlog 384, 391; ADR 0197 d6, d9; ADR 0096 d5; `0003`, `0036`; `migration-safety.ts:555-680`; grants runbook, `0036` section |
| **S2 Snapshot** | The decorator, its slot and its deadline; the cache deleted; the `suspended` outcome | New `ORG/snapshot-organization-directory.ts`; `ORG/organization-directory-instance.ts`; `ORG/organization-of-request.ts`; delete `ORG/host-resolution-cache.ts` | New `WT/lib/server/organization/snapshot-organization-directory.test.ts`; the cache cases of `organization-of-request.test.ts:271` onward move there. Change `:265` (suspended). Change `module-state-census-entries.ts:297`. Check the other files that count `askedHosts`, because the resolver no longer remembers an answer for a fake. `directory-misconfigured-callers.test.ts` uses the real instance module, so it clears the slot first | §4 D1–D9; report 02 (module copies); backlog 388; ADR 0197 d6; `price-stores.ts:120-154`; `host-resolution-cache.ts` |
| **S3 Behind the proxy** | Suspension in the route helper, the contact route and the signed-in page | `ORG/request-organization.ts`, `ORG/read-organization-or-refuse.ts`, `lib/server/account/signed-in-page.ts`, `app/api/contact-submissions/route.ts` | Change `request-organization.test.ts:79` (`404` becomes the error). Add a suspended arm to the route census: every non-cron route answers `503` and writes nothing. Exceptions: the two `[locale]` handlers redirect, and `api/[...unmatched]` keeps its empty `404`. Pin `i18n/request.ts` and `visitor-resume.ts` | §4 D9–D11 and the consumer table; `read-organization-or-refuse.ts`; `account-request.ts:120-165`; `visitor-resume.ts:33-50`; ADR 0157; ADR 0188 R2 |
| **S4 The proxy** | `503` with `noindex` in both checks; the pre-check's deadline; the header delete | `apps/web/src/proxy.ts` only | Change `qa-m18-w3-proxy-organization.adversarial.test.ts:287` (`404` becomes `503`). Extend `proxy-organization.test.ts` (deadline, fail open, one line) and `proxy.test.ts` (W1-7). Keep `proxy-page-read.test.ts:403,413,428` green | §4 D8–D12; `proxy.ts:81-240`, `:255-345`, `:365-470`; ADR 0155, 0156; M18 W3 rulings (a) to (d); report 02 (headers); Next proxy docs in `apps/web/node_modules/next/dist/docs/` |
| **S5 Census and runbook** | The census of every entry file; the runbook that maps Lemnaria's hosts; the constraint counts in the grants runbook | None. New `docs/runbooks/mapping-an-organizations-hosts.md`; one edit near `:2300` of the grants runbook | New `WT/app/organization-census.test.ts` and `organization-census-allowlist.ts`; an existing-list check for `api/staff/**/route.ts` (backlog 401, the enumeration half only) | §7, §8; parent §5.1; backlog 388 (O17 note), 401; re-check A2; `qa-m18-w1b-route-census.adversarial.test.ts`; `environments-and-resources.md`, *`TRUSTED_HOST_SOURCE`* |

**Per slice: what must not happen, and the intent to state in the dispatch** (with §11's text)

| Slice | Must not | Governing intent |
| --- | --- | --- |
| S1 | Widen `OrganizationDirectory`; drop or throw on a bad row; list `0056` as attended; touch a database other than M23's | The table refuses what the directory cannot match (backlog 384) |
| S2 | Put a promise, an error or a class instance in the slot; serve an old snapshot after a failure; answer the fallback for a host that is mapped | A client-chosen host never costs a query (backlog 388). The fallback is only for hosts nobody mapped (ADR 0197 d6) |
| S3 | Turn suspension into `404`, a login redirect or an outage line; store anything before the organization is known | The code behind the proxy is the real check, so it refuses by itself (ADR 0197 d6) |
| S4 | Refuse when the directory is late; check a cron path; import persistence statically; log a host; remove `x-forwarded-proto` | The proxy answers early and fails open (M18 W3 ruling c) |
| S5 | Allowlist a file without a reason; count an import as a call; put a canonical host in the runbook's rows | No page or route may forget the organization (backlog 388) |

**Parallel work.** S3 and S4 touch different files and may run at the same time, each in its own worktree cut from S2's
commit. S5's tests may be drafted from the start in a third worktree, but they are judged only on the merged S1 to S4.
**Of the slices, only S1 uses a database**; it is the only live runner while it works. Everything else runs on fakes.

**State between S2 and S4, on the branch only.** The proxy treats the new outcome as `404` in the pre-check and as
"serve" in a counted read, and the code behind it refuses. This is why the wave merges whole and never in part.

**Tier per slice.** S1 to S4: Full with security. S5: Light, but QA plants a file in the census.

## 7. The census (S5)

It covers every `page.tsx`, `route.ts`, `layout.tsx` and `not-found.tsx` under `apps/web/src/app`. Each file is in
exactly one class:

1. **Resolves.** It calls `resolveRequestOrganization`, or one of a short, named list of entry readers
   (`readOrganizationOrRefuse`, `readDesignRouteOrganization`, `readSignedInPage` and the like). Each reader on the list
   has its own test that it resolves. Reaching the module through an import is not enough.
2. **Through its messages.** It loads request messages, and `i18n/request.ts` resolves (O17). One behaviour test proves
   that an unmapped host is `404` on that path.
3. **Allowlisted**, with a reason: `api/cron/*` (own secret, iterates organizations), `internal/*` (no customer data),
   `api/[...unmatched]` (always an empty `404`), `[locale]/[...unmatched]` (always not found), and
   `[locale]/configurator/contact` (shows deployment settings today; **W2b removes this entry**).

For routes the runtime census is extended too: a non-allowlisted method that answers without asking the directory fails.

## 8. Runbook step: map Lemnaria's hosts (written in S5, run by the owner)

**When:** on each deployment, before its fallback is turned off, and before `PROVISIONING_DATABASE_URL` is set there. In
M23 that is the `sirbu.xyz` deployment. Production keeps the fallback (parent §9 Q4); mapping its hosts is still right
before W4. Preview deployments get a new host every time and cannot be mapped, so they keep the fallback.

The owner lists the hosts from the hosting and DNS dashboards, then runs, with the owner's credential:

```sql
begin;
insert into public.organization_domains (host, organization_id, kind, verified_at, is_canonical)
select listed.host, o.id, 'custom', now(), false
from public.organizations o cross join (values ('<host 1>'), ('<host 2>')) as listed (host)
where o.slug = 'lemnaria';
select d.host, o.slug, d.is_canonical from public.organization_domains d
join public.organizations o on o.id = d.organization_id order by d.host;
commit;
```

- Lower case, no scheme, no port, no trailing dot. `www` and the bare name are two rows.
- **`is_canonical` stays false.** W2b builds links from the canonical host, and Lemnaria's links must not move (M-1).
- Wait 30 s, then ask each host for a page. Only after every host answers may the fallback go off.
- To undo, the owner turns the fallback back on. No row is deleted.

## 9. QA counterexamples, with the expected answer

| Slice | Try | Expected |
| --- | --- | --- |
| S1 | Hosts with a space, `/`, `@`, `é`, a trailing newline, an embedded newline | Refused by `organization_domains_host_alphabet` |
| S1 | Ids 0 and −1; id 1 | Refused; accepted |
| S1 | A second canonical host for one organization; two hosts, one canonical | Refused; accepted |
| S1 | `0056` applied twice; the constraint present but the ledger row missing | No-op both times |
| S1 | An organization with no host; one with three; no fallback; a suspended fallback | All in the answer, the status untouched, no row lost |
| S2 | 10,000 random hosts in one interval | One query in all |
| S2 | 100 requests at once on an empty slot | One query; all get its answer |
| S2 | Two decorators (two module copies), the first already loaded | The second asks nothing |
| S2 | An ask that never settles | Every waiting request rejects at 5,000 ms as `unavailable`; the next request asks again |
| S2 | A late old answer after a newer one | The newer one stays |
| S2 | The refresh fails when the interval has passed | The request fails. The old snapshot is not served |
| S2 | The clock steps back an hour | A refresh, not an hour of the old snapshot |
| S2 | One organization with an unknown `kind`, mapped to one host | That host throws; every other host answers; it is never the fallback |
| S2 | A caller edits the organization it was given | The next caller sees no change |
| S2 | A mapped, suspended host, with a fallback present | `suspended`, never the fallback |
| S2 | Status `archived`; status `Suspended` | `not-found` for both |
| S3 | A contact submission, a design save and a sign-in on a suspended host | `503` each; no row, no mail, no limiter hit |
| S3 | A signed-in page on a suspended host, with a valid session | The page throws; no "unavailable" screen and no redirect to login |
| S3 | `/ro` on a suspended host with a visitor cookie | A redirect to the room, and the cookie stays |
| S4 | `/`, `/ro`, `/ro/privacy-notice`, `/api/presets` and `/api/anything` on a suspended host | `503`, empty body, `X-Robots-Tag: noindex` |
| S4 | `/api/cron/prune-rate-limits` on a suspended or unmapped host | Reaches the route |
| S4 | A directory that never answers | The request goes on after 300 ms, with one line in the process and no host in it |
| S4 | A directory that answers at 250 ms on a counted page | Served, and counted |
| S4 | `x-forwarded-host: evil.example` on `/`, `/ro`, `/ro/configurator/room` | No response header holds `evil.example` |
| S4 | `x-forwarded-proto: https` on the same pages | The alternates stay `https` |
| S4 | No `TRUSTED_HOST_SOURCE` | The answer is a response and not a promise; the directory is not asked |
| S5 | A planted page that reads nothing; a planted route that imports a reader and never calls it | Both fail the census |
| S5 | An allowlist entry for a deleted file; an entry without a reason | Both fail |

## 10. Acceptance criteria and their tests

| Criterion (parent §7) | Proved by |
| --- | --- |
| W1-1 No query per host; one bounded refresh | S2's decorator test, as a property over random hosts; the Neon count in S1's live file |
| W1-2 Census | S5's `organization-census.test.ts`, with plants |
| W1-3 `0056` | S1's text test and live refusals |
| W1-4 Suspension | S2 (outcome), S3 (route census arm), S4 (proxy); the existing cron tests, with a suspended organization added |
| W1-5 Unmapped is `404`; cron runs | The existing `proxy-organization`, `request-organization` and `qa-m18-w7-cron-host-exemption` files, unchanged on this point |
| W1-7 Forwarded host | S4's `proxy.test.ts` |
| M-1 Lemnaria unchanged | Lemnaria's e2e on M23's dev database, no spec edited, no host source |

**Contract changes, not regressions.** Three pinned tests say a suspended organization is `404`:
`organization-of-request.test.ts:265`, `request-organization.test.ts:79` and
`qa-m18-w3-proxy-organization.adversarial.test.ts:287`. This plan changes them to the new outcome. Any other existing test
that turns red is a finding.

## 11. QA and reviewers: Reading

- **QA:** this file; parent §2 *Must not happen*, §7 W1; ADR 0197 d2, d6, d9; ADR 0006, 0151 (test organizations have id 3
  or more); `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*.
- **Logic reviewer:** §2, §4, §9; parent §5.1; backlog 384, 388, 391; the diff.
- **Security reviewer:** §2 *Must not happen*, §4 D4 to D12, §7, §8; ADR 0197 d5 to d9, d13; ADR 0155; M18 §2 (the
  2026-12-12 gate) and W3 rulings; the diff. Ask first: can any header, host or timing give a visitor another
  organization, or the fallback in place of a refusal?
- **Clean-code reviewer:** `best-practices/engineering-conventions.md`; the diff.

**Governing intent, to paste into each dispatch.** *The organization comes from the host the owner trusts, and from
nothing else (ADR 0197 d6). Every page and route resolves it itself; the proxy is an early answer and never the only
check. When the directory cannot answer, the proxy lets the request go on and the code behind it refuses. The fallback is
for hosts nobody mapped. It is never the answer for an organization that is suspended or cannot be read.*

## 12. Verification, commits and merge

1. Per slice: paired tests and the affected suites, run by the coordinator and quoted. S1's live run quotes the guard line
   that names its database.
2. After S5, on the merged branch: `pnpm check`, then Lemnaria's e2e without a host source.
3. **One check on a production build**, by the coordinator, against M23's **test** database with `TRUSTED_HOST_SOURCE=host`
   in the shell of that one run, while no live suite runs. Never the dev database: backlog 388's fourth gate allows no
   second manufacturer row outside a test database before W2b.
   a mapped test host serves; the same host answers `503` within 30 s of its status changing,
   and serves again after; the first directory ask is timed against D7. Only a test organization (id 3 or more) is used.
   **Added at the close:** on a suspended test host, with the proxy made to fail open, request `/ro/account/login` twice,
   once as a document and once with the RSC headers, and look for the page's payload in each body (the layout resolves
   no organization, so a page that forgets `requireOrganizationOrOutage()` would show it).
4. Commits: S0; S1; S2; S3; S4; S5; then the review fixes. A migration never shares a commit with web code.
5. QA, then review, then the fixes. The wave merges whole.
6. At the merge: announce `0056` to the other sessions, apply it to the shared test database, and expect every branch that
   has not rebased to go red there until it does.
7. Notes owed at the close (scribe): ADR 0197 d6 (snapshot, deadline, suspension); backlog 384 closed; backlog 388 gates
   one and three closed, two, four and five stated; 401 updated; `environments-and-resources.md`, *`TRUSTED_HOST_SOURCE`*.

## 13. Stop conditions

Stop and report to the coordinator, do not work around:
- A preflight query of §5 returns a row, or the screen refuses `0056`.
- S0 is not committed, or its secret is missing. The database a live run reaches is not M23's, or its ledger is ahead of the checkout.
- `readHostDirectory()` needs a grant that `app_designs` does not hold.
- The slot is not shared between the proxy and a route in the production build (§12 step 3 shows two loads per interval
  per module copy). This is a cost and not a leak: report the count.
- A page can be reached under an unmapped host with no fallback and shows an organization's data.
- A slice needs a sixth production file, or `proxy.ts` outside S4.

## 14. Risks

| Risk | Mitigation |
| --- | --- |
| The first request after a quiet period waits for Neon to wake | D7 bounds it. The proxy lets it go on after 300 ms and the route waits for the same ask, or its own |
| One query for all organizations grows with their number | One small row per host, once in 30 s. Revisit at about a thousand organizations [inf] |
| A suspension takes up to 30 s to apply | Accepted; the same lifetime as today |
| The census accepts a reader that stopped resolving | Every reader on the named list has its own test (§7) |
| M18's merge moves files this plan names | Re-read the line numbers at dispatch |

## 15. Where this plan departs from the parent or the backlog

- Backlog 388 speaks of `invalidate`. W1 has none: nothing in W1 would call it, and W4's miss path makes it optional.
- Backlog 384's trailing-dot clause is dropped as already enforced, and the canonical index is added (D13).
- The parent's W1 row named `organization-of-request.ts` and `proxy.ts` in one list. They have different owners here.

## 16. As built (2026-12-23; coordinator's relay, with the departures checked against the tree by the scribe)

**State: built, database checks pending.** Commits `a8ff24b5` to `3c602423` (`git log d0911968..3c602423`), local
branch only, nothing pushed; P0 `e2951853` (empty seams so W2 and W3 share no file) is on the branch.

**Process** [coord, relayed]. QA ran four rounds. Logic, security and clean-code reviews found no blocker. Review fixes
are in `3c602423`, gated by QA round 4's tests plus **two coordinator fixes made after it that no second reviewer saw**:
`s/[token]` resolves before its shape check, and the provider credit is for layouts only. Several commits used
`--no-verify`; the last three W1 commits passed the pre-commit hook.

**Last gate run by the coordinator** [coord, relayed; not re-run by the scribe]: web 256 files, 6033 passed, 1 skipped;
persistence 23 files, 875 passed, 28 skipped; `tsc` 0 for both.

**Not run:** `0056` on any database, every live test, the provisioning probe, e2e, `pnpm check`, `pnpm ci:local`, the
production-build check (§12 step 3). W1-3 and W1-1's Neon count therefore have no live evidence.

**Departures from this plan**
- **D11 is wrong as written.** The counted read resolves the organization "under any source" (`proxy.ts` comment above
  `organizationOfCountedRead`; `judgeCountedRead` answers `suspended` before the limiter) [source-verified]. So with no
  host source the pre-check asks nothing, but **a counted page under no host source does answer `503` for a suspended
  fallback organization**. Other paths still fail behind the proxy. W6's refusal to suspend the fallback stays.
- **Deployed texts only for an outage.** The request config falls back to the deploy's files only when
  `isDirectoryOutage(failure)`: an `OrganizationDirectoryError` whose failure is not `unexpected-answer`
  (`effective-messages.ts:622-629`; `i18n/request.ts` `messagesOfRequest`). `unexpected-answer` (an unreadable row)
  refuses, as do an unmapped host, a suspended organization and a misconfigured source [source-verified].
- **The layout protects no page.** `app/[locale]/layout.tsx` resolves the organization only through
  `NextIntlClientProvider`, and a refusal there does not hold back the page below it [read in Next's source, not run]. A
  text-only page therefore awaits `requireOrganizationOrOutage()` in its body; it is called by the seven
  `account/*` entry pages (confirm-email, forgot-password, login, register, reset-password, revert-email, verify-email)
  and `configurator/contact/page.tsx` [source-verified, grep]. A new text page that omits it is not caught by the layout.
- **Staff and account notice pages** answer their own "unavailable" notice for an unreadable row (the failure line goes
  through `organizationOfAbsorbedFailure`). **Ruled acceptable** [coord, relayed]; the scribe did not open those pages to
  confirm the notice text.
- **Counted page:** two consecutive 300 ms windows, the pre-check's and the counted read's (ADR 0156 note of this date).

**Owner question:** Q14 in the parent's §9 (full directory outage shows Lemnaria's texts on every address).
**Follow-ups recorded:** backlog 410 to 413.

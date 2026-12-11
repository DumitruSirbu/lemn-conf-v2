# M18 W0 spike — measurement report (2026-12-11)

Measured by a coordinator-dispatched probe agent on `lemn_conf_m18_test` (Neon branch `lemn-conf-v2-staging`,
PostgreSQL 18.7), Node v24.19.0, `@neondatabase/serverless` 1.1.0 (the worktree's copy), `pg` 8.23.1 (scratchpad only).
Every probe from S0.2 on ran as `app_m18` (identity line at the top of each log). The probe scripts lived in the session
scratchpad and are not committed (M18 plan §6, W0 row); the scrubbed logs are beside this file, and a secret scan of
every log found 0 occurrences. **The coordinator re-ran S0.2 and S0.3** (`rerun-s02-s03.txt`, exit 0): the same
results. Labels: [measured] quoted from a log here; [src] read in source; [inf] inference.

## Verdict (§7 Exit)

**The Neon HTTP `sql.transaction` passes S0.2 and S0.3, array and function forms, pooled and direct hosts**
[measured]. W3 implements the executor over HTTP `sql.transaction`; §5.5's `pg`-shaped implementation is not selected.

Note on hosts [src]: the HTTP driver posts to `api.<rest-of-host>` (its default `fetchEndpoint` replaces the first host
label), so both "hosts" reach the same `/sql` endpoint and only the connection-string header differs. For `pg` they are
distinct endpoints.

## S0.1 — role attributes (staging only; `logs-s01.txt`)

| Role | server_version | rolsuper | rolbypassrls | rolcreaterole | in `neon_superuser` | tables owned in `public` |
| --- | --- | --- | --- | --- | --- | --- |
| `app_m18` | 18.7 | false | false | false | false | 0 |
| `staging-boss` | 18.7 | false | **true** | **true** | **true** | 0 |

Preview, production and each environment's migration role: **owner-run, not measured.** [inf] The staging owner
bypasses RLS, so migration DML run as it after `0054` sees every organization's rows (I2).

## S0.2 — scoping, isolation, reuse (`logs-s02-s03.txt`, `rerun-s02-s03.txt`)

Seed: 3 rows for organization 41, 3 for 42.

| Check | HTTP array | HTTP function | `pg` Pool |
| --- | --- | --- | --- |
| `set_config('42')` first, read in the 3rd statement | "42" both hosts | "42" both hosts | "42" both hosts |
| Bare read afterwards | "" | "" | "" |
| 200 concurrent transactions alternating 41/42 | 0 errors, 0 wrong context, 0 foreign rows | same | same (pool max 20) |
| Bare read after a failed transaction (22012) | "" | "" | n/a |

`pg` connection reuse (pool max 1, backend pid read on each borrow): after an explicit `ROLLBACK`, after a failed
transaction rolled back in `catch`, and after a committed transaction, the next borrower reads no organization
[measured]. **After a JS throw following `set_config` and a `release()` without `ROLLBACK`, the next borrower runs
inside the abandoned transaction and reads "42"** [measured, both hosts]. Rule if `pg` is ever adopted (e.g. P4's
`FOR UPDATE`): every exit path rolls back or calls `release(true)` [inf].

## S0.3 — the §5.1 policy (`logs-s02-s03.txt`)

RLS `enable` + `force`, one policy for all commands, `using` and `with check` both
`organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint)`. Held for all six
executor × host combinations [measured]:

| Case | Result |
| --- | --- |
| No context: visible rows | 0 |
| No context: insert | refused, **42501** "new row violates row-level security policy" |
| Context A: visible | only A's rows; `where organization_id = B` → 0 |
| Context A: update / delete B's rows | 0 rows affected |
| Context A: insert naming B | **42501** |
| Context A: update own row to B | **42501** |
| Context A: insert naming A (control) | 1 row |

Error classes for ADR 0146: HTTP `NeonDbError`, `pg` `DatabaseError`; both carry SQLSTATE in `.code`. Without
`nullif`, `current_setting(...)::bigint` on "" fails **22P02**: the `nullif` is load-bearing [measured].

## S0.4 — grants shaped like `contact_submissions` (`logs-s04.txt`, `logs-s04b.txt`, `logs-s04c.txt`)

Grants: `INSERT`; `SELECT (id, client_request_id, reference, payload_digest, created_at, notified_at)`;
`UPDATE (notified_at)`. Statements copied from `neon-contact-submission-store.ts`. Identical on both drivers and hosts.

- **Single-column key `unique (client_request_id)`, context 41:** the app's upsert `on conflict (client_request_id) do
  update … returning`, its repeat, a select of granted columns and the `notified_at` update all succeed; `select
  organization_id` is refused 42501 (privilege); an insert omitting `organization_id` (default 2) is refused by the
  policy. **The policy does not need `SELECT (organization_id)`** [measured].
- **During the expand window, a second organization reusing a key** (context 42, same `client_request_id`) is refused
  **42501** ("violates row-level security policy (USING expression)") instead of getting its own row [measured].
- **Composite key `unique (organization_id, client_request_id)` (the W5 target):** the upsert `on conflict
  (organization_id, client_request_id)` fails **42501 permission denied** without `SELECT (organization_id)`, succeeds
  with it, and fails the same way **on a table with no RLS** — a conflict arbiter that includes a column needs SELECT on
  it [measured]. `on conflict do nothing` with no target succeeds without it.

## S0.5 — re-scoping inside one HTTP array (informational)

A second `set_config` inside one array re-scopes the statements after it:
`[{"org":"41","labels":"a"},{"org":"42","labels":"b"}]` on both hosts [measured].

## S0.6 — latency (`logs-s05-s07.txt`; laptop, 5 warm-ups, 100 sequential `select count(*)`)

| Executor | Bare p50 / p95 ms | Scoped p50 / p95 ms |
| --- | --- | --- |
| HTTP array, pooled | 53.3 / 58.2 | 57.3 / 65.1 |
| HTTP function, pooled | 54.3 / 84.6 | 57.6 / 69.6 |
| `pg` pooled (max 1) | 44.1 / 51.8 | 180.2 / 206.0 |
| HTTP array, direct | 54.3 / 59.6 | 57.4 / 81.0 |
| HTTP function, direct | 54.4 / 69.9 | 56.6 / 71.4 |
| `pg` direct (max 1) | 46.2 / 65.1 | 186.9 / 207.5 |

HTTP scoping adds about 3–4 ms at p50 (one request either way); a scoped `pg` read is four round trips [measured].
[inf] Laptop over TCP; not a serverless figure.

## S0.7 — retry after an injected transient failure (`logs-s05-s07.txt`)

The real `retryOnTransientFailure` (imported through tsx); attempt 0 committed and then threw the helper's empty-reply
`SyntaxError`, so the retry re-sent a committed write. With a client-chosen UUID `client_request_id`,
`unique (organization_id, client_request_id)` and `on conflict … do nothing` under context 41: attempts 1, 0 → **1 row**
on all four executor × host runs; an unkeyed control table got 2 [measured].

## Resources left in place

Schema `m18_w0_probe` in `lemn_conf_m18_test` with seven probe tables and grants to `app_m18`, created as the owner
role; left for the owner to keep or drop (`drop schema m18_w0_probe cascade`). No role created; nothing else touched.

## Carry-overs for planning

1. `SELECT (organization_id)` is needed **at W5** (the composite conflict target), not W8b.
2. Until the contracts, a cross-organization reuse of a still-global key is refused 42501.
3. `pg`'s rollback-or-destroy rule, if `pg` is ever adopted.
4. The owner's S0.1 measurements on preview and production.

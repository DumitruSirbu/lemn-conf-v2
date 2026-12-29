# ADR 0208 — Each CI persistence job has its own test database

- **Status:** Accepted
- **Date:** 2026-12-29
- **Amends:** [ADR 0006](0006-tests-never-touch-the-application-database.md), by adding names a destructive suite may target.

## Context

The eight persistence jobs shared one database, so the test-schema advisory lock made CI runs queue behind each other
and fail with `TestSchemaLockTimeoutError`. One `main` run waited about 2h50m before its database jobs started, then
took 83 minutes (run 52513819568).

## Decision

The owner asked for parallel chunks of about 30 minutes, using one database user that can reach several databases.

1. Eight databases on the Neon branch `staging`, owned by `staging-boss`: `lemn_conf_ci_exclusive_1..3` and
   `lemn_conf_ci_shard_1..5`. An advisory lock belongs to one database, so the jobs no longer wait on each other.
2. No new secret: each job swaps its database name into `TEST_DATABASE_URL`
   (`scripts/ci/use-test-database.mjs`) and migrates that database before testing.
3. The e2e jobs and local gates stay on `lemn-conf-v2-staging`. The persistence jobs no longer migrate it, so the e2e
   jobs do.

## Consequences

- Two CI runs still take turns, but only job by job with the same number.
- The eight databases share one Neon compute and one set of roles, so a test that changes server-wide state can now
  reach another job.
- Rejected: a temporary Neon branch per job. It removes all queueing, but puts a Neon API key in CI.

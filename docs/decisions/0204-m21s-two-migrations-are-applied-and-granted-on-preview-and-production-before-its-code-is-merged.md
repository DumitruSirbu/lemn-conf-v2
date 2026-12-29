# ADR 0204 — M21's two migrations are applied and granted on preview and production before its code is merged

Status: **Accepted** (2026-12-26, the owner, relayed by the coordinating session)
Date: 2026-12-26
Type: Decision (the order is the M21 W3 plan's D7; the owner agreed to record it)
Milestone: M21, at its close

**Evidence tiers.** **[owner]** relayed by another session. **[src]** read in the tree. **[doc]** read in a document here.

## Context

`0061` creates `daily_allowance_usage` and `0062` creates `account_premium_passes`. [ADR 0203](0203-m23s-five-migrations-land-on-main-before-the-code-that-reads-them-and-the-merge-comes-before-the-apply.md) put
the merge before the apply for M23's five files, because no code on `main` read their tables [doc]. M21 is the other
case: its merge brings the readers with it.

- The nightly prune route deletes from `daily_allowance_usage`, on a schedule in `apps/web/vercel.json` [src].
- From wave W4, starting a new kitchen in organization 1 spends from that table [doc: the parent plan].

A merge to `main` is deployed by Vercel's Git integration, which runs no migration check [doc: the grants runbook]. So nothing refuses a
merge that comes too early. The prune would fail every night, and with W4 in, consumers would get no new kitchens.

## Decisions

1. **The order is apply, then grant, then merge.** The owner applies `0061` and `0062` and issues their three grants on
   preview, then on production. The merge is made once, after both are read back.
2. **No branch carries a reader of either table, or the prune schedule, onto `main` before the apply.** An early
   pull request for the schema must not carry them either.
3. **The merge follows the same day.** The migration files must be the same bytes in the applied commit and the merge
   commit.
4. **ADR 0203 stands.** It covers M23's five files, and this record covers M21's two. The difference is whether the merge
   carries code that uses the tables.

The steps are in the [grants runbook](../runbooks/applying-a-table-migration-and-its-application-role-grant.md), in the
section for `0061` and `0062`.

## Consequences

- Between the apply and the merge, `migrate:status` from `main` reads `diverged`, and a `deploy.yml` run from `main`
  refuses before it migrates. That is expected, not damage. Vercel's deploys are unaffected.
- The files freeze when they are applied. A later change to either table is a new migration.
- The runbook's order is the only protection, so the owner follows it by hand.

## Alternatives considered

- **Merge first, as ADR 0203.** Production would run code whose tables do not exist yet.
- **An early pull request with only the schema.** It would let the merge come first safely, but it adds a second merge
  and a second period in which other branches' live tests fail, and nothing else waits for these two tables.

## Dated note — 2026-12-28, the coordinating session may run these two migrations and their grants

Decision 1 says the owner applies `0061` and `0062` and issues their grants. The owner approved the coordinating session
running them instead. Their words to it on 2026-12-27, quoting its own note back: "Migrations and grants on preview or
production, which also means M21 can't merge until you apply 0061/0062. - i aaprove this run them" [owner, relayed by the
coordinating session; not typed in M21's session].

The note covers `0061`, `0062` and their grants, on preview and production, and no later migration. The order, the
read-back and decisions 2 to 4 are unchanged. Neither had been run when this was written.

## Dated note — 2026-12-28, done: applied, granted, read back and merged

The sentence just above no longer holds. The coordinating session ran the steps and relayed the results; M21's session
re-ran nothing against either database.

- `0061`, `0062` and their three grants are applied and read back on preview and on production. Both ledgers are at 62
  [relayed].
- The privilege test, on both: 111 passed, 1 skipped (the role `app_provisioning` does not exist there) and 1 failed, the
  known e-mail-change case whose grant is withheld on purpose (ADR 0197, note of 2026-12-24) [relayed].
- The code was merged as pull request 42, `b5eaa5548ddda1847ff3a5c822234ea5c7dc2460`, 2026-12-28 20:30 UTC [git], and is
  live [relayed].
- The order of decision 1 was kept [relayed, from that session's commands]: preview applied and granted before 20:27:46 UTC,
  the production restore point it noted; production applied, granted and read back after that and before the merge at
  20:30:33 UTC. The exact apply times were not recorded.

The two migration files are frozen. A later change to either table is a new migration, from `0063`.

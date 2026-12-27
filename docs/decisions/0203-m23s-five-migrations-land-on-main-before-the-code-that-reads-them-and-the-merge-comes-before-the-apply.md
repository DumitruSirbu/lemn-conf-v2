# ADR 0203 — M23's five migrations land on `main` before the code that reads them, and the merge comes before the apply

Status: **In effect** since 2026-12-26: pull request 39 was merged as `b36547b3` on the owner's word, and `0056` to `0060` were
then applied on preview and production (relayed). It was written as Proposed, to take effect at that merge.
Date: 2026-12-25
Type: Decision (the owner asked for the pull request, relayed; the order and the cut are the architect's design)
Milestone: M23 W1 to W4, for M21

**Evidence tiers.** **[owner]** relayed by another session. **[src]** read in the tree. **[inf]** reasoning.

## Context

M21 needs migration `0061`, and the runner refuses a gap [src: `migration-plan.ts`], so `0056` to `0060` must be on `main`
first. They are finished and reviewed on M23's branch; the sign-up site that uses them is not. The owner asked for the
database part as its own pull request [owner, 2026-12-25, relayed: "Yes, prepare it"].

## Decisions

1. **Only the schema lands.** The five SQL files, their names in the attended list, tests and documents. No store, no
   export and no other source file, so nothing on `main` can reach the new tables, and `main`'s code runs the same on a
   database at `0055` and at `0060`.
2. **The merge comes first, then the owner applies**, preview before production, from the merge commit. Applying first
   would make `migrate:status` read `diverged` from every checkout of `main` until the merge.
3. **The five files are frozen by the merge.** `0061` is written on top of them, and M23 changes none of them. `0057` is
   built on ADR 0202, which is still **Proposed**: if the owner rules otherwise, a later migration makes the change.
4. **`app_provisioning` is created nowhere by this.** `0060`'s guard compares the current role's name and does nothing while
   no such role exists.

## Consequences

- The shared test database goes to 60 when the pull request's own checks first run, before the merge. From then on every
  checkout without the files fails its live tests: the runner refuses a database ahead of it [src]. So the checks run last,
  after review, and the merge follows the same day.
- **On a shared database still at 55, one test file that runs the migrations goes first, alone**, before the full gate:
  `count-csp-reports-for-tests.live.test.ts`. `test-organization-cleanup.live.test.ts` runs no migration; at 55 it commits
  an organization with its rows, then fails on the missing sign-up table and cannot clean up [src]. Those rows would stay
  until that file next runs at 60.
- `0057`'s text checks, `0058` and `0059` on a real database, and `0060`'s guard as the role are proved on M23's own test
  database only ([record](../milestones/M23-owed-database-checks.md)). Two of `0060`'s test files are here, and its guard arms
  skip where the role does not exist; the other tests of these proofs land with M23.
- `organization_settings` is not in the nightly export until M23 lands. Its two rows are `0057`'s own seeds.
- The test that counts live suites already knows the names of five stores that land with M23
  (`live-suite-census-scanner.ts`). They are not dead entries. A few test comments also name M23 plans and test files that
  are not here.
- ADR 0201, ADR 0202, the grants runbook and the owed-checks record name a few M23 plans and reports that are not on `main`
  yet. They land with M23; the files are not edited here, so that M23 merges without conflict.
- *Nothing ships mid-milestone* (`docs/WORKFLOW.md`) is read as a rule about what a user can see. Nothing here is
  visible [inf].

## Alternatives considered

- **Wait for M23.** Blocks M21 for as long as the sign-up site takes.
- **Apply before the merge.** The order the runbook sections were written for, needed only when merged code reads the tables.
- **Two pull requests.** Two periods in which other branches' live tests fail, not one.

# ADR 0012 — The scheduled export is a scoped SQL select to ndjson, not `pg_dump`

Status: Accepted (closes ADR 0002 open questions 8 and 9)
Date: 2026-08-25
Type: Decision + Finding
Milestone: M2 Wave 2B

ADR 0002 raised two open questions about the backup job and marked both as "must be checked at
implementation time". The job was then built, and both were answered in code — but neither answer
was ever recorded. Found while converting the decision log to numbered ADRs: an implemented
behaviour whose reasoning exists only in a source file is exactly the knowledge this log is for.

## Question 9 — how the export is produced, given no `pg_dump` binary

A Vercel cron invokes an HTTP endpoint, so the job runs in a function runtime. `pg_dump` is not
available there, and ADR 0002 flagged that the "or equivalent" path had to be chosen deliberately
rather than discovered.

**Decision: a parameterised `select` over the `designs` table, serialised to ndjson — one JSON
object per line, every line newline-terminated.** The read lives in
`packages/persistence/src/design-row-source.ts` (`createNeonDesignRowSource`), because that package
is the only place in the codebase allowed to import a Postgres driver, so the backup's SQL is
audited in the same place as every other statement. The write lives in
`apps/web/src/lib/server/backup-designs.ts`.

**Scoped to `designs` alone, and this must not be widened.** A database-wide dump would sweep M8's
future contact table into Blob under the same 14-day rotation, contradicting the stricter handling
contact data is promised. Another table needs a second, separately-scoped export — not a broader
query. Both source files carry this warning at the point where someone would be tempted to change
it.

**Consequences.** The export carries table rows, not schema. A restore therefore assumes the target
already has the `designs` table — `packages/persistence/src/migrations/` creates it, and the restore
runbook's Path 2 runs migrations before loading rows. This is a real limitation compared with a
`pg_dump`: a restore cannot rebuild a database from nothing using the export alone. It is acceptable
because the schema is versioned in the repository and the document is self-contained, which is not
true of the data.

## Question 8 — the Hobby-plan cron frequency limit

**Resolved: the schedule is daily, which satisfies the limit on every plan.** `apps/web/vercel.json`
declares `0 3 * * *`, and the cron was confirmed registered on the first production deployment. The
constraint therefore never became binding, and no design depends on sub-daily runs. Accepted
worst-case data loss remains "up to roughly a day", as ADR 0002 recorded.

## Finding — the export failed on an empty table, on the first production run

The first real invocation, 2026-08-25, failed:

```
[backup-designs] export failed: Error: Vercel Blob: body is required
```

`toNdjson` used `join("\n")`, which returns `""` for zero rows, and `@vercel/blob`'s `put` rejects
an empty body outright. Production `designs` was at 0 rows, so **every scheduled run would have
failed** until the first design was written.

Three things made this worse than an ordinary bug, and each is the lesson worth keeping:

- **It reported success.** The endpoint returns 200 while logging the error, by design — a backup
  problem must never block the request path. So the Cron Jobs tab would have shown green runs, daily,
  producing nothing. This is precisely the failure ADR 0002's criteria warned about: a backup that
  never runs looks exactly like one that runs fine, until a restore is needed.
- **The code documented behaviour it did not have.** The comment on `toNdjson` claimed an empty table
  "produces an empty (but still valid, zero-line) file rather than failing".
- **A test asserted the defect as correct.** The empty-table case asserted `body === ""`, and passed,
  because the injected `StubBlobClient` accepted an empty body while the real client refuses one — a
  fidelity gap at exactly the seam where the constraint lives.

**Decision: every record is newline-terminated, and a zero-row export uploads a single newline.**
The stub now rejects an empty body with the same message the real client uses, which reproduces the
production failure locally.

**A zero-row export is uploaded, not skipped.** It is a meaningful snapshot — "there were no designs
at this timestamp". Skipping it would leave the newest backup an older, non-empty one, so a restore
after a deliberate purge would silently resurrect deleted designs.

## Alternatives considered

1. *Skip the upload when there are no rows.* Rejected for the resurrection hazard above. It also
   makes "no backup today" ambiguous between "nothing to back up" and "the job is broken", which is
   the ambiguity this whole record is about.
2. *Run `pg_dump` from a different runtime — a GitHub Action or a container.* Rejected for M2: it
   adds a second deployment target and a second place holding database credentials, to back up a
   single table whose rows are self-contained JSON. Worth revisiting only if a future phase needs a
   true schema-and-data dump.
3. *Have the stub keep accepting an empty body and add a separate integration test against live
   Blob.* Rejected: a test that needs a live Blob store will not run in CI, so the constraint would
   go unchecked in exactly the place that matters. Modelling the constraint in the stub costs
   nothing and fails fast.

## Obligation this creates

The restore drill — ADR 0002's requirement that the procedure be executed once against a throwaway
target — was what surfaced this. It has still not been completed end to end: the fix above must be
deployed, the cron re-run, and a real export restored. Until then M2's backup gate stays open, and
this record is evidence for why writing a procedure down is not the same as having a backup.

## Amendment — 2026-12-13: the export runs once per organization (M18 W4a, decisions R9, R10, R11)

Recorded by the scribe from the wave's plan ([`M18-W4a-designs-plan.md`](../milestones/done/M18-W4a-designs-plan.md) §4) and
the code on branch `claude/m18-w4a-designs-33b152`, awaiting the coordinator's merge. Nothing above is edited.

- **R11.** The export runs once per organization, under that organization's executor, over every organization
  (every kind and status). One organization's failure does not skip the rest. Overall status: `export-failed` if any
  export failed, the directory listed none, or listing threw; otherwise `rotation-failed` if any rotation failed;
  otherwise `ok`. The cron route answers 503 for `export-failed` and 200 for the other two, and its body never carries a
  message.
- **R9.** Each organization writes to, and rotates under, `backups/organizations/<id>/designs/` (trailing slash
  load-bearing), passed through the `BackupBlobClient` port unchanged. Rotation deletes only pathnames under its own
  prefix, even if the listing returned others. The root is disjoint from the legacy `backups/designs/`, so a
  rolled-back pre-M18 deployment cannot rotate the new files away.
- **R10.** Each exported row carries `organization_id` as text.
- **Legacy flat files** are organization 2's pre-M18 rows. One run-level step deletes a flat file
  (`^backups/designs/[^/]+\.ndjson$`) once it is older than the retention window, by age alone, with no count cap.
  **As shipped (review fix):** it deletes only when every listed organization exported successfully, and never in a run
  that lists no organization.
- **Correction to R9's rollback argument.** The plan says a rolled-back deployment's snapshots are "empty under
  `FORCE`". That is false until row-level security lands: such a deployment writes complete flat files holding **every
  organization's** rows, with no `organization_id`, to `backups/designs/`. The restore runbook
  ([`design-db-restore.md`](../runbooks/design-db-restore.md), step 1) now says so and tells the reader to filter such a
  file to known organization-2 design ids before restoring.
- **Not done here.** The restore procedure for the new layout and the restore drill are W7 item 4.

## Amendment — 2026-12-14: the per-organization restore, every export row names its organization, the legacy files, and the drills (M18 W7, decisions D2, D4, D5; the scribe; nothing above is edited)

Recorded from [`M18-W7-cross-check-plan.md`](../milestones/done/M18-W7-cross-check-plan.md) (§4 D2, D4, D5, D9; §6 C5) and the
code on branch `claude/m18-w7-cross-check-85309c` at `17b96777`. The scribe ran no command. Tiers: **[plan]** quoted from
the plan; **[src]** read at this commit; **[doc]** read in a record. This amendment discharges the *Not done here* line
of the 2026-12-13 amendment above (the restore procedure and the drill), except where it names what is still owed.

**The restore for the per-organization layout (D4).** The script is the runbook's own text, in
[`design-db-restore.md`](../runbooks/design-db-restore.md) (designs: Path 2 step 4; presets: *Restoring the `presets`
table*), and a test runs its `file-refusal` block as written [src: the runbook's `// begin file-refusal` comment].
- It takes `<file> <organization id>` and throws a usage error without both [src: runbook, designs script `main`].
- It checks **every line** against the argument **before it reads `RESTORE_DATABASE_URL` or connects**. If any line
  belongs to another organization, it refuses the **whole file** with nothing written. The message names line numbers and
  counts and never a row's content. The argument must be a positive whole number written without leading zeros.
  [src: runbook `fileRefusalOf`, `main`]
- **A row without an `organization_id` is read as organization 2** (`LEGACY_ORGANIZATION = "2"`), so a pre-M18 file
  restores only with the argument `2`. A row whose field is `"02"`, `"2 "`, a number or `null` is another organization
  [src: runbook `belongsTo`; the runbook's list of refusals].
- **The insert binds the argument, never the row's field.** `organization_id` is `${organization}::bigint`, it is in the
  column list and not in the `set` list, and no column default is relied on, so the script keeps working once the default
  is dropped (ADR 0197 d11) [src: runbook step 4].
- **Designs: the conflict guard.** `on conflict (id) do update … where designs.organization_id = excluded.organization_id`.
  An id already held by another organization updates nothing, `returning` is empty, and the row is counted as skipped, so
  restoring organization 3's file cannot overwrite organization 2's row [src: runbook step 4].
- **Presets: the holder check.** The insert is `on conflict (id) do nothing`. When it wrote nothing, the script reads the
  holder's `organization_id`; only a row held by this organization is "already present", and any other holder throws
  `PresetOfAnotherOrganizationError`, which counts the row as skipped [src: runbook, presets script `insertPreset`].

**Every export row carries `organization_id`, as text, read from the database (D4; completes R10 above).**
- Designs: `d.organization_id::text as organization_id` in `packages/persistence/src/design-row-statements.ts:15`.
- Price dashboard: every record's statement selects it, for the versions, the availability log, the head, the defaults,
  the draft and the translation versions (`packages/persistence/src/price-dashboard-row-statements.ts`, for example
  `:41`, `:68`, `:92`, `:102`, `:140`). The job does not stamp it.
- Presets: `packages/persistence/src/preset-row-source.ts:85` and `:94`.
- The price-dashboard restore **recipe** is still owed (backlog 300): the runbook states the requirement, not a procedure.

**Legacy flat files (D5; answers the W6a plan's Q5).** No code changed. Designs: `backups/designs/` ages out in the job,
as the 2026-12-13 amendment records. Price dashboard (`backups/price-dashboard/`) and presets (`backups/presets/`): no M18
run lists or deletes them, and the **owner removes them by hand**, 14 days after the M18 merge reached production. They are
organization 2's rows, have no `organization_id`, and are restored with organization `2` named. The drill does not cover
them [plan D5; the runbook's *legacy* table and removal commands]. **A gap this leaves, recorded in the backlog:** a flat
file with no `organization_id` passes the whole-file refusal for argument `2` even if it holds another organization's
rows, which a pre-M18 deployment rolled back after M18 writes (see the 2026-12-13 correction above).

**The price-dashboard count is per table (D2).** The per-organization result gains `rowCountByTable`, one count for each
of six tables: `price_book_versions`, `catalogue_availability_changes`, `catalogue_availability_head`, `kitchen_defaults`,
`translation_draft` and `translation_versions` (`apps/web/src/lib/server/backup-price-dashboard.ts:125-137`, typed
`RowCountByTable`). The owner count is a **test oracle**: a job cannot read as the owner, so at run time its defences are
the context echo ([ADR 0197](0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md),
2026-12-14 note) and the walk-completeness checks; a test compares each table's count with the planted owner count
[plan D2, Q3; test `apps/web/tests/lib/server/qa-m18-w7-price-dashboard-counts.test.ts` exists, its body not read by the
scribe]. A single aggregated count was rejected because an export that dropped one table and doubled another would pass.
The two-organization Neon arm of this job is deferred to W8a after `0049` (plan §9.2).

**The drills (plan C5.3, C5.4, with their stated deviations).** Both passed, and [ADR 0013](0013-restore-drill-executed-and-what-it-broke.md)
holds the two notes, so they are not repeated here. In outline [plan §4 amendment to D9; §6 C5.4]:
- **Designs (C5.3):** into `lemn_conf_m18_drill`, 84 organization-2 designs exported and restored with 0 skipped; the file
  edited to say organization 3 and a mixed file (1 of 2 foreign) were each refused whole, with the counts unchanged. The
  source was `lemn_conf_m18_test`, not the planned `lemn_conf_m18_dev`, which had never been migrated.
- **Presets (C5.4):** 3 published organization-2 presets exported from `lemn_conf_m18_dev`, restored with 0 skipped, both
  refused files wrote nothing, and a second restore reported "already present 3". The hidden status's round trip is covered
  by `packages/persistence/tests/qa-m18-w7-presets-restore-round-trip.live.test.ts`, not by the drill.
- **Not drilled:** the download from Blob (the exports were produced locally), the price-dashboard restore (no recipe),
  and any restore with policies and no default (`0054`, `0055`), which belongs to M18's close (plan §9.2).

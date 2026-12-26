# ADR 0013 — The restore drill was executed, and found five defects the runbook hid

Status: Accepted
Date: 2026-08-25
Type: Finding + Decision
Milestone: M2 Wave 2B

M2 required the restore procedure be executed once against a throwaway target before the phase
closes, on the stated grounds that "a procedure that has only been written down is an assumption,
not a backup". It was executed on 2026-08-25. The assumption was wrong in five separate places.

**The restore itself works.** A real design round-tripped through export and restore with an
identical canonical serialisation. Every failure was in the path an operator would follow to get
there — which is exactly the part a written-but-unrun procedure cannot vouch for.

## What was drilled

Two throwaway databases on the standalone Neon project, `lemn_conf_drill_src` and
`lemn_conf_drill_tgt`. A real 25-placement design (`KITCHEN_L_DESIGN`) written into the source
through `NeonConfigurationRepository` — the production write path — then exported through
`createNeonDesignRowSource`, the same read the backup cron performs, producing a 3,263-byte ndjson.
Restored into the target with the runbook's own script, then verified by loading through the
repository and comparing canonical serialisations.

```
Restored 1 rows, skipped 0.
placements restored : 25
canonical identical : YES
columns derived     : 10
```

Voids were re-derived from the restored document, having never been persisted — the sharpest case
in M2's round-trip criterion.

**One deviation, stated plainly.** The export was produced locally from the same code the cron runs,
not downloaded from Blob: `BLOB_READ_WRITE_TOKEN` is Production-scoped and deliberately absent from
the local environment. So steps 1–2 of Path 2 — find and download the export — remain undrilled, as
does Path 1 (Neon PITR). What is proven is the load-bearing half: parse → validate → migrate →
insert → verify.

## The five defects

**1. `pnpm run migrate` exited 0 and did nothing.** The worst of them. `migrate.ts` decided whether
it was being run as a CLI with:

```ts
import.meta.url === `file://${process.argv[1] ?? ""}`
```

`import.meta.url` percent-encodes characters illegal in a URL; `process.argv[1]` does not. This
checkout lives under `Personal Projects`, so one side read `Personal%20Projects` and the other
`Personal Projects`. They never matched. The command produced no migration, no output, and exit
code 0 — indistinguishable from success. **Fixed** by comparing resolved filesystem paths via
`fileURLToPath`.

**2. The runbook told operators to set the wrong variable.** Step 3 said
`DATABASE_URL="<drill target>" pnpm … run migrate`. The runner reads `MIGRATION_DATABASE_URL` only,
deliberately and with no fallback, because the application role cannot run DDL. Following the
instruction would migrate whatever `.env.migration.local` holds — **production** — while the
operator believed the drill target had been migrated. Harmless in effect (`create table if not
exists`), dangerous in belief. **Fixed** in the runbook, with a verification query so nobody has to
take the command's word for it.

**3. The built package's `runMigrations` is broken.** `tsc` does not copy `.sql` files, so
`dist/migrations/` never existed, and `runMigrations` — exported from the package's public entry
point — threw `ENOENT` for any consumer importing it from the built output. Only the `tsx src/…`
CLI path worked. **Fixed** by copying the directory during `build`, with a `test -f` assertion in
the build script so a silent regression fails the build rather than shipping a broken artifact.

**4. The runbook's script cannot run as written.** It uses top-level `await`, and the repository
root has no `"type": "module"`, so `tsx` transforms a `.ts` file as CJS and aborts with
`Top-level await is currently not supported with the "cjs" output format`. **Fixed**: the runbook
now specifies `.mts`.

**5. The runbook's stated reason for where to run it was false.** It said to run from the repository
root "so the workspace packages resolve". They do not resolve there: pnpm links workspace packages
into the packages that depend on them, and `node_modules/@lemnaria` does not exist at the root.
**Fixed**: run from `packages/persistence`, which has both the domain package and the driver linked,
plus its own `tsx`.

## Decisions

- **The drill is repeated, not retired.** It is re-run whenever the export format, the restore
  script, or the migration path changes, and again once production holds real designs. This run
  restored one design into an empty target; it has not proven a restore over pre-existing data, nor
  the Blob download path.
- **A backup mechanism is not considered working until a restore has been performed end to end.**
  Two separate defects here reported success while doing nothing — the migrate CLI, and the backup
  cron itself returning 200 while logging a failure (ADR 0012). In this subsystem, "no error" is not
  evidence. Only the restored data is.
- **Operator instructions are code that is never run.** Four of five defects were in the runbook, not
  the application, and every one would have surfaced during an incident — the worst possible moment.
  A runbook that has not been executed since it was written should be treated as unverified.

## Consequences

M2's restore-drill acceptance criterion is **met**. The remaining M2 gate is the unwired client
write path, which M3 owns (ADR 0010).

The drill databases `lemn_conf_drill_src`, `lemn_conf_drill_tgt` and `lemn_conf_drill_cli` were
created and **have not been deleted** — dropping a database is exactly the kind of irreversible
operation the add-only rule reserves for a human
(`docs/best-practices/environments-and-resources.md`). They are empty of production data and cost
nothing on Neon's free tier. Removing them is a human decision.

## Note, 2026-12-14: the per-organization drill (M18 W7, C5.3)

The drill was repeated, as this record's first decision requires, because M18 changed the export format (rows carry
`organization_id`), the restore script (it takes the organization and refuses a whole file with any foreign row) and the
migration path. Run by the coordinator on the owner's instruction, following `docs/runbooks/design-db-restore.md`
("Drill: the per-organization restore into `lemn_conf_m18_drill`") at `eab4b35b`, into the fresh database
`lemn_conf_m18_drill` migrated to `0047`. **Passed:** 84 organization-2 designs exported, 84 restored as organization 2
with 0 skipped, the per-organization counts one row (organization 2, 84) with a total of 84, and both edited files (all
rows organization 3; 1 of 2 rows organization 3) refused whole with nothing written.

**Stated deviations.** (1) As in 2026-08, the export was produced locally from the code the cron runs, not downloaded
from Blob: no per-organization Blob file exists before M18 deploys. (2) The planned source, `lemn_conf_m18_dev`, has never
been migrated and holds no tables, so the export was read from the test database `lemn_conf_m18_test` under the
application role instead. Its rows are test rows. (3) No policies and no dropped default yet (`0054`, `0055`); that
re-drill belongs to M18's close.

## Note, 2026-12-14: the presets drill (M18 W7, C5.4)

The same drill for `presets`, run by the coordinator from `docs/runbooks/design-db-restore.md` ("Drill: the
per-organization restore of presets into `lemn_conf_m18_drill`", steps P1 to P8) at `d0c8af6e`. The source was
`lemn_conf_m18_dev`, migrated to `0047` for the purpose and seeded with three published organization-2 presets through
the production repository. It was read as its application role, after the owner approved mirroring `app_m18`'s
privilege set from the test database. **Passed:**
- 3 presets exported.
- Both edited files refused whole with nothing written: all 3 rows organization 3, and 1 of 2 rows organization 3.
- "Restored 3 rows into organization 2, restored unplaced 0, already present 0, skipped 0."
- Counts: organization 2 = 3, total 3.
- A second restore of the same file wrote nothing ("already present 3").

**Stated deviations.**
1. As above, the export was local, not from Blob.
2. Only published presets. The hidden status's round trip is covered by
   `packages/persistence/tests/qa-m18-w7-presets-restore-round-trip.live.test.ts`, not by this drill.
3. No policies and no dropped default yet.

## Note, 2026-12-15: the restore scripts changed (M18 W8b, D11)

W8b changed the scripts in `docs/runbooks/design-db-restore.md` so that each one sets the organization context. The
`set_config('app.org_id', …)` call is now the first statement of the same transaction as each insert and lookup. Under
`0054`'s row-level security, the application role sees and writes nothing without that context. Offline tests pin the
scripts' shape (`restore-scripts-set-context.test.ts`). No drill has run the changed scripts yet. The drills recorded
above are therefore owed again, against a database with `0054` applied. The owner owes them at M18's close.

## Note, 2026-12-23: both drills re-run with `0054` and `0055` applied (M18 close), and a defect found

Run by the coordinator on the owner's approval, from `docs/runbooks/design-db-restore.md` at `b5d41380`, into the fresh
database `lemn_conf_m18_drill2`: created empty, then migrated `0001` to `0055` in one runner invocation (19.6 s).

- **Designs:** 97 organization-2 designs exported from `lemn_conf_m18_test`, 97 restored, 0 skipped; one row in the
  per-organization counts (organization 2, 97), total 97.
- **Presets:** 3 exported from `lemn_conf_m18_dev`, 3 restored, 0 unplaced; total 3; a second restore wrote nothing
  ("already present 3"). A re-export compared equal in all 17 columns.
- **Refusals:** both edited files of each kind (every row organization 3; 1 of 2 rows) refused whole, with and without a
  database connection; the counts did not change.

**The defect.** The counts passed and the content did not. The designs script stamped every row with its own
`CURRENT_SCHEMA_VERSION = 3`, while the domain's is 5. Loading a restored version 5 design therefore walked the arms from
version 3: 2 of the 97 opened with `cabinetDepthMm` 600 instead of 700. The script now imports the domain's constant, and
`restore-scripts-set-context.test.ts` refuses a number of its own. Re-run with the corrected script, all 97 load equal to
their originals. No recorded restore of live data used the old script. **A drill compares loaded content, not counts.**

**Stated deviations.** (1) The exports were local, not from Blob, as before. (2) The restore ran as the owner, which
bypasses row security, so the drill does not show the policies admitting or refusing a restore; the offline tests pin the
context statement. (3) The scripts ran from a scratch folder linked to the package, not from `packages/persistence/`.
(4) The refused files were run before the restore and again after it.

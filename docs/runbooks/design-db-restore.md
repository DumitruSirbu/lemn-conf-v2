# Restoring the `designs` table

Two independent recovery paths, chosen by how far back the needed state is:

- **Neon instant restore (PITR)** — same-day recovery, inside Neon's history window.
- **A dated Vercel Blob export** — anything older than that window, back to whichever nightly
  export still exists (14-day rotation; see `apps/web/src/lib/server/backup-designs.ts`).

This file restores `designs`. The `presets` table has its own export and its own recipe, further down
(*Restoring the `presets` table*): the two exports never share a prefix, a cron or a restore.

Accepted worst-case data loss: up to roughly a day. Beyond the PITR window, the most recent
recovery point is the last nightly export, not the moment of failure — a known consequence of this
mechanism (`docs/decisions/0002-db-backed-shareable-persistence.md`, "Security and backups").

**A restored export is untrusted input**, exactly like any other load path. Every row goes back
through parse → validate → migrate (`migrateDesign` from `@lemnaria/configurator-domain`) and fails
*that row only* if it doesn't pass — never a bulk `COPY` straight into the table. A dump can carry
an older schema version, or the very corruption that prompted the restore in the first place.

## Migration `0006` (`design_share_links`) — the grant is a separate, owner-run step

M7 wave 7E3c's migration creates `design_share_links`, but `app_designs` gets no privilege on it
from the migration itself: `grant` is not a shape `migration-safety.ts` recognises as safe to run
unattended, and whether `app_designs` exists on every database this file runs against is not
something a migration file can assume (ADR 0008's 2026-09-23 note; ADR 0114 Amendment G3). The
owner runs this by hand, **after `0006` and before the deploy that ships the code reading the
table** — the same order `0005`'s own header states for its column, for the same reason: code that
ships before both answers every share operation with a 500.

```sql
GRANT SELECT, INSERT, UPDATE ON TABLE public.design_share_links TO app_designs;
```

Preview first, then production, each after that environment's own `0006` apply.
`application-role-privileges.test.ts` asserts the exact grant set whenever the table exists, so a
missing grant on a database that already has the table turns local gates red.

## Path 1 — Neon instant restore (PITR)

Use this first if the incident is recent. The restore window is a **hard cap**, not a default, and
varies by plan (verified against Neon's docs 2026-08-25):

| Plan  | PITR window |
| ----- | ----------- |
| Free  | 6 hours     |
| Launch | 7 days     |
| Scale | 30 days     |

This project is on Neon's Free plan — **6 hours**. Past that, skip to Path 2.

### Steps

1. Identify the target timestamp (UTC) just before the bad write or corruption occurred.

2. Restore the branch to that point in time, preserving the current (bad) state under a new branch
   name rather than discarding it — this is what makes the operation reversible if the timestamp
   was picked wrong:

   ```bash
   neon branches restore main "^self@2026-08-25T02:14:00Z" \
     --preserve-under-name main_pre_restore_2026-08-25 \
     --project-id <neon-project-id>
   ```

3. Confirm the restored branch serves the expected data before treating the incident as resolved:

   ```bash
   psql "$DATABASE_URL" -c "select count(*) from designs;"
   psql "$DATABASE_URL" -c "select id, updated_at from designs order by updated_at desc limit 5;"
   ```

4. If the restored point turns out to be wrong, restore again from `main_pre_restore_2026-08-25`
   (or a fresh `^self` point) — nothing was destroyed in step 2.

5. Once confirmed, delete the preserved branch to stop paying for its storage:

   ```bash
   neon branches delete main_pre_restore_2026-08-25 --project-id <neon-project-id>
   ```

   Deleting a branch is destructive and the human's step: an agent does not run it.

6. **If `design_share_links` exists (M7 wave 7E3c), revoke every link before declaring the
   incident resolved.** Unlike Path 2's row-level restore below — which excludes share rows
   deliberately, so an older export can never resurrect a link revoked since (D8) — a PITR restore
   moves the *whole* database backward, share links included, so a link revoked between the
   restore point and the incident comes back active:

   ```bash
   psql "$DATABASE_URL" -c "update design_share_links set revoked_at = now() where revoked_at is null;"
   ```

   Every outstanding link dies, including any the restore did not actually resurrect — the query
   cannot distinguish the two, and the owner re-issues.

7. **If `account_sessions` and `account_email_tokens` exist (`0013`, `0014`), revoke every session and invalidate
   every e-mail token before declaring the incident resolved.** The same reasoning applies: a PITR restore moves the
   whole database backward, so a session revoked, or a confirmation or reset token used, between the restore point
   and the incident comes back live. Revocation and use are timestamps, never deletes:

   ```bash
   psql "$DATABASE_URL" -c "update account_sessions set revoked_at = now() where revoked_at is null;"
   psql "$DATABASE_URL" -c "update account_email_tokens set used_at = now() where used_at is null;"
   ```

   Every client is signed out and every unused link in a mail stops working, including any the restore did not
   resurrect; clients sign in again and ask for a new link.

   A restore that moves the database backward also cannot know about what happened after the restore point: a kitchen
   a client hid or deleted, and a request stored, in that gap are open or unsent again (`hidden_by_client_at`,
   `deleted_by_client_at` and `sent_at` are rows like any other). See Path 2, step 4, for the same limit of a dump.

## Path 2 — Restore from a dated Blob export

Use this when the needed state is older than the PITR window, or when Path 1 doesn't have the data
(e.g. the corruption predates the branch's history).

### 1. Find the export to restore from

Since M18 each organization's `designs` rows are exported to a folder of their own, so the listing names the
organization:

```bash
BLOB_READ_WRITE_TOKEN="$BLOB_READ_WRITE_TOKEN" vercel blob list --prefix backups/organizations/<organization id>/designs/
```

Keep the slash after the id: without it, organization 2's prefix also lists 20 and 202. Lemnaria is organization 2. The
nightly job writes one file per organization, a suspended one included, so a recovery of one organization reads one
folder and never touches another's.

Pick the newest export at or before the point you're recovering to. Each pathname is the export's
own upload timestamp followed by a short per-run suffix:
`backups/organizations/2/designs/2026-08-24T03:00:00.000Z-9f3c1a07.ndjson`. The timestamp leads and is fixed width,
so a plain listing is already in upload order and "newest" is still the last line — the suffix only
guarantees two runs of the same millisecond are two different blobs, so that one cleaning up after
itself can never delete the other's export.

Each line carries `organization_id`, the owning organization's id as text, so a file moved out of its folder still says
whose rows it holds. **The restore in step 4 takes the organization as an argument and checks it against every line
before it writes anything**: a file in which any row names another organization (or names none, unless the argument is
2) is refused whole, with nothing written. Name the organization whose folder the file came from; it is the second
source, and the two must agree. The insert names `organization_id` itself and never relies on a column default, so it
keeps working once ADR 0197 d11 drops the default.

**Files written before M18 sit flat in `backups/designs/`** (`backups/designs/2026-08-24T03:00:00.000Z-9f3c1a07.ndjson`),
have no `organization_id` on their lines, and are organization 2's rows: that was the only organization then. The job
no longer writes there. It deletes those flat files once they are older than 14 days, so they disappear 14 days after
the M18 merge reached production. Until then, list `--prefix backups/designs/` as well and compare the newest of each: a
legacy file is a valid recovery point for organization 2 until it ages out, and it is never the newest once the
per-organization folder holds a file written after it. Restore it with organization `2` named; any other argument refuses it.

**A flat file uploaded after the M18 production deploy was written by a rolled-back deployment**, the pre-M18 code
running against a database that now holds several organizations. It carries every organization's rows and no
`organization_id`, so it is not organization 2's alone: filter it to the known organization-2 design ids before any
restore.

### 2. Download it

```bash
BLOB_READ_WRITE_TOKEN="$BLOB_READ_WRITE_TOKEN" vercel blob get \
  "backups/organizations/2/designs/2026-08-24T03:00:00.000Z-9f3c1a07.ndjson" \
  --access private \
  --output ./restore-2026-08-24.ndjson
```

### 3. Restore against a throwaway target first, never straight at production

Point `RESTORE_DATABASE_URL` at a scratch Neon branch or database — never at the live
`DATABASE_URL` — for the first run of any restore. Create a disposable branch to restore into:

```bash
neon branches create --name restore-drill-2026-08-25 --project-id <neon-project-id>
neon connection-string restore-drill-2026-08-25 --project-id <neon-project-id>
```

If the `neon` CLI is not installed, create a throwaway **database** instead of a branch, using the
owner connection — additive, and isolated from production:

```bash
# psql, or any client; the owner role has CREATEDB.
create database restore_drill_2026_08_25;
```

Run the migrations against the target so it has the `designs` table:

```bash
MIGRATION_DATABASE_URL="<restore-drill connection string>" \
  pnpm --filter @lemnaria/persistence run migrate <the target's database name>
```

**It is `MIGRATION_DATABASE_URL`, not `DATABASE_URL`.** The migration runner reads only that
variable, deliberately and with no fallback — the application role cannot run DDL. Setting
`DATABASE_URL` here does nothing: the runner would fall through to whatever
`.env.migration.local` holds, which is **production**, and you would believe the drill target had
been migrated when it had not. This runbook said `DATABASE_URL` until 2026-08-25; see ADR 0013.

**`migrate` now requires the `<environment>` argument and refuses a mismatch before connecting**
(`docs/milestones/done/migration-environment-safety-check.md`). `production` and `preview` are checked
against their own database names, so a throwaway restore target must be declared by its **own exact
database name** — for example `restore_drill_2026_08_25` — which passes because no listed
environment claims that name. Declaring it `production` or `preview` is refused even though the
credential is correct, because those labels are reserved for their real databases. A Neon branch
restore is the one case this does not fit cleanly: a branch forked from production keeps the
database name `lemn-conf-v2`, so it can only be declared `production` — this runbook's own
throwaway-**database** route (above) avoids that ambiguity by giving the drill target a name of its
own, which is why it is the recommended path over a branch restore.

Confirm the table exists before continuing — do not assume the command worked:

```bash
select to_regclass('public.designs') is not null;
```

### 4. Run the restore script

This script is the load-bearing part of this runbook: it is what makes a restore go through the
same parse → validate → migrate sequence as any other load, instead of trusting the dump.

It is an operator tool, not part of the deployed app. Two things about running it, both learned by
running it for real on 2026-08-25 (ADR 0013) — the instructions here were wrong on both counts:

- **Save it as `.mts`, not `.ts`.** It uses top-level `await`, and the repository root has no
  `"type": "module"`, so `tsx` transforms a `.ts` file as CJS and fails immediately with
  `Top-level await is currently not supported with the "cjs" output format`.
- **Run it from `packages/persistence/`, not the repository root.** pnpm links workspace packages
  into the packages that depend on them, not into the root — there is no `node_modules/@lemnaria`
  at the root, so `@lemnaria/configurator-domain` does not resolve there. `packages/persistence`
  has both it and `@neondatabase/serverless` linked, and its own `node_modules/.bin/tsx`.

Save it, then run it against the ndjson file from step 2 and the organization whose folder the file came from:

```ts
// restore-designs-from-backup.mts
// Usage: RESTORE_DATABASE_URL=... tsx restore-designs-from-backup.mts <ndjson file> <organization id>
import { readFileSync } from "node:fs";

import { CURRENT_SCHEMA_VERSION, DesignSchema, migrateDesign } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";

// A restored row is stamped with the domain's own `CURRENT_SCHEMA_VERSION`, because `migrateDesign` has brought the
// document up to it. Never write the number here: a copy that said 3 while the domain said 5 made a later load walk old
// migration arms over current documents and change their cabinet depth (ADR 0013, note of 2026-12-23).
interface BackupRow {
  id: string;
  // The owning organization's id as text. Absent in a file written before M18, which holds organization 2's rows.
  // `fileRefusalOf` has already checked it against the argument by the time a row is inserted; the insert binds the
  // argument, never this field.
  organization_id?: string;
  schema_version: number;
  document: unknown;
  created_at: string;
  updated_at: string;
  // Edit access itself (ADR 0019 decision 1). A restore that drops this column brings every design
  // back readable and permanently unwritable — the row loads by link, nothing looks broken, and the
  // customer discovers it only when a save is refused. Older dumps predate the column and carry
  // `undefined`, which lands as NULL and fails closed, exactly as an unminted row does.
  write_token_hash?: string | null;
  // Read access, since M7 wave 7E3a (ADR 0114 decision 5). A restore that drops this column brings
  // every design back unreadable to the visitor who owns it — the id still resolves, and the "not
  // available in this browser" page is all that loads. Older dumps predate the column the same way
  // `write_token_hash` above does, and land as NULL for the same reason: unowned, not an error.
  visitor_hash?: string | null;
  // The access-control marks of `0016`. A restore that drops them brings every kitchen a client hid or deleted back
  // open to every arm. Dumps written before that migration carry `undefined`, which lands as NULL: unsent, not hidden,
  // not deleted — exactly what such a row was.
  sent_at?: string | null;
  hidden_by_client_at?: string | null;
  deleted_by_client_at?: string | null;
  // The owner link (`0015`) and the kitchen's name (`0016`), exported since owner ruling O21 (2026-10-20). Dumps
  // written before then carry `undefined`, which lands as NULL: unclaimed and unnamed, exactly what such a row was.
  account_id?: string | null;
  name?: string | null;
}

// begin file-refusal (a test runs this block as written: keep it free of imports and of anything but types)
interface NumberedLine {
  readonly lineNumber: number;
  readonly row: unknown;
}

const ORGANIZATION_ID_TEXT = /^[1-9][0-9]*$/;
// Lemnaria, the only organization before M18: a line with no `organization_id` is accepted for it alone.
const LEGACY_ORGANIZATION = "2";
const MOST_LINE_NUMBERS_NAMED = 20;

/** Why the whole file is refused, or `undefined` when every line belongs to `organization`. It names line numbers and
 *  counts only: the file is personal data, so no row content goes into a message or a log. */
function fileRefusalOf(lines: readonly NumberedLine[], organization: string): string | undefined {
  if (!ORGANIZATION_ID_TEXT.test(organization)) {
    return "the organization argument is not a positive whole number written without leading zeros";
  }
  const foreignLineNumbers = lines
    .filter(({ row }) => !belongsTo(row, organization))
    .map(({ lineNumber }) => lineNumber);
  if (foreignLineNumbers.length === 0) return undefined;
  const named = foreignLineNumbers.slice(0, MOST_LINE_NUMBERS_NAMED).join(", ");
  const more = foreignLineNumbers.length > MOST_LINE_NUMBERS_NAMED ? ", and more" : "";
  return (
    `${String(foreignLineNumbers.length)} of ${String(lines.length)} rows do not belong to organization ` +
    `${organization} (lines ${named}${more})`
  );
}

function belongsTo(row: unknown, organization: string): boolean {
  if (typeof row !== "object" || row === null || Array.isArray(row)) return false;
  if (!("organization_id" in row)) return organization === LEGACY_ORGANIZATION;
  return row.organization_id === organization;
}
// end file-refusal

function readLinesOf(filePath: string): { rows: NumberedLine[]; unreadableLineNumbers: number[] } {
  const rows: NumberedLine[] = [];
  const unreadableLineNumbers: number[] = [];
  readFileSync(filePath, "utf8")
    .split("\n")
    .forEach((line, index) => {
      if (line.length === 0) return;
      try {
        rows.push({ lineNumber: index + 1, row: JSON.parse(line) as unknown });
      } catch {
        unreadableLineNumbers.push(index + 1);
      }
    });
  return { rows, unreadableLineNumbers };
}

async function main(): Promise<void> {
  const [filePath, organization] = process.argv.slice(2);
  if (!filePath || !organization) {
    throw new Error("Usage: tsx restore-designs-from-backup.mts <path-to-ndjson> <organization-id>");
  }

  // The whole file is checked before the database is even opened: a refused file writes nothing, and a row of another
  // organization is never "one skipped row" in the loop below.
  const { rows, unreadableLineNumbers } = readLinesOf(filePath);
  const refusal = fileRefusalOf(rows, organization);
  if (refusal !== undefined) throw new Error(`Refused the whole file, nothing was written: ${refusal}`);

  const connectionUrl = process.env["RESTORE_DATABASE_URL"];
  if (!connectionUrl) throw new Error("Set RESTORE_DATABASE_URL to the throwaway restore target.");

  const sql = neon(connectionUrl);

  let restored = 0;
  let failed = unreadableLineNumbers.length;

  // Writes one row. It is one transaction, and its first statement sets the row-level-security context to the
  // organization argument (ADR 0197 decision 7): a `set_config` sent as a call of its own is its own HTTP transaction and
  // scopes nothing, so a role that does not bypass row security would be refused by the policy's `with check`.
  // `organization_id` is the argument, checked above against the line, and is never in the `set` list: a re-run cannot
  // move a row between organizations. The `where` makes a row that already exists under another organization update
  // nothing, so `returning` is empty for it and the loop counts it as skipped.
  async function insertDesign(row: BackupRow, design: unknown): Promise<void> {
    const insertStatement = sql`
        insert into designs (organization_id, id, schema_version, document, created_at, updated_at, write_token_hash,
                              visitor_hash, sent_at, hidden_by_client_at, deleted_by_client_at, account_id, name)
        values (${organization}::bigint, ${row.id}, ${CURRENT_SCHEMA_VERSION}, ${design}, ${row.created_at},
                ${row.updated_at}, ${row.write_token_hash ?? null}, ${row.visitor_hash ?? null},
                ${row.sent_at ?? null}, ${row.hidden_by_client_at ?? null}, ${row.deleted_by_client_at ?? null},
                ${row.account_id ?? null}, ${row.name ?? null})
        on conflict (id) do update
          set schema_version = excluded.schema_version,
              document = excluded.document,
              updated_at = excluded.updated_at,
              write_token_hash = excluded.write_token_hash,
              visitor_hash = excluded.visitor_hash,
              sent_at = coalesce(designs.sent_at, excluded.sent_at),
              hidden_by_client_at = coalesce(designs.hidden_by_client_at, excluded.hidden_by_client_at),
              deleted_by_client_at = coalesce(designs.deleted_by_client_at, excluded.deleted_by_client_at),
              name = coalesce(designs.name, excluded.name)
          where designs.organization_id = excluded.organization_id
        returning id
      `;
    const [, written] = await sql.transaction([
      sql`select set_config('app.org_id', ${organization}::text, true)`,
      insertStatement,
    ]);
    if (written.length === 0) throw new Error("the id already belongs to another organization in the target");
  }

  for (const { lineNumber, row: parsed } of rows) {
    // Each row fails on its own — a single corrupt or stale line must not abort the whole restore.
    try {
      const row = parsed as BackupRow;
      const design = migrateDesign(row.schema_version, row.document);
      DesignSchema.parse(design); // belt-and-braces: migrateDesign already validates internally.
      await insertDesign(row, design);
      restored += 1;
    } catch (error) {
      failed += 1;
      // The name and SQLSTATE only: a constraint's detail repeats the whole row, hashes included, and a schema error
      // can echo the values it was given.
      console.error(`Skipped the row on line ${String(lineNumber)}:`, nameAndCodeOf(error));
    }
  }

  console.log(`Restored ${String(restored)} rows into organization ${organization}, skipped ${String(failed)}.`);
  if (failed > 0) {
    console.warn(
      "Rows were skipped. Investigate before treating the restore as complete — a skipped row " +
        "may be the corruption you're recovering from, or evidence the dump itself is damaged.",
    );
  }
}

function nameAndCodeOf(error: unknown): string {
  if (!(error instanceof Error)) return "error";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? `${error.name} ${code}` : error.name;
}

await main();
```

```bash
cd packages/persistence
RESTORE_DATABASE_URL="<restore-drill connection string>" \
  ./node_modules/.bin/tsx ./restore-designs-from-backup.mts ../../restore-2026-08-24.ndjson 2
```

Use the workspace's own `tsx` rather than `npx tsx`: `npx` may resolve a globally installed copy
running under a different Node version than the one `.nvmrc` pins.

**The write sets the row-level-security context itself.** `insertDesign` sends `select set_config('app.org_id', …, true)`
as the first element of the **same** `sql.transaction([...])` as the insert, so a role that does not bypass row security
passes the policy for the organization argument. The context is never a separate `await sql\`select set_config…\``: that
is its own HTTP transaction and scopes nothing (ADR 0197, W0 note). A test evaluates this function as written and checks
the shape.

**The organization argument is a check, not a label.** The script compares it with every line before it opens the
database. It refuses the whole file, with nothing written and a message that names line numbers and counts but never
row content, when:

- any line names another organization, however written (`"02"`, `"2 "`, a number instead of text and `null` are all
  other organizations);
- a line names none and the argument is not `2` (a file written before M18 is organization 2's, and nobody else's);
- a line is a JSON value that is not an object;
- the argument is not a positive whole number without leading zeros.

A line that is not JSON at all is counted as skipped, like any corrupt row: it cannot name an organization and writes
nothing. A file of a single newline (a real snapshot of an empty table) restores nothing, correctly. An id that already
exists in the target under **another** organization is skipped and counted: the `on conflict` branch is guarded by
`where designs.organization_id = excluded.organization_id`, so restoring organization 3's file can never overwrite a row
of organization 2 that happens to share an id. **Run as a role that does not bypass row security** (the application role,
or an owner bound by `FORCE`; nobody has measured production's owner), that conflict **errors** instead of returning no row
(PostgreSQL does not skip the update path under a policy; the error was not measured on this script). The script counts
it as skipped all the same, because the per-row `catch` counts any failed row, and prints only the error's name and
SQLSTATE.

**The client's marks (`0016`), the owner link (`0015`) and the kitchen's name (`0016`) travel with the row.** The
export carries `sent_at`, `hidden_by_client_at`, `deleted_by_client_at`, `account_id` and `name` (owner ruling O21,
2026-10-20, which reverses ADR 0172 D10), and the script above writes them back. Six things to know before running it:

- **The target must already hold `0016`** (ledger 1-16, or the number the M8C merge settles). The insert names these
  columns, so a target without them refuses every row.
- **A null means open, unclaimed or unnamed.** A dump taken before `0016` has no such member and restores every row as
  unsent, not hidden or deleted, unclaimed and unnamed, which is what those rows were. A dump taken between `0016` and
  O21 has the marks but not `account_id` or `name`, and restores those two as null.
- **A restore over a row that already exists never loosens a mark.** `sent_at`, `hidden_by_client_at` and
  `deleted_by_client_at` keep the live row's value and take the dump's only when the live one is null, so restoring an
  older dump cannot reopen a kitchen a client hid or deleted after it was taken. The cost is that a mark staff cleared
  after the dump (`design.unhide`) is set again by a restore over the live row; clear it again afterwards. A restore
  into an empty target has no live row, so it writes the dump's marks exactly.
- **A restore over a live row never moves or grants a claim.** `account_id` is deliberately absent from the `on conflict`
  `set` list: the live row's owner link stays exactly as it is, null included, so an older dump cannot re-claim a design
  for an account (an access arm) or move it between accounts. `name` is kept when the live row has one and filled from
  the dump when it has none. A restore into an empty target writes both exactly. *This conflict behaviour is a choice
  made when the columns were added to the export; the owner has not ruled on it.*
- **A name that breaks `designs_name_length` skips that row.** `name` must be 1 to 120 characters or null. The check is
  the table's own (`0016`), so a dump value outside it fails the insert, and the script's per-row `catch` counts the
  row as skipped. Investigate every skipped row; do not loosen the check to make a restore pass.
- **A full-loss restore cannot know what happened after the dump.** A kitchen a client hid or deleted, or a request
  sent, after the export was taken is open or unsent again in a target that never held the live row, and a kitchen
  claimed or renamed after it is back to the dump's owner and name. Only a restore over the live row keeps those marks
  (the coalesce above).

#### Restore order, and the export now holds personal data

**Restore accounts before designs.** `designs.account_id` is **not** a foreign key: `0015` states "There is no foreign
key to `accounts (id)`, on purpose", and `0016` adds none for `name`. So the database does not enforce this order, and a
restore that runs out of order succeeds without error and leaves designs claimed by an account that does not exist.
No account exists for those kitchens to open under. The order is a correctness rule for the operator. There is no accounts export (`backups/accounts/` does not
exist), so the accounts table comes back only through Path 1 (PITR), within its window, or by hand from the owner. Check
for orphan claims after every `designs` restore, on the drill target first:

```sql
select count(*) from designs d
where d.account_id is not null
  and not exists (select 1 from accounts a where a.id = d.account_id);
```

A non-zero count is the number of kitchens whose owner is missing. Do not clear their `account_id` automatically: the
account may still be restored afterwards, and clearing it destroys the only record of who the owner was. Raise it with
the owner.

**The export file is personal data.** Since O21 each row carries `account_id`, which links a kitchen to a person's
account, and `name`, free text a client typed. The file therefore sits under the stricter handling that
`docs/decisions/0002-db-backed-shareable-persistence.md` ("Security and backups") promises contact data, not the
handling a design document alone needed:

- Download it only with `--access private` to a local path you control, never into the repository, a shared folder, a
  ticket or a chat. Delete the local copy when the restore is verified.
- Do not paste its rows, or the output of `select account_id, name from designs`, into a report or issue. Quote counts
  and ids of rows, not names or account links.
- Blob keeps it for the 14-day rotation like any export, so a person's owner link and kitchen names outlive a deletion
  in the live table until the exports that held them have rotated out, and a restore from an older export can bring
  their kitchens back with the link.

### 5. Verify the restored target

```bash
psql "<restore-drill connection string>" -c "select organization_id, count(*) from designs group by organization_id;"
```

The count is **per organization**: the organization you named must hold exactly the number of rows the script reported as
restored, and no other organization may hold any that this restore wrote.

A row count proves a row exists, not that the design survived. The real bar is M2's round-trip
invariant: load the restored design through the repository, canonically serialise it, and require
equality with the canonical serialisation of what was backed up. Compare **canonical
serialisations**, never the raw `jsonb` — Postgres normalises key order and whitespace, so a
byte-comparison of the column fails even when nothing is wrong.

Then re-derive the geometry, because voids and columns are never stored. A restored design must
produce the identical void set having never persisted one; that is the sharpest case in the
round-trip criterion. In the 2026-08-25 drill this was 25 placements, 10 columns, identical
canonical serialisation.

Spot-check that a restored design loads through the normal application path, not just that the row
exists:

```bash
DATABASE_URL="<restore-drill connection string>" node -e '
  const { NeonConfigurationRepository } = require("@lemnaria/persistence");
  const repo = new NeonConfigurationRepository(process.env.DATABASE_URL);
  repo.load("<some-id-from-the-export>").then((d) => console.log(JSON.stringify(d, null, 2)));
'
```

### 6. Promote to production, only after the drill target checks out

Point the application's `DATABASE_URL` at the now-verified data. Depending on the incident, that
means either running this same script against the production database, with the same organization argument (still using
`on conflict (id) do update`, so it repairs in place without touching rows the export didn't cover)
or, if the whole database needs replacing, following Neon's project-level restore-from-branch
procedure to promote the restored branch. Prefer the narrower, row-level repair; reach for a
whole-branch promotion only when the corruption is broad enough that "designs the export didn't
cover" is not a meaningful distinction anymore.

## Restoring the price-dashboard export (NOT YET WRITTEN; backlog 300)

**Wave M10 S6b, 2026-11-11. No restore recipe exists and nothing here was executed** [the scribe wrote this from the
coordinator's report; it read no restore code]. What is known: route `/api/cron/backup-price-dashboard`, `vercel.json`
`45 3 * * *`; Blob prefix `backups/organizations/<id>/price-dashboard/` (see the M18 note below); retention 14 days, at most 30 files; each line is one tagged
`{table, row}` object; file order is price-book versions, availability log, availability head (read after the log walk),
kitchen defaults. **The head and the defaults come from this file on restore.** Migration `0023`'s header still says
versions are not in the nightly export; that is stale. Write the steps and drill them against a throwaway target before
relying on it. **The restore must run as the owner role, not `app_designs`** [security review of S6/S6b, source-verified]:
`published_at` and `changed_at` are not in the application role's INSERT grants (`0023`, `0025`), the head and the defaults
are UPDATE-only, and nothing has DELETE (`0029`). `price_book_draft` is deliberately not in the export. The export holds
staff account ids (`published_by`, `changed_by`, `saved_by`) and, since M23 W2 S8 (below), one e-mail address per
organization (`organization_settings.notification_address`); it holds no staff names.

**M14 wave W2 (written 2026-11-30; nothing here was executed): the same export now carries two more tables**, so a database
without `0034`, `0035` and their `SELECT` grants makes the **whole** export fail (`export-failed`, HTTP 503), the price-book
tables included: apply the migrations and the grants (see `applying-a-table-migration-and-its-application-role-grant.md`)
**before the code that contains W2 is deployed**, production included. It holds six tables (seven since M23 W2 S8, below), in this order: price-book versions, availability log, availability head, kitchen defaults, **`translation_draft`,
`translation_versions`** (no sixth cron). The translation draft **is** exported, unlike `price_book_draft`: it holds the
administrators' unpublished wording and who wrote it. Restore notes for the two tables, to be drilled with the rest:
- **Run as the owner role**, as above: `published_at` is not in the application role's `INSERT` grant (`0034`) and the draft
  is `UPDATE`-only (`0035`).
- **Versions keep their sequence numbers.** Restore every `translation_versions` row with its own `id`, `sequence_number`,
  `published_at` and `published_by_account_id`; the newest sequence number is the live version, so a restore that skips or
  renumbers one changes what customers read. The seeded version 1 (`translationVersion001`) is already there: restore with
  `on conflict do nothing`.
- **The draft is updated, never inserted**: `update translation_draft set revision = …, changes = …, base_sequence_number =
  …, updated_at = …, updated_by_account_id = …` on the seeded singleton row.
- **The draft is read before the versions** in the file (a publish moves both in one transaction), so an export taken across
  a publish holds the draft with the changes **and** the version that took them: after a restore those changes show as
  pending again, and publishing them is a no-op. It never holds the emptied draft without the version.
- **The same job runs the audit cross-check** (security note S5) and reports it apart from the export, as
  `translationAuditCode` in the cron's answer: `TRANSLATION_AUDIT_MISMATCH` (a version after the first has no
  `translation-published` audit row with its own sequence number and an equal change count; version 1 is exempt) or
  `TRANSLATION_AUDIT_CHECK_FAILED` (the check could not run). It never changes the export's status or HTTP answer. Its
  answer never enters the file, and the audit rows are not part of this export.

**M18 wave W7 (written 2026-12-14; nothing here was executed): the layout and the rows changed, the recipe did not.** The
export runs once per organization and the file of each lives under its own folder, with the trailing slash that keeps
organization 3 from matching `…/30/`:

```bash
BLOB_READ_WRITE_TOKEN="$BLOB_READ_WRITE_TOKEN" vercel blob list --prefix backups/organizations/<organization id>/price-dashboard/
```

- **Every record's `row` carries `organization_id`**, the owning organization's id as text, read from the database by the
  export's own statements (`price-dashboard-row-statements.ts`), not stamped by the job. A restore written for this export
  must do what the designs restore does (step 4 of Path 2): take the organization as an argument, refuse the **whole file**
  when any record's `row.organization_id` differs from it, and name `organization_id` in its inserts instead of relying on a
  default (ADR 0197 d11 drops it). A record with no `organization_id` is a pre-M18 file's and is organization 2's alone.
  That recipe is still owed (backlog 300); this paragraph is its requirement, not a procedure.
- **Each singleton table is one organization's row, read under that organization's context.**
  `catalogue_availability_head`, `kitchen_defaults` and `translation_draft` hold one row for Lemnaria today; the export
  throws on any organization whose count is not exactly one, and a second organization can hold one only after W8a's
  migration `0049` [doc: W7 plan §9.2]. The "update the seeded singleton" notes above are read as that organization's row.

**M23 wave W2 S8 (written 2026-12-23; nothing here was executed): the export now carries a seventh table, `organization_settings`,
last in the file, after `translation_versions`.** It is the organization's one settings row (languages, default language,
display name, notification address and three flags; migration `0057`), read like the other singletons: a row count other
than one fails the export, naming the table.

- **Deploy order: migration `0057` and the application role's `SELECT` grant on `organization_settings` first, then the
  code.** A database without the table (`42P01`) or without the grant (`42501`) makes the **whole** export fail for every
  organization (`export-failed`, HTTP 503, rotation skipped), the price-book tables included, exactly as the M14 W2
  note above says for `0034` and `0035`. The cron never skips the table and never writes a file without it, so a night
  run before `0057` is a night without a recovery point; the previous files stay for their 14 days.
- **A file written before this change has no `organization_settings` record.** Restoring it leaves the settings row as
  it is on the target; do not synthesise a record.
- **The notification address is personal data.** At provisioning it is the administrator's own e-mail address (M23), so a
  file of this export now holds an address that can name a person. It sits under the handling the export already has: Blob
  stores it with `access: "private"`, and the rotation keeps a file 14 days (at most 30). Read the personal-data
  paragraph of the designs restore ("The export file is personal data", Path 2 step 4) as applying here too: download
  with `--access private` to a path you control, never paste a row or an address into a report, and remember that an
  address an administrator later changes or removes stays in the older files until they rotate out.
- **Restore step for the settings (to be drilled with the rest). Run on a test database, never from a real export.** The
  block below is checked by text tests and by `organization-settings-backup.live.test.ts`, which runs it as written, as the
  owner, on rows the backup's own read recorded (9 passed on `lemn_conf_m23_test`, 2026-12-26). Still owed: a drill from a
  file the nightly job wrote to Blob, on a copy, with the rest of this runbook; until then do not rely on it alone for a
  real restore. Run as the owner role. Refuse the **whole file** first
  when the record's `organization_id` differs from the organization you are restoring, as the paragraph above requires;
  the statement checks it again. The row exists already (`0057` seeds Lemnaria's, the provisioning transaction inserts
  the others), so the step updates it. Paste two things only: the organization id, **once**, and the record's whole
  line **as base64**, once. A stranger can type the name and the address in that line, and this runs as the owner, so
  never paste the line itself: base64 holds no quote, so nothing in it can be read as SQL. Postgres decodes the base64
  and the JSON. This prints it; the count must be exactly 1:

  ```bash
  grep -c '^{"table":"organization_settings"' <export file>
  grep '^{"table":"organization_settings"' <export file> | tr -d '\n' | base64 | tr -d '\n'
  ```

<!-- begin settings-restore -->
```sql
-- restore-organization-settings.sql, run as the owner role, once per organization
begin;
select set_config('app.org_id', '<organization id>', true);
update organization_settings
set locales = array(select jsonb_array_elements_text(file.saved -> 'locales')),
    default_locale = file.saved ->> 'default_locale',
    display_name = file.saved ->> 'display_name',
    notification_address = file.saved ->> 'notification_address',
    uses_deployment_notification_address = (file.saved ->> 'uses_deployment_notification_address')::boolean,
    uses_deployment_shop_phone = (file.saved ->> 'uses_deployment_shop_phone')::boolean,
    uses_deployment_origin = (file.saved ->> 'uses_deployment_origin')::boolean
from (select line ->> 'table' as source_table, line -> 'row' as saved
      from (select convert_from(decode('<record line as base64>', 'base64'), 'UTF8')::jsonb as line) as decoded) as file
where organization_settings.organization_id = current_setting('app.org_id')::bigint
  and file.source_table = 'organization_settings'
  and jsonb_typeof(file.saved -> 'notification_address') is not null
  and file.saved ->> 'organization_id' = organization_settings.organization_id::text;
-- UPDATE 1: commit. Anything else: rollback.
```
<!-- end settings-restore -->

  Save the filled block as a file and run the file: a terminal can cut a long pasted line. **The filled file holds a person's
  address** (base64 is an encoding, not protection): **delete it as soon as the transaction has ended, whether it was
  committed or rolled back**, and keep it out of the session record. Leave the last `tr` in the
  command above, because GNU `base64` breaks its output into lines. **An error is not a zero count:** it means a damaged
  or empty paste, or two lines, and the transaction is already aborted, so end it with `rollback;`.

  End with `commit;` only when the update reports exactly one row, and with `rollback;` otherwise. The row is chosen by
  the context line, the one place the organization id is typed, and the record's own organization must equal **that
  row's**, not a second typed value: a record of another organization updates nothing, so no other organization's row can
  be written, by a role bound by row security or by one that holds `BYPASSRLS`. The `where` clause reads the context, so a
  block with the context line left out stops with an error and never updates a row [inf: an unset setting is an error, and
  so is an empty one cast to a number; not run]. Zero rows has three readings: the record is another organization's (its
  `organization_id` is not the context's); the line is another table's, or not a whole settings record (a line without
  `notification_address` is refused, so that it cannot clear the address, while a recorded `null` does); or the target has no
  settings row for this one (provisioning creates it together with the `organizations` row, which is in no export).

**Files written before M18 sit flat in `backups/price-dashboard/`** (and the presets' in `backups/presets/`). The M18 jobs
write, list and delete only under `backups/organizations/`, so no M18 run touches them (decision D5 of the W7 plan).
They are organization 2's rows, have no `organization_id`, and stay as the restore point of the deploy until the owner
removes them by hand.

| Family | Legacy location | Who removes it | When |
| --- | --- | --- | --- |
| `designs` | `backups/designs/` | The nightly job, automatically | Once a file is older than 14 days, in a run where every organization exported (ADR 0012 amendment) |
| price dashboard | `backups/price-dashboard/` | The owner, by hand | 14 days after the M18 merge reached production |
| presets | `backups/presets/` | The owner, by hand | 14 days after the M18 merge reached production |

The owner's removal is two commands for each prefix: list it, then delete each pathname the listing returned
(`vercel blob del` takes pathnames, not a prefix, so it cannot delete a prefix by accident). Keep the trailing slash, and
read the list before deleting anything:

```bash
BLOB_READ_WRITE_TOKEN="$BLOB_READ_WRITE_TOKEN" vercel blob list --prefix backups/price-dashboard/
BLOB_READ_WRITE_TOKEN="$BLOB_READ_WRITE_TOKEN" vercel blob del "<a pathname from that list>" "<another>"
```

Once the recipe above exists, each of those files is restored by it with organization `2` named: a legacy file is
refused for any other organization, and a file a rolled-back deployment wrote after the M18 deploy holds every
organization's rows and must be filtered to organization 2's before it is used (see step 1 of Path 2).

## Restoring the `presets` table

**Wave M8C P2, written 2026-10-18. Nothing here has been executed**: the export has not been deployed or run, and the
recipe below has not been drilled [src: written from the code and the migration; no database, Blob store or script
was touched]. Treat the first real use as the drill, against a throwaway target (step 3 of Path 2 above).

**M18 wave W7 B2 (written 2026-12-14; nothing here was executed): the layout and the rows changed.** The export runs once
per organization and each file lives under its own folder, `backups/organizations/<organization id>/presets/`. Every row
carries `organization_id`, read from the database by the export's own statement. The restore script now takes the
organization as an argument, refuses the **whole file** before it connects when any row names another organization, and
names `organization_id` in its insert. The drill is at the end of this runbook (**P1 to P8**, criterion C5.4 of the W7 plan).

### What the export is

| | |
| --- | --- |
| Route | `/api/cron/backup-presets`, declared in `apps/web/vercel.json` at `15 3 * * *` (03:15 UTC daily, between the `designs` export at 03:00 and the rate-limit prune at 03:30) |
| Blob prefix | `backups/organizations/<organization id>/presets/` (the trailing slash matters: it keeps organization 3 from matching `…/30/`, and it can never match a `designs/` folder). A pathname is `backups/organizations/<organization id>/presets/<ISO timestamp>-<8 hex>.ndjson`. Files written before M18 sit flat in `backups/presets/`: see *The legacy files* below |
| Rows | **Every** `presets` row, `hidden` ones included, one JSON object per line, in `id` order. A zero-row export is uploaded too, as a single newline |
| Columns | `id, organization_id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document, typed_name, thumbnail_hex, thumbnail_type, status, created_at, sort_position, content_revision, finish`. The image is `thumbnail_hex`, the bytes as lowercase hex text, the way the repository reads and writes it; it is `decode(..., 'hex')` on the way back. `organization_id` is the owning organization's id as text (migration `0041`); **a file written before M18 has no such key, and the script reads that file as organization 2's alone**. `sort_position` (migration `0031`, M13) is the administrator's place in the order, or `null` for a preset never placed; **an export taken before `0031` has no such key, and the script reads that as `null`**. `content_revision` and `finish` (migration `0032`, M13) are the preset's content revision (a whole number from 1, one more each time its content is replaced; it is the `?v=` of the image address) and the finish its generated name carries (an object, or `null` for none); **an export taken before `0032` has neither key, and the script reads that as revision 1 and no finish** |
| Retention | 14 days, and at most 30 files in each organization's folder, the same rule as `designs`. Rotation lists and deletes only under that organization's own `backups/organizations/<organization id>/presets/` |
| Credentials | None new. It reads as the application role (`DATABASE_URL`, `app_designs`, whose table-level `SELECT` on `presets` covers every column) and writes with the project's one `BLOB_READ_WRITE_TOKEN`; the cron authenticates with `CRON_SECRET`, **set for Production only**. "Separately scoped" (ADR 0012) means the query and the prefix, not a second token |
| Not covered | **Preview.** `CRON_SECRET` is deliberately not set there, so the route answers 401 and a preview database's presets are never backed up |

Neon's point-in-time history is 6 hours (Path 1 above), so this export is the only recovery point older than that.

### Find and download the export

The same commands as Path 2 steps 1 and 2, with the organization's presets folder. Keep the trailing slash:

```bash
BLOB_READ_WRITE_TOKEN="$BLOB_READ_WRITE_TOKEN" vercel blob list --prefix backups/organizations/<organization id>/presets/
BLOB_READ_WRITE_TOKEN="$BLOB_READ_WRITE_TOKEN" vercel blob get \
  "backups/organizations/<organization id>/presets/2026-10-19T03:15:00.000Z-9f3c1a07.ndjson" \
  --access private \
  --output ./restore-presets-2026-10-19.ndjson
```

Pick the newest export at or before the recovery point. An export of one newline is a real snapshot of an empty table:
if it is the newest, restoring from it restores nothing, correctly.

### Restore into a throwaway target first, with the owner credential

The application role **cannot** restore: its `UPDATE` (from `0031` and `0032`) is only the content columns, the revision
and the status and position, and its `INSERT` is by column, without `status`, `created_at`, `sort_position` and
`content_revision`, so it can neither put a hidden preset back hidden, nor keep a preset's original time, its place in
the order or its revision. The restore runs as
the **owner** role. Follow Path 2 step 3 to make a throwaway database and migrate it (the migration creates `presets`;
the grant is not needed for the owner). Only after that target checks out, and only if the live table really needs
repair, run the same script with the owner connection string for the live database in `RESTORE_DATABASE_URL`, supplied
for that one invocation and never printed or written into a file.

```ts
// restore-presets-from-backup.mts
// Usage: RESTORE_DATABASE_URL=... tsx restore-presets-from-backup.mts <ndjson file> <organization id>
import { readFileSync } from "node:fs";

import { migrateDesign } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";

// Its class name is what the loop below prints: the id is held by another organization in the target.
class PresetOfAnotherOrganizationError extends Error {
  override name = "PresetOfAnotherOrganizationError";
}

interface PresetBackupRow {
  id: string;
  // The owning organization's id as text. Absent in a file written before M18, which holds organization 2's rows.
  // `fileRefusalOf` has already checked it against the argument by the time a row is inserted; the insert binds the
  // argument, never this field.
  organization_id?: string;
  shape: string;
  wall_a_mm: number;
  wall_b_mm: number | null;
  wall_c_mm: number | null;
  height_mm: number;
  schema_version: number;
  design_document: unknown;
  typed_name: string | null;
  thumbnail_hex: string;
  thumbnail_type: string;
  status: string;
  created_at: string;
  // Absent in an export taken before migration 0031, which is a preset never placed.
  sort_position?: number | null;
  // Absent in an export taken before migration 0032: revision 1 and no finish.
  content_revision?: number;
  finish?: object | null;
}

// begin file-refusal (a test runs this block as written: keep it free of imports and of anything but types)
interface NumberedLine {
  readonly lineNumber: number;
  readonly row: unknown;
}

const ORGANIZATION_ID_TEXT = /^[1-9][0-9]*$/;
// Lemnaria, the only organization before M18: a line with no `organization_id` is accepted for it alone.
const LEGACY_ORGANIZATION = "2";
const MOST_LINE_NUMBERS_NAMED = 20;

/** Why the whole file is refused, or `undefined` when every line belongs to `organization`. It names line numbers and
 *  counts only: the file is personal data, so no row content goes into a message or a log. */
function fileRefusalOf(lines: readonly NumberedLine[], organization: string): string | undefined {
  if (!ORGANIZATION_ID_TEXT.test(organization)) {
    return "the organization argument is not a positive whole number written without leading zeros";
  }
  const foreignLineNumbers = lines
    .filter(({ row }) => !belongsTo(row, organization))
    .map(({ lineNumber }) => lineNumber);
  if (foreignLineNumbers.length === 0) return undefined;
  const named = foreignLineNumbers.slice(0, MOST_LINE_NUMBERS_NAMED).join(", ");
  const more = foreignLineNumbers.length > MOST_LINE_NUMBERS_NAMED ? ", and more" : "";
  return (
    `${String(foreignLineNumbers.length)} of ${String(lines.length)} rows do not belong to organization ` +
    `${organization} (lines ${named}${more})`
  );
}

function belongsTo(row: unknown, organization: string): boolean {
  if (typeof row !== "object" || row === null || Array.isArray(row)) return false;
  if (!("organization_id" in row)) return organization === LEGACY_ORGANIZATION;
  return row.organization_id === organization;
}
// end file-refusal

function readLinesOf(filePath: string): { rows: NumberedLine[]; unreadableLineNumbers: number[] } {
  const rows: NumberedLine[] = [];
  const unreadableLineNumbers: number[] = [];
  readFileSync(filePath, "utf8")
    .split("\n")
    .forEach((line, index) => {
      if (line.length === 0) return;
      try {
        rows.push({ lineNumber: index + 1, row: JSON.parse(line) as unknown });
      } catch {
        unreadableLineNumbers.push(index + 1);
      }
    });
  return { rows, unreadableLineNumbers };
}

async function main(): Promise<void> {
  const [filePath, organization] = process.argv.slice(2);
  if (!filePath || !organization) {
    throw new Error("Usage: tsx restore-presets-from-backup.mts <path-to-ndjson> <organization-id>");
  }

  // The whole file is checked before the database is even opened: a refused file writes nothing, and a row of another
  // organization is never "one skipped row" in the loop below.
  const { rows, unreadableLineNumbers } = readLinesOf(filePath);
  const refusal = fileRefusalOf(rows, organization);
  if (refusal !== undefined) throw new Error(`Refused the whole file, nothing was written: ${refusal}`);

  const connectionUrl = process.env["RESTORE_DATABASE_URL"];
  if (!connectionUrl) throw new Error("Set RESTORE_DATABASE_URL to the restore target (owner role).");

  const sql = neon(connectionUrl);

  let restored = 0;
  let restoredUnplaced = 0;
  let alreadyPresent = 0;
  let failed = unreadableLineNumbers.length;

  // `true` when the row was inserted, `false` when its id was already there under this organization. An id that is
  // already there under another organization is an error: the row is skipped and counted, never read as present.
  // Each statement goes out as the second element of a transaction whose first sets the row-level-security context to
  // the organization argument (ADR 0197 decision 7): a `set_config` sent as a call of its own is its own HTTP transaction
  // and scopes nothing. The holder lookup needs it too: under the policy a role that does not bypass sees only this
  // organization's rows, so another organization's holder reads as no row, which refuses the same.
  async function insertPreset(row: PresetBackupRow): Promise<boolean> {
    // `do nothing`, never `do update`: an update would put back the `status` the export held and so
    // re-publish a preset the owner hid after the export was taken. `organization_id` is the argument, checked above
    // against the line.
    const insertStatement = sql`
      insert into presets (
        id, organization_id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document,
        typed_name, thumbnail, thumbnail_type, status, created_at, sort_position, content_revision, finish
      )
      values (
        ${row.id}, ${organization}::bigint, ${row.shape}, ${row.wall_a_mm}::integer, ${row.wall_b_mm}::integer,
        ${row.wall_c_mm}::integer, ${row.height_mm}::integer, ${row.schema_version}::integer,
        ${JSON.stringify(row.design_document)}::jsonb,
        ${row.typed_name}::text, decode(${row.thumbnail_hex}::text, 'hex'), ${row.thumbnail_type},
        ${row.status}, ${row.created_at}::timestamptz, ${row.sort_position ?? null}::integer,
        ${row.content_revision ?? 1}::integer, ${row.finish == null ? null : JSON.stringify(row.finish)}::jsonb
      )
      on conflict (id) do nothing
      returning id
    `;
    const [, inserted] = await sql.transaction([
      sql`select set_config('app.org_id', ${organization}::text, true)`,
      insertStatement,
    ]);
    if (inserted.length === 1) return true;
    // The conflict guard: `do nothing` wrote nothing, so say whose row it is. Only this organization's own row is
    // "already present".
    const holderStatement = sql`select organization_id::text as organization_id from presets where id = ${row.id}`;
    const [, holder] = await sql.transaction([
      sql`select set_config('app.org_id', ${organization}::text, true)`,
      holderStatement,
    ]);
    if (holder[0]?.["organization_id"] !== organization) {
      throw new PresetOfAnotherOrganizationError();
    }
    return false;
  }

  // The unique indexes on `sort_position` refuse a position another preset holds, and `on conflict (id)` does not
  // cover them. A target that holds `0050` has one, `presets_organization_sort_position_unique` (`0047`, one preset per
  // position within an organization). `presets_sort_position_unique` (`0031`, one per position across the whole table)
  // exists only on a target that has not applied `0050`, which drops it: a restore point from before M18's contract
  // step, or the drill database at `0047`. The list keeps both names so that a restore into either kind of target still
  // places the row unplaced instead of skipping it. The export is read in pages by `id`, so it can straddle a reorder and
  // hold the same position twice: even a restore into an empty table can reach this.
  const POSITION_INDEXES = ["presets_sort_position_unique", "presets_organization_sort_position_unique"];
  function isPositionTaken(error: unknown): boolean {
    const failure = error as { code?: string; constraint?: string };
    return failure.code === "23505" && POSITION_INDEXES.includes(failure.constraint ?? "");
  }

  for (const { lineNumber, row: parsed } of rows) {
    // Each row fails on its own: a single corrupt line must not abort the whole restore.
    try {
      const row = parsed as PresetBackupRow;
      // Validation only. The document and its version go back exactly as exported: a preset keeps the
      // `schema_version` it was written in and is migrated when it is read, so nothing is rewritten here.
      migrateDesign(row.schema_version, row.design_document);

      try {
        if (await insertPreset(row)) restored += 1;
        else alreadyPresent += 1;
      } catch (error) {
        if (!isPositionTaken(error)) throw error;
        // The preset matters more than its place: restore it unplaced, and say which one so it can be placed again.
        // A preset id is not a secret; a driver message still is never printed, only its class name.
        if (await insertPreset({ ...row, sort_position: null })) restoredUnplaced += 1;
        else alreadyPresent += 1;
        console.warn(`Restored unplaced, position taken: ${row.id}`);
      }
    } catch (error) {
      failed += 1;
      console.error(`Skipped the row on line ${String(lineNumber)}:`, error instanceof Error ? error.name : "error");
    }
  }

  console.log(
    `Restored ${String(restored)} rows into organization ${organization}, restored unplaced ${String(restoredUnplaced)}, ` +
      `already present ${String(alreadyPresent)}, skipped ${String(failed)}.`,
  );
  if (restoredUnplaced > 0) {
    console.warn("Restored-unplaced presets: place each one from the staff screen (the ids are logged above).");
  }
  if (failed > 0) {
    console.warn("Rows were skipped. Investigate before treating the restore as complete.");
  }
}

await main();
```

```bash
cd packages/persistence
RESTORE_DATABASE_URL="<restore-drill connection string>" \
  ./node_modules/.bin/tsx ./restore-presets-from-backup.mts ../../restore-presets-2026-10-19.ndjson 2
```

The same two notes as the `designs` script apply: save it as `.mts`, and run it from `packages/persistence/` with the
workspace's own `tsx`. The script prints an exception's class name, not its message, because a driver message can carry
a connection value.

**Both statements of `insertPreset` set the row-level-security context themselves.** The insert and the holder lookup each
go out as the second element of a `sql.transaction([...])` whose first element sets the context with
`set_config('app.org_id', …, true)`, so the restore is correct for a role that does not bypass row security (ADR 0197, W0 note: a separate call
scopes nothing). Under the policy such a role cannot see another organization's row, so the lookup finds no holder and
the row is refused the same way.

**The organization argument is a check, not a label.** It is the same check as the `designs` script's: the block between
`begin file-refusal` and `end file-refusal` is the same text, and a test runs both as written and compares them. The
script compares the argument with every line before it opens the database, and refuses the whole file, with nothing
written and a message that names line numbers and counts but never a row's content, when any line names another
organization (however written), when a line names none and the argument is not `2`, when a line is not a JSON object, or
when the argument is not a positive whole number without leading zeros. **An id that already exists in the target under
another organization is never "already present"**: the insert's `on conflict (id) do nothing` writes nothing for it, the
script then reads the holder's organization, and a holder other than the argument is a skipped, counted row.

#### The legacy files (decision D5 of the W7 plan)

**Files written before M18 sit flat in `backups/presets/`.** The M18 jobs write, list and delete only under
`backups/organizations/`, so no M18 run touches them. They are organization 2's rows, have no `organization_id`, and stay
as the restore point of the deploy until the owner removes them by hand, 14 days after the M18 merge reached production
(the table of legacy locations above, row *presets*). A legacy file is restored with organization `2` named: it is refused
for any other organization. A file a rolled-back deployment wrote after the M18 deploy holds every organization's rows and
must be filtered to organization 2's before it is used.

### Verify

The bar is the image, byte for byte, the status, the place in the order, the content revision and the finish, not a row
count. The finish is compared member by member (`kind`, then `entryId` or `value`), never as `finish::text`: the database
writes a `jsonb` back with its own key order and spacing, which is not the file's:

```bash
diff \
  <(psql "<restore-drill connection string>" -At -c "select id || '|' || status || '|' || coalesce(sort_position::text, '') || '|' || content_revision::text || '|' || coalesce(finish->>'kind', '') || '|' || coalesce(finish->>'entryId', finish->>'value', '') || '|' || md5(thumbnail) from presets where organization_id = <organization id>" | sort) \
  <(node -e '
    const fs = require("node:fs");
    const crypto = require("node:crypto");
    for (const line of fs.readFileSync(process.argv[1], "utf8").split("\n").filter(Boolean)) {
      const r = JSON.parse(line);
      const md5 = crypto.createHash("md5").update(Buffer.from(r.thumbnail_hex, "hex")).digest("hex");
      console.log(`${r.id}|${r.status}|${r.sort_position ?? ""}|${r.content_revision ?? 1}|${r.finish?.kind ?? ""}|${r.finish?.entryId ?? r.finish?.value ?? ""}|${md5}`);
    }
  ' ./restore-presets-2026-10-19.ndjson | sort)
```

No output from `diff` and exit status 0 means every id, status, position, revision, finish and image checksum matches, for
a restore into an empty table. A preset the script reported as *restored unplaced* shows as a difference in the position
field, which is expected. Into a table that already held rows, expect `diff` to show the rows the live table kept as they were.

### After a restore, check what the restore cannot know

- **Deleted presets come back.** The staff screen deletes a preset for good (M13, owner ruling O-11 (b)): the row is
  removed, and the application cannot restore it. Every preset deleted since the export reappears, placed or unplaced,
  and so does one the owner deleted by hand. A preset restored under its old id is joined again by its earlier working
  copies (`preset_working_copies` is not in the export and is never deleted from), which return to update mode, still
  gated by `preset.manage`, the revision and the room. Afterwards **the owner deletes again what should stay gone** (from
  the staff screen, or in the console as the runbook for applying a table migration describes under *Granting DELETE on
  presets*) **and checks the live count against the bound of 200**: a restore inserts without that bound, and past 250
  the screen cannot list, so it cannot delete.
- **A Path 1 (PITR) restore moves the whole database back**, so a preset hidden after the restore point is published
  again. Re-check the hidden presets afterwards (the hiding statement is in the runbook for applying a table migration,
  *For `0011`*, the owner's hand steps) and hide them again.
- **A restored position can collide, even into an empty table.** A target that holds `0050` allows one preset per
  position within an organization (`presets_organization_sort_position_unique`, `0047`), and
  `on conflict (id) do nothing` does not cover it. A target from before `0050` (a Path 1 restore point taken before M18's contract step, or a
  database at `0047`) also holds `presets_sort_position_unique` (`0031`, one preset per position across the whole table),
  which `0050` drops, so only that kind of target can report the `0031` name. A row whose position a *different* preset
  holds is refused with SQLSTATE 23505 on one of those two indexes, and the script lists both names for that reason. The
  script catches exactly that, inserts the row again with a null `sort_position`, counts it as *restored unplaced* and
  logs its id. The export is read in pages by `id`, so a
  reorder between two pages can put the same position in two lines: this can happen with no live row involved. Place
  each logged preset again from the staff screen.
- **The row-level restore above keeps whatever is in the live table** (`on conflict do nothing`), so a preset the owner
  has since hidden stays hidden, and a preset edited by hand since the export is not overwritten.

## Drill: the per-organization restore into `lemn_conf_m18_drill` (M18 W7, owner-run; written 2026-12-14, NOT RUN)

**Nothing in this section has been executed.** It is written for the owner to paste, and its output is what closes
criterion C5.3 of the W7 plan. ADR 0013 requires the drill to be repeated whenever the export format, the restore script
or the migration path changes, and M18 changed all three: the rows now carry `organization_id`, the script takes the
organization as an argument and refuses a foreign file, and the migrations add the organization tables.

**The scripts changed in M18 W8b** (each tenant statement now runs in one transaction behind the row-level-security context, and the counts script checks its role first), so ADR 0013's re-drill is owed again. The owner owes it at M18's close, as this section already says.

**Re-drilled 2026-12-23** into the fresh database `lemn_conf_m18_drill2`, migrated to `0055` (ADR 0013, note of that date).

**What it proves, and what it does not.** It proves that organization 2's designs, exported through the production row
source under organization 2's context, restore into a fresh database as organization 2 and nobody else's, and that the
same file edited to say organization 3 is refused whole with nothing written. **Stated deviation, as ADR 0013 stated its
own:** the export is produced locally from the code the cron runs, **not downloaded from Blob**. No per-organization Blob
file exists before M18 deploys, so Path 2 steps 1 and 2 stay undrilled until the first production run. It also does not
exercise policies or the dropped column default (`0054`, `0055` are not written); that re-drill is the owner's at M18's close.

**The wrapper.** `withm18.sh <mode> <command...>` is the coordinator's local script. It lives in the coordinator's
scratchpad, at `/private/tmp/claude-501/s/867538150314/scratchpad/withm18.sh`, not in this repository and not on `PATH`; step D1 sets `W` to that path once, and every later
step calls it as `"$W"`, so run all the steps in one terminal session. It exports one database's connection string into the environment of **one command**
and never prints it, so no step below contains a URL. `drill` exports the drill database's owner URL as
`MIGRATION_DATABASE_URL` and `TEST_DATABASE_URL`; `app` exports the test database's application-role URL as
`DATABASE_URL`. Commands that need the URL are wrapped as `sh -c '…'` in single quotes, so the variable is expanded by
the child shell and the string never appears in your terminal history.

**Preconditions.** The owner has created the database `lemn_conf_m18_drill` inside `lemn-conf-v2-staging` (add-only: it
is never dropped by an agent, and **no grant is applied to it**; the drill restores as the owner credential). The source
holds organization 2's designs and is migrated: on 2026-12-14 that was `lemn_conf_m18_test`, read under the application
role (`"$W" app`), because `lemn_conf_m18_dev` had never been migrated and held no tables (W7 plan, amendment to D9). Run every command from the repository root.

### D1. Set the wrapper and save the three scripts

The restore script is the one in Path 2 step 4, extracted from this file so that nothing is retyped. The export script
and the counts script are below; the counts script stands in for `psql`, which need not be installed, and runs its two
fixed queries through the same driver as everything else. All three land in `packages/persistence/`, where the
workspace packages resolve, and step D8 deletes them.

```ts
// drill-export-designs.mts
// Usage: DATABASE_URL=<application role of the source database> tsx drill-export-designs.mts <organization id> <output file>
// Reads one organization's designs through the production row source and the job executor (the code the nightly export
// runs), and writes them the way `backup-designs.ts` does: one JSON object per line, newline-terminated.
import { writeFileSync } from "node:fs";

import { createNeonDesignRowSource } from "./src/design-row-source.js";
import { openJobScopedExecutor } from "./src/job-scoped-executor.js";
import { parseOrganizationId } from "./src/organization-directory.js";

const PAGE_SIZE = 200;
const OWNER_ONLY_FILE = 0o600;

/** A refusal the script itself raises; its text is fixed and safe to print. */
class DrillRefusal extends Error {}

async function main(): Promise<void> {
  const [organizationText, outputPath] = process.argv.slice(2);
  if (!organizationText || !outputPath) {
    throw new DrillRefusal("Usage: tsx drill-export-designs.mts <organization-id> <output-file>");
  }

  const source = createNeonDesignRowSource(openJobScopedExecutor(parseOrganizationId(Number(organizationText))));
  const lines: string[] = [];
  let afterId: string | undefined;
  for (;;) {
    const page = await source.fetchDesignPage(
      afterId === undefined ? { pageSize: PAGE_SIZE } : { afterId, pageSize: PAGE_SIZE },
    );
    lines.push(...page.map((row) => `${JSON.stringify(row)}\n`));
    if (page.length < PAGE_SIZE) break;
    afterId = page.at(-1)?.id;
  }

  // A drill over an empty source proves nothing: the counts below would all be 0 and equal.
  if (lines.length === 0) throw new DrillRefusal(`Organization ${organizationText} has no designs in the source: nothing to drill.`);

  writeFileSync(outputPath, lines.join(""), { mode: OWNER_ONLY_FILE });
  console.log(`Exported ${String(lines.length)} designs of organization ${organizationText}.`);
}

// Only the script's own refusals print their text: a driver failure can carry connection or row text (ADR 0146).
await main().catch((failure: unknown) => {
  console.error(failure instanceof DrillRefusal ? failure.message : `Failed: ${failure instanceof Error ? failure.name : "error"}`);
  process.exitCode = 1;
});
```

```ts
// drill-counts.mts
// Usage: MIGRATION_DATABASE_URL=<owner of the drill database> tsx drill-counts.mts <table|counts|presets-table|presets-counts>
// `table` answers whether the designs table exists; `counts` prints the designs per organization, then the whole
// table's count, so that the first cannot be right by listing too little. `presets-table` and `presets-counts` do the
// same for `presets`. Prints counts only, never a row's content. The two counting modes count across every organization,
// so they first check that the role bypasses row security (a role that does not would count only the rows of the
// organization its context names, and a context-free read counts nothing) and print its name and that answer.
import { neon } from "@neondatabase/serverless";

const QUERIES = {
  table: ["select to_regclass('public.designs') is not null as designs_table_exists"],
  counts: [
    "select organization_id, count(*) as designs from designs group by organization_id order by organization_id",
    "select count(*) as designs_in_total from designs",
  ],
  "presets-table": ["select to_regclass('public.presets') is not null as presets_table_exists"],
  "presets-counts": [
    "select organization_id, count(id) as presets from presets group by organization_id order by organization_id",
    "select count(id) as presets_in_total from presets",
  ],
} as const;

const COUNTING_MODES: readonly string[] = ["counts", "presets-counts"];

// The same row as `m18-deploy-order.md`'s identity row: the role, whether it bypasses row security, and how many tables
// of `public` have it enabled.
const IDENTITY_QUERY =
  "select current_user as role_name, r.rolbypassrls as bypasses_row_security, " +
  "(select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace " +
  "where n.nspname = 'public' and c.relrowsecurity) as tables_with_row_security " +
  "from pg_roles r where r.rolname = current_user";

type Mode = keyof typeof QUERIES;

interface Identity {
  role_name: string;
  bypasses_row_security: boolean;
  tables_with_row_security: number;
}

interface QueryDriver {
  query(statement: string): Promise<unknown>;
}

function isMode(text: string | undefined): text is Mode {
  return text !== undefined && Object.hasOwn(QUERIES, text);
}

/** A refusal the script itself raises; its text is fixed and safe to print. */
class DrillRefusal extends Error {}

async function main(): Promise<void> {
  const [mode] = process.argv.slice(2);
  if (!isMode(mode)) throw new DrillRefusal("Usage: tsx drill-counts.mts <table|counts|presets-table|presets-counts>");
  const connectionUrl = process.env["MIGRATION_DATABASE_URL"];
  if (!connectionUrl) throw new DrillRefusal("Set MIGRATION_DATABASE_URL: run this through the wrapper in drill mode.");

  await printResultsOf(neon(connectionUrl), mode);
}

/** Runs the mode's queries. A counting mode first reads the role's identity and refuses, printing no count, if row
 *  security binds the role. */
async function printResultsOf(sql: QueryDriver, mode: Mode): Promise<void> {
  if (COUNTING_MODES.includes(mode)) await refuseUnlessRoleBypassesRowSecurity(sql);
  for (const statement of QUERIES[mode]) {
    console.table(await sql.query(statement));
  }
}

async function refuseUnlessRoleBypassesRowSecurity(sql: QueryDriver): Promise<void> {
  const [identity] = (await sql.query(IDENTITY_QUERY)) as Identity[];
  if (identity === undefined) throw new DrillRefusal("The identity check returned no row: the counts were not run.");
  console.table([identity]);
  if (!identity.bypasses_row_security && identity.tables_with_row_security > 0) {
    throw new DrillRefusal(
      "This role does not bypass row security and tables have it enabled: its counts would cover one organization at most. " +
        "Run this as the database owner. No count was run.",
    );
  }
}

// Only the script's own refusals print their text: a driver failure can carry connection or row text (ADR 0146).
await main().catch((failure: unknown) => {
  console.error(failure instanceof DrillRefusal ? failure.message : `Failed: ${failure instanceof Error ? failure.name : "error"}`);
  process.exitCode = 1;
});
```

```bash
W=/private/tmp/claude-501/s/867538150314/scratchpad/withm18.sh
test -x "$W" && echo "wrapper found" || echo "wrapper missing: stop and ask the coordinator"

mkdir -p "$HOME/m18-drill" && chmod 700 "$HOME/m18-drill"

python3 - <<'PY'
import pathlib, re
markdown = pathlib.Path("docs/runbooks/design-db-restore.md").read_text()
for first_line, target in [
    ("// restore-designs-from-backup.mts", "restore-designs-from-backup.mts"),
    ("// drill-export-designs.mts", "drill-export-designs.mts"),
    ("// drill-counts.mts", "drill-counts.mts"),
]:
    block = re.search(r"```ts\n(" + re.escape(first_line) + r".*?)```\n", markdown, re.S).group(1)
    pathlib.Path("packages/persistence", target).write_text(block)
PY
```

### D2. Export organization 2's designs from the source

```bash
"$W" app sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-export-designs.mts 2 "$HOME/m18-drill/designs-org2.ndjson"'
```

Expect `Exported N designs of organization 2.` with **N greater than 0** (the script refuses an empty source). Write N
down: it is the figure everything below is compared with. The file is personal data (owner links and kitchen names):
keep it under `$HOME/m18-drill/`, never paste its lines anywhere, and quote counts only.

### D3. Migrate the drill database and confirm the table exists

```bash
"$W" drill pnpm --filter @lemnaria/persistence run migrate lemn_conf_m18_drill
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts table'
```

The label `lemn_conf_m18_drill` passes the runner's environment check as the database's own unclaimed name, so no code
change is involved. The drill database was already migrated to `0047` (W7's highest) on 2026-12-14, so the first
command is an idempotent re-check: expect it to exit 0 reporting nothing applied, every migration up to `0047` already
in the ledger (the runner's own output is the evidence, and a silent exit is not: ADR 0013 defect 1). If it applies
anything, stop and report it. Expect the second to print a table whose `designs_table_exists` is `true`. Do not apply
any grant afterwards.

### D4. Restore as organization 2

```bash
"$W" drill sh -c 'cd packages/persistence && RESTORE_DATABASE_URL="$MIGRATION_DATABASE_URL" ./node_modules/.bin/tsx ./restore-designs-from-backup.mts "$HOME/m18-drill/designs-org2.ndjson" 2'
```

Expect `Restored N rows into organization 2, skipped 0.` with the same N as D2.

### D5. Count, per organization (C5.3, first half)

```bash
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts counts'
```

Expect the first result to hold exactly one line, organization 2 with `designs` equal to N (an organization with no row
does not appear, so **every other organization's count is 0**), and the second, which counts the whole table so that
the first cannot be true by listing too little, to read `designs_in_total` equal to N. Quote the whole output. These are also the drilled counts the W7-5 run (C6) must find unchanged afterwards.

### D6. The refused file (C5.3, second half)

Make a copy of the same file in which every row says organization 3, check that the edit took, and restore it with
organization 2 named. The restore must refuse before it connects, so it needs no database at all:

```bash
sed 's/"organization_id":"2"/"organization_id":"3"/' "$HOME/m18-drill/designs-org2.ndjson" > "$HOME/m18-drill/designs-edited-as-3.ndjson"
grep -c '"organization_id":"3"' "$HOME/m18-drill/designs-edited-as-3.ndjson"
(cd packages/persistence && ./node_modules/.bin/tsx ./restore-designs-from-backup.mts "$HOME/m18-drill/designs-edited-as-3.ndjson" 2; echo "exit status $?")
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts counts'
```

Expect: the `grep` count equal to N; then `Refused the whole file, nothing was written: N of N rows do not belong to
organization 2 (lines 1, 2, …)` and a non-zero exit status. That printed line is the evidence, not the exit status
alone: this restore runs without the wrapper, so any refusal message other than that one (for example one about
`RESTORE_DATABASE_URL`) means the file check let the file through, and the step has failed; then the counts **identical to D5** (organization 2 with N,
no other organization, a total of N): zero rows written.

### D7. A file with one foreign row among valid ones

Needs N of at least 2. The first row is organization 2's, the second says organization 3:

```bash
{ sed -n 1p "$HOME/m18-drill/designs-org2.ndjson"; sed -n 2p "$HOME/m18-drill/designs-edited-as-3.ndjson"; } > "$HOME/m18-drill/designs-mixed.ndjson"
(cd packages/persistence && ./node_modules/.bin/tsx ./restore-designs-from-backup.mts "$HOME/m18-drill/designs-mixed.ndjson" 2; echo "exit status $?")
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts counts'
```

Expect `Refused the whole file, nothing was written: 1 of 2 rows do not belong to organization 2 (lines 2)`, a non-zero
exit status and the counts unchanged: the valid first row is not written either.

### D8. Clean up the local files, and leave the database

```bash
rm -rf "$HOME/m18-drill" packages/persistence/restore-designs-from-backup.mts packages/persistence/drill-export-designs.mts packages/persistence/drill-counts.mts
git status --short packages/persistence | grep -E "\.mts$" || echo "no script left in the tree"
```

The database `lemn_conf_m18_drill` stays: it is add-only, the owner keeps or removes it, and W7-5 (C6) runs against it
next. Quote D2 to D7's output, and the three counts tables, in the W7 close report; do not quote any row's content.

## Drill: the per-organization restore of presets into `lemn_conf_m18_drill` (M18 W7 B2, owner-run; written 2026-12-14, NOT RUN)

**Nothing in this section has been executed.** It closes criterion C5.4 of the W7 plan, the presets' half of the drill
above, and uses the same wrapper, the same database and the same conventions: read *Drill: the per-organization restore
into `lemn_conf_m18_drill`* first, including its stated deviation (the export is produced locally from the code the cron
runs, not downloaded from Blob). Run every command from the repository root, in one terminal session.

**The scripts changed in M18 W8b** (each tenant statement now runs in one transaction behind the row-level-security context, and the counts script checks its role first), so ADR 0013's re-drill is owed again. The owner owes it at M18's close, as this section already says.

**Re-drilled 2026-12-23** into the fresh database `lemn_conf_m18_drill2`, migrated to `0055` (ADR 0013, note of that date).

**What it proves.** Organization 2's presets, exported through the production row source under organization 2's context,
are refused whole when the file says another organization (every row edited, or a single row edited among valid ones),
write nothing when refused, and restore into the drill database as organization 2 and nobody else's.

**Preconditions.** The designs drill (D1 to D8) has run, or at least `lemn_conf_m18_drill` is migrated to `0047` (D3). The
source is `lemn_conf_m18_dev`, read as its application role (`"$W" dev`, which exports that database's `DATABASE_URL`),
migrated to `0047` and seeded on 2026-12-14 with three published presets of organization 2, recorded through the
production preset repository. **`lemn_conf_m18_test` is not the source: it held no preset** (its suites make and delete
their own). P2 refuses an empty source, so the drill cannot pass over an empty table. The restore needs **N of at least 2**
for P5. The application role needs `SELECT` on `presets` on that database; a `42501` at P2 means the grant is missing and
**no grant is applied from this runbook** (stop and report).

### P1. Set the wrapper and save the three scripts

The restore script is the one in *Restoring the `presets` table*, extracted from this file so that nothing is retyped.
`drill-counts.mts` is the designs drill's, extended with the two presets modes.

```ts
// drill-export-presets.mts
// Usage: DATABASE_URL=<application role of the source database> tsx drill-export-presets.mts <organization id> <output file>
// Reads one organization's presets through the production row source and the job executor (the code the nightly export
// runs), and writes them the way `backup-presets.ts` does: one JSON object per line, newline-terminated.
import { writeFileSync } from "node:fs";

import { openJobScopedExecutor } from "./src/job-scoped-executor.js";
import { parseOrganizationId } from "./src/organization-directory.js";
import { createNeonPresetRowSource } from "./src/preset-row-source.js";

// The nightly export's page size, so the drill walks pages the way the job does.
const PAGE_SIZE = 5;
const OWNER_ONLY_FILE = 0o600;

/** A refusal the script itself raises; its text is fixed and safe to print. */
class DrillRefusal extends Error {}

async function main(): Promise<void> {
  const [organizationText, outputPath] = process.argv.slice(2);
  if (!organizationText || !outputPath) {
    throw new DrillRefusal("Usage: tsx drill-export-presets.mts <organization-id> <output-file>");
  }

  const source = createNeonPresetRowSource(openJobScopedExecutor(parseOrganizationId(Number(organizationText))));
  const lines: string[] = [];
  let afterId: string | undefined;
  for (;;) {
    const page = await source.fetchPresetPage(
      afterId === undefined ? { pageSize: PAGE_SIZE } : { afterId, pageSize: PAGE_SIZE },
    );
    lines.push(...page.map((row) => `${JSON.stringify(row)}\n`));
    if (page.length < PAGE_SIZE) break;
    afterId = page.at(-1)?.id;
  }

  // A drill over an empty source proves nothing: the counts below would all be 0 and equal.
  if (lines.length === 0) throw new DrillRefusal(`Organization ${organizationText} has no presets in the source: nothing to drill.`);

  writeFileSync(outputPath, lines.join(""), { mode: OWNER_ONLY_FILE });
  console.log(`Exported ${String(lines.length)} presets of organization ${organizationText}.`);
}

// Only the script's own refusals print their text: a driver failure can carry connection or row text (ADR 0146).
await main().catch((failure: unknown) => {
  console.error(failure instanceof DrillRefusal ? failure.message : `Failed: ${failure instanceof Error ? failure.name : "error"}`);
  process.exitCode = 1;
});
```

```bash
W=/private/tmp/claude-501/s/867538150314/scratchpad/withm18.sh
test -x "$W" && echo "wrapper found" || echo "wrapper missing: stop and ask the coordinator"

mkdir -p "$HOME/m18-drill" && chmod 700 "$HOME/m18-drill"

python3 - <<'PY'
import pathlib, re
markdown = pathlib.Path("docs/runbooks/design-db-restore.md").read_text()
for first_line, target in [
    ("// restore-presets-from-backup.mts", "restore-presets-from-backup.mts"),
    ("// drill-export-presets.mts", "drill-export-presets.mts"),
    ("// drill-counts.mts", "drill-counts.mts"),
]:
    block = re.search(r"```ts\n(" + re.escape(first_line) + r".*?)```\n", markdown, re.S).group(1)
    pathlib.Path("packages/persistence", target).write_text(block)
PY
```

### P2. Export organization 2's presets from the source

```bash
"$W" dev sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-export-presets.mts 2 "$HOME/m18-drill/presets-org2.ndjson"'
```

Expect `Exported N presets of organization 2.` with **N greater than 0**, and **write N down**: it is the figure everything
below is compared with. If the script refuses with `has no presets in the source`, **stop and report**: the drill proves
nothing over an empty table. The file holds preset documents and images: keep it under `$HOME/m18-drill/` and quote
counts only. Check the stamp took (every row names organization 2, as text):

```bash
grep -c '"organization_id":"2"' "$HOME/m18-drill/presets-org2.ndjson"
```

Expect N.

### P3. Confirm the table exists in the drill database, and note what it holds before anything is restored

```bash
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts presets-table'
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts presets-counts'
```

Expect `presets_table_exists` `true`, and write down the counts: **the baseline B**, the per-organization table and the
`presets_in_total` figure. A freshly migrated drill database holds none (an empty first table, `presets_in_total` 0).
Every count after this is compared with B.

### P4. The first refused file: every row edited to another organization

Make a copy of the file in which every row says organization 3, check that the edit took, and restore it with organization
2 named. The restore must refuse before it connects, so it needs no database at all:

```bash
sed 's/"organization_id":"2"/"organization_id":"3"/' "$HOME/m18-drill/presets-org2.ndjson" > "$HOME/m18-drill/presets-edited-as-3.ndjson"
grep -c '"organization_id":"3"' "$HOME/m18-drill/presets-edited-as-3.ndjson"
(cd packages/persistence && ./node_modules/.bin/tsx ./restore-presets-from-backup.mts "$HOME/m18-drill/presets-edited-as-3.ndjson" 2; echo "exit status $?")
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts presets-counts'
```

Expect the `grep` count equal to N; then `Refused the whole file, nothing was written: N of N rows do not belong to
organization 2 (lines 1, 2, …)` and a non-zero exit status. That printed line is the evidence, not the exit status alone:
this restore runs without the wrapper, so any other message (for example one about `RESTORE_DATABASE_URL`) means the file
check let the file through, and the step has failed. Then the counts **identical to B**: zero rows written.

### P5. The second refused file: one row edited among valid ones

Needs N of at least 2. The first row is organization 2's, the second says organization 3:

```bash
{ sed -n 1p "$HOME/m18-drill/presets-org2.ndjson"; sed -n 2p "$HOME/m18-drill/presets-edited-as-3.ndjson"; } > "$HOME/m18-drill/presets-mixed.ndjson"
(cd packages/persistence && ./node_modules/.bin/tsx ./restore-presets-from-backup.mts "$HOME/m18-drill/presets-mixed.ndjson" 2; echo "exit status $?")
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts presets-counts'
```

Expect `Refused the whole file, nothing was written: 1 of 2 rows do not belong to organization 2 (lines 2)`, a non-zero
exit status and the counts identical to B: the valid first row is not written either.

### P6. Restore as organization 2

```bash
"$W" drill sh -c 'cd packages/persistence && RESTORE_DATABASE_URL="$MIGRATION_DATABASE_URL" ./node_modules/.bin/tsx ./restore-presets-from-backup.mts "$HOME/m18-drill/presets-org2.ndjson" 2'
```

Expect `Restored R rows into organization 2, restored unplaced U, already present 0, skipped 0.` with **R plus U equal to
N**. `U` is the number of presets restored without a place because another preset in the target already held their
position (it should be 0 into an empty table, and each such preset is logged by id).

### P7. Count, per organization (C5.4)

```bash
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts presets-counts'
```

Expect the first result to hold exactly one line more than B's, organization 2 with `presets` equal to N (an organization
with no row does not appear, so **every other organization's count is 0**), and the second to read `presets_in_total` equal
to B's total plus N, so that the first cannot be true by listing too little. Quote the whole output. Then run the restore
a second time, which must change nothing:

```bash
"$W" drill sh -c 'cd packages/persistence && RESTORE_DATABASE_URL="$MIGRATION_DATABASE_URL" ./node_modules/.bin/tsx ./restore-presets-from-backup.mts "$HOME/m18-drill/presets-org2.ndjson" 2'
"$W" drill sh -c 'cd packages/persistence && ./node_modules/.bin/tsx ./drill-counts.mts presets-counts'
```

Expect `Restored 0 rows into organization 2, restored unplaced 0, already present N, skipped 0.` and the counts unchanged.
(Presets that were restored unplaced are already present too; their count is still N.)

### P8. Clean up the local files, and leave the database

```bash
rm -rf "$HOME/m18-drill" packages/persistence/restore-presets-from-backup.mts packages/persistence/drill-export-presets.mts packages/persistence/drill-counts.mts
git status --short packages/persistence | grep -E "\.mts$" || echo "no script left in the tree"
```

The database `lemn_conf_m18_drill` stays: it is add-only, and the owner keeps or removes it. Quote P2 to P7's output, and the
counts tables, in the W7 close report; do not quote any row's content.

## Drill record — Path 2 executed 2026-08-25

The milestone requires this procedure to be **executed once and verified against a throwaway
target** before M2 Wave 2B closes (`docs/milestones/M2-void-engine.md`, "Security and backups"). A
procedure that has only been written down is an assumption, not a backup.

**Executed 2026-08-25. Result: the restore works; the runbook did not.** Full account in ADR 0013.

What was done: two throwaway databases (`lemn_conf_drill_src`, `lemn_conf_drill_tgt`) on the
standalone Neon project; a real 25-placement design written into the source through
`NeonConfigurationRepository`; exported through `createNeonDesignRowSource` — the same read the cron
uses — to a 3,263-byte ndjson; restored into the target with the script above; verified by loading
through the repository and comparing canonical serialisations.

Outcome: **`Restored 1 rows, skipped 0`**, 25 placements, canonical serialisation **identical**,
10 columns re-derived from the restored document alone.

Five defects were found, four of which would have stopped an operator following these instructions
during a real incident. All are fixed; each is described at the step it affected. The one that
matters most: `pnpm run migrate` exited 0 without migrating anything, because its CLI guard compared
a percent-encoded `import.meta.url` against a plain `process.argv[1]` — so it silently did nothing
for anyone whose checkout path contains a space.

**Still to drill:** Path 1 (Neon PITR) has not been exercised, and Path 2 has not been run against
an export downloaded from Blob — the drill built its export locally from the same code the cron
runs, because the Blob token is Production-scoped. Re-run Path 2 from a real downloaded export once
M3 wires the write path and production holds a design worth losing.

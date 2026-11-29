-- M13 wave W1a. ADR 0186 decisions 1 to 3 (owner ruling O-L3-5): the position the administrator gives a preset, which is
-- the order Step 1 shows presets in. `sort_position` is a whole number from 1, or null. Null means "never placed": a preset
-- saved later has no position and sorts after every positioned one, newest first, so the order is
-- `sort_position asc nulls last, created_at desc, id` (`PRESET_ORDER_SQL`, `preset-statements.ts`).
--
-- Every preset written before this migration has a null position, and **nothing here backfills one**: the order Step 1
-- showed before (newest first) is unchanged until the administrator places a preset, and a backfill would be an update the
-- unattended screen refuses. A restore from an export taken before this migration reads the same way: no `sort_position`
-- in the row is a null (`design-db-restore.md`).
--
-- The column is added bare. An inline `check` on an added column is refused by `migration-safety.ts`, so the check is its
-- own guarded DO block, `0003`'s and `0015`'s shape: `presets_sort_position_is_positive` admits null and any integer
-- above 0. Postgres has no `add constraint if not exists`, and a migration must be re-runnable.
--
-- The index is **unique and partial**: no two presets share a position, and a null is never compared. A unique index
-- cannot be deferred, so a renumber that moves several presets at once would collide part-way through. Every renumber is
-- therefore two passes inside one batch: first each new position plus 1000, then 1000 subtracted from every position above
-- 1000. The library is bounded at 200 live presets and the staff list at 250 rows, so 1001 to 1250 never meets 1 to 250.
--
-- The grant is the owner's separate step, after this migration and before the code that names the column:
--
--   GRANT UPDATE (status, sort_position) ON TABLE public.presets TO app_designs;
--
-- Column by column, and nothing else: no `UPDATE` of `id`, `created_at`, `shape`, `wall_a_mm`, `wall_b_mm`, `wall_c_mm` or
-- `height_mm`; no `INSERT` of `status` or `sort_position` (a preset is born published and unplaced, so a leaked credential
-- cannot insert a row already hidden or already first); no `DELETE`, no `TRUNCATE`, no `ALL`, no `WITH GRANT OPTION`, and
-- nothing to PUBLIC. `application-role-privileges.test.ts` asserts the exact set.
--
-- **APPLY THIS, THEN THE GRANT, BEFORE THE CODE THAT ORDERS BY THE COLUMN RUNS.** Step 1's listing names `sort_position`, so
-- against a database without it every Step 1 listing fails (and fails open to composition, as for any preset read error).
-- Applying this first is harmless in the other direction: the column, the check and the index are all additive and the
-- code that came before never names them.
--
-- **Presets are in the nightly presets export** (`backups/presets/`), which carries this column from this wave on.
--
-- Check the target database's ledger reads 1-30 before running, and 1-31 after (ADR 0020: verify by reading the schema,
-- never by this command's exit status).
--
-- **Once this file has been applied anywhere, its bytes are frozen, comments included.** The ledger records a
-- checksum over the whole file, so editing even a line of this header makes every later run refuse with
-- `MigrationChecksumMismatchError` against every database that already ran it. The fix is a new migration, never an
-- edit to this file and never relabelling the ledger.
alter table presets add column if not exists sort_position integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'presets_sort_position_is_positive'
      and conrelid = 'presets'::regclass
  ) then
    alter table presets add constraint presets_sort_position_is_positive
      check (sort_position is null or sort_position > 0);
  end if;
end $$;

create unique index if not exists presets_sort_position_unique
  on presets (sort_position) where sort_position is not null;

-- M14 wave W2. Plan `docs/milestones/M14-translations-management.md` section 8 (W2), ADR 0188 (D2, R4, S1, S9): the
-- translation draft, the changes awaiting „Publică". There is exactly one draft, so the table is a **seeded singleton** in
-- `0024`'s pattern: `singleton` is the primary key, is checked to be true, and the one row is inserted below. The application
-- never inserts into it; it only updates the row, which is why the grant below has no `INSERT`.
--
-- `revision` is the draft's compare-and-set: a write names the revision it read and moves it by one only while that is still
-- the stored one, so a stale writer changes nothing. It starts at 0 and only ever grows, and a publish and a restore move it
-- too. It is opaque to the application, which compares it for equality and never does arithmetic on it above SQL.
--
-- `changes` is the JSON object of the pending changes, `{ texts: { <locale>: { <key>: { kind, text?, base?, by, at } } },
-- reviews: { <key>: … } }`, each change holding its author and time because the publish dialog shows who made it. It is seeded
-- `{}`, which is a draft with no change. `base_sequence_number` is the version the draft last started from (a publish sets it
-- to the version it just inserted, a restore to the newest it showed); it is null until the first of those. `updated_at` is
-- `now()` by default and is set again by the code with the literal `now()`; `updated_by_account_id` is the staff member whose
-- live session wrote it last, in the shape of `accounts.id`, with no foreign key (`0015`'s precedent).
--
-- `changes` is bounded to 4 MiB of `jsonb` text (4194304 bytes), `0011`'s ceiling for a stored document and for its reason:
-- far above any draft the product writes and above what `jsonb` adds in spaces to the application's own, lower limit (2 MiB of
-- compact JSON, checked before any statement), so no credential can make a row that the panel must then load. The ceiling
-- must be in the first apply; it cannot be added later to a row that already holds more.
--
-- The row is seeded with `insert … on conflict do nothing`, so a re-run changes no data and never resets a draft that already
-- holds changes. The unattended screen recognises that shape.
--
-- The grant is the owner's separate step:
--
--   GRANT SELECT ON TABLE public.translation_draft TO app_designs;
--   GRANT UPDATE (revision, changes, base_sequence_number, updated_at, updated_by_account_id) ON TABLE public.translation_draft TO app_designs;
--
-- No INSERT, no DELETE, no TRUNCATE, no ALL, no WITH GRANT OPTION, nothing to PUBLIC, and no UPDATE of `singleton`.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** Do not use `.github/workflows/deploy.yml` for it.
--
-- Check the target database's ledger reads 1-34 before running, and 1-35 after (ADR 0020: verify by reading the schema, never
-- by this command's exit status).
--
-- **Once this file has been applied anywhere, its bytes are frozen, comments included.** The ledger records a checksum over
-- the whole file, so editing even a line of this header makes every later run refuse with `MigrationChecksumMismatchError`
-- against every database that already ran it. The fix is a new migration, never an edit to this file and never relabelling
-- the ledger.
create table if not exists translation_draft (
  singleton boolean primary key default true
    constraint translation_draft_is_one_row check (singleton),
  revision bigint not null
    constraint translation_draft_revision_is_not_negative check (revision >= 0),
  changes jsonb not null
    constraint translation_draft_changes_is_an_object check (jsonb_typeof(changes) = 'object')
    constraint translation_draft_changes_size check (octet_length(changes::text) <= 4194304),
  base_sequence_number bigint
    constraint translation_draft_base_sequence_number_is_positive check (base_sequence_number > 0),
  updated_at timestamptz not null default now(),
  updated_by_account_id text
    constraint translation_draft_updated_by_account_id_shape check (updated_by_account_id ~ '^[A-Za-z0-9_-]{21}$')
);

insert into translation_draft (singleton, revision, changes) values (true, 0, '{}') on conflict do nothing;

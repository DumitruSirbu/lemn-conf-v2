-- M14 wave W2. Plan `docs/milestones/M14-translations-management.md` section 8 (W2), ADR 0188 (D2, R4 and the security read
-- of 2026-11-30: S1, S4, S5, S9, N4): where the published translations are kept, one row per version, append-only.
--
-- A version is the **complete** overlay in effect when it was published, never the delta of one publish: `texts` is
-- `{ <locale>: { <key>: { text, base } } }` and `reviews` is `{ <key>: { ro, ru } }`, stored whole and never edited. The
-- newest `sequence_number` is the live version; there is no `state` column and no pointer. A publish inserts the next number
-- only when the one it was shown is still the newest, so of two publishes racing at one number the second meets the
-- uniqueness constraint below and is refused (`changed-meanwhile`). A restore or a correction is a new version, never an
-- edit of an old one: the application role has no `UPDATE`, no `DELETE` and no `TRUNCATE` on this table.
--
-- **Version 1 is seeded by this file, empty** (`{}` and `{}`, `change_count` 0, no publisher): "version 1" is the files of
-- the running deploy, so restoring it puts every text back to the files. The seed is `insert … on conflict do nothing`, so a
-- re-run changes no data. It is the one row without a publisher, and the check below allows a null publisher at sequence 1
-- alone. Its id is the constant `TRANSLATION_VERSION_ONE_ID` in `packages/persistence/src/translation-store.ts`.
--
-- `id` is an opaque 21-character shape made by the application. `published_by_account_id` has the shape of `accounts.id` and
-- **no foreign key, on purpose** (`0015`'s precedent): a version must not block a later erasure of an account.
--
-- **Sizes.** `texts` and `reviews` are each bounded to 4 MiB of `jsonb` text (4194304 bytes), `0023`'s ceiling and its
-- reason: far above what the product writes and above what `jsonb` adds in spaces to the application's own, lower limit (2
-- MiB of compact JSON, checked before any statement), so no credential can make a row that every page must then load. The
-- ceiling must be in the first apply; it cannot be added to a table that holds versions.
--
-- **Upper bound on `sequence_number` (security note N4): 1000000.** The bound keeps `max + 1` far inside what a `bigint` and a
-- JavaScript number hold, so a forged row cannot make the next publish overflow. It is 11 years of the publish bucket's
-- ceiling (10 an hour). Residual: a forged row AT the bound blocks every later append; recovery then needs the owner
-- credential to remove that row.
--
-- `published_at` is `now()` by default and is **not in the grant**, so a leaked credential cannot back-date a version.
--
-- **Accepted residual, stated plainly.** The application credential holds `INSERT` on this table, so whoever holds it can
-- insert a newest version and the texts go live with no `translation-published` audit row: the audit row is written by the
-- application's own publish and not by the table. What detects it is the cross-check: every version after the first has a
-- `translation-published` row in `staff_audit_events` whose `sequenceNumber` is its own and whose `changeCount` equals its
-- `change_count`. The nightly export runs it (S5); the runbook names the owner's recovery (S4).
--
-- The grant is the owner's separate step:
--
--   GRANT SELECT ON TABLE public.translation_versions TO app_designs;
--   GRANT INSERT (id, sequence_number, texts, reviews, change_count, published_by_account_id) ON TABLE public.translation_versions TO app_designs;
--
-- No UPDATE, no DELETE, no TRUNCATE, no ALL, no WITH GRANT OPTION, nothing to PUBLIC, and no INSERT on `published_at`.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** Do not use `.github/workflows/deploy.yml` for it:
-- it migrates and deploys in one run and has no grant step.
--
-- Check the target database's ledger reads 1-33 before running, and 1-34 after (ADR 0020: verify by reading the schema, never
-- by this command's exit status).
--
-- **Once this file has been applied anywhere, its bytes are frozen, comments included.** The ledger records a checksum over
-- the whole file, so editing even a line of this header makes every later run refuse with `MigrationChecksumMismatchError`
-- against every database that already ran it. The fix is a new migration, never an edit to this file and never relabelling
-- the ledger.
create table if not exists translation_versions (
  id text primary key
    constraint translation_versions_id_shape check (id ~ '^[A-Za-z0-9_-]{21}$'),
  sequence_number bigint not null
    constraint translation_versions_sequence_number_is_positive check (sequence_number > 0)
    constraint translation_versions_sequence_number_upper_bound check (sequence_number <= 1000000)
    constraint translation_versions_sequence_number_is_unique unique,
  texts jsonb not null
    constraint translation_versions_texts_is_an_object check (jsonb_typeof(texts) = 'object')
    constraint translation_versions_texts_size check (octet_length(texts::text) <= 4194304),
  reviews jsonb not null
    constraint translation_versions_reviews_is_an_object check (jsonb_typeof(reviews) = 'object')
    constraint translation_versions_reviews_size check (octet_length(reviews::text) <= 4194304),
  change_count integer not null
    constraint translation_versions_change_count_is_a_count check (change_count >= 0),
  published_at timestamptz not null default now(),
  published_by_account_id text
    constraint translation_versions_published_by_account_id_shape check (published_by_account_id ~ '^[A-Za-z0-9_-]{21}$'),
  constraint translation_versions_publisher_is_set_after_version_1
    check (published_by_account_id is not null or sequence_number = 1)
);

insert into translation_versions (id, sequence_number, texts, reviews, change_count, published_by_account_id) values ('translationVersion001', 1, '{}', '{}', 0, null) on conflict do nothing;

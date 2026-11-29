-- Which preset a server-made working copy was made to edit: `design_id -> preset_id`. A design with no row here never offers
-- "Actualizează presetul". `design_id` is the key, so a design has one preset; `created_by_account_id` is the live session's
-- account, taken in SQL. Each id is checked to the 21-character shape of `presets.id` and `accounts.id`.
-- There is no foreign key, on purpose: a binding outlives a hard-deleted preset or a removed design, so readers join
-- `presets`. ADR 0186 d2, d7. The grant is the owner's separate step:
--
--   GRANT SELECT, INSERT (design_id, preset_id, created_by_account_id) ON TABLE public.preset_working_copies TO app_designs;
--
-- Never granted: UPDATE, DELETE, TRUNCATE, INSERT of `created_at`, ALL, WITH GRANT OPTION, or anything to PUBLIC.
create table if not exists preset_working_copies (
  design_id text primary key
    constraint preset_working_copies_design_id_shape check (design_id ~ '^[A-Za-z0-9_-]{21}$'),
  preset_id text not null
    constraint preset_working_copies_preset_id_shape check (preset_id ~ '^[A-Za-z0-9_-]{21}$'),
  created_by_account_id text not null
    constraint preset_working_copies_created_by_account_id_shape check (created_by_account_id ~ '^[A-Za-z0-9_-]{21}$'),
  created_at timestamptz not null default now()
);

-- `content_revision` is the stale-edit check: a whole number from 1, one more each time a preset's content is replaced.
-- A preset written before this migration reads 1, the column's default.
-- `finish` is a copy of the finish the generated name carries (a `Finish`, stored as is), derived from `design_document`,
-- which stays the authority. Null means no finish, and nothing here backfills it. Its check bounds the text to one small
-- object; whether the value is a finish is the application's reading (`FinishSchema`).
-- Each check is its own guarded DO block: an inline `check` on an added column is refused by `migration-safety.ts`, and
-- Postgres has no `add constraint if not exists`. The grant is the owner's separate step (see ADR 0186 d2):
--
--   GRANT UPDATE (design_document, schema_version, typed_name, thumbnail, thumbnail_type, content_revision, finish) ON TABLE public.presets TO app_designs;
--   GRANT INSERT (finish) ON TABLE public.presets TO app_designs;
--
-- Never granted: UPDATE of `id`, `created_at` or a room column; INSERT of `content_revision`; DELETE, TRUNCATE, ALL,
-- WITH GRANT OPTION, or anything to PUBLIC.
alter table presets add column if not exists content_revision integer not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'presets_content_revision_is_positive'
      and conrelid = 'presets'::regclass
  ) then
    alter table presets add constraint presets_content_revision_is_positive
      check (content_revision > 0);
  end if;
end $$;

alter table presets add column if not exists finish jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'presets_finish_is_a_small_object'
      and conrelid = 'presets'::regclass
  ) then
    alter table presets add constraint presets_finish_is_a_small_object
      check (finish is null or finish::text ~ '^[{][^{}]{1,200}[}]$');
  end if;
end $$;

-- M18 wave W8a, ADR 0197 decision 10. Contract step of the presets and translations keys: the global sort-position index goes,
-- the translation versions' global sequence-number key goes and their primary key becomes `(organization_id, id)`, and the
-- translation draft trades its singleton primary key for the one over `organization_id`. All three promotions use the unique
-- indexes 0047 prepared and keep their names. The presets' per-organization sort key stays a partial unique index, which cannot
-- become a primary key, and no statement uses the sort position as a conflict target. The draft's `singleton` column stays with
-- its default and its check, and is made `not null` explicitly because a check passes a null.
-- Attended (ADR 0096 decision 5): the unattended screen refuses it, and it is applied only by the migration runner, in the one
-- invocation that applies 0048 to 0053 together. Every statement is re-runnable: a drop is `if exists`, and a promotion is guarded
-- on the constraint's name and its table. Frozen once applied anywhere, comments included.
drop index if exists presets_sort_position_unique;
alter table translation_versions drop constraint if exists translation_versions_sequence_number_is_unique;
alter table translation_versions drop constraint if exists translation_versions_pkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'translation_versions_organization_id_unique'
                 and conrelid = 'translation_versions'::regclass) then
    alter table translation_versions add primary key using index translation_versions_organization_id_unique;
  end if;
end $$;
alter table translation_draft drop constraint if exists translation_draft_pkey;
alter table translation_draft alter column singleton set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'translation_draft_organization_unique'
                 and conrelid = 'translation_draft'::regclass) then
    alter table translation_draft add primary key using index translation_draft_organization_unique;
  end if;
end $$;

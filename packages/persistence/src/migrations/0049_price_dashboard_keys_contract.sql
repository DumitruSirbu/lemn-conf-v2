-- M18 wave W8a, ADR 0197 decision 10. Contract step of the price and dashboard keys: each of the three singleton tables (the
-- price-book draft, the catalogue-availability head and the kitchen defaults) trades its singleton primary key for the primary key
-- over `organization_id` that 0046 prepared as a unique index, the price-book versions' global sequence-number key goes, and the
-- availability changes' primary key on `revision` becomes `(organization_id, revision)`. The `singleton` column stays with its
-- default and its check, and is made `not null` explicitly because a check passes a null, so the column's meaning does not depend
-- on what dropping the primary key does to it. Each new primary key keeps its index's name, because a promotion names the
-- constraint after the index it uses. `price_book_versions_organization_sequence_number_unique` stays a unique index.
-- Attended (ADR 0096 decision 5): the unattended screen refuses it, and it is applied only by the migration runner, in the one
-- invocation that applies 0048 to 0053 together. Every statement is re-runnable: a drop is `if exists`, and a promotion is guarded
-- on the constraint's name and its table. Frozen once applied anywhere, comments included.
alter table price_book_draft drop constraint if exists price_book_draft_pkey;
alter table price_book_draft alter column singleton set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'price_book_draft_organization_unique'
                 and conrelid = 'price_book_draft'::regclass) then
    alter table price_book_draft add primary key using index price_book_draft_organization_unique;
  end if;
end $$;
alter table catalogue_availability_head drop constraint if exists catalogue_availability_head_pkey;
alter table catalogue_availability_head alter column singleton set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'catalogue_availability_head_organization_unique'
                 and conrelid = 'catalogue_availability_head'::regclass) then
    alter table catalogue_availability_head add primary key using index catalogue_availability_head_organization_unique;
  end if;
end $$;
alter table kitchen_defaults drop constraint if exists kitchen_defaults_pkey;
alter table kitchen_defaults alter column singleton set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'kitchen_defaults_organization_unique'
                 and conrelid = 'kitchen_defaults'::regclass) then
    alter table kitchen_defaults add primary key using index kitchen_defaults_organization_unique;
  end if;
end $$;
alter table price_book_versions drop constraint if exists price_book_versions_sequence_number_is_unique;
alter table catalogue_availability_changes drop constraint if exists catalogue_availability_changes_pkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'catalogue_availability_changes_organization_revision_unique'
                 and conrelid = 'catalogue_availability_changes'::regclass) then
    alter table catalogue_availability_changes add primary key using index catalogue_availability_changes_organization_revision_unique;
  end if;
end $$;

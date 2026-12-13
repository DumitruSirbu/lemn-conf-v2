-- M18 wave W1, ADR 0197 decisions 1, 3 and 11. Adds `organization_id bigint not null default 2` to the price dashboard tables: the default assigns every
-- existing row to Lemnaria (organization 2) without a rewrite, which is the backfill. Column only: the foreign key to `organizations` is
-- attended and lands later in the milestone, and `0055` drops the default and puts none in its place. No grant changes: an insert that
-- omits the column takes the default. Frozen once applied anywhere, comments included.
alter table price_book_versions add column if not exists organization_id bigint not null default 2;
alter table price_book_draft add column if not exists organization_id bigint not null default 2;
alter table catalogue_availability_head add column if not exists organization_id bigint not null default 2;
alter table catalogue_availability_changes add column if not exists organization_id bigint not null default 2;
alter table kitchen_defaults add column if not exists organization_id bigint not null default 2;

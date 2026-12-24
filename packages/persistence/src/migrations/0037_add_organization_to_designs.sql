-- M18 wave W1, ADR 0197 decisions 1, 3 and 11. Adds `organization_id bigint not null default 2` to the design tables: the default assigns every
-- existing row to Lemnaria (organization 2) without a rewrite, which is the backfill. Column only: the foreign key to `organizations` is
-- attended and lands later in the milestone, and `0055` drops the default and puts none in its place. No grant changes: an insert that
-- omits the column takes the default. Frozen once applied anywhere, comments included.
alter table designs add column if not exists organization_id bigint not null default 2;
alter table design_share_links add column if not exists organization_id bigint not null default 2;
alter table design_thumbnails add column if not exists organization_id bigint not null default 2;
alter table design_notes add column if not exists organization_id bigint not null default 2;
alter table design_request_states add column if not exists organization_id bigint not null default 2;
alter table design_staff_seen add column if not exists organization_id bigint not null default 2;
alter table design_price_notices add column if not exists organization_id bigint not null default 2;

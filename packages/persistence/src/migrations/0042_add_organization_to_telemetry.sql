-- M18 wave W1, ADR 0197 decisions 9 and 11. Adds `organization_id bigint not null default 2` to the three telemetry tables, which are tenant
-- tables since the owner's ruling that each organization pays its own limits: each organization gets its own CSP ring and cursor. The
-- ring's key and the cursor's become per organization by a unique index beside the old key (`create unique index`, so the later contract
-- can promote it to a primary key); the old keys stay. `rate_limit_counters` gets no index: its bucket key is per organization by digest.
-- Column only: the foreign key is attended and lands later, and `0055` drops the default. Frozen once applied anywhere, comments included.
alter table rate_limit_counters add column if not exists organization_id bigint not null default 2;
alter table csp_reports add column if not exists organization_id bigint not null default 2;
alter table csp_report_cursor add column if not exists organization_id bigint not null default 2;
create unique index if not exists csp_reports_organization_slot_unique on csp_reports (organization_id, slot);
create unique index if not exists csp_report_cursor_organization_unique on csp_report_cursor (organization_id);

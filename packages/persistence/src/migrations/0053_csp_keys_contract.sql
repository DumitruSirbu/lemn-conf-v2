-- M18 wave W8a, ADR 0162 and ADR 0197 decision 10. Contract step of the CSP report keys: the ring's primary key on `slot` becomes
-- `(organization_id, slot)`, so each organization has its own ring of at most 10 000 rows, and the cursor trades its singleton primary key
-- for the one over `organization_id`, so each organization has its own cursor. Both promotions use the unique indexes 0042 prepared and
-- keep their names. The ring's two checks on `slot` stay. The cursor's `singleton` column stays with its default and its check, and is
-- made `not null` explicitly because a check passes a null.
-- Attended (ADR 0096 decision 5): the unattended screen refuses it, and it is applied only by the migration runner, in the one
-- invocation that applies 0048 to 0053 together. Pre-M18 code does not tolerate it: it relies on the keys this file drops. Every
-- statement is re-runnable: a drop is `if exists`, and a promotion is guarded on the constraint's name and its table.
-- Frozen once applied anywhere, comments included.
alter table csp_reports drop constraint if exists csp_reports_pkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'csp_reports_organization_slot_unique'
                 and conrelid = 'csp_reports'::regclass) then
    alter table csp_reports add primary key using index csp_reports_organization_slot_unique;
  end if;
end $$;
alter table csp_report_cursor drop constraint if exists csp_report_cursor_pkey;
alter table csp_report_cursor alter column singleton set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'csp_report_cursor_organization_unique'
                 and conrelid = 'csp_report_cursor'::regclass) then
    alter table csp_report_cursor add primary key using index csp_report_cursor_organization_unique;
  end if;
end $$;

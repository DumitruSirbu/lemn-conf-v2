-- Remediation for the pre-flight of migrations 0048 to 0053 on lemn_conf_m18_test (M18 wave W8a, plan section 6 *Orphans of removed
-- test organizations*, W8a-9). NOT RUN. Written, and dry-run only in a rolled-back scratch schema, by the rehearsal test; it needs the
-- owner's explicit yes (Q6 ruling, 2026-12-14) before anyone runs it, as the owner, on lemn_conf_m18_test.
--
-- What the pre-flight read on lemn_conf_m18_test on 2026-12-14 (statement 2, the only rows that were not 0; statement 1 had no row that
-- was not as expected). Each is a row whose organization_id has no row in organizations: the rows of test organizations that were
-- removed before their rows, which no foreign key refused until 0051 exists.
--     designs                  18   (designs_organization_id_fkey)
--     design_thumbnails        10   (design_thumbnails_organization_id_fkey)
--     accounts                  2   (accounts_organization_id_fkey)
--     account_email_tokens      2   (account_email_tokens_organization_id_fkey)
--   The other 29 rows of statement 2, including every composite one, read 0.
--
-- It is bound by count and by predicate, not yet by id. The pre-flight returns counts and not keys, and the dispatch allowed no query
-- on lemn_conf_m18_test beyond the pre-flight's two statements, so the ids were not read. The script therefore aborts, deleting
-- nothing, unless every one of these holds, read inside its own transaction before the first delete:
--   1. exactly 27 tables of the public schema carry organization_id besides organization_domains;
--   2. every table's orphan count equals the count above (0 for the 23 tables not named), so a row planted since is refused;
--   3. every orphan's organization_id is 3 or more (organizations 1 and 2 are never touched, ADR 0151);
--   4. no row of a live organization hangs off an orphan design or an orphan account through a cascading foreign key, so deleting
--      the parent can take nothing beyond the orphans.
-- To bind it to ids as well, the coordinator may authorise one read-only select per table (a select of id or token_hash and
-- organization_id from each of the four tables where the organization has no row), and the ids it returns go into the four
-- delete statements below as "and id in (...)" before the owner is asked.
--
-- After the deletes it reads every table again and aborts unless each orphan count is 0 and each table lost exactly its orphans and
-- nothing else. It prints the table of counts before and after as its last result. If it raises, nothing is kept: run "rollback;" and
-- report the message. It runs in one transaction and the temporary tables are dropped by its last statements.
begin;

create temporary table m18_remediation_counts (
  table_name text primary key,
  expected_orphans bigint not null,
  rows_before bigint,
  orphans_before bigint,
  rows_after bigint,
  orphans_after bigint
);

insert into m18_remediation_counts (table_name, expected_orphans)
select tables.table_name, coalesce(expected.orphans, 0)
from (
  select c.relname::text as table_name
  from pg_class as c
  join pg_attribute as a on a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'organization_domains'
) as tables
left join (
  values ('designs', 18), ('design_thumbnails', 10), ('accounts', 2), ('account_email_tokens', 2)
) as expected(table_name, orphans) on expected.table_name = tables.table_name;

do $$
declare
  scoped record;
begin
  for scoped in select table_name from m18_remediation_counts loop
    execute format(
      'update m18_remediation_counts set
         rows_before = (select count(*) from %1$I),
         orphans_before = (select count(*) from %1$I as t where not exists (select 1 from organizations as o where o.id = t.organization_id))
       where table_name = %2$L',
      scoped.table_name, scoped.table_name);
  end loop;
end $$;

do $$
declare
  table_count integer;
  mismatch text;
  collateral bigint;
  protected_orphans bigint;
begin
  select count(*) into table_count from m18_remediation_counts;
  if table_count <> 27 then
    raise exception 'expected 27 tenant tables with organization_id, found %', table_count;
  end if;

  select string_agg(table_name || ' has ' || orphans_before || ' orphans, expected ' || expected_orphans, '; ')
  into mismatch
  from m18_remediation_counts
  where orphans_before <> expected_orphans;
  if mismatch is not null then
    raise exception 'the orphan counts differ from the pre-flight of 2026-12-14: %', mismatch;
  end if;

  select count(*) into protected_orphans
  from (
    select organization_id from designs union all
    select organization_id from design_thumbnails union all
    select organization_id from accounts union all
    select organization_id from account_email_tokens
  ) as stamped
  where stamped.organization_id < 3
    and not exists (select 1 from organizations as o where o.id = stamped.organization_id);
  if protected_orphans <> 0 then
    raise exception '% orphans carry an organization_id below 3', protected_orphans;
  end if;

  select
    (select count(*) from design_share_links as l
      where exists (select 1 from organizations as o where o.id = l.organization_id)
        and exists (select 1 from designs as d where d.id = l.design_id
                    and not exists (select 1 from organizations as o where o.id = d.organization_id)))
    + (select count(*) from design_thumbnails as l
      where exists (select 1 from organizations as o where o.id = l.organization_id)
        and exists (select 1 from designs as d where d.id = l.design_id
                    and not exists (select 1 from organizations as o where o.id = d.organization_id)))
    + (select count(*) from account_sessions as l
      where exists (select 1 from organizations as o where o.id = l.organization_id)
        and exists (select 1 from accounts as p where p.id = l.account_id
                    and not exists (select 1 from organizations as o where o.id = p.organization_id)))
    + (select count(*) from account_email_tokens as l
      where exists (select 1 from organizations as o where o.id = l.organization_id)
        and exists (select 1 from accounts as p where p.id = l.account_id
                    and not exists (select 1 from organizations as o where o.id = p.organization_id)))
  into collateral;
  if collateral <> 0 then
    raise exception '% rows of live organizations would be deleted with an orphan parent by a cascade', collateral;
  end if;
end $$;

delete from account_email_tokens as t
where not exists (select 1 from organizations as o where o.id = t.organization_id);
delete from design_thumbnails as t
where not exists (select 1 from organizations as o where o.id = t.organization_id);
delete from accounts as t
where not exists (select 1 from organizations as o where o.id = t.organization_id);
delete from designs as t
where not exists (select 1 from organizations as o where o.id = t.organization_id);

do $$
declare
  scoped record;
  wrong text;
begin
  for scoped in select table_name from m18_remediation_counts loop
    execute format(
      'update m18_remediation_counts set
         rows_after = (select count(*) from %1$I),
         orphans_after = (select count(*) from %1$I as t where not exists (select 1 from organizations as o where o.id = t.organization_id))
       where table_name = %2$L',
      scoped.table_name, scoped.table_name);
  end loop;

  select string_agg(table_name, ', ') into wrong
  from m18_remediation_counts
  where orphans_after <> 0 or rows_after <> rows_before - expected_orphans;
  if wrong is not null then
    raise exception 'after the deletes, these tables do not hold exactly their rows less their orphans: %', wrong;
  end if;
end $$;

select table_name, expected_orphans, rows_before, orphans_before, rows_after, orphans_after
from m18_remediation_counts
order by table_name;

drop table m18_remediation_counts;

commit;

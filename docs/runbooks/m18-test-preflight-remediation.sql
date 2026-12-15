-- Remediation for the pre-flight of migrations 0048 to 0053 on lemn_conf_m18_test (M18 wave W8a, plan section 6 *Orphans of removed
-- test organizations*, W8a-9). NOT RUN. Dry-run only, in a rolled-back scratch schema, by the rehearsal test. It needs the owner's
-- explicit yes (Q6 ruling, 2026-12-14) before anyone runs it, as the owner, on lemn_conf_m18_test.
--
-- What the pre-flight read on lemn_conf_m18_test on 2026-12-14 (statement 2, the only rows that were not 0; statement 1 had no row that
-- was not as expected): rows whose organization_id has no row in organizations, left by test organizations removed before their rows.
--     designs                  18   organization 2689   (designs_organization_id_fkey)
--     design_thumbnails        10   organization 2689   (design_thumbnails_organization_id_fkey)
--     accounts                  2   organization 2694   (accounts_organization_id_fkey)
--     account_email_tokens      2   organization 2694   (account_email_tokens_organization_id_fkey)
--   The other 29 rows of statement 2, including every composite one, read 0.
-- The keys below are the ids a read-only select on lemn_conf_m18_test returned, in a transaction that was rolled back (the
-- coordinator, 2026-12-14): the primary key of each row, with its organization_id.
--
-- Each delete names exactly those keys and that organization_id. The script aborts, deleting nothing, unless all of these hold,
-- read inside its own transaction before the first delete:
--   1. exactly 27 tables of the public schema carry organization_id besides organization_domains;
--   2. every listed key exists in its table, with the listed organization_id, and that organization has no row in organizations;
--   3. no unlisted orphan exists: each table's orphan count equals the number of keys listed for it (0 for the 23 tables not named);
--   4. no listed organization_id is below 3 (organizations 1 and 2 are never touched, ADR 0151);
--   5. no row of a live organization hangs off a listed design or account through a cascading foreign key, so deleting a parent can
--      take nothing beyond the listed rows.
-- Children go before parents: tokens before accounts, thumbnails before designs.
--
-- After the deletes it reads every table again and aborts unless each orphan count is 0 and each table lost exactly its listed rows
-- and nothing else. It prints the table of counts before and after as its last result. If it raises, nothing is kept: run "rollback;"
-- and report the message. It runs in one transaction and its temporary tables are dropped by its last statements.
begin;

create temporary table m18_remediation_keys (
  table_name text not null,
  key text not null,
  organization_id bigint not null,
  primary key (table_name, key)
);

insert into m18_remediation_keys (table_name, key, organization_id) values
  ('account_email_tokens', '5d29dbe2e0ca58e74d3e13a601df197b9f8787f169b10cf797e4b3524638e556', 2694),
  ('account_email_tokens', 'a20f906d90db1b04b23e43b3279caa3cb1855a9c75c3957d7ba38ddc4d883446', 2694),
  ('design_thumbnails', '8DjYuXURYIp8udXBPRxZM', 2689),
  ('design_thumbnails', 'EyajFy6HIjUqHKSsgytmH', 2689),
  ('design_thumbnails', 'Nm2_7XU4u3hDIo_YZprd-', 2689),
  ('design_thumbnails', 'RnGe4qtR1Pxe9_mdqmqsl', 2689),
  ('design_thumbnails', 'e3m38top8LvvE_pKTDcdn', 2689),
  ('design_thumbnails', 'ifucASOiJ38uXf_owpU5s', 2689),
  ('design_thumbnails', 'lmgctGXn3hfkAYSrgX2XD', 2689),
  ('design_thumbnails', 'wBspkhtNt3O_GlhN_IMdz', 2689),
  ('design_thumbnails', 'wLqonx7ncc9F43GV3yD1I', 2689),
  ('design_thumbnails', 'wUq_eU34n30jNLOPtSc9S', 2689),
  ('accounts', 'aEKUbnss-E5B1oJ5JkM5t', 2694),
  ('accounts', 'nSoKw7xiBQ_nOgnEYWf4o', 2694),
  ('designs', '5fyWMHm9OFYivU0qFG_dn', 2689),
  ('designs', '6PoEqPEGwrl9mOpUkurFc', 2689),
  ('designs', '8DjYuXURYIp8udXBPRxZM', 2689),
  ('designs', 'C4qU7R0F4_2deiY7QTOKv', 2689),
  ('designs', 'EyajFy6HIjUqHKSsgytmH', 2689),
  ('designs', 'LAjpzaOgk49giqPKfs6Su', 2689),
  ('designs', 'LKfi_b9eL6RZ5lBQL0g2o', 2689),
  ('designs', 'Nm2_7XU4u3hDIo_YZprd-', 2689),
  ('designs', 'RnGe4qtR1Pxe9_mdqmqsl', 2689),
  ('designs', 'aKNOT99X46LJzkni6RqPv', 2689),
  ('designs', 'cgpgIU7pv31sV0m-W3ew9', 2689),
  ('designs', 'e3m38top8LvvE_pKTDcdn', 2689),
  ('designs', 'ifucASOiJ38uXf_owpU5s', 2689),
  ('designs', 'kx_3uB1fTYR3243U5szyx', 2689),
  ('designs', 'lmgctGXn3hfkAYSrgX2XD', 2689),
  ('designs', 'wBspkhtNt3O_GlhN_IMdz', 2689),
  ('designs', 'wLqonx7ncc9F43GV3yD1I', 2689),
  ('designs', 'wUq_eU34n30jNLOPtSc9S', 2689);

create temporary table m18_remediation_counts (
  table_name text primary key,
  expected_orphans bigint not null,
  rows_before bigint,
  orphans_before bigint,
  rows_after bigint,
  orphans_after bigint
);

insert into m18_remediation_counts (table_name, expected_orphans)
select tables.table_name, coalesce(listed.keys, 0)
from (
  select c.relname::text as table_name
  from pg_class as c
  join pg_attribute as a on a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'organization_domains'
) as tables
left join (
  select table_name, count(*) as keys from m18_remediation_keys group by table_name
) as listed on listed.table_name = tables.table_name;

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
  not_listed_orphans text;
  not_orphans text;
  protected_listed bigint;
  collateral bigint;
begin
  select count(*) into table_count from m18_remediation_counts;
  if table_count <> 27 then
    raise exception 'expected 27 tenant tables with organization_id, found %', table_count;
  end if;

  select string_agg(k.table_name || ' ' || k.key, ', ') into not_orphans
  from m18_remediation_keys as k
  where not exists (
    select 1
    from (
      select 'designs' as table_name, id as key, organization_id from designs
      union all select 'design_thumbnails', design_id, organization_id from design_thumbnails
      union all select 'accounts', id, organization_id from accounts
      union all select 'account_email_tokens', token_hash, organization_id from account_email_tokens
    ) as held
    where held.table_name = k.table_name and held.key = k.key and held.organization_id = k.organization_id
      and not exists (select 1 from organizations as o where o.id = held.organization_id)
  );
  if not_orphans is not null then
    raise exception 'listed keys that are missing, stamped differently or no longer orphans: %', not_orphans;
  end if;

  select string_agg(table_name || ' has ' || orphans_before || ' orphans, ' || expected_orphans || ' listed', '; ')
  into not_listed_orphans
  from m18_remediation_counts
  where orphans_before <> expected_orphans;
  if not_listed_orphans is not null then
    raise exception 'unlisted orphans exist: %', not_listed_orphans;
  end if;

  select count(*) into protected_listed from m18_remediation_keys where organization_id < 3;
  if protected_listed <> 0 then
    raise exception '% listed keys carry an organization_id below 3', protected_listed;
  end if;

  select
    (select count(*) from design_share_links as l
      where exists (select 1 from organizations as o where o.id = l.organization_id)
        and l.design_id in (select key from m18_remediation_keys where table_name = 'designs'))
    + (select count(*) from design_thumbnails as l
      where exists (select 1 from organizations as o where o.id = l.organization_id)
        and l.design_id in (select key from m18_remediation_keys where table_name = 'designs'))
    + (select count(*) from account_sessions as l
      where exists (select 1 from organizations as o where o.id = l.organization_id)
        and l.account_id in (select key from m18_remediation_keys where table_name = 'accounts'))
    + (select count(*) from account_email_tokens as l
      where exists (select 1 from organizations as o where o.id = l.organization_id)
        and l.account_id in (select key from m18_remediation_keys where table_name = 'accounts'))
  into collateral;
  if collateral <> 0 then
    raise exception '% rows of live organizations would be deleted with a listed parent by a cascade', collateral;
  end if;
end $$;

delete from account_email_tokens as t using m18_remediation_keys as k
where k.table_name = 'account_email_tokens' and t.token_hash = k.key and t.organization_id = k.organization_id;
delete from design_thumbnails as t using m18_remediation_keys as k
where k.table_name = 'design_thumbnails' and t.design_id = k.key and t.organization_id = k.organization_id;
delete from accounts as t using m18_remediation_keys as k
where k.table_name = 'accounts' and t.id = k.key and t.organization_id = k.organization_id;
delete from designs as t using m18_remediation_keys as k
where k.table_name = 'designs' and t.id = k.key and t.organization_id = k.organization_id;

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
    raise exception 'after the deletes, these tables do not hold exactly their rows less their listed keys: %', wrong;
  end if;
end $$;

select table_name, expected_orphans, rows_before, orphans_before, rows_after, orphans_after
from m18_remediation_counts
order by table_name;

drop table m18_remediation_counts;
drop table m18_remediation_keys;

commit;

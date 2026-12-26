-- M23 wave W1, slice S1. The checks the directory assumes and 0036 left out (backlog 384): a host of `organization_domains`
-- is made of the characters a lookup can match, an organization id is at least 1, and one organization has at most one
-- canonical host (W2b reads "the" canonical host). Each constraint is a guarded `do` block, so a second run changes nothing.
-- Before applying, read on each database that no row breaks a rule; the file fails and rolls back over one that does.
-- Unattended: the screen clears it, so it is not an attended migration. Frozen once applied anywhere, comments included.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'organization_domains_host_alphabet'
      and conrelid = 'organization_domains'::regclass
  ) then
    alter table organization_domains add constraint organization_domains_host_alphabet
      check (host ~ '^[a-z0-9_.-]+$');
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'organizations_id_is_positive'
      and conrelid = 'organizations'::regclass
  ) then
    alter table organizations add constraint organizations_id_is_positive
      check (id >= 1);
  end if;
end $$;

create unique index if not exists organization_domains_one_canonical
  on organization_domains (organization_id) where is_canonical;

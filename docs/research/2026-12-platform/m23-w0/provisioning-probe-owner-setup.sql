-- M23 W0 item 1, owner step. NOT RUN (written 2026-12-23 while gates E1 and E2 are unmet).
-- Run attended, as the owner, on M23's test database only (`lemn_conf_m18_test` if §9 Q1 is accepted), with migrations
-- 0001 to 0055 applied. Set the password yourself afterwards with `\password app_provisioning_probe`; never write it here.
-- Teardown is the owner's: `drop owned by app_provisioning_probe; drop role app_provisioning_probe;` on this database.

select current_database(); -- stop unless it is the test database

create role app_provisioning_probe login nobypassrls nosuperuser nocreatedb nocreaterole noinherit;

grant usage on schema public to app_provisioning_probe;
grant usage on sequence public.organizations_id_seq to app_provisioning_probe;

-- `status` and `is_fallback_for_unmapped_hosts` are left out on purpose: their defaults are the only values this role may make.
grant insert (id, slug, kind, display_name) on public.organizations to app_provisioning_probe;
grant insert (host, organization_id, kind, verified_at, is_canonical) on public.organization_domains to app_provisioning_probe;
grant insert (organization_id, id, email, email_normal_form, email_verified_at, password_hash, role, locale, privacy_notice_version)
  on public.accounts to app_provisioning_probe;
grant insert (organization_id, singleton, last_number) on public.csp_report_cursor to app_provisioning_probe;
grant insert (organization_id, singleton, revision) on public.catalogue_availability_head to app_provisioning_probe;
grant insert (organization_id, singleton, revision, defaults) on public.kitchen_defaults to app_provisioning_probe;
grant insert (organization_id, id, sequence_number, texts, reviews, change_count) on public.translation_versions to app_provisioning_probe;
grant insert (organization_id, singleton, revision, changes) on public.translation_draft to app_provisioning_probe;
grant insert (organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id)
  on public.price_book_versions to app_provisioning_probe;
grant insert (organization_id, singleton, revision, changes, base_version_id) on public.price_book_draft to app_provisioning_probe;

-- Probe only, so P4 can count rows. The provisioning role itself needs no SELECT for the insert-only seed.
grant select (organization_id) on public.price_book_versions to app_provisioning_probe;

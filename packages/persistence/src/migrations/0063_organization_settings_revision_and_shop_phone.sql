-- Two columns of `organization_settings` (M20 W4 decision D1). `revision` is the counter a save compares and sets.
-- `shop_phone_e164` is the organization's own shop phone in E.164, or null for none. `uses_deployment_shop_phone` still
-- says whether the deployment's phone is shown instead. The check refuses `+37300000000`, the placeholder of the
-- deployment's phone constant. The plus is written `[+]`, so no backslash depends on the session's string setting.
--
-- Both checks are inline in `add column if not exists`, so that a second apply skips each column together with its
-- check. A separate `add constraint` would be refused the second time.
-- `revision` has a default and the phone is nullable, because `app_provisioning` inserts by a column list that names
-- neither.
--
-- Attended (ADR 0096 decision 5), listed in `ATTENDED_MIGRATIONS`: the unattended screen reads an inline `check (` as a
-- function call and refuses it.
--
-- **APPLY THIS, THEN THE GRANT, BEFORE THE CODE THAT READS OR WRITES EITHER COLUMN SHIPS**
-- (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md).
-- Frozen once applied anywhere, comments included.
alter table organization_settings
  add column if not exists revision bigint not null default 1
    constraint organization_settings_revision_positive check (revision >= 1),
  add column if not exists shop_phone_e164 text
    constraint organization_settings_shop_phone_e164_shape check (
      shop_phone_e164 ~ '^[+][1-9][0-9]{6,14}$' and shop_phone_e164 <> '+37300000000');

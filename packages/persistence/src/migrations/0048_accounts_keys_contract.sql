-- M18 wave W8a, ADR 0197 decision 10. Contract step of the accounts keys: the global e-mail key goes, so an e-mail is unique per
-- organization and only per organization. `accounts_organization_email_normal_form_unique` (0044) stays an index and is the one key a
-- violation names. `accounts`' primary key on `id` stays global, and so does the unique index over `(organization_id, id)`.
-- Attended (ADR 0096 decision 5): the unattended screen refuses it, and it is applied only by the migration runner, in the one
-- invocation that applies 0048 to 0053 together. The drop is re-runnable, so adopting a database by re-running the files stays safe.
-- Frozen once applied anywhere, comments included.
alter table accounts drop constraint if exists accounts_email_normal_form_is_unique;

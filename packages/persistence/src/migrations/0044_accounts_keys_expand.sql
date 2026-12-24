-- M18 wave W4b, ADR 0197 decisions 4 and 10. Expand step of the accounts keys: an account's e-mail becomes unique per organization, and
-- `(organization_id, id)` becomes the target the composite foreign keys of sessions and e-mail tokens will reference. Both sit beside the
-- old keys, which stay: `accounts_email_normal_form_is_unique` on `email_normal_form` and the primary key on `id`. Every row is already
-- unique on each of those two columns, so each new index is implied by an old key and no existing row can violate it.
-- Indexes and not constraints, so a later contract can use them as foreign-key targets. Frozen once applied anywhere, comments included.
create unique index if not exists accounts_organization_email_normal_form_unique on accounts (organization_id, email_normal_form);
create unique index if not exists accounts_organization_id_unique on accounts (organization_id, id);

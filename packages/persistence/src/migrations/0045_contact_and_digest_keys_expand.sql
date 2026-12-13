-- M18 wave W5, ADR 0197 decision 10. Expand step of the contact and digest keys: a request id and a reference become unique per
-- organization on `contact_submissions`, a day becomes unique per organization on `staff_change_digest_rounds`, and a day with a design
-- becomes unique per organization on `staff_change_digest_entries`. Each sits beside its old key, which stays: the primary key on
-- `client_request_id`, `contact_submissions_reference_is_unique`, the rounds' primary key on `day_key` and the entries' primary key on
-- `(day_key, design_id)`. Each old key's columns are a subset of the new index's, so every new index is implied and no existing row can
-- violate it. Indexes and not constraints, so the later contract can promote them to primary keys or use them as foreign-key targets.
-- The entries index is named `..._day_design_unique` because the full column list would pass Postgres's 63-character name limit.
-- Frozen once applied anywhere, comments included.
create unique index if not exists contact_submissions_organization_client_request_id_unique on contact_submissions (organization_id, client_request_id);
create unique index if not exists contact_submissions_organization_reference_unique on contact_submissions (organization_id, reference);
create unique index if not exists staff_change_digest_rounds_organization_day_key_unique on staff_change_digest_rounds (organization_id, day_key);
create unique index if not exists staff_change_digest_entries_organization_day_design_unique on staff_change_digest_entries (organization_id, day_key, design_id);

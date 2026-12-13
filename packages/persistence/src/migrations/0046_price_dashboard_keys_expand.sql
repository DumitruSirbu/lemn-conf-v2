-- M18 wave W6a, ADR 0197 decision 10. Expand step of the price and dashboard keys: each of the three singleton tables (the price-book
-- draft, the catalogue-availability head and the kitchen defaults) becomes one row per organization, the price-book versions' sequence
-- number becomes unique per organization, and the availability changes' revision becomes unique per organization. Each sits beside its old
-- key, which stays: the singleton primary keys (at most one row, so `organization_id` is unique too), `price_book_versions_sequence_number_is_unique`
-- and the primary key on `catalogue_availability_changes.revision`. Each old key's columns are a subset of the new index's, so every new
-- index is implied and no existing row can violate it. Indexes and not constraints, so the later contract can promote them to primary keys.
-- Frozen once applied anywhere, comments included.
create unique index if not exists price_book_draft_organization_unique on price_book_draft (organization_id);
create unique index if not exists catalogue_availability_head_organization_unique on catalogue_availability_head (organization_id);
create unique index if not exists kitchen_defaults_organization_unique on kitchen_defaults (organization_id);
create unique index if not exists price_book_versions_organization_sequence_number_unique on price_book_versions (organization_id, sequence_number);
create unique index if not exists catalogue_availability_changes_organization_revision_unique on catalogue_availability_changes (organization_id, revision);

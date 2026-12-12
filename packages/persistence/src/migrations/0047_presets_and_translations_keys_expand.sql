-- M18 wave W6b, ADR 0197 decision 10. Expand step of the presets and translations keys: a preset's sort position becomes unique per
-- organization (only where it is set, with the same predicate as `presets_sort_position_unique` of 0031, so the new index covers exactly the
-- rows the old one does), a translation version's sequence number becomes unique per organization, `(organization_id, id)` becomes the
-- translation versions' composite key, and the translation draft becomes one row per organization. Each sits beside its old key, which
-- stays: `presets_sort_position_unique`, `translation_versions_sequence_number_is_unique`, the primary key on `translation_versions.id` and
-- the draft's singleton primary key (at most one row, so `organization_id` is unique too). Each old key's columns are a subset of the new
-- index's, and the predicate is the same, so every new index is implied and no existing row can violate it.
-- Indexes and not constraints, so the later contract can promote them to primary keys. Frozen once applied anywhere, comments included.
create unique index if not exists presets_organization_sort_position_unique on presets (organization_id, sort_position) where sort_position is not null;
create unique index if not exists translation_versions_organization_sequence_number_unique on translation_versions (organization_id, sequence_number);
create unique index if not exists translation_versions_organization_id_unique on translation_versions (organization_id, id);
create unique index if not exists translation_draft_organization_unique on translation_draft (organization_id);

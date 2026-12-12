-- M18 wave W4a, ADR 0197 decisions 4 and 10. Expand step of the designs key: a unique index over `(organization_id, id)`, the target the
-- composite foreign keys of share links and thumbnails will reference once the contract lands. It sits beside `designs`' primary key on
-- `id`, which stays: every row is already unique on `id`, so this index is implied by the old key and no existing row can violate it.
-- An index and not a constraint, so a later contract can use it as a foreign-key target. Frozen once applied anywhere, comments included.
create unique index if not exists designs_organization_id_unique on designs (organization_id, id);

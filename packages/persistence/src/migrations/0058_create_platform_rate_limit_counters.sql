-- M23 wave W3, ADR 0197 decisions 9 and 13. The counter for what every organization shares, the shared mail
-- sender among it: `0007`'s shape under new names, with no `organization_id`, no row security and no policy, because a
-- platform ceiling is counted once for the whole platform, beside each organization's own limit and never instead of it.
--
-- `bucket_key` is the SHA-256 digest of the bucket's identity and nothing else: the table holds no raw address and no
-- e-mail. The check constraint is `0007`'s, so a degenerate key is refused by the database and not only by the code that
-- normally writes it.
--
-- The window is part of the primary key, so a new window is a new row. `window_end` is stored beside `window_start` because
-- windows are not all the same length; a row is expired from `window_end` on, and the index serves the prune. A hit that
-- states another end than the stored one sets the row's end to its start, which `platform_rate_limit_counters_window_is_not_empty`
-- refuses, so the whole statement fails and nothing of the request counts.
--
-- **APPLY THIS BEFORE THE CODE THAT COUNTS WITH IT SHIPS, AND BEFORE THE GRANT.** The grant on this table (select, insert,
-- update and delete, because the prune deletes) is a separate step by the owner that this screen does not recognise, as for
-- `0007`. Before the grant every mail is sent uncounted, with an error line each, and the nightly prune answers 503.
--
-- Unattended: the screen clears it, so it is not an attended migration. It follows `0057` in number order, and `0057` is
-- attended. Once applied anywhere, this file's bytes are frozen, comments included: the ledger checksums the whole file.
-- A change is a new migration.
create table if not exists platform_rate_limit_counters (
  bucket_key text not null
    constraint platform_rate_limit_counters_bucket_key_is_sha256 check (bucket_key ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  window_end timestamptz not null,
  hits integer not null
    constraint platform_rate_limit_counters_hits_is_positive check (hits > 0),
  primary key (bucket_key, window_start),
  constraint platform_rate_limit_counters_window_is_not_empty check (window_end > window_start)
);
create index if not exists platform_rate_limit_counters_window_end
  on platform_rate_limit_counters (window_end);

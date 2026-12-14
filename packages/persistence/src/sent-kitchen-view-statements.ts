import type { SentKitchenViewToRecord } from "./sent-kitchen-view-repository.js";
import type { StatementScope } from "./scoped-executor.js";

/**
 * `NeonSentKitchenViewRepository`'s statements (ADR 0197 decisions 2 and 7), written once so the privilege test plans
 * what the repository sends. Every reference to `contact_submission_views` names the executor's organization, and none
 * names `contact_submissions`: the table's reference to the request is `(organization_id, client_request_id)` since
 * migration `0052`, so the database refuses a view that names another organization's request (23503).
 */

/**
 * One statement. The insert's own rows are invisible to the statement's read of the table, so `inserted` answers for a
 * row stored now and the read for one this organization stored earlier: a repeat after a lost reply answers `recorded`
 * (ADR 0145). The conflict target is the global `token_hash`, so a hash another organization holds inserts nothing, and
 * the read, which names this organization, does not see that row: the answer is `taken` and the other row is untouched.
 */
export function recordViewStatement<Statement>(
  scope: StatementScope<Statement>,
  {
    tokenHash,
    clientRequestId,
    schemaVersion,
    document,
  }: SentKitchenViewToRecord,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with inserted as (
      insert into contact_submission_views (organization_id, token_hash, client_request_id, schema_version, design_document)
      values (${organizationId}::bigint, ${tokenHash}, ${clientRequestId}, ${schemaVersion}, ${document}::jsonb)
      on conflict (token_hash) do nothing
      returning token_hash
    )
    select (
      exists (select 1 from inserted)
      or exists (
        select 1 from contact_submission_views v
        where v.organization_id = ${organizationId}::bigint and v.token_hash = ${tokenHash}
          and v.client_request_id = ${clientRequestId}
      )
    ) as is_recorded
  `;
}

/** An unrevoked row of this organization, by its token hash alone: it selects no id and no request. */
export function loadViewStatement<Statement>(
  scope: StatementScope<Statement>,
  tokenHash: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select v.schema_version, v.design_document
    from contact_submission_views v
    where v.organization_id = ${organizationId}::bigint and v.token_hash = ${tokenHash} and v.revoked_at is null
  `;
}

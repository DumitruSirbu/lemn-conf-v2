import type { DesignRowPageQuery } from "./design-row-source.js";
import type { StatementScope } from "./scoped-executor.js";
import { sqlFragment, statementFrom } from "./sql-fragment.js";

/**
 * The backup row source's statements (ADR 0197 decisions 2 and 7), written once so the privilege test plans what the
 * source sends. Each reads `designs` alone, for the executor's organization alone: `organization_id` is selected as text
 * (a `bigint` arrives as the driver renders it, as `revision::text` does elsewhere) so the file says whose rows it holds.
 * No predicate names a mark, an account or a sent state: a hidden, deleted or unclaimed design is exported too.
 */
const BACKUP_COLUMNS = sqlFragment`
  d.id, d.organization_id::text as organization_id, d.schema_version, d.document, d.created_at, d.updated_at,
  d.write_token_hash, d.visitor_hash, d.sent_at, d.hidden_by_client_at, d.deleted_by_client_at, d.account_id, d.name
`;

/** One page of the keyset walk, `id` order, from the first row or from the row after `afterId`. */
export function designPageStatement<Statement>(
  scope: StatementScope<Statement>,
  { afterId, pageSize }: DesignRowPageQuery,
): Statement {
  const { organizationId } = scope;
  if (afterId === undefined) {
    return statementFrom(
      scope.sql,
      sqlFragment`
        select ${BACKUP_COLUMNS}
        from designs d
        where d.organization_id = ${organizationId}::bigint
        order by d.id
        limit ${pageSize}
      `,
    );
  }
  return statementFrom(
    scope.sql,
    sqlFragment`
      select ${BACKUP_COLUMNS}
      from designs d
      where d.organization_id = ${organizationId}::bigint and d.id > ${afterId}
      order by d.id
      limit ${pageSize}
    `,
  );
}

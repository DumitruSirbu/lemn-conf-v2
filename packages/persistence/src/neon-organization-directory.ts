import type { NeonQueryFunction } from "@neondatabase/serverless";

import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { isMissingGrantOrTable, isRecord } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { openApplicationDatabase } from "./open-application-database.js";
import {
  OrganizationDirectoryError,
  UNMAPPED_HOST,
  isOrganizationKind,
  isStoredHostShape,
  parseOrganizationId,
} from "./organization-directory.js";
import { EVERY } from "./organization-directory.js";
import type {
  HostResolution,
  Organization,
  OrganizationDirectory,
  OrganizationFilter,
} from "./organization-directory.js";
import { retryOnTransientFailure } from "./retry-on-transient-failure.js";

type ApplicationSql = NeonQueryFunction<false, false>;

/**
 * `OrganizationDirectory` on Neon Postgres, reading `organizations` and `organization_domains` (migration `0036`), the
 * two tables with no organization of their own. One read-only statement, so a transient failure is retried; a failure
 * is the directory error with a built cause and no driver text.
 */
export class NeonOrganizationDirectory implements OrganizationDirectory {
  private readonly sql: ApplicationSql;

  /**
   * `connectionUrl` defaults to `DATABASE_URL`; only the live tests pass it, to target their own database. A
   * `DATABASE_URL` that is missing or not a connection string is the directory's `misconfigured` failure, so a caller
   * that answers the directory's failures meets one error type; a value handed in is refused as it always was.
   */
  constructor(connectionUrl?: string) {
    this.sql = openOrRefuse(connectionUrl);
  }

  async resolveHost(host: string): Promise<HostResolution> {
    const rows = await this.rowsOf(() =>
      isStoredHostShape(host)
        ? mappedOrFallbackStatement(this.sql, host)
        : fallbackStatement(this.sql),
    );
    const [row, ...others] = rows;
    if (row === undefined) return UNMAPPED_HOST;
    if (others.length > 0) {
      throw new OrganizationDirectoryError("unexpected-answer");
    }
    return organizationFrom(row);
  }

  /** Every organization the filter admits, in id order: one read of `organizations` alone. */
  async listOrganizations(
    filter: OrganizationFilter,
  ): Promise<readonly Organization[]> {
    const rows = await this.rowsOf(() => listStatement(this.sql, filter));
    return rows.map(organizationFrom);
  }

  private async rowsOf(
    send: () => PromiseLike<unknown>,
  ): Promise<readonly Row[]> {
    let reply: unknown;
    try {
      reply = await retryOnTransientFailure(() => Promise.resolve(send()));
    } catch (failure) {
      throw failureFrom(failure);
    }
    if (!Array.isArray(reply) || !reply.every(isRecord)) {
      throw new OrganizationDirectoryError("unexpected-answer");
    }
    return Array.from(reply, (row) => ({ ...row }));
  }
}

/** The organization the host is mapped to, else the fallback: at most one row, the mapped one first. */
function mappedOrFallbackStatement(sql: ApplicationSql, host: string) {
  return sql`
    select id::text as id, slug, kind, display_name, status
    from (
      select o.id, o.slug, o.kind, o.display_name, o.status, 0 as preference
      from organizations o
      join organization_domains d on d.organization_id = o.id
      where d.host = ${host}
      union all
      select o.id, o.slug, o.kind, o.display_name, o.status, 1 as preference
      from organizations o
      where o.is_fallback_for_unmapped_hosts
    ) candidates
    order by preference
    limit 1
  `;
}

function fallbackStatement(sql: ApplicationSql) {
  return sql`
    select id::text as id, slug, kind, display_name, status
    from organizations
    where is_fallback_for_unmapped_hosts
  `;
}

/** A dimension that is `EVERY` sends no list and its predicate passes; a list, empty or not, is matched as written. */
function listStatement(
  sql: ApplicationSql,
  { kinds, statuses }: OrganizationFilter,
) {
  const isEveryKind = kinds === EVERY;
  const isEveryStatus = statuses === EVERY;
  return sql`
    select id::text as id, slug, kind, display_name, status
    from organizations
    where (${isEveryKind}::boolean or kind = any(${isEveryKind ? [] : kinds}::text[]))
      and (${isEveryStatus}::boolean or status = any(${isEveryStatus ? [] : statuses}::text[]))
    order by organizations.id
  `;
}

function openOrRefuse(connectionUrl: string | undefined): ApplicationSql {
  if (connectionUrl !== undefined)
    return openApplicationDatabase(connectionUrl);
  try {
    return openApplicationDatabase();
  } catch (failure) {
    throw new OrganizationDirectoryError(
      "misconfigured",
      reducedCauseOf(failure),
    );
  }
}

function failureFrom(failure: unknown): OrganizationDirectoryError {
  const options = reducedCauseOf(failure);
  const code = (options.cause as ReducedCause | undefined)?.code;
  const kind = isMissingGrantOrTable(code) ? "unavailable" : "database";
  return new OrganizationDirectoryError(kind, options);
}

function organizationFrom(row: Row): Organization {
  const { id, slug, kind, display_name: displayName, status } = row;
  if (
    typeof slug !== "string" ||
    !isOrganizationKind(kind) ||
    typeof displayName !== "string" ||
    typeof status !== "string"
  ) {
    throw new OrganizationDirectoryError("unexpected-answer");
  }
  return { id: idFrom(id), slug, kind, displayName, status };
}

function idFrom(value: unknown): Organization["id"] {
  try {
    return parseOrganizationId(value);
  } catch {
    throw new OrganizationDirectoryError("unexpected-answer");
  }
}

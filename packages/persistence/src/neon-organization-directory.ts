import type {
  NeonQueryFunction,
  NeonQueryPromise,
} from "@neondatabase/serverless";

import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { isMissingGrantOrTable, isRecord } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { openApplicationDatabase } from "./open-application-database.js";
import {
  OrganizationDirectoryError,
  UNMAPPED_HOST,
  hostDirectoryEntryOf,
  isStoredHostShape,
  readableOrganizationOf,
} from "./organization-directory.js";
import { EVERY } from "./organization-directory.js";
import type {
  HostDirectory,
  HostDirectoryEntry,
  HostDirectorySource,
  HostResolution,
  Organization,
  OrganizationDirectory,
  OrganizationFilter,
  UnmappedHost,
} from "./organization-directory.js";
import { retryOnTransientFailure } from "./retry-on-transient-failure.js";

type ApplicationSql = NeonQueryFunction<false, false>;

/**
 * `OrganizationDirectory` and `HostDirectorySource` on Neon Postgres, reading `organizations` and
 * `organization_domains` (migration `0036`), the two tables with no organization of their own. Every method is one
 * read-only statement, so a transient failure is retried; a failure is the directory error with a built cause and no
 * driver text.
 */
export class NeonOrganizationDirectory
  implements OrganizationDirectory, HostDirectorySource
{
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

  /**
   * Every organization, of any status, with its hosts and the fallback flag, from one statement. A row that breaks the
   * directory's rules is `"unreadable"` with its hosts and flag kept: it fails its own hosts and no other, and is
   * never thrown and never left out. Only a failure to ask, or a reply that is not rows, throws.
   */
  async readHostDirectory(): Promise<HostDirectory> {
    const rows = await this.rowsOf(() => hostDirectoryStatement(this.sql));
    return hostDirectoryFrom(rows);
  }

  /**
   * The entry of the organization that maps `host`: one statement that finds the host and reads back every host of its
   * organization, so `hosts` and `canonical` are whole whichever of them was asked. No fallback branch.
   */
  async readHostEntry(
    host: string,
    signal?: AbortSignal,
  ): Promise<HostDirectoryEntry | UnmappedHost> {
    if (!isStoredHostShape(host)) return UNMAPPED_HOST;
    const rows = await this.rowsOf(
      () => hostEntryStatement(this.sql, host),
      signal,
    );
    return hostEntryFrom(rows, host);
  }

  /** With a `signal`, nothing is sent once it has aborted, and a request in flight or a wait to repeat is ended by it. */
  private async rowsOf(
    build: () => NeonQueryPromise<false, false>,
    signal?: AbortSignal,
  ): Promise<readonly Row[]> {
    let reply: unknown;
    try {
      signal?.throwIfAborted();
      reply = await retryOnTransientFailure(() => {
        const statement = build();
        if (signal !== undefined) statement.opts = { fetchOptions: { signal } };
        return Promise.resolve(statement);
      }, signal);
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

/** One row per host, and one row with no host for an organization that has none, so no organization is left out. */
function hostDirectoryStatement(sql: ApplicationSql) {
  return sql`
    select o.id::text as id, o.slug, o.kind, o.display_name, o.status,
      o.is_fallback_for_unmapped_hosts, d.host, d.is_canonical
    from organizations o
    left join organization_domains d on d.organization_id = o.id
    order by o.id
  `;
}

/** The asked host's organization, joined to all of that organization's host rows: the columns of the whole read. */
function hostEntryStatement(sql: ApplicationSql, host: string) {
  return sql`
    select o.id::text as id, o.slug, o.kind, o.display_name, o.status,
      o.is_fallback_for_unmapped_hosts, d.host, d.is_canonical
    from organization_domains asked
    join organizations o on o.id = asked.organization_id
    join organization_domains d on d.organization_id = o.id
    where asked.host = ${host}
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
  const organization = readableOrganizationOf(organizationFieldsOf(row));
  if (organization === "unreadable") {
    throw new OrganizationDirectoryError("unexpected-answer");
  }
  return organization;
}

function organizationFieldsOf(row: Row) {
  const { id, slug, kind, display_name: displayName, status } = row;
  return { id, slug, kind, displayName, status };
}

/** What the rows of one organization say, before they are judged: grouped on the id as the database sent it. */
interface OrganizationRows {
  readonly firstRow: Row;
  readonly hosts: unknown[];
  readonly canonicalHosts: unknown[];
}

/** Groups by the raw id text, so a bad id keeps its own hosts; the order is that of the statement, by id. */
function hostDirectoryFrom(rows: readonly Row[]): HostDirectory {
  const groups = new Map<unknown, OrganizationRows>();
  for (const row of rows) {
    const { id, host, is_canonical: isCanonical } = row;
    const group = groups.get(id) ?? {
      firstRow: row,
      hosts: [],
      canonicalHosts: [],
    };
    groups.set(id, group);
    if (host === null || host === undefined) continue;
    group.hosts.push(host);
    if (isCanonical === true) group.canonicalHosts.push(host);
  }
  return Array.from(groups.values(), entryOf);
}

function entryOf({
  firstRow,
  hosts,
  canonicalHosts,
}: OrganizationRows): HostDirectoryEntry {
  const { is_fallback_for_unmapped_hosts: isFallbackForUnmappedHosts } =
    firstRow;
  return hostDirectoryEntryOf({
    organization: organizationFieldsOf(firstRow),
    hosts,
    canonicalHosts,
    isFallbackForUnmappedHosts,
  });
}

/**
 * No row is an unmapped host. Anything else must be exactly one readable organization whose own hosts, all text,
 * include the host asked; the inner joins give a row to no organization without a host.
 */
function hostEntryFrom(
  rows: readonly Row[],
  host: string,
): HostDirectoryEntry | UnmappedHost {
  if (rows.length === 0) return UNMAPPED_HOST;
  if (rows.some(({ host: hostOfRow }) => typeof hostOfRow !== "string")) {
    throw new OrganizationDirectoryError("unexpected-answer");
  }
  const [entry, ...others] = hostDirectoryFrom(rows);
  const isWhole =
    entry !== undefined &&
    others.length === 0 &&
    entry.organization !== "unreadable" &&
    entry.hosts.includes(host);
  if (!isWhole) throw new OrganizationDirectoryError("unexpected-answer");
  return entry;
}

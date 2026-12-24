import type { NeonQueryFunction } from "@neondatabase/serverless";

import type {
  DirectoryNames,
  LiveNameDirectory,
} from "./live-name-directory.js";
import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { isMissingGrantOrTable, isRecord } from "./neon-row-guards.js";
import { openApplicationDatabase } from "./open-application-database.js";
import { OrganizationDirectoryError } from "./organization-directory.js";
import type { StatementTag } from "./preset-statements.js";
import { retryOnTransientFailure } from "./retry-on-transient-failure.js";

type ApplicationSql = NeonQueryFunction<false, false>;

/**
 * Whether a slug or a host is held, in one read-only statement over `organizations` and `organization_domains` (the two
 * tables with no organization of their own), so a transient failure is repeated. Every organization counts whatever its
 * status; nothing is asked of the fallback flag.
 */
export function holdsSlugOrHostStatement<Statement>(
  sql: StatementTag<Statement>,
  { slug, host }: DirectoryNames,
): Statement {
  return sql`
    select (
      exists (select 1 from organizations where slug = ${slug}::text)
      or exists (select 1 from organization_domains where host = ${host}::text)
    ) as holds_name
  `;
}

/**
 * `LiveNameDirectory` on Neon Postgres, over the application's connection. A failure is the directory error with a
 * reduced cause and no driver text, as `NeonOrganizationDirectory`'s is; a reply that is not one boolean is
 * `unexpected-answer`, never an answer.
 */
export class NeonLiveNameDirectory implements LiveNameDirectory {
  private readonly sql: ApplicationSql;

  /** `connectionUrl` defaults to `DATABASE_URL`; only the live tests pass it. A missing variable is `misconfigured`. */
  constructor(connectionUrl?: string) {
    this.sql = openOrRefuse(connectionUrl);
  }

  async holdsSlugOrHost(names: DirectoryNames): Promise<boolean> {
    let reply: unknown;
    try {
      reply = await retryOnTransientFailure(() =>
        Promise.resolve(
          holdsSlugOrHostStatement(
            (strings, ...values) => this.sql(strings, ...values),
            names,
          ),
        ),
      );
    } catch (failure) {
      throw failureFrom(failure);
    }
    return holdsNameIn(reply);
  }
}

function holdsNameIn(reply: unknown): boolean {
  const rows: readonly unknown[] = Array.isArray(reply) ? reply : [];
  const [row, ...others] = rows;
  const holdsName: unknown = isRecord(row) ? row["holds_name"] : undefined;
  if (others.length > 0 || typeof holdsName !== "boolean") {
    throw new OrganizationDirectoryError("unexpected-answer");
  }
  return holdsName;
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

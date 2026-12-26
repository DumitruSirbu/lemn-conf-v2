import { createRequire } from "node:module";

import { assertSafeTestDatabaseUrl } from "@lemnaria/persistence";

import { OWNER_URL_VARIABLE } from "./run-environment";

// The owner's connection to the test database, the only way the suite reads or writes rows. `apps/web` holds no Postgres
// driver (the persistence package is the one place one appears), so the driver is loaded from the persistence package's
// own dependencies, and only here.

export type Row = Record<string, unknown>;

interface OwnerQueries {
  query(statement: string, values: unknown[]): Promise<unknown>;
  transaction(
    queries: (transaction: OwnerQueries) => Promise<unknown>[],
  ): Promise<unknown>;
}

interface DriverModule {
  neon(connectionUrl: string): OwnerQueries;
}

const persistenceRequire = createRequire(
  new URL("../../../../../packages/persistence/package.json", import.meta.url),
);

/** The organizations the platform itself and the consumer shop hold: no statement of this suite may name them. */
export const FIRST_ORGANIZATION_OF_A_RUN = 3;

/** The owner's connection string, after proving it names an allowlisted test database. */
function ownerUrl(): string {
  const url = process.env[OWNER_URL_VARIABLE]?.trim();
  if (url === undefined || url === "") {
    throw new Error(`${OWNER_URL_VARIABLE} is not set`);
  }
  assertSafeTestDatabaseUrl(url);
  return url;
}

function openOwner(): OwnerQueries {
  const driver = persistenceRequire("@neondatabase/serverless") as DriverModule;
  return driver.neon(ownerUrl());
}

export async function ownerQuery(
  statement: string,
  values: readonly unknown[] = [],
): Promise<Row[]> {
  return (await openOwner().query(statement, [...values])) as Row[];
}

export async function countOf(
  statement: string,
  values: readonly unknown[] = [],
): Promise<number> {
  const [row] = await ownerQuery(statement, values);
  return Number(row?.count);
}

/**
 * Every table with a foreign key to `organizations`, children before parents (the same order the persistence package's
 * live cleanup keeps, which its own test compares with the database's catalogue). The list is held against the catalogue
 * here too: `assertEveryOrganizationTableIsListed` refuses to start a run on a database with a table this list lacks, so a
 * table added later fails the run before anything is written, and never leaves a row behind.
 */
export const TABLES_OF_AN_ORGANIZATION: readonly string[] = [
  "staff_change_digest_entries",
  "staff_change_digest_rounds",
  "contact_submission_views",
  "contact_submissions",
  "design_price_notices",
  "design_staff_seen",
  "design_request_states",
  "design_notes",
  "design_share_links",
  "design_thumbnails",
  "designs",
  "account_email_tokens",
  "account_sessions",
  "accounts",
  "staff_audit_events",
  "price_book_versions",
  "price_book_draft",
  "catalogue_availability_head",
  "catalogue_availability_changes",
  "kitchen_defaults",
  "preset_working_copies",
  "presets",
  "translation_versions",
  "translation_draft",
  "rate_limit_counters",
  "csp_reports",
  "csp_report_cursor",
  "organization_settings",
  "organization_signups",
  "organization_domains",
];

export async function assertEveryOrganizationTableIsListed(): Promise<void> {
  const rows = await ownerQuery(
    `select distinct c.conrelid::regclass::text as name
     from pg_constraint c
     where c.contype = 'f' and c.confrelid = 'public.organizations'::regclass`,
  );
  const unlisted = rows
    .map((row) => String(row.name))
    .filter(
      (name) =>
        name !== "organizations" && !TABLES_OF_AN_ORGANIZATION.includes(name),
    );
  if (unlisted.length > 0) {
    throw new Error(
      `the database has tables that name an organization and that the suite's cleanup does not list: ${unlisted.join(", ")}`,
    );
  }
}

/** Rows of every table that belong to one organization id, by table, `organizations` itself included. */
export async function rowCountsOfOrganization(
  organizationId: number,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {
    organizations: await countOf(
      "select count(*)::int as count from organizations where id = $1::bigint",
      [organizationId],
    ),
  };
  for (const table of TABLES_OF_AN_ORGANIZATION) {
    counts[table] = await countOf(
      `select count(*)::int as count from ${table} where organization_id = $1::bigint`,
      [organizationId],
    );
  }
  return counts;
}

export interface MarkedRows {
  readonly organizations: number;
  readonly signUps: number;
}

/** What carries the marker, which only this suite writes: its organizations (id 3 or more) and its sign-up rows. */
export async function markedRowsOf(marker: string): Promise<MarkedRows> {
  const pattern = `${marker}%`;
  return {
    organizations: await countOf(
      "select count(*)::int as count from organizations where slug like $1 and id >= $2::bigint",
      [pattern, FIRST_ORGANIZATION_OF_A_RUN],
    ),
    signUps: await countOf(
      "select count(*)::int as count from organization_signups where slug like $1 and (organization_id is null or organization_id >= $2::bigint)",
      [pattern, FIRST_ORGANIZATION_OF_A_RUN],
    ),
  };
}

/**
 * Removes what carries the marker: the sign-up rows (an unconsumed one names no organization), every tenant row of the
 * marked organizations, and the organizations, in one transaction. The marker is this suite's own prefix, at least
 * the length of `e2esu-`, with no `like` wildcard; every statement names ids of 3 and more, so organizations 1 and 2 cannot
 * be reached.
 */
export async function removeMarkedRows(marker: string): Promise<void> {
  if (!/^e2esu-[a-f0-9]*$/.test(marker)) {
    throw new Error(`refusing a cleanup marker that is not this suite's`);
  }
  const pattern = `${marker}%`;
  const marked = `select id from organizations where slug like $1 and id >= ${String(FIRST_ORGANIZATION_OF_A_RUN)}`;
  const tables = TABLES_OF_AN_ORGANIZATION.filter(
    (table) => table !== "organization_signups",
  );
  await openOwner().transaction((transaction) => [
    transaction.query(
      `delete from organization_signups where slug like $1 and (organization_id is null or organization_id >= ${String(FIRST_ORGANIZATION_OF_A_RUN)})`,
      [pattern],
    ),
    ...tables.map((table) =>
      transaction.query(
        `delete from ${table} where organization_id in (${marked})`,
        [pattern],
      ),
    ),
    transaction.query(
      `delete from organizations where slug like $1 and id >= ${String(FIRST_ORGANIZATION_OF_A_RUN)}`,
      [pattern],
    ),
  ]);
}

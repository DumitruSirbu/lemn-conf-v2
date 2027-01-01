// The persistence package's own test support is the one place an owner's query is opened with the allowlist guard in front
// of it, and a Playwright file may not import a Postgres driver itself; the package's entry point does not export it
// (it is test support, not an API), so this is the one climb into `packages`, at the site and with its reason.
// eslint-disable-next-line no-restricted-imports -- the package's test support is not on its public entry point
import {
  openOwnerQueries,
  type OwnerQueries,
} from "../../../../../packages/persistence/tests/support/owner-queries";
import { OWNER_URL_VARIABLE } from "./run-environment";

// The owner's connection to the test database, the only way the suite reads or writes rows. `apps/web` holds no Postgres
// driver (the persistence package is the one place one appears), so the connection is opened by that package's own test
// support, which refuses a string that names no allowlisted test database.

export type Row = Record<string, unknown>;

/** The organizations the platform itself and the consumer shop hold: no statement of this suite may name them. */
export const FIRST_ORGANIZATION_OF_A_RUN = 3;

function ownerUrl(): string {
  const url = process.env[OWNER_URL_VARIABLE]?.trim();
  if (url === undefined || url === "") {
    throw new Error(`${OWNER_URL_VARIABLE} is not set`);
  }
  return url;
}

function openOwner(): OwnerQueries {
  return openOwnerQueries(ownerUrl());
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
  "daily_allowance_usage",
  "account_premium_passes",
  "credit_ledger_entries",
  "credit_balances",
  "payment_intents",
  "provider_events",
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

/**
 * The tables that serving requests write, and so legitimately change under a run that serves requests (a limit's counter
 * is bumped in place, a report is appended): compared by their row count alone. Every other table of organizations 1 and
 * 2 is compared by content, and a difference there fails the run and names the table.
 */
export const TABLES_WRITTEN_BY_SERVING_REQUESTS: readonly string[] = [
  "rate_limit_counters",
  "csp_reports",
  "csp_report_cursor",
];

/**
 * What one organization holds, table by table: its row count and, computed in the database, a digest of its rows (the md5
 * of every row's own md5, in order), so that a row that changed in place shows where a count would not. A table in
 * `TABLES_WRITTEN_BY_SERVING_REQUESTS` is told by its count alone.
 */
export async function contentOfOrganization(
  organizationId: number,
): Promise<Record<string, string>> {
  const content: Record<string, string> = {
    organizations: await contentOfTable("organizations", "id", organizationId),
  };
  for (const table of TABLES_OF_AN_ORGANIZATION) {
    content[table] = await contentOfTable(
      table,
      "organization_id",
      organizationId,
    );
  }
  return content;
}

async function contentOfTable(
  table: string,
  keyColumn: string,
  organizationId: number,
): Promise<string> {
  const [row] = await ownerQuery(
    `select count(*)::int as rows,
            md5(coalesce(string_agg(md5(t::text), '' order by md5(t::text)), '')) as digest
     from ${table} t where ${keyColumn} = $1::bigint`,
    [organizationId],
  );
  const rows = `${String(row?.rows)} rows`;
  return TABLES_WRITTEN_BY_SERVING_REQUESTS.includes(table)
    ? `${rows} (counted only)`
    : `${rows}, digest ${String(row?.digest)}`;
}

/** The tables whose content differs between two readings of the same organization. */
export function tablesThatDiffer(
  before: Record<string, string>,
  after: Record<string, string>,
): string[] {
  return Object.keys({ ...before, ...after }).filter(
    (table) => before[table] !== after[table],
  );
}

export interface MarkedRows {
  readonly organizations: number;
  readonly signUps: number;
}

/** Rows made by a run that was interrupted are removed at the next start, but only once this old: a run in progress, by
 *  another process on the same database, has the same prefix and must not lose its rows. */
export const STALE_AFTER_HOURS = 2;

const AGE_AT_LEAST = "created_at <= now() - make_interval(hours => $2::int)";

/**
 * What carries the marker, which only this suite writes: its organizations (id 3 or more) and its sign-up rows, at least
 * `minimumAgeHours` old (0 for every one).
 */
export async function markedRowsOf(
  marker: string,
  minimumAgeHours = 0,
): Promise<MarkedRows> {
  const pattern = `${marker}%`;
  return {
    organizations: await countOf(
      `select count(*)::int as count from organizations where slug like $1 and ${AGE_AT_LEAST} and id >= ${String(FIRST_ORGANIZATION_OF_A_RUN)}`,
      [pattern, minimumAgeHours],
    ),
    signUps: await countOf(
      `select count(*)::int as count from organization_signups where slug like $1 and ${AGE_AT_LEAST} and (organization_id is null or organization_id >= ${String(FIRST_ORGANIZATION_OF_A_RUN)})`,
      [pattern, minimumAgeHours],
    ),
  };
}

/**
 * Removes what carries the marker and is at least `minimumAgeHours` old: the sign-up rows (an unconsumed one names no
 * organization), every tenant row of the marked organizations, and the organizations, in one transaction. The marker is
 * this suite's own prefix, at least the length of `e2esu-`, with no `like` wildcard; every statement names ids of 3 and
 * more, so organizations 1 and 2 cannot be reached. A tenant row is removed only through an organization that passed the
 * same test, so a fresh organization keeps all of its rows.
 */
export async function removeMarkedRows(
  marker: string,
  minimumAgeHours = 0,
): Promise<void> {
  if (!/^e2esu-[a-f0-9]*$/.test(marker)) {
    throw new Error(`refusing a cleanup marker that is not this suite's`);
  }
  const pattern = `${marker}%`;
  const firstId = String(FIRST_ORGANIZATION_OF_A_RUN);
  const marked = `select id from organizations where slug like $1 and ${AGE_AT_LEAST} and id >= ${firstId}`;
  const tables = TABLES_OF_AN_ORGANIZATION.filter(
    (table) => table !== "organization_signups",
  );
  const arguments_ = [pattern, minimumAgeHours];
  await openOwner().transaction((transaction) => [
    transaction.query(
      `delete from organization_signups where slug like $1 and ${AGE_AT_LEAST} and (organization_id is null or organization_id >= ${firstId})`,
      arguments_,
    ),
    ...tables.map((table) =>
      transaction.query(
        `delete from ${table} where organization_id in (${marked})`,
        arguments_,
      ),
    ),
    transaction.query(
      `delete from organizations where slug like $1 and ${AGE_AT_LEAST} and id >= ${firstId}`,
      arguments_,
    ),
  ]);
}

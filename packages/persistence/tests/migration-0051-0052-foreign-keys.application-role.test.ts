// Against the application database, as the application role, after migrations 0048 to 0053: the foreign keys refuse a row of an organization that does not exist. Every statement here is refused, so nothing is written.
import { neon } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { readDatabaseUrl } from "../src/read-database-url.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);

const FOREIGN_KEY_VIOLATION = "23503";
const PROBE_ID = "0".repeat(21);
const ORGANIZATION_ID_GAP = 1_000_000;

interface ApplicationInsertCase {
  readonly table: string;
  readonly insertTail: (organizationId: number) => string;
}

/**
 * The tables the application role may insert into that carry no composite key, with the insert each store sends and
 * only columns the role holds `INSERT` on (the tails of `application-role-privileges.test.ts`, with the organization
 * named). The role cannot insert into the five singletons or the CSP cursor, so none is listed: a 42501 there would
 * pass a bare "refused" vacuously, and every case below asserts 23503 and the constraint's name.
 */
const INSERT_CASES: readonly ApplicationInsertCase[] = [
  {
    table: "staff_audit_events",
    insertTail: (organizationId) =>
      `(id, actor_account_id, action, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', 'kitchen-opened', ${String(organizationId)})`,
  },
  {
    table: "design_notes",
    insertTail: (organizationId) =>
      `(id, design_id, author_account_id, body, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', '${PROBE_ID}', 'a probe', ${String(organizationId)})`,
  },
  {
    table: "price_book_versions",
    insertTail: (organizationId) =>
      `(id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id, organization_id) values ('${PROBE_ID}', 1, 'a probe', '', '{}'::jsonb, '[]'::jsonb, 0, '${PROBE_ID}', ${String(organizationId)})`,
  },
  {
    table: "translation_versions",
    insertTail: (organizationId) =>
      `(id, sequence_number, texts, reviews, change_count, published_by_account_id, organization_id) values ('${PROBE_ID}', 1, '{}'::jsonb, '{}'::jsonb, 0, '${PROBE_ID}', ${String(organizationId)})`,
  },
  {
    table: "catalogue_availability_changes",
    insertTail: (organizationId) =>
      `(revision, item_kind, item_id, active, changed_by_account_id, organization_id) values (1, 'material', 'a-probe', false, '${PROBE_ID}', ${String(organizationId)})`,
  },
  {
    table: "staff_change_digest_rounds",
    insertTail: (organizationId) =>
      `(day_key, organization_id) values ('2000-01-01', ${String(organizationId)})`,
  },
];

async function organizationIdNoOrganizationHas(): Promise<number> {
  const [row] = (await neon(readDatabaseUrl())`
    select coalesce(max(id), 0)::bigint + ${ORGANIZATION_ID_GAP}::bigint as id from organizations
  `) as { id: string }[];
  return Number(row?.id);
}

interface Refusal {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
}

async function refusalOf(statement: string): Promise<Refusal | undefined> {
  try {
    await neon(readDatabaseUrl()).query(statement);
    return undefined;
  } catch (failure) {
    const { code, constraint } = failure as Refusal;
    return { code, constraint };
  }
}

describe.skipIf(!hasLiveDatabase)(
  "W8a-8, as the application role: a foreign key refuses an organization that does not exist (application database)",
  () => {
    it.each(INSERT_CASES)(
      "refuses a $table row naming an organization that does not exist, 23503 on its organization key",
      async ({ table, insertTail }) => {
        const missingOrganizationId = await organizationIdNoOrganizationHas();

        const refusal = await refusalOf(
          `insert into ${table} ${insertTail(missingOrganizationId)}`,
        );

        expect(refusal).toEqual({
          code: FOREIGN_KEY_VIOLATION,
          constraint: `${table}_organization_id_fkey`,
        });
      },
    );
  },
);

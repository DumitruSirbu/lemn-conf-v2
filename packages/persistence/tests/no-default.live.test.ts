// Live, as the database owner, after migration 0054 and, for these assertions to hold, after 0055 (M18 W9-2, D1 arms (a) and (b)): an insert that does not name organization_id fails 23502 on that column in each listed tenant table, under no context and under a test organization's context, and the catalogue shows an organization_id column that is not null and have no default. The owner holds BYPASSRLS, so row security refuses nothing here and the not-null constraint is the only thing that can; the application role's own refusal of the same omission (42501) is no-default.application-role.test.ts. Run at ledger 54 this file is red by design (the default 2 still applies): that is the falsification W9-2.4 asks for, and the ledger it ran at is printed. Every insert is in a transaction that is always rolled back; the context is the number 3 and no organization is created, since the context is irrelevant to a role that bypasses row security. The file calls no migration runner.
import type { Client } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openDatabaseSession } from "../src/open-database.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { refuseUnlessMigration0054IsApplied } from "./support/migration-0054-ledger-guard.js";
import { insertsWithoutOrganization } from "./support/no-default-inserts.js";
import {
  organizationIdColumnDisagreements,
  PUBLIC_SCHEMA,
  readOrganizationIdColumns,
} from "./support/row-security-catalogue.js";
import { rowsOf } from "./support/rows-of.js";
import {
  ORGANIZATION_COLUMN_EXCLUSION,
  ORGANIZATION_COLUMN_EXCLUSIONS,
} from "./support/tenant-table-agreement.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";
import { FIRST_TEST_ORGANIZATION_ID } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: every write is in a transaction that is always rolled back, and a refused insert writes nothing at all. The
// file reads the catalogue and asserts no whole-table figure, so it takes no exclusive lock.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "no default on organization_id: the owner's omitted-organization inserts and the catalogue (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const SETUP_TIMEOUT_MS = 60_000;
const PER_TABLE_TIMEOUT_MS = 60_000;
/** A lock another run holds fails an insert with 55P03 and a name, and does not hang until vitest's timeout. */
const LOCK_WAIT = "20s";
const NOT_NULL_VIOLATION = "23502";
const ORGANIZATION_COLUMN = "organization_id";
const NO_CONTEXT = undefined;
const A_TEST_ORGANIZATION_CONTEXT = String(FIRST_TEST_ORGANIZATION_ID);
const CONTEXTS: readonly (string | undefined)[] = [
  NO_CONTEXT,
  A_TEST_ORGANIZATION_CONTEXT,
];

/** What the database answered to an insert: where it failed, or that it did not. */
interface InsertOutcome {
  readonly code: string | undefined;
  readonly table: string | undefined;
  readonly column: string | undefined;
}

const ACCEPTED = "the insert was accepted (and rolled back)";

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let session: Client;

  beforeAll(async () => {
    session = openDatabaseSession(liveTestDatabaseUrl, "TEST_DATABASE_URL");
    session.on("error", () => undefined);
    await session.connect();
    const [whereTheRunIs] = await rowsOf(
      session,
      `select current_database() as database_name, current_user::text as role_name,
        (select rolbypassrls from pg_roles where rolname = current_user) as bypasses_row_security,
        (select max(version)::int from schema_migrations) as ledger_latest`,
    );
    console.info(
      `[no-default] reached database "${String(whereTheRunIs?.["database_name"])}" as role ` +
        `"${String(whereTheRunIs?.["role_name"])}", ledger ends at ${String(whereTheRunIs?.["ledger_latest"])}`,
    );
    await refuseUnlessMigration0054IsApplied(
      (statement) => rowsOf(session, statement),
      "no-default",
    );
    if (whereTheRunIs?.["bypasses_row_security"] !== true) {
      throw new Error(
        `Refusing to run no-default: role "${String(whereTheRunIs?.["role_name"])}" does not bypass row security, so ` +
          `an omitted organization would be refused 42501 by the policy and not 23502 by the column. Nothing was written.`,
      );
    }
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await session.end().catch(() => undefined);
  });

  describe("W9-2 (D1 a): the owner's insert that does not name its organization is refused not-null on organization_id", () => {
    it.each(insertsWithoutOrganization())(
      "$table: under no context and under a test organization's context the insert fails 23502 and the column it names is organization_id",
      async ({ table, statement }) => {
        for (const context of CONTEXTS) {
          const outcome = await outcomeOfInsert(statement, context);

          expect(outcome, `${table} under ${describeContext(context)}`).toEqual(
            {
              code: NOT_NULL_VIOLATION,
              table,
              column: ORGANIZATION_COLUMN,
            },
          );
        }
      },
      PER_TABLE_TIMEOUT_MS,
    );
  });

  describe("W9-2 (D1 b): the catalogue", () => {
    it("holds the tenant organization_id columns of public, each not null and with no default, both ways with the hand-written list, and organization_domains has none", async () => {
      const columns = await readOrganizationIdColumns(session, PUBLIC_SCHEMA);
      // The sign-up table's organization_id is nullable and names an organization only once its row is consumed.
      const tenantColumnTables = columns
        .filter(
          ({ tableName }) =>
            !ORGANIZATION_COLUMN_EXCLUSIONS.includes(tableName),
        )
        .map(({ tableName }) => tableName)
        .sort();
      const domains = columns.find(
        ({ tableName }) => tableName === ORGANIZATION_COLUMN_EXCLUSION,
      );

      expect(tenantColumnTables).toHaveLength(TENANT_TABLES.length);
      expect(tenantColumnTables).toEqual([...TENANT_TABLES].sort());
      expect(organizationIdColumnDisagreements(columns, TENANT_TABLES)).toEqual(
        [],
      );
      expect(
        domains,
        `${ORGANIZATION_COLUMN_EXCLUSION} has an organization_id column`,
      ).toBeDefined();
      expect(domains?.defaultExpression).toBeNull();
    });
  });

  /**
   * Sends `statement` in a transaction that is always rolled back, after setting `app.org_id` when there is a context.
   * Answers where the database refused it, or `ACCEPTED`, which no assertion here expects.
   */
  async function outcomeOfInsert(
    statement: string,
    context: string | undefined,
  ): Promise<InsertOutcome | typeof ACCEPTED> {
    await session.query("begin");
    try {
      await session.query(`set local lock_timeout = '${LOCK_WAIT}'`);
      if (context !== undefined) {
        await session.query("select set_config('app.org_id', $1, true)", [
          context,
        ]);
      }
      await session.query(statement);
      return ACCEPTED;
    } catch (failure) {
      const { code, table, column } = failure as InsertOutcome;
      return { code, table, column };
    } finally {
      await session.query("rollback");
    }
  }
});

function describeContext(context: string | undefined): string {
  return context === undefined
    ? "no context"
    : `the context of organization ${context}`;
}

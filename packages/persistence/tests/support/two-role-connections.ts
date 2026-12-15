import type { NeonQueryFunction } from "@neondatabase/serverless";

import { openDatabase } from "../../src/open-database.js";
import type { ConnectionVariableName } from "../../src/open-database.js";
import {
  ALLOWED_TEST_DATABASE_NAMES,
  printListedName,
} from "../../src/test-database-url.js";
import {
  describeWhereTheRunIs,
  readConnectionFacts,
  reasonsTheConnectionIsNotTheApplicationRole,
} from "./connection-facts.js";
import type { ConnectionFacts } from "./connection-facts.js";
import { refuseUnlessMigration0054IsApplied } from "./migration-0054-ledger-guard.js";

type Sql = NeonQueryFunction<false, false>;

/** The two credentials a file that plants as the owner and probes as the application role needs. */
export interface TwoRoleConnections {
  readonly applicationUrl: string;
  readonly ownerUrl: string;
}

const APPLICATION_URL_VARIABLE = "DATABASE_URL";
/** The owner's credential, as the migration runner reads it: the one the application role deliberately lacks. */
const OWNER_URL_VARIABLE = "MIGRATION_DATABASE_URL";

interface OpenedRole {
  readonly facts: ConnectionFacts;
  readonly bypassesRowSecurity: boolean;
}

let established: Promise<TwoRoleConnections> | undefined;

/**
 * Shows, before anything is written, that the two connections are the two roles of one test database: the application
 * connection is the application role (not a superuser, no inherited role, owns nothing, holds no `BYPASSRLS`), the
 * owner connection holds `BYPASSRLS` (so the plants can be made under forced row security and the control arm can see
 * every row), and both reach one database that this repository lists as a test database (ADR 0006) whose ledger
 * already holds 0054. A file that cannot show it fails every test with what was found and nothing more is sent; it
 * never skips.
 *
 * `assertSafeTestDatabaseUrl` cannot be used here: it refuses a test URL that names the database `DATABASE_URL`
 * names, which is exactly this pairing. The names are the server's own (`current_database()`), never text from a URL.
 */
export function requireTwoRoleConnections(
  label: string,
): Promise<TwoRoleConnections> {
  established ??= establishTwoRoleConnections(label);
  return established;
}

async function establishTwoRoleConnections(
  label: string,
): Promise<TwoRoleConnections> {
  const applicationUrl = requiredVariable(APPLICATION_URL_VARIABLE);
  const ownerUrl = requiredVariable(OWNER_URL_VARIABLE);
  const applicationSql = openDatabase(applicationUrl, APPLICATION_URL_VARIABLE);
  const ownerSql = openDatabase(ownerUrl, OWNER_URL_VARIABLE);
  const application = await readRole(applicationSql);
  const owner = await readRole(ownerSql);
  console.info(
    `[${label}] application connection ${describeWhereTheRunIs(application.facts)}; ` +
      `owner connection ${describeWhereTheRunIs(owner.facts)}`,
  );
  const reasons = reasonsTheConnectionsAreNotAPair(application, owner);
  if (reasons.length > 0) {
    throw new Error(
      `Refusing to run ${label}: ${reasons.join("; ")}. Nothing was written.`,
    );
  }
  await refuseUnlessMigration0054IsApplied(
    async (statement) =>
      (await ownerSql.query(statement)) as Record<string, unknown>[],
    label,
  );
  return { applicationUrl, ownerUrl };
}

function reasonsTheConnectionsAreNotAPair(
  application: OpenedRole,
  owner: OpenedRole,
): string[] {
  const databaseName = application.facts.databaseName;
  return [
    ...reasonsTheConnectionIsNotTheApplicationRole(application.facts).map(
      (reason) => `the application connection: ${reason}`,
    ),
    ...(application.bypassesRowSecurity
      ? ["the application connection holds BYPASSRLS"]
      : []),
    ...(owner.bypassesRowSecurity
      ? []
      : [
          "the owner connection does not hold BYPASSRLS, so it cannot plant under forced row security",
        ]),
    ...(databaseName === owner.facts.databaseName
      ? []
      : ["the two connections reach different databases"]),
    ...(ALLOWED_TEST_DATABASE_NAMES.includes(databaseName)
      ? []
      : [
          `the database is ${printListedName(databaseName, ALLOWED_TEST_DATABASE_NAMES)}, ` +
            `not one of ${ALLOWED_TEST_DATABASE_NAMES.join(", ")}`,
        ]),
  ];
}

function requiredVariable(name: ConnectionVariableName): string {
  const value = process.env[name]?.trim();
  if (value === undefined || value === "") {
    throw new Error(
      `Refusing to run: ${name} is not set. This file plants as the owner and probes as the application role, so it ` +
        `needs ${APPLICATION_URL_VARIABLE} (the application role) and ${OWNER_URL_VARIABLE} (the owner) for one test ` +
        `database. Nothing was written.`,
    );
  }
  return value;
}

async function readRole(sql: Sql): Promise<OpenedRole> {
  const facts = await readConnectionFacts(sql);
  const [row] = (await sql`
    select rolbypassrls from pg_roles where rolname = current_user
  `) as { rolbypassrls: boolean }[];
  return { facts, bypassesRowSecurity: row?.rolbypassrls === true };
}

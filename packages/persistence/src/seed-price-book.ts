import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { SAMPLE_PRICE_BOOK } from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";

import {
  isJsonObject,
  isMintedId,
  stampedWithVersion,
} from "./dashboard-store-shapes.js";
import { loadEnvLocal } from "./load-env.js";
import {
  MigrationExecutionError,
  describeErrorType,
  isPrintableFailure,
} from "./migration-errors.js";
import {
  assertDeclaredEnvironmentReaches,
  printReachedDatabaseName,
  readDeclaredEnvironment,
} from "./migration-target.js";
import { NeonOrganizationDirectory } from "./neon-organization-directory.js";
import type { Row } from "./neon-row-guards.js";
import { assertConnectionUrlOpens, databaseNameOf } from "./open-database.js";
import type { ConnectionVariableName } from "./open-database.js";
import { EVERY } from "./organization-directory.js";
import type { Organization } from "./organization-directory.js";
import { seedPriceBookStatement } from "./price-book-statements.js";
import { readMigrationDatabaseUrl } from "./read-database-url.js";
import { openScopedExecutor } from "./scoped-executor.js";

/** The first version's authored text: a number and no note, so the seed puts no wording of the shop's own in history. */
export const SEED_VERSION_LABEL = "Versiunea 1";
export const SEED_VERSION_NOTE = "";

export interface SeedPriceBookRequest {
  readonly connectionUrl: string;
  /** The variable the connection string was read from, so a refusal of a malformed one names it and never the value. */
  readonly readFrom?: ConnectionVariableName;
  /** The manufacturer whose book is seeded, by the slug its row in `organizations` holds. */
  readonly organizationSlug: string;
  /** The owner's account, recorded as the version's publisher. It must exist, in that organization. */
  readonly ownerAccountId: string;
  /** The book to publish as version 1, stored whole except that its `version` becomes the version's id. */
  readonly book: unknown;
}

export type SeedPriceBookResult =
  | { readonly kind: "seeded"; readonly versionId: string }
  | { readonly kind: "refused"; readonly reason: SeedRefusal };

export type SeedRefusal =
  | "unknown-organization"
  | "versions-exist"
  | "unknown-owner-account";

/**
 * Publishes the first version of one organization's book (ADR 0178 A-10). Owner-run on `MIGRATION_DATABASE_URL`, no
 * part of the application: it refuses when the organization holds any version, so it never replaces a book, and
 * records the owner's account, which must belong to the organization, as the publisher. It writes no audit row, as no
 * staff member acts. The statement is sent once and never repeated.
 */
export async function seedPriceBook(
  request: SeedPriceBookRequest,
): Promise<SeedPriceBookResult> {
  const { connectionUrl, readFrom, organizationSlug, ownerAccountId, book } =
    request;
  if (!isMintedId(ownerAccountId) || !isJsonObject(book)) {
    throw new MigrationExecutionError(
      "The seed needs the owner's account id (21 characters of A-Z, a-z, 0-9, _ and -) and a book that is an object.",
    );
  }
  assertConnectionUrlOpens(connectionUrl, readFrom);
  const organization = await manufacturerOfSlug(
    connectionUrl,
    organizationSlug,
  );
  if (organization === undefined) {
    return { kind: "refused", reason: "unknown-organization" };
  }
  const versionId = nanoid();
  const rows = await openScopedExecutor(
    organization.id,
    connectionUrl,
  ).queryOne(
    (scope) =>
      seedPriceBookStatement(scope, {
        versionId,
        label: SEED_VERSION_LABEL,
        note: SEED_VERSION_NOTE,
        bookJson: JSON.stringify(stampedWithVersion(versionId, book)),
        ownerAccountId,
      }),
    { repeat: "never" },
  );
  const row = onlyRowOf(rows);
  if (row["seeded_id"] === versionId) return { kind: "seeded", versionId };
  return {
    kind: "refused",
    reason:
      row["are_versions_present"] === true
        ? "versions-exist"
        : "unknown-owner-account",
  };
}

/**
 * The manufacturer with this slug, whatever its status: an organization is minted only from a directory row, never from
 * a literal. A slug no manufacturer holds is `undefined`.
 */
async function manufacturerOfSlug(
  connectionUrl: string,
  slug: string,
): Promise<Organization | undefined> {
  const manufacturers = await new NeonOrganizationDirectory(
    connectionUrl,
  ).listOrganizations({ kinds: ["manufacturer"], statuses: EVERY });
  return manufacturers.find((organization) => organization.slug === slug);
}

/** The statement answers exactly one row; anything else is not its reply, and the seed says so without quoting it. */
function onlyRowOf(rows: readonly Row[]): Row {
  const [row, ...others] = rows;
  if (row === undefined || others.length > 0) {
    throw new MigrationExecutionError(
      "The seed statement did not answer with the one row it is written to give, so nothing is known of what it wrote.",
    );
  }
  return row;
}

const REFUSAL_TEXT: Readonly<Record<SeedRefusal, string>> = {
  "unknown-organization":
    "no manufacturer has the slug given, so the seed wrote nothing.",
  "versions-exist":
    "a price book version already exists in that organization, so the seed wrote nothing. It never replaces a book.",
  "unknown-owner-account":
    "no account of that organization has the id given as the owner's, so the seed wrote nothing.",
};

/** The one operator-facing line a seed run prints: what happened and against which database, never the connection. */
export function describeSeedResult(
  result: SeedPriceBookResult,
  databaseName: string,
): string {
  return result.kind === "seeded"
    ? `[seed-price-book] published version 1 against ${databaseName}.`
    : `[seed-price-book] refused against ${databaseName}: ${REFUSAL_TEXT[result.reason]}`;
}

/** The one line a failed run prints. Never the error object or its `cause`: a driver error's properties are where a
 *  connection string hides. */
export function describeSeedFailure(error: unknown): string {
  return isPrintableFailure(error)
    ? `[seed-price-book] ${error.name}: ${error.message}`
    : `[seed-price-book] the seed failed with an unexpected ${describeErrorType(error)}.`;
}

const USAGE =
  "Usage: pnpm --filter @lemnaria/persistence run seed-price-book " +
  "<environment> <organization-slug> <owner-account-id>.";

/** The organization's slug, the command's second argument. Required: a seed does not guess whose book it publishes. */
export function readOrganizationSlug(argv: readonly string[]): string {
  const given = argv[3]?.trim();
  if (given === undefined || given === "") {
    throw new MigrationExecutionError(
      `seed-price-book needs the organization's slug after the environment. ${USAGE}`,
    );
  }
  return given;
}

/** The owner's account id, the command's third argument. Required: a seed with no stated publisher is not run. */
export function readOwnerAccountId(argv: readonly string[]): string {
  const given = argv[4]?.trim();
  if (given === undefined || given === "") {
    throw new MigrationExecutionError(
      `seed-price-book needs the owner's account id after the organization's slug. ${USAGE}`,
    );
  }
  return given;
}

// Compared as filesystem paths, as `migrate.ts` does: `import.meta.url` percent-encodes a space and `process.argv[1]`
// does not (ADR 0013).
const invokedPath = process.argv[1];
const isDirectCliInvocation =
  invokedPath !== undefined &&
  resolve(fileURLToPath(import.meta.url)) === resolve(invokedPath);

if (isDirectCliInvocation) {
  loadEnvLocal();
  try {
    const environment = readDeclaredEnvironment(
      process.argv,
      "seed-price-book",
    );
    const organizationSlug = readOrganizationSlug(process.argv);
    const ownerAccountId = readOwnerAccountId(process.argv);
    const connectionUrl = readMigrationDatabaseUrl();
    const databaseName = databaseNameOf(connectionUrl);
    assertDeclaredEnvironmentReaches({ environment, databaseName });

    const result = await seedPriceBook({
      connectionUrl,
      readFrom: "MIGRATION_DATABASE_URL",
      organizationSlug,
      ownerAccountId,
      book: SAMPLE_PRICE_BOOK,
    });
    console.log(
      describeSeedResult(
        result,
        printReachedDatabaseName({ databaseName, environment }),
      ),
    );
    if (result.kind === "refused") process.exitCode = 1;
  } catch (error) {
    // Only the error's own name and message reach the operator, as `migrate.ts` prints them: a driver error's properties
    // are where a connection string hides.
    console.error(describeSeedFailure(error));
    process.exitCode = 1;
  }
}

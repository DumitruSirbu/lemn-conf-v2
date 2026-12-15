import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MigrationExecutionError } from "../src/migration-errors.js";
import { ScopedExecutorError } from "../src/scoped-executor.js";
import {
  SEED_VERSION_LABEL,
  SEED_VERSION_NOTE,
  describeSeedFailure,
  describeSeedResult,
  readOrganizationSlug,
  readOwnerAccountId,
  seedPriceBook,
} from "../src/seed-price-book.js";
import { statementsSentThroughTheExecutor } from "./support/executor-sent-statements.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { spawnPersistenceCli } from "./support/spawn-persistence-cli.js";

vi.mock("nanoid", () => ({ nanoid: () => "000000000000000000001" }));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The owner-run seed (A-10, S-b1), read with no database: the one statement it sends, what it makes of each reply, and
 * the command's wiring. That the seed refuses on a table that holds a version, and leaves it byte-identical, is shown on
 * the statement's text here and on a real table in `neon-price-book-store.live.test.ts`.
 */
const OWNER = "O".repeat(21);
const SLUG = "acme-kitchens";
const ORGANIZATION = 7;
const MANUFACTURERS = [
  {
    id: "2",
    slug: "lemnaria",
    kind: "manufacturer",
    display_name: "Lemnaria",
    status: "active",
  },
  {
    id: String(ORGANIZATION),
    slug: SLUG,
    kind: "manufacturer",
    display_name: "Acme",
    status: "active",
  },
];
const BOOK = { version: "sample", amountsProvisional: true };
const URL_FOR_THE_DRIVER =
  "postgres://owner:secret@db.example.invalid/lemn-conf-test";
const SOURCE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

const SEEDED_ROW = {
  seeded_id: "000000000000000000001",
  are_versions_present: false,
};

/** Queues the directory's answer, then the seed statement's: the seed asks which organization has the slug first. */
function answerSeedWith(reply: unknown): void {
  answerQueryWith(MANUFACTURERS);
  answerQueryWith(reply);
}

function seed(overrides: Record<string, unknown> = {}) {
  return seedPriceBook({
    connectionUrl: URL_FOR_THE_DRIVER,
    organizationSlug: SLUG,
    ownerAccountId: OWNER,
    book: BOOK,
    ...overrides,
  });
}

function normalised(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The one statement the seed sent through its executor, after the transaction's context statement. */
function seedStatement() {
  const [statement, ...others] = statementsSentThroughTheExecutor();
  if (statement === undefined || others.length > 0) {
    throw new Error("the seed did not send exactly one statement");
  }
  return statement;
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("the seed statement", () => {
  it("is one statement that inserts version 1 only while no version exists and the owner's account does", async () => {
    answerSeedWith([SEEDED_ROW]);

    const result = await seed();

    expect(result).toEqual({
      kind: "seeded",
      versionId: "000000000000000000001",
    });
    expect(statementsSentThroughTheExecutor()).toHaveLength(1);
    const text = normalised(seedStatement().text);
    expect(text).toContain(
      "insert into price_book_versions ( organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id )",
    );
    expect(text).toContain(
      "where not exists (select 1 from price_book_versions where organization_id = ?::bigint) and exists ( select 1 from accounts where organization_id = ?::bigint and id = ?::text )",
    );
    expect(text).toContain(
      "select ?::bigint, ?::text, 1, ?::text, ?::text, ?::jsonb, '[]'::jsonb, 0, ?::text",
    );
  });

  it("records the owner's account id it was given as the publisher, and the book whole", async () => {
    answerSeedWith([SEEDED_ROW]);

    await seed();

    expect(seedStatement().values).toEqual([
      ORGANIZATION,
      "000000000000000000001",
      SEED_VERSION_LABEL,
      SEED_VERSION_NOTE,
      JSON.stringify({ ...BOOK, version: "000000000000000000001" }),
      OWNER,
      ORGANIZATION,
      ORGANIZATION,
      OWNER,
      "000000000000000000001",
      ORGANIZATION,
      ORGANIZATION,
    ]);
  });

  it("stores the book with its version set to the minted version id, whatever version it carried (R1-Q2)", async () => {
    answerSeedWith([SEEDED_ROW]);

    await seed({ book: { ...BOOK, version: "sample-2026-09", extra: 1 } });

    const stored: unknown = JSON.parse(String(seedStatement().values[4]));
    expect(stored).toEqual({
      ...BOOK,
      extra: 1,
      version: "000000000000000000001",
    });
  });

  it("does not change the book it was handed", async () => {
    answerSeedWith([SEEDED_ROW]);
    const handed = { ...BOOK, version: "sample-2026-09" };

    await seed({ book: handed });

    expect(handed).toEqual({ ...BOOK, version: "sample-2026-09" });
  });

  it("writes no staff audit row and no availability row, and deletes nothing", async () => {
    answerSeedWith([SEEDED_ROW]);

    await seed();

    const text = normalised(seedStatement().text);
    expect(text).not.toMatch(
      /staff_audit_events|catalogue_availability|\bdelete\b|\btruncate\b|\bon conflict\b/,
    );
  });

  it("points the draft at the seeded version and changes nothing else of the draft, and only when it seeded", async () => {
    answerSeedWith([SEEDED_ROW]);

    await seed();

    const text = normalised(seedStatement().text);
    expect(text).toContain(
      "based as ( update price_book_draft set base_version_id = ?::text where organization_id = ?::bigint and exists (select 1 from seeded) returning singleton )",
    );
    expect(text.match(/\bupdate\b/g)).toHaveLength(1);
  });

  it("states no amount, percentage or 'inclus' in the text it publishes (ADR 0106 Amendment A)", () => {
    for (const text of [SEED_VERSION_LABEL, SEED_VERSION_NOTE]) {
      expect(text).not.toMatch(/%|inclus|\blei\b|\bmdl\b/i);
    }
  });
});

describe("a connection string the seed cannot open", () => {
  const MALFORMED = "not-a-connection-string-SECRET-5d2";

  it("is refused naming the variable it was read from, never its value, before anything is sent", async () => {
    const failure: unknown = await seed({
      connectionUrl: MALFORMED,
      readFrom: "MIGRATION_DATABASE_URL",
    }).catch((caught: unknown) => caught);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain("MIGRATION_DATABASE_URL");
    expect((failure as Error).message).not.toContain("SECRET-5d2");
    expect(queryDriver.statements).toHaveLength(0);
    expect(queryDriver.transactions).toHaveLength(0);
  });
});

describe("what the seed makes of the reply", () => {
  it("refuses, writing nothing, when a version exists", async () => {
    answerSeedWith([{ seeded_id: null, are_versions_present: true }]);

    expect(await seed()).toEqual({ kind: "refused", reason: "versions-exist" });
  });

  it("refuses when the owner's account is unknown", async () => {
    answerSeedWith([{ seeded_id: null, are_versions_present: false }]);

    expect(await seed()).toEqual({
      kind: "refused",
      reason: "unknown-owner-account",
    });
  });

  it("refuses, writing nothing and asking nothing of the book, when no manufacturer has the slug", async () => {
    answerQueryWith(MANUFACTURERS);

    expect(await seed({ organizationSlug: "no-such-slug" })).toEqual({
      kind: "refused",
      reason: "unknown-organization",
    });
    expect(statementsSentThroughTheExecutor()).toHaveLength(0);
  });

  it("finds the organization among the manufacturers of every status, and asks the directory for nothing else", async () => {
    answerSeedWith([SEEDED_ROW]);

    await seed();

    const [listing] = queryDriver.statements;
    expect(normalised(listing?.text ?? "")).toContain(
      "from organizations where (?::boolean or kind = any(?::text[])) and (?::boolean or status = any(?::text[]))",
    );
    expect(listing?.values).toEqual([false, ["manufacturer"], true, []]);
  });

  it("names the organization the slug belongs to in the transaction's context and in the statement, and no other", async () => {
    answerSeedWith([SEEDED_ROW]);

    await seed();

    const [transaction] = queryDriver.transactions;
    expect(transaction?.statements[0]?.values).toEqual([ORGANIZATION]);
    expect(
      seedStatement().values.filter((value) => value === ORGANIZATION),
    ).toHaveLength(5);
  });

  it("sends the seed once and never repeats it after an empty reply, which would seed twice", async () => {
    answerQueryWith(MANUFACTURERS);
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));

    await expect(seed()).rejects.toBeInstanceOf(ScopedExecutorError);

    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("passes the executor's failure on, which carries the constraint that refused the insert and no driver text", async () => {
    answerQueryWith(MANUFACTURERS);
    failQueryWith(
      Object.assign(new NeonDbError("driver text SECRET-9c1"), {
        code: "23505",
        constraint: "price_book_versions_organization_sequence_number_unique",
      }),
    );

    const failure: unknown = await seed().catch((caught: unknown) => caught);

    expect(failure).toBeInstanceOf(ScopedExecutorError);
    expect(failure).toMatchObject({
      failure: "database",
      constraint: "price_book_versions_organization_sequence_number_unique",
    });
    expect(describeSeedFailure(failure)).not.toContain("SECRET-9c1");
  });

  it.each([[[]], [[SEEDED_ROW, SEEDED_ROW]]])(
    "does not take %j for its reply",
    async (reply) => {
      answerSeedWith(reply);

      await expect(seed()).rejects.toBeInstanceOf(MigrationExecutionError);
    },
  );

  it("does not take a reply that is not rows for its reply", async () => {
    answerSeedWith("rows");

    await expect(seed()).rejects.toBeInstanceOf(ScopedExecutorError);
  });

  it.each([
    ["an owner id of the wrong length", { ownerAccountId: "short" }],
    ["an owner id outside the alphabet", { ownerAccountId: "!".repeat(21) }],
    ["a book that is an array", { book: [] }],
    ["no book", { book: undefined }],
  ])("sends nothing for %s", async (_name, overrides) => {
    await expect(seed(overrides)).rejects.toBeInstanceOf(
      MigrationExecutionError,
    );

    expect(queryDriver.statements).toHaveLength(0);
    expect(queryDriver.transactions).toHaveLength(0);
  });
});

describe("what the command prints", () => {
  it("says what it did and where, and names the refusal", () => {
    expect(
      describeSeedResult({ kind: "seeded", versionId: "x" }, "preview"),
    ).toBe("[seed-price-book] published version 1 against preview.");
    expect(
      describeSeedResult(
        { kind: "refused", reason: "versions-exist" },
        "preview",
      ),
    ).toContain(
      "already exists in that organization, so the seed wrote nothing",
    );
    expect(
      describeSeedResult(
        { kind: "refused", reason: "unknown-organization" },
        "preview",
      ),
    ).toContain("no manufacturer has the slug given");
  });

  it("prints a failure by its name and message when it is this package's own, and by its type when it is not", () => {
    expect(
      describeSeedFailure(new MigrationExecutionError("needs an id")),
    ).toBe("[seed-price-book] MigrationExecutionError: needs an id");
    const driverError = Object.assign(new Error("postgres://u:pw@h/db"), {
      name: "NeonDbError",
    });
    expect(describeSeedFailure(driverError)).toBe(
      "[seed-price-book] the seed failed with an unexpected NeonDbError.",
    );
  });

  it("needs the organization's slug as the second argument and the owner's account id as the third", () => {
    const given = ["node", "seed", "preview", ` ${SLUG} `, ` ${OWNER} `];

    expect(readOrganizationSlug(given)).toBe(SLUG);
    expect(readOwnerAccountId(given)).toBe(OWNER);
    for (const missing of [
      ["node", "seed", "preview"],
      ["node", "seed", "preview", "  "],
    ]) {
      expect(() => readOrganizationSlug(missing)).toThrow(
        MigrationExecutionError,
      );
    }
    for (const missing of [
      ["node", "seed", "preview", SLUG],
      ["node", "seed", "preview", SLUG, "  "],
      ["node", "seed", "preview", OWNER],
    ]) {
      expect(() => readOwnerAccountId(missing)).toThrow(
        MigrationExecutionError,
      );
    }
  });
});

describe("the command's wiring, as migrate.ts wires its own", () => {
  const MISMATCH_URL =
    "postgres://probe-user:probe-secret-7f3a@db.example.invalid/lemn-conf-v2";

  it("is a script of the package", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(SOURCE_DIR, "..", "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };

    expect(manifest.scripts["seed-price-book"]).toBe(
      "tsx src/seed-price-book.ts",
    );
  });

  it("checks the declared environment against the database before it connects, by source order", () => {
    const source = readFileSync(
      resolve(SOURCE_DIR, "seed-price-book.ts"),
      "utf8",
    );
    const cli = source.slice(source.indexOf("if (isDirectCliInvocation)"));

    const checkIndex = cli.indexOf("assertDeclaredEnvironmentReaches(");
    expect(checkIndex).toBeGreaterThan(-1);
    expect(cli.indexOf("seedPriceBook(")).toBeGreaterThan(checkIndex);
    expect(cli).toContain("readMigrationDatabaseUrl()");
    expect(source).not.toContain('DATABASE_URL"]');
  });

  it.each([
    ["no environment at all", []],
    ["an environment and no slug", ["preview"]],
    ["an environment and a slug and no owner", ["preview", SLUG]],
  ])("sends nothing for %s", async (_name, args) => {
    const result = await spawnPersistenceCli("src/seed-price-book.ts", args, {
      MIGRATION_DATABASE_URL: MISMATCH_URL,
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^\[seed-price-book\] /);
    expect(result.stdout).toBe("");
    expect(result.stderr).not.toContain("probe-secret-7f3a");
  });

  it("refuses an environment the database it would reach does not belong to, before it connects", async () => {
    const result = await spawnPersistenceCli(
      "src/seed-price-book.ts",
      ["preview", SLUG, OWNER],
      { MIGRATION_DATABASE_URL: MISMATCH_URL },
    );

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("MigrationTargetMismatchError");
    expect(result.stdout).toBe("");
    for (const secret of [
      "probe-user",
      "probe-secret-7f3a",
      "db.example.invalid",
    ]) {
      expect(result.stderr).not.toContain(secret);
    }
  });
});

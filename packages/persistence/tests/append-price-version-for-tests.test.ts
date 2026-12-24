import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appendPriceVersionForTests } from "../src/append-price-version-for-tests.js";
import { referencesWithoutAnOrganizationPredicate } from "./support/organization-predicate-census.js";
import { statementsSentThroughTheExecutor } from "./support/executor-sent-statements.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { LISTED_TEST_URL } from "./support/listed-test-database.js";
import {
  answerQueryWith as answerWith,
  queryDriver,
  resetQueryDriver as resetDriver,
} from "./support/mocked-neon-query-driver.js";
import { parseOrganizationId } from "../src/organization-directory.js";

vi.mock("nanoid", () => ({ nanoid: () => "000000000000000000001" }));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The test-only appender (plan S2, recorded choice b), read with no database: the one statement it sends, what it makes of
 * the reply, and that it refuses what is not a book and a publisher before it connects. That it appends a version at the
 * next sequence number on a real table is shown in `neon-price-book-store.live.test.ts`.
 */
const APPLICATION_URL =
  "postgresql://owner:secret@host.neon.tech/neondb?sslmode=require";
const TEST_URL = LISTED_TEST_URL;
const PUBLISHER = "P".repeat(21);
const BOOK = { version: "a test book" };
const VERSION_ID = "000000000000000000001";
/** A test organization: the helper stamps whichever organization it is given, and the Lemnaria arm is one of them. */
const ORGANIZATION = parseOrganizationId(7);

function normalised(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

beforeEach(() => {
  resetDriver();
  vi.stubEnv("DATABASE_URL", APPLICATION_URL);
  vi.stubEnv("TEST_DATABASE_URL", TEST_URL);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function sentInsert() {
  const [statement, ...others] = statementsSentThroughTheExecutor();
  if (statement === undefined || others.length > 0) {
    throw new Error("the helper did not send exactly one statement");
  }
  return statement;
}

describe("appendPriceVersionForTests", () => {
  it("sends one insert that appends at the sequence number after the newest, stamped with the organization, with the book whole and the publisher it was given", async () => {
    answerWith([{ id: VERSION_ID, sequence_number: "8" }]);

    const appended = await appendPriceVersionForTests(
      ORGANIZATION,
      BOOK,
      PUBLISHER,
    );

    expect(appended).toEqual({ versionId: VERSION_ID, sequenceNumber: 8 });
    const statement = sentInsert();
    expect(normalised(statement.text)).toBe(
      "insert into price_book_versions ( organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id ) " +
        "select ?::bigint, ?::text, coalesce(max(sequence_number), 0) + 1, ?::text, ''::text, ?::jsonb, '[]'::jsonb, 0, ?::text " +
        "from price_book_versions where organization_id = ?::bigint returning id, sequence_number::text as sequence_number",
    );
    expect(statement.values).toEqual([
      ORGANIZATION,
      VERSION_ID,
      "Test version",
      JSON.stringify({ ...BOOK, version: VERSION_ID }),
      PUBLISHER,
      ORGANIZATION,
    ]);
  });

  it("stamps the organization it is handed, and none it is not: the Lemnaria arm and a test organization differ in that value alone", async () => {
    answerWith([{ id: VERSION_ID, sequence_number: "2" }]);
    await appendPriceVersionForTests(LEMNARIA_ORGANIZATION, BOOK, PUBLISHER);

    expect(sentInsert().values[0]).toBe(LEMNARIA_ORGANIZATION);
    expect(sentInsert().values.at(-1)).toBe(LEMNARIA_ORGANIZATION);
    expect(queryDriver.transactions[0]?.statements[0]?.values).toEqual([
      LEMNARIA_ORGANIZATION,
    ]);
  });

  it("is sent once, and never repeated after a reply it did not understand", async () => {
    answerWith([]);

    await expect(
      appendPriceVersionForTests(ORGANIZATION, BOOK, PUBLISHER),
    ).rejects.toThrow(/did not append one version/);

    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("numbers from the organization's own newest version: its one read of the table names the organization, so another's numbers are not skipped (0049)", async () => {
    answerWith([{ id: VERSION_ID, sequence_number: "1" }]);

    await appendPriceVersionForTests(ORGANIZATION, BOOK, PUBLISHER);

    expect(referencesWithoutAnOrganizationPredicate(sentInsert().text)).toEqual(
      [],
    );
    expect(normalised(sentInsert().text)).toContain(
      "coalesce(max(sequence_number), 0) + 1",
    );
    expect(normalised(sentInsert().text)).toContain(
      "from price_book_versions where organization_id = ?::bigint returning",
    );
  });

  it("stores the book with its version set to the new version's id, whatever version it carried (R1-Q2)", async () => {
    answerWith([{ id: VERSION_ID, sequence_number: "2" }]);
    const handed = { version: "something else", rate: 3 };

    await appendPriceVersionForTests(ORGANIZATION, handed, PUBLISHER);

    expect(JSON.parse(String(sentInsert().values[3]))).toEqual({
      version: VERSION_ID,
      rate: 3,
    });
    expect(handed.version).toBe("something else");
  });

  it("names only the columns the grants of 0023 and 0046 give, and updates, deletes and replaces nothing", async () => {
    answerWith([{ id: VERSION_ID, sequence_number: "1" }]);

    await appendPriceVersionForTests(ORGANIZATION, BOOK, PUBLISHER);

    const text = normalised(sentInsert().text);
    expect(text).not.toContain("published_at");
    expect(text).not.toMatch(
      /\bupdate\b|\bdelete\b|\btruncate\b|\bon conflict\b|\bdrop\b/,
    );
    expect(text.match(/price_book_versions/g)).toHaveLength(2);
  });

  it.each([
    ["a book that is an array", [], PUBLISHER],
    ["a book that is a string", "a book", PUBLISHER],
    ["no book", undefined, PUBLISHER],
    ["a publisher of the wrong length", BOOK, "short"],
    ["a publisher outside the alphabet", BOOK, "!".repeat(21)],
  ])("refuses %s before it connects", async (_name, book, publisher) => {
    await expect(
      appendPriceVersionForTests(ORGANIZATION, book, publisher),
    ).rejects.toThrow(/needs a book that is an object/);

    expect(queryDriver.transactions).toHaveLength(0);
  });

  it.each([
    ["no row", []],
    ["a row for another version", [{ id: "other", sequence_number: "1" }]],
    [
      "a sequence number that is not a whole number",
      [{ id: VERSION_ID, sequence_number: "x" }],
    ],
  ])("does not take %s for an appended version", async (_name, reply) => {
    answerWith(reply);

    await expect(
      appendPriceVersionForTests(ORGANIZATION, BOOK, PUBLISHER),
    ).rejects.toThrow(/did not append one version/);
  });

  it("refuses to run in production, and outside a test runner, and says its own name", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(
      appendPriceVersionForTests(ORGANIZATION, BOOK, PUBLISHER),
    ).rejects.toThrow(
      /appendPriceVersionForTests was called with NODE_ENV=production/,
    );

    vi.stubEnv("NODE_ENV", "test");
    for (const marker of ["VITEST", "TEST_WORKER_INDEX", "PLAYWRIGHT_TEST"]) {
      vi.stubEnv(marker, "");
    }
    await expect(
      appendPriceVersionForTests(ORGANIZATION, BOOK, PUBLISHER),
    ).rejects.toThrow(
      /appendPriceVersionForTests was called outside a test runner/,
    );

    expect(queryDriver.transactions).toHaveLength(0);
  });
});

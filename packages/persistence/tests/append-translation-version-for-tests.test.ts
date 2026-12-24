import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appendTranslationVersionForTests } from "../src/append-translation-version-for-tests.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { statementsSentThroughTheExecutor } from "./support/executor-sent-statements.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { LISTED_TEST_URL } from "./support/listed-test-database.js";
import {
  answerQueryWith as answerWith,
  queryDriver,
  resetQueryDriver as resetDriver,
} from "./support/mocked-neon-query-driver.js";

vi.mock("nanoid", () => ({ nanoid: () => "000000000000000000001" }));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The test-only appender (M18 W6b, Table A), read with no database: the one statement it sends, which names the
 * organization and the number the caller chose and reads no table, what it makes of the reply, and that it refuses what
 * is not a publisher or a number before it connects. That it appends a version on a real table is shown in
 * `neon-translation-store.cross-organization.live.test.ts`, which plants through it.
 */
const APPLICATION_URL =
  "postgresql://owner:secret@host.neon.tech/neondb?sslmode=require";
const PUBLISHER = "P".repeat(21);
const VERSION_ID = "000000000000000000001";
const ORGANIZATION = parseOrganizationId(7);
const A_VERSION = {
  sequenceNumber: 500_017,
  texts: { ro: {} },
  reviews: {},
  publishedByAccountId: PUBLISHER,
};

function normalised(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

beforeEach(() => {
  resetDriver();
  vi.stubEnv("DATABASE_URL", APPLICATION_URL);
  vi.stubEnv("TEST_DATABASE_URL", LISTED_TEST_URL);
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

describe("appendTranslationVersionForTests", () => {
  it("sends one insert stamped with the organization, at the number it was given, with the documents and the publisher it was given", async () => {
    answerWith([{ id: VERSION_ID, sequence_number: "500017" }]);

    const appended = await appendTranslationVersionForTests(
      ORGANIZATION,
      A_VERSION,
    );

    expect(appended).toEqual({
      versionId: VERSION_ID,
      sequenceNumber: 500_017,
    });
    const statement = sentInsert();
    expect(normalised(statement.text)).toBe(
      "insert into translation_versions (organization_id, id, sequence_number, texts, reviews, change_count, published_by_account_id) " +
        "values (?::bigint, ?::text, ?::bigint, ?::jsonb, ?::jsonb, 0, ?::text) " +
        "returning id, sequence_number::text as sequence_number",
    );
    expect(statement.values).toEqual([
      ORGANIZATION,
      VERSION_ID,
      500_017,
      JSON.stringify({ ro: {} }),
      JSON.stringify({}),
      PUBLISHER,
    ]);
  });

  it("stamps the organization it is handed, and none it is not: the Lemnaria arm and a test organization differ in that value alone", async () => {
    answerWith([{ id: VERSION_ID, sequence_number: "2" }]);
    await appendTranslationVersionForTests(LEMNARIA_ORGANIZATION, {
      ...A_VERSION,
      sequenceNumber: 2,
    });

    expect(sentInsert().values[0]).toBe(LEMNARIA_ORGANIZATION);
    expect(queryDriver.transactions[0]?.statements[0]?.values).toEqual([
      LEMNARIA_ORGANIZATION,
    ]);
  });

  it("reads no table, so no number is taken from the versions of another organization", async () => {
    answerWith([{ id: VERSION_ID, sequence_number: "500017" }]);

    await appendTranslationVersionForTests(ORGANIZATION, A_VERSION);

    expect(normalised(sentInsert().text)).not.toMatch(
      /\bselect\b|\bmax\(|\bfrom\b/,
    );
  });

  it("is sent once, and never repeated after a reply it did not understand", async () => {
    answerWith([]);

    await expect(
      appendTranslationVersionForTests(ORGANIZATION, A_VERSION),
    ).rejects.toThrow(/did not append one version/);

    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("names only the columns the grants give, and updates, deletes and replaces nothing", async () => {
    answerWith([{ id: VERSION_ID, sequence_number: "1" }]);

    await appendTranslationVersionForTests(ORGANIZATION, A_VERSION);

    const text = normalised(sentInsert().text);
    expect(text).not.toContain("published_at");
    expect(text).not.toMatch(
      /\bupdate\b|\bdelete\b|\btruncate\b|\bon conflict\b|\bdrop\b/,
    );
  });

  it.each([
    ["a publisher of the wrong length", { publishedByAccountId: "short" }],
    [
      "a publisher outside the alphabet",
      { publishedByAccountId: "!".repeat(21) },
    ],
  ])("refuses %s before it connects", async (_name, overrides) => {
    await expect(
      appendTranslationVersionForTests(ORGANIZATION, {
        ...A_VERSION,
        ...overrides,
      }),
    ).rejects.toThrow(/needs a publisher account id of 21 characters/);

    expect(queryDriver.transactions).toHaveLength(0);
  });

  it.each([
    ["zero", 0],
    ["a negative number", -1],
    ["a fraction", 1.5],
    ["not a number", Number.NaN],
    ["beyond the safe integers", Number.MAX_SAFE_INTEGER + 1],
  ])(
    "refuses a sequence number that is %s before it connects",
    async (_name, sequenceNumber) => {
      await expect(
        appendTranslationVersionForTests(ORGANIZATION, {
          ...A_VERSION,
          sequenceNumber,
        }),
      ).rejects.toThrow(
        /needs a sequence number that is a positive whole number/,
      );

      expect(queryDriver.transactions).toHaveLength(0);
    },
  );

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
      appendTranslationVersionForTests(ORGANIZATION, A_VERSION),
    ).rejects.toThrow(/did not append one version/);
  });

  it("refuses to run in production, and outside a test runner, and says its own name", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(
      appendTranslationVersionForTests(ORGANIZATION, A_VERSION),
    ).rejects.toThrow(
      /appendTranslationVersionForTests was called with NODE_ENV=production/,
    );

    vi.stubEnv("NODE_ENV", "test");
    for (const marker of ["VITEST", "TEST_WORKER_INDEX", "PLAYWRIGHT_TEST"]) {
      vi.stubEnv(marker, "");
    }
    await expect(
      appendTranslationVersionForTests(ORGANIZATION, A_VERSION),
    ).rejects.toThrow(
      /appendTranslationVersionForTests was called outside a test runner/,
    );

    expect(queryDriver.transactions).toHaveLength(0);
  });
});

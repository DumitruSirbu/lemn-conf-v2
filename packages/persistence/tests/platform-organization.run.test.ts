import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MigrationExecutionError } from "../src/migration-errors.js";
import { InvalidConnectionUrlError } from "../src/open-database.js";
import {
  PlatformOutcomeUnknownError,
  runPlatformCommand,
} from "../src/platform-organization.js";
import type {
  PlatformCommand,
  PlatformResult,
} from "../src/platform-organization.js";
import { describePlatformFailure } from "../src/platform-organization-report.js";
import {
  answerQueryWith,
  answerTransactionWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { markersFoundOn } from "./support/leaked-connection-markers.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * `runPlatformCommand` over the recording driver: what each action makes of each reply, and how often it sends. No
 * network: the driver is replaced, and the connection string names a host that resolves to nothing.
 */
const DATABASE = "lemn_conf_m23_test";
const URL_FOR_THE_DRIVER = `postgres://owner:FAKEPASSWORD_8B@fakehost-8b.invalid/${DATABASE}`;
const TARGET = {
  connectionUrl: URL_FOR_THE_DRIVER,
  databaseName: DATABASE,
  environment: DATABASE,
};

const run = (command: PlatformCommand): Promise<PlatformResult> =>
  runPlatformCommand({ target: TARGET, command });
const suspend = (): Promise<PlatformResult> =>
  run({ kind: "suspend", slug: "acme" });

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

const ROW = {
  is_expected_database: true,
  id: "7",
  slug: "acme",
  kind: "manufacturer",
  display_name: "Acme",
  status_before: "active",
  status_after: "suspended",
  outcome: "change",
};

const NO_ORGANIZATION = (isExpectedDatabase: boolean) => ({
  is_expected_database: isExpectedDatabase,
  id: null,
  slug: null,
  kind: null,
  display_name: null,
  status_before: null,
  status_after: null,
  outcome: null,
});

async function failureOf(attempt: () => Promise<unknown>): Promise<unknown> {
  try {
    await attempt();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("a status change", () => {
  it("answers changed, with the status the row had and the one it has, from one statement sent once", async () => {
    answerQueryWith([ROW]);

    const result = await suspend();

    expect(result).toMatchObject({
      kind: "changed",
      action: "suspend",
      statusAfter: "suspended",
      organization: { id: 7, slug: "acme", status: "active" },
    });
    expect(queryDriver.statements).toHaveLength(1);
    expect(queryDriver.transactions).toHaveLength(0);
  });

  it.each([
    [
      "already",
      { ...ROW, status_before: "suspended", outcome: "already" },
      "unchanged",
    ],
  ])(
    "answers %s as a repeat that wrote nothing",
    async (_outcome, row, kind) => {
      answerQueryWith([row]);

      expect(await suspend()).toMatchObject({ kind });
    },
  );

  it.each([
    ["refused-fallback", "fallback", {}],
    ["refused-kind", "not-a-manufacturer", { kind: "consumer" }],
    [
      "refused-status",
      "unknown-status",
      { status_before: "archived", status_after: "archived" },
    ],
  ])(
    "answers %s as a refusal for %s, with the organization it found",
    async (outcome, reason, found) => {
      answerQueryWith([{ ...ROW, status_after: "active", outcome, ...found }]);

      expect(await suspend()).toMatchObject({
        kind: "refused",
        reason,
        organization: { slug: "acme" },
      });
    },
  );

  it("tells a slug nobody has from a database that is not the one named", async () => {
    answerQueryWith([NO_ORGANIZATION(true)]);
    answerQueryWith([NO_ORGANIZATION(false)]);

    expect(await suspend()).toEqual({
      kind: "refused",
      action: "suspend",
      reason: "unknown-organization",
    });
    expect(await suspend()).toEqual({
      kind: "refused",
      action: "suspend",
      reason: "wrong-database",
    });
  });

  it.each([
    ["no row", []],
    ["two rows, as a doubled reply", [ROW, ROW]],
    ["not rows", "ok"],
    ["a row with no answer about the database", [{}]],
    [
      "an answer about the database that is not a boolean",
      [{ ...ROW, is_expected_database: "t" }],
    ],
    ["no outcome beside a row that has an id", [{ ...ROW, outcome: null }]],
    ["a row of another slug than the one asked", [{ ...ROW, slug: "other" }]],
    [
      "a database that is not the one named, beside an organization",
      [{ ...ROW, is_expected_database: false }],
    ],
    [
      "a refusal that moved the status",
      [{ ...ROW, outcome: "refused-fallback" }],
    ],
    ["a row that is not an organization", [{ ...ROW, kind: "enterprise" }]],
    [
      "a change whose status after is not the one asked",
      [{ ...ROW, status_after: "active" }],
    ],
    ["an outcome nobody knows", [{ ...ROW, outcome: "maybe" }]],
  ])(
    "takes %s for an outcome it does not know, and says it ran once and may have been applied",
    async (_name, reply) => {
      answerQueryWith(reply);

      const failure = await failureOf(suspend);

      expect(failure).toBeInstanceOf(PlatformOutcomeUnknownError);
      expect((failure as Error).message).toContain("is not known");
      expect((failure as Error).message).toContain(
        "may or may not have been applied",
      );
      expect((failure as Error).message).not.toMatch(/nothing (was )?changed/i);
      expect((failure as Error).message).toContain("lemn_conf_m23_test");
    },
  );

  it.each([
    ["an empty reply", () => new SyntaxError("Unexpected end of JSON input")],
    [
      "the proxy's cold-start refusal",
      () => new NeonDbError('{"neon:retryable":true}'),
    ],
    ["a lost connection", () => new TypeError("terminated")],
  ])(
    "is sent once after %s, which would have been repeated for a read",
    async (_name, error) => {
      failQueryWith(error());

      const failure = await failureOf(suspend);

      expect(failure).toBeInstanceOf(PlatformOutcomeUnknownError);
      expect(queryDriver.statements).toHaveLength(1);
    },
  );

  it("ends with the failure's code when there is one, and never with its message", async () => {
    const denied = new NeonDbError("permission denied for table organizations");
    denied.code = "42501";
    failQueryWith(denied);

    const { message } = (await failureOf(suspend)) as Error;

    expect(message).toMatch(/The failure's code is 42501\.$/);
    expect(message).not.toContain("permission denied");
  });

  it("keeps a connection string out of every surface of a failure, whatever the driver put in it", async () => {
    const driverError = Object.assign(
      new NeonDbError(`failed for ${URL_FOR_THE_DRIVER}`),
      {
        code: "57P01",
        detail: URL_FOR_THE_DRIVER,
      },
    );
    driverError.cause = new Error(URL_FOR_THE_DRIVER);
    failQueryWith(driverError);

    const failure = await failureOf(suspend);

    expect(markersFoundOn(failure)).toEqual([]);
    expect(markersFoundOn(describePlatformFailure(failure))).toEqual([]);
    expect(failure).toHaveProperty("cause", {
      name: "NeonDbError",
      code: "57P01",
    });
  });

  it("refuses a connection string the opener refuses before sending anything, naming the variable", async () => {
    const failure = await failureOf(() =>
      runPlatformCommand({
        target: {
          ...TARGET,
          connectionUrl: "FAKEPASSWORD_8B not a url",
          readFrom: "MIGRATION_DATABASE_URL",
        },
        command: { kind: "suspend", slug: "acme" },
      }),
    );

    expect(failure).toBeInstanceOf(InvalidConnectionUrlError);
    expect(markersFoundOn(failure)).toEqual([]);
    expect(queryDriver.statements).toHaveLength(0);
  });
});

describe("a listing", () => {
  const LISTED = (
    id: string,
    slug: string,
    kind: string,
    name: string,
    isFallback = false,
  ) => ({
    is_expected_database: true,
    id,
    slug,
    kind,
    display_name: name,
    status: "active",
    is_fallback: isFallback,
  });

  it("answers every organization with its fallback flag", async () => {
    answerQueryWith([
      LISTED("1", "platform", "consumer", "Consumer platform"),
      LISTED("2", "lemnaria", "manufacturer", "Lemnaria", true),
    ]);

    const result = await run({ kind: "list" });

    expect(result).toMatchObject({
      kind: "listed",
      organizations: [
        { id: 1, isFallback: false },
        { id: 2, isFallback: true },
      ],
    });
  });

  it("answers an empty table as an empty list and a database that is not the one named as a refusal", async () => {
    answerQueryWith([{ is_expected_database: true, id: null }]);
    answerQueryWith([{ is_expected_database: false, id: null }]);

    expect(await run({ kind: "list" })).toEqual({
      kind: "listed",
      organizations: [],
    });
    expect(await run({ kind: "list" })).toEqual({
      kind: "refused",
      action: "list",
      reason: "wrong-database",
    });
  });

  it.each([
    ["no row", []],
    [
      "a row that is not an organization",
      [LISTED("0", "x", "manufacturer", "X")],
    ],
  ])("fails on %s, saying it only reads", async (_name, reply) => {
    answerQueryWith(reply);

    const failure = await failureOf(() => run({ kind: "list" }));

    expect(failure).toBeInstanceOf(MigrationExecutionError);
    expect((failure as Error).message).toContain("this action only reads");
  });
});

describe("expire-signups", () => {
  const COUNTS = (live: number, expired: number, consumed: number) => [
    { live, expired, consumed },
  ];
  const REPLY = [
    [{ is_expected_database: 1 }],
    COUNTS(2, 3, 1),
    [{ removed: 3 }],
    COUNTS(2, 0, 1),
  ];

  it("sends one transaction of four statements, once, and answers the counts", async () => {
    answerTransactionWith(REPLY);

    const result = await run({ kind: "expire-signups" });

    expect(result).toEqual({
      kind: "signups-pruned",
      before: { live: 2, expired: 3, consumed: 1 },
      removed: 3,
      after: { live: 2, expired: 0, consumed: 1 },
    });
    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.transactions[0]?.statements).toHaveLength(4);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("answers the guard's abort as a database that is not the one named, and sends nothing again", async () => {
    failQueryWith(
      Object.assign(new NeonDbError("zero raised to a negative power"), {
        code: "2201F",
      }),
    );

    expect(await run({ kind: "expire-signups" })).toEqual({
      kind: "refused",
      action: "expire-signups",
      reason: "wrong-database",
    });
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it.each([
    ["an empty reply", () => new SyntaxError("Unexpected end of JSON input")],
    [
      "another database error",
      () => Object.assign(new NeonDbError("x"), { code: "40001" }),
    ],
    ["a lost connection", () => new TypeError("terminated")],
  ])(
    "leaves the outcome unknown after %s, and says running it again is safe",
    async (_name, error) => {
      failQueryWith(error());

      const failure = await failureOf(() => run({ kind: "expire-signups" }));

      expect(failure).toBeInstanceOf(PlatformOutcomeUnknownError);
      expect((failure as Error).message).toContain(
        "Running expire-signups again is safe",
      );
      expect(queryDriver.transactions).toHaveLength(1);
    },
  );

  it.each([
    ["a guard with no row", [[], REPLY[1], REPLY[2], REPLY[3]]],
    [
      "a guard that answered 0",
      [[{ is_expected_database: 0 }], REPLY[1], REPLY[2], REPLY[3]],
    ],
    [
      "a guard that answered twice",
      [
        [{ is_expected_database: 1 }, { is_expected_database: 1 }],
        REPLY[1],
        REPLY[2],
        REPLY[3],
      ],
    ],
    ["three results", REPLY.slice(0, 3)],
    [
      "a count that is not a number",
      [REPLY[0], REPLY[1], [{ removed: "3" }], REPLY[3]],
    ],
    [
      "two rows of counts",
      [REPLY[0], [...COUNTS(1, 1, 1), ...COUNTS(1, 1, 1)], REPLY[2], REPLY[3]],
    ],
    [
      "a negative removed count",
      [REPLY[0], REPLY[1], [{ removed: -1 }], REPLY[3]],
    ],
  ])("takes %s for an outcome it does not know", async (_name, reply) => {
    answerTransactionWith(reply as unknown[]);

    expect(
      await failureOf(() => run({ kind: "expire-signups" })),
    ).toBeInstanceOf(PlatformOutcomeUnknownError);
  });

  it("does not take a removed count smaller than the expired rows it saw for a fault: a sign-up may be consumed meanwhile", async () => {
    answerTransactionWith([
      REPLY[0],
      COUNTS(2, 3, 1),
      [{ removed: 1 }],
      COUNTS(2, 0, 3),
    ]);

    expect(await run({ kind: "expire-signups" })).toMatchObject({
      kind: "signups-pruned",
      removed: 1,
    });
  });
});

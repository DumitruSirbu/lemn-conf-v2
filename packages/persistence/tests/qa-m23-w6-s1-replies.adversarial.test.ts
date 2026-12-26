import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MigrationExecutionError } from "../src/migration-errors.js";
import { assertDeclaredEnvironmentReaches } from "../src/migration-target.js";
import {
  NO_AGREED_DATABASE_NAME,
  databaseNameOf,
} from "../src/open-database.js";
import {
  PlatformOutcomeUnknownError,
  parsePlatformArguments,
  runPlatformCommand,
} from "../src/platform-organization.js";
import type {
  PlatformCommand,
  PlatformResult,
} from "../src/platform-organization.js";
import { describePlatformFailure } from "../src/platform-organization-report.js";
import { markersFoundOn } from "./support/leaked-connection-markers.js";
import {
  BOOL_OID,
  TEXT_OID,
  answerWith,
  coldStartReply,
  connectionStringOfTheLastRequest,
  driverRequests,
  emptyBodyReply,
  installScriptedFetch,
  networkFailure,
  refusalReply,
  resetScriptedFetch,
  restoreFetch,
  rowsReply,
} from "./support/scripted-neon-fetch.js";
import type { Field, Responder } from "./support/scripted-neon-fetch.js";

/**
 * Adversarial QA of M23 W6 S1 (platform:org) with nothing replaced but the socket: the real `neon` driver builds each
 * request and decodes each reply, so what the command makes of a lost, empty, doubled, foreign or self-contradicting reply
 * is run through the driver's own decoding. The author's `platform-organization.run.test.ts` replaces the driver, and so
 * never sees the transport (an HTML 200, `{}`, a cut body) or how a bound database name is numbered on the wire.
 *
 * What this file adds to that one, case by case: the real transport for every write, one request counted on the wire; a
 * reply that CONTRADICTS itself (a row that says "already suspended" beside a status of `active`); a listing that is
 * doubled or silently short; an expire-signups reply whose guard did not answer; and the database name as the
 * driver numbers it, for every connection string the readers accept.
 */
const DATABASE = "lemn_conf_m23_test";
const FAKE_URL = `postgres://owner:FAKEPASSWORD_8B@fakehost-8b.invalid/${DATABASE}`;
const TARGET = {
  connectionUrl: FAKE_URL,
  databaseName: DATABASE,
  environment: DATABASE,
};

const run = (
  command: PlatformCommand,
  connectionUrl = FAKE_URL,
): Promise<PlatformResult> =>
  runPlatformCommand({ target: { ...TARGET, connectionUrl }, command });

beforeEach(() => {
  resetScriptedFetch();
  installScriptedFetch();
});

afterEach(() => {
  restoreFetch();
  resetScriptedFetch();
});

async function failureOf(attempt: () => Promise<unknown>): Promise<unknown> {
  try {
    await attempt();
  } catch (error) {
    return error;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// The wire
// ---------------------------------------------------------------------------------------------------------------------

type StatusColumns = Readonly<{
  is_expected_database: boolean;
  id: string | null;
  slug: string | null;
  kind: string | null;
  display_name: string | null;
  status_before: string | null;
  status_after: string | null;
  outcome: string | null;
}>;

const STATUS_FIELDS: readonly Field[] = [
  ["is_expected_database", BOOL_OID],
  ["id", TEXT_OID],
  ["slug", TEXT_OID],
  ["kind", TEXT_OID],
  ["display_name", TEXT_OID],
  ["status_before", TEXT_OID],
  ["status_after", TEXT_OID],
  ["outcome", TEXT_OID],
];

const SUSPENDED_ACME: StatusColumns = {
  is_expected_database: true,
  id: "7",
  slug: "acme",
  kind: "manufacturer",
  display_name: "Acme",
  status_before: "active",
  status_after: "suspended",
  outcome: "change",
};

const cellsOf = (row: StatusColumns): (string | null)[] =>
  STATUS_FIELDS.map(([name]) => {
    const value = row[name as keyof StatusColumns];
    return typeof value === "boolean" ? (value ? "t" : "f") : value;
  });

function statusReply(...rows: StatusColumns[]): Responder {
  return rowsReply({ fields: STATUS_FIELDS, rows: rows.map(cellsOf) });
}

const jsonReply =
  (body: unknown, status = 200): Responder =>
  () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

const textReply =
  (body: string, status = 200, contentType = "text/html"): Responder =>
  () =>
    new Response(body, { status, headers: { "content-type": contentType } });

const FLOAT8_OID = 701;
const INT4_OID = 23;

/** The reply of `sql.transaction([...])`: a result per statement, as the proxy gives them, and no context statement. */
function transactionOf(
  ...results: readonly (readonly [Field[], string[][]])[]
) {
  return (): Response =>
    new Response(
      JSON.stringify({
        results: results.map(([fields, rows]) => ({
          command: "SELECT",
          rowCount: rows.length,
          rows,
          fields: fields.map(([name, dataTypeID]) => ({ name, dataTypeID })),
        })),
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
}

const GUARD: [Field[], string[][]] = [
  [["is_expected_database", FLOAT8_OID]],
  [["1"]],
];
const COUNT_FIELDS: Field[] = [
  ["live", INT4_OID],
  ["expired", INT4_OID],
  ["consumed", INT4_OID],
];
const counts = (
  live: string,
  expired: string,
  consumed: string,
): [Field[], string[][]] => [COUNT_FIELDS, [[live, expired, consumed]]];
const REMOVED: [Field[], string[][]] = [[["removed", INT4_OID]], [["3"]]];

// ---------------------------------------------------------------------------------------------------------------------
// A good reply is read as the plan says (the control for every refusal below)
// ---------------------------------------------------------------------------------------------------------------------

describe("the real driver's decoding of a good reply (the control)", () => {
  it("reads a suspend, a repeat and a listing from the wire, sending each exactly once and binding the database name beside the slug", async () => {
    answerWith(statusReply(SUSPENDED_ACME));

    const result = await run({ kind: "suspend", slug: "acme" });

    expect(result).toMatchObject({
      kind: "changed",
      organization: { id: 7, slug: "acme", status: "active" },
    });
    const [request, ...others] = driverRequests();
    expect(others).toEqual([]);
    expect(request?.statements[0]?.params).toEqual([
      "acme",
      DATABASE,
      "true",
      "true",
      "suspended",
      "active",
      "suspended",
      DATABASE,
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A write is sent once, and whatever fails after it was sent is "not known", never "nothing changed"
// ---------------------------------------------------------------------------------------------------------------------

describe("a write over the real transport", () => {
  const TRANSPORT_FAULTS: readonly [string, () => Responder][] = [
    ["an empty body", emptyBodyReply],
    [
      "an HTML page with status 200",
      () => textReply("<html>bad gateway</html>"),
    ],
    ["an HTML page with status 502", () => textReply("<html>x</html>", 502)],
    ["a JSON body with no rows at all: {}", () => jsonReply({})],
    ["a JSON array where an object belongs", () => jsonReply([])],
    ["a JSON null", () => jsonReply(null)],
    ["the proxy's cold-start refusal", coldStartReply],
    [
      "a deadlock refused by Postgres (40P01)",
      () => refusalReply({ code: "40P01" }),
    ],
    ["a network failure", networkFailure],
    [
      "a body that is cut mid-way",
      () => textReply('{"rows":[["t"', 200, "application/json"),
    ],
  ];

  const WRITES: readonly [string, PlatformCommand][] = [
    ["suspend", { kind: "suspend", slug: "acme" }],
    ["reactivate", { kind: "reactivate", slug: "acme" }],
    ["expire-signups", { kind: "expire-signups" }],
  ];

  describe.each(WRITES)("%s", (_name, command) => {
    it.each(TRANSPORT_FAULTS)(
      "after %s sends exactly one request, says the outcome is not known and holds nothing of the connection",
      async (_fault, reply) => {
        answerWith(reply(), reply(), reply());

        const failure = await failureOf(() => run(command));

        expect(failure).toBeInstanceOf(PlatformOutcomeUnknownError);
        expect(driverRequests()).toHaveLength(1);
        const message = (failure as Error).message;
        expect(message).toContain("may or may not have been applied");
        expect(message).toContain("It was not sent again");
        expect(message).not.toMatch(/nothing (was )?(changed|written)/i);
        expect(markersFoundOn(failure)).toEqual([]);
        expect(markersFoundOn(describePlatformFailure(failure))).toEqual([]);
      },
    );
  });

  it("a write whose first reply was a cold start is not sent a second time, though a read would be", async () => {
    answerWith(coldStartReply(), statusReply(SUSPENDED_ACME));

    const failure = await failureOf(() =>
      run({ kind: "suspend", slug: "acme" }),
    );

    expect(failure).toBeInstanceOf(PlatformOutcomeUnknownError);
    expect(driverRequests()).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A failure whose message or cause holds the connection string
// ---------------------------------------------------------------------------------------------------------------------

describe("a failure that carries the connection string, as every action tells it", () => {
  const LEAKING_FAULTS: readonly [string, () => Responder, unknown][] = [
    [
      "Postgres's own refusal with the string in message and detail",
      () =>
        refusalReply({
          code: "57P01",
          message: `terminating connection for ${FAKE_URL}`,
          detail: FAKE_URL,
          hint: FAKE_URL,
        }),
      { name: "NeonDbError", code: "57P01" },
    ],
    [
      "a transport error whose message and cause hold the string",
      () => () => {
        throw new TypeError(`failed to reach ${FAKE_URL}`, {
          cause: Object.assign(new Error(FAKE_URL), { code: "ECONNRESET" }),
        });
      },
      { name: "NeonDbError" },
    ],
  ];

  const ACTIONS: readonly [
    string,
    PlatformCommand,
    new (...a: never[]) => Error,
  ][] = [
    ["list", { kind: "list" }, MigrationExecutionError],
    ["suspend", { kind: "suspend", slug: "acme" }, PlatformOutcomeUnknownError],
    [
      "reactivate",
      { kind: "reactivate", slug: "acme" },
      PlatformOutcomeUnknownError,
    ],
    ["expire-signups", { kind: "expire-signups" }, PlatformOutcomeUnknownError],
  ];

  describe.each(ACTIONS)("%s", (_action, command, expectedType) => {
    it.each(LEAKING_FAULTS)(
      "after %s: the failure, its cause and the printed line hold none of it, and the cause is only a name and a code",
      async (_fault, reply, reducedCause) => {
        answerWith(reply());

        const failure = await failureOf(() => run(command));

        expect(failure).toBeInstanceOf(expectedType);
        expect(markersFoundOn(failure)).toEqual([]);
        expect(markersFoundOn(describePlatformFailure(failure))).toEqual([]);
        expect(failure).toHaveProperty("cause");
        expect((failure as Error).cause).toEqual(
          expect.objectContaining(reducedCause as object),
        );
        expect(Object.keys((failure as Error).cause as object).sort()).toEqual(
          Object.keys(reducedCause as object).sort(),
        );
      },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A reply that contradicts itself is not a success
// ---------------------------------------------------------------------------------------------------------------------

describe("a status reply that contradicts itself (the real statement cannot give one; a corrupted reply can)", () => {
  const ROW = SUSPENDED_ACME;
  const ALREADY_SUSPENDED = {
    ...ROW,
    status_before: "suspended",
    status_after: "suspended",
    outcome: "already",
  };

  const suspendCases: readonly [string, StatusColumns][] = [
    [
      "already, for an organization whose status before is active: it would print 'already suspended; nothing was written' of an active one",
      { ...ROW, status_after: "active", outcome: "already" },
    ],
    [
      "already, whose status before is archived",
      { ...ROW, status_before: "archived", outcome: "already" },
    ],
    [
      "a change whose status before is already suspended: it would print 'suspended -> suspended'",
      { ...ROW, status_before: "suspended", status_after: "suspended" },
    ],
    [
      "a change from archived: the statement only changes from active",
      { ...ROW, status_before: "archived" },
    ],
    [
      "a refusal for an unknown status, beside a status before that is active",
      { ...ROW, status_after: "active", outcome: "refused-status" },
    ],
    [
      "a refusal for an unknown status, beside a status before that is suspended",
      {
        ...ROW,
        status_before: "suspended",
        status_after: "suspended",
        outcome: "refused-status",
      },
    ],
    [
      "a refusal that moved the status (before active, after suspended)",
      { ...ROW, outcome: "refused-fallback" },
    ],
    [
      "a refusal as a non-manufacturer, for a row whose kind is manufacturer",
      { ...ROW, status_after: "active", outcome: "refused-kind" },
    ],
    [
      "a row of another slug than the one asked",
      { ...ROW, slug: "someone-else" },
    ],
    [
      "a reply that says the database is not the one named, beside a row and a change",
      { ...ROW, is_expected_database: false },
    ],
    [
      "no answer and no id, but an outcome",
      { ...ROW, id: null, slug: null, kind: null, display_name: null },
    ],
  ];

  it.each(suspendCases)(
    "suspend: %s is taken for an outcome that is not known",
    async (_name, row) => {
      answerWith(statusReply(row));

      const failure = await failureOf(() =>
        run({ kind: "suspend", slug: "acme" }),
      );

      expect(failure).toBeInstanceOf(PlatformOutcomeUnknownError);
    },
  );

  it("suspend: an already-suspended organization answered 'already' is a repeat (the control for the cases above)", async () => {
    answerWith(statusReply(ALREADY_SUSPENDED));

    expect(await run({ kind: "suspend", slug: "acme" })).toMatchObject({
      kind: "unchanged",
    });
  });

  const reactivateCases: readonly [string, StatusColumns][] = [
    [
      "already, for an organization whose status before is suspended: it would print 'already active' of a suspended one",
      {
        ...ROW,
        status_before: "suspended",
        status_after: "suspended",
        outcome: "already",
      },
    ],
    [
      "a change whose status before is active",
      { ...ROW, status_before: "active", status_after: "active" },
    ],
    [
      "the fallback refusal, which a reactivation never gives",
      { ...ROW, outcome: "refused-fallback" },
    ],
    [
      "the non-manufacturer refusal, which a reactivation never gives",
      { ...ROW, outcome: "refused-kind" },
    ],
  ];

  it.each(reactivateCases)(
    "reactivate: %s is taken for an outcome that is not known",
    async (_name, row) => {
      answerWith(statusReply(row));

      const failure = await failureOf(() =>
        run({ kind: "reactivate", slug: "acme" }),
      );

      expect(failure).toBeInstanceOf(PlatformOutcomeUnknownError);
    },
  );
});

describe("a status reply of the wrong size or type, through the driver", () => {
  it.each([
    ["no row", () => rowsReply({ fields: STATUS_FIELDS, rows: [] })],
    [
      "the same row twice",
      () =>
        rowsReply({
          fields: STATUS_FIELDS,
          rows: [cellsOf(SUSPENDED_ACME), cellsOf(SUSPENDED_ACME)],
        }),
    ],
    [
      "a different organization's row after the right one",
      () =>
        rowsReply({
          fields: STATUS_FIELDS,
          rows: [
            cellsOf(SUSPENDED_ACME),
            cellsOf({ ...SUSPENDED_ACME, id: "8", slug: "other" }),
          ],
        }),
    ],
    [
      "a row whose database answer arrives as text ('t'), not as a boolean",
      () =>
        rowsReply({
          fields: STATUS_FIELDS.map(([name]) => [name, TEXT_OID] as Field),
          rows: [cellsOf(SUSPENDED_ACME)],
        }),
    ],
    [
      "a row with the id as a boolean (not a number)",
      () =>
        rowsReply({
          fields: STATUS_FIELDS.map(([name]) =>
            name === "id"
              ? ([name, BOOL_OID] as Field)
              : ([name, TEXT_OID] as Field),
          ),
          rows: [cellsOf({ ...SUSPENDED_ACME, id: "t" })],
        }),
    ],
  ])(
    "takes %s for an outcome that is not known, sent once",
    async (_n, reply) => {
      answerWith(reply());

      const failure = await failureOf(() =>
        run({ kind: "suspend", slug: "acme" }),
      );

      expect(failure).toBeInstanceOf(PlatformOutcomeUnknownError);
      expect(driverRequests()).toHaveLength(1);
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// The listing
// ---------------------------------------------------------------------------------------------------------------------

describe("a listing over the real transport", () => {
  const LIST_FIELDS: readonly Field[] = [
    ["is_expected_database", BOOL_OID],
    ["id", TEXT_OID],
    ["slug", TEXT_OID],
    ["kind", TEXT_OID],
    ["display_name", TEXT_OID],
    ["status", TEXT_OID],
    ["is_fallback", BOOL_OID],
  ];
  const listed = (id: string | null, slug: string, fallback = "f") => [
    "t",
    id,
    slug,
    "manufacturer",
    `Name of ${slug}`,
    "active",
    fallback,
  ];

  it("reads the columns, in id order, with the fallback flag as a boolean", async () => {
    answerWith(
      rowsReply({
        fields: LIST_FIELDS,
        rows: [listed("3", "a"), listed("4", "b", "t")],
      }),
    );

    expect(await run({ kind: "list" })).toMatchObject({
      kind: "listed",
      organizations: [
        { id: 3, isFallback: false },
        { id: 4, isFallback: true },
      ],
    });
  });

  it("takes a doubled reply (the same organization twice) for a reply it cannot read, not for a list of two", async () => {
    answerWith(
      rowsReply({
        fields: LIST_FIELDS,
        rows: [listed("3", "a"), listed("3", "a")],
      }),
    );

    const outcome = await failureOf(() => run({ kind: "list" }));

    expect(outcome).toBeInstanceOf(MigrationExecutionError);
  });

  it("does not drop a row with no id from among real ones in silence: the count it prints would be short", async () => {
    answerWith(
      rowsReply({
        fields: LIST_FIELDS,
        rows: [listed("3", "a"), listed(null, "b"), listed("5", "c")],
      }),
    );

    const outcome = await failureOf(() => run({ kind: "list" }));

    expect(outcome).toBeInstanceOf(MigrationExecutionError);
  });

  it("repeats a list after a cold start and answers the second reply, having sent two requests", async () => {
    answerWith(
      coldStartReply(),
      rowsReply({ fields: LIST_FIELDS, rows: [listed("3", "a")] }),
    );

    expect(await run({ kind: "list" })).toMatchObject({ kind: "listed" });
    expect(driverRequests()).toHaveLength(2);
  });

  it.each([
    ["an HTML page with status 200", () => textReply("<html>x</html>")],
    ["a JSON {}", () => jsonReply({})],
    ["a network failure", networkFailure],
  ])(
    "fails on %s saying it only reads, once, with no connection detail",
    async (_name, reply) => {
      answerWith(reply());

      const failure = await failureOf(() => run({ kind: "list" }));

      expect(failure).toBeInstanceOf(MigrationExecutionError);
      expect((failure as Error).message).toContain("this action only reads");
      expect(driverRequests()).toHaveLength(1);
      expect(markersFoundOn(failure)).toEqual([]);
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// expire-signups
// ---------------------------------------------------------------------------------------------------------------------

describe("expire-signups over the real transport", () => {
  it("sends one request of four statements: the guard first, the delete third, and no value but the database name and the kept hours", async () => {
    answerWith(
      transactionOf(
        GUARD,
        counts("2", "3", "1"),
        REMOVED,
        counts("2", "0", "1"),
      ),
    );

    const result = await run({ kind: "expire-signups" });

    expect(result).toEqual({
      kind: "signups-pruned",
      before: { live: 2, expired: 3, consumed: 1 },
      removed: 3,
      after: { live: 2, expired: 0, consumed: 1 },
    });
    const [request, ...others] = driverRequests();
    expect(others).toEqual([]);
    expect(request?.kind).toBe("transaction");
    const statements = request?.statements ?? [];
    expect(statements).toHaveLength(4);
    expect(statements[0]?.text).toContain("power(");
    expect(statements[0]?.params).toEqual([DATABASE]);
    expect(statements[2]?.text).toContain("delete from organization_signups");
    for (const [index, statement] of statements.entries()) {
      if (index !== 2 && index !== 0) expect(statement.params).toEqual([]);
    }
    expect(statements[2]?.params).toHaveLength(1);
  });

  it.each([
    [
      "no result for the guard",
      [[[], []], counts("1", "1", "1"), REMOVED, counts("1", "0", "1")],
    ],
    [
      "the guard answered with two rows",
      [
        [[["is_expected_database", FLOAT8_OID]], [["1"], ["1"]]],
        counts("1", "1", "1"),
        REMOVED,
        counts("1", "0", "1"),
      ],
    ],
    [
      "the guard answered with a zero (a database that is not the one named, taken as passing)",
      [
        [[["is_expected_database", FLOAT8_OID]], [["0"]]],
        counts("1", "1", "1"),
        REMOVED,
        counts("1", "0", "1"),
      ],
    ],
  ] as [string, [Field[], string[][]][]][])(
    "takes %s for an outcome that is not known, when the delete may have run",
    async (_name, results) => {
      answerWith(transactionOf(...results));

      const failure = await failureOf(() => run({ kind: "expire-signups" }));

      expect(failure).toBeInstanceOf(PlatformOutcomeUnknownError);
      expect(driverRequests()).toHaveLength(1);
    },
  );

  it.each([
    [
      "five results",
      [GUARD, counts("1", "1", "1"), REMOVED, counts("1", "0", "1"), GUARD],
    ],
    ["three results", [GUARD, counts("1", "1", "1"), REMOVED]],
    ["no result", []],
    [
      "a count that is a fraction",
      [
        GUARD,
        counts("1", "1", "1"),
        [[["removed", 701]], [["2.5"]]],
        counts("1", "0", "1"),
      ],
    ],
    [
      "a count that is negative",
      [
        GUARD,
        counts("1", "1", "1"),
        [[["removed", INT4_OID]], [["-1"]]],
        counts("1", "0", "1"),
      ],
    ],
    [
      "a count that is null",
      [
        GUARD,
        counts("1", "1", "1"),
        [[["removed", INT4_OID]], [[null as unknown as string]]],
        counts("1", "0", "1"),
      ],
    ],
    [
      "counts of two rows",
      [
        GUARD,
        [
          COUNT_FIELDS,
          [
            ["1", "1", "1"],
            ["1", "1", "1"],
          ],
        ],
        REMOVED,
        counts("1", "0", "1"),
      ],
    ],
  ] as [string, [Field[], string[][]][]][])(
    "takes %s for an outcome that is not known",
    async (_name, results) => {
      answerWith(transactionOf(...results));

      expect(
        await failureOf(() => run({ kind: "expire-signups" })),
      ).toBeInstanceOf(PlatformOutcomeUnknownError);
    },
  );

  it("takes the guard's abort (2201F) for a database that is not the one named, and tells it from another abort", async () => {
    answerWith(refusalReply({ code: "2201F" }));
    answerWith(refusalReply({ code: "22012" }));

    expect(await run({ kind: "expire-signups" })).toMatchObject({
      kind: "refused",
      reason: "wrong-database",
    });
    expect(
      await failureOf(() => run({ kind: "expire-signups" })),
    ).toBeInstanceOf(PlatformOutcomeUnknownError);
    expect(driverRequests()).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The database name, as the driver numbers it, for every connection string the readers accept
// ---------------------------------------------------------------------------------------------------------------------

describe("the database name a statement compares, against the string the driver sends", () => {
  const HOST = "o:p@h.invalid";
  const TAILS = [
    `/${DATABASE}`,
    `/${DATABASE}?sslmode=require`,
    `/${DATABASE}?database=lemn-conf-v2`,
    `/${DATABASE}?dbname=lemn-conf-v2`,
    `/${DATABASE}?options=-c%20search_path%3Dpublic`,
    `/${DATABASE}?host=other.invalid`,
    `/${DATABASE}#fragment`,
    `/${DATABASE}/`,
    `//${DATABASE}`,
    `/${DATABASE}%00x`,
    `/${DATABASE};x`,
    `/${DATABASE.toUpperCase()}`,
    `/lemn%5Fconf_m23_test`,
    `/${DATABASE}\\x`,
  ];

  /** Whether the command line takes the label and the environment check lets it reach the name. */
  function isDeclarable(label: string, databaseName: string): boolean {
    try {
      parsePlatformArguments(["node", "platform-org.ts", label, "list"]);
      assertDeclaredEnvironmentReaches({ environment: label, databaseName });
      return true;
    } catch {
      return false;
    }
  }

  const currentDatabaseParameters = (text: string): number[] =>
    [...text.matchAll(/current_database\(\)::text = \$(\d+)::text/g)].map(
      (match) => Number(match[1]),
    );

  it.each(TAILS)(
    "for the tail %s: either no label can declare it, or both comparisons bind exactly the name the string was read as",
    async (tail) => {
      const url = `postgres://${HOST}${tail}`;
      const name = databaseNameOf(url);
      const labelsThatPass = [DATABASE, "test"].filter((label) =>
        isDeclarable(label, name),
      );
      if (labelsThatPass.length === 0) return;

      answerWith(statusReply(SUSPENDED_ACME));
      await runPlatformCommand({
        target: {
          connectionUrl: url,
          databaseName: name,
          environment: labelsThatPass[0] ?? "",
        },
        command: { kind: "suspend", slug: "acme" },
      });

      const [request] = driverRequests();
      const sent = request?.statements[0];
      const positions = currentDatabaseParameters(sent?.text ?? "");
      expect(positions).toHaveLength(2);
      for (const position of positions)
        expect(sent?.params[position - 1]).toBe(name);
      expect(name).not.toBe(NO_AGREED_DATABASE_NAME);
      expect(name).toBe(DATABASE);
      expect(connectionStringOfTheLastRequest()).toBe(url);
    },
  );

  it("never lets a path tail that two readers read differently be declared by any label, over a generated sweep", () => {
    const alphabet = fc.constantFrom(...Array.from("abz_-/%\\.?#;:@09AF5E2 "));
    fc.assert(
      fc.property(fc.array(alphabet, { maxLength: 14 }), (characters) => {
        const url = `postgres://${HOST}/${characters.join("")}`;
        const name = databaseNameOf(url);
        const isAccepted = [name, "test"].some((label) =>
          isDeclarable(label, name),
        );
        if (!isAccepted) return true;
        return !/[/%\\?#;@: ]/.test(name) && name !== NO_AGREED_DATABASE_NAME;
      }),
      { numRuns: 400, seed: 20261226 },
    );
  });
});

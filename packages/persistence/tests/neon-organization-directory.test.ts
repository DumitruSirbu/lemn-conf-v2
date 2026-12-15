import { fc, test as propertyTest } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  EVERY,
  OrganizationDirectoryError,
  UNMAPPED_HOST,
} from "../src/organization-directory.js";
import type { OrganizationDirectoryFailure } from "../src/organization-directory.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { orderByNamesOfAnOutputColumn } from "./support/order-by-output-aliases.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * `NeonOrganizationDirectory`'s statements as the driver receives them, with no database, and what it does with each
 * reply. What the statements do with rows is the privilege test's to show, as the application role, and
 * `qa-m18-w1-organization-tables.adversarial.test.ts`'s as the owner.
 */
const SECRET = "DRIVER-TEXT-SECRET-5c1e";
const NORTH_ROW = {
  id: "3",
  slug: "north",
  kind: "manufacturer",
  display_name: "North",
  status: "active",
};
const NORTH = {
  id: 3,
  slug: "north",
  kind: "manufacturer",
  displayName: "North",
  status: "active",
};

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

function newDirectory(): NeonOrganizationDirectory {
  return new NeonOrganizationDirectory(WELL_FORMED_UNREACHABLE_VALUE);
}

function loneStatement(): SentQuery {
  const [statement, ...others] = queryDriver.statements;
  if (statement === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one lone statement");
  }
  expect(queryDriver.transactions).toHaveLength(0);
  return statement;
}

function aDriverError(code: string) {
  return Object.assign(new Error(`driver text ${SECRET}`), {
    name: "NeonDbError",
    code,
  });
}

async function failureOf(
  call: () => Promise<unknown>,
  failure: OrganizationDirectoryFailure,
): Promise<OrganizationDirectoryError> {
  const rejection = await rejectionOf(call());
  expect(rejection).toBeInstanceOf(OrganizationDirectoryError);
  expect((rejection as OrganizationDirectoryError).failure).toBe(failure);
  return rejection as OrganizationDirectoryError;
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("resolving a stored-shape host", () => {
  it("is one read of the two bootstrap tables that prefers the host's own organization to the fallback, and sends the host as its only value", async () => {
    answerQueryWith([NORTH_ROW]);

    await newDirectory().resolveHost("north.example");

    const statement = loneStatement();
    expect(normalised(statement)).toBe(
      "select id::text as id, slug, kind, display_name, status from ( " +
        "select o.id, o.slug, o.kind, o.display_name, o.status, 0 as preference from organizations o " +
        "join organization_domains d on d.organization_id = o.id where d.host = ? " +
        "union all select o.id, o.slug, o.kind, o.display_name, o.status, 1 as preference from organizations o " +
        "where o.is_fallback_for_unmapped_hosts ) candidates order by preference limit 1",
    );
    expect(statement.values).toEqual(["north.example"]);
  });

  it("answers the organization the row describes, with its id read as a number", async () => {
    answerQueryWith([NORTH_ROW]);

    expect(await newDirectory().resolveHost("north.example")).toEqual(NORTH);
  });

  it("answers UNMAPPED_HOST, never null, when the statement finds neither a mapping nor a fallback", async () => {
    answerQueryWith([]);

    const answer = await newDirectory().resolveHost("north.example");

    expect(answer).toBe(UNMAPPED_HOST);
  });
});

describe("resolving a host that is not of the stored shape", () => {
  it.each([
    ["upper case", "North.Example"],
    ["a port", "north.example:443"],
    ["a trailing dot", "north.example."],
    ["a NUL", "north\0.example"],
    ["the empty host", ""],
  ])(
    "asks only for the fallback, with no value, for %s",
    async (_name, host) => {
      answerQueryWith([NORTH_ROW]);

      await newDirectory().resolveHost(host);

      const statement = loneStatement();
      expect(normalised(statement)).toBe(
        "select id::text as id, slug, kind, display_name, status from organizations where is_fallback_for_unmapped_hosts",
      );
      expect(statement.values).toEqual([]);
    },
  );

  propertyTest.prop([fc.string({ unit: "binary", maxLength: 400 })])(
    "answers UNMAPPED_HOST for any string when no organization is the fallback",
    async (host) => {
      resetQueryDriver();
      answerQueryWith([]);

      expect(await newDirectory().resolveHost(host)).toBe(UNMAPPED_HOST);
    },
  );
});

describe("a failure to ask", () => {
  it("is the directory error for a request that never reached the database, as an unresolvable host gives", async () => {
    failQueryWith(
      Object.assign(new TypeError(`fetch failed ${SECRET}`), {
        cause: new Error("getaddrinfo ENOTFOUND translations-store.invalid"),
      }),
    );

    const error = await failureOf(
      () => newDirectory().resolveHost("north.example"),
      "database",
    );

    expect(error.message).not.toContain(SECRET);
    expect(JSON.stringify(error.cause)).not.toContain(SECRET);
  });

  it.each([
    ["a missing table", "42P01", "unavailable"],
    ["a missing grant", "42501", "unavailable"],
    ["any other database error", "XX000", "database"],
  ] as const)(
    "is the directory error for %s, with no driver text",
    async (_name, code, failure) => {
      failQueryWith(aDriverError(code));

      const error = await failureOf(
        () => newDirectory().resolveHost("north.example"),
        failure,
      );

      expect(error.message).not.toContain(SECRET);
      expect(JSON.stringify(error.cause)).not.toContain(SECRET);
      expect(error.cause).toMatchObject({ code });
    },
  );

  it.each([
    ["a reply that is not rows", { rows: [] }],
    ["a reply with a row that is not a record", [7]],
    ["two rows, which a limit of one never gives", [NORTH_ROW, NORTH_ROW]],
    ["an id of zero", [{ ...NORTH_ROW, id: "0" }]],
    ["an id that is not a number", [{ ...NORTH_ROW, id: "x" }]],
    ["a kind the table does not allow", [{ ...NORTH_ROW, kind: "tenant" }]],
    ["a slug that is not text", [{ ...NORTH_ROW, slug: 4 }]],
    ["a missing display name", [{ ...NORTH_ROW, display_name: undefined }]],
  ])("is unexpected-answer for %s", async (_name, reply) => {
    answerQueryWith(reply);

    await failureOf(
      () => newDirectory().resolveHost("north.example"),
      "unexpected-answer",
    );
  });
});

describe("listing organizations", () => {
  const LIST_STATEMENT =
    "select id::text as id, slug, kind, display_name, status from organizations " +
    "where (?::boolean or kind = any(?::text[])) and (?::boolean or status = any(?::text[])) order by organizations.id";

  it("is one read of `organizations` alone, in id order, whose predicates are the filter's", async () => {
    answerQueryWith([NORTH_ROW]);

    await newDirectory().listOrganizations({
      kinds: ["manufacturer"],
      statuses: ["active", "suspended"],
    });

    const statement = loneStatement();
    expect(normalised(statement)).toBe(LIST_STATEMENT);
    expect(statement.values).toEqual([
      false,
      ["manufacturer"],
      false,
      ["active", "suspended"],
    ]);
  });

  it("sorts by the id column and never by the `id::text` output of the same name, so that 2 precedes 10", async () => {
    answerQueryWith([]);

    await newDirectory().listOrganizations({ kinds: EVERY, statuses: EVERY });

    // `id::text as id … order by id` sorts the text, and ids 1, 2, 109, 110 come back as 1, 109, 110, 2.
    expect(orderByNamesOfAnOutputColumn(normalised(loneStatement()))).toEqual(
      [],
    );
  });

  it("sends no list for a dimension that is EVERY, and says so as a flag the statement tests first", async () => {
    answerQueryWith([]);

    await newDirectory().listOrganizations({ kinds: EVERY, statuses: EVERY });

    expect(loneStatement().values).toEqual([true, [], true, []]);
  });

  it("sends an empty list as written, so that it admits nothing and never everything", async () => {
    answerQueryWith([]);

    await newDirectory().listOrganizations({ kinds: [], statuses: EVERY });

    expect(loneStatement().values).toEqual([false, [], true, []]);
  });

  it("answers every row as an organization with its id read as a number, and an empty answer as an empty list", async () => {
    answerQueryWith([NORTH_ROW, { ...NORTH_ROW, id: "4", slug: "south" }]);
    const listed = await newDirectory().listOrganizations({
      kinds: EVERY,
      statuses: EVERY,
    });
    expect(listed).toEqual([NORTH, { ...NORTH, id: 4, slug: "south" }]);

    resetQueryDriver();
    answerQueryWith([]);
    expect(
      await newDirectory().listOrganizations({ kinds: EVERY, statuses: EVERY }),
    ).toEqual([]);
  });

  it.each([
    ["a missing table", "42P01", "unavailable"],
    ["any other database error", "XX000", "database"],
  ] as const)(
    "is the directory error for %s, with no driver text",
    async (_name, code, failure) => {
      failQueryWith(aDriverError(code));

      const error = await failureOf(
        () =>
          newDirectory().listOrganizations({ kinds: EVERY, statuses: EVERY }),
        failure,
      );

      expect(error.message).not.toContain(SECRET);
      expect(JSON.stringify(error.cause)).not.toContain(SECRET);
    },
  );

  it.each([
    ["a reply that is not rows", { rows: [] }],
    [
      "a row with a kind the table does not allow",
      [{ ...NORTH_ROW, kind: "tenant" }],
    ],
    ["an id of zero", [{ ...NORTH_ROW, id: "0" }]],
  ])("is unexpected-answer for %s", async (_name, reply) => {
    answerQueryWith(reply);

    await failureOf(
      () => newDirectory().listOrganizations({ kinds: EVERY, statuses: EVERY }),
      "unexpected-answer",
    );
  });
});

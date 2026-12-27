import { fc, test as propertyTest } from "@fast-check/vitest";
import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  EVERY,
  OrganizationDirectoryError,
  UNMAPPED_HOST,
  isStoredHostShape,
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

describe("reading the host directory", () => {
  const HOST_DIRECTORY_STATEMENT =
    "select o.id::text as id, o.slug, o.kind, o.display_name, o.status, o.is_fallback_for_unmapped_hosts, d.host, d.is_canonical " +
    "from organizations o left join organization_domains d on d.organization_id = o.id order by o.id";

  /** One row of the join: an organization's columns, the fallback flag and one host, or none for an organization with none. */
  function joinRow(
    organization: Record<string, unknown>,
    host: string | null,
    isFallback = false,
    isCanonical = false,
  ) {
    return {
      ...organization,
      is_fallback_for_unmapped_hosts: isFallback,
      host,
      is_canonical: host === null ? null : isCanonical,
    };
  }
  const SOUTH_ROW = { ...NORTH_ROW, id: "4", slug: "south", display_name: "S" };
  const EAST_ROW = { ...NORTH_ROW, id: "5", slug: "east", display_name: "E" };

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is one read of the two bootstrap tables with no value, over the granted columns only, sorted by the id column and not by the text of it", async () => {
    answerQueryWith([]);

    await newDirectory().readHostDirectory();

    const statement = loneStatement();
    expect(normalised(statement)).toBe(HOST_DIRECTORY_STATEMENT);
    expect(statement.values).toEqual([]);
    expect(orderByNamesOfAnOutputColumn(normalised(statement))).toEqual([]);
  });

  it("answers an empty list, never null, for no organization at all", async () => {
    answerQueryWith([]);

    expect(await newDirectory().readHostDirectory()).toEqual([]);
  });

  it("answers each organization once with its hosts, and keeps one with no host, one fallback and a suspended one", async () => {
    answerQueryWith([
      joinRow({ ...NORTH_ROW, status: "suspended" }, "north.example", true),
      joinRow({ ...NORTH_ROW, status: "suspended" }, "www.north.example", true),
      joinRow(SOUTH_ROW, null),
      joinRow(EAST_ROW, "east.example"),
    ]);

    expect(await newDirectory().readHostDirectory()).toEqual([
      {
        organization: { ...NORTH, status: "suspended" },
        hosts: ["north.example", "www.north.example"],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
      {
        organization: { ...NORTH, id: 4, slug: "south", displayName: "S" },
        hosts: [],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
      {
        organization: { ...NORTH, id: 5, slug: "east", displayName: "E" },
        hosts: ["east.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ]);
  });

  it("puts the hosts of an organization in code-unit order, whatever order the rows came in and whatever the collation", async () => {
    answerQueryWith(
      [
        "b.example",
        "a-b.example",
        "a.example",
        "a_b.example",
        "a0.example",
      ].map((host) => joinRow(NORTH_ROW, host)),
    );

    const [entry] = await newDirectory().readHostDirectory();

    expect(entry?.hosts).toEqual([
      "a-b.example",
      "a.example",
      "a0.example",
      "a_b.example",
      "b.example",
    ]);
  });

  it("groups the rows of one organization that do not sit next to each other", async () => {
    answerQueryWith([
      joinRow(NORTH_ROW, "one.example"),
      joinRow(SOUTH_ROW, "two.example"),
      joinRow(NORTH_ROW, "three.example"),
    ]);

    const directory = await newDirectory().readHostDirectory();

    expect(directory.map(({ hosts }) => hosts)).toEqual([
      ["one.example", "three.example"],
      ["two.example"],
    ]);
  });

  describe("the canonical host", () => {
    it("is the host of the one row that says it is canonical, whichever row it comes in", async () => {
      answerQueryWith([
        joinRow(NORTH_ROW, "a.example"),
        joinRow(NORTH_ROW, "c.example", false, true),
        joinRow(NORTH_ROW, "b.example"),
        joinRow(SOUTH_ROW, "south.example"),
        joinRow(EAST_ROW, null),
      ]);

      const directory = await newDirectory().readHostDirectory();

      expect(directory.map(({ canonical }) => canonical)).toEqual([
        { kind: "host", host: "c.example" },
        { kind: "none" },
        { kind: "none" },
      ]);
    });

    it("is none for two canonical rows of one organization, which stays readable with all its hosts, until 0056 forbids the second", async () => {
      answerQueryWith([
        joinRow(NORTH_ROW, "a.example", true, true),
        joinRow(NORTH_ROW, "b.example", true, true),
        joinRow(NORTH_ROW, "c.example", true),
      ]);

      const [entry] = await newDirectory().readHostDirectory();

      expect(entry).toEqual({
        organization: NORTH,
        hosts: ["a.example", "b.example", "c.example"],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      });
    });

    it.each([
      ["the text true", "true"],
      ["the number 1", 1],
      ["null", null],
      ["an object", {}],
    ])(
      "counts only a flag that is exactly true: %s is not canonical",
      async (_name, flag) => {
        answerQueryWith([
          { ...joinRow(NORTH_ROW, "a.example"), is_canonical: flag },
        ]);

        const [entry] = await newDirectory().readHostDirectory();

        expect(entry?.canonical).toEqual({ kind: "none" });
      },
    );
  });

  describe("a bad organization row", () => {
    it.each([
      ["a kind the table does not allow", { ...NORTH_ROW, kind: "tenant" }],
      ["an id of zero", { ...NORTH_ROW, id: "0" }],
      ["an id that is not a number", { ...NORTH_ROW, id: "x" }],
      ["a slug that is not text", { ...NORTH_ROW, slug: 4 }],
      ["a missing display name", { ...NORTH_ROW, display_name: undefined }],
      ["a status that is not text", { ...NORTH_ROW, status: null }],
    ])(
      "with %s is unreadable with its hosts and its fallback flag kept, is neither thrown nor dropped, and fails no neighbour",
      async (_name, bad) => {
        answerQueryWith([
          joinRow(bad, "bad.example", true),
          joinRow(bad, "www.bad.example", true),
          joinRow(SOUTH_ROW, "south.example"),
        ]);

        const directory = await newDirectory().readHostDirectory();

        expect(directory).toEqual([
          {
            organization: "unreadable",
            hosts: ["bad.example", "www.bad.example"],
            isFallbackForUnmappedHosts: true,
            canonical: { kind: "none" },
          },
          {
            organization: { ...NORTH, id: 4, slug: "south", displayName: "S" },
            hosts: ["south.example"],
            isFallbackForUnmappedHosts: false,
            canonical: { kind: "none" },
          },
        ]);
      },
    );

    it("keeps an organization of a bad id and no host as one unreadable entry with no host", async () => {
      answerQueryWith([joinRow({ ...NORTH_ROW, id: "0" }, null)]);

      expect(await newDirectory().readHostDirectory()).toEqual([
        {
          organization: "unreadable",
          hosts: [],
          isFallbackForUnmappedHosts: false,
          canonical: { kind: "none" },
        },
      ]);
    });

    it.each([
      ["a host that is not text", 7],
      ["a host that is an object", { host: "x" }],
    ])(
      "with %s makes that organization alone unreadable and keeps its other hosts",
      async (_name, host) => {
        answerQueryWith([
          joinRow(NORTH_ROW, "north.example"),
          joinRow(NORTH_ROW, host as never),
          joinRow(SOUTH_ROW, "south.example"),
        ]);

        const [bad, good] = await newDirectory().readHostDirectory();

        expect(bad).toEqual({
          organization: "unreadable",
          hosts: ["north.example"],
          isFallbackForUnmappedHosts: false,
          canonical: { kind: "none" },
        });
        expect(good?.organization).toMatchObject({ slug: "south" });
      },
    );

    it("with a fallback flag that is not a boolean is unreadable and is not the fallback", async () => {
      answerQueryWith([
        {
          ...NORTH_ROW,
          is_fallback_for_unmapped_hosts: "t",
          host: "n.example",
        },
      ]);

      expect(await newDirectory().readHostDirectory()).toEqual([
        {
          organization: "unreadable",
          hosts: ["n.example"],
          isFallbackForUnmappedHosts: false,
          canonical: { kind: "none" },
        },
      ]);
    });

    propertyTest.prop([
      fc.array(
        fc.record({
          badKind: fc.boolean(),
          hostCount: fc.integer({ min: 0, max: 3 }),
          isFallback: fc.boolean(),
        }),
        { maxLength: 8 },
      ),
    ])(
      "never loses an organization or a host to a bad neighbour: one entry per organization, each host once",
      async (shapes) => {
        resetQueryDriver();
        const rows = shapes.flatMap(
          ({ badKind, hostCount, isFallback }, at) => {
            const row = {
              ...NORTH_ROW,
              id: String(at + 3),
              slug: `org-${String(at)}`,
              kind: badKind ? "tenant" : "manufacturer",
            };
            const hosts = Array.from(
              { length: hostCount },
              (_, host) => `h${String(host)}.org-${String(at)}.example`,
            );
            return hosts.length === 0
              ? [joinRow(row, null, isFallback)]
              : hosts.map((host) => joinRow(row, host, isFallback));
          },
        );
        answerQueryWith(rows);

        const directory = await newDirectory().readHostDirectory();

        expect(directory).toHaveLength(shapes.length);
        expect(directory.map(({ hosts }) => hosts.length)).toEqual(
          shapes.map(({ hostCount }) => hostCount),
        );
        expect(
          directory.map(({ organization }) => organization === "unreadable"),
        ).toEqual(shapes.map(({ badKind }) => badKind));
        expect(
          directory.map(
            ({ isFallbackForUnmappedHosts }) => isFallbackForUnmappedHosts,
          ),
        ).toEqual(shapes.map(({ isFallback }) => isFallback));
      },
    );
  });

  it("answers plain data: the same after a JSON round trip, with no class instance in it", async () => {
    answerQueryWith([
      joinRow(NORTH_ROW, "north.example", true),
      joinRow({ ...NORTH_ROW, id: "9", kind: "tenant" }, "bad.example"),
    ]);

    const directory = await newDirectory().readHostDirectory();

    expect(JSON.parse(JSON.stringify(directory))).toEqual(directory);
    for (const entry of directory) {
      expect(Object.getPrototypeOf(entry)).toBe(Object.prototype);
      expect(Object.getPrototypeOf(entry.hosts)).toBe(Array.prototype);
    }
  });

  it("repeats the one statement after a cold start, as the other reads do, and answers", async () => {
    vi.useFakeTimers();
    failQueryWith(
      new NeonDbError(
        'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
      ),
    );
    answerQueryWith([joinRow(NORTH_ROW, "north.example")]);

    const running = newDirectory().readHostDirectory();
    await vi.advanceTimersByTimeAsync(500);
    const directory = await running;

    expect(queryDriver.statements).toHaveLength(2);
    expect(directory).toHaveLength(1);
  });

  describe("a failure to ask", () => {
    it.each([
      ["a missing table", "42P01", "unavailable"],
      ["a missing grant", "42501", "unavailable"],
      ["any other database error", "XX000", "database"],
    ] as const)(
      "is the directory error for %s, with no driver text",
      async (_name, code, failure) => {
        failQueryWith(aDriverError(code));

        const error = await failureOf(
          () => newDirectory().readHostDirectory(),
          failure,
        );

        expect(error.message).not.toContain(SECRET);
        expect(JSON.stringify(error.cause)).not.toContain(SECRET);
      },
    );

    it.each([
      ["a reply that is not rows", { rows: [] }],
      ["a reply with a row that is not a record", [7]],
    ])("is unexpected-answer for %s", async (_name, reply) => {
      answerQueryWith(reply);

      await failureOf(
        () => newDirectory().readHostDirectory(),
        "unexpected-answer",
      );
    });
  });
});

describe("reading one host entry", () => {
  const ONE_HOST_STATEMENT =
    "select o.id::text as id, o.slug, o.kind, o.display_name, o.status, o.is_fallback_for_unmapped_hosts, d.host, d.is_canonical " +
    "from organization_domains asked join organizations o on o.id = asked.organization_id " +
    "join organization_domains d on d.organization_id = o.id where asked.host = ?";

  /** One row of the statement: the organization's columns, the fallback flag and one of ITS hosts. */
  function entryRow(
    host: unknown,
    fields: Record<string, unknown> = {},
    isCanonical = false,
  ) {
    return {
      ...NORTH_ROW,
      is_fallback_for_unmapped_hosts: false,
      host,
      is_canonical: isCanonical,
      ...fields,
    };
  }

  it("is one read joining the asked host back to every host of its organization, with the host as its only value", async () => {
    answerQueryWith([entryRow("north.example")]);

    await newDirectory().readHostEntry("north.example");

    const statement = loneStatement();
    expect(normalised(statement)).toBe(ONE_HOST_STATEMENT);
    expect(statement.values).toEqual(["north.example"]);
  });

  it("never reads the fallback: its statement names no fallback branch and no union", async () => {
    answerQueryWith([]);

    await newDirectory().readHostEntry("unmapped.example");

    const text = normalised(loneStatement());
    expect(text).not.toContain("union");
    expect(text).not.toContain("where o.is_fallback_for_unmapped_hosts");
    expect(text).not.toContain("left join");
  });

  it("answers UNMAPPED_HOST, never null, for a host nothing maps, however a fallback organization exists", async () => {
    answerQueryWith([]);

    expect(await newDirectory().readHostEntry("unmapped.example")).toBe(
      UNMAPPED_HOST,
    );
  });

  it("answers the whole entry of the organization, all its hosts and its canonical host, when the asked host is not the canonical one", async () => {
    answerQueryWith([
      entryRow("www.north.example"),
      entryRow("north.example", {}, true),
      entryRow("a-north.example"),
    ]);

    expect(await newDirectory().readHostEntry("www.north.example")).toEqual({
      organization: NORTH,
      hosts: ["a-north.example", "north.example", "www.north.example"],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "host", host: "north.example" },
    });
  });

  it("answers a suspended organization with its status untouched, as an entry of the host directory does", async () => {
    answerQueryWith([entryRow("north.example", { status: "suspended" })]);

    expect(await newDirectory().readHostEntry("north.example")).toEqual({
      organization: { ...NORTH, status: "suspended" },
      hosts: ["north.example"],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "none" },
    });
  });

  it("answers the fallback organization's own mapped host with its flag true", async () => {
    answerQueryWith([
      entryRow("lemnaria.example", { is_fallback_for_unmapped_hosts: true }),
    ]);

    const answer = await newDirectory().readHostEntry("lemnaria.example");

    expect(answer).toMatchObject({ isFallbackForUnmappedHosts: true });
  });

  it("answers plain data: the same after a JSON round trip, with no class instance in it", async () => {
    answerQueryWith([entryRow("north.example")]);

    const answer = await newDirectory().readHostEntry("north.example");

    expect(JSON.parse(JSON.stringify(answer))).toEqual(answer);
    expect(Object.getPrototypeOf(answer)).toBe(Object.prototype);
  });

  describe("a host that is not of the stored shape", () => {
    it.each([
      ["upper case", "North.Example"],
      ["a port", "north.example:443"],
      ["a trailing dot", "north.example."],
      ["a NUL", "north\0.example"],
      ["a lone surrogate", "north\ud800.example"],
      ["a space", "north .example"],
      ["the empty host", ""],
      ["254 characters", "a".repeat(254)],
    ])(
      "sends no statement for %s, though a row is queued, and answers UNMAPPED_HOST",
      async (_name, host) => {
        answerQueryWith([entryRow("north.example")]);

        const answer = await newDirectory().readHostEntry(host);

        expect(answer).toBe(UNMAPPED_HOST);
        expect(queryDriver.statements).toHaveLength(0);
      },
    );

    propertyTest.prop([fc.string({ unit: "binary", maxLength: 400 })])(
      "sends nothing for any string that is not a stored host, and a statement only for one that is",
      async (host) => {
        resetQueryDriver();
        answerQueryWith([]);

        await newDirectory().readHostEntry(host);

        expect(queryDriver.statements).toHaveLength(
          isStoredHostShape(host) ? 1 : 0,
        );
      },
    );
  });

  it("matches the whole host and never its first label: the statement sends the host, not a slug taken from it", async () => {
    answerQueryWith([]);

    await newDirectory().readHostEntry("north.other.example");

    expect(loneStatement().values).toEqual(["north.other.example"]);
    expect(normalised(loneStatement())).not.toContain("slug =");
  });

  describe("a reply that is refused, never read as an absent host", () => {
    it.each([
      ["a reply that is not rows", { rows: [] }],
      ["a reply with a row that is not a record", [7]],
      [
        "the rows of two organizations",
        [
          entryRow("north.example"),
          entryRow("south.example", { id: "4", slug: "south" }),
        ],
      ],
      [
        "an entry that does not hold the host asked",
        [entryRow("other.example")],
      ],
      ["a row with no host", [entryRow(null)]],
      ["a row whose host is not text", [entryRow(7)]],
      [
        "an organization with a kind the table does not allow",
        [entryRow("north.example", { kind: "tenant" })],
      ],
      [
        "an organization with an id of zero",
        [entryRow("north.example", { id: "0" })],
      ],
      [
        "a fallback flag that is not a boolean",
        [entryRow("north.example", { is_fallback_for_unmapped_hosts: "t" })],
      ],
    ])("is unexpected-answer for %s", async (_name, reply) => {
      answerQueryWith(reply);

      await failureOf(
        () => newDirectory().readHostEntry("north.example"),
        "unexpected-answer",
      );
    });

    it("keeps an organization that has two canonical rows readable, with canonical none, as the host directory does", async () => {
      answerQueryWith([
        entryRow("a.example", {}, true),
        entryRow("north.example", {}, true),
      ]);

      const answer = await newDirectory().readHostEntry("north.example");

      expect(answer).toMatchObject({ canonical: { kind: "none" } });
    });
  });

  describe("a failure to ask", () => {
    it.each([
      ["a missing table", "42P01", "unavailable"],
      ["a missing grant", "42501", "unavailable"],
      ["any other database error", "XX000", "database"],
    ] as const)(
      "is the directory error for %s, with no driver text and no host",
      async (_name, code, failure) => {
        failQueryWith(aDriverError(code));

        const error = await failureOf(
          () => newDirectory().readHostEntry("north.example"),
          failure,
        );

        expect(error.message).not.toContain(SECRET);
        expect(JSON.stringify(error.cause)).not.toContain(SECRET);
        expect(error.message).not.toContain("north.example");
      },
    );

    it("repeats the one statement after a cold start, as the other reads do, and answers", async () => {
      vi.useFakeTimers();
      failQueryWith(
        new NeonDbError(
          'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
        ),
      );
      answerQueryWith([entryRow("north.example")]);

      const running = newDirectory().readHostEntry("north.example");
      await vi.advanceTimersByTimeAsync(500);
      const answer = await running;
      vi.useRealTimers();

      expect(queryDriver.statements).toHaveLength(2);
      expect(answer).toMatchObject({ organization: NORTH });
    });
  });
});

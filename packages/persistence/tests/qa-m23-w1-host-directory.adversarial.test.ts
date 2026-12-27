import { fc } from "@fast-check/vitest";
import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeOrganizationDirectory } from "../src/fake-organization-directory.js";
import type {
  FakeOrganization,
  FakeOrganizationDirectoryContents,
} from "../src/fake-organization-directory.js";
import { readMigrationFiles } from "../src/migration-files.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  isStoredHostShape,
  parseOrganizationId,
} from "../src/organization-directory.js";
import type { OrganizationKind } from "../src/organization-directory.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * M23 W1 S1, adversarial pass A. `host-directory-agreement.test.ts` agrees the Neon and the fake directory on six
 * hand-made scenarios; this adds what those cannot reach: generated contents, ids the number type cannot hold, a fallback
 * flag no boolean column holds, hosts at the edge of the table's checks, and the shape of a host against the text of
 * the checks the database applies.
 */
const SWEEP_SEED = 20_261_223;
const LONGEST_HOST_LENGTH = 253;

function organization(
  id: number,
  fields: Partial<FakeOrganization> = {},
): FakeOrganization {
  return {
    id: (id === 0 ? 0 : parseOrganizationId(id)) as FakeOrganization["id"],
    slug: `org-${String(id)}`,
    kind: "manufacturer",
    displayName: `Org ${String(id)}`,
    status: "active",
    isFallbackForUnmappedHosts: false,
    ...fields,
  };
}

/** The rows `organizations left join organization_domains … order by o.id` returns for `contents`. */
function joinRowsOf({
  organizations,
  domains,
}: FakeOrganizationDirectoryContents) {
  return [...organizations]
    .sort((left, right) => left.id - right.id)
    .flatMap((owner) => {
      const row = {
        id: String(owner.id),
        slug: owner.slug,
        kind: owner.kind,
        display_name: owner.displayName,
        status: owner.status,
        is_fallback_for_unmapped_hosts: owner.isFallbackForUnmappedHosts,
      };
      const hosts = domains
        .filter(({ organizationId }) => organizationId === owner.id)
        .map(({ host }) => host)
        .reverse();
      const hostsOrNone: (string | null)[] =
        hosts.length === 0 ? [null] : hosts;
      return hostsOrNone.map((host) => ({ ...row, host }));
    });
}

function neonDirectory(): NeonOrganizationDirectory {
  return new NeonOrganizationDirectory(WELL_FORMED_UNREACHABLE_VALUE);
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("the Neon and the fake directory, over generated contents", () => {
  const HOST_POOL = [
    "a.example",
    "aa.example",
    "a.example.evil",
    "xa.example",
    "a-example",
    "a_example",
    "a-b_c.1.example",
    "127",
    "a".repeat(LONGEST_HOST_LENGTH),
  ] as const;
  const STATUSES = ["active", "suspended", "archived", "pending"] as const;

  const contentsArbitrary = fc.integer({ min: 0, max: 6 }).chain((count) =>
    fc
      .record({
        specs: fc.array(
          fc.record({
            status: fc.constantFrom(...STATUSES),
            badKind: fc.boolean(),
            hasZeroId: fc.boolean(),
          }),
          { minLength: count, maxLength: count },
        ),
        fallbackAt: fc.option(
          fc.integer({ min: 0, max: Math.max(0, count - 1) }),
          {
            nil: undefined,
          },
        ),
        ownerOfHost: fc.array(
          fc.option(fc.integer({ min: 0, max: Math.max(0, count - 1) }), {
            nil: undefined,
          }),
          { minLength: HOST_POOL.length, maxLength: HOST_POOL.length },
        ),
      })
      .map(({ specs, fallbackAt, ownerOfHost }) => {
        const zeroAt = specs.findIndex(({ hasZeroId }) => hasZeroId);
        const organizations = specs.map(({ status, badKind }, at) =>
          organization(at === zeroAt ? 0 : at + 3, {
            status,
            kind: badKind
              ? ("tenant" as unknown as OrganizationKind)
              : "manufacturer",
            isFallbackForUnmappedHosts: fallbackAt === at,
          }),
        );
        const domains = HOST_POOL.flatMap((host, hostAt) => {
          const owner = ownerOfHost[hostAt];
          const found = owner === undefined ? undefined : organizations[owner];
          return found === undefined
            ? []
            : [{ host, organizationId: found.id }];
        });
        return { organizations, domains };
      }),
  );

  it("read one host directory: same entries, same order, same hosts, whatever the statuses, ids and unreadable rows", async () => {
    await fc.assert(
      fc.asyncProperty(contentsArbitrary, async (contents) => {
        resetQueryDriver();
        const fake = new FakeOrganizationDirectory(contents);
        answerQueryWith(joinRowsOf(contents));

        const fromNeon = await neonDirectory().readHostDirectory();
        const fromFake = await fake.readHostDirectory();

        expect(fromNeon).toEqual(fromFake);
        expect(fromNeon).toHaveLength(contents.organizations.length);
      }),
      { seed: SWEEP_SEED, numRuns: 300 },
    );
  });
});

describe("an id the number type cannot hold", () => {
  const ROW = {
    slug: "big",
    kind: "manufacturer",
    display_name: "Big",
    status: "active",
    is_fallback_for_unmapped_hosts: false,
  };

  it("makes its organization unreadable, with its own hosts, and never merges two ids that round to one number", async () => {
    answerQueryWith([
      { ...ROW, id: "9007199254740992", host: "one.example" },
      { ...ROW, id: "9007199254740993", host: "two.example" },
      { ...ROW, id: "12345678901234567890", host: "three.example" },
    ]);

    const directory = await neonDirectory().readHostDirectory();

    expect(directory).toEqual([
      {
        organization: "unreadable",
        hosts: ["one.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
      {
        organization: "unreadable",
        hosts: ["two.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
      {
        organization: "unreadable",
        hosts: ["three.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ]);
  });

  it("is refused when it is the last safe integer's neighbour of a negative, leading-zero or signed text", async () => {
    answerQueryWith(
      ["-3", "03", "+3", " 3", "3 ", "3.0", "0x3", "1e1"].map((id, at) => ({
        ...ROW,
        id,
        slug: `bad-${String(at)}`,
        host: `h${String(at)}.example`,
      })),
    );

    const directory = await neonDirectory().readHostDirectory();

    expect(directory.map(({ organization }) => organization)).toEqual(
      Array.from({ length: 8 }, () => "unreadable"),
    );
    expect(directory.flatMap(({ hosts }) => hosts)).toHaveLength(8);
  });
});

describe("a fallback flag that no boolean column holds", () => {
  it("is read by the fake as the Neon directory reads it: the organization is unreadable and is not the fallback", async () => {
    const planted = organization(3, {
      isFallbackForUnmappedHosts: "t" as unknown as boolean,
    });
    const contents = {
      organizations: [planted],
      domains: [{ host: "n.example", organizationId: planted.id }],
    };
    answerQueryWith(joinRowsOf(contents));

    const fromNeon = await neonDirectory().readHostDirectory();
    const fromFake = await new FakeOrganizationDirectory(
      contents,
    ).readHostDirectory();

    expect(fromNeon).toEqual([
      {
        organization: "unreadable",
        hosts: ["n.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ]);
    expect(fromFake).toEqual(fromNeon);
  });
});

describe("the edge of what a host may be: the table's checks and the directory's shape", () => {
  const migration = readMigrationFiles().find(
    ({ fileName }) => fileName === "0056_organization_host_and_id_checks.sql",
  );
  const alphabetSource = /check \(host ~ '([^']+)'\)/.exec(
    migration?.sql ?? "",
  )?.[1];
  const tableAlphabet = new RegExp(alphabetSource ?? "(?!)");
  // 0036's own checks, which 0056 leaves in force: 1 to 253 characters and no trailing dot.
  const isAdmittedByTheTable = (host: string): boolean =>
    host.length >= 1 &&
    host.length <= LONGEST_HOST_LENGTH &&
    !host.endsWith(".") &&
    tableAlphabet.test(host);

  it.each([
    ["", false],
    [".", false],
    ["..", false],
    ["a.", false],
    ["a..", false],
    ["-", true],
    ["_", true],
    ["a", true],
    [".a", true],
    ["a..b", true],
    ["a".repeat(LONGEST_HOST_LENGTH - 1), true],
    ["a".repeat(LONGEST_HOST_LENGTH), true],
    ["a".repeat(LONGEST_HOST_LENGTH + 1), false],
    [`${"a".repeat(LONGEST_HOST_LENGTH - 1)}.`, false],
    ["a\n", false],
    ["\na", false],
    ["a\r", false],
    ["a\u0000", false],
    ["a\u2028", false],
    ["ａ.example", false],
    ["A.example", false],
    ["a.example:443", false],
    ["a.example/", false],
    ["a.example#", false],
    ["a.example ", false],
    [" a.example", false],
    ["a%2eexample", false],
    ["ı.example", false],
    ["K.example", false],
  ])(
    "admits %j: the table says %s, and the shape says the same",
    (host, expected) => {
      expect(isAdmittedByTheTable(host)).toBe(expected);
      expect(isStoredHostShape(host)).toBe(expected);
    },
  );

  it("reads its alphabet from the file, so the examples above are the file's and not a copy", () => {
    expect(alphabetSource).toBe("^[a-z0-9_.-]+$");
  });

  it.each([null, undefined, 7, {}, [], ["a.example"], true])(
    "refuses a value that is not text: %j",
    (value) => {
      expect(isStoredHostShape(value)).toBe(false);
    },
  );
});

describe("the read's own retries against the decorator's 5,000 ms deadline (D7)", () => {
  const COLD_START = () =>
    new NeonDbError(
      'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
    );
  const FIRST_BACKOFF_MS = 500;
  const SECOND_BACKOFF_MS = 1_500;
  const DECORATOR_DEADLINE_MS = 5_000;

  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers after two cold-start failures at 2,000 ms, three statements in all, which leaves the deadline 3,000 ms for the round trips", async () => {
    vi.useFakeTimers();
    failQueryWith(COLD_START());
    failQueryWith(COLD_START());
    answerQueryWith([]);
    let answeredAtMs: number | undefined;
    const startedAtMs = Date.now();

    const running = neonDirectory()
      .readHostDirectory()
      .then((directory) => {
        answeredAtMs = Date.now() - startedAtMs;
        return directory;
      });
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS - 1);
    const statementsBeforeTheFirstRepeat = queryDriver.statements.length;
    await vi.advanceTimersByTimeAsync(SECOND_BACKOFF_MS + 1);
    const directory = await running;

    expect(statementsBeforeTheFirstRepeat).toBe(1);
    expect(queryDriver.statements).toHaveLength(3);
    expect(directory).toEqual([]);
    expect(answeredAtMs).toBe(FIRST_BACKOFF_MS + SECOND_BACKOFF_MS);
    expect(
      DECORATOR_DEADLINE_MS - (answeredAtMs ?? DECORATOR_DEADLINE_MS),
    ).toBeGreaterThanOrEqual(3_000);
  });

  it("fails as the database failure after three cold-start failures, at 2,000 ms, with no driver text", async () => {
    vi.useFakeTimers();
    failQueryWith(COLD_START());
    failQueryWith(COLD_START());
    failQueryWith(COLD_START());

    const failure = neonDirectory()
      .readHostDirectory()
      .catch((thrown: unknown) => thrown);
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS + SECOND_BACKOFF_MS);

    expect(await failure).toMatchObject({
      name: "OrganizationDirectoryError",
      failure: "database",
    });
    expect(queryDriver.statements).toHaveLength(3);
    expect(String((await failure) as Error)).not.toContain("compute node");
  });
});

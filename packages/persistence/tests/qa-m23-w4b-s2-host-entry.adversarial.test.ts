import { fc, test as propertyTest } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FakeOrganizationDirectory } from "../src/fake-organization-directory.js";
import type {
  FakeOrganization,
  FakeOrganizationDirectoryContents,
} from "../src/fake-organization-directory.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  OrganizationDirectoryError,
  UNMAPPED_HOST,
  isStoredHostShape,
  isUnmappedHost,
  parseOrganizationId,
} from "../src/organization-directory.js";
import type {
  HostDirectoryEntry,
  HostResolution,
  OrganizationKind,
  UnmappedHost,
} from "../src/organization-directory.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * Adversarial QA of M23 W4b-S2 (plan D12, section 6): `HostDirectorySource.readHostEntry`, the mapped-only read of one
 * whole host. The Neon directory is played back the rows the join statement returns for the same contents the fake
 * holds, and the two must give one answer for every host, whatever the contents; no host is ever answered by the
 * fallback; a reply that is not one readable organization with the asked host is refused, never read as absent.
 */
const NORTH_ROW = {
  id: "3",
  slug: "north",
  kind: "manufacturer",
  display_name: "North",
  status: "active",
  is_fallback_for_unmapped_hosts: false,
};

function entryRow(
  host: unknown,
  fields: Record<string, unknown> = {},
  isCanonical = false,
) {
  return { ...NORTH_ROW, host, is_canonical: isCanonical, ...fields };
}

function neonDirectory(): NeonOrganizationDirectory {
  return new NeonOrganizationDirectory(WELL_FORMED_UNREACHABLE_VALUE);
}

function organizationOf(
  id: number,
  fields: Partial<FakeOrganization> = {},
): FakeOrganization {
  return {
    id: parseOrganizationId(id),
    slug: `org-${String(id)}`,
    kind: "manufacturer",
    displayName: `Org ${String(id)}`,
    status: "active",
    isFallbackForUnmappedHosts: false,
    ...fields,
  };
}

/** The rows of the one-host statement for `host`, as the join returns them: all of the owner's hosts, none for another. */
function joinRowsFor(
  { organizations, domains }: FakeOrganizationDirectoryContents,
  host: string,
): Record<string, unknown>[] {
  const asked = domains.find((domain) => domain.host === host);
  const owner = organizations.find(({ id }) => id === asked?.organizationId);
  if (asked === undefined || owner === undefined) return [];
  return domains
    .filter(({ organizationId }) => organizationId === owner.id)
    .reverse()
    .map(({ host: ownHost, isCanonical }) => ({
      id: String(owner.id),
      slug: owner.slug,
      kind: owner.kind,
      display_name: owner.displayName,
      status: owner.status,
      is_fallback_for_unmapped_hosts: owner.isFallbackForUnmappedHosts,
      host: ownHost,
      is_canonical: isCanonical === true,
    }));
}

const HOST_POOL = [
  "a.example",
  "b.example",
  "c.example",
  "north.example",
  "www.north.example",
  "x-y.example",
  "a_b.example",
  "d.example",
] as const;

/** Hosts asked beyond the pool: unmapped ones, a slug, another host sharing a label, and shapes that are not stored. */
const OTHER_HOSTS = [
  "new.example",
  "north",
  "north.other.example",
  "a",
  "UP.example",
  "A.example",
  "a.example:443",
  "a.example.",
  "",
  " a.example",
  "a.example\n",
  "a\0.example",
  ".a.example",
  "-",
  "a..example",
] as const;

const STATUSES = ["active", "suspended", "pending", ""] as const;

interface WorldPlan {
  readonly organizationCount: number;
  readonly fallbackIndex: number;
  readonly statuses: readonly (typeof STATUSES)[number][];
  readonly ownerOfHost: readonly number[];
  readonly canonicalPick: readonly number[];
}

const worldPlan: fc.Arbitrary<WorldPlan> = fc.record({
  organizationCount: fc.integer({ min: 1, max: 4 }),
  fallbackIndex: fc.integer({ min: -1, max: 3 }),
  statuses: fc.array(fc.constantFrom(...STATUSES), {
    minLength: 4,
    maxLength: 4,
  }),
  ownerOfHost: fc.array(fc.integer({ min: -1, max: 3 }), {
    minLength: HOST_POOL.length,
    maxLength: HOST_POOL.length,
  }),
  canonicalPick: fc.array(fc.integer({ min: -1, max: HOST_POOL.length - 1 }), {
    minLength: 4,
    maxLength: 4,
  }),
});

function contentsOf(plan: WorldPlan): FakeOrganizationDirectoryContents {
  const organizations = Array.from(
    { length: plan.organizationCount },
    (_unused, index) =>
      organizationOf(index + 1, {
        status: plan.statuses[index] ?? "active",
        isFallbackForUnmappedHosts: index === plan.fallbackIndex,
      }),
  );
  const domains = HOST_POOL.flatMap((host, hostIndex) => {
    const ownerIndex = plan.ownerOfHost[hostIndex] ?? -1;
    const owner = organizations[ownerIndex];
    if (owner === undefined) return [];
    return [
      {
        host,
        organizationId: owner.id,
        isCanonical: plan.canonicalPick[ownerIndex] === hostIndex,
      },
    ];
  });
  return { organizations, domains };
}

function plainEntryAnswer(answer: HostDirectoryEntry | UnmappedHost) {
  return JSON.parse(JSON.stringify(answer)) as unknown;
}

beforeEach(() => {
  resetQueryDriver();
});

describe("Neon and fake read one host entry, over generated contents", () => {
  propertyTest.prop([worldPlan], { numRuns: 400 })(
    "give one answer for every host asked, and the answer is what the contents say",
    async (plan) => {
      const contents = contentsOf(plan);
      const fake = new FakeOrganizationDirectory(contents);
      const neon = neonDirectory();

      for (const host of [...HOST_POOL, ...OTHER_HOSTS]) {
        resetQueryDriver();
        answerQueryWith(joinRowsFor(contents, host));

        const fromNeon = await neon.readHostEntry(host);
        const fromFake = await fake.readHostEntry(host);

        expect(plainEntryAnswer(fromNeon)).toEqual(plainEntryAnswer(fromFake));
        expect(isUnmappedHost(fromNeon)).toBe(isUnmappedHost(fromFake));
        expectTheAnswerToMatchTheContents(fromFake, contents, host);
      }
    },
  );

  function expectTheAnswerToMatchTheContents(
    answer: HostDirectoryEntry | UnmappedHost,
    contents: FakeOrganizationDirectoryContents,
    host: string,
  ): void {
    const owner = contents.domains.find((domain) => domain.host === host);
    if (owner === undefined || !isStoredHostShape(host)) {
      expect(answer).toBe(UNMAPPED_HOST);
      return;
    }
    if (isUnmappedHost(answer)) throw new Error(`${host} is mapped`);
    const ownHosts = contents.domains
      .filter(({ organizationId }) => organizationId === owner.organizationId)
      .map((domain) => domain.host);
    expect(answer.hosts).toEqual([...ownHosts].sort());
    expect(answer.hosts).toContain(host);
    const canonical = contents.domains.find(
      ({ organizationId, isCanonical }) =>
        organizationId === owner.organizationId && isCanonical === true,
    );
    expect(answer.canonical).toEqual(
      canonical === undefined
        ? { kind: "none" }
        : { kind: "host", host: canonical.host },
    );
    expect(answer.organization).not.toBe("unreadable");
    const asked = contents.organizations.find(
      ({ id }) => id === owner.organizationId,
    );
    expect(answer.isFallbackForUnmappedHosts).toBe(
      asked?.isFallbackForUnmappedHosts,
    );
  }

  propertyTest.prop([worldPlan], { numRuns: 200 })(
    "never answers the fallback organization for a host nothing maps, and says nothing of a host's slug",
    async (plan) => {
      const contents = contentsOf(plan);
      const fake = new FakeOrganizationDirectory(contents);
      const neon = neonDirectory();
      const mapped = new Set(contents.domains.map(({ host }) => host));

      for (const host of ["new.example", "north", "north.other.example", "z"]) {
        expect(mapped.has(host)).toBe(false);
        resetQueryDriver();
        answerQueryWith([]);

        expect(await neon.readHostEntry(host)).toBe(UNMAPPED_HOST);
        expect(await fake.readHostEntry(host)).toBe(UNMAPPED_HOST);
        const fallback = contents.organizations.find(
          ({ isFallbackForUnmappedHosts }) => isFallbackForUnmappedHosts,
        );
        const resolved = await fake.resolveHost(host);
        // resolveHost falls back where readHostEntry must not: that is the difference the miss path relies on.
        if (fallback === undefined) expect(resolved).toBe(UNMAPPED_HOST);
        else expect(resolved).toMatchObject({ id: fallback.id });
      }
    },
  );
});

async function textSentForAnotherHost(): Promise<string | undefined> {
  resetQueryDriver();
  answerQueryWith([]);
  await neonDirectory().readHostEntry("zz-another-host.example");
  return queryDriver.statements[0]?.text;
}

describe("the statement the Neon directory sends", () => {
  const hostsOfTheStoredShape = fc
    .string({ unit: fc.constantFrom(..."abz09-_.".split("")), maxLength: 40 })
    .filter((host) => isStoredHostShape(host));

  propertyTest.prop([hostsOfTheStoredShape], { numRuns: 300 })(
    "is one constant text whatever the host, with the host as its only value, byte for byte as asked",
    async (host) => {
      resetQueryDriver();
      answerQueryWith([]);

      await neonDirectory().readHostEntry(host);

      expect(queryDriver.statements).toHaveLength(1);
      const [sent] = queryDriver.statements;
      expect(sent?.values).toEqual([host]);
      expect(sent?.text).toBe(await textSentForAnotherHost());
      expect(queryDriver.transactions).toHaveLength(0);
    },
  );

  it("reads no slug, no first label and no fallback: nothing in its text can match a host to anything but a whole host row", async () => {
    answerQueryWith([]);

    await neonDirectory().readHostEntry("acme.tenants.example");

    const text = (queryDriver.statements[0]?.text ?? "")
      .replace(/\s+/g, " ")
      .toLowerCase();
    expect(text).not.toMatch(
      /\blike\b|\bilike\b|~|split_part|substring|\bunion\b|\bor\b/,
    );
    expect(text).not.toContain("slug =");
    expect(text).not.toContain("is_fallback_for_unmapped_hosts where");
    expect(text).toContain("asked.host = ");
  });
});

describe("a reply that is not one readable organization holding the asked host", () => {
  it("refuses the fallback organization's own rows for a host nothing maps: it is never answered as that host's entry", async () => {
    answerQueryWith([
      entryRow("lemnaria.example", { is_fallback_for_unmapped_hosts: true }),
    ]);

    const failure = await rejectionOf(
      neonDirectory().readHostEntry("new.example"),
    );

    expect(failure).toBeInstanceOf(OrganizationDirectoryError);
    expect(failure).toMatchObject({ failure: "unexpected-answer" });
  });

  it.each([
    [
      "a null host row after a valid one",
      [entryRow("north.example"), entryRow(null)],
    ],
    [
      "a null host row before a valid one",
      [entryRow(null), entryRow("north.example")],
    ],
    [
      "a host row of another type beside a valid one",
      [entryRow("north.example"), entryRow(12)],
    ],
    ["the asked host in another letter case only", [entryRow("NORTH.EXAMPLE")]],
    ["the asked host with a trailing dot only", [entryRow("north.example.")]],
    [
      "a second organization that holds the asked host too",
      [
        entryRow("north.example"),
        entryRow("north.example", { id: "4", slug: "south" }),
      ],
    ],
    [
      "an unreadable organization whose hosts include the asked one",
      [entryRow("north.example", { display_name: null })],
    ],
    ["a status that is not text", [entryRow("north.example", { status: 1 })]],
    ["an id that is negative", [entryRow("north.example", { id: "-3" })]],
    ["an id with a leading zero", [entryRow("north.example", { id: "03" })]],
    [
      "a fallback flag given as text",
      [entryRow("north.example", { is_fallback_for_unmapped_hosts: "false" })],
    ],
    [
      "a fallback flag that is null",
      [entryRow("north.example", { is_fallback_for_unmapped_hosts: null })],
    ],
  ])(
    "is unexpected-answer for %s, never an entry and never UNMAPPED_HOST",
    async (_name, reply) => {
      answerQueryWith(reply);

      const failure = await rejectionOf(
        neonDirectory().readHostEntry("north.example"),
      );

      expect(failure).toBeInstanceOf(OrganizationDirectoryError);
      expect(failure).toMatchObject({ failure: "unexpected-answer" });
    },
  );

  it.each([
    [
      "a fallback flag that is not a boolean",
      { isFallbackForUnmappedHosts: "t" as never },
    ],
    [
      "a kind the table does not allow",
      { kind: "tenant" as unknown as OrganizationKind },
    ],
    ["a display name that is not text", { displayName: 7 as never }],
  ])(
    "refuses %s in the fake as Neon does, and never answers an entry marked unreadable",
    async (_name, plant) => {
      const planted = organizationOf(3, plant);
      const fake = new FakeOrganizationDirectory({
        organizations: [planted],
        domains: [
          { host: "north.example", organizationId: planted.id },
          { host: "south.example", organizationId: planted.id },
        ],
      });

      const answer = await fake.readHostEntry("north.example").then(
        (entry) => ({ entry }),
        (failure: unknown) => ({ failure }),
      );

      expect(answer).toMatchObject({
        failure: { failure: "unexpected-answer" },
      });
    },
  );

  it("refuses an organization one of whose own hosts is not text, in the fake as in Neon", async () => {
    answerQueryWith([entryRow("north.example"), entryRow(12)]);
    const fake = new FakeOrganizationDirectory({
      organizations: [organizationOf(3)],
      domains: [
        { host: "north.example", organizationId: parseOrganizationId(3) },
        { host: 12 as never, organizationId: parseOrganizationId(3) },
      ],
    });

    const fromNeon = await rejectionOf(
      neonDirectory().readHostEntry("north.example"),
    );
    const fromFake = await fake.readHostEntry("north.example").then(
      (entry) => ({ entry }),
      (failure: unknown) => ({ failure }),
    );

    expect(fromNeon).toMatchObject({ failure: "unexpected-answer" });
    expect(fromFake).toMatchObject({
      failure: { failure: "unexpected-answer" },
    });
  });
});

describe("isUnmappedHost over every member of its union", () => {
  const organizations: HostResolution[] = (
    ["consumer", "manufacturer"] as const
  ).flatMap((kind) =>
    ["active", "suspended", "unmapped-host", ""].map((status) => ({
      ...organizationOf(3),
      kind,
      status,
    })),
  );

  const entries: HostDirectoryEntry[] = [
    {
      organization: organizationOf(3),
      hosts: ["a.example"],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "none" },
    },
    {
      organization: organizationOf(3),
      hosts: ["a.example", "b.example"],
      isFallbackForUnmappedHosts: true,
      canonical: { kind: "host", host: "b.example" },
    },
    {
      organization: "unreadable",
      hosts: [],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "none" },
    },
    {
      organization: organizationOf(3, { status: "suspended" }),
      hosts: ["unmapped-host"],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "host", host: "unmapped-host" },
    },
  ];

  it.each(
    organizations.map((organization, index) => [index, organization] as const),
  )(
    "is false for organization %i, whatever its kind and status",
    (_index, organization) => {
      expect(isUnmappedHost(organization)).toBe(false);
    },
  );

  it.each(entries.map((entry, index) => [index, entry] as const))(
    "is false for host directory entry %i, which has no kind of its own",
    (_index, entry) => {
      expect(isUnmappedHost(entry)).toBe(false);
    },
  );

  it("is true for UNMAPPED_HOST and for a plain copy of it, as one that crossed a module copy is", () => {
    expect(isUnmappedHost(UNMAPPED_HOST)).toBe(true);
    expect(isUnmappedHost({ kind: "unmapped-host" })).toBe(true);
    expect(
      isUnmappedHost(JSON.parse(JSON.stringify(UNMAPPED_HOST)) as UnmappedHost),
    ).toBe(true);
  });

  it("tells every answer of readHostEntry from its neighbour: entry, or UNMAPPED_HOST, never both", async () => {
    const fake = new FakeOrganizationDirectory({
      organizations: [organizationOf(3)],
      domains: [{ host: "a.example", organizationId: parseOrganizationId(3) }],
    });

    const mapped = await fake.readHostEntry("a.example");
    const unmapped = await fake.readHostEntry("b.example");

    expect(isUnmappedHost(mapped)).toBe(false);
    expect(isUnmappedHost(unmapped)).toBe(true);
  });
});

describe("a host the tables could hold but the resolver would never ask for", () => {
  it.each(["North.Example", "north.example:443", "north.example.", ""])(
    "answers UNMAPPED_HOST for %j in the fake even when its contents map that very text, as Neon does without a statement",
    async (host) => {
      const fake = new FakeOrganizationDirectory({
        organizations: [organizationOf(3)],
        domains: [{ host, organizationId: parseOrganizationId(3) }],
      });
      resetQueryDriver();
      answerQueryWith(
        joinRowsFor(
          {
            organizations: [organizationOf(3)],
            domains: [{ host, organizationId: parseOrganizationId(3) }],
          },
          host,
        ),
      );

      expect(await fake.readHostEntry(host)).toBe(UNMAPPED_HOST);
      expect(await neonDirectory().readHostEntry(host)).toBe(UNMAPPED_HOST);
      expect(queryDriver.statements).toHaveLength(0);
    },
  );
});

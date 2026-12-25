import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeOrganizationDirectory } from "../src/fake-organization-directory.js";
import type {
  FakeOrganization,
  FakeOrganizationDirectoryContents,
} from "../src/fake-organization-directory.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  UNMAPPED_HOST,
  parseOrganizationId,
} from "../src/organization-directory.js";
import type {
  HostDirectory,
  HostDirectoryEntry,
  OrganizationKind,
} from "../src/organization-directory.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The two `HostDirectorySource`s give one answer for one set of tables (M23 W1 S1, plan section 4, D3 and D6). The Neon
 * directory reads the rows a stubbed driver plays back, the rows the left join of `organizations` and
 * `organization_domains` returns for the same contents, `is_canonical` included; the fake reads the contents. Each scenario also states its
 * answer as a literal, so two directories that agreed on a wrong answer would still fail. Whether the statement returns
 * those rows from a real database is `neon-organization-directory.live.test.ts`'s.
 */
function organization(
  id: number,
  slug: string,
  fields: Partial<FakeOrganization> = {},
): FakeOrganization {
  return {
    id: parseOrganizationId(id),
    slug,
    kind: "manufacturer",
    displayName: slug,
    status: "active",
    isFallbackForUnmappedHosts: false,
    ...fields,
  };
}

function withKind(source: FakeOrganization, kind: string): FakeOrganization {
  return { ...source, kind: kind as unknown as OrganizationKind };
}

function plain(source: FakeOrganization) {
  const { id, slug, kind, displayName, status } = source;
  return { id, slug, kind, displayName, status };
}

/**
 * What `organizations left join organization_domains … order by o.id` returns for `contents`: the rows of one
 * organization in the reverse of the order its hosts were listed, so the code under test has to put them in order, and
 * one row with no host for an organization that has none.
 */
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
      const owned = domains
        .filter(({ organizationId }) => organizationId === owner.id)
        .reverse();
      const rows: (typeof row & {
        host: string | null;
        is_canonical: boolean | null;
      })[] = owned.map(({ host, isCanonical }) => ({
        ...row,
        host,
        is_canonical: isCanonical === true,
      }));
      return rows.length === 0
        ? [{ ...row, host: null, is_canonical: null }]
        : rows;
    });
}

const PLATFORM = organization(1, "platform", { kind: "consumer" });
const LEMNARIA = organization(2, "lemnaria", {
  isFallbackForUnmappedHosts: true,
});
const NORTH = organization(3, "north");
const SOUTH = organization(4, "south", { status: "suspended" });

interface Scenario {
  readonly name: string;
  readonly contents: FakeOrganizationDirectoryContents;
  readonly expected: HostDirectory;
}

const SCENARIOS: readonly Scenario[] = [
  {
    name: "no organization at all",
    contents: { organizations: [], domains: [] },
    expected: [],
  },
  {
    name: "an organization with no host, one with three, and the fallback",
    contents: {
      organizations: [SOUTH, LEMNARIA, NORTH],
      domains: [
        { host: "north.example", organizationId: NORTH.id },
        { host: "www.north.example", organizationId: NORTH.id },
        { host: "a-north.example", organizationId: NORTH.id },
      ],
    },
    expected: [
      {
        organization: plain(LEMNARIA),
        hosts: [],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
      {
        organization: plain(NORTH),
        hosts: ["a-north.example", "north.example", "www.north.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
      {
        organization: plain(SOUTH),
        hosts: [],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ],
  },
  {
    name: "no fallback at all",
    contents: {
      organizations: [PLATFORM, NORTH],
      domains: [{ host: "north.example", organizationId: NORTH.id }],
    },
    expected: [
      {
        organization: plain(PLATFORM),
        hosts: [],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
      {
        organization: plain(NORTH),
        hosts: ["north.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ],
  },
  {
    name: "a suspended fallback, its status untouched and no row lost",
    contents: {
      organizations: [{ ...LEMNARIA, status: "suspended" }, NORTH],
      domains: [{ host: "lemnaria.example", organizationId: LEMNARIA.id }],
    },
    expected: [
      {
        organization: plain({ ...LEMNARIA, status: "suspended" }),
        hosts: ["lemnaria.example"],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
      {
        organization: plain(NORTH),
        hosts: [],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ],
  },
  {
    name: "one canonical host among three, whichever of them is listed first, beside one with none",
    contents: {
      organizations: [LEMNARIA, NORTH, SOUTH],
      domains: [
        { host: "www.north.example", organizationId: NORTH.id },
        {
          host: "north.example",
          organizationId: NORTH.id,
          isCanonical: true,
        },
        { host: "a-north.example", organizationId: NORTH.id },
        { host: "south.example", organizationId: SOUTH.id },
      ],
    },
    expected: [
      {
        organization: plain(LEMNARIA),
        hosts: [],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
      {
        organization: plain(NORTH),
        hosts: ["a-north.example", "north.example", "www.north.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "host", host: "north.example" },
      },
      {
        organization: plain(SOUTH),
        hosts: ["south.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ],
  },
  {
    name: "a canonical host of an unreadable organization, and of the fallback",
    contents: {
      organizations: [withKind(NORTH, "tenant"), LEMNARIA],
      domains: [
        { host: "north.example", organizationId: NORTH.id, isCanonical: true },
        { host: "lemnaria.example", organizationId: LEMNARIA.id },
      ],
    },
    expected: [
      {
        organization: plain(LEMNARIA),
        hosts: ["lemnaria.example"],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
      {
        organization: "unreadable",
        hosts: ["north.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "host", host: "north.example" },
      },
    ],
  },
  {
    name: "an unreadable fallback with hosts, beside a readable organization",
    contents: {
      organizations: [withKind(LEMNARIA, "tenant"), NORTH],
      domains: [
        { host: "lemnaria.example", organizationId: LEMNARIA.id },
        { host: "www.lemnaria.example", organizationId: LEMNARIA.id },
        { host: "north.example", organizationId: NORTH.id },
      ],
    },
    expected: [
      {
        organization: "unreadable",
        hosts: ["lemnaria.example", "www.lemnaria.example"],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
      {
        organization: plain(NORTH),
        hosts: ["north.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ],
  },
  {
    name: "an organization of id 0 with a host and one with a kind of no name and no host",
    contents: {
      organizations: [
        { ...NORTH, id: 0 as FakeOrganization["id"] },
        withKind(SOUTH, "Manufacturer"),
      ],
      domains: [
        { host: "zero.example", organizationId: 0 as FakeOrganization["id"] },
      ],
    },
    expected: [
      {
        organization: "unreadable",
        hosts: ["zero.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
      {
        organization: "unreadable",
        hosts: [],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ],
  },
];

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("the Neon and the fake directory read one host directory", () => {
  it.each(SCENARIOS)("$name", async ({ contents, expected }) => {
    const fake = new FakeOrganizationDirectory(contents);
    answerQueryWith(joinRowsOf(contents));
    const neon = new NeonOrganizationDirectory(WELL_FORMED_UNREACHABLE_VALUE);

    const fromNeon = await neon.readHostDirectory();
    const fromFake = await fake.readHostDirectory();

    expect(fromNeon).toEqual(expected);
    expect(fromFake).toEqual(expected);
    expect(fromNeon).toEqual(fromFake);
  });
});

/**
 * What the one-host statement returns for `host`: the rows of the organization that maps it, one per host of its own,
 * and nothing for a host nothing maps (it has no fallback branch, so the fallback's rows are never played back).
 */
function oneHostRowsOf(
  contents: FakeOrganizationDirectoryContents,
  host: string,
) {
  const owner = contents.domains.find((domain) => domain.host === host);
  if (owner === undefined) return [];
  return joinRowsOf(contents).filter(
    (row) => row.id === String(owner.organizationId),
  );
}

describe("the Neon and the fake directory read one host entry", () => {
  const entryOfNorth = ({ expected }: Scenario) =>
    expected.find(({ hosts }) => hosts.includes("north.example"));
  const MAPPED_ENTRY_SCENARIO = SCENARIOS.filter(
    (scenario) =>
      entryOfNorth(scenario) !== undefined &&
      entryOfNorth(scenario)?.organization !== "unreadable",
  );

  it.each(MAPPED_ENTRY_SCENARIO)(
    "$name: north.example answers the entry the host directory holds, and a host nothing maps answers UNMAPPED_HOST",
    async (scenario) => {
      const { contents } = scenario;
      const fake = new FakeOrganizationDirectory(contents);
      const neon = new NeonOrganizationDirectory(WELL_FORMED_UNREACHABLE_VALUE);
      const expectedEntry: HostDirectoryEntry | undefined =
        entryOfNorth(scenario);
      answerQueryWith(oneHostRowsOf(contents, "north.example"));

      const fromNeon = await neon.readHostEntry("north.example");
      const fromFake = await fake.readHostEntry("north.example");
      resetQueryDriver();
      answerQueryWith(oneHostRowsOf(contents, "new.example"));
      const unmappedFromNeon = await neon.readHostEntry("new.example");

      expect(fromNeon).toEqual(expectedEntry);
      expect(fromFake).toEqual(expectedEntry);
      expect(unmappedFromNeon).toBe(UNMAPPED_HOST);
      expect(await fake.readHostEntry("new.example")).toBe(UNMAPPED_HOST);
    },
  );

  const CONTENTS_WITH_A_FALLBACK: FakeOrganizationDirectoryContents = {
    organizations: [LEMNARIA, NORTH],
    domains: [{ host: "north.example", organizationId: NORTH.id }],
  };

  it.each(["North.example", "north.example:443", "north.example."])(
    "answers UNMAPPED_HOST for %j, which is not a stored host, in both, and the Neon one sends nothing",
    async (host) => {
      answerQueryWith(oneHostRowsOf(CONTENTS_WITH_A_FALLBACK, "north.example"));

      const fromNeon = await new NeonOrganizationDirectory(
        WELL_FORMED_UNREACHABLE_VALUE,
      ).readHostEntry(host);
      const fromFake = await new FakeOrganizationDirectory(
        CONTENTS_WITH_A_FALLBACK,
      ).readHostEntry(host);

      expect(fromNeon).toBe(UNMAPPED_HOST);
      expect(fromFake).toBe(UNMAPPED_HOST);
      expect(queryDriver.statements).toHaveLength(0);
    },
  );

  it.each(["north", "north.other.example"])(
    "answers UNMAPPED_HOST for %j, a slug or another host sharing its first label, in both, though a fallback exists",
    async (host) => {
      answerQueryWith(oneHostRowsOf(CONTENTS_WITH_A_FALLBACK, host));

      const fromNeon = await new NeonOrganizationDirectory(
        WELL_FORMED_UNREACHABLE_VALUE,
      ).readHostEntry(host);
      const fromFake = await new FakeOrganizationDirectory(
        CONTENTS_WITH_A_FALLBACK,
      ).readHostEntry(host);

      expect(fromNeon).toBe(UNMAPPED_HOST);
      expect(fromFake).toBe(UNMAPPED_HOST);
    },
  );

  it("refuses an organization neither directory can read, in both, as unexpected-answer", async () => {
    const contents: FakeOrganizationDirectoryContents = {
      organizations: [withKind(NORTH, "tenant")],
      domains: [{ host: "north.example", organizationId: NORTH.id }],
    };
    answerQueryWith(oneHostRowsOf(contents, "north.example"));

    const fromNeon = new NeonOrganizationDirectory(
      WELL_FORMED_UNREACHABLE_VALUE,
    ).readHostEntry("north.example");
    const fromFake = new FakeOrganizationDirectory(contents).readHostEntry(
      "north.example",
    );

    await expect(fromNeon).rejects.toMatchObject({
      failure: "unexpected-answer",
    });
    await expect(fromFake).rejects.toMatchObject({
      failure: "unexpected-answer",
    });
  });
});

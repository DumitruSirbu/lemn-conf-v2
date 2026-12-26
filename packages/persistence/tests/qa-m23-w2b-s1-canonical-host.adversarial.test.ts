import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeOrganizationDirectory } from "../src/fake-organization-directory.js";
import type {
  FakeDomain,
  FakeOrganization,
  FakeOrganizationDirectoryContents,
} from "../src/fake-organization-directory.js";
import { readMigrationFiles } from "../src/migration-files.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  hostDirectoryEntryOf,
  isHostDirectoryEntry,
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
 * M23 W2b S1, adversarial pass. The dev's tests pin the canonical host on hand-made rows; this file sweeps it: the fake
 * and the Neon directory agree over generated contents with canonical rows in any row order, two canonical rows never
 * make anyone unreadable or move another organization's entry, whatever `hostDirectoryEntryOf` is handed it answers an
 * entry its own reader would hold, and the columns the statement now reads are columns migration 0036 creates and
 * grants.
 */
const SWEEP_SEED = 20_261_223;
const HOST_POOL = [
  "a.example",
  "b.example",
  "c.example",
  "d.example",
  "e.example",
  "f.example",
] as const;
const FIRST_ORGANIZATION_ID = 3;

function organization(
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

interface JoinRow {
  readonly id: string;
  readonly slug: string;
  readonly kind: string;
  readonly display_name: string;
  readonly status: string;
  readonly is_fallback_for_unmapped_hosts: boolean;
  readonly host: string | null;
  readonly is_canonical: boolean | null;
}

/** The rows `organizations left join organization_domains … order by o.id` returns, with each organization's rows in `rowOrder`. */
function joinRowsOf(
  { organizations, domains }: FakeOrganizationDirectoryContents,
  rowOrder: (rows: JoinRow[]) => JoinRow[],
): JoinRow[] {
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
      const owned: JoinRow[] = domains
        .filter(({ organizationId }) => organizationId === owner.id)
        .map(({ host, isCanonical }) => ({
          ...row,
          host,
          is_canonical: isCanonical === true,
        }));
      return owned.length === 0
        ? [{ ...row, host: null, is_canonical: null }]
        : rowOrder(owned);
    });
}

function neonDirectory(): NeonOrganizationDirectory {
  return new NeonOrganizationDirectory(WELL_FORMED_UNREACHABLE_VALUE);
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

interface GeneratedWorld {
  readonly contents: FakeOrganizationDirectoryContents;
  readonly canonicalHostOf: ReadonlyMap<number, string | undefined>;
  readonly shuffleKey: number;
}

/** Organizations 3 to 8, some unreadable (a kind the table forbids), hosts handed out at random, at most one canonical row each. */
const worldArbitrary: fc.Arbitrary<GeneratedWorld> = fc
  .record({
    count: fc.integer({ min: 0, max: 6 }),
    badKinds: fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
    fallbackAt: fc.option(fc.integer({ min: 0, max: 5 }), { nil: undefined }),
    ownerOfHost: fc.array(
      fc.option(fc.integer({ min: 0, max: 5 }), { nil: undefined }),
      { minLength: HOST_POOL.length, maxLength: HOST_POOL.length },
    ),
    canonicalPick: fc.array(fc.nat(), { minLength: 6, maxLength: 6 }),
    hasCanonical: fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
    shuffleKey: fc.nat(),
  })
  .map(
    ({
      count,
      badKinds,
      fallbackAt,
      ownerOfHost,
      canonicalPick,
      hasCanonical,
      shuffleKey,
    }) => {
      const organizations = Array.from({ length: count }, (_, at) =>
        organization(FIRST_ORGANIZATION_ID + at, {
          kind: badKinds[at]
            ? ("tenant" as unknown as OrganizationKind)
            : "manufacturer",
          isFallbackForUnmappedHosts: fallbackAt === at,
        }),
      );
      const hostsOf = new Map<number, string[]>();
      HOST_POOL.forEach((host, hostAt) => {
        const owner = ownerOfHost[hostAt];
        if (owner === undefined || owner >= count) return;
        hostsOf.set(owner, [...(hostsOf.get(owner) ?? []), host]);
      });
      const canonicalHostOf = new Map<number, string | undefined>();
      const domains: FakeDomain[] = [];
      for (const [owner, hosts] of hostsOf) {
        const pick = hasCanonical[owner]
          ? hosts[(canonicalPick[owner] ?? 0) % hosts.length]
          : undefined;
        canonicalHostOf.set(FIRST_ORGANIZATION_ID + owner, pick);
        for (const host of hosts) {
          domains.push({
            host,
            organizationId: parseOrganizationId(FIRST_ORGANIZATION_ID + owner),
            ...(host === pick ? { isCanonical: true } : {}),
          });
        }
      }
      return {
        contents: { organizations, domains },
        canonicalHostOf,
        shuffleKey,
      };
    },
  );

function shuffledBy(key: number): (rows: JoinRow[]) => JoinRow[] {
  return (rows) =>
    rows
      .map((row, at) => ({
        row,
        rank: (key * 2_654_435_761 + at * 40_503) % 997,
      }))
      .sort((left, right) => left.rank - right.rank)
      .map(({ row }) => row);
}

function inIdOrder(
  organizations: readonly FakeOrganization[],
): FakeOrganization[] {
  return [...organizations].sort((left, right) => left.id - right.id);
}

function canonicalExpectedFor(
  world: GeneratedWorld,
  owner: FakeOrganization | undefined,
): HostDirectoryEntry["canonical"] {
  const host =
    owner === undefined ? undefined : world.canonicalHostOf.get(owner.id);
  return host === undefined ? { kind: "none" } : { kind: "host", host };
}

describe("the fake and the Neon directory, over generated contents with canonical rows", () => {
  it("answer one host directory, in any order of an organization's rows, and each canonical host is the one row that says so", async () => {
    await fc.assert(
      fc.asyncProperty(worldArbitrary, async (world) => {
        resetQueryDriver();
        const fake = new FakeOrganizationDirectory(world.contents);
        answerQueryWith(
          joinRowsOf(world.contents, shuffledBy(world.shuffleKey)),
        );

        const fromNeon = await neonDirectory().readHostDirectory();
        const fromFake = await fake.readHostDirectory();

        expect(fromNeon).toEqual(fromFake);
        const owners = inIdOrder(world.contents.organizations);
        expect(fromFake.map(({ canonical }) => canonical)).toEqual(
          owners.map((owner) => canonicalExpectedFor(world, owner)),
        );
      }),
      { seed: SWEEP_SEED, numRuns: 300 },
    );
  });

  it("make every entry one the snapshot's own reader would hold", async () => {
    await fc.assert(
      fc.asyncProperty(worldArbitrary, async (world) => {
        resetQueryDriver();
        answerQueryWith(joinRowsOf(world.contents, (rows) => rows));

        const fromNeon = await neonDirectory().readHostDirectory();
        const fromFake = await new FakeOrganizationDirectory(
          world.contents,
        ).readHostDirectory();

        expect(fromNeon.every(isHostDirectoryEntry)).toBe(true);
        expect(fromFake.every(isHostDirectoryEntry)).toBe(true);
      }),
      { seed: SWEEP_SEED, numRuns: 200 },
    );
  });
});

describe("two canonical rows of one organization on the Neon directory", () => {
  it("make that organization's canonical host none and nothing else about it or about any other organization, over any generated world", async () => {
    await fc.assert(
      fc.asyncProperty(worldArbitrary, fc.nat(), async (world, spoiledPick) => {
        const spoilable = world.contents.organizations.filter(
          ({ id }) =>
            world.contents.domains.filter(
              ({ organizationId }) => organizationId === id,
            ).length >= 2,
        );
        fc.pre(spoilable.length > 0);
        const spoiled = spoilable[spoiledPick % spoilable.length];
        const baseline = joinRowsOf(world.contents, (rows) => rows);
        const spoiledRows = baseline.map((row) =>
          row.id === String(spoiled?.id) && row.host !== null
            ? { ...row, is_canonical: true }
            : row,
        );
        resetQueryDriver();
        answerQueryWith(baseline);
        const before = await neonDirectory().readHostDirectory();
        answerQueryWith(spoiledRows);

        const after = await neonDirectory().readHostDirectory();

        const owners = inIdOrder(world.contents.organizations);
        expect(after).toHaveLength(before.length);
        expect(after).toEqual(
          before.map((entry, at) =>
            owners[at]?.id === spoiled?.id
              ? { ...entry, canonical: { kind: "none" } }
              : entry,
          ),
        );
      }),
      { seed: SWEEP_SEED, numRuns: 200 },
    );
  });

  it("are refused by the fake, in any generated world with two hosts for one organization", () => {
    fc.assert(
      fc.property(worldArbitrary, fc.nat(), (world, pick) => {
        const owners = world.contents.organizations.filter(
          ({ id }) =>
            world.contents.domains.filter(
              ({ organizationId }) => organizationId === id,
            ).length >= 2,
        );
        fc.pre(owners.length > 0);
        const owner = owners[pick % owners.length];
        const spoiled = world.contents.domains.map((domain) => ({
          ...domain,
          isCanonical: domain.organizationId === owner?.id,
        }));

        expect(
          () =>
            new FakeOrganizationDirectory({
              organizations: world.contents.organizations,
              domains: spoiled,
            }),
        ).toThrow(/canonical host for one organization/);
      }),
      { seed: SWEEP_SEED, numRuns: 100 },
    );
  });

  it("are refused by the fake only as two flags that are exactly true, not as a flag that is merely truthy", () => {
    const north = organization(3);
    const domains = (flags: readonly unknown[]): FakeDomain[] =>
      flags.map((flag, at) => ({
        host: `h${String(at)}.example`,
        organizationId: north.id,
        isCanonical: flag as boolean,
      }));

    expect(
      () =>
        new FakeOrganizationDirectory({
          organizations: [north],
          domains: domains(["true", 1, {}, true]),
        }),
    ).not.toThrow();
    expect(
      () =>
        new FakeOrganizationDirectory({
          organizations: [north],
          domains: domains([true, false, true]),
        }),
    ).toThrow(/canonical host for one organization/);
  });
});

describe("hostDirectoryEntryOf, whatever it is handed", () => {
  const readableFields = {
    id: 3,
    slug: "north",
    kind: "manufacturer",
    displayName: "North",
    status: "active",
  };

  it("never throws, never changes what the organization or its hosts are, and answers an entry its own reader holds", () => {
    fc.assert(
      fc.property(
        fc.array(fc.anything(), { maxLength: 6 }),
        fc.array(fc.oneof(fc.constantFrom(...HOST_POOL), fc.anything()), {
          maxLength: 6,
        }),
        fc.boolean(),
        fc.anything(),
        (hosts, canonicalHosts, isReadable, isFallback) => {
          const found = {
            organization: isReadable
              ? readableFields
              : { ...readableFields, kind: "tenant" },
            hosts: [...hosts, ...HOST_POOL.slice(0, 2)],
            isFallbackForUnmappedHosts: isFallback,
          };

          const entry = hostDirectoryEntryOf({ ...found, canonicalHosts });
          const without = hostDirectoryEntryOf({
            ...found,
            canonicalHosts: [],
          });

          expect(entry.organization).toEqual(without.organization);
          expect(entry.hosts).toEqual(without.hosts);
          expect(entry.isFallbackForUnmappedHosts).toBe(
            without.isFallbackForUnmappedHosts,
          );
          expect(without.canonical).toEqual({ kind: "none" });
          expect(isHostDirectoryEntry(entry)).toBe(true);
          if (entry.canonical.kind === "host") {
            expect(entry.hosts).toContain(entry.canonical.host);
            expect(canonicalHosts).toEqual([entry.canonical.host]);
          }
        },
      ),
      { seed: SWEEP_SEED, numRuns: 500 },
    );
  });

  it("does not let a canonical host that the organization does not own, however many times it is named, be a host", () => {
    const entry = hostDirectoryEntryOf({
      organization: readableFields,
      hosts: ["a.example"],
      canonicalHosts: ["z.example", "z.example"],
      isFallbackForUnmappedHosts: false,
    });

    expect(entry.canonical).toEqual({ kind: "none" });
  });

  it("does not change its own input arrays, which the Neon directory keeps grouping into", () => {
    const hosts = ["b.example", "a.example"];
    const canonicalHosts = ["b.example"];

    hostDirectoryEntryOf({
      organization: readableFields,
      hosts,
      canonicalHosts,
      isFallbackForUnmappedHosts: false,
    });

    expect(hosts).toEqual(["b.example", "a.example"]);
    expect(canonicalHosts).toEqual(["b.example"]);
  });
});

describe("a row the Neon directory is handed that says canonical", () => {
  const ROW = {
    id: "3",
    slug: "north",
    kind: "manufacturer",
    display_name: "North",
    status: "active",
    is_fallback_for_unmapped_hosts: false,
  };

  it.each([
    ["no host at all, as an organization with no domain reads", null],
    ["a host the driver left out", undefined],
  ])("is no canonical host when it carries %s", async (_what, host) => {
    answerQueryWith([{ ...ROW, host, is_canonical: true }]);

    const [entry] = await neonDirectory().readHostDirectory();

    expect(entry).toEqual({
      organization: expect.objectContaining({ id: 3 }) as unknown,
      hosts: [],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "none" },
    });
  });

  it("belongs to the organization of its raw id text, when the rows of two ids interleave", async () => {
    answerQueryWith([
      { ...ROW, id: "3", host: "a.example", is_canonical: false },
      { ...ROW, id: "4", slug: "south", host: "s.example", is_canonical: true },
      { ...ROW, id: "3", host: "b.example", is_canonical: true },
    ]);

    const directory: HostDirectory = await neonDirectory().readHostDirectory();

    expect(directory.map(({ canonical }) => canonical)).toEqual([
      { kind: "host", host: "b.example" },
      { kind: "host", host: "s.example" },
    ]);
  });
});

describe("the columns the host directory's statement reads", () => {
  const ORGANIZATIONS_MIGRATION = readMigrationFiles().find(
    ({ version }) => version === 36,
  );
  const sqlOf0036 = ORGANIZATIONS_MIGRATION?.sql ?? "";

  function grantedColumnsOf(table: string): string[] {
    const grant = new RegExp(
      `GRANT SELECT \\(([^)]*)\\) ON TABLE public\\.${table} TO app_designs;`,
    ).exec(sqlOf0036);
    return (grant?.[1] ?? "").split(",").map((column) => column.trim());
  }

  function columnsReadFrom(alias: string, statement: string): string[] {
    return Array.from(
      statement.matchAll(new RegExp(`\\b${alias}\\.(\\w+)`, "g")),
      (found) => found[1] ?? "",
    );
  }

  async function sentStatement(): Promise<string> {
    answerQueryWith([]);
    await neonDirectory().readHostDirectory();
    return (queryDriver.statements[0]?.text ?? "").replace(/\s+/g, " ").trim();
  }

  it("are all granted to the application role by 0036, whose own table creates is_canonical not null and false", async () => {
    const statement = await sentStatement();

    expect(sqlOf0036).not.toBe("");
    expect(columnsReadFrom("d", statement)).toContain("is_canonical");
    for (const column of columnsReadFrom("d", statement)) {
      expect(grantedColumnsOf("organization_domains")).toContain(column);
    }
    for (const column of columnsReadFrom("o", statement)) {
      expect(grantedColumnsOf("organizations")).toContain(column);
    }
    expect(sqlOf0036).toMatch(/is_canonical boolean not null default false/);
  });

  it("read the flag of the joined domain, so an organization with no domain still has a row", async () => {
    const statement = await sentStatement();

    expect(statement).toMatch(
      /from organizations o left join organization_domains d on d\.organization_id = o\.id order by o\.id$/,
    );
  });

  it("are guarded, once 0056 is applied, by a unique partial index on exactly the canonical rows of an organization", () => {
    const migration56 = readMigrationFiles().find(
      ({ version }) => version === 56,
    );

    expect(migration56?.sql).toMatch(
      /create unique index if not exists organization_domains_one_canonical\s+on organization_domains \(organization_id\) where is_canonical;/,
    );
  });
});

describe("every place that builds an entry of the host directory", () => {
  const REPOSITORY_ROOT = resolve(import.meta.dirname, "../../..");
  const SOURCE_ROOTS = ["packages/persistence/src", "apps/web/src"];

  function sourceFilesUnder(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((found) => {
      const path = join(directory, found.name);
      if (found.isDirectory()) return sourceFilesUnder(path);
      return /\.(ts|tsx|mts)$/.test(found.name) ? [path] : [];
    });
  }

  const files = SOURCE_ROOTS.flatMap((root) =>
    sourceFilesUnder(join(REPOSITORY_ROOT, root)),
  ).map((path) => ({
    name: relative(REPOSITORY_ROOT, path),
    text: readFileSync(path, "utf8"),
  }));

  it("is the one rule, called by the Neon and the fake directory and by nothing else", () => {
    const callers = files
      .filter(({ text }) => text.includes("hostDirectoryEntryOf("))
      .map(({ name }) => name)
      .sort();

    expect(callers).toEqual([
      "packages/persistence/src/fake-organization-directory.ts",
      "packages/persistence/src/neon-organization-directory.ts",
      "packages/persistence/src/organization-directory.ts",
    ]);
  });
});

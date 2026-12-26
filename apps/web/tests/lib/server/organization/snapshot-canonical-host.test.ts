import type {
  HostDirectory,
  HostDirectoryEntry,
  HostResolution,
  Organization,
  OrganizationId,
  UnmappedHost,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  NOT_IN_DIRECTORY,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";

import {
  ACME,
  ACME_HOST,
  BETA,
  LEMNARIA,
  publicFieldsOf,
} from "./directory-for-tests";

// M23 W2b D1, D2: the canonical host of each organization survives the snapshot's copy, a slot written without it is not
// held, and the mail paths read an entry by id from the snapshot the host path holds, at no query of their own.

const START_OF_TEST_TIME = new Date("2026-12-23T10:00:00Z");
const NONE = { kind: "none" } as const;
const SWEEP_SEED = 20_261_223;
const SWEEP_RUNS = 200;
const HOST_POOL = ["a.example", "b.example", "c.example", "d.example"];

function entryOf(
  organization: Parameters<typeof publicFieldsOf>[0],
  hosts: readonly string[],
  canonical: HostDirectoryEntry["canonical"] = NONE,
  isFallbackForUnmappedHosts = false,
): HostDirectoryEntry {
  return {
    organization: publicFieldsOf(organization),
    hosts,
    isFallbackForUnmappedHosts,
    canonical,
  };
}

class CountingSource implements SnapshotSource {
  reads = 0;
  hostQueries = 0;
  listings = 0;

  constructor(private readonly directory: HostDirectory) {}

  readHostDirectory(): Promise<HostDirectory> {
    this.reads += 1;
    return Promise.resolve(this.directory);
  }

  readHostEntry(): Promise<HostDirectoryEntry | UnmappedHost> {
    return Promise.reject(
      new Error("the snapshot must not ask for one host entry"),
    );
  }

  resolveHost(): Promise<HostResolution> {
    this.hostQueries += 1;
    return Promise.reject(new Error("the snapshot must not ask for one host"));
  }

  listOrganizations(): Promise<readonly Organization[]> {
    this.listings += 1;
    return Promise.resolve([]);
  }
}

function clearSlot(): void {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
}

function putInSlot(directory: readonly unknown[]): void {
  (globalThis as Record<symbol, unknown>)[HOST_DIRECTORY_SNAPSHOT_KEY] = {
    directory,
    askedAtMs: Date.now(),
  };
}

beforeEach(() => {
  clearSlot();
  vi.useFakeTimers();
  vi.setSystemTime(START_OF_TEST_TIME);
});

afterEach(() => {
  clearSlot();
  vi.useRealTimers();
});

describe("entryOfOrganization", () => {
  const DIRECTORY: HostDirectory = [
    entryOf(LEMNARIA, [], NONE, true),
    entryOf(ACME, ["acme.example", "www.acme.example"], {
      kind: "host",
      host: "www.acme.example",
    }),
    entryOf(BETA, []),
    {
      organization: "unreadable",
      hosts: ["broken.example"],
      isFallbackForUnmappedHosts: false,
      canonical: NONE,
    },
  ];

  it("answers the organization's entry, canonical host included", async () => {
    const directory = new SnapshotOrganizationDirectory(
      new CountingSource(DIRECTORY),
    );

    expect(await directory.entryOfOrganization(ACME.id)).toEqual(DIRECTORY[1]);
    expect(await directory.entryOfOrganization(BETA.id)).toEqual(
      entryOf(BETA, [], NONE),
    );
  });

  it("answers Lemnaria's own entry with no canonical host", async () => {
    const directory = new SnapshotOrganizationDirectory(
      new CountingSource(DIRECTORY),
    );

    expect(await directory.entryOfOrganization(LEMNARIA.id)).toMatchObject({
      canonical: NONE,
      isFallbackForUnmappedHosts: true,
    });
  });

  it.each([
    ["an id nobody has", 99 as OrganizationId],
    ["an id whose row could not be read", 9 as OrganizationId],
  ])("answers not-in-directory for %s", async (_name, id) => {
    const directory = new SnapshotOrganizationDirectory(
      new CountingSource(DIRECTORY),
    );

    expect(await directory.entryOfOrganization(id)).toEqual(NOT_IN_DIRECTORY);
  });

  it("is no query: one read of the whole directory serves hosts and ids alike, and none of them reaches the source for a host", async () => {
    const source = new CountingSource(DIRECTORY);
    const directory = new SnapshotOrganizationDirectory(source);

    await directory.resolveHost(ACME_HOST);
    await directory.entryOfOrganization(ACME.id);
    await directory.entryOfOrganization(99 as OrganizationId);
    await Promise.all(HOST_POOL.map((host) => directory.resolveHost(host)));
    await Promise.all(
      [LEMNARIA.id, ACME.id, BETA.id].map((id) =>
        directory.entryOfOrganization(id),
      ),
    );

    expect(source.reads).toBe(1);
    expect(source.hostQueries).toBe(0);
    expect(source.listings).toBe(0);
  });

  it("answers the hosts as it did, whatever the canonical host is", async () => {
    const directory = new SnapshotOrganizationDirectory(
      new CountingSource(DIRECTORY),
    );

    expect(await directory.resolveHost("www.acme.example")).toEqual(
      publicFieldsOf(ACME),
    );
    expect(await directory.resolveHost("unmapped.example")).toEqual(
      publicFieldsOf(LEMNARIA),
    );
  });
});

function canonicalOf(
  host: string | undefined,
): HostDirectoryEntry["canonical"] {
  return host === undefined ? NONE : { kind: "host", host };
}

describe("the snapshot's copy of an entry", () => {
  const entryArbitrary = fc
    .record({
      hosts: fc.subarray(HOST_POOL, { minLength: 0 }),
      pick: fc.nat(),
      hasCanonical: fc.boolean(),
      isFallback: fc.boolean(),
    })
    .map(({ hosts, pick, hasCanonical, isFallback }) => ({
      hosts,
      isFallback,
      canonical: canonicalOf(
        hasCanonical ? hosts[pick % hosts.length] : undefined,
      ),
    }));

  it("carries the canonical host of every entry of any directory, as plain frozen data that the source cannot edit afterwards", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(entryArbitrary, { minLength: 1, maxLength: 6 }),
        async (specs) => {
          clearSlot();
          const made = specs.map(({ hosts, canonical }, at) => {
            const organization = {
              ...publicFieldsOf(ACME),
              id: (at + 3) as OrganizationId,
              slug: `org-${String(at)}`,
            };
            return {
              organization,
              hosts: [...hosts],
              isFallbackForUnmappedHosts: false,
              canonical: { ...canonical },
            };
          });
          const expected = structuredClone(made);
          const directory = new SnapshotOrganizationDirectory(
            new CountingSource(made),
          );

          const answers = await Promise.all(
            made.map(({ organization }) =>
              directory.entryOfOrganization(organization.id),
            ),
          );
          (made[0]?.canonical as { kind: string }).kind = "edited";

          expect(answers).toEqual(expected);
          for (const answer of answers) {
            expect(
              Object.isFrozen((answer as HostDirectoryEntry).canonical),
            ).toBe(true);
          }
        },
      ),
      { seed: SWEEP_SEED, numRuns: SWEEP_RUNS },
    );
  });
});

describe("a slot this module did not write", () => {
  const WITHOUT_CANONICAL = {
    organization: publicFieldsOf(ACME),
    hosts: [ACME_HOST],
    isFallbackForUnmappedHosts: false,
  };

  it.each([
    ["no canonical member", WITHOUT_CANONICAL],
    [
      "a canonical host that is not one of the entry's hosts",
      { ...WITHOUT_CANONICAL, canonical: { kind: "host", host: "c.example" } },
    ],
    [
      "a canonical member that is not an object",
      { ...WITHOUT_CANONICAL, canonical: "none" },
    ],
  ])(
    "is not held when an entry has %s, so the next request asks again",
    async (_name, entry) => {
      putInSlot([entryOf(LEMNARIA, [], NONE, true), entry]);
      const source = new CountingSource([entryOf(LEMNARIA, [], NONE, true)]);
      const directory = new SnapshotOrganizationDirectory(source);

      await directory.entryOfOrganization(LEMNARIA.id);

      expect(source.reads).toBe(1);
    },
  );

  it("is held when every entry has one, and then asks nothing", async () => {
    putInSlot([
      entryOf(LEMNARIA, [], NONE, true),
      { ...WITHOUT_CANONICAL, canonical: { kind: "host", host: ACME_HOST } },
    ]);
    const source = new CountingSource([]);
    const directory = new SnapshotOrganizationDirectory(source);

    expect(await directory.entryOfOrganization(ACME.id)).toMatchObject({
      canonical: { kind: "host", host: ACME_HOST },
    });
    expect(source.reads).toBe(0);
  });
});

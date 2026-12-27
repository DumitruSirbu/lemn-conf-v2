import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HOST_DIRECTORY_SNAPSHOT_KEY } from "@/lib/server/organization/snapshot-organization-directory";

import {
  ACME,
  ACME_HOST,
  LEMNARIA,
  publicFieldsOf,
} from "./directory-for-tests";

// The real instance module, not the test world's fake directory: this file is the proof that what the proxy, the pages
// and the routes get from `getOrganizationDirectory()` is the snapshot and never the bare Neon directory.
vi.unmock("@/lib/server/organization/organization-directory-instance");

const neon = vi.hoisted(() => ({
  hostDirectoryReads: 0,
  hostQueries: 0,
  listings: 0,
  entryReads: [] as { host: string; signal: unknown }[],
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/persistence")>();
  class CountingNeonDirectory {
    resolveHost() {
      neon.hostQueries += 1;
      return Promise.reject(new Error("one host was asked for"));
    }

    listOrganizations() {
      neon.listings += 1;
      return Promise.resolve([]);
    }

    readHostEntry(host: string, signal?: AbortSignal) {
      neon.entryReads.push({ host, signal });
      return Promise.resolve({ kind: "unmapped-host" });
    }

    readHostDirectory() {
      neon.hostDirectoryReads += 1;
      return Promise.resolve([
        {
          organization: publicFieldsOf(LEMNARIA),
          hosts: [],
          isFallbackForUnmappedHosts: true,
          canonical: { kind: "none" },
        },
        {
          organization: publicFieldsOf(ACME),
          hosts: [ACME_HOST],
          isFallbackForUnmappedHosts: false,
          canonical: { kind: "none" },
        },
      ]);
    }
  }
  return { ...original, NeonOrganizationDirectory: CountingNeonDirectory };
});

beforeEach(() => {
  neon.hostDirectoryReads = 0;
  neon.hostQueries = 0;
  neon.listings = 0;
  neon.entryReads.length = 0;
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
});

describe("the organization directory's one instance", () => {
  it("answers many different hosts from one read of the whole directory, and never asks for one host", async () => {
    const { getOrganizationDirectory } = await import(
      "@/lib/server/organization/organization-directory-instance"
    );
    const directory = getOrganizationDirectory();

    const resolutions = await Promise.all(
      ["a.example", "b.example", ACME_HOST, "c.example", ""].map((host) =>
        directory.resolveHost(host),
      ),
    );

    expect(neon.hostDirectoryReads).toBe(1);
    expect(neon.hostQueries).toBe(0);
    expect(resolutions).toMatchObject([
      { id: LEMNARIA.id },
      { id: LEMNARIA.id },
      { id: ACME.id },
      { id: LEMNARIA.id },
      { id: LEMNARIA.id },
    ]);
  });

  it("lists organizations through to the Neon directory every time, so a job reads fresh", async () => {
    const { getOrganizationDirectory } = await import(
      "@/lib/server/organization/organization-directory-instance"
    );
    const directory = getOrganizationDirectory();
    const everything = { kinds: "every", statuses: "every" } as const;

    await directory.listOrganizations(everything);
    await directory.listOrganizations(everything);

    expect(neon.listings).toBe(2);
    expect(neon.hostDirectoryReads).toBe(0);
  });

  it("answers an organization's entry by id from the same one read, so a mail path costs no query of its own", async () => {
    const { getOrganizationDirectory, getOrganizationEntries } = await import(
      "@/lib/server/organization/organization-directory-instance"
    );

    await getOrganizationDirectory().resolveHost(ACME_HOST);
    const entry = await getOrganizationEntries().entryOfOrganization(ACME.id);
    const missing = await getOrganizationEntries().entryOfOrganization(
      99 as typeof ACME.id,
    );

    expect(entry).toMatchObject({
      hosts: [ACME_HOST],
      canonical: { kind: "none" },
    });
    expect(missing).toEqual({ kind: "not-in-directory" });
    expect(neon.hostDirectoryReads).toBe(1);
    expect(neon.hostQueries).toBe(0);
  });

  it("takes the miss path's gate: a host under the apex it does not hold is read once, with a signal, and is never the fallback's", async () => {
    const { getOrganizationDirectory } = await import(
      "@/lib/server/organization/organization-directory-instance"
    );
    const directory = getOrganizationDirectory();
    const admission = { allowsLookup: () => Promise.resolve(true) };

    const resolution = await directory.resolveHost(
      "newco.sirbu.xyz",
      admission,
    );

    expect(resolution).toEqual({ kind: "unmapped-host" });
    expect(neon.entryReads).toEqual([
      { host: "newco.sirbu.xyz", signal: expect.any(AbortSignal) as unknown },
    ]);
    expect(neon.hostQueries).toBe(0);
  });
});

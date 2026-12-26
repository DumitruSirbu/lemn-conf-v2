import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HOST_DIRECTORY_SNAPSHOT_KEY } from "@/lib/server/organization/snapshot-organization-directory";

import {
  ACME,
  ACME_HOST,
  LEMNARIA,
  publicFieldsOf,
} from "./directory-for-tests";

// The real instance module, as `organization-directory-instance.test.ts` has it. That file calls
// `getOrganizationDirectory()` once and shares the result; the proxy, the pages and the routes call it on every request.
vi.unmock("@/lib/server/organization/organization-directory-instance");

const neon = vi.hoisted(() => ({ constructed: 0, hostDirectoryReads: 0 }));

vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/persistence")>();
  class CountingNeonDirectory {
    constructor() {
      neon.constructed += 1;
    }

    resolveHost() {
      return Promise.reject(new Error("one host was asked for"));
    }

    listOrganizations() {
      return Promise.resolve([]);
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
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
});

describe("the organization directory's one instance, asked afresh by each request", () => {
  it("reads the directory once for 100 requests that each ask the module for the directory at once", async () => {
    const { getOrganizationDirectory } = await import(
      "@/lib/server/organization/organization-directory-instance"
    );

    const resolutions = await Promise.all(
      Array.from({ length: 100 }, () =>
        getOrganizationDirectory().resolveHost(ACME_HOST),
      ),
    );

    expect(neon.hostDirectoryReads).toBe(1);
    expect(resolutions).toHaveLength(100);
  });

  it("is the same object each time, and the Neon directory behind it is opened once", async () => {
    const { getOrganizationDirectory } = await import(
      "@/lib/server/organization/organization-directory-instance"
    );

    const first = getOrganizationDirectory();
    const second = getOrganizationDirectory();

    expect(second).toBe(first);
    expect(neon.constructed).toBe(1);
  });
});

import { isUnmappedHost } from "@lemnaria/persistence";
import type {
  HostDirectory,
  HostDirectoryEntry,
  HostResolution,
  Organization,
  OrganizationDirectory,
  UnmappedHost,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";
import { resolveOrganizationOfRequest } from "@/lib/server/organization/organization-of-request";
import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";

import {
  ACME,
  ACME_HOST,
  LEMNARIA,
  publicFieldsOf,
  SUSPENDED,
  SUSPENDED_HOST,
} from "./directory-for-tests";

// The baseline of M23 W4b-S3 (plan D12, section 6), written and run green on the code before the miss path exists: what the
// resolver and the snapshot answer, how often they read and with how many arguments they call the directory, when the
// host is held by the snapshot, or the deployment has no tenant apex, or the host is no candidate for a lookup. None of
// it may move when the miss path is added.

const APEX = "sirbu.xyz";
const UNDER_HOST_SOURCE = { [TRUSTED_HOST_SOURCE_VARIABLE]: "host" };
const TENANT_HOST = `acme.${APEX}`;
const SUSPENDED_TENANT_HOST = `paused.${APEX}`;
const LEMNARIA_HOST = `lemnaria.${APEX}`;
const START_OF_TEST_TIME = new Date("2026-12-25T10:00:00Z");

function entryOf(
  organization: Parameters<typeof publicFieldsOf>[0],
  hosts: readonly string[],
  isFallbackForUnmappedHosts = false,
): HostDirectoryEntry {
  return {
    organization: publicFieldsOf(organization),
    hosts,
    isFallbackForUnmappedHosts,
    canonical: { kind: "none" },
  };
}

const HELD_DIRECTORY: HostDirectory = [
  entryOf(LEMNARIA, [LEMNARIA_HOST], true),
  entryOf(ACME, [TENANT_HOST, ACME_HOST]),
  entryOf(SUSPENDED, [SUSPENDED_TENANT_HOST, SUSPENDED_HOST]),
];

class CountingSource implements SnapshotSource {
  directoryReads = 0;
  entryReads = 0;

  readHostDirectory(): Promise<HostDirectory> {
    this.directoryReads += 1;
    return Promise.resolve(HELD_DIRECTORY);
  }

  readHostEntry(): Promise<HostDirectoryEntry | UnmappedHost> {
    this.entryReads += 1;
    return Promise.reject(new Error("no host is looked up in this baseline"));
  }

  resolveHost(): Promise<HostResolution> {
    return Promise.reject(new Error("the snapshot never asks for one host"));
  }

  listOrganizations(): Promise<readonly Organization[]> {
    return Promise.resolve([]);
  }
}

/** The directory the resolver is handed, recording each call's whole argument list. */
class RecordingDirectory implements OrganizationDirectory {
  readonly argumentLists: unknown[][] = [];

  constructor(private readonly inner: SnapshotOrganizationDirectory) {}

  resolveHost(...args: [string]): Promise<HostResolution> {
    this.argumentLists.push(args);
    return this.inner.resolveHost(...args);
  }

  listOrganizations: OrganizationDirectory["listOrganizations"] = (filter) =>
    this.inner.listOrganizations(filter);
}

function world(): { source: CountingSource; directory: RecordingDirectory } {
  const source = new CountingSource();
  return {
    source,
    directory: new RecordingDirectory(
      new SnapshotOrganizationDirectory(source),
    ),
  };
}

async function answerOf(
  host: string,
  {
    environment,
    directory,
  }: {
    environment: Record<string, string>;
    directory: RecordingDirectory;
  },
) {
  const outcome = await resolveOrganizationOfRequest(
    { get: () => host },
    { environment, directory },
  );
  return outcome.status === "resolved"
    ? outcome.organization.id
    : outcome.status;
}

function clearSlot(): void {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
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

describe("with TENANT_APEX unset, nothing about the host path is new", () => {
  const environment = UNDER_HOST_SOURCE;

  it("answers every host as it did: the mapped host by its organization, the others by the fallback", async () => {
    const { directory } = world();
    const context = { environment, directory };

    expect(await answerOf(TENANT_HOST, context)).toBe(ACME.id);
    expect(await answerOf(SUSPENDED_TENANT_HOST, context)).toBe("suspended");
    expect(await answerOf(LEMNARIA_HOST, context)).toBe(LEMNARIA.id);
    expect(await answerOf(`unknown.${APEX}`, context)).toBe(LEMNARIA.id);
    expect(await answerOf(`a.b.${APEX}`, context)).toBe(LEMNARIA.id);
    expect(await answerOf(APEX, context)).toBe(LEMNARIA.id);
    expect(await answerOf("other.example", context)).toBe(LEMNARIA.id);
  });

  it("reads the directory once and looks up no host, however many hosts ask", async () => {
    const { source, directory } = world();

    for (let n = 0; n < 50; n += 1) {
      await answerOf(`invented-${String(n)}.${APEX}`, {
        environment,
        directory,
      });
    }

    expect(source.directoryReads).toBe(1);
    expect(source.entryReads).toBe(0);
  });

  it("asks the directory with the host alone, one argument and no second", async () => {
    const { directory } = world();

    await answerOf(TENANT_HOST, { environment, directory });
    await answerOf(`unknown.${APEX}`, { environment, directory });

    expect(directory.argumentLists).toEqual([
      [TENANT_HOST],
      [`unknown.${APEX}`],
    ]);
  });

  it("answers with no source and no apex as the fallback's, from one argument", async () => {
    const { source, directory } = world();

    expect(await answerOf(TENANT_HOST, { environment: {}, directory })).toBe(
      LEMNARIA.id,
    );

    expect(directory.argumentLists).toEqual([[""]]);
    expect(source.entryReads).toBe(0);
  });
});

describe("with TENANT_APEX set, a host the snapshot holds is answered as before", () => {
  const environment = { ...UNDER_HOST_SOURCE, TENANT_APEX: APEX };

  it("answers a mapped host by its organization, a suspended one as suspended, and Lemnaria's own host as Lemnaria", async () => {
    const { source, directory } = world();
    const context = { environment, directory };

    expect(await answerOf(TENANT_HOST, context)).toBe(ACME.id);
    expect(await answerOf(SUSPENDED_TENANT_HOST, context)).toBe("suspended");
    expect(await answerOf(LEMNARIA_HOST, context)).toBe(LEMNARIA.id);
    expect(await answerOf(ACME_HOST, context)).toBe(ACME.id);

    expect(source.directoryReads).toBe(1);
    expect(source.entryReads).toBe(0);
  });

  it("still answers by the fallback a host that is no candidate for a lookup: deeper, the apex itself, another domain, a label too short", async () => {
    const { source, directory } = world();
    const context = { environment, directory };

    expect(await answerOf(`a.b.${APEX}`, context)).toBe(LEMNARIA.id);
    expect(await answerOf(APEX, context)).toBe(LEMNARIA.id);
    expect(await answerOf("acme.other.example", context)).toBe(LEMNARIA.id);
    expect(await answerOf(`ab.${APEX}`, context)).toBe(LEMNARIA.id);
    expect(await answerOf(`xn--abc.${APEX}`, context)).toBe(LEMNARIA.id);

    expect(source.entryReads).toBe(0);
  });

  it("never asks a mapped host's answer to wait: it resolves with no timer pending beyond the snapshot's own", async () => {
    const { directory } = world();
    await answerOf(TENANT_HOST, { environment, directory });

    const pending = vi.getTimerCount();
    await answerOf(TENANT_HOST, { environment, directory });

    expect(vi.getTimerCount()).toBe(pending);
    expect(isUnmappedHost(await directory.resolveHost(TENANT_HOST))).toBe(
      false,
    );
  });
});

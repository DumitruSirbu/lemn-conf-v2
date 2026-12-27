import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  HostDirectory,
  HostDirectoryEntry,
  HostResolution,
  Organization,
  OrganizationId,
  UnmappedHost,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";
import { resolveOrganizationOfRequest } from "@/lib/server/organization/organization-of-request";
import type { RequestOrganization } from "@/lib/server/organization/organization-of-request";
import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  HOST_LOOKUP_DEADLINE_MS,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";
import {
  DIRECTORY_MISS_BY_BLOCK_CEILING,
  platformCeilingFigureOf,
} from "@/lib/server/rate-limit/limit-policy";

import { currentPlatformCeilingStore } from "../../../support/platform-ceiling-store";
import {
  ACME,
  ACME_HOST,
  LEMNARIA,
  publicFieldsOf,
} from "./directory-for-tests";

// M23 W4b-S3 at the resolver, through the real snapshot, the real gate and the platform counter's fake: SU-6 (a host under
// the apex never gets the fallback), W4-6 (a new organization resolves on its first request) and the bounds on invented
// hosts.

const APEX = "sirbu.xyz";
const DIGEST_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const CEILING_FIGURE = platformCeilingFigureOf(DIRECTORY_MISS_BY_BLOCK_CEILING);
const A_VISITOR = "203.0.113.77";
const NEW_HOST = `newco.${APEX}`;
const PAUSED_HOST = `paused.${APEX}`;
const START_OF_TEST_TIME = new Date("2026-12-25T10:00:00Z");

const ENVIRONMENT: Record<string, string> = {
  [TRUSTED_HOST_SOURCE_VARIABLE]: "host",
  TENANT_APEX: APEX,
  DIGEST_SECRET,
  CLIENT_NETWORK_SOURCE: "vercel",
};

const NEWCO: FakeOrganization = {
  ...ACME,
  id: 6 as OrganizationId,
  slug: "newco",
  displayName: "newco",
};
const PAUSED: FakeOrganization = {
  ...ACME,
  id: 7 as OrganizationId,
  slug: "paused",
  displayName: "paused",
  status: "suspended",
};

/** The snapshot's source: a directory read as it was before the new organizations, and a live one-host read after. */
class WorldSource implements SnapshotSource {
  entryReads = 0;
  directoryReads = 0;
  private readonly live = new FakeOrganizationDirectory({
    organizations: [LEMNARIA, ACME, NEWCO, PAUSED],
    domains: [
      { host: ACME_HOST, organizationId: ACME.id },
      { host: NEW_HOST, organizationId: NEWCO.id },
      { host: PAUSED_HOST, organizationId: PAUSED.id },
    ],
  });
  answerOfEntry: ((host: string) => Promise<unknown>) | undefined;

  readHostDirectory(): Promise<HostDirectory> {
    this.directoryReads += 1;
    return Promise.resolve([
      oldEntry(LEMNARIA, [], true),
      oldEntry(ACME, [ACME_HOST]),
    ]);
  }

  readHostEntry(
    host: string,
    signal?: AbortSignal,
  ): Promise<HostDirectoryEntry | UnmappedHost> {
    this.entryReads += 1;
    if (this.answerOfEntry !== undefined) {
      return this.answerOfEntry(host) as Promise<HostDirectoryEntry>;
    }
    return this.live.readHostEntry(host, signal);
  }

  resolveHost(): Promise<HostResolution> {
    return Promise.reject(new Error("the snapshot never asks for one host"));
  }

  listOrganizations(): Promise<readonly Organization[]> {
    return Promise.resolve([]);
  }
}

function oldEntry(
  organization: FakeOrganization,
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

function newWorld() {
  const source = new WorldSource();
  return { source, directory: new SnapshotOrganizationDirectory(source) };
}

type World = ReturnType<typeof newWorld>;

async function resolveHost(
  host: string,
  { directory }: World,
  {
    environment = ENVIRONMENT,
    address = A_VISITOR,
  }: { environment?: Record<string, string>; address?: string } = {},
): Promise<RequestOrganization> {
  return resolveOrganizationOfRequest(
    {
      get: (name) =>
        name === "host" ? host : name === "x-forwarded-for" ? address : null,
    },
    { environment, directory },
  );
}

function idOf(outcome: RequestOrganization): number | string {
  return outcome.status === "resolved"
    ? outcome.organization.id
    : outcome.status;
}

let lines: unknown[][];

beforeEach(() => {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  vi.useFakeTimers();
  vi.setSystemTime(START_OF_TEST_TIME);
  lines = [];
  for (const level of ["warn", "error", "info", "log"] as const) {
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      lines.push(line);
    });
  }
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a new organization on its first request (W4-6)", () => {
  it("resolves on a snapshot that predates it, in one read, and again with no read", async () => {
    const world = newWorld();

    expect(idOf(await resolveHost(NEW_HOST, world))).toBe(NEWCO.id);
    expect(idOf(await resolveHost(NEW_HOST, world))).toBe(NEWCO.id);
    expect(idOf(await resolveHost(ACME_HOST, world))).toBe(ACME.id);

    expect(world.source.entryReads).toBe(1);
    expect(world.source.directoryReads).toBe(1);
  });

  it("is answered as suspended when it is, never as active and never by the fallback", async () => {
    const world = newWorld();

    expect(await resolveHost(PAUSED_HOST, world)).toEqual({
      status: "suspended",
    });
  });

  it("is served by a second instance in the same process through the shared slot: its own read, then none", async () => {
    const first = newWorld();
    const second = newWorld();

    await resolveHost(NEW_HOST, first);
    expect(idOf(await resolveHost(NEW_HOST, second))).toBe(NEWCO.id);

    expect(first.source.entryReads).toBe(1);
    expect(second.source.entryReads).toBe(0);
  });
});

describe("a host under the apex is never answered by the fallback (SU-6)", () => {
  const notFound = { status: "not-found" };

  it("answers not found when the host is absent from the database too", async () => {
    const world = newWorld();

    expect(await resolveHost(`nobody.${APEX}`, world)).toEqual(notFound);
    expect(world.source.entryReads).toBe(1);
  });

  it.each([
    ["a reserved label", `admin.${APEX}`],
    ["the label of the sign-up host", `signup.${APEX}`],
    ["the sign-up host", `join.${APEX}`],
  ])(
    "answers not found with no count and no read for %s",
    async (_name, host) => {
      const world = newWorld();
      const recording = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
      const environment = {
        ...ENVIRONMENT,
        PLATFORM_SIGNUP_HOST: `join.${APEX}`,
      };

      expect(await resolveHost(host, world, { environment })).toEqual(notFound);

      expect(world.source.entryReads).toBe(0);
      expect(recording).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "the lookup fails",
      (world: World) => {
        world.source.answerOfEntry = () => Promise.reject(new Error("down"));
      },
    ],
    [
      "the lookup answers what is not an entry",
      (world: World) => {
        world.source.answerOfEntry = () => Promise.resolve({ hosts: [] });
      },
    ],
  ])(
    "answers not found, and one line naming no host, when %s",
    async (_name, arrange) => {
      const world = newWorld();
      arrange(world);

      expect(await resolveHost(NEW_HOST, world)).toEqual(notFound);

      expect(lines).toHaveLength(1);
      expect(JSON.stringify(lines)).not.toContain("newco");
      expect(JSON.stringify(lines)).not.toContain("203.0.113");
    },
  );

  it("answers not found when the lookup runs past its deadline", async () => {
    const world = newWorld();
    world.source.answerOfEntry = () => new Promise(() => undefined);

    const answering = resolveHost(NEW_HOST, world);
    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS);

    expect(await answering).toEqual(notFound);
  });

  it("answers not found, with no read, when the counter's store is down, is late, or the block's figure is spent", async () => {
    const down = newWorld();
    const store = currentPlatformCeilingStore();
    vi.spyOn(store, "recordHits").mockRejectedValue(new Error("down"));
    expect(await resolveHost(NEW_HOST, down)).toEqual(notFound);

    const late = newWorld();
    vi.spyOn(store, "recordHits").mockImplementation(
      () => new Promise<never>(() => undefined),
    );
    const answering = resolveHost(NEW_HOST, late);
    await vi.advanceTimersByTimeAsync(300);
    expect(await answering).toEqual(notFound);

    expect(down.source.entryReads + late.source.entryReads).toBe(0);
  });

  it("answers not found, with no read, once the network block's figure is spent, and another block still reads", async () => {
    const world = newWorld();
    for (let n = 0; n < CEILING_FIGURE; n += 1) {
      await resolveHost(`spent-${String(n)}.${APEX}`, world);
    }
    expect(world.source.entryReads).toBe(CEILING_FIGURE);

    expect(await resolveHost(NEW_HOST, world)).toEqual(notFound);
    expect(world.source.entryReads).toBe(CEILING_FIGURE);
    expect(
      idOf(await resolveHost(NEW_HOST, world, { address: "198.51.100.5" })),
    ).toBe(NEWCO.id);
  });

  it.each([
    ["a deeper host", `a.b.${APEX}`],
    ["the apex itself", APEX],
    ["another domain", "acme.other.example"],
    ["a label too short", `ab.${APEX}`],
  ])(
    "still answers %s as before, by the fallback, with no count and no read",
    async (_name, host) => {
      const world = newWorld();
      const recording = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

      expect(idOf(await resolveHost(host, world))).toBe(LEMNARIA.id);

      expect(world.source.entryReads).toBe(0);
      expect(recording).not.toHaveBeenCalled();
    },
  );

  it("answers by the fallback as before for every host when no apex is configured, and looks nothing up", async () => {
    const world = newWorld();
    const withoutApex = Object.fromEntries(
      Object.entries(ENVIRONMENT).filter(([name]) => name !== "TENANT_APEX"),
    );

    expect(
      idOf(await resolveHost(NEW_HOST, world, { environment: withoutApex })),
    ).toBe(LEMNARIA.id);

    expect(world.source.entryReads).toBe(0);
  });
});

describe("a mapped host is never made to wait", () => {
  it("answers at once while the counter's store hangs and the database is slow, with no timer advanced", async () => {
    const world = newWorld();
    await resolveHost(ACME_HOST, world);
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockImplementation(
      () => new Promise<never>(() => undefined),
    );
    world.source.answerOfEntry = () => new Promise(() => undefined);

    expect(idOf(await resolveHost(ACME_HOST, world))).toBe(ACME.id);
    expect(idOf(await resolveHost(`unknown.other.example`, world))).toBe(
      LEMNARIA.id,
    );
  });
});

describe("a client that invents hosts", () => {
  it("from one network block costs at most the figure's reads in an hour, and grows nothing", async () => {
    const world = newWorld();
    await resolveHost(ACME_HOST, world);
    const slotBefore = Reflect.get(
      globalThis,
      HOST_DIRECTORY_SNAPSHOT_KEY,
    ) as object;
    const invented = 10_000;

    for (let n = 0; n < invented; n += 1) {
      expect(await resolveHost(`invented-${String(n)}.${APEX}`, world)).toEqual(
        {
          status: "not-found",
        },
      );
    }

    expect(world.source.entryReads).toBe(CEILING_FIGURE);
    expect(Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY)).toBe(
      slotBefore,
    );
    expect(Reflect.get(world.directory, "pendingLookups")).toHaveProperty(
      "size",
      0,
    );
  });

  it("spends the figure again in the next hour", async () => {
    const world = newWorld();
    for (let n = 0; n < CEILING_FIGURE + 5; n += 1) {
      await resolveHost(`invented-${String(n)}.${APEX}`, world);
    }
    await vi.advanceTimersByTimeAsync(3_600_000);

    expect(idOf(await resolveHost(NEW_HOST, world))).toBe(NEWCO.id);
  });
});

describe("what the lines hold", () => {
  it("names no visitor address and no host, whichever way a lookup ends", async () => {
    const world = newWorld();
    world.source.answerOfEntry = () =>
      Promise.reject(new Error("203.0.113.77 newco"));
    await resolveHost(NEW_HOST, world);
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
      new Error("203.0.113.77 down"),
    );
    await resolveHost(`other.${APEX}`, world);

    const written = JSON.stringify(lines);
    expect(written).not.toContain("203.0.113");
    expect(written).not.toContain("newco");
    expect(written).not.toContain("other");
  });
});

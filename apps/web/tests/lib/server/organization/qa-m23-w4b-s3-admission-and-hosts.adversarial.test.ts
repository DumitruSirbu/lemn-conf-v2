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
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";
import {
  normalizedHostOrUndefined,
  resolveOrganizationOfRequest,
} from "@/lib/server/organization/organization-of-request";
import type { RequestOrganization } from "@/lib/server/organization/organization-of-request";
import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  HOST_LOOKUP_DEADLINE_MS,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";
import { judgeTenantSubdomainHost } from "@/lib/server/organization/tenant-subdomain-host";
import {
  DIRECTORY_MISS_BY_BLOCK_CEILING,
  platformCeilingFigureOf,
} from "@/lib/server/rate-limit/limit-policy";

import {
  currentPlatformCeilingStore,
  freshPlatformCeilingStore,
} from "../../../support/platform-ceiling-store";
import {
  ACME,
  ACME_HOST,
  LEMNARIA,
  publicFieldsOf,
} from "./directory-for-tests";

/**
 * M23 W4b-S3, adversarial pass: the miss path through the real resolver, the real gate and the platform counter's fake.
 * What admission counts and refuses (the figure to the unit, per network block, with the store down, late, throwing or
 * answering garbage, and under forged headers), and what a host's spelling can make the lookup ask for.
 */

const APEX = "sirbu.xyz";
const DIGEST_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const CEILING_FIGURE = platformCeilingFigureOf(DIRECTORY_MISS_BY_BLOCK_CEILING);
const START_OF_TEST_TIME = new Date("2026-12-25T10:30:00Z");
const A_VISITOR = "203.0.113.77";
const ONE_HOUR_MS = 3_600_000;

const ENVIRONMENT: Record<string, string> = {
  [TRUSTED_HOST_SOURCE_VARIABLE]: "host",
  TENANT_APEX: APEX,
  DIGEST_SECRET,
  CLIENT_NETWORK_SOURCE: "vercel",
};

function organization(
  id: number,
  slug: string,
  status = "active",
): FakeOrganization {
  return {
    ...ACME,
    id: id as OrganizationId,
    slug,
    displayName: slug,
    status,
  };
}

const NEWCO = organization(6, "newco");
const ADMIN_ORGANIZATION = organization(8, "adminco");
const JOIN_ORGANIZATION = organization(9, "joinco");

/** A snapshot that predates every organization of the live database, and a live database that holds all of them. */
class World implements SnapshotSource {
  readonly hostsRead: string[] = [];
  private readonly live = new FakeOrganizationDirectory({
    organizations: [
      LEMNARIA,
      ACME,
      NEWCO,
      ADMIN_ORGANIZATION,
      JOIN_ORGANIZATION,
    ],
    domains: [
      { host: ACME_HOST, organizationId: ACME.id },
      { host: `newco.${APEX}`, organizationId: NEWCO.id },
      { host: `admin.${APEX}`, organizationId: ADMIN_ORGANIZATION.id },
      { host: `join.${APEX}`, organizationId: JOIN_ORGANIZATION.id },
    ],
  });
  /** A read the test makes hang or fail; by default the live database answers at once. */
  answerOfEntry: ((host: string) => Promise<unknown>) | undefined;

  readHostDirectory(): Promise<HostDirectory> {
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

  readHostEntry(
    host: string,
    signal?: AbortSignal,
  ): Promise<HostDirectoryEntry | UnmappedHost> {
    this.hostsRead.push(host);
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

function newWorld() {
  const source = new World();
  return { source, directory: new SnapshotOrganizationDirectory(source) };
}

type TestWorld = ReturnType<typeof newWorld>;

interface Visit {
  readonly environment?: Record<string, string>;
  readonly headers?: Record<string, string>;
}

function resolveHost(
  host: string,
  { directory }: TestWorld,
  { environment = ENVIRONMENT, headers = {} }: Visit = {},
): Promise<RequestOrganization> {
  const sent: Record<string, string> = {
    host,
    "x-forwarded-for": A_VISITOR,
    ...headers,
  };
  return resolveOrganizationOfRequest(
    { get: (name) => sent[name] ?? null },
    { environment, directory },
  );
}

function fromAddress(address: string): Visit {
  return { headers: { "x-forwarded-for": address } };
}

function idOf(outcome: RequestOrganization): number | string {
  return outcome.status === "resolved"
    ? outcome.organization.id
    : outcome.status;
}

let lines: unknown[][];

beforeEach(() => {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  freshPlatformCeilingStore();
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

async function spendAsManyLookupsAsAllowed(
  world: TestWorld,
  visit: Visit,
  attempts: number,
  prefix = "spend",
): Promise<void> {
  for (let n = 0; n < attempts; n += 1) {
    await resolveHost(`${prefix}-${String(n)}.${APEX}`, world, visit);
  }
}

describe("the figure, to the unit", () => {
  it("allows the figure's lookups from one network block in an hour and not one more, whatever else the block asks", async () => {
    const world = newWorld();
    await resolveHost(ACME_HOST, world);

    for (let n = 1; n <= CEILING_FIGURE + 5; n += 1) {
      await resolveHost(ACME_HOST, world);
      await resolveHost(`other.example`, world);
      await resolveHost(`admin.${APEX}`, world);
      await resolveHost(`a.b.${APEX}`, world);
      await resolveHost(`spent-${String(n)}.${APEX}`, world);
      expect(world.source.hostsRead).toHaveLength(Math.min(n, CEILING_FIGURE));
    }

    expect(CEILING_FIGURE).toBe(60);
  });

  it("counts a lookup of a host that exists, of one that does not, of one that fails, and of one that times out, each as one", async () => {
    const world = newWorld();
    const live = new FakeOrganizationDirectory({
      organizations: [LEMNARIA, NEWCO],
      domains: [{ host: `newco.${APEX}`, organizationId: NEWCO.id }],
    });
    world.source.answerOfEntry = (host) =>
      host.startsWith("down-")
        ? Promise.reject(new Error("down"))
        : host.startsWith("hang-")
          ? new Promise(() => undefined)
          : live.readHostEntry(host);
    const spent: string[] = [];
    for (let n = 0; n < 15; n += 1) {
      spent.push(`down-${String(n)}.${APEX}`, `hang-${String(n)}.${APEX}`);
    }
    for (const host of spent) {
      const answering = resolveHost(host, world);
      await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 1);
      await answering;
    }
    await spendAsManyLookupsAsAllowed(world, {}, CEILING_FIGURE, "rest");

    expect(world.source.hostsRead).toHaveLength(CEILING_FIGURE);
  });

  it("opens a new window at the hour, and not before: the last millisecond of the hour is still refused", async () => {
    const world = newWorld();
    await spendAsManyLookupsAsAllowed(world, {}, CEILING_FIGURE + 3);
    expect(world.source.hostsRead).toHaveLength(CEILING_FIGURE);

    vi.setSystemTime(new Date("2026-12-25T10:59:59.999Z"));
    await resolveHost(`newco.${APEX}`, world);
    expect(world.source.hostsRead).toHaveLength(CEILING_FIGURE);

    vi.setSystemTime(new Date("2026-12-25T11:00:00.000Z"));
    expect(idOf(await resolveHost(`newco.${APEX}`, world))).toBe(NEWCO.id);
    expect(world.source.hostsRead).toHaveLength(CEILING_FIGURE + 1);
  });

  it("holds the same figure in the hour after, so the window is no longer than the hour", async () => {
    const world = newWorld();
    await spendAsManyLookupsAsAllowed(world, {}, CEILING_FIGURE);
    vi.setSystemTime(new Date(START_OF_TEST_TIME.getTime() + ONE_HOUR_MS));
    await spendAsManyLookupsAsAllowed(world, {}, CEILING_FIGURE + 4, "again");

    expect(world.source.hostsRead).toHaveLength(2 * CEILING_FIGURE);
  });
});

describe("one count for each network block", () => {
  it.each([
    ["the same address", "203.0.113.5", "203.0.113.5", true],
    ["two addresses of one /24", "203.0.113.1", "203.0.113.254", true],
    ["addresses of two /24 blocks", "203.0.113.1", "203.0.114.1", false],
    [
      "an IPv4-mapped IPv6 address and its IPv4 block",
      "203.0.113.9",
      "::ffff:203.0.113.200",
      true,
    ],
    [
      "two addresses of one IPv6 /64",
      "2001:db8:1:2::1",
      "2001:db8:1:2:ffff:ffff:ffff:ffff",
      true,
    ],
    [
      "addresses of two IPv6 /64 blocks",
      "2001:db8:1:2::1",
      "2001:db8:1:3::1",
      false,
    ],
    [
      "the same IPv6 address written long and short",
      "2001:db8:0:0:0:0:0:1",
      "2001:db8::1",
      true,
    ],
    ["an IPv4 block and an IPv6 one", "203.0.113.1", "2001:db8:1:2::1", false],
  ])("counts %s as %s", async (_name, first, second, isShared) => {
    const world = newWorld();
    await spendAsManyLookupsAsAllowed(
      world,
      fromAddress(first),
      CEILING_FIGURE,
    );
    const readsBefore = world.source.hostsRead.length;

    await resolveHost(`newco.${APEX}`, world, fromAddress(second));

    expect(world.source.hostsRead.length - readsBefore).toBe(isShared ? 0 : 1);
  });
});

describe("forged headers", () => {
  const GARBAGE_ADDRESSES = [
    "",
    "garbage",
    "1.2.3.4, 5.6.7.8",
    "1.2.3.4:80",
    " 1.2.3.4",
    "1.2.3.4 ",
    "[2001:db8::1]",
    "01.2.3.4",
    "1.2.3",
    "1.2.3.256",
    "2001:db8::1%eth0",
    "unknown",
    "x".repeat(100),
    "1.2.3.4\n5.6.7.8",
  ];

  it("cannot lift the figure by varying an address that is no single address: all of it is one block", async () => {
    const world = newWorld();

    for (let n = 0; n < 4 * CEILING_FIGURE; n += 1) {
      const forged = `${GARBAGE_ADDRESSES[n % GARBAGE_ADDRESSES.length] ?? ""}${String(n)}`;
      await resolveHost(
        `forged-${String(n)}.${APEX}`,
        world,
        fromAddress(forged),
      );
    }

    expect(world.source.hostsRead.length).toBeLessThanOrEqual(CEILING_FIGURE);
  });

  it("cannot lift the figure by varying any header but the one the source names, while the named one is fixed", async () => {
    const world = newWorld();
    const others = [
      "x-real-ip",
      "x-vercel-forwarded-for",
      "cf-connecting-ip",
      "true-client-ip",
      "x-client-ip",
      "forwarded",
      "x-forwarded-host",
      "x-original-forwarded-for",
      "x-lemnaria-organization",
    ];

    for (let n = 0; n < 2 * CEILING_FIGURE; n += 1) {
      const headers: Record<string, string> = {};
      for (const name of others)
        headers[name] = `198.51.${String(n % 250)}.${String(n % 200)}`;
      await resolveHost(`forged-${String(n)}.${APEX}`, world, { headers });
    }

    expect(world.source.hostsRead).toHaveLength(CEILING_FIGURE);
  });

  it("puts every request in one shared block when no network source is named, whatever the header says", async () => {
    const world = newWorld();
    const withoutSource = { ...ENVIRONMENT };
    Reflect.deleteProperty(withoutSource, "CLIENT_NETWORK_SOURCE");

    for (let n = 0; n < 2 * CEILING_FIGURE; n += 1) {
      await resolveHost(`shared-${String(n)}.${APEX}`, world, {
        environment: withoutSource,
        headers: { "x-forwarded-for": `198.51.${String(n % 250)}.1` },
      });
    }

    expect(world.source.hostsRead).toHaveLength(CEILING_FIGURE);
  });

  it("does not take the host from a forwarding header: a tenant host in x-forwarded-host is no candidate while Host is another domain", async () => {
    const world = newWorld();

    const outcome = await resolveHost("lemnaria.example", world, {
      headers: { "x-forwarded-host": `newco.${APEX}` },
    });

    expect(idOf(outcome)).toBe(LEMNARIA.id);
    expect(world.source.hostsRead).toEqual([]);
  });
});

describe("what the gate is missing, or is given", () => {
  const outcomesWithoutAnyRead: readonly [string, Record<string, string>][] = [
    ["no digest secret", { ...ENVIRONMENT, DIGEST_SECRET: "" }],
    [
      "a digest secret of the wrong length",
      { ...ENVIRONMENT, DIGEST_SECRET: "00ff" },
    ],
    [
      "a digest secret that is no hexadecimal",
      { ...ENVIRONMENT, DIGEST_SECRET: "zz".repeat(32) },
    ],
    [
      "a digest secret in capitals",
      { ...ENVIRONMENT, DIGEST_SECRET: DIGEST_SECRET.toUpperCase() },
    ],
    [
      "a misconfigured network source",
      { ...ENVIRONMENT, CLIENT_NETWORK_SOURCE: "cloudflare" },
    ],
    ["an empty network source", { ...ENVIRONMENT, CLIENT_NETWORK_SOURCE: "" }],
    [
      "a ceiling flag misplaced beside a source",
      { ...ENVIRONMENT, LEMNARIA_E2E_RATE_LIMIT_POLICY: "1" },
    ],
  ];

  it.each(outcomesWithoutAnyRead)(
    "reads nothing, counts nothing and answers not found with %s",
    async (_name, environment) => {
      const world = newWorld();
      const recording = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

      expect(
        await resolveHost(`newco.${APEX}`, world, { environment }),
      ).toEqual({
        status: "not-found",
      });

      expect(world.source.hostsRead).toEqual([]);
      expect(recording).not.toHaveBeenCalled();
    },
  );

  it("never reads the one host the counter lied about, whatever garbage the counter answers", async () => {
    const garbage: readonly unknown[] = [
      undefined,
      null,
      [],
      [0],
      [-1],
      [Number.NaN],
      [Number.POSITIVE_INFINITY],
      ["1"],
      [1.5],
      {},
      "1",
      1,
      [[1]],
    ];
    for (const answer of garbage) {
      const world = newWorld();
      vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockResolvedValue(
        answer as readonly number[],
      );

      expect(await resolveHost(`newco.${APEX}`, world)).toEqual({
        status: "not-found",
      });

      expect(world.source.hostsRead).toEqual([]);
    }
  });

  it("never reads when the counter throws at once, rejects with anything, or answers after the deadline", async () => {
    const store = currentPlatformCeilingStore();
    const failures: readonly (() => Promise<readonly number[]>)[] = [
      () => {
        throw new Error("sync");
      },
      () => Promise.reject(new Error("down")),
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store may reject with anything
      () => Promise.reject(undefined),
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve([1]);
          }, 301);
        }),
      () => new Promise<never>(() => undefined),
    ];
    for (const failure of failures) {
      const world = newWorld();
      vi.spyOn(store, "recordHits").mockImplementation(failure);

      const answering = resolveHost(`newco.${APEX}`, world);
      await vi.advanceTimersByTimeAsync(400);

      expect(await answering).toEqual({ status: "not-found" });
      expect(world.source.hostsRead).toEqual([]);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reads when the counter answers in the last millisecond before its deadline, and not at the deadline", async () => {
    const store = currentPlatformCeilingStore();
    const answeringAt = (ms: number) => () =>
      new Promise<readonly number[]>((resolve) =>
        setTimeout(() => {
          resolve([1]);
        }, ms),
      );

    const inTime = newWorld();
    vi.spyOn(store, "recordHits").mockImplementation(answeringAt(299));
    const first = resolveHost(`newco.${APEX}`, inTime);
    await vi.advanceTimersByTimeAsync(300);
    expect(idOf(await first)).toBe(NEWCO.id);

    Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
    const late = newWorld();
    vi.spyOn(store, "recordHits").mockImplementation(answeringAt(301));
    const second = resolveHost(`newco.${APEX}`, late);
    await vi.advanceTimersByTimeAsync(400);
    expect(await second).toEqual({ status: "not-found" });
    expect(late.source.hostsRead).toEqual([]);
  });

  it("raises no unhandled rejection and leaves no timer when the counter rejects after the deadline", async () => {
    const world = newWorld();
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockImplementation(
      () =>
        new Promise((_resolve, reject) =>
          setTimeout(() => {
            reject(new Error("late"));
          }, 2_000),
        ),
    );
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const answering = resolveHost(`newco.${APEX}`, world);
      await vi.advanceTimersByTimeAsync(400);
      expect(await answering).toEqual({ status: "not-found" });
      await vi.advanceTimersByTimeAsync(5_000);
    } finally {
      process.off("unhandledRejection", unhandled);
    }

    expect(unhandled).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("makes one count for a request that makes one read, and one read for requests that wait together for one host", async () => {
    const world = newWorld();
    const recording = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    await resolveHost(`newco.${APEX}`, world);
    expect(recording).toHaveBeenCalledTimes(1);

    // How many counts a crowd makes cannot be read here: under concurrency vitest hands the gate's dynamic import of the
    // store instance a store other than the mocked one, so only the reads are held to account.
    const crowd = newWorld();
    Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
    await Promise.all(
      Array.from({ length: 50 }, () => resolveHost(`newco.${APEX}`, crowd)),
    );

    expect(crowd.source.hostsRead).toEqual([`newco.${APEX}`]);
  });

  it("spends one hit for each request that reaches the gate before a lookup has begun: 61 asks for one new host spend 61 hits, make one read, and leave the block's next new host refused", async () => {
    const world = newWorld();
    const store = currentPlatformCeilingStore();
    const record = store.recordHits.bind(store);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const recording = vi
      .spyOn(store, "recordHits")
      .mockImplementation(async (buckets) => {
        await gate;
        return record(buckets);
      });

    // One request at a time reaches the gate, so no two dynamic imports of the limiter overlap; then all are released.
    const asking: Promise<RequestOrganization>[] = [];
    for (let n = 0; n <= CEILING_FIGURE; n += 1) {
      asking.push(resolveHost(`newco.${APEX}`, world));
      for (
        let spin = 0;
        spin < 200 && recording.mock.calls.length <= n;
        spin += 1
      ) {
        await vi.advanceTimersByTimeAsync(0);
      }
      expect(recording.mock.calls).toHaveLength(n + 1);
    }
    release();
    const outcomes = await Promise.all(asking);

    expect(outcomes.map(idOf)).toEqual(asking.map(() => NEWCO.id));
    expect(world.source.hostsRead).toEqual([`newco.${APEX}`]);
    expect(await resolveHost(`second.${APEX}`, world)).toEqual({
      status: "not-found",
    });
    expect(world.source.hostsRead).toEqual([`newco.${APEX}`]);
    expect(recording.mock.calls).toHaveLength(CEILING_FIGURE + 2);
  });

  it("makes no count at all for requests that join a read already in flight", async () => {
    const world = newWorld();
    world.source.answerOfEntry = () => new Promise(() => undefined);
    const recording = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const first = resolveHost(`newco.${APEX}`, world);
    await vi.advanceTimersByTimeAsync(50);
    expect(recording).toHaveBeenCalledTimes(1);

    const joiners = Array.from({ length: 30 }, () =>
      resolveHost(`newco.${APEX}`, world, fromAddress("198.51.100.4")),
    );
    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 1);

    expect(recording).toHaveBeenCalledTimes(1);
    expect(
      (await Promise.all([first, ...joiners])).every(
        (outcome) => outcome.status === "not-found",
      ),
    ).toBe(true);
  });
});

describe("a reserved label and the sign-up host are never looked up and never counted", () => {
  it.each([
    [`admin.${APEX}`],
    [`ADMIN.${APEX}`],
    [`Admin.${APEX}:443`],
    [`www.${APEX}.`],
    [`signup.${APEX}`],
    [`join.${APEX}`],
    [`JOIN.${APEX}`],
    [`join.${APEX}.:8080`],
  ])(
    "answers not found for %s even though the database maps it, with no read and no count",
    async (host) => {
      const world = newWorld();
      const recording = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
      const environment = {
        ...ENVIRONMENT,
        PLATFORM_SIGNUP_HOST: `join.${APEX}`,
      };

      expect(await resolveHost(host, world, { environment })).toEqual({
        status: "not-found",
      });

      expect(world.source.hostsRead).toEqual([]);
      expect(recording).not.toHaveBeenCalled();
    },
  );

  it("refuses only the sign-up host itself: the same label under the tenant apex is a tenant's when the sign-up host is another domain", async () => {
    const world = newWorld();
    const environment = {
      ...ENVIRONMENT,
      PLATFORM_SIGNUP_HOST: "join.platform.example",
    };

    expect(
      idOf(await resolveHost(`join.${APEX}`, world, { environment })),
    ).toBe(JOIN_ORGANIZATION.id);
    expect(world.source.hostsRead).toEqual([`join.${APEX}`]);
  });

  it("looks the sign-up host's label up as any other when the sign-up host is not configured or is malformed", async () => {
    for (const signupHost of [
      undefined,
      "",
      "JOIN.sirbu.xyz",
      `join.${APEX}:80`,
    ]) {
      const world = newWorld();
      Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
      freshPlatformCeilingStore();
      const environment: Record<string, string> = { ...ENVIRONMENT };
      if (signupHost !== undefined)
        environment.PLATFORM_SIGNUP_HOST = signupHost;

      expect(
        idOf(await resolveHost(`join.${APEX}`, world, { environment })),
      ).toBe(JOIN_ORGANIZATION.id);
    }
  });
});

describe("a host's spelling", () => {
  it.each([
    [`newco.${APEX}`],
    [`NEWCO.${APEX}`],
    [`NewCo.${APEX.toUpperCase()}`],
    [`newco.${APEX}:443`],
    [`newco.${APEX}:`],
    [`newco.${APEX}.`],
    [`newco.${APEX}:80`],
    [`newco.${APEX}:99999999999`],
    [`newco.${APEX}\u3002`],
    [`newco.${APEX}\n`],
    [`newco.${APEX}/`],
    [`newco.${APEX}/path?q=1`],
    [`newco.${APEX}?q`],
    [`newco.${APEX}#x`],
    [`newco.${APEX}\\`],
    [`\tnewco.${APEX}`],
  ])(
    "is looked up as one host, newco.%s, in its stored shape, and answered by the organization",
    async (spelling) => {
      const world = newWorld();

      expect(idOf(await resolveHost(spelling, world))).toBe(NEWCO.id);

      expect(world.source.hostsRead).toEqual([`newco.${APEX}`]);
    },
  );

  it("is one lookup when five spellings of one host wait for it together", async () => {
    const world = newWorld();
    const spellings = [
      `newco.${APEX}`,
      `NEWCO.${APEX}`,
      `newco.${APEX}.`,
      `newco.${APEX}:443`,
      `Newco.${APEX}:8443`,
    ];

    const outcomes = await Promise.all(
      spellings.map((host) => resolveHost(host, world)),
    );

    expect(outcomes.map(idOf)).toEqual(spellings.map(() => NEWCO.id));
    expect(world.source.hostsRead).toEqual([`newco.${APEX}`]);
  });

  it.each([
    [`newco..${APEX}`],
    [`.newco.${APEX}`],
    [`newco.${APEX}..`],
    [`new_co.${APEX}`],
    [`new co.${APEX}`],
    [`newco.${APEX}\u0000`],
    [`newco.${APEX}@evil.example`],
    [`newco@${APEX}`],
    [`user:pass@newco.${APEX}`],
    [`newco.${APEX}:443:443`],
    [`xn--newco-9a.${APEX}`],
    [`n\u00e9wco.${APEX}`],
    [`${"a".repeat(64)}.${APEX}`],
    [`${"a".repeat(300)}.${APEX}`],
    [`${"a.".repeat(200)}${APEX}`],
    ["x".repeat(5_000)],
    [`newco.${APEX}.evil.example`],
    [`evil-${APEX}`],
    [`evilsirbu.xyz`],
    [`newco-${APEX}`],
    [APEX],
    [`.${APEX}`],
    [`a.b.${APEX}`],
    [""],
  ])(
    "is no candidate, so costs no read and no count, and is answered as at HEAD (the fallback): %s",
    async (spelling) => {
      const world = newWorld();
      const recording = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

      const outcome = await resolveHost(spelling.slice(0, 5_000), world);

      expect(world.source.hostsRead).toEqual([]);
      expect(recording).not.toHaveBeenCalled();
      expect(idOf(outcome)).toBe(LEMNARIA.id);
    },
  );

  it("never makes the lookup ask for anything but a normalised one-label host of the apex, whatever the text, and never answers a candidate by the fallback", async () => {
    const piece = fc.constantFrom(
      "a",
      "A",
      "b",
      "0",
      "-",
      "_",
      ".",
      "..",
      ":",
      ":443",
      " ",
      "\t",
      "/",
      "@",
      "%",
      "\u00e9",
      "\u3002",
      "xn--",
      "newco",
      "NEWCO",
      `.${APEX}`,
      `.${APEX.toUpperCase()}`,
      `.${APEX}.`,
      "\u0000",
    );
    const hostText = fc
      .array(piece, { minLength: 1, maxLength: 8 })
      .map((pieces) => pieces.join(""));

    await fc.assert(
      fc.asyncProperty(hostText, async (text) => {
        Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
        freshPlatformCeilingStore();
        const world = newWorld();

        const outcome = await resolveHost(text, world);

        const normalised = normalizedHostOrUndefined(text) ?? "";
        const isCandidate =
          judgeTenantSubdomainHost(normalised, APEX).kind === "candidate";
        for (const read of world.source.hostsRead) {
          expect(read).toBe(normalised);
          expect(judgeTenantSubdomainHost(read, APEX).kind).toBe("candidate");
        }
        if (isCandidate) {
          expect(idOf(outcome)).not.toBe(LEMNARIA.id);
        } else {
          expect(world.source.hostsRead).toEqual([]);
        }
      }),
      { seed: 20_261_227, numRuns: 600 },
    );
  });
});

describe("the lines", () => {
  it("number a few and name no host, address or secret, with the counter and the database failing for a thousand hosts", async () => {
    const world = newWorld();
    world.source.answerOfEntry = () =>
      Promise.reject(new Error(`${A_VISITOR} ${DIGEST_SECRET} newco.${APEX}`));
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValueOnce(
      new Error(`${A_VISITOR} ${DIGEST_SECRET}`),
    );
    for (let n = 0; n < 1_000; n += 1) {
      const address = `198.51.${String(n % 250)}.${String(n % 200)}`;
      await resolveHost(
        `invented-${String(n)}.${APEX}`,
        world,
        fromAddress(address),
      );
    }

    expect(lines.length).toBeLessThanOrEqual(6);
    const written = JSON.stringify(lines);
    for (const forbidden of [
      A_VISITOR,
      "198.51",
      DIGEST_SECRET,
      "invented-",
      APEX,
      "newco",
    ]) {
      expect(written).not.toContain(forbidden);
    }
  });
});

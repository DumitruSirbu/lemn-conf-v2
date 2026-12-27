import {
  OrganizationDirectoryError,
  isUnmappedHost,
} from "@lemnaria/persistence";
import type {
  HostDirectory,
  HostDirectoryEntry,
  HostResolution,
  Organization,
  OrganizationFilter,
  UnmappedHost,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  SNAPSHOT_ASK_DEADLINE_MS,
  SNAPSHOT_INTERVAL_MS,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  IDN_HOST_STORED,
  LEMNARIA,
  publicFieldsOf,
  SUSPENDED,
  SUSPENDED_HOST,
} from "./directory-for-tests";

const SWEEP_SEED = 20_261_223;
const RANDOM_HOSTS = 10_000;
const BURST_SIZE = 100;
const ONE_HOUR_MS = 3_600_000;
const START_OF_TEST_TIME = new Date("2026-12-23T10:00:00Z");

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

const FULL_DIRECTORY: HostDirectory = [
  entryOf(LEMNARIA, [], true),
  entryOf(ACME, [ACME_HOST]),
  entryOf(BETA, [BETA_HOST, IDN_HOST_STORED]),
  entryOf(SUSPENDED, [SUSPENDED_HOST]),
];

const LEMNARIA_ALONE: HostDirectory = [entryOf(LEMNARIA, [], true)];

const UNREADABLE_HOST = "unreadable.example";

interface Deferred {
  readonly promise: Promise<HostDirectory>;
  readonly resolve: (directory: HostDirectory) => void;
}

function deferred(): Deferred {
  let resolve: (directory: HostDirectory) => void = () => undefined;
  const promise = new Promise<HostDirectory>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

type Reading = () => Promise<HostDirectory>;

/** A source that counts its reads and answers each with the next scripted reading, then with `FULL_DIRECTORY`. */
class ScriptedSource implements SnapshotSource {
  reads = 0;
  listings = 0;
  hostQueries = 0;
  private readonly script: Reading[];

  constructor(...script: Reading[]) {
    this.script = script;
  }

  readHostDirectory(): Promise<HostDirectory> {
    this.reads += 1;
    const next = this.script.shift();
    return next === undefined ? Promise.resolve(FULL_DIRECTORY) : next();
  }

  /** The snapshot answers a host itself; a query of this source for one host is a query per host. */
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
    return Promise.resolve([publicFieldsOf(LEMNARIA)]);
  }
}

function answering(directory: HostDirectory): Reading {
  return () => Promise.resolve(directory);
}

function failingWith(failure: Error): Reading {
  return () => Promise.reject(failure);
}

function snapshotOver(source: SnapshotSource) {
  return new SnapshotOrganizationDirectory(source);
}

async function idOf(
  directory: SnapshotOrganizationDirectory,
  host: string,
): Promise<number | "unmapped"> {
  const resolution = await directory.resolveHost(host);
  return isUnmappedHost(resolution) ? "unmapped" : resolution.id;
}

/** What the mapping says for a host, written apart from the decorator: the oracle of the property above. */
function idOracleOf(directory: HostDirectory) {
  return async (host: string): Promise<number | "unmapped"> => {
    const owner = directory.find((entry) => entry.hosts.includes(host));
    const answering =
      owner ?? directory.find((entry) => entry.isFallbackForUnmappedHosts);
    await Promise.resolve();
    return answering === undefined || answering.organization === "unreadable"
      ? "unmapped"
      : answering.organization.id;
  };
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

describe("how many times the directory is read", () => {
  it("reads once for 10,000 random hosts in one interval, and answers each by its own mapping (W1-1)", async () => {
    const source = new ScriptedSource();
    const directory = snapshotOver(source);
    const mapped = [ACME_HOST, BETA_HOST, IDN_HOST_STORED, SUSPENDED_HOST];
    const expectedIdOfMapped = new Map<string, number>([
      [ACME_HOST, ACME.id],
      [BETA_HOST, BETA.id],
      [IDN_HOST_STORED, BETA.id],
      [SUSPENDED_HOST, SUSPENDED.id],
    ]);

    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.domain(),
          fc.string({ unit: "binary" }),
          fc.constantFrom(...mapped),
        ),
        async (host) => {
          const id = await idOf(directory, host);

          expect(id).toBe(expectedIdOfMapped.get(host) ?? LEMNARIA.id);
        },
      ),
      { seed: SWEEP_SEED, numRuns: RANDOM_HOSTS },
    );

    expect(source.reads).toBe(1);
    expect(source.hostQueries).toBe(0);
  });

  it("reads exactly when a request finds the snapshot as old as its interval, whatever order and pace the hosts arrive in", async () => {
    const waits = [
      0,
      1,
      SNAPSHOT_INTERVAL_MS - 1,
      SNAPSHOT_INTERVAL_MS,
      SNAPSHOT_INTERVAL_MS + 1,
    ];
    const mapped = [ACME_HOST, BETA_HOST, SUSPENDED_HOST, "unmapped.example"];
    const stepsOfARun = fc.array(
      fc.record({
        host: fc.constantFrom(...mapped),
        waitMs: fc.constantFrom(...waits),
      }),
      { minLength: 1, maxLength: 40 },
    );

    await fc.assert(
      fc.asyncProperty(stepsOfARun, async (steps) => {
        clearSlot();
        vi.setSystemTime(START_OF_TEST_TIME);
        const source = new ScriptedSource();
        const directory = snapshotOver(source);
        const oracle = idOracleOf(FULL_DIRECTORY);
        let expectedReads = 0;
        let lastReadAtMs: number | undefined;

        for (const { host, waitMs } of steps) {
          vi.advanceTimersByTime(waitMs);
          const nowMs = Date.now();
          if (
            lastReadAtMs === undefined ||
            nowMs - lastReadAtMs >= SNAPSHOT_INTERVAL_MS
          ) {
            expectedReads += 1;
            lastReadAtMs = nowMs;
          }

          expect(await idOf(directory, host), host).toBe(await oracle(host));
          expect(source.reads).toBe(expectedReads);
        }
      }),
      { seed: SWEEP_SEED, numRuns: 300 },
    );
  });

  it("reads once for 100 requests at once on an empty slot, and every one gets its answer", async () => {
    const source = new ScriptedSource();
    const directory = snapshotOver(source);

    const ids = await Promise.all(
      Array.from({ length: BURST_SIZE }, () => idOf(directory, ACME_HOST)),
    );

    expect(source.reads).toBe(1);
    expect(ids).toEqual(Array.from({ length: BURST_SIZE }, () => ACME.id));
  });

  it("asks nothing when another module copy has already loaded the snapshot", async () => {
    const firstCopy = new ScriptedSource();
    const secondCopy = new ScriptedSource();
    await idOf(snapshotOver(firstCopy), ACME_HOST);

    const id = await idOf(snapshotOver(secondCopy), ACME_HOST);

    expect(id).toBe(ACME.id);
    expect(firstCopy.reads).toBe(1);
    expect(secondCopy.reads).toBe(0);
  });

  it("reads again only when a request finds the snapshot as old as its interval", async () => {
    const source = new ScriptedSource();
    const directory = snapshotOver(source);

    await idOf(directory, ACME_HOST);
    vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS - 1);
    await idOf(directory, ACME_HOST);
    const readsBeforeTheInterval = source.reads;
    vi.advanceTimersByTime(1);
    await idOf(directory, ACME_HOST);

    expect(readsBeforeTheInterval).toBe(1);
    expect(source.reads).toBe(2);
  });

  it("reads nothing while no request arrives, and holds no timer", async () => {
    const source = new ScriptedSource();
    const directory = snapshotOver(source);
    await idOf(directory, ACME_HOST);

    await vi.advanceTimersByTimeAsync(SNAPSHOT_INTERVAL_MS * 10);

    expect(source.reads).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes listOrganizations straight through, without reading the snapshot", async () => {
    const source = new ScriptedSource();
    const directory = snapshotOver(source);
    const everything: OrganizationFilter = {
      kinds: "every",
      statuses: "every",
    };

    await directory.listOrganizations(everything);
    await directory.listOrganizations(everything);

    expect(source.listings).toBe(2);
    expect(source.reads).toBe(0);
  });
});

describe("the deadline on the ask (D7)", () => {
  it("rejects every waiting request at 5,000 ms as unavailable, and the next request asks again", async () => {
    const never = deferred();
    const source = new ScriptedSource(() => never.promise);
    const directory = snapshotOver(source);
    let settledCount = 0;
    const waiting = Array.from({ length: BURST_SIZE }, () =>
      directory.resolveHost(ACME_HOST),
    ).map((request) =>
      request.then(
        () => {
          settledCount += 1;
        },
        (failure: unknown) => {
          settledCount += 1;
          return failure;
        },
      ),
    );

    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS - 1);
    const settledBeforeTheDeadline = settledCount;
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all(waiting);
    const nextAnswer = await idOf(directory, ACME_HOST);

    expect(source.reads).toBe(2);
    expect(settledBeforeTheDeadline).toBe(0);
    expect(settledCount).toBe(BURST_SIZE);
    expect(nextAnswer).toBe(ACME.id);
  });

  it("fails with the directory's unavailable failure, a fixed text with no host in it", async () => {
    const directory = snapshotOver(
      new ScriptedSource(() => deferred().promise),
    );
    const request = directory.resolveHost(ACME_HOST);
    const failure = request.catch((thrown: unknown) => thrown);

    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS);

    const thrown = await failure;
    expect(thrown).toBeInstanceOf(OrganizationDirectoryError);
    expect(thrown).toMatchObject({ failure: "unavailable" });
    expect((thrown as Error).message).not.toContain(ACME_HOST);
  });

  it("accepts an answer that comes just inside the deadline", async () => {
    const slow = deferred();
    const directory = snapshotOver(new ScriptedSource(() => slow.promise));
    const request = idOf(directory, ACME_HOST);

    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS - 1);
    slow.resolve(FULL_DIRECTORY);

    expect(await request).toBe(ACME.id);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets a late answer fill the slot, so the next request asks nothing", async () => {
    const late = deferred();
    const source = new ScriptedSource(() => late.promise);
    const directory = snapshotOver(source);
    const missed = directory.resolveHost(ACME_HOST).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS);
    await missed;

    late.resolve(FULL_DIRECTORY);
    await vi.advanceTimersByTimeAsync(0);

    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);
    expect(source.reads).toBe(1);
  });

  it("keeps the newer answer when an older ask answers late", async () => {
    const oldAsk = deferred();
    const source = new ScriptedSource(
      () => oldAsk.promise,
      answering(LEMNARIA_ALONE),
    );
    const directory = snapshotOver(source);
    const missed = directory.resolveHost(ACME_HOST).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS);
    await missed;
    const newer = await idOf(directory, ACME_HOST);

    oldAsk.resolve(FULL_DIRECTORY);
    await vi.advanceTimersByTimeAsync(0);

    expect(newer).toBe(LEMNARIA.id);
    expect(await idOf(directory, ACME_HOST)).toBe(LEMNARIA.id);
    expect(source.reads).toBe(2);
  });

  it("does not let a late failure of an abandoned ask escape as an unhandled rejection", async () => {
    const late = deferred();
    const abandoned = new Promise<HostDirectory>((_resolve, reject) => {
      void late.promise.then(() => {
        reject(new Error("the driver gave up"));
      });
    });
    const directory = snapshotOver(new ScriptedSource(() => abandoned));
    const unhandled = vi.fn();
    process.once("unhandledRejection", unhandled);
    const missed = directory.resolveHost(ACME_HOST).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS);
    await missed;

    late.resolve(FULL_DIRECTORY);
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();

    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe("a failed refresh (D5)", () => {
  it("fails the request once the interval has passed, and never serves the old snapshot in its place", async () => {
    const failure = new OrganizationDirectoryError("database");
    const source = new ScriptedSource(
      answering(FULL_DIRECTORY),
      failingWith(failure),
      failingWith(failure),
    );
    const directory = snapshotOver(source);
    await idOf(directory, ACME_HOST);

    vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS);

    await expect(directory.resolveHost(ACME_HOST)).rejects.toBe(failure);
    await expect(directory.resolveHost(ACME_HOST)).rejects.toBe(failure);
    expect(source.reads).toBe(3);
  });

  it("does not keep a failed ask: the next request asks again and is answered", async () => {
    const source = new ScriptedSource(
      failingWith(new OrganizationDirectoryError("unavailable")),
    );
    const directory = snapshotOver(source);

    const burst = await Promise.allSettled([
      idOf(directory, ACME_HOST),
      idOf(directory, ACME_HOST),
    ]);

    expect(burst.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    expect(source.reads).toBe(1);
    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);
    expect(source.reads).toBe(2);
  });

  it("fails the request when the source throws before it returns a promise", async () => {
    const directory = snapshotOver(
      new ScriptedSource(() => {
        throw new Error("the source broke");
      }),
    );

    await expect(directory.resolveHost(ACME_HOST)).rejects.toThrow(
      "the source broke",
    );
    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);
  });
});

describe("a remapped host", () => {
  it("is taken at the first request that finds the old snapshot as old as its interval, and not before", async () => {
    const remapped: HostDirectory = [
      entryOf(LEMNARIA, [], true),
      entryOf(ACME, []),
      entryOf(BETA, [ACME_HOST]),
    ];
    const directory = snapshotOver(
      new ScriptedSource(answering(FULL_DIRECTORY), answering(remapped)),
    );
    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);

    vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS - 1);
    const beforeTheInterval = await idOf(directory, ACME_HOST);
    vi.advanceTimersByTime(1);

    expect(beforeTheInterval).toBe(ACME.id);
    expect(await idOf(directory, ACME_HOST)).toBe(BETA.id);
  });
});

describe("the clock", () => {
  it("steps back an hour and refreshes at once, instead of serving the old snapshot for an hour", async () => {
    const source = new ScriptedSource();
    const directory = snapshotOver(source);
    await idOf(directory, ACME_HOST);

    vi.setSystemTime(new Date(START_OF_TEST_TIME.getTime() - ONE_HOUR_MS));
    await idOf(directory, ACME_HOST);
    const readsAfterTheStep = source.reads;
    await idOf(directory, ACME_HOST);

    expect(readsAfterTheStep).toBe(2);
    expect(source.reads).toBe(2);
  });
});

describe("what a host resolves to (D6)", () => {
  it("answers a mapped suspended host with its own organization, never the fallback", async () => {
    const directory = snapshotOver(new ScriptedSource());

    const resolution = await directory.resolveHost(SUSPENDED_HOST);

    expect(resolution).toEqual(publicFieldsOf(SUSPENDED));
  });

  it("answers the fallback for a host nobody mapped, and for a host that is no stored-shape host", async () => {
    const directory = snapshotOver(new ScriptedSource());

    expect(await idOf(directory, "unmapped.example")).toBe(LEMNARIA.id);
    expect(await idOf(directory, "")).toBe(LEMNARIA.id);
    expect(await idOf(directory, "a b@c/d")).toBe(LEMNARIA.id);
  });

  it("answers an unmapped host as unmapped when no organization is the fallback", async () => {
    const directory = snapshotOver(
      new ScriptedSource(answering([entryOf(ACME, [ACME_HOST])])),
    );

    expect(await idOf(directory, "unmapped.example")).toBe("unmapped");
    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);
  });

  it("fails only the hosts of an organization it could not read, and never answers the fallback for them", async () => {
    const directory = snapshotOver(
      new ScriptedSource(
        answering([
          ...FULL_DIRECTORY,
          {
            organization: "unreadable",
            hosts: [UNREADABLE_HOST],
            isFallbackForUnmappedHosts: false,
            canonical: { kind: "none" },
          },
        ]),
      ),
    );

    await expect(directory.resolveHost(UNREADABLE_HOST)).rejects.toMatchObject({
      failure: "unexpected-answer",
    });
    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);
    expect(await idOf(directory, BETA_HOST)).toBe(BETA.id);
    expect(await idOf(directory, "unmapped.example")).toBe(LEMNARIA.id);
  });

  it("fails only the unmapped hosts when the fallback is the organization it could not read", async () => {
    const directory = snapshotOver(
      new ScriptedSource(
        answering([
          {
            organization: "unreadable",
            hosts: [],
            isFallbackForUnmappedHosts: true,
            canonical: { kind: "none" },
          },
          entryOf(ACME, [ACME_HOST]),
        ]),
      ),
    );

    await expect(
      directory.resolveHost("unmapped.example"),
    ).rejects.toMatchObject({ failure: "unexpected-answer" });
    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);
  });

  it("refuses to choose between two organizations that claim one host, or two fallbacks", async () => {
    const directory = snapshotOver(
      new ScriptedSource(
        answering([
          entryOf(ACME, [ACME_HOST]),
          entryOf(BETA, [ACME_HOST], true),
          entryOf(LEMNARIA, [], true),
        ]),
      ),
    );

    await expect(directory.resolveHost(ACME_HOST)).rejects.toMatchObject({
      failure: "unexpected-answer",
    });
    await expect(
      directory.resolveHost("unmapped.example"),
    ).rejects.toMatchObject({ failure: "unexpected-answer" });
  });
});

describe("what the slot holds and what a caller is handed (D4)", () => {
  it("holds settled plain data only: no promise, no error, no instance of a class", async () => {
    class SourceOrganization {
      constructor(
        readonly id = ACME.id,
        readonly slug = ACME.slug,
        readonly kind = ACME.kind,
        readonly displayName = ACME.displayName,
        readonly status = ACME.status,
      ) {}
    }
    const classy = [
      {
        organization: new SourceOrganization() as Organization,
        hosts: [ACME_HOST],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" as const },
      },
    ];
    const directory = snapshotOver(new ScriptedSource(answering(classy)));
    await idOf(directory, ACME_HOST);

    const held = (globalThis as Record<symbol, unknown>)[
      HOST_DIRECTORY_SNAPSHOT_KEY
    ] as { directory: HostDirectory; askedAtMs: number };

    expect(Object.keys(held).sort()).toEqual(["askedAtMs", "directory"]);
    expect(held.askedAtMs).toBe(START_OF_TEST_TIME.getTime());
    expect(Object.getPrototypeOf(held)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(held.directory[0]?.organization)).toBe(
      Object.prototype,
    );
    expect(JSON.parse(JSON.stringify(held))).toEqual(held);
  });

  it("is not changed by the source editing what it handed over", async () => {
    const handedOver: HostDirectoryEntry[] = [entryOf(ACME, [ACME_HOST])];
    const directory = snapshotOver(new ScriptedSource(answering(handedOver)));
    await idOf(directory, ACME_HOST);

    handedOver.length = 0;

    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);
  });

  it("hands the next caller an organization unchanged by what the last one tried to write", async () => {
    const directory = snapshotOver(new ScriptedSource());
    const first = (await directory.resolveHost(ACME_HOST)) as Organization;

    expect(() => {
      (first as { slug: string }).slug = "edited";
    }).toThrow(TypeError);
    const second = await directory.resolveHost(ACME_HOST);

    expect(second).toEqual(publicFieldsOf(ACME));
  });
});

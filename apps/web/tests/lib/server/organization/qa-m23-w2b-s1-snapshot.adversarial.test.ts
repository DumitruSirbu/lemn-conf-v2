import {
  OrganizationDirectoryError,
  UNMAPPED_HOST,
} from "@lemnaria/persistence";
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
  SNAPSHOT_ASK_DEADLINE_MS,
  SNAPSHOT_INTERVAL_MS,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";

import {
  ACME,
  BETA,
  LEMNARIA,
  SUSPENDED,
  publicFieldsOf,
} from "./directory-for-tests";

/**
 * M23 W2b S1, adversarial pass. The canonical host rides through the host snapshot, and the read by id shares the host
 * path's slot, interval and deadline. What this asks of that: that no canonical fault, of any kind a source can send,
 * changes what a host resolves to or fails a read; that a slot written before this field existed, or after it by
 * another module copy, is neither trusted nor poisonous; that `entryOfOrganization` is the host path's own ask and
 * answers only an organization the directory could read, and that nothing it answers can be edited by its caller.
 */
const SWEEP_SEED = 20_261_223;
const START_OF_TEST_TIME = new Date("2026-12-23T10:00:00Z");
const NONE = { kind: "none" } as const;
const HOST_POOL = ["a.example", "b.example", "c.example", "d.example"];
const PROBED_HOSTS = [...HOST_POOL, "unmapped.example", "", "UPPER.example"];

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

class ScriptedSource implements SnapshotSource {
  reads = 0;
  hostQueries = 0;

  constructor(
    private readonly answer: () => Promise<HostDirectory> = () =>
      Promise.resolve([]),
  ) {}

  readHostDirectory(): Promise<HostDirectory> {
    this.reads += 1;
    return this.answer();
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
    return Promise.resolve([]);
  }
}

function sourceOf(directory: HostDirectory): ScriptedSource {
  return new ScriptedSource(() => Promise.resolve(directory));
}

function clearSlot(): void {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
}

function slot():
  | { directory: readonly unknown[]; askedAtMs: number }
  | undefined {
  return (globalThis as Record<symbol, unknown>)[
    HOST_DIRECTORY_SNAPSHOT_KEY
  ] as { directory: readonly unknown[]; askedAtMs: number } | undefined;
}

function putInSlot(
  directory: readonly unknown[],
  askedAtMs = Date.now(),
): void {
  (globalThis as Record<symbol, unknown>)[HOST_DIRECTORY_SNAPSHOT_KEY] = {
    directory,
    askedAtMs,
  };
}

/** What a request sees of `resolveHost`: the resolution, or the code of the failure it threw. */
async function outcomeOfHost(
  directory: SnapshotOrganizationDirectory,
  host: string,
): Promise<unknown> {
  try {
    return await directory.resolveHost(host);
  } catch (failure) {
    return failure instanceof OrganizationDirectoryError
      ? { failed: failure.failure }
      : { crashed: String(failure) };
  }
}

beforeEach(() => {
  clearSlot();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(START_OF_TEST_TIME);
});

afterEach(() => {
  clearSlot();
  vi.useRealTimers();
});

interface EntrySpec {
  readonly isUnreadable: boolean;
  readonly isFallback: boolean;
  readonly hosts: string[];
  readonly canonicalPick: number | undefined;
}

describe("what a host resolves to, with a canonical host in the directory", () => {
  const specArbitrary: fc.Arbitrary<EntrySpec[]> = fc.array(
    fc.record({
      isUnreadable: fc.boolean(),
      isFallback: fc.boolean(),
      hosts: fc.subarray(HOST_POOL),
      canonicalPick: fc.option(fc.nat(), { nil: undefined }),
    }),
    { minLength: 0, maxLength: 5 },
  );

  function directoryOf(
    specs: readonly EntrySpec[],
    withCanonical: boolean,
  ): HostDirectory {
    return specs.map(
      ({ isUnreadable, isFallback, hosts, canonicalPick }, at) => ({
        organization: isUnreadable
          ? "unreadable"
          : {
              ...publicFieldsOf(ACME),
              id: (at + 3) as OrganizationId,
              slug: `org-${String(at)}`,
            },
        hosts,
        isFallbackForUnmappedHosts: isFallback,
        canonical:
          withCanonical && canonicalPick !== undefined && hosts.length > 0
            ? { kind: "host", host: hosts[canonicalPick % hosts.length] ?? "" }
            : NONE,
      }),
    );
  }

  /** The rule of ADR 0197 decision 6, written again from the contract and not from the module's code. */
  function oracleOf(directory: HostDirectory, host: string): unknown {
    const isStored = /^[a-z0-9_.-]+$/.test(host) && !host.endsWith(".");
    const mapped = isStored
      ? directory.filter((entry) => entry.hosts.includes(host))
      : [];
    const owners =
      mapped.length > 0
        ? mapped
        : directory.filter((entry) => entry.isFallbackForUnmappedHosts);
    const [owner, ...others] = owners;
    if (owner === undefined) return UNMAPPED_HOST;
    if (others.length > 0) return { failed: "unexpected-answer" };
    return owner.organization === "unreadable"
      ? { failed: "unexpected-answer" }
      : owner.organization;
  }

  it("is what it is with every canonical host stripped, and is the contract's answer, over generated directories with duplicate hosts, unreadable rows and several fallbacks", async () => {
    await fc.assert(
      fc.asyncProperty(specArbitrary, async (specs) => {
        const withCanonical = directoryOf(specs, true);
        const stripped = directoryOf(specs, false);

        for (const host of PROBED_HOSTS) {
          clearSlot();
          const real = await outcomeOfHost(
            new SnapshotOrganizationDirectory(sourceOf(withCanonical)),
            host,
          );
          clearSlot();
          const baseline = await outcomeOfHost(
            new SnapshotOrganizationDirectory(sourceOf(stripped)),
            host,
          );

          expect(real).toEqual(baseline);
          expect(real).toEqual(
            JSON.parse(JSON.stringify(oracleOf(stripped, host))),
          );
        }
      }),
      { seed: SWEEP_SEED, numRuns: 300 },
    );
  });

  it("is never changed, and a read never fails, by whatever a source puts where the canonical host goes; only a held slot is", async () => {
    const junkArbitrary = fc.oneof(
      fc.constant(undefined),
      fc.constant(null),
      fc.constant({ kind: "host" }),
      fc.constant({ kind: "host", host: "elsewhere.example" }),
      fc.constant({ kind: "none", host: "a.example" }),
      fc.constant("none"),
      fc.constant(["a.example"]),
      fc.constant(7),
      fc.anything(),
    );
    await fc.assert(
      fc.asyncProperty(specArbitrary, junkArbitrary, async (specs, junk) => {
        const stripped = directoryOf(specs, false);
        const faulty = stripped.map((entry) => ({
          ...entry,
          canonical: junk as HostDirectoryEntry["canonical"],
        }));

        for (const host of PROBED_HOSTS) {
          clearSlot();
          const real = await outcomeOfHost(
            new SnapshotOrganizationDirectory(sourceOf(faulty)),
            host,
          );
          clearSlot();
          const baseline = await outcomeOfHost(
            new SnapshotOrganizationDirectory(sourceOf(stripped)),
            host,
          );

          expect(real).toEqual(baseline);
        }
      }),
      { seed: SWEEP_SEED, numRuns: 300 },
    );
  });

  it("asks the source again, and serves from no slot, when an entry's canonical host is not one this module could have held", async () => {
    const faulty: HostDirectory = [
      entryOf(LEMNARIA, [], NONE, true),
      entryOf(ACME, ["a.example"], { kind: "host", host: "elsewhere.example" }),
    ];
    const source = sourceOf(faulty);
    const directory = new SnapshotOrganizationDirectory(source);

    expect(await directory.resolveHost("a.example")).toEqual(
      publicFieldsOf(ACME),
    );
    expect(await directory.resolveHost("a.example")).toEqual(
      publicFieldsOf(ACME),
    );

    expect(source.reads).toBe(2);
  });
});

describe("a slot written by the code before this field, or by a module copy that kept it", () => {
  const BEFORE_THE_FIELD = [
    {
      organization: publicFieldsOf(LEMNARIA),
      hosts: [],
      isFallbackForUnmappedHosts: true,
    },
    {
      organization: publicFieldsOf(ACME),
      hosts: ["a.example"],
      isFallbackForUnmappedHosts: false,
    },
  ];
  const NEW_DIRECTORY: HostDirectory = [
    entryOf(LEMNARIA, [], NONE, true),
    entryOf(ACME, ["a.example"], { kind: "host", host: "a.example" }),
  ];

  /** The reader of the code before this commit, as it was written: an entry is an organization or "unreadable", hosts that are
   *  all text, and a boolean flag, and any member beyond those is not looked at. (Its `isOrganization` is approximated by "an object".) */
  function theOldCodeHolds(slotValue: unknown): boolean {
    const value = slotValue as { directory?: unknown; askedAtMs?: unknown };
    const entries = Array.isArray(value.directory)
      ? (value.directory as Record<string, unknown>[])
      : undefined;
    return (
      entries !== undefined &&
      entries.every(
        (entry) =>
          (entry.organization === "unreadable" ||
            (typeof entry.organization === "object" &&
              entry.organization !== null)) &&
          Array.isArray(entry.hosts) &&
          entry.hosts.every((host) => typeof host === "string") &&
          typeof entry.isFallbackForUnmappedHosts === "boolean",
      ) &&
      typeof value.askedAtMs === "number" &&
      Number.isFinite(value.askedAtMs)
    );
  }

  it.each([
    [
      "a request for a host",
      (directory: SnapshotOrganizationDirectory) =>
        directory.resolveHost("a.example"),
    ],
    [
      "a request by id",
      (directory: SnapshotOrganizationDirectory) =>
        directory.entryOfOrganization(ACME.id),
    ],
  ])(
    "is asked again once by %s, and then replaced by one the old reader also holds",
    async (_what, request) => {
      putInSlot(BEFORE_THE_FIELD);
      const source = sourceOf(NEW_DIRECTORY);
      const directory = new SnapshotOrganizationDirectory(source);

      await request(directory);
      await request(directory);

      expect(source.reads).toBe(1);
      expect(theOldCodeHolds(slot())).toBe(true);
      expect(slot()?.directory).toEqual(NEW_DIRECTORY);
    },
  );

  it("is not served when the source cannot be asked: an entry with no canonical host is never taken for none", async () => {
    putInSlot(BEFORE_THE_FIELD);
    const directory = new SnapshotOrganizationDirectory(
      new ScriptedSource(() =>
        Promise.reject(new OrganizationDirectoryError("database")),
      ),
    );

    await expect(directory.entryOfOrganization(ACME.id)).rejects.toMatchObject({
      failure: "database",
    });
    await expect(directory.resolveHost("a.example")).rejects.toMatchObject({
      failure: "database",
    });
  });

  it("is read by the code before this field as it reads its own, whatever the canonical members hold", async () => {
    const directory = new SnapshotOrganizationDirectory(
      sourceOf(NEW_DIRECTORY),
    );

    await directory.entryOfOrganization(ACME.id);

    expect(theOldCodeHolds(slot())).toBe(true);
  });

  it("is held whole when the slot is a newer copy's own, whose entries carry a member this module does not know", async () => {
    putInSlot(
      NEW_DIRECTORY.map((entry) => ({ ...entry, futureMember: { x: 1 } })),
    );
    const source = sourceOf([]);
    const directory = new SnapshotOrganizationDirectory(source);

    expect(await directory.entryOfOrganization(ACME.id)).toMatchObject({
      canonical: { kind: "host", host: "a.example" },
      futureMember: { x: 1 },
    });
    expect(source.reads).toBe(0);
  });

  it.each([
    ["a canonical that is a function", () => undefined],
    ["a canonical host that is a number", { kind: "host", host: 5 }],
    ["a kind of a different case", { kind: "NONE" }],
    ["a kind that is an array", { kind: ["none"] }],
    ["a host kind whose host is the empty text", { kind: "host", host: "" }],
    [
      "a host that matches only in another case",
      { kind: "host", host: "A.example" },
    ],
  ])("is not held when an entry has %s", async (_what, canonical) => {
    putInSlot([
      entryOf(LEMNARIA, [], NONE, true),
      { ...entryOf(ACME, ["a.example"]), canonical },
    ]);
    const source = sourceOf(NEW_DIRECTORY);

    await new SnapshotOrganizationDirectory(source).entryOfOrganization(
      ACME.id,
    );

    expect(source.reads).toBe(1);
  });
});

describe("entryOfOrganization", () => {
  const DIRECTORY: HostDirectory = [
    entryOf(LEMNARIA, [], NONE, true),
    entryOf(ACME, ["a.example", "b.example"], {
      kind: "host",
      host: "b.example",
    }),
    entryOf(SUSPENDED, ["c.example"], { kind: "host", host: "c.example" }),
    {
      organization: "unreadable",
      hosts: ["broken.example"],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "host", host: "broken.example" },
    },
  ];

  it.each([
    ["the number as text", "3"],
    ["a bigint", 3n],
    ["a float", 3.0000001],
    ["not a number", Number.NaN],
    ["undefined", undefined],
    ["null", null],
    ["the entry itself", DIRECTORY[1]],
  ])(
    "answers not-in-directory for an id that is %s, never a coerced match",
    async (_what, id) => {
      const directory = new SnapshotOrganizationDirectory(sourceOf(DIRECTORY));

      expect(
        await directory.entryOfOrganization(id as unknown as OrganizationId),
      ).toBe(NOT_IN_DIRECTORY);
    },
  );

  it("answers a suspended organization's entry, status and canonical host as they are: the status is the caller's to judge", async () => {
    const directory = new SnapshotOrganizationDirectory(sourceOf(DIRECTORY));

    expect(await directory.entryOfOrganization(SUSPENDED.id)).toEqual(
      DIRECTORY[2],
    );
  });

  it("answers no entry for an unreadable organization, though its row has hosts and a canonical host, and the host still fails", async () => {
    const directory = new SnapshotOrganizationDirectory(sourceOf(DIRECTORY));

    for (const id of [0, 1, 6, 9, 99]) {
      expect(await directory.entryOfOrganization(id as OrganizationId)).toBe(
        NOT_IN_DIRECTORY,
      );
    }
    await expect(directory.resolveHost("broken.example")).rejects.toMatchObject(
      { failure: "unexpected-answer" },
    );
  });

  it("answers an entry nobody can edit: the entry, its organization, its hosts and its canonical host are frozen, and a caller's edit throws", async () => {
    const directory = new SnapshotOrganizationDirectory(sourceOf(DIRECTORY));

    const entry = await directory.entryOfOrganization(ACME.id);
    if (!("hosts" in entry) || entry.organization === "unreadable") {
      throw new Error("the entry of organization 3 was expected");
    }

    for (const part of [
      entry,
      entry.organization,
      entry.hosts,
      entry.canonical,
    ]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
    expect(() => (entry.hosts as string[]).push("evil.example")).toThrow(
      TypeError,
    );
    expect(() => {
      (entry.canonical as { kind: string }).kind = "none";
    }).toThrow(TypeError);
    expect(await directory.entryOfOrganization(ACME.id)).toEqual(DIRECTORY[1]);
  });

  it("answers the same held entry to every caller, so one caller cannot have a different one", async () => {
    const directory = new SnapshotOrganizationDirectory(sourceOf(DIRECTORY));

    const [first, second] = await Promise.all([
      directory.entryOfOrganization(ACME.id),
      new SnapshotOrganizationDirectory(sourceOf([])).entryOfOrganization(
        ACME.id,
      ),
    ]);

    expect(first).toBe(second);
  });
});

describe("entryOfOrganization and resolveHost, asking at once, late, or not at all", () => {
  const DIRECTORY: HostDirectory = [
    entryOf(LEMNARIA, [], NONE, true),
    entryOf(ACME, ["a.example"], { kind: "host", host: "a.example" }),
  ];

  function hangingSource(): {
    source: ScriptedSource;
    release: (directory: HostDirectory) => void;
  } {
    let release: (directory: HostDirectory) => void = () => undefined;
    const source = new ScriptedSource(
      () =>
        new Promise<HostDirectory>((settle) => {
          release = settle;
        }),
    );
    return {
      source,
      release: (directory) => {
        release(directory);
      },
    };
  }

  it("share one ask, whichever comes first, and one deadline that both fail at, exactly", async () => {
    const { source } = hangingSource();
    const directory = new SnapshotOrganizationDirectory(source);
    const settled: string[] = [];
    const watch = (name: string, request: Promise<unknown>): void => {
      request.then(
        () => settled.push(`${name} answered`),
        (failure: unknown) =>
          settled.push(
            `${name} ${failure instanceof OrganizationDirectoryError ? failure.failure : "crashed"}`,
          ),
      );
    };

    watch("entry", directory.entryOfOrganization(ACME.id));
    await vi.advanceTimersByTimeAsync(1_000);
    watch("host", directory.resolveHost("a.example"));
    watch("entry again", directory.entryOfOrganization(99 as OrganizationId));
    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS - 1_000 - 1);

    expect(settled).toEqual([]);
    expect(source.reads).toBe(1);

    await vi.advanceTimersByTimeAsync(1);

    expect(settled.sort()).toEqual(
      [
        "entry unavailable",
        "entry again unavailable",
        "host unavailable",
      ].sort(),
    );
    expect(source.reads).toBe(1);
  });

  it("serve the answer that comes after the deadline to the next of either, at no read", async () => {
    const { source, release } = hangingSource();
    const directory = new SnapshotOrganizationDirectory(source);
    const failed = directory
      .entryOfOrganization(ACME.id)
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS);
    expect(await failed).toMatchObject({ failure: "unavailable" });

    release(DIRECTORY);
    await vi.advanceTimersByTimeAsync(0);

    expect(await directory.entryOfOrganization(ACME.id)).toEqual(DIRECTORY[1]);
    expect(await directory.resolveHost("a.example")).toEqual(
      publicFieldsOf(ACME),
    );
    expect(source.reads).toBe(1);
  });

  it("do not remember a failure: the next request asks again, and an answer then is served", async () => {
    let attempt = 0;
    const source = new ScriptedSource(() => {
      attempt += 1;
      return attempt === 1
        ? Promise.reject(new OrganizationDirectoryError("database"))
        : Promise.resolve(DIRECTORY);
    });
    const directory = new SnapshotOrganizationDirectory(source);

    await expect(directory.entryOfOrganization(ACME.id)).rejects.toMatchObject({
      failure: "database",
    });

    expect(await directory.entryOfOrganization(ACME.id)).toEqual(DIRECTORY[1]);
    expect(source.reads).toBe(2);
  });

  it("is fresh to the millisecond alike for a host and an id: 29,999 ms holds, 30,000 ms asks again", async () => {
    const source = sourceOf(DIRECTORY);
    const directory = new SnapshotOrganizationDirectory(source);
    await directory.entryOfOrganization(ACME.id);

    vi.setSystemTime(START_OF_TEST_TIME.getTime() + SNAPSHOT_INTERVAL_MS - 1);
    await directory.resolveHost("a.example");
    await directory.entryOfOrganization(LEMNARIA.id);
    expect(source.reads).toBe(1);

    vi.setSystemTime(START_OF_TEST_TIME.getTime() + SNAPSHOT_INTERVAL_MS);
    await directory.entryOfOrganization(ACME.id);
    expect(source.reads).toBe(2);
    await directory.resolveHost("a.example");
    expect(source.reads).toBe(2);
  });

  it("is stale, alike for both, when the clock has been stepped back behind the slot", async () => {
    const source = sourceOf(DIRECTORY);
    const directory = new SnapshotOrganizationDirectory(source);
    await directory.resolveHost("a.example");

    vi.setSystemTime(START_OF_TEST_TIME.getTime() - 1);
    await directory.entryOfOrganization(ACME.id);

    expect(source.reads).toBe(2);
  });

  it("never asks the source for one host or lists organizations, over any sequence of the two kinds of request", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.boolean(), fc.nat(5), fc.nat(40_000)), {
          maxLength: 25,
        }),
        async (requests) => {
          clearSlot();
          vi.setSystemTime(START_OF_TEST_TIME);
          const source = sourceOf(DIRECTORY);
          const directory = new SnapshotOrganizationDirectory(source);
          let expectedReads = 0;
          let lastReadAt = Number.NEGATIVE_INFINITY;

          for (const [isById, which, advance] of requests) {
            vi.setSystemTime(Date.now() + advance);
            if (Date.now() - lastReadAt >= SNAPSHOT_INTERVAL_MS) {
              expectedReads += 1;
              lastReadAt = Date.now();
            }
            if (isById) {
              await directory.entryOfOrganization(which as OrganizationId);
            } else {
              await directory.resolveHost(PROBED_HOSTS[which] ?? "");
            }
          }

          expect(source.reads).toBe(expectedReads);
          expect(source.hostQueries).toBe(0);
        },
      ),
      { seed: SWEEP_SEED, numRuns: 100 },
    );
  });
});

describe("a second copy of the module, as the proxy and the routes load", () => {
  it("reads the slot the first copy filled with no ask, answers the same entry, and has a not-in-directory of its own that is told apart by kind", async () => {
    const DIRECTORY: HostDirectory = [
      entryOf(LEMNARIA, [], NONE, true),
      entryOf(BETA, ["b.example"], { kind: "host", host: "b.example" }),
    ];
    const firstSource = sourceOf(DIRECTORY);
    await new SnapshotOrganizationDirectory(firstSource).resolveHost(
      "b.example",
    );
    vi.resetModules();
    const second = await import(
      "@/lib/server/organization/snapshot-organization-directory"
    );
    const secondSource = sourceOf([]);

    const found = await new second.SnapshotOrganizationDirectory(
      secondSource,
    ).entryOfOrganization(BETA.id);
    const missing = await new second.SnapshotOrganizationDirectory(
      secondSource,
    ).entryOfOrganization(99 as OrganizationId);

    expect(found).toEqual(DIRECTORY[1]);
    expect(secondSource.reads).toBe(0);
    expect(missing).toEqual(NOT_IN_DIRECTORY);
    expect(second.NOT_IN_DIRECTORY).not.toBe(NOT_IN_DIRECTORY);
  });
});

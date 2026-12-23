import {
  FakeOrganizationDirectory,
  isStoredHostShape,
} from "@lemnaria/persistence";
import type {
  FakeOrganization,
  HostDirectory,
  HostDirectoryEntry,
  HostResolution,
  Organization,
  OrganizationId,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";
import { resolveOrganizationOfRequest } from "@/lib/server/organization/organization-of-request";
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
  countingDirectory,
  directoryWithFallback,
  LEMNARIA,
  publicFieldsOf,
  SUSPENDED,
  SUSPENDED_HOST,
} from "./directory-for-tests";

/**
 * M23 W1 S2, adversarial pass A. What `snapshot-organization-directory.test.ts` does not say: a slot that holds
 * something other than a snapshot this module wrote, a clock that steps back by less than an ask lasts, two copies that
 * answer out of order or in one millisecond, nested data the source keeps editing, and the snapshot against the fake
 * directory it is meant to agree with (rather than against a hand-written oracle).
 */
const SWEEP_SEED = 20_261_223;
const START_OF_TEST_TIME = new Date("2026-12-23T10:00:00Z");
const ONE_SECOND_MS = 1_000;
const UNDER_HOST_SOURCE = { [TRUSTED_HOST_SOURCE_VARIABLE]: "host" };

function entryOf(
  organization: Parameters<typeof publicFieldsOf>[0],
  hosts: readonly string[],
  isFallbackForUnmappedHosts = false,
): HostDirectoryEntry {
  return {
    organization: publicFieldsOf(organization),
    hosts,
    isFallbackForUnmappedHosts,
  };
}

const FULL_DIRECTORY: HostDirectory = [
  entryOf(LEMNARIA, [], true),
  entryOf(ACME, [ACME_HOST]),
  entryOf(BETA, [BETA_HOST]),
  entryOf(SUSPENDED, [SUSPENDED_HOST]),
];
const LEMNARIA_ALONE: HostDirectory = [entryOf(LEMNARIA, [], true)];
const ACME_REMAPPED_TO_BETA: HostDirectory = [
  entryOf(LEMNARIA, [], true),
  entryOf(ACME, []),
  entryOf(BETA, [ACME_HOST]),
];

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

class ScriptedSource implements SnapshotSource {
  reads = 0;
  private readonly script: Reading[];

  constructor(...script: Reading[]) {
    this.script = script;
  }

  readHostDirectory(): Promise<HostDirectory> {
    this.reads += 1;
    const next = this.script.shift();
    return next === undefined ? Promise.resolve(FULL_DIRECTORY) : next();
  }

  resolveHost(): Promise<HostResolution> {
    return Promise.reject(new Error("the snapshot must not ask for one host"));
  }

  listOrganizations(): Promise<readonly Organization[]> {
    return Promise.resolve([]);
  }
}

function answering(directory: HostDirectory): Reading {
  return () => Promise.resolve(directory);
}

function snapshotOver(source: SnapshotSource) {
  return new SnapshotOrganizationDirectory(source);
}

async function idOf(
  directory: SnapshotOrganizationDirectory,
  host: string,
): Promise<number | "unmapped"> {
  const resolution = await directory.resolveHost(host);
  return "id" in resolution ? resolution.id : "unmapped";
}

function clearSlot(): void {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
}

function putInSlot(value: unknown): void {
  Reflect.set(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY, value);
}

function slotContents(): unknown {
  return Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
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

describe("the two figures the plan fixes (D5 and D7)", () => {
  it("are an interval of 30,000 ms and a deadline of 5,000 ms: the same lifetime as the per-host cache, and the retries' 2,000 ms with room", () => {
    expect(SNAPSHOT_INTERVAL_MS).toBe(30_000);
    expect(SNAPSHOT_ASK_DEADLINE_MS).toBe(5_000);
  });
});

describe("a stored host that is no stored-shape host (a row from before 0056, which allows a space)", () => {
  it.each(["a b", "a/b", "evil\n", "Acme.example", "acme.example."])(
    "maps nothing: %j answers the fallback, as the Neon directory answers it without asking",
    async (host) => {
      const directory = snapshotOver(
        new ScriptedSource(
          answering([entryOf(LEMNARIA, [], true), entryOf(ACME, [host])]),
        ),
      );

      expect(await idOf(directory, host)).toBe(LEMNARIA.id);
    },
  );
});

describe("a slot that holds something this module did not write (D4: nothing but settled plain data is trusted)", () => {
  const nowMs = START_OF_TEST_TIME.getTime();
  const wellFormedButEmpty = { directory: [], askedAtMs: nowMs };

  /**
   * Each is a value another build of this module, a library or a test might leave under the shared key. None may be
   * served as the directory: the next request reads the source once, answers from it, and leaves a snapshot that
   * is well formed. `describe`d as reachable only by a foreign writer: nothing in this repository writes them.
   */
  it.each<[string, () => unknown]>([
    ["a pending promise", () => new Promise(() => undefined)],
    ["an error", () => new OrganizationDirectoryErrorLike()],
    ["a string", () => "snapshot"],
    ["a number", () => 7],
    ["an array", () => [{ directory: [], askedAtMs: nowMs }]],
    ["null", () => null],
    ["an object with only a directory", () => ({ directory: [] })],
    [
      "a clock reading that is not a number",
      () => ({ directory: [], askedAtMs: String(nowMs) }),
    ],
    [
      "a directory that is not an array",
      () => ({ directory: {}, askedAtMs: nowMs }),
    ],
  ])(
    "is not served when it is %s: one read, the source's answer",
    async (_name, make) => {
      putInSlot(make());
      const source = new ScriptedSource();

      const id = await idOf(snapshotOver(source), ACME_HOST);

      expect(id).toBe(ACME.id);
      expect(source.reads).toBe(1);
    },
  );

  it.each<[string, unknown]>([
    [
      "an asked-at that is NaN",
      { ...wellFormedButEmpty, askedAtMs: Number.NaN },
    ],
    [
      "a directory whose entry is null",
      { directory: [null], askedAtMs: nowMs },
    ],
    [
      "a directory whose entry is an empty object",
      { directory: [{}], askedAtMs: nowMs },
    ],
    [
      "an entry with no hosts",
      {
        directory: [
          {
            organization: publicFieldsOf(ACME),
            isFallbackForUnmappedHosts: false,
          },
        ],
        askedAtMs: nowMs,
      },
    ],
    [
      "an entry whose hosts is the text of a host, which `includes` would match by substring",
      {
        directory: [
          {
            organization: publicFieldsOf(ACME),
            hosts: ACME_HOST,
            isFallbackForUnmappedHosts: false,
          },
        ],
        askedAtMs: nowMs,
      },
    ],
    [
      "one good entry beside one that is null",
      {
        directory: [entryOf(ACME, [ACME_HOST]), null],
        askedAtMs: nowMs,
      },
    ],
    [
      "an entry with no organization",
      {
        directory: [{ hosts: [ACME_HOST], isFallbackForUnmappedHosts: true }],
        askedAtMs: nowMs,
      },
    ],
  ])("is not served when it is partly malformed: %s", async (_name, slot) => {
    putInSlot(slot);
    const source = new ScriptedSource();
    const directory = snapshotOver(source);

    // `cme.example` is a substring of a mapped host and a host nobody mapped: only the fallback may answer it.
    const outcomes = await Promise.allSettled([
      idOf(directory, ACME_HOST),
      idOf(directory, "cme.example"),
    ]);

    expect(outcomes).toEqual([
      { status: "fulfilled", value: ACME.id },
      { status: "fulfilled", value: LEMNARIA.id },
    ]);
    expect(source.reads).toBe(1);
  });

  it("leaves a snapshot of the module's own making behind, so the next request reads nothing", async () => {
    putInSlot({ directory: [null], askedAtMs: nowMs });
    const source = new ScriptedSource();
    const directory = snapshotOver(source);

    await idOf(directory, ACME_HOST).catch(() => undefined);
    await idOf(directory, ACME_HOST).catch(() => undefined);

    const held = slotContents() as { askedAtMs: number; directory: unknown[] };
    expect(source.reads).toBe(1);
    expect(held.directory).toEqual(FULL_DIRECTORY);
    expect(held.askedAtMs).toBe(nowMs);
  });

  it("replaces a slot asked in the future at once, and a slot asked in the infinite past", async () => {
    for (const askedAtMs of [
      nowMs + SNAPSHOT_INTERVAL_MS,
      nowMs + 365 * 24 * 3_600_000,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -1,
    ]) {
      putInSlot({ directory: LEMNARIA_ALONE, askedAtMs });
      const source = new ScriptedSource();

      expect(
        await idOf(snapshotOver(source), ACME_HOST),
        String(askedAtMs),
      ).toBe(ACME.id);
      expect(source.reads, String(askedAtMs)).toBe(1);
    }
  });
});

/** An object that looks like an error to a reader and is not a snapshot. */
class OrganizationDirectoryErrorLike extends Error {}

describe("a clock that steps back by less than the refresh lasts", () => {
  /**
   * The snapshot was asked at H. A request finds it 29 s old, the clock then steps back 30 s (to H minus 1 s), so the
   * snapshot reads as asked in the future and is refreshed; the refresh lasts 2 s and reads a changed mapping. At its
   * end the clock reads H plus 1 s: the held snapshot is no longer "in the future" and the refresh started before it,
   * so the module throws the new answer away and keeps the old one as fresh.
   */
  async function refreshOverAStepBack() {
    const slowRefresh = deferred();
    const source = new ScriptedSource(
      answering(FULL_DIRECTORY),
      () => slowRefresh.promise,
    );
    const directory = snapshotOver(source);
    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);
    vi.advanceTimersByTime(29 * ONE_SECOND_MS);
    vi.setSystemTime(new Date(START_OF_TEST_TIME.getTime() - ONE_SECOND_MS));
    const request = idOf(directory, ACME_HOST);
    await vi.advanceTimersByTimeAsync(2 * ONE_SECOND_MS);
    slowRefresh.resolve(ACME_REMAPPED_TO_BETA);
    return { directory, request, source };
  }

  it("answers the request that waited for the refresh with what the refresh read", async () => {
    const { request } = await refreshOverAStepBack();

    expect(await request).toBe(BETA.id);
  });

  it("serves what the refresh read to the next request, not the snapshot the step back made old", async () => {
    const { directory, request, source } = await refreshOverAStepBack();
    await request;

    expect(await idOf(directory, ACME_HOST)).toBe(BETA.id);
    expect(source.reads).toBe(2);
  });
});

describe("two copies of the module, one slot", () => {
  it("gives the waiters of an older ask the newer snapshot another copy filled meanwhile", async () => {
    const olderAsk = deferred();
    const older = snapshotOver(new ScriptedSource(() => olderAsk.promise));
    const newer = snapshotOver(new ScriptedSource(answering(LEMNARIA_ALONE)));
    const waiter = idOf(older, ACME_HOST);
    await vi.advanceTimersByTimeAsync(ONE_SECOND_MS);
    expect(await idOf(newer, ACME_HOST)).toBe(LEMNARIA.id);
    await vi.advanceTimersByTimeAsync(ONE_SECOND_MS);

    olderAsk.resolve(FULL_DIRECTORY);

    expect(await waiter).toBe(LEMNARIA.id);
    expect(await idOf(older, ACME_HOST)).toBe(LEMNARIA.id);
  });

  it("keeps the snapshot that settled first when two asks began in the same millisecond", async () => {
    const firstAsk = deferred();
    const secondAsk = deferred();
    const first = snapshotOver(new ScriptedSource(() => firstAsk.promise));
    const second = snapshotOver(new ScriptedSource(() => secondAsk.promise));
    const forFirst = idOf(first, ACME_HOST);
    const forSecond = idOf(second, ACME_HOST);
    secondAsk.resolve(LEMNARIA_ALONE);
    await forSecond;

    firstAsk.resolve(FULL_DIRECTORY);
    await forFirst;

    expect(await idOf(first, ACME_HOST)).toBe(LEMNARIA.id);
  });

  it("does not let an older ask that settles late replace the snapshot a newer ask filled", async () => {
    const firstAsk = deferred();
    const first = snapshotOver(new ScriptedSource(() => firstAsk.promise));
    const second = snapshotOver(new ScriptedSource(answering(FULL_DIRECTORY)));
    const forFirst = idOf(first, ACME_HOST);
    vi.advanceTimersByTime(1);
    expect(await idOf(second, ACME_HOST)).toBe(ACME.id);

    firstAsk.resolve(LEMNARIA_ALONE);
    await forFirst;

    expect(await idOf(second, ACME_HOST)).toBe(ACME.id);
  });
});

describe("the deadline is the ask's, not each waiter's", () => {
  it("rejects a request that joined the ask at 4,000 ms at 5,000 ms, not 5,000 ms after it joined", async () => {
    const never = deferred();
    const directory = snapshotOver(new ScriptedSource(() => never.promise));
    const settled = { first: false, second: false };
    const first = directory.resolveHost(ACME_HOST).catch(() => undefined);
    void first.then(() => (settled.first = true));
    await vi.advanceTimersByTimeAsync(4_000);
    const second = directory.resolveHost(ACME_HOST).catch(() => undefined);
    void second.then(() => (settled.second = true));

    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS - 4_000 - 1);
    const before = { ...settled };
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all([first, second]);

    expect(before).toEqual({ first: false, second: false });
    expect(settled).toEqual({ first: true, second: true });
  });

  it("does not serve a snapshot that answers after its own interval has passed", async () => {
    const lateAsk = deferred();
    const source = new ScriptedSource(() => lateAsk.promise);
    const directory = snapshotOver(source);
    const missed = directory.resolveHost(ACME_HOST).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS);
    await missed;
    await vi.advanceTimersByTimeAsync(SNAPSHOT_INTERVAL_MS);

    lateAsk.resolve(LEMNARIA_ALONE);
    await vi.advanceTimersByTimeAsync(0);

    expect(await idOf(directory, ACME_HOST)).toBe(ACME.id);
    expect(source.reads).toBe(2);
  });

  it("fails every waiter of an ask that hangs past the deadline, and serves no old snapshot in its place", async () => {
    const failing = deferred();
    const source = new ScriptedSource(
      answering(FULL_DIRECTORY),
      () => failing.promise,
    );
    const directory = snapshotOver(source);
    await idOf(directory, ACME_HOST);
    await vi.advanceTimersByTimeAsync(SNAPSHOT_INTERVAL_MS);
    const waiting = [1, 2, 3].map(() =>
      Promise.allSettled([directory.resolveHost(SUSPENDED_HOST)]),
    );

    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS);
    const outcomes = (await Promise.all(waiting)).flat();

    expect(outcomes.map(({ status }) => status)).toEqual([
      "rejected",
      "rejected",
      "rejected",
    ]);
    expect(source.reads).toBe(2);
  });
});

describe("what the source keeps after handing the directory over", () => {
  it("is edited at a depth the slot does not see: a host, a field of the organization, the fallback flag", async () => {
    const organization = { ...publicFieldsOf(ACME) };
    const hosts = [ACME_HOST];
    const mapped = {
      organization,
      hosts,
      isFallbackForUnmappedHosts: false,
    };
    const directory = snapshotOver(
      new ScriptedSource(answering([entryOf(LEMNARIA, [], true), mapped])),
    );
    await idOf(directory, ACME_HOST);

    hosts.push("evil.example");
    hosts[0] = "gone.example";
    (organization as { status: string }).status = "suspended";
    (
      mapped as { isFallbackForUnmappedHosts: boolean }
    ).isFallbackForUnmappedHosts = true;

    expect(await directory.resolveHost(ACME_HOST)).toEqual(
      publicFieldsOf(ACME),
    );
    expect(await idOf(directory, "evil.example")).toBe(LEMNARIA.id);
    expect(await idOf(directory, "unmapped.example")).toBe(LEMNARIA.id);
  });

  it("is held as frozen data at every depth, so no reader of the shared slot can edit it", async () => {
    const directory = snapshotOver(new ScriptedSource());
    await idOf(directory, ACME_HOST);

    const held = slotContents() as {
      directory: { organization: object; hosts: object }[];
    };

    expect(Object.isFrozen(held.directory)).toBe(true);
    for (const entry of held.directory) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(Object.isFrozen(entry.hosts)).toBe(true);
      expect(Object.isFrozen(entry.organization)).toBe(true);
    }
  });
});

describe("the snapshot over a directory agrees with that directory (D6)", () => {
  const HOST_POOL = [
    "a.example",
    "aa.example",
    "a.example.evil",
    "xa.example",
    "a-example",
    "a_example",
    "example",
    "a.example2",
    "b.example",
    "a.b.example",
    "a b",
    "A.example",
    "a.example.",
    "evil\n",
  ] as const;
  const QUERY_POOL = [
    ...HOST_POOL,
    "",
    "a b",
    "A.example",
    "a.example.",
    "xn--bcher-kva.example",
    "\0",
    "a".repeat(254),
    "😀.example",
  ] as const;
  const STATUSES = ["active", "suspended", "archived", "Suspended"] as const;

  interface Plan {
    readonly organizations: readonly {
      readonly status: (typeof STATUSES)[number];
      readonly isUnreadable: boolean;
    }[];
    readonly fallbackIndex: number | undefined;
    readonly ownerOfHost: readonly (number | undefined)[];
  }

  const planArbitrary: fc.Arbitrary<Plan> = fc
    .integer({ min: 0, max: 5 })
    .chain((count) =>
      fc.record({
        organizations: fc.array(
          fc.record({
            status: fc.constantFrom(...STATUSES),
            isUnreadable: fc.boolean(),
          }),
          { minLength: count, maxLength: count },
        ),
        fallbackIndex: fc.option(
          fc.integer({ min: 0, max: Math.max(count - 1, 0) }),
          { nil: undefined },
        ),
        ownerOfHost: fc.array(
          fc.option(fc.integer({ min: 0, max: Math.max(count - 1, 0) }), {
            nil: undefined,
          }),
          { minLength: HOST_POOL.length, maxLength: HOST_POOL.length },
        ),
      }),
    );

  function fakeOf({
    organizations,
    fallbackIndex,
    ownerOfHost,
  }: Plan): FakeOrganizationDirectory {
    const made: FakeOrganization[] = organizations.map((spec, at) => ({
      id: (at + 3) as OrganizationId,
      slug: `org-${String(at)}`,
      kind: spec.isUnreadable ? ("tenant" as never) : "manufacturer",
      displayName: `Org ${String(at)}`,
      status: spec.status,
      isFallbackForUnmappedHosts:
        fallbackIndex !== undefined && fallbackIndex === at,
    }));
    const domains = HOST_POOL.flatMap((host, hostAt) => {
      const owner = ownerOfHost[hostAt];
      const found = owner === undefined ? undefined : made[owner];
      return found === undefined ? [] : [{ host, organizationId: found.id }];
    });
    return new FakeOrganizationDirectory({ organizations: made, domains });
  }

  type Outcome = Record<string, unknown>;

  async function outcomeOf(
    ask: (host: string) => Promise<HostResolution>,
    host: string,
  ): Promise<Outcome> {
    try {
      const resolution = await ask(host);
      return "id" in resolution
        ? {
            id: resolution.id,
            status: resolution.status,
            slug: resolution.slug,
          }
        : { unmapped: true };
    } catch (failure) {
      return {
        failure:
          failure instanceof Error && "failure" in failure
            ? String(failure.failure)
            : `not a directory failure: ${String(failure)}`,
      };
    }
  }

  it("answers, or fails, as the fake directory does for every host, whatever mix of suspended, unreadable and unmapped it holds", async () => {
    await fc.assert(
      fc.asyncProperty(planArbitrary, async (plan) => {
        clearSlot();
        vi.setSystemTime(START_OF_TEST_TIME);
        const fake = fakeOf(plan);
        const snapshot = snapshotOver(fake);

        for (const host of QUERY_POOL) {
          const fromSnapshot = await outcomeOf(
            (asked) => snapshot.resolveHost(asked),
            host,
          );
          const fromFake = await outcomeOf(
            (asked) => fake.resolveHost(asked),
            host,
          );

          expect(fromSnapshot, JSON.stringify(host)).toEqual(fromFake);
        }
      }),
      { seed: SWEEP_SEED, numRuns: 400 },
    );
  });

  it("never answers a mapped host with the fallback, and never an unreadable organization's host with anything but a failure", async () => {
    await fc.assert(
      fc.asyncProperty(planArbitrary, async (plan) => {
        clearSlot();
        const snapshot = snapshotOver(fakeOf(plan));

        for (const [hostAt, host] of HOST_POOL.entries()) {
          const owner = plan.ownerOfHost[hostAt];
          if (
            owner === undefined ||
            plan.organizations[owner] === undefined ||
            !isStoredHostShape(host)
          ) {
            continue;
          }
          const outcome = await outcomeOf(
            (asked) => snapshot.resolveHost(asked),
            host,
          );

          if (plan.organizations[owner].isUnreadable) {
            expect(outcome, host).toEqual({ failure: "unexpected-answer" });
          } else {
            expect(outcome, host).toMatchObject({ id: owner + 3 });
          }
        }
      }),
      { seed: SWEEP_SEED, numRuns: 300 },
    );
  });
});

describe("a mapped host through the resolver, whatever the client wrote around it", () => {
  const MAPPED = ["acme.example", "www.acme.example", "a-b.acme.example"];
  const NOT_MAPPED_BUT_SHARING_A_PREFIX_OR_SUFFIX = [
    "acme.example.evil",
    "xacme.example",
    "cme.example",
    "acme.example2",
    "acme-example",
    "evil-acme.example",
  ];

  function directoryOfMappedHosts(): SnapshotOrganizationDirectory {
    return snapshotOver(
      new ScriptedSource(
        answering([entryOf(LEMNARIA, [], true), entryOf(ACME, MAPPED)]),
      ),
    );
  }

  async function outcomeOfHost(
    directory: SnapshotOrganizationDirectory,
    host: string,
  ) {
    return resolveOrganizationOfRequest(
      { get: () => host },
      { environment: UNDER_HOST_SOURCE, directory },
    );
  }

  it("resolves each mapped host to its organization, in any letter case, with a port and with a trailing dot", async () => {
    const directory = directoryOfMappedHosts();
    const spelling = fc.constantFrom(
      (host: string) => host,
      (host: string) => host.toUpperCase(),
      (host: string) => `${host}:443`,
      (host: string) => `${host}.`,
      (host: string) => `${host.toUpperCase()}.:8080`,
      (host: string) => `${host}:`,
    );

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...MAPPED),
        spelling,
        async (host, spell) => {
          const outcome = await outcomeOfHost(directory, spell(host));

          expect(outcome, spell(host)).toMatchObject({
            status: "resolved",
            organization: { id: ACME.id },
          });
        },
      ),
      { seed: SWEEP_SEED, numRuns: 200 },
    );
  });

  it.each(NOT_MAPPED_BUT_SHARING_A_PREFIX_OR_SUFFIX)(
    "resolves %s, which only shares letters with a mapped host, to the fallback and not to the mapped organization",
    async (host) => {
      const outcome = await outcomeOfHost(directoryOfMappedHosts(), host);

      expect(outcome).toMatchObject({
        status: "resolved",
        organization: { id: LEMNARIA.id },
      });
    },
  );

  it("answers a suspended mapped host as suspended and an unmapped one with no fallback as not found", async () => {
    const directory = snapshotOver(
      new ScriptedSource(
        answering([
          entryOf(SUSPENDED, [SUSPENDED_HOST]),
          entryOf(ACME, [ACME_HOST]),
        ]),
      ),
    );

    expect(await outcomeOfHost(directory, SUSPENDED_HOST)).toEqual({
      status: "suspended",
    });
    expect(await outcomeOfHost(directory, "unmapped.example")).toEqual({
      status: "not-found",
    });
  });
});

describe("under no host source", () => {
  it("asks the directory once, for the empty host that maps nothing, whatever host the request names", async () => {
    const directory = countingDirectory(directoryWithFallback());

    const outcome = await resolveOrganizationOfRequest(
      { get: () => ACME_HOST },
      { environment: {}, directory },
    );

    expect(directory.askedHosts).toEqual([""]);
    expect(outcome).toMatchObject({
      status: "resolved",
      organization: { id: LEMNARIA.id },
    });
  });
});

describe("a source that answers something that is no host directory", () => {
  // Neon cannot answer these shapes (`rowsOf` and `entryOf` stop them); a hand-written source could. The request fails,
  // as it must, and nothing malformed reaches the shared slot. That the failure is a raw TypeError and not the
  // directory's own is reported as an observation, not asserted.
  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["null", null],
    ["an object", {}],
    ["a list holding null", [null]],
    ["an entry with no hosts", [{ organization: "unreadable" }]],
  ])(
    "fails the request and holds nothing, when it answers %s",
    async (_name, answer) => {
      const directory = snapshotOver(
        new ScriptedSource(() => Promise.resolve(answer as HostDirectory)),
      );

      await expect(directory.resolveHost(ACME_HOST)).rejects.toBeInstanceOf(
        Error,
      );
      expect(slotContents()).toBeUndefined();
    },
  );
});

describe("a mapped host that the request's normal form cannot reach (the resolver and the table disagree on what a host is)", () => {
  // 0036 and 0056 admit each of these as a stored host, and `isStoredHostShape` agrees; a request carrying the very
  // same text is normalized by `domainToASCII` first and arrives as something else, which maps to nothing. So a host
  // the owner mapped is answered by the fallback, or, for a suspended organization, served as Lemnaria. Reachable by
  // owner SQL only (a platform subdomain never has a numeric last label or an `xn--` prefix), and older than W1:
  // the normalizer is M18's.
  const HOSTS_THE_TABLE_ADMITS = [
    "127",
    "shop.1",
    "1.2.3",
    "xn--a.example",
    "0x7f.1",
  ];

  async function askFor(host: string, mappedEntry: HostDirectoryEntry) {
    clearSlot();
    const directory = snapshotOver(
      new ScriptedSource(answering([entryOf(LEMNARIA, [], true), mappedEntry])),
    );
    return resolveOrganizationOfRequest(
      { get: () => host },
      { environment: UNDER_HOST_SOURCE, directory },
    );
  }

  it.each(HOSTS_THE_TABLE_ADMITS)(
    "answers the mapped host %s with its own organization, and never with the fallback",
    async (host) => {
      expect(isStoredHostShape(host)).toBe(true);

      expect(await askFor(host, entryOf(ACME, [host]))).toMatchObject({
        status: "resolved",
        organization: { id: ACME.id },
      });
    },
  );

  it.each(HOSTS_THE_TABLE_ADMITS)(
    "answers the host %s of a suspended organization as suspended, and never serves it as the fallback",
    async (host) => {
      expect(await askFor(host, entryOf(SUSPENDED, [host]))).toEqual({
        status: "suspended",
      });
    },
  );
});

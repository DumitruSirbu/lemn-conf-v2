import {
  OrganizationDirectoryError,
  UNMAPPED_HOST,
  isUnmappedHost,
} from "@lemnaria/persistence";
import type {
  HostDirectory,
  HostDirectoryEntry,
  HostResolution,
  Organization,
  UnmappedHost,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HostLookupAdmission } from "@/lib/server/organization/host-miss-allowance";
import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  HOST_LOOKUP_DEADLINE_MS,
  MAX_CONCURRENT_HOST_LOOKUPS,
  SNAPSHOT_ASK_DEADLINE_MS,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";

import {
  ACME,
  ACME_HOST,
  LEMNARIA,
  publicFieldsOf,
} from "./directory-for-tests";

/**
 * M23 W4b-S3, adversarial pass: a candidate host is never answered by the fallback, whatever the admission, the read,
 * the snapshot or the answer does; the lookups in flight are bounded and always let go; nothing a failure says reaches
 * a line.
 */

const START_OF_TEST_TIME = new Date("2026-12-25T10:00:00Z");
const NEW_HOST = "newco.sirbu.xyz";
const A_SECRET = "s3cr3t-digest-material";
const A_VISITOR = "203.0.113.77";

const NEWCO_ORGANIZATION = {
  ...publicFieldsOf(ACME),
  id: 6 as Organization["id"],
  slug: "newco",
  displayName: "newco",
};

function entryOf(
  hosts: readonly string[],
  overrides: Partial<HostDirectoryEntry> = {},
): HostDirectoryEntry {
  return {
    organization: NEWCO_ORGANIZATION,
    hosts,
    isFallbackForUnmappedHosts: false,
    canonical: { kind: "none" },
    ...overrides,
  };
}

const HELD: HostDirectory = [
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
];

class ScriptedSource implements SnapshotSource {
  directoryReads = 0;
  readonly hostsRead: string[] = [];
  readonly signals: (AbortSignal | undefined)[] = [];
  answerOfDirectory: () => Promise<HostDirectory> = () => Promise.resolve(HELD);
  answerOfEntry: (host: string) => unknown = () =>
    Promise.resolve(UNMAPPED_HOST);

  readHostDirectory(): Promise<HostDirectory> {
    this.directoryReads += 1;
    return this.answerOfDirectory();
  }

  readHostEntry(
    host: string,
    signal?: AbortSignal,
  ): Promise<HostDirectoryEntry | UnmappedHost> {
    this.hostsRead.push(host);
    this.signals.push(signal);
    return this.answerOfEntry(host) as Promise<HostDirectoryEntry>;
  }

  resolveHost(): Promise<HostResolution> {
    return Promise.reject(new Error("the snapshot never asks for one host"));
  }

  listOrganizations(): Promise<readonly Organization[]> {
    return Promise.resolve([]);
  }
}

class CountingAdmission implements HostLookupAdmission {
  calls = 0;

  constructor(private readonly answer: () => unknown) {}

  allowsLookup(): Promise<boolean> {
    this.calls += 1;
    return this.answer() as Promise<boolean>;
  }
}

const allowing = (): CountingAdmission =>
  new CountingAdmission(() => Promise.resolve(true));

/** Answers with what `produce` makes after `ms` of the fake clock, or rejects with what it throws. */
function after<Value>(ms: number, produce: () => Value): Promise<Value> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(produce());
      } catch (failure) {
        reject(failure as Error);
      }
    }, ms);
  });
}

function world() {
  const source = new ScriptedSource();
  return { source, directory: new SnapshotOrganizationDirectory(source) };
}

function describeAnswer(answer: HostResolution): string {
  return isUnmappedHost(answer) ? "unmapped" : `organization ${answer.slug}`;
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

describe("a candidate host is never answered by the fallback, whatever the one-host read says", () => {
  const hasNothingOfTheHost = (): Promise<unknown> => Promise.resolve({});
  const answers: readonly [string, () => unknown][] = [
    ["absent", () => Promise.resolve(UNMAPPED_HOST)],
    [
      "an unmapped look-alike with more in it",
      () => Promise.resolve({ kind: "unmapped", hosts: [NEW_HOST] }),
    ],
    ["rejected with an error", () => Promise.reject(new Error("down"))],
    [
      "rejected with no error at all",
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a source may reject with anything
      () => Promise.reject(undefined),
    ],
    [
      "rejected with a string",
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a source may reject with anything
      () => Promise.reject("down"),
    ],
    [
      "rejected as unavailable",
      () => Promise.reject(new OrganizationDirectoryError("unavailable")),
    ],
    [
      "rejected as database",
      () => Promise.reject(new OrganizationDirectoryError("database")),
    ],
    [
      "rejected as misconfigured",
      () => Promise.reject(new OrganizationDirectoryError("misconfigured")),
    ],
    [
      "rejected as unexpected-answer",
      () => Promise.reject(new OrganizationDirectoryError("unexpected-answer")),
    ],
    [
      "thrown at once, not rejected",
      () => {
        throw new Error("sync");
      },
    ],
    ["never answering", () => new Promise<never>(() => undefined)],
    ["null", () => Promise.resolve(null)],
    ["undefined", () => Promise.resolve(undefined)],
    ["a string", () => Promise.resolve(NEW_HOST)],
    ["a number", () => Promise.resolve(6)],
    ["an array of the entry", () => Promise.resolve([entryOf([NEW_HOST])])],
    ["an empty object", hasNothingOfTheHost],
    [
      "an entry of another organization's host",
      () => Promise.resolve(entryOf(["other.sirbu.xyz"])),
    ],
    ["an entry with no hosts", () => Promise.resolve(entryOf([]))],
    [
      "an entry that spells the host in capitals",
      () => Promise.resolve(entryOf([NEW_HOST.toUpperCase()])),
    ],
    [
      "an entry of an unreadable organization",
      () =>
        Promise.resolve(entryOf([NEW_HOST], { organization: "unreadable" })),
    ],
    [
      "an entry whose organization has no id",
      () =>
        Promise.resolve(
          entryOf([NEW_HOST], {
            organization: { slug: "x" } as unknown as Organization,
          }),
        ),
    ],
    [
      "an entry whose hosts are not text",
      () => Promise.resolve(entryOf([6 as unknown as string])),
    ],
    [
      "an entry with a canonical host that is none of its own",
      () =>
        Promise.resolve(
          entryOf([NEW_HOST], {
            canonical: { kind: "host", host: "elsewhere.example" } as never,
          }),
        ),
    ],
    [
      "an entry that the lookup would answer a second time",
      () => Promise.resolve([entryOf([NEW_HOST]), entryOf([NEW_HOST])]),
    ],
  ];

  it.each(answers)(
    "answers unmapped, never by the fallback, when the read is %s",
    async (_name, answer) => {
      const { source, directory } = world();
      source.answerOfEntry = answer;

      const answering = directory.resolveHost(NEW_HOST, allowing());
      await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 1);

      expect(describeAnswer(await answering)).toBe("unmapped");
      expect(Reflect.get(directory, "pendingLookups")).toHaveProperty(
        "size",
        0,
      );
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("answers a host the owner mapped to the fallback organization by that organization, and no other host by it", async () => {
    const { source, directory } = world();
    const lemnaria = publicFieldsOf(LEMNARIA);
    source.answerOfEntry = () =>
      Promise.resolve(
        entryOf([NEW_HOST], {
          organization: lemnaria,
          isFallbackForUnmappedHosts: true,
        }),
      );

    expect(
      describeAnswer(await directory.resolveHost(NEW_HOST, allowing())),
    ).toBe("organization lemnaria");
    source.answerOfEntry = () => Promise.resolve(UNMAPPED_HOST);
    expect(
      describeAnswer(
        await directory.resolveHost(`other.sirbu.xyz`, allowing()),
      ),
    ).toBe("unmapped");
  });
});

describe("a candidate host is never answered by the fallback, whatever the admission does", () => {
  const refusals: readonly [string, () => unknown][] = [
    ["refuses", () => Promise.resolve(false)],
    ["rejects", () => Promise.reject(new Error("down"))],
    [
      "throws at once",
      () => {
        throw new Error("sync");
      },
    ],
    ["answers undefined", () => Promise.resolve(undefined)],
    ["answers null", () => Promise.resolve(null)],
    ["answers zero", () => Promise.resolve(0)],
    ["answers the empty string", () => Promise.resolve("")],
    ["answers false without a promise", () => false],
    ["answers undefined without a promise", () => undefined],
  ];

  it.each(refusals)(
    "answers unmapped and reads nothing when the admission %s",
    async (_name, answer) => {
      const { source, directory } = world();
      const admission = new CountingAdmission(answer);

      expect(
        describeAnswer(await directory.resolveHost(NEW_HOST, admission)),
      ).toBe("unmapped");

      expect(source.hostsRead).toEqual([]);
      expect(admission.calls).toBe(1);
    },
  );

  it("asks the admission exactly once for a request that misses, and never for a host the snapshot holds", async () => {
    const { directory } = world();
    const forAHeldHost = allowing();
    const forAMiss = allowing();

    await directory.resolveHost(ACME_HOST, forAHeldHost);
    await directory.resolveHost(NEW_HOST, forAMiss);

    expect(forAHeldHost.calls).toBe(0);
    expect(forAMiss.calls).toBe(1);
  });

  it("waits for a slow admission without holding a slot, and answers unmapped when it refuses late", async () => {
    const { source, directory } = world();
    const slow = new CountingAdmission(() => after(250, () => false));

    const answering = directory.resolveHost(NEW_HOST, slow);
    await vi.advanceTimersByTimeAsync(100);
    expect(Reflect.get(directory, "pendingLookups")).toHaveProperty("size", 0);
    await vi.advanceTimersByTimeAsync(200);

    expect(describeAnswer(await answering)).toBe("unmapped");
    expect(source.hostsRead).toEqual([]);
  });

  it("lets a request that arrives while a read is in flight join it without asking its admission", async () => {
    const { source, directory } = world();
    source.answerOfEntry = () => after(500, () => entryOf([NEW_HOST]));
    const first = directory.resolveHost(NEW_HOST, allowing());
    await vi.advanceTimersByTimeAsync(10);

    const joiner = allowing();
    const joining = directory.resolveHost(NEW_HOST, joiner);
    await vi.advanceTimersByTimeAsync(600);

    expect(describeAnswer(await joining)).toBe(describeAnswer(await first));
    expect(joiner.calls).toBe(0);
    expect(source.hostsRead).toEqual([NEW_HOST]);
  });

  it("answers a request whose own admission refuses it, late, by the read another request began meanwhile, asking that admission once", async () => {
    const { source, directory } = world();
    source.answerOfEntry = () => after(600, () => entryOf([NEW_HOST]));
    const slowRefusal = new CountingAdmission(() => after(250, () => false));
    const refused = directory.resolveHost(NEW_HOST, slowRefusal);
    await vi.advanceTimersByTimeAsync(10);
    const admitted = directory.resolveHost(NEW_HOST, allowing());
    await vi.advanceTimersByTimeAsync(700);

    expect(describeAnswer(await admitted)).toBe("organization newco");
    expect(describeAnswer(await refused)).toBe("organization newco");
    expect(slowRefusal.calls).toBe(1);
    expect(source.hostsRead).toEqual([NEW_HOST]);
  });
});

describe("a candidate host is never answered by the fallback while the snapshot is not there", () => {
  it("does not load, ask or read anything but the snapshot when the first ask fails, and rejects", async () => {
    const { source, directory } = world();
    source.answerOfDirectory = () =>
      Promise.reject(new OrganizationDirectoryError("database"));
    const admission = allowing();

    await expect(
      directory.resolveHost(NEW_HOST, admission),
    ).rejects.toMatchObject({
      failure: "database",
    });

    expect(admission.calls).toBe(0);
    expect(source.hostsRead).toEqual([]);
  });

  it("rejects as unavailable when the first ask never answers, at the ask's deadline, with no read", async () => {
    const { source, directory } = world();
    source.answerOfDirectory = () => new Promise<never>(() => undefined);
    const admission = allowing();

    const answering = directory.resolveHost(NEW_HOST, admission);
    const outcome = expect(answering).rejects.toMatchObject({
      failure: "unavailable",
    });
    await vi.advanceTimersByTimeAsync(SNAPSHOT_ASK_DEADLINE_MS);
    await outcome;

    expect(admission.calls).toBe(0);
    expect(source.hostsRead).toEqual([]);
  });

  it("asks once and then looks up once when the snapshot is not loaded and the first request is for a new host", async () => {
    const { source, directory } = world();
    source.answerOfEntry = () => Promise.resolve(entryOf([NEW_HOST]));

    expect(
      describeAnswer(await directory.resolveHost(NEW_HOST, allowing())),
    ).toBe("organization newco");

    expect(source.directoryReads).toBe(1);
    expect(source.hostsRead).toEqual([NEW_HOST]);
  });
});

describe("what a merge makes of the slot", () => {
  it("leaves every other host answered as before when a hit is a second fallback, so no unmapped host throws", async () => {
    const { source, directory } = world();
    source.answerOfEntry = () =>
      Promise.resolve(
        entryOf([NEW_HOST], { isFallbackForUnmappedHosts: true }),
      );
    await directory.resolveHost(NEW_HOST, allowing());

    expect(
      describeAnswer(await directory.resolveHost("unknown.other.example")),
    ).toBe("organization lemnaria");
    expect(describeAnswer(await directory.resolveHost(ACME_HOST))).toBe(
      "organization acme",
    );
  });

  it("leaves a host two organizations name answered by the snapshot's owner, and throws for no host", async () => {
    const { source, directory } = world();
    source.answerOfEntry = () =>
      Promise.resolve(entryOf([NEW_HOST, ACME_HOST]));
    expect(
      describeAnswer(await directory.resolveHost(NEW_HOST, allowing())),
    ).toBe("organization newco");

    expect(describeAnswer(await directory.resolveHost(ACME_HOST))).toBe(
      "organization acme",
    );
    expect(
      describeAnswer(await directory.resolveHost(NEW_HOST, allowing())),
    ).toBe("organization newco");
  });

  it("serves the merged organization to the mail paths from the same slot, with its canonical host", async () => {
    const { source, directory } = world();
    source.answerOfEntry = () =>
      Promise.resolve(
        entryOf([NEW_HOST, "www.newco.example"], {
          canonical: { kind: "host", host: "www.newco.example" } as never,
        }),
      );
    await directory.resolveHost(NEW_HOST, allowing());

    const entry = await directory.entryOfOrganization(NEWCO_ORGANIZATION.id);

    expect(entry).toMatchObject({
      hosts: [NEW_HOST, "www.newco.example"],
      canonical: { kind: "host", host: "www.newco.example" },
    });
    expect(source.directoryReads).toBe(1);
  });

  it("freezes what it merged, so no caller can edit the shared slot through an answer", async () => {
    const { source, directory } = world();
    source.answerOfEntry = () => Promise.resolve(entryOf([NEW_HOST]));
    await directory.resolveHost(NEW_HOST, allowing());

    const merged = (await directory.entryOfOrganization(
      NEWCO_ORGANIZATION.id,
    )) as HostDirectoryEntry;

    expect(Object.isFrozen(merged)).toBe(true);
    expect(Object.isFrozen(merged.hosts)).toBe(true);
    expect(Object.isFrozen(merged.organization)).toBe(true);
    expect(
      Object.isFrozen(Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY)),
    ).toBe(false);
  });
});

describe("the figures the plan names", () => {
  it("are at most 16 lookups at once, one second for a read, and five seconds for the snapshot", () => {
    expect(MAX_CONCURRENT_HOST_LOOKUPS).toBe(16);
    expect(HOST_LOOKUP_DEADLINE_MS).toBe(1_000);
    expect(SNAPSHOT_ASK_DEADLINE_MS).toBe(5_000);
  });
});

describe("the lookups in flight", () => {
  const hungForever = (): Promise<never> => new Promise<never>(() => undefined);

  it("hold at most the cap, answer the next candidate unmapped without asking its admission, and all let go at the deadline", async () => {
    const { source, directory } = world();
    source.answerOfEntry = hungForever;
    await directory.resolveHost(ACME_HOST);
    const baseline = vi.getTimerCount();

    const hung = Array.from({ length: MAX_CONCURRENT_HOST_LOOKUPS }, (_, n) =>
      directory.resolveHost(`hung-${String(n)}.sirbu.xyz`, allowing()),
    );
    await vi.advanceTimersByTimeAsync(10);
    const seventeenth = allowing();
    const starved = directory.resolveHost("starved.sirbu.xyz", seventeenth);

    expect(describeAnswer(await starved)).toBe("unmapped");
    expect(seventeenth.calls).toBe(0);
    expect(source.hostsRead).toHaveLength(MAX_CONCURRENT_HOST_LOOKUPS);
    expect(Reflect.get(directory, "pendingLookups")).toHaveProperty(
      "size",
      MAX_CONCURRENT_HOST_LOOKUPS,
    );
    expect(
      describeAnswer(await directory.resolveHost(ACME_HOST, allowing())),
    ).toBe("organization acme");

    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS);
    expect((await Promise.all(hung)).map(describeAnswer)).toEqual(
      hung.map(() => "unmapped"),
    );

    expect(Reflect.get(directory, "pendingLookups")).toHaveProperty("size", 0);
    expect(vi.getTimerCount()).toBe(baseline);
    expect(source.signals.every((signal) => signal?.aborted === true)).toBe(
      true,
    );
  });

  it("serve a new host again, with its read, once the hung reads are let go", async () => {
    const { source, directory } = world();
    source.answerOfEntry = hungForever;
    const hung = Array.from({ length: MAX_CONCURRENT_HOST_LOOKUPS }, (_, n) =>
      directory.resolveHost(`hung-${String(n)}.sirbu.xyz`, allowing()),
    );
    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 1);
    await Promise.all(hung);

    source.answerOfEntry = () => Promise.resolve(entryOf([NEW_HOST]));

    expect(
      describeAnswer(await directory.resolveHost(NEW_HOST, allowing())),
    ).toBe("organization newco");
  });

  it("start no more than the cap when a thousand distinct hosts are admitted at the same moment", async () => {
    const { source, directory } = world();
    source.answerOfEntry = hungForever;
    const slowYes = (): CountingAdmission =>
      new CountingAdmission(() => after(200, () => true));

    const asking = Array.from({ length: 1_000 }, (_, n) =>
      directory.resolveHost(`burst-${String(n)}.sirbu.xyz`, slowYes()),
    );
    await vi.advanceTimersByTimeAsync(250);

    expect(source.hostsRead).toHaveLength(MAX_CONCURRENT_HOST_LOOKUPS);
    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 1);
    expect((await Promise.all(asking)).every(isUnmappedHost)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("let a read answer at the last moment before the deadline and refuse the one that answers after it", async () => {
    const { source, directory } = world();
    source.answerOfEntry = () =>
      after(HOST_LOOKUP_DEADLINE_MS - 1, () => entryOf([NEW_HOST]));
    const inTime = directory.resolveHost(NEW_HOST, allowing());
    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS);
    expect(describeAnswer(await inTime)).toBe("organization newco");

    Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
    const late = world();
    late.source.answerOfEntry = () =>
      after(HOST_LOOKUP_DEADLINE_MS + 1, () => entryOf([NEW_HOST]));
    const tooLate = late.directory.resolveHost(NEW_HOST, allowing());
    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 5);

    expect(describeAnswer(await tooLate)).toBe("unmapped");
    expect(slotHolds(NEW_HOST)).toBe(false);
  });

  it("raise no unhandled rejection when a read that was given up on rejects later", async () => {
    const { source, directory } = world();
    source.answerOfEntry = () =>
      after(3_000, () => {
        throw new Error("late");
      });
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const answering = directory.resolveHost(NEW_HOST, allowing());
      await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 1);
      expect(describeAnswer(await answering)).toBe("unmapped");
      await vi.advanceTimersByTimeAsync(5_000);
    } finally {
      process.off("unhandledRejection", unhandled);
    }

    expect(unhandled).not.toHaveBeenCalled();
  });

  it("leave a tenant that is mapped, and a non-candidate, answered at once while every slot is held", async () => {
    const { source, directory } = world();
    source.answerOfEntry = hungForever;
    const hung = Array.from({ length: MAX_CONCURRENT_HOST_LOOKUPS }, (_, n) =>
      directory.resolveHost(`hung-${String(n)}.sirbu.xyz`, allowing()),
    );
    await vi.advanceTimersByTimeAsync(10);

    expect(
      describeAnswer(await directory.resolveHost(ACME_HOST, allowing())),
    ).toBe("organization acme");
    expect(
      describeAnswer(await directory.resolveHost("unmapped.other.example")),
    ).toBe("organization lemnaria");
    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 1);
    await Promise.all(hung);
  });
});

describe("a hundred thousand invented hosts", () => {
  const INVENTED = 100_000;

  it("cost no pending lookup, no timer, no entry in the slot, and one line at most, whether the read says absent or fails", async () => {
    for (const answer of [
      () => Promise.resolve(UNMAPPED_HOST),
      () =>
        Promise.reject(
          new Error(
            `could not read ${NEW_HOST} for ${A_VISITOR} with ${A_SECRET}`,
          ),
        ),
    ]) {
      Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
      const { source, directory } = world();
      source.answerOfEntry = answer;
      await directory.resolveHost(ACME_HOST);
      const slotBefore = Reflect.get(
        globalThis,
        HOST_DIRECTORY_SNAPSHOT_KEY,
      ) as object;
      const admission = allowing();

      for (let n = 0; n < INVENTED; n += 1) {
        await directory.resolveHost(
          `invented-${String(n)}.sirbu.xyz`,
          admission,
        );
      }

      expect(Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY)).toBe(
        slotBefore,
      );
      expect(Reflect.get(directory, "pendingLookups")).toHaveProperty(
        "size",
        0,
      );
      expect(Reflect.get(directory, "writtenLines")).toHaveProperty("size");
      expect(
        (Reflect.get(directory, "writtenLines") as Set<string>).size,
      ).toBeLessThanOrEqual(1);
      expect(vi.getTimerCount()).toBe(0);
      expect(source.hostsRead).toHaveLength(INVENTED);
      expect(lines.length).toBeLessThanOrEqual(1);
      lines.length = 0;
    }
  }, 120_000);
});

describe("what the lines hold", () => {
  const FAILURES: readonly (() => unknown)[] = [
    () => Promise.reject(new Error(`${NEW_HOST} ${A_VISITOR} ${A_SECRET}`)),
    () =>
      Promise.reject(
        Object.assign(new Error("x"), {
          name: `${NEW_HOST} ${A_SECRET}`,
          cause: A_VISITOR,
        }),
      ),
    () =>
      Promise.reject(
        new OrganizationDirectoryError("database", {
          cause: { code: A_SECRET },
        }),
      ),
    () => Promise.reject(new OrganizationDirectoryError("unavailable")),
    () => Promise.reject(new OrganizationDirectoryError("misconfigured")),
    () => Promise.reject(new OrganizationDirectoryError("unexpected-answer")),
    () => Promise.resolve({ organization: A_SECRET, hosts: [NEW_HOST] }),
    () => new Promise<never>(() => undefined),
  ];

  it("number no more than one for each kind of failure however many lookups fail, and name no host, address, secret or message", async () => {
    const { source, directory } = world();
    for (let n = 0; n < 400; n += 1) {
      source.answerOfEntry = FAILURES[n % FAILURES.length] as () => unknown;
      const answering = directory.resolveHost(
        `failing-${String(n)}.sirbu.xyz`,
        allowing(),
      );
      await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 1);
      await answering;
    }

    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(6);
    const written = JSON.stringify(lines);
    for (const forbidden of [
      NEW_HOST,
      "sirbu.xyz",
      "failing-",
      A_VISITOR,
      A_SECRET,
    ]) {
      expect(written).not.toContain(forbidden);
    }
  });
});

function slotHolds(host: string): boolean {
  const slot = Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY) as
    | { directory: HostDirectory }
    | undefined;
  return slot?.directory.some((entry) => entry.hosts.includes(host)) ?? false;
}

import { isUnmappedHost } from "@lemnaria/persistence";
import type {
  HostDirectory,
  HostDirectoryEntry,
  HostResolution,
  Organization,
  OrganizationId,
  UnmappedHost,
} from "@lemnaria/persistence";
import {
  OrganizationDirectoryError,
  UNMAPPED_HOST,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HostLookupAdmission } from "@/lib/server/organization/host-miss-allowance";
import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  HOST_LOOKUP_DEADLINE_MS,
  MAX_CONCURRENT_HOST_ADMISSIONS,
  MAX_CONCURRENT_HOST_LOOKUPS,
  SNAPSHOT_INTERVAL_MS,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  LEMNARIA,
  publicFieldsOf,
  SUSPENDED,
} from "./directory-for-tests";

// The snapshot's miss path (M23 W4b-S3, plan D12 and section 6), over a scripted source and scripted admissions: when a
// host is looked up, what a hit does to the held snapshot, and what every failure answers.

const START_OF_TEST_TIME = new Date("2026-12-25T10:00:00Z");
const NEW_HOST = "newco.sirbu.xyz";
const NEWCO = {
  ...ACME,
  id: 6 as OrganizationId,
  slug: "newco",
  displayName: "newco",
};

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
  entryOf(LEMNARIA, [], true),
  entryOf(ACME, [ACME_HOST]),
  entryOf(BETA, [BETA_HOST]),
  entryOf(SUSPENDED, ["suspended.example"]),
];

type EntryAnswer = () => Promise<HostDirectoryEntry | UnmappedHost>;

class ScriptedSource implements SnapshotSource {
  directoryReads = 0;
  readonly hostsRead: string[] = [];
  readonly signals: (AbortSignal | undefined)[] = [];
  /** The next refreshes' answers, in order; with none left, `directory`. */
  refreshes: (() => Promise<HostDirectory>)[] = [];
  directory: HostDirectory = HELD_DIRECTORY;
  answerOfEntry: EntryAnswer = () => Promise.resolve(UNMAPPED_HOST);

  get entryReads(): number {
    return this.hostsRead.length;
  }

  readHostDirectory(): Promise<HostDirectory> {
    this.directoryReads += 1;
    const next = this.refreshes.shift();
    return next === undefined ? Promise.resolve(this.directory) : next();
  }

  readHostEntry(
    host: string,
    signal?: AbortSignal,
  ): Promise<HostDirectoryEntry | UnmappedHost> {
    this.hostsRead.push(host);
    this.signals.push(signal);
    return this.answerOfEntry();
  }

  resolveHost(): Promise<HostResolution> {
    return Promise.reject(new Error("the snapshot never asks for one host"));
  }

  listOrganizations(): Promise<readonly Organization[]> {
    return Promise.resolve([]);
  }
}

class ScriptedAdmission implements HostLookupAdmission {
  calls = 0;

  constructor(private readonly answer: () => Promise<boolean>) {}

  allowsLookup(): Promise<boolean> {
    this.calls += 1;
    return this.answer();
  }
}

const allowing = (): ScriptedAdmission =>
  new ScriptedAdmission(() => Promise.resolve(true));
const refusing = (): ScriptedAdmission =>
  new ScriptedAdmission(() => Promise.resolve(false));

interface Gate<Value> {
  readonly promise: Promise<Value>;
  readonly open: (value: Value) => void;
}

function gate<Value>(): Gate<Value> {
  let open: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

function answeringWith(entry: HostDirectoryEntry): EntryAnswer {
  return () => Promise.resolve(entry);
}

function idOf(resolution: HostResolution): number | "unmapped" {
  return isUnmappedHost(resolution) ? "unmapped" : resolution.id;
}

function slotDirectory(): HostDirectory | undefined {
  return (
    Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY) as
      | { directory: HostDirectory }
      | undefined
  )?.directory;
}

function slot(): object | undefined {
  return Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY) as
    | object
    | undefined;
}

/**
 * The snapshot is filled and aged to just short of its interval, the host's lookup begun, and then the interval ends
 * well inside the lookup's deadline, so the next request refreshes while the lookup is still reading.
 */
async function lookUpWhileSnapshotExpires(
  directory: SnapshotOrganizationDirectory,
  host: string,
): Promise<{ readonly answering: Promise<HostResolution> }> {
  await directory.resolveHost(ACME_HOST);
  await vi.advanceTimersByTimeAsync(SNAPSHOT_INTERVAL_MS - 500);
  const answering = directory.resolveHost(host, allowing());
  await vi.advanceTimersByTimeAsync(600);
  return { answering };
}

function newWorld() {
  const source = new ScriptedSource();
  return { source, directory: new SnapshotOrganizationDirectory(source) };
}

let warnings: unknown[][];

beforeEach(() => {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  vi.useFakeTimers();
  vi.setSystemTime(START_OF_TEST_TIME);
  warnings = [];
  vi.spyOn(console, "warn").mockImplementation((...line: unknown[]) => {
    warnings.push(line);
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a host the snapshot holds", () => {
  it("is answered as before and never asks the admission or the source", async () => {
    const { source, directory } = newWorld();
    const admission = allowing();

    expect(idOf(await directory.resolveHost(ACME_HOST, admission))).toBe(
      ACME.id,
    );
    expect(
      idOf(await directory.resolveHost("suspended.example", admission)),
    ).toBe(SUSPENDED.id);

    expect(admission.calls).toBe(0);
    expect(source.entryReads).toBe(0);
  });

  it("is not made to wait for a lookup, nor for the admission, however slow it is", async () => {
    const { directory } = newWorld();
    const never = new ScriptedAdmission(
      () => new Promise<boolean>(() => undefined),
    );

    const answer = directory.resolveHost(ACME_HOST, never);

    expect(idOf(await answer)).toBe(ACME.id);
  });
});

describe("a host under the apex that the snapshot does not hold", () => {
  it("asks the admission, then reads the whole host once with a signal, and answers the organization it finds", async () => {
    const { source, directory } = newWorld();
    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST]));
    const admission = allowing();

    const resolution = await directory.resolveHost(NEW_HOST, admission);

    expect(idOf(resolution)).toBe(NEWCO.id);
    expect(admission.calls).toBe(1);
    expect(source.hostsRead).toEqual([NEW_HOST]);
    expect(source.signals[0]).toBeInstanceOf(AbortSignal);
  });

  it("is merged into the held snapshot: the next request asks nothing, and the other hosts answer as before", async () => {
    const { source, directory } = newWorld();
    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST]));
    const admission = allowing();
    await directory.resolveHost(NEW_HOST, admission);

    expect(idOf(await directory.resolveHost(NEW_HOST, admission))).toBe(
      NEWCO.id,
    );
    expect(idOf(await directory.resolveHost(ACME_HOST))).toBe(ACME.id);
    expect(idOf(await directory.resolveHost("unknown.example"))).toBe(
      LEMNARIA.id,
    );

    expect(admission.calls).toBe(1);
    expect(source.entryReads).toBe(1);
    expect(source.directoryReads).toBe(1);
    expect(slotDirectory()).toHaveLength(HELD_DIRECTORY.length + 1);
  });

  it("is merged under the held snapshot's age: the interval still ends when it would have, and the entry is visible to the mail paths", async () => {
    const { source, directory } = newWorld();
    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST]));
    await directory.resolveHost(ACME_HOST);
    vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS - 1);
    await directory.resolveHost(NEW_HOST, allowing());

    expect(await directory.entryOfOrganization(NEWCO.id)).toMatchObject({
      hosts: [NEW_HOST],
    });
    vi.advanceTimersByTime(1);
    await directory.resolveHost(ACME_HOST);

    expect(source.directoryReads).toBe(2);
  });

  it("is answered as suspended when the organization is, as the snapshot answers one, and is merged so", async () => {
    const { source, directory } = newWorld();
    const paused = { ...NEWCO, status: "suspended" };
    source.answerOfEntry = answeringWith(entryOf(paused, [NEW_HOST]));

    const first = await directory.resolveHost(NEW_HOST, allowing());
    const second = await directory.resolveHost(NEW_HOST, allowing());

    expect(first).toMatchObject({ id: NEWCO.id, status: "suspended" });
    expect(second).toMatchObject({ id: NEWCO.id, status: "suspended" });
    expect(source.entryReads).toBe(1);
  });

  it("is answered as unmapped, never by the fallback, when the host is absent, and nothing is merged or written", async () => {
    const { source, directory } = newWorld();

    const resolution = await directory.resolveHost(NEW_HOST, allowing());

    expect(resolution).toBe(UNMAPPED_HOST);
    expect(source.entryReads).toBe(1);
    expect(slotDirectory()).toHaveLength(HELD_DIRECTORY.length);
    expect(warnings).toEqual([]);
  });

  it("is answered as unmapped, with no read, when the admission refuses or throws or rejects", async () => {
    const { source, directory } = newWorld();
    const throwing = new ScriptedAdmission(() => {
      throw new Error("the count broke");
    });
    const rejecting = new ScriptedAdmission(() =>
      Promise.reject(new Error("the count broke")),
    );

    expect(await directory.resolveHost(NEW_HOST, refusing())).toBe(
      UNMAPPED_HOST,
    );
    expect(await directory.resolveHost(NEW_HOST, throwing)).toBe(UNMAPPED_HOST);
    expect(await directory.resolveHost(NEW_HOST, rejecting)).toBe(
      UNMAPPED_HOST,
    );

    expect(source.entryReads).toBe(0);
  });

  it("without an admission is answered as it always was: by the fallback, with no read", async () => {
    const { source, directory } = newWorld();

    expect(idOf(await directory.resolveHost(NEW_HOST))).toBe(LEMNARIA.id);

    expect(source.entryReads).toBe(0);
  });
});

describe("a lookup that fails", () => {
  const failures: readonly [string, () => Error, string][] = [
    [
      "the database failing",
      () => new OrganizationDirectoryError("database"),
      "database",
    ],
    [
      "a table or grant missing",
      () => new OrganizationDirectoryError("unavailable"),
      "unavailable",
    ],
    [
      "a reply that is not one readable organization",
      () => new OrganizationDirectoryError("unexpected-answer"),
      "unexpected-answer",
    ],
    ["any other error", () => new Error("secret driver text"), "failed"],
  ];

  it.each(failures)(
    "answers unmapped, never the fallback, and writes one line that names no host, for %s",
    async (_name, failure, kind) => {
      const { source, directory } = newWorld();
      source.answerOfEntry = () => Promise.reject(failure());

      expect(await directory.resolveHost(NEW_HOST, allowing())).toBe(
        UNMAPPED_HOST,
      );
      expect(await directory.resolveHost(NEW_HOST, allowing())).toBe(
        UNMAPPED_HOST,
      );

      expect(warnings).toEqual([
        [
          "[organization]",
          { organizationId: "unresolved", event: `host-lookup-${kind}` },
        ],
      ]);
      expect(JSON.stringify(warnings)).not.toContain("newco");
      expect(JSON.stringify(warnings)).not.toContain("secret");
      expect(source.entryReads).toBe(2);
    },
  );

  it.each([
    [
      "an entry that does not hold the host asked",
      entryOf(NEWCO, ["another.sirbu.xyz"]),
    ],
    [
      "an organization the directory could not read",
      {
        ...entryOf(NEWCO, [NEW_HOST]),
        organization: "unreadable" as const,
      },
    ],
    [
      "something that is not an entry",
      { hosts: 3 } as unknown as HostDirectoryEntry,
    ],
  ])(
    "treats %s as a failed read and not as an absent host, and merges nothing",
    async (_name, entry) => {
      const { source, directory } = newWorld();
      source.answerOfEntry = answeringWith(entry);

      expect(await directory.resolveHost(NEW_HOST, allowing())).toBe(
        UNMAPPED_HOST,
      );

      expect(warnings).toEqual([
        [
          "[organization]",
          {
            organizationId: "unresolved",
            event: "host-lookup-unexpected-answer",
          },
        ],
      ]);
      expect(slotDirectory()).toHaveLength(HELD_DIRECTORY.length);
    },
  );

  it("gives the host up at the deadline, aborts the read, and uses no answer that comes later", async () => {
    const { source, directory } = newWorld();
    const lateAnswer = gate<HostDirectoryEntry>();
    source.answerOfEntry = () => lateAnswer.promise;
    const answering = directory.resolveHost(NEW_HOST, allowing());

    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS - 1);
    expect(source.signals[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await answering).toBe(UNMAPPED_HOST);
    expect(source.signals[0]?.aborted).toBe(true);
    lateAnswer.open(entryOf(NEWCO, [NEW_HOST]));
    await vi.advanceTimersByTimeAsync(0);
    expect(slotDirectory()).toHaveLength(HELD_DIRECTORY.length);
    expect(warnings).toEqual([
      [
        "[organization]",
        { organizationId: "unresolved", event: "host-lookup-timed-out" },
      ],
    ]);
  });

  it("is asked again by the next request, which is admitted afresh: nothing is remembered of a miss", async () => {
    const { source, directory } = newWorld();
    const admission = allowing();
    await directory.resolveHost(NEW_HOST, admission);
    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST]));

    expect(idOf(await directory.resolveHost(NEW_HOST, admission))).toBe(
      NEWCO.id,
    );

    expect(admission.calls).toBe(2);
    expect(source.entryReads).toBe(2);
  });
});

describe("many requests for one new host", () => {
  it("cost one read however the admissions settle: some admitted before the read ends, some after, and some refused", async () => {
    const { source, directory } = newWorld();
    const read = gate<HostDirectoryEntry>();
    source.answerOfEntry = () => read.promise;
    const gates = Array.from({ length: MAX_CONCURRENT_HOST_ADMISSIONS }, () =>
      gate<boolean>(),
    );
    const admissions = gates.map(
      (each) => new ScriptedAdmission(() => each.promise),
    );
    const answers = admissions.map((admission) =>
      directory.resolveHost(NEW_HOST, admission),
    );
    await vi.advanceTimersByTimeAsync(0);

    for (const each of gates.slice(0, 10)) each.open(true);
    await vi.advanceTimersByTimeAsync(0);
    for (const each of gates.slice(10, 30)) each.open(true);
    for (const each of gates.slice(30, 50)) each.open(false);
    await vi.advanceTimersByTimeAsync(0);
    read.open(entryOf(NEWCO, [NEW_HOST]));
    await vi.advanceTimersByTimeAsync(0);
    for (const each of gates.slice(50, 57)) each.open(true);
    for (const each of gates.slice(57)) each.open(false);

    const ids = (await Promise.all(answers)).map(idOf);
    expect(new Set(ids)).toEqual(new Set([NEWCO.id]));
    expect(source.entryReads).toBe(1);
  });

  it("join a read already in flight without asking the admission again", async () => {
    const { source, directory } = newWorld();
    const read = gate<HostDirectoryEntry>();
    source.answerOfEntry = () => read.promise;
    const first = allowing();
    const second = allowing();
    const firstAnswer = directory.resolveHost(NEW_HOST, first);
    await vi.advanceTimersByTimeAsync(0);

    const secondAnswer = directory.resolveHost(NEW_HOST, second);
    await vi.advanceTimersByTimeAsync(0);
    read.open(entryOf(NEWCO, [NEW_HOST]));

    expect(idOf(await firstAnswer)).toBe(NEWCO.id);
    expect(idOf(await secondAnswer)).toBe(NEWCO.id);
    expect(second.calls).toBe(0);
    expect(source.entryReads).toBe(1);
  });

  it("are held to a number of reads at once: past it a candidate is unmapped, and the room returns when the reads end", async () => {
    const { source, directory } = newWorld();
    source.answerOfEntry = () => new Promise(() => undefined);
    const hosts = Array.from(
      { length: MAX_CONCURRENT_HOST_LOOKUPS + 5 },
      (_unused, n) => `host-${String(n)}.sirbu.xyz`,
    );
    const admission = allowing();
    const answers = hosts.map((host) => directory.resolveHost(host, admission));
    await vi.advanceTimersByTimeAsync(0);

    expect(source.entryReads).toBe(MAX_CONCURRENT_HOST_LOOKUPS);
    await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS);
    expect((await Promise.all(answers)).every(isUnmappedHost)).toBe(true);

    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST]));
    expect(idOf(await directory.resolveHost(NEW_HOST, admission))).toBe(
      NEWCO.id,
    );
  });
});

describe("merging a hit into the slot as it is when the read ends", () => {
  it("replaces the entry of an organization the snapshot already holds, and never adds a second one for it", async () => {
    const { source, directory } = newWorld();
    const acmeWithNewHost = {
      ...entryOf(ACME, [ACME_HOST, NEW_HOST]),
      canonical: { kind: "host", host: NEW_HOST } as const,
    };
    source.answerOfEntry = answeringWith(acmeWithNewHost);

    expect(idOf(await directory.resolveHost(NEW_HOST, allowing()))).toBe(
      ACME.id,
    );

    expect(slotDirectory()).toHaveLength(HELD_DIRECTORY.length);
    expect(idOf(await directory.resolveHost(ACME_HOST))).toBe(ACME.id);
    expect(await directory.entryOfOrganization(ACME.id)).toMatchObject({
      hosts: [ACME_HOST, NEW_HOST],
      canonical: { kind: "host", host: NEW_HOST },
    });
  });

  it("answers from the lookup and merges nothing when another organization already holds one of the hit's hosts", async () => {
    const { source, directory } = newWorld();
    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST, BETA_HOST]));
    await directory.resolveHost(ACME_HOST);
    const before = slotDirectory();

    expect(idOf(await directory.resolveHost(NEW_HOST, allowing()))).toBe(
      NEWCO.id,
    );

    expect(slotDirectory()).toBe(before);
    expect(idOf(await directory.resolveHost(BETA_HOST))).toBe(BETA.id);
  });

  it("answers from the lookup and merges nothing when the hit would be a second fallback organization", async () => {
    const { source, directory } = newWorld();
    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST], true));
    await directory.resolveHost(ACME_HOST);
    const before = slotDirectory();

    await directory.resolveHost(NEW_HOST, allowing());

    expect(slotDirectory()).toBe(before);
    expect(idOf(await directory.resolveHost("unknown.example"))).toBe(
      LEMNARIA.id,
    );
  });

  it("leaves a snapshot a refresh landed meanwhile as the refresh made it, when that snapshot already maps the host", async () => {
    const { source, directory } = newWorld();
    const read = gate<HostDirectoryEntry>();
    source.answerOfEntry = () => read.promise;
    const { answering } = await lookUpWhileSnapshotExpires(directory, NEW_HOST);
    source.directory = [...HELD_DIRECTORY, entryOf(NEWCO, [NEW_HOST])];
    await directory.resolveHost(ACME_HOST);
    const refreshed = slot();

    read.open(entryOf(NEWCO, [NEW_HOST]));

    expect(idOf(await answering)).toBe(NEWCO.id);
    expect(slot()).toBe(refreshed);
  });

  it("answers the hit but merges nothing when a snapshot asked after the read began lacks the host: a newer slot is not overwritten", async () => {
    const { source, directory } = newWorld();
    const read = gate<HostDirectoryEntry>();
    source.answerOfEntry = () => read.promise;
    const { answering } = await lookUpWhileSnapshotExpires(directory, NEW_HOST);
    await directory.resolveHost(ACME_HOST);
    const refreshed = slot();

    read.open(entryOf(NEWCO, [NEW_HOST]));

    expect(idOf(await answering)).toBe(NEWCO.id);
    expect(slot()).toBe(refreshed);
  });

  it("does not stop a refresh in flight from landing: a merge in the middle of it leaves the refresh's answer in the slot", async () => {
    const { source, directory } = newWorld();
    const read = gate<HostDirectoryEntry>();
    source.answerOfEntry = () => read.promise;
    const { answering } = await lookUpWhileSnapshotExpires(directory, NEW_HOST);
    const refreshAnswer = gate<HostDirectory>();
    source.refreshes = [() => refreshAnswer.promise];
    const refreshing = directory.resolveHost(ACME_HOST);
    await vi.advanceTimersByTimeAsync(0);

    read.open(entryOf(NEWCO, [NEW_HOST]));
    expect(idOf(await answering)).toBe(NEWCO.id);
    refreshAnswer.open([
      ...HELD_DIRECTORY,
      entryOf(BETA, [BETA_HOST, "late.example"]),
    ]);
    await refreshing;

    expect(idOf(await directory.resolveHost("late.example"))).toBe(BETA.id);
    expect(source.directoryReads).toBe(2);
  });

  it("does not stop a refresh from landing after the clock stepped back, when a merge swapped the slot meanwhile", async () => {
    const { source, directory } = newWorld();
    const read = gate<HostDirectoryEntry>();
    source.answerOfEntry = () => read.promise;
    await directory.resolveHost(ACME_HOST);
    const answering = directory.resolveHost(NEW_HOST, allowing());
    await vi.advanceTimersByTimeAsync(0);
    vi.setSystemTime(new Date(START_OF_TEST_TIME.getTime() - 3_600_000));
    const refreshAnswer = gate<HostDirectory>();
    source.refreshes = [() => refreshAnswer.promise];
    const refreshing = directory.resolveHost(ACME_HOST);
    await vi.advanceTimersByTimeAsync(0);

    read.open(entryOf(NEWCO, [NEW_HOST]));
    await answering;
    refreshAnswer.open([
      ...HELD_DIRECTORY,
      entryOf(BETA, [BETA_HOST, "late.example"]),
    ]);
    await refreshing;

    expect(idOf(await directory.resolveHost("late.example"))).toBe(BETA.id);
  });

  it("lets a later refresh that lacks the merged host drop it, and the next request asks again", async () => {
    const { source, directory } = newWorld();
    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST]));
    const admission = allowing();
    await directory.resolveHost(NEW_HOST, admission);
    vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS);
    await directory.resolveHost(ACME_HOST);

    expect(idOf(await directory.resolveHost(NEW_HOST, admission))).toBe(
      NEWCO.id,
    );

    expect(source.entryReads).toBe(2);
    expect(admission.calls).toBe(2);
  });
});

describe("two lookups under one snapshot", () => {
  it("does not let the read that began first put an organization back as it was before the read that landed first", async () => {
    const { source, directory } = newWorld();
    const olderRead = gate<HostDirectoryEntry>();
    source.answerOfEntry = () => olderRead.promise;
    await directory.resolveHost(ACME_HOST);
    const older = directory.resolveHost(NEW_HOST, allowing());
    await vi.advanceTimersByTimeAsync(0);
    const otherHost = "newco-two.sirbu.xyz";
    source.answerOfEntry = answeringWith(
      entryOf({ ...NEWCO, status: "suspended" }, [otherHost]),
    );
    await directory.resolveHost(otherHost, allowing());
    const afterNewer = slot();

    olderRead.open(entryOf(NEWCO, [NEW_HOST, otherHost]));
    await older;

    expect(slot()).toBe(afterNewer);
  });
});

describe("the cap on admissions waited for", () => {
  it("asks no more than the cap at once, answers the rest as unmapped, and frees every place", async () => {
    const { source, directory } = newWorld();
    await directory.resolveHost(ACME_HOST);
    const verdict = gate<boolean>();
    const waiting = new ScriptedAdmission(() => verdict.promise);
    const flood = Array.from(
      { length: MAX_CONCURRENT_HOST_ADMISSIONS + 1 },
      (_unused, index) =>
        directory.resolveHost(`flood-${String(index)}.sirbu.xyz`, waiting),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(waiting.calls).toBe(MAX_CONCURRENT_HOST_ADMISSIONS);

    verdict.open(false);
    const answers = await Promise.all(flood);

    expect(answers.every((answer) => isUnmappedHost(answer))).toBe(true);
    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST]));
    expect(idOf(await directory.resolveHost(NEW_HOST, allowing()))).toBe(
      NEWCO.id,
    );
  });
});

describe("what a lookup never touches", () => {
  it("does not read a second time for a host in the snapshot, over a mixed order of mapped, unmapped and new hosts", async () => {
    const { source, directory } = newWorld();
    source.answerOfEntry = answeringWith(entryOf(NEWCO, [NEW_HOST]));
    const admission = allowing();
    const hosts = [
      ACME_HOST,
      NEW_HOST,
      BETA_HOST,
      NEW_HOST,
      ACME_HOST,
      NEW_HOST,
    ];

    for (const host of hosts) await directory.resolveHost(host, admission);

    expect(source.entryReads).toBe(1);
    expect(admission.calls).toBe(1);
  });
});

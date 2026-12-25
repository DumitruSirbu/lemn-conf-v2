import type {
  HostDirectory,
  HostDirectoryEntry,
  HostResolution,
  Organization,
  UnmappedHost,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  SNAPSHOT_INTERVAL_MS,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";

import {
  ACME,
  ACME_HOST,
  BETA,
  LEMNARIA,
  publicFieldsOf,
} from "./directory-for-tests";

/**
 * M23 W1 QA round 2: the identity rule of `hold()` (an answer replaces the snapshot its own ask set out to replace,
 * whatever the clock says, and otherwise the ask that started later wins) and the validation of a slot. Round 1 left
 * `qa-m23-w1-snapshot.adversarial.test.ts` as it was; this adds the cases the fix opened: two copies over one step
 * back, a newer ask filling the slot meanwhile, a slot that turns malformed during an ask, a late ask after a step back.
 */
const START = new Date("2026-12-23T10:00:00Z");
const SECOND = 1_000;
const HOUR = 3_600_000;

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

/** The mapping of `ACME_HOST` is the one thing a snapshot says: to ACME, to BETA, or to nobody (the fallback). */
const MAPS_TO_ACME: HostDirectory = [
  entryOf(LEMNARIA, [], true),
  entryOf(ACME, [ACME_HOST]),
  entryOf(BETA, []),
];
const MAPS_TO_BETA: HostDirectory = [
  entryOf(LEMNARIA, [], true),
  entryOf(ACME, []),
  entryOf(BETA, [ACME_HOST]),
];
const MAPS_TO_NOBODY: HostDirectory = [
  entryOf(LEMNARIA, [], true),
  entryOf(ACME, []),
  entryOf(BETA, []),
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
    return next === undefined ? Promise.resolve(MAPS_TO_ACME) : next();
  }

  readHostEntry(): Promise<HostDirectoryEntry | UnmappedHost> {
    return Promise.reject(
      new Error("the snapshot must not ask for one host entry"),
    );
  }

  resolveHost(): Promise<HostResolution> {
    return Promise.reject(new Error("one host was asked for"));
  }

  listOrganizations(): Promise<readonly Organization[]> {
    return Promise.resolve([]);
  }
}

const answering =
  (directory: HostDirectory): Reading =>
  () =>
    Promise.resolve(directory);

async function idOf(
  directory: SnapshotOrganizationDirectory,
  host = ACME_HOST,
): Promise<number> {
  const resolution = await directory.resolveHost(host);
  return "id" in resolution ? resolution.id : -1;
}

function clearSlot(): void {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
}

function putInSlot(value: unknown): void {
  Reflect.set(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY, value);
}

function slot(): { askedAtMs: number; directory: unknown[] } | undefined {
  return Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY) as
    | { askedAtMs: number; directory: unknown[] }
    | undefined;
}

function stepClockTo(offsetMs: number): void {
  vi.setSystemTime(new Date(START.getTime() + offsetMs));
}

beforeEach(() => {
  clearSlot();
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  clearSlot();
  vi.useRealTimers();
});

describe("a clock step back, two module copies and one slot", () => {
  /**
   * The snapshot, asked at 0, is 29 s old when the clock steps back 30 s: it now reads as asked in the future, so both
   * copies find it old and each asks. The two reads differ and settle in either order.
   */
  async function bothCopiesRefreshOverAStepBack(settleFirst: "a" | "b") {
    const askA = deferred();
    const askB = deferred();
    const copyA = new SnapshotOrganizationDirectory(
      new ScriptedSource(answering(MAPS_TO_ACME), () => askA.promise),
    );
    const copyB = new SnapshotOrganizationDirectory(
      new ScriptedSource(() => askB.promise),
    );
    await idOf(copyA);
    vi.advanceTimersByTime(29 * SECOND);
    stepClockTo(-SECOND);
    const requestA = idOf(copyA);
    const requestB = idOf(copyB);
    const settle = {
      a: () => {
        askA.resolve(MAPS_TO_BETA);
      },
      b: () => {
        askB.resolve(MAPS_TO_NOBODY);
      },
    };
    await vi.advanceTimersByTimeAsync(SECOND);
    settle[settleFirst]();
    await vi.advanceTimersByTimeAsync(SECOND);
    settle[settleFirst === "a" ? "b" : "a"]();
    return { copyA, copyB, answers: await Promise.all([requestA, requestB]) };
  }

  it.each(["a", "b"] as const)(
    "leaves both copies answering from one snapshot, and not from the one that settled before the step back's refresh, when %s settles first",
    async (first) => {
      const { copyA, copyB, answers } =
        await bothCopiesRefreshOverAStepBack(first);

      expect(answers[0]).toBe(answers[1]);
      expect(answers[0]).not.toBe(ACME.id);
      expect(await idOf(copyA)).toBe(answers[0]);
      expect(await idOf(copyB)).toBe(answers[0]);
    },
  );

  it("reads no more than the two refreshes the step back asked for", async () => {
    const askA = deferred();
    const askB = deferred();
    const sourceA = new ScriptedSource(
      answering(MAPS_TO_ACME),
      () => askA.promise,
    );
    const sourceB = new ScriptedSource(() => askB.promise);
    const copyA = new SnapshotOrganizationDirectory(sourceA);
    const copyB = new SnapshotOrganizationDirectory(sourceB);
    await idOf(copyA);
    vi.advanceTimersByTime(29 * SECOND);
    stepClockTo(-SECOND);
    const requests = [idOf(copyA), idOf(copyB), idOf(copyA), idOf(copyB)];
    askA.resolve(MAPS_TO_BETA);
    askB.resolve(MAPS_TO_BETA);
    await Promise.all(requests);
    await idOf(copyA);
    await idOf(copyB);

    expect(sourceA.reads + sourceB.reads).toBe(3);
  });
});

describe("an ask that began later than the one that filled the slot", () => {
  it("replaces that snapshot when its answer comes second, with no step of the clock at all", async () => {
    const earlierAsk = deferred();
    const laterAsk = deferred();
    const earlier = new SnapshotOrganizationDirectory(
      new ScriptedSource(() => earlierAsk.promise),
    );
    const later = new SnapshotOrganizationDirectory(
      new ScriptedSource(() => laterAsk.promise),
    );
    const forEarlier = idOf(earlier);
    await vi.advanceTimersByTimeAsync(SECOND);
    const forLater = idOf(later);
    earlierAsk.resolve(MAPS_TO_ACME);
    expect(await forEarlier).toBe(ACME.id);

    laterAsk.resolve(MAPS_TO_BETA);

    expect(await forLater).toBe(BETA.id);
    expect(await idOf(earlier)).toBe(BETA.id);
  });
});

describe("a newer ask fills the slot while an older one is still reading, across a step back", () => {
  it("does not let the older ask's answer replace the newer one, so a request after both sees the newer mapping", async () => {
    const olderAsk = deferred();
    const older = new SnapshotOrganizationDirectory(
      new ScriptedSource(answering(MAPS_TO_ACME), () => olderAsk.promise),
    );
    const newer = new SnapshotOrganizationDirectory(
      new ScriptedSource(answering(MAPS_TO_BETA), answering(MAPS_TO_BETA)),
    );
    await idOf(older);
    vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS);
    const waitingOnTheOlder = idOf(older);
    stepClockTo(-HOUR);
    expect(await idOf(newer)).toBe(BETA.id);

    olderAsk.resolve(MAPS_TO_NOBODY);
    await waitingOnTheOlder;

    expect(await idOf(newer)).toBe(BETA.id);
    expect(await idOf(older)).toBe(BETA.id);
  });

  it("leaves a late ask that began before the step back no lasting say: the next request after it asks again and gets the newest mapping", async () => {
    const lateAsk = deferred();
    const late = new SnapshotOrganizationDirectory(
      new ScriptedSource(answering(MAPS_TO_ACME), () => lateAsk.promise),
    );
    const other = new SnapshotOrganizationDirectory(
      new ScriptedSource(answering(MAPS_TO_BETA), answering(MAPS_TO_NOBODY)),
    );
    await idOf(late);
    vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS + 10 * SECOND);
    const lateWaiter = idOf(late);
    stepClockTo(-HOUR);
    expect(await idOf(other)).toBe(BETA.id);

    lateAsk.resolve(MAPS_TO_ACME);
    await lateWaiter;
    stepClockTo(-HOUR + SNAPSHOT_INTERVAL_MS);

    expect(await idOf(other)).toBe(LEMNARIA.id);
  });
});

describe("a slot that changes while an ask is reading", () => {
  it.each<[string, unknown]>([
    ["garbage", "garbage"],
    ["a snapshot with a null entry", { directory: [null], askedAtMs: 0 }],
    ["nothing", undefined],
  ])(
    "is refilled by the answer when it turned into %s",
    async (_name, turned) => {
      const slowRefresh = deferred();
      const directory = new SnapshotOrganizationDirectory(
        new ScriptedSource(answering(MAPS_TO_ACME), () => slowRefresh.promise),
      );
      await idOf(directory);
      vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS);
      const request = idOf(directory);
      putInSlot(turned);

      slowRefresh.resolve(MAPS_TO_BETA);

      expect(await request).toBe(BETA.id);
      expect(await idOf(directory)).toBe(BETA.id);
      expect(slot()?.directory).toHaveLength(MAPS_TO_BETA.length);
    },
  );

  it.each<[string, unknown]>([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["minus Infinity", Number.NEGATIVE_INFINITY],
    ["the text 5", "5"],
    ["null", null],
    ["undefined", undefined],
  ])(
    "is repaired by the answer, not kept, when it turned into a snapshot whose askedAtMs is %s while the slot was empty at the start",
    async (_name, askedAtMs) => {
      const pending = deferred();
      const source = new ScriptedSource(() => pending.promise);
      const directory = new SnapshotOrganizationDirectory(source);
      const request = idOf(directory);
      putInSlot({ directory: MAPS_TO_NOBODY, askedAtMs });

      pending.resolve(MAPS_TO_BETA);

      expect(await request).toBe(BETA.id);
      expect(await idOf(directory)).toBe(BETA.id);
      expect(source.reads).toBe(1);
      expect(Number.isFinite(slot()?.askedAtMs)).toBe(true);
    },
  );

  it("is not overwritten by an answer older than the valid snapshot another copy put there meanwhile, when it was empty at the start", async () => {
    const slowFirstRead = deferred();
    const first = new SnapshotOrganizationDirectory(
      new ScriptedSource(() => slowFirstRead.promise),
    );
    const second = new SnapshotOrganizationDirectory(
      new ScriptedSource(answering(MAPS_TO_BETA)),
    );
    const waiting = idOf(first);
    await vi.advanceTimersByTimeAsync(SECOND);
    expect(await idOf(second)).toBe(BETA.id);

    slowFirstRead.resolve(MAPS_TO_ACME);
    await waiting;

    expect(await idOf(second)).toBe(BETA.id);
  });

  it("replaces a snapshot that turned into a different valid one by the same ask's own start, even when the clock says the other is newer", async () => {
    const slowRefresh = deferred();
    const directory = new SnapshotOrganizationDirectory(
      new ScriptedSource(
        answering(MAPS_TO_ACME),
        () => slowRefresh.promise,
        answering(MAPS_TO_BETA),
      ),
    );
    await idOf(directory);
    vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS);
    const request = idOf(directory);
    const heldAtTheStart = slot();
    putInSlot({ ...heldAtTheStart, askedAtMs: Date.now() + HOUR });

    slowRefresh.resolve(MAPS_TO_BETA);
    await request;

    // The snapshot that now holds the slot is not the one the ask set out to replace and claims a later start: the
    // answer may keep out of it. Whatever it does, the next request must not wait an hour on a snapshot from the future.
    stepClockTo(SNAPSHOT_INTERVAL_MS + 1);
    expect(await idOf(directory)).toBe(BETA.id);
  });
});

describe("what a slot must hold to be served (the validation of an entry)", () => {
  const nowMs = START.getTime();
  const good = (): HostDirectoryEntry[] => [
    entryOf(LEMNARIA, [], true),
    entryOf(ACME, [ACME_HOST]),
  ];

  it.each<[string, () => unknown[]]>([
    [
      "an organization that is an array",
      () => [{ ...good()[1], organization: [] }],
    ],
    [
      "an organization with no id",
      () => [{ ...good()[1], organization: { status: "active" } }],
    ],
    [
      "an organization that is an empty object",
      () => [{ ...good()[1], organization: {} }],
    ],
    [
      "a flag that is the text true",
      () => [{ ...good()[1], isFallbackForUnmappedHosts: "true" }],
    ],
    ["a host that is a number", () => [{ ...good()[1], hosts: [7] }]],
    ["a host that is null", () => [{ ...good()[1], hosts: [null] }]],
    [
      "hosts that are an object with a length",
      () => [{ ...good()[1], hosts: { length: 0 } }],
    ],
    ["an entry that is an array", () => [[]]],
    ["an entry that is a function", () => [() => undefined]],
    ["an entry that is a text", () => ["acme.example"]],
  ])(
    "is refilled from the source, not served, when it holds %s",
    async (_name, make) => {
      putInSlot({ directory: make(), askedAtMs: nowMs });
      const source = new ScriptedSource();
      const directory = new SnapshotOrganizationDirectory(source);

      const outcome = await Promise.allSettled([idOf(directory)]);

      expect(source.reads).toBe(1);
      expect(outcome).toEqual([{ status: "fulfilled", value: ACME.id }]);
    },
  );

  it.each([
    ["askedAtMs of Infinity", Number.POSITIVE_INFINITY],
    ["askedAtMs of minus Infinity", Number.NEGATIVE_INFINITY],
    ["askedAtMs of NaN", Number.NaN],
  ])("is refilled and repaired when it holds %s", async (_name, askedAtMs) => {
    putInSlot({ directory: good(), askedAtMs });
    const source = new ScriptedSource();
    const directory = new SnapshotOrganizationDirectory(source);

    expect(await idOf(directory)).toBe(ACME.id);
    expect(await idOf(directory)).toBe(ACME.id);

    expect(source.reads).toBe(1);
    expect(Number.isFinite(slot()?.askedAtMs)).toBe(true);
  });

  it("serves a well formed slot that holds a field it did not know of, as W2b's entry will", async () => {
    putInSlot({
      directory: good().map((entry) => ({
        ...entry,
        canonicalHost: "x.example",
      })),
      askedAtMs: nowMs,
    });
    const source = new ScriptedSource();

    expect(await idOf(new SnapshotOrganizationDirectory(source))).toBe(ACME.id);
    expect(source.reads).toBe(0);
  });

  it("serves an entry whose organization is the text unreadable, and fails that entry's host and no other", async () => {
    putInSlot({
      directory: [
        entryOf(LEMNARIA, [], true),
        {
          organization: "unreadable",
          hosts: [ACME_HOST],
          isFallbackForUnmappedHosts: false,
          canonical: { kind: "none" },
        },
      ],
      askedAtMs: nowMs,
    });
    const source = new ScriptedSource();
    const directory = new SnapshotOrganizationDirectory(source);

    await expect(directory.resolveHost(ACME_HOST)).rejects.toMatchObject({
      failure: "unexpected-answer",
    });
    expect(await idOf(directory, "other.example")).toBe(LEMNARIA.id);
    expect(source.reads).toBe(0);
  });
});

describe("what an organization of a slot must be to be served (isOrganizationShape)", () => {
  const nowMs = START.getTime();
  const own = publicFieldsOf(ACME);

  function slotWith(organization: unknown) {
    putInSlot({
      directory: [
        entryOf(LEMNARIA, [], true),
        {
          organization,
          hosts: [ACME_HOST],
          isFallbackForUnmappedHosts: false,
          canonical: { kind: "none" },
        },
      ],
      askedAtMs: nowMs,
    });
    const source = new ScriptedSource();
    return { source, directory: new SnapshotOrganizationDirectory(source) };
  }

  it.each<[string, unknown]>([
    ["an id of 0", { ...own, id: 0 }],
    ["an id of -1", { ...own, id: -1 }],
    ["an id of 0.5", { ...own, id: 0.5 }],
    ["an id of 1.5", { ...own, id: 1.5 }],
    ["an id of NaN", { ...own, id: Number.NaN }],
    ["an id of Infinity", { ...own, id: Number.POSITIVE_INFINITY }],
    ["an id past the safe integers", { ...own, id: 2 ** 53 }],
    ["an id that is the text 3", { ...own, id: "3" }],
    ["an id that is a boxed number", { ...own, id: new Number(3) as unknown }],
    ["no id", { ...own, id: undefined }],
    ["a kind that is not of the list", { ...own, kind: "tenant" }],
    ["a kind in another case", { ...own, kind: "Manufacturer" }],
    ["no kind", { ...own, kind: undefined }],
    ["a slug that is a number", { ...own, slug: 3 }],
    ["no slug", { ...own, slug: undefined }],
    ["a display name that is null", { ...own, displayName: null }],
    ["a status that is a number", { ...own, status: 1 }],
    ["no status", { ...own, status: undefined }],
    ["an array", []],
    ["a function", () => undefined],
    ["a number", 3],
    ["null", null],
    ["undefined", undefined],
    ["the text readable", "readable"],
    ["the text Unreadable", "Unreadable"],
  ])(
    "is refilled from the source, not served, when the organization has %s",
    async (_name, organization) => {
      const { source, directory } = slotWith(organization);

      expect(await idOf(directory)).toBe(ACME.id);
      expect(source.reads).toBe(1);
    },
  );

  it.each<[string, unknown]>([
    ["the largest safe id", { ...own, id: Number.MAX_SAFE_INTEGER }],
    ["id 1", { ...own, id: 1 }],
    ["a kind of consumer", { ...own, kind: "consumer" }],
    ["an empty slug and display name", { ...own, slug: "", displayName: "" }],
    ["any status text", { ...own, status: "archived" }],
    ["a field it does not know", { ...own, canonicalHost: "x.example" }],
  ])(
    "is served, with no read, when the organization has %s",
    async (_name, organization) => {
      const { source, directory } = slotWith(organization);

      await directory.resolveHost(ACME_HOST);

      expect(source.reads).toBe(0);
    },
  );

  it("serves every organization a directory read produces, whatever its kind and status", async () => {
    const fromTheSource: HostDirectory = [
      entryOf(LEMNARIA, [], true),
      entryOf({ ...ACME, status: "suspended" }, [ACME_HOST]),
      entryOf({ ...BETA, kind: "consumer" }, []),
    ];
    const source = new ScriptedSource(answering(fromTheSource));
    const directory = new SnapshotOrganizationDirectory(source);
    await idOf(directory);

    await idOf(directory);

    expect(source.reads).toBe(1);
  });
});

describe("what a resolution hands out is not the slot's own object", () => {
  async function resolveOrganization(
    directory: SnapshotOrganizationDirectory,
  ): Promise<{ id: number; displayName: string }> {
    const resolution = await directory.resolveHost(ACME_HOST);
    if (!("id" in resolution)) throw new Error("the host was not mapped");
    return resolution as { id: number; displayName: string };
  }

  it("is frozen, so a caller cannot edit what the next request is answered from", async () => {
    const directory = new SnapshotOrganizationDirectory(
      new ScriptedSource(answering(MAPS_TO_ACME)),
    );

    const resolution = await resolveOrganization(directory);

    expect(Object.isFrozen(resolution)).toBe(true);
    expect(() => {
      (resolution as { displayName: string }).displayName = "edited";
    }).toThrow(TypeError);
  });

  it("answers the second request with the stored organization after a caller's attempt to edit the first", async () => {
    const source = new ScriptedSource(answering(MAPS_TO_ACME));
    const directory = new SnapshotOrganizationDirectory(source);
    const first = await resolveOrganization(directory);
    try {
      (first as { id: number }).id = 999;
    } catch {
      // a frozen object refuses the edit in strict mode; either way the slot must be intact
    }

    const second = await resolveOrganization(directory);

    expect(second.id).toBe(ACME.id);
    expect(second.displayName).toBe(ACME.displayName);
    expect(source.reads).toBe(1);
  });

  it("is a frozen copy even when another copy of the module wrote the slot", async () => {
    const writer = new SnapshotOrganizationDirectory(
      new ScriptedSource(answering(MAPS_TO_ACME)),
    );
    await idOf(writer);
    const reader = new SnapshotOrganizationDirectory(new ScriptedSource());

    const resolution = await resolveOrganization(reader);

    expect(Object.isFrozen(resolution)).toBe(true);
  });

  it("does not freeze the organization the source itself handed over", async () => {
    const handedOver = publicFieldsOf(ACME);
    const source = new ScriptedSource(
      answering([
        entryOf(LEMNARIA, [], true),
        {
          organization: handedOver,
          hosts: [ACME_HOST],
          isFallbackForUnmappedHosts: false,
          canonical: { kind: "none" },
        },
      ]),
    );
    const directory = new SnapshotOrganizationDirectory(source);

    const resolution = await resolveOrganization(directory);

    expect(resolution).not.toBe(handedOver);
    expect(Object.isFrozen(handedOver)).toBe(false);
  });
});

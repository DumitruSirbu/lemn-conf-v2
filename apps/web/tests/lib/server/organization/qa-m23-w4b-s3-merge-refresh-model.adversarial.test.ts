import { UNMAPPED_HOST, isUnmappedHost } from "@lemnaria/persistence";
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

import type { HostLookupAdmission } from "@/lib/server/organization/host-miss-allowance";
import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  HOST_LOOKUP_DEADLINE_MS,
  SNAPSHOT_INTERVAL_MS,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { SnapshotSource } from "@/lib/server/organization/snapshot-organization-directory";

/**
 * M23 W4b-S3, adversarial pass: merges and refreshes, model-based. A database that changes while requests, one-host
 * reads and refreshes run, on a fake clock, against one or two directory instances sharing the slot. Two oracles. With
 * a clock that only runs: the bound the snapshot has always kept, an answer reflects a read of the database no older
 * than the interval at the moment the request was made, and as that read saw it. With a clock that also steps both ways
 * (where even HEAD's bound is only the wall clock's): the slot's own rule, no entry merged into a snapshot was read, in
 * true time, before the ask that made that snapshot began. Times in the model are true time: the fake clock less the
 * steps made on it.
 */

const SWEEP_SEED = 20_261_226;
const SWEEP_RUNS = 400;
const START_OF_TEST_TIME = new Date("2026-12-25T10:00:00Z");
const FALLBACK_ID = 2;
const ORGANIZATION_IDS = [3, 4, 5] as const;
const HOSTS = [
  "h1.sirbu.xyz",
  "h2.sirbu.xyz",
  "h3.sirbu.xyz",
  "h4.sirbu.xyz",
] as const;

type Status = "active" | "suspended";

interface Truth {
  /** Counts the changes of the database: a read says which state it saw, apart from the instant it was made. */
  readonly version: number;
  readonly statusOf: Readonly<Record<number, Status>>;
  readonly ownerOf: Readonly<Record<string, number | undefined>>;
}

const INITIAL_TRUTH: Truth = {
  version: 0,
  statusOf: { 3: "active", 4: "active", 5: "active" },
  ownerOf: { "h1.sirbu.xyz": 3, "h2.sirbu.xyz": 4 },
};

/** What a read leaves on every organization it returns, so an answer says which read it came from. */
interface Stamp {
  /** The ask that began the snapshot the read belongs to, or none for a one-host read. */
  readonly askedAtMs: number | undefined;
  readonly readAtMs: number;
  readonly version: number;
}

function organizationOf(
  id: number,
  status: Status,
  { askedAtMs, readAtMs, version }: Stamp,
): Organization {
  return {
    id: id as OrganizationId,
    slug: `org-${String(id)}`,
    kind: "manufacturer",
    displayName: `ask-${String(askedAtMs)}-read-${String(readAtMs)}-v${String(version)}`,
    status,
  } as Organization;
}

function entryOf(truth: Truth, id: number, stamp: Stamp): HostDirectoryEntry {
  return {
    organization: organizationOf(id, truth.statusOf[id] ?? "active", stamp),
    hosts: HOSTS.filter((host) => truth.ownerOf[host] === id),
    isFallbackForUnmappedHosts: false,
    canonical: { kind: "none" },
  };
}

function directoryOf(truth: Truth, stamp: Stamp): HostDirectory {
  const fallback: HostDirectoryEntry = {
    organization: organizationOf(FALLBACK_ID, "active", stamp),
    hosts: [],
    isFallbackForUnmappedHosts: true,
    canonical: { kind: "none" },
  };
  return [fallback, ...ORGANIZATION_IDS.map((id) => entryOf(truth, id, stamp))];
}

interface Latencies {
  readonly directoryStatementDelayMs: number;
  readonly directoryLandsAfterMs: number;
  readonly entryStatementDelayMs: number;
  readonly entryLandsAfterMs: number;
}

/** The database in true time: its state changes by mutation, and each read samples it at its statement instant. */
class ModelWorld implements SnapshotSource {
  truth: Truth = INITIAL_TRUTH;
  readonly history: Truth[] = [INITIAL_TRUTH];
  entryReads = 0;
  directoryReads = 0;
  private stepsMadeMs = 0;

  constructor(private readonly latencies: () => Latencies) {}

  /** True time: the fake clock less every step made on it, so a step moves what the code reads and nothing here. */
  trueNowMs(): number {
    return Date.now() - START_OF_TEST_TIME.getTime() - this.stepsMadeMs;
  }

  stepClock(ms: number): void {
    vi.setSystemTime(Date.now() + ms);
    this.stepsMadeMs += ms;
  }

  async advance(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
  }

  mutate(next: Omit<Truth, "version">): void {
    this.truth = { ...next, version: this.truth.version + 1 };
    this.history.push(this.truth);
  }

  truthOfVersion(version: number): Truth {
    return this.history[version] ?? INITIAL_TRUTH;
  }

  readHostDirectory(): Promise<HostDirectory> {
    this.directoryReads += 1;
    const askedAtMs = this.trueNowMs();
    const { directoryStatementDelayMs, directoryLandsAfterMs } =
      this.latencies();
    return this.sampleLater(
      directoryStatementDelayMs,
      directoryLandsAfterMs,
      (truth, readAtMs) =>
        directoryOf(truth, { askedAtMs, readAtMs, version: truth.version }),
    );
  }

  readHostEntry(host: string): Promise<HostDirectoryEntry | UnmappedHost> {
    this.entryReads += 1;
    const { entryStatementDelayMs, entryLandsAfterMs } = this.latencies();
    return this.sampleLater(
      entryStatementDelayMs,
      entryLandsAfterMs,
      (truth, readAtMs) => {
        const owner = truth.ownerOf[host];
        return owner === undefined
          ? UNMAPPED_HOST
          : entryOf(truth, owner, {
              askedAtMs: undefined,
              readAtMs,
              version: truth.version,
            });
      },
    );
  }

  resolveHost(): Promise<HostResolution> {
    return Promise.reject(new Error("the snapshot never asks for one host"));
  }

  listOrganizations(): Promise<readonly Organization[]> {
    return Promise.resolve([]);
  }

  private sampleLater<Answer>(
    statementDelayMs: number,
    landsAfterMs: number,
    sample: (truth: Truth, readAtMs: number) => Answer,
  ): Promise<Answer> {
    return new Promise((resolve) => {
      const sampleAndLand = (): void => {
        const answer = sample(this.truth, this.trueNowMs());
        const remaining = Math.max(0, landsAfterMs - statementDelayMs);
        if (remaining === 0) resolve(answer);
        else {
          setTimeout(() => {
            resolve(answer);
          }, remaining);
        }
      };
      if (statementDelayMs === 0) sampleAndLand();
      else setTimeout(sampleAndLand, statementDelayMs);
    });
  }
}

type Operation =
  | {
      readonly kind: "resolve";
      readonly host: string;
      readonly instance: 0 | 1;
      readonly admissionDelayMs: number;
      readonly isAdmitted: boolean;
    }
  | { readonly kind: "tick"; readonly ms: number }
  | { readonly kind: "step"; readonly ms: number }
  | {
      readonly kind: "assign";
      readonly host: string;
      readonly owner?: number | undefined;
    }
  | { readonly kind: "status"; readonly id: number; readonly status: Status };

interface Schedule {
  readonly latencies: readonly Latencies[];
  readonly operations: readonly Operation[];
}

const latenciesArbitrary: fc.Arbitrary<Latencies> = fc
  .record({
    directoryStatementDelayMs: fc.constantFrom(0, 0, 500),
    directoryLandsAfterMs: fc.constantFrom(0, 30, 800, 4_000, 6_000),
    entryStatementDelayMs: fc.constantFrom(0, 0, 200),
    entryLandsAfterMs: fc.constantFrom(0, 20, 600, 999, 1_000, 1_001, 1_500),
  })
  .map((latencies) => ({
    ...latencies,
    directoryLandsAfterMs: Math.max(
      latencies.directoryLandsAfterMs,
      latencies.directoryStatementDelayMs,
    ),
    entryLandsAfterMs: Math.max(
      latencies.entryLandsAfterMs,
      latencies.entryStatementDelayMs,
    ),
  }));

const operationArbitrary: fc.Arbitrary<Operation> = fc.oneof(
  {
    weight: 7,
    arbitrary: fc.record({
      kind: fc.constant("resolve" as const),
      host: fc.constantFrom(...HOSTS),
      instance: fc.constantFrom(0 as const, 1 as const),
      admissionDelayMs: fc.constantFrom(0, 0, 250),
      isAdmitted: fc.constantFrom(true, true, true, false),
    }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant("tick" as const),
      ms: fc.oneof(
        fc.constantFrom(0, 1, 29_999, 30_000, 30_001, 999, 1_000, 5_000),
        fc.integer({ min: 0, max: 40_000 }),
      ),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("assign" as const),
      host: fc.constantFrom(...HOSTS),
      owner: fc.constantFrom(undefined, 3, 4, 5),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("status" as const),
      id: fc.constantFrom(...ORGANIZATION_IDS),
      status: fc.constantFrom("active" as const, "suspended" as const),
    }),
  },
);

const stepArbitrary: fc.Arbitrary<Operation> = fc.record({
  kind: fc.constant("step" as const),
  ms: fc.oneof(
    fc.constantFrom(-30_000, -11_000, -1_000, -300, -100, -1, 1, 300, 25_000),
    fc.integer({ min: -2_000, max: 2_000 }),
  ),
});

const scheduleArbitrary: fc.Arbitrary<Schedule> = fc.record({
  latencies: fc.array(latenciesArbitrary, { minLength: 1, maxLength: 6 }),
  operations: fc.array(operationArbitrary, { minLength: 1, maxLength: 40 }),
});

/**
 * Races: short waits, so that a lookup, a refresh and a step land within one another, and steps that make the first
 * snapshot's `askedAtMs` a future one, which a refresh then replaces.
 */
const racingOperationArbitrary: fc.Arbitrary<Operation> = fc.oneof(
  { weight: 6, arbitrary: operationArbitrary },
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("tick" as const),
      ms: fc.constantFrom(0, 1, 50, 100, 250, 300, 700, 800, 950, 1_000, 1_001),
    }),
  },
  { weight: 3, arbitrary: stepArbitrary },
);

const steppedScheduleArbitrary: fc.Arbitrary<Schedule> = fc.record({
  latencies: fc.array(latenciesArbitrary, { minLength: 1, maxLength: 6 }),
  operations: fc.array(racingOperationArbitrary, {
    minLength: 4,
    maxLength: 30,
  }),
});

/**
 * The race the sweep above can hardly come upon by chance, with every timing in it drawn: a host that is new to the
 * snapshot is looked up; the database changes under the lookup (an organization is suspended or changes status, the
 * host is taken away or given to another); the clock steps; a refresh is asked; more requests follow.
 */
const raceScheduleArbitrary: fc.Arbitrary<Schedule> = fc
  .record({
    latencies: fc.array(latenciesArbitrary, { minLength: 1, maxLength: 3 }),
    firstLoadWaitMs: fc.constantFrom(0, 100, 500),
    ageOfFirstSnapshotMs: fc.oneof(
      fc.constantFrom(0, 1_000, 10_000, 29_000),
      fc.integer({ min: 0, max: 40_000 }),
    ),
    ownerAtLookup: fc.constantFrom(3, 4, 5),
    lookupInstance: fc.constantFrom(0 as const, 1 as const),
    waitBeforeChangeMs: fc.constantFrom(0, 1, 50, 300),
    organizationChanged: fc.constantFrom(3, 4, 5),
    statusAfter: fc.constantFrom("suspended" as const, "active" as const),
    hostAfter: fc.constantFrom(undefined, 3, 4, 5),
    stepMs: fc.oneof(
      fc.integer({ min: -45_000, max: -1 }),
      fc.constantFrom(0, 1_000, 25_000),
    ),
    waitBeforeRefreshMs: fc.constantFrom(0, 100, 300, 699, 700),
    refreshInstance: fc.constantFrom(0 as const, 1 as const),
    waitAfterRefreshMs: fc.constantFrom(0, 100, 150, 300, 1_000),
    laterMs: fc.constantFrom(0, 20_000, 29_000, 30_500),
  })
  .map((race): Schedule => {
    const ask = (host: string, instance: 0 | 1): Operation => ({
      kind: "resolve",
      host,
      instance,
      admissionDelayMs: 0,
      isAdmitted: true,
    });
    return {
      latencies: race.latencies,
      operations: [
        ask("h1.sirbu.xyz", 0),
        { kind: "tick", ms: race.firstLoadWaitMs },
        { kind: "tick", ms: race.ageOfFirstSnapshotMs },
        { kind: "assign", host: "h3.sirbu.xyz", owner: race.ownerAtLookup },
        ask("h3.sirbu.xyz", race.lookupInstance),
        { kind: "tick", ms: race.waitBeforeChangeMs },
        {
          kind: "status",
          id: race.organizationChanged,
          status: race.statusAfter,
        },
        { kind: "assign", host: "h3.sirbu.xyz", owner: race.hostAfter },
        { kind: "step", ms: race.stepMs },
        { kind: "tick", ms: race.waitBeforeRefreshMs },
        ask("h1.sirbu.xyz", race.refreshInstance),
        { kind: "tick", ms: race.waitAfterRefreshMs },
        ask("h3.sirbu.xyz", 0),
        { kind: "tick", ms: race.laterMs },
        ask("h1.sirbu.xyz", 1),
        ask("h2.sirbu.xyz", 0),
      ],
    };
  });

interface Answered {
  readonly host: string;
  readonly issuedAtMs: number;
  readonly settledAtMs: number;
  readonly outcome:
    | { readonly kind: "organization"; readonly organization: Organization }
    | { readonly kind: "unmapped" }
    | { readonly kind: "threw"; readonly failure: string };
}

function required<Value>(value: Value | undefined): Value {
  if (value === undefined) throw new Error("the schedule has no such member");
  return value;
}

function failureNameOf(failure: unknown): string {
  const { failure: kind, message } = failure as {
    failure?: string;
    message?: string;
  };
  return kind ?? message ?? "unknown";
}

function admissionOf(
  delayMs: number,
  isAdmitted: boolean,
): HostLookupAdmission {
  return {
    allowsLookup: () =>
      delayMs === 0
        ? Promise.resolve(isAdmitted)
        : new Promise((resolve) => {
            setTimeout(() => {
              resolve(isAdmitted);
            }, delayMs);
          }),
  };
}

function readOf(organization: Organization): Stamp {
  const [, askedAtMs = "", readAtMs = "", version = ""] =
    /^ask-(\d+|undefined)-read-(\d+)-v(\d+)$/.exec(organization.displayName) ??
    [];
  return {
    askedAtMs: askedAtMs === "undefined" ? undefined : Number(askedAtMs),
    readAtMs: Number(readAtMs),
    version: Number(version),
  };
}

/**
 * The slot's rule, in true time: every entry a one-host read put there was read after the ask that made the snapshot
 * (the fallback's entry always comes from that ask), and every other entry is of that ask alone.
 */
function slotViolations(): string[] {
  const slot = Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY) as
    | { directory: HostDirectory }
    | undefined;
  if (slot === undefined) return [];
  const stamps = slot.directory.flatMap(({ organization }) =>
    organization === "unreadable" ? [] : [readOf(organization)],
  );
  const baseAskedAtMs = stamps.find(
    (stamp) => stamp.askedAtMs !== undefined,
  )?.askedAtMs;
  return stamps.flatMap((stamp) => {
    if (stamp.askedAtMs === undefined) {
      return baseAskedAtMs !== undefined && stamp.readAtMs < baseAskedAtMs
        ? [
            `an entry read at ${String(stamp.readAtMs)} sits in a snapshot whose ask began at ${String(baseAskedAtMs)}`,
          ]
        : [];
    }
    return stamp.askedAtMs === baseAskedAtMs
      ? []
      : [
          `an entry of the ask at ${String(stamp.askedAtMs)} sits beside one of ${String(baseAskedAtMs)}`,
        ];
  });
}

function violationsOf(
  answered: Answered,
  world: ModelWorld,
  { isClockOnlyRunning }: { isClockOnlyRunning: boolean },
): string[] {
  const { host, issuedAtMs, outcome } = answered;
  const where = `${host} asked at ${String(issuedAtMs)} settled at ${String(answered.settledAtMs)}`;
  if (outcome.kind === "threw") {
    return outcome.failure === "unavailable"
      ? []
      : [`${where}: threw ${outcome.failure}`];
  }
  if (outcome.kind === "unmapped") return [];
  const { organization } = outcome;
  const { readAtMs, version } = readOf(organization);
  const truthThen = world.truthOfVersion(version);
  const problems: string[] = [];
  if (organization.id === (FALLBACK_ID as OrganizationId)) {
    problems.push(`${where}: answered by the fallback`);
  }
  if (truthThen.ownerOf[host] !== organization.id) {
    problems.push(
      `${where}: answered organization ${String(organization.id)}, which owned it at ${String(readAtMs)} as ${String(truthThen.ownerOf[host])}`,
    );
  }
  if (truthThen.statusOf[organization.id] !== organization.status) {
    problems.push(
      `${where}: status ${organization.status} was never the read's`,
    );
  }
  if (isClockOnlyRunning && issuedAtMs - readAtMs >= SNAPSHOT_INTERVAL_MS) {
    problems.push(
      `${where}: reflects a read ${String(issuedAtMs - readAtMs)} ms old, past the interval`,
    );
  }
  if (readAtMs > answered.settledAtMs) {
    problems.push(`${where}: reflects a read from the future`);
  }
  return problems;
}

async function runModel(schedule: Schedule): Promise<{
  world: ModelWorld;
  answers: Answered[];
  directories: SnapshotOrganizationDirectory[];
  slotProblems: string[];
}> {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  vi.clearAllTimers();
  vi.setSystemTime(START_OF_TEST_TIME);
  let calls = 0;
  const world = new ModelWorld(() => {
    const picked =
      schedule.latencies[calls % schedule.latencies.length] ??
      required(schedule.latencies[0]);
    calls += 1;
    return picked;
  });
  const directories = [
    new SnapshotOrganizationDirectory(world),
    new SnapshotOrganizationDirectory(world),
  ];
  const answers: Answered[] = [];
  const pending: Promise<void>[] = [];
  const slotProblems: string[] = [];
  for (const operation of schedule.operations) {
    if (operation.kind === "tick") {
      await advance(world, operation.ms);
    } else if (operation.kind === "step") {
      world.stepClock(operation.ms);
    } else if (operation.kind === "assign") {
      world.mutate({
        ...world.truth,
        ownerOf: { ...world.truth.ownerOf, [operation.host]: operation.owner },
      });
    } else if (operation.kind === "status") {
      world.mutate({
        ...world.truth,
        statusOf: { ...world.truth.statusOf, [operation.id]: operation.status },
      });
    } else {
      pending.push(
        issue(
          world,
          required(directories[operation.instance]),
          operation,
          answers,
        ),
      );
    }
    slotProblems.push(...slotViolations());
  }
  await advance(world, 30_000);
  await Promise.all(pending);
  slotProblems.push(...slotViolations());
  return { world, answers, directories, slotProblems };
}

async function advance(world: ModelWorld, ms: number): Promise<void> {
  await world.advance(ms);
}

function issue(
  world: ModelWorld,
  directory: SnapshotOrganizationDirectory,
  operation: Extract<Operation, { kind: "resolve" }>,
  answers: Answered[],
): Promise<void> {
  const issuedAtMs = world.trueNowMs();
  const settle = (outcome: Answered["outcome"]): void => {
    answers.push({
      host: operation.host,
      issuedAtMs,
      settledAtMs: world.trueNowMs(),
      outcome,
    });
  };
  return directory
    .resolveHost(
      operation.host,
      admissionOf(operation.admissionDelayMs, operation.isAdmitted),
    )
    .then(
      (answer) => {
        settle(
          isUnmappedHost(answer)
            ? { kind: "unmapped" }
            : { kind: "organization", organization: answer },
        );
      },
      (failure: unknown) => {
        settle({
          kind: "threw",
          failure: failureNameOf(failure),
        });
      },
    );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START_OF_TEST_TIME);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("over generated schedules of requests, changes in the database, slow reads and two instances", () => {
  it("every answer reflects its read's database, no read older than the interval at the request, and is never the fallback", async () => {
    await fc.assert(
      fc.asyncProperty(scheduleArbitrary, async (schedule) => {
        const { world, answers, slotProblems } = await runModel(schedule);

        expect(
          answers.flatMap((each) =>
            violationsOf(each, world, { isClockOnlyRunning: true }),
          ),
        ).toEqual([]);
        expect(slotProblems).toEqual([]);
      }),
      { seed: SWEEP_SEED, numRuns: SWEEP_RUNS },
    );
  }, 180_000);

  it("with a clock that steps both ways, every answer is of a read of the database as it was, never the fallback's, and no snapshot holds an entry read before its own ask", async () => {
    await fc.assert(
      fc.asyncProperty(steppedScheduleArbitrary, async (schedule) => {
        const { world, answers, slotProblems } = await runModel(schedule);

        expect(
          answers.flatMap((each) =>
            violationsOf(each, world, { isClockOnlyRunning: false }),
          ),
        ).toEqual([]);
        expect(slotProblems).toEqual([]);
      }),
      { seed: SWEEP_SEED + 3, numRuns: SWEEP_RUNS },
    );
  }, 180_000);

  it("in a race of a lookup, a change, a step of the clock and a refresh, no snapshot holds an entry read before its own ask, and every answer is of a read as it was", async () => {
    await fc.assert(
      fc.asyncProperty(raceScheduleArbitrary, async (schedule) => {
        const { world, answers, slotProblems } = await runModel(schedule);

        expect(
          answers.flatMap((each) =>
            violationsOf(each, world, { isClockOnlyRunning: false }),
          ),
        ).toEqual([]);
        expect(slotProblems).toEqual([]);
      }),
      { seed: SWEEP_SEED + 4, numRuns: 2_000 },
    );
  }, 180_000);

  it("leaves no lookup, no ask and no timer behind, a slot of well-formed entries, and no unread host a read was made for", async () => {
    await fc.assert(
      fc.asyncProperty(scheduleArbitrary, async (schedule) => {
        const { directories } = await runModel(schedule);
        const slot = Reflect.get(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY) as
          | {
              directory: HostDirectory;
              origin?: { origin?: unknown };
            }
          | undefined;

        for (const directory of directories) {
          expect(Reflect.get(directory, "pendingLookups")).toHaveProperty(
            "size",
            0,
          );
          expect(Reflect.get(directory, "pendingAsk")).toBeUndefined();
        }
        expect(vi.getTimerCount()).toBe(0);
        if (slot !== undefined) {
          const ids = slot.directory.flatMap(({ organization }) =>
            organization === "unreadable" ? [] : [organization.id],
          );
          const hosts = slot.directory.flatMap(({ hosts }) => [...hosts]);
          expect(new Set(ids).size).toBe(ids.length);
          expect(new Set(hosts).size).toBe(hosts.length);
          expect(
            slot.directory.filter((entry) => entry.isFallbackForUnmappedHosts),
          ).toHaveLength(1);
          expect(slot.origin?.origin).toBeUndefined();
        }
      }),
      { seed: SWEEP_SEED + 1, numRuns: SWEEP_RUNS },
    );
  }, 180_000);

  it("never reads one host twice at once, however many requests ask for it", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 40 }),
        fc.constantFrom(0, 20, 600, 1_500),
        async (requests, landsAfterMs) => {
          Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
          vi.clearAllTimers();
          const world = new ModelWorld(() => ({
            directoryStatementDelayMs: 0,
            directoryLandsAfterMs: 0,
            entryStatementDelayMs: 0,
            entryLandsAfterMs: landsAfterMs,
          }));
          vi.setSystemTime(START_OF_TEST_TIME);
          const directory = new SnapshotOrganizationDirectory(world);
          await directory.resolveHost("h1.sirbu.xyz");
          world.mutate({
            ...world.truth,
            ownerOf: { ...world.truth.ownerOf, "h3.sirbu.xyz": 5 },
          });

          const asking = Array.from({ length: requests }, () =>
            directory.resolveHost("h3.sirbu.xyz", admissionOf(0, true)),
          );
          await vi.advanceTimersByTimeAsync(HOST_LOOKUP_DEADLINE_MS + 1);
          await Promise.all(asking);

          expect(world.entryReads).toBe(1);
        },
      ),
      { seed: SWEEP_SEED + 2, numRuns: 60 },
    );
  });
});

describe("a clock that steps back while a lookup is in flight", () => {
  const oneSecondLookups = () => ({
    directoryStatementDelayMs: 0,
    directoryLandsAfterMs: 100,
    entryStatementDelayMs: 0,
    entryLandsAfterMs: 950,
  });

  /**
   * True time, in ms: 0 the first snapshot is asked; 10,000 organization 3 gets the new host h3, and a request for it
   * begins a one-host read that sees the organization active; 10,001 the organization is suspended and h3 is taken
   * away from it; the clock steps back
   * past the first snapshot's age; 10,700 a request for h1 asks the refresh, which sees it suspended and lands at 10,800;
   * 10,950 the one-host read lands.
   */
  async function playTheRace(stepMs: number) {
    const world = new ModelWorld(oneSecondLookups);
    const directory = new SnapshotOrganizationDirectory(world);
    const firstLoad = directory.resolveHost("h1.sirbu.xyz");
    await advance(world, 100);
    await firstLoad;
    await advance(world, 9_900);
    world.mutate({
      ...world.truth,
      ownerOf: { ...world.truth.ownerOf, "h3.sirbu.xyz": 3 },
    });
    const lookingUp = directory.resolveHost(
      "h3.sirbu.xyz",
      admissionOf(0, true),
    );
    await advance(world, 1);
    world.mutate({
      statusOf: { ...world.truth.statusOf, 3: "suspended" },
      ownerOf: { ...world.truth.ownerOf, "h3.sirbu.xyz": undefined },
    });
    world.stepClock(stepMs);
    await advance(world, 699);
    const refreshed = directory.resolveHost("h1.sirbu.xyz");
    await advance(world, 100);
    await refreshed;
    await advance(world, 150);
    await lookingUp;
    return { world, directory };
  }

  it("keeps serving the organization as suspended, as the refresh read it, for as long as that refresh lives: at 30.5 s after the suspension", async () => {
    const { world, directory } = await playTheRace(-11_000);
    expect(world.trueNowMs()).toBe(10_950);

    await advance(world, 40_500 - world.trueNowMs());

    expect(await directory.resolveHost("h1.sirbu.xyz")).toMatchObject({
      status: "suspended",
    });
    expect(slotViolations()).toEqual([]);
  });

  it("serves it as suspended at once after the lookup lands, whatever the step that makes the first snapshot stale", async () => {
    for (const step of [-10_701, -11_000, -20_000, -45_000]) {
      Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
      vi.setSystemTime(START_OF_TEST_TIME);
      const { directory } = await playTheRace(step);

      expect(
        await directory.resolveHost("h1.sirbu.xyz"),
        `after a step of ${String(step)} ms`,
      ).toMatchObject({ status: "suspended" });
    }
  });

  it("serves the answer the refresh gave, for the rest of the interval, when the clock steps forward instead", async () => {
    const { world, directory } = await playTheRace(25_000);

    await advance(world, 29_000);

    expect(slotViolations()).toEqual([]);
    expect(await directory.resolveHost("h1.sirbu.xyz")).toMatchObject({
      status: "suspended",
    });
  });
});

describe("a merge into a snapshot", () => {
  it("does not lengthen that snapshot's life: the interval still ends when the ask's own interval does", async () => {
    const world = new ModelWorld(() => ({
      directoryStatementDelayMs: 0,
      directoryLandsAfterMs: 0,
      entryStatementDelayMs: 0,
      entryLandsAfterMs: 0,
    }));
    const directory = new SnapshotOrganizationDirectory(world);
    await directory.resolveHost("h1.sirbu.xyz");
    await advance(world, 20_000);
    world.mutate({
      ...world.truth,
      ownerOf: { ...world.truth.ownerOf, "h3.sirbu.xyz": 5 },
    });
    await directory.resolveHost("h3.sirbu.xyz", admissionOf(0, true));
    expect(world.entryReads).toBe(1);

    await advance(world, SNAPSHOT_INTERVAL_MS - 20_000 + 1);
    world.mutate({
      ...world.truth,
      statusOf: { ...world.truth.statusOf, 3: "suspended" },
    });

    expect(await directory.resolveHost("h1.sirbu.xyz")).toMatchObject({
      status: "suspended",
    });
    expect(world.directoryReads).toBe(2);
  });
});

describe("two merges and then the refresh that set out to replace the snapshot they were made into", () => {
  it("is replaced by that refresh whatever the clock says, and is not asked for again at once", async () => {
    const world = new ModelWorld(() => ({
      directoryStatementDelayMs: 0,
      directoryLandsAfterMs: 500,
      entryStatementDelayMs: 0,
      entryLandsAfterMs: 400,
    }));
    const directory = new SnapshotOrganizationDirectory(world);
    const firstLoad = directory.resolveHost("h1.sirbu.xyz");
    await advance(world, 500);
    await firstLoad;
    await advance(world, 1_000);
    world.mutate({
      ...world.truth,
      ownerOf: {
        ...world.truth.ownerOf,
        "h3.sirbu.xyz": 5,
        "h4.sirbu.xyz": 4,
      },
    });
    const lookingUp = [
      directory.resolveHost("h3.sirbu.xyz", admissionOf(0, true)),
      directory.resolveHost("h4.sirbu.xyz", admissionOf(0, true)),
    ];
    await advance(world, 100);

    world.stepClock(-20_000);
    const refreshed = directory.resolveHost("h1.sirbu.xyz");
    await advance(world, 300);
    await Promise.all(lookingUp);
    await advance(world, 200);
    await refreshed;
    const readsBefore = world.directoryReads;
    await directory.resolveHost("h1.sirbu.xyz");

    expect(readsBefore).toBe(2);
    expect(world.directoryReads).toBe(readsBefore);
  });
});

describe("a lookup that lands after a refresh has already mapped its host", () => {
  it("answers by what the refresh made of the host, not by the older read it made itself", async () => {
    const world = new ModelWorld(() => ({
      directoryStatementDelayMs: 0,
      directoryLandsAfterMs: 200,
      entryStatementDelayMs: 0,
      entryLandsAfterMs: 950,
    }));
    const directory = new SnapshotOrganizationDirectory(world);
    const firstLoad = directory.resolveHost("h1.sirbu.xyz");
    await advance(world, 200);
    await firstLoad;
    await advance(world, 29_300);
    world.mutate({
      ...world.truth,
      ownerOf: { ...world.truth.ownerOf, "h3.sirbu.xyz": 5 },
    });
    const lookingUp = directory.resolveHost(
      "h3.sirbu.xyz",
      admissionOf(0, true),
    );
    await advance(world, 100);
    world.mutate({
      ...world.truth,
      ownerOf: { ...world.truth.ownerOf, "h3.sirbu.xyz": 4 },
    });
    await advance(world, 400);
    const refreshed = directory.resolveHost("h1.sirbu.xyz");
    await advance(world, 200);
    await refreshed;
    await advance(world, 300);

    expect(await lookingUp).toMatchObject({ id: 4 });
  });
});

describe("the model's own world", () => {
  it("answers a host a stale snapshot misses from a read made after the snapshot, and merges it for the next request", async () => {
    const world = new ModelWorld(() => ({
      directoryStatementDelayMs: 0,
      directoryLandsAfterMs: 0,
      entryStatementDelayMs: 0,
      entryLandsAfterMs: 0,
    }));
    const directory = new SnapshotOrganizationDirectory(world);
    await directory.resolveHost("h1.sirbu.xyz");
    await advance(world, 5_000);
    world.mutate({
      ...world.truth,
      ownerOf: { ...world.truth.ownerOf, "h3.sirbu.xyz": 5 },
    });

    const first = await directory.resolveHost(
      "h3.sirbu.xyz",
      admissionOf(0, true),
    );
    const second = await directory.resolveHost(
      "h3.sirbu.xyz",
      admissionOf(0, false),
    );

    expect(first).toMatchObject({
      id: 5,
      displayName: "ask-undefined-read-5000-v1",
    });
    expect(second).toEqual(first);
    expect(world.entryReads).toBe(1);
    expect(world.directoryReads).toBe(1);
  });
});

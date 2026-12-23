import {
  FakeOrganizationDirectory,
  FakePlatformRateLimitStore,
  FakeRateLimitStore,
  FakeRateLimitTables,
  type FakeOrganization,
  type OrganizationId,
  type RateLimitStore,
} from "@lemnaria/persistence";
import { describe, expect, it, vi } from "vitest";

import {
  pruneEveryOrganization,
  prunePlatformCounters,
  type OrganizationPruneLine,
  type PlatformPruneLine,
} from "@/lib/server/rate-limit/prune-rate-limits";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import { ACME, BETA, LEMNARIA } from "../organization/directory-for-tests";

// W3-5 offline, on fakes: the night's platform step removes the platform counter's expired windows with the
// organizations' cutoffs, after them, and each side is pruned whatever the other does.
const NOW = new Date("2026-10-09T03:30:00.000Z");
const HOUR_MS = 3_600_000;
const EXPIRED_HOURS_AGO = [40, 26, 3];
const KEPT_HOURS_AGO = [0.5, 0];
const STEP_COUNT = 25;

let keyCounter = 0;
function newKey(): string {
  keyCounter += 1;
  return keyCounter.toString(16).padStart(64, "0");
}

async function plantEndedHoursAgo(
  store: RateLimitStore,
  hoursAgo: number,
): Promise<void> {
  const window = utcWindowOf(new Date(NOW.getTime() - hoursAgo * HOUR_MS), 60);
  await store.recordHits([{ key: newKey(), window }]);
}

async function plantTheNight(store: RateLimitStore): Promise<void> {
  for (const hoursAgo of [...EXPIRED_HOURS_AGO, ...KEPT_HOURS_AGO]) {
    await plantEndedHoursAgo(store, hoursAgo);
  }
}

async function windowsOf(store: RateLimitStore, hoursAgo: number) {
  const window = utcWindowOf(new Date(NOW.getTime() - hoursAgo * HOUR_MS), 60);
  return (await store.totalsOfWindow(window, 0)).buckets;
}

function platformRequestOver(store: Pick<RateLimitStore, "pruneExpired">) {
  const lines: PlatformPruneLine[] = [];
  return {
    request: {
      store,
      instant: NOW,
      report: (line: PlatformPruneLine) => lines.push(line),
    },
    lines,
  };
}

describe("prunePlatformCounters", () => {
  it("removes every window that ended an hour ago or more and no window that ended less than an hour ago", async () => {
    const store = new FakePlatformRateLimitStore();
    await plantTheNight(store);
    const { request, lines } = platformRequestOver(store);

    const outcome = await prunePlatformCounters(request);

    expect(outcome).toEqual({
      status: "pruned",
      removedAtLeast: EXPIRED_HOURS_AGO.length,
    });
    for (const hoursAgo of EXPIRED_HOURS_AGO) {
      expect(await windowsOf(store, hoursAgo)).toBe(0);
    }
    expect(await windowsOf(store, 0)).toBe(KEPT_HOURS_AGO.length);
    expect(lines).toEqual([]);
  });

  it("removes a window that ended at exactly the newest cutoff, and keeps one that ended a millisecond after it", async () => {
    const store = new FakePlatformRateLimitStore();
    const atTheCutoff = {
      startsAt: new Date(NOW.getTime() - 2 * HOUR_MS),
      endsAt: new Date(NOW.getTime() - HOUR_MS),
    };
    const justAfter = {
      startsAt: new Date(NOW.getTime() - 2 * HOUR_MS + 1),
      endsAt: new Date(NOW.getTime() - HOUR_MS + 1),
    };
    await store.recordHits([
      { key: newKey(), window: atTheCutoff },
      { key: newKey(), window: justAfter },
    ]);

    const outcome = await prunePlatformCounters(
      platformRequestOver(store).request,
    );

    expect(outcome).toEqual({ status: "pruned", removedAtLeast: 1 });
    expect((await store.totalsOfWindow(atTheCutoff, 0)).buckets).toBe(0);
    expect((await store.totalsOfWindow(justAfter, 0)).buckets).toBe(1);
  });

  it("takes one step for each of the organizations' own cutoffs, the oldest first", async () => {
    const asked: Date[] = [];
    const store = {
      pruneExpired: (cutoff: Date) => {
        asked.push(cutoff);
        return Promise.resolve(0);
      },
    };

    await prunePlatformCounters(platformRequestOver(store).request);

    expect(asked).toHaveLength(STEP_COUNT);
    expect(asked[0]).toEqual(new Date(NOW.getTime() - 25 * HOUR_MS));
    expect(asked.at(-1)).toEqual(new Date(NOW.getTime() - HOUR_MS));
    expect(asked).toEqual([...asked].sort((a, b) => a.getTime() - b.getTime()));
  });

  it("ends the run at a failed step with one line naming its place, and what the earlier steps removed stands", async () => {
    const store = new FakePlatformRateLimitStore();
    await plantTheNight(store);
    const real = store.pruneExpired.bind(store);
    let calls = 0;
    vi.spyOn(store, "pruneExpired").mockImplementation((cutoff) => {
      calls += 1;
      return calls === 4
        ? Promise.reject(new Error("PLATFORM-MARKER-2204"))
        : real(cutoff);
    });
    const { request, lines } = platformRequestOver(store);

    const outcome = await prunePlatformCounters(request);

    expect(calls).toBe(4);
    expect(outcome.status).toBe("failed");
    expect(lines).toEqual([
      {
        event: "platform-rate-limit-prune-failed",
        step: 4,
        stepCount: STEP_COUNT,
        removedAtLeast: outcome.removedAtLeast,
      },
    ]);
    expect(JSON.stringify(lines)).not.toMatch(/MARKER|organization/i);
  });
});

const CONSUMER = {
  id: 1 as OrganizationId,
  slug: "platform",
  kind: "consumer",
  displayName: "platform",
  status: "active",
  isFallbackForUnmappedHosts: false,
} satisfies FakeOrganization;

function directoryOf(organizations: readonly FakeOrganization[]) {
  return new FakeOrganizationDirectory({ organizations, domains: [] });
}

async function nightOf(options: {
  readonly organizations: readonly FakeOrganization[];
  readonly platform: FakePlatformRateLimitStore | undefined;
}) {
  const tables = new FakeRateLimitTables();
  const stores = new Map<OrganizationId, FakeRateLimitStore>(
    options.organizations.map(({ id }) => [
      id,
      new FakeRateLimitStore(id, tables),
    ]),
  );
  for (const [, store] of stores) await plantTheNight(store);
  if (options.platform !== undefined) await plantTheNight(options.platform);
  const organizationLines: OrganizationPruneLine[] = [];
  const platformLines: PlatformPruneLine[] = [];
  const order: string[] = [];
  const run = () =>
    pruneEveryOrganization({
      directory: directoryOf(options.organizations),
      storeOf: (organization) => {
        const store = stores.get(organization);
        if (store === undefined) throw new Error("no store");
        return {
          pruneExpired: (cutoff) => {
            order.push(`organization ${String(organization)}`);
            return store.pruneExpired(cutoff);
          },
          totalsOfWindow: (window, figure) =>
            store.totalsOfWindow(window, figure),
        };
      },
      instant: NOW,
      report: (line) => organizationLines.push(line),
      ...(options.platform === undefined
        ? {}
        : {
            platform: {
              store: {
                pruneExpired: (cutoff: Date) => {
                  order.push("platform");
                  return (
                    options.platform?.pruneExpired(cutoff) ?? Promise.resolve(0)
                  );
                },
              },
              report: (line: PlatformPruneLine) => platformLines.push(line),
            },
          }),
    });
  return { run, stores, organizationLines, platformLines, order };
}

function storeOfOrganization(
  night: Awaited<ReturnType<typeof nightOf>>,
  organization: OrganizationId,
): FakeRateLimitStore {
  const store = night.stores.get(organization);
  if (store === undefined) throw new Error("no store in the night");
  return store;
}

/** Tells `onRemoved` how many rows each of the store's prune steps removed, the step itself running as it did. */
function countRemovals(
  store: Pick<RateLimitStore, "pruneExpired">,
  onRemoved: (removed: number) => void,
): void {
  const real = store.pruneExpired.bind(store);
  vi.spyOn(store, "pruneExpired").mockImplementation(async (cutoff) => {
    const removed = await real(cutoff);
    onRemoved(removed);
    return removed;
  });
}

describe("pruneEveryOrganization with a platform step (D10)", () => {
  it("prunes each organization's expired rows and the platform's own, each by its own step", async () => {
    const platform = new FakePlatformRateLimitStore();
    const night = await nightOf({ organizations: [LEMNARIA, ACME], platform });

    const outcome = await night.run();

    expect(outcome.status).toBe("pruned");
    expect(outcome.platform).toEqual({
      status: "pruned",
      removedAtLeast: EXPIRED_HOURS_AGO.length,
    });
    expect(outcome.removedAtLeast).toBe(EXPIRED_HOURS_AGO.length * 3);
    for (const [, store] of night.stores) {
      for (const hoursAgo of EXPIRED_HOURS_AGO) {
        expect(await windowsOf(store, hoursAgo)).toBe(0);
      }
      expect(await windowsOf(store, 0)).toBe(KEPT_HOURS_AGO.length);
    }
    expect(await windowsOf(platform, 0)).toBe(KEPT_HOURS_AGO.length);
  });

  it("removes a platform row and an organization's row, both expired, each only by its own step", async () => {
    const platform = new FakePlatformRateLimitStore();
    const night = await nightOf({ organizations: [LEMNARIA], platform });
    const own = storeOfOrganization(night, LEMNARIA.id);
    const removedBy = { organization: 0, platform: 0 };
    countRemovals(own, (removed) => (removedBy.organization += removed));
    countRemovals(platform, (removed) => (removedBy.platform += removed));

    await night.run();

    expect(removedBy).toEqual({
      organization: EXPIRED_HOURS_AGO.length,
      platform: EXPIRED_HOURS_AGO.length,
    });
  });

  it("runs the platform step after every organization's steps", async () => {
    const night = await nightOf({
      organizations: [LEMNARIA, ACME],
      platform: new FakePlatformRateLimitStore(),
    });

    await night.run();

    const lastOrganization = night.order
      .map((step) => step.startsWith("organization"))
      .lastIndexOf(true);
    const firstPlatform = night.order.indexOf("platform");
    expect(firstPlatform).toBeGreaterThan(lastOrganization);
    expect(night.order.filter((step) => step === "platform")).toHaveLength(
      STEP_COUNT,
    );
  });

  it("still prunes every organization when the platform step fails, and the night fails with the platform's own line", async () => {
    const platform = new FakePlatformRateLimitStore();
    const night = await nightOf({
      organizations: [LEMNARIA, ACME, BETA],
      platform,
    });
    vi.spyOn(platform, "pruneExpired").mockRejectedValue(new Error("down"));

    const outcome = await night.run();

    expect(outcome.status).toBe("failed");
    expect(outcome.platform?.status).toBe("failed");
    expect(outcome.organizations.map(({ status }) => status)).toEqual([
      "pruned",
      "pruned",
      "pruned",
    ]);
    for (const [, store] of night.stores) {
      expect(await windowsOf(store, 40)).toBe(0);
    }
    expect(night.platformLines).toHaveLength(1);
    expect(night.organizationLines).toEqual([]);
  });

  it("still prunes the platform when an organization's step fails, the night failing for it", async () => {
    const platform = new FakePlatformRateLimitStore();
    const night = await nightOf({ organizations: [LEMNARIA, ACME], platform });
    vi.spyOn(
      storeOfOrganization(night, ACME.id),
      "pruneExpired",
    ).mockRejectedValue(new Error("down"));

    const outcome = await night.run();

    expect(outcome.status).toBe("failed");
    expect(outcome.platform).toEqual({
      status: "pruned",
      removedAtLeast: EXPIRED_HOURS_AGO.length,
    });
    expect(await windowsOf(platform, 40)).toBe(0);
  });

  it("prunes the platform on a night that lists no organization, which still fails", async () => {
    const platform = new FakePlatformRateLimitStore();
    const night = await nightOf({ organizations: [], platform });

    const outcome = await night.run();

    expect(outcome.status).toBe("failed");
    expect(outcome.platform?.status).toBe("pruned");
    expect(await windowsOf(platform, 40)).toBe(0);
  });

  it("answers a platform store that throws at once as a failed platform step and nothing more", async () => {
    const outcome = await pruneEveryOrganization({
      directory: directoryOf([LEMNARIA, CONSUMER]),
      storeOf: () => ({
        pruneExpired: () => Promise.resolve(0),
        totalsOfWindow: () =>
          Promise.resolve({ buckets: 0, aboveFigure: 0, largestCount: 0 }),
      }),
      instant: NOW,
      report: () => undefined,
      platform: {
        store: {
          pruneExpired: () => {
            throw new Error("at once");
          },
        },
        report: () => {
          throw new Error("the line cannot be written");
        },
      },
    });

    expect(outcome.status).toBe("failed");
    expect(outcome.platform).toEqual({ status: "failed", removedAtLeast: 0 });
  });

  it("answers no platform member and runs no platform step when no platform counter is handed in", async () => {
    const night = await nightOf({
      organizations: [LEMNARIA],
      platform: undefined,
    });

    const outcome = await night.run();

    expect(outcome.status).toBe("pruned");
    expect("platform" in outcome).toBe(false);
  });
});

import {
  EVERY,
  FakeOrganizationDirectory,
  FakeRateLimitStore,
  FakeRateLimitTables,
} from "@lemnaria/persistence";
import type {
  FakeOrganization,
  OrganizationDirectory,
  OrganizationId,
  RateLimitStore,
} from "@lemnaria/persistence";
import { describe, expect, it, vi } from "vitest";

import {
  pruneEveryOrganization,
  type OrganizationPruneLine,
  type PruneEveryOrganizationRequest,
} from "@/lib/server/rate-limit/prune-rate-limits";
import { QUIET_PLATFORM_PRUNE_TARGET } from "../../../support/quiet-platform-prune-target";
import { QUIET_SIGNUP_PRUNE_TARGET } from "../../../support/quiet-signup-prune-target";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import { chisinauDayOf } from "@/lib/server/rate-limit/chisinau-day";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import {
  ACME,
  BETA,
  LEMNARIA,
  SUSPENDED,
} from "../organization/directory-for-tests";

/**
 * M18 W1b T-4 on the fakes: one night prunes every organization the directory lists, whatever its kind or status, each
 * under its own store; one organization's failure leaves the others done and fails the night; a night that lists
 * nobody has done nothing and fails. The per-organization unit is `prune-rate-limits.test.ts`'s.
 */
const NOW = new Date("2026-10-09T03:30:00.000Z");
const HOUR_MS = 3_600_000;
const HOURS_AGO_OF_EXPIRED_WINDOWS = [40, 26, 3];
const HOURS_AGO_OF_KEPT_WINDOWS = [0.5, 0];
const CONSUMER = {
  id: 1 as OrganizationId,
  slug: "platform",
  kind: "consumer",
  displayName: "platform",
  status: "active",
  isFallbackForUnmappedHosts: false,
} satisfies FakeOrganization;
const EVERY_ORGANIZATION = [CONSUMER, LEMNARIA, ACME, BETA, SUSPENDED];

let keyCounter = 0;
function newKey(): string {
  keyCounter += 1;
  return keyCounter.toString(16).padStart(64, "0");
}

/** A directory of these organizations, whose listing a test can read back. */
function directoryOf(organizations: readonly FakeOrganization[]) {
  const inner = new FakeOrganizationDirectory({ organizations, domains: [] });
  const list = vi.fn((filter: Parameters<typeof inner.listOrganizations>[0]) =>
    inner.listOrganizations(filter),
  );
  return {
    list,
    directory: {
      resolveHost: (host: string) => inner.resolveHost(host),
      listOrganizations: list,
    } satisfies OrganizationDirectory,
  };
}

/** One database, one store per organization over it, with a few windows planted in each. */
async function plantedWorld(organizations: readonly FakeOrganization[]) {
  const tables = new FakeRateLimitTables();
  const stores = new Map<OrganizationId, RateLimitStore>(
    organizations.map(({ id }) => [id, new FakeRateLimitStore(id, tables)]),
  );
  for (const [, store] of stores) {
    for (const hoursAgo of [
      ...HOURS_AGO_OF_EXPIRED_WINDOWS,
      ...HOURS_AGO_OF_KEPT_WINDOWS,
    ]) {
      const window = utcWindowOf(
        new Date(NOW.getTime() - hoursAgo * HOUR_MS),
        60,
      );
      await store.recordHits([{ key: newKey(), window }]);
    }
  }
  return { tables, stores };
}

function storeOf(
  world: Awaited<ReturnType<typeof plantedWorld>>,
  organization: OrganizationId,
): RateLimitStore {
  const store = world.stores.get(organization);
  if (store === undefined) throw new Error("no store in the world");
  return store;
}

function rowsOf(tables: FakeRateLimitTables, organization: OrganizationId) {
  return [...tables.windowsByIdentity.values()].filter(
    ({ organizationId }) => organizationId === organization,
  ).length;
}

function runOf(
  world: Awaited<ReturnType<typeof plantedWorld>>,
  directory: Pick<OrganizationDirectory, "listOrganizations">,
  overrides: Partial<PruneEveryOrganizationRequest> = {},
) {
  const lines: OrganizationPruneLine[] = [];
  const run = () =>
    pruneEveryOrganization({
      directory,
      storeOf: (organization) => {
        const store = world.stores.get(organization);
        if (store === undefined) throw new Error("no store");
        return store;
      },
      instant: NOW,
      report: (line) => lines.push(line),
      platform: QUIET_PLATFORM_PRUNE_TARGET,
      signUps: QUIET_SIGNUP_PRUNE_TARGET,
      ...overrides,
    });
  return { run, lines };
}

describe("pruneEveryOrganization: every organization, under its own store (T-4)", () => {
  it("asks for every organization by name, both dimensions EVERY, never for a subset", async () => {
    const world = await plantedWorld(EVERY_ORGANIZATION);
    const { directory, list } = directoryOf(EVERY_ORGANIZATION);

    await runOf(world, directory).run();

    expect(list).toHaveBeenCalledExactlyOnceWith({
      kinds: EVERY,
      statuses: EVERY,
    });
  });

  it("deletes exactly every organization's expired rows and no unexpired row, whatever its kind or status", async () => {
    const world = await plantedWorld(EVERY_ORGANIZATION);
    const { directory } = directoryOf(EVERY_ORGANIZATION);
    const expected = HOURS_AGO_OF_EXPIRED_WINDOWS.length;
    const kept = HOURS_AGO_OF_KEPT_WINDOWS.length;
    for (const { id } of EVERY_ORGANIZATION) {
      expect(rowsOf(world.tables, id)).toBe(expected + kept);
    }

    const outcome = await runOf(world, directory).run();

    for (const { id } of EVERY_ORGANIZATION) {
      expect(rowsOf(world.tables, id)).toBe(kept);
    }
    expect(outcome.status).toBe("pruned");
    expect(outcome.removedAtLeast).toBe(expected * EVERY_ORGANIZATION.length);
    expect(outcome.organizations).toEqual(
      EVERY_ORGANIZATION.map(({ id }) => ({
        organizationId: id,
        status: "pruned",
        removedAtLeast: expected,
      })),
    );
  });

  it("prunes an organization under its own store alone, so another organization's store is never asked", async () => {
    const world = await plantedWorld([ACME, BETA]);
    const prunedBy = vi.spyOn(storeOf(world, BETA.id), "pruneExpired");
    const { directory } = directoryOf([ACME]);

    await runOf(world, directory).run();

    expect(prunedBy).not.toHaveBeenCalled();
    expect(rowsOf(world.tables, BETA.id)).toBe(
      HOURS_AGO_OF_EXPIRED_WINDOWS.length + HOURS_AGO_OF_KEPT_WINDOWS.length,
    );
  });

  it("tags each of an organization's lines with its id: a day's totals are written for the organization that holds the day", async () => {
    const world = await plantedWorld([ACME, BETA]);
    const endedDay = chisinauDayOf(new Date("2026-10-07T12:00:00Z"));
    await world.stores
      .get(ACME.id)
      ?.recordHits([{ key: newKey(), window: endedDay }]);
    const { directory } = directoryOf([ACME, BETA]);
    const { run, lines } = runOf(world, directory);

    await run();

    expect(lines).toEqual([
      {
        event: "rate-limit-day-totals",
        organizationId: ACME.id,
        date: "2026-10-07",
        buckets: 1,
        aboveFigure: 0,
        largestCount: 1,
      },
    ]);
  });
});

describe("pruneEveryOrganization: one organization's failure (T-4)", () => {
  it("leaves the other organizations done and answers failed", async () => {
    const world = await plantedWorld([LEMNARIA, ACME, BETA]);
    const { directory } = directoryOf([LEMNARIA, ACME, BETA]);
    vi.spyOn(storeOf(world, ACME.id), "pruneExpired").mockRejectedValue(
      new Error("the store is down"),
    );
    const { run, lines } = runOf(world, directory);

    const outcome = await run();

    expect(outcome.status).toBe("failed");
    const kept = HOURS_AGO_OF_KEPT_WINDOWS.length;
    expect(rowsOf(world.tables, LEMNARIA.id)).toBe(kept);
    expect(rowsOf(world.tables, BETA.id)).toBe(kept);
    expect(rowsOf(world.tables, ACME.id)).toBe(
      HOURS_AGO_OF_EXPIRED_WINDOWS.length + kept,
    );
    expect(
      outcome.organizations.map(({ organizationId, status }) => [
        organizationId,
        status,
      ]),
    ).toEqual([
      [LEMNARIA.id, "pruned"],
      [ACME.id, "failed"],
      [BETA.id, "pruned"],
    ]);
    expect(lines).toContainEqual({
      event: "rate-limit-prune-failed",
      organizationId: ACME.id,
      step: 3,
      stepCount: 27,
      removedAtLeast: 0,
    });
  });

  it("fails that organization alone when its store cannot be made, and prunes the rest", async () => {
    const world = await plantedWorld([LEMNARIA, BETA]);
    const { directory } = directoryOf([LEMNARIA, ACME, BETA]);

    const outcome = await runOf(world, directory).run();

    expect(outcome.status).toBe("failed");
    expect(
      outcome.organizations.map(({ organizationId, status }) => [
        organizationId,
        status,
      ]),
    ).toEqual([
      [LEMNARIA.id, "pruned"],
      [ACME.id, "failed"],
      [BETA.id, "pruned"],
    ]);
  });
});

describe("pruneEveryOrganization: a night with nobody to prune (T-4)", () => {
  it("answers failed, not pruned, when no organization is listed, and says so in one line", async () => {
    const world = await plantedWorld([ACME]);
    const { directory } = directoryOf([]);
    const { run, lines } = runOf(world, directory);

    const outcome = await run();

    expect(outcome).toEqual({
      status: "failed",
      removedAtLeast: 0,
      organizations: [],
      platform: { status: "pruned", removedAtLeast: 0 },
      signUps: { status: "pruned", removedAtLeast: 0 },
    });
    expect(lines).toEqual([
      {
        event: "rate-limit-prune-organizations-unavailable",
        organizationId: UNRESOLVED_ORGANIZATION,
        cause: "none-listed",
      },
    ]);
    expect(rowsOf(world.tables, ACME.id)).toBe(
      HOURS_AGO_OF_EXPIRED_WINDOWS.length + HOURS_AGO_OF_KEPT_WINDOWS.length,
    );
  });

  it("answers failed, not an exception, when the directory cannot list, and says so in one line", async () => {
    const world = await plantedWorld([ACME]);
    const { run, lines } = runOf(world, {
      listOrganizations: () =>
        Promise.reject(new Error("the directory is down")),
    });

    const outcome = await run();

    expect(outcome).toEqual({
      status: "failed",
      removedAtLeast: 0,
      organizations: [],
      platform: { status: "pruned", removedAtLeast: 0 },
      signUps: { status: "pruned", removedAtLeast: 0 },
    });
    expect(lines).toEqual([
      {
        event: "rate-limit-prune-organizations-unavailable",
        organizationId: UNRESOLVED_ORGANIZATION,
        cause: "list-failed",
      },
    ]);
  });

  it("answers failed when the directory fails by throwing at once, before it returns a promise", async () => {
    const world = await plantedWorld([ACME]);
    const { run } = runOf(world, {
      listOrganizations: () => {
        throw new Error("no connection string");
      },
    });

    expect((await run()).status).toBe("failed");
  });
});

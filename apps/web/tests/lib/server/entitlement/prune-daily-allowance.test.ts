import {
  EVERY,
  FakeDailyAllowanceStore,
  FakeDailyAllowanceTables,
  OrganizationDirectoryError,
} from "@lemnaria/persistence";
import type { OrganizationId } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DAILY_ALLOWANCE_RETENTION_DAYS,
  firstKeptDayOf,
  pruneDailyAllowance,
} from "@/lib/server/entitlement/prune-daily-allowance";
import type {
  DailyAllowancePruneLine,
  PruneDailyAllowanceRequest,
} from "@/lib/server/entitlement/prune-daily-allowance";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";

import {
  directoryHolding,
  LEMNARIA,
  PLATFORM,
  SECOND_CONSUMER,
  SUSPENDED_CONSUMER,
} from "./directory-of-consumers-for-tests";

/**
 * M21 W3-9 on the fakes: one night prunes the usage rows of every consumer organization, whatever its status, each
 * under its own store, and no manufacturer is ever given a store; one organization's failure leaves the others pruned
 * and fails the night; a night that lists nobody has done nothing and fails.
 */
const NOW = new Date("2026-10-09T03:50:00.000Z");
const FIRST_KEPT_DAY = "2026-09-04";
const DAY_BEFORE_FIRST_KEPT = "2026-09-03";
const FIGURE = 5;
const ACCOUNT = "a".repeat(21);
const SEED = 20_261_225;

async function planted(
  tables: FakeDailyAllowanceTables,
  organization: OrganizationId,
  days: readonly string[],
): Promise<void> {
  const store = new FakeDailyAllowanceStore(organization, tables);
  for (const day of days) {
    await store.spendOne({ accountId: ACCOUNT, day, figure: FIGURE });
  }
}

function daysOf(
  tables: FakeDailyAllowanceTables,
  organization: OrganizationId,
): string[] {
  return [...tables.rowsByKey.values()]
    .filter(({ organizationId }) => organizationId === organization)
    .map(({ day }) => day)
    .sort();
}

function nightOf(
  held: Parameters<typeof directoryHolding>[0],
  tables = new FakeDailyAllowanceTables(),
  overrides: Partial<PruneDailyAllowanceRequest> = {},
) {
  const { directory, listOrganizations } = directoryHolding(held);
  const lines: DailyAllowancePruneLine[] = [];
  const storesMade: OrganizationId[] = [];
  const run = () =>
    pruneDailyAllowance({
      directory,
      storeOf: (organization) => {
        storesMade.push(organization);
        return new FakeDailyAllowanceStore(organization, tables);
      },
      instant: NOW,
      report: (line) => lines.push(line),
      ...overrides,
    });
  return { run, lines, storesMade, listOrganizations, tables };
}

describe("pruneDailyAllowance: which organizations it prunes", () => {
  it("asks the directory once, for consumer organizations of every status, by name", async () => {
    const night = nightOf([PLATFORM, LEMNARIA]);

    await night.run();

    expect(night.listOrganizations).toHaveBeenCalledExactlyOnceWith({
      kinds: ["consumer"],
      statuses: EVERY,
    });
  });

  it("never hands a manufacturer to storeOf: Lemnaria's organization gets no transaction", async () => {
    const night = nightOf([PLATFORM, LEMNARIA, SECOND_CONSUMER]);

    await night.run();

    expect(night.storesMade).toEqual([PLATFORM.id, SECOND_CONSUMER.id]);
    expect(night.storesMade).not.toContain(LEMNARIA.id);
  });

  it("leaves a manufacturer's rows alone even when it holds old ones", async () => {
    const night = nightOf([PLATFORM, LEMNARIA]);
    await planted(night.tables, LEMNARIA.id, [DAY_BEFORE_FIRST_KEPT]);
    await planted(night.tables, PLATFORM.id, [DAY_BEFORE_FIRST_KEPT]);

    await night.run();

    expect(daysOf(night.tables, LEMNARIA.id)).toEqual([DAY_BEFORE_FIRST_KEPT]);
    expect(daysOf(night.tables, PLATFORM.id)).toEqual([]);
  });

  it("prunes a suspended consumer too, since its rows still age", async () => {
    const night = nightOf([PLATFORM, SUSPENDED_CONSUMER]);
    await planted(night.tables, SUSPENDED_CONSUMER.id, [DAY_BEFORE_FIRST_KEPT]);

    const outcome = await night.run();

    expect(daysOf(night.tables, SUSPENDED_CONSUMER.id)).toEqual([]);
    expect(outcome.status).toBe("pruned");
  });
});

describe("pruneDailyAllowance: what it removes", () => {
  it("removes each organization's rows of days before the cutoff, keeps the cutoff day and later, and answers the count", async () => {
    const night = nightOf([PLATFORM, SECOND_CONSUMER]);
    for (const { id } of [PLATFORM, SECOND_CONSUMER]) {
      await planted(night.tables, id, [
        "2026-08-01",
        DAY_BEFORE_FIRST_KEPT,
        FIRST_KEPT_DAY,
        "2026-10-09",
      ]);
    }

    const outcome = await night.run();

    for (const { id } of [PLATFORM, SECOND_CONSUMER]) {
      expect(daysOf(night.tables, id)).toEqual([FIRST_KEPT_DAY, "2026-10-09"]);
    }
    expect(outcome).toEqual({
      status: "pruned",
      removedAtLeast: 4,
      organizations: [PLATFORM, SECOND_CONSUMER].map(({ id }) => ({
        organizationId: id,
        status: "pruned",
        removedAtLeast: 2,
      })),
    });
  });

  it("answers pruned with 0 removed for a listed consumer that holds nothing old", async () => {
    const night = nightOf([PLATFORM]);

    expect(await night.run()).toEqual({
      status: "pruned",
      removedAtLeast: 0,
      organizations: [
        { organizationId: PLATFORM.id, status: "pruned", removedAtLeast: 0 },
      ],
    });
  });
});

describe("pruneDailyAllowance: one organization's failure", () => {
  it("leaves the other pruned, answers failed, and writes one line naming only the organization", async () => {
    const tables = new FakeDailyAllowanceTables();
    const night = nightOf([PLATFORM, SECOND_CONSUMER], tables, {
      storeOf: (organization) =>
        organization === PLATFORM.id
          ? {
              pruneDaysBefore: () =>
                Promise.reject(new Error("postgres://u:PRUNE-MARKER-3@h/db")),
            }
          : new FakeDailyAllowanceStore(organization, tables),
    });
    await planted(tables, SECOND_CONSUMER.id, [DAY_BEFORE_FIRST_KEPT]);

    const outcome = await night.run();

    expect(daysOf(tables, SECOND_CONSUMER.id)).toEqual([]);
    expect(outcome.status).toBe("failed");
    expect(outcome.organizations.map(({ status }) => status)).toEqual([
      "failed",
      "pruned",
    ]);
    expect(outcome.removedAtLeast).toBe(1);
    expect(night.lines).toEqual([
      { event: "daily-allowance-prune-failed", organizationId: PLATFORM.id },
    ]);
    expect(JSON.stringify(night.lines)).not.toContain("MARKER");
  });

  it("fails an organization whose store cannot be made, and prunes the next", async () => {
    const tables = new FakeDailyAllowanceTables();
    const night = nightOf([PLATFORM, SECOND_CONSUMER], tables, {
      storeOf: (organization) => {
        if (organization === PLATFORM.id) throw new Error("no executor");
        return new FakeDailyAllowanceStore(organization, tables);
      },
    });
    await planted(tables, SECOND_CONSUMER.id, [DAY_BEFORE_FIRST_KEPT]);

    const outcome = await night.run();

    expect(outcome.status).toBe("failed");
    expect(daysOf(tables, SECOND_CONSUMER.id)).toEqual([]);
  });

  it("fails every organization, with a line each, when the clock is not an instant", async () => {
    const night = nightOf([PLATFORM, SECOND_CONSUMER], undefined, {
      instant: new Date(Number.NaN),
    });

    const outcome = await night.run();

    expect(outcome.status).toBe("failed");
    expect(night.lines.map(({ event }) => event)).toEqual([
      "daily-allowance-prune-failed",
      "daily-allowance-prune-failed",
    ]);
  });
});

describe("pruneDailyAllowance: its lines", () => {
  it("tags each of an organization's lines with its id, and the line of no organization with UNRESOLVED_ORGANIZATION", async () => {
    const failing = nightOf([PLATFORM, SECOND_CONSUMER], undefined, {
      storeOf: () => ({
        pruneDaysBefore: () => Promise.reject(new Error("the store is down")),
      }),
    });
    const unlisted = nightOf([LEMNARIA]);

    await failing.run();
    await unlisted.run();

    expect(failing.lines.map(({ organizationId }) => organizationId)).toEqual([
      PLATFORM.id,
      SECOND_CONSUMER.id,
    ]);
    expect(unlisted.lines.map(({ organizationId }) => organizationId)).toEqual([
      UNRESOLVED_ORGANIZATION,
    ]);
  });
});

describe("pruneDailyAllowance: a night with nobody to prune", () => {
  it("answers failed, not pruned, when no consumer is listed, and says so in one line of no organization", async () => {
    const night = nightOf([LEMNARIA]);

    const outcome = await night.run();

    expect(outcome).toEqual({
      status: "failed",
      removedAtLeast: 0,
      organizations: [],
    });
    expect(night.lines).toEqual([
      {
        event: "daily-allowance-prune-organizations-unavailable",
        organizationId: UNRESOLVED_ORGANIZATION,
        cause: "none-listed",
      },
    ]);
    expect(night.storesMade).toEqual([]);
  });

  it("answers failed, not an exception, when the directory cannot list, with the closed failure kind in the line", async () => {
    const night = nightOf([PLATFORM], undefined, {
      directory: {
        listOrganizations: () =>
          Promise.reject(new OrganizationDirectoryError("unavailable")),
      },
    });

    const outcome = await night.run();

    expect(outcome).toEqual({
      status: "failed",
      removedAtLeast: 0,
      organizations: [],
    });
    expect(night.lines).toEqual([
      {
        event: "daily-allowance-prune-organizations-unavailable",
        organizationId: UNRESOLVED_ORGANIZATION,
        cause: "list-failed",
        directoryFailure: "unavailable",
      },
    ]);
  });
});

describe("firstKeptDayOf: the cutoff is the UTC day 35 days before the instant", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps 35 days of retention", () => {
    expect(DAILY_ALLOWANCE_RETENTION_DAYS).toBe(35);
  });

  it("is equal for the first and the last millisecond of a UTC day, and changes one millisecond later", () => {
    expect(firstKeptDayOf(new Date("2026-10-09T00:00:00.000Z"))).toBe(
      FIRST_KEPT_DAY,
    );
    expect(firstKeptDayOf(new Date("2026-10-09T23:59:59.999Z"))).toBe(
      FIRST_KEPT_DAY,
    );
    expect(firstKeptDayOf(new Date("2026-10-10T00:00:00.000Z"))).toBe(
      "2026-09-05",
    );
    expect(firstKeptDayOf(new Date("2026-10-08T23:59:59.999Z"))).toBe(
      "2026-09-03",
    );
  });

  it("crosses a month, a year and a leap day by the calendar, not by 30-day months", () => {
    expect(firstKeptDayOf(new Date("2026-01-20T12:00:00.000Z"))).toBe(
      "2025-12-16",
    );
    expect(firstKeptDayOf(new Date("2028-04-04T12:00:00.000Z"))).toBe(
      "2028-02-29",
    );
  });

  it("never changes with the process's time zone", () => {
    const instant = new Date("2026-10-09T23:30:00.000Z");
    vi.stubEnv("TZ", "Pacific/Kiritimati");
    const offsetEast = instant.getTimezoneOffset();
    vi.stubEnv("TZ", "America/Los_Angeles");
    const offsetWest = instant.getTimezoneOffset();
    expect(offsetEast).not.toBe(offsetWest);

    fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2040, 0, 1) }),
        (epochMs) => {
          const answers = ["Pacific/Kiritimati", "America/Los_Angeles"].map(
            (zone) => {
              vi.stubEnv("TZ", zone);
              return firstKeptDayOf(new Date(epochMs));
            },
          );
          expect(answers[0]).toBe(answers[1]);
        },
      ),
      { seed: SEED, numRuns: 200 },
    );
  });
});

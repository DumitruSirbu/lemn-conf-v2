import {
  EVERY,
  FakeDailyAllowanceStore,
  FakeDailyAllowanceTables,
  FakeOrganizationDirectory,
} from "@lemnaria/persistence";
import type {
  Organization,
  OrganizationFilter,
  OrganizationId,
} from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import {
  firstKeptDayOf,
  pruneDailyAllowance,
} from "@/lib/server/entitlement/prune-daily-allowance";
import type { DailyAllowancePruneLine } from "@/lib/server/entitlement/prune-daily-allowance";

import {
  directoryHolding,
  LEMNARIA,
  PLATFORM,
  SECOND_CONSUMER,
  SUSPENDED_CONSUMER,
} from "./directory-of-consumers-for-tests";

/**
 * M21 W3 S3, adversarial. `prune-daily-allowance.test.ts` checks the cutoff against `toISOString` on the same
 * millisecond subtraction the production code does, so a wrong idea of a day would sit on both sides. This file holds
 * the cutoff to a calendar written out from the days-since-epoch arithmetic alone, runs the boundary through the whole
 * night over every day of three years, and probes what the night does with a clock that is not an instant.
 */
const MS_PER_DAY = 86_400_000;
const RETENTION_DAYS = 35;
const ACCOUNT = "c".repeat(21);

/** Howard Hinnant's `days_from_civil` and `civil_from_days`: no `Date`, no `Intl`, nothing the production code uses. */
function daysFromCivil(year: number, month: number, day: number): number {
  const shiftedYear = month <= 2 ? year - 1 : year;
  const era = Math.floor(shiftedYear / 400);
  const yearOfEra = shiftedYear - era * 400;
  const shiftedMonth = month > 2 ? month - 3 : month + 9;
  const dayOfYear = Math.floor((153 * shiftedMonth + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
}

function civilFromDays(days: number): string {
  const shifted = days + 719_468;
  const era = Math.floor(shifted / 146_097);
  const dayOfEra = shifted - era * 146_097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1_460) +
      Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) /
      365,
  );
  const dayOfYear =
    dayOfEra -
    (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1;
  const month = shiftedMonth < 10 ? shiftedMonth + 3 : shiftedMonth - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function dayNumberOf(year: number, month: number, day: number): number {
  return daysFromCivil(year, month, day);
}

describe("firstKeptDayOf against a calendar that shares no code with it", () => {
  it("anchors the oracle itself on dates worked out by hand, century leap rule included", () => {
    expect(civilFromDays(dayNumberOf(2024, 3, 1) - RETENTION_DAYS)).toBe(
      "2024-01-26",
    );
    expect(civilFromDays(dayNumberOf(2023, 3, 1) - RETENTION_DAYS)).toBe(
      "2023-01-25",
    );
    expect(civilFromDays(dayNumberOf(2026, 2, 5) - RETENTION_DAYS)).toBe(
      "2026-01-01",
    );
    expect(civilFromDays(dayNumberOf(2000, 3, 5) - RETENTION_DAYS)).toBe(
      "2000-01-30",
    );
    expect(civilFromDays(dayNumberOf(2100, 3, 5) - RETENTION_DAYS)).toBe(
      "2100-01-29",
    );
    expect(civilFromDays(dayNumberOf(2024, 12, 31) - RETENTION_DAYS)).toBe(
      "2024-11-26",
    );
  });

  it("is that calendar's day 35 earlier, at the first, middle and last millisecond of every UTC day from 1896 to 2104", () => {
    const wrong: string[] = [];
    const first = dayNumberOf(1896, 1, 1);
    const last = dayNumberOf(2104, 12, 31);
    for (let day = first; day <= last; day += 1) {
      const expected = civilFromDays(day - RETENTION_DAYS);
      for (const offsetMs of [0, 12 * 3_600_000, MS_PER_DAY - 1]) {
        const actual = firstKeptDayOf(new Date(day * MS_PER_DAY + offsetMs));
        if (actual !== expected) {
          wrong.push(
            `${civilFromDays(day)}+${String(offsetMs)}: ${actual} not ${expected}`,
          );
        }
      }
    }

    expect(wrong).toEqual([]);
    expect(last - first).toBeGreaterThan(76_000);
  });
});

describe("the boundary through the whole night, over every day of three years", () => {
  const FIGURE = 1;

  async function surviving(instant: Date): Promise<string[]> {
    const today = Math.floor(instant.getTime() / MS_PER_DAY);
    const tables = new FakeDailyAllowanceTables();
    const store = new FakeDailyAllowanceStore(PLATFORM.id, tables);
    const plantedDays = [
      -RETENTION_DAYS - 2,
      -RETENTION_DAYS - 1,
      -RETENTION_DAYS,
      -RETENTION_DAYS + 1,
      0,
      1,
    ].map((offset) => civilFromDays(today + offset));
    for (const day of plantedDays) {
      await store.spendOne({ accountId: ACCOUNT, day, figure: FIGURE });
    }
    const { directory } = directoryHolding([PLATFORM]);
    await pruneDailyAllowance({
      directory,
      storeOf: (organization) =>
        new FakeDailyAllowanceStore(organization, tables),
      instant,
      report: () => undefined,
    });
    return [...tables.rowsByKey.values()].map(({ day }) => day).sort();
  }

  it("keeps the day 35 before today and everything after it, and removes the day before that, at the last millisecond of every day from 2023 to 2025", async () => {
    const wrong: string[] = [];
    const first = dayNumberOf(2023, 1, 1);
    const last = dayNumberOf(2025, 12, 31);
    for (let day = first; day <= last; day += 1) {
      const kept = await surviving(new Date(day * MS_PER_DAY + MS_PER_DAY - 1));
      const expectedKept = [-RETENTION_DAYS, -RETENTION_DAYS + 1, 0, 1].map(
        (offset) => civilFromDays(day + offset),
      );
      if (JSON.stringify(kept) !== JSON.stringify(expectedKept)) {
        wrong.push(civilFromDays(day));
      }
    }

    expect(wrong).toEqual([]);
  });

  it("removes the oldest kept day one millisecond later, and not a millisecond before", async () => {
    const midnight = Date.UTC(2026, 9, 10);
    const dayBefore = await surviving(new Date(midnight - 1));
    const atMidnight = await surviving(new Date(midnight));

    expect(dayBefore).toContain(
      civilFromDays(Math.floor(midnight / MS_PER_DAY) - 1 - RETENTION_DAYS),
    );
    expect(atMidnight).not.toContain(
      civilFromDays(Math.floor(midnight / MS_PER_DAY) - 1 - RETENTION_DAYS),
    );
    expect(atMidnight).toContain(
      civilFromDays(Math.floor(midnight / MS_PER_DAY) - RETENTION_DAYS),
    );
  });
});

describe("a clock that is not a usable instant", () => {
  const CLOCKS: readonly (readonly [string, Date])[] = [
    ["the earliest instant a Date holds", new Date(-8.64e15)],
    ["the latest instant a Date holds", new Date(8.64e15)],
    [
      "a year past 9999, whose day no four-digit year can write",
      new Date(Date.UTC(10_000, 5, 1)),
    ],
    [
      "35 days short of the earliest instant",
      new Date(-8.64e15 + 10 * MS_PER_DAY),
    ],
  ];

  it.each(CLOCKS)(
    "answers failed with one line for each listed organization, throws nothing, and removes no row, for %s",
    async (_label, instant) => {
      const tables = new FakeDailyAllowanceTables();
      const lines: DailyAllowancePruneLine[] = [];
      for (const { id } of [PLATFORM, SECOND_CONSUMER]) {
        await new FakeDailyAllowanceStore(id, tables).spendOne({
          accountId: ACCOUNT,
          day: "2001-03-10",
          figure: 1,
        });
      }
      const { directory } = directoryHolding([PLATFORM, SECOND_CONSUMER]);

      const outcome = await pruneDailyAllowance({
        directory,
        storeOf: (organization) =>
          new FakeDailyAllowanceStore(organization, tables),
        instant,
        report: (line) => lines.push(line),
      });

      expect(outcome.status).toBe("failed");
      expect(outcome.removedAtLeast).toBe(0);
      expect(tables.rowsByKey.size).toBe(2);
      expect(lines).toEqual(
        [PLATFORM, SECOND_CONSUMER].map(({ id }) => ({
          event: "daily-allowance-prune-failed",
          organizationId: id,
        })),
      );
    },
  );
});

describe("the night's reports and stores", () => {
  const NOW = new Date("2026-10-09T03:50:00.000Z");

  it("still prunes the next organization, and answers failed, when the report of a failure itself throws", async () => {
    const tables = new FakeDailyAllowanceTables();
    await new FakeDailyAllowanceStore(SECOND_CONSUMER.id, tables).spendOne({
      accountId: ACCOUNT,
      day: "2001-03-10",
      figure: 1,
    });
    const { directory } = directoryHolding([PLATFORM, SECOND_CONSUMER]);

    const outcome = await pruneDailyAllowance({
      directory,
      storeOf: (organization) =>
        organization === PLATFORM.id
          ? { pruneDaysBefore: () => Promise.reject(new Error("down")) }
          : new FakeDailyAllowanceStore(organization, tables),
      instant: NOW,
      report: () => {
        throw new Error("the transport is down");
      },
    });

    expect(outcome.status).toBe("failed");
    expect(outcome.organizations.map(({ status }) => status)).toEqual([
      "failed",
      "pruned",
    ]);
    expect(tables.rowsByKey.size).toBe(0);
  });

  it("makes one store and one prune for each listed organization, all with the same cutoff, and no store for a manufacturer", async () => {
    const made: OrganizationId[] = [];
    const cutoffs: string[] = [];
    const { directory } = directoryHolding([
      PLATFORM,
      LEMNARIA,
      SECOND_CONSUMER,
      SUSPENDED_CONSUMER,
    ]);

    await pruneDailyAllowance({
      directory,
      storeOf: (organization) => {
        made.push(organization);
        return {
          pruneDaysBefore: (firstKeptDay) => {
            cutoffs.push(firstKeptDay);
            return Promise.resolve(0);
          },
        };
      },
      instant: NOW,
      report: () => undefined,
    });

    expect(made).toEqual([
      PLATFORM.id,
      SECOND_CONSUMER.id,
      SUSPENDED_CONSUMER.id,
    ]);
    expect(cutoffs).toEqual(["2026-09-04", "2026-09-04", "2026-09-04"]);
  });

  it("adds up what each organization removed, over a failure in the middle, and counts a failed one as 0", async () => {
    const removedBy = new Map<OrganizationId, number | Error>([
      [PLATFORM.id, 3],
      [SECOND_CONSUMER.id, new Error("down")],
      [SUSPENDED_CONSUMER.id, 4],
    ]);
    const { directory } = directoryHolding([
      PLATFORM,
      SECOND_CONSUMER,
      SUSPENDED_CONSUMER,
    ]);

    const outcome = await pruneDailyAllowance({
      directory,
      storeOf: (organization) => ({
        pruneDaysBefore: () => {
          const answer = removedBy.get(organization);
          return answer instanceof Error
            ? Promise.reject(answer)
            : Promise.resolve(answer ?? 0);
        },
      }),
      instant: NOW,
      report: () => undefined,
    });

    expect(outcome.removedAtLeast).toBe(7);
    expect(
      outcome.organizations.map(({ removedAtLeast }) => removedAtLeast),
    ).toEqual([3, 0, 4]);
  });
});

describe("the test helper that stands in for the directory of consumers", () => {
  const SUSPENDED_MANUFACTURER: Organization = {
    id: 5 as OrganizationId,
    slug: "suspended-manufacturer",
    kind: "manufacturer",
    displayName: "suspended-manufacturer",
    status: "suspended",
  };
  const held = [PLATFORM, LEMNARIA, SUSPENDED_MANUFACTURER];
  const kindsChoices: OrganizationFilter["kinds"][] = [
    EVERY,
    ["consumer"],
    ["manufacturer"],
    [],
    ["consumer", "manufacturer"],
  ];
  const statusChoices: OrganizationFilter["statuses"][] = [
    EVERY,
    ["active"],
    ["suspended"],
    [],
    ["active", "suspended"],
  ];

  it("lists what the package's own directory lists, for every kinds and statuses filter, so a job tested on it is tested on the real filter", async () => {
    const real = new FakeOrganizationDirectory({
      organizations: held.map((organization) => ({
        ...organization,
        isFallbackForUnmappedHosts: organization.id === LEMNARIA.id,
      })),
      domains: [],
    });
    const helper = directoryHolding(held).directory;

    for (const kinds of kindsChoices) {
      for (const statuses of statusChoices) {
        const filter = { kinds, statuses } as OrganizationFilter;
        const [fromReal, fromHelper] = [
          await real.listOrganizations(filter),
          await helper.listOrganizations(filter),
        ];
        expect({ filter, ids: fromHelper.map(({ id }) => id) }).toEqual({
          filter,
          ids: fromReal.map(({ id }) => id),
        });
      }
    }
  });
});

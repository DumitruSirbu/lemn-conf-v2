import { fc } from "@fast-check/vitest";
import { FakePlatformRateLimitStore } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import { readDigester } from "@/lib/server/digest/digest-secret";
import {
  subjectOfAddress,
  subjectOfNetworkBlock,
  subjectOfWholePlatform,
  type BucketSubject,
} from "@/lib/server/rate-limit/bucket-subject";
import { enforcePlatformCeiling } from "@/lib/server/rate-limit/enforce-platform-ceiling";
import { RATE_LIMIT_DEADLINE_MS } from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  MAIL_SENT_CEILING,
  PLATFORM_CEILINGS,
  platformCeilingFigureOf,
  SIGNUP_AVAILABILITY_BY_BLOCK_CEILING,
  SIGNUP_SUBMIT_BY_ADDRESS_CEILING,
  SIGNUP_SUBMIT_BY_BLOCK_CEILING,
  type PlatformCeiling,
} from "@/lib/server/rate-limit/limit-policy";

import { CountingStore } from "../../../support/counting-store";

/**
 * Adversarial QA of M23 W3 S2, the two window kinds of the ceilings at their edges (plan 4.1: a Chisinau day for the
 * sign-up submits, sixty UTC minutes for the rest, a UTC day for mail). The oracle for a Chisinau day is written here
 * and shares nothing with `chisinau-day.ts`: the calendar date the runtime's own `Intl` gives for an instant is
 * monotone in the instant, so the day's start and end are found by bisection on it, to the millisecond.
 */

const DIGESTER = readDigester({
  DIGEST_SECRET:
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
});
const SEED = 20_261_223;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const A_BLOCK = subjectOfNetworkBlock({
  kind: "ipv4-block",
  subject: "192.0.2",
});

const DATE_IN_CHISINAU = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Chisinau",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function dateOf(ms: number): string {
  return DATE_IN_CHISINAU.format(new Date(ms));
}

/** The first instant of the Chisinau date that holds `ms`, and the first instant of the next date. */
function oracleDay(ms: number): { start: number; end: number } {
  const date = dateOf(ms);
  return {
    start: firstInstantWhere(
      (candidate) => dateOf(candidate) === date,
      ms - 26 * HOUR_MS,
      ms,
    ),
    end: firstInstantWhere(
      (candidate) => dateOf(candidate) !== date,
      ms,
      ms + 26 * HOUR_MS,
    ),
  };
}

/** Bisection for the first instant of `[low, high]` that satisfies a predicate false before it and true from it on. */
function firstInstantWhere(
  holds: (ms: number) => boolean,
  low: number,
  high: number,
): number {
  let [notYet, yes] = holds(low) ? [low - 1, low] : [low, high];
  while (yes - notYet > 1) {
    const middle = Math.floor((notYet + yes) / 2);
    if (holds(middle)) yes = middle;
    else notYet = middle;
  }
  return yes;
}

async function windowCounted(
  ceiling: PlatformCeiling,
  subject: BucketSubject,
  instant: Date,
  alreadyCounted = 0,
) {
  const store = new CountingStore(alreadyCounted);
  const decision = await enforcePlatformCeiling({
    subject,
    digester: DIGESTER,
    ceiling,
    store,
    instant,
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
  });
  const bucket = store.asked[0];
  return {
    decision,
    startsAt: bucket?.window.startsAt.getTime(),
    endsAt: bucket?.window.endsAt.getTime(),
  };
}

function aSubjectOf(ceiling: PlatformCeiling): BucketSubject {
  if (ceiling.countedPer === "whole-platform") return subjectOfWholePlatform();
  if (ceiling.countedPer === "address") return subjectOfAddress("a@x.md");
  return A_BLOCK;
}

describe("S2 the Chisinau day of the sign-up ceilings, against an oracle of its own, from 2026 to the end of 2027", () => {
  it("tiles every day of two years with no gap and no overlap, a day being 23, 24 or 25 hours, and states each window as the oracle does", async () => {
    const lengths = new Set<number>();
    let previousEnd: number | undefined;

    for (let day = 0; day < 730; day += 1) {
      const noon = Date.UTC(2026, 0, 1, 12) + day * DAY_MS;
      const expected = oracleDay(noon);
      const counted = await windowCounted(
        SIGNUP_SUBMIT_BY_BLOCK_CEILING,
        A_BLOCK,
        new Date(noon),
      );

      expect([counted.startsAt, counted.endsAt]).toEqual([
        expected.start,
        expected.end,
      ]);
      lengths.add((expected.end - expected.start) / HOUR_MS);
      if (previousEnd !== undefined) expect(counted.startsAt).toBe(previousEnd);
      previousEnd = counted.endsAt;
    }

    expect([...lengths].sort()).toEqual([23, 24, 25]);
  });

  it("puts the instant of local midnight in the day it opens, the millisecond before it in the day it closes, and the day's last millisecond in its own window, around both clock changes of both years", async () => {
    const changes = [
      Date.UTC(2026, 2, 29, 12),
      Date.UTC(2026, 9, 25, 12),
      Date.UTC(2027, 2, 28, 12),
      Date.UTC(2027, 9, 31, 12),
      Date.UTC(2026, 11, 31, 12),
      Date.UTC(2027, 0, 1, 12),
    ];

    for (const noon of changes) {
      for (const offsetDays of [-1, 0, 1]) {
        const { start, end } = oracleDay(noon + offsetDays * DAY_MS);
        const previous = oracleDay(start - 1);
        const next = oracleDay(end);

        const at = async (instant: number) => {
          const counted = await windowCounted(
            SIGNUP_SUBMIT_BY_BLOCK_CEILING,
            A_BLOCK,
            new Date(instant),
          );
          return [counted.startsAt, counted.endsAt];
        };

        expect(await at(start)).toEqual([start, end]);
        expect(await at(end - 1)).toEqual([start, end]);
        expect(await at(start - 1)).toEqual([previous.start, previous.end]);
        expect(previous.end).toBe(start);
        expect(await at(end)).toEqual([next.start, next.end]);
      }
    }
  });

  it("refuses the sixth hit of a day for a block and allows the first of the next day from the very millisecond the day ends", async () => {
    for (const noon of [
      Date.UTC(2026, 2, 29, 12),
      Date.UTC(2026, 9, 25, 12),
      Date.UTC(2026, 6, 15, 12),
    ]) {
      const { start, end } = oracleDay(noon);
      const store = new FakePlatformRateLimitStore();
      const decide = (instant: number) =>
        enforcePlatformCeiling({
          subject: A_BLOCK,
          digester: DIGESTER,
          ceiling: SIGNUP_SUBMIT_BY_BLOCK_CEILING,
          store,
          instant: new Date(instant),
          deadlineMs: RATE_LIMIT_DEADLINE_MS,
        });
      const figure = platformCeilingFigureOf(SIGNUP_SUBMIT_BY_BLOCK_CEILING);

      for (let hit = 0; hit < figure; hit += 1) {
        expect(await decide(end - 1)).toEqual({ kind: "allow" });
      }

      expect(await decide(end - 1)).toEqual({
        kind: "refuse",
        retryAfterSeconds: 1,
      });
      expect(await decide(start)).toEqual({
        kind: "refuse",
        retryAfterSeconds: (end - start) / 1000,
      });
      expect(await decide(end)).toEqual({ kind: "allow" });
      expect(await decide(start - 1)).toEqual({ kind: "allow" });
    }
  });
});

describe("S2 the UTC windows of the other ceilings: the hour and the day, at their edges", () => {
  it.each([
    ["an hour", SIGNUP_AVAILABILITY_BY_BLOCK_CEILING, HOUR_MS],
    ["a day of mail", MAIL_SENT_CEILING, DAY_MS],
  ] as const)(
    "tiles %s exactly: a window opens at an exact multiple of its length, holds the instant that opens it, and not the one that closes it",
    async (_label, ceiling, length) => {
      const subject = aSubjectOf(ceiling);

      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) }),
          fc.constantFrom(-1, 0, 1),
          async (instant, nudge) => {
            const probe = Math.floor(instant / length) * length + nudge;
            const counted = await windowCounted(
              ceiling,
              subject,
              new Date(probe),
            );
            const start = Math.floor(probe / length) * length;

            expect([counted.startsAt, counted.endsAt]).toEqual([
              start,
              start + length,
            ]);
            expect(counted.startsAt).toBeLessThanOrEqual(probe);
            expect(probe).toBeLessThan(counted.endsAt ?? 0);
          },
        ),
        { seed: SEED, numRuns: 300 },
      );
    },
  );

  it("counts the 23:59:59.999 and the 00:00:00.000 of a UTC day as two mail buckets, and a mail's 400th of one day does not count against the next", async () => {
    const store = new FakePlatformRateLimitStore();
    const midnight = Date.UTC(2026, 6, 16);
    const decide = (instant: number) =>
      enforcePlatformCeiling({
        subject: subjectOfWholePlatform(),
        digester: DIGESTER,
        ceiling: MAIL_SENT_CEILING,
        store,
        instant: new Date(instant),
        deadlineMs: RATE_LIMIT_DEADLINE_MS,
      });

    for (let mail = 0; mail < 400; mail += 1) await decide(midnight - 1);

    expect(await decide(midnight - 1)).toEqual({
      kind: "refuse",
      retryAfterSeconds: 1,
    });
    expect(await decide(midnight)).toEqual({ kind: "allow" });
    expect(await decide(midnight + DAY_MS - 1)).toEqual({ kind: "allow" });
  });
});

describe("S2 retry seconds: whole seconds, rounded up, at least one, never longer than the window", () => {
  it("says the ceiling of the milliseconds left to the window's end, for any instant of any ceiling's window", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...PLATFORM_CEILINGS),
        fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2028, 0, 1) }),
        async (ceiling, instant) => {
          const figure = platformCeilingFigureOf(ceiling);
          const counted = await windowCounted(
            ceiling,
            aSubjectOf(ceiling),
            new Date(instant),
            figure,
          );

          expect(counted.decision.kind).toBe("refuse");
          const wait = (counted.decision as { retryAfterSeconds: number })
            .retryAfterSeconds;
          expect(wait).toBe(
            Math.ceil(((counted.endsAt ?? 0) - instant) / 1000),
          );
          expect(Number.isInteger(wait)).toBe(true);
          expect(wait).toBeGreaterThanOrEqual(1);
          expect(wait * 1000).toBeLessThanOrEqual(
            (counted.endsAt ?? 0) - (counted.startsAt ?? 0),
          );
        },
      ),
      { seed: SEED, numRuns: 400 },
    );
  });

  it("allows the figure and refuses one more, for every ceiling, at the count's own edge", async () => {
    for (const ceiling of PLATFORM_CEILINGS) {
      const figure = platformCeilingFigureOf(ceiling);
      const decisions = [];
      for (const already of [figure - 2, figure - 1, figure, figure + 1]) {
        decisions.push(
          (
            await windowCounted(
              ceiling,
              aSubjectOf(ceiling),
              new Date(Date.UTC(2026, 6, 15, 12)),
              Math.max(already, 0),
            )
          ).decision.kind,
        );
      }

      expect([ceiling.name, decisions]).toEqual([
        ceiling.name,
        ["allow", "allow", "refuse", "refuse"],
      ]);
    }
  });
});

describe("S2 an instant that is no instant, or the edge of what a Date holds, is never counted as a hit nor answered with a throw", () => {
  const BAD_INSTANTS: readonly [string, unknown][] = [
    ["an invalid date", new Date(Number.NaN)],
    ["undefined", undefined],
    ["null", null],
    ["a number", Date.UTC(2026, 6, 15)],
    ["a text", "2026-07-15T12:00:00Z"],
    [
      "an object whose getTime throws",
      {
        getTime: () => {
          throw new Error("x");
        },
      },
    ],
  ];

  it.each(BAD_INSTANTS)(
    "answers %s as unavailable with no call to the store, for every ceiling",
    async (_label, instant) => {
      for (const ceiling of PLATFORM_CEILINGS) {
        const store = new CountingStore();

        const decision = await enforcePlatformCeiling({
          subject: aSubjectOf(ceiling),
          digester: DIGESTER,
          ceiling,
          store,
          instant: instant as never,
          deadlineMs: RATE_LIMIT_DEADLINE_MS,
        });

        expect(decision.kind).toBe("unavailable");
        expect(store.asked).toEqual([]);
      }
    },
  );

  it("answers the first and last instants a Date holds with a decision of the closed three, never throwing, and with the validating store never allowing a window that is no window", async () => {
    for (const instant of [
      0,
      -1,
      8.64e15,
      -8.64e15,
      8.64e15 - 1,
      -8.64e15 + 1,
    ]) {
      for (const ceiling of PLATFORM_CEILINGS) {
        const decision = await enforcePlatformCeiling({
          subject: aSubjectOf(ceiling),
          digester: DIGESTER,
          ceiling,
          store: new FakePlatformRateLimitStore(),
          instant: new Date(instant),
          deadlineMs: RATE_LIMIT_DEADLINE_MS,
        });

        expect(["allow", "refuse", "unavailable"]).toContain(decision.kind);
        if (decision.kind === "refuse") {
          expect(decision.retryAfterSeconds).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });
});

describe("S2 the address ceiling's windows are the Chisinau day too", () => {
  it("counts the three submissions of an address in one Chisinau day and the fourth in the next day as a new count", async () => {
    const subject = subjectOfAddress("a@x.md");
    const noon = Date.UTC(2026, 9, 25, 12);
    const { end } = oracleDay(noon);
    const store = new FakePlatformRateLimitStore();
    const decide = (instant: number) =>
      enforcePlatformCeiling({
        subject,
        digester: DIGESTER,
        ceiling: SIGNUP_SUBMIT_BY_ADDRESS_CEILING,
        store,
        instant: new Date(instant),
        deadlineMs: RATE_LIMIT_DEADLINE_MS,
      });

    const kinds = [];
    for (const instant of [noon, noon + 1, end - 1, end - 1, end]) {
      kinds.push((await decide(instant)).kind);
    }

    expect(kinds).toEqual(["allow", "allow", "allow", "refuse", "allow"]);
  });
});

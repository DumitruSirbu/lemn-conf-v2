import type { OrganizationId, StaffKitchenReader } from "@lemnaria/persistence";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { readSharedChangedCount } from "@/lib/server/staff/changed-count-cache";
import { CHANGED_COUNT_POLL_INTERVAL_SECONDS } from "@/staff/changed-count-poll-interval";

/**
 * M18 W5, QA (plan M-6.3): the changed count held for an organization answers that organization alone, whatever the
 * order of the polls, the clock, the failures and whether one reader instance or one reader each stands for them. The
 * model is a map of the last kept read of each organization; a poll must read exactly when the model holds none that is
 * fresh, and must answer exactly what the model holds or what that read answered.
 */

const INTERVAL_MS = CHANGED_COUNT_POLL_INTERVAL_SECONDS * 1000;
const START_MS = 1_900_000_000_000;
const ORGANIZATIONS_PER_RUN = 3;
const ORGANIZATION_STRIDE = 10;

interface Poll {
  readonly organization: number;
  readonly nowMs: number;
  readonly isFailing: boolean;
}

interface Kept {
  readonly startedAtMs: number;
  readonly value: number;
}

const pollArbitrary: fc.Arbitrary<Poll> = fc.record({
  organization: fc.integer({ min: 0, max: ORGANIZATIONS_PER_RUN - 1 }),
  nowMs: fc.integer({
    min: START_MS - 2 * INTERVAL_MS,
    max: START_MS + 6 * INTERVAL_MS,
  }),
  isFailing: fc.boolean(),
});

/** Ids no earlier run of the property used, because the cache is module state that outlives a run. */
let nextRunBase = 1_000;

interface ScriptedReader {
  readonly reader: StaffKitchenReader;
  readonly reads: () => number;
  /** What the next read answers; `undefined` makes a read an error of the test, since none was expected. */
  expectNext: (
    answer: { value: number; isFailing: boolean } | undefined,
  ) => void;
}

function aScriptedReader(): ScriptedReader {
  let next: { value: number; isFailing: boolean } | undefined;
  let reads = 0;
  const reader = {
    countChanged: () => {
      reads += 1;
      if (next === undefined) {
        return Promise.reject(new Error("a read nobody expected"));
      }
      const answer = next;
      next = undefined;
      return answer.isFailing
        ? Promise.reject(new Error("the read failed"))
        : Promise.resolve(answer.value);
    },
    listPage: () => Promise.reject(new Error("unused")),
    readOne: () => Promise.reject(new Error("unused")),
  } as StaffKitchenReader;
  return {
    reader,
    reads: () => reads,
    expectNext: (answer) => {
      next = answer;
    },
  };
}

function readerAt(
  readers: readonly ScriptedReader[],
  index: number,
): ScriptedReader {
  const found = readers[index];
  if (found === undefined) throw new Error("no reader for the organization");
  return found;
}

function isFresh(kept: Kept, nowMs: number): boolean {
  const ageMs = nowMs - kept.startedAtMs;
  return ageMs >= 0 && ageMs < INTERVAL_MS;
}

describe("the shared changed count, over any sequence of polls of three organizations", () => {
  it.each([
    ["one reader instance standing for every organization", true],
    ["a reader of its own for each organization", false],
  ] as const)(
    "answers each organization from its own last kept read, or from a fresh one, with %s",
    async (_label, isOneReader) => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(pollArbitrary, { maxLength: 40 }),
          async (polls) => {
            const base = nextRunBase;
            nextRunBase += ORGANIZATION_STRIDE;
            const shared = aScriptedReader();
            const readers = Array.from({ length: ORGANIZATIONS_PER_RUN }, () =>
              isOneReader ? shared : aScriptedReader(),
            );
            const kept = new Map<number, Kept>();
            let unique = 0;

            for (const poll of polls) {
              const held = kept.get(poll.organization);
              const scripted = readerAt(readers, poll.organization);
              const organization = (base + poll.organization) as OrganizationId;
              const isExpectedFresh =
                held === undefined || !isFresh(held, poll.nowMs);
              const readsBefore = scripted.reads();
              const value = (poll.organization + 1) * 1_000_000 + (unique += 1);
              scripted.expectNext(
                isExpectedFresh
                  ? { value, isFailing: poll.isFailing }
                  : undefined,
              );

              const answer = readSharedChangedCount(
                { organization, reader: scripted.reader },
                poll.nowMs,
              );

              if (!isExpectedFresh) {
                await expect(answer).resolves.toBe(held.value);
                expect(scripted.reads()).toBe(readsBefore);
              } else if (poll.isFailing) {
                await expect(answer).rejects.toThrow("the read failed");
                await Promise.resolve();
                kept.delete(poll.organization);
              } else {
                await expect(answer).resolves.toBe(value);
                kept.set(poll.organization, { startedAtMs: poll.nowMs, value });
              }
              if (isExpectedFresh)
                expect(scripted.reads()).toBe(readsBefore + 1);
            }
          },
        ),
        { numRuns: 150, seed: 18_005 },
      );
    },
  );

  it("does not answer one organization's poll with another's count even in the same millisecond", async () => {
    const first = aScriptedReader();
    const base = nextRunBase;
    nextRunBase += ORGANIZATION_STRIDE;
    first.expectNext({ value: 11, isFailing: false });
    const ofA = await readSharedChangedCount(
      { organization: base as OrganizationId, reader: first.reader },
      START_MS,
    );
    first.expectNext({ value: 22, isFailing: false });
    const ofB = await readSharedChangedCount(
      { organization: (base + 1) as OrganizationId, reader: first.reader },
      START_MS,
    );

    expect([ofA, ofB]).toEqual([11, 22]);
  });
});

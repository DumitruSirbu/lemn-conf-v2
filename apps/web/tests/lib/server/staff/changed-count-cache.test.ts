import type { OrganizationId, StaffKitchenReader } from "@lemnaria/persistence";
import { describe, expect, it, vi } from "vitest";

import { readSharedChangedCount } from "@/lib/server/staff/changed-count-cache";
import { CHANGED_COUNT_POLL_INTERVAL_SECONDS } from "@/staff/changed-count-poll-interval";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

/**
 * The changed count is read at most once per poll interval per organization, however many pollers ask, and a read that
 * failed is never kept. The clock is an argument, so no test waits.
 */

const ORGANIZATION_A = LEMNARIA_ORGANIZATION_ID;
const ORGANIZATION_B = 3 as OrganizationId;
const INTERVAL_MS = CHANGED_COUNT_POLL_INTERVAL_SECONDS * 1000;
const START_MS = 1_800_000_000_000;

function aReaderCounting(
  answers: readonly (number | Error)[],
): StaffKitchenReader & { readonly countChanged: ReturnType<typeof vi.fn> } {
  const remaining = [...answers];
  const countChanged = vi.fn(() => {
    const next = remaining.shift() ?? 0;
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  return {
    countChanged,
    listPage: vi.fn(),
    readOne: vi.fn(),
  } as unknown as StaffKitchenReader & {
    readonly countChanged: ReturnType<typeof vi.fn>;
  };
}

describe("the shared changed count", () => {
  it("is a positive whole number of seconds, so a retune breaks no test", () => {
    expect(Number.isInteger(CHANGED_COUNT_POLL_INTERVAL_SECONDS)).toBe(true);
    expect(CHANGED_COUNT_POLL_INTERVAL_SECONDS).toBeGreaterThan(0);
  });

  it("answers every poll inside the interval from one read", async () => {
    const reader = aReaderCounting([4, 9]);

    const first = await readSharedChangedCount(
      { organization: ORGANIZATION_A, reader: reader },
      START_MS,
    );
    const last = await readSharedChangedCount(
      { organization: ORGANIZATION_A, reader: reader },
      START_MS + INTERVAL_MS - 1,
    );

    expect([first, last]).toEqual([4, 4]);
    expect(reader.countChanged).toHaveBeenCalledTimes(1);
  });

  it("reads again at exactly the interval, and answers what that read found", async () => {
    const reader = aReaderCounting([4, 9]);
    await readSharedChangedCount(
      { organization: ORGANIZATION_A, reader: reader },
      START_MS,
    );

    const afterTheInterval = await readSharedChangedCount(
      { organization: ORGANIZATION_A, reader: reader },
      START_MS + INTERVAL_MS,
    );

    expect(afterTheInterval).toBe(9);
    expect(reader.countChanged).toHaveBeenCalledTimes(2);
  });

  it("makes one read of any number of polls that arrive while it is under way", async () => {
    const reader = aReaderCounting([7]);

    const answers = await Promise.all(
      Array.from({ length: 25 }, () =>
        readSharedChangedCount(
          { organization: ORGANIZATION_A, reader: reader },
          START_MS,
        ),
      ),
    );

    expect(new Set(answers)).toEqual(new Set([7]));
    expect(reader.countChanged).toHaveBeenCalledTimes(1);
  });

  it("never keeps a failed read: the next poll reads again, and every poll that shared the failure sees it", async () => {
    const reader = aReaderCounting([new Error("down"), 5]);
    const sharing = [
      readSharedChangedCount(
        { organization: ORGANIZATION_A, reader: reader },
        START_MS,
      ),
      readSharedChangedCount(
        { organization: ORGANIZATION_A, reader: reader },
        START_MS,
      ),
    ];

    const outcomes = await Promise.allSettled(sharing);
    const next = await readSharedChangedCount(
      { organization: ORGANIZATION_A, reader: reader },
      START_MS + 1,
    );

    expect(outcomes.map(({ status }) => status)).toEqual([
      "rejected",
      "rejected",
    ]);
    expect(next).toBe(5);
    expect(reader.countChanged).toHaveBeenCalledTimes(2);
  });

  it("does not let a clock that stepped back keep a count fresh", async () => {
    const reader = aReaderCounting([4, 9]);
    await readSharedChangedCount(
      { organization: ORGANIZATION_A, reader: reader },
      START_MS,
    );

    const afterTheStepBack = await readSharedChangedCount(
      { organization: ORGANIZATION_A, reader: reader },
      START_MS - 1,
    );

    expect(afterTheStepBack).toBe(9);
  });

  it("keeps a count apart for each reader, so one world never answers from another's", async () => {
    const one = aReaderCounting([1]);
    const other = aReaderCounting([2]);

    const answers = [
      await readSharedChangedCount(
        { organization: ORGANIZATION_A, reader: one },
        START_MS,
      ),
      await readSharedChangedCount(
        { organization: ORGANIZATION_A, reader: other },
        START_MS,
      ),
    ];

    expect(answers).toEqual([1, 2]);
  });

  describe("for two organizations", () => {
    function asked(
      organization: OrganizationId,
      reader: StaffKitchenReader,
      nowMs: number,
    ): Promise<number> {
      return readSharedChangedCount({ organization, reader }, nowMs);
    }

    it("never answers one organization's poll from the other's held count, though one reader stands for both", async () => {
      const reader = aReaderCounting([10, 20, 11]);

      const forA = await asked(ORGANIZATION_A, reader, START_MS);
      const forB = await asked(ORGANIZATION_B, reader, START_MS + 1);
      const forAAgain = await asked(ORGANIZATION_A, reader, START_MS + 2);
      const forBAgain = await asked(ORGANIZATION_B, reader, START_MS + 3);

      expect([forA, forB, forAAgain, forBAgain]).toEqual([10, 20, 10, 20]);
      expect(reader.countChanged).toHaveBeenCalledTimes(2);
    });

    it("keeps B's held count when A's read fails, and does not keep A's failure", async () => {
      const reader = aReaderCounting([20, new Error("down"), 12]);
      await asked(ORGANIZATION_B, reader, START_MS);

      const failedForA = await Promise.allSettled([
        asked(ORGANIZATION_A, reader, START_MS + 1),
      ]);
      const forB = await asked(ORGANIZATION_B, reader, START_MS + 2);
      const forAAfter = await asked(ORGANIZATION_A, reader, START_MS + 3);

      expect(failedForA[0].status).toBe("rejected");
      expect(forB).toBe(20);
      expect(forAAfter).toBe(12);
      expect(reader.countChanged).toHaveBeenCalledTimes(3);
    });

    it("lets a clock that stepped back make only the organization it was read for stale", async () => {
      const reader = aReaderCounting([1, 2, 3]);
      await asked(ORGANIZATION_A, reader, START_MS);
      await asked(ORGANIZATION_B, reader, START_MS - 10);

      const forA = await asked(ORGANIZATION_A, reader, START_MS - 5);
      const forB = await asked(ORGANIZATION_B, reader, START_MS - 10 + 1);

      expect(forA).toBe(3);
      expect(forB).toBe(2);
    });
  });
});

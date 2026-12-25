import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AttemptDeadlineError,
  SettlementDeadlineError,
  requireDeadlineMilliseconds,
  runWithinDeadline,
} from "../src/provisioning-deadline.js";
import type { Deadline } from "../src/provisioning-deadline.js";
import { rejectionOf } from "./support/rejection-of.js";

const LIMIT_MS = 1_000;
const ATTEMPT: Deadline = {
  milliseconds: LIMIT_MS,
  expiredWith: () => new AttemptDeadlineError(),
};

const unhandled: unknown[] = [];
const recordUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

beforeEach(() => {
  vi.useFakeTimers();
  unhandled.length = 0;
  process.on("unhandledRejection", recordUnhandled);
});

afterEach(() => {
  process.off("unhandledRejection", recordUnhandled);
  vi.useRealTimers();
});

describe("runWithinDeadline", () => {
  it("answers what the work answers when it is in time, and leaves no timer behind", async () => {
    const answer = await runWithinDeadline(ATTEMPT, () =>
      Promise.resolve("answered"),
    );

    expect(answer).toBe("answered");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects with the work's own failure when it is in time, and leaves no timer behind", async () => {
    const failure = new Error("the work failed");

    const rejected = await rejectionOf(
      runWithinDeadline(ATTEMPT, () => Promise.reject(failure)),
    );

    expect(rejected).toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects with the deadline's error one millisecond after the limit, and not before, for work that never answers", async () => {
    const pending = rejectionOf(
      runWithinDeadline(ATTEMPT, () => new Promise<never>(() => undefined)),
    );

    await vi.advanceTimersByTimeAsync(LIMIT_MS - 1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(await pending).toBeInstanceOf(AttemptDeadlineError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts the signal with the deadline's own error as its reason, and not before the limit", async () => {
    let seen: AbortSignal | undefined;
    const pending = rejectionOf(
      runWithinDeadline(ATTEMPT, (signal) => {
        seen = signal;
        return new Promise<never>(() => undefined);
      }),
    );

    await vi.advanceTimersByTimeAsync(LIMIT_MS - 1);
    expect(seen?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    const rejected = await pending;
    expect(seen?.aborted).toBe(true);
    expect(seen?.reason).toBe(rejected);
  });

  it("rejects with the deadline's error, not the transport's, when the abort makes the work fail too", async () => {
    const pending = rejectionOf(
      runWithinDeadline(
        ATTEMPT,
        (signal) =>
          new Promise<never>((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              reject(new TypeError("fetch failed"));
            });
          }),
      ),
    );

    await vi.advanceTimersByTimeAsync(LIMIT_MS);

    expect(await pending).toBeInstanceOf(AttemptDeadlineError);
  });

  it("leaves no unhandled rejection when abandoned work rejects after the limit, whether it looks at the signal or not", async () => {
    const pending = rejectionOf(
      runWithinDeadline(
        ATTEMPT,
        () =>
          new Promise<never>((_resolve, reject) => {
            setTimeout(() => {
              reject(new Error("late failure"));
            }, LIMIT_MS * 3);
          }),
      ),
    );

    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    await pending;
    await vi.advanceTimersByTimeAsync(LIMIT_MS * 3);
    await vi.advanceTimersByTimeAsync(0);

    expect(unhandled).toEqual([]);
  });

  it("does not use the answer of work that comes after the limit", async () => {
    const pending = rejectionOf(
      runWithinDeadline(
        ATTEMPT,
        () =>
          new Promise<string>((resolve) => {
            setTimeout(() => {
              resolve("too late");
            }, LIMIT_MS * 2);
          }),
      ),
    );

    await vi.advanceTimersByTimeAsync(LIMIT_MS);

    expect(await pending).toBeInstanceOf(AttemptDeadlineError);
    await vi.advanceTimersByTimeAsync(LIMIT_MS * 2);
    expect(unhandled).toEqual([]);
  });

  it("gives each call its own signal and its own timer, so one call's limit cannot end another's", async () => {
    const signals: AbortSignal[] = [];
    const firstWork = (signal: AbortSignal): Promise<never> => {
      signals.push(signal);
      return new Promise<never>(() => undefined);
    };
    const first = rejectionOf(runWithinDeadline(ATTEMPT, firstWork));
    await vi.advanceTimersByTimeAsync(LIMIT_MS / 2);
    const second = rejectionOf(runWithinDeadline(ATTEMPT, firstWork));

    await vi.advanceTimersByTimeAsync(LIMIT_MS / 2);

    expect(await first).toBeInstanceOf(AttemptDeadlineError);
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(LIMIT_MS / 2);
    expect(await second).toBeInstanceOf(AttemptDeadlineError);
  });

  it("rejects with the failure of work that throws before it returns a promise, and leaves no timer behind", async () => {
    const failure = new Error("thrown at once");

    const rejected = await rejectionOf(
      runWithinDeadline(ATTEMPT, () => {
        throw failure;
      }),
    );

    expect(rejected).toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the deadline errors", () => {
  it.each([
    ["the attempt's", new AttemptDeadlineError(), "AttemptDeadlineError"],
    [
      "the settlement's",
      new SettlementDeadlineError(),
      "SettlementDeadlineError",
    ],
  ])(
    "name themselves, for the one thing an operator's log keeps of %s",
    (_name, error, name) => {
      expect(error.name).toBe(name);
      expect(error).toBeInstanceOf(Error);
    },
  );
});

describe("requireDeadlineMilliseconds", () => {
  it.each([1, 5_000, 2_147_483_647])("keeps %i", (milliseconds) => {
    expect(requireDeadlineMilliseconds("limit", milliseconds)).toBe(
      milliseconds,
    );
  });

  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])(
    "refuses %s, naming the option",
    (milliseconds) => {
      expect(() =>
        requireDeadlineMilliseconds("theLimit", milliseconds),
      ).toThrow(/theLimit/);
    },
  );
});

import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  guardedByPlatformMailCeiling,
  MAIL_REFUSED_BY_PLATFORM_CEILING,
  PLATFORM_MAIL_CEILING_DEADLINE_MS,
} from "@/lib/server/mail/platform-mail-ceiling";
import {
  MAIL_FAILURE_KINDS,
  type MailMessage,
  type MailOutcome,
} from "@/lib/server/mail/mail-sender";
import { UNAVAILABLE_CAUSES } from "@/lib/server/rate-limit/enforce-rate-limit";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import {
  E2E_RATE_LIMIT_POLICY_FLAG,
  E2E_MAIL_SENT_CEILING,
  MAIL_SENT_CEILING,
} from "@/lib/server/rate-limit/limit-policy";

import {
  currentPlatformCeilingStore,
  freshPlatformCeilingStore,
} from "../../../support/platform-ceiling-store";

/**
 * M23 W3 S3, adversarial, at the decorator: what a caller can tell the wrapped send from the bare one, the count at its
 * edges, a counter that answers late, wrongly or never, and what the two lines may hold. The counter is the platform
 * store's fake of the setup, scripted through `recordHits`; the inner sender is a stub the test reads.
 */
const DIGEST_SECRET = "00".repeat(32);
const ENVIRONMENT = { DIGEST_SECRET };
const FIGURE = MAIL_SENT_CEILING.figure;
const MS_PER_DAY = 86_400_000;
const MESSAGE: MailMessage = { key: "k/1", subject: "s", text: "t" };
const ACCEPTED: MailOutcome = { ok: true };
const LABEL = "[platform-ceiling]";

type Send = (message: MailMessage) => Promise<MailOutcome>;

function spiesOnTheConsole() {
  return {
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
    info: vi.spyOn(console, "info").mockImplementation(() => undefined),
    log: vi.spyOn(console, "log").mockImplementation(() => undefined),
  };
}

function everyCall(console_: ReturnType<typeof spiesOnTheConsole>) {
  return [
    ...console_.warn.mock.calls,
    ...console_.error.mock.calls,
    ...console_.info.mock.calls,
    ...console_.log.mock.calls,
  ];
}

function innerSender(outcome: MailOutcome = ACCEPTED) {
  return vi.fn<Send>(() => Promise.resolve(outcome));
}

/** A counter's reply of any kind, the port's own promise broken on purpose: the one place a type is bent. */
function replyOfAnyKind(value: unknown): Promise<readonly number[]> {
  return Promise.resolve(value as readonly number[]);
}

const tick = async (count: number): Promise<void> => {
  for (let step = 0; step < count; step += 1) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-07-15T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const outcomeArbitrary: fc.Arbitrary<MailOutcome> = fc.oneof(
  fc.constant<MailOutcome>({ ok: true }),
  fc.constantFrom(...MAIL_FAILURE_KINDS).map(
    (kind): MailOutcome => ({
      ok: false,
      kind,
    }),
  ),
  fc
    .tuple(
      fc.constantFrom(...MAIL_FAILURE_KINDS),
      fc.integer({ min: 100, max: 599 }),
    )
    .map(([kind, status]): MailOutcome => ({ ok: false, kind, status })),
);

describe("what a caller can tell the wrapped send from the bare one, below the ceiling", () => {
  it("hands over the very message and gives back the very outcome, over every message shape and outcome kind", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          key: fc.stringMatching(/^[\x21-\x7e]{1,40}$/),
          subject: fc.string({ minLength: 1, maxLength: 60 }),
          text: fc.string({ minLength: 1, maxLength: 200 }),
        }),
        fc.option(fc.string({ minLength: 1, maxLength: 80 }), {
          nil: undefined,
        }),
        outcomeArbitrary,
        fc.boolean(),
        async (base, html, outcome, shouldFreeze) => {
          const message: MailMessage =
            html === undefined ? base : { ...base, html };
          const before = JSON.stringify(message);
          if (shouldFreeze) Object.freeze(message);
          const frozenOutcome = Object.freeze({ ...outcome });
          const inner = innerSender(frozenOutcome);

          const answered = await guardedByPlatformMailCeiling(
            inner,
            ENVIRONMENT,
          )(message);

          expect(answered).toBe(frozenOutcome);
          expect(inner).toHaveBeenCalledTimes(1);
          expect(inner.mock.calls[0]?.[0]).toBe(message);
          expect(JSON.stringify(message)).toBe(before);
          expect(Object.isFrozen(message)).toBe(shouldFreeze);
        },
      ),
      { seed: 23_030_301, numRuns: 150 },
    );
  });

  it("counts one hit in one bucket for each send, in the one key of the day, and nothing else", async () => {
    spiesOnTheConsole();
    const recordHits = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const send = guardedByPlatformMailCeiling(innerSender(), ENVIRONMENT);

    for (let sent = 0; sent < 5; sent += 1) await send(MESSAGE);

    expect(recordHits).toHaveBeenCalledTimes(5);
    const buckets = recordHits.mock.calls.map(([argument]) => argument);
    expect(buckets.every((bucket) => bucket.length === 1)).toBe(true);
    expect(new Set(buckets.map(([bucket]) => bucket?.key)).size).toBe(1);
    expect(
      new Set(buckets.map(([bucket]) => bucket?.window.startsAt.getTime()))
        .size,
    ).toBe(1);
    const window = buckets[0]?.[0]?.window;
    expect(
      (window?.endsAt.getTime() ?? 0) - (window?.startsAt.getTime() ?? 0),
    ).toBe(MS_PER_DAY);
  });

  it("rejects with the inner sender's own reason, and counts the send that then failed", async () => {
    spiesOnTheConsole();
    const recordHits = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const reason = new Error("the inner sender broke");

    const failure = guardedByPlatformMailCeiling(
      vi.fn<Send>(() => Promise.reject(reason)),
      ENVIRONMENT,
    )(MESSAGE);

    await expect(failure).rejects.toBe(reason);
    expect(recordHits).toHaveBeenCalledTimes(1);
  });

  it("turns an inner sender's synchronous throw into a rejection: a documented difference, harmless to callers that await", async () => {
    spiesOnTheConsole();
    const reason = new Error("thrown at the call");
    const bare = vi.fn<Send>(() => {
      throw reason;
    });

    expect(() => bare(MESSAGE)).toThrow(reason);
    const wrapped = guardedByPlatformMailCeiling(bare, ENVIRONMENT);
    let returned: Promise<MailOutcome> | undefined;
    expect(() => {
      returned = wrapped(MESSAGE);
    }).not.toThrow();
    await expect(returned).rejects.toBe(reason);
  });

  it("reads the message after the count and not at the call: a change made at once after `send` returns is seen by the inner sender (documented, low)", async () => {
    spiesOnTheConsole();
    const message = { ...MESSAGE, subject: "as called" };
    const seen: string[] = [];
    const inner = vi.fn<Send>((given) => {
      seen.push(given.subject);
      return Promise.resolve(ACCEPTED);
    });
    await inner(message);
    message.subject = "changed";

    const pending = guardedByPlatformMailCeiling(inner, ENVIRONMENT)(message);
    message.subject = "changed again";
    await pending;

    expect(seen).toEqual(["as called", "changed again"]);
  });

  it("never rejects of its own accord, whatever the counter does, so the callers' try blocks have nothing new to catch", async () => {
    spiesOnTheConsole();
    const store = currentPlatformCeilingStore();
    const behaviours: (() => Promise<readonly number[]>)[] = [
      () => Promise.reject(new Error("down")),
      () => Promise.resolve([]),
      () => replyOfAnyKind(undefined),
      () => Promise.resolve([Number.NaN]),
      () => {
        throw new Error("thrown at the call");
      },
      () => Promise.resolve([FIGURE + 1]),
    ];

    for (const behaviour of behaviours) {
      vi.spyOn(store, "recordHits").mockImplementation(behaviour);
      await expect(
        guardedByPlatformMailCeiling(innerSender(), ENVIRONMENT)(MESSAGE),
      ).resolves.toBeDefined();
    }
  });
});

describe("the count at its edges", () => {
  it("allows the first 400 mails of each UTC day and refuses the rest, over days of 0 to 450 mails, two senders sharing the bucket, near midnight or spread", async () => {
    spiesOnTheConsole();
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 450 }), {
          minLength: 3,
          maxLength: 3,
        }),
        fc.boolean(),
        async (perDay, isSpread) => {
          freshPlatformCeilingStore();
          const inners = [innerSender(), innerSender()];
          const senders = inners.map((inner) =>
            guardedByPlatformMailCeiling(inner, ENVIRONMENT),
          );
          const firstDay = Date.UTC(2026, 6, 15);

          for (const [dayIndex, count] of perDay.entries()) {
            const startsAt = firstDay + dayIndex * MS_PER_DAY;
            let allowed = 0;
            for (let index = 0; index < count; index += 1) {
              const offset = isSpread
                ? Math.floor((index * (MS_PER_DAY - 1)) / Math.max(count, 1))
                : index < count / 2
                  ? index
                  : MS_PER_DAY - (count - index);
              vi.setSystemTime(new Date(startsAt + offset));
              const answered = await senders[index % 2]?.(MESSAGE);
              expect(answered === MAIL_REFUSED_BY_PLATFORM_CEILING).toBe(
                index >= FIGURE,
              );
              if (answered === ACCEPTED) allowed += 1;
            }
            expect(allowed).toBe(Math.min(count, FIGURE));
          }
          const reachedInner = inners.reduce(
            (total, inner) => total + inner.mock.calls.length,
            0,
          );
          expect(reachedInner).toBe(
            perDay.reduce((total, count) => total + Math.min(count, FIGURE), 0),
          );
        },
      ),
      { seed: 23_030_302, numRuns: 12 },
    );
  });

  it("holds the 400th and 401st at the instants either side of midnight UTC: 23:59:59.999 is the old day's, 00:00:00.000 the new one's", async () => {
    spiesOnTheConsole();
    const inner = innerSender();
    const send = guardedByPlatformMailCeiling(inner, ENVIRONMENT);
    const midnight = Date.UTC(2026, 6, 16);
    vi.setSystemTime(new Date(midnight - 1));
    for (let sent = 0; sent < FIGURE; sent += 1) await send(MESSAGE);

    const lastOfTheOldDay = await send(MESSAGE);
    vi.setSystemTime(new Date(midnight));
    const firstOfTheNewDay = await send(MESSAGE);

    expect(lastOfTheOldDay).toBe(MAIL_REFUSED_BY_PLATFORM_CEILING);
    expect(firstOfTheNewDay).toBe(ACCEPTED);
  });

  it.each([
    [0, 1],
    [0, 30],
    [FIGURE - 5, 12],
    [FIGURE - 1, 7],
    [FIGURE, 9],
    [FIGURE + 3, 4],
  ])(
    "lets exactly the mails that fit through when %i are counted and %i more are sent at once, whichever answers first",
    async (alreadyCounted, concurrent) => {
      spiesOnTheConsole();
      const store = currentPlatformCeilingStore();
      const realRecordHits = store.recordHits.bind(store);
      const inner = innerSender();
      const send = guardedByPlatformMailCeiling(inner, ENVIRONMENT);
      for (let sent = 0; sent < alreadyCounted; sent += 1) await send(MESSAGE);
      inner.mockClear();
      let call = 0;
      vi.spyOn(store, "recordHits").mockImplementation(async (buckets) => {
        const answers = await realRecordHits(buckets);
        call += 1;
        await tick(((call * 7919) % 13) + (concurrent - call));
        return answers;
      });

      const outcomes = await Promise.all(
        Array.from({ length: concurrent }, () => send(MESSAGE)),
      );

      const fits = Math.max(0, Math.min(concurrent, FIGURE - alreadyCounted));
      expect(outcomes.filter((outcome) => outcome === ACCEPTED)).toHaveLength(
        fits,
      );
      expect(
        outcomes.filter(
          (outcome) => outcome === MAIL_REFUSED_BY_PLATFORM_CEILING,
        ),
      ).toHaveLength(concurrent - fits);
      expect(inner).toHaveBeenCalledTimes(fits);
    },
  );

  it("sends 460 at once on a fresh day and lets exactly 400 through", async () => {
    spiesOnTheConsole();
    const inner = innerSender();
    const send = guardedByPlatformMailCeiling(inner, ENVIRONMENT);

    const outcomes = await Promise.all(
      Array.from({ length: 460 }, () => send(MESSAGE)),
    );

    expect(inner).toHaveBeenCalledTimes(FIGURE);
    expect(outcomes.filter((outcome) => outcome !== ACCEPTED)).toHaveLength(60);
  });
});

describe("a counter that answers wrongly", () => {
  const GARBAGE: readonly [string, unknown][] = [
    ["no counts", []],
    ["a count of zero", [0]],
    ["a negative count", [-1]],
    ["NaN", [Number.NaN]],
    ["a fraction", [1.5]],
    ["a text number", ["999"]],
    ["infinity", [Number.POSITIVE_INFINITY]],
    ["null in the list", [null]],
    ["undefined in the list", [undefined]],
    ["a boolean in the list", [true]],
    ["a nested list", [[999]]],
    ["null", null],
    ["undefined", undefined],
    ["a bare number over the figure", FIGURE + 1],
    ["an array-like object", { 0: FIGURE + 1, length: 1 }],
  ];

  it.each(GARBAGE)(
    "sends the mail and writes one line of a closed cause, never a refusal, for %s",
    async (_label, answer) => {
      const console_ = spiesOnTheConsole();
      vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockImplementation(
        () => replyOfAnyKind(answer),
      );
      const inner = innerSender();

      const outcome = await guardedByPlatformMailCeiling(
        inner,
        ENVIRONMENT,
      )(MESSAGE);

      expect(outcome).toBe(ACCEPTED);
      expect(inner).toHaveBeenCalledTimes(1);
      expect(console_.warn).not.toHaveBeenCalled();
      expect(console_.error).toHaveBeenCalledTimes(1);
      expect(console_.error.mock.calls[0]).toEqual([
        LABEL,
        {
          event: "platform-ceiling-unavailable",
          ceiling: MAIL_SENT_CEILING.name,
          cause: "store-failed",
        },
      ]);
    },
  );

  it.each([
    [[FIGURE], "allowed"],
    [[FIGURE + 1], "refused"],
    [[Number.MAX_SAFE_INTEGER], "refused"],
    [[2 ** 60], "refused"],
    [[1, FIGURE + 999], "allowed"],
  ] as const)(
    "reads the first count alone, as a whole number: %j is %s",
    async (answer, verdict) => {
      spiesOnTheConsole();
      vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockResolvedValue(
        answer,
      );
      const inner = innerSender();

      const outcome = await guardedByPlatformMailCeiling(
        inner,
        ENVIRONMENT,
      )(MESSAGE);

      expect(outcome === MAIL_REFUSED_BY_PLATFORM_CEILING).toBe(
        verdict === "refused",
      );
      expect(inner).toHaveBeenCalledTimes(verdict === "refused" ? 0 : 1);
    },
  );
});

describe("a database without the table or the grant (D8: sent, one line each)", () => {
  it.each([
    ["42P01", 'relation "platform_rate_limit_counters" does not exist'],
    ["42501", "permission denied for table platform_rate_limit_counters"],
    ["57P01", "terminating connection due to administrator command"],
    [undefined, "fetch failed"],
  ])(
    "sends the mail and names the cause as the counter's own failure for code %s, with none of the database's words",
    async (code, message) => {
      const console_ = spiesOnTheConsole();
      vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
        Object.assign(new Error(message), code === undefined ? {} : { code }),
      );
      const inner = innerSender();

      const outcome = await guardedByPlatformMailCeiling(
        inner,
        ENVIRONMENT,
      )(MESSAGE);

      expect(outcome).toBe(ACCEPTED);
      expect(console_.error.mock.calls).toEqual([
        [
          LABEL,
          {
            event: "platform-ceiling-unavailable",
            ceiling: MAIL_SENT_CEILING.name,
            cause: "store-failed",
          },
        ],
      ]);
      expect(JSON.stringify(everyCall(console_))).not.toMatch(
        /platform_rate_limit_counters|permission denied|terminating|fetch failed/,
      );
    },
  );
});

describe("a counter that answers late", () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date("2026-07-15T12:00:00Z"));
  });

  async function settle(): Promise<void> {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }

  it("sends at the deadline when the counter rejects later, and the late rejection is handled: no unhandled rejection, one line", async () => {
    const console_ = spiesOnTheConsole();
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    try {
      vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockReturnValue(
        new Promise((_resolve, reject) => {
          setTimeout(() => {
            reject(new Error("late LATE-MARKER"));
          }, 1500);
        }),
      );
      const inner = innerSender();

      const pending = guardedByPlatformMailCeiling(inner, ENVIRONMENT)(MESSAGE);
      await vi.advanceTimersByTimeAsync(PLATFORM_MAIL_CEILING_DEADLINE_MS);
      expect(await pending).toBe(ACCEPTED);
      await vi.advanceTimersByTimeAsync(1000);
      await settle();

      expect(unhandled).toEqual([]);
      expect(inner).toHaveBeenCalledTimes(1);
      expect(everyCall(console_)).toHaveLength(1);
      expect(JSON.stringify(everyCall(console_))).not.toContain("LATE-MARKER");
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("does not take back a mail already sent when the count arrives later over the figure, and writes no refusal for it", async () => {
    const console_ = spiesOnTheConsole();
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockReturnValue(
      new Promise((resolve) => {
        setTimeout(() => {
          resolve([FIGURE + 1]);
        }, 1500);
      }),
    );
    const inner = innerSender();

    const pending = guardedByPlatformMailCeiling(inner, ENVIRONMENT)(MESSAGE);
    await vi.advanceTimersByTimeAsync(PLATFORM_MAIL_CEILING_DEADLINE_MS);
    expect(await pending).toBe(ACCEPTED);
    await vi.advanceTimersByTimeAsync(1000);
    await settle();

    expect(inner).toHaveBeenCalledTimes(1);
    expect(console_.warn).not.toHaveBeenCalled();
    expect(console_.error).toHaveBeenCalledTimes(1);
    expect(console_.error.mock.calls[0]?.[1]).toMatchObject({
      cause: "deadline-passed",
    });
  });

  it.each([
    [PLATFORM_MAIL_CEILING_DEADLINE_MS - 1, "refused"],
    [PLATFORM_MAIL_CEILING_DEADLINE_MS + 1, "sent"],
  ] as const)(
    "judges a count that arrives at %i ms by what it says when it is in time, and sends when it is not",
    async (arrivesAt, verdict) => {
      spiesOnTheConsole();
      vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockReturnValue(
        new Promise((resolve) => {
          setTimeout(() => {
            resolve([FIGURE + 1]);
          }, arrivesAt);
        }),
      );
      const inner = innerSender();

      const pending = guardedByPlatformMailCeiling(inner, ENVIRONMENT)(MESSAGE);
      await vi.advanceTimersByTimeAsync(PLATFORM_MAIL_CEILING_DEADLINE_MS + 5);

      expect((await pending) === MAIL_REFUSED_BY_PLATFORM_CEILING).toBe(
        verdict === "refused",
      );
      expect(inner).toHaveBeenCalledTimes(verdict === "refused" ? 0 : 1);
    },
  );

  it("waits for each send its own 1,000 ms and no more: concurrent sends wait together, serial sends wait in turn (the numbers a caller's budget is built from)", async () => {
    spiesOnTheConsole();
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockReturnValue(
      new Promise(() => undefined),
    );
    const send = guardedByPlatformMailCeiling(innerSender(), ENVIRONMENT);

    const together = Promise.all([send(MESSAGE), send(MESSAGE), send(MESSAGE)]);
    await vi.advanceTimersByTimeAsync(PLATFORM_MAIL_CEILING_DEADLINE_MS);
    await expect(together).resolves.toHaveLength(3);

    const startedAt = Date.now();
    for (let serial = 0; serial < 3; serial += 1) {
      const one = send(MESSAGE);
      await vi.advanceTimersByTimeAsync(PLATFORM_MAIL_CEILING_DEADLINE_MS);
      await one;
    }
    expect(Date.now() - startedAt).toBe(3 * PLATFORM_MAIL_CEILING_DEADLINE_MS);
  });

  it("leaves no timer behind once the count has answered", async () => {
    spiesOnTheConsole();
    await guardedByPlatformMailCeiling(innerSender(), ENVIRONMENT)(MESSAGE);

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the two lines", () => {
  const SECRET = "SECRET-MARKER-7731 lead@private.example";

  const hostileThrown: fc.Arbitrary<unknown> = fc.oneof(
    fc.anything(),
    fc.constant(new Error(SECRET)),
    fc.constant(SECRET),
    fc.constant({ message: SECRET, toString: () => SECRET }),
    fc.constant(Object.assign(new Error("x"), { name: SECRET, cause: SECRET })),
    fc.constant(
      new Proxy(
        {},
        {
          get() {
            throw new Error(SECRET);
          },
        },
      ),
    ),
    fc.constant(Symbol(SECRET)),
  );

  it("holds an event, the ceiling and a closed cause, whatever the counter throws or rejects with, and never what was thrown", async () => {
    await fc.assert(
      fc.asyncProperty(
        hostileThrown,
        fc.boolean(),
        async (thrown, isSynchronous) => {
          const console_ = spiesOnTheConsole();
          vi.spyOn(
            currentPlatformCeilingStore(),
            "recordHits",
          ).mockImplementation(
            isSynchronous
              ? () => {
                  throw thrown;
                }
              : async () => {
                  await Promise.resolve();
                  throw thrown;
                },
          );
          const inner = innerSender();

          const outcome = await guardedByPlatformMailCeiling(
            inner,
            ENVIRONMENT,
          )(MESSAGE);

          expect(outcome).toBe(ACCEPTED);
          const calls = everyCall(console_);
          expect(calls).toHaveLength(1);
          const call: unknown[] = calls[0] ?? [];
          const label = call[0];
          const line = call[1];
          expect(label).toBe(LABEL);
          expect(Object.keys(line as object).sort()).toEqual([
            "cause",
            "ceiling",
            "event",
          ]);
          expect(line).toMatchObject({
            event: "platform-ceiling-unavailable",
            ceiling: MAIL_SENT_CEILING.name,
          });
          expect(UNAVAILABLE_CAUSES).toContain(
            (line as { cause: never }).cause,
          );
          expect(JSON.stringify(calls)).not.toMatch(
            /SECRET-MARKER|private\.example/,
          );
          vi.restoreAllMocks();
        },
      ),
      { seed: 23_030_303, numRuns: 120 },
    );
  });

  it.each([
    ["no secret at all", {}],
    ["an empty secret", { DIGEST_SECRET: "" }],
    ["a short secret", { DIGEST_SECRET: "ab" }],
    ["a secret that is not hex", { DIGEST_SECRET: `zz${SECRET}` }],
    ["a secret of the wrong length", { DIGEST_SECRET: "00".repeat(7) }],
  ])(
    "sends with one line and never prints the secret, for %s",
    async (_label, environment) => {
      const console_ = spiesOnTheConsole();
      const inner = innerSender();

      const outcome = await guardedByPlatformMailCeiling(
        inner,
        environment,
      )(MESSAGE);

      expect(outcome).toBe(ACCEPTED);
      expect(everyCall(console_)).toHaveLength(1);
      expect(console_.error.mock.calls[0]?.[1]).toMatchObject({
        event: "platform-ceiling-unavailable",
        cause: "digester-unusable",
      });
      expect(JSON.stringify(everyCall(console_))).not.toContain(
        "SECRET-MARKER",
      );
    },
  );

  it.each([
    [
      "the flag beside CLIENT_NETWORK_SOURCE",
      {
        [E2E_RATE_LIMIT_POLICY_FLAG]: "1",
        [CLIENT_NETWORK_SOURCE_VARIABLE]: "x-real-ip",
      },
      "policy-misconfigured",
      "none",
    ],
  ])(
    "sends with one line for %s, naming no ceiling",
    async (_label, extra, cause, ceiling) => {
      const console_ = spiesOnTheConsole();
      const recordHits = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
      const inner = innerSender();

      const outcome = await guardedByPlatformMailCeiling(inner, {
        ...ENVIRONMENT,
        ...extra,
      })(MESSAGE);

      expect(outcome).toBe(ACCEPTED);
      expect(recordHits).not.toHaveBeenCalled();
      expect(console_.error.mock.calls).toEqual([
        [LABEL, { event: "platform-ceiling-unavailable", ceiling, cause }],
      ]);
    },
  );

  it.each([
    ["1", "twin"],
    ["0", "production"],
    ["true", "production"],
    ["", "production"],
    [" 1", "production"],
    ["1 ", "production"],
  ])(
    "chooses by the flag %j as the mint does: only the text 1 is the twin, whose figure is far past 400",
    async (flag, which) => {
      spiesOnTheConsole();
      const inner = innerSender();
      const send = guardedByPlatformMailCeiling(inner, {
        ...ENVIRONMENT,
        [E2E_RATE_LIMIT_POLICY_FLAG]: flag,
      });
      let last: MailOutcome = ACCEPTED;
      for (let sent = 0; sent <= FIGURE; sent += 1) last = await send(MESSAGE);

      expect(last === ACCEPTED).toBe(which === "twin");
      expect(E2E_MAIL_SENT_CEILING.figure).toBeGreaterThan(FIGURE);
    },
  );

  it("writes one error line for each mail while the counter is down, 400 for 400 mails, and one warning for each refused mail past the figure: no throttle (documented)", async () => {
    const console_ = spiesOnTheConsole();
    const down = vi
      .spyOn(currentPlatformCeilingStore(), "recordHits")
      .mockRejectedValue(new Error("0058 is not applied"));
    const send = guardedByPlatformMailCeiling(innerSender(), ENVIRONMENT);

    for (let sent = 0; sent < FIGURE; sent += 1) await send(MESSAGE);

    expect(console_.error).toHaveBeenCalledTimes(FIGURE);
    expect(
      new Set(console_.error.mock.calls.map((call) => JSON.stringify(call)))
        .size,
    ).toBe(1);

    down.mockRestore();
    console_.warn.mockClear();
    for (let sent = 0; sent < FIGURE + 25; sent += 1) await send(MESSAGE);
    expect(console_.warn).toHaveBeenCalledTimes(25);
  });

  it("still sends, with no line, when every console method throws", async () => {
    for (const method of ["warn", "error", "info", "log"] as const) {
      vi.spyOn(console, method).mockImplementation(() => {
        throw new Error("console is closed");
      });
    }
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
      new Error("down"),
    );
    const inner = innerSender();

    await expect(
      guardedByPlatformMailCeiling(inner, ENVIRONMENT)(MESSAGE),
    ).resolves.toBe(ACCEPTED);
  });
});

describe("what a send is worth to the ceiling", () => {
  it("counts an attempt, not a delivery: a mail the sender refuses unsent, or a provider that is unreachable, spends the day's figure all the same (documented)", async () => {
    spiesOnTheConsole();
    const failing = innerSender({ ok: false, kind: "unreachable" });
    const send = guardedByPlatformMailCeiling(failing, ENVIRONMENT);
    for (let attempt = 0; attempt < FIGURE; attempt += 1) await send(MESSAGE);

    const afterTheProviderReturns = guardedByPlatformMailCeiling(
      innerSender(),
      ENVIRONMENT,
    );

    expect(await afterTheProviderReturns(MESSAGE)).toBe(
      MAIL_REFUSED_BY_PLATFORM_CEILING,
    );
  });

  it("answers a refused unsendable message with the quota answer, where the bare sender answers refused: the kind a caller reads changes past the figure (documented)", async () => {
    spiesOnTheConsole();
    const unsendable = { ...MESSAGE, key: "not sendable" };
    const sender = guardedByPlatformMailCeiling(
      innerSender({ ok: false, kind: "refused" }),
      ENVIRONMENT,
    );
    expect(await sender(unsendable)).toEqual({ ok: false, kind: "refused" });
    for (let attempt = 0; attempt < FIGURE; attempt += 1) await sender(MESSAGE);

    expect(await sender(unsendable)).toBe(MAIL_REFUSED_BY_PLATFORM_CEILING);
  });
});

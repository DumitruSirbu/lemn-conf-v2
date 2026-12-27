import { fc, test as propertyTest } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  DirectoryNames,
  LiveNameDirectory,
} from "../src/live-name-directory.js";
import { NeonProvisioningStore } from "../src/neon-provisioning-store.js";
import type {
  AttemptFailureFact,
  NeonProvisioningStoreOptions,
} from "../src/neon-provisioning-store.js";
import {
  ATTEMPT_DEADLINE_MS,
  AttemptDeadlineError,
  SETTLEMENT_DEADLINE_MS,
  requireDeadlineMilliseconds,
  runWithinDeadline,
} from "../src/provisioning-deadline.js";
import { PROVISIONING_STEP_ORDER } from "../src/provisioning-batch.js";
import { ProvisioningStoreError } from "../src/provisioning-store-error.js";
import type { ProvisioningOutcome } from "../src/provisioning-store.js";
import { drawReplyOf } from "./support/draw-reply.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import { provisioningRequestOf } from "./support/provisioning-contract.js";
import {
  PLATFORM_SIGN_UP_HOST,
  TENANT_APEX,
  TOKEN_HASH,
  rowReplyOf,
  slugReplyOf,
} from "./support/qa-m23-w4-store-world.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  NO_ROWS,
  answerWith,
  coldStartReply,
  driverRequests,
  failsLater,
  installScriptedFetch,
  neverAnswers,
  requestLog,
  requestSignals,
  resetScriptedFetch,
  restoreFetch,
  rowsReply,
  transactionReply,
} from "./support/scripted-neon-fetch.js";
import type { Responder, SentRequest } from "./support/scripted-neon-fetch.js";

/**
 * Adversarial QA of M23 W4b-S1, the deadlines (plan D6, section 4.3, 12 SU-5; parent W4 conditions, "Time limits").
 * Everything is played on a faked clock over the real Neon driver with only its network call replaced, with a transport
 * that honours an abort and with one that ignores it.
 */
const request = provisioningRequestOf(TOKEN_HASH);
const OTHER_HASH = "ab".repeat(32);
const STATEMENTS_OF_THE_BATCH = PROVISIONING_STEP_ORDER.length + 1;

const unhandled: unknown[] = [];
const recordUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

class StubDirectory implements LiveNameDirectory {
  readonly asked: DirectoryNames[] = [];
  answer: () => Promise<boolean> = () => Promise.resolve(false);

  holdsSlugOrHost(names: DirectoryNames): Promise<boolean> {
    requestLog.push({ kind: "directory" });
    this.asked.push(names);
    return this.answer();
  }
}

let directory: StubDirectory;
const facts: AttemptFailureFact[] = [];

function newStore(
  extra: Partial<NeonProvisioningStoreOptions> = {},
): NeonProvisioningStore {
  return new NeonProvisioningStore({
    tenantApex: TENANT_APEX,
    platformSignUpHost: PLATFORM_SIGN_UP_HOST,
    directory,
    connectionUrl: WELL_FORMED_UNREACHABLE_VALUE,
    mintId: () => "mintedId0000000000001",
    onAttemptFailure: (fact) => {
      facts.push(fact);
    },
    ...extra,
  });
}

function startOver(): void {
  resetScriptedFetch();
  directory = new StubDirectory();
  facts.length = 0;
  unhandled.length = 0;
  vi.clearAllTimers();
}

beforeEach(() => {
  vi.useFakeTimers();
  startOver();
  process.on("unhandledRejection", recordUnhandled);
});

afterEach(() => {
  process.off("unhandledRejection", recordUnhandled);
  vi.useRealTimers();
  restoreFetch();
});

type StepName = "read-row" | "read-slug" | "draw-id" | "batch";

function stepOf({ kind, statements }: SentRequest): StepName {
  if (kind === "transaction") return "batch";
  const text = statements[0]?.text ?? "";
  if (text.includes("nextval")) return "draw-id";
  if (text.startsWith("select slug from")) return "read-slug";
  return "read-row";
}

function hashOf({ statements }: SentRequest): unknown {
  return statements[0]?.params[0];
}

function after(
  milliseconds: number,
  answer: () => Response,
): Promise<Response> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(answer());
    }, milliseconds);
  });
}

/** What a timer of `milliseconds` really waits: a delay of zero is one millisecond, as `setTimeout` makes it. */
function waitOf(milliseconds: number): number {
  return Math.max(1, milliseconds);
}

function landed(): Response {
  return transactionReply(
    ...Array.from({ length: STATEMENTS_OF_THE_BATCH }, () => NO_ROWS),
  )(undefined as never) as Response;
}

function rowOf(kind: "live" | "consumed"): Response {
  return rowsReply(rowReplyOf(kind))(undefined as never) as Response;
}

function slugOf(): Response {
  return rowsReply(slugReplyOf("live"))(undefined as never) as Response;
}

function drawn(): Response {
  return rowsReply(drawReplyOf("42"))(undefined as never) as Response;
}

describe.each([
  ["honours the abort", true],
  ["ignores the abort", false],
] as const)("a transport that %s", (_label, honoursAbort) => {
  beforeEach(() => {
    installScriptedFetch({ honoursAbort });
  });

  describe("a batch that commits at an instant swept across the attempt and the settlement", () => {
    const sweptCase = fc.record({
      commitAt: fc.oneof(
        fc.integer({ min: 1, max: ATTEMPT_DEADLINE_MS + 4_800 }),
        fc.integer({
          min: ATTEMPT_DEADLINE_MS - 3,
          max: ATTEMPT_DEADLINE_MS + 3,
        }),
      ),
      slugMs: fc.integer({ min: 0, max: 1_500 }),
      directoryMs: fc.integer({ min: 0, max: 1_500 }),
      rowMs: fc.integer({ min: 0, max: 1_500 }),
    });

    propertyTest.prop([sweptCase], { numRuns: 120 })(
      "ends as go-to-login when it commits before the settlement's last read, as try-again otherwise, never as taken, and a second call then ends as go-to-login",
      async ({ commitAt, slugMs, directoryMs, rowMs }) => {
        startOver();
        vi.setSystemTime(0);
        const isCommitted = (): boolean => Date.now() >= commitAt;
        let isSettling = false;
        directory.answer = () =>
          new Promise<boolean>((resolve) => {
            setTimeout(
              () => {
                resolve(isCommitted());
              },
              isSettling ? directoryMs : 0,
            );
          });
        const respond: Responder = (sent) => {
          const step = stepOf(sent);
          if (step === "batch") return new Promise<Response>(() => undefined);
          if (step === "draw-id") return drawn();
          const delay = !isSettling ? 0 : step === "read-slug" ? slugMs : rowMs;
          return after(delay, () =>
            step === "read-slug"
              ? slugOf()
              : rowOf(isCommitted() ? "consumed" : "live"),
          );
        };
        answerWith(...Array.from({ length: 40 }, () => respond));
        const store = newStore();

        const first = store.provisionOrganization(request);
        first.catch(() => undefined);
        await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS - 1);
        isSettling = true;
        await vi.advanceTimersByTimeAsync(1);
        await vi.advanceTimersByTimeAsync(slugMs + directoryMs + rowMs + 20);
        const outcome = await first;

        const rowReadAt =
          ATTEMPT_DEADLINE_MS +
          waitOf(slugMs) +
          waitOf(directoryMs) +
          waitOf(rowMs);
        expect(outcome.kind).toBe(
          commitAt <= rowReadAt ? "go-to-login" : "try-again",
        );
        expect(outcome.kind).not.toBe("address-taken");
        expect(facts.map(({ errorType }) => errorType)).toEqual(
          outcome.kind === "try-again" ? ["AttemptDeadlineError"] : [],
        );
        expect(
          driverRequests().filter(({ kind }) => kind === "transaction"),
        ).toHaveLength(1);

        isSettling = false;
        vi.setSystemTime(Math.max(Date.now(), commitAt) + 1);
        const secondCall = store.provisionOrganization(request);
        await vi.advanceTimersByTimeAsync(10);
        const second = await secondCall;

        expect(second.kind).toBe("go-to-login");
        expect(
          driverRequests().filter(({ kind }) => kind === "transaction"),
        ).toHaveLength(1);
        expect(unhandled).toEqual([]);
      },
    );
  });

  describe("the draw and the send, when the deadline lands between them", () => {
    // Never below 2 ms: a fake timer of 0 ms waits 0 or 1 ms by whether it is set during a tick, which no oracle can state.
    const stepDelay = fc.oneof(
      fc.integer({ min: 2, max: ATTEMPT_DEADLINE_MS + 500 }),
      fc.constantFrom(
        2,
        3,
        ATTEMPT_DEADLINE_MS / 2,
        ATTEMPT_DEADLINE_MS - 2,
        ATTEMPT_DEADLINE_MS - 1,
        ATTEMPT_DEADLINE_MS,
        ATTEMPT_DEADLINE_MS + 1,
      ),
    );

    propertyTest.prop([stepDelay, stepDelay], { numRuns: 120 })(
      "sends the batch exactly when the row's read and the draw both answered before the limit, and never one later",
      async (readMs, drawMs) => {
        startOver();
        vi.setSystemTime(0);
        let rowReads = 0;
        const respond: Responder = (sent) => {
          const step = stepOf(sent);
          if (step === "batch") return new Promise<Response>(() => undefined);
          if (step === "draw-id") return after(drawMs, drawn);
          if (step === "read-slug") return slugOf();
          rowReads += 1;
          return rowReads === 1
            ? after(readMs, () => rowOf("live"))
            : rowOf("live");
        };
        answerWith(...Array.from({ length: 20 }, () => respond));

        const pending = newStore().provisionOrganization(request);
        pending.catch(() => undefined);
        await vi.advanceTimersByTimeAsync(
          ATTEMPT_DEADLINE_MS + 2 * (ATTEMPT_DEADLINE_MS + 500),
        );
        const outcome = await pending;

        const batches = driverRequests().filter(
          ({ kind }) => kind === "transaction",
        );
        const draws = driverRequests().filter(
          (sent) => stepOf(sent) === "draw-id",
        );
        expect(draws).toHaveLength(readMs < ATTEMPT_DEADLINE_MS ? 1 : 0);
        expect(batches).toHaveLength(
          readMs + drawMs < ATTEMPT_DEADLINE_MS ? 1 : 0,
        );
        expect(outcome).toEqual({ kind: "try-again" });
        expect(unhandled).toEqual([]);
      },
    );

    it("sends nothing after a deadline that lands in a repeat's wait: one cold start, then the limit", async () => {
      answerWith(
        coldStartReply(),
        rowsReply(slugReplyOf("live")),
        rowsReply(rowReplyOf("live")),
      );
      const store = newStore({ attemptDeadlineMs: 300 });

      const pending = store.provisionOrganization(request);
      pending.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(300 + 10_000);
      const outcome = await pending;

      expect(outcome).toEqual({ kind: "try-again" });
      expect(driverRequests().map(stepOf)).toEqual([
        "read-row",
        "read-slug",
        "read-row",
      ]);
      expect(facts).toEqual([
        {
          stage: "read",
          errorType: "AttemptDeadlineError",
          sqlState: undefined,
        },
      ]);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe("the settlement, with a step that never answers or answers after the limit", () => {
    const LATE_MS = SETTLEMENT_DEADLINE_MS * 3;

    it.each([
      [
        "the slug read",
        () => [() => after(LATE_MS, slugOf), rowsReply(rowReplyOf("consumed"))],
        ["read-row", "read-slug"],
      ],
      [
        "the directory",
        () => [
          rowsReply(slugReplyOf("live")),
          rowsReply(rowReplyOf("consumed")),
        ],
        ["read-row", "read-slug", "directory"],
      ],
      [
        "the row read",
        () => [
          rowsReply(slugReplyOf("live")),
          () => after(LATE_MS, () => rowOf("consumed")),
        ],
        ["read-row", "read-slug", "directory", "read-row"],
      ],
    ] as const)(
      "rejects at the limit when %s answers late, and neither asks nor sends anything once the limit has passed",
      async (stepThatIsLate, replies, expectedBeforeTheLimit) => {
        if (stepThatIsLate === "the directory") {
          directory.answer = () =>
            new Promise<boolean>((resolve) => {
              setTimeout(() => {
                resolve(false);
              }, LATE_MS);
            });
        }
        answerWith(
          (sent) =>
            after(0, () =>
              stepOf(sent) === "read-row" ? rowOf("consumed") : landed(),
            ),
          ...replies(),
          rowsReply(rowReplyOf("consumed")),
          rowsReply(rowReplyOf("consumed")),
        );
        const store = newStore();

        const failure = rejectionOf(store.provisionOrganization(request));
        await vi.advanceTimersByTimeAsync(SETTLEMENT_DEADLINE_MS);
        const rejection = await failure;
        const sentAtTheLimit = requestLog.map((entry) => entry.kind);
        await vi.advanceTimersByTimeAsync(LATE_MS * 2);

        expect(rejection).toBeInstanceOf(ProvisioningStoreError);
        expect((rejection as Error).cause).toEqual({
          name: "SettlementDeadlineError",
        });
        expect(requestLog.map(nameOfEntry)).toEqual(expectedBeforeTheLimit);
        expect(requestLog.map((entry) => entry.kind)).toEqual(sentAtTheLimit);
        expect(unhandled).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
      },
    );
  });

  describe("two calls on one store never share a limit, a signal or an attempt's progress", () => {
    it("lets a slow call run to its own limit while another call's attempt ends at its own", async () => {
      const respond: Responder = (sent) => {
        const mine = hashOf(sent) === TOKEN_HASH;
        const step = stepOf(sent);
        if (mine) {
          return step === "read-row" && !sawFirstRowOfMine()
            ? new Promise<Response>(() => undefined)
            : step === "read-slug"
              ? slugOf()
              : rowOf("live");
        }
        if (step === "draw-id") return after(7_000, drawn);
        if (step === "batch") return after(100, landed);
        if (step === "read-slug") return slugOf();
        return rowOf(batchSent() ? "consumed" : "live");
      };
      let mineSeen = 0;
      const sawFirstRowOfMine = (): boolean => {
        mineSeen += 1;
        return mineSeen > 1;
      };
      const batchSent = (): boolean =>
        driverRequests().some(({ kind }) => kind === "transaction");
      answerWith(...Array.from({ length: 40 }, () => respond));
      const store = newStore();

      const hanging = store.provisionOrganization(request);
      hanging.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(5_000);
      const slow = store.provisionOrganization(
        provisioningRequestOf(OTHER_HASH),
      );
      slow.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS);
      const [hangingOutcome, slowOutcome] = await Promise.all([hanging, slow]);

      expect(hangingOutcome).toEqual({ kind: "try-again" });
      expect(slowOutcome.kind).toBe("go-to-login");
      expect(facts).toEqual([
        {
          stage: "read",
          errorType: "AttemptDeadlineError",
          sqlState: undefined,
        },
      ]);
      expect(requestSignals.filter((signal) => signal?.aborted)).toHaveLength(
        1,
      );
    });

    it("gives a readLink after an attempt that ended in its deadline a signal that is neither aborted nor the attempt's", async () => {
      answerWith(
        neverAnswers(),
        rowsReply(slugReplyOf("live")),
        rowsReply(rowReplyOf("live")),
      );
      const store = newStore();
      const pending = store.provisionOrganization(request);
      pending.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS);
      await pending;
      answerWith(rowsReply(slugReplyOf("live")), rowsReply(rowReplyOf("live")));

      const reading = await store.readLink(TOKEN_HASH);

      expect(reading.kind).toBe("ready");
      const [attemptSignal, ...later] = requestSignals;
      expect(attemptSignal?.aborted).toBe(true);
      expect(later).toHaveLength(4);
      expect(
        later.every((signal) => signal !== undefined && !signal.aborted),
      ).toBe(true);
      expect(new Set(later.slice(0, 2)).size).toBe(1);
      expect(later[2]).not.toBe(later[0]);
    });
  });
});

function nameOfEntry(entry: (typeof requestLog)[number]): string {
  return entry.kind === "directory" ? "directory" : stepOf(entry);
}

describe("late failures of abandoned work", () => {
  beforeEach(() => {
    installScriptedFetch({ honoursAbort: false });
  });

  it.each([
    ["a string", "late failure"],
    ["undefined", undefined],
    ["null", null],
    ["an abort error", new DOMException("aborted", "AbortError")],
    ["a plain object", { code: "57P01" }],
  ])(
    "leaves no unhandled rejection when the abandoned attempt's read, draw and send each fail with %s after the limit",
    async (_what, failure) => {
      for (const replies of [
        [failsLater(ATTEMPT_DEADLINE_MS * 2, failure)],
        [
          rowsReply(rowReplyOf("live")),
          failsLater(ATTEMPT_DEADLINE_MS * 2, failure),
        ],
        [
          rowsReply(rowReplyOf("live")),
          rowsReply(drawReplyOf("42")),
          failsLater(ATTEMPT_DEADLINE_MS * 2, failure),
        ],
      ]) {
        startOver();
        answerWith(
          ...replies,
          rowsReply(slugReplyOf("live")),
          rowsReply(rowReplyOf("live")),
        );

        const pending = newStore().provisionOrganization(request);
        pending.catch(() => undefined);
        await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS * 4);
        await pending;
        await vi.advanceTimersByTimeAsync(0);

        expect(unhandled).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
      }
    },
  );

  it("leaves no unhandled rejection when a directory that hung inside the settlement rejects with a non-error long after", async () => {
    let rejectTheDirectory: (failure: unknown) => void = () => undefined;
    directory.answer = () =>
      new Promise<boolean>((_resolve, reject) => {
        rejectTheDirectory = reject;
      });
    answerWith(
      rowsReply(rowReplyOf("consumed")),
      rowsReply(slugReplyOf("live")),
    );
    const pending = rejectionOf(newStore().provisionOrganization(request));
    await vi.advanceTimersByTimeAsync(SETTLEMENT_DEADLINE_MS);
    await pending;

    rejectTheDirectory("a string, not an error");
    await vi.advanceTimersByTimeAsync(SETTLEMENT_DEADLINE_MS);

    expect(unhandled).toEqual([]);
  });
});

describe("the hooks", () => {
  beforeEach(() => {
    installScriptedFetch();
  });

  const platformHostSlug = PLATFORM_SIGN_UP_HOST.split(".")[0] ?? "join";

  function answerPlatformHostLink(): void {
    answerWith(
      rowsReply(rowReplyOf("live", platformHostSlug)),
      rowsReply(slugReplyOf("live", platformHostSlug)),
      rowsReply(rowReplyOf("live", platformHostSlug)),
    );
  }

  const failingHooks: [string, () => unknown][] = [
    [
      "throws",
      () => {
        throw new Error("hook threw");
      },
    ],
    ["rejects", () => Promise.reject(new Error("hook rejected"))],
    [
      "rejects with a string",
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a hook may reject with anything.
      () => Promise.reject("hook rejected with text"),
    ],
    ["never settles", () => new Promise<never>(() => undefined)],
    [
      "returns a thenable whose then throws",
      () => ({
        then() {
          throw new Error("then threw");
        },
      }),
    ],
    [
      "returns a thenable whose then getter throws",
      () => ({
        get then(): never {
          throw new Error("getter threw");
        },
      }),
    ],
    [
      "returns a thenable that rejects its callback",
      () => ({
        then(_resolve: unknown, reject: (failure: unknown) => void) {
          reject(new Error("thenable rejected"));
        },
      }),
    ],
  ];

  it.each(failingHooks)(
    "onPlatformHostLink, when it %s, is told once, changes nothing and leaves no unhandled rejection or timer",
    async (_how, hook) => {
      const onPlatformHostLink = vi.fn(hook);
      answerPlatformHostLink();

      const outcome = await newStore({
        onPlatformHostLink,
      }).provisionOrganization(request);
      await vi.advanceTimersByTimeAsync(0);

      expect(outcome).toEqual({ kind: "address-taken" });
      expect(onPlatformHostLink).toHaveBeenCalledOnce();
      expect(onPlatformHostLink).toHaveBeenCalledWith();
      expect(facts).toEqual([]);
      expect(driverRequests().map(stepOf)).toEqual([
        "read-row",
        "read-slug",
        "read-row",
      ]);
      expect(unhandled).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each(failingHooks)(
    "onAttemptFailure, when it %s, is told once per failed call and the call still settles as it would",
    async (_how, hook) => {
      const onAttemptFailure = vi.fn(hook);
      answerWith(
        neverAnswers(),
        rowsReply(slugReplyOf("live")),
        rowsReply(rowReplyOf("live")),
      );

      const pending = newStore({ onAttemptFailure }).provisionOrganization(
        request,
      );
      await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS);
      const outcome = await pending;
      await vi.advanceTimersByTimeAsync(0);

      expect(outcome).toEqual({ kind: "try-again" });
      expect(onAttemptFailure).toHaveBeenCalledOnce();
      expect(unhandled).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("hands each report a fresh fact, so a hook that edits it changes neither the next report nor the next call's", async () => {
    const seen: AttemptFailureFact[] = [];
    const store = newStore({
      onAttemptFailure: (fact) => {
        seen.push({ ...fact });
        (fact as { stage: string }).stage = "tampered";
      },
    });

    for (let call = 0; call < 2; call += 1) {
      answerWith(
        neverAnswers(),
        rowsReply(slugReplyOf("live")),
        rowsReply(rowReplyOf("live")),
      );
      const pending = store.provisionOrganization(request);
      await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS);
      await pending;
    }

    expect(seen.map(({ stage }) => stage)).toEqual(["read", "read"]);
  });

  it("tells onAttemptFailure at most once whichever attempt step failed and whichever way the settlement then went, and onPlatformHostLink never together with it", async () => {
    const stepsThatFail = ["read", "draw", "send"] as const;
    const settlements = ["live", "consumed", "expired", "absent"] as const;
    for (const stage of stepsThatFail) {
      for (const settlement of settlements) {
        startOver();
        const onPlatformHostLink = vi.fn();
        const failure = (): Response => {
          throw new TypeError("fetch failed");
        };
        const attempt: Responder[] = [
          ...(stage === "read" ? [failure] : [rowsReply(rowReplyOf("live"))]),
          ...(stage === "read"
            ? []
            : stage === "draw"
              ? [failure]
              : [rowsReply(drawReplyOf("42")), failure]),
        ];
        answerWith(
          ...attempt,
          rowsReply(slugReplyOf(settlement === "absent" ? "absent" : "live")),
          rowsReply(rowReplyOf(settlement)),
        );

        const outcome = await newStore({
          onPlatformHostLink,
        }).provisionOrganization(request);

        const expectedTold = outcome.kind === "try-again" ? 1 : 0;
        expect(facts).toHaveLength(expectedTold);
        expect(onPlatformHostLink).not.toHaveBeenCalled();
        expect(facts.every((fact) => fact.stage === stage)).toBe(true);
      }
    }
  });

  it("does not tell onAttemptFailure for a platform-host link, and tells onPlatformHostLink once per call, for two calls on one store", async () => {
    const onPlatformHostLink = vi.fn();
    const store = newStore({ onPlatformHostLink });

    for (let call = 0; call < 2; call += 1) {
      answerPlatformHostLink();
      expect(await store.provisionOrganization(request)).toEqual({
        kind: "address-taken",
      });
    }

    expect(onPlatformHostLink).toHaveBeenCalledTimes(2);
    expect(facts).toEqual([]);
  });

  it("is not made to wait by a hook that never settles: the call ends at its own limit, not the hook's", async () => {
    answerWith(
      neverAnswers(),
      rowsReply(slugReplyOf("live")),
      rowsReply(rowReplyOf("live")),
    );
    const pending = newStore({
      onAttemptFailure: () => new Promise<never>(() => undefined) as never,
    }).provisionOrganization(request);
    const ended = vi.fn();
    pending.then(ended, ended);

    await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS);

    expect(ended).toHaveBeenCalledOnce();
  });
});

describe("the deadline options", () => {
  const MAXIMUM = 2 ** 31 - 1;

  it.each([
    ["zero", 0],
    ["minus zero", -0],
    ["negative", -1],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["minus Infinity", Number.NEGATIVE_INFINITY],
    ["a fraction", 0.5],
    ["one past the longest delay setTimeout keeps", MAXIMUM + 1],
    ["a safe integer far past it", Number.MAX_SAFE_INTEGER],
    ["an unsafe integer", 2 ** 53],
    ["text", "10" as never],
    ["a boolean", true as never],
    ["an object with a numeric value", { valueOf: () => 10 } as never],
  ])(
    "refuses %s for either limit, naming the option and not the value",
    (_name, value) => {
      for (const option of [
        "attemptDeadlineMs",
        "settlementDeadlineMs",
      ] as const) {
        directory = new StubDirectory();

        const failure = (() => {
          try {
            newStore({ [option]: value });
          } catch (error) {
            return error;
          }
          return undefined;
        })();

        expect(failure).toBeInstanceOf(RangeError);
        expect((failure as Error).message).toContain(option);
        if (String(value).length > 3) {
          expect((failure as Error).message).not.toContain(String(value));
        }
      }
    },
  );

  it.each([1, 2, 10_000, MAXIMUM - 1, MAXIMUM])(
    "accepts %i for both limits",
    (value) => {
      expect(() =>
        newStore({ attemptDeadlineMs: value, settlementDeadlineMs: value }),
      ).not.toThrow();
      expect(requireDeadlineMilliseconds("x", value)).toBe(value);
    },
  );

  const anyNumber = fc.oneof(
    fc.double(),
    fc.integer({ min: -5, max: 5 }),
    fc.integer({ min: MAXIMUM - 5, max: MAXIMUM + 5 }),
  );

  propertyTest.prop([anyNumber], { numRuns: 500 })(
    "accepts a number exactly when it is a whole number of milliseconds from 1 to 2^31-1",
    (value) => {
      const isAccepted = (() => {
        try {
          requireDeadlineMilliseconds("x", value);
          return true;
        } catch {
          return false;
        }
      })();

      expect(isAccepted).toBe(
        Number.isInteger(value) && value >= 1 && value <= MAXIMUM,
      );
    },
  );

  it("does not fire at once at the longest delay: a call whose work answers in time is answered by the work, with real timers", async () => {
    vi.useRealTimers();
    const deadline = {
      milliseconds: MAXIMUM,
      expiredWith: () => new AttemptDeadlineError(),
    };

    const answer = await runWithinDeadline(
      deadline,
      () =>
        new Promise<string>((resolve) => {
          setTimeout(() => {
            resolve("answered");
          }, 40);
        }),
    );

    expect(answer).toBe("answered");
  });
});

describe("timers: none is left running by any way a call can end", () => {
  beforeEach(() => {
    installScriptedFetch();
  });

  const refused =
    (fields: Record<string, string>): Responder =>
    () =>
      new Response(
        JSON.stringify({ severity: "ERROR", message: "refused", ...fields }),
        {
          status: 400,
          headers: { "content-type": "application/json" },
        },
      );

  const endings: [
    string,
    () => Responder[],
    (store: NeonProvisioningStore) => Promise<unknown>,
  ][] = [
    [
      "a batch that lands",
      () => [
        rowsReply(rowReplyOf("live")),
        rowsReply(drawReplyOf("42")),
        transactionReply(
          ...Array.from({ length: STATEMENTS_OF_THE_BATCH }, () => NO_ROWS),
        ),
        rowsReply(slugReplyOf("live")),
        rowsReply(rowReplyOf("consumed")),
      ],
      (store) => store.provisionOrganization(request),
    ],
    [
      "a guard abort",
      () => [
        rowsReply(rowReplyOf("live")),
        rowsReply(drawReplyOf("42")),
        refused({ code: "2201F" }),
        rowsReply(slugReplyOf("live")),
        rowsReply(rowReplyOf("consumed")),
      ],
      (store) => store.provisionOrganization(request),
    ],
    [
      "a refused role",
      () => [
        rowsReply(rowReplyOf("live")),
        rowsReply(drawReplyOf("42", { sessionRole: "neondb_owner" })),
        rowsReply(slugReplyOf("live")),
        rowsReply(rowReplyOf("live")),
      ],
      (store) => store.provisionOrganization(request),
    ],
    [
      "a failed read of the row, then a failed settlement",
      () => [refused({ code: "42501" }), refused({ code: "42501" })],
      (store) => store.provisionOrganization(request).catch(() => undefined),
    ],
    [
      "a cold start in the settlement's read, repeated",
      () => [
        rowsReply(rowReplyOf("consumed")),
        coldStartReply(),
        rowsReply(slugReplyOf("live")),
        rowsReply(rowReplyOf("consumed")),
      ],
      async (store) => {
        const pending = store.provisionOrganization(request);
        await vi.advanceTimersByTimeAsync(600);
        return pending;
      },
    ],
    [
      "a readLink that is answered",
      () => [rowsReply(slugReplyOf("live")), rowsReply(rowReplyOf("live"))],
      (store) => store.readLink(TOKEN_HASH),
    ],
    [
      "a readLink that fails",
      () => [refused({ code: "42501" })],
      (store) => store.readLink(TOKEN_HASH).catch(() => undefined),
    ],
    [
      "a refused password hash, before any timer is needed",
      () => [],
      (store) =>
        store
          .provisionOrganization({ ...request, passwordHash: "not-a-hash" })
          .catch(() => undefined),
    ],
  ];

  it.each(endings)("leaves no timer after %s", async (_name, replies, run) => {
    answerWith(...replies());

    await run(newStore());
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
    expect(unhandled).toEqual([]);
  });

  it("leaves no timer after a deadline that ended the attempt and a settlement that answered", async () => {
    answerWith(
      neverAnswers(),
      rowsReply(slugReplyOf("live")),
      rowsReply(rowReplyOf("live")),
    );
    const pending = newStore().provisionOrganization(request);
    await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS);

    const outcome: ProvisioningOutcome = await pending;

    expect(outcome.kind).toBe("try-again");
    expect(vi.getTimerCount()).toBe(0);
  });
});

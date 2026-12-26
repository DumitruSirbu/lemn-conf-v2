import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import { AVAILABILITY_QUESTION_DEADLINE_MS } from "@/lib/server/organization/signup-availability";
import { RATE_LIMIT_DEADLINE_MS } from "@/lib/server/rate-limit/enforce-rate-limit";
import { SIGN_UP_HOLD_DEADLINE_MS } from "@/lib/server/signup/signup-hold";

import {
  drainAfterTasks,
  forgetAfterTasks,
  pendingAfterTasks,
} from "../support/after-queue";
import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import {
  forgetMintedTokens,
  forgetSenders,
  mintedTokens,
  scheduling,
  senders,
  sentMails,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  SITEVERIFY_URL,
  stubSubmitEnvironment,
  submitPost,
  VALID_FORM,
  WIDGET_TOKEN,
} from "../support/signup-submit-world";
import { SIGNUP_HOST } from "../support/signup-surface-world";

const faults = vi.hoisted(() => ({
  beforeMint: undefined as (() => void) | undefined,
  beforeSender: undefined as (() => void) | undefined,
}));

vi.mock("next/server", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.nextServerWithRefusableAfter(
    await original<typeof import("next/server")>(),
  );
});
vi.mock("@/lib/server/account/email-token", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  const wrapped = mocks.emailTokenModule(
    await original<typeof import("@/lib/server/account/email-token")>(),
  );
  return {
    ...wrapped,
    mintEmailToken: () => {
      faults.beforeMint?.();
      return wrapped.mintEmailToken();
    },
  };
});
vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  const wrapped = mocks.fakeMailSenderModule(
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>(),
  );
  return {
    ...wrapped,
    createFakeMailSender: (
      ...args: Parameters<typeof wrapped.createFakeMailSender>
    ) => {
      faults.beforeSender?.();
      return wrapped.createFakeMailSender(...args);
    },
  };
});

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a, plan section 5 and SU-3 (QA): every step of the submit route is made to fail in each way a dependency can
 * (throw before it returns, reject, never answer), and what ran after it is counted. A step that refuses leaves every
 * later step uncalled; no token is made, no name held and no mail made before both ceilings and the name's availability
 * have answered.
 */

type Failure = "throws" | "rejects" | "hangs";
const FAILURES: readonly Failure[] = ["throws", "rejects", "hangs"];

interface Reached {
  readonly counts: number;
  readonly siteverify: number;
  readonly nameReads: number;
  readonly minted: number;
  readonly sendersMade: number;
  readonly holds: number;
  readonly queued: number;
  readonly sent: number;
}

const NOTHING_AFTER_THE_BLOCK: Reached = {
  counts: 1,
  siteverify: 0,
  nameReads: 0,
  minted: 0,
  sendersMade: 0,
  holds: 0,
  queued: 0,
  sent: 0,
};

type Counter = ReturnType<typeof currentPlatformCeilingStore>;
type World = ReturnType<typeof currentSignUpWorld>;

/** What the fakes did before any spy was put over them. */
const originals = {
  recordHits: undefined as unknown as Counter["recordHits"],
  holdName: undefined as unknown as World["store"]["holdName"],
};

const spies: {
  counts: MockInstance<Counter["recordHits"]>;
  nameReads: MockInstance<World["store"]["isNameHeld"]>;
  directoryReads: MockInstance<World["liveNames"]["holdsSlugOrHost"]>;
  holds: MockInstance<World["store"]["holdName"]>;
  siteverifyCalls: number;
} = {
  counts: undefined as never,
  nameReads: undefined as never,
  directoryReads: undefined as never,
  holds: undefined as never,
  siteverifyCalls: 0,
};

let unhandledRejections: unknown[] = [];
const noteUnhandledRejection = (reason: unknown) => {
  unhandledRejections.push(reason);
};

beforeEach(() => {
  stubSubmitEnvironment();
  captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
  faults.beforeMint = undefined;
  faults.beforeSender = undefined;
  unhandledRejections = [];
  process.on("unhandledRejection", noteUnhandledRejection);
  watchEveryStep();
  stubFetch("passes");
});

afterEach(() => {
  process.off("unhandledRejection", noteUnhandledRejection);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function watchEveryStep(): void {
  const { store, liveNames } = currentSignUpWorld();
  const counter = currentPlatformCeilingStore();
  originals.recordHits = counter.recordHits.bind(counter);
  originals.holdName = store.holdName.bind(store);
  spies.counts = vi.spyOn(counter, "recordHits");
  spies.nameReads = vi.spyOn(store, "isNameHeld");
  spies.directoryReads = vi.spyOn(liveNames, "holdsSlugOrHost");
  spies.holds = vi.spyOn(store, "holdName");
}

function reached(): Reached {
  return {
    counts: spies.counts.mock.calls.length,
    siteverify: spies.siteverifyCalls,
    nameReads:
      spies.nameReads.mock.calls.length +
      spies.directoryReads.mock.calls.length,
    minted: mintedTokens.length,
    sendersMade: senders.made.length,
    holds: spies.holds.mock.calls.length,
    queued: pendingAfterTasks(),
    sent: sentMails().length,
  };
}

/** A Cloudflare that passes, or one that fails to answer in each of the three ways. A hung call ends when its signal does. */
function stubFetch(mode: "passes" | Failure): void {
  spies.siteverifyCalls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: unknown, init?: { signal?: AbortSignal }) => {
      if (url !== SITEVERIFY_URL) throw new Error("a test reached a network");
      spies.siteverifyCalls += 1;
      if (mode === "passes") {
        return Promise.resolve(
          Response.json({
            success: true,
            action: "signup",
            hostname: SIGNUP_HOST,
          }),
        );
      }
      if (mode === "throws") throw new Error("fetch threw before returning");
      if (mode === "rejects") return Promise.reject(new Error("unreachable"));
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      });
    }),
  );
}

/** `AbortSignal.timeout` is driven by the fake timers, so a hung siteverify ends at its deadline in test time. */
function driveTheSiteverifyTimeoutByFakeTimers(): void {
  vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
    }, milliseconds);
    return controller.signal;
  });
}

/** The nth count (from one) of the platform's counter fails as `failure` says; the others count for real. */
function failCountNumber(position: number, failure: Failure): void {
  let calls = 0;
  spies.counts.mockImplementation(
    (buckets: Parameters<typeof originals.recordHits>[0]) => {
      calls += 1;
      if (calls !== position) return originals.recordHits(buckets);
      if (failure === "throws") throw new Error("the counter threw");
      if (failure === "rejects")
        return Promise.reject(new Error("counter down"));
      return new Promise<readonly number[]>(() => undefined);
    },
  );
}

function failTheNameStore(failure: Failure): void {
  spies.nameReads.mockImplementation(() => failingPromise(failure));
}

function failTheDirectory(failure: Failure): void {
  spies.directoryReads.mockImplementation(() => failingPromise(failure));
}

function failTheHold(failure: Failure): void {
  spies.holds.mockImplementation(() => failingPromise(failure));
}

function failingPromise(failure: Failure): Promise<never> {
  if (failure === "throws") throw new Error("the dependency threw");
  if (failure === "rejects") return Promise.reject(new Error("rejected"));
  return new Promise(() => undefined);
}

/** Posts a valid form, letting a hung step reach its deadline in fake time and no more. */
async function postAfter(deadlineMs: number | undefined) {
  if (deadlineMs === undefined) return route.POST(submitPost());
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  driveTheSiteverifyTimeoutByFakeTimers();
  const pending = route.POST(submitPost());
  await vi.advanceTimersByTimeAsync(deadlineMs + 1);
  const response = await pending;
  expect(vi.getTimerCount(), "no timer outlives the request").toBe(0);
  return response;
}

function deadlineOf(failure: Failure, deadlineMs: number): number | undefined {
  return failure === "hangs" ? deadlineMs : undefined;
}

async function expectRefusedWithNothingLater(
  response: Response,
  expected: Reached,
): Promise<void> {
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ status: "unavailable" });
  await drainAfterTasks();
  expect(reached()).toEqual(expected);
  expect(unhandledRejections).toEqual([]);
}

describe("each step fails by throwing, rejecting and never answering, and the later steps are not called", () => {
  it.each(FAILURES)(
    "the network's ceiling %s: 503 and not one later step",
    async (failure) => {
      failCountNumber(1, failure);

      const response = await postAfter(
        deadlineOf(failure, RATE_LIMIT_DEADLINE_MS),
      );

      await expectRefusedWithNothingLater(response, NOTHING_AFTER_THE_BLOCK);
    },
  );

  it.each(FAILURES)(
    "the name store %s: 503, the address is not counted and nothing is made, held or sent",
    async (failure) => {
      failTheNameStore(failure);

      const response = await postAfter(
        deadlineOf(failure, AVAILABILITY_QUESTION_DEADLINE_MS * 2),
      );

      await expectRefusedWithNothingLater(response, {
        ...NOTHING_AFTER_THE_BLOCK,
        siteverify: 1,
        nameReads: 2,
      });
    },
  );

  it.each(FAILURES)(
    "the live directory %s: 503, the address is not counted and nothing is made, held or sent",
    async (failure) => {
      failTheDirectory(failure);

      const response = await postAfter(
        deadlineOf(failure, AVAILABILITY_QUESTION_DEADLINE_MS * 2),
      );

      await expectRefusedWithNothingLater(response, {
        ...NOTHING_AFTER_THE_BLOCK,
        siteverify: 1,
        nameReads: 2,
      });
    },
  );

  it.each(FAILURES)(
    "the address's ceiling %s: 503, the token and sender already made (A10), and no hold or mail",
    async (failure) => {
      failCountNumber(2, failure);

      const response = await postAfter(
        deadlineOf(failure, RATE_LIMIT_DEADLINE_MS),
      );

      await expectRefusedWithNothingLater(response, {
        ...NOTHING_AFTER_THE_BLOCK,
        counts: 2,
        siteverify: 1,
        nameReads: 2,
        minted: 1,
        sendersMade: 1,
      });
    },
  );

  it("the token generator throwing: 503 before any ceiling counts the address, with no sender made, nothing held and nothing sent", async () => {
    faults.beforeMint = () => {
      throw new Error("the generator threw");
    };

    const response = await postAfter(undefined);

    await expectRefusedWithNothingLater(response, {
      ...NOTHING_AFTER_THE_BLOCK,
      counts: 1,
      siteverify: 1,
      nameReads: 2,
    });
  });

  it("the sender being unmakeable by a throw: 503 before any ceiling counts the address, nothing held and nothing sent, though a token was minted", async () => {
    faults.beforeSender = () => {
      throw new Error("the sender's factory threw");
    };

    const response = await postAfter(undefined);

    await expectRefusedWithNothingLater(response, {
      ...NOTHING_AFTER_THE_BLOCK,
      counts: 1,
      siteverify: 1,
      nameReads: 2,
      minted: 1,
    });
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(0);
  });

  it.each(["throws", "rejects"] as const)(
    "the hold %s: 503 and nothing queued, so no mail goes for a name that was not held",
    async (failure) => {
      failTheHold(failure);

      const response = await postAfter(undefined);

      await expectRefusedWithNothingLater(response, {
        ...NOTHING_AFTER_THE_BLOCK,
        counts: 3,
        siteverify: 1,
        nameReads: 2,
        minted: 1,
        sendersMade: 1,
        holds: 1,
      });
    },
  );

  it("the hold never answering: 202 at its deadline and not before, one hold, one mail, no timer left", async () => {
    failTheHold("hangs");

    const response = await postAfter(SIGN_UP_HOLD_DEADLINE_MS);
    await drainAfterTasks();

    expect(response.status).toBe(202);
    expect(reached()).toMatchObject({ holds: 1, sent: 1, minted: 1 });
    expect(unhandledRejections).toEqual([]);
  });

  it("the queueing of the mail refused: 202, the name held once and no mail", async () => {
    scheduling.isRefused = true;

    const response = await postAfter(undefined);

    expect(response.status).toBe(202);
    expect(reached()).toMatchObject({ holds: 1, queued: 0, sent: 0 });
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(1);
  });
});

describe("the deadlines, as the plan states them in milliseconds", () => {
  it("are 3,000 for a count, 2,000 for each availability question and 5,000 for the hold, which outlasts the store's own repeats after a cold start (500 and 1,500)", () => {
    expect(RATE_LIMIT_DEADLINE_MS).toBe(3_000);
    expect(AVAILABILITY_QUESTION_DEADLINE_MS).toBe(2_000);
    expect(SIGN_UP_HOLD_DEADLINE_MS).toBe(5_000);
    expect(SIGN_UP_HOLD_DEADLINE_MS).toBeGreaterThan(500 + 1_500);
  });

  it("sum, for one request that waits out every deadline once, to 21,000 ms before its answer (the route sets `maxDuration` 60, and its mail's 11,000 ms in `after()` come on top: plan section 6)", () => {
    const worstCase =
      RATE_LIMIT_DEADLINE_MS +
      3_000 +
      AVAILABILITY_QUESTION_DEADLINE_MS * 2 +
      RATE_LIMIT_DEADLINE_MS +
      RATE_LIMIT_DEADLINE_MS +
      SIGN_UP_HOLD_DEADLINE_MS;

    expect(worstCase).toBe(21_000);
  });
});

describe("Cloudflare failing in each way lets the request on only with all three ceilings still to run", () => {
  it.each(FAILURES)(
    "a siteverify that %s: the request goes on, counted three times, held once, and the hold comes after the third count",
    async (failure) => {
      stubFetch(failure);
      const callOrder: string[] = [];
      spies.holds.mockImplementation(
        (row: Parameters<typeof originals.holdName>[0]) => {
          callOrder.push("hold");
          return originals.holdName(row);
        },
      );
      spies.counts.mockImplementation(() => {
        callOrder.push("count");
        return Promise.resolve([1]);
      });
      const SITEVERIFY_DEADLINE_MS = 3_000;

      const response = await postAfter(
        deadlineOf(failure, SITEVERIFY_DEADLINE_MS),
      );

      expect(response.status).toBe(202);
      expect(callOrder).toEqual(["count", "count", "count", "hold"]);
    },
  );

  it("a widget token that is missing never reaches Cloudflare and never goes on, though Cloudflare is down", async () => {
    stubFetch("rejects");

    const response = await route.POST(
      submitPost({ ...VALID_FORM, turnstileToken: undefined }),
    );

    expect(response.status).toBe(403);
    expect(spies.siteverifyCalls).toBe(0);
    expect(reached()).toMatchObject({ counts: 1, holds: 0, minted: 0 });
    expect(WIDGET_TOKEN).not.toBe("");
  });
});

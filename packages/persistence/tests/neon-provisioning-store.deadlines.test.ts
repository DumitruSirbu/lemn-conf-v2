import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  DirectoryNames,
  LiveNameDirectory,
} from "../src/live-name-directory.js";
import { NeonProvisioningStore } from "../src/neon-provisioning-store.js";
import type { AttemptFailureFact } from "../src/neon-provisioning-store.js";
import {
  ATTEMPT_DEADLINE_MS,
  SETTLEMENT_DEADLINE_MS,
} from "../src/provisioning-deadline.js";
import { PROVISIONING_STEP_ORDER } from "../src/provisioning-batch.js";
import { ProvisioningStoreError } from "../src/provisioning-store-error.js";
import type { ProvisioningOutcome } from "../src/provisioning-store.js";
import { drawReplyOf } from "./support/draw-reply.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import { provisioningRequestOf } from "./support/provisioning-contract.js";
import {
  PLATFORM_SIGN_UP_HOST,
  SLUG,
  TENANT_APEX,
  TOKEN_HASH,
  rowReplyOf,
  slugReplyOf,
} from "./support/qa-m23-w4-store-world.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  NO_ROWS,
  answerWith,
  answersAfter,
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
import type { Responder } from "./support/scripted-neon-fetch.js";

/**
 * The deadlines of `NeonProvisioningStore` (M23 W5 plan D6): the attempt has one, the settlement and `readLink` another,
 * each with its own signal. Played on a faked clock over the real driver with only its network call replaced, with a
 * transport that honours an abort and with one that ignores it.
 */
const request = provisioningRequestOf(TOKEN_HASH);
const STATEMENTS_OF_THE_BATCH = PROVISIONING_STEP_ORDER.length + 1;

const readsLiveRow: Responder = rowsReply(rowReplyOf("live"));
const readsConsumedRow: Responder = rowsReply(rowReplyOf("consumed"));
const readsSlug: Responder = rowsReply(slugReplyOf("live"));
const drawsId: Responder = rowsReply(drawReplyOf("42"));
const landsTheBatch: Responder = transactionReply(
  ...Array.from({ length: STATEMENTS_OF_THE_BATCH }, () => NO_ROWS),
);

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
const unhandled: unknown[] = [];
const recordUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

function newStore(
  extra: Partial<ConstructorParameters<typeof NeonProvisioningStore>[0]> = {},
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

/** Starts a call and moves the clock by `milliseconds`, then answers how the call ended, never leaving it pending. */
async function provisionedAfter(
  milliseconds: number,
  store: NeonProvisioningStore = newStore(),
): Promise<ProvisioningOutcome> {
  const pending = store.provisionOrganization(request);
  pending.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(milliseconds);
  return pending;
}

/** The settled outcome of a call that is expected to have ended by `milliseconds` and not a millisecond before. */
async function provisionedEndingAt(
  milliseconds: number,
): Promise<ProvisioningOutcome> {
  const pending = newStore().provisionOrganization(request);
  pending.catch(() => undefined);
  const hasEnded = vi.fn();
  pending.then(hasEnded, hasEnded);
  await vi.advanceTimersByTimeAsync(milliseconds - 1);
  expect(hasEnded).not.toHaveBeenCalled();
  expect(facts).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  return pending;
}

async function rejectedAfter(
  pending: Promise<unknown>,
  milliseconds: number,
): Promise<unknown> {
  const rejection = rejectionOf(pending);
  await vi.advanceTimersByTimeAsync(milliseconds);
  return rejection;
}

function nameOf(entry: (typeof requestLog)[number]): string {
  if (entry.kind !== "query") return entry.kind;
  const text = entry.statements[0]?.text ?? "";
  if (text.includes("nextval")) return "draw-id";
  if (text.startsWith("select slug from")) return "read-slug";
  return "read-row";
}

const orderSent = (): string[] => requestLog.map(nameOf);

beforeEach(() => {
  vi.useFakeTimers();
  resetScriptedFetch();
  directory = new StubDirectory();
  facts.length = 0;
  unhandled.length = 0;
  process.on("unhandledRejection", recordUnhandled);
});

afterEach(() => {
  process.off("unhandledRejection", recordUnhandled);
  vi.useRealTimers();
  restoreFetch();
});

describe.each([
  ["a transport that honours the abort", true],
  ["a transport that ignores the abort", false],
])("the attempt's deadline, over %s", (_transport, honoursAbort) => {
  beforeEach(() => {
    installScriptedFetch({ honoursAbort });
  });

  it.each([
    [
      "read",
      () => [neverAnswers(), readsSlug, readsLiveRow],
      ["read-row", "read-slug", "directory", "read-row"],
    ],
    [
      "draw",
      () => [readsLiveRow, neverAnswers(), readsSlug, readsLiveRow],
      ["read-row", "draw-id", "read-slug", "directory", "read-row"],
    ],
    [
      "send",
      () => [readsLiveRow, drawsId, neverAnswers(), readsSlug, readsLiveRow],
      [
        "read-row",
        "draw-id",
        "transaction",
        "read-slug",
        "directory",
        "read-row",
      ],
    ],
  ])(
    "ends a %s that never answers at the limit, reports its stage and the deadline's name, and settles from the row as try-again",
    async (stage, replies, order) => {
      answerWith(...replies());

      const outcome = await provisionedEndingAt(ATTEMPT_DEADLINE_MS);

      expect(outcome).toEqual({ kind: "try-again" });

      expect(facts).toEqual([
        { stage, errorType: "AttemptDeadlineError", sqlState: undefined },
      ]);
      expect(orderSent()).toEqual(order);
    },
  );

  it("settles with signals of its own: the attempt's is aborted and the settlement's reads are not", async () => {
    answerWith(neverAnswers(), readsSlug, readsLiveRow);

    await provisionedAfter(ATTEMPT_DEADLINE_MS);

    const [attemptRead, slugRead, rowRead] = requestSignals;
    expect(attemptRead?.aborted).toBe(true);
    expect(slugRead).toBeDefined();
    expect(slugRead).not.toBe(attemptRead);
    expect(slugRead?.aborted).toBe(false);
    expect(rowRead?.aborted).toBe(false);
  });

  it("answers go-to-login, and reports nothing, when the batch committed and its reply was lost to the deadline", async () => {
    answerWith(
      readsLiveRow,
      drawsId,
      neverAnswers(),
      readsSlug,
      readsConsumedRow,
    );

    const outcome = await provisionedAfter(ATTEMPT_DEADLINE_MS);

    expect(outcome).toEqual({
      kind: "go-to-login",
      host: `${SLUG}.${TENANT_APEX}`,
      locale: "ru",
    });
    expect(facts).toEqual([]);
  });

  it("sends the batch with the attempt's signal, aborted by the deadline, and never repeats it", async () => {
    answerWith(readsLiveRow, drawsId, neverAnswers(), readsSlug, readsLiveRow);

    await provisionedAfter(ATTEMPT_DEADLINE_MS);

    const batches = driverRequests().filter(
      ({ kind }) => kind === "transaction",
    );
    expect(batches).toHaveLength(1);
    expect(requestSignals[2]?.aborted).toBe(true);
    expect(requestSignals[2]?.reason).toMatchObject({
      name: "AttemptDeadlineError",
    });
  });

  it("starts the settlement's own deadline when the settlement starts, not when the call did", async () => {
    answerWith(
      readsLiveRow,
      drawsId,
      answersAfter(ATTEMPT_DEADLINE_MS - 1_000, landsTheBatch),
      answersAfter(SETTLEMENT_DEADLINE_MS / 2, readsSlug),
      answersAfter(SETTLEMENT_DEADLINE_MS / 2 - 1, readsConsumedRow),
    );

    const outcome = await provisionedAfter(
      ATTEMPT_DEADLINE_MS - 1_000 + SETTLEMENT_DEADLINE_MS,
    );

    expect(outcome.kind).toBe("go-to-login");
    expect(facts).toEqual([]);
  });
});

describe("work abandoned when the attempt's deadline has passed", () => {
  beforeEach(() => {
    installScriptedFetch({ honoursAbort: false });
  });

  it("draws no id and sends no batch when the row's read answers late, a live row as it is", async () => {
    answerWith(
      answersAfter(ATTEMPT_DEADLINE_MS * 2, readsLiveRow),
      readsSlug,
      readsLiveRow,
    );

    await provisionedAfter(ATTEMPT_DEADLINE_MS);
    await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS * 2);

    expect(orderSent()).toEqual([
      "read-row",
      "read-slug",
      "directory",
      "read-row",
    ]);
    expect(unhandled).toEqual([]);
  });

  it("sends no batch when the draw answers late", async () => {
    answerWith(
      readsLiveRow,
      answersAfter(ATTEMPT_DEADLINE_MS * 2, drawsId),
      readsSlug,
      readsLiveRow,
    );

    await provisionedAfter(ATTEMPT_DEADLINE_MS);
    await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS * 2);

    expect(
      driverRequests().filter(({ kind }) => kind === "transaction"),
    ).toEqual([]);
    expect(unhandled).toEqual([]);
  });

  it.each([
    ["read", [failsLater(ATTEMPT_DEADLINE_MS * 2, new TypeError("late"))]],
    [
      "draw",
      [
        readsLiveRow,
        failsLater(ATTEMPT_DEADLINE_MS * 2, new TypeError("late")),
      ],
    ],
    [
      "send",
      [
        readsLiveRow,
        drawsId,
        failsLater(ATTEMPT_DEADLINE_MS * 2, new TypeError("late")),
      ],
    ],
  ])(
    "leaves no unhandled rejection when the %s fails after the limit",
    async (_stage, replies) => {
      answerWith(...replies, readsSlug, readsLiveRow);

      await provisionedAfter(ATTEMPT_DEADLINE_MS);
      await vi.advanceTimersByTimeAsync(ATTEMPT_DEADLINE_MS * 2);
      await vi.advanceTimersByTimeAsync(0);

      expect(unhandled).toEqual([]);
    },
  );
});

describe("the settlement's deadline", () => {
  beforeEach(() => {
    installScriptedFetch();
  });

  it.each([
    ["the slug", () => [neverAnswers()]],
    ["the row", () => [readsSlug, neverAnswers()]],
  ])(
    "rejects the call at the limit, with the store's error naming the settlement, when the read of %s never answers",
    async (_read, replies) => {
      // The attempt reads a consumed row and ends; only the settlement then waits.
      answerWith(readsConsumedRow, ...replies());

      const rejection = await rejectedAfter(
        newStore().provisionOrganization(request),
        SETTLEMENT_DEADLINE_MS,
      );

      expect(rejection).toBeInstanceOf(ProvisioningStoreError);
      expect((rejection as ProvisioningStoreError).operation).toBe(
        "settle a link",
      );
      expect((rejection as ProvisioningStoreError).cause).toEqual({
        name: "SettlementDeadlineError",
      });
      expect(facts).toEqual([]);
    },
  );

  it("does not reject before the limit", async () => {
    answerWith(readsConsumedRow, neverAnswers());
    const pending = newStore().provisionOrganization(request);
    const settled = vi.fn();
    pending.then(settled, settled);

    await vi.advanceTimersByTimeAsync(SETTLEMENT_DEADLINE_MS - 1);

    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledOnce();
  });

  it("rejects the call, and still reports the attempt's failure, when the attempt failed and the settlement then ran out of time", async () => {
    answerWith(neverAnswers(), neverAnswers());
    const store = newStore();

    const rejection = await rejectedAfter(
      store.provisionOrganization(request),
      ATTEMPT_DEADLINE_MS + SETTLEMENT_DEADLINE_MS,
    );

    expect(rejection).toBeInstanceOf(ProvisioningStoreError);
    expect((rejection as ProvisioningStoreError).cause).toEqual({
      name: "SettlementDeadlineError",
    });
    expect(facts).toEqual([
      { stage: "read", errorType: "AttemptDeadlineError", sqlState: undefined },
    ]);
  });

  it("rejects when the live directory hangs inside the settlement, and reads no row after the directory's late answer", async () => {
    let answerTheDirectory: (holds: boolean) => void = () => undefined;
    directory.answer = () =>
      new Promise<boolean>((resolve) => {
        answerTheDirectory = resolve;
      });
    answerWith(readsConsumedRow, readsSlug, readsConsumedRow);

    const rejection = await rejectedAfter(
      newStore().provisionOrganization(request),
      SETTLEMENT_DEADLINE_MS,
    );
    answerTheDirectory(false);
    await vi.advanceTimersByTimeAsync(SETTLEMENT_DEADLINE_MS);

    expect((rejection as ProvisioningStoreError).cause).toEqual({
      name: "SettlementDeadlineError",
    });
    expect(orderSent()).toEqual(["read-row", "read-slug", "directory"]);
    expect(unhandled).toEqual([]);
  });

  it("leaves no unhandled rejection when the directory fails after the limit", async () => {
    let failTheDirectory: (failure: unknown) => void = () => undefined;
    directory.answer = () =>
      new Promise<boolean>((_resolve, reject) => {
        failTheDirectory = reject;
      });
    answerWith(readsConsumedRow, readsSlug);

    await rejectedAfter(
      newStore().provisionOrganization(request),
      SETTLEMENT_DEADLINE_MS,
    );
    failTheDirectory(new Error("the directory failed late"));
    await vi.advanceTimersByTimeAsync(0);

    expect(unhandled).toEqual([]);
  });

  it("limits readLink by the same figure, from its own start, and names the operation it was doing", async () => {
    answerWith(neverAnswers());

    const rejection = await rejectedAfter(
      newStore().readLink(TOKEN_HASH),
      SETTLEMENT_DEADLINE_MS,
    );

    expect(rejection).toBeInstanceOf(ProvisioningStoreError);
    expect((rejection as ProvisioningStoreError).operation).toBe("read a link");
    expect((rejection as ProvisioningStoreError).cause).toEqual({
      name: "SettlementDeadlineError",
    });
    expect(requestSignals[0]?.aborted).toBe(true);
  });

  it("answers readLink in time when its reads answer in time, and leaves no timer behind", async () => {
    answerWith(readsSlug, readsLiveRow);

    const reading = await newStore().readLink(TOKEN_HASH);

    expect(reading.kind).toBe("ready");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the limits as options", () => {
  beforeEach(() => {
    installScriptedFetch();
  });

  it("use the options' figures instead of the defaults", async () => {
    answerWith(neverAnswers(), readsSlug, readsLiveRow);
    const store = newStore({ attemptDeadlineMs: 50, settlementDeadlineMs: 20 });

    const outcome = await provisionedAfter(50, store);

    expect(outcome.kind).toBe("try-again");
    expect(facts[0]?.errorType).toBe("AttemptDeadlineError");
  });

  it.each([
    ["attemptDeadlineMs", { attemptDeadlineMs: 0 }],
    ["attemptDeadlineMs", { attemptDeadlineMs: 1.5 }],
    ["settlementDeadlineMs", { settlementDeadlineMs: -1 }],
    ["settlementDeadlineMs", { settlementDeadlineMs: Number.NaN }],
  ])("refuses a bad %s when the store is made", (name, option) => {
    expect(() => newStore(option)).toThrow(new RegExp(name));
  });

  it("leaves no timer behind when a call ends before its limits", async () => {
    answerWith(readsConsumedRow, readsSlug, readsConsumedRow);

    await provisionedAfter(0);

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a hook that fails on a deadline's report", () => {
  beforeEach(() => {
    installScriptedFetch();
  });

  it.each([
    [
      "throws",
      () => {
        throw new Error("hook failed");
      },
    ],
    [
      "returns a promise that rejects",
      () => Promise.reject(new Error("hook failed")),
    ],
  ])(
    "cannot change the outcome when it %s, nor leave an unhandled rejection",
    async (_how, hook) => {
      answerWith(neverAnswers(), readsSlug, readsLiveRow);

      const outcome = await provisionedAfter(
        ATTEMPT_DEADLINE_MS,
        newStore({ onAttemptFailure: hook as () => void }),
      );
      await vi.advanceTimersByTimeAsync(0);

      expect(outcome).toEqual({ kind: "try-again" });
      expect(unhandled).toEqual([]);
    },
  );
});

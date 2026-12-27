import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonPublicSignUpStore } from "../src/neon-public-sign-up-store.js";
import { SignUpStoreError } from "../src/provisioning-sign-up-store.js";
import type {
  NewSignUp,
  PublicSignUpStore,
} from "../src/provisioning-sign-up-store.js";
import {
  AnswersTakenToAFailedHold,
  BuildsItsStatementsByHand,
  KeepsTheDriversError,
  NeverAsksAgainAfterAViolation,
  ReadsLoosely,
  ReadsOnce,
  RepeatsEveryTransientFailureOfAHold,
  RetriesTheHold,
  SendsTheHoldOnce,
  SendsTheInsertFirst,
  SendsTwoLoneStatements,
  TrustsAnyReply,
} from "./support/faulty-public-sign-up-stores.js";
import {
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  answerTransactionWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * `NeonPublicSignUpStore` over a recording driver, with no database: what it sends, in what order and how, what it makes
 * of a reply, and that no failure carries a value of the row. Each check is a function over a store factory, so it runs
 * on the real store and then on a store with one planted defect, which it must fail. That Postgres answers these
 * statements as the reader expects is shown in `neon-public-sign-up-store.live.test.ts`.
 */
type StoreFactory = () => PublicSignUpStore;

interface SendCheck {
  readonly name: string;
  readonly run: (makeStore: StoreFactory) => Promise<void>;
}

const URL_HANDED_IN = WELL_FORMED_UNREACHABLE_VALUE;
const SLUG = "acme-offline-store";
const DISPLAY_NAME = "Acme Offline Kitchens";
const ADDRESS = "visitor.offline@example.test";
const TOKEN_HASH = "ab".repeat(32);
const VALUES_OF_THE_ROW: readonly string[] = [
  SLUG,
  DISPLAY_NAME,
  ADDRESS,
  TOKEN_HASH,
];
const BACKOFF_TOTAL_MS = 2_000;
const COLD_START_MESSAGE =
  'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}';
const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";

function signUp(overrides: Partial<NewSignUp> = {}): NewSignUp {
  return {
    id: "offlineSignUpId000001",
    tokenHash: TOKEN_HASH,
    slug: SLUG,
    displayName: DISPLAY_NAME,
    email: ADDRESS,
    emailNormalForm: ADDRESS,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    ...overrides,
  };
}

function normalised(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** A driver refusal that echoes the row, as Postgres's "Failing row contains" does, and carries the check it broke. */
function refusalEchoingTheRow(code: string): NeonDbError {
  const echo = `Failing row contains (${VALUES_OF_THE_ROW.join(", ")})`;
  return Object.assign(new NeonDbError(`${echo} ${SLUG}`), {
    code,
    detail: echo,
    constraint: "organization_signups_email_length",
  });
}

function coldStartRefusal(): NeonDbError {
  return new NeonDbError(COLD_START_MESSAGE);
}

function emptyReply(): SyntaxError {
  return new SyntaxError("Unexpected end of JSON input");
}

async function rejectionOf(pending: Promise<unknown>): Promise<unknown> {
  try {
    await pending;
  } catch (error) {
    return error;
  }
  return undefined;
}

async function settledAfterBackoffs<Value>(
  pending: Promise<Value>,
): Promise<Value> {
  // A failure that is not repeated rejects before the timers move; this marks it handled, and `pending` still rejects.
  pending.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(BACKOFF_TOTAL_MS);
  return pending;
}

function expectNothingSent(): void {
  expect(queryDriver.transactions).toEqual([]);
  expect(queryDriver.statements).toEqual([]);
}

const SEND_CHECKS: readonly SendCheck[] = [
  {
    name: "a hold is one transaction of the delete and then the insert, with no lone statement and no isolation level",
    run: async (makeStore) => {
      answerTransactionWith([[], [{ stored: 1 }]]);

      await makeStore().holdName(signUp());

      expect(queryDriver.statements).toEqual([]);
      expect(queryDriver.transactions).toHaveLength(1);
      const [sent] = queryDriver.transactions;
      const texts = (sent?.statements ?? []).map(({ text }) =>
        normalised(text),
      );
      expect(texts).toHaveLength(2);
      expect(texts[0]).toMatch(/^delete from organization_signups /);
      expect(texts[1]).toMatch(
        /^with stored as \( insert into organization_signups /,
      );
      expect(sent?.statements[0]?.values).toEqual([SLUG]);
      expect(sent?.options).toBeUndefined();
    },
  },
  {
    name: "a hold answers held for one stored row and already-held for none",
    run: async (makeStore) => {
      answerTransactionWith([[], [{ stored: 1 }]]);
      answerTransactionWith([[], [{ stored: 0 }]]);

      const outcomes = [
        await makeStore().holdName(signUp()),
        await makeStore().holdName(signUp()),
      ];

      expect(outcomes).toEqual(["held", "already-held"]);
    },
  },
  {
    name: "a row the process's rules refuse sends nothing and is the typed error",
    run: async (makeStore) => {
      const refused = signUp({ tokenHash: "a".repeat(63) });

      const failure = await rejectionOf(makeStore().holdName(refused));

      expect(failure).toBeInstanceOf(SignUpStoreError);
      expectNothingSent();
    },
  },
  {
    name: "a cold-start refusal of a hold is repeated, and the success after it is held, in two sends",
    run: async (makeStore) => {
      vi.useFakeTimers();
      failQueryWith(coldStartRefusal());
      answerTransactionWith([[], [{ stored: 1 }]]);

      const outcome = await settledAfterBackoffs(
        makeStore().holdName(signUp()),
      );

      expect(outcome).toBe("held");
      expect(queryDriver.transactions).toHaveLength(2);
    },
  },
  {
    name: "a hold that keeps meeting a cold start is the typed error after three sends and no more",
    run: async (makeStore) => {
      vi.useFakeTimers();
      for (let send = 0; send < 3; send += 1) {
        failQueryWith(coldStartRefusal());
      }
      answerTransactionWith([[], [{ stored: 1 }]]);

      const failure = await settledAfterBackoffs(
        rejectionOf(makeStore().holdName(signUp())),
      );

      expect(failure).toBeInstanceOf(SignUpStoreError);
      expect(queryDriver.transactions).toHaveLength(3);
    },
  },
  {
    name: "an empty reply to a hold is sent once and is an error, never already-held",
    run: async (makeStore) => {
      vi.useFakeTimers();
      failQueryWith(emptyReply());
      answerQueryWith([{ is_held: true }]);
      answerTransactionWith([[], [{ stored: 1 }]]);

      const failure = await settledAfterBackoffs(
        rejectionOf(makeStore().holdName(signUp())),
      );

      expect(failure).toBeInstanceOf(SignUpStoreError);
      expect(queryDriver.transactions).toHaveLength(1);
    },
  },
  {
    name: "a unique violation is already-held when the name is then found held, and nothing is sent twice",
    run: async (makeStore) => {
      failQueryWith(refusalEchoingTheRow(UNIQUE_VIOLATION));
      answerQueryWith([{ is_held: true }]);

      const outcome = await makeStore().holdName(signUp());

      expect(outcome).toBe("already-held");
      expect(queryDriver.transactions).toHaveLength(1);
      expect(queryDriver.statements).toHaveLength(1);
    },
  },
  {
    name: "a unique violation of a name that is not held is an error, as an id or a token hash can collide too",
    run: async (makeStore) => {
      failQueryWith(refusalEchoingTheRow(UNIQUE_VIOLATION));
      answerQueryWith([{ is_held: false }]);

      const failure = await rejectionOf(makeStore().holdName(signUp()));

      expect(failure).toBeInstanceOf(SignUpStoreError);
    },
  },
  {
    name: "a unique violation whose name check then fails is an error and not already-held",
    run: async (makeStore) => {
      failQueryWith(refusalEchoingTheRow(UNIQUE_VIOLATION));
      failQueryWith(refusalEchoingTheRow(CHECK_VIOLATION));

      const failure = await rejectionOf(makeStore().holdName(signUp()));

      expect(failure).toBeInstanceOf(SignUpStoreError);
    },
  },
  {
    name: "each failure names its operation and keeps only the driver's type and code, never a value of the row",
    run: async (makeStore) => {
      const calls: readonly [
        string,
        (store: PublicSignUpStore) => Promise<unknown>,
      ][] = [
        ["hold a name", (store) => store.holdName(signUp())],
        ["check a name", (store) => store.isNameHeld(SLUG)],
        ["prune expired sign-ups", (store) => store.pruneExpired()],
      ];

      for (const [operation, call] of calls) {
        failQueryWith(refusalEchoingTheRow(CHECK_VIOLATION));

        const failure = await rejectionOf(call(makeStore()));

        expect(failure, operation).toBeInstanceOf(SignUpStoreError);
        expect((failure as SignUpStoreError).operation).toBe(operation);
        expect((failure as Error).cause, operation).toEqual({
          name: "NeonDbError",
          code: CHECK_VIOLATION,
        });
        expect(markersFoundOn(failure, VALUES_OF_THE_ROW), operation).toEqual(
          [],
        );
      }
    },
  },
  {
    name: "a reply that is not the shape asked for is the typed error, never an outcome",
    run: async (makeStore) => {
      const store = makeStore();
      const badHolds: readonly unknown[][] = [
        [],
        [[]],
        [[], []],
        [[], [{ stored: 2 }]],
        [[], [{ stored: "1" }]],
        [[], [{ stored: 1 }, { stored: 1 }]],
        [[], "rows"],
      ];
      for (const reply of badHolds) {
        answerTransactionWith(reply);
        const failure = await rejectionOf(store.holdName(signUp()));
        expect(failure, JSON.stringify(reply)).toBeInstanceOf(SignUpStoreError);
      }
    },
  },
  {
    name: "a name check and a prune read their rows strictly",
    run: async (makeStore) => {
      const store = makeStore();
      for (const reply of [[], [{ is_held: "yes" }], [{ is_held: 1 }]]) {
        answerQueryWith(reply);
        expect(
          await rejectionOf(store.isNameHeld(SLUG)),
          JSON.stringify(reply),
        ).toBeInstanceOf(SignUpStoreError);
      }
      for (const reply of [
        [],
        [{ removed: "3" }],
        [{ removed: -1 }],
        [{ removed: 1.5 }],
      ]) {
        answerQueryWith(reply);
        expect(
          await rejectionOf(store.pruneExpired()),
          JSON.stringify(reply),
        ).toBeInstanceOf(SignUpStoreError);
      }
    },
  },
  {
    name: "a name check and a prune are each sent once and repeated after a cold-start refusal",
    run: async (makeStore) => {
      vi.useFakeTimers();
      failQueryWith(coldStartRefusal());
      answerQueryWith([{ is_held: true }]);
      failQueryWith(coldStartRefusal());
      answerQueryWith([{ removed: 3 }]);
      const store = makeStore();

      const isHeld = await settledAfterBackoffs(store.isNameHeld(SLUG));
      const removed = await settledAfterBackoffs(store.pruneExpired());

      expect([isHeld, removed]).toEqual([true, 3]);
      expect(queryDriver.transactions).toEqual([]);
      expect(queryDriver.statements).toHaveLength(4);
    },
  },
];

async function checksThatFailOn(makeStore: StoreFactory): Promise<string[]> {
  const failed: string[] = [];
  for (const { name, run } of SEND_CHECKS) {
    resetQueryDriver();
    try {
      await run(makeStore);
    } catch {
      failed.push(name);
    } finally {
      vi.useRealTimers();
    }
  }
  return failed;
}

const honest = (): PublicSignUpStore =>
  new NeonPublicSignUpStore(URL_HANDED_IN);

beforeEach(resetQueryDriver);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("NeonPublicSignUpStore, on a recording driver", () => {
  it.each(SEND_CHECKS.map(({ name, run }) => [name, run] as const))(
    "%s",
    async (_name, run) => {
      await run(honest).finally(() => vi.useRealTimers());
    },
  );
});

interface PlantedFault {
  readonly fault: string;
  readonly makeStore: StoreFactory;
  /** The checks that must fail on it, by a piece of their names. */
  readonly caughtBy: RegExp;
}

const PLANTED_FAULTS: readonly PlantedFault[] = [
  {
    fault: "a failed hold is sent a second time",
    makeStore: () => new RetriesTheHold(honest()),
    caughtBy: /an empty reply to a hold is sent once/,
  },
  {
    fault: "a hold is repeated after an empty reply too, as a read is",
    makeStore: () =>
      new RepeatsEveryTransientFailureOfAHold(honest(), URL_HANDED_IN),
    caughtBy: /an empty reply to a hold is sent once/,
  },
  {
    fault: "a hold is never repeated, a cold-start refusal included",
    makeStore: () => new SendsTheHoldOnce(honest(), URL_HANDED_IN),
    caughtBy:
      /a cold-start refusal of a hold is repeated|keeps meeting a cold start/,
  },
  {
    fault: "a failed hold is answered already-held",
    makeStore: () => new AnswersTakenToAFailedHold(honest()),
    caughtBy:
      /never already-held|whose name check then fails|name that is not held/,
  },
  {
    fault: "the two statements of a hold are sent one by one",
    makeStore: () => new SendsTwoLoneStatements(honest(), URL_HANDED_IN),
    caughtBy: /one transaction of the delete and then the insert/,
  },
  {
    fault: "the insert is sent before the delete",
    makeStore: () => new SendsTheInsertFirst(honest(), URL_HANDED_IN),
    caughtBy: /one transaction of the delete and then the insert/,
  },
  {
    fault: "the driver's own error is kept as the cause",
    makeStore: () => new KeepsTheDriversError(honest(), URL_HANDED_IN),
    caughtBy: /never a value of the row/,
  },
  {
    fault: "a row the process refuses is sent all the same",
    makeStore: () => new BuildsItsStatementsByHand(honest(), URL_HANDED_IN),
    caughtBy: /the process's rules refuse sends nothing/,
  },
  {
    fault: "any reply to a hold is answered held",
    makeStore: () => new TrustsAnyReply(honest(), URL_HANDED_IN),
    caughtBy: /already-held for none|not the shape asked for/,
  },
  {
    fault:
      "a violation of the name's unique index is an error and never already-held",
    makeStore: () => new NeverAsksAgainAfterAViolation(honest(), URL_HANDED_IN),
    caughtBy: /already-held when the name is then found held/,
  },
  {
    fault: "a name check and a prune take any reply for an answer",
    makeStore: () => new ReadsLoosely(honest(), URL_HANDED_IN),
    caughtBy: /read their rows strictly/,
  },
  {
    fault: "a name check and a prune are sent once",
    makeStore: () => new ReadsOnce(honest(), URL_HANDED_IN),
    caughtBy: /repeated after a cold-start refusal/,
  },
];

describe("the checks fail on a planted fault", () => {
  it("fails none of them on the honest store", async () => {
    expect(await checksThatFailOn(honest)).toEqual([]);
  });

  it.each(PLANTED_FAULTS)("$fault", async ({ makeStore, caughtBy }) => {
    const failed = await checksThatFailOn(makeStore);

    expect(
      failed.some((name) => caughtBy.test(name)),
      failed.join(" | "),
    ).toBe(true);
  });

  it("names each fault once, and every check is caught by some fault", () => {
    const names = PLANTED_FAULTS.map(({ fault }) => fault);

    expect(new Set(names).size).toBe(names.length);
    const uncaught = SEND_CHECKS.filter(
      ({ name }) => !PLANTED_FAULTS.some(({ caughtBy }) => caughtBy.test(name)),
    ).map(({ name }) => name);
    expect(uncaught).toEqual([]);
  });
});

describe("NeonPublicSignUpStore without a usable connection", () => {
  it("is made with no DATABASE_URL, and the first call is the typed error with no statement sent", async () => {
    vi.stubEnv("DATABASE_URL", "");

    const store = new NeonPublicSignUpStore();
    const failure = await rejectionOf(store.holdName(signUp()));

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect((failure as Error).cause).toEqual({ name: "Error" });
    expectNothingSent();
  });

  it("refuses a connection string that is not one, naming none of it", async () => {
    const failure = await rejectionOf(
      new NeonPublicSignUpStore(`${TOKEN_HASH} not a url`).isNameHeld(SLUG),
    );

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect(markersFoundOn(failure, [TOKEN_HASH])).toEqual([]);
    expectNothingSent();
  });
});

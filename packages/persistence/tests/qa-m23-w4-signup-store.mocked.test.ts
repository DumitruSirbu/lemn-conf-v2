import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonPublicSignUpStore } from "../src/neon-public-sign-up-store.js";
import { SignUpStoreError } from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  FAKE_MARKERS,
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
 * Adversarial QA of M23 W4 early (`NeonPublicSignUpStore`) over the recording driver: the failures and replies the
 * developer's file does not queue. Each case is written to kill a mutant of the production file that the developer's
 * file leaves standing (the list is in the QA report), and to hold the store to its own class comment: every failure
 * leaves as a `SignUpStoreError` that names its operation and carries nothing of the row.
 */

const SLUG = "qa-mocked-slug";
const DISPLAY_NAME = "Qa Mocked Kitchens";
const ADDRESS = "visitor.mocked@example.test";
const ADDRESS_NORMAL_FORM = "normal.mocked@example.test";
const TOKEN_HASH = "ef".repeat(32);
const ROW_ID = "qaMockedSignUpId00001";
const ROW_VALUES: readonly string[] = [
  SLUG,
  DISPLAY_NAME,
  ADDRESS,
  ADDRESS_NORMAL_FORM,
  TOKEN_HASH,
  ROW_ID,
];
const BACKOFF_PAST_ALL_MS = 5_000;
const COLD_START_MESSAGE =
  'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}';

function signUp(overrides: Partial<NewSignUp> = {}): NewSignUp {
  return {
    id: ROW_ID,
    tokenHash: TOKEN_HASH,
    slug: SLUG,
    displayName: DISPLAY_NAME,
    email: ADDRESS,
    emailNormalForm: ADDRESS_NORMAL_FORM,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    ...overrides,
  };
}

function store(): NeonPublicSignUpStore {
  return new NeonPublicSignUpStore(WELL_FORMED_UNREACHABLE_VALUE);
}

function violationWithCode(code: string | undefined): NeonDbError {
  const echo = `Failing row contains (${ROW_VALUES.join(", ")})`;
  return Object.assign(new NeonDbError(`${echo} ${code ?? ""}`), {
    code,
    detail: echo,
  });
}

async function rejectionOf(pending: Promise<unknown>): Promise<unknown> {
  pending.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(BACKOFF_PAST_ALL_MS);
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
  pending.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(BACKOFF_PAST_ALL_MS);
  return pending;
}

beforeEach(() => {
  resetQueryDriver();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("a failed hold is already-held only for a unique violation of a name then found held", () => {
  it.each([
    ["a check violation", "23514"],
    ["a not-null violation", "23502"],
    ["a foreign-key violation", "23503"],
    ["an exclusion violation", "23P01"],
    ["a serialization failure", "40001"],
    ["a deadlock", "40P01"],
    ["a text with a NUL", "22021"],
    ["a missing grant", "42501"],
    ["a missing table", "42P01"],
    ["a code that only starts like the unique one", "235051"],
    ["a code that only ends like the unique one", "x23505"],
    ["no code at all", undefined],
  ])(
    "%s is an error even when the name is held by someone else",
    async (_label, code) => {
      failQueryWith(violationWithCode(code));
      answerQueryWith([{ is_held: true }]);

      const failure = await rejectionOf(store().holdName(signUp()));

      expect(failure).toBeInstanceOf(SignUpStoreError);
      expect((failure as SignUpStoreError).operation).toBe("hold a name");
      expect(queryDriver.transactions).toHaveLength(1);
    },
  );

  it("a plain error that only carries the unique code is an error: the driver's own class is what is asked", async () => {
    failQueryWith(Object.assign(new Error("duplicate key"), { code: "23505" }));
    answerQueryWith([{ is_held: true }]);

    const failure = await rejectionOf(store().holdName(signUp()));

    expect(failure).toBeInstanceOf(SignUpStoreError);
  });

  it.each([
    ["a text for a boolean", [{ is_held: "true" }]],
    ["a number for a boolean", [{ is_held: 1 }]],
    ["no row", []],
    ["two rows", [{ is_held: true }, { is_held: true }]],
    ["a null", [{ is_held: null }]],
    ["another column", [{ held: true }]],
  ])(
    "a unique violation whose name check answers %s is an error, never already-held",
    async (_label, rows) => {
      failQueryWith(violationWithCode("23505"));
      answerQueryWith(rows);

      const failure = await rejectionOf(store().holdName(signUp()));

      expect(failure).toBeInstanceOf(SignUpStoreError);
      expect((failure as Error).cause).toEqual({
        name: "NeonDbError",
        code: "23505",
      });
    },
  );

  it("a unique violation is already-held when the name check itself meets a cold start and then answers held", async () => {
    failQueryWith(violationWithCode("23505"));
    failQueryWith(new NeonDbError(COLD_START_MESSAGE));
    answerQueryWith([{ is_held: true }]);

    const outcome = await settledAfterBackoffs(store().holdName(signUp()));

    expect(outcome).toBe("already-held");
    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.statements).toHaveLength(2);
  });

  it("the name check after a violation sends the slug and no other value of the row", async () => {
    failQueryWith(violationWithCode("23505"));
    answerQueryWith([{ is_held: true }]);

    await store().holdName(signUp());

    expect(queryDriver.statements).toHaveLength(1);
    expect(queryDriver.statements[0]?.values).toEqual([SLUG]);
  });

  it("a violation, then a name check that is refused, leaves as the violation's error and not the check's", async () => {
    failQueryWith(violationWithCode("23505"));
    failQueryWith(violationWithCode("42501"));

    const failure = await rejectionOf(store().holdName(signUp()));

    expect((failure as SignUpStoreError).operation).toBe("hold a name");
    expect((failure as Error).cause).toEqual({
      name: "NeonDbError",
      code: "23505",
    });
  });
});

describe("what a hold makes of a reply that is not the one asked for", () => {
  const SHAPES_THAT_ARE_NOT_ONE_STORED_ROW: readonly (readonly [
    string,
    unknown,
  ])[] = [
    ["three results", [[], [{ stored: 1 }], []]],
    [
      "three results, the stored count in the middle",
      [[], [{ stored: 1 }], [{ stored: 1 }]],
    ],
    ["one result", [[{ stored: 1 }]]],
    ["a stored count of -1", [[], [{ stored: -1 }]]],
    ["a stored count of 1.5", [[], [{ stored: 1.5 }]]],
    ["a stored count of NaN", [[], [{ stored: Number.NaN }]]],
    ["a stored count of true", [[], [{ stored: true }]]],
    ["a stored count of null", [[], [{ stored: null }]]],
    ["another column", [[], [{ count: 1 }]]],
    ["a last result that is null", [[], null]],
    ["a last result that is an object", [[], { stored: 1 }]],
    ["a last result that is a text", [[], "stored"]],
    ["a row that is an array", [[], [[1]]]],
    ["a row that is null", [[], [null]]],
    ["a row that is a text", [[], ["held"]]],
  ];

  it.each(SHAPES_THAT_ARE_NOT_ONE_STORED_ROW)(
    "%s is the typed error, with no cause and the operation named",
    async (_label, reply) => {
      answerTransactionWith(reply as readonly unknown[]);

      const failure = await rejectionOf(store().holdName(signUp()));

      expect(failure).toBeInstanceOf(SignUpStoreError);
      expect((failure as SignUpStoreError).operation).toBe("hold a name");
      expect((failure as Error).cause).toBeUndefined();
      expect(queryDriver.transactions).toHaveLength(1);
      expect(queryDriver.statements).toHaveLength(0);
    },
  );

  it("a shape failure of a hold never asks the name again: only a unique violation does", async () => {
    answerTransactionWith([[], [{ stored: 7 }]]);
    answerQueryWith([{ is_held: true }]);

    const failure = await rejectionOf(store().holdName(signUp()));

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("the first result, which belongs to the delete, is not read", async () => {
    answerTransactionWith([
      [{ stored: 0 }, { anything: "at all" }],
      [{ stored: 1 }],
    ]);

    expect(await store().holdName(signUp())).toBe("held");
  });
});

describe("a name check and a prune are strict about the rows, and repeat a read after each transient failure", () => {
  it("a name check of two rows is the typed error", async () => {
    answerQueryWith([{ is_held: true }, { is_held: true }]);

    const failure = await rejectionOf(store().isNameHeld(SLUG));

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect((failure as SignUpStoreError).operation).toBe("check a name");
    expect((failure as Error).cause).toBeUndefined();
  });

  it("a prune of two rows is the typed error", async () => {
    answerQueryWith([{ removed: 1 }, { removed: 1 }]);

    const failure = await rejectionOf(store().pruneExpired());

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect((failure as SignUpStoreError).operation).toBe(
      "prune expired sign-ups",
    );
  });

  it.each([null, undefined, "rows", 3, { is_held: true }])(
    "a reply of %j to a name check or a prune is the typed error",
    async (reply) => {
      answerQueryWith(reply);
      answerQueryWith(reply);

      const checkFailure = await rejectionOf(store().isNameHeld(SLUG));
      const pruneFailure = await rejectionOf(store().pruneExpired());

      expect(checkFailure).toBeInstanceOf(SignUpStoreError);
      expect(pruneFailure).toBeInstanceOf(SignUpStoreError);
    },
  );

  it.each([
    ["a count of 0", 0],
    ["a count of 1", 1],
    ["a large count", 2_147_483_647],
  ])("a prune answering %s answers it", async (_label, removed) => {
    answerQueryWith([{ removed }]);

    expect(await store().pruneExpired()).toBe(removed);
  });

  it("a name check and a prune are repeated after an empty reply as after a cold start", async () => {
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerQueryWith([{ is_held: false }]);
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerQueryWith([{ removed: 2 }]);
    const instance = store();

    const isHeld = await settledAfterBackoffs(instance.isNameHeld(SLUG));
    const removed = await settledAfterBackoffs(instance.pruneExpired());

    expect([isHeld, removed]).toEqual([false, 2]);
    expect(queryDriver.statements).toHaveLength(4);
  });

  it("a name check is not repeated after a refusal of Postgres, and a prune is not either", async () => {
    failQueryWith(violationWithCode("42501"));
    answerQueryWith([{ is_held: true }]);
    failQueryWith(violationWithCode("42501"));
    answerQueryWith([{ removed: 1 }]);
    const instance = store();

    const check = await rejectionOf(instance.isNameHeld(SLUG));
    const prune = await rejectionOf(instance.pruneExpired());

    expect(check).toBeInstanceOf(SignUpStoreError);
    expect(prune).toBeInstanceOf(SignUpStoreError);
    expect(queryDriver.statements).toHaveLength(2);
  });

  it("a name check that keeps meeting a cold start fails after its third send with the driver's reduced error", async () => {
    for (let send = 0; send < 3; send += 1) {
      failQueryWith(new NeonDbError(COLD_START_MESSAGE));
    }
    answerQueryWith([{ is_held: true }]);

    const failure = await rejectionOf(store().isNameHeld(SLUG));

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect(queryDriver.statements).toHaveLength(3);
  });
});

describe("a hold sends what the row holds, and only that", () => {
  it("binds each value of the row once to its own column, the locales as a list, and the lifetime in hours", async () => {
    answerTransactionWith([[], [{ stored: 1 }]]);

    await store().holdName(
      signUp({ locales: ["ru", "ro"], defaultLocale: "ru" }),
    );

    const [sent] = queryDriver.transactions;
    expect(sent?.statements[0]?.values).toEqual([SLUG]);
    expect(sent?.statements[1]?.values).toEqual([
      ROW_ID,
      TOKEN_HASH,
      SLUG,
      DISPLAY_NAME,
      ADDRESS,
      ADDRESS_NORMAL_FORM,
      ["ru", "ro"],
      "ru",
      24,
      SLUG,
    ]);
  });

  it("leaves the row it was handed as it was, even when it is frozen", async () => {
    answerTransactionWith([[], [{ stored: 1 }]]);
    const frozen = Object.freeze(
      signUp({ locales: Object.freeze(["ro", "ru"]) }),
    );

    await expect(store().holdName(frozen)).resolves.toBe("held");
    expect(frozen.locales).toEqual(["ro", "ru"]);
  });

  it("two holds at once each send their own row in their own transaction, and each gets its own answer", async () => {
    const other = signUp({
      id: "qaMockedSignUpId00002",
      slug: "qa-mocked-other",
      tokenHash: "12".repeat(32),
    });
    answerTransactionWith([[], [{ stored: 1 }]]);
    answerTransactionWith([[], [{ stored: 0 }]]);
    const instance = store();

    const outcomes = await Promise.all([
      instance.holdName(signUp()),
      instance.holdName(other),
    ]);

    expect(outcomes).toEqual(["held", "already-held"]);
    expect(queryDriver.transactions).toHaveLength(2);
    expect(
      queryDriver.transactions.map(({ statements }) => statements[0]?.values),
    ).toEqual([[SLUG], ["qa-mocked-other"]]);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("is usable again after a failed hold: nothing of the failure is kept", async () => {
    failQueryWith(violationWithCode("23514"));
    answerTransactionWith([[], [{ stored: 1 }]]);
    const instance = store();

    const failure = await rejectionOf(instance.holdName(signUp()));
    const outcome = await instance.holdName(signUp());

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect(outcome).toBe("held");
  });
});

describe("a refused connection is the call's typed error, is not remembered, and is not retried with another string", () => {
  it("a missing DATABASE_URL fails each of the three calls without a statement, and a later valid one is used", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const instance = new NeonPublicSignUpStore();

    const failures = await Promise.all([
      rejectionOf(instance.holdName(signUp())),
      rejectionOf(instance.isNameHeld(SLUG)),
      rejectionOf(instance.pruneExpired()),
    ]);

    for (const failure of failures) {
      expect(failure).toBeInstanceOf(SignUpStoreError);
      expect(markersFoundOn(failure, [...ROW_VALUES, ...FAKE_MARKERS])).toEqual(
        [],
      );
    }
    expect(queryDriver.transactions).toHaveLength(0);
    expect(queryDriver.statements).toHaveLength(0);
    vi.stubEnv("DATABASE_URL", WELL_FORMED_UNREACHABLE_VALUE);
    answerQueryWith([{ is_held: true }]);
    expect(await instance.isNameHeld(SLUG)).toBe(true);
  });

  it("an empty string handed in is refused and does not fall back to DATABASE_URL", async () => {
    vi.stubEnv("DATABASE_URL", WELL_FORMED_UNREACHABLE_VALUE);
    answerQueryWith([{ is_held: true }]);

    const failure = await rejectionOf(
      new NeonPublicSignUpStore("").isNameHeld(SLUG),
    );

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect(queryDriver.statements).toHaveLength(0);
  });
});

describe("no failure carries a value of the row, by any route a log or a response can take", () => {
  const FAILURES: readonly (readonly [string, () => unknown])[] = [
    ["a driver error echoing the row", () => violationWithCode("23514")],
    ["a unique violation echoing the row", () => violationWithCode("23505")],
    ["a text rejected", () => `rejected with ${ROW_VALUES.join(" ")}`],
    ["null", () => null],
    ["undefined", () => undefined],
    ["a number", () => 42],
    ["an array of the row's values", () => [...ROW_VALUES]],
    [
      "an object whose own properties are the row",
      () => ({ email: ADDRESS, tokenHash: TOKEN_HASH, slug: SLUG }),
    ],
    [
      "an error whose name is the e-mail address",
      () => Object.assign(new Error("x"), { name: ADDRESS }),
    ],
    [
      "an error whose code is the token hash",
      () => Object.assign(new Error("x"), { code: TOKEN_HASH }),
    ],
    [
      "an error whose cause is the row",
      () => new Error("x", { cause: { email: ADDRESS, hash: TOKEN_HASH } }),
    ],
    [
      "an AggregateError of echoes",
      () =>
        new AggregateError([new Error(ADDRESS), new Error(TOKEN_HASH)], SLUG),
    ],
  ];

  async function everyCall(failure: unknown): Promise<unknown[]> {
    const instance = store();
    const calls: (() => Promise<unknown>)[] = [
      () => instance.holdName(signUp()),
      () => instance.isNameHeld(SLUG),
      () => instance.pruneExpired(),
    ];
    const failures: unknown[] = [];
    for (const call of calls) {
      failQueryWith(failure);
      failures.push(await rejectionOf(call()));
    }
    return failures;
  }

  it.each(FAILURES)(
    "%s leaves each call as a typed error with the operation in its message and no marker anywhere",
    async (_label, makeFailure) => {
      const writes = [
        vi.spyOn(console, "log"),
        vi.spyOn(console, "error"),
        vi.spyOn(console, "warn"),
        vi.spyOn(console, "info"),
        vi.spyOn(console, "debug"),
        vi.spyOn(process.stdout, "write"),
        vi.spyOn(process.stderr, "write"),
      ];

      const failures = await everyCall(makeFailure());

      for (const failure of failures) {
        expect(failure).toBeInstanceOf(SignUpStoreError);
        expect(markersFoundOn(failure, ROW_VALUES)).toEqual([]);
        const text = [
          String(failure),
          JSON.stringify(failure),
          JSON.stringify(failure, Object.getOwnPropertyNames(failure)),
          JSON.stringify(structuredClone(failure)),
        ].join("\n");
        for (const value of ROW_VALUES) expect(text).not.toContain(value);
      }
      for (const write of writes) expect(write).not.toHaveBeenCalled();
    },
  );

  it("an AggregateError is reduced to its type, and its members are not kept", async () => {
    const failures = await everyCall(
      new AggregateError([new Error(ADDRESS)], "x"),
    );

    for (const failure of failures) {
      expect((failure as Error).cause).toEqual({ name: "AggregateError" });
    }
  });
});

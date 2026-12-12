import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ContactSubmissionStoreError,
  MAX_REFERENCE_PROPOSALS,
} from "../src/contact-submission-store.js";
import type { ContactSubmissionOperation } from "../src/contact-submission-store.js";
import { NeonContactSubmissionStore } from "../src/neon-contact-submission-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  DIGEST_A,
  DIGEST_B,
  FAKE_DESIGN_ID,
  FAKE_DOCUMENT_MARKER,
  FAKE_EMAIL,
  FAKE_LOCALITY,
  FAKE_NAME,
  FAKE_PHONE,
  aDesignSubmission,
} from "./support/contact-submission-fixtures.js";
import { proposing } from "./support/contact-submission-store-contract.js";
import {
  FAKE_HOST,
  FAKE_MARKERS,
  FAKE_PASSWORD,
  FAKE_USER,
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The store with the driver replaced: the collision loop, the repeat after a lost reply, and the translation of every
 * failure and every unexpected reply. Nothing here reaches a database.
 */
const CLIENT_REQUEST_ID = "driver-test-request-id";
const [FIRST_REFERENCE, SECOND_REFERENCE, THIRD_REFERENCE, FOURTH_REFERENCE] = [
  "LM-AAAAAAAA",
  "LM-BBBBBBBB",
  "LM-CCCCCCCC",
  "LM-DDDDDDDD",
] as const;
const REFERENCES = [
  FIRST_REFERENCE,
  SECOND_REFERENCE,
  THIRD_REFERENCE,
  FOURTH_REFERENCE,
];
const REFERENCE_UNIQUENESS = "contact_submissions_reference_is_unique";
const ORGANIZATION_REFERENCE_UNIQUENESS =
  "contact_submissions_organization_reference_unique";
const NON_ARBITER_INDEX =
  "contact_submissions_organization_client_request_id_unique";
const ORGANIZATION = parseOrganizationId(4242);
const STORED_REVISION = "7";
const LONGER_THAN_EVERY_BACKOFF_MS = 5_000;
const ATTEMPTS_IN_THE_RETRY_BUDGET = 3;
const LEAKING_TEXT = `postgres://${FAKE_USER}:${FAKE_PASSWORD}@${FAKE_HOST}/db`;

/** A recognisable fake of every stored field, which a driver's error holds in every place it can. */
const STORED_FIELD_MARKERS = [
  FAKE_NAME,
  FAKE_PHONE,
  FAKE_EMAIL,
  FAKE_LOCALITY,
  FAKE_DOCUMENT_MARKER,
  FAKE_DESIGN_ID,
  CLIENT_REQUEST_ID,
  DIGEST_A,
];
const ALL_MARKERS = [...FAKE_MARKERS, ...STORED_FIELD_MARKERS];

const recordedRow = (reference: string, changes: object = {}): object => ({
  reference,
  is_new: true,
  is_same_payload: true,
  is_notified: false,
  ...changes,
});

function newStore(...proposals: string[]): NeonContactSubmissionStore {
  return new NeonContactSubmissionStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
    { proposeReference: proposing(...proposals) },
  );
}

/** The statement of each transaction the store sent, after the executor's context statement. */
function statementsSent(): readonly (SentQuery | undefined)[] {
  return queryDriver.transactions.map(({ statements }) => statements[1]);
}

/** The reference of the upsert in each transaction: the organization, the request id, then the reference. */
function referenceSentIn(transactionIndex: number): unknown {
  return statementsSent()[transactionIndex]?.values[2];
}

/** A reply that throws before the driver has returned a promise, as a driver that cannot build its request does. */
function throwSynchronously(error: unknown): void {
  queryDriver.replies.push(() => {
    throw error;
  });
}

function databaseRefusal(
  code: string,
  constraint: string | undefined,
): NeonDbError {
  return Object.assign(new NeonDbError(`refused ${LEAKING_TEXT}`), {
    code,
    constraint,
    detail: STORED_FIELD_MARKERS.join(" "),
    where: STORED_FIELD_MARKERS.join(" "),
    hint: STORED_FIELD_MARKERS.join(" "),
  });
}

function coldStartRefusal(): NeonDbError {
  return new NeonDbError(
    'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
  );
}

function emptyReply(): SyntaxError {
  return new SyntaxError("Unexpected end of JSON input");
}

async function outcomeOf(pending: Promise<unknown>): Promise<unknown> {
  try {
    return { resolvedWith: await pending };
  } catch (error) {
    return error;
  }
}

async function settleThroughEveryBackoff(
  pending: Promise<unknown>,
): Promise<unknown> {
  const outcome = outcomeOf(pending);
  await vi.advanceTimersByTimeAsync(LONGER_THAN_EVERY_BACKOFF_MS);
  return outcome;
}

beforeEach(() => {
  resetQueryDriver();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a reference that is another request's", () => {
  it("is drawn again with a new proposal, and the answer is the second one's row", async () => {
    failQueryWith(databaseRefusal("23505", REFERENCE_UNIQUENESS));
    answerQueryWith([recordedRow(SECOND_REFERENCE)]);

    const recording = await newStore(...REFERENCES).record(
      aDesignSubmission(CLIENT_REQUEST_ID),
    );

    expect(recording).toEqual({
      kind: "stored",
      reference: SECOND_REFERENCE,
      isNew: true,
      isNotified: false,
    });
    expect([referenceSentIn(0), referenceSentIn(1)]).toEqual([
      FIRST_REFERENCE,
      SECOND_REFERENCE,
    ]);
  });

  it.each([
    ["the global index, which stays until 0052", REFERENCE_UNIQUENESS],
    ["the per-organization index of 0045", ORGANIZATION_REFERENCE_UNIQUENESS],
  ])("is drawn again when %s is the one met", async (_name, constraint) => {
    failQueryWith(databaseRefusal("23505", constraint));
    answerQueryWith([recordedRow(SECOND_REFERENCE)]);

    const recording = await newStore(...REFERENCES).record(
      aDesignSubmission(CLIENT_REQUEST_ID),
    );

    expect(recording).toMatchObject({
      kind: "stored",
      reference: SECOND_REFERENCE,
    });
    expect(statementsSent().map((statement) => statement?.values[0])).toEqual([
      ORGANIZATION,
      ORGANIZATION,
    ]);
  });

  it("is sent again, once, when the per-organization request id index is the one met by a concurrent record of the same id, and answers the replay", async () => {
    failQueryWith(databaseRefusal("23505", NON_ARBITER_INDEX));
    answerQueryWith([recordedRow(FIRST_REFERENCE, { is_new: false })]);

    const recording = await newStore(...REFERENCES).record(
      aDesignSubmission(CLIENT_REQUEST_ID),
    );

    expect(recording).toEqual({
      kind: "stored",
      reference: FIRST_REFERENCE,
      isNew: false,
      isNotified: false,
    });
    expect(queryDriver.transactions).toHaveLength(2);
    expect([referenceSentIn(0), referenceSentIn(1)]).toEqual([
      FIRST_REFERENCE,
      FIRST_REFERENCE,
    ]);
  });

  it("is given up on when the re-send meets the same index again: the store error after two sends in all", async () => {
    for (let send = 0; send < 3; send += 1) {
      failQueryWith(databaseRefusal("23505", NON_ARBITER_INDEX));
    }

    const failure = await rejectionOf(
      newStore(...REFERENCES).record(aDesignSubmission(CLIENT_REQUEST_ID)),
    );

    expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
    expect((failure as Error).cause).toBeUndefined();
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it("counts the race's re-send apart from the reference's draws: a collision, then a race, still gets all three draws", async () => {
    failQueryWith(databaseRefusal("23505", REFERENCE_UNIQUENESS));
    failQueryWith(databaseRefusal("23505", NON_ARBITER_INDEX));
    failQueryWith(databaseRefusal("23505", REFERENCE_UNIQUENESS));
    answerQueryWith([recordedRow(THIRD_REFERENCE)]);

    const recording = await newStore(...REFERENCES).record(
      aDesignSubmission(CLIENT_REQUEST_ID),
    );

    expect(recording).toMatchObject({
      kind: "stored",
      reference: THIRD_REFERENCE,
    });
    expect(queryDriver.transactions).toHaveLength(4);
  });

  it("does not send a look-up or a mark again for the per-organization index", async () => {
    const store = newStore(...REFERENCES);
    failQueryWith(databaseRefusal("23505", NON_ARBITER_INDEX));
    failQueryWith(databaseRefusal("23505", NON_ARBITER_INDEX));

    const failures = [
      await rejectionOf(
        store.lookUp({
          clientRequestId: CLIENT_REQUEST_ID,
          payloadDigest: DIGEST_A,
        }),
      ),
      await rejectionOf(store.markNotified(CLIENT_REQUEST_ID)),
    ];

    for (const failure of failures) {
      expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
    }
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it("answers a store error and no replay when the upsert returns no row, as it does for another organization's request id", async () => {
    answerQueryWith([]);

    const failure = await rejectionOf(
      newStore(...REFERENCES).record(aDesignSubmission(CLIENT_REQUEST_ID)),
    );

    expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("is given up on after three proposals when each one met the per-organization index, and no more are drawn", async () => {
    for (let draw = 0; draw < MAX_REFERENCE_PROPOSALS + 1; draw += 1) {
      failQueryWith(
        databaseRefusal("23505", ORGANIZATION_REFERENCE_UNIQUENESS),
      );
    }

    const failure = await rejectionOf(
      newStore(...REFERENCES).record(aDesignSubmission(CLIENT_REQUEST_ID)),
    );

    expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
    expect(queryDriver.transactions).toHaveLength(MAX_REFERENCE_PROPOSALS);
  });

  it("is given up on after three proposals: the store error, no cause, three distinct proposals sent", async () => {
    for (let draw = 0; draw < MAX_REFERENCE_PROPOSALS; draw += 1) {
      failQueryWith(databaseRefusal("23505", REFERENCE_UNIQUENESS));
    }

    const failure = await rejectionOf(
      newStore(...REFERENCES).record(aDesignSubmission(CLIENT_REQUEST_ID)),
    );

    expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
    expect((failure as ContactSubmissionStoreError).operation).toBe(
      "record a request",
    );
    expect((failure as Error).cause).toBeUndefined();
    expect(
      queryDriver.transactions.map((_transaction, index) =>
        referenceSentIn(index),
      ),
    ).toEqual(REFERENCES.slice(0, MAX_REFERENCE_PROPOSALS));
  });

  it.each([
    ["another constraint", "23505", "contact_submissions_some_other_key"],
    [
      "the old primary key, which is the arbiter and so never met by a race",
      "23505",
      "contact_submissions_pkey",
    ],
    [
      "the reference's constraint under another code",
      "23514",
      REFERENCE_UNIQUENESS,
    ],
  ])(
    "is not the collision when the refusal is %s: one statement, the store error with the code only",
    async (_name, code, constraint) => {
      failQueryWith(databaseRefusal(code, constraint));

      const failure = await rejectionOf(
        newStore(...REFERENCES).record(aDesignSubmission(CLIENT_REQUEST_ID)),
      );

      expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
      expect((failure as Error).cause).toEqual({ name: "NeonDbError", code });
      expect(queryDriver.transactions).toHaveLength(1);
    },
  );
});

describe("a statement repeated after a lost reply", () => {
  it.each([
    ["a cold-start refusal", coldStartRefusal],
    ["an empty reply", emptyReply],
  ])(
    "re-sends the same proposal after %s, and answers what the database then says",
    async (_name, lostReply) => {
      failQueryWith(lostReply());
      answerQueryWith([recordedRow(FIRST_REFERENCE)]);

      const settled = await settleThroughEveryBackoff(
        newStore(...REFERENCES).record(aDesignSubmission(CLIENT_REQUEST_ID)),
      );

      expect(settled).toEqual({
        resolvedWith: {
          kind: "stored",
          reference: FIRST_REFERENCE,
          isNew: true,
          isNotified: false,
        },
      });
      expect([referenceSentIn(0), referenceSentIn(1)]).toEqual([
        FIRST_REFERENCE,
        FIRST_REFERENCE,
      ]);
    },
  );

  it("gives up after the retry budget with the store error, never the driver's", async () => {
    for (let attempt = 0; attempt < ATTEMPTS_IN_THE_RETRY_BUDGET; attempt += 1)
      failQueryWith(coldStartRefusal());

    const settled = await settleThroughEveryBackoff(
      newStore(...REFERENCES).record(aDesignSubmission(CLIENT_REQUEST_ID)),
    );

    expect(settled).toBeInstanceOf(ContactSubmissionStoreError);
    expect(queryDriver.transactions).toHaveLength(ATTEMPTS_IN_THE_RETRY_BUDGET);
  });

  it("repeats a look-up and a mark too, which are safe to repeat", async () => {
    failQueryWith(emptyReply());
    answerQueryWith([]);
    failQueryWith(emptyReply());
    answerQueryWith([{ reference: FIRST_REFERENCE }]);
    const store = newStore();

    const lookedUp = await settleThroughEveryBackoff(
      store.lookUp({
        clientRequestId: CLIENT_REQUEST_ID,
        payloadDigest: DIGEST_A,
      }),
    );
    const marked = await settleThroughEveryBackoff(
      store.markNotified(CLIENT_REQUEST_ID),
    );

    expect(lookedUp).toEqual({ resolvedWith: { kind: "absent" } });
    expect(marked).toEqual({ resolvedWith: undefined });
  });
});

describe("what the rows answer", () => {
  it("is a conflict when the stored digest is another, and the row's reference is not given out", async () => {
    answerQueryWith([
      recordedRow(THIRD_REFERENCE, {
        is_new: false,
        is_same_payload: false,
        is_notified: true,
      }),
    ]);

    const recording = await newStore(...REFERENCES).record(
      aDesignSubmission(CLIENT_REQUEST_ID, DIGEST_B),
    );

    expect(recording).toEqual({ kind: "conflict" });
  });

  it("is a replay, not new, with the stored reference and whether it was notified", async () => {
    answerQueryWith([
      recordedRow(THIRD_REFERENCE, {
        is_new: false,
        is_notified: true,
      }),
    ]);

    const recording = await newStore(...REFERENCES).record(
      aDesignSubmission(CLIENT_REQUEST_ID),
    );

    expect(recording).toEqual({
      kind: "stored",
      reference: THIRD_REFERENCE,
      isNew: false,
      isNotified: true,
    });
  });

  it("is absent, stored or a conflict for a look-up, with no isNew", async () => {
    const store = newStore();
    const request = {
      clientRequestId: CLIENT_REQUEST_ID,
      payloadDigest: DIGEST_A,
    };
    const lookedUpRow = {
      reference: FIRST_REFERENCE,
      is_same_payload: true,
      is_notified: true,
    };
    answerQueryWith([]);
    answerQueryWith([lookedUpRow]);
    answerQueryWith([{ ...lookedUpRow, is_same_payload: false }]);

    expect([
      await store.lookUp(request),
      await store.lookUp(request),
      await store.lookUp(request),
    ]).toEqual([
      { kind: "absent" },
      { kind: "stored", reference: FIRST_REFERENCE, isNotified: true },
      { kind: "conflict" },
    ]);
  });
});

const UNEXPECTED_REPLIES: readonly (readonly [string, unknown])[] = [
  ["no rows", []],
  ["two rows", [recordedRow(FIRST_REFERENCE), recordedRow(SECOND_REFERENCE)]],
  [
    "a row with a column more",
    [recordedRow(FIRST_REFERENCE, { name: FAKE_NAME })],
  ],
  [
    "a row with a column less",
    [{ reference: FIRST_REFERENCE, is_new: true, is_same_payload: true }],
  ],
  ["a reference that is lowercase", [recordedRow("lm-aaaaaaaa")]],
  ["a reference that is not text", [recordedRow(7 as unknown as string)]],
  [
    "an is_new that is text",
    [recordedRow(FIRST_REFERENCE, { is_new: "true" })],
  ],
  [
    "an is_same_payload that is null",
    [recordedRow(FIRST_REFERENCE, { is_same_payload: null })],
  ],
  ["an object and not a list", {}],
  ["null", null],
  ["a string", "ok"],
  ["a list of strings", ["LM-AAAAAAAA"]],
];

describe("a reply that is not exactly the rows the statement names", () => {
  it.each(UNEXPECTED_REPLIES)(
    "is the store error with no cause for a record answered with %s",
    async (_name, reply) => {
      answerQueryWith(reply);

      const failure = await rejectionOf(
        newStore(...REFERENCES).record(aDesignSubmission(CLIENT_REQUEST_ID)),
      );

      expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
      expect((failure as Error).cause).toBeUndefined();
    },
  );

  it("is the store error with no cause for a look-up answered with two rows or a row of the record's shape", async () => {
    const store = newStore();
    const request = {
      clientRequestId: CLIENT_REQUEST_ID,
      payloadDigest: DIGEST_A,
    };
    const row = {
      reference: FIRST_REFERENCE,
      is_same_payload: true,
      is_notified: false,
    };
    answerQueryWith([row, row]);
    answerQueryWith([recordedRow(FIRST_REFERENCE)]);

    const failures = [
      await rejectionOf(store.lookUp(request)),
      await rejectionOf(store.lookUp(request)),
    ];

    for (const failure of failures) {
      expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
      expect((failure as Error).cause).toBeUndefined();
    }
  });

  it("is the store error for a mark that finds no row, or more than one", async () => {
    const store = newStore();
    answerQueryWith([]);
    answerQueryWith([
      { reference: FIRST_REFERENCE },
      { reference: SECOND_REFERENCE },
    ]);

    const failures = [
      await rejectionOf(store.markNotified(CLIENT_REQUEST_ID)),
      await rejectionOf(store.markNotified(CLIENT_REQUEST_ID)),
    ];

    for (const failure of failures) {
      expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
      expect((failure as ContactSubmissionStoreError).operation).toBe(
        "mark a request notified",
      );
    }
  });
});

function errorWithLeakingGetters(): Error {
  const error = new Error(LEAKING_TEXT);
  Object.defineProperty(error, "code", {
    get: () => {
      throw new Error(LEAKING_TEXT);
    },
  });
  return error;
}

/** An error whose code and constraint read as the reference's collision on the first read only (`isAtFirst`), or on
 *  every read after the first. A store that classifies a failure twice can disagree with itself. */
function errorWhoseReadingChanges(isAtFirst: boolean): NeonDbError {
  const error = databaseRefusal("23505", REFERENCE_UNIQUENESS);
  let reads = 0;
  Object.defineProperty(error, "code", {
    get: () => {
      reads += 1;
      return (reads === 1) === isAtFirst ? "23505" : "XX000";
    },
  });
  return error;
}

const FAILURE_SHAPES: readonly (readonly [string, () => unknown])[] = [
  [
    "the reference's collision, which is handled only by the loop of a record",
    () => databaseRefusal("23505", REFERENCE_UNIQUENESS),
  ],
  [
    "an error that reads as the collision at first and as something else after",
    () => errorWhoseReadingChanges(true),
  ],
  [
    "an error that reads as something else at first and as the collision after",
    () => errorWhoseReadingChanges(false),
  ],
  ["a string holding the connection string", () => LEAKING_TEXT],
  ["null", () => null],
  ["undefined", () => undefined],
  ["a number", () => 42],
  [
    "a plain object holding every stored field",
    () => ({ message: STORED_FIELD_MARKERS.join(" "), code: "23514" }),
  ],
  [
    "a fetch failure whose cause holds the host",
    () => new TypeError("fetch failed", { cause: new Error(LEAKING_TEXT) }),
  ],
  [
    "a check violation whose detail holds every stored field",
    () =>
      databaseRefusal("23514", "contact_submissions_payload_digest_is_sha256"),
  ],
  [
    "a unique violation of the primary key, whose detail holds the key",
    () => databaseRefusal("23505", "contact_submissions_pkey"),
  ],
  [
    "a refusal whose cause chain holds the fields",
    () =>
      Object.assign(
        new Error("outer", {
          cause: new Error(STORED_FIELD_MARKERS.join(" ")),
        }),
        { code: "XX000" },
      ),
  ],
  [
    "an error whose code getter throws the connection string",
    errorWithLeakingGetters,
  ],
];

const OPERATIONS: readonly (readonly [
  ContactSubmissionOperation,
  (store: NeonContactSubmissionStore) => Promise<unknown>,
])[] = [
  [
    "record a request",
    (store) => store.record(aDesignSubmission(CLIENT_REQUEST_ID)),
  ],
  [
    "look up a request",
    (store) =>
      store.lookUp({
        clientRequestId: CLIENT_REQUEST_ID,
        payloadDigest: DIGEST_A,
      }),
  ],
  ["mark a request notified", (store) => store.markNotified(CLIENT_REQUEST_ID)],
  [
    "find a sent reference",
    (store) =>
      store.findSentReference({
        designId: FAKE_DESIGN_ID,
        revision: STORED_REVISION,
      }),
  ],
];

describe("every failure of the driver", () => {
  describe.each(OPERATIONS)(
    "when it is raised while the store tries to %s",
    (operation, run) => {
      it.each(FAILURE_SHAPES)(
        "leaves as the store error holding no marker, for %s",
        async (_name, shape) => {
          failQueryWith(shape());

          const failure = await rejectionOf(run(newStore(...REFERENCES)));

          expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
          expect((failure as ContactSubmissionStoreError).operation).toBe(
            operation,
          );
          expect(markersFoundOn(failure, ALL_MARKERS)).toEqual([]);
        },
      );

      it("leaves as the store error holding no marker when the driver throws before returning a promise", async () => {
        throwSynchronously(
          databaseRefusal(
            "23514",
            "contact_submissions_payload_digest_is_sha256",
          ),
        );

        const failure = await rejectionOf(run(newStore(...REFERENCES)));

        expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
        expect(markersFoundOn(failure, ALL_MARKERS)).toEqual([]);
      });
    },
  );

  it.each([
    [
      "look up a request",
      (store: NeonContactSubmissionStore) =>
        store.lookUp({
          clientRequestId: CLIENT_REQUEST_ID,
          payloadDigest: DIGEST_A,
        }),
    ],
    [
      "mark a request notified",
      (store: NeonContactSubmissionStore) =>
        store.markNotified(CLIENT_REQUEST_ID),
    ],
    [
      "find a sent reference",
      (store: NeonContactSubmissionStore) =>
        store.findSentReference({
          designId: FAKE_DESIGN_ID,
          revision: STORED_REVISION,
        }),
    ],
  ])(
    "does not pass the reference's collision through when it is raised while the store tries to %s: it leaves as the store error",
    async (_operation, run) => {
      failQueryWith(databaseRefusal("23505", REFERENCE_UNIQUENESS));

      const failure = await rejectionOf(run(newStore(...REFERENCES)));

      expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
      expect(failure).not.toBeInstanceOf(NeonDbError);
      expect((failure as Error).cause).toEqual({
        name: "NeonDbError",
        code: "23505",
      });
    },
  );

  it("is classified once: a record meets an error that reads as the collision only at first as one collision, and draws again", async () => {
    failQueryWith(errorWhoseReadingChanges(true));
    answerQueryWith([recordedRow(SECOND_REFERENCE)]);

    const recording = await newStore(...REFERENCES).record(
      aDesignSubmission(CLIENT_REQUEST_ID),
    );

    expect(recording).toMatchObject({
      kind: "stored",
      reference: SECOND_REFERENCE,
    });
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it("keeps the type name and the SQLSTATE of a refusal as its whole cause", async () => {
    failQueryWith(
      databaseRefusal("23514", "contact_submissions_payload_digest_is_sha256"),
    );

    const failure = await rejectionOf(
      newStore(...REFERENCES).record(aDesignSubmission(CLIENT_REQUEST_ID)),
    );

    expect((failure as Error).cause).toEqual({
      name: "NeonDbError",
      code: "23514",
    });
  });

  it("is not logged: the store writes nothing to the console while it fails", async () => {
    const written = [
      vi.spyOn(console, "log"),
      vi.spyOn(console, "info"),
      vi.spyOn(console, "warn"),
      vi.spyOn(console, "error"),
    ];
    failQueryWith(
      databaseRefusal("23514", "contact_submissions_payload_digest_is_sha256"),
    );

    await newStore(...REFERENCES)
      .record(aDesignSubmission(CLIENT_REQUEST_ID))
      .catch(() => undefined);

    expect(written.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0, 0]);
  });
});

/** A row, or a list, that throws the details when any of it is read. It answers nothing for `then`, as the promise
 *  machinery must be able to carry it: it is the reading of the reply that throws, not the delivery of it. */
function unreadable(): object {
  const throwing = (): never => {
    throw new Error(LEAKING_TEXT);
  };
  return new Proxy([], {
    get: (_target, key) => (key === "then" ? undefined : throwing()),
    ownKeys: throwing,
    getOwnPropertyDescriptor: throwing,
    has: throwing,
  });
}

describe("a reply whose rows throw when they are read", () => {
  const readableRow = {
    reference: FIRST_REFERENCE,
    is_new: true,
    is_same_payload: true,
    is_notified: false,
  };

  it.each([
    ["a row that throws", () => [unreadable()]],
    ["a list that throws", () => unreadable()],
    ["a row that throws after a good one", () => [readableRow, unreadable()]],
  ])(
    "is the store error with no cause and no marker for every operation: %s",
    async (_name, reply) => {
      for (const [, run] of OPERATIONS) {
        answerQueryWith(reply());

        const failure = await rejectionOf(run(newStore(...REFERENCES)));

        expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
        expect((failure as Error).cause).toBeUndefined();
        expect(markersFoundOn(failure, ALL_MARKERS)).toEqual([]);
      }
    },
  );
});

/** A list of rows whose species answers a proxy that allows rows to be written into it and throws when it is read. */
class ListWhoseSpeciesThrowsWhenRead extends Array<object> {
  static override get [Symbol.species](): ArrayConstructor {
    const throwing = (): never => {
      throw new Error(LEAKING_TEXT);
    };
    return function speciesAnsweringAProxy() {
      return new Proxy([], {
        get: throwing,
        has: throwing,
        ownKeys: throwing,
        getOwnPropertyDescriptor: throwing,
      });
    } as unknown as ArrayConstructor;
  }
}

/**
 * Before the executor, this store copied a reply with `Array.from`, so a list whose species answers a throwing proxy was
 * read as the plain list it held. The executor now copies each statement's rows with `Array.prototype.map` before this
 * store sees them (`scoped-executor.ts`, `rowsOf`), and `map` consults the species, so the list it hands over is the
 * throwing proxy. That is the executor's property, not this store's: the store answers its error with no cause, and no
 * word of the list, which is the safe reading of a reply it cannot read. If the executor copies with `Array.from`, the
 * old pin (the answer from the plain list) holds again.
 */
describe("a reply that is a list whose species answers a proxy", () => {
  const CASES: readonly (readonly [ContactSubmissionOperation, object])[] = [
    [
      "record a request",
      {
        reference: FIRST_REFERENCE,
        is_new: true,
        is_same_payload: true,
        is_notified: false,
      },
    ],
    [
      "look up a request",
      { reference: FIRST_REFERENCE, is_same_payload: true, is_notified: false },
    ],
    ["mark a request notified", { reference: FIRST_REFERENCE }],
    ["find a sent reference", { reference: FIRST_REFERENCE }],
  ];

  it.each(CASES)(
    "is the store error with no cause and no marker, for the store trying to %s",
    async (operation, row) => {
      const run = OPERATIONS.find(([name]) => name === operation)?.[1];
      if (run === undefined) throw new Error("no such operation");
      answerQueryWith(ListWhoseSpeciesThrowsWhenRead.from([row]));

      const failure = await rejectionOf(run(newStore(...REFERENCES)));

      expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
      expect((failure as ContactSubmissionStoreError).operation).toBe(
        operation,
      );
      expect((failure as Error).cause).toBeUndefined();
      expect(markersFoundOn(failure, ALL_MARKERS)).toEqual([]);
    },
  );
});

describe("the read of a design's sent reference", () => {
  const request = { designId: FAKE_DESIGN_ID, revision: STORED_REVISION };

  it("answers none when no row is returned, and the reference of the row returned otherwise", async () => {
    const store = newStore();
    answerQueryWith([]);
    answerQueryWith([{ reference: SECOND_REFERENCE }]);

    expect([
      await store.findSentReference(request),
      await store.findSentReference(request),
    ]).toEqual([
      { kind: "none" },
      { kind: "sent", reference: SECOND_REFERENCE },
    ]);
  });

  it("sends the design id and the revision as parameters, and in no other part of the statement", async () => {
    answerQueryWith([]);

    await newStore().findSentReference(request);

    const [statement] = statementsSent();
    expect(statement?.values).toEqual([
      ORGANIZATION,
      FAKE_DESIGN_ID,
      STORED_REVISION,
    ]);
    expect(statement?.text).not.toContain(FAKE_DESIGN_ID);
  });

  it.each([
    [
      "two rows",
      [{ reference: FIRST_REFERENCE }, { reference: SECOND_REFERENCE }],
    ],
    [
      "a row with a column more",
      [{ reference: FIRST_REFERENCE, name: FAKE_NAME }],
    ],
    [
      "a row that is the lookup's",
      [{ reference: FIRST_REFERENCE, is_notified: true }],
    ],
    ["a row with no reference", [{}]],
    ["a reference that is lowercase", [{ reference: "lm-aaaaaaaa" }]],
    ["a reference that is not text", [{ reference: 7 }]],
    ["a reference that is null", [{ reference: null }]],
    ["an object and not a list", {}],
    ["null", null],
    ["a list of strings", ["LM-AAAAAAAA"]],
  ])(
    "is the store error with its own operation and no cause for a reply of %s",
    async (_name, reply) => {
      answerQueryWith(reply);

      const failure = await rejectionOf(newStore().findSentReference(request));

      expect(failure).toBeInstanceOf(ContactSubmissionStoreError);
      expect((failure as ContactSubmissionStoreError).operation).toBe(
        "find a sent reference",
      );
      expect((failure as Error).cause).toBeUndefined();
    },
  );

  it("is repeated after a lost reply, which is safe for a read", async () => {
    failQueryWith(emptyReply());
    answerQueryWith([{ reference: FIRST_REFERENCE }]);

    const settled = await settleThroughEveryBackoff(
      newStore().findSentReference(request),
    );

    expect(settled).toEqual({
      resolvedWith: { kind: "sent", reference: FIRST_REFERENCE },
    });
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it.each([
    ["a revision with a leading zero", { ...request, revision: "07" }],
    [
      "a revision wider than a bigint",
      { ...request, revision: "9223372036854775808" },
    ],
    ["an empty design id", { ...request, designId: "" }],
    ["no request at all", null as unknown as typeof request],
  ])("sends no statement for %s", async (_name, refused) => {
    const failure = await rejectionOf(newStore().findSentReference(refused));

    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(ContactSubmissionStoreError);
    expect(queryDriver.transactions).toHaveLength(0);
  });
});

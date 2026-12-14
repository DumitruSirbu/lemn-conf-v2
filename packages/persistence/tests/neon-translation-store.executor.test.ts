import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sqlFactsOf } from "../src/neon-dashboard-store-support.js";
import { staffAuditStoreErrorFrom } from "../src/neon-staff-audit-store.js";
import type { NeonTranslationStore } from "../src/neon-translation-store.js";
import {
  CHANGED_MEANWHILE,
  TranslationStoreError,
} from "../src/translation-store.js";
import type { TranslationStoreFailure } from "../src/translation-store.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { IDLE_LIFETIMES } from "./support/staff-preset-fixtures.js";
import { translationStoreOnMockedDriver } from "./support/translation-store-on-mocked-driver.js";
import { translationAuditOf } from "./support/translation-store-contract.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * `NeonTranslationStore` over the scoped executor (M18 W6b-9 and the translation part of W6b-11), with a driver that
 * fails as each fixture says: every failure reads exactly as it did before the store moved under the executor (written
 * here by the functions the pre-wave store read it with, which are still in the source), except the one that
 * decisions D3 d and W8a-13 of the plans change on purpose (the organization's sequence key, then the dropped global
 * one); a write is sent once whatever fails, a read is repeated as before, no
 * driver text survives, and no call asks the driver for an isolation level.
 */
const SECRET = "DRIVER-TEXT-SECRET-31c7";
const STAFF = {
  accountId: "A".repeat(21),
  session: {
    sessionTokenHash: "a".repeat(64),
    idleLifetimeSeconds: IDLE_LIFETIMES,
  },
};
const TRANSIENT_FAILURE = () => new SyntaxError("Unexpected end of JSON input");

const OLD_SEQUENCE_CONSTRAINT =
  "translation_versions_sequence_number_is_unique";
const ORGANIZATION_SEQUENCE_CONSTRAINT =
  "translation_versions_organization_sequence_number_unique";

function aDriverFailure(code: string, constraint?: string): () => NeonDbError {
  return () =>
    Object.assign(new NeonDbError(`driver text ${SECRET}`), {
      code,
      ...(constraint === undefined ? {} : { constraint }),
    });
}

interface Fixture {
  readonly name: string;
  readonly failure: () => unknown;
  /** The SQLSTATE and constraint the store keeps of the failure, and no more. */
  readonly cause: { name: string; code?: string; constraint?: string };
  /**
   * What `publish` answers for a failure the plans read differently on purpose, where that is not what the store read
   * before the wave: D3 d made the organization's own sequence key a refusal, and W8a-13 made the dropped global key
   * (`0050` removed it, so no database names it) an ordinary failure again.
   */
  readonly publishAnswersOnPurpose?: "changed-meanwhile" | "database";
}

const FIXTURES: readonly Fixture[] = [
  {
    name: "22012",
    failure: aDriverFailure("22012"),
    cause: { name: "NeonDbError", code: "22012" },
  },
  {
    name: "2201F, a publish that lost its race",
    failure: aDriverFailure("2201F"),
    cause: { name: "NeonDbError", code: "2201F" },
  },
  {
    name: "23505 on the dropped global sequence key (W8a-13)",
    failure: aDriverFailure("23505", OLD_SEQUENCE_CONSTRAINT),
    cause: {
      name: "NeonDbError",
      code: "23505",
      constraint: OLD_SEQUENCE_CONSTRAINT,
    },
    publishAnswersOnPurpose: "database",
  },
  {
    name: "23505 on the organization's sequence key",
    failure: aDriverFailure("23505", ORGANIZATION_SEQUENCE_CONSTRAINT),
    cause: {
      name: "NeonDbError",
      code: "23505",
      constraint: ORGANIZATION_SEQUENCE_CONSTRAINT,
    },
    publishAnswersOnPurpose: "changed-meanwhile",
  },
  {
    name: "23505 on the audit table's key",
    failure: aDriverFailure("23505", "staff_audit_events_pkey"),
    cause: {
      name: "NeonDbError",
      code: "23505",
      constraint: "staff_audit_events_pkey",
    },
  },
  {
    name: "23514",
    failure: aDriverFailure(
      "23514",
      "translation_versions_sequence_number_upper_bound",
    ),
    cause: {
      name: "NeonDbError",
      code: "23514",
      constraint: "translation_versions_sequence_number_upper_bound",
    },
  },
  {
    name: "42501, a grant the role lacks",
    failure: aDriverFailure("42501"),
    cause: { name: "NeonDbError", code: "42501" },
  },
  {
    name: "42P01, a table that is not there",
    failure: aDriverFailure("42P01"),
    cause: { name: "NeonDbError", code: "42P01" },
  },
  {
    name: "08006, a connection that failed",
    failure: aDriverFailure("08006"),
    cause: { name: "NeonDbError", code: "08006" },
  },
  {
    name: "a failure that is not the driver's own error",
    failure: () => new TypeError(`not a driver error ${SECRET}`),
    cause: { name: "TypeError" },
  },
];

type Call = readonly [
  string,
  (store: NeonTranslationStore) => Promise<unknown>,
];

const A_VERSION_ID = "V".repeat(21);

const WRITES: readonly Call[] = [
  [
    "writeDraft",
    (store) =>
      store.writeDraft({
        expectedDraftRevision: "3",
        changes: {},
        audit: translationAuditOf(STAFF, "translation-draft-changed", {
          locale: "ro",
        }),
      }),
  ],
  [
    "publish",
    (store) =>
      store.publish({
        expectedDraftRevision: "3",
        expectedSequenceNumber: 1,
        texts: { ro: {} },
        reviews: {},
        changeCount: 1,
        audit: translationAuditOf(STAFF, "translation-published", {}),
      }),
  ],
  [
    "restoreToDraft",
    (store) =>
      store.restoreToDraft({
        expectedDraftRevision: "3",
        expectedNewestSequenceNumber: 1,
        changes: {},
        audit: translationAuditOf(STAFF, "translation-restored-to-draft", {}),
      }),
  ],
];

const READS: readonly Call[] = [
  ["readNewestVersionId", (store) => store.readNewestVersionId()],
  ["readTexts", (store) => store.readTexts(A_VERSION_ID)],
  ["readReviews", (store) => store.readReviews(A_VERSION_ID)],
  ["listVersions", (store) => store.listVersions({ page: 1 })],
  ["readVersion", (store) => store.readVersion(A_VERSION_ID)],
  ["readDraft", (store) => store.readDraft()],
];

const ALL_CALLS: readonly Call[] = [...WRITES, ...READS];

/** What a call came to: a refusal the caller answers, or the store's failure with the cause it kept. */
type Outcome =
  | { readonly kind: "changed-meanwhile" }
  | {
      readonly kind: TranslationStoreFailure;
      readonly cause: unknown;
    };

async function outcomeOf(call: Promise<unknown>): Promise<Outcome> {
  const settled = await call.then(
    (answer) => answer,
    (rejection: unknown) => rejection,
  );
  if (settled === CHANGED_MEANWHILE) return { kind: "changed-meanwhile" };
  expect(settled).toBeInstanceOf(TranslationStoreError);
  const error = settled as TranslationStoreError;
  expect(error.message).not.toContain(SECRET);
  expect(JSON.stringify(error)).not.toContain(SECRET);
  expect(JSON.stringify(error.cause ?? null)).not.toContain(SECRET);
  return { kind: error.failure, cause: error.cause };
}

/**
 * What the store answered for a driver failure before the wave, written from that store's source with the functions it
 * called then: `publish` read 2201F, and 23505 on the one sequence key `0034` made, as `changed-meanwhile`; every other
 * failure went through the audit store's reading, where 42501 and 42P01 are `unavailable` and anything else `database`.
 */
function outcomeBeforeTheWave(operation: string, failure: unknown): Outcome {
  const { code, constraint } = sqlFactsOf(failure);
  const isPublishRefusal =
    code === "2201F" ||
    (code === "23505" && constraint === OLD_SEQUENCE_CONSTRAINT);
  if (operation === "publish" && isPublishRefusal) {
    return { kind: "changed-meanwhile" };
  }
  const read = staffAuditStoreErrorFrom("record a staff audit event", failure);
  return {
    kind: read.failure === "unavailable" ? "unavailable" : "database",
    cause: read.cause,
  };
}

function expectedOutcomeOf(operation: string, fixture: Fixture): Outcome {
  const planned = fixture.publishAnswersOnPurpose;
  if (operation !== "publish" || planned === undefined) {
    return outcomeBeforeTheWave(operation, fixture.failure());
  }
  return planned === "changed-meanwhile"
    ? { kind: "changed-meanwhile" }
    : { kind: planned, cause: fixture.cause };
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe.each(ALL_CALLS)("%s", (name, call) => {
  describe.each(FIXTURES)("fails with $name", (fixture) => {
    it("reads as the store read it before the wave, with a cause of its type name, SQLSTATE and constraint alone", async () => {
      failQueryWith(fixture.failure());
      const answered = await outcomeOf(call(translationStoreOnMockedDriver()));

      const expected = expectedOutcomeOf(name, fixture);
      expect(answered).toEqual(expected);
      if (expected.kind !== "changed-meanwhile") {
        expect(expected.cause).toEqual(fixture.cause);
      }
    });
  });
});

describe("publish", () => {
  it.each([
    ["2201F", aDriverFailure("2201F")],
    [
      "23505 on the organization's sequence key (D3 d)",
      aDriverFailure("23505", ORGANIZATION_SEQUENCE_CONSTRAINT),
    ],
  ])("answers changed-meanwhile for %s", async (_name, failure) => {
    failQueryWith(failure());

    expect(await WRITES[1]?.[1](translationStoreOnMockedDriver())).toBe(
      CHANGED_MEANWHILE,
    );
  });

  it("is a failure, never changed-meanwhile, for a 23505 on any other key, on the dropped global sequence key (W8a-13), and for 22012", async () => {
    for (const failure of [
      aDriverFailure("23505", "staff_audit_events_pkey"),
      aDriverFailure("23505", OLD_SEQUENCE_CONSTRAINT),
      aDriverFailure("23505"),
      aDriverFailure("22012"),
    ]) {
      failQueryWith(failure());

      const answered = await outcomeOf(
        WRITES[1]?.[1](translationStoreOnMockedDriver()) ?? Promise.resolve(),
      );

      expect(answered).toMatchObject({ kind: "database" });
    }
  });
});

describe.each(["writeDraft", "restoreToDraft"])("%s", (name) => {
  it("reads 2201F and a 23505 on either sequence key as a failure: only a publish has that refusal", async () => {
    const [, call] = WRITES.find(([writeName]) => writeName === name) ?? [];
    for (const failure of [
      aDriverFailure("2201F"),
      aDriverFailure("23505", OLD_SEQUENCE_CONSTRAINT),
      aDriverFailure("23505", ORGANIZATION_SEQUENCE_CONSTRAINT),
    ]) {
      failQueryWith(failure());

      const answered = await outcomeOf(
        call?.(translationStoreOnMockedDriver()) ?? Promise.resolve(),
      );

      expect(answered).toMatchObject({ kind: "database" });
    }
  });
});

describe.each(WRITES)("the write %s", (_name, call) => {
  it("is sent exactly once when the driver fails transiently, because its audit id was minted once", async () => {
    failQueryWith(TRANSIENT_FAILURE());

    const answered = await outcomeOf(call(translationStoreOnMockedDriver()));

    expect(answered).toMatchObject({ kind: "database" });
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it.each(FIXTURES)(
    "is sent exactly once when it fails with $name",
    async (fixture) => {
      failQueryWith(fixture.failure());

      await outcomeOf(call(translationStoreOnMockedDriver()));

      expect(queryDriver.transactions).toHaveLength(1);
    },
  );
});

describe.each(READS)("the read %s", (_name, call) => {
  it("is repeated after a transient failure, as before", async () => {
    failQueryWith(TRANSIENT_FAILURE());
    failQueryWith(TRANSIENT_FAILURE());

    await outcomeOf(call(translationStoreOnMockedDriver()));

    expect(queryDriver.transactions.length).toBeGreaterThan(1);
  });
});

describe.each(ALL_CALLS)("%s", (_name, call) => {
  it("asks the driver for no isolation level", async () => {
    failQueryWith(aDriverFailure("XX000")());

    await outcomeOf(call(translationStoreOnMockedDriver()));

    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.transactions[0]?.options).toBeUndefined();
  });

  it("is an unexpected answer, with no cause and none of the row's text, when a row of the reply throws as it is read", async () => {
    const hostileRow = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error(`row text ${SECRET}`);
        },
      },
    );
    answerQueryWith([hostileRow]);

    const answered = await outcomeOf(call(translationStoreOnMockedDriver()));

    expect(answered).toEqual({ kind: "unexpected-answer", cause: undefined });
  });

  it("is an unexpected answer, with no cause, when the reply is not a list of rows", async () => {
    answerQueryWith("not rows");

    const answered = await outcomeOf(call(translationStoreOnMockedDriver()));

    expect(answered).toEqual({ kind: "unexpected-answer", cause: undefined });
  });
});

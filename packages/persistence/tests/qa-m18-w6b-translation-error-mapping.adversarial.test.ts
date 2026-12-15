import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CHANGED_MEANWHILE,
  TranslationStoreError,
} from "../src/translation-store.js";
import type { NeonTranslationStore } from "../src/neon-translation-store.js";
import {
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
 * QA for M18 W6b-9 on the translation store, as an exhaustive grid instead of the fixtures' ten rows: every SQLSTATE in
 * a spread of classes against every constraint name that could be mistaken for the publish's one sequence key, thrown
 * as the driver's own error through the real executor. The oracle is written from the plan's table and not from the
 * store's code: `publish` answers `changed-meanwhile` for 2201F, or for 23505 **on** the organization's sequence key
 * (W8a-13: `0050` dropped `0034`'s global one, so no database reports it), and for nothing else; every other failure is
 * `unavailable` for 42501 and 42P01 and `database` otherwise.
 */
const OLD_KEY = "translation_versions_sequence_number_is_unique";
const ORGANIZATION_KEY =
  "translation_versions_organization_sequence_number_unique";

const CODES = [
  "2201F",
  "22012",
  "22003",
  "23505",
  "23514",
  "23503",
  "23502",
  "23P01",
  "40001",
  "40P01",
  "42501",
  "42P01",
  "42703",
  "08006",
  "57014",
  "53300",
  "XX000",
] as const;

/** `undefined` is a driver error that names no constraint at all. */
const CONSTRAINTS: readonly (string | undefined)[] = [
  undefined,
  OLD_KEY,
  ORGANIZATION_KEY,
  `${OLD_KEY}_2`,
  `x${ORGANIZATION_KEY}`,
  OLD_KEY.toUpperCase(),
  "translation_versions_pkey",
  "translation_versions_sequence_number_upper_bound",
  "staff_audit_events_pkey",
  "presets_organization_sort_position_unique",
  `${OLD_KEY}; drop table accounts`,
  "",
];

const isSequenceKey = (constraint: string | undefined) =>
  constraint === ORGANIZATION_KEY;

type Kind = "changed-meanwhile" | "unavailable" | "database";

function oracleFor(
  operation: string,
  code: string,
  constraint: string | undefined,
): Kind {
  const isPublishRefusal =
    operation === "publish" &&
    (code === "2201F" || (code === "23505" && isSequenceKey(constraint)));
  if (isPublishRefusal) return "changed-meanwhile";
  return code === "42501" || code === "42P01" ? "unavailable" : "database";
}

const STAFF = {
  accountId: "A".repeat(21),
  session: {
    sessionTokenHash: "a".repeat(64),
    idleLifetimeSeconds: IDLE_LIFETIMES,
  },
};

const WRITES: readonly (readonly [
  string,
  (store: NeonTranslationStore) => Promise<unknown>,
])[] = [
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

function driverFailure(code: string, constraint: string | undefined) {
  return Object.assign(new NeonDbError("driver text"), {
    code,
    ...(constraint === undefined ? {} : { constraint }),
  });
}

async function kindOf(call: Promise<unknown>): Promise<Kind> {
  const settled = await call.then(
    (answer) => answer,
    (rejection: unknown) => rejection,
  );
  if (settled === CHANGED_MEANWHILE) return "changed-meanwhile";
  expect(settled).toBeInstanceOf(TranslationStoreError);
  return (settled as TranslationStoreError).failure as Kind;
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe.each(WRITES)(
  "%s over every code and constraint name",
  (name, call) => {
    const grid = CODES.flatMap((code) =>
      CONSTRAINTS.map((constraint) => [code, constraint] as const),
    );

    it.each(grid)(
      "answers as the plan's table says for SQLSTATE %s and constraint %j, and sends the write once",
      async (code, constraint) => {
        failQueryWith(driverFailure(code, constraint));

        const answered = await kindOf(call(translationStoreOnMockedDriver()));

        expect(answered).toBe(oracleFor(name, code, constraint));
        expect(queryDriver.transactions).toHaveLength(1);
      },
    );
  },
);

describe("a constraint name on a failure that is not a unique violation", () => {
  it.each([OLD_KEY, ORGANIZATION_KEY])(
    "never turns a 23514 or a 23503 on %s into a lost race",
    async (constraint) => {
      for (const code of ["23514", "23503", "23502", "40001"]) {
        resetQueryDriver();
        failQueryWith(driverFailure(code, constraint));

        const answered = await kindOf(
          WRITES[1]?.[1](translationStoreOnMockedDriver()) ?? Promise.resolve(),
        );

        expect(answered).toBe("database");
      }
    },
  );
});

describe("a publish whose statement raced and was answered with rows", () => {
  it("answers changed-meanwhile when the draft did not move and the session is live, and creates no version", async () => {
    queryDriver.replies.push(() =>
      Promise.resolve([
        {
          draft_rows: 0,
          version_id: null,
          sequence_number: null,
          is_session_live: true,
          publish_complete: 1,
        },
      ]),
    );

    const answered = await kindOf(
      WRITES[1]?.[1](translationStoreOnMockedDriver()) ?? Promise.resolve(),
    );

    expect(answered).toBe("changed-meanwhile");
  });

  it("is not-recorded, never changed-meanwhile, when the session is not live", async () => {
    queryDriver.replies.push(() =>
      Promise.resolve([
        {
          draft_rows: 0,
          version_id: null,
          sequence_number: null,
          is_session_live: false,
          publish_complete: 1,
        },
      ]),
    );

    const answered = await kindOf(
      WRITES[1]?.[1](translationStoreOnMockedDriver()) ?? Promise.resolve(),
    );

    expect(answered).toBe("not-recorded");
  });
});

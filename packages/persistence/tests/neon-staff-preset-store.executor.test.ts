import { presetRoomOf } from "@lemnaria/configurator-domain";
import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { staffAuditStoreErrorFrom } from "../src/neon-staff-audit-store.js";
import type { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import { StaffPresetStoreError } from "../src/staff-preset-store.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  A_PNG,
  IDLE_LIFETIMES,
  designInRoomOf,
} from "./support/staff-preset-fixtures.js";
import { staffStoreOnMockedDriver } from "./support/staff-store-on-mocked-driver.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * `NeonStaffPresetStore` over the scoped executor (M18 W6b: D1, W6b-9 and the recording arm of W6b-11), with a driver
 * that fails as each fixture says: every failure reads exactly as it did before the store moved under the executor, a
 * write is sent once whatever fails, a read is repeated as before, no driver text survives, and every write asks the
 * driver for read committed while no read asks for a level.
 */
const SECRET = "DRIVER-TEXT-SECRET-9d41";
const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: IDLE_LIFETIMES,
};
const ID = (letter: string) => letter.repeat(21);
const ORDER = [ID("A"), ID("B")];
const TRANSIENT_FAILURE = () => new SyntaxError("Unexpected end of JSON input");

type StoreKind = "unavailable" | "not-recorded" | "database";

/** One driver failure and what the store answered for it before the wave, written from that store's source: 42501 and
 *  42P01 `unavailable`, 22012 `not-recorded`, anything else `database`. */
interface Fixture {
  readonly name: string;
  readonly failure: () => unknown;
  readonly kind: StoreKind;
  /** What the store keeps of the failure: its type name, SQLSTATE and constraint, and no more. */
  readonly cause: { name: string; code?: string; constraint?: string };
}

function aDriverFailure(code: string, constraint?: string): () => NeonDbError {
  return () =>
    Object.assign(new NeonDbError(`driver text ${SECRET}`), {
      code,
      ...(constraint === undefined ? {} : { constraint }),
    });
}

const FIXTURES: readonly Fixture[] = [
  {
    name: "22012, no live session or a change without its row",
    failure: aDriverFailure("22012"),
    kind: "not-recorded",
    cause: { name: "NeonDbError", code: "22012" },
  },
  {
    name: "2201F",
    failure: aDriverFailure("2201F"),
    kind: "database",
    cause: { name: "NeonDbError", code: "2201F" },
  },
  {
    name: "23505 on the old sort position key",
    failure: aDriverFailure("23505", "presets_sort_position_unique"),
    kind: "database",
    cause: {
      name: "NeonDbError",
      code: "23505",
      constraint: "presets_sort_position_unique",
    },
  },
  {
    name: "23505 on the organization's sort position key",
    failure: aDriverFailure(
      "23505",
      "presets_organization_sort_position_unique",
    ),
    kind: "database",
    cause: {
      name: "NeonDbError",
      code: "23505",
      constraint: "presets_organization_sort_position_unique",
    },
  },
  {
    name: "23505 on the audit table's key",
    failure: aDriverFailure("23505", "staff_audit_events_pkey"),
    kind: "database",
    cause: {
      name: "NeonDbError",
      code: "23505",
      constraint: "staff_audit_events_pkey",
    },
  },
  {
    name: "23514",
    failure: aDriverFailure("23514", "presets_finish_is_a_small_object"),
    kind: "database",
    cause: {
      name: "NeonDbError",
      code: "23514",
      constraint: "presets_finish_is_a_small_object",
    },
  },
  {
    name: "42501, a grant the role lacks",
    failure: aDriverFailure("42501"),
    kind: "unavailable",
    cause: { name: "NeonDbError", code: "42501" },
  },
  {
    name: "42P01, a table that is not there",
    failure: aDriverFailure("42P01"),
    kind: "unavailable",
    cause: { name: "NeonDbError", code: "42P01" },
  },
  {
    name: "08006, a connection that failed",
    failure: aDriverFailure("08006"),
    kind: "database",
    cause: { name: "NeonDbError", code: "08006" },
  },
  {
    name: "a failure that is not the driver's own error",
    failure: () => new TypeError(`not a driver error ${SECRET}`),
    kind: "database",
    cause: { name: "TypeError" },
  },
];

function aKitchenPreset() {
  const design = designInRoomOf("L");
  const { shape, walls, heightMm } = presetRoomOf(design);
  return {
    shape,
    walls,
    heightMm,
    design,
    thumbnail: A_PNG,
    thumbnailType: "image/png" as const,
  };
}

type Call = readonly [
  string,
  (store: NeonStaffPresetStore) => Promise<unknown>,
];

const WRITES: readonly Call[] = [
  [
    "setVisibility",
    (store) =>
      store.setVisibility({
        session: SESSION,
        presetId: ID("A"),
        status: "hidden",
      }),
  ],
  [
    "moveTo",
    (store) =>
      store.moveTo({
        session: SESSION,
        presetId: ID("B"),
        toPosition: 1,
        expectedOrder: ORDER,
      }),
  ],
  [
    "deletePreset",
    (store) =>
      store.deletePreset({
        session: SESSION,
        presetId: ID("A"),
        expectedOrder: ORDER,
      }),
  ],
  [
    "replaceContent",
    (store) =>
      store.replaceContent({
        session: SESSION,
        presetId: ID("A"),
        expectedRevision: 1,
        design: designInRoomOf("L"),
        thumbnail: A_PNG,
        thumbnailType: "image/png",
      }),
  ],
  [
    "recordPresetFromKitchen",
    (store) =>
      store.recordPresetFromKitchen({
        session: SESSION,
        preset: aKitchenPreset(),
        kitchen: { designId: ID("D"), subjectAccountId: null },
      }),
  ],
  [
    "bindWorkingCopy",
    (store) =>
      store.bindWorkingCopy({
        session: SESSION,
        designId: ID("D"),
        presetId: ID("A"),
      }),
  ],
];

const READS: readonly Call[] = [
  ["listLive", (store) => store.listLive()],
  ["loadLiveContent", (store) => store.loadLiveContent(ID("A"))],
  ["loadImage", (store) => store.loadImage(ID("A"))],
  ["bindingOf", (store) => store.bindingOf(ID("D"))],
];

const ALL_CALLS: readonly Call[] = [...WRITES, ...READS];

/** The store's reading of a driver failure as it was written before the wave: the audit store's reading of it, with its
 *  `invalid-record` taken as `database` (`failureFrom` of `neon-staff-preset-store.ts`). */
function kindBeforeTheWave(failure: unknown): StoreKind {
  const read = staffAuditStoreErrorFrom("record a staff audit event", failure);
  if (
    read.failure === "invalid-record" ||
    read.failure === "unexpected-answer"
  ) {
    return "database";
  }
  return read.failure;
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe.each(ALL_CALLS)("%s", (_name, call) => {
  describe.each(FIXTURES)("fails with $name", (fixture) => {
    it("reads as the store read it before the wave, with a cause of its type name, SQLSTATE and constraint alone", async () => {
      failQueryWith(fixture.failure());

      const failure = await rejectionOf(call(staffStoreOnMockedDriver()));

      expect(failure).toBeInstanceOf(StaffPresetStoreError);
      const error = failure as StaffPresetStoreError;
      expect(error.failure).toBe(fixture.kind);
      expect(error.failure).toBe(kindBeforeTheWave(fixture.failure()));
      expect(error.cause).toEqual(fixture.cause);
      expect(error.message).not.toContain(SECRET);
      expect(JSON.stringify(error)).not.toContain(SECRET);
      expect(JSON.stringify(error.cause)).not.toContain(SECRET);
    });
  });
});

describe.each(WRITES)("the write %s", (_name, call) => {
  it("is sent exactly once when the driver fails transiently, because its event id was minted once", async () => {
    failQueryWith(TRANSIENT_FAILURE());

    const failure = await rejectionOf(call(staffStoreOnMockedDriver()));

    expect(failure).toBeInstanceOf(StaffPresetStoreError);
    expect((failure as StaffPresetStoreError).failure).toBe("database");
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("asks the driver for read committed", async () => {
    failQueryWith(aDriverFailure("XX000")());

    await rejectionOf(call(staffStoreOnMockedDriver()));

    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.transactions[0]?.options).toEqual({
      isolationLevel: "ReadCommitted",
    });
  });
});

describe.each(READS)("the read %s", (_name, call) => {
  it("asks the driver for no isolation level", async () => {
    failQueryWith(aDriverFailure("XX000")());

    await rejectionOf(call(staffStoreOnMockedDriver()));

    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.transactions[0]?.options).toBeUndefined();
  });

  it("is repeated after a transient failure, as before", async () => {
    failQueryWith(TRANSIENT_FAILURE());
    failQueryWith(TRANSIENT_FAILURE());

    await rejectionOf(call(staffStoreOnMockedDriver()));

    expect(queryDriver.transactions.length).toBeGreaterThan(1);
  });
});

describe.each(ALL_CALLS)("%s", (_name, call) => {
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

    const failure = await rejectionOf(call(staffStoreOnMockedDriver()));

    expect(failure).toBeInstanceOf(StaffPresetStoreError);
    const error = failure as StaffPresetStoreError;
    expect(error.failure).toBe("unexpected-answer");
    expect(error.cause).toBeUndefined();
    expect(error.message).not.toContain(SECRET);
  });
});

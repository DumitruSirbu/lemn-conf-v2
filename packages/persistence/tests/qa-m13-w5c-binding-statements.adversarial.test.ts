import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import { StaffPresetStoreError } from "../src/staff-preset-store.js";
import type { BindWorkingCopyRequest } from "../src/staff-preset-store.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import {
  ID_SHAPE,
  NAMED_NOT_IDS,
  NOT_STRINGS,
  idCandidate,
  validId,
} from "./support/qa-m13-w5c-id-candidates.js";
import {
  answerQueryWith,
  answerTransactionWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";
import { staffStoreOnMockedDriver } from "./support/staff-store-on-mocked-driver.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * Adversarial tests of the working-copy binding as `NeonStaffPresetStore` sends it, with no database: what the store
 * lets reach the driver (ids that are not of the shape never do), what a caller cannot choose (the actor), and what it
 * reads of a request (each member once). What the SQL does with a row is the live file's, and was not run here.
 */
const SESSION_HASH = "c".repeat(64);
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const SESSION = {
  sessionTokenHash: SESSION_HASH,
  idleLifetimeSeconds: LIFETIMES,
};
const DESIGN_ID = "D".repeat(21);
const PRESET_ID = "P".repeat(21);
const ROW_OF_A_NEW_BINDING = [
  { bound_count: 1, is_preset_live: true, session_live: 1 },
];
/**
 * The binding's values in the order the statement binds them: the session (hash, lifetimes), the organization of the
 * actor's two tables and of the insert, the design and the preset and the organization of the join, then the preset and
 * the organization of the presence test.
 */
const VALUES_OF_THE_BINDING = [
  SESSION_HASH,
  JSON.stringify(LIFETIMES),
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_A,
  DESIGN_ID,
  PRESET_ID,
  FAKE_ORGANIZATION_A,
  PRESET_ID,
  FAKE_ORGANIZATION_A,
];
const BOUND_DESIGN_INDEX = 5;
const BOUND_PRESET_INDEX = 6;
const PRESENCE_PRESET_INDEX = 8;
const SQL_PLACEHOLDERS_OF_A_BINDING = VALUES_OF_THE_BINDING.length;

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

function newStore(): NeonStaffPresetStore {
  return staffStoreOnMockedDriver();
}

function bindingOf(changes: Partial<BindWorkingCopyRequest> = {}) {
  return {
    session: SESSION,
    designId: DESIGN_ID,
    presetId: PRESET_ID,
    ...changes,
  };
}

async function failureOf(
  pending: Promise<unknown>,
): Promise<StaffPresetStoreError> {
  const failure = await rejectionOf(pending);
  expect(failure).toBeInstanceOf(StaffPresetStoreError);
  return failure as StaffPresetStoreError;
}

function sentCount(): number {
  return queryDriver.statements.length + queryDriver.transactions.length;
}

function onlySentBinding() {
  const [batch, ...others] = queryDriver.transactions;
  if (batch === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one transaction");
  }
  const [context, statement, ...more] = batch.statements;
  expect(context?.values).toEqual([FAKE_ORGANIZATION_A]);
  if (statement === undefined || more.length > 0) {
    throw new Error("the transaction did not carry exactly one statement");
  }
  return statement;
}

describe("the ids of a binding, as the store judges them, against the shape of an id", () => {
  it.each(NAMED_NOT_IDS)(
    "sends nothing for a design id of %s",
    async (_name, designId) => {
      expect(ID_SHAPE.test(designId)).toBe(false);

      const failure = await failureOf(
        newStore().bindWorkingCopy(bindingOf({ designId })),
      );

      expect(failure).toMatchObject({
        failure: "invalid-request",
        refusal: "DESIGN_ID_NOT_WELL_FORMED",
      });
      expect(sentCount()).toBe(0);
    },
  );

  it.each(NAMED_NOT_IDS)(
    "sends nothing for a preset id of %s",
    async (_name, presetId) => {
      const failure = await failureOf(
        newStore().bindWorkingCopy(bindingOf({ presetId })),
      );

      expect(failure).toMatchObject({
        failure: "invalid-request",
        refusal: "PRESET_ID_NOT_WELL_FORMED",
      });
      expect(sentCount()).toBe(0);
    },
  );

  it.each(NAMED_NOT_IDS)(
    "reads a binding's design id of %s as no binding, and asks the database nothing",
    async (_name, designId) => {
      expect(await newStore().bindingOf(designId)).toEqual({ kind: "none" });
      expect(sentCount()).toBe(0);
    },
  );

  it.each(NOT_STRINGS)(
    "refuses %s as a design id, a preset id and a read, sending nothing",
    async (_name, value) => {
      const asDesign = await failureOf(
        newStore().bindWorkingCopy(bindingOf({ designId: value as string })),
      );
      const asPreset = await failureOf(
        newStore().bindWorkingCopy(bindingOf({ presetId: value as string })),
      );

      expect(asDesign).toMatchObject({ refusal: "DESIGN_ID_NOT_WELL_FORMED" });
      expect(asPreset).toMatchObject({ refusal: "PRESET_ID_NOT_WELL_FORMED" });
      expect(await newStore().bindingOf(value as string)).toEqual({
        kind: "none",
      });
      expect(sentCount()).toBe(0);
    },
  );

  it("over every candidate near the shape, sends a binding exactly when the design id is of the shape", async () => {
    await fc.assert(
      fc.asyncProperty(idCandidate, validId, async (designId, presetId) => {
        resetQueryDriver();
        answerTransactionWith([[], ROW_OF_A_NEW_BINDING]);

        const outcome = await rejectionOf(
          newStore().bindWorkingCopy(bindingOf({ designId, presetId })),
        ).catch(() => "resolved");

        if (ID_SHAPE.test(designId)) {
          expect(outcome).toBe("resolved");
          expect(onlySentBinding().values[BOUND_DESIGN_INDEX]).toBe(designId);
        } else {
          expect(outcome).toBeInstanceOf(StaffPresetStoreError);
          expect(outcome).toMatchObject({
            failure: "invalid-request",
            refusal: "DESIGN_ID_NOT_WELL_FORMED",
          });
          expect(sentCount()).toBe(0);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("over every candidate near the shape, sends a binding exactly when the preset id is of the shape", async () => {
    await fc.assert(
      fc.asyncProperty(validId, idCandidate, async (designId, presetId) => {
        resetQueryDriver();
        answerTransactionWith([[], ROW_OF_A_NEW_BINDING]);

        const outcome = await rejectionOf(
          newStore().bindWorkingCopy(bindingOf({ designId, presetId })),
        ).catch(() => "resolved");

        if (ID_SHAPE.test(presetId)) {
          expect(outcome).toBe("resolved");
          const { values } = onlySentBinding();
          expect([
            values[BOUND_PRESET_INDEX],
            values[PRESENCE_PRESET_INDEX],
          ]).toEqual([presetId, presetId]);
        } else {
          expect(outcome).toMatchObject({
            failure: "invalid-request",
            refusal: "PRESET_ID_NOT_WELL_FORMED",
          });
          expect(sentCount()).toBe(0);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("over every candidate near the shape, reads a binding by sending one statement exactly when the id is of the shape", async () => {
    await fc.assert(
      fc.asyncProperty(idCandidate, async (designId) => {
        resetQueryDriver();
        answerQueryWith([]);

        const binding = await newStore().bindingOf(designId);

        expect(binding).toEqual({ kind: "none" });
        expect(queryDriver.transactions).toHaveLength(
          ID_SHAPE.test(designId) ? 1 : 0,
        );
        if (ID_SHAPE.test(designId)) {
          expect(queryDriver.transactions[0]?.statements[1]?.values).toEqual([
            FAKE_ORGANIZATION_A,
            designId,
            FAKE_ORGANIZATION_A,
          ]);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("the session of a binding", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
    ["an empty object", {}],
    [
      "a token hash in capitals",
      { ...SESSION, sessionTokenHash: "C".repeat(64) },
    ],
    [
      "a token hash of 63 characters",
      { ...SESSION, sessionTokenHash: "c".repeat(63) },
    ],
    ["no lifetimes", { sessionTokenHash: SESSION_HASH }],
    [
      "a negative lifetime",
      { ...SESSION, idleLifetimeSeconds: { ...LIFETIMES, operator: -1 } },
    ],
  ])(
    "is refused before anything is sent when it is %s",
    async (_name, session) => {
      const failure = await failureOf(
        newStore().bindWorkingCopy(
          bindingOf({ session: session as BindWorkingCopyRequest["session"] }),
        ),
      );

      expect(failure).toMatchObject({
        failure: "invalid-request",
        refusal: "SESSION_NOT_WELL_FORMED",
      });
      expect(sentCount()).toBe(0);
    },
  );
});

describe("the actor of a binding cannot be supplied by the caller", () => {
  const INJECTED_ACCOUNT = "I".repeat(21);
  const INJECTED_MEMBERS = {
    accountId: INJECTED_ACCOUNT,
    createdByAccountId: INJECTED_ACCOUNT,
    created_by_account_id: INJECTED_ACCOUNT,
    actorAccountId: INJECTED_ACCOUNT,
  };

  async function sentAfterBinding(request: object) {
    answerTransactionWith([[], ROW_OF_A_NEW_BINDING]);
    await newStore().bindWorkingCopy(request as BindWorkingCopyRequest);
    return onlySentBinding();
  }

  it("sends only the session hash, the lifetimes, the design, the preset (twice) and the organization, whatever members the request carries", async () => {
    const sent = await sentAfterBinding({
      ...bindingOf(),
      ...INJECTED_MEMBERS,
    });

    expect(sent.values).toEqual(VALUES_OF_THE_BINDING);
    expect(sent.text.split("?").length - 1).toBe(SQL_PLACEHOLDERS_OF_A_BINDING);
  });

  it("sends the same when the session itself carries an account", async () => {
    const sent = await sentAfterBinding(
      bindingOf({
        session: {
          ...SESSION,
          ...INJECTED_MEMBERS,
        } as BindWorkingCopyRequest["session"],
      }),
    );

    expect(sent.values).toEqual(VALUES_OF_THE_BINDING);
    expect(JSON.stringify(sent.values)).not.toContain(INJECTED_ACCOUNT);
  });

  it("sends only the three known lifetimes when the session carries a fourth", async () => {
    const sent = await sentAfterBinding(
      bindingOf({
        session: {
          ...SESSION,
          idleLifetimeSeconds: { ...LIFETIMES, injected: 1 },
        } as BindWorkingCopyRequest["session"],
      }),
    );

    expect(sent.values[1]).toBe(JSON.stringify(LIFETIMES));
  });
});

describe("a request read while the caller changes it", () => {
  it("reads the design and the preset once each, and sends what it read", async () => {
    const reads = { design: 0, preset: 0 };
    const request = {
      session: SESSION,
      get designId() {
        reads.design += 1;
        return reads.design === 1 ? DESIGN_ID : "../changed-after-the-check";
      },
      get presetId() {
        reads.preset += 1;
        return reads.preset === 1 ? PRESET_ID : "../changed-after-the-check";
      },
    };
    answerTransactionWith([[], ROW_OF_A_NEW_BINDING]);

    await newStore().bindWorkingCopy(request);

    expect(reads).toEqual({ design: 1, preset: 1 });
    expect(onlySentBinding().values.slice(BOUND_DESIGN_INDEX)).toEqual([
      DESIGN_ID,
      PRESET_ID,
      FAKE_ORGANIZATION_A,
      PRESET_ID,
      FAKE_ORGANIZATION_A,
    ]);
  });
});

describe("what the store makes of a reply it cannot have asked for", () => {
  const REPLIES: readonly (readonly [string, unknown])[] = [
    ["a count of -1", [{ bound_count: -1, is_preset_live: true }]],
    ["a fractional count", [{ bound_count: 0.5, is_preset_live: true }]],
    ["a count of true", [{ bound_count: true, is_preset_live: true }]],
    ["a liveness of 1", [{ bound_count: 0, is_preset_live: 1 }]],
    [
      "a liveness of the string true",
      [{ bound_count: 0, is_preset_live: "true" }],
    ],
    ["no members", [{}]],
  ];

  it.each(REPLIES)(
    "reads %s as an unexpected answer and never as a binding",
    async (_name, reply) => {
      answerTransactionWith([[], reply]);

      const failure = await failureOf(newStore().bindWorkingCopy(bindingOf()));

      expect(failure.failure).toBe("unexpected-answer");
    },
  );

  it("reads a design's binding to a preset id that is not of the shape as an unexpected answer, and never as a binding", async () => {
    for (const presetId of ["x", "a".repeat(22), `${"a".repeat(21)}\n`, 7]) {
      resetQueryDriver();
      answerQueryWith([{ preset_id: presetId }]);

      const failure = await failureOf(newStore().bindingOf(DESIGN_ID));

      expect(failure.failure).toBe("unexpected-answer");
    }
  });
});

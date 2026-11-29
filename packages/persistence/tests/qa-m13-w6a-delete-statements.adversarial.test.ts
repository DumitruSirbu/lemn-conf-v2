import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import type { StatementTag } from "../src/preset-statements.js";
import {
  deleteAndClearStatement,
  moveSettleStatement,
} from "../src/staff-preset-statements.js";
import type { DeleteStatementInput } from "../src/staff-preset-statements.js";
import {
  answerTransactionWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";

const mintedIds = vi.hoisted(() => ({ count: 0 }));

vi.mock("nanoid", () => ({
  nanoid: () => String(++mintedIds.count).padStart(21, "0"),
}));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/** Pairs each `?` of the delete statements with the value bound there, so a swap of the two orders is red. */
const SESSION_HASH = "a".repeat(64);
const SESSION = {
  sessionTokenHash: SESSION_HASH,
  idleLifetimeSeconds: {
    client: 2_592_000,
    operator: 43_200,
    administrator: 43_200,
  },
};
const idOf = (index: number) => `P${index.toString().padStart(20, "0")}`;
const SEEN = [idOf(1), idOf(2), idOf(3), idOf(4)];
const TARGET = idOf(3);
const REMAINING = [idOf(1), idOf(2), idOf(4)];
const EVENT_ID = "000000000000000000001";
const DETAIL = { presetId: TARGET, from: 3 };

const recordingTag: StatementTag<SentQuery> = (strings, ...values) => ({
  text: strings.join("?"),
  values,
});

function normalised(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function deleteInput(
  changes: Partial<DeleteStatementInput> = {},
): DeleteStatementInput {
  return {
    session: SESSION,
    presetId: TARGET,
    expectedOrder: SEEN,
    remaining: REMAINING,
    audit: {
      eventId: EVENT_ID,
      entry: { action: "preset-deleted", detail: DETAIL },
    },
    ...changes,
  };
}

/** What the statement says just before each `?`, normalised, paired with the value the driver binds there. */
function slotsOf(query: SentQuery): { before: string; value: unknown }[] {
  const pieces = query.text.split("?");
  expect(pieces.length - 1, "one value per ?").toBe(query.values.length);
  return query.values.map((value, index) => ({
    before: normalised(pieces.slice(0, index + 1).join("?")),
    value,
  }));
}

function statementAt(
  statements: readonly SentQuery[],
  index: number,
): SentQuery {
  const statement = statements[index];
  if (statement === undefined)
    throw new Error(`no statement at ${String(index)}`);
  return statement;
}

function valuesAfter(query: SentQuery, textBeforeTheSlot: string): unknown[] {
  return slotsOf(query)
    .filter(({ before }) => before.endsWith(textBeforeTheSlot))
    .map(({ value }) => value);
}

const AUDIT_INSERT_HEAD =
  "insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail) select";

function expectDeleteSlots(query: SentQuery): void {
  expect(valuesAfter(query, "where s.token_hash =")).toEqual([SESSION_HASH]);
  expect(valuesAfter(query, "select l.ids =")).toEqual([SEEN]);
  expect(
    valuesAfter(query, "delete from presets using verdict v where id ="),
  ).toEqual([TARGET]);
  expect(
    valuesAfter(
      query,
      "update presets set sort_position = null from verdict v where id = any(",
    ),
  ).toEqual([REMAINING]);
  expect(valuesAfter(query, AUDIT_INSERT_HEAD)).toEqual([EVENT_ID]);
  expect(
    valuesAfter(query, "exists (select 1 from presets where id ="),
  ).toEqual([TARGET]);
  expect(valuesAfter(query, "then cardinality(")).toEqual([REMAINING]);
}

function expectSettleSlots(query: SentQuery): void {
  expect(valuesAfter(query, "where s.token_hash =")).toEqual([SESSION_HASH]);
  expect(
    valuesAfter(query, "select 1 from staff_audit_events where id ="),
  ).toEqual([EVENT_ID]);
  expect(valuesAfter(query, "set sort_position = array_position(")).toEqual([
    REMAINING,
  ]);
  expect(valuesAfter(query, "where id = any(")).toEqual([REMAINING]);
  expect(valuesAfter(query, "= cardinality(")).toEqual([REMAINING]);
}

describe("which value is bound where, in the delete statements", () => {
  it("binds the order seen to the verdict, the order that remains to the clear and to the count check, and the preset to both its slots", () => {
    expectDeleteSlots(deleteAndClearStatement(recordingTag, deleteInput()));
  });

  it("binds the order that remains, and not the order seen, to every slot of the settle statement a delete sends", () => {
    expectSettleSlots(
      moveSettleStatement(recordingTag, {
        session: SESSION,
        nextOrder: REMAINING,
        eventId: EVENT_ID,
      }),
    );
  });
});

describe("the batch a delete sends, slot by slot", () => {
  const sentBatch = async () => {
    answerTransactionWith([
      [{ id: SEEN[0] }],
      [
        {
          is_current: true,
          is_present: true,
          deleted_count: 1,
          cleared_count: 3,
          audited_count: 1,
        },
      ],
      [{ settled_count: 3 }],
    ]);
    const result = await new NeonStaffPresetStore(
      "postgres://user:pw@host/db",
    ).deletePreset({
      session: SESSION,
      presetId: TARGET,
      expectedOrder: SEEN,
    });
    const [transaction] = queryDriver.transactions;
    return { result, statements: transaction?.statements ?? [] };
  };

  beforeEach(() => {
    mintedIds.count = 0;
    resetQueryDriver();
  });
  afterEach(resetQueryDriver);

  it("sends the order seen and the order that remains to the delete's own slots, and the order that remains to every slot of the settle", async () => {
    const { result, statements } = await sentBatch();

    expect(result).toEqual({ kind: "deleted", order: REMAINING });
    expect(statements).toHaveLength(3);
    expectDeleteSlots(statementAt(statements, 1));
    expectSettleSlots(statementAt(statements, 2));
  });

  it("derives `remaining` from the order seen with the preset left out, in the order seen, and no other id", async () => {
    await sentBatch();

    const deletion = statementAt(
      queryDriver.transactions[0]?.statements ?? [],
      1,
    );
    const [seen, remaining] = [
      valuesAfter(deletion, "select l.ids =")[0] as string[],
      valuesAfter(
        deletion,
        "update presets set sort_position = null from verdict v where id = any(",
      )[0] as string[],
    ];
    expect(remaining).toEqual(seen.filter((id) => id !== TARGET));
    expect(remaining).not.toContain(TARGET);
  });
});

describe("the delete statement's text does not depend on any value it is given", () => {
  const baseline = normalised(
    deleteAndClearStatement(recordingTag, deleteInput()).text,
  );
  const anyId = fc.string({ maxLength: 30 });
  const hostile = fc.oneof(
    anyId,
    fc.constantFrom(
      "'; drop table presets; --",
      "x' or '1'='1",
      "$1",
      "?",
      '"quoted"',
      "\\",
      "\u0000",
      "}) delete from presets; --",
    ),
  );

  it("is the same text whatever the preset, the orders, the event id and the audit detail say, empty order included", () => {
    fc.assert(
      fc.property(
        hostile,
        fc.array(hostile, { maxLength: 6 }),
        fc.array(hostile, { maxLength: 6 }),
        hostile,
        hostile,
        (presetId, expectedOrder, remaining, eventId, action) => {
          const query = deleteAndClearStatement(recordingTag, {
            session: SESSION,
            presetId,
            expectedOrder,
            remaining,
            audit: {
              eventId,
              entry: { action, detail: { presetId, from: 1 } } as never,
            },
          });

          expect(normalised(query.text)).toBe(baseline);
          expect(query.values).toContain(presetId);
          expect(query.values).toContainEqual(expectedOrder);
          expect(query.values).toContainEqual(remaining);
          expect(query.values).toContain(eventId);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("keeps the count check, and binds an empty list to it, when nothing remains (n = 1)", () => {
    const query = deleteAndClearStatement(
      recordingTag,
      deleteInput({ expectedOrder: [TARGET], remaining: [] }),
    );

    expect(normalised(query.text)).toBe(baseline);
    expect(normalised(query.text)).toContain(
      "(select count(*) from cleared) = (case when v.is_current then cardinality(?::text[]) else 0 end)",
    );
    expect(valuesAfter(query, "then cardinality(")).toEqual([[]]);
    expect(valuesAfter(query, "select l.ids =")).toEqual([[TARGET]]);
  });
});

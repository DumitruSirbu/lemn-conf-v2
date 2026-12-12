import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AVAILABILITY_REVISION_NOT_FOUND,
  CHANGED_MEANWHILE,
  DashboardStoreError,
} from "../src/m10-ports.js";
import type { DashboardStoreFailure } from "../src/m10-ports.js";
import {
  readAvailabilityAtStatement,
  readCurrentAvailabilityStatement,
  setItemActiveStatement,
} from "../src/catalogue-availability-statements.js";
import { NeonCatalogueAvailabilityStore } from "../src/neon-catalogue-availability-store.js";
import { NeonSessionStore } from "../src/neon-session-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { prepareStaffAuditRecord } from "../src/staff-audit-store.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  everySentQuery,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { orderByNamesOfAnOutputColumn } from "./support/order-by-output-aliases.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("nanoid", () => ({ nanoid: () => "000000000000000000001" }));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The text of the statements `NeonCatalogueAvailabilityStore` sends, read as the driver receives them, with no database,
 * and what the store does with each reply. What a statement does with a row is the live file's to show
 * (`neon-catalogue-availability-store.live.test.ts`); this file pins the clauses the rulings made conditions: one
 * statement for a write, its log row and its audit row, the log row's revision and the audit row's both taken from the
 * head's own update, nothing written when the head did not move, the actor from the session in the statement, no retry
 * of a write, and the log read only up to the head.
 */
const ORGANIZATION = parseOrganizationId(5);
const SESSION_HASH = "a".repeat(64);
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const SESSION = {
  sessionTokenHash: SESSION_HASH,
  idleLifetimeSeconds: LIFETIMES,
};
const SECRET = "DRIVER-TEXT-SECRET-5be2";
const AUDIT_ID = "000000000000000000001";
const MATERIAL = { kind: "material", tierId: "item-abc" } as const;

function activation(
  detail: Record<string, unknown> = {
    itemKind: "material",
    itemId: "item-abc",
    active: false,
  },
  action = "catalogue-item-active-changed",
) {
  return { session: SESSION, entry: { action, detail } } as never;
}

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

function newStore(): NeonCatalogueAvailabilityStore {
  return new NeonCatalogueAvailabilityStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/**
 * The one statement the store sent: a call is one transaction through the executor, whose first statement sets the
 * organization, and its options carry no isolation level and no signal, which no call of this store passes.
 */
function sentStatement(): SentQuery {
  expect(queryDriver.statements).toHaveLength(0);
  const [transaction, ...others] = queryDriver.transactions;
  if (transaction === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one transaction");
  }
  const [context, statement, ...rest] = transaction.statements;
  if (context === undefined || statement === undefined || rest.length > 0) {
    throw new Error("the transaction did not hold exactly one statement");
  }
  expect(normalised(context)).toBe(
    "select set_config('app.org_id', ?::text, true)",
  );
  expect(context.values).toEqual([ORGANIZATION]);
  expect(transaction.options).toBeUndefined();
  return statement;
}

/** A statement sent on its own, as `NeonSessionStore.findLive` sends one: the reference the actor test is compared with. */
function loneStatement(): SentQuery {
  const [statement, ...others] = queryDriver.statements;
  if (statement === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one lone statement");
  }
  expect(queryDriver.transactions).toHaveLength(0);
  return statement;
}

function livenessPredicateOf(statement: SentQuery): string {
  const text = normalised(statement);
  const start = text.indexOf("from account_sessions s");
  const terminator = "interval '1 second') > now()";
  return text.slice(start, text.indexOf(terminator, start) + terminator.length);
}

/** The driver's own error class: the executor reads a constraint name only from an error that is one. */
function aDriverError(code: string, extra: Record<string, unknown> = {}) {
  return Object.assign(new NeonDbError(`driver text ${SECRET}`), {
    code,
    ...extra,
  });
}

const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");

async function failureOf(
  call: () => Promise<unknown>,
  failure: DashboardStoreFailure,
): Promise<DashboardStoreError> {
  const rejection = await rejectionOf(call());
  expect(rejection).toBeInstanceOf(DashboardStoreError);
  expect((rejection as DashboardStoreError).failure).toBe(failure);
  return rejection as DashboardStoreError;
}

function setMaterialOff(overrides: Record<string, unknown> = {}) {
  return newStore().setActive({
    item: MATERIAL,
    active: false,
    expectedRevision: "7",
    audit: activation(),
    ...overrides,
  });
}

function prepared() {
  return prepareStaffAuditRecord({
    sessionTokenHash: SESSION_HASH,
    idleLifetimeSeconds: LIFETIMES,
    entry: {
      action: "catalogue-item-active-changed",
      detail: {
        itemKind: "material",
        itemId: "item-abc",
        active: false,
        availabilityRevision: "0",
      },
    } as never,
    designId: null,
    subjectAccountId: null,
  });
}

const WRITTEN_ROW = {
  revision: "8",
  logged_revision: "8",
  audited_rows: 1,
  is_session_live: true,
};

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("reading what is switched off", () => {
  it("reads the head's revision and each switched-off item in one statement, the log only up to the head", async () => {
    answerQueryWith([
      { revision: "5", item_kind: "finish", item_id: "oak" },
      { revision: "5", item_kind: "handle", item_id: "steel" },
      { revision: "5", item_kind: "hardware", item_id: "premium" },
      { revision: "5", item_kind: "accessory", item_id: "plinth-light" },
      { revision: "5", item_kind: "material", item_id: "pal" },
    ]);

    const current = await newStore().readCurrent();

    expect(current).toEqual({
      revision: "5",
      disabled: [
        { kind: "finish", finishId: "oak" },
        { kind: "handle", handle: "steel" },
        { kind: "hardware", tierId: "premium" },
        { kind: "accessory", accessoryId: "plinth-light" },
        { kind: "material", tierId: "pal" },
      ],
    });
    const text = normalised(sentStatement());
    expect(text).toContain(
      "where l.organization_id = ?::bigint and l.revision <= h.revision",
    );
    expect(text).toContain("where h.organization_id = ?::bigint order by");
    expect(text).toContain("select distinct on (l.item_kind, l.item_id)");
    expect(text).toContain("order by l.item_kind, l.item_id, l.revision desc");
    expect(text).toContain("where not latest.active");
  });

  it("reads one row with no item as nothing switched off", async () => {
    answerQueryWith([{ revision: "0", item_kind: null, item_id: null }]);

    expect(await newStore().readCurrent()).toEqual({
      revision: "0",
      disabled: [],
    });
  });

  it.each([
    ["no row, which is a head that is not there", []],
    [
      "rows that disagree on the revision",
      [
        { revision: "5", item_kind: "material", item_id: "a" },
        { revision: "6", item_kind: "material", item_id: "b" },
      ],
    ],
    [
      "a revision that is not a revision's shape",
      [{ revision: "05", item_kind: null, item_id: null }],
    ],
    [
      "a kind this build does not know",
      [{ revision: "5", item_kind: "colour", item_id: "a" }],
    ],
    [
      "a handle this build does not know",
      [{ revision: "5", item_kind: "handle", item_id: "gold" }],
    ],
    [
      "a kind without an id",
      [{ revision: "5", item_kind: "material", item_id: null }],
    ],
  ])("refuses %s as an unexpected answer", async (_name, rows) => {
    answerQueryWith(rows);

    await failureOf(() => newStore().readCurrent(), "unexpected-answer");
  });

  it("reads the state at a revision from the replay of the log up to it, and no state beyond the head", async () => {
    answerQueryWith([{ revision: "3", item_kind: "material", item_id: "a" }]);
    expect(await newStore().readAt("3")).toEqual({
      kind: "found",
      availability: {
        revision: "3",
        disabled: [{ kind: "material", tierId: "a" }],
      },
    });
    const statement = sentStatement();
    expect(statement.values).toEqual([
      "3",
      ORGANIZATION,
      "3",
      ORGANIZATION,
      "3",
    ]);
    expect(normalised(statement)).toContain(
      "where h.organization_id = ?::bigint and ?::bigint <= h.revision",
    );

    resetQueryDriver();
    answerQueryWith([]);
    expect(await newStore().readAt("4")).toBe(AVAILABILITY_REVISION_NOT_FOUND);
  });

  it.each(["", "01", "-1", "abc", "1e1", "1 ", "9223372036854775808"])(
    "does not send revision %j, which is not a revision's shape",
    async (revision) => {
      expect(await newStore().readAt(revision)).toBe(
        AVAILABILITY_REVISION_NOT_FOUND,
      );
      expect(everySentQuery()).toHaveLength(0);
    },
  );
});

describe("how often a call is sent", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("repeats a read after an empty reply, as the default policy does", async () => {
    vi.useFakeTimers();
    failQueryWith(EMPTY_REPLY);
    answerQueryWith([{ revision: "5", item_kind: null, item_id: null }]);

    const pending = newStore().readCurrent();
    await vi.advanceTimersByTimeAsync(500);

    expect(await pending).toEqual({ revision: "5", disabled: [] });
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it("names no isolation level and no signal on any call", async () => {
    answerQueryWith([{ revision: "5", item_kind: null, item_id: null }]);
    await newStore().readCurrent();
    answerQueryWith([WRITTEN_ROW]);
    await setMaterialOff();

    expect(queryDriver.transactions.map(({ options }) => options)).toEqual([
      undefined,
      undefined,
    ]);
  });
});

describe("the organization every statement names", () => {
  const BUILT_UNDER_ANOTHER = parseOrganizationId(9);

  it("takes it from the scope alone, in the predicate of each table and in the columns of each insert", async () => {
    const [current, at, write] = await statementsBuiltUnder(
      BUILT_UNDER_ANOTHER,
      (scope) => [
        readCurrentAvailabilityStatement(scope),
        readAvailabilityAtStatement(scope, "3"),
        setItemActiveStatement(scope, {
          expectedRevision: "7",
          itemKind: "material",
          itemId: "item-abc",
          active: false,
          detailJson: "{}",
          audit: prepared(),
        }),
      ],
    );

    expect(current?.values).toEqual([BUILT_UNDER_ANOTHER, BUILT_UNDER_ANOTHER]);
    expect(at?.values).toEqual([
      "3",
      BUILT_UNDER_ANOTHER,
      "3",
      BUILT_UNDER_ANOTHER,
      "3",
    ]);
    // The session's, the account's, the head's, the log row's and the audit row's: five, and no other value is one.
    expect(
      write?.values.filter((value) => value === BUILT_UNDER_ANOTHER),
    ).toHaveLength(5);
  });

  it("filters the head and the log of the organization in every read, so a head or a log row of another is never read", async () => {
    const [current, at] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      readCurrentAvailabilityStatement(scope),
      readAvailabilityAtStatement(scope, "3"),
    ]);

    for (const statement of [current, at]) {
      const text = normalised(statement as SentQuery);
      expect(text).toContain("l.organization_id = ?::bigint");
      expect(text).toContain("h.organization_id = ?::bigint");
    }
  });

  it("moves only the head of its own organization, and logs and audits under it", async () => {
    answerQueryWith([WRITTEN_ROW]);
    await setMaterialOff();

    const text = normalised(sentStatement());
    expect(text).toContain(
      "update catalogue_availability_head set revision = revision + 1 where organization_id = ?::bigint and revision = ?::bigint",
    );
    expect(text).toContain(
      "insert into catalogue_availability_changes (organization_id, revision,",
    );
    expect(text).toContain(
      "insert into staff_audit_events (organization_id, id,",
    );
  });
});

describe("an availability write", () => {
  async function writeAndCapture(reply: unknown) {
    resetQueryDriver();
    answerQueryWith(reply);
    const result = await setMaterialOff();
    return { result, statement: sentStatement() };
  }

  it("is one statement: the head's compare-and-set, the log row and the audit row are branches of a single with", async () => {
    const { result, statement } = await writeAndCapture([WRITTEN_ROW]);

    const text = normalised(statement);
    expect(result).toEqual({ kind: "ok", revision: "8" });
    expect(text).toContain(
      "moved_head as ( update catalogue_availability_head set revision = revision + 1 where organization_id = ?::bigint and revision = ?::bigint and exists (select 1 from actor) returning revision )",
    );
    expect(text).toContain(
      "insert into catalogue_availability_changes (organization_id, revision, item_kind, item_id, active, changed_by_account_id) select ?::bigint, h.revision, ?::text, ?::text, ?::boolean, a.account_id from moved_head h cross join actor a returning revision",
    );
    expect(text).toContain(
      "insert into staff_audit_events (organization_id, id, actor_account_id, action, design_id, subject_account_id, detail) select ?::bigint, ?::text, a.account_id, ?::text, null, null, ?::jsonb || jsonb_build_object('availabilityrevision', h.revision::text) from moved_head h cross join actor a returning id",
    );
    expect(statement.values).toEqual([
      SESSION_HASH,
      JSON.stringify(LIFETIMES),
      ORGANIZATION,
      ORGANIZATION,
      ORGANIZATION,
      "7",
      ORGANIZATION,
      "material",
      "item-abc",
      false,
      ORGANIZATION,
      AUDIT_ID,
      "catalogue-item-active-changed",
      JSON.stringify({
        itemKind: "material",
        itemId: "item-abc",
        active: false,
      }),
    ]);
  });

  it("writes the log row and the audit row from the revision the head's update returned, and from none the caller supplied", async () => {
    resetQueryDriver();
    answerQueryWith([WRITTEN_ROW]);

    await setMaterialOff({
      audit: activation({
        itemKind: "material",
        itemId: "item-abc",
        active: false,
        availabilityRevision: "424242",
      }),
    });
    const { values } = sentStatement();

    expect(JSON.stringify(values)).not.toContain("424242");
  });

  it("names exactly the columns the grant of 0025 gives, never changed_at and never the head's key", async () => {
    const { statement } = await writeAndCapture([WRITTEN_ROW]);

    const text = normalised(statement);
    expect(text).not.toMatch(/(?<!password_)changed_at/);
    expect(text).not.toContain("singleton");
    expect(text).not.toContain("occurred_at");
    expect(text).not.toContain("delete");
  });

  it("asks of the session what NeonSessionStore.findLive asks, word for word", async () => {
    answerQueryWith([]);
    await new NeonSessionStore(WELL_FORMED_UNREACHABLE_VALUE).findLive({
      tokenHash: SESSION_HASH,
      idleLifetimeSeconds: LIFETIMES,
    });
    const liveness = livenessPredicateOf(loneStatement());
    const { statement } = await writeAndCapture([WRITTEN_ROW]);

    expect(livenessPredicateOf(statement)).toBe(liveness);
  });

  it("takes the actor only from an administrator's session, as the route also requires", async () => {
    const { statement } = await writeAndCapture([WRITTEN_ROW]);

    expect(normalised(statement)).toContain(
      "interval '1 second') > now() and s.organization_id = ?::bigint and a.organization_id = ?::bigint and a.role = 'administrator' ), moved_head as",
    );
  });

  it("answers changed-meanwhile when the head did not move, and not-recorded when no session stood behind the call", async () => {
    expect(
      (
        await writeAndCapture([
          {
            revision: null,
            logged_revision: null,
            audited_rows: 0,
            is_session_live: true,
          },
        ])
      ).result,
    ).toBe(CHANGED_MEANWHILE);

    resetQueryDriver();
    answerQueryWith([
      {
        revision: null,
        logged_revision: null,
        audited_rows: 0,
        is_session_live: false,
      },
    ]);
    await failureOf(() => setMaterialOff(), "not-recorded");
  });

  it.each([
    [
      "an item the audit entry does not describe",
      {
        audit: activation({
          itemKind: "material",
          itemId: "other",
          active: false,
        }),
      },
    ],
    [
      "a flag the audit entry does not describe",
      {
        audit: activation({
          itemKind: "material",
          itemId: "item-abc",
          active: true,
        }),
      },
    ],
    ["another action", { audit: activation({}, "kitchen-seen") }],
    ["a malformed expected revision", { expectedRevision: "01" }],
    ["a flag that is not a boolean", { active: "no" }],
    ["an item with an empty id", { item: { kind: "material", tierId: "" } }],
    [
      "an item id the table refuses",
      { item: { kind: "material", tierId: "a b" } },
    ],
  ])("refuses %s before it sends anything", async (_name, overrides) => {
    await failureOf(() => setMaterialOff(overrides), "invalid-request");

    expect(everySentQuery()).toHaveLength(0);
  });

  it("is never retried, and keeps only a SQLSTATE and a constraint name of a failure", async () => {
    resetQueryDriver();
    failQueryWith(
      aDriverError("23505", {
        constraint: "catalogue_availability_changes_pkey",
        message: `{"neon:retryable":true} ${SECRET}`,
      }),
    );

    const failure = await failureOf(() => setMaterialOff(), "database");

    expect(queryDriver.transactions).toHaveLength(1);
    expect(failure.cause).toMatchObject({
      code: "23505",
      constraint: "catalogue_availability_changes_pkey",
    });
    expect(JSON.stringify([failure.message, failure.cause])).not.toContain(
      SECRET,
    );
  });

  it("sends the write exactly once after an empty reply, which a read would be repeated after", async () => {
    resetQueryDriver();
    failQueryWith(EMPTY_REPLY);

    await failureOf(() => setMaterialOff(), "database");

    expect(queryDriver.transactions).toHaveLength(1);
  });

  it.each([
    ["42501", "unavailable"],
    ["42P01", "unavailable"],
  ] as const)(
    "reads SQLSTATE %s as %s, on a write and on a read",
    async (code, expected) => {
      resetQueryDriver();
      failQueryWith(aDriverError(code));
      await failureOf(() => setMaterialOff(), expected);

      resetQueryDriver();
      failQueryWith(aDriverError(code));
      await failureOf(() => newStore().readCurrent(), expected);

      resetQueryDriver();
      failQueryWith(aDriverError(code));
      await failureOf(() => newStore().readAt("3"), expected);
    },
  );

  it("keeps no driver text in the failure of a read", async () => {
    resetQueryDriver();
    failQueryWith(aDriverError("57014", { constraint: "some_constraint" }));

    const failure = await failureOf(() => newStore().readCurrent(), "database");

    expect(failure.cause).toMatchObject({
      code: "57014",
      constraint: "some_constraint",
    });
    expect(JSON.stringify([failure.message, failure.cause])).not.toContain(
      SECRET,
    );
  });

  it.each([
    [
      "a log row at another revision than the head's",
      { ...WRITTEN_ROW, logged_revision: "9" },
    ],
    ["no log row", { ...WRITTEN_ROW, logged_revision: null }],
    ["no audit row", { ...WRITTEN_ROW, audited_rows: 0 }],
    [
      "a revision that is not a revision",
      { ...WRITTEN_ROW, revision: "08", logged_revision: "08" },
    ],
  ])("refuses %s as an unexpected answer", async (_name, row) => {
    resetQueryDriver();
    answerQueryWith([row]);

    await failureOf(() => setMaterialOff(), "unexpected-answer");
  });
});

describe("wave S2 adversarial QA: what the availability store lets into an append-only log", () => {
  // The log has no `UPDATE` or `DELETE` grant, and `readCurrent` and `readAt` rebuild an item from each row: a handle the
  // book does not list is a row the store itself then refuses to read (`unexpected-answer`), for every reader, with no way
  // for the application to take the row back.
  const OFF_LIST_HANDLE = { kind: "handle", handle: "nope" } as never;

  it("refuses to switch an off-list handle before it sends anything", async () => {
    await failureOf(
      () =>
        setMaterialOff({
          item: OFF_LIST_HANDLE,
          audit: activation({
            itemKind: "handle",
            itemId: "nope",
            active: false,
          }),
        }),
      "invalid-request",
    );

    expect(everySentQuery()).toHaveLength(0);
  });

  it("sends a handle the book lists", async () => {
    answerQueryWith([WRITTEN_ROW]);

    const result = await setMaterialOff({
      item: { kind: "handle", handle: "steel" },
      audit: activation({ itemKind: "handle", itemId: "steel", active: false }),
    });

    expect(result).toEqual({ kind: "ok", revision: "8" });
  });

  it.each([
    ["the current state", 0],
    ["the state at a revision", 1],
  ] as const)(
    "sorts %s by a column and never by an output column of the same name",
    async (_name, position) => {
      const statements = await statementsBuiltUnder(ORGANIZATION, (scope) => [
        readCurrentAvailabilityStatement(scope),
        readAvailabilityAtStatement(scope, "3"),
      ]);

      expect(
        orderByNamesOfAnOutputColumn(statements[position]?.text ?? ""),
      ).toEqual([]);
    },
  );
});

describe("a handle, the one item whose ids are a closed list", () => {
  it.each(["steel", "black", "push"] as const)(
    "switches %s, which the design lists and readCurrent reads back",
    async (handle) => {
      answerQueryWith([WRITTEN_ROW]);

      const result = await newStore().setActive({
        item: { kind: "handle", handle },
        active: false,
        expectedRevision: "7",
        audit: activation({
          itemKind: "handle",
          itemId: handle,
          active: false,
        }),
      });

      expect(result).toEqual({ kind: "ok", revision: "8" });
    },
  );
});

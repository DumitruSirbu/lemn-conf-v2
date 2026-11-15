import { readPresetAuditEntry } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonSessionStore } from "../src/neon-session-store.js";
import { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import { PRESET_ORDER_SQL } from "../src/preset-statements.js";
import * as statementModule from "../src/staff-preset-statements.js";
import {
  PRESET_IS_LIVE_SQL,
  STAFF_PRESET_LIST_LIMIT,
} from "../src/staff-preset-statements.js";
import type { StatementTag } from "../src/preset-statements.js";
import {
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
} from "../src/staff-preset-store.js";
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
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

const mintedIds = vi.hoisted(() => ({ count: 0 }));

/** Ids in order: a call's audit event is the first one it mints. */
vi.mock("nanoid", () => ({
  nanoid: () => String(++mintedIds.count).padStart(21, "0"),
}));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The text of the statements `NeonStaffPresetStore` sends, read as the driver receives them, with no database, and what
 * the store does with each reply. What a statement does with rows is the live file's to show
 * (`neon-staff-preset-store.live.test.ts`); this file pins the clauses that make the writes safe: the live predicate in
 * every statement, only `status` and `sort_position` written, the order text, the actor taken from the session in SQL,
 * one never-retried transaction per write, and only a SQLSTATE leaving the store.
 */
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
const EVENT_ID = "000000000000000000001";
const idOf = (index: number) => `P${index.toString().padStart(20, "0")}`;
const ORDER = [idOf(1), idOf(2), idOf(3)];
const SECRET = "DRIVER-TEXT-SECRET-71ab";
const TRANSIENT_FAILURE = () => new SyntaxError("Unexpected end of JSON input");

function normalised(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

const recordingTag: StatementTag<SentQuery> = (strings, ...values) => ({
  text: strings.join("?"),
  values,
});

/** One call of every statement the module exports, by export name: a name missing here fails the census test below. */
const STATEMENT_CALLS: Readonly<Record<string, () => SentQuery>> = {
  listLiveStatement: () => statementModule.listLiveStatement(recordingTag),
  loadLiveImageStatement: () =>
    statementModule.loadLiveImageStatement(recordingTag, idOf(1)),
  lockLivePresetsStatement: () =>
    statementModule.lockLivePresetsStatement(recordingTag),
  setVisibilityStatement: () =>
    statementModule.setVisibilityStatement(recordingTag, {
      session: SESSION,
      presetId: idOf(1),
      status: "hidden",
      audit: {
        eventId: EVENT_ID,
        entry: { action: "preset-hidden", detail: { presetId: idOf(1) } },
      },
    }),
  moveShiftStatement: () =>
    statementModule.moveShiftStatement(recordingTag, {
      session: SESSION,
      expectedOrder: ORDER,
      nextOrder: [ORDER[2] ?? "", ORDER[0] ?? "", ORDER[1] ?? ""],
      audit: {
        eventId: EVENT_ID,
        entry: {
          action: "preset-moved",
          detail: { presetId: idOf(3), from: 3, to: 1 },
        },
      },
    }),
  moveSettleStatement: () =>
    statementModule.moveSettleStatement(recordingTag, {
      session: SESSION,
      nextOrder: ORDER,
      eventId: EVENT_ID,
    }),
};

function newStore(): NeonStaffPresetStore {
  return new NeonStaffPresetStore(WELL_FORMED_UNREACHABLE_VALUE);
}

function aDriverError(code: string) {
  return Object.assign(new Error(`driver text ${SECRET}`), {
    name: "NeonDbError",
    code,
  });
}

function onlyBatch() {
  const [batch, ...others] = queryDriver.transactions;
  if (batch === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one batch");
  }
  return batch;
}

/** The audit entry a statement carries, read by the domain: the one value of its that is a JSON object naming a preset. */
function auditEntryOf(statement: SentQuery | undefined) {
  const values = statement?.values ?? [];
  const action = values.find(
    (value) => typeof value === "string" && value.startsWith("preset-"),
  );
  const detail = values
    .filter((value): value is string => typeof value === "string")
    .map((value): unknown => {
      try {
        return JSON.parse(value);
      } catch {
        return undefined;
      }
    })
    .find(
      (parsed) =>
        typeof parsed === "object" && parsed !== null && "presetId" in parsed,
    );
  return readPresetAuditEntry(action, detail);
}

function livenessPredicateOf(text: string): string {
  const normalisedText = normalised(text);
  const start = normalisedText.indexOf("from account_sessions s");
  const terminator = "interval '1 second') > now()";
  return normalisedText.slice(
    start,
    normalisedText.indexOf(terminator, start) + terminator.length,
  );
}

async function failureOf(
  call: () => Promise<unknown>,
): Promise<StaffPresetStoreError> {
  const failure = await rejectionOf(call());
  expect(failure).toBeInstanceOf(StaffPresetStoreError);
  return failure as StaffPresetStoreError;
}

beforeEach(() => {
  mintedIds.count = 0;
  resetQueryDriver();
});
afterEach(resetQueryDriver);

describe("the statement module", () => {
  const statementNames = Object.entries(statementModule)
    .filter(
      ([name, value]) =>
        name.endsWith("Statement") && typeof value === "function",
    )
    .map(([name]) => name)
    .sort();

  it("is exactly the statements this file calls, so a new statement cannot escape the assertions below", () => {
    expect(statementNames).toEqual(Object.keys(STATEMENT_CALLS).sort());
  });

  it("states the live predicate as published or hidden", () => {
    expect(PRESET_IS_LIVE_SQL).toBe("status in ('published','hidden')");
  });

  it.each(Object.keys(STATEMENT_CALLS))(
    "has %s name the live predicate, word for word",
    (name) => {
      const { text } = STATEMENT_CALLS[name]?.() ?? { text: "" };

      expect(normalised(text)).toContain(PRESET_IS_LIVE_SQL);
    },
  );

  it("states the live predicate where the list reads, so a published-only list cannot pass", () => {
    const { text } = STATEMENT_CALLS["listLiveStatement"]?.() ?? { text: "" };

    expect(normalised(text)).toContain(`where ${PRESET_IS_LIVE_SQL}`);
    expect(normalised(text)).not.toContain("status = 'published'");
  });

  it.each(Object.keys(STATEMENT_CALLS))(
    "has %s write only status and sort_position, and only into the audit table beside them",
    (name) => {
      const text = normalised(STATEMENT_CALLS[name]?.().text ?? "");

      const updates = text.match(/update presets/g) ?? [];
      const assigned = [...text.matchAll(/ set ([a-z_]+) = /g)].map(
        (match) => match[1],
      );
      expect(assigned).toHaveLength(updates.length);
      for (const column of assigned) {
        expect(["status", "sort_position"]).toContain(column);
      }
      const inserts = [...text.matchAll(/insert into ([a-z_]+)/g)].map(
        (match) => match[1],
      );
      for (const table of inserts) expect(table).toBe("staff_audit_events");
      expect(text).not.toMatch(/\b(delete|truncate|drop|alter|grant)\b/);
    },
  );

  it("names the six audit columns the grant gives and never occurred_at", () => {
    for (const name of ["setVisibilityStatement", "moveShiftStatement"]) {
      const text = normalised(STATEMENT_CALLS[name]?.().text ?? "");

      expect(text).toContain(
        "insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail)",
      );
      expect(text).not.toContain("occurred_at");
    }
  });

  it("has the list read the order text of PRESET_ORDER_SQL, and the move compare it", () => {
    const list = normalised(
      STATEMENT_CALLS["listLiveStatement"]?.().text ?? "",
    );
    const shift = normalised(
      STATEMENT_CALLS["moveShiftStatement"]?.().text ?? "",
    );

    expect(list).toContain(`order by ${PRESET_ORDER_SQL}`);
    expect(shift).toContain(`array_agg(id order by ${PRESET_ORDER_SQL})`);
  });

  it("selects neither the document nor the image bytes in the list", () => {
    const text = normalised(
      STATEMENT_CALLS["listLiveStatement"]?.().text ?? "",
    );

    expect(text).not.toContain("design_document");
    expect(text).not.toMatch(/\bthumbnail\b(?!_)/);
    expect(STAFF_PRESET_LIST_LIMIT).toBe(STAFF_PRESET_LIST_CEILING + 1);
  });

  it("asks of the session what NeonSessionStore.findLive asks, word for word, in every statement that writes", async () => {
    answerQueryWith([]);
    await new NeonSessionStore(WELL_FORMED_UNREACHABLE_VALUE).findLive({
      tokenHash: SESSION_HASH,
      idleLifetimeSeconds: LIFETIMES,
    });
    const [lone] = queryDriver.statements;
    const liveness = livenessPredicateOf(lone?.text ?? "");

    expect(liveness).toContain("s.revoked_at is null");
    for (const name of [
      "setVisibilityStatement",
      "moveShiftStatement",
      "moveSettleStatement",
    ]) {
      expect(livenessPredicateOf(STATEMENT_CALLS[name]?.().text ?? "")).toBe(
        liveness,
      );
    }
  });

  it("takes the actor of an audit row from the live session in the same statement, from no value it was handed", () => {
    for (const name of ["setVisibilityStatement", "moveShiftStatement"]) {
      const { text, values } = STATEMENT_CALLS[name]?.() ?? {
        text: "",
        values: [],
      };

      expect(normalised(text)).toContain("select ?::text, a.account_id,");
      expect(values).toContain(SESSION_HASH);
      expect(values).not.toContain("actor");
    }
  });

  it("gates every update on the live session, and has every writing statement raise 22012 when none stands behind it", () => {
    for (const name of [
      "setVisibilityStatement",
      "moveShiftStatement",
      "moveSettleStatement",
    ]) {
      const text = normalised(STATEMENT_CALLS[name]?.().text ?? "");

      expect(text).toContain("and exists (select 1 from actor)");
      expect(text).toMatch(
        /1 \/ \(case when (not \(select has_landed from first_pass\)|exists \(select 1 from actor\)|\(select count\(\*\) from changed\) = \(select count\(\*\) from inserted\))/,
      );
    }
    expect(
      normalised(STATEMENT_CALLS["setVisibilityStatement"]?.().text ?? ""),
    ).toContain(
      "1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live",
    );
    expect(
      normalised(STATEMENT_CALLS["moveShiftStatement"]?.().text ?? ""),
    ).toContain(
      "1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live",
    );
  });

  it("ends a visibility change by dividing by whether the rows changed are the rows audited, so no change commits without its row", () => {
    const text = normalised(
      STATEMENT_CALLS["setVisibilityStatement"]?.().text ?? "",
    );

    expect(text).toContain(
      "1 / (case when (select count(*) from changed) = (select count(*) from inserted) then 1 else 0 end) as audited",
    );
    expect(text).toContain("where exists (select 1 from changed)");
  });

  it("writes the audit row of a move only when the first pass shifted, and has the second pass act only on that row", () => {
    const shift = normalised(
      STATEMENT_CALLS["moveShiftStatement"]?.().text ?? "",
    );
    const settle = normalised(
      STATEMENT_CALLS["moveSettleStatement"]?.().text ?? "",
    );

    expect(shift).toContain("where exists (select 1 from shifted)");
    expect(shift).toContain("and v.is_current and v.is_move");
    expect(settle).toContain("and (select has_landed from first_pass)");
  });

  it("clears the position of every listed preset in the first pass, with no offset to add and so none to overflow", () => {
    const shift = normalised(
      STATEMENT_CALLS["moveShiftStatement"]?.().text ?? "",
    );

    expect(shift).toContain("set sort_position = null from verdict v");
    expect(shift).toContain("where id = any(?::text[])");
    expect(shift).not.toMatch(/\bmax\(|\bgreatest\(|offset/);
  });

  it("writes 1..n in the second pass, and only where the row of this transaction's own first pass is there", () => {
    const settle = normalised(
      STATEMENT_CALLS["moveSettleStatement"]?.().text ?? "",
    );

    expect(settle).toContain(
      "set sort_position = array_position(?::text[], id)",
    );
    expect(settle).toContain(
      "select exists ( select 1 from staff_audit_events where id = ?::text and xmin = pg_current_xact_id()::xid ) as has_landed",
    );
    expect(settle).toContain("and (select has_landed from first_pass)");
  });

  it("locks every live row in id order, and nothing else, in the lock statement", () => {
    expect(
      normalised(STATEMENT_CALLS["lockLivePresetsStatement"]?.().text ?? ""),
    ).toBe(
      "select id from presets where status in ('published','hidden') order by id for update",
    );
  });
});

describe("a visibility change", () => {
  const OK_ROW = {
    changed_count: 1,
    is_present: true,
    session_live: 1,
    audited: 1,
  };

  async function hide(reply: unknown = [OK_ROW]) {
    answerTransactionWith([reply]);
    const result = await newStore().setVisibility({
      session: SESSION,
      presetId: idOf(1),
      status: "hidden",
    });
    return { result, batch: onlyBatch() };
  }

  it("is one transaction of one statement, in READ COMMITTED, and no lone statement", async () => {
    const { batch } = await hide();

    expect(batch.statements).toHaveLength(1);
    expect(batch.options).toEqual({ isolationLevel: "ReadCommitted" });
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("sends the session, the preset, the status, an event id and a detail that names only the preset", async () => {
    const { batch } = await hide();

    const { values } = batch.statements[0] ?? { values: [] };
    expect(values).toContain(SESSION_HASH);
    expect(values).toContain(JSON.stringify(LIFETIMES));
    expect(values).toContain(idOf(1));
    expect(values).toContain("hidden");
    expect(values).toContain(EVENT_ID);
    expect(values).toContain("preset-hidden");
    expect(values).toContain(JSON.stringify({ presetId: idOf(1) }));
  });

  it.each([
    ["changed", { ...OK_ROW }, { kind: "changed" }],
    ["unchanged", { ...OK_ROW, changed_count: 0 }, { kind: "unchanged" }],
    [
      "preset-not-found",
      { ...OK_ROW, changed_count: 0, is_present: false },
      { kind: "preset-not-found" },
    ],
  ])(
    "answers %s from the row the statement returns",
    async (_name, row, expected) => {
      const { result } = await hide([row]);

      expect(result).toEqual(expected);
    },
  );

  it.each([
    ["no row", []],
    ["two rows", [OK_ROW, OK_ROW]],
    ["a count that is not a number", [{ ...OK_ROW, changed_count: "1" }]],
    ["more than one preset changed", [{ ...OK_ROW, changed_count: 2 }]],
    ["no presence flag", [{ ...OK_ROW, is_present: null }]],
  ])("refuses %s as an unexpected answer", async (_name, reply) => {
    answerTransactionWith([reply]);

    const failure = await failureOf(() =>
      newStore().setVisibility({
        session: SESSION,
        presetId: idOf(1),
        status: "hidden",
      }),
    );

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("is never retried after a transient failure: one transaction is sent and the failure is raised", async () => {
    failQueryWith(TRANSIENT_FAILURE());

    const failure = await failureOf(() =>
      newStore().setVisibility({
        session: SESSION,
        presetId: idOf(1),
        status: "hidden",
      }),
    );

    expect(failure.failure).toBe("database");
    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("sends nothing for a request the code refuses", async () => {
    await failureOf(() =>
      newStore().setVisibility({
        session: SESSION,
        presetId: "not-an-id",
        status: "hidden",
      }),
    );
    await failureOf(() =>
      newStore().setVisibility({
        session: { ...SESSION, sessionTokenHash: "nope" },
        presetId: idOf(1),
        status: "hidden",
      }),
    );

    expect(queryDriver.transactions).toHaveLength(0);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("writes an audit entry the domain reads back", async () => {
    const { batch } = await hide();

    const entry = auditEntryOf(batch.statements[0]);

    expect(entry).toMatchObject({ ok: true });
    expect(entry).toMatchObject({ entry: { action: "preset-hidden" } });
  });
});

describe("a move", () => {
  const NEXT = [idOf(3), idOf(1), idOf(2)];
  const LOCK_ROWS = [{ id: idOf(1) }];

  function replies(
    overrides: {
      shift?: Record<string, unknown>;
      settled?: number;
    } = {},
  ) {
    return [
      LOCK_ROWS,
      [
        {
          is_current: true,
          is_move: true,
          shifted_count: 3,
          session_live: 1,
          audited: 1,
          ...overrides.shift,
        },
      ],
      [{ settled_count: overrides.settled ?? 3, settled_all: 1 }],
    ];
  }

  async function moveThird(reply: unknown[] = replies()) {
    answerTransactionWith(reply);
    const result = await newStore().moveTo({
      session: SESSION,
      presetId: idOf(3),
      toPosition: 1,
      expectedOrder: ORDER,
    });
    return { result, batch: onlyBatch() };
  }

  it("is one transaction of the lock, the shift and the settle, in that order, in READ COMMITTED", async () => {
    const { batch } = await moveThird();

    expect(batch.statements).toHaveLength(3);
    expect(batch.options).toEqual({ isolationLevel: "ReadCommitted" });
    const [lock, shift, settle] = batch.statements.map(({ text }) =>
      normalised(text),
    );
    expect(lock).toContain("for update");
    expect(shift).toContain("update presets set sort_position = null");
    expect(settle).toContain(
      "update presets set sort_position = array_position",
    );
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("sends the order the caller saw and the order asked for to the shift, and the same event id to the shift and the settle", async () => {
    const { batch } = await moveThird();

    const [, shift, settle] = batch.statements;
    expect(shift?.values).toContain(EVENT_ID);
    expect(shift?.values).toContainEqual(ORDER);
    expect(shift?.values).toContainEqual(NEXT);
    expect(shift?.values).toContain(
      JSON.stringify({ presetId: idOf(3), from: 3, to: 1 }),
    );
    expect(settle?.values).toContain(EVENT_ID);
    expect(settle?.values).toContainEqual(NEXT);
  });

  it("answers moved with the new order when every listed preset was shifted and then placed", async () => {
    const { result } = await moveThird();

    expect(result).toEqual({ kind: "moved", order: NEXT });
  });

  it("answers order-changed when the compare found another order, and nothing shifted", async () => {
    const { result } = await moveThird(
      replies({ shift: { is_current: false, shifted_count: 0 }, settled: 0 }),
    );

    expect(result).toEqual({ kind: "order-changed" });
  });

  it("answers unchanged when the order is current and the move changes nothing", async () => {
    const { result } = await moveThird(
      replies({ shift: { is_move: false, shifted_count: 0 }, settled: 0 }),
    );

    expect(result).toEqual({ kind: "unchanged" });
  });

  it.each([
    ["fewer presets shifted than listed", { shift: { shifted_count: 2 } }],
    ["fewer presets placed than listed", { settled: 2 }],
    [
      "a shift where the order did not match",
      { shift: { is_current: false, shifted_count: 3 }, settled: 0 },
    ],
    [
      "a placement where nothing was shifted",
      { shift: { is_move: false, shifted_count: 0 }, settled: 3 },
    ],
    ["a flag that is not a boolean", { shift: { is_current: 1 } }],
  ])("refuses %s as an unexpected answer", async (_name, overrides) => {
    answerTransactionWith(replies(overrides));

    const failure = await failureOf(() =>
      newStore().moveTo({
        session: SESSION,
        presetId: idOf(3),
        toPosition: 1,
        expectedOrder: ORDER,
      }),
    );

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("refuses a reply of the wrong length as an unexpected answer", async () => {
    answerTransactionWith(replies().slice(0, 2));

    const failure = await failureOf(() =>
      newStore().moveTo({
        session: SESSION,
        presetId: idOf(3),
        toPosition: 1,
        expectedOrder: ORDER,
      }),
    );

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("is never retried after a transient failure: one transaction is sent and the failure is raised", async () => {
    failQueryWith(TRANSIENT_FAILURE());

    const failure = await failureOf(() =>
      newStore().moveTo({
        session: SESSION,
        presetId: idOf(3),
        toPosition: 1,
        expectedOrder: ORDER,
      }),
    );

    expect(failure.failure).toBe("database");
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("sends nothing for a request the code refuses", async () => {
    await failureOf(() =>
      newStore().moveTo({
        session: SESSION,
        presetId: idOf(9),
        toPosition: 1,
        expectedOrder: ORDER,
      }),
    );

    expect(queryDriver.transactions).toHaveLength(0);
  });

  it("writes an audit entry the domain reads back", async () => {
    const { batch } = await moveThird();

    const entry = auditEntryOf(batch.statements[1]);

    expect(entry).toMatchObject({ ok: true });
    expect(entry).toMatchObject({ entry: { action: "preset-moved" } });
  });
});

describe("what a failure of the database becomes", () => {
  it.each([
    ["22012", "not-recorded"],
    ["42501", "unavailable"],
    ["42P01", "unavailable"],
    ["23505", "database"],
    ["22003", "database"],
  ])(
    "reads SQLSTATE %s as %s, with a built cause and none of the driver's text",
    async (code, kind) => {
      failQueryWith(aDriverError(code));

      const failure = await failureOf(() =>
        newStore().setVisibility({
          session: SESSION,
          presetId: idOf(1),
          status: "hidden",
        }),
      );

      expect(failure.failure).toBe(kind);
      expect(failure.cause).toMatchObject({ code });
      expect(failure.message).not.toContain(SECRET);
      expect(JSON.stringify(failure.cause)).not.toContain(SECRET);
      expect(markersFoundOn(failure)).toEqual([]);
    },
  );
});

describe("the reads", () => {
  const ROW = {
    id: idOf(1),
    shape: "L",
    wall_a_mm: 3200,
    wall_b_mm: 2400,
    wall_c_mm: null,
    height_mm: 2600,
    typed_name: null,
    thumbnail_type: "image/png",
    status: "hidden",
  };

  it("lists live presets, numbering them in the order the statement returned them", async () => {
    answerQueryWith([
      ROW,
      { ...ROW, id: idOf(2), typed_name: "Mea", status: "published" },
    ]);

    const listing = await newStore().listLive();

    expect(listing).toEqual({
      kind: "listed",
      presets: [
        {
          id: idOf(1),
          position: 1,
          status: "hidden",
          shape: "L",
          walls: { aMm: 3200, bMm: 2400 },
          heightMm: 2600,
          thumbnailType: "image/png",
        },
        {
          id: idOf(2),
          position: 2,
          status: "published",
          shape: "L",
          walls: { aMm: 3200, bMm: 2400 },
          heightMm: 2600,
          typedName: "Mea",
          thumbnailType: "image/png",
        },
      ],
    });
  });

  it("answers too-many for one row more than the ceiling", async () => {
    answerQueryWith(
      Array.from({ length: STAFF_PRESET_LIST_CEILING + 1 }, (_n, index) => ({
        ...ROW,
        id: idOf(index),
      })),
    );

    expect(await newStore().listLive()).toEqual({ kind: "too-many" });
  });

  it("retries a plain read after a transient failure, as the other stores' reads are", async () => {
    failQueryWith(TRANSIENT_FAILURE());
    answerQueryWith([ROW]);

    const listing = await newStore().listLive();

    expect(listing.kind).toBe("listed");
    expect(queryDriver.statements).toHaveLength(2);
  });

  it.each([
    ["a status outside the two", { ...ROW, status: "deleted" }],
    ["a shape outside the list", { ...ROW, shape: "round" }],
    ["a wall that is not a number", { ...ROW, wall_a_mm: "3200" }],
    ["a name that is not text", { ...ROW, typed_name: 7 }],
  ])("refuses a row with %s as an unexpected answer", async (_name, row) => {
    answerQueryWith([row]);

    const failure = await failureOf(() => newStore().listLive());

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("answers the image of a live preset from its hex, and none for a row that is not there", async () => {
    answerQueryWith([{ thumbnail_hex: "010203", thumbnail_type: "image/png" }]);
    answerQueryWith([]);

    const found = await newStore().loadImage(idOf(1));
    const none = await newStore().loadImage(idOf(2));

    expect(found).toMatchObject({ kind: "found", type: "image/png" });
    if (found.kind === "found") expect([...found.bytes]).toEqual([1, 2, 3]);
    expect(none).toEqual({ kind: "none" });
  });

  it("sends nothing for a malformed image id", async () => {
    expect(await newStore().loadImage("../x")).toEqual({ kind: "none" });
    expect(queryDriver.statements).toHaveLength(0);
  });

  it.each([
    [
      "hex that is not even",
      [{ thumbnail_hex: "012", thumbnail_type: "image/png" }],
    ],
    [
      "a type outside the list",
      [{ thumbnail_hex: "01", thumbnail_type: "image/gif" }],
    ],
    [
      "two rows",
      [
        { thumbnail_hex: "01", thumbnail_type: "image/png" },
        { thumbnail_hex: "02", thumbnail_type: "image/png" },
      ],
    ],
  ])("refuses an image reply with %s", async (_name, reply) => {
    answerQueryWith(reply);

    const failure = await failureOf(() => newStore().loadImage(idOf(1)));

    expect(failure.failure).toBe("unexpected-answer");
  });
});

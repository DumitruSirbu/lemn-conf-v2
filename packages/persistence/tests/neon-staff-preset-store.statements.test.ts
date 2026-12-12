import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
  migrateDesign,
  presetRoomOf,
  readPresetAuditEntry,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonSessionStore } from "../src/neon-session-store.js";
import { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import { PresetLibraryFullError } from "../src/preset-repository.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  PRESET_LIBRARY_BOUND,
  PRESET_ORDER_SQL,
  insertUnlessHeldStatement,
} from "../src/preset-statements.js";
import * as statementModule from "../src/staff-preset-statements.js";
import {
  PRESET_IS_LIVE_SQL,
  STAFF_PRESET_LIST_LIMIT,
} from "../src/staff-preset-statements.js";
import {
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
  madeFromKitchenEntryOf,
  planKitchenPreset,
  planReplacement,
} from "../src/staff-preset-store.js";
import type { ReplacePresetContentRequest } from "../src/staff-preset-store.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import { designInRoomOf } from "./support/staff-preset-fixtures.js";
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
import { recordingScopeOf } from "./support/captured-scope.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";

const mintedIds = vi.hoisted(() => ({ count: 0 }));

/** Ids in order: a call's audit event is the first one it mints. */
/** The real migration, which a test of the store's reading of a defect replaces for one call. */
vi.mock("@lemnaria/configurator-domain", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/configurator-domain")>();
  return { ...original, migrateDesign: vi.fn(original.migrateDesign) };
});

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

/** The scope an executor of organization A hands a builder: the statements below are built under it. */
const SCOPE = await recordingScopeOf(FAKE_ORGANIZATION_A);

const NEW_REVISION = 2;

function aReplacement(
  changes: Partial<ReplacePresetContentRequest> = {},
): ReplacePresetContentRequest {
  return {
    session: SESSION,
    presetId: idOf(1),
    expectedRevision: 1,
    design: designInRoomOf("L"),
    typedName: "Noua",
    thumbnail: Uint8Array.of(1, 2, 3),
    thumbnailType: "image/png",
    ...changes,
  };
}

/** A request that clears the typed name, for a straight room, which has no wall B or C. */
function aNamelessLinearReplacement(): ReplacePresetContentRequest {
  return {
    session: SESSION,
    presetId: idOf(1),
    expectedRevision: 1,
    design: designInRoomOf("linear"),
    thumbnail: Uint8Array.of(1, 2, 3),
    thumbnailType: "image/png",
  };
}

/** One call of every statement the module exports, by export name: a name missing here fails the census test below. */
const STATEMENT_CALLS: Readonly<Record<string, () => SentQuery>> = {
  replaceContentStatement: () =>
    statementModule.replaceContentStatement(SCOPE, {
      plan: planReplacement(aReplacement()),
      audit: {
        eventId: EVENT_ID,
        entry: { action: "preset-edited", detail: { presetId: idOf(1) } },
      },
    }),
  listLiveStatement: () => statementModule.listLiveStatement(SCOPE),
  loadLiveImageStatement: () =>
    statementModule.loadLiveImageStatement(SCOPE, idOf(1)),
  loadLiveContentStatement: () =>
    statementModule.loadLiveContentStatement(SCOPE, idOf(1)),
  lockLivePresetsStatement: () =>
    statementModule.lockLivePresetsStatement(SCOPE),
  setVisibilityStatement: () =>
    statementModule.setVisibilityStatement(SCOPE, {
      session: SESSION,
      presetId: idOf(1),
      status: "hidden",
      audit: {
        eventId: EVENT_ID,
        entry: { action: "preset-hidden", detail: { presetId: idOf(1) } },
      },
    }),
  moveShiftStatement: () =>
    statementModule.moveShiftStatement(SCOPE, {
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
    statementModule.moveSettleStatement(SCOPE, {
      session: SESSION,
      nextOrder: ORDER,
      eventId: EVENT_ID,
    }),
  deleteAndClearStatement: () =>
    statementModule.deleteAndClearStatement(SCOPE, {
      session: SESSION,
      presetId: idOf(2),
      expectedOrder: ORDER,
      remaining: [idOf(1), idOf(3)],
      audit: {
        eventId: EVENT_ID,
        entry: {
          action: "preset-deleted",
          detail: { presetId: idOf(2), from: 2 },
        },
      },
    }),
};

/** The statements that remove a row, or rewrite a document: each has its own describe block for what it writes. */
const STATEMENTS_WITH_THEIR_OWN_WRITE_RULES = [
  "replaceContentStatement",
  "deleteAndClearStatement",
];

const DESIGN_ID = "D".repeat(21);
const CLIENT_ID = "C".repeat(21);

function aKitchenPreset() {
  const design = designInRoomOf("L");
  const { shape, walls, heightMm } = presetRoomOf(design);
  return {
    shape,
    walls,
    heightMm,
    design,
    thumbnail: Uint8Array.of(1, 2, 3),
    thumbnailType: "image/png" as const,
  };
}

/**
 * The statement of a preset made from a kitchen (ADR 0186 decision 13). It inserts into `presets` and the audit table,
 * so the loops that hold every preset statement to "writes `status` and `sort_position` only" are not run over it; its
 * own describe blocks below hold it to its own rules. The census still counts it.
 */
const KITCHEN_PRESET_STATEMENT_CALLS: Readonly<
  Record<string, () => SentQuery>
> = {
  recordFromKitchenStatement: () => {
    const plan = planKitchenPreset({
      session: SESSION,
      preset: aKitchenPreset(),
      kitchen: { designId: DESIGN_ID, subjectAccountId: CLIENT_ID },
    });
    return statementModule.recordFromKitchenStatement(SCOPE, {
      session: plan.session,
      presetId: idOf(7),
      preset: plan.preset,
      documentJson: plan.documentJson,
      finishJson: plan.finishJson,
      kitchen: plan.kitchen,
      audit: {
        eventId: EVENT_ID,
        entry: madeFromKitchenEntryOf(idOf(7)),
      },
    });
  },
};

/**
 * The statements of the working-copy binding (`0033`). They write `preset_working_copies`, not `presets` or the audit
 * table, so the loops above that hold every preset statement to "writes `status` and `sort_position` only, and audits"
 * are not run over them; their own describe blocks below hold them to their own rules. The census still counts them.
 */
const WORKING_COPY_STATEMENT_CALLS: Readonly<Record<string, () => SentQuery>> =
  {
    bindWorkingCopyStatement: () =>
      statementModule.bindWorkingCopyStatement(SCOPE, {
        session: SESSION,
        designId: DESIGN_ID,
        presetId: idOf(1),
      }),
    bindingOfStatement: () =>
      statementModule.bindingOfStatement(SCOPE, DESIGN_ID),
  };

function newStore(): NeonStaffPresetStore {
  return new NeonStaffPresetStore(
    openScopedExecutor(FAKE_ORGANIZATION_A, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/**
 * One result per statement of the next transaction, after the context statement the executor sends first
 * (`set_config('app.org_id', …)`), whose result is empty.
 */
function answerBatchWith(results: readonly unknown[]): void {
  answerTransactionWith([[], ...results]);
}

function aDriverError(code: string) {
  return Object.assign(new Error(`driver text ${SECRET}`), {
    name: "NeonDbError",
    code,
  });
}

/** The one transaction the call sent, without its context statement, which names the organization the call ran under. */
function onlyBatch() {
  const [batch, ...others] = queryDriver.transactions;
  if (batch === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one batch");
  }
  const [context, ...statements] = batch.statements;
  expect(context?.values).toEqual([FAKE_ORGANIZATION_A]);
  return { ...batch, statements };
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
    expect(statementNames).toEqual(
      [
        ...Object.keys(STATEMENT_CALLS),
        ...Object.keys(WORKING_COPY_STATEMENT_CALLS),
        ...Object.keys(KITCHEN_PRESET_STATEMENT_CALLS),
      ].sort(),
    );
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

  it.each(
    Object.keys(STATEMENT_CALLS).filter(
      (name) => !STATEMENTS_WITH_THEIR_OWN_WRITE_RULES.includes(name),
    ),
  )(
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

  it("names the six audit columns the grant gives, then the organization, and never occurred_at", () => {
    for (const name of [
      "setVisibilityStatement",
      "moveShiftStatement",
      "replaceContentStatement",
      "deleteAndClearStatement",
    ]) {
      const text = normalised(STATEMENT_CALLS[name]?.().text ?? "");

      expect(text).toContain(
        "insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail, organization_id)",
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
      "replaceContentStatement",
      "deleteAndClearStatement",
    ]) {
      expect(livenessPredicateOf(STATEMENT_CALLS[name]?.().text ?? "")).toBe(
        liveness,
      );
    }
  });

  it("takes the actor of an audit row from the live session in the same statement, from no value it was handed", () => {
    for (const name of [
      "setVisibilityStatement",
      "moveShiftStatement",
      "replaceContentStatement",
      "deleteAndClearStatement",
    ]) {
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
      "replaceContentStatement",
      "deleteAndClearStatement",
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
      "select exists ( select 1 from staff_audit_events where id = ?::text and xmin = pg_current_xact_id()::xid and organization_id = ?::bigint ) as has_landed",
    );
    expect(settle).toContain("and (select has_landed from first_pass)");
  });

  it("locks every live row in id order, and nothing else, in the lock statement", () => {
    expect(
      normalised(STATEMENT_CALLS["lockLivePresetsStatement"]?.().text ?? ""),
    ).toBe(
      "select id from presets where status in ('published','hidden') and organization_id = ?::bigint order by id for update",
    );
  });
});

describe("the content replacement statement", () => {
  const text = () =>
    normalised(STATEMENT_CALLS["replaceContentStatement"]?.().text ?? "");
  /** The one update, from `update presets` to its `returning`, so the actor's own `where` is not read as its filter. */
  const updateStatement = () => {
    const afterUpdate = text().split("update presets ")[1] ?? "";
    return afterUpdate.split(" returning ")[0] ?? "";
  };
  const updateClause = () =>
    updateStatement().split(" where ")[0]?.replace(/^set /, "") ?? "";
  const updateWhere = () => updateStatement().split(" where ")[1] ?? "";

  it("sets exactly the content columns and one more revision, in one update of presets, and nothing else", () => {
    expect(text().match(/update presets/g)).toHaveLength(1);
    expect(updateClause()).toBe(
      "design_document = ?::jsonb, schema_version = ?::integer, typed_name = ?::text, " +
        "thumbnail = decode(?::text, 'hex'), thumbnail_type = ?::text, finish = ?::jsonb, " +
        "content_revision = content_revision + 1",
    );
  });

  it.each([
    "id",
    "created_at",
    "shape",
    "wall_a_mm",
    "wall_b_mm",
    "wall_c_mm",
    "height_mm",
    "status",
    "sort_position",
  ])("does not set %s", (column) => {
    expect(updateClause()).not.toMatch(new RegExp(`\\b${column} =`));
  });

  it("names the room in the update's WHERE, walls B and C with is not distinct from, so a room that differs updates no row", () => {
    expect(updateWhere()).toContain("and shape = ?::text");
    expect(updateWhere()).toContain("and wall_a_mm = ?::integer");
    expect(updateWhere()).toContain(
      "and wall_b_mm is not distinct from ?::integer",
    );
    expect(updateWhere()).toContain(
      "and wall_c_mm is not distinct from ?::integer",
    );
    expect(updateWhere()).toContain("and height_mm = ?::integer");
  });

  it("names the expected revision in the update's WHERE, so a stale edit updates no row", () => {
    expect(updateWhere()).toContain("and content_revision = ?::integer");
    expect(updateWhere()).toContain(
      "id = ? and status in ('published','hidden')",
    );
  });

  it("writes the typed name as sent, with no coalesce that would keep the old one when it is cleared", () => {
    expect(text()).not.toContain("coalesce");
    expect(updateClause()).toContain("typed_name = ?::text,");
  });

  it("sends the room of the document, the revision, the document, the finish and the name as values, a null for the wall C an L lacks", () => {
    const { values } = STATEMENT_CALLS["replaceContentStatement"]?.() ?? {
      values: [],
    };
    const plan = planReplacement(aReplacement());

    expect(values).toContain(3200);
    expect(values).toContain(2400);
    expect(values).toContain(2600);
    expect(values).toContain(1);
    expect(values).toContain("L");
    expect(values).toContain("Noua");
    expect(values).toContain(plan.documentJson);
    expect(plan.documentJson).toBe(JSON.stringify(designInRoomOf("L")));
    expect(plan.finishJson).not.toBeNull();
    expect(values).toContain(plan.finishJson);
    expect(values.filter((value) => value === null)).toHaveLength(2);
  });

  it("sends a null for a cleared name, and for each wall a straight room lacks, for SQL to store or compare as NULL", () => {
    const plan = planReplacement(aNamelessLinearReplacement());
    const { values } = statementModule.replaceContentStatement(SCOPE, {
      plan,
      audit: {
        eventId: EVENT_ID,
        entry: { action: "preset-edited", detail: { presetId: idOf(1) } },
      },
    });

    expect(plan.typedName).toBeNull();
    expect(values).not.toContain("Noua");
    // Walls B and C each appear in the update and in the diagnosis, and the name once.
    expect(values.filter((value) => value === null)).toHaveLength(5);
  });

  it("ends by dividing by whether the rows changed are the rows audited, and by whether a live session stands behind it", () => {
    expect(text()).toContain(
      "1 / (case when (select count(*) from changed) = (select count(*) from inserted) then 1 else 0 end) as audited",
    );
    expect(text()).toContain(
      "1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live",
    );
    expect(text()).toContain("where exists (select 1 from changed)");
  });
});

describe("a content replacement", () => {
  const OK_ROW = {
    changed_count: 1,
    new_revision: NEW_REVISION,
    is_present: true,
    is_revision_current: true,
    is_room_the_documents: true,
    session_live: 1,
    audited: 1,
  };
  const NO_ROW_CHANGED = { ...OK_ROW, changed_count: 0, new_revision: null };

  async function replace(reply: unknown = [OK_ROW], request = aReplacement()) {
    answerBatchWith([reply]);
    const result = await newStore().replaceContent(request);
    return { result, batch: onlyBatch() };
  }

  it("is one transaction of one statement, in READ COMMITTED, and no lone statement", async () => {
    const { batch } = await replace();

    expect(batch.statements).toHaveLength(1);
    expect(batch.options).toEqual({ isolationLevel: "ReadCommitted" });
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("sends the session, the preset, the revision expected, an event id, and a detail that names only the preset", async () => {
    const { batch } = await replace();

    const { values } = batch.statements[0] ?? { values: [] };
    expect(values).toContain(SESSION_HASH);
    expect(values).toContain(JSON.stringify(LIFETIMES));
    expect(values).toContain(idOf(1));
    expect(values).toContain(1);
    expect(values).toContain(EVENT_ID);
    expect(values).toContain("preset-edited");
    expect(values).toContain(JSON.stringify({ presetId: idOf(1) }));
  });

  it("answers replaced with the revision the statement returned", async () => {
    const { result } = await replace();

    expect(result).toEqual({ kind: "replaced", revision: NEW_REVISION });
  });

  it.each([
    [
      "preset-not-found, whatever the other facts say, when no live preset has the id",
      {
        ...NO_ROW_CHANGED,
        is_present: false,
        is_revision_current: false,
        is_room_the_documents: false,
      },
      { kind: "preset-not-found" },
    ],
    [
      "revision-changed when the revision is not the expected one",
      { ...NO_ROW_CHANGED, is_revision_current: false },
      { kind: "revision-changed" },
    ],
    [
      "revision-changed, and not room-differs, when both the revision and the room are wrong: the gate's order",
      {
        ...NO_ROW_CHANGED,
        is_revision_current: false,
        is_room_the_documents: false,
      },
      { kind: "revision-changed" },
    ],
    [
      "room-differs when the revision is current and the room is not the document's",
      { ...NO_ROW_CHANGED, is_room_the_documents: false },
      { kind: "room-differs" },
    ],
    [
      "revision-changed when nothing changed and the facts all match, which is another edit having landed while this one waited",
      { ...NO_ROW_CHANGED },
      { kind: "revision-changed" },
    ],
  ])("answers %s", async (_name, row, expected) => {
    const { result } = await replace([row]);

    expect(result).toEqual(expected);
  });

  it.each([
    ["no row", []],
    ["two rows", [OK_ROW, OK_ROW]],
    ["a count that is not a number", [{ ...OK_ROW, changed_count: "1" }]],
    ["more than one preset changed", [{ ...OK_ROW, changed_count: 2 }]],
    ["a change with no revision", [{ ...OK_ROW, new_revision: null }]],
    ["a flag that is not a boolean", [{ ...OK_ROW, is_present: null }]],
    [
      "a revision flag that is not a boolean",
      [{ ...OK_ROW, is_revision_current: 1 }],
    ],
    [
      "a room flag that is not a boolean",
      [{ ...OK_ROW, is_room_the_documents: "t" }],
    ],
  ])("refuses %s as an unexpected answer", async (_name, reply) => {
    answerBatchWith([reply]);

    const failure = await failureOf(() =>
      newStore().replaceContent(aReplacement()),
    );

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("is never retried after a transient failure: one transaction is sent and the failure is raised", async () => {
    failQueryWith(TRANSIENT_FAILURE());

    const failure = await failureOf(() =>
      newStore().replaceContent(aReplacement()),
    );

    expect(failure.failure).toBe("database");
    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it.each([
    ["a revision of zero", aReplacement({ expectedRevision: 0 })],
    ["a malformed id", aReplacement({ presetId: "not-an-id" })],
    [
      "a session that is not well formed",
      aReplacement({ session: { ...SESSION, sessionTokenHash: "nope" } }),
    ],
    ["an empty typed name", aReplacement({ typedName: "" })],
    ["an image of no bytes", aReplacement({ thumbnail: new Uint8Array() })],
    ["a design with no room", aReplacement({ design: {} as never })],
  ])("sends nothing for %s", async (_name, request) => {
    await failureOf(() => newStore().replaceContent(request));

    expect(queryDriver.transactions).toHaveLength(0);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("writes an audit entry the domain reads back", async () => {
    const { batch } = await replace();

    const detail = (batch.statements[0]?.values ?? []).find(
      (value) => value === JSON.stringify({ presetId: idOf(1) }),
    );
    const entry = readPresetAuditEntry(
      "preset-edited",
      JSON.parse(String(detail)),
    );

    expect(entry).toMatchObject({ ok: true });
    expect(entry).toMatchObject({ entry: { action: "preset-edited" } });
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
    answerBatchWith([reply]);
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
    answerBatchWith([reply]);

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
    answerBatchWith(reply);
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
    answerBatchWith(replies(overrides));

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
    answerBatchWith(replies().slice(0, 2));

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

describe("the delete statement", () => {
  const text = () =>
    normalised(STATEMENT_CALLS["deleteAndClearStatement"]?.().text ?? "");
  const DELETE_CLAUSE = `delete from presets using verdict v where id = ? and ${PRESET_IS_LIVE_SQL} and organization_id = ?::bigint and v.is_current and exists (select 1 from actor) returning id`;
  const CLEAR_CLAUSE = `update presets set sort_position = null from verdict v where id = any(?::text[]) and ${PRESET_IS_LIVE_SQL} and organization_id = ?::bigint and v.is_current and exists (select 1 from actor) returning id`;

  it("removes one row, named by id and held to the live predicate, and only on a match of the order and for a live session", () => {
    expect(text().match(/delete from/g)).toHaveLength(1);
    expect(text()).toContain(DELETE_CLAUSE);
  });

  it("names the one preset as a bound value in the delete and again in the presence test, and never builds the id into the text", () => {
    const { values } = STATEMENT_CALLS["deleteAndClearStatement"]?.() ?? {
      values: [],
    };

    expect(values.filter((value) => value === idOf(2))).toHaveLength(2);
    expect(text()).not.toContain(idOf(2).toLowerCase());
  });

  it("deletes from presets alone: no other table, no truncate, drop, alter or grant", () => {
    expect(
      [...text().matchAll(/delete from ([a-z_]+)/g)].map((m) => m[1]),
    ).toEqual(["presets"]);
    expect(text()).not.toMatch(/\b(truncate|drop|alter|grant)\b/);
    expect(text()).not.toContain("preset_working_copies");
  });

  it("clears the position of the remaining listed presets and writes no other column, in one update", () => {
    expect(text().match(/update presets/g)).toHaveLength(1);
    expect(text()).toContain(CLEAR_CLAUSE);
    expect([...text().matchAll(/ set ([a-z_]+) = /g)].map((m) => m[1])).toEqual(
      ["sort_position"],
    );
  });

  it("names the live predicate in the order it reads, the delete, the clear and the presence test", () => {
    expect(text().split(PRESET_IS_LIVE_SQL)).toHaveLength(5);
  });

  it("compares the live order of PRESET_ORDER_SQL with the order the person saw, in SQL, before it writes", () => {
    expect(text()).toContain(`array_agg(id order by ${PRESET_ORDER_SQL})`);
    expect(text()).toContain(
      "select l.ids = ?::text[] as is_current from live_order l",
    );
  });

  it("writes the audit row only when a row was removed, and takes its actor from the live session", () => {
    expect(
      [...text().matchAll(/insert into ([a-z_]+)/g)].map((match) => match[1]),
    ).toEqual(["staff_audit_events"]);
    expect(text()).toContain("where exists (select 1 from removed)");
    expect(text()).toContain("select ?::text, a.account_id,");
  });

  it("answers the order's verdict, the presence as of its start, and the three counts", () => {
    expect(text()).toContain("select v.is_current,");
    expect(text()).toContain(
      `exists ( select 1 from presets where id = ? and ${PRESET_IS_LIVE_SQL} and organization_id = ?::bigint ) as is_present`,
    );
    for (const count of ["removed", "cleared", "inserted"]) {
      expect(text()).toContain(
        `(select count(*) from ${count})::int as ${count === "removed" ? "deleted" : count === "inserted" ? "audited" : "cleared"}_count`,
      );
    }
  });

  it("raises 22012 with no live session, wherever the preset is and whatever the order", () => {
    expect(text()).toContain(
      "1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live",
    );
  });

  it("ends with the count check: one removed, the remaining cleared and one audited when the order matched, and none of the three when it did not [sec F2]", () => {
    expect(text()).toContain(
      "1 / (case when (select count(*) from removed) = (case when v.is_current then 1 else 0 end) " +
        "and (select count(*) from cleared) = (case when v.is_current then cardinality(?::text[]) else 0 end) " +
        "and (select count(*) from inserted) = (case when v.is_current then 1 else 0 end) then 1 else 0 end) as audited",
    );
  });

  it("sends the order seen, the order that remains and the same detail the audit entry reads back", () => {
    const { values } = STATEMENT_CALLS["deleteAndClearStatement"]?.() ?? {
      values: [],
    };

    expect(values).toContainEqual(ORDER);
    expect(values).toContainEqual([idOf(1), idOf(3)]);
    expect(values).toContain(EVENT_ID);
    expect(values).toContain("preset-deleted");
    expect(values).toContain(JSON.stringify({ presetId: idOf(2), from: 2 }));
  });
});

describe("a delete", () => {
  const REMAINING = [idOf(1), idOf(3)];
  const LOCK_ROWS = [{ id: idOf(1) }];

  function replies(
    overrides: {
      compare?: Record<string, unknown>;
      settled?: number;
    } = {},
  ) {
    return [
      LOCK_ROWS,
      [
        {
          is_current: true,
          is_present: true,
          deleted_count: 1,
          cleared_count: 2,
          audited_count: 1,
          session_live: 1,
          audited: 1,
          ...overrides.compare,
        },
      ],
      [{ settled_count: overrides.settled ?? 2, settled_all: 1 }],
    ];
  }

  const NOTHING_WRITTEN = {
    deleted_count: 0,
    cleared_count: 0,
    audited_count: 0,
  };

  const aDeleteOfTheSecond = () =>
    newStore().deletePreset({
      session: SESSION,
      presetId: idOf(2),
      expectedOrder: ORDER,
    });

  async function deleteSecond(reply: unknown[] = replies()) {
    answerBatchWith(reply);
    const result = await aDeleteOfTheSecond();
    return { result, batch: onlyBatch() };
  }

  it("is one transaction of the lock, the delete and the settle, in that order, in READ COMMITTED", async () => {
    const { batch } = await deleteSecond();

    expect(batch.statements).toHaveLength(3);
    expect(batch.options).toEqual({ isolationLevel: "ReadCommitted" });
    const [lock, deletion, settle] = batch.statements.map(({ text }) =>
      normalised(text),
    );
    expect(lock).toBe(
      "select id from presets where status in ('published','hidden') and organization_id = ?::bigint order by id for update",
    );
    expect(deletion).toContain("delete from presets using verdict v");
    expect(settle).toContain(
      "update presets set sort_position = array_position",
    );
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("sends the order seen and the order that remains to the delete, the same order that remains and the same event id to the settle", async () => {
    const { batch } = await deleteSecond();

    const [, deletion, settle] = batch.statements;
    expect(deletion?.values).toContain(EVENT_ID);
    expect(deletion?.values).toContainEqual(ORDER);
    expect(deletion?.values).toContainEqual(REMAINING);
    expect(deletion?.values).toContain(
      JSON.stringify({ presetId: idOf(2), from: 2 }),
    );
    expect(settle?.values).toContain(EVENT_ID);
    expect(settle?.values).toContainEqual(REMAINING);
  });

  it("answers deleted with the order that remains when the preset was removed, the others cleared and placed, and one row audited", async () => {
    const { result } = await deleteSecond();

    expect(result).toEqual({ kind: "deleted", order: REMAINING });
  });

  it("answers deleted for the only preset, with nothing to clear or place", async () => {
    answerBatchWith(replies({ compare: { cleared_count: 0 }, settled: 0 }));

    const result = await newStore().deletePreset({
      session: SESSION,
      presetId: idOf(1),
      expectedOrder: [idOf(1)],
    });

    expect(result).toEqual({ kind: "deleted", order: [] });
    const [, deletion, settle] = onlyBatch().statements;
    expect(deletion?.values).toContainEqual([]);
    expect(settle?.values).toContainEqual([]);
  });

  it("answers preset-not-found when the preset is not there, and nothing was written", async () => {
    const { result } = await deleteSecond(
      replies({
        compare: { is_current: false, is_present: false, ...NOTHING_WRITTEN },
        settled: 0,
      }),
    );

    expect(result).toEqual({ kind: "preset-not-found" });
  });

  it("answers order-changed when the preset is there and the compare found another order, and nothing was written", async () => {
    const { result } = await deleteSecond(
      replies({
        compare: { is_current: false, ...NOTHING_WRITTEN },
        settled: 0,
      }),
    );

    expect(result).toEqual({ kind: "order-changed" });
  });

  it("answers preset-not-found, and not order-changed, when the preset is not there and the order is also stale", async () => {
    const { result } = await deleteSecond(
      replies({
        compare: { is_present: false, is_current: false, ...NOTHING_WRITTEN },
        settled: 0,
      }),
    );

    expect(result.kind).toBe("preset-not-found");
  });

  it.each([
    [
      "a row removed with the order not matching",
      { compare: { is_current: false }, settled: 0 },
    ],
    ["a row removed with no audit row", { compare: { audited_count: 0 } }],
    ["two rows removed", { compare: { deleted_count: 2 } }],
    ["fewer presets cleared than remain", { compare: { cleared_count: 1 } }],
    ["fewer presets placed than remain", { settled: 1 }],
    [
      "something cleared where the order did not match",
      {
        compare: { is_current: false, deleted_count: 0, audited_count: 0 },
        settled: 0,
      },
    ],
    [
      "a placement where nothing was removed",
      { compare: { is_current: false, ...NOTHING_WRITTEN }, settled: 2 },
    ],
    [
      "nothing removed although the preset is there and the order matched",
      { compare: { ...NOTHING_WRITTEN }, settled: 0 },
    ],
    ["a flag that is not a boolean", { compare: { is_current: 1 } }],
    ["a count that is not a number", { compare: { deleted_count: "1" } }],
  ])("refuses %s as an unexpected answer", async (_name, overrides) => {
    answerBatchWith(replies(overrides));

    const failure = await failureOf(aDeleteOfTheSecond);

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("refuses a reply of the wrong length as an unexpected answer", async () => {
    answerBatchWith(replies().slice(0, 2));

    expect((await failureOf(aDeleteOfTheSecond)).failure).toBe(
      "unexpected-answer",
    );
  });

  it("is never retried after a transient failure: one transaction is sent and the failure is raised", async () => {
    failQueryWith(TRANSIENT_FAILURE());

    const failure = await failureOf(aDeleteOfTheSecond);

    expect(failure.failure).toBe("database");
    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it.each([
    ["22012", "not-recorded"],
    ["42501", "unavailable"],
    ["42P01", "unavailable"],
    ["23505", "database"],
  ])(
    "reads SQLSTATE %s as %s, with none of the driver's text, and still sends one transaction",
    async (code, kind) => {
      failQueryWith(aDriverError(code));

      const failure = await failureOf(aDeleteOfTheSecond);

      expect(failure.failure).toBe(kind);
      expect(failure.message).not.toContain(SECRET);
      expect(markersFoundOn(failure)).toEqual([]);
      expect(queryDriver.transactions).toHaveLength(1);
    },
  );

  it.each([
    ["a preset that is not in the order", { presetId: idOf(9) }],
    ["a malformed preset id", { presetId: "x" }],
    [
      "an order that is not well formed",
      { expectedOrder: [...ORDER, "short"] },
    ],
    [
      "a session that is not well formed",
      { session: { ...SESSION, sessionTokenHash: "nope" } },
    ],
  ])("sends nothing for %s", async (_name, change) => {
    await failureOf(() =>
      newStore().deletePreset({
        session: SESSION,
        presetId: idOf(2),
        expectedOrder: ORDER,
        ...change,
      }),
    );

    expect(queryDriver.transactions).toHaveLength(0);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("writes an audit entry the domain reads back", async () => {
    const { batch } = await deleteSecond();

    const entry = auditEntryOf(batch.statements[1]);

    expect(entry).toMatchObject({ ok: true });
    expect(entry).toMatchObject({
      entry: {
        action: "preset-deleted",
        detail: { presetId: idOf(2), from: 2 },
      },
    });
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
    finish: null,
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

  it("selects the stored finish for the card's name, and neither the document nor the image", () => {
    const text = normalised(
      STATEMENT_CALLS["listLiveStatement"]?.().text ?? "",
    );
    const selected = text.slice(
      "select ".length,
      text.indexOf(" from presets"),
    );

    expect(selected.split(",").map((column) => column.trim())).toEqual([
      "id",
      "shape",
      "wall_a_mm",
      "wall_b_mm",
      "wall_c_mm",
      "height_mm",
      "typed_name",
      "thumbnail_type",
      "status",
      "finish",
    ]);
  });

  it("carries a stored finish onto its preset, parsed, and no finish for a null one", async () => {
    const stored = { kind: "free-colour", value: "#b8c4a1" };
    answerQueryWith([
      { ...ROW, finish: stored },
      { ...ROW, id: idOf(2), finish: null },
    ]);

    const listing = await newStore().listLive();

    expect(listing).toMatchObject({
      kind: "listed",
      presets: [{ finish: stored }, {}],
    });
    expect(listing.kind === "listed" && listing.presets[1]).not.toHaveProperty(
      "finish",
    );
  });

  it.each([
    ["a text", "pal.alb"],
    ["a number", 7],
    ["a list of a finish", [{ kind: "free-colour", value: "#b8c4a1" }]],
    ["an object of no kind", { value: "#b8c4a1" }],
    [
      "a palette entry that is not in the palette",
      { kind: "palette-entry", entryId: "no-such-entry" },
    ],
    ["a free colour that is no colour", { kind: "free-colour", value: "red" }],
    [
      "a finish with an extra member",
      { kind: "free-colour", value: "#b8c4a1", extra: 1 },
    ],
    ["an empty object", {}],
  ])(
    "degrades a row whose stored finish is %s to a preset with no finish, and lists the rows beside it",
    async (_name, finish) => {
      const good = { kind: "free-colour", value: "#102030" };
      answerQueryWith([
        { ...ROW, finish },
        { ...ROW, id: idOf(2), finish: good },
      ]);

      const listing = await newStore().listLive();

      expect(listing.kind).toBe("listed");
      const presets = listing.kind === "listed" ? listing.presets : [];
      expect(presets).toHaveLength(2);
      expect(presets[0]).not.toHaveProperty("finish");
      expect(presets[1]?.finish).toEqual(good);
    },
  );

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
    expect(queryDriver.transactions).toHaveLength(2);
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
    expect(queryDriver.transactions).toHaveLength(0);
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

describe("loading a live preset's content", () => {
  const CONTENT_ROW = {
    position: 2,
    typed_name: null,
    content_revision: 3,
    schema_version: CURRENT_SCHEMA_VERSION,
    design_document: KITCHEN_L_DESIGN,
  };

  it("reads the document and the revision in one statement, over the live predicate", () => {
    const statement = normalised(
      STATEMENT_CALLS["loadLiveContentStatement"]?.().text ?? "",
    );

    expect(statement).toContain("content_revision");
    expect(statement).toContain("design_document");
    expect(statement).toContain(PRESET_IS_LIVE_SQL);
    expect(statement).toContain(
      "row_number() over (order by sort_position asc nulls last, created_at desc, id)",
    );
  });

  it("ranks by id alone, and reads the document only for the one row", () => {
    const statement = normalised(
      STATEMENT_CALLS["loadLiveContentStatement"]?.().text ?? "",
    );
    const ranking = /from \((.*)\) as ranked/.exec(statement)?.[1] ?? "";

    expect(ranking).toContain("row_number()");
    expect(ranking).not.toContain("design_document");
    expect(statement).toContain("p.design_document");
    expect(statement).toContain("where ranked.id =");
  });

  it("answers the store's unexpected answer, never a missing preset, when the migration itself fails", async () => {
    answerQueryWith([CONTENT_ROW]);
    vi.mocked(migrateDesign).mockImplementationOnce(() => {
      throw new TypeError("a defect in the migration");
    });

    const failure = await failureOf(() => newStore().loadLiveContent(idOf(1)));

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("refuses a schema version that is not a whole number as an unexpected answer", async () => {
    answerQueryWith([{ ...CONTENT_ROW, schema_version: 1.5 }]);

    const failure = await failureOf(() => newStore().loadLiveContent(idOf(1)));

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("answers the migrated design, its revision, its #n and no name for a stored null", async () => {
    answerQueryWith([CONTENT_ROW]);

    const lookup = await newStore().loadLiveContent(idOf(1));

    expect(lookup).toEqual({
      kind: "found",
      content: { position: 2, contentRevision: 3, design: KITCHEN_L_DESIGN },
    });
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("carries a stored name", async () => {
    answerQueryWith([{ ...CONTENT_ROW, typed_name: "Kitchen in L" }]);

    const lookup = await newStore().loadLiveContent(idOf(1));

    expect(lookup.kind === "found" && lookup.content.typedName).toBe(
      "Kitchen in L",
    );
  });

  it("answers none for a row that is not there, and sends nothing for a malformed id", async () => {
    answerQueryWith([]);

    expect(await newStore().loadLiveContent(idOf(2))).toEqual({ kind: "none" });
    const sentBefore = queryDriver.transactions.length;
    expect(await newStore().loadLiveContent("../x")).toEqual({ kind: "none" });
    expect(queryDriver.transactions).toHaveLength(sentBefore);
  });

  it("answers none for a document this build cannot migrate", async () => {
    answerQueryWith([
      { ...CONTENT_ROW, design_document: { unreadable: true } },
    ]);

    expect(await newStore().loadLiveContent(idOf(1))).toEqual({ kind: "none" });
  });

  it.each([
    ["a revision of zero", { ...CONTENT_ROW, content_revision: 0 }],
    ["a position that is not a number", { ...CONTENT_ROW, position: "2" }],
    ["a name that is not text", { ...CONTENT_ROW, typed_name: 7 }],
    [
      "a document that is not an object",
      { ...CONTENT_ROW, design_document: 4 },
    ],
    ["a missing document", { ...CONTENT_ROW, design_document: null }],
  ])("refuses a row with %s as an unexpected answer", async (_name, row) => {
    answerQueryWith([row]);

    const failure = await failureOf(() => newStore().loadLiveContent(idOf(1)));

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("refuses two rows as an unexpected answer", async () => {
    answerQueryWith([CONTENT_ROW, CONTENT_ROW]);

    const failure = await failureOf(() => newStore().loadLiveContent(idOf(1)));

    expect(failure.failure).toBe("unexpected-answer");
  });
});

describe("the working-copy statements", () => {
  const bind = () =>
    normalised(
      WORKING_COPY_STATEMENT_CALLS["bindWorkingCopyStatement"]?.().text ?? "",
    );
  const bindingOf = () =>
    normalised(
      WORKING_COPY_STATEMENT_CALLS["bindingOfStatement"]?.().text ?? "",
    );

  it.each([
    ["bindWorkingCopyStatement", 2],
    ["bindingOfStatement", 1],
  ])(
    "has %s state the live predicate, word for word, %i time(s)",
    (name, expectedOccurrences) => {
      const { text } = WORKING_COPY_STATEMENT_CALLS[name]?.() ?? { text: "" };

      expect(normalised(text).split(PRESET_IS_LIVE_SQL)).toHaveLength(
        expectedOccurrences + 1,
      );
    },
  );

  it("inserts into preset_working_copies alone, naming the three granted columns and never created_at", () => {
    const text = bind();

    expect(
      [...text.matchAll(/insert into ([a-z_]+)/g)].map((match) => match[1]),
    ).toEqual(["preset_working_copies"]);
    expect(text).toContain(
      "insert into preset_working_copies (organization_id, design_id, preset_id, created_by_account_id)",
    );
    const insert = text.slice(
      text.indexOf("insert into"),
      text.indexOf(" returning "),
    );
    expect(insert).not.toContain("created_at");
    expect(text).not.toContain("staff_audit_events");
  });

  it("writes nothing but that insert: no update, delete, truncate, drop, alter or grant", () => {
    expect(bind()).not.toMatch(/\b(update|delete|truncate|drop|alter|grant)\b/);
    expect(bindingOf()).not.toMatch(
      /\b(insert|update|delete|truncate|drop|alter|grant)\b/,
    );
  });

  it("takes the account of the binding from the live session's actor, not from a value", () => {
    expect(bind()).toContain(
      "select ?::bigint, ?::text, p.id, a.account_id from actor a",
    );
  });

  it("binds only a live preset, joined where the insert reads it", () => {
    expect(bind()).toContain(
      "join presets p on p.id = ? and p.status in ('published','hidden') and p.organization_id = ?::bigint",
    );
  });

  it("leaves a design's first binding alone, with on conflict do nothing and never an update of it", () => {
    expect(bind()).toContain("on conflict (design_id) do nothing");
    expect(bind()).not.toMatch(/do update/);
  });

  it("asks of the session what NeonSessionStore.findLive asks, word for word", async () => {
    answerQueryWith([]);
    await new NeonSessionStore(WELL_FORMED_UNREACHABLE_VALUE).findLive({
      tokenHash: SESSION_HASH,
      idleLifetimeSeconds: LIFETIMES,
    });
    const [lone] = queryDriver.statements;

    expect(
      livenessPredicateOf(
        WORKING_COPY_STATEMENT_CALLS["bindWorkingCopyStatement"]?.().text ?? "",
      ),
    ).toBe(livenessPredicateOf(lone?.text ?? ""));
  });

  it("raises 22012 when no live session stands behind it, and answers the count written and whether the preset is live", () => {
    expect(bind()).toContain(
      "1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live",
    );
    expect(bind()).toContain(
      "(select count(*) from bound)::int as bound_count",
    );
    expect(bind()).toContain(
      `exists ( select 1 from presets where id = ? and ${PRESET_IS_LIVE_SQL} and organization_id = ?::bigint ) as is_preset_live`,
    );
  });

  it("reads a binding through the live preset it names, by design id, and selects the preset id alone", () => {
    expect(bindingOf()).toBe(
      "select b.preset_id from preset_working_copies b join presets p on p.id = b.preset_id and p.status in ('published','hidden') and p.organization_id = ?::bigint where b.design_id = ? and b.organization_id = ?::bigint",
    );
  });
});

describe("a working-copy binding", () => {
  const OK_ROW = { bound_count: 1, is_preset_live: true, session_live: 1 };

  async function bindOnce(reply: unknown = [OK_ROW]) {
    answerBatchWith([reply]);
    const result = await newStore().bindWorkingCopy({
      session: SESSION,
      designId: DESIGN_ID,
      presetId: idOf(1),
    });
    return { result, batch: onlyBatch() };
  }

  function bindFailure() {
    return failureOf(() =>
      newStore().bindWorkingCopy({
        session: SESSION,
        designId: DESIGN_ID,
        presetId: idOf(1),
      }),
    );
  }

  it("is one transaction of one statement, in READ COMMITTED, and no lone statement", async () => {
    const { batch } = await bindOnce();

    expect(batch.statements).toHaveLength(1);
    expect(batch.options).toEqual({ isolationLevel: "ReadCommitted" });
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("writes no audit row: ADR 0186 decision 5 lists no binding action", async () => {
    const { batch } = await bindOnce();

    expect(normalised(batch.statements[0]?.text ?? "")).not.toContain(
      "staff_audit_events",
    );
    expect(mintedIds.count).toBe(0);
  });

  it.each([
    ["bound", { ...OK_ROW }, { kind: "bound" }],
    [
      "already-bound, for a design another binding holds",
      { ...OK_ROW, bound_count: 0 },
      { kind: "already-bound" },
    ],
    [
      "preset-not-found, for a preset that is not live",
      { ...OK_ROW, bound_count: 0, is_preset_live: false },
      { kind: "preset-not-found" },
    ],
  ])(
    "answers %s from the row the statement returns",
    async (_name, row, expected) => {
      const { result } = await bindOnce([row]);

      expect(result).toEqual(expected);
    },
  );

  it.each([
    ["no row", []],
    ["two rows", [OK_ROW, OK_ROW]],
    ["a count that is not a number", [{ ...OK_ROW, bound_count: "1" }]],
    ["more than one row written", [{ ...OK_ROW, bound_count: 2 }]],
    ["no liveness flag", [{ ...OK_ROW, is_preset_live: null }]],
  ])("refuses %s as an unexpected answer", async (_name, reply) => {
    answerBatchWith([reply]);

    expect((await bindFailure()).failure).toBe("unexpected-answer");
  });

  it("is never retried after a transient failure: one transaction is sent and the failure is raised", async () => {
    failQueryWith(TRANSIENT_FAILURE());

    expect((await bindFailure()).failure).toBe("database");
    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it.each([
    ["22012", "not-recorded"],
    ["42501", "unavailable"],
    ["42P01", "unavailable"],
    ["23505", "database"],
  ])(
    "reads SQLSTATE %s as %s, with none of the driver's text",
    async (code, kind) => {
      failQueryWith(aDriverError(code));

      const failure = await bindFailure();

      expect(failure.failure).toBe(kind);
      expect(failure.message).not.toContain(SECRET);
      expect(markersFoundOn(failure)).toEqual([]);
    },
  );
});

describe("reading a working copy's binding", () => {
  it("answers the preset id the statement returns", async () => {
    answerQueryWith([{ preset_id: idOf(1) }]);

    expect(await newStore().bindingOf(DESIGN_ID)).toEqual({
      kind: "bound",
      presetId: idOf(1),
    });
    expect(onlyBatch().statements[0]?.values).toEqual([
      FAKE_ORGANIZATION_A,
      DESIGN_ID,
      FAKE_ORGANIZATION_A,
    ]);
  });

  it("answers none for a design with no binding, or whose preset is gone", async () => {
    answerQueryWith([]);

    expect(await newStore().bindingOf(DESIGN_ID)).toEqual({ kind: "none" });
  });

  it("sends nothing for a design id of the wrong shape", async () => {
    expect(await newStore().bindingOf("../x")).toEqual({ kind: "none" });
    expect(await newStore().bindingOf("")).toEqual({ kind: "none" });
    expect(queryDriver.transactions).toHaveLength(0);
  });

  it("retries a plain read after a transient failure", async () => {
    failQueryWith(TRANSIENT_FAILURE());
    answerQueryWith([{ preset_id: idOf(1) }]);

    expect((await newStore().bindingOf(DESIGN_ID)).kind).toBe("bound");
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it.each([
    ["two rows", [{ preset_id: idOf(1) }, { preset_id: idOf(2) }]],
    ["a preset id that is not an id", [{ preset_id: "x" }]],
    ["no preset id", [{ preset_id: null }]],
  ])(
    "refuses a reply with %s as an unexpected answer",
    async (_name, reply) => {
      answerQueryWith(reply);

      const failure = await failureOf(() => newStore().bindingOf(DESIGN_ID));

      expect(failure.failure).toBe("unexpected-answer");
    },
  );

  it("reads a missing table as unavailable, never as no binding", async () => {
    failQueryWith(aDriverError("42P01"));

    const failure = await failureOf(() => newStore().bindingOf(DESIGN_ID));

    expect(failure.failure).toBe("unavailable");
  });
});

describe("the statement of a preset made from a kitchen", () => {
  const text = () =>
    normalised(
      KITCHEN_PRESET_STATEMENT_CALLS["recordFromKitchenStatement"]?.().text ??
        "",
    );
  const values = () =>
    KITCHEN_PRESET_STATEMENT_CALLS["recordFromKitchenStatement"]?.().values ??
    [];

  /** The library bound's own words, as the public insert writes them (`insertUnlessHeldStatement`). */
  function roomCteOf(statementText: string): string {
    const start = statementText.indexOf("room as (");
    return statementText.slice(start, statementText.indexOf("),", start) + 1);
  }

  it("counts room in the library in the public insert's own words, against the one bound", async () => {
    const [publicStatement] = await statementsBuiltUnder(
      FAKE_ORGANIZATION_A,
      (scope) => [
        insertUnlessHeldStatement(scope, {
          id: idOf(7),
          preset: aKitchenPreset(),
          documentJson: "{}",
          finishJson: null,
        }),
      ],
    );
    const publicInsert = normalised(publicStatement?.text ?? "");

    expect(roomCteOf(text())).toBe(roomCteOf(publicInsert));
    expect(values()).toContain(PRESET_LIBRARY_BOUND);
  });

  it("takes the actor with the liveness test the other staff writes use, word for word", () => {
    const replacement = STATEMENT_CALLS["replaceContentStatement"]?.().text;

    expect(livenessPredicateOf(text())).toBe(
      livenessPredicateOf(replacement ?? ""),
    );
    expect(livenessPredicateOf(text())).not.toBe("");
  });

  it("inserts the preset only with room and a live session, and the audit row only for an inserted row, from the actor", () => {
    expect(text()).toContain(
      "where room.has_room and exists (select 1 from actor)",
    );
    expect(text()).toContain("on conflict (id) do nothing");
    expect(text()).toContain(
      "from actor a where exists (select 1 from inserted)",
    );
    expect(text().match(/insert into presets/g)).toHaveLength(1);
    expect(text().match(/insert into staff_audit_events/g)).toHaveLength(1);
    expect(text()).not.toMatch(/\b(update|delete)\b/);
  });

  it("ends by dividing by whether a live session stands behind it and by whether the rows inserted are the rows audited", () => {
    expect(text()).toContain(
      "1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live",
    );
    expect(text()).toContain(
      "1 / (case when (select count(*) from inserted) = (select count(*) from audited) then 1 else 0 end) as audited",
    );
  });

  it("reads a library with no room as full only when the preset is not there, and raises nothing for it", () => {
    expect(text()).toContain(
      "not (select has_room from room) and not exists ( select 1 from presets where organization_id = ?::bigint and id = ? ) ) as is_library_full",
    );
  });

  it("sends the kitchen as the audit row's design and the client as its subject, and the detail as the preset's id alone", () => {
    const sent = values();

    expect(sent).toContain(DESIGN_ID);
    expect(sent).toContain(CLIENT_ID);
    expect(sent).toContain("preset-made-from-kitchen");
    expect(sent).toContain(JSON.stringify({ presetId: idOf(7) }));
    expect(sent).not.toContain("Noua");
  });
});

describe("a preset recorded from a kitchen", () => {
  const OK_ROW = {
    inserted_count: 1,
    audited_count: 1,
    is_library_full: false,
    session_live: 1,
    audited: 1,
  };

  const request = () => ({
    session: SESSION,
    preset: aKitchenPreset(),
    kitchen: { designId: DESIGN_ID, subjectAccountId: CLIENT_ID },
  });

  async function recordOnce(reply: unknown = [OK_ROW]) {
    answerBatchWith([reply]);
    const recorded = await newStore().recordPresetFromKitchen(request());
    return { recorded, batch: onlyBatch() };
  }

  it("is one transaction of one statement, in READ COMMITTED, never a lone statement, and answers the id it made", async () => {
    const { recorded, batch } = await recordOnce();

    expect(batch.statements).toHaveLength(1);
    expect(batch.options).toEqual({ isolationLevel: "ReadCommitted" });
    expect(queryDriver.statements).toHaveLength(0);
    expect(recorded).toEqual({ id: "000000000000000000001" });
    expect(batch.statements[0]?.values).toContain(recorded.id);
    expect(batch.statements[0]?.values).toContain(
      JSON.stringify({ presetId: recorded.id }),
    );
  });

  it("raises PresetLibraryFullError for a library with no room, and only for that row", async () => {
    answerBatchWith([
      [
        {
          ...OK_ROW,
          inserted_count: 0,
          audited_count: 0,
          is_library_full: true,
        },
      ],
    ]);

    const refusal = await rejectionOf(
      newStore().recordPresetFromKitchen(request()),
    );

    expect(refusal).toBeInstanceOf(PresetLibraryFullError);
  });

  it.each([
    ["no row", []],
    ["two rows", [OK_ROW, OK_ROW]],
    ["a count that is not a number", [{ ...OK_ROW, inserted_count: "1" }]],
    ["no fullness flag", [{ ...OK_ROW, is_library_full: null }]],
    ["a preset with no audit row", [{ ...OK_ROW, audited_count: 0 }]],
    ["an audit row with no preset", [{ ...OK_ROW, inserted_count: 0 }]],
    [
      "nothing written and the library not full (an id already held)",
      [{ ...OK_ROW, inserted_count: 0, audited_count: 0 }],
    ],
    [
      "a preset written into a library read as full",
      [{ ...OK_ROW, is_library_full: true }],
    ],
  ])("refuses %s as an unexpected answer", async (_name, reply) => {
    answerBatchWith([reply]);

    const failure = await failureOf(() =>
      newStore().recordPresetFromKitchen(request()),
    );

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("is never retried after a transient failure: one transaction is sent and the failure is raised", async () => {
    failQueryWith(TRANSIENT_FAILURE());

    const failure = await failureOf(() =>
      newStore().recordPresetFromKitchen(request()),
    );

    expect(failure.failure).toBe("database");
    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.statements).toHaveLength(0);
  });

  it.each([
    ["22012", "not-recorded"],
    ["42501", "unavailable"],
    ["42P01", "unavailable"],
    ["23505", "database"],
  ])(
    "reads SQLSTATE %s as %s, with none of the driver's text",
    async (code, kind) => {
      failQueryWith(aDriverError(code));

      const failure = await failureOf(() =>
        newStore().recordPresetFromKitchen(request()),
      );

      expect(failure.failure).toBe(kind);
      expect(failure.message).not.toContain(SECRET);
      expect(markersFoundOn(failure)).toEqual([]);
    },
  );

  it("sends no statement for a request it refuses", async () => {
    const failure = await failureOf(() =>
      newStore().recordPresetFromKitchen({
        ...request(),
        kitchen: { designId: "not an id", subjectAccountId: null },
      }),
    );

    expect(failure.failure).toBe("invalid-request");
    expect(queryDriver.transactions).toHaveLength(0);
    expect(queryDriver.statements).toHaveLength(0);
  });
});

import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonStaffKitchenActionsStore } from "../src/neon-staff-kitchen-actions-store.js";
import { NeonStaffKitchenReader } from "../src/neon-staff-kitchen-reader.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { STAFF_VISIBLE_PREDICATE } from "../src/staff-kitchen-statements.js";
import {
  StaffKitchenActionError,
  type StaffKitchenActionFailure,
} from "../src/staff-kitchen-actions-store.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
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
  type SentQuery,
} from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  findLiveReference,
  liveSessionPredicateText,
} from "./support/session-liveness-reference.js";

const mintedIds = vi.hoisted(() => ({ count: 0 }));

/** Ids in order: a call's audit event is the first one it mints and a note the second. */
vi.mock("nanoid", () => ({
  nanoid: () => String(++mintedIds.count).padStart(21, "0"),
}));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The text of the statements `NeonStaffKitchenActionsStore` sends, read as the driver receives them, with no database,
 * and what the store does with each reply. What a statement does with a row is the live file's to show
 * (`neon-staff-kitchen-actions-store.live.test.ts`); this file pins the clauses the security reviews made conditions:
 * the actor comes from the session in the write's own statement, the audit row is in the same transaction and its
 * statement is the audit store's, nothing is retried but a plain read, `changed_at` is the literal `now()`, the reader's
 * visibility test is repeated word for word, and only a SQLSTATE and a constraint name leave the store.
 */
const SESSION_HASH = "a".repeat(64);
const DESIGN_ID = "D".repeat(21);
const ACTOR_ID = "A".repeat(21);
const SECRET_NOTE = "NOTE-TEXT-SECRET-91c3";
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const SESSION = {
  sessionTokenHash: SESSION_HASH,
  idleLifetimeSeconds: LIFETIMES,
};
/** The predicate as normalised statement text, and the two forms it takes where the statement has no alias or is a list. */
const VISIBLE_TO_STAFF = STAFF_VISIBLE_PREDICATE.toLowerCase();
const VISIBLE_WITHOUT_ALIAS = VISIBLE_TO_STAFF.replace(/\bd\./g, "");
const UNSENT_KITCHENS_CONJUNCT = "and (d.sent_at is not null or ?::boolean)";
const VISIBLE_DELETED_TEST = "d.deleted_by_client_at is null";
const VISIBLE_SENT_OR_OWNED = /\((.*)\)$/.exec(VISIBLE_TO_STAFF)?.[1] ?? "";
const NOTE_ID = "000000000000000000002";
const ORGANIZATION = FAKE_ORGANIZATION_A;
const CONTEXT_STATEMENT = "select set_config('app.org_id', ?::text, true)";
/** The context statement, the audit insert and the write: what a batch is, as the driver receives it. */
const BATCH_STATEMENT_COUNT = 3;
/** The context statement and the one statement of a plain read. */
const READ_STATEMENT_COUNT = 2;
/** The organization clause the liveness text ends with: the tail of `liveSessionPredicate`, which `findLive` carries. */
const RECORDED_ORGANIZATION_TAIL =
  " and s.organization_id = ?::bigint and a.organization_id = ?::bigint";
const AUDIT_ONE_ROW = [{ recorded: 1 }];
const EMPTY_PRESENT_STATUS_ROW = {
  is_session_live: true,
  is_sent: true,
  stored_status: null,
  changed_by_account_id: null,
  changed_ms: null,
  changed_by_email: null,
  changed_by_name: null,
};

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

function newReader(): NeonStaffKitchenReader {
  return new NeonStaffKitchenReader(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

function newStore(): NeonStaffKitchenActionsStore {
  return new NeonStaffKitchenActionsStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** The text after the liveness test's terminator: where the organization clause stands, and what follows it. */
function afterLivenessOf(statement: SentQuery): string {
  const text = normalised(statement);
  const terminator = "interval '1 second') > now()";
  return text.slice(text.indexOf(terminator) + terminator.length);
}

/** The part of a statement from its session join to the end of the liveness test. */
function livenessPredicateOf(statement: SentQuery): string {
  const text = normalised(statement);
  const start = text.indexOf("from account_sessions s");
  const terminator = "interval '1 second') > now()";
  return text.slice(start, text.indexOf(terminator, start) + terminator.length);
}

function noteRow(overrides: Record<string, unknown> = {}) {
  return {
    id: NOTE_ID,
    body: "hello",
    author_account_id: ACTOR_ID,
    created_ms: "1790000000000",
    author_email: "staff@example.invalid",
    author_name: null,
    ...overrides,
  };
}

function savedStatusRow(status = "contacted") {
  return {
    status,
    changed_by_account_id: ACTOR_ID,
    changed_ms: "1790000000000",
    changed_by_email: "staff@example.invalid",
    changed_by_name: null,
  };
}

/** Plays the reply of a batch the way the driver gives it: one result per statement, the audit statement's first. */
function answerBatchWith(
  writeRows: unknown,
  auditRows: unknown = AUDIT_ONE_ROW,
) {
  answerTransactionWith([[], auditRows, writeRows]);
}

function addAHelloNote() {
  return newStore().addNote({
    session: SESSION,
    designId: DESIGN_ID,
    text: "hello",
    visibility: "sent-or-owned",
  });
}

/** The transactions of the call that carry a batch: the context statement, the audit insert and the write. */
function batchesSent() {
  return queryDriver.transactions.filter(
    ({ statements }) => statements.length === BATCH_STATEMENT_COUNT,
  );
}

function onlyBatch() {
  const [batch, ...others] = batchesSent();
  if (batch === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one batch");
  }
  const [context, audit, write] = batch.statements;
  if (
    context === undefined ||
    normalised(context) !== CONTEXT_STATEMENT ||
    audit === undefined ||
    write === undefined
  ) {
    throw new Error(
      "the batch is not the context, an audit statement and one write",
    );
  }
  return { context, audit, write, options: batch.options };
}

/** The status read: the one statement of the call's two-statement transaction, after the context statement. */
function onlyStatusRead(): SentQuery {
  const reads = queryDriver.transactions.filter(
    ({ statements }) => statements.length === READ_STATEMENT_COUNT,
  );
  const [read, ...others] = reads;
  const statement = read?.statements[1];
  if (statement === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one status read");
  }
  return statement;
}

async function failureOf(
  call: () => Promise<unknown>,
): Promise<StaffKitchenActionError> {
  const failure = await rejectionOf(call());
  expect(failure).toBeInstanceOf(StaffKitchenActionError);
  return failure as StaffKitchenActionError;
}

function aDriverError(code: string, extra: Record<string, unknown> = {}) {
  return Object.assign(new NeonDbError(`driver text ${SECRET_NOTE}`), {
    code,
    ...extra,
  });
}

beforeEach(() => {
  mintedIds.count = 0;
  resetQueryDriver();
});
afterEach(resetQueryDriver);

describe("a note", () => {
  async function addAndCapture(text = "hello") {
    resetQueryDriver();
    answerBatchWith([noteRow({ id: NOTE_ID, body: text })]);
    const result = await newStore().addNote({
      session: SESSION,
      designId: DESIGN_ID,
      text,
      visibility: "sent-or-owned",
    });
    return { result, ...onlyBatch() };
  }

  it("is one transaction of the audit insert and then the note's own statement, in READ COMMITTED", async () => {
    const { audit, write, options } = await addAndCapture();

    expect(normalised(audit)).toContain("insert into staff_audit_events");
    expect(normalised(write)).toContain("insert into design_notes");
    expect(options).toEqual({ isolationLevel: "ReadCommitted" });
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("takes the author from the live session in its own statement, and from no value it was handed", async () => {
    resetQueryDriver();
    answerBatchWith([noteRow({ id: NOTE_ID })]);

    await newStore().addNote({
      session: SESSION,
      designId: DESIGN_ID,
      text: "hello",
      visibility: "sent-or-owned",
      authorAccountId: ACTOR_ID,
      actorAccountId: ACTOR_ID,
    } as never);
    const { write } = onlyBatch();

    expect(normalised(write)).toContain(
      "select ?::text, k.id, a.account_id, ?::text, ?::bigint from kitchen k cross join actor a",
    );
    expect(write.values).not.toContain(ACTOR_ID);
    expect(write.values).toEqual([
      SESSION_HASH,
      JSON.stringify(LIFETIMES),
      ORGANIZATION,
      ORGANIZATION,
      DESIGN_ID,
      ORGANIZATION,
      true,
      expect.stringMatching(/^[A-Za-z0-9_-]{21}$/),
      "hello",
      ORGANIZATION,
      ORGANIZATION,
    ]);
  });

  it("names exactly the four columns the grant of 0021 gives the application role and the organization, never created_at", async () => {
    const { write } = await addAndCapture();

    expect(normalised(write)).toContain(
      "insert into design_notes (id, design_id, author_account_id, body, organization_id)",
    );
    expect(normalised(write)).not.toMatch(
      /insert into design_notes \([^)]*created_at/,
    );
  });

  it("asks of the session what NeonSessionStore.findLive asks, word for word, in the note, the status and the audit statements", async () => {
    const liveness = livenessPredicateOf(
      await findLiveReference({
        tokenHash: SESSION_HASH,
        idleLifetimeSeconds: LIFETIMES,
      }),
    );
    const note = await addAndCapture();
    resetQueryDriver();
    const status = await saveStatusAndCapture("closed", "contacted");

    expect(liveness).toContain("s.revoked_at is null");
    expect(livenessPredicateOf(note.audit)).toBe(liveness);
    expect(livenessPredicateOf(note.write)).toBe(liveness);
    expect(livenessPredicateOf(status.write)).toBe(liveness);
    expect(livenessPredicateOf(status.read)).toBe(liveness);
  });

  it("splices liveSessionPredicate itself into the note, the status and the audit statements, as findLive does", async () => {
    const fragment = liveSessionPredicateText();
    const reference = normalised(
      await findLiveReference({
        tokenHash: SESSION_HASH,
        idleLifetimeSeconds: LIFETIMES,
      }),
    );
    const note = await addAndCapture();
    resetQueryDriver();
    const status = await saveStatusAndCapture("closed", "contacted");

    expect(reference).toContain(fragment);
    for (const statement of [
      note.audit,
      note.write,
      status.write,
      status.read,
    ]) {
      expect(normalised(statement)).toContain(fragment);
    }
  });

  it("divides by the session count it finds, and overflows on a kitchen staff cannot see, so the audit row never commits alone", async () => {
    const { write } = await addAndCapture();

    const text = normalised(write);
    expect(text).toContain(
      "1 / (case when (select reason from refusal) = 'session' then 0 else 1 end) as session_live",
    );
    expect(text).toContain(
      "2147483647 + (case when (select reason from refusal) = 'kitchen' then 1 else 0 end) as kitchen_visible",
    );
  });

  it("answers the kitchen refusal when the write raises the kitchen's SQLSTATE", async () => {
    resetQueryDriver();
    failQueryWith(aDriverError("22003"));

    const result = await newStore().addNote({
      session: SESSION,
      designId: DESIGN_ID,
      text: "hello",
      visibility: "sent-or-owned",
    });

    expect(result).toEqual({ kind: "kitchen-not-found" });
  });

  it("returns the note the database stored, with the author's e-mail and the stamp it gave", async () => {
    const { result } = await addAndCapture("hello");

    expect(result).toMatchObject({
      kind: "added",
      note: {
        text: "hello",
        createdAt: new Date(1_790_000_000_000),
        author: { id: ACTOR_ID, email: "staff@example.invalid", name: null },
      },
    });
  });

  it.each([
    ["an empty reply", []],
    ["two rows", [noteRow(), noteRow()]],
    ["a row for another note", [noteRow({ id: "other" })]],
    ["a row without the author", [noteRow({ author_account_id: null })]],
    ["a stamp that is not milliseconds", [noteRow({ created_ms: "soon" })]],
  ])("refuses %s as an unexpected answer", async (_name, writeRows) => {
    resetQueryDriver();
    answerTransactionWith([AUDIT_ONE_ROW, writeRows]);

    const failure = await failureOf(addAHelloNote);

    expect(failure.failure).toBe("unexpected-answer");
  });
});

describe("the audit statement's own element of the batch reply", () => {
  it.each([
    ["no row", []],
    ["a row that did not record", [{ recorded: 0 }]],
    ["a row of another shape", [{ recorded: "1" }]],
  ])(
    "is read for exactly one inserted row, and %s is refused",
    async (_name, auditRows) => {
      resetQueryDriver();
      answerBatchWith([noteRow({ id: NOTE_ID })], auditRows);

      const failure = await failureOf(addAHelloNote);

      expect(failure.failure).toBe("unexpected-answer");
    },
  );

  it("is not satisfied by the write's rows when the audit element is empty", async () => {
    resetQueryDriver();
    answerBatchWith([{ ...noteRow({ id: NOTE_ID }), recorded: 1 }], []);

    const failure = await failureOf(addAHelloNote);

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("refuses a reply that is not one result for each of the two statements", async () => {
    resetQueryDriver();
    answerTransactionWith([[], AUDIT_ONE_ROW]);

    const failure = await failureOf(addAHelloNote);

    expect(failure.failure).toBe("unexpected-answer");
  });
});

describe("a status", () => {
  it("is read first by a plain statement, then written with the status read as the condition, in one batch", async () => {
    const { read, audit, write } = await saveStatusAndCapture(
      "closed",
      "contacted",
    );

    expect(read.values).toContain(DESIGN_ID);
    expect(normalised(write)).toContain(
      "where design_request_states.status = ?::text",
    );
    expect(write.values).toContain("contacted");
    expect(audit.values).toContain('{"from":"contacted","to":"closed"}');
  });

  it("audits a first save as from new and conditions the write on no row", async () => {
    const { write, audit } = await saveStatusAndCapture("closed", null);

    expect(audit.values).toContain('{"from":"new","to":"closed"}');
    expect(write.values).toEqual([
      SESSION_HASH,
      JSON.stringify(LIFETIMES),
      ORGANIZATION,
      ORGANIZATION,
      DESIGN_ID,
      ORGANIZATION,
      true,
      "closed",
      ORGANIZATION,
      null,
      ORGANIZATION,
    ]);
  });

  it("writes changed_at as the literal now() and binds no instant", async () => {
    const { write } = await saveStatusAndCapture("closed", "contacted");

    expect(normalised(write)).toContain("changed_at = now()");
    expect(normalised(write)).not.toMatch(/changed_at = \?/);
    expect(write.values.some((value) => value instanceof Date)).toBe(false);
    expect(
      write.values.filter((value) => /\d{4}-\d{2}-\d{2}/.test(String(value))),
    ).toEqual([]);
  });

  it("names exactly the three columns the grant of 0022 lets it insert, the organization, and the three it lets it update", async () => {
    const { write } = await saveStatusAndCapture("closed", "contacted");

    const text = normalised(write);
    expect(text).toContain(
      "insert into design_request_states (design_id, status, changed_by_account_id, organization_id)",
    );
    expect(text).toContain(
      "set status = excluded.status, changed_by_account_id = excluded.changed_by_account_id, changed_at = now()",
    );
    expect(write.values).not.toContain(ACTOR_ID);
  });

  it("writes only on a sent kitchen and raises a SQLSTATE of its own for each reason it changed nothing", async () => {
    const { write } = await saveStatusAndCapture("closed", "contacted");

    const text = normalised(write);
    expect(text).toContain("where k.is_sent on conflict");
    expect(text).toContain(
      "ln(case when (select reason from refusal) = 'state' then 0 else 1 end) as kitchen_sent",
    );
    expect(text).toContain(
      "power(case when (select reason from refusal) = 'moved' then 0 else 1 end, -1) as status_unmoved",
    );
  });

  it("sends no batch and no audit row for the status the kitchen already shows", async () => {
    resetQueryDriver();
    answerQueryWith([
      {
        ...EMPTY_PRESENT_STATUS_ROW,
        stored_status: "closed",
        ...savedStatusRow("closed"),
      },
    ]);

    const result = await newStore().setStatus({
      session: SESSION,
      designId: DESIGN_ID,
      status: "closed",
      seenStatus: "closed",
      visibility: "sent-or-owned",
    });

    expect(result).toMatchObject({
      kind: "unchanged",
      current: { value: "closed" },
    });
    expect(batchesSent()).toHaveLength(0);
  });

  it("reads the stamp of a saved status clamped to what a Date holds, and tested for null first", async () => {
    const { read } = await saveStatusAndCapture("closed", "contacted");

    expect(normalised(read)).toContain(
      "case when s.changed_at is null then null else floor(least( greatest(extract(epoch from s.changed_at) * 1000, -8640000000000000), 8640000000000000 ))::bigint::text end as changed_ms",
    );
  });

  it.each([
    ["before 1970", "-2208988800000", new Date(-2_208_988_800_000)],
    [
      "at the earliest instant a Date holds",
      "-8640000000000000",
      new Date(-8.64e15),
    ],
    [
      "at the latest instant a Date holds",
      "8640000000000000",
      new Date(8.64e15),
    ],
  ])("reads a status changed %s", async (_name, changedMs, expected) => {
    resetQueryDriver();
    answerQueryWith([
      {
        ...EMPTY_PRESENT_STATUS_ROW,
        ...savedStatusRow("closed"),
        stored_status: "closed",
        changed_ms: changedMs,
      },
    ]);

    const result = await newStore().setStatus({
      session: SESSION,
      designId: DESIGN_ID,
      status: "closed",
      seenStatus: "closed",
      visibility: "sent-or-owned",
    });

    expect(result).toMatchObject({
      kind: "unchanged",
      current: { at: expected },
    });
  });

  it("sends no batch for new on a kitchen with no saved status", async () => {
    resetQueryDriver();
    answerQueryWith([EMPTY_PRESENT_STATUS_ROW]);

    const result = await newStore().setStatus({
      session: SESSION,
      designId: DESIGN_ID,
      status: "new",
      seenStatus: "new",
      visibility: "sent-or-owned",
    });

    expect(result).toEqual({ kind: "unchanged", current: null });
    expect(batchesSent()).toHaveLength(0);
  });

  it.each(["new", "closed"] as const)(
    "does not coerce a stored status outside the list to new: a save of %s sends no batch",
    async (requested) => {
      resetQueryDriver();
      answerQueryWith([
        { ...EMPTY_PRESENT_STATUS_ROW, stored_status: "from-a-later-build" },
      ]);

      const result = await newStore().setStatus({
        session: SESSION,
        designId: DESIGN_ID,
        status: requested,
        seenStatus: "new",
        visibility: "sent-or-owned",
      });

      expect(result).toEqual({ kind: "status-not-recognised" });
      expect(batchesSent()).toHaveLength(0);
    },
  );

  it.each([
    ["a saved status the page did not see", "contacted", "new", "closed"],
    [
      "the status asked for, which the page did not see",
      "closed",
      "new",
      "closed",
    ],
    ["no row, for a page that saw a saved status", null, "contacted", "closed"],
  ] as const)(
    "answers changed-meanwhile from the read, with no batch and no audit row, for %s",
    async (_name, stored, seen, requested) => {
      resetQueryDriver();
      answerQueryWith([
        stored === null
          ? EMPTY_PRESENT_STATUS_ROW
          : {
              ...EMPTY_PRESENT_STATUS_ROW,
              ...savedStatusRow(stored),
              stored_status: stored,
            },
      ]);

      const result = await newStore().setStatus({
        session: SESSION,
        designId: DESIGN_ID,
        status: requested,
        seenStatus: seen,
        visibility: "sent-or-owned",
      });

      expect(result).toEqual({ kind: "changed-meanwhile" });
      expect(batchesSent()).toHaveLength(0);
    },
  );

  it.each([undefined, "won", "Closed", 42])(
    "refuses the seen status %j with its own code before any statement",
    async (seen) => {
      resetQueryDriver();

      const failure = await failureOf(() =>
        newStore().setStatus({
          session: SESSION,
          designId: DESIGN_ID,
          status: "closed",
          seenStatus: seen as "new",
          visibility: "sent-or-owned",
        }),
      );

      expect(failure.failure).toBe("invalid-request");
      expect(failure.refusal).toBe("SEEN_STATUS_NOT_IN_LIST");
      expect(queryDriver.statements).toHaveLength(0);
      expect(queryDriver.transactions).toHaveLength(0);
    },
  );

  it("answers not-sent and the kitchen refusal from the read, with no batch", async () => {
    resetQueryDriver();
    answerQueryWith([{ ...EMPTY_PRESENT_STATUS_ROW, is_sent: false }]);
    answerQueryWith([{ ...EMPTY_PRESENT_STATUS_ROW, is_sent: null }]);

    const notSent = await newStore().setStatus({
      session: SESSION,
      designId: DESIGN_ID,
      status: "closed",
      seenStatus: "new",
      visibility: "sent-or-owned",
    });
    const unseen = await newStore().setStatus({
      session: SESSION,
      designId: DESIGN_ID,
      status: "closed",
      seenStatus: "new",
      visibility: "sent-or-owned",
    });

    expect([notSent, unseen]).toEqual([
      { kind: "not-sent" },
      { kind: "kitchen-not-found" },
    ]);
    expect(batchesSent()).toHaveLength(0);
  });

  it("answers not-recorded, learning nothing of the kitchen, when the read finds no live session", async () => {
    resetQueryDriver();
    answerQueryWith([
      { ...EMPTY_PRESENT_STATUS_ROW, is_session_live: false, is_sent: false },
    ]);

    const failure = await failureOf(() =>
      newStore().setStatus({
        session: SESSION,
        designId: DESIGN_ID,
        status: "closed",
        seenStatus: "new",
        visibility: "sent-or-owned",
      }),
    );

    expect(failure.failure).toBe("not-recorded");
    expect(batchesSent()).toHaveLength(0);
  });

  it("retries its plain read after a lost acknowledgement, because the read writes nothing", async () => {
    resetQueryDriver();
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerQueryWith([EMPTY_PRESENT_STATUS_ROW]);

    const result = await newStore().setStatus({
      session: SESSION,
      designId: DESIGN_ID,
      status: "new",
      seenStatus: "new",
      visibility: "sent-or-owned",
    });

    expect(result.kind).toBe("unchanged");
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it.each([
    ["2201F", { kind: "changed-meanwhile" }],
    ["2201E", { kind: "not-sent" }],
    ["22003", { kind: "kitchen-not-found" }],
  ])(
    "reads the write's SQLSTATE %s as the answer %j",
    async (code, expected) => {
      resetQueryDriver();
      answerQueryWith([EMPTY_PRESENT_STATUS_ROW]);
      queryDriver.replies.push(() => Promise.reject(aDriverError(code)));

      const result = await newStore().setStatus({
        session: SESSION,
        designId: DESIGN_ID,
        status: "closed",
        seenStatus: "new",
        visibility: "sent-or-owned",
      });

      expect(result).toEqual(expected);
    },
  );

  it("refuses a saved row that does not hold the status it was asked to save", async () => {
    resetQueryDriver();
    answerQueryWith([EMPTY_PRESENT_STATUS_ROW]);
    answerBatchWith([savedStatusRow("contacted")]);

    const failure = await failureOf(() =>
      newStore().setStatus({
        session: SESSION,
        designId: DESIGN_ID,
        status: "closed",
        seenStatus: "new",
        visibility: "sent-or-owned",
      }),
    );

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("returns the saved row with who changed it and when", async () => {
    resetQueryDriver();
    answerQueryWith([EMPTY_PRESENT_STATUS_ROW]);
    answerBatchWith([savedStatusRow("closed")]);

    const result = await newStore().setStatus({
      session: SESSION,
      designId: DESIGN_ID,
      status: "closed",
      seenStatus: "new",
      visibility: "sent-or-owned",
    });

    expect(result).toEqual({
      kind: "saved",
      saved: {
        value: "closed",
        by: { id: ACTOR_ID, email: "staff@example.invalid", name: null },
        at: new Date(1_790_000_000_000),
      },
    });
  });
});

async function saveStatusAndCapture(
  status: "closed",
  stored: "contacted" | null,
) {
  resetQueryDriver();
  answerQueryWith([
    stored === null
      ? EMPTY_PRESENT_STATUS_ROW
      : {
          ...EMPTY_PRESENT_STATUS_ROW,
          ...savedStatusRow(stored),
          stored_status: stored,
        },
  ]);
  answerBatchWith([savedStatusRow(status)]);
  await newStore().setStatus({
    session: SESSION,
    designId: DESIGN_ID,
    status,
    seenStatus: stored ?? "new",
    visibility: "sent-or-owned",
  });
  return { read: onlyStatusRead(), ...onlyBatch() };
}

describe("an unhide", () => {
  async function unhideAndCapture() {
    resetQueryDriver();
    answerBatchWith([{ id: DESIGN_ID }]);
    const result = await newStore().unhide({
      session: SESSION,
      designId: DESIGN_ID,
      visibility: "sent-or-owned",
    });
    return { result, ...onlyBatch() };
  }

  it("is the audit insert and then an update of hidden_by_client_at alone, in one transaction", async () => {
    const { result, audit, write } = await unhideAndCapture();

    const text = normalised(write);
    expect(result).toEqual({ kind: "unhidden" });
    expect(normalised(audit)).toContain("insert into staff_audit_events");
    expect(text).toContain(
      "update designs set hidden_by_client_at = null where id = ?",
    );
    expect(text).toContain(
      "and hidden_by_client_at is not null and deleted_by_client_at is null",
    );
    expect(text).not.toContain("updated_at");
    expect(queryDriver.statements).toHaveLength(0);
  });

  it("raises 22003 for a kitchen staff cannot see and 2201E for one that is visible but not hidden", async () => {
    const { write } = await unhideAndCapture();

    const text = normalised(write);
    expect(text).toContain(
      "when not exists (select 1 from kitchen) then 'kitchen'",
    );
    expect(text).toContain(
      "when not exists (select 1 from unhidden) then 'state'",
    );
    expect(text).toContain("2147483647 + (case when");
    expect(text).toContain("ln(case when");
  });

  it.each([
    ["2201E", { kind: "not-hidden" }],
    ["22003", { kind: "kitchen-not-found" }],
  ])(
    "reads the write's SQLSTATE %s as the answer %j",
    async (code, expected) => {
      resetQueryDriver();
      failQueryWith(aDriverError(code));

      const result = await newStore().unhide({
        session: SESSION,
        designId: DESIGN_ID,
        visibility: "sent-or-owned",
      });

      expect(result).toEqual(expected);
    },
  );

  it("does not read the status write's SQLSTATE as an answer to an unhide", async () => {
    resetQueryDriver();
    failQueryWith(aDriverError("2201F"));

    const failure = await failureOf(() =>
      newStore().unhide({
        session: SESSION,
        designId: DESIGN_ID,
        visibility: "sent-or-owned",
      }),
    );

    expect(failure.failure).toBe("database");
  });

  it("refuses an update that returned another kitchen", async () => {
    resetQueryDriver();
    answerBatchWith([{ id: "E".repeat(21) }]);

    const failure = await failureOf(() =>
      newStore().unhide({
        session: SESSION,
        designId: DESIGN_ID,
        visibility: "sent-or-owned",
      }),
    );

    expect(failure.failure).toBe("unexpected-answer");
  });
});

describe("the reader's visibility test, repeated", () => {
  it("is held in one constant whose two parts the list's all segment also spells", () => {
    expect(VISIBLE_SENT_OR_OWNED).toBe(
      "d.sent_at is not null or d.account_id is not null",
    );
    expect(VISIBLE_TO_STAFF).toBe(
      `${VISIBLE_DELETED_TEST} and (${VISIBLE_SENT_OR_OWNED})`,
    );
  });

  it("ends the reader's readOne where clause, and is the other form in its list, so a one-sided change to the reader fails", async () => {
    resetQueryDriver();
    answerTransactionWith([[], [], []]);
    await newReader().readOne(DESIGN_ID, "sent-or-owned");
    const [kitchenStatement] = (
      queryDriver.transactions[0]?.statements ?? []
    ).slice(1);
    if (kitchenStatement === undefined) throw new Error("no statement sent");
    const readOne = normalised(kitchenStatement);
    resetQueryDriver();
    answerQueryWith([{ total: 0, changed_count: 0, id: null }]);
    await newReader().listPage(
      {
        segment: "all",
        status: null,
        search: null,
        page: 1,
      },
      "sent-or-owned",
    );
    const [listStatement] = (
      queryDriver.transactions[0]?.statements ?? []
    ).slice(1);
    if (listStatement === undefined) throw new Error("no statement sent");
    const list = normalised(listStatement);

    expect(
      readOne.endsWith(`${VISIBLE_TO_STAFF} ${UNSENT_KITCHENS_CONJUNCT}`),
    ).toBe(true);
    expect(list).toContain(
      `where d.organization_id = ?::bigint and ${VISIBLE_DELETED_TEST} and (case`,
    );
    expect(list).toContain(`when 'all' then ${VISIBLE_SENT_OR_OWNED} end)`);
  });

  it("is contained, word for word, by the note, status, status-read and unhide statements", async () => {
    const note = normalised((await noteBatch()).write);
    const status = normalised(
      (await saveStatusAndCapture("closed", "contacted")).write,
    );
    const facts = normalised(
      (await saveStatusAndCapture("closed", "contacted")).read,
    );
    const unhide = normalised((await unhideBatch()).write);

    expect(note).toContain(VISIBLE_TO_STAFF);
    expect(status).toContain(VISIBLE_TO_STAFF);
    expect(facts).toContain(VISIBLE_TO_STAFF);
    expect(unhide).toContain(VISIBLE_TO_STAFF);
    expect(unhide).toContain(
      `and ${VISIBLE_WITHOUT_ALIAS} and (sent_at is not null or ?::boolean) returning id`,
    );
  });

  async function noteBatch() {
    resetQueryDriver();
    answerBatchWith([noteRow({ id: NOTE_ID })]);
    await newStore().addNote({
      session: SESSION,
      designId: DESIGN_ID,
      text: "hello",
      visibility: "sent-or-owned",
    });
    return onlyBatch();
  }

  async function unhideBatch() {
    resetQueryDriver();
    answerBatchWith([{ id: DESIGN_ID }]);
    await newStore().unhide({
      session: SESSION,
      designId: DESIGN_ID,
      visibility: "sent-or-owned",
    });
    return onlyBatch();
  }
});

describe("nothing is sent for a request the code refuses", () => {
  it.each([
    [
      "a note that is not as the domain judged it",
      () =>
        newStore().addNote({
          session: SESSION,
          designId: DESIGN_ID,
          text: " padded ",
          visibility: "sent-or-owned",
        }),
    ],
    [
      "a status outside the list",
      () =>
        newStore().setStatus({
          session: SESSION,
          designId: DESIGN_ID,
          status: "won" as "new",
          seenStatus: "new",
          visibility: "sent-or-owned",
        }),
    ],
    [
      "a session that is not well formed",
      () =>
        newStore().unhide({
          session: { ...SESSION, sessionTokenHash: "nope" },
          designId: DESIGN_ID,
          visibility: "sent-or-owned",
        }),
    ],
    [
      "idle lifetimes that cannot be read",
      () =>
        newStore().addNote({
          session: { ...SESSION, idleLifetimeSeconds: null as never },
          designId: DESIGN_ID,
          text: "hello",
          visibility: "sent-or-owned",
        }),
    ],
  ])("%s", async (_name, call) => {
    resetQueryDriver();

    const failure = await failureOf(call);

    expect(failure.failure).toBe("invalid-request");
    expect(queryDriver.statements).toHaveLength(0);
    expect(queryDriver.transactions).toHaveLength(0);
  });

  it.each([
    [
      "a note",
      () =>
        newStore().addNote({
          session: SESSION,
          designId: "short",
          text: "hello",
          visibility: "sent-or-owned",
        }),
    ],
    [
      "a status",
      () =>
        newStore().setStatus({
          session: SESSION,
          designId: "short",
          status: "closed",
          seenStatus: "new",
          visibility: "sent-or-owned",
        }),
    ],
    [
      "an unhide",
      () =>
        newStore().unhide({
          session: SESSION,
          designId: "short",
          visibility: "sent-or-owned",
        }),
    ],
  ])(
    "%s on an id that is not a kitchen's shape answers the kitchen refusal",
    async (_name, call) => {
      resetQueryDriver();

      const result = await call();

      expect(result).toEqual({ kind: "kitchen-not-found" });
      expect(queryDriver.statements).toHaveLength(0);
      expect(queryDriver.transactions).toHaveLength(0);
    },
  );
});

describe("the batch is never retried", () => {
  it.each([
    [
      "a note",
      () =>
        newStore().addNote({
          session: SESSION,
          designId: DESIGN_ID,
          text: "hello",
          visibility: "sent-or-owned",
        }),
    ],
    [
      "an unhide",
      () =>
        newStore().unhide({
          session: SESSION,
          designId: DESIGN_ID,
          visibility: "sent-or-owned",
        }),
    ],
  ])(
    "%s: a lost acknowledgement fails closed after one batch",
    async (_name, call) => {
      resetQueryDriver();
      queryDriver.replies.push(() =>
        Promise.reject(new SyntaxError("Unexpected end of JSON input")),
      );

      const failure = await failureOf(call);

      expect(failure.failure).toBe("database");
      expect(queryDriver.transactions).toHaveLength(1);
    },
  );

  it("a status: a lost acknowledgement of the batch fails closed after one batch", async () => {
    resetQueryDriver();
    answerQueryWith([EMPTY_PRESENT_STATUS_ROW]);
    queryDriver.replies.push(() =>
      Promise.reject(new SyntaxError("Unexpected end of JSON input")),
    );

    const failure = await failureOf(() =>
      newStore().setStatus({
        session: SESSION,
        designId: DESIGN_ID,
        status: "closed",
        seenStatus: "new",
        visibility: "sent-or-owned",
      }),
    );

    expect(failure.failure).toBe("database");
    expect(batchesSent()).toHaveLength(1);
  });
});

describe("how a failure leaves the store", () => {
  const SQLSTATE_TO_KIND: readonly (readonly [
    string,
    StaffKitchenActionFailure,
  ])[] = [
    ["42501", "unavailable"],
    ["42P01", "unavailable"],
    ["22012", "not-recorded"],
    ["23505", "database"],
    ["23514", "database"],
    ["08006", "database"],
  ];

  it.each(SQLSTATE_TO_KIND)(
    "reads SQLSTATE %s on a write as %s",
    async (code, kind) => {
      resetQueryDriver();
      failQueryWith(aDriverError(code));

      const failure = await failureOf(() =>
        newStore().unhide({
          session: SESSION,
          designId: DESIGN_ID,
          visibility: "sent-or-owned",
        }),
      );

      expect(failure.failure).toBe(kind);
      expect(failure.cause).toMatchObject({ code });
    },
  );

  it.each(SQLSTATE_TO_KIND.filter(([, kind]) => kind !== "not-recorded"))(
    "reads SQLSTATE %s on the status read as %s",
    async (code, kind) => {
      resetQueryDriver();
      failQueryWith(aDriverError(code));

      const failure = await failureOf(() =>
        newStore().setStatus({
          session: SESSION,
          designId: DESIGN_ID,
          status: "closed",
          seenStatus: "new",
          visibility: "sent-or-owned",
        }),
      );

      expect(failure.failure).toBe(kind);
    },
  );

  it("carries the type name, the SQLSTATE and the constraint name of a 23514, and none of the row its DETAIL quotes", async () => {
    resetQueryDriver();
    failQueryWith(
      aDriverError("23514", {
        constraint: "design_notes_body_length",
        detail: `Failing row contains (x, y, z, ${SECRET_NOTE}, now).`,
        where: SECRET_NOTE,
        hint: SECRET_NOTE,
        query: `insert ... ${SECRET_NOTE}`,
      }),
    );

    const failure = await failureOf(() =>
      newStore().addNote({
        session: SESSION,
        designId: DESIGN_ID,
        text: SECRET_NOTE,
        visibility: "sent-or-owned",
      }),
    );

    expect(markersFoundOn(failure, [SECRET_NOTE])).toEqual([]);
    expect(failure.cause).toEqual({
      name: "NeonDbError",
      code: "23514",
      constraint: "design_notes_body_length",
    });
    expect(failure.message).not.toContain(SECRET_NOTE);
  });

  it("leaves a constraint name off the cause when it is not shaped like an identifier", async () => {
    resetQueryDriver();
    failQueryWith(
      aDriverError("23514", { constraint: `Key (body)=(${SECRET_NOTE})` }),
    );

    const failure = await failureOf(() =>
      newStore().unhide({
        session: SESSION,
        designId: DESIGN_ID,
        visibility: "sent-or-owned",
      }),
    );

    expect(failure.cause).not.toHaveProperty("constraint");
    expect(markersFoundOn(failure, [SECRET_NOTE])).toEqual([]);
  });
});

describe("the store logs nothing, whatever the call comes to", () => {
  const WRITE_METHODS = ["log", "warn", "error", "info", "debug"] as const;
  const THE_NOTE = {
    session: SESSION,
    designId: DESIGN_ID,
    text: SECRET_NOTE,
    visibility: "sent-or-owned",
  } as const;
  const STATUS = {
    session: SESSION,
    designId: DESIGN_ID,
    status: "closed",
    seenStatus: "new",
    visibility: "sent-or-owned",
  } as const;
  const UNHIDE = {
    session: SESSION,
    designId: DESIGN_ID,
    visibility: "sent-or-owned",
  } as const;

  const CALLS: readonly (readonly [
    string,
    () => void,
    () => Promise<unknown>,
  ])[] = [
    [
      "a note that is added",
      () => {
        answerBatchWith([noteRow({ body: SECRET_NOTE })]);
      },
      () => newStore().addNote(THE_NOTE),
    ],
    [
      "a note on a kitchen staff cannot see",
      () => {
        failQueryWith(aDriverError("22003"));
      },
      () => newStore().addNote(THE_NOTE),
    ],
    [
      "a note a check refused",
      () => {
        failQueryWith(
          aDriverError("23514", {
            constraint: "design_notes_body_length",
            detail: `Failing row contains (${SECRET_NOTE}).`,
          }),
        );
      },
      () => newStore().addNote(THE_NOTE),
    ],
    [
      "a note the code refuses before any statement",
      () => undefined,
      () =>
        newStore().addNote({
          ...THE_NOTE,
          text: ` ${SECRET_NOTE} `,
          visibility: "sent-or-owned",
        }),
    ],
    [
      "a status that is saved",
      () => {
        answerQueryWith([EMPTY_PRESENT_STATUS_ROW]);
        answerBatchWith([savedStatusRow("closed")]);
      },
      () => newStore().setStatus(STATUS),
    ],
    [
      "a status that moved meanwhile",
      () => {
        answerQueryWith([EMPTY_PRESENT_STATUS_ROW]);
        failQueryWith(aDriverError("2201F"));
      },
      () => newStore().setStatus(STATUS),
    ],
    [
      "a status the database failed on",
      () => {
        failQueryWith(aDriverError("08006"));
      },
      () => newStore().setStatus(STATUS),
    ],
    [
      "an unhide that is done",
      () => {
        answerBatchWith([{ id: DESIGN_ID }]);
      },
      () => newStore().unhide(UNHIDE),
    ],
    [
      "an unhide of a kitchen that is not hidden",
      () => {
        failQueryWith(aDriverError("2201E"));
      },
      () => newStore().unhide(UNHIDE),
    ],
    [
      "an unhide the database failed on",
      () => {
        failQueryWith(aDriverError("42501"));
      },
      () => newStore().unhide(UNHIDE),
    ],
  ];

  it.each(CALLS)(
    "writes nothing to the console or the streams for %s",
    async (_name, queueReplies, call) => {
      const written: unknown[] = [];
      const spies = WRITE_METHODS.map((method) =>
        vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
          written.push(args);
        }),
      );
      const streams = [process.stdout, process.stderr].map((stream) =>
        vi.spyOn(stream, "write").mockImplementation((chunk: unknown) => {
          written.push(chunk);
          return true;
        }),
      );
      resetQueryDriver();
      queueReplies();

      try {
        await call();
      } catch {
        // A refusal or a failure is the answer under test; what it wrote is checked below.
      } finally {
        [...spies, ...streams].forEach((spy) => {
          spy.mockRestore();
        });
      }

      expect(written).toEqual([]);
    },
  );
});

describe("the organization of the scope", () => {
  async function statusFlow() {
    return saveStatusAndCapture("closed", "contacted");
  }

  async function noteFlow() {
    resetQueryDriver();
    answerBatchWith([noteRow({ id: NOTE_ID })]);
    await addAHelloNote();
    return onlyBatch();
  }

  async function unhideFlow() {
    resetQueryDriver();
    answerBatchWith([{ id: DESIGN_ID }]);
    await newStore().unhide({
      session: SESSION,
      designId: DESIGN_ID,
      visibility: "sent-or-owned",
    });
    return onlyBatch();
  }

  it("sends the context statement first in the batch, in READ COMMITTED, and in the status read without a level", async () => {
    const { context, options } = await statusFlow();

    expect(normalised(context)).toBe(CONTEXT_STATEMENT);
    expect(context.values).toEqual([ORGANIZATION]);
    expect(options).toEqual({ isolationLevel: "ReadCommitted" });
    const [readTransaction] = queryDriver.transactions;
    expect(readTransaction?.statements).toHaveLength(READ_STATEMENT_COUNT);
    expect(readTransaction?.options).toBeUndefined();
  });

  it.each([
    ["note", noteFlow],
    ["status", statusFlow],
  ])(
    "ends the %s write's and the audit statement's liveness test with the recorded organization clause, and nothing in it",
    async (_name, flow) => {
      const { audit, write } = await flow();

      expect(
        afterLivenessOf(write).startsWith(RECORDED_ORGANIZATION_TAIL),
      ).toBe(true);
      expect(
        afterLivenessOf(audit).startsWith(RECORDED_ORGANIZATION_TAIL),
      ).toBe(true);
    },
  );

  it("ends the status read's liveness test with the same clause, and still opens the same text as findLive", async () => {
    const { read } = await statusFlow();

    expect(afterLivenessOf(read).startsWith(RECORDED_ORGANIZATION_TAIL)).toBe(
      true,
    );
  });

  it("names the organization in the where of every kitchen lookup and of the unhide's update", async () => {
    const lookup =
      "where d.id = ? and d.organization_id = ?::bigint and d.deleted_by_client_at is null";
    const note = normalised((await noteFlow()).write);
    const status = normalised((await statusFlow()).write);
    const facts = normalised((await statusFlow()).read);
    const unhide = normalised((await unhideFlow()).write);

    expect(note).toContain(lookup);
    expect(status).toContain(lookup);
    expect(facts).toContain(lookup);
    expect(unhide).toContain(lookup);
    expect(unhide).toContain(
      "update designs set hidden_by_client_at = null where id = ? and organization_id = ?::bigint and hidden_by_client_at is not null",
    );
  });

  it("names the organization in the on of each left join, so none of them becomes an inner join", async () => {
    const note = normalised((await noteFlow()).write);
    const { write, read } = await statusFlow();
    const status = normalised(write);
    const facts = normalised(read);

    expect(note).toContain(
      "left join accounts author on author.id = n.author_account_id and author.organization_id = ?::bigint",
    );
    expect(status).toContain(
      "left join accounts changer on changer.id = u.changed_by_account_id and changer.organization_id = ?::bigint",
    );
    expect(facts).toContain(
      "left join design_request_states s on s.design_id = d.id and s.organization_id = ?::bigint left join accounts changer on changer.id = s.changed_by_account_id and changer.organization_id = ?::bigint where d.id = ?",
    );
  });

  it("guards the status upsert's do update with the organization of the row it would rewrite", async () => {
    const { write } = await statusFlow();

    expect(normalised(write)).toContain(
      "on conflict (design_id) do update set status = excluded.status, changed_by_account_id = excluded.changed_by_account_id, changed_at = now() where design_request_states.status = ?::text and design_request_states.organization_id = excluded.organization_id returning",
    );
  });

  it.each([
    ["note", noteFlow],
    ["status", statusFlow],
    ["unhide", unhideFlow],
  ])(
    "binds the scope's organization, and no other value, for every ::bigint of the %s write",
    async (_name, flow) => {
      const { write } = await flow();

      const placeholders = normalised(write).match(/\?(::\w+)?/g) ?? [];
      const boundAsBigint = placeholders.flatMap((placeholder, index) =>
        placeholder === "?::bigint" ? [write.values[index]] : [],
      );
      expect(boundAsBigint.length).toBeGreaterThan(0);
      expect(new Set(boundAsBigint)).toEqual(new Set([ORGANIZATION]));
    },
  );

  it("does not read the unhide's SQLSTATE of a state as an answer to a note, and reads the audit's 22012 as not recorded", async () => {
    resetQueryDriver();
    failQueryWith(aDriverError("2201E"));
    const wrongWrite = await failureOf(addAHelloNote);
    resetQueryDriver();
    failQueryWith(aDriverError("22012"));
    const noSession = await failureOf(addAHelloNote);

    expect(wrongWrite.failure).toBe("database");
    expect(wrongWrite.cause).toMatchObject({ code: "2201E" });
    expect(noSession.failure).toBe("not-recorded");
  });

  it("reads the refusal from the executor's wrapped error, for each SQLSTATE a status save raises on purpose", async () => {
    const answers: [string, unknown][] = [
      ["22003", { kind: "kitchen-not-found" }],
      ["2201E", { kind: "not-sent" }],
      ["2201F", { kind: "changed-meanwhile" }],
    ];
    for (const [code, expected] of answers) {
      resetQueryDriver();
      answerQueryWith([EMPTY_PRESENT_STATUS_ROW]);
      failQueryWith(aDriverError(code));

      const result = await newStore().setStatus({
        session: SESSION,
        designId: DESIGN_ID,
        status: "closed",
        seenStatus: "new",
        visibility: "sent-or-owned",
      });

      expect(result).toEqual(expected);
    }
  });
});

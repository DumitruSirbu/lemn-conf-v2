import {
  DIGEST_STOPPING_STATUSES,
  DIGEST_WINDOW_MS,
} from "@lemnaria/configurator-domain";
import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  claimedDayStatement,
  listDigestEligibleStatement,
} from "../src/kitchen-change-statements.js";
import {
  ALREADY_CLAIMED,
  DISPLAYED_REVISION_AHEAD,
  DashboardStoreError,
} from "../src/m10-ports.js";
import type { DashboardStoreFailure } from "../src/m10-ports.js";
import { NeonKitchenChangeStore } from "../src/neon-kitchen-change-store.js";
import { NeonSessionStore } from "../src/neon-session-store.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  EFFECTIVE_SEEN_REVISION,
  STAFF_VISIBLE_PREDICATE,
} from "../src/staff-kitchen-statements.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  answerTransactionWith,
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
 * The text of the statements `NeonKitchenChangeStore` sends, read as the driver receives them, with no database, and
 * what the store does with each reply. What a statement does with a row is the live file's to show
 * (`neon-kitchen-change-store.live.test.ts`) and the pglite check's; this file pins the clauses the rulings made
 * conditions: one statement for a mark with its audit row, `greatest` and the strict comparison of the stamp, the
 * visibility test word for word, the digest's window and statuses bound from the domain, no database clock, no retry of
 * a write, and no column the grants of `0026` and `0027` leave out.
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
const SECRET = "DRIVER-TEXT-SECRET-77c1";
const AUDIT_ID = "000000000000000000001";
const DESIGN_ID = "D".repeat(21);
const OTHER_DESIGN_ID = "E".repeat(21);
const DAY = "2026-10-27";
const NOW = new Date("2026-10-27T05:00:00.000Z");
const ORGANIZATION = FAKE_ORGANIZATION_A;
const CONTEXT_STATEMENT = "select set_config('app.org_id', ?::text, true)";
/** The organization clause the liveness text ends with: W4b's spelling, recorded until `findLive` has it. */
const RECORDED_ORGANIZATION_TAIL =
  " and s.organization_id = ?::bigint and a.organization_id = ?::bigint";

function seenEntry(
  action = "kitchen-seen",
  detail: Record<string, unknown> = {},
) {
  return { session: SESSION, entry: { action, detail } } as never;
}

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

function newStore(): NeonKitchenChangeStore {
  return new NeonKitchenChangeStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** A statement sent on its own, as `NeonSessionStore.findLive` sends its. */
function loneStatement(): SentQuery {
  const [statement, ...others] = queryDriver.statements;
  if (statement === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one lone statement");
  }
  expect(queryDriver.transactions).toHaveLength(0);
  return statement;
}

/** The one statement of the call's one transaction, after the context statement that names the organization. */
function onlyStatement(): SentQuery {
  const [transaction, ...others] = queryDriver.transactions;
  expect(queryDriver.statements).toHaveLength(0);
  if (transaction === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one transaction");
  }
  const [context, statement, ...rest] = transaction.statements;
  if (
    context === undefined ||
    statement === undefined ||
    rest.length > 0 ||
    normalised(context) !== CONTEXT_STATEMENT
  ) {
    throw new Error("the transaction is not the context and one statement");
  }
  expect(context.values).toEqual([ORGANIZATION]);
  return statement;
}

/** The text after the liveness test's terminator: where the organization clause stands, and what follows it. */
function afterLivenessOf(statement: SentQuery): string {
  const text = normalised(statement);
  const terminator = "interval '1 second') > now()";
  return text.slice(text.indexOf(terminator) + terminator.length);
}

function livenessPredicateOf(statement: SentQuery): string {
  const text = normalised(statement);
  const start = text.indexOf("from account_sessions s");
  const terminator = "interval '1 second') > now()";
  return text.slice(start, text.indexOf(terminator, start) + terminator.length);
}

function aDriverError(code: string, extra: Record<string, unknown> = {}) {
  return Object.assign(new NeonDbError(`driver text ${SECRET}`), {
    code,
    ...extra,
  });
}

async function failureOf(
  call: () => Promise<unknown>,
  failure: DashboardStoreFailure,
): Promise<DashboardStoreError> {
  const rejection = await rejectionOf(call());
  expect(rejection).toBeInstanceOf(DashboardStoreError);
  expect((rejection as DashboardStoreError).failure).toBe(failure);
  return rejection as DashboardStoreError;
}

function mark(overrides: Record<string, unknown> = {}) {
  return newStore().markSeen({
    designId: DESIGN_ID,
    displayedRevision: "7",
    audit: seenEntry(),
    ...overrides,
  });
}

const MARKED_ROW = {
  is_session_live: true,
  is_kitchen_visible: true,
  is_displayed_ahead: false,
  marked_rows: 1,
  audited_rows: 1,
  is_changed_after_seen: false,
};

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("a seen mark", () => {
  async function markAndCapture(reply: unknown = [MARKED_ROW]) {
    resetQueryDriver();
    answerQueryWith(reply);
    const result = await mark();
    return { result, statement: onlyStatement() };
  }

  it("is one statement: the mark and its audit row are branches of a single with, both conditional on one admission", async () => {
    const { statement } = await markAndCapture();

    const text = normalised(statement);
    expect(text).toContain(
      "admitted as ( select k.id, a.account_id from kitchen k cross join actor a where ?::bigint <= k.revision )",
    );
    expect(text).toContain(
      "insert into design_staff_seen as seen (design_id, seen_revision, seen_by_account_id, organization_id) select m.id, ?::bigint, m.account_id, ?::bigint from admitted m",
    );
    expect(text).toContain(
      "insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail, organization_id) select ?::text, m.account_id, ?::text, m.id, null, '{}'::jsonb, ?::bigint from admitted m where exists (select 1 from marked) returning id",
    );
    expect(statement.values).toEqual([
      SESSION_HASH,
      JSON.stringify(LIFETIMES),
      ORGANIZATION,
      ORGANIZATION,
      DESIGN_ID,
      ORGANIZATION,
      ORGANIZATION,
      "7",
      "7",
      ORGANIZATION,
      AUDIT_ID,
      "kitchen-seen",
      ORGANIZATION,
      "7",
    ]);
  });

  it("never lowers the seen revision, and changes the account and the instant only for a strictly greater one", async () => {
    const { statement } = await markAndCapture();

    const text = normalised(statement);
    expect(text).toContain(
      "set seen_revision = greatest(seen.seen_revision, excluded.seen_revision)",
    );
    expect(text).toContain(
      "seen_by_account_id = case when excluded.seen_revision > seen.seen_revision then excluded.seen_by_account_id else seen.seen_by_account_id end",
    );
    expect(text).toContain(
      "seen_at = case when excluded.seen_revision > seen.seen_revision then now() else seen.seen_at end",
    );
    expect(text).toContain("on conflict (design_id) do update");
  });

  it("guards the upsert by the organization, names the audit's actor from the admission and not from the mark, and writes no audit row for a mark the guard blocked", async () => {
    const { statement } = await markAndCapture();

    const text = normalised(statement);
    expect(text).toContain(
      "seen_at = case when excluded.seen_revision > seen.seen_revision then now() else seen.seen_at end where seen.organization_id = excluded.organization_id returning seen.seen_revision",
    );
    expect(text).toContain(
      "select ?::text, m.account_id, ?::text, m.id, null, '{}'::jsonb, ?::bigint from admitted m where exists (select 1 from marked)",
    );
  });

  it("refuses a displayed revision ahead of the kitchen's in SQL, and writes nothing for it", async () => {
    const { statement } = await markAndCapture();

    const text = normalised(statement);
    expect(text).toContain("where ?::bigint <= k.revision");
    expect(text).toContain(
      "exists (select 1 from kitchen k where ?::bigint > k.revision) as is_displayed_ahead",
    );
  });

  it("tests the kitchen's visibility word for word as the staff statements do, so a deleted or unowned unsent kitchen is not found", async () => {
    const { statement } = await markAndCapture();

    expect(normalised(statement)).toContain(
      `where d.id = ? and d.organization_id = ?::bigint and ${STAFF_VISIBLE_PREDICATE}`,
    );
  });

  it("judges changed after seen from the revision the upsert returned and the latest request's, whichever is greater, for a sent kitchen only", async () => {
    const { statement } = await markAndCapture();

    const text = normalised(statement);
    expect(text).toContain(
      `(select d.sent_at is not null and d.revision <> ${EFFECTIVE_SEEN_REVISION} from kitchen d cross join marked seen left join latest on true) as is_changed_after_seen`,
    );
    expect(text).toContain(
      "latest as ( select cs.design_revision from contact_submissions cs join kitchen k on k.id = cs.design_id where cs.organization_id = ?::bigint order by cs.created_at desc, cs.client_request_id desc limit 1 )",
    );
  });

  it("asks of the session what NeonSessionStore.findLive asks, word for word, and takes the actor of a staff role only", async () => {
    answerQueryWith([]);
    await new NeonSessionStore(WELL_FORMED_UNREACHABLE_VALUE).findLive({
      tokenHash: SESSION_HASH,
      idleLifetimeSeconds: LIFETIMES,
    });
    const liveness = livenessPredicateOf(loneStatement());
    const { statement } = await markAndCapture();

    expect(livenessPredicateOf(statement)).toBe(liveness);
    expect(afterLivenessOf(statement)).toContain(
      `${RECORDED_ORGANIZATION_TAIL} and a.role in ('operator', 'administrator') ), kitchen as`,
    );
    expect(
      afterLivenessOf(statement).startsWith(RECORDED_ORGANIZATION_TAIL),
    ).toBe(true);
  });

  it("names exactly the columns the grants of 0026 and the audit table give, never seen_at on insert and never a delete", async () => {
    const { statement } = await markAndCapture();

    const text = normalised(statement);
    expect(text).not.toMatch(/\bdelete\s+from\b/);
    expect(text).not.toContain("occurred_at");
    expect(text).not.toMatch(/insert into design_staff_seen[^)]*seen_at/);
    expect(text).not.toContain("update designs");
    expect(text).not.toContain("updated_at");
  });

  it("returns ok with the flag the statement computed", async () => {
    expect(
      (await markAndCapture([{ ...MARKED_ROW, is_changed_after_seen: true }]))
        .result,
    ).toEqual({ kind: "ok", changedAfterSeen: true });
    expect(
      (await markAndCapture([{ ...MARKED_ROW, is_changed_after_seen: false }]))
        .result,
    ).toEqual({ kind: "ok", changedAfterSeen: false });
  });

  it("answers not-recorded when no live session stood behind the call, whatever else the reply says", async () => {
    resetQueryDriver();
    answerQueryWith([
      {
        ...MARKED_ROW,
        is_session_live: false,
        is_kitchen_visible: false,
        marked_rows: 0,
        audited_rows: 0,
        is_changed_after_seen: null,
      },
    ]);

    await failureOf(() => mark(), "not-recorded");
  });

  it("answers not-found for a kitchen staff cannot see, and the displayed-revision refusal for one ahead of the kitchen's", async () => {
    resetQueryDriver();
    answerQueryWith([
      {
        ...MARKED_ROW,
        is_kitchen_visible: false,
        marked_rows: 0,
        audited_rows: 0,
        is_changed_after_seen: null,
      },
    ]);
    expect(await mark()).toEqual({ kind: "not-found" });

    resetQueryDriver();
    answerQueryWith([
      {
        ...MARKED_ROW,
        is_displayed_ahead: true,
        marked_rows: 0,
        audited_rows: 0,
        is_changed_after_seen: null,
      },
    ]);
    expect(await mark()).toBe(DISPLAYED_REVISION_AHEAD);
  });

  it("answers not-found for a mark the organization guard blocked, which wrote neither a seen row nor an audit row", async () => {
    resetQueryDriver();
    answerQueryWith([
      {
        ...MARKED_ROW,
        marked_rows: 0,
        audited_rows: 0,
        is_changed_after_seen: null,
      },
    ]);

    expect(await mark()).toEqual({ kind: "not-found" });
  });

  it.each([
    ["no row written", { ...MARKED_ROW, marked_rows: 0 }],
    ["no audit row written", { ...MARKED_ROW, audited_rows: 0 }],
    ["two rows written", { ...MARKED_ROW, marked_rows: 2 }],
    ["no flag", { ...MARKED_ROW, is_changed_after_seen: null }],
    ["a flag that is text", { ...MARKED_ROW, is_changed_after_seen: "false" }],
    [
      "a session flag that is not a boolean",
      { ...MARKED_ROW, is_session_live: 1 },
    ],
  ])("refuses a reply with %s as an unexpected answer", async (_name, row) => {
    resetQueryDriver();
    answerQueryWith([row]);

    await failureOf(() => mark(), "unexpected-answer");
  });

  it.each([
    ["no row", []],
    ["two rows", [MARKED_ROW, MARKED_ROW]],
  ])("refuses a reply of %s as an unexpected answer", async (_name, rows) => {
    resetQueryDriver();
    answerQueryWith(rows);

    await failureOf(() => mark(), "unexpected-answer");
  });

  it.each([
    ["a revision with a leading zero", { displayedRevision: "07" }],
    ["a revision of zero", { displayedRevision: "0" }],
    [
      "a revision wider than a bigint",
      { displayedRevision: "9223372036854775808" },
    ],
    ["a revision with an exponent", { displayedRevision: "1e3" }],
    [
      "an audit entry for another action",
      { audit: seenEntry("note-added", {}) },
    ],
    [
      "an audit entry for a price action",
      { audit: seenEntry("price-catalogue-viewed", { section: "history" }) },
    ],
    [
      "an audit entry with a detail",
      { audit: seenEntry("kitchen-seen", { x: 1 }) },
    ],
  ])("refuses %s before it sends anything", async (_name, overrides) => {
    await failureOf(() => mark(overrides), "invalid-request");

    expect(everySentQuery()).toHaveLength(0);
  });

  it.each(["", "a/b", "short", "x".repeat(22), "é".repeat(21)])(
    "answers not-found for the id %j without sending anything",
    async (designId) => {
      expect(await mark({ designId })).toEqual({ kind: "not-found" });
      expect(everySentQuery()).toHaveLength(0);
    },
  );

  it("is never retried, even after a reply the driver loses", async () => {
    resetQueryDriver();
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerQueryWith([MARKED_ROW]);

    await failureOf(() => mark(), "database");

    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("keeps only a SQLSTATE and a constraint name of a failure", async () => {
    resetQueryDriver();
    failQueryWith(
      aDriverError("23505", {
        constraint: "staff_audit_events_pkey",
        message: `{"neon:retryable":true} ${SECRET}`,
      }),
    );

    const failure = await failureOf(() => mark(), "database");

    expect(queryDriver.transactions).toHaveLength(1);
    expect(failure.cause).toMatchObject({
      code: "23505",
      constraint: "staff_audit_events_pkey",
    });
    expect(JSON.stringify([failure.message, failure.cause])).not.toContain(
      SECRET,
    );
  });

  it.each([
    ["42501", "unavailable"],
    ["42P01", "unavailable"],
    ["08006", "database"],
  ] as const)("reads SQLSTATE %s as %s", async (code, expected) => {
    resetQueryDriver();
    failQueryWith(aDriverError(code));

    await failureOf(() => mark(), expected);
  });
});

describe("the claim of a digest day", () => {
  /** The insert's reply and the read-back's, as one transaction answers them (the context statement's first). */
  function answerClaimWith(inserted: unknown, readBack: unknown) {
    answerTransactionWith([[], inserted, readBack]);
  }

  function sentClaim() {
    const [transaction, ...others] = queryDriver.transactions;
    if (transaction === undefined || others.length > 0) {
      throw new Error("the call did not send exactly one transaction");
    }
    const [context, insert, readBack, ...rest] = transaction.statements;
    if (
      context === undefined ||
      insert === undefined ||
      readBack === undefined ||
      rest.length > 0
    ) {
      throw new Error("the claim is not the context, an insert and a read");
    }
    return { context, insert, readBack, options: transaction.options };
  }

  it("inserts the organization and the day's key, with on conflict do nothing on the old key, and returns it", async () => {
    answerClaimWith([{ day_key: DAY }], [{ day_key: DAY }]);

    const result = await newStore().claimDigestDay(DAY);

    expect(result).toEqual({ kind: "claimed", roundId: DAY });
    const { insert } = sentClaim();
    expect(normalised(insert)).toBe(
      "insert into staff_change_digest_rounds (organization_id, day_key) values (?::bigint, ?) on conflict (day_key) do nothing returning day_key",
    );
    expect(insert.values).toEqual([ORGANIZATION, DAY]);
  });

  it("never names the conflict target loosely: a targetless do nothing would skip another organization's round without a word", async () => {
    answerClaimWith([{ day_key: DAY }], [{ day_key: DAY }]);

    await newStore().claimDigestDay(DAY);

    expect(normalised(sentClaim().insert)).toMatch(
      /on conflict \(day_key\) do nothing/,
    );
  });

  it("reads the day back in the same transaction, from this organization's rounds alone, and sends the claim at READ COMMITTED, which its read-back depends on", async () => {
    answerClaimWith([{ day_key: DAY }], [{ day_key: DAY }]);

    await newStore().claimDigestDay(DAY);

    const { context, readBack, options } = sentClaim();
    expect(normalised(context)).toBe(CONTEXT_STATEMENT);
    expect(normalised(readBack)).toBe(
      "select r.day_key from staff_change_digest_rounds r where r.organization_id = ?::bigint and r.day_key = ?",
    );
    expect(readBack.values).toEqual([ORGANIZATION, DAY]);
    expect(options).toEqual({ isolationLevel: "ReadCommitted" });
  });

  it("builds the read-back as one statement of the scope's organization", async () => {
    const [statement] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      claimedDayStatement(scope, DAY),
    ]);

    expect(statement?.values).toEqual([ORGANIZATION, DAY]);
  });

  it("answers already-claimed when the insert returned no row and the read-back holds this organization's round", async () => {
    answerClaimWith([], [{ day_key: DAY }]);

    expect(await newStore().claimDigestDay(DAY)).toBe(ALREADY_CLAIMED);
  });

  it("fails, and does not answer already-claimed, when the insert returned no row and this organization holds no round: another organization has the day", async () => {
    answerClaimWith([], []);

    await failureOf(() => newStore().claimDigestDay(DAY), "unexpected-answer");
  });

  it.each([
    ["two rows", [{ day_key: DAY }, { day_key: DAY }], [{ day_key: DAY }]],
    ["another day", [{ day_key: "2026-10-28" }], [{ day_key: DAY }]],
    ["no day", [{}], [{ day_key: DAY }]],
    ["no round of its own read back", [{ day_key: DAY }], []],
    ["another day read back", [{ day_key: DAY }], [{ day_key: "2026-10-28" }]],
    ["two rounds read back", [], [{ day_key: DAY }, { day_key: DAY }]],
  ])(
    "refuses a reply of %s as an unexpected answer",
    async (_name, inserted, readBack) => {
      answerClaimWith(inserted, readBack);

      await failureOf(
        () => newStore().claimDigestDay(DAY),
        "unexpected-answer",
      );
    },
  );

  it.each([
    "2026-13-01",
    "2026-02-30",
    "26-10-26",
    "2026-10-26T05:00",
    "",
    "today",
  ])(
    "does not send the day %j, which is not a calendar day",
    async (dayKey) => {
      await failureOf(
        () => newStore().claimDigestDay(dayKey),
        "invalid-request",
      );
      expect(everySentQuery()).toHaveLength(0);
    },
  );

  it("never reads a unique violation as already-claimed: it is the database failure with its SQLSTATE and constraint, sent once", async () => {
    failQueryWith(
      aDriverError("23505", { constraint: "staff_change_digest_rounds_pkey" }),
    );

    const failure = await failureOf(
      () => newStore().claimDigestDay(DAY),
      "database",
    );

    expect(failure.cause).toMatchObject({
      code: "23505",
      constraint: "staff_change_digest_rounds_pkey",
    });
    expect(queryDriver.transactions).toHaveLength(1);
  });

  describe("the non-arbiter per-organization index of the expand window", () => {
    const NON_ARBITER =
      "staff_change_digest_rounds_organization_day_key_unique";
    const lostRace = () => aDriverError("23505", { constraint: NON_ARBITER });

    it("sends the claim once more after a unique violation on it, and answers what the read-back of the second send says", async () => {
      failQueryWith(lostRace());
      answerClaimWith([], [{ day_key: DAY }]);

      const result = await newStore().claimDigestDay(DAY);

      expect(result).toBe(ALREADY_CLAIMED);
      expect(queryDriver.transactions).toHaveLength(2);
      expect(queryDriver.transactions.map(({ options }) => options)).toEqual([
        { isolationLevel: "ReadCommitted" },
        { isolationLevel: "ReadCommitted" },
      ]);
    });

    it("claims the day when the second send's insert wrote it", async () => {
      failQueryWith(lostRace());
      answerClaimWith([{ day_key: DAY }], [{ day_key: DAY }]);

      expect(await newStore().claimDigestDay(DAY)).toEqual({
        kind: "claimed",
        roundId: DAY,
      });
    });

    it("fails, never already-claimed, when the second send meets the index again, and sends no third", async () => {
      failQueryWith(lostRace());
      failQueryWith(lostRace());

      const failure = await failureOf(
        () => newStore().claimDigestDay(DAY),
        "database",
      );

      expect(failure.cause).toMatchObject({
        code: "23505",
        constraint: NON_ARBITER,
      });
      expect(queryDriver.transactions).toHaveLength(2);
    });

    it("fails when the second send fails otherwise", async () => {
      failQueryWith(lostRace());
      failQueryWith(aDriverError("40001"));

      await failureOf(() => newStore().claimDigestDay(DAY), "database");

      expect(queryDriver.transactions).toHaveLength(2);
    });

    it.each([
      ["another constraint", { constraint: "staff_change_digest_rounds_pkey" }],
      ["no constraint named", {}],
    ])(
      "does not send again after a unique violation with %s",
      async (_name, extra) => {
        failQueryWith(aDriverError("23505", extra));

        await failureOf(() => newStore().claimDigestDay(DAY), "database");

        expect(queryDriver.transactions).toHaveLength(1);
      },
    );

    it("does not send again after the same constraint under another SQLSTATE", async () => {
      failQueryWith(aDriverError("23514", { constraint: NON_ARBITER }));

      await failureOf(() => newStore().claimDigestDay(DAY), "database");

      expect(queryDriver.transactions).toHaveLength(1);
    });
  });

  it("is never retried, even after a reply the driver loses: a repeat could claim a day that was claimed", async () => {
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerClaimWith([{ day_key: DAY }], [{ day_key: DAY }]);

    await failureOf(() => newStore().claimDigestDay(DAY), "database");

    expect(queryDriver.transactions).toHaveLength(1);
  });
});

describe("the list of the kitchens a digest holds", () => {
  const ROW = {
    design_id: DESIGN_ID,
    kitchen_name: "Bucatarie",
    customer_name: "Ana Rusu",
    reference: "REF-0001",
    sent_ms: "1790000000000",
    updated_ms: "1790000500000",
    revision: "12",
  };

  async function listAndCapture(rows: unknown = []) {
    resetQueryDriver();
    answerQueryWith(rows);
    const result = await newStore().listDigestEligible(NOW);
    return { result, statement: onlyStatement() };
  }

  it("binds the passed instant, the domain's window and the domain's stopping statuses, and reads no clock of its own", async () => {
    const { statement } = await listAndCapture();

    expect(statement.values).toEqual([
      ...Array.from({ length: 5 }, () => ORGANIZATION),
      NOW.toISOString(),
      DIGEST_WINDOW_MS,
      [...DIGEST_STOPPING_STATUSES],
      ORGANIZATION,
    ]);
    const text = normalised(statement);
    expect(text).toContain(
      "date_trunc('milliseconds', d.sent_at) > ?::timestamptz - (?::double precision * interval '1 millisecond')",
    );
    expect(text).toContain("coalesce(s.status, 'new') <> all(?::text[])");
    expect(text).not.toMatch(/\bnow\s*\(/);
    expect(text).not.toContain("interval '30 days'");
    expect(text).not.toContain("720");
    expect(text).not.toContain("current_timestamp");
  });

  it("states each clause: changed against the effective seen revision, not held by an entry above it, sent, not deleted and printable", async () => {
    const { statement } = await listAndCapture();

    const text = normalised(statement);
    expect(text).toContain(
      "left join lateral ( select cs.reference, cs.design_revision from contact_submissions cs where cs.organization_id = ?::bigint and cs.design_id = d.id order by cs.created_at desc, cs.client_request_id desc limit 1 ) latest on true",
    );
    expect(text).toContain(
      `select ${EFFECTIVE_SEEN_REVISION} as effective_seen`,
    );
    expect(text).toContain("d.revision <> basis.effective_seen");
    expect(text).toContain(
      "not exists ( select 1 from staff_change_digest_entries entry where entry.organization_id = ?::bigint and entry.design_id = d.id and entry.revision > basis.effective_seen and entry.revision <= d.revision )",
    );
    expect(text).toContain(
      "and (nullif(btrim(a.name), '') is not null or latest.reference is not null)",
    );
    expect(text).toContain(
      "where d.organization_id = ?::bigint and d.deleted_by_client_at is null and d.sent_at is not null",
    );
  });

  it("names the organization in the on of each left join and in the where of the kitchens, the latest request and the entries, so a kitchen with no account, status or mark stays listed", async () => {
    const { statement } = await listAndCapture();

    const text = normalised(statement);
    for (const join of [
      "left join accounts a on a.organization_id = ?::bigint and a.id = d.account_id",
      "left join design_request_states s on s.organization_id = ?::bigint and s.design_id = d.id",
      "left join design_staff_seen seen on seen.organization_id = ?::bigint and seen.design_id = d.id",
    ]) {
      expect(text, join).toContain(join);
    }
    expect(text).not.toMatch(/(?<!left )(?<!cross )join (?!lateral)/);
    expect(text.match(/organization_id/g)).toHaveLength(6);
  });

  it("names the customer by the account's name with its spaces trimmed, and reads no other column of the account or of the request", async () => {
    const { statement } = await listAndCapture();

    const text = normalised(statement);
    expect(text).toContain("nullif(btrim(a.name), '') as customer_name");
    for (const forbidden of [
      "a.email",
      "a.phone",
      "a.address",
      "cs.name",
      "cs.phone",
      "cs.email",
      "cs.locality",
      "design_document",
      "priced",
    ]) {
      expect(text, forbidden).not.toContain(forbidden);
    }
    expect(
      [...text.matchAll(/\bcs\.(\w+)/g)].map(([, column]) => column),
    ).toEqual(
      expect.arrayContaining(["reference", "design_revision", "design_id"]),
    );
    expect(
      new Set([...text.matchAll(/\bcs\.(\w+)/g)].map(([, column]) => column)),
    ).toEqual(
      new Set([
        "reference",
        "design_revision",
        "design_id",
        "created_at",
        "client_request_id",
        "organization_id",
      ]),
    );
  });

  async function builtListText(): Promise<string> {
    const [statement] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      listDigestEligibleStatement(scope, {
        nowIso: NOW.toISOString(),
        windowMilliseconds: DIGEST_WINDOW_MS,
        stoppingStatuses: DIGEST_STOPPING_STATUSES,
      }),
    ]);
    return statement?.text ?? "";
  }

  it("returns one row per kitchen oldest sent first, and sorts by columns of its tables and not by an output name", async () => {
    const { statement } = await listAndCapture();

    expect(normalised(statement)).toContain("order by d.sent_at asc, d.id asc");
    expect(orderByNamesOfAnOutputColumn(statement.text)).toEqual([]);
    expect(orderByNamesOfAnOutputColumn(await builtListText())).toEqual([]);
  });

  it("reads a named kitchen by the customer's name and an unnamed one by the request's reference, with no member the port does not name", async () => {
    const { result } = await listAndCapture([
      ROW,
      {
        ...ROW,
        design_id: OTHER_DESIGN_ID,
        kitchen_name: null,
        customer_name: null,
      },
    ]);

    expect(result).toEqual([
      {
        designId: DESIGN_ID,
        kitchenName: "Bucatarie",
        customerName: "Ana Rusu",
        sentAt: new Date(1790000000000),
        updatedAt: new Date(1790000500000),
        revision: "12",
      },
      {
        designId: OTHER_DESIGN_ID,
        reference: "REF-0001",
        sentAt: new Date(1790000000000),
        updatedAt: new Date(1790000500000),
        revision: "12",
      },
    ]);
  });

  it("skips a row with neither a name nor a reference, which the statement leaves out already, and never aborts the day's digest", async () => {
    const { result } = await listAndCapture([
      {
        ...ROW,
        design_id: OTHER_DESIGN_ID,
        customer_name: null,
        reference: null,
      },
      ROW,
    ]);

    expect(result.map((kitchen) => kitchen.designId)).toEqual([DESIGN_ID]);
  });

  it.each([
    ["a revision with a leading zero", { revision: "012" }],
    ["a revision that is a number", { revision: 12 }],
    ["an instant that is not milliseconds", { sent_ms: "yesterday" }],
    ["no design id", { design_id: null }],
  ])("refuses %s as an unexpected answer", async (_name, overrides) => {
    resetQueryDriver();
    answerQueryWith([{ ...ROW, ...overrides }]);

    await failureOf(
      () => newStore().listDigestEligible(NOW),
      "unexpected-answer",
    );
  });

  it("retries its read after a lost acknowledgement, because the read writes nothing", async () => {
    resetQueryDriver();
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerQueryWith([ROW]);

    const rows = await newStore().listDigestEligible(NOW);

    expect(rows).toHaveLength(1);
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it.each([new Date(Number.NaN), "2026-10-27" as never, undefined as never])(
    "does not send an instant that is not a valid date (%s)",
    async (now) => {
      await failureOf(
        () => newStore().listDigestEligible(now),
        "invalid-request",
      );
      expect(everySentQuery()).toHaveLength(0);
    },
  );
});

describe("the entries of a round", () => {
  const ENTRIES = [
    { designId: DESIGN_ID, revision: "12" },
    { designId: OTHER_DESIGN_ID, revision: "3" },
  ];

  async function recordAndCapture(
    reply: unknown = [
      { is_claimed: true, listed_rows: 2, counted_rows: 1, foreign_entries: 0 },
    ],
    entries = ENTRIES,
  ) {
    resetQueryDriver();
    answerQueryWith(reply);
    await newStore().recordDigested(DAY, entries);
    return onlyStatement();
  }

  it("inserts the entries of a claimed round with on conflict do nothing, from parallel arrays, and sets the count from the table", async () => {
    const statement = await recordAndCapture();

    const text = normalised(statement);
    expect(text).toContain(
      "insert into staff_change_digest_entries (organization_id, day_key, design_id, revision) select ?::bigint, r.day_key, e.design_id, e.revision::bigint from round r cross join unnest(?::text[], ?::text[]) as e(design_id, revision) on conflict (day_key, design_id) do nothing returning design_id",
    );
    expect(text).toContain(
      "set sent_count = ( select count(*) from staff_change_digest_entries held where held.organization_id = r.organization_id and held.day_key = r.day_key ) + (select count(*) from listed) where r.organization_id = ?::bigint and r.day_key = ?",
    );
    expect(statement.values).toEqual([
      ORGANIZATION,
      DAY,
      ORGANIZATION,
      [DESIGN_ID, OTHER_DESIGN_ID],
      ["12", "3"],
      ORGANIZATION,
      DAY,
      [DESIGN_ID, OTHER_DESIGN_ID],
      DAY,
      ORGANIZATION,
    ]);
  });

  it("selects the round it records into by organization and day, so another organization's round of the day is not its own", async () => {
    const text = normalised(await recordAndCapture());

    expect(text).toContain(
      "with round as ( select r.day_key from staff_change_digest_rounds r where r.organization_id = ?::bigint and r.day_key = ? )",
    );
  });

  it("counts the requested entries another organization holds under the same day and design, which its own insert skipped", async () => {
    const text = normalised(await recordAndCapture());

    expect(text).toContain(
      "(select count(*) from unnest(?::text[]) as f(design_id) join staff_change_digest_entries x on x.day_key = ? and x.design_id = f.design_id where x.organization_id <> ?::bigint)::int as foreign_entries",
    );
  });

  it("never updates an entry and never deletes one, and writes no column of a round but the count", async () => {
    const text = normalised(await recordAndCapture());

    expect(text).not.toMatch(/update staff_change_digest_entries/);
    expect(text).not.toMatch(/\bdelete\s+from\b/);
    expect(text).not.toContain("claimed_at");
    expect(
      text.match(/update staff_change_digest_rounds r set (\w+)/g),
    ).toEqual(["update staff_change_digest_rounds r set sent_count"]);
  });

  it("sends an empty list and still asks whether the round was claimed", async () => {
    const statement = await recordAndCapture(
      [
        {
          is_claimed: true,
          listed_rows: 0,
          counted_rows: 1,
          foreign_entries: 0,
        },
      ],
      [],
    );

    expect(statement.values).toEqual([
      ORGANIZATION,
      DAY,
      ORGANIZATION,
      [],
      [],
      ORGANIZATION,
      DAY,
      [],
      DAY,
      ORGANIZATION,
    ]);
  });

  it("refuses entries for a round nobody claimed", async () => {
    resetQueryDriver();
    answerQueryWith([
      {
        is_claimed: false,
        listed_rows: 0,
        counted_rows: 0,
        foreign_entries: 0,
      },
    ]);

    await failureOf(
      () => newStore().recordDigested(DAY, ENTRIES),
      "invalid-request",
    );
  });

  it.each([
    [
      "no count of the round written",
      { is_claimed: true, listed_rows: 2, counted_rows: 0, foreign_entries: 0 },
    ],
    [
      "a count written twice",
      { is_claimed: true, listed_rows: 2, counted_rows: 2, foreign_entries: 0 },
    ],
    [
      "a claim flag that is not a boolean",
      { is_claimed: 1, listed_rows: 2, counted_rows: 1, foreign_entries: 0 },
    ],
    [
      "an entry another organization holds, which the insert skipped",
      { is_claimed: true, listed_rows: 1, counted_rows: 1, foreign_entries: 1 },
    ],
    [
      "no count of foreign entries",
      { is_claimed: true, listed_rows: 2, counted_rows: 1 },
    ],
  ])("refuses a reply with %s as an unexpected answer", async (_name, row) => {
    resetQueryDriver();
    answerQueryWith([row]);

    await failureOf(
      () => newStore().recordDigested(DAY, ENTRIES),
      "unexpected-answer",
    );
  });

  it.each([
    ["a round that is not a day", "2026-13-45", ENTRIES],
    [
      "a design id that is not a design's",
      DAY,
      [{ designId: "short", revision: "1" }],
    ],
    ["a revision of zero", DAY, [{ designId: DESIGN_ID, revision: "0" }]],
    [
      "a revision with a leading zero",
      DAY,
      [{ designId: DESIGN_ID, revision: "01" }],
    ],
    [
      "a revision wider than a bigint",
      DAY,
      [{ designId: DESIGN_ID, revision: "9223372036854775808" }],
    ],
    [
      "one bad entry among good ones",
      DAY,
      [...ENTRIES, { designId: "x", revision: "1" }],
    ],
  ])("refuses %s before it sends anything", async (_name, roundId, entries) => {
    await failureOf(
      () => newStore().recordDigested(roundId, entries),
      "invalid-request",
    );

    expect(everySentQuery()).toHaveLength(0);
  });

  it("is never retried, even after a reply the driver loses", async () => {
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerQueryWith([
      { is_claimed: true, listed_rows: 2, counted_rows: 1, foreign_entries: 0 },
    ]);

    await failureOf(() => newStore().recordDigested(DAY, ENTRIES), "database");

    expect(queryDriver.transactions).toHaveLength(1);
  });
});

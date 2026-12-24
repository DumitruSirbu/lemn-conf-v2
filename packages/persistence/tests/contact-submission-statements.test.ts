import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonContactSubmissionStore } from "../src/neon-contact-submission-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  ALL_COLUMNS,
  READABLE_COLUMNS,
  UNREADABLE_COLUMNS,
} from "./support/contact-submission-columns.js";
import {
  DIGEST_A,
  FAKE_DESIGN_ID,
  FAKE_EMAIL,
  FAKE_LOCALITY,
  FAKE_NAME,
  FAKE_PHONE,
  FAKE_PHONE_NORMAL_FORM,
  aCallbackSubmission,
  aDesignSubmission,
} from "./support/contact-submission-fixtures.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * Every statement the store sends: the text is read as the driver receives it. The columns the
 * role may not read appear in the insert's column list and nowhere else, so none is read, returned, filtered on, sorted
 * by or set; every `on conflict` names its target, the per-organization request id key of 0052; every statement names
 * the organization of its executor; and nothing is computed from a column. Each call is one executor transaction, sent
 * with no isolation level (the store never asked for one) and the executor's default repeat policy.
 */
/** An id no other value of these statements can equal, so a value found is the organization. */
const ORGANIZATION = parseOrganizationId(4242);
const CONTEXT_STATEMENT = "select set_config('app.org_id', ?::text, true)";
/** The one column the role may select beside the seven: M18 W5's grant (S6) adds it. */
const ORGANIZATION_COLUMN = "organization_id";
const READABLE_WITH_ORGANIZATION = [...READABLE_COLUMNS, ORGANIZATION_COLUMN];
const PROPOSED_REFERENCE = "LM-AAAAAAAA";
const RECORDED_ROW = {
  reference: PROPOSED_REFERENCE,
  is_new: true,
  is_same_payload: true,
  is_notified: false,
};
const LOOKED_UP_ROW = {
  reference: PROPOSED_REFERENCE,
  is_same_payload: true,
  is_notified: false,
};
const CLIENT_REQUEST_ID = "statements-test-request-id";
const STORED_REVISION = "7";

/** Columns the insert writes: every one but the two the database fills, and the organization. */
const INSERTED_COLUMNS = [
  ORGANIZATION_COLUMN,
  ...ALL_COLUMNS.filter(
    (column) => column !== "created_at" && column !== "notified_at",
  ),
];

/** Names that may stand before an opening parenthesis in a statement: the insert's alias, `values`, the conflict
 *  target and the two functions the statements call. */
const NAMES_BEFORE_A_PARENTHESIS = [
  "coalesce",
  "conflict",
  "now",
  "submission",
  "values",
];

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

function newStore(): NeonContactSubmissionStore {
  return new NeonContactSubmissionStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
    { proposeReference: () => PROPOSED_REFERENCE },
  );
}

interface StatementsSent {
  readonly designInsert: SentQuery;
  readonly callbackInsert: SentQuery;
  readonly lookup: SentQuery;
  readonly mark: SentQuery;
  readonly sentReference: SentQuery;
  readonly all: readonly SentQuery[];
}

async function everyStatementTheStoreSends(): Promise<StatementsSent> {
  const store = newStore();
  const designInsert = await sent(
    () => store.record(aDesignSubmission(CLIENT_REQUEST_ID)),
    [RECORDED_ROW],
  );
  const callbackInsert = await sent(
    () => store.record(aCallbackSubmission(CLIENT_REQUEST_ID)),
    [RECORDED_ROW],
  );
  const lookup = await sent(
    () =>
      store.lookUp({
        clientRequestId: CLIENT_REQUEST_ID,
        payloadDigest: DIGEST_A,
      }),
    [LOOKED_UP_ROW],
  );
  const mark = await sent(
    () => store.markNotified(CLIENT_REQUEST_ID),
    [{ reference: PROPOSED_REFERENCE }],
  );
  const sentReference = await sent(
    () =>
      store.findSentReference({
        designId: FAKE_DESIGN_ID,
        revision: STORED_REVISION,
      }),
    [{ reference: PROPOSED_REFERENCE }],
  );
  return {
    designInsert,
    callbackInsert,
    lookup,
    mark,
    sentReference,
    all: [designInsert, callbackInsert, lookup, mark, sentReference],
  };
}

/**
 * Plays `reply`, runs one call and answers the one statement it sent after the context statement, from the one
 * transaction it sent: no statement goes on its own, the context statement names the organization, and no isolation
 * level is asked for.
 */
async function sent(
  call: () => Promise<unknown>,
  reply: unknown,
): Promise<SentQuery> {
  resetQueryDriver();
  answerQueryWith(reply);
  await call();
  const [transaction, ...others] = queryDriver.transactions;
  if (
    transaction === undefined ||
    others.length > 0 ||
    queryDriver.statements.length > 0
  ) {
    throw new Error("the call did not send exactly one transaction");
  }
  const [context, statement, ...rest] = transaction.statements;
  expect(context && normalised(context)).toBe(CONTEXT_STATEMENT);
  expect(context?.values).toEqual([ORGANIZATION]);
  expect(transaction.options).toBeUndefined();
  if (statement === undefined || rest.length > 0) {
    throw new Error("the call did not send exactly one statement");
  }
  return statement;
}

function withoutTheInsertColumnList(text: string): string {
  return text.replace(
    /insert into contact_submissions as submission \([^)]*\)/,
    "insert",
  );
}

function wordsOf(text: string): Set<string> {
  return new Set(text.match(/[a-z_][a-z0-9_]*/g) ?? []);
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("every statement the contact submission store sends", () => {
  it("sends five statements for the five calls, so every test below reads all of them", async () => {
    const { all } = await everyStatementTheStoreSends();

    expect(all.map((statement) => normalised(statement).split(" ")[0])).toEqual(
      ["insert", "insert", "select", "update", "select"],
    );
  });

  it("names no column the role may not read outside the insert's column list, and never `returning *`", async () => {
    const { all } = await everyStatementTheStoreSends();

    for (const statement of all) {
      const words = wordsOf(withoutTheInsertColumnList(normalised(statement)));
      expect(UNREADABLE_COLUMNS.filter((column) => words.has(column))).toEqual(
        [],
      );
      expect(normalised(statement)).not.toMatch(
        /returning\s+\*|\.\*|select \*/,
      );
    }
  });

  it("lists in the insert exactly the columns the application writes, and the organization first", async () => {
    const { designInsert, callbackInsert } =
      await everyStatementTheStoreSends();

    for (const insert of [designInsert, callbackInsert]) {
      const listed =
        /insert into contact_submissions as submission \(([^)]*)\)/.exec(
          normalised(insert),
        );
      const columns = (listed?.[1] ?? "")
        .split(",")
        .map((column) => column.trim());
      expect(columns[0]).toBe(ORGANIZATION_COLUMN);
      expect([...columns].sort()).toEqual([...INSERTED_COLUMNS].sort());
    }
  });

  it("writes every `on conflict` with its target `(organization_id, client_request_id)`, updating nothing but the mark and with no guard", async () => {
    const { all, designInsert } = await everyStatementTheStoreSends();

    for (const statement of all) {
      const text = normalised(statement);
      const conflicts = text.match(/on conflict/g) ?? [];
      const targeted =
        text.match(
          /on conflict \(organization_id, client_request_id\) do update set notified_at = submission\.notified_at returning /g,
        ) ?? [];
      expect(targeted).toHaveLength(conflicts.length);
    }
    expect(normalised(designInsert)).toContain(
      "on conflict (organization_id, client_request_id) do update set notified_at = submission.notified_at returning submission.reference,",
    );
  });

  it("carries no `where` guard on the upsert's `do update` and never names `excluded`: the composite target is the arbiter", async () => {
    const { all } = await everyStatementTheStoreSends();

    for (const statement of all) {
      expect(normalised(statement)).not.toContain("excluded");
    }
  });

  it("names the organization in every statement, as a value of its own and in the text, and sends it once", async () => {
    const { all, designInsert, callbackInsert, lookup, mark, sentReference } =
      await everyStatementTheStoreSends();

    for (const statement of all) {
      expect(
        statement.values.filter((value) => value === ORGANIZATION),
      ).toHaveLength(1);
      expect(normalised(statement)).toContain("organization_id");
    }
    for (const read of [lookup, mark, sentReference]) {
      expect(normalised(read)).toContain("where organization_id = ?::bigint");
    }
    for (const insert of [designInsert, callbackInsert]) {
      expect(insert.values[0]).toBe(ORGANIZATION);
      expect(normalised(insert)).toContain("values ( ?::bigint, ?, ?,");
    }
  });

  it("returns only the seven readable columns: every column name outside the insert's list is one", async () => {
    const { all } = await everyStatementTheStoreSends();

    for (const statement of all) {
      const words = wordsOf(withoutTheInsertColumnList(normalised(statement)));
      const mentioned = ALL_COLUMNS.filter((column) => words.has(column));
      expect(
        mentioned.filter((column) => !READABLE_COLUMNS.includes(column)),
      ).toEqual([]);
      const named = [...words].filter((word) =>
        READABLE_WITH_ORGANIZATION.includes(word),
      );
      expect(named).toContain(ORGANIZATION_COLUMN);
    }
  });

  it("finds a row by its organization and its request id alone, in the lookup and in the mark", async () => {
    const { lookup, mark } = await everyStatementTheStoreSends();

    expect(normalised(lookup)).toMatch(
      / where organization_id = \?::bigint and client_request_id = \?$/,
    );
    expect(normalised(mark)).toMatch(
      / where organization_id = \?::bigint and client_request_id = \? returning reference$/,
    );
  });

  it("sets the mark from itself and the database's clock, and nothing else", async () => {
    const { mark } = await everyStatementTheStoreSends();

    expect(normalised(mark)).toContain(
      "set notified_at = coalesce(notified_at, now()) where",
    );
  });

  it("calls no function but coalesce and now, and computes nothing from a column but the three comparisons", async () => {
    const { all } = await everyStatementTheStoreSends();

    const names = new Set(
      all.flatMap((statement) =>
        [...normalised(statement).matchAll(/([a-z_][a-z0-9_]*) ?\(/g)].map(
          (match) => match[1] ?? "",
        ),
      ),
    );
    const comparisons = all.flatMap(
      (statement) =>
        normalised(statement).match(/\([a-z_.]+ (?:=|is) [^)]*\)/g) ?? [],
    );

    expect(
      [...names].filter((name) => !NAMES_BEFORE_A_PARENTHESIS.includes(name)),
    ).toEqual([]);
    expect(
      comparisons.filter(
        (comparison) =>
          !/^\((?:submission\.)?(?:payload_digest = \?|reference = \?|notified_at is not null)\)$/.test(
            comparison,
          ),
      ),
    ).toEqual([]);
  });

  it("sends each personal value in the insert's values and in no other statement", async () => {
    const { designInsert, lookup, mark } = await everyStatementTheStoreSends();

    for (const value of [
      FAKE_NAME,
      FAKE_PHONE,
      FAKE_PHONE_NORMAL_FORM,
      FAKE_EMAIL,
      FAKE_LOCALITY,
    ]) {
      expect(designInsert.values).toContain(value);
      expect(lookup.values).not.toContain(value);
      expect(mark.values).not.toContain(value);
    }
  });

  it("passes the document to jsonb as JSON text of an object and the priced design likewise, never double-encoded", async () => {
    const { designInsert, callbackInsert } =
      await everyStatementTheStoreSends();
    const { snapshot } = aDesignSubmission(CLIENT_REQUEST_ID);

    const jsonTexts = designInsert.values.filter(
      (value): value is string =>
        typeof value === "string" && value.startsWith("{"),
    );

    expect(jsonTexts).toEqual([
      snapshot?.document,
      JSON.stringify(snapshot?.priced),
    ]);
    expect(jsonTexts.map((text) => typeof JSON.parse(text))).toEqual([
      "object",
      "object",
    ]);
    expect(
      callbackInsert.values.filter(
        (value) => typeof value === "string" && value.startsWith("{"),
      ),
    ).toEqual([]);
  });

  it("returns and selects exactly the columns it names, in each statement, and never a star or a row", async () => {
    const { designInsert, callbackInsert, lookup, mark } =
      await everyStatementTheStoreSends();

    for (const insert of [designInsert, callbackInsert]) {
      expect(listAfter(normalised(insert), "returning ")).toBe(
        "submission.reference, (submission.reference = ?) as is_new, " +
          "(submission.payload_digest = ?) as is_same_payload, (submission.notified_at is not null) as is_notified",
      );
    }
    expect(listBetween(normalised(lookup), "select ", " from ")).toBe(
      "reference, (payload_digest = ?) as is_same_payload, (notified_at is not null) as is_notified",
    );
    expect(listAfter(normalised(mark), "returning ")).toBe("reference");
  });

  it("reads the latest sent reference by the design's id and revision as parameters, and only rows whose notice is marked", async () => {
    const { sentReference } = await everyStatementTheStoreSends();

    expect(normalised(sentReference)).toBe(
      "select reference from contact_submissions " +
        "where organization_id = ?::bigint and design_id = ? and design_revision = ?::bigint and notified_at is not null " +
        "order by notified_at desc, reference limit 1",
    );
    expect(sentReference.values).toEqual([
      ORGANIZATION,
      FAKE_DESIGN_ID,
      STORED_REVISION,
    ]);
  });

  it("holds no star anywhere in any statement", async () => {
    const { all } = await everyStatementTheStoreSends();

    for (const statement of all) {
      expect(statement.text).not.toContain("*");
    }
  });

  it("sends as many statements as the source writes, so a statement added to the source is read here", async () => {
    const { all } = await everyStatementTheStoreSends();

    const written = readFileSync(
      join(
        import.meta.dirname,
        "..",
        "src",
        "contact-submission-statements.ts",
      ),
      "utf8",
    ).match(/scope\.sql`/g);
    const distinctStatementsSent = new Set(all.map(normalised));

    expect(written).toHaveLength(distinctStatementsSent.size);
  });
});

/** What follows `marker` in `text`, to its end. */
function listAfter(text: string, marker: string): string {
  return text.slice(text.indexOf(marker) + marker.length);
}

/** What lies between the first `start` and the first `end` after it in `text`. */
function listBetween(text: string, start: string, end: string): string {
  const from = text.indexOf(start) + start.length;
  return text.slice(from, text.indexOf(end, from));
}

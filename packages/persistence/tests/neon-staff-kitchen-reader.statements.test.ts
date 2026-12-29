import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  INITIAL_REQUEST_STATUS,
  MAX_IDENTIFIER_LENGTH,
  MAX_PLACEMENTS,
  STAFF_KITCHEN_PAGE_SIZE,
  staffKitchenOffsetOf,
} from "@lemnaria/configurator-domain";
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import type { StaffKitchenQuery } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { COLUMNS_ADDED_BY_0026 } from "./support/contact-submission-columns.js";
import { EFFECTIVE_SEEN_REVISION } from "../src/staff-kitchen-statements.js";
import { NeonStaffKitchenReader } from "../src/neon-staff-kitchen-reader.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  NOTES_READ_LIMIT,
  ROMANIAN_CEDILLA_LETTERS,
  ROMANIAN_COMMA_BELOW_LETTERS,
  StaffKitchenReaderError,
} from "../src/staff-kitchen-reader.js";
import type { StaffKitchenReaderFailure } from "../src/staff-kitchen-reader.js";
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
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The text of the statements `NeonStaffKitchenReader` sends, read as the driver receives them, with no database. What a
 * statement does with a row is the live file's to show (`neon-staff-kitchen-reader.live.test.ts`, which runs over the
 * owner credential and so cannot see a privilege); this file pins what the live file cannot: that no statement names a
 * column the application role may not select, that none writes, and that the visibility clauses are in the text.
 */
const DESIGN_ID = "D".repeat(21);
const CEDILLA_S = ROMANIAN_CEDILLA_LETTERS.charAt(0);
const CEDILLA_T = ROMANIAN_CEDILLA_LETTERS.charAt(2);
const COMMA_BELOW_S = ROMANIAN_COMMA_BELOW_LETTERS.charAt(0);
const COMMA_BELOW_T = ROMANIAN_COMMA_BELOW_LETTERS.charAt(2);
const OPERATIONS = ["listPage", "countChanged", "readOne"] as const;
const NOTHING_FOUND = [{ total: 0, changed_count: 0, id: null }];
const LEAK = "LEAK-MARKER-w6d";
const READABLE_ACCOUNT_COLUMNS = ["id", "email", "name", "phone"];
/** The column every statement now names beside its keys; M18 W5's grant lets the application role select it. */
const ORGANIZATION_COLUMN = "organization_id";
/**
 * An id no other value of these statements can equal (a page size, an offset, a limit), so a value found is the
 * organization.
 */
const ORGANIZATION = parseOrganizationId(4242);
const CONTEXT_STATEMENT = "select set_config('app.org_id', ?::text, true)";
const ORGANIZATION_CONJUNCT = "organization_id = ?::bigint";

function squashedEffectiveSeenRevision(): string {
  return EFFECTIVE_SEEN_REVISION.replace(/\s+/g, " ").trim().toLowerCase();
}

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

function newReader(): NeonStaffKitchenReader {
  return new NeonStaffKitchenReader(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** What `value` is once the organization's own values are set aside: the reader's other values, in order. */
function valuesBesidesOrganization(statement: SentQuery): readonly unknown[] {
  return statement.values.filter((value) => value !== ORGANIZATION);
}

/** How many times the statement names the organization: in its text and among its values, which must agree. */
function organizationConjunctsOf(statement: SentQuery): number {
  const inText = normalised(statement).split(ORGANIZATION_CONJUNCT).length - 1;
  const inValues = statement.values.filter(
    (value) => value === ORGANIZATION,
  ).length;
  expect(inValues).toBe(inText);
  return inText;
}

function aQuery(overrides: Partial<StaffKitchenQuery> = {}): StaffKitchenQuery {
  return { segment: "sent", status: null, search: null, page: 1, ...overrides };
}

/**
 * The statements one call sent after its context statement, from the one transaction it sent: every read is one
 * executor transaction, with the context statement first and no statement sent on its own.
 */
function sentAfterContext(): readonly SentQuery[] {
  const [transaction, ...others] = queryDriver.transactions;
  if (
    transaction === undefined ||
    others.length > 0 ||
    queryDriver.statements.length > 0
  ) {
    throw new Error("the call did not send exactly one transaction");
  }
  const [context, ...statements] = transaction.statements;
  expect(context && normalised(context)).toBe(CONTEXT_STATEMENT);
  expect(context?.values).toEqual([ORGANIZATION]);
  return statements;
}

function loneStatement(): SentQuery {
  const [statement, ...others] = sentAfterContext();
  if (statement === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one statement");
  }
  return statement;
}

/** The reply of `readOne`'s one transaction: the context statement's, the kitchen's, then the notes'. */
function answerReadOneWith(kitchenRows: unknown, noteRows: unknown = []) {
  answerTransactionWith([[], kitchenRows, noteRows]);
}

async function sentByList(
  query: StaffKitchenQuery,
  rows: unknown = NOTHING_FOUND,
): Promise<SentQuery> {
  resetQueryDriver();
  answerQueryWith(rows);
  await newReader().listPage(query, "sent-or-owned");
  return loneStatement();
}

/** The two statements `readOne` sends for a kitchen that is found: the kitchen's, then its notes. */
async function sentByFoundReadOne(): Promise<{
  readonly kitchen: SentQuery;
  readonly notes: SentQuery;
}> {
  resetQueryDriver();
  answerReadOneWith([aKitchenRow()]);
  await newReader().readOne(DESIGN_ID, "sent-or-owned");
  const [kitchen, notes, ...others] = sentAfterContext();
  if (kitchen === undefined || notes === undefined || others.length > 0) {
    throw new Error("readOne did not send exactly two statements");
  }
  return { kitchen, notes };
}

function aNoteRow() {
  return {
    id: "note-0",
    body: "a note",
    created_ms: "1790000000000",
    author_id: "S".repeat(21),
    author_email: null,
    author_name: null,
  };
}

function aKitchenRow(overrides: Record<string, unknown> = {}) {
  return {
    id: DESIGN_ID,
    name: null,
    schema_version: 5,
    document: {},
    revision: "7",
    is_changed_since_seen: false,
    is_sent: true,
    is_hidden: false,
    sent_ms: "1790000000000",
    updated_ms: "1790000000000",
    client_id: null,
    client_email: null,
    client_name: null,
    client_phone: null,
    client_address: null,
    request_ms: null,
    priced_total_minor: null,
    priced_currency: null,
    priced_cabinet_lines: [],
    sent_schema_version: null,
    sent_document: null,
    stored_status: null,
    changed_by_id: null,
    changed_ms: null,
    changed_by_email: null,
    changed_by_name: null,
    ...overrides,
  };
}

function aListedRow(overrides: Record<string, unknown> = {}) {
  return {
    total: 1,
    changed_count: 0,
    id: DESIGN_ID,
    name: null,
    is_sent: true,
    is_hidden: false,
    is_changed: false,
    seen_ms: null,
    sent_ms: "1790000000000",
    updated_ms: "1790000000000",
    client_id: null,
    client_email: null,
    client_name: null,
    client_phone: null,
    stored_status: null,
    ...overrides,
  };
}

async function failureOf(
  call: () => Promise<unknown>,
): Promise<StaffKitchenReaderError> {
  const failure = await rejectionOf(call());
  expect(failure).toBeInstanceOf(StaffKitchenReaderError);
  return failure as StaffKitchenReaderError;
}

/** The columns `0008` lets the application role select, read from its header. */
function readableSubmissionColumns(): readonly string[] {
  const migration = readFileSync(
    join(
      import.meta.dirname,
      "../src/migrations/0008_create_contact_submissions.sql",
    ),
    "utf8",
  );
  const group = /first group below:([^.]*)\./s.exec(migration)?.[1] ?? "";
  return [...group.matchAll(/`(\w+)`/g)].map(([, column]) => column ?? "");
}

function columnsReferencedThrough(alias: string, text: string): Set<string> {
  const pattern = new RegExp(`\\b${alias}\\.(\\w+|\\*)`, "g");
  return new Set([...text.matchAll(pattern)].map(([, column]) => column ?? ""));
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("the list statement", () => {
  it("is one select, sent in the one transaction of the call and under the organization's context statement", async () => {
    await sentByList(aQuery());

    expect(queryDriver.statements).toHaveLength(0);
    expect(queryDriver.transactions).toHaveLength(1);
    expect(loneStatement()).toBeDefined();
  });

  it("excludes a kitchen its client deleted and does not exclude one its client hid", async () => {
    const text = normalised(await sentByList(aQuery()));

    expect(text).toContain(
      "where d.organization_id = ?::bigint and d.deleted_by_client_at is null",
    );
    expect(text).not.toContain("hidden_by_client_at is null");
    expect(text).toContain("(m.hidden_by_client_at is not null) as is_hidden");
  });

  it("states each segment's membership: sent is any sent kitchen, drafts an unsent kitchen of an account, all the union", async () => {
    const text = normalised(await sentByList(aQuery()));

    expect(text).toContain("when 'sent' then d.sent_at is not null");
    expect(text).toContain(
      "when 'drafts' then d.sent_at is null and d.account_id is not null",
    );
    expect(text).toContain(
      "when 'all' then d.sent_at is not null or d.account_id is not null",
    );
  });

  it("walks sent_at in the sent segment and updated_at in the others, ties by id, and repeats the order outside the lateral join", async () => {
    const text = normalised(await sentByList(aQuery()));

    expect(text).toContain(
      "case when ?::text = 'sent' then d.sent_at else d.updated_at end as sorted_at",
    );
    expect(text).toContain(
      "order by m.is_changed desc, m.sorted_at desc, m.id desc limit",
    );
    expect(
      text.endsWith(
        "order by p.is_changed desc nulls last, p.sorted_at desc nulls last, p.id desc",
      ),
    ).toBe(true);
  });

  it("puts the kitchens changed after seen first, inside the page's own order and again outside the lateral join", async () => {
    const text = normalised(await sentByList(aQuery()));

    expect(text.indexOf("order by m.is_changed desc")).toBeGreaterThan(-1);
    expect(text.indexOf("m.is_changed desc, m.sorted_at desc")).toBeGreaterThan(
      text.indexOf("from matching m"),
    );
    expect(text).toContain("(c.id is not null) as is_changed");
  });

  it("reads when staff last saw each kitchen from the seen row, unless the mark is above the kitchen's own revision, and joins it once", async () => {
    const text = normalised(await sentByList(aQuery()));

    expect(text).toContain(
      "case when seen.seen_revision <= d.revision then seen.seen_at end as seen_at",
    );
    expect(text).toContain(
      "left join design_staff_seen seen on seen.organization_id = ?::bigint and seen.design_id = d.id left join changed c on c.id = d.id",
    );
    expect(text).toContain("case when m.seen_at is null then null");
    expect(text).toContain("as seen_ms");
    expect(text).toContain("p.is_changed, p.seen_ms,");
  });

  it("judges changed after seen once, in SQL, over sent kitchens its client has not deleted: the revision against the seen mark, else the latest submission's", async () => {
    const text = normalised(await sentByList(aQuery()));

    expect(text).toContain(
      "changed as ( select d.id from designs d " +
        "left join design_staff_seen seen on seen.organization_id = ?::bigint and seen.design_id = d.id " +
        "left join latest_submission latest on latest.design_id = d.id " +
        "where d.organization_id = ?::bigint and d.deleted_by_client_at is null and d.sent_at is not null " +
        `and d.revision <> ${EFFECTIVE_SEEN_REVISION} )`,
    );
    expect(text).toContain(
      "latest_submission as ( select distinct on (cs.design_id) cs.design_id, cs.design_revision from contact_submissions cs " +
        "where cs.organization_id = ?::bigint and cs.design_id is not null " +
        "order by cs.design_id, cs.created_at desc, cs.client_request_id desc )",
    );
  });

  it("counts the changed kitchens whatever the query asks, from the same CTE the filter reads, in the snapshot of the page", async () => {
    const text = normalised(await sentByList(aQuery()));

    expect(text).toContain(
      "(select count(*)::int from changed) as changed_count",
    );
    expect(text).toContain("and (not ?::boolean or c.id is not null)");
    expect(text).toContain("left join changed c on c.id = d.id");
  });

  it.each([
    { onlyChanged: true, sent: true },
    { onlyChanged: false, sent: false },
    { onlyChanged: undefined, sent: false },
  ])(
    "passes onlyChanged $onlyChanged as the boolean $sent just before the page size, and never in the text",
    async ({ onlyChanged, sent }) => {
      const statement = await sentByList(
        aQuery(onlyChanged === undefined ? {} : { onlyChanged }),
      );

      expect(valuesBesidesOrganization(statement).at(-3)).toBe(sent);
      expect(statement.text).not.toContain("onlyChanged");
    },
  );

  it("is the same text whether or not the changed kitchens alone are asked for", async () => {
    const asked = (await sentByList(aQuery({ onlyChanged: true }))).text;
    const notAsked = (await sentByList(aQuery())).text;

    expect(asked).toBe(notAsked);
  });

  it("joins accounts and the status table on the left only, so a kitchen with no account stays", async () => {
    const text = normalised(await sentByList(aQuery()));

    const joins = text.match(/\b\w+ join\b/g) ?? [];
    expect(joins.every((join) => join === "left join")).toBe(true);
    expect(text).toContain(
      "left join accounts a on a.organization_id = ?::bigint and a.id = d.account_id",
    );
    expect(text).toContain(
      "left join design_request_states s on s.organization_id = ?::bigint and s.design_id = d.id",
    );
    expect(text).not.toMatch(/\b(inner|right|full|cross) join\b/);
  });

  it("counts a sent kitchen with no saved status as new when it filters by status", async () => {
    const statement = await sentByList(aQuery({ status: "contacted" }));

    expect(normalised(statement)).toContain(
      "coalesce(s.status, ?::text) = ?::text",
    );
    expect(statement.values).toContain(INITIAL_REQUEST_STATUS);
  });

  it("searches the client's e-mail normal form and name case-insensitively, with an explicit backslash escape", async () => {
    const text = normalised(await sentByList(aQuery({ search: "ana" })));

    expect(text).toContain(
      "a.email_normal_form ilike ?::text escape '\\' or translate(a.name, ?::text, ?::text) ilike ?::text escape '\\'",
    );
    expect(text).not.toContain("d.name ilike");
    expect(text).not.toContain("reference");
  });

  it.each([
    ["a percent sign", "50%", "%50\\%%"],
    ["an underscore", "a_b", "%a\\_b%"],
    ["a backslash", "a\\b", "%a\\\\b%"],
    ["a backslash before a percent sign", "a\\%", "%a\\\\\\%%"],
    ["plain text", "ana", "%ana%"],
  ])(
    "passes %s in the search as an escaped literal",
    async (_label, search, pattern) => {
      const values = valuesBesidesOrganization(
        await sentByList(aQuery({ search })),
      );

      const [emailPattern, namePattern] = [values[6], values[10]];

      expect(values[7]).toBe(emailPattern);
      expect(emailPattern).toBe(pattern);
      expect(namePattern).toBe(pattern);
      expect(values).not.toContain(search);
    },
  );

  it("binds false for the unsent-kitchens conjunct under sent-only, in the list and in the kitchen's statement", async () => {
    resetQueryDriver();
    answerQueryWith(NOTHING_FOUND);
    await newReader().listPage(aQuery(), "sent-only");
    const list = loneStatement();
    resetQueryDriver();
    answerReadOneWith([aKitchenRow()]);
    await newReader().readOne(DESIGN_ID, "sent-only");
    const [kitchen] = sentAfterContext();
    if (kitchen === undefined) throw new Error("no statement sent");

    expect(valuesBesidesOrganization(list).slice(0, 3)).toEqual([
      "sent",
      "sent",
      false,
    ]);
    expect(valuesBesidesOrganization(kitchen).at(-1)).toBe(false);
  });

  it("passes a search of none as nulls so no pattern is applied", async () => {
    const values = valuesBesidesOrganization(
      await sentByList(aQuery({ search: null })),
    );

    expect(values).toEqual([
      "sent",
      "sent",
      true,
      null,
      INITIAL_REQUEST_STATUS,
      null,
      null,
      null,
      ROMANIAN_CEDILLA_LETTERS,
      ROMANIAN_COMMA_BELOW_LETTERS,
      null,
      false,
      STAFF_KITCHEN_PAGE_SIZE,
      0,
    ]);
  });

  it("passes the segment, status, search and the page's offset as values and nothing as text", async () => {
    const statement = await sentByList(
      aQuery({ segment: "sent", status: "closed", search: "ana", page: 3 }),
    );

    expect(valuesBesidesOrganization(statement)).toEqual([
      "sent",
      "sent",
      true,
      "closed",
      INITIAL_REQUEST_STATUS,
      "closed",
      "%ana%",
      "%ana%",
      ROMANIAN_CEDILLA_LETTERS,
      ROMANIAN_COMMA_BELOW_LETTERS,
      "%ana%",
      false,
      STAFF_KITCHEN_PAGE_SIZE,
      staffKitchenOffsetOf(3),
    ]);
    expect(statement.text).not.toContain("closed");
    expect(statement.text).not.toContain("ana");
  });

  it("casts the offset to bigint so the last countable page is an empty page and not an overflow", async () => {
    const lastPage = Math.floor(
      Number.MAX_SAFE_INTEGER / STAFF_KITCHEN_PAGE_SIZE,
    );

    const statement = await sentByList(aQuery({ page: lastPage }));

    expect(normalised(statement)).toContain("offset ?::bigint");
    expect(statement.values.at(-1)).toBe(staffKitchenOffsetOf(lastPage));
  });

  it("folds the cedilla letters of the typed search and of the stored name by parameters, not literals", async () => {
    const search = `${CEDILLA_S}erban ${CEDILLA_T}aru`;
    const statement = await sentByList(aQuery({ search }));
    const values = valuesBesidesOrganization(statement);

    expect(values[10]).toBe(`%${COMMA_BELOW_S}erban ${COMMA_BELOW_T}aru%`);
    expect(values.slice(8, 10)).toEqual([
      ROMANIAN_CEDILLA_LETTERS,
      ROMANIAN_COMMA_BELOW_LETTERS,
    ]);
    expect(statement.text).not.toMatch(
      new RegExp(
        `[${ROMANIAN_CEDILLA_LETTERS}${ROMANIAN_COMMA_BELOW_LETTERS}]`,
      ),
    );
    expect(values[6]).toBe(`%${search}%`);
  });

  it("reads each kitchen's document for the page only, joined back after the count", async () => {
    const text = normalised(await sentByList(aQuery()));

    expect(text).toContain(
      "left join designs kitchen on kitchen.organization_id = ?::bigint and kitchen.id = m.id",
    );
    expect(text).toContain("kitchen.schema_version, kitchen.document");
    expect(text).not.toContain("d.document");
  });

  it("reads each instant as epoch milliseconds clamped to what a Date holds", async () => {
    const text = normalised(await sentByList(aQuery()));

    const clamp = (column: string) =>
      `floor(least( greatest(extract(epoch from ${column}) * 1000, -8640000000000000), 8640000000000000 ))::bigint::text`;
    expect(text).toContain(clamp("m.updated_at"));
    expect(text).toContain(
      `case when m.sent_at is null then null else ${clamp("m.sent_at")} end as sent_ms`,
    );
  });

  it("reads the client's id, e-mail, name and phone, and neither selects nor searches the postal address, a credential or a token", async () => {
    const text = normalised(await sentByList(aQuery({ search: "ana" })));

    expect(columnsReferencedThrough("a", text)).toEqual(
      new Set([
        ...READABLE_ACCOUNT_COLUMNS,
        "email_normal_form",
        ORGANIZATION_COLUMN,
      ]),
    );
    for (const forbidden of [
      "address",
      "password",
      "role",
      "token",
      "visitor",
      "hash",
    ]) {
      expect(text).not.toContain(forbidden);
    }
  });
});

describe("the changed-count statement", () => {
  it("names no postal address, and reads no account at all", async () => {
    resetQueryDriver();
    answerQueryWith([{ changed_count: 0 }]);
    await newReader().countChanged();

    const text = normalised(loneStatement());

    expect(text).not.toContain("address");
    expect(text).not.toContain("accounts");
  });
});

describe("the statements for one kitchen", () => {
  it("sends nothing for a malformed id and answers it as none", async () => {
    for (const malformed of ["", "a/b", "x".repeat(65), "a b"]) {
      const reading = await newReader().readOne(malformed, "sent-or-owned");

      expect(reading).toStrictEqual({ kind: "none" });
    }
    expect(everySentQuery()).toHaveLength(0);
  });

  it("answers none, and returns no note it was sent, for a kitchen it does not find", async () => {
    answerReadOneWith([], [aNoteRow()]);

    const reading = await newReader().readOne(DESIGN_ID, "sent-or-owned");

    expect(reading).toStrictEqual({ kind: "none" });
  });

  it("sends the kitchen's statement and the notes' in one transaction, so the two share one round trip", async () => {
    answerReadOneWith([aKitchenRow()]);

    await newReader().readOne(DESIGN_ID, "sent-or-owned");

    expect(queryDriver.statements).toHaveLength(0);
    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.transactions[0]?.statements).toHaveLength(3);
  });

  it("refuses a kitchen its client deleted and a visitor's unsent draft, and reads one its client hid", async () => {
    const { kitchen } = await sentByFoundReadOne();
    const text = normalised(kitchen);

    expect(text).toContain(
      "where d.id = ? and d.organization_id = ?::bigint and d.deleted_by_client_at is null",
    );
    expect(text).toContain(
      "and (d.sent_at is not null or d.account_id is not null)",
    );
    expect(text).not.toContain("hidden_by_client_at is null");
    expect(valuesBesidesOrganization(kitchen)).toEqual([
      MAX_IDENTIFIER_LENGTH,
      MAX_PLACEMENTS,
      DESIGN_ID,
      true,
    ]);
  });

  it("takes the notes of the kitchen newest first with the id as the tie-break", async () => {
    const { notes } = await sentByFoundReadOne();
    const text = normalised(notes);

    expect(text).toContain(
      "where n.organization_id = ?::bigint and n.design_id = ?",
    );
    expect(text).toContain(
      "order by n.created_at desc, n.id desc limit ?::int",
    );
    expect(valuesBesidesOrganization(notes)).toEqual([
      DESIGN_ID,
      NOTES_READ_LIMIT + 1,
    ]);
  });

  it("names only columns of contact_submissions that the application role may select", async () => {
    const { kitchen } = await sentByFoundReadOne();
    const text = normalised(kitchen);

    const granted = readableSubmissionColumns();
    expect(granted).toHaveLength(7);
    const referenced = columnsReferencedThrough("cs", text);
    expect(referenced.size).toBeGreaterThan(0);
    for (const column of referenced) {
      expect([
        ...granted,
        ...COLUMNS_ADDED_BY_0026,
        ORGANIZATION_COLUMN,
      ]).toContain(column);
    }
  });

  it("does not select the request's reference, which no screen shows", async () => {
    const { kitchen } = await sentByFoundReadOne();

    expect(normalised(kitchen)).not.toMatch(/\breference\b/);
  });

  it("reads of the snapshot `priced` the total, the currency and the cabinet lines alone, and never the snapshot whole", async () => {
    const { kitchen } = await sentByFoundReadOne();
    const text = normalised(kitchen);

    const pricedReads = [...text.matchAll(/\bcs\.priced (->>?) '(\w+)'/g)].map(
      ([, operator, member]) => `${operator ?? ""} ${member ?? ""}`,
    );
    expect(pricedReads.sort()).toEqual([
      "-> currency",
      "-> lines",
      "-> lines",
      "-> totalminor",
      "->> currency",
      "->> totalminor",
    ]);
    expect(text.match(/\bpriced\b/g)).toHaveLength(6);
  });

  it("projects the stored lines in SQL to the placement id and the amount of the cabinet lines only, in the snapshot's order, at most MAX_PLACEMENTS", async () => {
    const { kitchen } = await sentByFoundReadOne();
    const text = normalised(kitchen);

    expect(text).toContain(
      "jsonb_build_object( 'placementid', stored.line -> 'placementid', 'amountminor', stored.line -> 'amountminor' ) order by stored.item_number",
    );
    expect(text).toContain("where entry.line ->> 'kind' = 'cabinet'");
    expect(text).toContain("order by entry.item_number limit ?::int");
    expect(valuesBesidesOrganization(kitchen).slice(0, 2)).toEqual([
      MAX_IDENTIFIER_LENGTH,
      MAX_PLACEMENTS,
    ]);
    expect(text).toContain(
      "and jsonb_typeof(entry.line -> 'placementid') = 'string' and length(entry.line ->> 'placementid') <= ?::int order by entry.item_number limit ?::int",
    );
    expect(text).toContain(
      "case when jsonb_typeof(cs.priced -> 'lines') = 'array' then cs.priced -> 'lines' else '[]'::jsonb end",
    );
  });

  it("judges the kitchen's own changed flag in the statement that reads its revision, for a sent kitchen only", async () => {
    const { kitchen } = await sentByFoundReadOne();
    const text = normalised(kitchen);

    expect(text).toContain("d.revision::text as revision");
    expect(text).toContain(
      `(d.sent_at is not null and coalesce(d.revision <> ${EFFECTIVE_SEEN_REVISION}, false)) as is_changed_since_seen`,
    );
    expect(text).toContain(
      "left join design_staff_seen seen on seen.organization_id = ?::bigint and seen.design_id = d.id",
    );
  });

  it("never selects every column of a joined table or a row as one value", async () => {
    const { kitchen, notes } = await sentByFoundReadOne();

    for (const statement of [kitchen, notes]) {
      const text = normalised(statement);
      expect(text).not.toMatch(/\bselect \*/);
      expect(text).not.toMatch(/\b\w+\.\*/);
      expect(text).not.toMatch(/to_jsonb\(|row_to_json\(|to_json\(|json_agg\(/);
    }
  });

  it("names none of the request's personal columns anywhere in the statement", async () => {
    const { kitchen } = await sentByFoundReadOne();
    const text = normalised(kitchen);

    for (const personal of [
      "phone_normal_form",
      "locality",
      "channel",
      "consent_text_version",
      "payload_digest",
    ]) {
      expect(text).not.toContain(personal);
    }
    expect(text).not.toMatch(
      /\bcs\.(name|phone|email|locale|intent|design_document)\b/,
    );
  });

  it("takes the latest request by time then request id, and the newest unrevoked copy of that request", async () => {
    const { kitchen } = await sentByFoundReadOne();
    const text = normalised(kitchen);

    expect(text).toContain(
      "from contact_submissions cs where cs.organization_id = ?::bigint and cs.design_id = d.id order by cs.created_at desc, cs.client_request_id desc limit 1",
    );
    expect(text).toContain(
      "from contact_submission_views csv where csv.organization_id = ?::bigint and csv.client_request_id = latest.client_request_id and csv.revoked_at is null order by csv.created_at desc, csv.token_hash desc limit 1",
    );
  });

  it("selects only the schema version and document of a copy, never its token hash", async () => {
    const { kitchen } = await sentByFoundReadOne();
    const text = normalised(kitchen);

    expect(columnsReferencedThrough("csv", text)).toEqual(
      new Set([
        "schema_version",
        "design_document",
        "client_request_id",
        "revoked_at",
        "created_at",
        "token_hash",
        ORGANIZATION_COLUMN,
      ]),
    );
    const selectList = text.slice(0, text.indexOf(" from designs d "));
    expect(selectList).not.toContain("token_hash");
    expect(text.match(/token_hash/g)).toHaveLength(1);
  });

  it("reads the client's e-mail, name, phone and postal address, and the account-behind-a-change's and the author's e-mail and name only", async () => {
    const { kitchen, notes } = await sentByFoundReadOne();

    for (const [alias, statement, expected] of [
      [
        "a",
        kitchen,
        [...READABLE_ACCOUNT_COLUMNS, "address", ORGANIZATION_COLUMN],
      ],
      ["changer", kitchen, ["id", "email", "name", ORGANIZATION_COLUMN]],
      ["author", notes, ["id", "email", "name", ORGANIZATION_COLUMN]],
    ] as const) {
      expect(columnsReferencedThrough(alias, normalised(statement))).toEqual(
        new Set(expected),
      );
    }
    for (const forbidden of ["password", "email_normal_form"]) {
      expect(normalised(kitchen)).not.toContain(forbidden);
      expect(normalised(notes)).not.toContain(forbidden);
    }
    expect(normalised(notes)).not.toContain("address");
  });
});

describe("every statement is a read", () => {
  it("sends only selects, after the context statement, one transaction per operation", async () => {
    resetQueryDriver();
    answerQueryWith(NOTHING_FOUND);
    answerQueryWith([{ changed_count: 0 }]);
    answerReadOneWith([aKitchenRow()]);

    await newReader().listPage(aQuery(), "sent-or-owned");
    await newReader().countChanged();
    await newReader().readOne(DESIGN_ID, "sent-or-owned");

    expect(queryDriver.statements).toHaveLength(0);
    expect(queryDriver.transactions).toHaveLength(OPERATIONS.length);
    const sent = queryDriver.transactions.flatMap(({ statements }) =>
      statements.slice(1),
    );
    expect(sent).toHaveLength(4);
    for (const statement of sent) {
      const text = normalised(statement);
      expect(text).toMatch(/^(with .*)?select /);
      expect(text).not.toMatch(
        /\b(insert|update|delete|truncate|alter|drop|create|grant|copy)\b/,
      );
      expect(text).not.toMatch(/\bfor (update|share|no key update)\b/);
    }
  });

  it("asks for no isolation level and no signal, and the executor's default repeat is the policy of every operation", async () => {
    resetQueryDriver();
    answerQueryWith(NOTHING_FOUND);
    answerQueryWith([{ changed_count: 0 }]);
    answerReadOneWith([aKitchenRow()]);

    await newReader().listPage(aQuery(), "sent-or-owned");
    await newReader().countChanged();
    await newReader().readOne(DESIGN_ID, "sent-or-owned");

    expect(queryDriver.transactions.map(({ options }) => options)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("the organization every statement names", () => {
  /**
   * Every alias of a table the statement joins on the left, with the table's key the join states beside the
   * organization.
   */
  const LEFT_JOINED_BY_STATEMENT = {
    list: [
      ["a", "id"],
      ["s", "design_id"],
      ["seen", "design_id"],
      ["kitchen", "id"],
    ],
    kitchen: [
      ["a", "id"],
      ["s", "design_id"],
      ["seen", "design_id"],
      ["changer", "id"],
    ],
    notes: [["author", "id"]],
  } as const;

  function expectOrganizationOnlyInOnClauses(
    text: string,
    joined: readonly (readonly [string, string])[],
  ) {
    for (const [alias, key] of joined) {
      expect(text, alias).toContain(
        `on ${alias}.organization_id = ?::bigint and ${alias}.${key} = `,
      );
      const everywhere = (
        text.match(new RegExp(`\\b${alias}\\.organization_id`, "g")) ?? []
      ).length;
      expect(everywhere, `${alias} outside its on clause`).toBe(1);
    }
  }

  it("is named by every table the list reads: the requests, the kitchens, and each join's on, eight times in all", async () => {
    const statement = await sentByList(aQuery());
    const text = normalised(statement);

    expect(organizationConjunctsOf(statement)).toBe(8);
    expect(text).toContain("where cs.organization_id = ?::bigint");
    expect(text).toContain("where d.organization_id = ?::bigint");
    expect(text.split("where d.organization_id = ?::bigint")).toHaveLength(3);
    expectOrganizationOnlyInOnClauses(
      text,
      LEFT_JOINED_BY_STATEMENT.list.filter(([alias]) => alias !== "seen"),
    );
  });

  it("is named by the seen mark's join of both the changed CTE and the list, so a mark of another organization is never read", async () => {
    const text = normalised(await sentByList(aQuery()));

    const seenJoins = text.split(
      "left join design_staff_seen seen on seen.organization_id = ?::bigint and seen.design_id = d.id",
    );
    expect(seenJoins).toHaveLength(3);
  });

  it("is named by the count's requests, kitchens and seen marks, three times in all", async () => {
    resetQueryDriver();
    answerQueryWith([{ changed_count: 0 }]);
    await newReader().countChanged();
    const statement = loneStatement();
    const text = normalised(statement);

    expect(organizationConjunctsOf(statement)).toBe(3);
    expect(text).toContain("where cs.organization_id = ?::bigint");
    expect(text).toContain("where d.organization_id = ?::bigint");
    expect(text).toContain(
      "left join design_staff_seen seen on seen.organization_id = ?::bigint and seen.design_id = d.id",
    );
  });

  it("is named by every table a kitchen's reading touches, seven times in all, each left join's on and not its where", async () => {
    const { kitchen } = await sentByFoundReadOne();
    const text = normalised(kitchen);

    expect(organizationConjunctsOf(kitchen)).toBe(7);
    expect(text).toContain("and d.organization_id = ?::bigint and");
    expect(text).toContain(
      "from contact_submissions cs where cs.organization_id = ?::bigint",
    );
    expect(text).toContain(
      "from contact_submission_views csv where csv.organization_id = ?::bigint",
    );
    expectOrganizationOnlyInOnClauses(text, LEFT_JOINED_BY_STATEMENT.kitchen);
  });

  it("is named by the notes and by their authors' join, twice in all", async () => {
    const { notes } = await sentByFoundReadOne();

    expect(organizationConjunctsOf(notes)).toBe(2);
    expectOrganizationOnlyInOnClauses(
      normalised(notes),
      LEFT_JOINED_BY_STATEMENT.notes,
    );
  });

  it("is the executor's, set in the context statement that precedes every call's own statements", async () => {
    resetQueryDriver();
    answerQueryWith(NOTHING_FOUND);
    await newReader().listPage(aQuery(), "sent-or-owned");

    const [context] = queryDriver.transactions[0]?.statements ?? [];

    expect(context && normalised(context)).toBe(CONTEXT_STATEMENT);
    expect(context?.values).toEqual([ORGANIZATION]);
  });
});

describe("a transient failure of a read", () => {
  const EMPTY_REPLY = "Unexpected end of JSON input";

  async function afterRepeat<Result>(call: () => Promise<Result>) {
    vi.useFakeTimers();
    try {
      const pending = call();
      await vi.advanceTimersByTimeAsync(500);
      return await pending;
    } finally {
      vi.useRealTimers();
    }
  }

  it("is repeated by the executor's default for the list, the count and a kitchen, each answered by the second send", async () => {
    resetQueryDriver();
    failQueryWith(new SyntaxError(EMPTY_REPLY));
    answerQueryWith(NOTHING_FOUND);
    failQueryWith(new SyntaxError(EMPTY_REPLY));
    answerQueryWith([{ changed_count: 4 }]);
    failQueryWith(new SyntaxError(EMPTY_REPLY));
    answerReadOneWith([aKitchenRow()]);

    const page = await afterRepeat(() =>
      newReader().listPage(aQuery(), "sent-or-owned"),
    );
    const count = await afterRepeat(() => newReader().countChanged());
    const reading = await afterRepeat(() =>
      newReader().readOne(DESIGN_ID, "sent-or-owned"),
    );

    expect([page.total, count, reading.kind]).toEqual([0, 4, "found"]);
    expect(queryDriver.transactions).toHaveLength(6);
  });
});

describe("a query the reader refuses before any statement", () => {
  it.each([
    ["a page of zero", aQuery({ page: 0 })],
    ["a page that is not whole", aQuery({ page: 1.5 })],
    [
      "a page whose rows cannot be counted",
      aQuery({ page: Number.MAX_SAFE_INTEGER }),
    ],
    [
      "a status under the drafts segment",
      aQuery({ segment: "drafts", status: "new" }),
    ],
    [
      "a status under the all segment",
      aQuery({ segment: "all", status: "new" }),
    ],
    [
      "a status outside the list",
      aQuery({ status: "from-a-later-build" as never }),
    ],
    ["a segment outside the list", aQuery({ segment: "everything" as never })],
    ["a search of 101 code points", aQuery({ search: "a".repeat(101) })],
    ["a search holding a NUL", aQuery({ search: "a\u0000b" })],
    ["an empty search", aQuery({ search: "" })],
  ])("refuses %s", async (_label, query) => {
    const failure = await failureOf(() =>
      newReader().listPage(query, "sent-or-owned"),
    );

    expect(failure.failure).toBe("invalid-query");
    expect(everySentQuery()).toHaveLength(0);
  });

  it("accepts a search of exactly 100 code points, counted in code points and not code units", async () => {
    answerQueryWith(NOTHING_FOUND);

    await newReader().listPage(
      aQuery({ search: "\u{1F373}".repeat(100) }),
      "sent-or-owned",
    );

    expect(everySentQuery()).toHaveLength(2);
  });
});

describe("a reply that is not what the statements name", () => {
  it.each([
    ["no rows at all", []],
    ["rows that are not objects", ["x"]],
    ["a total that is not a count", [{ total: "1", id: null }]],
    ["a negative total", [{ total: -1, id: null }]],
    ["a kitchen without a boolean mark", [aListedRow({ is_sent: "yes" })]],
    ["a sent time that is not milliseconds", [aListedRow({ sent_ms: "1.5" })]],
    [
      "an empty page mixed with a kitchen",
      [{ total: 2, id: null }, aListedRow()],
    ],
    [
      "more kitchens than a page",
      Array.from({ length: STAFF_KITCHEN_PAGE_SIZE + 1 }, () =>
        aListedRow({ total: 21 }),
      ),
    ],
    [
      "a client e-mail that is not text",
      [aListedRow({ client_id: DESIGN_ID, client_email: 7 })],
    ],
  ])("reads %s as an unexpected answer on the list", async (_label, rows) => {
    const failure = await failureOf(async () => {
      answerQueryWith(rows);
      return newReader().listPage(aQuery(), "sent-or-owned");
    });

    expect(failure.failure).toBe("unexpected-answer");
  });

  it.each([
    ["two kitchens for one id", [aKitchenRow(), aKitchenRow()]],
    ["a kitchen without a boolean mark", [aKitchenRow({ is_hidden: null })]],
    [
      "a request time that is not milliseconds",
      [aKitchenRow({ request_ms: "soon" })],
    ],
    [
      "a saved status with no one behind it",
      [
        aKitchenRow({
          stored_status: "closed",
          changed_by_id: null,
          changed_ms: "1790000000000",
        }),
      ],
    ],
  ])(
    "reads %s as an unexpected answer on one kitchen",
    async (_label, rows) => {
      const failure = await failureOf(async () => {
        answerReadOneWith(rows);
        return newReader().readOne(DESIGN_ID, "sent-or-owned");
      });

      expect(failure.failure).toBe("unexpected-answer");
    },
  );

  it("reads a note without an author id as an unexpected answer", async () => {
    answerReadOneWith(
      [aKitchenRow()],
      [{ id: DESIGN_ID, body: "x", created_ms: "1", author_account_id: null }],
    );

    const failure = await failureOf(() =>
      newReader().readOne(DESIGN_ID, "sent-or-owned"),
    );

    expect(failure.failure).toBe("unexpected-answer");
  });
});

describe("a failure of the database", () => {
  const SQLSTATE_TO_KIND: readonly (readonly [
    string,
    string,
    StaffKitchenReaderFailure,
  ])[] = [
    ["42P01", "a table is missing", "unavailable"],
    ["42501", "the role lacks a grant", "unavailable"],
    ["57014", "a statement timeout", "database"],
    ["23505", "a unique violation", "database"],
    ["08006", "a lost connection", "database"],
  ];

  it.each(SQLSTATE_TO_KIND)(
    "reads SQLSTATE %s (%s) on the list as %s",
    async (code, _why, kind) => {
      failQueryWith(
        Object.assign(new Error("driver text with a secret"), { code }),
      );

      const failure = await failureOf(() =>
        newReader().listPage(aQuery(), "sent-or-owned"),
      );

      expect(failure.failure).toBe(kind);
      expect(failure.cause).toEqual({ name: "Error", code });
    },
  );

  it.each(SQLSTATE_TO_KIND)(
    "reads SQLSTATE %s (%s) on one kitchen as %s",
    async (code, _why, kind) => {
      failQueryWith(
        Object.assign(new Error("driver text with a secret"), { code }),
      );

      const failure = await failureOf(() =>
        newReader().readOne(DESIGN_ID, "sent-or-owned"),
      );

      expect(failure.failure).toBe(kind);
      expect(failure.operation).toBe("read a staff kitchen");
    },
  );

  it("reads a reply that holds the kitchen's rows and not the notes' as an unexpected answer, never as a kitchen with no notes", async () => {
    answerTransactionWith([[], [aKitchenRow()]]);

    const failure = await failureOf(() =>
      newReader().readOne(DESIGN_ID, "sent-or-owned"),
    );

    expect(failure.failure).toBe("unexpected-answer");
    expect(failure.operation).toBe("read a staff kitchen");
  });

  it("reads the violated constraint's name nowhere: the cause holds a type name and a SQLSTATE only", async () => {
    failQueryWith(
      Object.assign(new Error("driver text"), {
        code: "23505",
        constraint: "designs_pkey",
      }),
    );

    const failure = await failureOf(() =>
      newReader().listPage(aQuery(), "sent-or-owned"),
    );

    expect(failure.cause).toEqual({ name: "Error", code: "23505" });
  });

  it("holds no driver text, id or search in the message or the cause", async () => {
    failQueryWith(
      Object.assign(new Error(`secret ${DESIGN_ID} ana`), { code: "XX000" }),
    );

    const failure = await failureOf(() =>
      newReader().listPage(aQuery({ search: "ana" }), "sent-or-owned"),
    );

    const everything = `${failure.message} ${JSON.stringify(failure.cause)}`;
    expect(everything).not.toContain("secret");
    expect(everything).not.toContain(DESIGN_ID);
    expect(everything).not.toContain("ana");
  });

  it("answers a failure with no SQLSTATE as a database failure", async () => {
    failQueryWith(new Error("x"));

    const failure = await failureOf(() =>
      newReader().listPage(aQuery(), "sent-or-owned"),
    );

    expect(failure.failure).toBe("database");
  });
});

describe("the changed count a poll reads", () => {
  async function sentByCount(rows: unknown = [{ changed_count: 3 }]) {
    resetQueryDriver();
    answerQueryWith(rows);
    const count = await newReader().countChanged();
    return { count, statement: loneStatement() };
  }

  it("is the count the statement answers, in one lone read", async () => {
    const { count, statement } = await sentByCount([{ changed_count: 3 }]);

    expect(count).toBe(3);
    expect(normalised(statement)).toMatch(/^with latest_submission as/);
    expect(normalised(statement)).toMatch(
      /select count\(\*\)::int as changed_count from changed$/,
    );
  });

  it("states the list's two CTEs word for word, so the badge and the counter cannot judge differently", async () => {
    const counted = normalised((await sentByCount()).statement);
    const listed = normalised(await sentByList(aQuery()));
    const countedCtes = counted.slice(0, counted.indexOf(" select count(*)"));
    const listedCtes = listed.slice(0, listed.indexOf(", matching as ("));

    expect(countedCtes).toContain(squashedEffectiveSeenRevision());
    expect(countedCtes).toBe(listedCtes);
  });

  it("names only columns of contact_submissions that the application role may select", async () => {
    const text = normalised((await sentByCount()).statement);

    const referenced = columnsReferencedThrough("cs", text);
    expect(referenced.size).toBeGreaterThan(0);
    for (const column of referenced) {
      expect([
        ...readableSubmissionColumns(),
        ...COLUMNS_ADDED_BY_0026,
        ORGANIZATION_COLUMN,
      ]).toContain(column);
    }
  });

  it("reads no account, no status row, no kitchen document and no page", async () => {
    const text = normalised((await sentByCount()).statement);

    for (const table of ["accounts", "design_request_states", "limit"]) {
      expect(text, table).not.toContain(table);
    }
    expect(text).not.toContain("document");
    expect(text).not.toMatch(/\b(insert|update|delete)\b/);
  });

  it.each([
    ["no row", []],
    ["a count that is not a whole number", [{ changed_count: 1.5 }]],
    ["a negative count", [{ changed_count: -1 }]],
    ["a count that is text", [{ changed_count: "3" }]],
    ["two rows", [{ changed_count: 1 }, { changed_count: 1 }]],
  ])("refuses %s as an unexpected answer", async (_label, rows) => {
    resetQueryDriver();
    answerQueryWith(rows);

    const failure = await failureOf(() => newReader().countChanged());

    expect(failure).toMatchObject({
      operation: "count changed staff kitchens",
      failure: "unexpected-answer",
    });
  });

  it("answers a missing grant as unavailable, with no driver text", async () => {
    failQueryWith(Object.assign(new Error("secret text"), { code: "42501" }));

    const failure = await failureOf(() => newReader().countChanged());

    expect(failure.failure).toBe("unavailable");
    expect(failure.message).not.toContain("secret text");
  });
});

describe("the operations the reader offers", () => {
  it("are exactly the three the port names, and no method that writes", () => {
    const methods = Object.getOwnPropertyNames(
      NeonStaffKitchenReader.prototype,
    ).filter((name) => name !== "constructor");

    expect(methods).toEqual(expect.arrayContaining([...OPERATIONS]));
    expect(
      methods.filter((name) =>
        /^(add|set|save|write|update|delete|remove|unhide|record|insert|upsert)/.test(
          name,
        ),
      ),
    ).toEqual([]);
  });
});

describe("the notes a kitchen reads", () => {
  function notesRows(count: number) {
    return Array.from({ length: count }, (_unused, index) => ({
      id: `note-${String(index)}`,
      body: `text ${String(index)}`,
      created_ms: String(1_790_000_000_000 - index),
      author_id: "S".repeat(21),
      author_email: null,
      author_name: null,
    }));
  }

  async function readWithNotes(count: number) {
    answerReadOneWith([aKitchenRow()], notesRows(count));
    const reading = await newReader().readOne(DESIGN_ID, "sent-or-owned");
    if (reading.kind !== "found") throw new Error("not found");
    return reading.kitchen;
  }

  it("keeps the statement's first hundred and says none were left out when it returned exactly a hundred", async () => {
    const kitchen = await readWithNotes(NOTES_READ_LIMIT);

    expect(kitchen.notes).toHaveLength(NOTES_READ_LIMIT);
    expect(kitchen.notesTruncated).toBe(false);
  });

  it("drops the one note more than the limit and says some were left out", async () => {
    const kitchen = await readWithNotes(NOTES_READ_LIMIT + 1);

    expect(kitchen.notes).toHaveLength(NOTES_READ_LIMIT);
    expect(kitchen.notes.at(-1)?.id).toBe(
      `note-${String(NOTES_READ_LIMIT - 1)}`,
    );
    expect(kitchen.notesTruncated).toBe(true);
  });

  it("says none were left out of a kitchen with no notes", async () => {
    const kitchen = await readWithNotes(0);

    expect(kitchen.notes).toEqual([]);
    expect(kitchen.notesTruncated).toBe(false);
  });
});

describe("the instants a row can hold", () => {
  it.each([
    ["before 1970", "-2208988800000", -2_208_988_800_000],
    ["the latest a Date holds", "8640000000000000", 8.64e15],
    ["the earliest a Date holds", "-8640000000000000", -8.64e15],
  ])(
    "reads an instant %s on the list and on one kitchen",
    async (_label, text, milliseconds) => {
      answerQueryWith([aListedRow({ sent_ms: text, updated_ms: text })]);
      answerReadOneWith([aKitchenRow({ sent_ms: text, updated_ms: text })]);

      const page = await newReader().listPage(aQuery(), "sent-or-owned");
      const reading = await newReader().readOne(DESIGN_ID, "sent-or-owned");

      expect(page.kitchens[0]?.sentAt?.getTime()).toBe(milliseconds);
      expect(page.kitchens[0]?.updatedAt.getTime()).toBe(milliseconds);
      expect(
        reading.kind === "found" && reading.kitchen.updatedAt.getTime(),
      ).toBe(milliseconds);
    },
  );

  it("holds an instant past what a Date holds to the nearest one rather than failing", async () => {
    answerQueryWith([aListedRow({ updated_ms: "9999999999999999" })]);

    const page = await newReader().listPage(aQuery(), "sent-or-owned");

    expect(page.kitchens[0]?.updatedAt.getTime()).toBe(8.64e15);
  });
});

describe("the document of a listed kitchen", () => {
  it("is the migrated design, and null when the stored document cannot be read", async () => {
    answerQueryWith([
      aListedRow({
        id: "A".repeat(21),
        schema_version: 5,
        document: KITCHEN_L_DESIGN,
      }),
      aListedRow({ id: "B".repeat(21), schema_version: 5, document: {} }),
    ]);

    const page = await newReader().listPage(aQuery(), "sent-or-owned");

    expect(page.kitchens[0]?.design?.createdAt).toBe(
      KITCHEN_L_DESIGN.createdAt,
    );
    expect(page.kitchens[1]?.design).toBeNull();
  });
});

describe("what a kitchen changed after seen reads as (ADR 0178 A-12)", () => {
  it("reads each listed kitchen's flag and the changed count the statement counted, whatever the page holds", async () => {
    answerQueryWith([
      aListedRow({ id: "A".repeat(21), changed_count: 5, is_changed: true }),
      aListedRow({ id: "B".repeat(21), changed_count: 5, is_changed: false }),
    ]);

    const page = await newReader().listPage(aQuery(), "sent-or-owned");

    expect(page.changedCount).toBe(5);
    expect(page.kitchens.map((kitchen) => kitchen.isChangedSinceSeen)).toEqual([
      true,
      false,
    ]);
  });

  it("reads the changed count of an empty page, which is one row with no kitchen", async () => {
    answerQueryWith([{ total: 0, changed_count: 3, id: null }]);

    const page = await newReader().listPage(
      aQuery({ onlyChanged: true }),
      "sent-or-owned",
    );

    expect(page).toMatchObject({ total: 0, changedCount: 3, kitchens: [] });
  });

  it.each([
    ["absent", undefined],
    ["null", null],
    ["negative", -1],
    ["a fraction", 1.5],
    ["text", "3"],
  ])(
    "refuses a changed count that is %s as an unexpected answer",
    async (_label, changedCount) => {
      answerQueryWith([aListedRow({ changed_count: changedCount })]);

      const failure = await failureOf(() =>
        newReader().listPage(aQuery(), "sent-or-owned"),
      );

      expect(failure.failure).toBe("unexpected-answer");
    },
  );

  it.each([
    ["absent", undefined],
    ["null", null],
    ["text", "true"],
  ])(
    "refuses a listed flag that is %s as an unexpected answer",
    async (_label, isChanged) => {
      answerQueryWith([aListedRow({ is_changed: isChanged })]);

      const failure = await failureOf(() =>
        newReader().listPage(aQuery(), "sent-or-owned"),
      );

      expect(failure.failure).toBe("unexpected-answer");
    },
  );

  it("reads when staff last saw a listed kitchen as an instant, and null where no mark counts", async () => {
    answerQueryWith([
      aListedRow({ id: "A".repeat(21), seen_ms: "1790000123456" }),
      aListedRow({ id: "B".repeat(21), seen_ms: null }),
    ]);

    const page = await newReader().listPage(aQuery(), "sent-or-owned");

    expect(page.kitchens.map((kitchen) => kitchen.seenAt)).toEqual([
      new Date(1_790_000_123_456),
      null,
    ]);
  });

  it.each([
    ["absent", undefined],
    ["text that is not an instant", "yesterday"],
    ["a number", 1790000123456],
  ])(
    "refuses a seen instant that is %s as an unexpected answer",
    async (_label, seenMs) => {
      answerQueryWith([aListedRow({ seen_ms: seenMs })]);

      const failure = await failureOf(() =>
        newReader().listPage(aQuery(), "sent-or-owned"),
      );

      expect(failure.failure).toBe("unexpected-answer");
    },
  );

  it("reads the revision the page displays as the text it was printed in, and the kitchen's own flag", async () => {
    answerReadOneWith([
      aKitchenRow({
        revision: "9223372036854775807",
        is_changed_since_seen: true,
      }),
    ]);

    const reading = await newReader().readOne(DESIGN_ID, "sent-or-owned");

    expect(reading.kind === "found" && reading.kitchen).toMatchObject({
      revision: "9223372036854775807",
      isChangedSinceSeen: true,
    });
  });

  it.each([
    ["absent", undefined],
    ["null", null],
    ["a number", 7],
    ["zero", "0"],
    ["with a leading zero", "07"],
    ["with a sign", "-7"],
    ["a fraction", "7.5"],
  ])(
    "refuses a revision that is %s as an unexpected answer",
    async (_label, revision) => {
      answerReadOneWith([aKitchenRow({ revision })]);

      const failure = await failureOf(() =>
        newReader().readOne(DESIGN_ID, "sent-or-owned"),
      );

      expect(failure.failure).toBe("unexpected-answer");
    },
  );

  it.each([
    ["absent", undefined],
    ["null", null],
    ["text", "false"],
  ])(
    "refuses a kitchen's flag that is %s as an unexpected answer",
    async (_label, isChanged) => {
      answerReadOneWith([aKitchenRow({ is_changed_since_seen: isChanged })]);

      const failure = await failureOf(() =>
        newReader().readOne(DESIGN_ID, "sent-or-owned"),
      );

      expect(failure.failure).toBe("unexpected-answer");
    },
  );
});

describe("the total a request was sent at", () => {
  async function sentTotalOf(overrides: Record<string, unknown>) {
    answerReadOneWith([aKitchenRow(overrides)]);
    const reading = await newReader().readOne(DESIGN_ID, "sent-or-owned");
    return reading.kind === "found" ? reading.kitchen.sentTotal : "not found";
  }

  it("is the stored total and its currency, as the snapshot holds them", async () => {
    expect(
      await sentTotalOf({
        priced_total_minor: "123456",
        priced_currency: "MDL",
      }),
    ).toEqual({ totalMinor: 123456, currency: "MDL" });
  });

  it("is zero for a snapshot that totals nothing, which is a total and not an absence", async () => {
    expect(
      await sentTotalOf({ priced_total_minor: "0", priced_currency: "MDL" }),
    ).toEqual({ totalMinor: 0, currency: "MDL" });
  });

  it("is the widest whole number a number holds exactly", async () => {
    expect(
      await sentTotalOf({
        priced_total_minor: String(Number.MAX_SAFE_INTEGER),
        priced_currency: "MDL",
      }),
    ).toEqual({ totalMinor: Number.MAX_SAFE_INTEGER, currency: "MDL" });
  });

  it("is null for a request with no snapshot or a snapshot with no numeric total", async () => {
    expect(await sentTotalOf({})).toBeNull();
    expect(
      await sentTotalOf({ priced_total_minor: null, priced_currency: "MDL" }),
    ).toBeNull();
  });

  it.each([
    ["more than a number holds exactly", "9007199254740993", "MDL"],
    ["with a fraction", "12.5", "MDL"],
    ["negative", "-1", "MDL"],
    ["in exponent form", "1e3", "MDL"],
    ["with a leading zero", "012", "MDL"],
    ["empty", "", "MDL"],
    ["of a currency this build does not price in", "100", "EUR"],
    ["with no currency", "100", null],
  ])(
    "shows no total, and does not fail the page, for a total that is %s",
    async (_label, total, currency) => {
      expect(
        await sentTotalOf({
          priced_total_minor: total,
          priced_currency: currency,
        }),
      ).toBeNull();
    },
  );
});

describe("the cabinet lines a request was sent with, as the kitchen's statement answers them", () => {
  async function sentLinesOf(storedLines: unknown) {
    answerReadOneWith([aKitchenRow({ priced_cabinet_lines: storedLines })]);
    const reading = await newReader().readOne(DESIGN_ID, "sent-or-owned");
    return reading.kind === "found"
      ? reading.kitchen.sentCabinetLines
      : "not found";
  }

  it("are the placement id and amount of each pair, as the statement projects them", async () => {
    expect(
      await sentLinesOf([
        { placementId: "base-1", amountMinor: 150_000 },
        { placementId: "wall-1", amountMinor: 0 },
      ]),
    ).toEqual([
      { placementId: "base-1", amountMinor: 150_000 },
      { placementId: "wall-1", amountMinor: 0 },
    ]);
  });

  it("copy the two members of a pair and no other member the answer carries", async () => {
    const lines = await sentLinesOf([
      { placementId: "base-1", amountMinor: 1, label: LEAK, suppliedBy: LEAK },
    ]);

    expect(JSON.stringify(lines)).not.toContain(LEAK);
  });

  it.each([
    ["an id of 65 characters", { placementId: "x".repeat(65), amountMinor: 1 }],
    ["a numeric id", { placementId: 5, amountMinor: 1 }],
    ["a null id", { placementId: null, amountMinor: 1 }],
    ["a string amount", { placementId: "a", amountMinor: "500" }],
    ["a fractional amount", { placementId: "a", amountMinor: 1.5 }],
    [
      "an amount past the safe integers",
      { placementId: "a", amountMinor: 2 ** 53 },
    ],
    ["an infinite amount", { placementId: "a", amountMinor: Infinity }],
    ["a negative amount", { placementId: "a", amountMinor: -1 }],
    ["a null amount", { placementId: "a", amountMinor: null }],
    ["a pair with no amount", { placementId: "a" }],
    ["a scalar", "a"],
    ["a null", null],
  ])("drop %s and keep the pair beside it", async (_label, unreadable) => {
    const lines = await sentLinesOf([
      unreadable,
      { placementId: "kept", amountMinor: 3 },
    ]);

    expect(lines).toEqual([{ placementId: "kept", amountMinor: 3 }]);
  });

  it.each([
    ["a string", "[]"],
    ["an object", { placementId: "a", amountMinor: 1 }],
    ["a null", null],
    ["a number", 7],
    ["a missing column", undefined],
  ])(
    "read as none when the answer is %s, and do not fail the page",
    async (_label, stored) => {
      expect(await sentLinesOf(stored)).toEqual([]);
    },
  );

  it("are at most MAX_PLACEMENTS even when the answer carries more, the first ones", async () => {
    const lines = await sentLinesOf(
      Array.from({ length: MAX_PLACEMENTS + 3 }, (_, index) => ({
        placementId: `p${String(index)}`,
        amountMinor: index,
      })),
    );

    expect(lines).toHaveLength(MAX_PLACEMENTS);
    expect(lines).not.toContainEqual({
      placementId: `p${String(MAX_PLACEMENTS)}`,
      amountMinor: MAX_PLACEMENTS,
    });
  });

  it("carry an id such as __proto__ as a plain string and change no prototype", async () => {
    const lines = await sentLinesOf(
      JSON.parse(
        '[{"placementId":"__proto__","amountMinor":1},{"placementId":"constructor","amountMinor":2}]',
      ),
    );

    expect(lines).toEqual([
      { placementId: "__proto__", amountMinor: 1 },
      { placementId: "constructor", amountMinor: 2 },
    ]);
    expect(Object.prototype).not.toHaveProperty("placementId");
  });
});

describe("the postal address, as the kitchen's statement answers it", () => {
  async function clientOfKitchen(overrides: Record<string, unknown>) {
    answerReadOneWith([aKitchenRow(overrides)]);
    const reading = await newReader().readOne(DESIGN_ID, "sent-or-owned");
    return reading.kind === "found" ? reading.kitchen.client : "not found";
  }

  const CLIENT = {
    client_id: "C".repeat(21),
    client_email: "ana@example.invalid",
    client_name: "Ana",
    client_phone: "+37360111000",
  };

  it("is carried exactly as stored, and null when the profile holds none", async () => {
    expect(
      await clientOfKitchen({ ...CLIENT, client_address: "Str. Florilor 4" }),
    ).toEqual({
      id: CLIENT.client_id,
      email: CLIENT.client_email,
      name: "Ana",
      phone: CLIENT.client_phone,
      address: "Str. Florilor 4",
    });
    expect(
      await clientOfKitchen({ ...CLIENT, client_address: null }),
    ).toMatchObject({ address: null });
  });

  it("is refused as an unexpected answer when it is not text", async () => {
    answerReadOneWith([aKitchenRow({ ...CLIENT, client_address: 12 })]);

    const failure = await failureOf(() =>
      newReader().readOne(DESIGN_ID, "sent-or-owned"),
    );

    expect(failure.failure).toBe("unexpected-answer");
  });

  it("is not read from a list row that carries one", async () => {
    answerQueryWith([
      aListedRow({ ...CLIENT, client_address: "Str. Secreta 1" }),
    ]);

    const page = await newReader().listPage(aQuery(), "sent-or-owned");

    expect(page.kitchens[0]?.client).toStrictEqual({
      id: CLIENT.client_id,
      email: CLIENT.client_email,
      name: "Ana",
      phone: CLIENT.client_phone,
    });
  });
});

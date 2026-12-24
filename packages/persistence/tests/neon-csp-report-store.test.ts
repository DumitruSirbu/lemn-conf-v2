import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import { CSP_REPORT_CAPACITY } from "../src/csp-report-store.js";
import { deleteCspReportsForTests } from "../src/delete-csp-reports-for-tests.js";
import { runMigrations } from "../src/migrate.js";
import { NeonCspReportStore } from "../src/neon-csp-report-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  CSP_REPORT_CASES,
  columnsOf,
} from "./support/csp-report-case-table.js";
import type { CspReportColumns } from "./support/csp-report-case-table.js";
import { aBareRow, aFullRow } from "./support/csp-report-fixtures.js";
import { describeCspReportStoreContract } from "./support/csp-report-store-contract.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: the wrap test moves Lemnaria's cursor and the suite asserts the size of Lemnaria's ring, and neither may
// have another file's writes between its statements.
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonCspReportStore (live test database)";

const hasLiveDatabase = isLiveTestDatabaseConfigured;
const testDatabaseUrl = liveTestDatabaseUrl;
if (!hasLiveDatabase) announceSkippedLiveSuite(SUITE_NAME);

/** Lemnaria, whose cursor the migrations seeded: a test organization owns one only when the owner plants it (T-5). */
const ORGANIZATION_WITH_CURSOR = parseOrganizationId(2);
const SLUG_MARKER = "w1b-csp-live-";
const CONCURRENT_WRITES = 20;
const CAPACITY = CSP_REPORT_CAPACITY;
const THIRD_SLOT = 2;

/** Rows this file writes carry marks no deployment and no other run has; the table has no delete for the application
 *  role, so they stay until the guarded test helper removes them by these marks (below), or the ring overwrites them. */
function storeOf(organizationId: OrganizationId): NeonCspReportStore {
  return new NeonCspReportStore(
    openScopedExecutor(organizationId, testDatabaseUrl),
  );
}

/** Every cursor and every ring row of the database, as owner reads them: one text, equal exactly when none moved. */
async function readRingsAndCursors(): Promise<string> {
  const [row] = (await neon(testDatabaseUrl)`
    select
      (select coalesce(string_agg(c::text, '|' order by c.organization_id), '') from csp_report_cursor c) as cursors,
      (select md5(coalesce(string_agg(r::text, '|' order by r.organization_id, r.slot), '')) from csp_reports r) as rings
  `) as { cursors: string; rings: string }[];
  return JSON.stringify(row);
}

function newMark(): string {
  return randomBytes(32).toString("hex");
}

const CONTRACT_MARK = newMark();
const RAW_MARK = newMark();
const FOREIGN_MARK = newMark();
const WRAP_MARK = newMark();
const CONCURRENCY_MARK = newMark();
const OWN_RING_MARK = newMark();
const RIVAL_RING_MARK = newMark();
const OWN_WRAP_MARK = newMark();
const OVERWRITTEN_MARK = newMark();
const OVERWRITING_MARK = newMark();

interface StoredRow {
  slot: number;
  report_number: string;
  writer_mark: string;
}

async function storedRowsUnder(mark: string): Promise<StoredRow[]> {
  const rows = await neon(testDatabaseUrl)`
    select slot, report_number, writer_mark from csp_reports where writer_mark = ${mark} order by report_number
  `;
  return rows as StoredRow[];
}

interface StoredColumns extends StoredRow {
  source: string | null;
  line_number: number | null;
  column_number: number | null;
  status_code: number | null;
  page: string;
  origin: string;
}

async function storedColumnsUnder(mark: string): Promise<StoredColumns[]> {
  const rows = await neon(testDatabaseUrl)`
    select slot, report_number, writer_mark, source, line_number, column_number, status_code, page, origin
    from csp_reports where writer_mark = ${mark} order by report_number
  `;
  return rows as StoredColumns[];
}

async function ringSizeOfLemnaria(): Promise<number> {
  const rows = await neon(
    testDatabaseUrl,
  )`select count(*)::int as held from csp_reports where organization_id = ${ORGANIZATION_WITH_CURSOR}::bigint`;
  return (rows[0] as { held: number }).held;
}

/** A raw insert, as a writer that is not this store would make it: the table's constraints alone stand in the way.
 *  `on conflict do nothing` leaves a row already in the slot alone, and the constraints are still checked first. */
function insertRaw(columns: CspReportColumns): Promise<unknown> {
  return neon(testDatabaseUrl)`
    insert into csp_reports (
      organization_id, slot, report_number, received_at, writer_mark, directive, blocked, source,
      line_number, column_number, page, locale, origin, disposition, status_code
    ) values (
      ${ORGANIZATION_WITH_CURSOR}::bigint, ${columns.slot}, ${columns.report_number}, now(), ${columns.writer_mark},
      ${columns.directive},
      ${columns.blocked}, ${columns.source}, ${columns.line_number}, ${columns.column_number}, ${columns.page},
      ${columns.locale}, ${columns.origin}, ${columns.disposition}, ${columns.status_code}
    ) on conflict (organization_id, slot) do nothing
  `;
}

/** A row of another writer in the third slot: only its mark is set. `do nothing` leaves a row that is already there
 *  untouched, so the guarded cleanup, which removes by this mark, can never remove a row this run did not write. */
function placeForeignRow(): Promise<unknown> {
  const { slot, report_number: reportNumber } = columnsOf({
    slot: THIRD_SLOT,
    report_number: THIRD_SLOT,
  });
  return neon(testDatabaseUrl)`
    insert into csp_reports (
      organization_id, slot, report_number, received_at, writer_mark, directive, blocked, page, locale, origin,
      disposition
    ) values (
      ${ORGANIZATION_WITH_CURSOR}::bigint, ${slot}, ${reportNumber}, now(), ${FOREIGN_MARK}, 'other', 'inline', 'other',
      'none', 'none', 'report'
    ) on conflict (organization_id, slot) do nothing
  `;
}

/** The contract suite's reports sit in the ring's low slots whenever the cursor is near its start; `do nothing` would
 *  then leave one of them in the third slot instead of the foreign row. Only rows under this run's own marks go. */
function removeThisRunsEarlierRows(): Promise<number> {
  return deleteCspReportsForTests([
    CONTRACT_MARK,
    RAW_MARK,
    CONCURRENCY_MARK,
    OVERWRITTEN_MARK,
    OVERWRITING_MARK,
  ]);
}

/** Moves Lemnaria's cursor forward, never back, so the next report is numbered one lap after the last one written. */
async function moveCursorToTheSlotJustWritten(): Promise<void> {
  await neon(testDatabaseUrl)`
    update csp_report_cursor set last_number = last_number + ${CAPACITY}::bigint - 1
    where organization_id = ${ORGANIZATION_WITH_CURSOR}::bigint
  `;
}

/** Moves Lemnaria's cursor forward, never back, to the next number that leaves the following writes at slots N - 1, 0, 1. */
async function moveCursorToTwoBeforeTheWrap(): Promise<number> {
  const rows = await neon(testDatabaseUrl)`
    update csp_report_cursor
    set last_number = last_number + (((${CAPACITY}::bigint - 2 - last_number % ${CAPACITY}::bigint) % ${CAPACITY}::bigint)
      + ${CAPACITY}::bigint) % ${CAPACITY}::bigint
    where organization_id = ${ORGANIZATION_WITH_CURSOR}::bigint
    returning last_number
  `;
  return Number((rows[0] as { last_number: string }).last_number);
}

describe.skipIf(!hasLiveDatabase)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;

  beforeAll(async () => {
    await runMigrations(testDatabaseUrl);
    organizations = await createTestOrganizations(testDatabaseUrl, SLUG_MARKER);
  });

  afterAll(async () => {
    if (!hasLiveDatabase) return;
    await removeMarkedOrganizations(testDatabaseUrl, SLUG_MARKER, [
      "csp_reports",
    ]);
    // The file's own cleanup, through the guarded helper and by the marks it wrote, and by nothing else.
    await deleteCspReportsForTests([
      CONTRACT_MARK,
      RAW_MARK,
      FOREIGN_MARK,
      WRAP_MARK,
      CONCURRENCY_MARK,
      OVERWRITTEN_MARK,
      OVERWRITING_MARK,
      OWN_RING_MARK,
      RIVAL_RING_MARK,
      OWN_WRAP_MARK,
    ]);
  });

  describeCspReportStoreContract({
    createStore: () => storeOf(ORGANIZATION_WITH_CURSOR),
    createStoreWithoutCursor: () => storeOf(organizations.a),
    readRingsAndCursors,
    mark: CONTRACT_MARK,
  });

  describe("a ring and a cursor for each organization (W8a-20, T-5 after 0053)", () => {
    const FIRST_SLOT = 1;
    const ROWS_IN_FIRST_LAP = 1;

    const cursorOf = async (organization: OrganizationId): Promise<string> => {
      const [row] = await neon(testDatabaseUrl)`
        select last_number::text as last_number from csp_report_cursor
        where organization_id = ${organization}::bigint
      `;
      return (row as { last_number: string }).last_number;
    };

    /** An organization's ring and cursor, every column, as one text two readings compare byte for byte. */
    const ringAndCursorOf = async (
      organization: OrganizationId,
    ): Promise<string> => {
      const [row] = await neon(testDatabaseUrl)`
        select
          (select coalesce(string_agg(c::text, '|'), '') from csp_report_cursor c
            where c.organization_id = ${organization}::bigint) as cursor,
          (select coalesce(string_agg(r::text, '|' order by r.slot), '') from csp_reports r
            where r.organization_id = ${organization}::bigint) as ring
      `;
      return JSON.stringify(row);
    };

    const slotsOf = async (organization: OrganizationId): Promise<number[]> => {
      const rows = (await neon(testDatabaseUrl)`
        select slot from csp_reports where organization_id = ${organization}::bigint order by slot
      `) as { slot: number }[];
      return rows.map((row) => row.slot);
    };

    const setCursorOf = async (
      organization: OrganizationId,
      lastNumber: number,
    ): Promise<void> => {
      await neon(testDatabaseUrl)`
        update csp_report_cursor set last_number = ${lastNumber}::bigint
        where organization_id = ${organization}::bigint
      `;
    };

    const removeBothRingsAndCursors = async (): Promise<void> => {
      const both = [organizations.a, organizations.b];
      await neon(
        testDatabaseUrl,
      )`delete from csp_reports where organization_id = any(${both}::bigint[])`;
      await neon(
        testDatabaseUrl,
      )`delete from csp_report_cursor where organization_id = any(${both}::bigint[])`;
    };

    beforeEach(async () => {
      await removeBothRingsAndCursors();
      for (const organization of [organizations.a, organizations.b]) {
        await neon(testDatabaseUrl)`
          insert into csp_report_cursor (organization_id, last_number) values (${organization}::bigint, 0)
        `;
      }
      const planted = (await neon(testDatabaseUrl)`
        select count(*)::int as cursors from csp_report_cursor
        where organization_id = any(${[organizations.a, organizations.b]}::bigint[])
      `) as { cursors: number }[];
      expect(planted[0]?.cursors).toBe(2);
    });

    afterEach(async () => {
      await removeBothRingsAndCursors();
    });

    it("advances only its own organization's cursor, and numbers its report from that cursor", async () => {
      const lemnariaBefore = await ringAndCursorOf(ORGANIZATION_WITH_CURSOR);

      await storeOf(organizations.a).recordReport(aBareRow(OWN_RING_MARK));

      expect(await cursorOf(organizations.a)).toBe("1");
      expect(await cursorOf(organizations.b)).toBe("0");
      expect(await slotsOf(organizations.a)).toEqual([FIRST_SLOT]);
      expect(await slotsOf(organizations.b)).toEqual([]);
      expect(await ringAndCursorOf(ORGANIZATION_WITH_CURSOR)).toBe(
        lemnariaBefore,
      );
    });

    it("holds the same slot in two organizations at once, each with its own report", async () => {
      await storeOf(organizations.a).recordReport(aBareRow(OWN_RING_MARK));
      await storeOf(organizations.b).recordReport(aBareRow(RIVAL_RING_MARK));

      expect(await slotsOf(organizations.a)).toEqual([FIRST_SLOT]);
      expect(await slotsOf(organizations.b)).toEqual([FIRST_SLOT]);
      expect(await storedRowsUnder(OWN_RING_MARK)).toHaveLength(
        ROWS_IN_FIRST_LAP,
      );
      expect(await storedRowsUnder(RIVAL_RING_MARK)).toHaveLength(
        ROWS_IN_FIRST_LAP,
      );
    });

    it("overwrites slot 1 within its own organization on report number 10 001, and leaves the other organization's slot 1 as it was", async () => {
      await storeOf(organizations.a).recordReport(aBareRow(OWN_RING_MARK));
      await storeOf(organizations.b).recordReport(aBareRow(RIVAL_RING_MARK));
      await setCursorOf(organizations.a, CAPACITY);
      const rivalBefore = await ringAndCursorOf(organizations.b);
      const lemnariaBefore = await ringAndCursorOf(ORGANIZATION_WITH_CURSOR);

      await storeOf(organizations.a).recordReport(aBareRow(OWN_WRAP_MARK));

      expect(await storedRowsUnder(OWN_RING_MARK)).toEqual([]);
      expect(await storedRowsUnder(OWN_WRAP_MARK)).toMatchObject([
        { slot: FIRST_SLOT, report_number: String(CAPACITY + 1) },
      ]);
      expect(await slotsOf(organizations.a)).toEqual([FIRST_SLOT]);
      expect(await ringAndCursorOf(organizations.b)).toBe(rivalBefore);
      expect(await ringAndCursorOf(ORGANIZATION_WITH_CURSOR)).toBe(
        lemnariaBefore,
      );
    });

    it("shows the key (organization_id, slot) on the ring, the one on organization_id on the cursor, and both checks that tie a slot to its report number", async () => {
      const constraints = (await neon(testDatabaseUrl)`
        select conrelid::regclass::text as table_name, conname, pg_get_constraintdef(oid) as definition
        from pg_constraint
        where conrelid in ('public.csp_reports'::regclass, 'public.csp_report_cursor'::regclass)
          and (contype = 'p' or conname in ('csp_reports_slot_is_within_capacity', 'csp_reports_slot_follows_report_number'))
        order by table_name, conname
      `) as {
        table_name: string;
        conname: string;
        definition: string;
      }[];

      expect(
        constraints.map(({ table_name, conname, definition }) => [
          table_name,
          conname,
          definition,
        ]),
      ).toEqual([
        [
          "csp_report_cursor",
          "csp_report_cursor_organization_unique",
          "PRIMARY KEY (organization_id)",
        ],
        [
          "csp_reports",
          "csp_reports_organization_slot_unique",
          "PRIMARY KEY (organization_id, slot)",
        ],
        [
          "csp_reports",
          "csp_reports_slot_follows_report_number",
          "CHECK ((slot = (report_number % (10000)::bigint)))",
        ],
        [
          "csp_reports",
          "csp_reports_slot_is_within_capacity",
          "CHECK (((slot >= 0) AND (slot < 10000)))",
        ],
      ]);
    });
  });

  describe("the table's own constraints, for a writer that is not this store (criterion 3)", () => {
    it.each(CSP_REPORT_CASES.filter(({ isAccepted }) => !isAccepted))(
      "refuses $label, naming one of its constraints",
      async ({ overrides, constraints }) => {
        await expect(
          insertRaw(columnsOf({ writer_mark: RAW_MARK, ...overrides })),
        ).rejects.toThrow(new RegExp(constraints.join("|")));
      },
    );

    it.each(CSP_REPORT_CASES.filter(({ isAccepted }) => isAccepted))(
      "accepts $label",
      async ({ overrides }) => {
        await expect(
          insertRaw(columnsOf({ writer_mark: RAW_MARK, ...overrides })),
        ).resolves.toBeDefined();
      },
    );
  });

  describe("the ring wraps (criterion 6a)", () => {
    it("writes the next three reports to the last slot, the first and the second, and leaves the third slot alone", async () => {
      await removeThisRunsEarlierRows();
      await placeForeignRow();
      expect(await storedRowsUnder(FOREIGN_MARK)).toMatchObject([
        { slot: THIRD_SLOT },
      ]);
      const store = storeOf(ORGANIZATION_WITH_CURSOR);
      const cursor = await moveCursorToTwoBeforeTheWrap();

      for (let report = 1; report <= 3; report += 1) {
        await store.recordReport({ ...aBareRow(WRAP_MARK) });
      }

      const written = await storedRowsUnder(WRAP_MARK);
      expect(
        written.map((row) => [row.slot, Number(row.report_number)]),
      ).toEqual([
        [CAPACITY - 1, cursor + 1],
        [0, cursor + 2],
        [1, cursor + 3],
      ]);
      expect(await storedRowsUnder(FOREIGN_MARK)).toMatchObject([
        { slot: THIRD_SLOT },
      ]);
      expect(await ringSizeOfLemnaria()).toBeLessThanOrEqual(CAPACITY);
    });
  });

  describe("an overwrite keeps nothing of the old report (criterion 5)", () => {
    it("reads null in every optional column of a slot whose old report had them all, and the new report's own values", async () => {
      const store = storeOf(ORGANIZATION_WITH_CURSOR);
      await store.recordReport(aFullRow(OVERWRITTEN_MARK));
      const [oldReport] = await storedColumnsUnder(OVERWRITTEN_MARK);
      expect(oldReport).toMatchObject({
        source: "/_next/static/old.js",
        line_number: 11,
        column_number: 22,
        status_code: 200,
      });
      await moveCursorToTheSlotJustWritten();

      await store.recordReport(aBareRow(OVERWRITING_MARK));

      const [newReport] = await storedColumnsUnder(OVERWRITING_MARK);
      expect(await storedColumnsUnder(OVERWRITTEN_MARK)).toEqual([]);
      expect(newReport).toMatchObject({
        slot: oldReport?.slot,
        writer_mark: OVERWRITING_MARK,
        source: null,
        line_number: null,
        column_number: null,
        status_code: null,
        page: "other",
        origin: "none",
      });
      expect(Number(newReport?.report_number)).toBe(
        Number(oldReport?.report_number) + CAPACITY,
      );
    });
  });

  describe("under concurrency (criterion 6b)", () => {
    it("gives 20 concurrent writes 20 distinct report numbers in 20 distinct slots, and never more than N rows", async () => {
      const store = storeOf(ORGANIZATION_WITH_CURSOR);

      await Promise.all(
        Array.from({ length: CONCURRENT_WRITES }, () =>
          store.recordReport(aBareRow(CONCURRENCY_MARK)),
        ),
      );

      const written = await storedRowsUnder(CONCURRENCY_MARK);
      expect(new Set(written.map((row) => row.report_number)).size).toBe(
        CONCURRENT_WRITES,
      );
      expect(new Set(written.map((row) => row.slot)).size).toBe(
        CONCURRENT_WRITES,
      );
      expect(await ringSizeOfLemnaria()).toBeLessThanOrEqual(CAPACITY);
    });
  });
});

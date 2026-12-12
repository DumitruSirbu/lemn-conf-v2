import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { CSP_REPORT_CAPACITY } from "../src/csp-report-store.js";
import {
  FakeCspReportStore,
  FakeCspReportTables,
} from "../src/fake-csp-report-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { describeCspReportStoreContract } from "./support/csp-report-store-contract.js";
import {
  aBareRow,
  aFullRow,
  markOf,
  validCspReportRow,
} from "./support/csp-report-fixtures.js";
import { rejectionOf } from "./support/rejection-of.js";

const MARK = markOf("c");
const CAPACITIES = fc.integer({ min: 1, max: 16 });
const ORGANIZATION_WITHOUT_CURSOR = parseOrganizationId(5);

/** A store of organization A over its own tables, A holding the only cursor, the ring this capacity. */
function aStore(capacity?: number): FakeCspReportStore {
  return new FakeCspReportStore(
    FAKE_ORGANIZATION_A,
    new FakeCspReportTables({ capacity, cursorsOf: [FAKE_ORGANIZATION_A] }),
  );
}

/** Each organization's cursor and ring as one text, so two readings are equal exactly when nothing moved. */
function readRingsAndCursors(
  tables: FakeCspReportTables,
  organizations: readonly OrganizationId[],
): string {
  return JSON.stringify(
    organizations.map((organizationId) => [
      organizationId,
      tables.lastNumberOf(organizationId),
      tables.heldBy(organizationId),
    ]),
  );
}

describe("FakeCspReportStore", () => {
  const tables = new FakeCspReportTables({ cursorsOf: [FAKE_ORGANIZATION_A] });
  describeCspReportStoreContract({
    createStore: () => new FakeCspReportStore(FAKE_ORGANIZATION_A, tables),
    createStoreWithoutCursor: () =>
      new FakeCspReportStore(ORGANIZATION_WITHOUT_CURSOR, tables),
    readRingsAndCursors: () =>
      Promise.resolve(readRingsAndCursors(tables, [FAKE_ORGANIZATION_A])),
    mark: MARK,
  });

  describe("two organizations that each own a cursor (M18 plan, T-5, on the fakes)", () => {
    function twoStoresOverOneDatabase(capacity?: number) {
      const shared = new FakeCspReportTables({
        capacity,
        cursorsOf: [FAKE_ORGANIZATION_A, FAKE_ORGANIZATION_B],
      });
      return {
        shared,
        a: new FakeCspReportStore(FAKE_ORGANIZATION_A, shared),
        b: new FakeCspReportStore(FAKE_ORGANIZATION_B, shared),
      };
    }

    it("lands A's report in A's ring and advances only A's cursor, leaving B's ring and cursor byte-identical", async () => {
      const { shared, a } = twoStoresOverOneDatabase();
      const bBefore = readRingsAndCursors(shared, [FAKE_ORGANIZATION_B]);

      await a.recordReport(aFullRow(MARK));
      await a.recordReport(aBareRow(MARK));

      expect(a.reportsEverStored()).toBe(2);
      expect(a.heldReports().map(({ reportNumber }) => reportNumber)).toEqual([
        1, 2,
      ]);
      expect(readRingsAndCursors(shared, [FAKE_ORGANIZATION_B])).toBe(bBefore);
    });

    it("lets A and B hold the same slot, and keeps each ring to its capacity", async () => {
      const { a, b } = twoStoresOverOneDatabase(3);

      for (let report = 1; report <= 7; report += 1) {
        await a.recordReport(aBareRow(MARK));
        if (report <= 4) await b.recordReport(aFullRow(markOf("d")));
      }

      expect(a.heldReports()).toHaveLength(3);
      expect(b.heldReports()).toHaveLength(3);
      expect(a.heldReports().map(({ slot }) => slot)).toEqual([0, 1, 2]);
      expect(b.heldReports().map(({ slot }) => slot)).toEqual([0, 1, 2]);
      expect(a.reportsEverStored()).toBe(7);
      expect(b.reportsEverStored()).toBe(4);
      expect(
        new Set(a.heldReports().map(({ writerMark }) => writerMark)),
      ).toEqual(new Set([MARK]));
    });

    it("gives an organization seeded a cursor later its first report as number 1", async () => {
      const { shared } = twoStoresOverOneDatabase();
      const late = new FakeCspReportStore(ORGANIZATION_WITHOUT_CURSOR, shared);
      await rejectionOf(late.recordReport(aBareRow(MARK)));

      shared.seedCursor(ORGANIZATION_WITHOUT_CURSOR);
      await late.recordReport(aBareRow(MARK));

      expect(
        late.heldReports().map(({ reportNumber }) => reportNumber),
      ).toEqual([1]);
    });
  });

  describe("the ring (criterion 4)", () => {
    it("never holds more than its capacity, and holds the newest reports in the slots their numbers map to", async () => {
      await fc.assert(
        fc.asyncProperty(
          CAPACITIES,
          fc.nat({ max: 2 }),
          fc.array(validCspReportRow, { minLength: 0, maxLength: 48 }),
          async (capacity, extraLaps, rows) => {
            const store = aStore(capacity);
            const written = rows.slice(0, capacity * (extraLaps + 1));
            for (const row of written) {
              await store.recordReport(row);
              expect(store.heldReports().length).toBeLessThanOrEqual(capacity);
            }

            const held = store.heldReports();

            const count = written.length;
            const firstHeld = Math.max(1, count - capacity + 1);
            expect(held.length).toBeLessThanOrEqual(capacity);
            expect(
              held.map((report) => report.reportNumber).sort((a, b) => a - b),
            ).toEqual(
              Array.from(
                { length: count - firstHeld + 1 },
                (_unused, index) => firstHeld + index,
              ).filter((number) => number >= 1),
            );
            for (const report of held) {
              expect(report.slot).toBe(report.reportNumber % capacity);
              expect(report.blocked).toBe(
                written[report.reportNumber - 1]?.blocked,
              );
            }
          },
        ),
      );
    });

    it("keeps reports 1 to k below capacity, and k - N + 1 to k after it, in a ring of one", async () => {
      const store = aStore(1);

      await store.recordReport({ ...aBareRow(MARK), blocked: "inline" });
      await store.recordReport({ ...aBareRow(MARK), blocked: "eval" });

      expect(store.heldReports()).toMatchObject([
        { slot: 0, reportNumber: 2, blocked: "eval" },
      ]);
      expect(store.reportsEverStored()).toBe(2);
    });

    it("wraps at the table's own capacity, the third report of a lap landing in slot 0", async () => {
      const store = aStore(3);
      for (let report = 1; report <= 4; report += 1) {
        await store.recordReport(aBareRow(MARK));
      }

      expect(
        store
          .heldReports()
          .map(({ slot, reportNumber }) => [slot, reportNumber]),
      ).toEqual([
        [0, 3],
        [1, 4],
        [2, 2],
      ]);
    });
  });

  describe("an overwrite keeps nothing of the old report (criterion 5)", () => {
    it("reads the new row's values and nulls, never a field of the old one", async () => {
      await fc.assert(
        fc.asyncProperty(CAPACITIES, async (capacity) => {
          const store = aStore(capacity);
          for (let lap = 0; lap < capacity; lap += 1)
            await store.recordReport(aFullRow(MARK));
          const bare = aBareRow(markOf("d"));

          for (let lap = 0; lap < capacity; lap += 1)
            await store.recordReport(bare);

          expect(store.heldReports()).toHaveLength(capacity);
          for (const report of store.heldReports()) {
            expect(report).toMatchObject({
              writerMark: markOf("d"),
              blocked: "inline",
              source: null,
              line: null,
              column: null,
              status: null,
              page: "other",
            });
          }
        }),
      );
    });
  });

  describe("a refusal", () => {
    it("rejects before the cursor moves, so the next report is number 1", async () => {
      const store = aStore(4);

      await rejectionOf(
        store.recordReport({
          ...aBareRow(MARK),
          blocked: "https://a.example/x",
        }),
      );
      await store.recordReport(aBareRow(MARK));

      expect(
        store.heldReports().map(({ reportNumber }) => reportNumber),
      ).toEqual([1]);
    });
  });

  describe("its capacity", () => {
    it("is the table's by default", async () => {
      const store = aStore();
      await store.recordReport(aFullRow(MARK));

      expect(store.heldReports()[0]?.slot).toBe(1);
      expect(CSP_REPORT_CAPACITY).toBe(10_000);
    });

    it.each([0, -1, 1.5, Number.NaN])("refuses %s", (capacity) => {
      expect(() => aStore(capacity)).toThrow(/capacity/);
    });
  });
});

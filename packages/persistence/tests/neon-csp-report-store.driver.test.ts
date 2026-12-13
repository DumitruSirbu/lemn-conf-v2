import { NeonDbError } from "@neondatabase/serverless";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CSP_REPORT_CAPACITY,
  CspReportStoreError,
} from "../src/csp-report-store.js";
import { NeonCspReportStore } from "../src/neon-csp-report-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  FAKE_MARKERS,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import { aBareRow, aFullRow, markOf } from "./support/csp-report-fixtures.js";
import {
  RECORD_REPORT_LIMITS_TEXT,
  RECORD_REPORT_STATEMENT_TEXT,
} from "./support/csp-report-statement.js";
import {
  answerTransactionWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/** A well-formed address no driver is ever asked to reach: the driver is replaced. */
const UNREACHED_URL =
  "postgresql://owner:secret@host.neon.tech/neondb?sslmode=require";
const MARK = markOf("e");
const WRITTEN = [{ report_number: "1" }];
const ORGANIZATION = parseOrganizationId(2);
const SET_CONFIG_TEXT = "select set_config('app.org_id', ?::text, true)";

function aStore(): NeonCspReportStore {
  return new NeonCspReportStore(
    openScopedExecutor(ORGANIZATION, UNREACHED_URL),
  );
}

/** The reply of the round trip: an empty result for the context and each limit, then the write's rows. */
function answerWith(written: unknown): void {
  answerTransactionWith([[], [], [], written]);
}

function throwSynchronously(error: unknown): void {
  queryDriver.replies.push(() => {
    throw error;
  });
}

/** The one transaction a call sent, as `[text, values]` per statement, whitespace collapsed. */
function sentRoundTrip(): [string, readonly unknown[]][] {
  const [transaction, ...others] = queryDriver.transactions;
  if (transaction === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one transaction");
  }
  return transaction.statements.map(({ text, values }) => [
    text.replace(/\s+/g, " ").trim(),
    values,
  ]);
}

function sentWrite(): [string, readonly unknown[]] {
  const write = sentRoundTrip()[3];
  if (write === undefined) throw new Error("the round trip held no write");
  return write;
}

describe("NeonCspReportStore with the driver replaced", () => {
  beforeEach(resetQueryDriver);

  describe("the one statement", () => {
    it("advances the cursor and upserts into the slot the number maps to, in one round trip and nothing else", async () => {
      answerWith(WRITTEN);

      await aStore().recordReport(aFullRow(MARK));

      expect(queryDriver.transactions).toHaveLength(1);
      expect(queryDriver.statements).toEqual([]);
      expect(sentRoundTrip().map(([text]) => text)).toEqual([
        SET_CONFIG_TEXT,
        ...RECORD_REPORT_LIMITS_TEXT,
        RECORD_REPORT_STATEMENT_TEXT,
      ]);
    });

    it("bounds the wait for the cursor's lock and the statement before the write, in the same transaction", async () => {
      answerWith(WRITTEN);

      await aStore().recordReport(aBareRow(MARK));

      expect(sentRoundTrip().map(([text]) => text.slice(0, 24))).toEqual([
        "select set_config('app.o",
        "set local lock_timeout =",
        "set local statement_time",
        "with advanced as ( updat",
      ]);
    });

    it("binds the capacity, from the constant the table's text is tested against, as an integer parameter", async () => {
      answerWith(WRITTEN);

      await aStore().recordReport(aBareRow(MARK));

      const [text, values] = sentWrite();
      expect(text).toContain("(last_number % ?::integer)::integer");
      expect(values[2]).toBe(CSP_REPORT_CAPACITY);
    });

    it("sends the row's values in the table's order, an absent optional one as null", async () => {
      answerWith(WRITTEN);

      await aStore().recordReport(aBareRow(MARK));

      expect(sentWrite()[1]).toEqual([
        ORGANIZATION,
        ORGANIZATION,
        CSP_REPORT_CAPACITY,
        MARK,
        "other",
        "inline",
        null,
        null,
        null,
        "other",
        "none",
        "none",
        "report",
        null,
      ]);
    });

    it("destroys nothing: it never deletes, truncates or drops", async () => {
      answerWith(WRITTEN);

      await aStore().recordReport(aFullRow(MARK));

      expect(sentWrite()[0]).not.toMatch(/\b(delete|truncate|drop)\b/);
    });
  });

  describe("a row the table would refuse", () => {
    it("is refused before any statement is sent", async () => {
      const refusal = await rejectionOf(
        aStore().recordReport({
          ...aBareRow(MARK),
          blocked: "https://a.example/x",
        }),
      );

      expect(refusal).toBeInstanceOf(Error);
      expect(refusal).not.toBeInstanceOf(CspReportStoreError);
      expect(queryDriver.transactions).toEqual([]);
    });
  });

  describe("a failure of the database", () => {
    it("is not repeated, whatever it was", async () => {
      failQueryWith(
        Object.assign(new Error("fetch failed"), { code: "ECONNRESET" }),
      );
      answerWith(WRITTEN);

      const failure = await rejectionOf(aStore().recordReport(aBareRow(MARK)));

      expect(failure).toBeInstanceOf(CspReportStoreError);
      expect(queryDriver.transactions).toHaveLength(1);
    });

    it.each([
      [
        "a cold-start refusal",
        new NeonDbError('{"message":"suspended","neon:retryable":true}'),
      ],
      ["an empty reply", new SyntaxError("Unexpected end of JSON input")],
    ])(
      "is not repeated after %s, which ADR 0145 repeats elsewhere",
      async (_label, failure) => {
        failQueryWith(failure);
        answerWith(WRITTEN);

        const refusal = await rejectionOf(
          aStore().recordReport(aBareRow(MARK)),
        );

        expect(refusal).toBeInstanceOf(CspReportStoreError);
        expect(queryDriver.transactions).toHaveLength(1);
      },
    );

    it("leaves as a store error naming the operation, carrying the driver's type and code and nothing it said", async () => {
      const planted = `postgres://${FAKE_MARKERS.join("/")}`;
      const leaking = Object.assign(new Error(planted), {
        code: "42P01",
        detail: planted,
        hint: planted,
        where: planted,
        constraint: planted,
      });
      failQueryWith(leaking);

      const failure = (await rejectionOf(
        aStore().recordReport(aBareRow(MARK)),
      )) as CspReportStoreError;

      expect(failure.operation).toBe("record a report");
      expect(failure.cause).toEqual({ name: "Error", code: "42P01" });
      expect(markersFoundOn(failure)).toEqual([]);
    });

    it("includes a driver that throws before it returns a promise", async () => {
      throwSynchronously(new Error("synchronous"));

      const failure = await rejectionOf(aStore().recordReport(aBareRow(MARK)));

      expect(failure).toBeInstanceOf(CspReportStoreError);
    });
  });

  describe("a reply that is not one written report", () => {
    it.each([
      ["no row, as when the cursor row is missing", []],
      ["two rows", [{ report_number: "1" }, { report_number: "2" }]],
      ["not a list", { report_number: "1" }],
      ["a null row", [null]],
      ["a number that is not whole", [{ report_number: 1.5 }]],
      ["a report number of 0", [{ report_number: "0" }]],
      ["a report number that is not a number", [{ report_number: "x" }]],
      ["a row without a report number", [{}]],
    ])("is a store error: %s", async (_label, reply) => {
      answerWith(reply);

      const failure = await rejectionOf(aStore().recordReport(aBareRow(MARK)));

      expect(failure).toBeInstanceOf(CspReportStoreError);
    });

    it.each([
      ["a bigint as the driver sends it, text", [{ report_number: "10001" }]],
      ["a number", [{ report_number: 7 }]],
    ])("is written: %s", async (_label, reply) => {
      answerWith(reply);

      await expect(
        aStore().recordReport(aBareRow(MARK)),
      ).resolves.toBeUndefined();
    });
  });
});

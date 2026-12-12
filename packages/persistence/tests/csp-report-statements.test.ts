import { describe, expect, it } from "vitest";

import {
  RECORD_REPORT_WRITE_POSITION,
  recordReportStatements,
} from "../src/csp-report-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { aBareRow, markOf } from "./support/csp-report-fixtures.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";

const ORGANIZATION = parseOrganizationId(2);

async function theRoundTrip() {
  return statementsBuiltUnder(ORGANIZATION, (scope) =>
    recordReportStatements(scope, aBareRow(markOf("a"))),
  );
}

describe("recordReportStatements", () => {
  it("sends each limit as literal text with no bound value, since `set local` takes no parameters", async () => {
    const [lockLimit, statementLimit] = await theRoundTrip();

    expect([lockLimit, statementLimit]).toEqual([
      expect.objectContaining({
        text: "set local lock_timeout = '1000ms'",
        values: [],
      }),
      expect.objectContaining({
        text: "set local statement_timeout = '2500ms'",
        values: [],
      }),
    ]);
  });

  it("puts the write at the position it names, the last statement and the only one after the limits", async () => {
    const statements = await theRoundTrip();

    expect(RECORD_REPORT_WRITE_POSITION).toBe(statements.length - 1);
    expect(statements[RECORD_REPORT_WRITE_POSITION]?.text).toContain(
      "insert into csp_reports",
    );
    expect(
      statements
        .slice(0, RECORD_REPORT_WRITE_POSITION)
        .every(({ text }) => text.startsWith("set local ")),
    ).toBe(true);
  });
});

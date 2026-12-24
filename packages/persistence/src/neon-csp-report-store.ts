import {
  CspReportStoreError,
  requireValidCspReportRow,
} from "./csp-report-store.js";
import type { CspReportRow, CspReportStore } from "./csp-report-store.js";
import {
  RECORD_REPORT_WRITE_POSITION,
  recordReportStatements,
} from "./csp-report-statements.js";
import { reducedCauseOf } from "./migration-errors.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";

/**
 * `CspReportStore` on Neon Postgres: a ring in `csp_reports`, numbered by `csp_report_cursor` (migration `0009`), for the
 * one organization its executor is bound to. It never retries: a repeat after a lost reply would store the report twice,
 * see ADR 0162. An organization with no cursor row stores nothing and fails as any store failure does.
 */
export class NeonCspReportStore implements CspReportStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async recordReport(row: CspReportRow): Promise<void> {
    requireValidCspReportRow(row);

    const written = await this.writtenRowsOf(row);

    if (!isOneWrittenReport(written))
      throw new CspReportStoreError("record a report");
  }

  /** Every failure, a synchronous throw included, leaves as a store error holding a built cause (ADR 0146 B3). */
  private async writtenRowsOf(row: CspReportRow): Promise<unknown> {
    try {
      const results = await this.executor.queryAll(
        (scope) => recordReportStatements(scope, row),
        { repeat: "never" },
      );
      return results[RECORD_REPORT_WRITE_POSITION];
    } catch (error) {
      throw storeFailureFrom(error);
    }
  }
}

function storeFailureFrom(error: unknown): CspReportStoreError {
  if (error instanceof ScopedExecutorError) {
    const options = error.cause === undefined ? {} : { cause: error.cause };
    return new CspReportStoreError("record a report", options);
  }
  return new CspReportStoreError("record a report", reducedCauseOf(error));
}

/** The driver answers a `bigint` as text, so a number is read from either; a fraction or anything else is no number. */
function isOneWrittenReport(rows: unknown): boolean {
  if (!Array.isArray(rows) || rows.length !== 1) return false;
  const [written] = rows as readonly Row[];
  const reportNumber = written?.["report_number"];
  return (
    (typeof reportNumber === "number" &&
      Number.isSafeInteger(reportNumber) &&
      reportNumber > 0) ||
    (typeof reportNumber === "string" && /^[1-9][0-9]*$/.test(reportNumber))
  );
}

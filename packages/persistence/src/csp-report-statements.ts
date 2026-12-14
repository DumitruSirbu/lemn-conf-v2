import { CSP_REPORT_CAPACITY } from "./csp-report-store.js";
import type { CspReportRow } from "./csp-report-store.js";
import type { StatementScope } from "./scoped-executor.js";
import type { StatementTag } from "./preset-statements.js";
import { SqlFragment, statementFrom } from "./sql-fragment.js";

/**
 * `NeonCspReportStore`'s round trip on `csp_reports` and `csp_report_cursor` (migrations `0009` and `0042`), written once
 * so the privilege test plans what the store sends. The ring and its cursor are one organization's: since `0053` the
 * ring is keyed by `(organization_id, slot)` and the cursor by `organization_id`, and an organization with no cursor row
 * gets no number.
 */

/**
 * The limits the write runs under, in the order they are sent. They bound the wait for the cursor row's lock and the
 * statement itself, which the caller's deadline cannot (it abandons the reply, not the lock).
 */
const WRITE_LIMITS = [
  { setting: "lock_timeout", milliseconds: 1_000 },
  { setting: "statement_timeout", milliseconds: 2_500 },
] as const;

/** Where the write sits in the round trip: right after the limits, so a limit added above moves it. */
export const RECORD_REPORT_WRITE_POSITION = WRITE_LIMITS.length;

/**
 * The limits and then the write. `set local` takes no parameters, so each limit's text is built from the constants
 * above, which are code and never input. The casts type each parameter. `returning` is how the store knows a row was
 * written: with no cursor row for the organization the update yields nothing and the insert would otherwise succeed
 * silently.
 */
export function recordReportStatements<Statement>(
  scope: StatementScope<Statement>,
  row: CspReportRow,
): readonly Statement[] {
  const { organizationId, sql } = scope;
  return [
    ...WRITE_LIMITS.map((limit) => setLocalLimit(sql, limit)),
    sql`
      with advanced as (
        update csp_report_cursor set last_number = last_number + 1
        where organization_id = ${organizationId}::bigint
        returning last_number
      )
      insert into csp_reports (
        organization_id, slot, report_number, received_at, writer_mark, directive, blocked, source,
        line_number, column_number, page, locale, origin, disposition, status_code
      )
      select ${organizationId}::bigint, (last_number % ${CSP_REPORT_CAPACITY}::integer)::integer, last_number, now(),
        ${row.writerMark}::text, ${row.directive}::text, ${row.blocked}::text, ${row.source ?? null}::text, ${row.line ?? null}::integer,
        ${row.column ?? null}::integer, ${row.page}::text, ${row.locale}::text, ${row.origin}::text,
        ${row.disposition}::text, ${row.status ?? null}::integer
      from advanced
      on conflict (organization_id, slot) do update set
        report_number = excluded.report_number, received_at = excluded.received_at,
        writer_mark = excluded.writer_mark, directive = excluded.directive, blocked = excluded.blocked,
        source = excluded.source, line_number = excluded.line_number, column_number = excluded.column_number,
        page = excluded.page, locale = excluded.locale, origin = excluded.origin,
        disposition = excluded.disposition, status_code = excluded.status_code
      returning report_number
    `,
  ];
}

function setLocalLimit<Statement>(
  sql: StatementTag<Statement>,
  { setting, milliseconds }: (typeof WRITE_LIMITS)[number],
): Statement {
  const text = `set local ${setting} = '${String(milliseconds)}ms'`;
  return statementFrom(sql, new SqlFragment([text], []));
}

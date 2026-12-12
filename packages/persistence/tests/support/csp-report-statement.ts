/**
 * The write `NeonCspReportStore` sends, in the form the mocked driver records it: whitespace collapsed, each
 * interpolated value as `?`. The driver test holds the store to this text exactly; the privilege test plans the
 * statements the store's own builder makes, so what the role is shown able to run is what the store sends.
 */
export const RECORD_REPORT_STATEMENT_TEXT =
  "with advanced as ( update csp_report_cursor set last_number = last_number + 1 " +
  "where organization_id = ?::bigint returning last_number ) insert into csp_reports ( organization_id, slot, " +
  "report_number, received_at, writer_mark, directive, blocked, source, line_number, column_number, page, locale, " +
  "origin, disposition, status_code ) select ?::bigint, (last_number % ?::integer)::integer, last_number, now(), " +
  "?::text, ?::text, ?::text, ?::text, ?::integer, ?::integer, ?::text, ?::text, ?::text, ?::text, ?::integer " +
  "from advanced on conflict (organization_id, slot) do update set report_number = excluded.report_number, " +
  "received_at = excluded.received_at, writer_mark = excluded.writer_mark, " +
  "directive = excluded.directive, blocked = excluded.blocked, source = excluded.source, " +
  "line_number = excluded.line_number, column_number = excluded.column_number, page = excluded.page, " +
  "locale = excluded.locale, origin = excluded.origin, disposition = excluded.disposition, " +
  "status_code = excluded.status_code returning report_number";

/** The two limits the write runs under, in the order the store sends them, before the write in the same transaction. */
export const RECORD_REPORT_LIMITS_TEXT = [
  "set local lock_timeout = '1000ms'",
  "set local statement_timeout = '2500ms'",
] as const;

/** `text` with its `?` placeholders numbered `$1`, `$2`, … in order, as the server's own protocol names them. */
export function withNumberedPlaceholders(text: string): string {
  let position = 0;
  return text.replace(/\?/g, () => {
    position += 1;
    return `$${String(position)}`;
  });
}

/** How many values the statement takes. */
export function placeholderCountOf(text: string): number {
  return (text.match(/\?/g) ?? []).length;
}

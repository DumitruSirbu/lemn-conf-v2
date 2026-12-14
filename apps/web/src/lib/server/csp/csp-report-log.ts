import "server-only";

import type { ReducedCspReport } from "@/lib/server/csp/csp-report";
import type {
  LineOrganization,
  LoggedOrganization,
} from "@/lib/server/organization/log-organization";
import {
  UNAVAILABLE_CAUSES,
  type UnavailableCause,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import { CSP_REPORT_WINDOW_MINUTES } from "@/lib/server/rate-limit/limit-policy";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

// Handed only closed values, bounded integers, an instant and the id of the organization the line is about: no request,
// body, header, address or thrown value reaches this module, so none can be logged.

/** Grepped for in a platform log view, so it is one literal. */
const CSP_REPORT_LABEL = "[csp]";
const VIOLATION_EVENT = "csp-violation";
const UNAVAILABLE_EVENT = "csp-report-unavailable";
const LIMITED_EVENT = "csp-report-limited";
const UNSTORED_EVENT = "csp-report-unstored";
const UNEXPECTED_CAUSE: UnavailableCause = "judgement-failed";
const UNEXPECTED_UNSTORED_CAUSE: UnstoredCause = "store-failed";

/** Why an accepted report was answered but not kept: a closed list, so the line can never carry a thrown value. */
export const UNSTORED_CAUSES = [
  "store-failed",
  "deadline",
  "row-refused",
  "mark-unavailable",
] as const;

export type UnstoredCause = (typeof UNSTORED_CAUSES)[number];

/** The lines written so far, one key for each organization, event and cause: a line written for A never hides B's first. */
const linesWritten = new Set<string>();
const hourOfLastLimitedLineByOrganization = new Map<
  LoggedOrganization,
  number
>();

/** An accepted report, with the organization whose host received it. */
export interface CspViolationReport extends LineOrganization {
  readonly record: ReducedCspReport;
}

export interface CspUnavailableReport extends LineOrganization {
  readonly cause: UnavailableCause;
}

export interface CspUnstoredReport extends LineOrganization {
  readonly cause: UnstoredCause;
}

export interface CspLimitedReport extends LineOrganization {
  readonly instant: Date;
}

/** The one line an accepted report is written as: `[csp]` and the record under the event's name. */
export function reportCspViolation({
  organizationId,
  record,
}: CspViolationReport): void {
  write("warn", { event: VIOLATION_EVENT, organizationId, ...record });
}

/**
 * A report could not be judged and so was not taken: written once per process, organization and cause, so a flood buys
 * one write for each organization.
 */
export function reportCspReportUnavailable({
  organizationId,
  cause,
}: CspUnavailableReport): void {
  const known =
    UNAVAILABLE_CAUSES.find((candidate) => candidate === cause) ??
    UNEXPECTED_CAUSE;
  if (!isFirstWrite(organizationId, UNAVAILABLE_EVENT, known)) return;
  write("error", { event: UNAVAILABLE_EVENT, organizationId, cause: known });
}

/**
 * An accepted report was not stored: written once per process, organization and cause, never with the error, the row
 * or the mark.
 */
export function reportCspReportUnstored({
  organizationId,
  cause,
}: CspUnstoredReport): void {
  const known =
    UNSTORED_CAUSES.find((candidate) => candidate === cause) ??
    UNEXPECTED_UNSTORED_CAUSE;
  if (!isFirstWrite(organizationId, UNSTORED_EVENT, known)) return;
  write("error", { event: UNSTORED_EVENT, organizationId, cause: known });
}

/**
 * The limiter refused a report: written once per process, organization and limiter window; the memo is one number for
 * each organization, so it cannot grow beyond the organizations.
 */
export function reportCspReportLimited({
  organizationId,
  instant,
}: CspLimitedReport): void {
  const hour = utcWindowOf(
    instant,
    CSP_REPORT_WINDOW_MINUTES,
  ).startsAt.getTime();
  if (hourOfLastLimitedLineByOrganization.get(organizationId) === hour) return;
  hourOfLastLimitedLineByOrganization.set(organizationId, hour);
  write("warn", { event: LIMITED_EVENT, organizationId });
}

function isFirstWrite(
  organizationId: LoggedOrganization,
  event: string,
  cause: string,
): boolean {
  const key = `${event}/${String(organizationId)}/${cause}`;
  if (linesWritten.has(key)) return false;
  linesWritten.add(key);
  return true;
}

/** The one transport choice. The write may not throw: nothing is left to report a failed write with. */
function write(
  severity: "warn" | "error",
  line: Readonly<Record<string, string | number>>,
): void {
  try {
    (severity === "error" ? console.error : console.warn)(
      CSP_REPORT_LABEL,
      JSON.stringify(line),
    );
  } catch {
    // Nothing to fall back to, and nothing may escape.
  }
}

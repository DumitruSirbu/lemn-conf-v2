import type { PlatformPruneLine } from "@/lib/server/rate-limit/prune-rate-limits";

/** Shared with the organizations' prune lines, so one search of a platform log view finds the whole night. */
const PRUNE_LOG_LABEL = "[rate-limit]";

/**
 * The platform step's one line. It belongs to no organization, so it has a writer of its own: the organizations' writer
 * is typed to require an organization on every line it writes, and this line must never be handed to it. A transport that
 * throws is silent, as a diagnostic must not replace what it reports.
 */
export function writePlatformPruneLine(line: PlatformPruneLine): void {
  try {
    console.error(PRUNE_LOG_LABEL, line);
  } catch {
    // Nothing is left to report a failed report with.
  }
}

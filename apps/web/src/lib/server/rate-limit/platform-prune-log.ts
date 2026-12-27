import type { PlatformPruneLine } from "@/lib/server/rate-limit/prune-rate-limits";

/** Grepped for in a platform log view, so it is one literal and not assembled: the organizations' prune lines carry it
 *  too, so one search finds every counter's line of the night; the sign-ups' line has the label `[signup]`. */
export const PRUNE_LOG_LABEL = "[rate-limit]";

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

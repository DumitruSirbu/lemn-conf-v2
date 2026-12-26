import type { LogClassification } from "./log-organization-census-entries";

/** W3's log writers, classified for `log-organization-census-entries.ts` (M23 P0 seam, owned by W3's wave). */
export const PLATFORM_CEILING_LOG_CLASSIFICATIONS: Readonly<
  Record<string, LogClassification>
> = {
  "lib/server/rate-limit/platform-prune-log.ts": {
    kind: "allowlisted",
    reason:
      "The platform prune step's one line, written when a step on the platform's own counter fails: it names the step and a count, and no organization, since the counter belongs to none. It has a writer of its own so the prune route's organization writer stays typed to require an organization.",
  },
  "lib/server/mail/platform-mail-ceiling.ts": {
    kind: "allowlisted",
    reason:
      "Two lines about the one mail sender every organization shares: a mail the platform ceiling refused, and a counter that could not answer. Each names the ceiling and a closed cause, and neither an organization nor a recipient (D9).",
  },
};
